interface Props {
  label: string;
  value: string;
  sub?: string;
  tone?: "pos" | "neg" | "neutral";
}

export function StatCard({ label, value, sub, tone = "neutral" }: Props) {
  const toneClass = tone === "pos" ? "text-pos" : tone === "neg" ? "text-neg" : "text-text";
  return (
    <div className="rounded-lg border border-border bg-bg-card p-4">
      <div className="text-xs text-text-muted">{label}</div>
      <div className={`mt-1 text-2xl font-semibold font-mono ${toneClass}`}>{value}</div>
      {sub && <div className="text-xs text-text-dim mt-1">{sub}</div>}
    </div>
  );
}
