# AutoTrader Pro — durable trade-history patch

This patch preserves the existing paper-trading engine and adds a durable Supabase trade journal with confirmed writes.

## Files to replace
- `lib/supabase.ts`
- `lib/store.ts`
- `lib/bot.ts`
- `app/api/trades/route.ts`
- `app/api/stats/route.ts`
- `app/api/reset/route.ts`

Keep the existing `lib/types.ts`, `lib/broker.ts`, market, strategy and UI component files unchanged.

## Supabase setup
1. Open your Supabase project → SQL Editor.
2. Run `supabase/migrations/202612120001_trade_history.sql`.
3. In your hosting provider's server environment, set:
   - `SUPABASE_URL` = your Supabase project URL
   - `SUPABASE_SERVICE_ROLE_KEY` = the project's service-role/secret key
4. Do NOT use a `NEXT_PUBLIC_` prefix for the service-role key. It must remain server-only.
5. Redeploy the app.

The old `SUPABASE_ANON_KEY` is no longer used by this server-side journal. The migration enables RLS and grants access only to `service_role`.

## What changes
- Bot ticks wait for the queued Supabase upsert to finish before returning.
- New open positions and closed positions are upserted using the stable trade ID.
- `/api/trades` and `/api/stats` refresh from Supabase before returning, which supports fresh server instances.
- Cloud reads merge by trade ID rather than replacing the entire local broker state.
- Database read/write failures are surfaced by the API instead of silently presenting an empty trade history.

## Fresh start
Reset now waits for the Supabase trade-table delete to finish before reporting success. The dashboard no longer auto-prompts to restore an old browser backup after a clean reset. The migration does not import old Structure Scanner shadow trades. It creates/uses the AutoTrader Pro `public.trades` table. If you already have a `public.trades` table with a different schema, inspect it before running the migration; `create table if not exists` will not alter an existing table.

## Validation
After deploy, start paper trading and wait for a qualifying position to open. Then check `/api/trades`:
- `count` should increase when a position opens.
- Its status should be `open` until SL/TP closes it.
- The same ID should later show `win`, `loss`, or `breakeven` with exit details.

If `persistence` says `local-only`, the server environment is missing one of the required Supabase variables. Do not treat local-only storage as durable on an ephemeral hosting platform.
