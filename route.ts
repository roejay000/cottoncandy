import { NextResponse } from "next/server";
import { getAllTrades, syncFromSupabase } from "@/lib/store";

export const dynamic = "force-dynamic";

// GET /api/trades/export — download trade journal as CSV
export async function GET() {
  await syncFromSupabase();
  const trades = getAllTrades();
  const header = [
    "id", "symbol", "side", "strategy", "status",
    "entry_time", "entry_price", "exit_time", "exit_price",
    "qty", "sl", "tp", "pnl", "pnl_pct", "risk_pct",
    "tf", "loss_cause", "loss_notes", "bars_held",
    "max_favorable", "max_adverse", "entry_signal"
  ];
  const rows = trades.map((t) => [
    t.id, t.symbol, t.side, t.strategyId, t.status,
    new Date(t.entryTime).toISOString(), t.entryPrice,
    t.exitTime ? new Date(t.exitTime).toISOString() : "",
    t.exitPrice ?? "",
    t.qty, t.sl, t.tp,
    t.pnl ?? "", t.pnlPct ?? "", t.riskPct,
    t.tf, t.lossCause ?? "", (t.lossNotes ?? "").replace(/,/g, ";").replace(/"/g, "'"),
    t.barsHeld ?? "",
    t.maxFavorable ?? "", t.maxAdverse ?? "",
    (t.entrySignal ?? "").replace(/,/g, ";").replace(/"/g, "'"),
  ]);
  const csv = [header.join(","), ...rows.map((r) => r.join(","))].join("\n");
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="trades-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
