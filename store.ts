import { Trade, RiskSettings, StrategyConfig, BotState, Stats, StrategyId } from "./types";
import { PaperBroker } from "./broker";
import { DEFAULT_STRATEGIES } from "./strategies";
import { computeMetrics } from "./backtest";
import { applyLearning } from "./learning";
import { SYMBOLS } from "./market";
import { isSupabaseConfigured, getSupabase, toRow, fromRow } from "./supabase";
import fs from "fs";
import path from "path";

// In-memory store with file persistence.
// On server restart, we reload the persisted state.
// Use $DATA_DIR if available (cloud deployment), else cwd/data for local dev.

const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "state.json");

export interface AppState {
  risk: RiskSettings;
  strategies: StrategyConfig[];
  trades: Trade[];
  bot: BotState;
  broker: PaperBroker;       // not serialized
  lastLearningRun: number;
  insights: ReturnType<typeof applyLearning>["insights"];
}

const DEFAULT_RISK: RiskSettings = {
  riskPerTradePct: 1,
  maxDailyDrawdownPct: 2,
  rewardRiskRatio: 2,
  maxTradesPerDay: 5,
  startingEquity: 10000,
  leverage: 10,
  requireHardClose: true,
  requireMasterTfAlign: true,
  avoidTradingAgainstPolarity: true,
  // NEW drawdown reducers
  maxConcurrentPositions: 2,
  enableBreakEvenStop: true,
  enableCorrelationFilter: true,
  pauseAfterLossStreak: 3,
  pauseDurationMs: 4 * 60 * 60 * 1000, // 4 hours
};

let state: AppState;
let cloudWriteQueue: Promise<void> = Promise.resolve();
let lastCloudPersistenceError: string | null = null;

function loadState(): AppState {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, "utf-8");
      const parsed = JSON.parse(raw);
      const broker = new PaperBroker(parsed.risk?.startingEquity ?? DEFAULT_RISK.startingEquity);
      // Only load CLOSED trades into broker.closedTrades
      const allTrades = parsed.trades ?? [];
      broker.closedTrades = allTrades.filter((t: Trade) => t.status !== "open");
      broker.equity = parsed.equity ?? parsed.risk?.startingEquity ?? DEFAULT_RISK.startingEquity;
      // Rebuild open positions from open trades
      const openTrades = allTrades.filter((t: Trade) => t.status === "open");
      const openMap = new Map<string, Trade>();
      for (const t of openTrades) openMap.set(t.id, t);
      broker.openTradesMap = openMap;
      // Rebuild positions Map from open trades
      for (const t of openTrades) {
        broker.positions.set(t.id, {
          tradeId: t.id, symbol: t.symbol, side: t.side,
          qty: t.qty, entryPrice: t.entryPrice, sl: t.sl, tp: t.tp,
          openedAt: t.entryTime,
        });
      }
      broker.tradesToday = parsed.bot?.tradesToday ?? 0;
      broker.todayStartEquity = parsed.bot?.todayStartEquity ?? broker.equity;
      return {
        risk: { ...DEFAULT_RISK, ...(parsed.risk ?? {}) },
        strategies: parsed.strategies ?? DEFAULT_STRATEGIES,
        trades: allTrades,
        bot: parsed.bot ?? { running: false, symbols: ["BTC"], activeStrategies: ["trader_method"], tradesToday: 0, todayPnl: 0, todayStartEquity: parsed.risk?.startingEquity ?? DEFAULT_RISK.startingEquity },
        broker,
        lastLearningRun: parsed.lastLearningRun ?? 0,
        insights: parsed.insights ?? [],
      };
    }
  } catch (e) {
    console.error("Failed to load state:", e);
  }
  const broker = new PaperBroker(DEFAULT_RISK.startingEquity);
  return {
    risk: DEFAULT_RISK,
    strategies: DEFAULT_STRATEGIES,
    trades: [],
    bot: { running: false, symbols: ["BTC"], activeStrategies: ["trader_method"], tradesToday: 0, todayPnl: 0, todayStartEquity: DEFAULT_RISK.startingEquity },
    broker,
    lastLearningRun: 0,
    insights: [],
  };
}

function persistState() {
  // Always persist to local JSON (cheap, fast, fallback)
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    const serial = {
      risk: state.risk,
      strategies: state.strategies,
      trades: state.trades,
      bot: state.bot,
      equity: state.broker.equity,
      lastLearningRun: state.lastLearningRun,
      insights: state.insights,
    };
    fs.writeFileSync(DATA_FILE, JSON.stringify(serial, null, 2));
  } catch (e) {
    console.error("Failed to persist state:", e);
  }
  // Queue cloud writes in order. API/bot callers can await flushTradePersistence()
  // so a position is not reported as saved before Supabase confirms the write.
  if (isSupabaseConfigured()) {
    cloudWriteQueue = cloudWriteQueue
      .then(async () => {
        await syncTradesToSupabase();
        lastCloudPersistenceError = null;
      })
      .catch((e) => {
        lastCloudPersistenceError = e instanceof Error ? e.message : String(e);
        console.error("[supabase] durable trade write failed:", lastCloudPersistenceError);
      });
  }
}

// ============================================================================
// Supabase sync — push all local trades, pull any remote-only ones
// ============================================================================

// Upsert all local trades to Supabase (idempotent — uses trade id as PK)
async function syncTradesToSupabase() {
  const sb = getSupabase();
  if (!sb) return;
  const trades = [...state.broker.closedTrades, ...(state.broker.openTradesMap ? [...state.broker.openTradesMap.values()] : [])];
  if (trades.length === 0) return;
  const rows = trades.map(toRow);
  // Upsert in batches of 100 (Supabase limit per request is ~1000 but keep it small)
  for (let i = 0; i < rows.length; i += 100) {
    const batch = rows.slice(i, i + 100);
    const { error } = await sb.from("trades").upsert(batch, { onConflict: "id" });
    if (error) throw new Error(`trades upsert failed: ${error.message}`);
  }
}

// Load trades from Supabase on startup (called from loadState if configured)
async function loadTradesFromSupabase(): Promise<Trade[]> {
  const sb = getSupabase();
  if (!sb) return [];
  try {
    const { data, error } = await sb.from("trades").select("*").order("entry_time", { ascending: true });
    if (error) throw new Error(`trades load failed: ${error.message}`);
    if (!data || data.length === 0) return [];
    console.log(`[supabase] loaded ${data.length} trades from cloud`);
    return data.map(fromRow);
  } catch (e: any) {
    throw new Error(`trades load exception: ${e?.message ?? String(e)}`);
  }
}

// Delete all trades from Supabase (used by resetAll)
async function clearTradesFromSupabase(): Promise<void> {
  const sb = getSupabase();
  if (!sb) return;
  try {
    const { error } = await sb.from("trades").delete().neq("id", "___impossible___");
    if (error) throw new Error(`trade history reset failed: ${error.message}`);
    console.log("[supabase] cleared all trades");
  } catch (e: any) {
    throw new Error(`trade history reset failed: ${e?.message ?? String(e)}`);
  }
}

export function getState(): AppState {
  if (!state) state = loadState();
  // sync broker open trades map
  if (!state.broker.openTradesMap) {
    state.broker.openTradesMap = new Map();
    for (const t of state.trades) {
      if (t.status === "open") state.broker.openTradesMap.set(t.id, t);
    }
  }
  return state;
}

// Pull trades from Supabase and merge into the broker.
// Called on server startup (instrumentation.ts) when Supabase is configured.
// Replaces local-only trades with the cloud copy if Supabase has more data.
export async function syncFromSupabase(): Promise<{ loaded: number; merged: boolean }> {
  const s = getState();
  if (!isSupabaseConfigured()) return { loaded: 0, merged: false };
  const cloudTrades = await loadTradesFromSupabase();
  const localTrades = [
    ...s.broker.closedTrades,
    ...(s.broker.openTradesMap ? [...s.broker.openTradesMap.values()] : []),
  ];
  // Merge by stable trade ID. Local in-flight changes win over an older cloud copy.
  const mergedById = new Map<string, Trade>();
  for (const trade of cloudTrades) mergedById.set(trade.id, trade);
  for (const trade of localTrades) {
    const cloudTrade = mergedById.get(trade.id);
    if (!cloudTrade || trade.status !== "open" || cloudTrade.status === "open") {
      mergedById.set(trade.id, trade);
    }
  }
  const mergedTrades = [...mergedById.values()];
  if (mergedTrades.length === 0) return { loaded: 0, merged: false };

  s.broker.closedTrades = mergedTrades.filter((t) => t.status !== "open");
  s.broker.openTradesMap = new Map();
  s.broker.positions = new Map();
  for (const t of mergedTrades.filter((t) => t.status === "open")) {
    s.broker.openTradesMap.set(t.id, t);
    s.broker.positions.set(t.id, {
      tradeId: t.id, symbol: t.symbol, side: t.side,
      qty: t.qty, entryPrice: t.entryPrice, sl: t.sl, tp: t.tp,
      openedAt: t.entryTime,
    });
  }
  s.trades = mergedTrades;
  if (s.broker.equity === s.broker.startingEquity && s.broker.closedTrades.length > 0) {
    const realizedPnl = s.broker.closedTrades.reduce((sum, t) => sum + (t.pnl ?? 0), 0);
    s.broker.equity = s.broker.startingEquity + realizedPnl;
  }
  saveState();
  const persistence = await flushTradePersistence();
  if (!persistence.ok) throw new Error(persistence.error ?? "Cloud trade persistence failed");
  return { loaded: cloudTrades.length, merged: true };
}

export async function flushTradePersistence(): Promise<{ configured: boolean; ok: boolean; error?: string }> {
  if (!isSupabaseConfigured()) return { configured: false, ok: true };
  await cloudWriteQueue;
  if (lastCloudPersistenceError) {
    const error = lastCloudPersistenceError;
    return { configured: true, ok: false, error };
  }
  return { configured: true, ok: true };
}

export function getTradePersistenceStatus() {
  return {
    configured: isSupabaseConfigured(),
    ok: !lastCloudPersistenceError,
    error: lastCloudPersistenceError,
  };
}

export function saveState() {
  if (!state) return;
  // sync closed trades from broker
  state.trades = [...state.broker.closedTrades, ...state.broker.openTradesMap?.values() ?? []];
  persistState();
}

export function updateRisk(risk: Partial<RiskSettings>): RiskSettings {
  const s = getState();
  s.risk = { ...s.risk, ...risk };
  if (risk.startingEquity && s.broker.equity === s.broker.startingEquity) {
    s.broker = new PaperBroker(risk.startingEquity);
  }
  saveState();
  return s.risk;
}

export function updateStrategy(id: StrategyId, patch: Partial<StrategyConfig>): StrategyConfig | null {
  const s = getState();
  const strat = s.strategies.find((x) => x.id === id);
  if (!strat) return null;
  Object.assign(strat, patch);
  saveState();
  return strat;
}

export function setBotRunning(running: boolean, symbols?: string[], activeStrategies?: StrategyId[]) {
  const s = getState();
  s.bot.running = running;
  if (running) {
    s.bot.startedAt = Date.now();
    s.broker.resetDay();
    if (symbols) s.bot.symbols = symbols;
    if (activeStrategies) s.bot.activeStrategies = activeStrategies;
  }
  saveState();
}

export function getAllTrades(): Trade[] {
  const s = getState();
  return [...s.broker.closedTrades, ...(s.broker.openTradesMap ? [...s.broker.openTradesMap.values()] : [])]
    .sort((a, b) => b.entryTime - a.entryTime);
}

export function getTrade(id: string): Trade | null {
  return getAllTrades().find((t) => t.id === id) ?? null;
}

export function computeStats(): Stats & {
  sessionStart?: number;
  sessionDurationMs?: number;
  dailyPnl?: { date: string; pnl: number; trades: number }[];
  totalFeesPaid?: number;
  openCount?: number;
  breakeven?: number;
  availableEquity?: number;
} {
  const s = getState();
  const trades = getAllTrades();
  const closed = trades.filter((t) => t.status !== "open");
  const wins = closed.filter((t) => t.status === "win");
  const losses = closed.filter((t) => t.status === "loss");
  const totalWin$ = wins.reduce((sum, t) => sum + (t.pnl ?? 0), 0);
  const totalLoss$ = losses.reduce((sum, t) => sum + Math.abs(t.pnl ?? 0), 0);
  const totalPnl = totalWin$ - totalLoss$;
  const winRate = closed.length > 0 ? (wins.length / closed.length) * 100 : 0;
  const expectancy = closed.length > 0 ? totalPnl / closed.length : 0;
  const profitFactor = totalLoss$ > 0 ? totalWin$ / totalLoss$ : (totalWin$ > 0 ? 99 : 0);

  // streaks
  const sorted = [...closed].sort((a, b) => (a.exitTime ?? 0) - (b.exitTime ?? 0));
  let curStreak = 0, best = 0, worst = 0;
  for (const t of sorted) {
    if (t.status === "win") curStreak = curStreak >= 0 ? curStreak + 1 : 1;
    else if (t.status === "loss") curStreak = curStreak <= 0 ? curStreak - 1 : -1;
    best = Math.max(best, curStreak);
    worst = Math.min(worst, curStreak);
  }

  // by strategy
  const byStrategy: Record<string, { trades: number; winRate: number; pnl: number }> = {};
  for (const t of closed) {
    if (!byStrategy[t.strategyId]) byStrategy[t.strategyId] = { trades: 0, winRate: 0, pnl: 0 };
    byStrategy[t.strategyId].trades++;
    byStrategy[t.strategyId].pnl += t.pnl ?? 0;
  }
  for (const k of Object.keys(byStrategy)) {
    const stratTrades = closed.filter((t) => t.strategyId === k);
    byStrategy[k].winRate = stratTrades.length > 0
      ? (stratTrades.filter((t) => t.status === "win").length / stratTrades.length) * 100
      : 0;
  }

  const lossesByCause: Record<string, number> = {};
  for (const l of losses) {
    const k = l.lossCause ?? "unknown";
    lossesByCause[k] = (lossesByCause[k] ?? 0) + 1;
  }

  // daily P&L breakdown (last 14 days)
  const dailyMap: Record<string, { pnl: number; trades: number }> = {};
  for (const t of closed) {
    const d = new Date(t.exitTime ?? t.entryTime);
    const key = d.toISOString().slice(0, 10); // YYYY-MM-DD
    if (!dailyMap[key]) dailyMap[key] = { pnl: 0, trades: 0 };
    dailyMap[key].pnl += t.pnl ?? 0;
    dailyMap[key].trades++;
  }
  // build last 14 days array
  const dailyPnl: { date: string; pnl: number; trades: number }[] = [];
  const now = new Date();
  for (let i = 13; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86400000);
    const key = d.toISOString().slice(0, 10);
    dailyPnl.push({
      date: key,
      pnl: dailyMap[key]?.pnl ?? 0,
      trades: dailyMap[key]?.trades ?? 0,
    });
  }

  // session info
  const sessionStart = s.bot.startedAt;
  const sessionDurationMs = sessionStart ? Date.now() - sessionStart : undefined;

  // total fees paid (estimate: 0.1% of notional per closed trade)
  let totalFeesPaid = 0;
  for (const t of closed) {
    if (t.exitPrice && t.qty) {
      totalFeesPaid += t.qty * t.exitPrice * 0.001;
    }
  }

  return {
    totalTrades: closed.length,
    wins: wins.length,
    losses: losses.length,
    winRate,
    totalPnl,
    expectancy,
    profitFactor,
    avgRR: closed.length > 0 ? closed.reduce((s, t) => s + (t.plannedRR ?? 0), 0) / closed.length : 0,
    currentStreak: curStreak,
    bestStreak: best,
    worstStreak: worst,
    byStrategy,
    lossesByCause,
    equity: s.broker.equity,
    startingEquity: s.broker.startingEquity,
    returnPct: ((s.broker.equity - s.broker.startingEquity) / s.broker.startingEquity) * 100,
    sessionStart,
    sessionDurationMs,
    dailyPnl,
    totalFeesPaid,
    openCount: trades.filter((t) => t.status === "open").length,
    breakeven: closed.filter((t) => t.status === "breakeven").length,
    availableEquity: Math.max(0, s.broker.equity - [...s.broker.positions.values()].reduce((sum, p) => sum + (p.qty * p.entryPrice) / Math.max(1, s.risk.leverage), 0)),
  };
}

export function runLearning(): { insights: ReturnType<typeof applyLearning>["insights"]; strategies: StrategyConfig[] } {
  const s = getState();
  const trades = getAllTrades();
  const { strategies, insights } = applyLearning(s.strategies, trades);
  s.strategies = strategies;
  s.insights = insights;
  s.lastLearningRun = Date.now();
  saveState();
  return { insights, strategies };
}

export async function resetAll() {
  const s = getState();
  s.broker = new PaperBroker(s.risk.startingEquity);
  s.broker.openTradesMap = new Map();
  s.trades = [];
  s.bot = { running: false, symbols: ["BTC"], activeStrategies: ["trader_method"], tradesToday: 0, todayPnl: 0, todayStartEquity: s.risk.startingEquity };
  s.insights = [];
  s.lastLearningRun = 0;
  // Persist the clean local state, then wait for the cloud delete before reporting reset success.
  saveState();
  if (isSupabaseConfigured()) await clearTradesFromSupabase();
}

export function isCloudPersistenceConfigured(): boolean {
  return isSupabaseConfigured();
}

export { SYMBOLS };
