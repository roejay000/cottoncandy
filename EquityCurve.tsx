"use client";
import { Trade } from "@/lib/types";

interface Props {
  trades: Trade[];
  startingEquity: number;
  height?: number;
}

// Equity curve from trade P&L - drawn on canvas
export function EquityCurve({ trades, startingEquity, height = 180 }: Props) {
  const sorted = [...trades].filter((t) => t.status !== "open").sort((a, b) => (a.exitTime ?? 0) - (b.exitTime ?? 0));
  // build cumulative equity
  let eq = startingEquity;
  const points: { t: number; eq: number }[] = [{ t: sorted[0]?.exitTime ?? Date.now(), eq }];
  for (const t of sorted) {
    eq += t.pnl ?? 0;
    points.push({ t: t.exitTime ?? 0, eq });
  }
  if (points.length < 2) {
    return <div className="text-center text-xs text-text-muted py-8">No closed trades yet</div>;
  }

  return (
    <canvas
      ref={(node) => {
        if (!node) return;
        const dpr = window.devicePixelRatio || 1;
        const parent = node.parentElement;
        if (!parent) return;
        const ro = new ResizeObserver(() => {
          const w = parent.clientWidth;
          const h = height;
          node.width = w * dpr;
          node.height = h * dpr;
          node.style.width = w + "px";
          node.style.height = h + "px";
          const ctx = node.getContext("2d");
          if (!ctx) return;
          ctx.scale(dpr, dpr);
          ctx.clearRect(0, 0, w, h);
          const padL = 8, padR = 50, padT = 8, padB = 16;
          const cw = w - padL - padR;
          const ch = h - padT - padB;
          const eqs = points.map((p) => p.eq);
          const minEq = Math.min(...eqs, startingEquity);
          const maxEq = Math.max(...eqs, startingEquity);
          const range = maxEq - minEq || 1;
          const pad = range * 0.1;
          const lo = minEq - pad, hi = maxEq + pad;
          const x = (i: number) => padL + (i / (points.length - 1)) * cw;
          const y = (v: number) => padT + ((hi - v) / (hi - lo)) * ch;
          // baseline
          ctx.strokeStyle = "#1e2740";
          ctx.lineWidth = 0.5;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(padL, y(startingEquity));
          ctx.lineTo(padL + cw, y(startingEquity));
          ctx.stroke();
          ctx.setLineDash([]);
          // line
          ctx.strokeStyle = eq >= startingEquity ? "#10b981" : "#ef4444";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          for (let i = 0; i < points.length; i++) {
            if (i === 0) ctx.moveTo(x(i), y(points[i].eq));
            else ctx.lineTo(x(i), y(points[i].eq));
          }
          ctx.stroke();
          // area
          ctx.lineTo(x(points.length - 1), y(lo));
          ctx.lineTo(x(0), y(lo));
          ctx.closePath();
          ctx.fillStyle = eq >= startingEquity ? "rgba(16,185,129,0.15)" : "rgba(239,68,68,0.15)";
          ctx.fill();
          // y labels
          ctx.fillStyle = "#475569";
          ctx.font = "9px ui-monospace, monospace";
          ctx.textAlign = "left";
          ctx.fillText(`$${maxEq.toFixed(0)}`, padL + cw + 4, padT + 4);
          ctx.fillText(`$${minEq.toFixed(0)}`, padL + cw + 4, padT + ch);
        });
        ro.observe(parent);
      }}
      style={{ width: "100%", height }}
    />
  );
}
