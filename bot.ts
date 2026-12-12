import { getState, saveState, setBotRunning, flushTradePersistence } from "./store";
import { getSeriesAsync, refreshSymbol, getLatestPrice, getSymbolDef, SYMBOLS } from "./market";
import { buildLevelBook, generateSignal, LevelBook } from "./strategies";
import { Trade, TimeFrame, Candle } from "./types";

// Bot engine: ticks periodically, refreshes real market data, generates signals,
// opens paper trades. Runs as a singleton in the Next.js server process.

let botInterval: NodeJS.Timeout | null = null;
const TICK_MS = 60_000; // 60 seconds — matches the live data refresh cadence

// Level book cache: rebuilt every ~5 minutes (levels change slowly)
let bookCache: { key: string; book: LevelBook; ts: number } | null = null;

async function getBookForSymbol(symbol: string): Promise<LevelBook> {
  const key = symbol;
  const now = Date.now();
  if (bookCache && bookCache.key === key && now - bookCache.ts < 300_000) {
    return bookCache.book;
  }
  const candlesByTf: Record<TimeFrame, Candle[]> = {} as any;
  const tfs: TimeFrame[] = ["1d", "4h", "1h", "15m", "5m", "1m"];
  await Promise.all(tfs.map(async (tf) => {
    const series = await getSeriesAsync(symbol, tf, 90);
    candlesByTf[tf] = series.candles.slice(-500);
  }));
  const book = buildLevelBook(candlesByTf);
  bookCache = { key, book, ts: now };
  return book;
}

export function startBot() {
  const s = getState();
  if (botInterval) return;
  setBotRunning(true);
  // Fire one tick immediately on start
  setTimeout(() => botTick().catch((e) => console.error("[bot] tick error:", e.message)), 100);
  botInterval = setInterval(() => {
    botTick().catch((e) => console.error("[bot] tick error:", e.message));
  }, TICK_MS);
  console.log("[bot] started, ticking every", TICK_MS, "ms with real market data");
}

export function stopBot() {
  if (botInterval) {
    clearInterval(botInterval);
    botInterval = null;
  }
  setBotRunning(false);
  console.log("[bot] stopped");
}

export function isRunning(): boolean {
  return botInterval !== null;
}

// Auto-resume: if state shows bot was running but the interval is null
// (e.g. after a server restart / instance recycle), restart the interval.
// Called on every /api/bot GET and on server startup via instrumentation.ts.
export function ensureRunning() {
  const s = getState();
  if (s.bot.running && !botInterval) {
    console.log("[bot] auto-resuming (state says running, interval was null)");
    startBot();
  }
}

// One tick: refresh market data for each tracked symbol, check open positions,
// generate signals from real prices.
export async function botTick(): Promise<{
  closed: Trade[];
  opened: Trade[];
  ticks: { symbol: string; price: number; source: string; ok: boolean }[];
}> {
  const s = getState();
  if (!s.bot.running) return { closed: [], opened: [], ticks: [] };

  const closed: Trade[] = [];
  const opened: Trade[] = [];
  const ticks: { symbol: string; price: number; source: string; ok: boolean }[] = [];

  for (const sym of s.bot.symbols) {
    const def = getSymbolDef(sym);
    // Refresh real market data for this symbol (60s TTL)
    const refresh = await refreshSymbol(sym);
    ticks.push({ symbol: sym, price: refresh.price, source: def.source, ok: refresh.ok });
    if (!refresh.ok) {
      console.warn(`[bot] ${sym} data refresh failed: ${refresh.error}`);
      // Still try to process existing positions with cached data
    }

    // Get latest real candle for SL/TP checks
    const series = await getSeriesAsync(sym, "1m", 1);
    const lastCandle = series.candles[series.candles.length - 1];
    if (!lastCandle) continue;

    // Process open positions on this symbol using the real candle
    const newlyClosed = s.broker.processTick(sym, lastCandle, lastCandle.t, s.risk);
    for (const t of newlyClosed) {
      s.broker.openTradesMap?.delete(t.id);
      closed.push(t);
    }

    // Generate signals from real data
    const book = await getBookForSymbol(sym);
    const candlesByTf: Record<TimeFrame, Candle[]> = {} as any;
    const tfs: TimeFrame[] = ["1d", "4h", "1h", "15m", "5m", "1m"];
    await Promise.all(tfs.map(async (tf) => {
      const series = await getSeriesAsync(sym, tf, 5);
      candlesByTf[tf] = series.candles.slice(-200);
    }));

    for (const stratId of s.bot.activeStrategies) {
      const strat = s.strategies.find((x) => x.id === stratId);
      if (!strat || !strat.enabled) continue;
      const sig = generateSignal(stratId, book, candlesByTf, lastCandle.c, {
        rewardRiskRatio: s.risk.rewardRiskRatio,
        requireHardClose: s.risk.requireHardClose,
        requireMasterTfAlign: s.risk.requireMasterTfAlign,
        avoidTradingAgainstPolarity: s.risk.avoidTradingAgainstPolarity,
      }, strat.adjustments);
      if (sig) {
        const trade = s.broker.openTrade(
          sym, sig.side, stratId,
          sig.entryPrice, sig.sl, sig.tp, s.risk, sig.tf,
          sig.reason, sig.levels, lastCandle.t
        );
        if (trade) {
          s.broker.openTradesMap?.set(trade.id, trade);
          opened.push(trade);
        }
      }
    }
  }

  // update bot state
  s.bot.lastTick = Date.now();
  s.bot.tradesToday = s.broker.tradesToday;
  s.bot.todayPnl = s.broker.equity - s.broker.todayStartEquity;

  saveState();
  const persistence = await flushTradePersistence();
  if (!persistence.ok) console.error("[bot] trade history cloud persistence failed:", persistence.error);
  return { closed, opened, ticks };
}
