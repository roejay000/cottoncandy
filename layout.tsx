import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AutoTrader Pro | Trading Terminal",
  description: "Price-action paper trading terminal with live charts, backtesting, journal, and learning tools",
};

const navigation = [
  { href: "/", label: "Dashboard" },
  { href: "/backtest", label: "Backtest" },
  { href: "/journal", label: "Trade Journal" },
  { href: "/strategies", label: "Strategies" },
  { href: "/settings", label: "Risk Settings" },
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-bg text-text min-h-screen antialiased">
        <div className="app-frame flex min-h-screen flex-col">
          <header className="app-header sticky top-0 z-40 border-b border-border">
            <div className="app-header-inner mx-auto flex w-full max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-6">
              <a href="/" className="brand-lockup flex shrink-0 items-center gap-3">
                <span className="brand-mark flex h-9 w-9 items-center justify-center rounded-xl text-sm font-black">A</span>
                <span className="flex flex-col leading-tight">
                  <span className="font-semibold tracking-tight">AutoTrader <span className="brand-pro">Pro</span></span>
                  <span className="text-[10px] uppercase tracking-[0.2em] text-text-dim">Price action terminal</span>
                </span>
              </a>
              <div className="header-right flex min-w-0 flex-1 items-center justify-end gap-3">
                <nav className="app-nav flex min-w-0 items-center gap-1 overflow-x-auto text-sm">
                  {navigation.map((item) => (
                    <a key={item.href} href={item.href} className="nav-link whitespace-nowrap rounded-lg px-3 py-2">
                      {item.label}
                    </a>
                  ))}
                </nav>
                <span className="paper-badge shrink-0 rounded-full px-3 py-1 text-[10px] font-semibold uppercase tracking-wider">Paper mode</span>
              </div>
            </div>
          </header>
          <main className="app-main mx-auto w-full max-w-[1600px] flex-1 px-4 py-5 md:px-6 md:py-7">{children}</main>
          <footer className="app-footer border-t border-border px-4 py-4 text-center text-[11px] text-text-dim">
            Paper trading only · Simulated execution · Not financial advice
          </footer>
        </div>
      </body>
    </html>
  );
}
