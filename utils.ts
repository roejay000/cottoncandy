import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function fmtUsd(n: number, digits = 2): string {
  if (!isFinite(n)) return "—";
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);
  return `${sign}$${abs.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

export function fmtPct(n: number, digits = 2): string {
  if (!isFinite(n)) return "—";
  const sign = n > 0 ? "+" : "";
  return `${sign}${n.toFixed(digits)}%`;
}

export function fmtPrice(n: number): string {
  if (n >= 1000) return n.toFixed(2);
  if (n >= 1) return n.toFixed(3);
  return n.toFixed(5);
}

export function fmtTime(t: number): string {
  const d = new Date(t);
  return d.toLocaleString("en-US", { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
}

export function fmtTimeShort(t: number): string {
  const d = new Date(t);
  return d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
}

export function uid(prefix = ""): string {
  return prefix + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

export function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

// Trader's white/blue coloring: white = accumulation (close >= open), blue = distribution
export function isWhite(c: { o: number; c: number }): boolean {
  return c.c >= c.o;
}

// "Bottom side" of candle is direction-adjacent per trader's methodology:
//   if moving up into a level: bottom side = candle's low
//   if moving down into a level: bottom side = candle's high
// For hard-close detection we just check body close past price.
export function bodyClosesPast(c: { o: number; c: number }, price: number, direction: "up" | "down"): boolean {
  if (direction === "up") return c.c > price; // body close above price
  return c.c < price; // body close below price
}

export function wickPierces(c: { h: number; l: number }, price: number): boolean {
  return c.h >= price && c.l <= price;
}
