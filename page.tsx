"use client";
import { useState } from "react";
import { CandlestickChart } from "@/components/charts/CandlestickChart";
import { SYMBOLS } from "@/lib/market";

export default function BacktestPage() {
  const [symbol, setSymbol] = useState("BTC");
  const [strategyId, setStrategyId] = useState("trader_method");
  const [tf, setTf] = useState("15m");
  const [days, setDays] = useState(90);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<any>(null);

  const runBacktest = async () => {
    setRunning(true);
    setProgress(0);
    setResult(null);
    const r = await fetch("/api/backtest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ symbol, strategyId, tf, days }),
    });
    const d = await r.json();
    setResult(d.result);
    setProgress(100);
    setRunning(false);
  };

  const m = result?.metrics;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Backtest</h1>
        <p className="text-sm text-text-muted">Walk historical data bar-by-bar, generate signals, simulate paper trades</p>
      </div>

      <div className="rounded-lg border border-border bg-bg-card p-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <Field label="Symbol">
            <select value={symbol} onChange={(e) => setSymbol(e.target.value)} className="bg-bg border border-border rounded px-2 py-1 text-sm w-full">
              {SYMBOLS.map((s) => <option key={s.symbol} value={s.symbol}>{s.symbol}</option>)}
            </select>
          </Field>
          <Field label="Strategy">
            <select value={strategyId} onChange={(e) => setStrategyId(e.target.value)} className="bg-bg border border-border rounded px-2 py-1 text-sm w-full">
              <option value="trader_method">Trader Methodology</option>
              <option value="ema_cross">EMA 9/21 Cross</option>
              <option value="vwap_fade">VWAP Fade</option>
            </select>
          </Field>
          <Field label="Time Frame">
            <select value={tf} onChange={(e) => setTf(e.target.value)} className="bg-bg border border-border rounded px-2 py-1 text-sm w-full">
              {["1m", "5m", "15m", "1h", "4h", "1d"].map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </Field>
          <Field label="Days Back">
            <select value={days} onChange={(e) => setDays(parseInt(e.target.value))} className="bg-bg border border-border rounded px-2 py-1 text-sm w-full">
              {[30, 90, 180, 365].map((d) => <option key={d} value={d}>{d} days</option>)}
            </select>
          </Field>
          <div className="flex items-end">
            <button
              onClick={runBacktest}
              disabled={running}
              className="bg-accent hover:bg-accent/90 disabled:bg-text-dim text-white rounded px-4 py-1.5 text-sm w-full"
            >
              {running ? "Running..." : "Run Backtest"}
            </button>
          </div>
        </div>
        {running && (
          <div className="mt-3 h-1 bg-bg-soft rounded overflow-hidden">
            <div className="h-full bg-accent transition-all" style={{ width: `${progress}%` }} />
          </div>
        )}
      </div>

      {result && m && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Stat label="Total Trades" value={`${m.totalTrades}`} />
            <Stat label="Win Rate" value={`${m.winRate.toFixed(1)}%`} tone={m.winRate >= 50 ? "pos" : "neg"} />
            <Stat label="Profit Factor" value={m.profitFactor.toFixed(2)} tone={m.profitFactor >= 1 ? "pos" : "neg"} />
            <Stat label="Total Return" value={`${m.totalReturn.toFixed(1)}%`} tone={m.totalReturn >= 0 ? "pos" : "neg"} />
            <Stat label="Max Drawdown" value={`${m.maxDrawdown.toFixed(1)}%`} tone="neg" />
            <Stat label="Avg Win" value={`$${m.avgWin.toFixed(2)}`} tone="pos" />
            <Stat label="Avg Loss" value={`$${m.avgLoss.toFixed(2)}`} tone="neg" />
            <Stat label="Expectancy" value={`$${m.expectancy.toFixed(2)}`} tone={m.expectancy >= 0 ? "pos" : "neg"} />
            <Stat label="Avg Bars Held" value={`${m.avgBarsHeld.toFixed(0)}`} />
            <Stat label="Largest Win" value={`$${m.largestWin.toFixed(2)}`} tone="pos" />
          </div>

          {/* Equity curve */}
          <div className="rounded-lg border border-border bg-bg-card p-4">
            <h3 className="mb-3 text-sm font-semibold">Equity Curve</h3>
            <EquityCurveFromResult points={result.equityCurve} />
          </div>

          {/* Mistakes heatmap */}
          <div className="rounded-lg border border-border bg-bg-card p-4">
            <h3 className="mb-3 text-sm font-semibold">Loss Causes Breakdown</h3>
            {Object.keys(m.lossesByCause).length === 0 ? (
              <div className="text-xs text-text-muted">No losses to analyze.</div>
            ) : (
              <div className="space-y-2">
                {Object.entries(m.lossesByCause)
                  .sort((a: any, b: any) => b[1] - a[1])
                  .map(([cause, count]: any) => {
                    const max = Math.max(...Object.values(m.lossesByCause) as number[]);
                    const pct = (count / max) * 100;
                    return (
                      <div key={cause} className="flex items-center gap-3 text-xs">
                        <div className="w-40 text-text-muted">{cause.replace(/_/g, " ")}</div>
                        <div className="flex-1 h-3 bg-bg-soft rounded overflow-hidden">
                          <div className="h-full bg-neg/70" style={{ width: `${pct}%` }} />
                        </div>
                        <div className="w-6 text-right font-mono">{count}</div>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>

          {/* Trade list */}
          <div className="rounded-lg border border-border bg-bg-card p-4">
            <h3 className="mb-3 text-sm font-semibold">All Backtest Trades ({result.trades.length})</h3>
            <div className="overflow-x-auto max-h-96 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="text-text-muted border-b border-border sticky top-0 bg-bg-card">
                  <tr className="text-left">
                    <th className="py-1 pr-2">#</th>
                    <th className="pr-2">Side</th>
                    <th className="pr-2">Entry</th>
                    <th className="pr-2">Exit</th>
                    <th className="pr-2 text-right">P&L</th>
                    <th className="pr-2">Status</th>
                    <th className="pr-2">Cause</th>
                    <th>Signal</th>
                  </tr>
                </thead>
                <tbody className="font-mono">
                  {result.trades.slice(0, 100).map((t: any, i: number) => (
                    <tr key={t.id} className="border-b border-border/30">
                      <td className="py-1 pr-2 text-text-muted">{i + 1}</td>
                      <td className={`pr-2 ${t.side === "long" ? "text-pos" : "text-neg"}`}>{t.side.toUpperCase()}</td>
                      <td className="pr-2">{t.entryPrice.toFixed(2)}</td>
                      <td className="pr-2">{t.exitPrice?.toFixed(2) ?? "—"}</td>
                      <td className={`pr-2 text-right ${t.pnl > 0 ? "text-pos" : t.pnl < 0 ? "text-neg" : ""}`}>${(t.pnl ?? 0).toFixed(2)}</td>
                      <td className="pr-2">{t.status}</td>
                      <td className="pr-2 text-text-muted text-[10px]">{t.lossCause ?? "—"}</td>
                      <td className="text-text-muted text-[10px] truncate max-w-md">{t.entrySignal}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {!result && !running && (
        <div className="rounded-lg border border-dashed border-border bg-bg-card/50 p-12 text-center">
          <div className="text-text-muted text-sm">
            Pick a symbol, strategy, time frame, and lookback window above, then click <b className="text-text">Run Backtest</b>.
          </div>
          <div className="text-text-dim text-xs mt-2">
            The backtest walks historical candles bar-by-bar, generates signals using the selected strategy,
            opens paper trades with SL/TP, and reports win rate, profit factor, max drawdown, and a per-cause loss breakdown.
          </div>
        </div>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="text-xs text-text-muted block mb-1">{label}</label>
      {children}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "pos" | "neg" }) {
  const c = tone === "pos" ? "text-pos" : tone === "neg" ? "text-neg" : "text-text";
  return (
    <div className="rounded-lg border border-border bg-bg-card p-3">
      <div className="text-xs text-text-muted">{label}</div>
      <div className={`mt-1 text-lg font-mono font-semibold ${c}`}>{value}</div>
    </div>
  );
}

function EquityCurveFromResult({ points }: { points: { t: number; equity: number }[] }) {
  return (
    <canvas
      ref={(node) => {
        if (!node) return;
        const dpr = window.devicePixelRatio || 1;
        const parent = node.parentElement;
        if (!parent) return;
        const ro = new ResizeObserver(() => {
          const w = parent.clientWidth;
          const h = 180;
          node.width = w * dpr;
          node.height = h * dpr;
          node.style.width = w + "px";
          node.style.height = h + "px";
          const ctx = node.getContext("2d");
          if (!ctx) return;
          ctx.scale(dpr, dpr);
          ctx.clearRect(0, 0, w, h);
          if (points.length < 2) return;
          const padL = 8, padR = 50, padT = 8, padB = 16;
          const cw = w - padL - padR, ch = h - padT - padB;
          const eqs = points.map((p) => p.equity);
          const minEq = Math.min(...eqs), maxEq = Math.max(...eqs);
          const range = maxEq - minEq || 1, pad = range * 0.1;
          const lo = minEq - pad, hi = maxEq + pad;
          const x = (i: number) => padL + (i / (points.length - 1)) * cw;
          const y = (v: number) => padT + ((hi - v) / (hi - lo)) * ch;
          ctx.strokeStyle = points[points.length - 1].equity >= points[0].equity ? "#10b981" : "#ef4444";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          for (let i = 0; i < points.length; i++) {
            if (i === 0) ctx.moveTo(x(i), y(points[i].equity));
            else ctx.lineTo(x(i), y(points[i].equity));
          }
          ctx.stroke();
          ctx.lineTo(x(points.length - 1), y(lo));
          ctx.lineTo(x(0), y(lo));
          ctx.closePath();
          ctx.fillStyle = points[points.length - 1].equity >= points[0].equity ? "rgba(16,185,129,0.15)" : "rgba(239,68,68,0.15)";
          ctx.fill();
          ctx.fillStyle = "#475569";
          ctx.font = "9px ui-monospace, monospace";
          ctx.textAlign = "left";
          ctx.fillText(`$${maxEq.toFixed(0)}`, padL + cw + 4, padT + 4);
          ctx.fillText(`$${minEq.toFixed(0)}`, padL + cw + 4, padT + ch);
        });
        ro.observe(parent);
      }}
      style={{ width: "100%", height: 180 }}
    />
  );
}
