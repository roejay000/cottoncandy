import { Trade, StrategyConfig, LossCause } from "./types";

// Learning module: rule-tuning based on losing trade patterns.
// No ML — transparent rules that adjust strategy parameters over time.

export interface LearningInsight {
  strategyId: string;
  cause: LossCause;
  count: number;
  recommendation: string;
  adjustment: { key: string; delta: number };
}

// Analyze losing trades for a strategy and produce insights + adjustments
export function analyzeLosses(
  strategyId: string,
  trades: Trade[]
): { insights: LearningInsight[]; newAdjustments: Record<string, number> } {
  const losses = trades.filter((t) => t.status === "loss" && t.strategyId === strategyId);
  const insights: LearningInsight[] = [];
  const adjustments: Record<string, number> = {};

  // Count losses by cause
  const byCause: Record<string, Trade[]> = {};
  for (const l of losses) {
    const k = (l.lossCause ?? "unknown") as LossCause;
    if (!byCause[k]) byCause[k] = [];
    byCause[k].push(l);
  }

  // For each cause with >=3 losses, generate an insight and adjustment
  for (const [causeStr, ts] of Object.entries(byCause)) {
    if (ts.length < 3) continue;
    const cause = causeStr as LossCause;
    switch (cause) {
      case "chased_breakout":
        insights.push({
          strategyId, cause, count: ts.length,
          recommendation: `Tighten entry filter: require min ${Math.min(3, ts.length)} combo confirmations (was 1). ${ts.length} losses from chasing breakouts.`,
          adjustment: { key: "min_combo", delta: 1 },
        });
        adjustments["min_combo"] = Math.min(4, (adjustments["min_combo"] ?? 1) + 1);
        break;
      case "faded_strong_trend":
        insights.push({
          strategyId, cause, count: ts.length,
          recommendation: `Increase master-TF alignment strictness. ${ts.length} losses from counter-trend fades. Disable fade entries until win rate recovers.`,
          adjustment: { key: "avoid_origin_bias", delta: 1 },
        });
        adjustments["avoid_origin_bias"] = (adjustments["avoid_origin_bias"] ?? 0) + 1;
        break;
      case "no_hard_close_check":
        insights.push({
          strategyId, cause, count: ts.length,
          recommendation: `Always require hard-close confirmation (body close, not wick). ${ts.length} losses from premature entry.`,
          adjustment: { key: "require_hard_close", delta: 1 },
        });
        adjustments["require_hard_close"] = 1;
        break;
      case "wrong_timeframe":
        insights.push({
          strategyId, cause, count: ts.length,
          recommendation: `Stick to higher-TF entries (1h/4h). ${ts.length} losses from low-TF noise. Filtering out 5m signals.`,
          adjustment: { key: "min_tf_minutes", delta: 60 },
        });
        adjustments["min_tf_minutes"] = 60;
        break;
      case "ignored_polarity":
        insights.push({
          strategyId, cause, count: ts.length,
          recommendation: `Avoid trading against origin levels. ${ts.length} losses from polarity violations.`,
          adjustment: { key: "avoid_origin_bias", delta: 1 },
        });
        adjustments["avoid_origin_bias"] = (adjustments["avoid_origin_bias"] ?? 0) + 1;
        break;
      case "no_combo_confirmation":
        insights.push({
          strategyId, cause, count: ts.length,
          recommendation: `Require combo-level confirmation across ${Math.min(3, ts.length)} lower TFs. ${ts.length} losses from skipping multi-TF check.`,
          adjustment: { key: "min_combo", delta: 1 },
        });
        adjustments["min_combo"] = Math.min(4, (adjustments["min_combo"] ?? 1) + 1);
        break;
      case "sl_too_tight":
        insights.push({
          strategyId, cause, count: ts.length,
          recommendation: `Widen SL by 0.3 ATR. ${ts.length} losses from SL hit before TP. Trades had favorable excursion then reversed.`,
          adjustment: { key: "sl_atr_mult", delta: 0.3 },
        });
        adjustments["sl_atr_mult"] = (adjustments["sl_atr_mult"] ?? 1.5) + 0.3;
        break;
      case "tp_too_greedy":
        insights.push({
          strategyId, cause, count: ts.length,
          recommendation: `Lower R:R target. ${ts.length} losses from waiting for too-aggressive TP. Trades hit favorable then reversed to SL.`,
          adjustment: { key: "rr_delta", delta: -0.25 },
        });
        adjustments["rr_delta"] = (adjustments["rr_delta"] ?? 0) - 0.25;
        break;
      case "news_volatility":
        insights.push({
          strategyId, cause, count: ts.length,
          recommendation: `Pause trading during high-impact news windows. ${ts.length} losses attributed to news spikes.`,
          adjustment: { key: "news_filter", delta: 1 },
        });
        adjustments["news_filter"] = 1;
        break;
      default:
        insights.push({
          strategyId, cause, count: ts.length,
          recommendation: `${ts.length} unclassified losses. Review trade journal for patterns.`,
          adjustment: { key: "review", delta: 0 },
        });
    }
  }

  return { insights, newAdjustments: adjustments };
}

// Apply learning insights to strategy config (returns updated configs)
export function applyLearning(
  strategies: StrategyConfig[],
  allTrades: Trade[]
): { strategies: StrategyConfig[]; insights: LearningInsight[] } {
  const allInsights: LearningInsight[] = [];
  const updated = strategies.map((s) => {
    const { insights, newAdjustments } = analyzeLosses(s.id, allTrades);
    allInsights.push(...insights);
    const merged: Record<string, number> = { ...s.adjustments };
    for (const [k, v] of Object.entries(newAdjustments)) {
      // take the MAX of existing vs new (learning only tightens, never loosens)
      merged[k] = Math.max(merged[k] ?? 0, v);
    }
    return { ...s, adjustments: merged };
  });
  return { strategies: updated, insights: allInsights };
}
