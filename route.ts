import { NextResponse } from "next/server";
import { runBacktest } from "@/lib/backtest";
import { getState } from "@/lib/store";
import { StrategyId, TimeFrame } from "@/lib/types";

export const dynamic = "force-dynamic";

// POST { symbol, strategyId, tf, days }
export async function POST(req: Request) {
  const body = await req.json();
  const s = getState();
  const strategy = s.strategies.find((x) => x.id === body.strategyId);
  if (!strategy) return NextResponse.json({ error: "Unknown strategy" }, { status: 400 });

  const days = body.days ?? 90;
  const tf = (body.tf ?? "15m") as TimeFrame;
  const now = Date.now();
  const start = now - days * 86400000;

  const result = await runBacktest({
    symbol: body.symbol ?? "BTC",
    strategyId: body.strategyId as StrategyId,
    tf,
    startDate: start,
    endDate: now,
    risk: s.risk,
    adjustments: strategy.adjustments,
  });
  return NextResponse.json({ result });
}
