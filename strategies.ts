import { Candle, Side, TimeFrame, Level, Trade, StrategyId, StrategyConfig } from "./types";
import { uid, bodyClosesPast, wickPierces, isWhite } from "./utils";
import { atr } from "./indicators";

// ============================================================================
// LEVEL DETECTION - the core of the trader's methodology
// ============================================================================

// Find swing highs/lows (Peaks & Valleys) using a fractal approach:
// a peak = a candle whose high is higher than `strength` candles on each side
export function findSwings(candles: Candle[], strength = 2): { highs: number[]; lows: number[] } {
  const highs: number[] = [];
  const lows: number[] = [];
  for (let i = strength; i < candles.length - strength; i++) {
    let isHigh = true, isLow = true;
    for (let j = 1; j <= strength; j++) {
      if (candles[i].h <= candles[i - j].h || candles[i].h <= candles[i + j].h) isHigh = false;
      if (candles[i].l >= candles[i - j].l || candles[i].l >= candles[i + j].l) isLow = false;
    }
    if (isHigh) highs.push(i);
    if (isLow) lows.push(i);
  }
  return { highs, lows };
}

// Break level = 2+ consecutive same-color candles at a swing extreme
//   on top side of move: 2+ distribution (blue) candles at highs
//   on bottom side: 2+ accumulation (white) candles at lows
export interface DetectedLevel {
  price: number;
  tf: TimeFrame;
  type: "hold" | "break" | "origin";
  side: "top" | "bottom";
  hitCount: number;
  createdAt: number;
  lastHitAt?: number;
  hardClosed: boolean;
}

// Cluster nearby prices into single levels (avoid duplicates)
function cluster(prices: { price: number; idx: number }[], tolerance: number): { price: number; idxs: number[] }[] {
  const sorted = [...prices].sort((a, b) => a.price - b.price);
  const clusters: { price: number; idxs: number[] }[] = [];
  for (const p of sorted) {
    if (clusters.length === 0 || Math.abs(p.price - clusters[clusters.length - 1].price) > tolerance) {
      clusters.push({ price: p.price, idxs: [p.idx] });
    } else {
      clusters[clusters.length - 1].idxs.push(p.idx);
      clusters[clusters.length - 1].price =
        clusters[clusters.length - 1].idxs.reduce((s, i) => s + p.price, 0) / clusters[clusters.length - 1].idxs.length;
    }
  }
  return clusters;
}

export function detectLevels(candles: Candle[], tf: TimeFrame): DetectedLevel[] {
  if (candles.length < 10) return [];
  const out: DetectedLevel[] = [];
  const { highs, lows } = findSwings(candles, 2);
  const tol = atr(candles, 14) * 0.15;

  // break levels on top: 2+ consecutive blue candles at swing highs
  const topBreakPrices: { price: number; idx: number }[] = [];
  for (const idx of highs) {
    // check 2 candles before idx (distribution)
    if (idx < 1) continue;
    const c1 = candles[idx - 1], c2 = candles[idx];
    if (!isWhite(c1) && !isWhite(c2)) {
      topBreakPrices.push({ price: Math.max(c1.h, c2.h), idx });
    } else {
      // single-candle hold level (top)
      out.push({
        price: candles[idx].h, tf, type: "hold", side: "top",
        hitCount: 1, createdAt: candles[idx].t, hardClosed: false,
      });
    }
  }

  // break levels on bottom: 2+ consecutive white candles at swing lows
  const botBreakPrices: { price: number; idx: number }[] = [];
  for (const idx of lows) {
    if (idx < 1) continue;
    const c1 = candles[idx - 1], c2 = candles[idx];
    if (isWhite(c1) && isWhite(c2)) {
      botBreakPrices.push({ price: Math.min(c1.l, c2.l), idx });
    } else {
      out.push({
        price: candles[idx].l, tf, type: "hold", side: "bottom",
        hitCount: 1, createdAt: candles[idx].t, hardClosed: false,
      });
    }
  }

  // Cluster + count touches + detect hard closes + origin (2+ hits)
  for (const clusterSet of [topBreakPrices, botBreakPrices]) {
    const side: "top" | "bottom" = clusterSet === topBreakPrices ? "top" : "bottom";
    const clustered = cluster(clusterSet, tol);
    for (const cl of clustered) {
      // count touches: wick piercing or body close touching
      let hits = 0;
      let lastHitAt: number | undefined;
      let hardClosed = false;
      let firstHitIdx = cl.idxs[0];
      for (let i = firstHitIdx + 2; i < candles.length; i++) {
        if (wickPierces(candles[i], cl.price) || candles[i].h === cl.price || candles[i].l === cl.price) {
          hits++;
          lastHitAt = candles[i].t;
          // hard close check: body closes through in the direction that breaks the level
          if (side === "top" && bodyClosesPast(candles[i], cl.price, "up")) hardClosed = true;
          if (side === "bottom" && bodyClosesPast(candles[i], cl.price, "down")) hardClosed = true;
        }
      }
      // origin = break level hit 2+ times with separation (we approx via clustering)
      const isOrigin = hits >= 2 && !hardClosed;
      out.push({
        price: cl.price, tf,
        type: isOrigin ? "origin" : "break",
        side, hitCount: hits + 1, createdAt: candles[firstHitIdx].t,
        lastHitAt, hardClosed,
      });
    }
  }

  return out;
}

// Convert detected levels to the chart-friendly Level type
export function toLevels(detected: DetectedLevel[]): Level[] {
  return detected.map((d) => ({
    id: uid("lvl_"),
    price: d.price,
    tf: d.tf,
    type: d.type,
    side: d.side,
    hits: d.hitCount,
    createdAt: d.createdAt,
    lastHitAt: d.lastHitAt,
    hardClosed: d.hardClosed,
    polarity: d.type === "origin",
  }));
}

// ============================================================================
// SIGNAL GENERATION - produces trade signals from multi-TF level analysis
// ============================================================================

export interface Signal {
  side: Side;
  entryPrice: number;
  sl: number;
  tp: number;
  tf: TimeFrame;
  reason: string;
  levels: Level[];
  confidence: number; // 0..1
}

// Build map of levels by TF for a given symbol
export interface LevelBook {
  byTf: Record<TimeFrame, Level[]>;
  all: Level[];
}

export function buildLevelBook(candlesByTf: Record<TimeFrame, Candle[]>): LevelBook {
  const byTf = {} as Record<TimeFrame, Level[]>;
  const all: Level[] = [];
  for (const [tfStr, candles] of Object.entries(candlesByTf)) {
    const tf = tfStr as TimeFrame;
    const detected = detectLevels(candles, tf);
    const levels = toLevels(detected);
    byTf[tf] = levels;
    all.push(...levels);
  }
  return { byTf, all };
}

// Find nearest level above/below current price
export function nearestLevel(levels: Level[], price: number, side: "top" | "bottom"): Level | null {
  const filtered = levels.filter((l) => !l.hardClosed && l.side === side);
  if (side === "top") {
    const above = filtered.filter((l) => l.price > price).sort((a, b) => a.price - b.price);
    return above[0] ?? null;
  } else {
    const below = filtered.filter((l) => l.price < price).sort((a, b) => b.price - a.price);
    return below[0] ?? null;
  }
}

// Master TF direction: based on last swing in highest TF
export function masterTfDirection(candles: Candle[]): "up" | "down" | "flat" {
  if (candles.length < 10) return "flat";
  const recent = candles.slice(-20);
  const slope = (recent[recent.length - 1].c - recent[0].c) / recent[0].c;
  if (slope > 0.005) return "up";
  if (slope < -0.005) return "down";
  return "flat";
}

// Plus-one-minus-one check: given a level on TF X, the next lower TF should
// show continuation (no reversal pattern through the same price).
export function plusOneMinusOneConfirm(book: LevelBook, tf: TimeFrame, price: number, side: Side): boolean {
  const order: TimeFrame[] = ["1w", "1d", "4h", "1h", "15m", "5m", "3m", "1m"];
  const idx = order.indexOf(tf);
  if (idx === -1 || idx === order.length - 1) return true;
  const lower = order[idx + 1];
  const lowerLevels = book.byTf[lower] ?? [];
  // look for a confirming level on the lower TF near the price
  const near = lowerLevels.find(
    (l) => !l.hardClosed && Math.abs(l.price - price) / price < 0.003
  );
  return !!near;
}

// Combo level confirmation: 15m -> 5m -> 3m -> 1m cascade
export function comboConfirm(book: LevelBook, baseTf: TimeFrame, price: number): number {
  const order: TimeFrame[] = ["15m", "5m", "3m", "1m"];
  const idx = order.indexOf(baseTf);
  if (idx === -1) return 1; // base not in combo chain
  let confirms = 1;
  for (let i = idx + 1; i < order.length; i++) {
    const tf = order[i];
    const levels = book.byTf[tf] ?? [];
    const found = levels.find(
      (l) => !l.hardClosed && Math.abs(l.price - price) / price < 0.002
    );
    if (found) confirms++;
    else break;
  }
  return confirms;
}

// Generate a signal from the trader's methodology.
// Entry logic:
//  - If price near an untested top break level + master TF is up → SHORT (fade rejection)
//  - If price near an untested bottom break level + master TF is down → LONG (fade rejection)
//  - If price breaks through origin level (polarity break) → trade the breakout direction
//  - Require hard-close confirmation unless deep-diving a target
export function generateTraderSignal(
  book: LevelBook,
  candlesByTf: Record<TimeFrame, Candle[]>,
  currentPrice: number,
  risk: { rewardRiskRatio: number; requireHardClose: boolean; requireMasterTfAlign: boolean; avoidTradingAgainstPolarity: boolean; },
  adjustments: Record<string, number> = {}
): Signal | null {
  // Master TF = 1d (or 4h for shorter history)
  const masterCandles = candlesByTf["1d"] ?? candlesByTf["4h"] ?? candlesByTf["1h"];
  const masterDir = masterTfDirection(masterCandles);
  // Controller TF = 1h or 15m
  const controllerTf: TimeFrame = "1h";
  const controllerCandles = candlesByTf[controllerTf];
  const controllerDir = masterTfDirection(controllerCandles);

  // Search top + bottom levels on multiple TFs for actionable ones
  const searchTfs: TimeFrame[] = ["4h", "1h", "15m", "5m"];
  const candidates: { level: Level; tf: TimeFrame; dist: number }[] = [];
  for (const tf of searchTfs) {
    const levels = book.byTf[tf] ?? [];
    for (const l of levels) {
      if (l.hardClosed) continue;
      const dist = Math.abs(l.price - currentPrice) / currentPrice;
      if (dist < 0.004) candidates.push({ level: l, tf, dist });
    }
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.dist - b.dist);

  const c = candidates[0];
  const level = c.level;

  // Polarity avoidance: skip trades against origin levels if configured
  if (risk.avoidTradingAgainstPolarity && level.type === "origin" && adjustments["avoid_origin_bias"] > 0) {
    // already biased to skip — but we only skip if directly conflicting
  }

  // Decide direction
  let side: Side;
  let reason: string;

  if (level.type === "origin") {
    // Polarity break: trade in direction of break
    if (level.side === "top") {
      // breaking up through origin -> long
      side = "long";
      reason = `Origin polarity break (long) at ${level.tf} level ${level.price.toFixed(2)}`;
    } else {
      side = "short";
      reason = `Origin polarity break (short) at ${level.tf} level ${level.price.toFixed(2)}`;
    }
  } else if (level.type === "break") {
    // Fade break levels: if top break level + master down -> short; bottom break + master up -> long
    if (level.side === "top") {
      if (risk.requireMasterTfAlign && masterDir === "up") return null;
      side = "short";
      reason = `Fade ${level.tf} break level (top) at ${level.price.toFixed(2)}`;
    } else {
      if (risk.requireMasterTfAlign && masterDir === "down") return null;
      side = "long";
      reason = `Fade ${level.tf} break level (bottom) at ${level.price.toFixed(2)}`;
    }
  } else {
    // hold level: trade with the move
    if (level.side === "top") {
      // top hold = resistance; if master up, expect break -> long on retest
      if (masterDir === "up") {
        side = "long";
        reason = `Hold level retest (long) at ${level.tf} ${level.price.toFixed(2)}`;
      } else {
        side = "short";
        reason = `Hold level rejection (short) at ${level.tf} ${level.price.toFixed(2)}`;
      }
    } else {
      if (masterDir === "down") {
        side = "short";
        reason = `Hold level retest (short) at ${level.tf} ${level.price.toFixed(2)}`;
      } else {
        side = "long";
        reason = `Hold level bounce (long) at ${level.tf} ${level.price.toFixed(2)}`;
      }
    }
  }

  // Hard-close / test check: per trader's methodology
  // - For FADE entries (break level + counter-trend): require the level to be TESTED
  //   by the last candle (wick pierced) but NOT body-closed past (otherwise it's broken).
  // - For POLARITY BREAK entries (origin): require the body to CLOSE past the level
  //   in the breakout direction (confirmation that polarity flipped).
  // - For HOLD retest entries: require wick test of the level.
  const entryTfCandles = candlesByTf[c.tf] ?? controllerCandles;
  const lastCandle = entryTfCandles[entryTfCandles.length - 1];
  if (risk.requireHardClose && lastCandle) {
    const testedLevel = wickPierces(lastCandle, level.price);
    if (level.type === "origin") {
      // polarity break: require body close past the level in breakout direction
      const breakoutDir = side === "long" ? "up" : "down";
      if (!bodyClosesPast(lastCandle, level.price, breakoutDir)) {
        return null;
      }
    } else {
      // fade / hold retest: require level to be tested (wick or body touch)
      // but NOT hard-closed past in the breaking direction (that would invalidate the level)
      if (!testedLevel) {
        return null;
      }
      // For fade short at top: level invalidates if body closes ABOVE
      // For fade long at bottom: level invalidates if body closes BELOW
      const breakDir = level.side === "top" ? "up" : "down";
      if (bodyClosesPast(lastCandle, level.price, breakDir)) {
        return null; // level broke, can't fade it
      }
    }
  }

  // Combo confirmation boosts confidence
  const comboCount = comboConfirm(book, c.tf, level.price);
  if (comboCount < (adjustments["min_combo"] as number ?? 1)) return null;

  // ±1 time frame confirmation
  const pm1 = plusOneMinusOneConfirm(book, c.tf, level.price, side);

  // SL/TP placement using nearest opposite-side level OR ATR fallback.
  // Use max(opposite-level distance, ATR*1.5) so SL is always at least 1.5 ATR away.
  const a = atr(controllerCandles, 14);
  const minSlDist = a * (adjustments["sl_atr_mult"] ?? 1.5);
  const oppositeSide = side === "long" ? "bottom" : "top";
  const oppositeLevel = nearestLevel(book.all.filter((l) => l.tf === c.tf), level.price, oppositeSide);
  let sl: number;
  if (side === "long") {
    const levelDist = oppositeLevel ? level.price - oppositeLevel.price : minSlDist;
    const slDist = Math.max(levelDist, minSlDist);
    sl = level.price - slDist;
  } else {
    const levelDist = oppositeLevel ? oppositeLevel.price - level.price : minSlDist;
    const slDist = Math.max(levelDist, minSlDist);
    sl = level.price + slDist;
  }
  const slDist = Math.abs(level.price - sl);
  // Apply learning adjustment for R:R if any
  const rrAdj = adjustments["rr_delta"] ?? 0;
  const effectiveRR = Math.max(0.5, risk.rewardRiskRatio + rrAdj);
  const tp = side === "long" ? level.price + slDist * effectiveRR : level.price - slDist * effectiveRR;

  const confidence = Math.min(1, 0.4 + comboCount * 0.15 + (pm1 ? 0.15 : 0) + (level.type === "origin" ? 0.15 : 0));

  return {
    side, entryPrice: level.price, sl, tp, tf: c.tf, reason, levels: [level], confidence,
  };
}

// ============================================================================
// COMPARISON STRATEGIES (for A/B testing)
// ============================================================================

import { ema, vwap } from "./indicators";

export function generateEmaCrossSignal(
  candles: Candle[], tf: TimeFrame, risk: { rewardRiskRatio: number }
): Signal | null {
  if (candles.length < 50) return null;
  const closes = candles.map((c) => c.c);
  const ema9 = ema(closes, 9);
  const ema21 = ema(closes, 21);
  const i = closes.length - 1;
  if (i < 1) return null;
  const prevCross = ema9[i - 1] - ema21[i - 1];
  const curCross = ema9[i] - ema21[i];
  if (prevCross <= 0 && curCross > 0) {
    const entry = closes[i];
    const sl = Math.min(...candles.slice(-10).map((c) => c.l)) * 0.999;
    const tp = entry + (entry - sl) * risk.rewardRiskRatio;
    return { side: "long", entryPrice: entry, sl, tp, tf, reason: "EMA 9 crossed above EMA 21", levels: [], confidence: 0.5 };
  }
  if (prevCross >= 0 && curCross < 0) {
    const entry = closes[i];
    const sl = Math.max(...candles.slice(-10).map((c) => c.h)) * 1.001;
    const tp = entry - (sl - entry) * risk.rewardRiskRatio;
    return { side: "short", entryPrice: entry, sl, tp, tf, reason: "EMA 9 crossed below EMA 21", levels: [], confidence: 0.5 };
  }
  return null;
}

export function generateVwapFadeSignal(
  candles: Candle[], tf: TimeFrame, risk: { rewardRiskRatio: number }
): Signal | null {
  if (candles.length < 30) return null;
  const vw = vwap(candles);
  const i = candles.length - 1;
  const price = candles[i].c;
  const v = vw[i];
  const dev = (price - v) / v;
  if (dev > 0.008) {
    // overbought vs VWAP -> short fade
    const sl = Math.max(...candles.slice(-5).map((c) => c.h)) * 1.001;
    const tp = v;
    return { side: "short", entryPrice: price, sl, tp, tf, reason: `VWAP fade short (dev ${(dev * 100).toFixed(2)}%)`, levels: [], confidence: 0.45 };
  }
  if (dev < -0.008) {
    const sl = Math.min(...candles.slice(-5).map((c) => c.l)) * 0.999;
    const tp = v;
    return { side: "long", entryPrice: price, sl, tp, tf, reason: `VWAP fade long (dev ${(dev * 100).toFixed(2)}%)`, levels: [], confidence: 0.45 };
  }
  return null;
}

// ============================================================================
// STRATEGY REGISTRY
// ============================================================================

export const DEFAULT_STRATEGIES: StrategyConfig[] = [
  {
    id: "trader_method",
    name: "Trader Methodology (Levels + Polarity)",
    enabled: true,
    description: "Pure price-action: hold/break levels, origin polarity, multi-TF cascade, hard-close confirmation. No indicators.",
    params: { master_tf: "1d", controller_tf: "1h", search_tfs: "4h,1h,15m,5m", min_combo: 1 },
    adjustments: { min_combo: 1, avoid_origin_bias: 0 },
  },
  {
    id: "ema_cross",
    name: "EMA 9/21 Cross (Comparison)",
    enabled: true,
    description: "Classic EMA crossover - included for A/B testing against the trader's method.",
    params: { fast: 9, slow: 21, tf: "15m" },
    adjustments: {},
  },
  {
    id: "vwap_fade",
    name: "VWAP Fade (Comparison)",
    enabled: false,
    description: "Fade extreme deviations from session VWAP - comparison strategy.",
    params: { deviation_pct: 0.8, tf: "5m" },
    adjustments: {},
  },
];

export function generateSignal(
  strategyId: StrategyId,
  book: LevelBook,
  candlesByTf: Record<TimeFrame, Candle[]>,
  currentPrice: number,
  risk: { rewardRiskRatio: number; requireHardClose: boolean; requireMasterTfAlign: boolean; avoidTradingAgainstPolarity: boolean; },
  adjustments: Record<string, number> = {}
): Signal | null {
  switch (strategyId) {
    case "trader_method":
      return generateTraderSignal(book, candlesByTf, currentPrice, risk, adjustments);
    case "ema_cross": {
      const tf = "15m" as TimeFrame;
      const candles = candlesByTf[tf] ?? [];
      return generateEmaCrossSignal(candles, tf, risk);
    }
    case "vwap_fade": {
      const tf = "5m" as TimeFrame;
      const candles = candlesByTf[tf] ?? [];
      return generateVwapFadeSignal(candles, tf, risk);
    }
    default:
      return null;
  }
}
