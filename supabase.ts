import { createClient, SupabaseClient } from "@supabase/supabase-js";

// Supabase client — initialized lazily from env vars.
// Requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY on the server.
// Without both, the app falls back to local JSON persistence (not durable on ephemeral hosts).

const SUPABASE_URL = process.env.SUPABASE_URL || "";
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
// Server-only key. Never expose this through NEXT_PUBLIC_* variables.

let client: SupabaseClient | null = null;
let initAttempted = false;

export function isSupabaseConfigured(): boolean {
  return SUPABASE_URL.length > 0 && SUPABASE_SERVICE_ROLE_KEY.length > 0;
}

export function getSupabase(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!client && !initAttempted) {
    try {
      client = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      console.log("[supabase] client initialized for", SUPABASE_URL);
    } catch (e) {
      console.error("[supabase] init failed:", e);
    }
    initAttempted = true;
  }
  return client;
}

// Row shape in Supabase — matches schema.sql
export interface TradeRow {
  id: string;
  symbol: string;
  side: "long" | "short";
  strategy_id: string;
  status: "open" | "win" | "loss" | "breakeven";
  entry_time: string;
  entry_price: number;
  exit_time: string | null;
  exit_price: number | null;
  qty: number;
  sl: number;
  tp: number;
  risk_pct: number;
  planned_rr: number;
  pnl: number | null;
  pnl_pct: number | null;
  tf: string | null;
  entry_signal: string | null;
  loss_cause: string | null;
  loss_notes: string | null;
  bars_held: number | null;
  max_favorable: number | null;
  max_adverse: number | null;
}

// Convert a Trade (app type) to a Supabase row
export function toRow(t: any): TradeRow {
  return {
    id: t.id,
    symbol: t.symbol,
    side: t.side,
    strategy_id: t.strategyId,
    status: t.status,
    entry_time: new Date(t.entryTime).toISOString(),
    entry_price: t.entryPrice,
    exit_time: t.exitTime ? new Date(t.exitTime).toISOString() : null,
    exit_price: t.exitPrice ?? null,
    qty: t.qty,
    sl: t.sl,
    tp: t.tp,
    risk_pct: t.riskPct,
    planned_rr: t.plannedRR,
    pnl: t.pnl ?? null,
    pnl_pct: t.pnlPct ?? null,
    tf: t.tf ?? null,
    entry_signal: t.entrySignal ?? null,
    loss_cause: t.lossCause ?? null,
    loss_notes: t.lossNotes ?? null,
    bars_held: t.barsHeld ?? null,
    max_favorable: t.maxFavorable ?? null,
    max_adverse: t.maxAdverse ?? null,
  };
}

// Convert a Supabase row back to a Trade
export function fromRow(r: TradeRow): any {
  return {
    id: r.id,
    symbol: r.symbol,
    side: r.side,
    strategyId: r.strategy_id,
    status: r.status,
    entryTime: new Date(r.entry_time).getTime(),
    entryPrice: r.entry_price,
    exitTime: r.exit_time ? new Date(r.exit_time).getTime() : undefined,
    exitPrice: r.exit_price ?? undefined,
    qty: r.qty,
    sl: r.sl,
    tp: r.tp,
    riskPct: r.risk_pct,
    plannedRR: r.planned_rr,
    pnl: r.pnl ?? undefined,
    pnlPct: r.pnl_pct ?? undefined,
    tf: r.tf ?? undefined,
    entrySignal: r.entry_signal ?? undefined,
    lossCause: r.loss_cause ?? undefined,
    lossNotes: r.loss_notes ?? undefined,
    barsHeld: r.bars_held ?? undefined,
    maxFavorable: r.max_favorable ?? undefined,
    maxAdverse: r.max_adverse ?? undefined,
  };
}
