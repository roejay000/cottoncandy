"use client";

interface Props {
  dailyPnl: { date: string; pnl: number; trades: number }[];
  height?: number;
}

// Daily P&L bar chart - drawn on canvas
export function DailyPnlChart({ dailyPnl, height = 140 }: Props) {
  if (!dailyPnl || dailyPnl.length === 0) {
    return <div className="text-center text-xs text-text-muted py-8">No data yet</div>;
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
          const padL = 50, padR = 8, padT = 8, padB = 22;
          const cw = w - padL - padR;
          const ch = h - padT - padB;
          const pnls = dailyPnl.map((d) => d.pnl);
          const maxAbs = Math.max(1, ...pnls.map((p) => Math.abs(p)));
          const lo = -maxAbs, hi = maxAbs;
          const y = (v: number) => padT + ((hi - v) / (hi - lo)) * ch;
          const zeroY = y(0);
          // baseline
          ctx.strokeStyle = "#1e2740";
          ctx.lineWidth = 0.5;
          ctx.beginPath();
          ctx.moveTo(padL, zeroY);
          ctx.lineTo(padL + cw, zeroY);
          ctx.stroke();
          // bars
          const bw = cw / dailyPnl.length;
          for (let i = 0; i < dailyPnl.length; i++) {
            const d = dailyPnl[i];
            const x = padL + i * bw + bw * 0.15;
            const barW = bw * 0.7;
            const barH = Math.abs((d.pnl / maxAbs) * (ch / 2));
            const barY = d.pnl >= 0 ? zeroY - barH : zeroY;
            ctx.fillStyle = d.pnl > 0 ? "#10b981" : d.pnl < 0 ? "#ef4444" : "#475569";
            ctx.fillRect(x, barY, barW, barH);
            // date label (every other bar)
            if (i % 2 === 0) {
              ctx.fillStyle = "#475569";
              ctx.font = "9px ui-monospace, monospace";
              ctx.textAlign = "center";
              const dateLabel = d.date.slice(5); // MM-DD
              ctx.fillText(dateLabel, x + barW / 2, padT + ch + 12);
            }
            // trades count above/below bar
            if (d.trades > 0) {
              ctx.fillStyle = "#94a3b8";
              ctx.font = "8px ui-monospace, monospace";
              ctx.textAlign = "center";
              const label = `${d.trades}`;
              const labelY = d.pnl >= 0 ? barY - 4 : barY + barH + 8;
              ctx.fillText(label, x + barW / 2, labelY);
            }
          }
          // y-axis labels
          ctx.fillStyle = "#475569";
          ctx.font = "9px ui-monospace, monospace";
          ctx.textAlign = "left";
          ctx.fillText(`+$${maxAbs.toFixed(0)}`, 4, padT + 4);
          ctx.fillText(`$0`, 4, zeroY + 3);
          ctx.fillText(`-$${maxAbs.toFixed(0)}`, 4, padT + ch);
        });
        ro.observe(parent);
      }}
      style={{ width: "100%", height }}
    />
  );
}
