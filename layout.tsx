import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AutoTrader Pro",
  description: "Price-action trading bot with backtest, journal, and learning",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-bg text-text min-h-screen antialiased">
        <div className="flex min-h-screen flex-col">
          <header className="border-b border-border bg-bg-soft/50 backdrop-blur sticky top-0 z-40">
            <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3">
              <a href="/" className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-md bg-accent text-white font-bold text-sm">A</div>
                <span className="font-semibold tracking-tight">AutoTrader Pro</span>
                <span className="ml-2 rounded bg-bg-card px-2 py-0.5 text-xs text-text-muted">paper</span>
              </a>
              <nav className="flex items-center gap-1 text-sm">
                <a href="/" className="px-3 py-1.5 rounded hover:bg-bg-card">Dashboard</a>
                <a href="/backtest" className="px-3 py-1.5 rounded hover:bg-bg-card">Backtest</a>
                <a href="/journal" className="px-3 py-1.5 rounded hover:bg-bg-card">Journal</a>
                <a href="/strategies" className="px-3 py-1.5 rounded hover:bg-bg-card">Strategies</a>
                <a href="/settings" className="px-3 py-1.5 rounded hover:bg-bg-card">Settings</a>
              </nav>
            </div>
          </header>
          <main className="flex-1 mx-auto w-full max-w-7xl px-4 py-6">{children}</main>
          <footer className="border-t border-border py-4 text-center text-xs text-text-dim">
            Paper trading only - simulated market data. Not financial advice.
          </footer>
        </div>
      </body>
    </html>
  );
}
