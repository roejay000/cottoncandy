// Core type definitions for the trading app

export type TimeFrame = "1m" | "3m" | "5m" | "15m" | "1h" | "4h" | "1d" | "1w";

export const TIME_FRAMES: TimeFrame[] = ["1m", "3m", "5m", "15m", "1h", "4h", "1d", "1w"];

// Color coding per trader's methodology
export const TF_COLOR: Record<TimeFrame, string> = {
  "1m": "#ffffff",
  "3m": "#ec4899",
  "5m": "#f97316",
  "15m": "#22c55e",
  "1h": "#3b82f6",
  "4h": "#eab308",
  "1d": "#ef4444",
  "1w": "#a855f7",
};

export const TF_MINUTES: Record<TimeFrame, number> = {
  "1m": 1, "3m": 3, "5m": 5, "15m": 15, "1h": 60, "4h": 240, "1d": 1440, "1w": 10080,
};

// OHLC candle - white is accumulation (close>=open), blue is distribution
export interface Candle {
  t: number;       // timestamp (ms)
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export interface CandleSeries {
  symbol: string;
  tf: TimeFrame;
  candles: Candle[];
}

// Horizontal level on chart
export interface Level {
  id: string;
  price: number;
  tf: TimeFrame;
  type: "hold" | "break" | "origin";
  side: "top" | "bottom";  // top = above current, bottom = below
  hits: number;            // how many times touched
  createdAt: number;
  lastHitAt?: number;
  hardClosed: boolean;     // body closed through it -> invalidated
  polarity?: boolean;      // origin -> polarized
}

export type Side = "long" | "short";

export type StrategyId =
  | "trader_method"      // primary: trader's price-action methodology
  | "ema_cross"          // comparison: EMA 9/21 cross
  | "vwap_fade";         // comparison: VWAP fade

export interface StrategyConfig {
  id: StrategyId;
  name: string;
  enabled: boolean;
  params: Record<string, number | boolean | string>;
  // learning adjustments auto-applied to params
  adjustments: Record<string, number>;
  description: string;
}

export type TradeStatus = "open" | "win" | "loss" | "breakeven";

export type LossCause =
  | "chased_breakout"      // entered after the move already extended
  | "faded_strong_trend"   // counter-trend trade that failed
  | "no_hard_close_check"  // didn't confirm body close
  | "wrong_timeframe"      // entered on too small/large TF
  | "ignored_polarity"     // traded against origin level
  | "no_combo_confirmation" // skipped multi-TF confirmation
  | "sl_too_tight"
  | "tp_too_greedy"
  | "news_volatility"
  | "unknown";

export interface Trade {
  id: string;
  symbol: string;
  side: Side;
  strategyId: StrategyId;
  status: TradeStatus;
  // entry
  entryTime: number;
  entryPrice: number;
  qty: number;
  // risk
  sl: number;
  tp: number;
  riskPct: number;       // % of equity risked
  plannedRR: number;     // reward:risk ratio
  // exit
  exitTime?: number;
  exitPrice?: number;
  pnl?: number;          // dollars
  pnlPct?: number;       // % on equity
  // context
  tf: TimeFrame;         // primary TF used
  entrySignal?: string;  // human-readable signal description
  levelsUsed?: Level[];  // levels that triggered the trade
  // learning
  lossCause?: LossCause;
  lossNotes?: string;
  // meta
  barsHeld?: number;
  maxFavorable?: number; // best $-PnL during trade
  maxAdverse?: number;   // worst $-PnL during trade
}

export interface RiskSettings {
  riskPerTradePct: number;     // 1 = 1%
  maxDailyDrawdownPct: number; // 2 = 2%
  rewardRiskRatio: number;     // 2 = 2:1
  maxTradesPerDay: number;
  startingEquity: number;
  leverage: number;            // 1 = no leverage
  // hard-close filter
  requireHardClose: boolean;
  // multi-timeframe filter (master TF must align)
  requireMasterTfAlign: boolean;
  // origin/polarity check
  avoidTradingAgainstPolarity: boolean;
  // === NEW: drawdown reducers ===
  maxConcurrentPositions: number;        // cap open positions at once (default 2)
  enableBreakEvenStop: boolean;           // once trade hits +1R, move SL to entry
  enableCorrelationFilter: boolean;       // block same-direction trades on correlated symbols
  pauseAfterLossStreak: number;           // pause for 4h after N consecutive losses (0 = disabled)
  pauseDurationMs: number;                // how long to pause
}

export interface BacktestResult {
  strategyId: StrategyId;
  symbol: string;
  tf: TimeFrame;
  startDate: number;
  endDate: number;
  trades: Trade[];
  metrics: BacktestMetrics;
  equityCurve: { t: number; equity: number }[];
}

export interface BacktestMetrics {
  totalTrades: number;
  wins: number;
  losses: number;
  breakeven: number;
  winRate: number;
  avgWin: number;
  avgLoss: number;
  expectancy: number;       // $ per trade
  profitFactor: number;
  maxDrawdown: number;      // %
  totalReturn: number;      // %
  avgBarsHeld: number;
  largestWin: number;
  largestLoss: number;
  // mistake breakdown
  lossesByCause: Record<string, number>;
}

export interface BotState {
  running: boolean;
  startedAt?: number;
  lastTick?: number;
  symbols: string[];
  activeStrategies: StrategyId[];
  tradesToday: number;
  todayPnl: number;
  todayStartEquity: number;
}

export interface Stats {
  totalTrades: number;
  wins: number;
  losses: number;
  winRate: number;
  totalPnl: number;
  expectancy: number;
  profitFactor: number;
  avgRR: number;
  currentStreak: number;     // +wins / -losses
  bestStreak: number;
  worstStreak: number;
  byStrategy: Record<string, { trades: number; winRate: number; pnl: number }>;
  lossesByCause: Record<string, number>;
  equity: number;
  startingEquity: number;
  returnPct: number;
}
