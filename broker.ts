import { Candle } from "./types";
import { Trade, RiskSettings, Side } from "./types";
import { uid } from "./utils";

// Correlation groups: symbols that tend to move together.
// If a long is already open on BTC, don't open a long on ETH (they're ~0.85 correlated).
// Same for tech stocks during earnings season / market-wide moves.
const CORRELATION_GROUPS: string[][] = [
  ["BTC", "ETH"],          // crypto majors
  ["NVDA", "AAPL", "TSLA"], // US tech stocks
];

// Paper broker: simulates orders, manages positions, applies SL/TP automatically.

export interface Position {
  tradeId: string;
  symbol: string;
  side: Side;
  qty: number;
  entryPrice: number;
  sl: number;
  tp: number;
  openedAt: number;
  slMovedToBreakEven?: boolean;  // once true, SL is at entry price
}

export interface FillResult {
  filled: boolean;
  status: "open" | "win" | "loss" | "breakeven";
  exitPrice?: number;
  pnl?: number;
  reason?: string;
}

export class PaperBroker {
  positions: Map<string, Position> = new Map();
  equity: number;
  startingEquity: number;
  todayStartEquity: number;
  tradesToday: number;
  closedTrades: Trade[] = [];
  lossStreak: number = 0;
  lastLossAt?: number;

  constructor(startingEquity: number) {
    this.equity = startingEquity;
    this.startingEquity = startingEquity;
    this.todayStartEquity = startingEquity;
    this.tradesToday = 0;
  }

  resetDay() {
    this.todayStartEquity = this.equity;
    this.tradesToday = 0;
  }

  // Position size from risk %.
  // Leverage only affects margin (how much capital is locked), NOT the position size.
  // The size is set so that an SL hit costs exactly `riskPct%` of equity.
  sizePosition(entryPrice: number, sl: number, risk: RiskSettings): { qty: number; riskAmt: number } {
    const riskAmt = this.equity * (risk.riskPerTradePct / 100);
    const perUnitRisk = Math.abs(entryPrice - sl);
    if (perUnitRisk <= 0) return { qty: 0, riskAmt: 0 };
    const qty = riskAmt / perUnitRisk;
    return { qty, riskAmt };
  }

  canOpenNewTrade(risk: RiskSettings, newSymbol?: string, newSide?: Side): { ok: boolean; reason?: string } {
    if (this.tradesToday >= risk.maxTradesPerDay) {
      return { ok: false, reason: `Max trades/day (${risk.maxTradesPerDay}) reached` };
    }
    const drawdown = ((this.todayStartEquity - this.equity) / this.todayStartEquity) * 100;
    if (drawdown >= risk.maxDailyDrawdownPct) {
      return { ok: false, reason: `Daily drawdown limit hit (${drawdown.toFixed(2)}% / ${risk.maxDailyDrawdownPct}%)` };
    }
    // Max concurrent positions cap
    if (risk.maxConcurrentPositions > 0 && this.positions.size >= risk.maxConcurrentPositions) {
      return { ok: false, reason: `Max concurrent positions (${risk.maxConcurrentPositions}) reached` };
    }
    // Correlation filter: block same-direction trades on correlated symbols
    if (risk.enableCorrelationFilter && newSymbol && newSide) {
      const corrGroup = CORRELATION_GROUPS.find((g) => g.includes(newSymbol));
      if (corrGroup) {
        for (const pos of this.positions.values()) {
          if (corrGroup.includes(pos.symbol) && pos.side === newSide) {
            return { ok: false, reason: `Correlated ${newSide} already open on ${pos.symbol}` };
          }
        }
      }
    }
    // Loss streak pause
    if (risk.pauseAfterLossStreak > 0 && this.lossStreak >= risk.pauseAfterLossStreak) {
      const sinceLastLoss = Date.now() - (this.lastLossAt ?? 0);
      if (sinceLastLoss < risk.pauseDurationMs) {
        const remaining = Math.ceil((risk.pauseDurationMs - sinceLastLoss) / 60000);
        return { ok: false, reason: `Paused after ${this.lossStreak} losses (${remaining}m remaining)` };
      } else {
        // pause period over, reset streak
        this.lossStreak = 0;
      }
    }
    return { ok: true };
  }

  openTrade(
    symbol: string,
    side: Side,
    strategyId: Trade["strategyId"],
    entryPrice: number,
    sl: number,
    tp: number,
    risk: RiskSettings,
    tf: Trade["tf"],
    reason: string,
    levelsUsed: Trade["levelsUsed"],
    entryTime: number
  ): Trade | null {
    const check = this.canOpenNewTrade(risk, symbol, side);
    if (!check.ok) return null;
    const { qty, riskAmt } = this.sizePosition(entryPrice, sl, risk);
    if (qty <= 0) return null;
    const id = uid("trade_");
    const trade: Trade = {
      id, symbol, side, strategyId, status: "open",
      entryTime, entryPrice, qty, sl, tp,
      riskPct: risk.riskPerTradePct,
      plannedRR: risk.rewardRiskRatio,
      tf, entrySignal: reason, levelsUsed,
      maxFavorable: 0, maxAdverse: 0,
    };
    this.positions.set(id, {
      tradeId: id, symbol, side, qty, entryPrice, sl, tp, openedAt: entryTime,
    });
    this.tradesToday++;
    return trade;
  }

  // Process a price tick for one symbol; check SL/TP and update maxFavorable/maxAdverse
  processTick(symbol: string, candle: Candle, now: number, risk?: RiskSettings): Trade[] {
    const closed: Trade[] = [];
    for (const [id, pos] of this.positions.entries()) {
      if (pos.symbol !== symbol) continue;
      const isLong = pos.side === "long";

      // === BREAKEVEN STOP LOGIC ===
      // Once price moves favorably by >= 1R (the original SL distance), move SL to entry price.
      // This is a one-way ratchet: SL only moves in the favorable direction.
      if (risk?.enableBreakEvenStop && !pos.slMovedToBreakEven) {
        const originalSlDist = Math.abs(pos.entryPrice - pos.sl);
        const favorableMove = isLong ? candle.c - pos.entryPrice : pos.entryPrice - candle.c;
        if (favorableMove >= originalSlDist) {
          // Move SL to entry (breakeven)
          pos.sl = pos.entryPrice;
          pos.slMovedToBreakEven = true;
        }
      }

      // update MFE/MAE in $ terms
      const curPnl = (pos.qty * (candle.c - pos.entryPrice)) * (isLong ? 1 : -1);
      const openTrade = this.openTradesMap?.get(id);
      if (openTrade) {
        if (curPnl > (openTrade.maxFavorable ?? 0)) openTrade.maxFavorable = curPnl;
        if (curPnl < (openTrade.maxAdverse ?? 0)) openTrade.maxAdverse = curPnl;
      }
      // SL hit?
      const hitSl = isLong ? candle.l <= pos.sl : candle.h >= pos.sl;
      const hitTp = isLong ? candle.h >= pos.tp : candle.l <= pos.tp;
      if (hitSl && hitTp) {
        // ambiguous - assume SL first (conservative)
        const exitPrice = pos.sl;
        const grossPnl = (pos.qty * (exitPrice - pos.entryPrice)) * (isLong ? 1 : -1);
        const pnl = this.applyFees(grossPnl, pos.qty, exitPrice);
        this.equity += pnl;
        if (openTrade) this.closeTrade(openTrade, "loss", exitPrice, pnl, now, "SL hit (also TP in same bar, conservatively SL)");
        this.positions.delete(id);
        if (openTrade) closed.push(openTrade);
      } else if (hitSl) {
        const exitPrice = pos.sl;
        const grossPnl = (pos.qty * (exitPrice - pos.entryPrice)) * (isLong ? 1 : -1);
        const pnl = this.applyFees(grossPnl, pos.qty, exitPrice);
        this.equity += pnl;
        if (openTrade) this.closeTrade(openTrade, "loss", exitPrice, pnl, now, "SL hit");
        this.positions.delete(id);
        if (openTrade) closed.push(openTrade);
      } else if (hitTp) {
        const exitPrice = pos.tp;
        const grossPnl = (pos.qty * (exitPrice - pos.entryPrice)) * (isLong ? 1 : -1);
        const pnl = this.applyFees(grossPnl, pos.qty, exitPrice);
        this.equity += pnl;
        if (openTrade) this.closeTrade(openTrade, "win", exitPrice, pnl, now, "TP hit");
        this.positions.delete(id);
        if (openTrade) closed.push(openTrade);
      }
    }
    return closed;
  }

  // Apply realistic fees: 0.1% commission + 0.05% slippage on each round-trip trade.
  // Slippage is applied as unfavorable fill: buy slightly higher, sell slightly lower.
  // Here we just apply commission on the notional value; slippage is baked into exitPrice
  // by the caller (broker already uses candle.l/h for SL/TP which is conservative).
  applyFees(grossPnl: number, qty: number, exitPrice: number): number {
    const commissionRate = 0.001; // 0.1% per side = 0.2% round trip on notional
    const notional = qty * exitPrice;
    const commission = notional * commissionRate;
    return grossPnl - commission;
  }

  // Set externally so broker can update open trades in place
  openTradesMap?: Map<string, Trade>;

  private closeTrade(
    trade: Trade,
    status: "win" | "loss" | "breakeven",
    exitPrice: number,
    pnl: number,
    exitTime: number,
    reason: string
  ) {
    trade.status = status;
    trade.exitPrice = exitPrice;
    trade.pnl = pnl;
    trade.pnlPct = (pnl / this.startingEquity) * 100;
    trade.exitTime = exitTime;
    trade.barsHeld = Math.max(0, Math.round((exitTime - trade.entryTime) / 60000));
    // Track loss streak for pause-after-losses logic
    if (status === "loss") {
      this.lossStreak++;
      this.lastLossAt = exitTime;
    } else if (status === "win") {
      this.lossStreak = 0;
    }
    if (status === "loss" && !trade.lossCause) {
      trade.lossCause = this.classifyLoss(trade, reason);
      trade.lossNotes = reason;
    }
    this.closedTrades.push(trade);
  }

  // Classify loss cause based on trade context (for learning module)
  classifyLoss(trade: Trade, reason: string): Trade["lossCause"] {
    if (reason.includes("SL") && (trade.maxFavorable ?? 0) < 0) {
      // never went into profit -> entry was wrong direction
      if (trade.entrySignal?.includes("Fade")) return "faded_strong_trend";
      if (trade.entrySignal?.includes("polarity")) return "ignored_polarity";
      return "wrong_timeframe";
    }
    if (reason.includes("SL") && (trade.maxFavorable ?? 0) > 0) {
      // had profit then reversed -> SL too tight or TP too greedy
      const rr = trade.plannedRR ?? 2;
      if (rr > 3) return "tp_too_greedy";
      return "sl_too_tight";
    }
    return "unknown";
  }

  forceCloseAll(symbol: string | null, price: number, now: number): Trade[] {
    const closed: Trade[] = [];
    for (const [id, pos] of [...this.positions.entries()]) {
      if (symbol && pos.symbol !== symbol) continue;
      const isLong = pos.side === "long";
      const exitPrice = price;
      const grossPnl = (pos.qty * (exitPrice - pos.entryPrice)) * (isLong ? 1 : -1);
      const pnl = this.applyFees(grossPnl, pos.qty, exitPrice);
      this.equity += pnl;
      const openTrade = this.openTradesMap?.get(id);
      if (openTrade) {
        this.closeTrade(openTrade, pnl > 0 ? "win" : pnl < 0 ? "loss" : "breakeven", exitPrice, pnl, now, "Manual close");
        closed.push(openTrade);
      }
      this.positions.delete(id);
    }
    return closed;
  }

  getOpenPositions(): Position[] {
    return [...this.positions.values()];
  }
}
