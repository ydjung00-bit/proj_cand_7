import { BrainCircuit, CalendarCheck2, Sparkles, TrendingDown, TrendingUp } from "lucide-react";
import InfoTooltip from "./InfoTooltip";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { getCategoryTheme } from "../theme";
import { getBaselineLabel } from "../utils/baseline";

function ForecastTooltip({ active, payload, baselineLabel = "평월 대비" }) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  return (
    <div className="rounded-xl border border-slate-700 bg-slate-900/95 px-3 py-2 text-[11px] text-white shadow-xl backdrop-blur">
      <div className="flex items-center justify-between gap-3 border-b border-slate-700/80 pb-1">
        <span className="font-extrabold text-white">
          {pt.label} · {pt.date}
        </span>
        <span
          className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
            pt.is_forecast
              ? "bg-indigo-500/30 text-indigo-200 ring-1 ring-indigo-400/40"
              : pt.day_offset === 0
              ? "bg-amber-500/30 text-amber-200"
              : "bg-slate-700 text-slate-300"
          }`}
        >
          {pt.is_forecast ? "DL 예측" : pt.day_offset === 0 ? "금일 실측" : "과거 실측"}
        </span>
      </div>
      <div className="mt-1.5 space-y-1">
        {pt.predicted_volume_kg != null ? (
          <>
            <div className="flex items-center justify-between gap-4">
              <span className="text-slate-300">출하량</span>
              <span className="font-extrabold text-cyan-300">
                {Math.round(pt.predicted_volume_kg).toLocaleString()} kg ({baselineLabel} {Math.round(pt.surge_ratio ?? 0)}%)
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-slate-300">kg당 경락가</span>
              <span className="font-extrabold text-amber-300">
                {Math.round(pt.predicted_price_per_kg ?? 0).toLocaleString()} 원
              </span>
            </div>
          </>
        ) : (
          <div className="text-slate-400">위판 미개장 (실측 없음)</div>
        )}
      </div>
    </div>
  );
}

export default function ForecastChartCard({
  forecastData,
  loading,
  activeCategory,
  onOpenPriceTrends,
}) {
  const theme = getCategoryTheme(activeCategory);

  if (loading && !forecastData) {
    return (
      <section className="animate-pulse rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="h-4 w-44 rounded bg-slate-200" />
        <div className="mt-3 h-48 w-full rounded-xl bg-slate-100" />
        <div className="mt-3 h-14 w-full rounded-xl bg-indigo-50" />
      </section>
    );
  }

  if (!forecastData || !forecastData.points || forecastData.points.length === 0) {
    return null;
  }

  const rawPoints = forecastData.points;
  const pointByOffset = new Map(rawPoints.map((p) => [p.day_offset, p]));
  const points = [];
  for (let offset = -7; offset <= 7; offset += 1) {
    if (pointByOffset.has(offset)) {
      points.push(pointByOffset.get(offset));
    } else if (offset < 0) {
      points.push({
        day_offset: offset,
        label: `D${offset}`,
        short_label: `D${offset}`,
        date: "",
        is_forecast: false,
        predicted_volume_kg: null,
        volume_kg: null,
        predicted_price_per_kg: null,
        price_per_kg: null,
        surge_ratio: null,
      });
    }
  }
  const lastShortLabel = points[points.length - 1]?.short_label;
  const hasToday = points.some((p) => p.short_label === "오늘");
  const gradId = `agriseaVolGrad_${theme.key}`;
  const xTicks = ["D-7", "D-5", "D-2", "오늘", "D+2", "D+5", "D+7"].filter((lbl) =>
    points.some((p) => p.short_label === lbl)
  );
  const rawModelName = forecastData.model_name || "MLPRegressor(64,32)-TimeSeries";
  const baselineLabel = getBaselineLabel(forecastData.baseline_type);

  return (
    <section
      data-testid="forecast-chart-card"
      className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
    >
      {/* Header */}
      <div className="border-b border-slate-100 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 px-4 py-3 text-white">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <BrainCircuit className="h-4 w-4 shrink-0 text-indigo-300" />
            <h3 className="truncate text-xs font-extrabold tracking-tight sm:text-[13px]">
              AI 7일 시세 예측
            </h3>
            <InfoTooltip
              label="시세 예측 모델 정보"
              content={`예측 모델: ${rawModelName} · 최근 30~60일 전국 도매시장·위판장 시계열과 해수온 변화를 학습해 향후 7일 출하량과 경락가를 예측합니다.`}
            />
          </div>
          <div className="flex items-center gap-1.5">
            {onOpenPriceTrends && (
              <button
                type="button"
                onClick={onOpenPriceTrends}
                className="shrink-0 whitespace-nowrap rounded-full border border-cyan-400/40 bg-cyan-500/20 px-2.5 py-0.5 text-[10px] font-bold text-cyan-200 transition hover:bg-cyan-500/35"
              >
                일일 가격변동 추이 →
              </button>
            )}
            <span className="shrink-0 whitespace-nowrap rounded-full border border-indigo-400/35 bg-indigo-500/20 px-2 py-0.5 text-[10px] font-bold text-indigo-200">
              AI 7일 시세 예측
            </span>
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-lg bg-white/10 px-2 py-0.5 font-extrabold text-white">
              {theme.emoji} {forecastData.item_name}
            </span>
            {forecastData.origin_region && (
              <span className="rounded-lg bg-emerald-500/20 px-2 py-0.5 text-[11px] font-bold text-emerald-200">
                1위 산지: {forecastData.origin_region} ({forecastData.origin_share}%)
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 text-[11px] text-slate-300">
            <span className="rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-slate-200">
              {baselineLabel}
            </span>
            <span className="inline-flex items-center gap-0.5 font-bold text-amber-300">
              <TrendingUp className="h-3 w-3" />
              정점 {forecastData.peak_day_label} ({Math.round(forecastData.peak_surge_ratio)}%)
            </span>
            <span className="inline-flex items-center gap-0.5 font-bold text-cyan-300">
              <TrendingDown className="h-3 w-3" />
              최저 {Math.round(forecastData.min_predicted_price_per_kg).toLocaleString()}원
            </span>
          </div>
        </div>
      </div>

      {/* Chart Area */}
      <div className="p-3.5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[10px] font-semibold text-slate-500">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <span
                className="h-2.5 w-2.5 rounded-sm"
                style={{ backgroundColor: theme.hex.primary }}
              />
              출하량 (kg)
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-0.5 w-3.5 bg-amber-500" />
              kg당 경락가 (원)
            </span>
          </div>
          <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
            실측 (D-7~오늘) → AI 예측 (D+1~D+7)
          </span>
        </div>

        <div className="h-[205px] w-full">
          <ResponsiveContainer width="100%" height="100%" minWidth={250} minHeight={190}>
            <ComposedChart
              data={points}
              margin={{ top: 8, right: 6, left: -12, bottom: 0 }}
            >
              <defs>
                <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={theme.hex.primary} stopOpacity={0.38} />
                  <stop offset="95%" stopColor={theme.hex.primary} stopOpacity={0.04} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis
                dataKey="short_label"
                ticks={xTicks.length > 0 ? xTicks : undefined}
                tick={{ fontSize: 10, fill: "#64748b", fontWeight: 600 }}
                tickLine={false}
                axisLine={{ stroke: "#cbd5e1" }}
              />
              <YAxis
                yAxisId="vol"
                tick={{ fontSize: 9, fill: "#64748b" }}
                tickLine={false}
                axisLine={false}
                tickFormatter={(v) =>
                  v >= 1000 ? `${(v / 1000).toFixed(0)}t` : `${Math.round(v)}`
                }
              />
              <YAxis
                yAxisId="price"
                orientation="right"
                tick={{ fontSize: 9, fill: "#d97706" }}
                tickLine={false}
                axisLine={false}
                width={42}
                tickFormatter={(v) =>
                  v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)}`
                }
              />
              <Tooltip content={<ForecastTooltip baselineLabel={baselineLabel} />} />
              {hasToday && lastShortLabel && (
                <ReferenceArea
                  yAxisId="vol"
                  x1="오늘"
                  x2={lastShortLabel}
                  fill="#6366f1"
                  fillOpacity={0.08}
                />
              )}
              {hasToday && (
                <ReferenceLine
                  yAxisId="vol"
                  x="오늘"
                  stroke="#4f46e5"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                  label={{
                    value: "AI 예측 ▶",
                    position: "insideTopRight",
                    fill: "#4338ca",
                    fontSize: 9,
                    fontWeight: 800,
                  }}
                />
              )}
              <Area
                yAxisId="vol"
                type="monotone"
                dataKey="predicted_volume_kg"
                name="출하량 (kg)"
                stroke={theme.hex.primary}
                strokeWidth={2.2}
                fill={`url(#${gradId})`}
                connectNulls
                activeDot={{ r: 4 }}
              />
              <Line
                yAxisId="price"
                type="monotone"
                dataKey="predicted_price_per_kg"
                name="경락가 (원/kg)"
                stroke="#f59e0b"
                strokeWidth={2.2}
                connectNulls
                dot={{ r: 2.2, fill: "#f59e0b" }}
                activeDot={{ r: 4.5 }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>

        {/* Optimal Buy Timing AI Comment Banner */}
        <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-indigo-200/80 bg-gradient-to-r from-indigo-50 via-sky-50/70 to-emerald-50/60 p-3">
          <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-sm">
            <CalendarCheck2 className="h-3.5 w-3.5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1 text-[11px] font-extrabold text-indigo-900">
              <Sparkles className="h-3 w-3 text-indigo-600" />
              AI 딥러닝 구매 최적기 분석
            </p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-slate-700">
              {forecastData.optimal_buy_comment}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
