"use client";
import { useEffect, useState, useCallback } from "react";
import { CandlestickChart } from "@/components/charts/CandlestickChart";
import { StatCard } from "@/components/ui/StatCard";
import { EquityCurve } from "@/components/charts/EquityCurve";
import { DailyPnlChart } from "@/components/charts/DailyPnlChart";
import { TradeTable } from "@/components/ui/TradeTable";
import { fmtUsd, fmtPct, fmtTimeShort } from "@/lib/utils";

const BACKUP_KEY = "autotrader-pro-backup";
const BACKUP_TS_KEY = "autotrader-pro-backup-ts";

// Save backup to localStorage
function saveBackupToLocal(state: any) {
  try {
    localStorage.setItem(BACKUP_KEY, JSON.stringify(state));
    localStorage.setItem(BACKUP_TS_KEY, String(Date.now()));
  } catch (e) {
    console.warn("localStorage backup failed:", e);
  }
}

// Load backup from localStorage
function loadBackupFromLocal(): { state: any; ts: number } | null {
  try {
    const raw = localStorage.getItem(BACKUP_KEY);
    if (!raw) return null;
    const ts = parseInt(localStorage.getItem(BACKUP_TS_KEY) ?? "0");
    return { state: JSON.parse(raw), ts };
  } catch (e) {
    return null;
  }
}

export default function DashboardPage() {
  const [symbol, setSymbol] = useState("BTC");
  const [tf, setTf] = useState("15m");
  const [candles, setCandles] = useState<any[]>([]);
  const [levels, setLevels] = useState<any[]>([]);
  const [stats, setStats] = useState<any>(null);
  const [bot, setBot] = useState<any>(null);
  const [trades, setTrades] = useState<any[]>([]);
  const [symbols, setSymbols] = useState<any[]>([]);
  const [tickInfo, setTickInfo] = useState<any>(null);
  const [dataSource, setDataSource] = useState<string>("");
  const [restoring, setRestoring] = useState(false);
  const [backupNote, setBackupNote] = useState<string>("");
  const [tradeLoadError, setTradeLoadError] = useState<string>("");
  const [cloudConfigured, setCloudConfigured] = useState<boolean | null>(null);

  const loadMarket = useCallback(async () => {
    const r = await fetch(`/api/market?symbol=${symbol}&tf=${tf}&count=200`);
    const d = await r.json();
    setCandles(d.candles);
    setSymbols(d.symbols ?? []);
    setDataSource(d.source ?? "");
    const lr = await fetch(`/api/levels?symbol=${symbol}&tf=${tf}&count=300`);
    const ld = await lr.json();
    // Filter levels: only show origin levels + untested levels within 1.5% of current price,
    // and limit to 1 strongest per TF per side to avoid clutter.
    const price = d.candles.length ? d.candles[d.candles.length - 1].c : 0;
    const all = (ld.levels ?? []) as any[];
    const near = all.filter((l) => !l.hardClosed && Math.abs(l.price - price) / price < 0.015);
    // Always include origin (polarity) levels even if further away - they're critical
    const origins = all.filter((l) => l.type === "origin" && !l.hardClosed && Math.abs(l.price - price) / price < 0.05);
    // Limit per-TF per-side to top 1 by hit count
    const byKey = new Map<string, any>();
    for (const l of [...near, ...origins]) {
      const key = `${l.tf}-${l.side}`;
      const existing = byKey.get(key);
      if (!existing || (l.hits > existing.hits)) byKey.set(key, l);
    }
    setLevels([...byKey.values()].slice(0, 10));
  }, [symbol, tf]);

  const loadStats = useCallback(async () => {
    const r = await fetch("/api/stats");
    const d = await r.json();
    setStats(d.stats);
    // Auto-backup server state to localStorage
    const br = await fetch("/api/state/backup");
    if (br.ok) {
      const backup = await br.json();
      saveBackupToLocal(backup);
    }
  }, []);

  const loadBot = useCallback(async () => {
    const r = await fetch("/api/bot");
    const d = await r.json();
    setBot(d);
  }, []);

  const loadTrades = useCallback(async () => {
    try {
      const r = await fetch("/api/trades", { cache: "no-store" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.detail ?? d.error ?? `HTTP ${r.status}`);
      setTrades(d.trades ?? []);
      if (d.persistence) setCloudConfigured(Boolean(d.persistence.configured));
      if (d.persistence?.error) setTradeLoadError(d.persistence.error);
      else setTradeLoadError("");
    } catch (error) {
      setTradeLoadError(error instanceof Error ? error.message : String(error));
    }
  }, []);

  const tickBot = useCallback(async () => {
    const r = await fetch("/api/bot/tick");
    const d = await r.json();
    setTickInfo(d);
  }, []);

  useEffect(() => {
    loadMarket();
    loadStats();
    loadBot();
    loadTrades();
    fetch("/api/supabase/status", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setCloudConfigured(Boolean(d.configured)))
      .catch(() => setCloudConfigured(false));
  }, [loadMarket, loadStats, loadBot, loadTrades]);

  // Clear backup note after a few seconds
  useEffect(() => {
    if (!backupNote) return;
    const t = setTimeout(() => setBackupNote(""), 4000);
    return () => clearTimeout(t);
  }, [backupNote]);

  const doRestore = async () => {
    const local = loadBackupFromLocal();
    if (!local) return;
    setRestoring(true);
    try {
      const r = await fetch("/api/state/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(local.state),
      });
      if (r.ok) {
        const d = await r.json();
        setBackupNote(`Restored ${d.restored.trades} trades, equity $${d.restored.equity.toFixed(2)}`);
        // Reload everything
        await loadStats();
        await loadBot();
        await loadTrades();
      } else {
        setBackupNote("Restore failed");
      }
    } catch (e) {
      setBackupNote("Restore error: " + (e as Error).message);
    }
    setRestoring(false);
  };

  const downloadBackup = async () => {
    const r = await fetch("/api/state/backup");
    const data = await r.json();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `autotrader-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupNote("Backup downloaded");
  };

  const uploadBackup = async (file: File) => {
    const text = await file.text();
    try {
      const data = JSON.parse(text);
      setRestoring(true);
      const r = await fetch("/api/state/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (r.ok) {
        const d = await r.json();
        setBackupNote(`Restored ${d.restored.trades} trades from file`);
        await loadStats();
        await loadBot();
        await loadTrades();
      } else {
        setBackupNote("Restore failed");
      }
    } catch (e) {
      setBackupNote("Invalid backup file");
    }
    setRestoring(false);
  };

  // polling: refresh every 60s to match live data refresh cadence
  useEffect(() => {
    const i = setInterval(() => {
      loadMarket();
      loadStats();
      loadBot();
      loadTrades();
      tickBot();
    }, 60000);
    return () => clearInterval(i);
  }, [loadMarket, loadStats, loadBot, loadTrades, tickBot]);

  const toggleBot = async () => {
    await fetch("/api/bot", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: bot?.running ? "stop" : "start",
        symbols: [symbol],
        activeStrategies: ["trader_method", "ema_cross"],
      }),
    });
    loadBot();
  };

  const livePrice = candles.length ? candles[candles.length - 1].c : 0;
  const todayPnl = bot?.todayPnl ?? 0;
  const equity = bot?.equity ?? stats?.equity ?? 10000;
  const startingEquity = stats?.startingEquity ?? 10000;
  const netPnl = (stats?.totalPnl ?? 0);
  const sessionDuration = stats?.sessionDurationMs ? formatDuration(stats.sessionDurationMs) : "—";
  const sessionStart = stats?.sessionStart ? new Date(stats.sessionStart).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }) : "—";

  return (
    <div className="space-y-6">
      {/* Backup note toast */}
      {backupNote && (
        <div className="fixed top-16 right-4 z-50 rounded-md border border-border bg-bg-card px-3 py-2 text-xs shadow-lg">
          {backupNote}
        </div>
      )}

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Dashboard</h1>
          <p className="text-sm text-text-muted">Live paper trading on real market data — Yahoo Finance + Binance public API</p>
        </div>
        <div className="flex items-center gap-3">
          {/* Backup controls */}
          <div className="flex items-center gap-1">
            <button
              onClick={downloadBackup}
              className="bg-bg-card hover:bg-bg-soft border border-border text-text-muted rounded px-2 py-1.5 text-xs"
              title="Download full state backup as JSON"
            >Backup ↓</button>
            <label className="bg-bg-card hover:bg-bg-soft border border-border text-text-muted rounded px-2 py-1.5 text-xs cursor-pointer" title="Restore from a backup JSON file">
              Restore ↑
              <input
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) uploadBackup(f);
                  e.target.value = "";
                }}
              />
            </label>
          </div>
          <div className="flex items-center gap-2 rounded-md border border-border bg-bg-card px-3 py-2">
            <span className={`h-2 w-2 rounded-full ${bot?.running ? "bg-pos animate-pulse" : "bg-text-dim"}`} />
            <span className="text-xs text-text-muted">{bot?.running ? "Bot running" : "Bot idle"}</span>
          </div>
          <button
            onClick={toggleBot}
            className={`rounded-md px-4 py-2 text-sm font-medium ${bot?.running ? "bg-neg hover:bg-neg/90" : "bg-pos hover:bg-pos/90"} text-white`}
          >
            {bot?.running ? "Stop Bot" : "Start Bot"}
          </button>
        </div>
      </div>

      {/* Screenshot-inspired market snapshot */}
      <div className="rounded-xl border border-border bg-bg-card p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-[10px] uppercase tracking-[0.18em] text-text-dim">Market snapshot</div>
            <div className="mt-1 text-lg font-semibold">{symbol} / USDT</div>
            <div className="mt-1 text-3xl font-bold tabular-nums">{fmtUsd(livePrice, 2)} <span className="text-base font-medium text-text-muted">USDT</span></div>
            <div className="mt-1 text-xs text-text-muted">{tf} · {dataSource || "Market data loading"} · live candles</div>
          </div>
          <button onClick={() => { loadMarket(); loadStats(); loadTrades(); }} className="rounded-lg border border-border bg-bg-soft px-4 py-3 text-sm font-semibold hover:bg-bg">↻ Scan</button>
        </div>
      </div>

      {/* Performance statistics: actual paper positions only */}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <StatCard label="Demo Equity" value={fmtUsd(equity)} sub={`${fmtPct(stats?.returnPct ?? 0)} return`} tone={equity >= startingEquity ? "pos" : "neg"} />
        <StatCard label="Available" value={fmtUsd(stats?.availableEquity ?? equity)} sub="After reserved margin" />
        <StatCard label="Win Rate" value={(stats?.totalTrades ?? 0) > 0 ? `${(stats?.winRate ?? 0).toFixed(1)}%` : "N/A"} sub={`${stats?.wins ?? 0} wins / ${stats?.totalTrades ?? 0} closed`} />
        <StatCard label="Net Realized P/L" value={fmtUsd(netPnl)} sub="Closed positions only" tone={netPnl >= 0 ? "pos" : "neg"} />
        <StatCard label="Open" value={`${stats?.openCount ?? trades.filter((t) => t.status === "open").length}`} sub="Positions being monitored" />
        <StatCard label="Wins" value={`${stats?.wins ?? 0}`} tone="pos" />
        <StatCard label="Losses" value={`${stats?.losses ?? 0}`} tone="neg" />
        <StatCard label="Break Even" value={`${stats?.breakeven ?? 0}`} />
      </div>

      <div className="rounded-lg border border-border bg-bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">Cloud trade history</h3>
            <p className="mt-1 text-xs text-text-muted">New paper positions are saved by trade ID and updated when they close.</p>
          </div>
          <span className={`rounded-full border px-3 py-1 text-xs ${cloudConfigured ? "border-pos/40 text-pos" : "border-warn/40 text-warn"}`}>{cloudConfigured === null ? "Checking…" : cloudConfigured ? "Supabase configured" : "Local only — configure cloud storage"}</span>
        </div>
        {tradeLoadError && <p className="mt-3 rounded-md border border-neg/40 bg-neg/10 p-3 text-xs text-neg">Trade history read failed: {tradeLoadError}</p>}
      </div>

      {/* Daily P&L chart */}
      <div className="rounded-lg border border-border bg-bg-card p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold">Daily P&amp;L — last 14 days</h3>
          <div className="text-xs text-text-muted">
            Session started: <span className="text-text">{sessionStart}</span>
          </div>
        </div>
        <DailyPnlChart dailyPnl={stats?.dailyPnl ?? []} />
        {(stats?.totalFeesPaid ?? 0) > 0 && (
          <div className="mt-2 text-xs text-text-muted">
            Total fees paid: <span className="text-neg">{fmtUsd(stats?.totalFeesPaid ?? 0)}</span> (0.1% commission per side, applied to each closed trade)
          </div>
        )}
      </div>

      {/* Chart + sidebar */}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2 rounded-lg border border-border bg-bg-card p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <select
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                className="bg-bg border border-border rounded px-2 py-1 text-sm"
              >
                {symbols.map((s) => (
                  <option key={s.symbol} value={s.symbol}>{s.symbol} — {s.name}</option>
                ))}
              </select>
              <div className="flex gap-1">
                {["1m", "5m", "15m", "1h", "4h", "1d"].map((t) => (
                  <button
                    key={t}
                    onClick={() => setTf(t)}
                    className={`px-2 py-1 text-xs rounded ${tf === t ? "bg-accent text-white" : "bg-bg hover:bg-bg-soft text-text-muted"}`}
                  >{t}</button>
                ))}
              </div>
            </div>
            <div className="text-right">
              <div className="text-lg font-mono">{fmtUsd(livePrice, 2)}</div>
              <div className="text-xs text-text-muted flex items-center justify-end gap-1.5">
                <span className={`h-1.5 w-1.5 rounded-full ${dataSource ? "bg-pos animate-pulse" : "bg-text-dim"}`} />
                {dataSource ? `${dataSource} live` : "loading..."}
              </div>
            </div>
          </div>
          <CandlestickChart candles={candles} levels={levels} />
          <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-text-muted">
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-white" /> accumulation</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-blue-500" /> distribution</span>
            <span className="flex items-center gap-1"><span className="h-0.5 w-3" style={{ background: "#ef4444" }} /> daily</span>
            <span className="flex items-center gap-1"><span className="h-0.5 w-3" style={{ background: "#eab308" }} /> 4h</span>
            <span className="flex items-center gap-1"><span className="h-0.5 w-3" style={{ background: "#3b82f6" }} /> 1h</span>
            <span className="flex items-center gap-1"><span className="h-0.5 w-3" style={{ background: "#22c55e" }} /> 15m</span>
            <span className="flex items-center gap-1"><span className="h-0.5 w-3" style={{ background: "#f97316" }} /> 5m</span>
            <span className="flex items-center gap-1"><span className="h-0.5 w-3 border-t-2 border-dashed border-pos" /> origin</span>
          </div>
        </div>

        {/* Right sidebar: bot state + open positions */}
        <div className="space-y-4">
          <div className="rounded-lg border border-border bg-bg-card p-4">
            <h3 className="mb-3 text-sm font-semibold">Bot Status</h3>
            <div className="space-y-2 text-sm">
              <Row label="Status" value={bot?.running ? "Running" : "Stopped"} />
              <Row label="Symbols" value={(bot?.symbols ?? []).join(", ")} />
              <Row label="Open positions" value={`${bot?.openPositions ?? 0}`} />
              <Row label="Trades today" value={`${bot?.tradesToday ?? 0}`} />
              <Row label="Today P&L" value={fmtUsd(todayPnl)} tone={todayPnl >= 0 ? "pos" : "neg"} />
              <Row label="Last tick" value={bot?.lastTick ? fmtTimeShort(bot.lastTick) : "—"} />
            </div>
          </div>

          {tickInfo?.ticks?.length > 0 && (
            <div className="rounded-lg border border-border bg-bg-card p-4">
              <h3 className="mb-3 text-sm font-semibold">Live Ticks</h3>
              <div className="space-y-1 text-xs font-mono">
                {tickInfo.ticks.map((t: any) => (
                  <div key={t.symbol} className="flex justify-between">
                    <span className="text-text-muted">{t.symbol}</span>
                    <span>{fmtUsd(t.price, 2)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tickInfo?.openedRecently?.length > 0 && (
            <div className="rounded-lg border border-pos/30 bg-pos/5 p-4">
              <h3 className="mb-2 text-sm font-semibold text-pos">New Trades</h3>
              {tickInfo.openedRecently.map((t: any) => (
                <div key={t.id} className="text-xs">
                  <span className={t.side === "long" ? "text-pos" : "text-neg"}>{t.side.toUpperCase()}</span>{" "}
                  {t.symbol} @ {t.entryPrice.toFixed(2)}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Open paper positions */}
      <div className="rounded-lg border border-border bg-bg-card p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold">Open Paper Positions</h3>
          <span className="text-xs text-text-muted">{trades.filter((t) => t.status === "open").length} currently open</span>
        </div>
        {trades.filter((t) => t.status === "open").length === 0 ? (
          <div className="rounded-md border border-dashed border-border p-5 text-center text-sm text-text-muted">No open positions. New qualifying paper entries will appear here automatically.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="text-text-muted"><tr><th className="py-2">Market</th><th>Side</th><th>Timeframe</th><th>Entry</th><th>Stop</th><th>Target</th><th>Opened</th></tr></thead>
              <tbody>{trades.filter((t) => t.status === "open").map((t) => <tr key={t.id} className="border-t border-border"><td className="py-2 font-semibold">{t.symbol}</td><td className={t.side === "long" ? "text-pos" : "text-neg"}>{t.side.toUpperCase()}</td><td>{t.tf}</td><td>{fmtUsd(t.entryPrice, 4)}</td><td>{fmtUsd(t.sl, 4)}</td><td>{fmtUsd(t.tp, 4)}</td><td>{fmtTimeShort(t.entryTime)}</td></tr>)}</tbody>
            </table>
          </div>
        )}
      </div>

      {/* Equity curve + recent trades */}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-1 rounded-lg border border-border bg-bg-card p-4">
          <h3 className="mb-3 text-sm font-semibold">Equity Curve</h3>
          <EquityCurve trades={trades.filter((t) => t.status !== "open").slice().reverse()} startingEquity={startingEquity} />
        </div>
        <div className="lg:col-span-2 rounded-lg border border-border bg-bg-card p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold">Recent Trades</h3>
            <div className="flex items-center gap-3">
              <a href="/api/trades/export" className="text-xs text-accent hover:underline">Export CSV ↓</a>
              <a href="/journal" className="text-xs text-accent hover:underline">View all →</a>
            </div>
          </div>
          <TradeTable trades={trades.filter((t) => t.status !== "open").slice(0, 8)} compact />
        </div>
      </div>
    </div>
  );
}

function Row({ label, value, tone }: { label: string; value: string; tone?: "pos" | "neg" }) {
  const c = tone === "pos" ? "text-pos" : tone === "neg" ? "text-neg" : "text-text";
  return (
    <div className="flex justify-between">
      <span className="text-text-muted">{label}</span>
      <span className={c}>{value}</span>
    </div>
  );
}

function formatDuration(ms: number): string {
  const s = Math.floor(ms / 1000);
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}
