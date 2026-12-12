-- AutoTrader Pro durable paper-trade journal.
-- Run this migration once in the Supabase SQL Editor.
-- This app currently uses one server-side paper-trading account (no per-user auth).
-- RLS prevents browser/anon access; only the server service-role key can read/write.

create table if not exists public.trades (
  id text primary key,
  symbol text not null,
  side text not null check (side in ('long', 'short')),
  strategy_id text not null,
  status text not null check (status in ('open', 'win', 'loss', 'breakeven')),
  entry_time timestamptz not null,
  entry_price double precision not null check (entry_price > 0),
  exit_time timestamptz,
  exit_price double precision,
  qty double precision not null check (qty > 0),
  sl double precision not null,
  tp double precision not null,
  risk_pct double precision not null default 1,
  planned_rr double precision not null default 2,
  pnl double precision,
  pnl_pct double precision,
  tf text,
  entry_signal text,
  loss_cause text,
  loss_notes text,
  bars_held integer,
  max_favorable double precision,
  max_adverse double precision,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists trades_status_entry_time_idx on public.trades(status, entry_time desc);
create index if not exists trades_exit_time_idx on public.trades(exit_time desc) where exit_time is not null;

alter table public.trades enable row level security;
revoke all on public.trades from anon, authenticated;
grant all on public.trades to service_role;

create or replace function public.set_trades_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trades_updated_at on public.trades;
create trigger trades_updated_at before update on public.trades
for each row execute function public.set_trades_updated_at();
