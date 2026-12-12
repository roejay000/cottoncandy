import { NextResponse } from "next/server";
import { getAllTrades, isCloudPersistenceConfigured, syncFromSupabase } from "@/lib/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const csvCell = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;

export async function GET() {
  try {
    if (isCloudPersistenceConfigured()) await syncFromSupabase();
    const trades = getAllTrades();
    const header = ["id", "symbol", "side", "strategy", "status", "entry_time", "entry_price", "exit_time", "exit_price", "qty", "sl", "tp", "pnl", "pnl_pct", "risk_pct", "tf", "loss_cause", "loss_notes", "bars_held", "max_favorable", "max_adverse", "entry_signal"];
    const rows = trades.map((t) => [
      t.id, t.symbol, t.side, t.strategyId, t.status,
      new Date(t.entryTime).toISOString(), t.entryPrice,
      t.exitTime ? new Date(t.exitTime).toISOString() : "", t.exitPrice ?? "",
      t.qty, t.sl, t.tp, t.pnl ?? "", t.pnlPct ?? "", t.riskPct,
      t.tf, t.lossCause ?? "", t.lossNotes ?? "", t.barsHeld ?? "",
      t.maxFavorable ?? "", t.maxAdverse ?? "", t.entrySignal ?? "",
    ]);
    const csv = [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
    return new NextResponse(csv, { headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="autotrader-trades-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    }});
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: "Trade export failed", detail: message }, { status: 503 });
  }
}
