"use client";
import { Candle, Level } from "@/lib/types";
import { TF_COLOR } from "@/lib/types";
import { useMemo } from "react";

interface Props {
  candles: Candle[];
  levels?: Level[];
  height?: number;
}

// Lightweight canvas candlestick chart with white/blue coloring (per trader methodology)
export function CandlestickChart({ candles, levels = [], height = 320 }: Props) {
  const canvasId = useMemo(() => "chart-" + Math.random().toString(36).slice(2, 8), []);

  // draw with canvas
  const draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    ctx.clearRect(0, 0, w, h);
    if (candles.length === 0) return;
    const padL = 8, padR = 70, padT = 10, padB = 18;
    const chartW = w - padL - padR;
    const chartH = h - padT - padB;
    const prices = candles.flatMap((c) => [c.h, c.l]);
    if (levels.length) prices.push(...levels.map((l) => l.price));
    const minP = Math.min(...prices);
    const maxP = Math.max(...prices);
    const range = maxP - minP || 1;
    const pad = range * 0.05;
    const lo = minP - pad, hi = maxP + pad;
    const y = (p: number) => padT + ((hi - p) / (hi - lo)) * chartH;
    const cw = chartW / candles.length;
    const bw = Math.max(1, cw * 0.7);

    // grid lines
    ctx.strokeStyle = "#1e2740";
    ctx.lineWidth = 0.5;
    for (let i = 0; i <= 4; i++) {
      const py = padT + (chartH / 4) * i;
      ctx.beginPath(); ctx.moveTo(padL, py); ctx.lineTo(padL + chartW, py); ctx.stroke();
      const p = hi - ((hi - lo) / 4) * i;
      ctx.fillStyle = "#475569";
      ctx.font = "10px ui-monospace, monospace";
      ctx.textAlign = "left";
      ctx.fillText(p.toFixed(2), padL + chartW + 4, py + 3);
    }

    // levels (draw first so candles appear on top)
    for (const lvl of levels) {
      const ly = y(lvl.price);
      if (ly < padT || ly > padT + chartH) continue;
      ctx.strokeStyle = TF_COLOR[lvl.tf] ?? "#888";
      ctx.lineWidth = lvl.type === "origin" ? 1 : 0.8;
      if (lvl.type === "origin") {
        ctx.setLineDash([4, 3]);
      } else {
        ctx.setLineDash([]);
      }
      ctx.beginPath();
      ctx.moveTo(padL, ly);
      ctx.lineTo(padL + chartW, ly);
      ctx.stroke();
      ctx.setLineDash([]);
      // label
      ctx.fillStyle = TF_COLOR[lvl.tf] ?? "#888";
      ctx.font = "9px ui-monospace, monospace";
      ctx.textAlign = "right";
      ctx.fillText(`${lvl.tf} ${lvl.type}`, padL + chartW - 2, ly - 2);
    }

    // candles
    for (let i = 0; i < candles.length; i++) {
      const c = candles[i];
      const x = padL + i * cw + cw / 2;
      const isUp = c.c >= c.o;
      const color = isUp ? "#ffffff" : "#3b82f6";
      // wick
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y(c.h));
      ctx.lineTo(x, y(c.l));
      ctx.stroke();
      // body
      const yO = y(c.o), yC = y(c.c);
      const top = Math.min(yO, yC);
      const bh = Math.max(1, Math.abs(yC - yO));
      ctx.fillStyle = color;
      ctx.fillRect(x - bw / 2, top, bw, bh);
      // outline for white candles (visible on dark bg)
      if (isUp) {
        ctx.strokeStyle = "#cbd5e1";
        ctx.lineWidth = 0.5;
        ctx.strokeRect(x - bw / 2, top, bw, bh);
      }
    }

    // last price line
    if (candles.length > 0) {
      const last = candles[candles.length - 1];
      const ly = y(last.c);
      ctx.strokeStyle = "#3b82f6";
      ctx.lineWidth = 0.8;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(padL, ly);
      ctx.lineTo(padL + chartW, ly);
      ctx.stroke();
      ctx.setLineDash([]);
      // price tag
      ctx.fillStyle = "#3b82f6";
      ctx.fillRect(padL + chartW, ly - 8, padR - 4, 16);
      ctx.fillStyle = "#fff";
      ctx.font = "bold 10px ui-monospace, monospace";
      ctx.textAlign = "left";
      ctx.fillText(last.c.toFixed(2), padL + chartW + 2, ly + 3);
    }
  };

  // useEffect to setup canvas + resize observer
  return (
    <canvas
      id={canvasId}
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
          if (ctx) {
            ctx.scale(dpr, dpr);
            draw(ctx, w, h);
          }
        });
        ro.observe(parent);
      }}
      style={{ width: "100%", height }}
    />
  );
}
