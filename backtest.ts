import { Candle, TimeFrame, Trade, RiskSettings, StrategyId, BacktestResult, BacktestMetrics } from "./types";
import { PaperBroker } from "./broker";
import { LevelBook, buildLevelBook, generateSignal } from "./strategies";
import { getSeriesAsync } from "./market";

// Backtest engine: walks through historical candles bar-by-bar,
// generates signals, opens paper trades, applies SL/TP on each bar.
//
// Uses REAL historical market data (Yahoo Finance for stocks, Binance for crypto).
// Pre-fetches all candles once at the start, then walks through them locally.
//
// OPTIMIZATION: pre-compute the level book ONCE for the full backtest window,
// then on each bar only consider levels that existed at that time.

export interface BacktestConfig {
  symbol: string;
  strategyId: StrategyId;
  tf: TimeFrame;
  startDate: number;
  endDate: number;
  risk: RiskSettings;
  adjustments: Record<string, number>;
  onProgress?: (pct: number) => void;
}

export async function runBacktest(cfg: BacktestConfig): Promise<BacktestResult> {
  // Fetch real historical data
  const days = Math.ceil((cfg.endDate - cfg.startDate) / 86400000);
  const series = await getSeriesAsync(cfg.symbol, cfg.tf, Math.max(days + 30, 30));
  const candles = series.candles.filter((c) => c.t >= cfg.startDate && c.t <= cfg.endDate);
  if (candles.length === 0) {
    return {
      strategyId: cfg.strategyId, symbol: cfg.symbol, tf: cfg.tf,
      startDate: cfg.startDate, endDate: cfg.endDate, trades: [], metrics: emptyMetrics(), equityCurve: [],
    };
  }

  // === PRE-COMPUTE LEVEL BOOK ONCE ===
  const lookbackMs = 30 * 24 * 60 * 60 * 1000;
  const windowStart = cfg.startDate - lookbackMs;
  const windowEnd = cfg.endDate;
  const tfsToCompute: TimeFrame[] = ["1d", "4h", "1h", "15m", "5m", "1m"];
  const candlesByTfFull: Record<TimeFrame, Candle[]> = {} as Record<TimeFrame, Candle[]>;
  await Promise.all(tfsToCompute.map(async (tf) => {
    const s = await getSeriesAsync(cfg.symbol, tf, Math.max(days + 30, 30));
    candlesByTfFull[tf] = s.candles.filter((c) => c.t >= windowStart && c.t <= windowEnd);
  }));
  const fullBook = buildLevelBook(candlesByTfFull);

  const levelsByTime: { t: number; level: typeof fullBook.all[0] }[] =
    fullBook.all.map((l) => ({ t: l.createdAt, level: l })).sort((a, b) => a.t - b.t);

  function getLiveBook(upToTime: number): LevelBook {
    let lo = 0, hi = levelsByTime.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (levelsByTime[mid].t <= upToTime) lo = mid + 1;
      else hi = mid;
    }
    const liveAll = levelsByTime.slice(0, lo).map((x) => x.level);
    const byTf = {} as Record<TimeFrame, typeof fullBook.all>;
    for (const tf of tfsToCompute) byTf[tf] = [];
    for (const l of liveAll) {
      if (!byTf[l.tf]) byTf[l.tf] = [];
      byTf[l.tf].push(l);
    }
    return { byTf, all: liveAll };
  }

  const tfPointers: Record<TimeFrame, number> = {} as Record<TimeFrame, number>;
  for (const tf of tfsToCompute) tfPointers[tf] = 0;

  const broker = new PaperBroker(cfg.risk.startingEquity);
  const openTradesMap = new Map<string, Trade>();
  broker.openTradesMap = openTradesMap;

  const allTrades: Trade[] = [];
  const equityCurve: { t: number; equity: number }[] = [];
  let lastDay = -1;
  let progress = 0;
  const total = candles.length;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const day = Math.floor(c.t / 86400000);
    if (day !== lastDay) {
      broker.resetDay();
      lastDay = day;
    }

    const closed = broker.processTick(cfg.symbol, c, c.t, cfg.risk);
    for (const t of closed) {
      openTradesMap.delete(t.id);
      allTrades.push(t);
    }

    const candlesByTfLive: Record<TimeFrame, Candle[]> = {} as Record<TimeFrame, Candle[]>;
    for (const tf of tfsToCompute) {
      const arr = candlesByTfFull[tf];
      while (tfPointers[tf] < arr.length && arr[tfPointers[tf]].t <= c.t) {
        tfPointers[tf]++;
      }
      const end = tfPointers[tf];
      const start = Math.max(0, end - 200);
      candlesByTfLive[tf] = arr.slice(start, end);
    }

    const liveBook = getLiveBook(c.t);

    if (liveBook.all.length === 0) {
      equityCurve.push({ t: c.t, equity: broker.equity });
      if (cfg.onProgress && i % 100 === 0) {
        const p = Math.floor((i / total) * 100);
        if (p !== progress) { progress = p; cfg.onProgress(p); }
      }
      continue;
    }

    const sig = generateSignal(cfg.strategyId, liveBook, candlesByTfLive, c.c, {
      rewardRiskRatio: cfg.risk.rewardRiskRatio,
      requireHardClose: cfg.risk.requireHardClose,
      requireMasterTfAlign: cfg.risk.requireMasterTfAlign,
      avoidTradingAgainstPolarity: cfg.risk.avoidTradingAgainstPolarity,
    }, cfg.adjustments);

    if (sig) {
      const trade = broker.openTrade(
        cfg.symbol, sig.side, cfg.strategyId,
        sig.entryPrice, sig.sl, sig.tp, cfg.risk, sig.tf,
        sig.reason, sig.levels, c.t
      );
      if (trade) openTradesMap.set(trade.id, trade);
    }

    equityCurve.push({ t: c.t, equity: broker.equity });

    if (cfg.onProgress && i % 100 === 0) {
      const p = Math.floor((i / total) * 100);
      if (p !== progress) { progress = p; cfg.onProgress(p); }
    }
  }

  const last = candles[candles.length - 1];
  const finalClosed = broker.forceCloseAll(cfg.symbol, last.c, last.t);
  for (const t of finalClosed) {
    openTradesMap.delete(t.id);
    allTrades.push(t);
  }

  const metrics = computeMetrics(allTrades, cfg.risk.startingEquity);
  return {
    strategyId: cfg.strategyId, symbol: cfg.symbol, tf: cfg.tf,
    startDate: cfg.startDate, endDate: cfg.endDate,
    trades: allTrades, metrics, equityCurve,
  };
}

export function emptyMetrics(): BacktestMetrics {
  return {
    totalTrades: 0, wins: 0, losses: 0, breakeven: 0,
    winRate: 0, avgWin: 0, avgLoss: 0, expectancy: 0, profitFactor: 0,
    maxDrawdown: 0, totalReturn: 0, avgBarsHeld: 0,
    largestWin: 0, largestLoss: 0, lossesByCause: {},
  };
}

export function computeMetrics(trades: Trade[], startingEquity: number): BacktestMetrics {
  const closed = trades.filter((t) => t.status !== "open");
  const wins = closed.filter((t) => t.status === "win");
  const losses = closed.filter((t) => t.status === "loss");
  const be = closed.filter((t) => t.status === "breakeven");
  const totalWin$ = wins.reduce((s, t) => s + (t.pnl ?? 0), 0);
  const totalLoss$ = losses.reduce((s, t) => s + Math.abs(t.pnl ?? 0), 0);
  const totalPnl = totalWin$ - totalLoss$;
  const winRate = closed.length > 0 ? (wins.length / closed.length) * 100 : 0;
  const avgWin = wins.length > 0 ? totalWin$ / wins.length : 0;
  const avgLoss = losses.length > 0 ? totalLoss$ / losses.length : 0;
  const expectancy = closed.length > 0 ? totalPnl / closed.length : 0;
  const profitFactor = totalLoss$ > 0 ? totalWin$ / totalLoss$ : (totalWin$ > 0 ? Infinity : 0);

  let peak = startingEquity;
  let maxDD = 0;
  let equity = startingEquity;
  const sorted = [...closed].sort((a, b) => (a.exitTime ?? 0) - (b.exitTime ?? 0));
  for (const t of sorted) {
    equity += t.pnl ?? 0;
    peak = Math.max(peak, equity);
    const dd = ((peak - equity) / peak) * 100;
    maxDD = Math.max(maxDD, dd);
  }

  const lossesByCause: Record<string, number> = {};
  for (const l of losses) {
    const k = l.lossCause ?? "unknown";
    lossesByCause[k] = (lossesByCause[k] ?? 0) + 1;
  }

  return {
    totalTrades: closed.length, wins: wins.length, losses: losses.length, breakeven: be.length,
    winRate, avgWin, avgLoss, expectancy, profitFactor,
    maxDrawdown: maxDD, totalReturn: (totalPnl / startingEquity) * 100,
    avgBarsHeld: closed.length > 0 ? closed.reduce((s, t) => s + (t.barsHeld ?? 0), 0) / closed.length : 0,
    largestWin: wins.length > 0 ? Math.max(...wins.map((t) => t.pnl ?? 0)) : 0,
    largestLoss: losses.length > 0 ? Math.min(...losses.map((t) => t.pnl ?? 0)) : 0,
    lossesByCause,
  };
}
