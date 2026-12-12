-- AutoTrader Pro — Supabase schema
-- Run this in the Supabase SQL editor (Dashboard → SQL → New Query)
-- Safe to re-run (uses IF NOT EXISTS).

-- ============================================================================
-- trades table — one row per trade (open or closed)
-- ============================================================================
create table if not exists public.trades (
  id text primary key,
  symbol text not null,
  side text not null check (side in ('long', 'short')),
  strategy_id text not null,
  status text not null check (status in ('open', 'win', 'loss', 'breakeven')),

  entry_time timestamptz not null,
  entry_price double precision not null,
  exit_time timestamptz,
  exit_price double precision,

  qty double precision not null,
  sl double precision not null,
  tp double precision not null,
  risk_pct double precision not null,
  planned_rr double precision not null,

  pnl double precision,
  pnl_pct double precision,

  tf text,
  entry_signal text,
  loss_cause text,
  loss_notes text,

  bars_held integer,
  max_favorable double precision,
  max_adverse double precision,

  -- when this row was inserted/updated in Supabase (for sync debugging)
  synced_at timestamptz default now()
);

-- Indexes for common queries
create index if not exists trades_symbol_idx on public.trades (symbol);
create index if not exists trades_status_idx on public.trades (status);
create index if not exists trades_strategy_idx on public.trades (strategy_id);
create index if not exists trades_entry_time_idx on public.trades (entry_time desc);
create index if not exists trades_exit_time_idx on public.trades (exit_time desc nulls last);

-- ============================================================================
-- Row-Level Security (RLS)
-- ============================================================================
-- The app uses the anon key (no user auth), so we need permissive policies
-- for anon access. This is fine for a personal paper-trading tracker.
-- If you later add user auth, tighten these policies.

alter table public.trades enable row level security;

-- Allow anonymous read (needed for the dashboard to load trades)
drop policy if exists "anon can select trades" on public.trades;
create policy "anon can select trades"
  on public.trades for select
  to anon
  using (true);

-- Allow anonymous insert
drop policy if exists "anon can insert trades" on public.trades;
create policy "anon can insert trades"
  on public.trades for insert
  to anon
  with check (true);

-- Allow anonymous update (for closing trades)
drop policy if exists "anon can update trades" on public.trades;
create policy "anon can update trades"
  on public.trades for update
  to anon
  using (true)
  with check (true);

-- Allow anonymous delete (for reset)
drop policy if exists "anon can delete trades" on public.trades;
create policy "anon can delete trades"
  on public.trades for delete
  to anon
  using (true);

-- ============================================================================
-- Done. Verify with:
--   select count(*) from trades;
-- ============================================================================
