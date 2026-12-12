# AutoTrader Pro

A paper-trading bot web app implementing a price-action methodology based on a real day trader's YouTube masterclass. Real market data, realistic fees, automatic risk management, learning from mistakes.

**Live demo**: https://autotrader-pro-x77q.zai-ai.site

## What it does

- **Auto-trades** 5 assets (BTC, ETH, NVDA, AAPL, TSLA) using real market data from Binance (crypto) + Yahoo Finance (stocks)
- **Paper trading only** — simulated broker, real prices, no real money at risk
- **Strategy**: pure price-action — horizontal levels + trend lines, hold/break/origin levels, hard-close confirmation, multi-timeframe cascade (1d → 4h → 1h → 15m → 5m → 3m → 1m)
- **Risk management**: 1% risk per trade, 2% daily DD cap, 2:1 R:R, max 2 concurrent positions, breakeven stop, correlation filter, loss-streak pause
- **Backtest engine**: walk 90 days of real historical data, see win rate / profit factor / max drawdown / per-cause loss breakdown
- **Trade journal**: every trade logged with entry/exit/P&L/SL/TP/loss-cause tag
- **Learning module**: analyzes losing trades by cause and auto-tightens strategy filters
- **Trade replay**: step through any past trade candle-by-candle
- **Browser-side backup**: auto-saves state to localStorage so trade history survives server recycles

## Tech stack

- Next.js 16 (App Router, standalone build)
- TypeScript
- Tailwind CSS
- Canvas-based candlestick chart (no chart library — custom)
- Real market data: Binance public API + Yahoo Finance (no API key needed)
- Optional: Supabase for persistent storage (see below)

## Strategy

Based on a day trader's YouTube video transcript. Key principles implemented:

- **No indicators** (no RSI, MACD, Fibonacci) — only horizontal levels and trend lines on price
- **White/blue candle coloring** (accumulation = white, distribution = blue) — avoids green/red psychological bias
- **Hard-close rule**: a level only "breaks" when the candle BODY closes past it, not just the wick
- **Hold vs Break levels**: break = 2+ same-color candles at swing extreme; hold = opposite-side protection
- **Origin levels (polarity)**: a break level hit 2x with separation becomes a polarity point
- **Time-frame color system**: red=daily, yellow=4H, blue=1H, green=15m, orange=5m, pink=3m, white=1m
- **Always work time frame down**: 1D → 4H → 1H → 15m → 5m → 3m → 1m
- **Combo levels**: nested entries 15m → 5m → 3m → 1m inside one candle
- **Plus-one-minus-one**: time frames target adjacent time frames
- **Master/controller**: highest TF = master direction; controller TF = current ±1

## Local development

```bash
npm install
npm run dev
# open http://localhost:3000
```

## Optional: Supabase for persistent storage

By default, the app saves state to `$DATA_DIR/state.json` (temporary — lost on cloud restart). For permanent trade history persistence, connect a Supabase project:

1. Create a free project at supabase.com
2. Run the SQL in `supabase/schema.sql` in the Supabase SQL editor
3. Set environment variables:
   - `SUPABASE_URL` — your project URL (e.g. `https://xyz.supabase.co`)
   - `SUPABASE_ANON_KEY` — your project's anon/public key

When both env vars are set, the app automatically writes trades to Supabase instead of (or in addition to) the local JSON file.

## Disclaimer

Paper trading only. Simulated fills, simulated money. Not financial advice. The strategy is automated from a discretionary trader's methodology — expect ~40% win rate at 2:1 R:R, profitable but with realistic drawdowns. Do NOT connect real money without months of live paper testing.
