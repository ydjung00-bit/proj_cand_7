import { Activity, Bot, Flame, Sprout, TrendingUp } from "lucide-react";
import { getCategoryTheme } from "../theme";
import { getBaselineAvgLabel, getBaselineLabel } from "../utils/baseline";

export default function SeasonalBriefingCard({
  seasonalData,
  loading,
  activeCategory,
}) {
  const theme = getCategoryTheme(activeCategory);
  const categoryMismatch =
    seasonalData?.category_type && seasonalData.category_type !== activeCategory;

  if (loading && (!seasonalData || categoryMismatch)) {
    return (
      <div className="animate-pulse rounded-2xl bg-slate-900 p-4 text-white">
        <div className="mb-3 h-4 w-40 rounded bg-slate-700" />
        <div className="mb-2 h-8 w-56 rounded bg-slate-700" />
        <div className="h-16 rounded-xl bg-slate-800" />
      </div>
    );
  }

  if (!seasonalData) return null;

  const {
    market,
    date,
    total_today_volume_kg,
    total_avg_30d_volume_kg,
    overall_surge_ratio,
    peak_count,
    entering_count,
    peak_species_count,
    entering_species_count,
    ai_briefing,
    llm_briefing,
  } = seasonalData;

  const briefingText = llm_briefing || ai_briefing;

  const peakTotal = peak_count ?? peak_species_count ?? 0;
  const enteringTotal = entering_count ?? entering_species_count ?? 0;
  const totalTons = (total_today_volume_kg / 1000).toFixed(1);
  const avgTons = (total_avg_30d_volume_kg / 1000).toFixed(1);
  const baselineType =
    seasonalData.baseline_type ||
    seasonalData.forecast_7d?.baseline_type ||
    seasonalData.detections?.[0]?.baseline_type;
  const baselineLabel = getBaselineLabel(baselineType);
  const baselineAvgLabel = getBaselineAvgLabel(baselineType);

  return (
    <section
      className={`relative overflow-hidden rounded-2xl border bg-gradient-to-br from-slate-900 via-slate-900 p-4 text-white shadow-lg transition-colors ${theme.tw.briefingBorder}`}
    >
      {/* Subtle radial glow */}
      <div
        className={`pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full blur-2xl ${theme.tw.briefingGlow}`}
      />

      <div className="relative flex items-start justify-between gap-2">
        <div>
          <div
            className={`flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider ${theme.tw.briefingTag}`}
          >
            <Activity className="h-3.5 w-3.5" />
            <span>
              {theme.emoji} {theme.label} 실시간 경매 브리핑
            </span>
          </div>
          <h2 className="mt-1 text-base font-extrabold tracking-tight text-white">
            {market.market_name}
          </h2>
        </div>
        <span className="shrink-0 rounded-lg border border-slate-700 bg-slate-800/80 px-2 py-1 text-[11px] font-medium text-slate-300">
          {date}
        </span>
      </div>

      {/* Key Metrics */}
      <div className="relative mt-3 grid grid-cols-2 gap-2.5">
        <div className="rounded-xl border border-slate-700/80 bg-slate-800/60 px-3 py-2.5">
          <p className="text-[11px] font-medium text-slate-400">
            오늘 {theme.label} 경매량
          </p>
          <div className="mt-0.5 flex items-baseline gap-1.5">
            <span className="text-xl font-extrabold text-white">
              {totalTons}
              <span className={`ml-0.5 text-xs font-semibold ${theme.tw.briefingToneText}`}>
                톤
              </span>
            </span>
            <span className="text-[11px] text-slate-400">
              ({Math.round(total_today_volume_kg).toLocaleString()}kg)
            </span>
          </div>
          <p className="mt-0.5 text-[10px] text-slate-400">
            {baselineAvgLabel} {avgTons}톤 기준
          </p>
        </div>

        <div className={`rounded-xl border px-3 py-2.5 ${theme.tw.briefingIndexBox}`}>
          <div className="flex items-center justify-between gap-1">
            <p className={`text-[11px] font-medium ${theme.tw.briefingIndexLabel}`}>
              전체 출하 지수
            </p>
            <span className="rounded bg-slate-900/50 px-1.5 py-0.5 text-[9px] font-bold text-slate-300">
              {baselineLabel}
            </span>
          </div>
          <div className="mt-0.5 flex items-center gap-1.5">
            <TrendingUp className={`h-4 w-4 ${theme.tw.iconText}`} />
            <span className={`text-xl font-extrabold ${theme.tw.briefingToneText}`}>
              {Math.round(overall_surge_ratio)}%
            </span>
          </div>
          <div className="mt-1 flex items-center gap-2 text-[10px] font-semibold">
            <span className="inline-flex items-center gap-0.5 text-amber-300">
              <Flame className="h-3 w-3" /> 절정 {peakTotal}
            </span>
            <span className="inline-flex items-center gap-0.5 text-emerald-300">
              <Sprout className="h-3 w-3" /> 진입 {enteringTotal}
            </span>
          </div>
        </div>
      </div>

      {/* AI Verdict Box */}
      <div
        className={`relative mt-3 rounded-xl border bg-slate-950/60 p-3 ${theme.tw.briefingVerdictBox}`}
      >
        <div className="flex items-start gap-2">
          <div
            className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${theme.tw.briefingBotBg}`}
          >
            <Bot className="h-3.5 w-3.5" />
          </div>
          <p className="text-xs leading-relaxed text-slate-100">{briefingText}</p>
        </div>
      </div>
    </section>
  );
}
