"use client";
import { Trade } from "@/lib/types";
import { fmtUsd, fmtPct, fmtTimeShort } from "@/lib/utils";

interface Props {
  trades: Trade[];
  compact?: boolean;
}

export function TradeTable({ trades, compact = false }: Props) {
  if (trades.length === 0) {
    return <div className="text-center text-xs text-text-muted py-8">No trades yet. Start the bot or run a backtest.</div>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead className="text-text-muted border-b border-border">
          <tr className="text-left">
            <th className="py-2 pr-2">Time</th>
            <th className="pr-2">Symbol</th>
            <th className="pr-2">Side</th>
            <th className="pr-2">Strat</th>
            <th className="pr-2 text-right">Entry</th>
            <th className="pr-2 text-right">SL</th>
            <th className="pr-2 text-right">TP</th>
            <th className="pr-2 text-right">P&L</th>
            {!compact && <th className="pr-2">Status</th>}
            {!compact && <th>Cause</th>}
            {!compact && <th></th>}
          </tr>
        </thead>
        <tbody className="font-mono">
          {trades.map((t) => {
            const pnl = t.pnl ?? 0;
            const pnlTone = t.status === "win" ? "text-pos" : t.status === "loss" ? "text-neg" : "text-text-muted";
            return (
              <tr key={t.id} className="border-b border-border/50 hover:bg-bg-soft/30">
                <td className="py-1.5 pr-2 text-text-muted">{fmtTimeShort(t.entryTime)}</td>
                <td className="pr-2">{t.symbol}</td>
                <td className={`pr-2 ${t.side === "long" ? "text-pos" : "text-neg"}`}>
                  {t.side === "long" ? "LONG" : "SHORT"}
                </td>
                <td className="pr-2 text-text-muted">
                  {t.strategyId === "trader_method" ? "TRADER" : t.strategyId === "ema_cross" ? "EMA" : "VWAP"}
                </td>
                <td className="pr-2 text-right">{t.entryPrice.toFixed(2)}</td>
                <td className="pr-2 text-right text-neg/70">{t.sl.toFixed(2)}</td>
                <td className="pr-2 text-right text-pos/70">{t.tp.toFixed(2)}</td>
                <td className={`pr-2 text-right ${pnlTone}`}>{t.status === "open" ? "—" : fmtUsd(pnl)}</td>
                {!compact && (
                  <td className="pr-2">
                    <span className={`rounded px-1.5 py-0.5 text-[10px] ${
                      t.status === "win" ? "bg-pos/15 text-pos" :
                      t.status === "loss" ? "bg-neg/15 text-neg" :
                      t.status === "open" ? "bg-warn/15 text-warn" :
                      "bg-bg-soft text-text-muted"
                    }`}>
                      {t.status.toUpperCase()}
                    </span>
                  </td>
                )}
                {!compact && <td className="text-text-muted text-[10px]">{t.lossCause ?? "—"}</td>}
                {!compact && (
                  <td>
                    <a href={`/replay?id=${t.id}`} className="text-accent hover:underline text-[10px]">replay</a>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
