import { Candle } from "./types";

// Classic indicators - kept for comparison strategies & statistical filtering.
// The trader's methodology does NOT use these as primary signals.

export function ema(values: number[], period: number): number[] {
  const k = 2 / (period + 1);
  const out: number[] = [];
  let prev = values[0] ?? 0;
  for (let i = 0; i < values.length; i++) {
    prev = i === 0 ? values[0] : values[i] * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

export function rsi(candles: Candle[], period = 14): number[] {
  const closes = candles.map((c) => c.c);
  const out: number[] = new Array(candles.length).fill(50);
  if (candles.length < period + 1) return out;
  let gains = 0, losses = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) gains += d; else losses -= d;
  }
  let avgGain = gains / period, avgLoss = losses / period;
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    const g = d > 0 ? d : 0, l = d < 0 ? -d : 0;
    avgGain = (avgGain * (period - 1) + g) / period;
    avgLoss = (avgLoss * (period - 1) + l) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

export function vwap(candles: Candle[], lookback?: number): number[] {
  // session VWAP - reset each "day" boundary (1440 minutes)
  const out: number[] = [];
  let cumPV = 0, cumV = 0;
  let dayBucket = -1;
  const start = candles.length > 0 ? candles[0].t : 0;
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const day = Math.floor((c.t - start) / (1000 * 60 * 60 * 24));
    if (day !== dayBucket) {
      dayBucket = day;
      cumPV = 0;
      cumV = 0;
    }
    const tp = (c.h + c.l + c.c) / 3;
    cumPV += tp * c.v;
    cumV += c.v;
    out.push(cumV > 0 ? cumPV / cumV : c.c);
  }
  if (lookback) {
    // sliding window variant
    const out2: number[] = [];
    for (let i = 0; i < candles.length; i++) {
      const start = Math.max(0, i - lookback + 1);
      let pv = 0, v = 0;
      for (let j = start; j <= i; j++) {
        const c = candles[j];
        pv += ((c.h + c.l + c.c) / 3) * c.v;
        v += c.v;
      }
      out2.push(v > 0 ? pv / v : candles[i].c);
    }
    return out2;
  }
  return out;
}

export function atr(candles: Candle[], period = 14): number {
  if (candles.length < 2) return 0;
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i], p = candles[i - 1];
    trs.push(Math.max(c.h - c.l, Math.abs(c.h - p.c), Math.abs(c.l - p.c)));
  }
  const slice = trs.slice(-period);
  return slice.reduce((a, b) => a + b, 0) / slice.length;
}

export function stdDev(values: number[], period: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < values.length; i++) {
    if (i < period - 1) { out.push(0); continue; }
    const slice = values.slice(i - period + 1, i + 1);
    const mean = slice.reduce((a, b) => a + b, 0) / period;
    const variance = slice.reduce((a, b) => a + (b - mean) ** 2, 0) / period;
    out.push(Math.sqrt(variance));
  }
  return out;
}
