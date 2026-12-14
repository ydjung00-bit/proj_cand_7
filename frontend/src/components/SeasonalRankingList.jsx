import { useEffect, useState } from "react";
import { BarChart3, Bell, ChevronDown, ChevronUp, FilterX, Heart, TrendingDown, TrendingUp } from "lucide-react";
import { getCategoryTheme } from "../theme";
import { getBaselineAvgLabel, getBaselineLabel } from "../utils/baseline";

function getStatusBadgeStyle(status) {
  if (status.includes("신규/소량")) {
    return "bg-slate-100 text-slate-600 border-slate-300";
  }
  if (status.includes("제철 절정")) {
    return "bg-gradient-to-r from-amber-500/15 to-rose-500/15 text-rose-700 border-rose-300";
  }
  if (status.includes("제철 진입")) {
    return "bg-emerald-50 text-emerald-700 border-emerald-300";
  }
  if (status.includes("끝물")) {
    return "bg-slate-100 text-slate-600 border-slate-300";
  }
  return "bg-slate-50 text-slate-700 border-slate-200";
}

function getSurgeBadgeStyle(surgeRatio, theme) {
  if (surgeRatio >= 250) {
    return "bg-rose-600 text-white shadow-sm shadow-rose-500/25";
  }
  if (surgeRatio >= 150) {
    return theme.tw.surgeMid;
  }
  if (surgeRatio < 50) {
    return "bg-slate-400 text-white";
  }
  return "bg-slate-600 text-white";
}

function MiniShipmentBarChart({ history, isPeak, isSelected, theme }) {
  const recent = (history || []).slice(-14);
  if (recent.length === 0) return null;

  const maxVol = Math.max(...recent.map((p) => p.volume_kg), 1);

  return (
    <div className="mt-2.5 rounded-xl bg-slate-50/90 px-2.5 pb-2 pt-2 ring-1 ring-slate-200/70">
      <div className="mb-1 flex items-center justify-between text-[10px] font-medium text-slate-500">
        <span>최근 14일 일별 출하량 추이 (kg)</span>
        <span className={`font-semibold ${theme.tw.chartLabel}`}>오늘 ▶</span>
      </div>
      <div className="flex h-11 items-end gap-1">
        {recent.map((point, idx) => {
          const isToday = idx === recent.length - 1;
          const heightPct = Math.max(10, Math.round((point.volume_kg / maxVol) * 100));
          const barColor = isToday
            ? isPeak
              ? `bg-gradient-to-t ${theme.tw.chartBarTodayPeak}`
              : theme.tw.chartBarToday
            : isSelected
            ? theme.tw.chartBarSelected
            : `bg-slate-300 ${theme.tw.chartBarHover}`;

          return (
            <div
              key={point.date}
              title={`${point.date} · ${Math.round(point.volume_kg).toLocaleString()}kg (${Math.round(point.avg_price_per_kg).toLocaleString()}원/kg)`}
              className="flex h-full flex-1 flex-col justify-end"
            >
              <div
                style={{ height: `${heightPct}%` }}
                className={`w-full rounded-t-sm transition-all duration-300 ${barColor}`}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function SeasonalRankingList({
  detections,
  smallOrNewItems = [],
  selectedItem,
  onSelectItem,
  activeCategory,
  isItemFavorited,
  onToggleFavoriteItem,
  hasItemAlertRule,
  onOpenAlertRule,
}) {
  const [showAll, setShowAll] = useState(false);
  const theme = getCategoryTheme(activeCategory);

  useEffect(() => {
    setShowAll(false);
  }, [activeCategory]);

  const rankedItems = (detections || []).filter(
    (d) => d.seasonal_status !== "신규/소량 출하"
  );
  const detectedSmall = (detections || []).filter(
    (d) => d.seasonal_status === "신규/소량 출하"
  );
  const combinedSmall = [...detectedSmall, ...(smallOrNewItems || [])];
  const allExpandedItems = [...rankedItems, ...combinedSmall];

  if (allExpandedItems.length === 0) return null;

  const visibleItems = showAll ? allExpandedItems : rankedItems.slice(0, 4);

  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <BarChart3 className={`h-4 w-4 ${theme.tw.iconStrong}`} />
          <h3 className="text-sm font-extrabold text-slate-900">
            {theme.label} 제철 급상승 랭킹 Top 4
          </h3>
        </div>

        <div className="flex items-center gap-1.5">
          {selectedItem && (
            <button
              type="button"
              onClick={() => onSelectItem(null)}
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition ${theme.tw.filterChipBg}`}
            >
              <FilterX className="h-3 w-3" />
              필터 해제
            </button>
          )}
          {allExpandedItems.length > 4 && (
            <button
              type="button"
              onClick={() => setShowAll((prev) => !prev)}
              className={`inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 transition ${theme.tw.outlineHover}`}
            >
              {showAll ? (
                <>
                  Top 4 <ChevronUp className="h-3 w-3" />
                </>
              ) : (
                <>
                  전체 {allExpandedItems.length}종 <ChevronDown className="h-3 w-3" />
                </>
              )}
            </button>
          )}
        </div>
      </div>

      <p className="text-[11px] text-slate-500">{theme.filterHelpText}</p>

      <div className="space-y-2.5">
        {visibleItems.map((item, index) => {
          const itemName = item.item_name || item.species_name;
          const isSelected = selectedItem === itemName;
          const isNewSmall = item.seasonal_status === "신규/소량 출하";
          const isPeak = !isNewSmall && item.seasonal_status.includes("제철 절정");
          const baselineLabel = getBaselineLabel(item.baseline_type);
          const baselineAvgLabel = getBaselineAvgLabel(item.baseline_type);
          const maxCompare = Math.max(item.today_volume_kg, item.avg_30d_volume_kg, 1);
          const todayWidthPct = Math.max(
            6,
            Math.round((item.today_volume_kg / maxCompare) * 100)
          );
          const avgWidthPct = Math.max(
            6,
            Math.round((item.avg_30d_volume_kg / maxCompare) * 100)
          );

          const favActive = isItemFavorited ? isItemFavorited(itemName) : false;
          const alertActive = hasItemAlertRule ? hasItemAlertRule(itemName) : false;

          return (
            <div
              key={`${item.category_type || activeCategory}-${itemName}`}
              role="button"
              tabIndex={0}
              onClick={() => onSelectItem(isSelected ? null : itemName)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelectItem(isSelected ? null : itemName);
                }
              }}
              className={`group w-full cursor-pointer rounded-2xl border p-3.5 text-left transition-all ${
                isSelected
                  ? `${theme.tw.cardSelected} shadow-md ring-2`
                  : `border-slate-200 bg-white shadow-sm hover:shadow-md ${theme.tw.cardHover}`
              }`}
            >
              {/* Top Row: Rank + Item + Status + Surge Badge + Favorite */}
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold ${
                      index === 0
                        ? theme.tw.rankFirst
                        : "bg-slate-100 text-slate-700"
                    }`}
                  >
                    {index + 1}
                  </span>
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm leading-none">{theme.emoji}</span>
                      <span className="text-sm font-extrabold text-slate-900">
                        {itemName}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${getStatusBadgeStyle(
                          item.seasonal_status
                        )}`}
                      >
                        {item.seasonal_status}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {isNewSmall ? (
                    <span
                      title="기준 기간 물량 또는 거래일수가 적어 % 증감률을 제외하고 소량 출하로 표시합니다."
                      className="rounded-lg border border-slate-300 bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600"
                    >
                      기준 물량 소량
                    </span>
                  ) : (
                    <span
                      title={`${baselineLabel} 기준 출하량 ${Math.round(item.surge_ratio)}%`}
                      className={`rounded-lg px-2 py-0.5 text-xs font-extrabold ${getSurgeBadgeStyle(
                        item.surge_ratio,
                        theme
                      )}`}
                    >
                      {baselineLabel} {Math.round(item.surge_ratio)}%
                    </span>
                  )}
                  {onOpenAlertRule && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenAlertRule({
                          itemName,
                          currentSurgeRatio: item.surge_ratio,
                          currentPricePerKg: item.today_price_per_kg,
                        });
                      }}
                      title={alertActive ? "알림 조건 수정" : "알림 조건 설정"}
                      aria-label={`${itemName} 알림 조건 설정`}
                      className={`inline-flex h-6 w-6 items-center justify-center rounded-lg border transition ${
                        alertActive
                          ? "border-amber-300 bg-amber-50 text-amber-600"
                          : "border-slate-200 bg-white text-slate-400 hover:border-amber-200 hover:text-amber-600"
                      }`}
                    >
                      <Bell className={`h-3.5 w-3.5 ${alertActive ? "fill-amber-400 text-amber-600" : ""}`} />
                    </button>
                  )}
                  {onToggleFavoriteItem && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavoriteItem(itemName);
                      }}
                      title={favActive ? "관심 품목 해제" : "관심 품목 찜하기"}
                      aria-label={`${itemName} 찜하기`}
                      className={`inline-flex h-6 w-6 items-center justify-center rounded-lg border transition ${
                        favActive
                          ? "border-rose-300 bg-rose-50 text-rose-500"
                          : "border-slate-200 bg-white text-slate-400 hover:border-rose-200 hover:text-rose-500"
                      }`}
                    >
                      <Heart className={`h-3.5 w-3.5 ${favActive ? "fill-rose-500 text-rose-500" : ""}`} />
                    </button>
                  )}
                </div>
              </div>

              {/* Volume Comparison Bar + Price Info */}
              <div className="mt-2.5 grid grid-cols-12 items-center gap-2 text-[11px]">
                <div className="col-span-7 space-y-1">
                  <div className="flex items-center justify-between text-slate-600">
                    <span>오늘 출하</span>
                    <span className="font-bold text-slate-900">
                      {Math.round(item.today_volume_kg).toLocaleString()} kg
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      style={{ width: `${todayWidthPct}%` }}
                      className={`h-full rounded-full transition-all duration-500 ${
                        isPeak
                          ? `bg-gradient-to-r ${theme.tw.barTodayPeak}`
                          : theme.tw.barTodayNormal
                      }`}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-slate-400">
                    <span>{baselineAvgLabel}</span>
                    <span>{Math.round(item.avg_30d_volume_kg).toLocaleString()} kg</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      style={{ width: `${avgWidthPct}%` }}
                      className="h-full rounded-full bg-slate-300"
                    />
                  </div>
                </div>

                <div className="col-span-5 flex flex-col items-end justify-center rounded-xl bg-slate-50 px-2.5 py-2 ring-1 ring-slate-200/70">
                  <span className="text-[10px] text-slate-500">kg당 평균 낙찰가</span>
                  <span className="text-sm font-extrabold text-slate-900">
                    {Math.round(item.today_price_per_kg).toLocaleString()}
                    <span className="ml-0.5 text-[10px] font-semibold">원</span>
                  </span>
                  {isNewSmall ? (
                    <span className="mt-0.5 text-[10px] font-semibold text-slate-500">
                      오늘 출하 {Math.round(item.today_volume_kg).toLocaleString()} kg
                    </span>
                  ) : (
                    <span
                      className={`mt-0.5 inline-flex items-center gap-0.5 text-[10px] font-bold ${
                        item.price_change_pct <= 0
                          ? theme.tw.priceDown
                          : "text-rose-600"
                      }`}
                    >
                      {item.price_change_pct <= 0 ? (
                        <>
                          <TrendingDown className="h-3 w-3" />
                          {baselineLabel} {Math.abs(item.price_change_pct)}% 저렴
                        </>
                      ) : (
                        <>
                          <TrendingUp className="h-3 w-3" />
                          {baselineLabel} +{item.price_change_pct}%
                        </>
                      )}
                    </span>
                  )}
                </div>
              </div>

              {/* 14-day Mini Shipment Bar Chart */}
              <MiniShipmentBarChart
                history={item.chart_history}
                isPeak={isPeak}
                isSelected={isSelected}
                theme={theme}
              />
            </div>
          );
        })}
      </div>
    </section>
  );
}
