import { Candle, CandleSeries, TimeFrame, TF_MINUTES } from "./types";

// ============================================================================
// Real market data: Yahoo Finance (stocks) + Binance public API (crypto)
// No API key required. 60-second cache TTL for live data.
// ============================================================================

export interface SymbolDef {
  symbol: string;
  name: string;
  source: "yahoo" | "binance";
  // For binance: the trading pair symbol e.g. BTCUSDT
  // For yahoo: the ticker e.g. NVDA
  ticker: string;
  // Approximate price used only for fallback error display
  fallbackPrice: number;
}

export const SYMBOLS: SymbolDef[] = [
  { symbol: "BTC",  name: "Bitcoin",   source: "binance", ticker: "BTCUSDT",  fallbackPrice: 95000 },
  { symbol: "ETH",  name: "Ethereum",  source: "binance", ticker: "ETHUSDT",  fallbackPrice: 3500 },
  { symbol: "NVDA", name: "Nvidia",    source: "yahoo",   ticker: "NVDA",     fallbackPrice: 125 },
  { symbol: "AAPL", name: "Apple",     source: "yahoo",   ticker: "AAPL",     fallbackPrice: 225 },
  { symbol: "TSLA", name: "Tesla",     source: "yahoo",   ticker: "TSLA",     fallbackPrice: 240 },
];

export function getSymbolDef(symbol: string): SymbolDef {
  return SYMBOLS.find((s) => s.symbol === symbol) ?? SYMBOLS[0];
}

// ============================================================================
// Time frame mapping
// ============================================================================

// Yahoo Finance interval values
const YAHOO_TF: Partial<Record<TimeFrame, string>> = {
  "1m": "1m", "5m": "5m", "15m": "15m", "1h": "60m", "1d": "1d", "1w": "1wk",
};
// 3m and 4h not supported by Yahoo - we aggregate from 1m and 1h respectively.

// Binance interval values
const BINANCE_TF: Record<TimeFrame, string> = {
  "1m": "1m", "3m": "3m", "5m": "5m", "15m": "15m", "1h": "1h", "4h": "4h",
  "1d": "1d", "1w": "1w",
};

// Yahoo range mapping for historical data
function yahooRange(days: number): string {
  if (days <= 30) return "1mo";
  if (days <= 90) return "3mo";
  if (days <= 180) return "6mo";
  if (days <= 365) return "1y";
  if (days <= 730) return "2y";
  return "5y";
}

// ============================================================================
// Fetch helpers
// ============================================================================

const UA = "Mozilla/5.0 (compatible; AutoTraderPro/1.0)";

async function fetchYahoo(def: SymbolDef, tf: TimeFrame, days: number): Promise<Candle[]> {
  // If TF not directly supported by Yahoo, fetch the smaller base TF and aggregate
  let baseTf: TimeFrame = tf;
  let needAggregate = false;
  if (!YAHOO_TF[tf]) {
    if (tf === "3m") { baseTf = "1m"; needAggregate = true; }
    else if (tf === "4h") { baseTf = "1h"; needAggregate = true; }
    else throw new Error(`Yahoo does not support TF ${tf}`);
  }
  const interval = YAHOO_TF[baseTf]!;
  const range = yahooRange(needAggregate ? days : days);
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${def.ticker}?interval=${interval}&range=${range}`;
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`Yahoo ${def.ticker} HTTP ${res.status}`);
  const data = await res.json();
  const result = data?.chart?.result?.[0];
  if (!result) throw new Error(`Yahoo ${def.ticker}: no result`);
  const ts: number[] = result.timestamp ?? [];
  const q = result.indicators?.quote?.[0] ?? {};
  const candles: Candle[] = [];
  for (let i = 0; i < ts.length; i++) {
    const o = q.open?.[i], h = q.high?.[i], l = q.low?.[i], c = q.close?.[i], v = q.volume?.[i];
    if (o == null || h == null || l == null || c == null) continue;
    candles.push({ t: ts[i] * 1000, o, h, l, c, v: v ?? 0 });
  }
  return needAggregate ? aggregate(candles, tf) : candles;
}

async function fetchBinance(def: SymbolDef, tf: TimeFrame, days: number): Promise<Candle[]> {
  const interval = BINANCE_TF[tf];
  // Binance max limit is 1000 per request; for longer history, paginate
  const tfMin = TF_MINUTES[tf];
  const totalNeeded = Math.ceil((days * 1440) / tfMin);
  const maxPerReq = 1000;
  const requests = Math.min(10, Math.ceil(totalNeeded / maxPerReq));
  const allCandles: Candle[] = [];
  let endTime: number | undefined = undefined;
  for (let r = 0; r < requests; r++) {
    let url = `https://api.binance.com/api/v3/klines?symbol=${def.ticker}&interval=${interval}&limit=${maxPerReq}`;
    if (endTime) url += `&endTime=${endTime}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Binance ${def.ticker} HTTP ${res.status}`);
    const rows: any[][] = await res.json();
    if (rows.length === 0) break;
    const candles: Candle[] = rows.map((row) => ({
      t: row[0],
      o: parseFloat(row[1]),
      h: parseFloat(row[2]),
      l: parseFloat(row[3]),
      c: parseFloat(row[4]),
      v: parseFloat(row[5]),
    }));
    // Prepend older candles
    allCandles.unshift(...candles);
    // Set endTime to the oldest candle in this batch, minus 1ms, for next pagination
    endTime = candles[0].t - 1;
    if (candles.length < maxPerReq) break;
  }
  return allCandles;
}

// ============================================================================
// Aggregation (aggregate 1m → 3m, 1h → 4h, etc.)
// ============================================================================

export function aggregate(candles: Candle[], tf: TimeFrame): Candle[] {
  if (candles.length === 0) return [];
  const minPerBucket = TF_MINUTES[tf];
  const bucketMs = minPerBucket * 60 * 1000;
  const out: Candle[] = [];
  let bucket: Candle | null = null;
  let bucketStart = 0;
  for (const c of candles) {
    const bs = Math.floor(c.t / bucketMs) * bucketMs;
    if (bucket === null || bs !== bucketStart) {
      if (bucket) out.push(bucket);
      bucket = { t: bs, o: c.o, h: c.h, l: c.l, c: c.c, v: c.v };
      bucketStart = bs;
    } else {
      bucket.h = Math.max(bucket.h, c.h);
      bucket.l = Math.min(bucket.l, c.l);
      bucket.c = c.c;
      bucket.v += c.v;
    }
  }
  if (bucket) out.push(bucket);
  return out;
}

// ============================================================================
// Cache
// ============================================================================

interface CacheEntry {
  key: string;
  candles: Candle[];
  fetchedAt: number;
}
const cache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 60 * 1000; // 60 seconds for live data
const CACHE_TTL_HISTORICAL_MS = 10 * 60 * 1000; // 10 minutes for backtest history

// ============================================================================
// Public API — drop-in replacement for the old simulated market
// ============================================================================

export async function getSeriesAsync(symbol: string, tf: TimeFrame, days = 90): Promise<CandleSeries> {
  const def = getSymbolDef(symbol);
  const key = `${symbol}:${tf}:${days}`;
  const now = Date.now();
  const ttl = days > 5 ? CACHE_TTL_HISTORICAL_MS : CACHE_TTL_MS;
  const cached = cache.get(key);
  if (cached && now - cached.fetchedAt < ttl) {
    return { symbol, tf, candles: cached.candles };
  }
  try {
    const candles = def.source === "yahoo"
      ? await fetchYahoo(def, tf, days)
      : await fetchBinance(def, tf, days);
    cache.set(key, { key, candles, fetchedAt: now });
    return { symbol, tf, candles };
  } catch (e: any) {
    console.error(`market fetch failed for ${symbol} ${tf}:`, e.message);
    // Return cached data even if expired, or empty array
    if (cached) return { symbol, tf, candles: cached.candles };
    return { symbol, tf, candles: [] };
  }
}

// Synchronous version - returns cached data or empty array
// Used by code paths that can't await (legacy compatibility)
export function getSeries(symbol: string, tf: TimeFrame, days = 90): CandleSeries {
  const key = `${symbol}:${tf}:${days}`;
  const cached = cache.get(key);
  if (cached) return { symbol, tf, candles: cached.candles };
  return { symbol, tf, candles: [] };
}

export async function getLiveTailAsync(symbol: string, tf: TimeFrame, count = 200): Promise<{ candles: Candle[]; live: boolean; source: string }> {
  const def = getSymbolDef(symbol);
  const series = await getSeriesAsync(symbol, tf, 5); // last 5 days is plenty for 200 bars
  const candles = series.candles.slice(-count);
  return { candles, live: true, source: def.source };
}

// Refresh the live data for a symbol (called by the bot tick every 60s)
export async function refreshSymbol(symbol: string): Promise<{ ok: boolean; price: number; candles: number; error?: string }> {
  const def = getSymbolDef(symbol);
  try {
    // Refresh 1m data (live tail) and 15m data
    await getSeriesAsync(symbol, "1m", 1);
    await getSeriesAsync(symbol, "15m", 1);
    const series = await getSeriesAsync(symbol, "1m", 1);
    const last = series.candles[series.candles.length - 1];
    if (!last) return { ok: false, price: def.fallbackPrice, candles: 0, error: "no candles returned" };
    return { ok: true, price: last.c, candles: series.candles.length };
  } catch (e: any) {
    return { ok: false, price: def.fallbackPrice, candles: 0, error: e.message };
  }
}

// Get the latest price for a symbol (cached, no network call)
export function getLatestPrice(symbol: string): number {
  const def = getSymbolDef(symbol);
  // Check 1m cache first (most recent)
  const key1m = `${symbol}:1m:1`;
  const cached1m = cache.get(key1m);
  if (cached1m && cached1m.candles.length > 0) {
    return cached1m.candles[cached1m.candles.length - 1].c;
  }
  // Fall back to 15m
  const key15m = `${symbol}:15m:1`;
  const cached15m = cache.get(key15m);
  if (cached15m && cached15m.candles.length > 0) {
    return cached15m.candles[cached15m.candles.length - 1].c;
  }
  return def.fallbackPrice;
}

// Pre-warm cache for a symbol (call at server startup)
export async function prewarmSymbol(symbol: string, days = 90): Promise<void> {
  const tfs: TimeFrame[] = ["1d", "4h", "1h", "15m", "5m", "1m"];
  // Fetch in parallel
  await Promise.all(tfs.map((tf) => getSeriesAsync(symbol, tf, days).catch(() => null)));
}

// Backward compat: get the latest 1m candle (for the bot's tick processing).
// Now returns the last cached 1m candle (real data).
export function getLastCandle(symbol: string, tf: TimeFrame = "1m"): Candle | null {
  const key = `${symbol}:${tf}:1`;
  const cached = cache.get(key);
  if (!cached || cached.candles.length === 0) return null;
  return cached.candles[cached.candles.length - 1];
}
