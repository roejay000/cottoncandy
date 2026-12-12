# AutoTrader Pro — trades history fix

Replace these files in your project:

- `lib/store.ts`
- `app/api/trades/route.ts`
- `app/api/trades/export/route.ts`

The update:
- Refreshes Supabase trade history before serving the trades API and CSV export.
- Merges cloud and local trades by ID rather than replacing local trades.
- Returns `count` and a source indicator from `/api/trades`.
- Disables caching on the trades API response.

After deployment, test:
1. Open `/api/trades` directly.
2. Confirm the JSON contains `count: 2` (or the current number of records) and a matching `trades` array.
3. Refresh the dashboard and Trade Journal.

This patch does not create trades or change bot entry/exit rules. It only changes trade-history loading and merging.
