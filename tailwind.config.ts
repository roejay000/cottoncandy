import type { Config } from "tailwindcss";
const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: { DEFAULT: "#0a0e17", soft: "#111726", card: "#151c2e", border: "#1e2740" },
        accent: { DEFAULT: "#3b82f6", soft: "#1e3a8a" },
        pos: "#10b981",
        neg: "#ef4444",
        warn: "#f59e0b",
        text: { DEFAULT: "#e2e8f0", muted: "#64748b", dim: "#475569" }
      },
      fontFamily: { mono: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"] }
    }
  },
  plugins: []
};
export default config;
