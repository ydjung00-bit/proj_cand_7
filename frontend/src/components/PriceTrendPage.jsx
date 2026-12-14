import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  BrainCircuit,
  Calendar,
  ChevronDown,
  Download,
  Package,
  Search,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";
import * as XLSX from "xlsx";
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

import { fetchPriceTrends } from "../api/client";
import { getCategoryTheme } from "../theme";
import InfoTooltip from "./InfoTooltip";

function PriceTrendTooltip({ active, payload }) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;
  const price = pt.is_forecast ? pt.predicted_price : pt.actual_price;

  return (
    <div className="rounded-xl border border-slate-700 bg-slate-900/95 px-3.5 py-2.5 text-xs text-white shadow-xl backdrop-blur">
      <div className="flex items-center justify-between gap-4 border-b border-slate-700/80 pb-1.5">
        <span className="font-extrabold">
          {pt.date} ({pt.label})
        </span>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
            pt.is_forecast
              ? "bg-indigo-500/30 text-indigo-200 ring-1 ring-indigo-400/40"
              : pt.day_offset === 0
              ? "bg-amber-500/30 text-amber-200"
              : "bg-slate-700 text-slate-300"
          }`}
        >
          {pt.is_forecast ? "DL 예측" : pt.day_offset === 0 ? "기준일" : "실측"}
        </span>
      </div>
      <div className="mt-2 space-y-1">
        <div className="flex items-center justify-between gap-6">
          <span className="text-slate-300">kg당 경락가</span>
          <span className="font-extrabold text-amber-300">
            {Number(price || 0).toLocaleString()} 원
          </span>
        </div>
        <div className="flex items-center justify-between gap-6">
          <span className="text-slate-300">전일 대비</span>
          <span
            className={`font-bold ${
              pt.daily_change_pct > 0
                ? "text-rose-300"
                : pt.daily_change_pct < 0
                ? "text-emerald-300"
                : "text-slate-300"
            }`}
          >
            {pt.daily_change_pct > 0 ? "+" : ""}
            {pt.daily_change_pct}%
          </span>
        </div>
        <div className="flex items-center justify-between gap-6">
          <span className="text-slate-300">출하량</span>
          <span className="font-semibold text-cyan-300">
            {Math.round(pt.volume_kg || 0).toLocaleString()} kg
          </span>
        </div>
      </div>
    </div>
  );
}

const PERIOD_OPTIONS = [
  { days: 14, label: "±14일", unit: "14일" },
  { days: 30, label: "±30일", unit: "30일" },
  { days: 90, label: "±3개월", unit: "3개월" },
  { days: 180, label: "±6개월", unit: "6개월" },
  { days: 365, label: "±1년", unit: "1년" },
];

export default function PriceTrendPage({
  markets,
  selectedMarketId,
  onSelectMarket,
  activeCategory,
  onSelectCategory,
  selectedItem,
  onSelectItem,
  onBack,
}) {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [itemPopupOpen, setItemPopupOpen] = useState(false);
  const [itemSearch, setItemSearch] = useState("");
  const itemPopupRef = useRef(null);

  useEffect(() => {
    if (!itemPopupOpen) return;
    const handleOutside = (e) => {
      if (itemPopupRef.current && !itemPopupRef.current.contains(e.target)) {
        setItemPopupOpen(false);
      }
    };
    const handleKey = (e) => {
      if (e.key === "Escape") setItemPopupOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [itemPopupOpen]);

  const sortedAvailableItems = useMemo(() => {
    const items = [...(data?.available_items || [])];
    items.sort((a, b) => {
      const volA = a.today_volume_kg ?? 0;
      const volB = b.today_volume_kg ?? 0;
      if (volB !== volA) return volB - volA;
      return (b.surge_ratio ?? 0) - (a.surge_ratio ?? 0);
    });
    return items;
  }, [data?.available_items]);

  const filteredPopupItems = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    if (!q) return sortedAvailableItems;
    return sortedAvailableItems.filter((it) =>
      (it.item_name || "").toLowerCase().includes(q)
    );
  }, [sortedAvailableItems, itemSearch]);

  const theme = getCategoryTheme(activeCategory);
  const periodUnit = PERIOD_OPTIONS.find((opt) => opt.days === days)?.unit || `${days}일`;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchPriceTrends(selectedMarketId, activeCategory, selectedItem, days)
      .then((res) => {
        if (cancelled) return;
        setData(res);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err?.message || "가격 변동 데이터를 불러오지 못했습니다.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedMarketId, activeCategory, selectedItem, days]);

  const series = data?.daily_series || [];
  const forecastStartLabel = useMemo(
    () => series.find((p) => p.day_offset === 0)?.label || "오늘",
    [series]
  );
  const forecastEndLabel = useMemo(
    () => series[series.length - 1]?.label || "D+7",
    [series]
  );

  const summary = data?.summary || {};
  const reversedSeries = useMemo(() => [...series].reverse(), [series]);

  const handleExportExcel = () => {
    if (!reversedSeries.length) return;
    const rows = reversedSeries.map((row) => {
      const avgP = row.avg_price ?? (row.is_forecast ? row.predicted_price : row.actual_price) ?? 0;
      return {
        구분: row.is_forecast ? "AI 예측" : row.day_offset === 0 ? "기준일" : "실측",
        일자: row.date,
        표시: row.label,
        "최소가(원/kg)": row.min_price != null ? row.min_price : "-",
        "평균 경락가(원/kg)": avgP,
        "최대가(원/kg)": row.max_price != null ? row.max_price : "-",
        "전일 대비(%)": row.daily_change_pct ?? 0,
        "출하량(kg)": Math.round(row.volume_kg || 0),
      };
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    ws["!cols"] = [
      { wch: 10 },
      { wch: 13 },
      { wch: 12 },
      { wch: 15 },
      { wch: 18 },
      { wch: 15 },
      { wch: 13 },
      { wch: 14 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "일일가격변동");
    const mName = (data?.market?.short_name || "시장").replace(/[\\/:*?"<>|]/g, "_");
    const iName = (data?.selected_item || "품목").replace(/[\\/:*?"<>|]/g, "_");
    const dt = data?.latest_date || "latest";
    XLSX.writeFile(wb, `${mName}_${iName}_일일가격변동_${dt}.xlsx`);
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-100">
      <div className="mx-auto max-w-7xl space-y-5 px-4 py-5 lg:px-6">
        {/* Top Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>대시보드로 돌아가기</span>
            </button>
            <div>
              <h2 className="text-base font-extrabold text-slate-900 sm:text-lg">
                딥러닝 출하단기예측 · 일일 가격변동 추이
              </h2>
              <p className="text-xs text-slate-500">
                기준일 중심 전·후 {periodUnit}(±{periodUnit}) 실측 경락가와 AI 시계열 예측 단가를 비교합니다.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Category Switch */}
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
              {[
                { key: "SEAFOOD", label: "🐟 수산물" },
                { key: "VEGETABLE", label: "🥬 채소·나물" },
                { key: "FRUIT", label: "🍓 과일·디저트" },
              ].map((cat) => (
                <button
                  key={cat.key}
                  type="button"
                  onClick={() => onSelectCategory(cat.key)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                    activeCategory === cat.key
                      ? "bg-slate-900 text-white shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            {/* Market Select */}
            <select
              aria-label="추이 시장 선택"
              value={selectedMarketId || data?.market?.market_id || ""}
              onChange={(e) => onSelectMarket(Number(e.target.value))}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              {markets.map((m) => {
                const peakName = m.top_peak_item || m.top_peak_species;
                return (
                  <option key={m.market_id} value={m.market_id}>
                    {m.short_name}
                    {peakName
                      ? ` · 🔥${peakName} (${Math.round(m.top_surge_ratio)}%)`
                      : ""}
                  </option>
                );
              })}
            </select>

            {/* Volume-Sorted Item Picker Popup */}
            <div className="relative" ref={itemPopupRef}>
              <button
                type="button"
                data-testid="trend-item-picker-btn"
                onClick={() => setItemPopupOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-indigo-50 px-3 py-2 text-xs font-extrabold text-indigo-900 shadow-sm transition hover:bg-indigo-100"
              >
                <Package className="h-3.5 w-3.5 text-indigo-600" />
                <span>
                  {data?.selected_item || selectedItem || "품목 선택"}
                  {sortedAvailableItems.length > 0
                    ? ` (취급 ${sortedAvailableItems.length}종)`
                    : ""}
                </span>
                <ChevronDown className="h-3.5 w-3.5 text-indigo-600" />
              </button>

              {itemPopupOpen && (
                <div
                  data-testid="trend-item-picker-popup"
                  className="absolute right-0 z-40 mt-2 w-80 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:w-96"
                >
                  <div className="flex items-center justify-between border-b border-slate-100 bg-slate-900 px-4 py-2.5 text-white">
                    <div>
                      <div className="text-xs font-extrabold">
                        {data?.market?.short_name || "선택 시장"} 취급 품목
                      </div>
                      <div className="text-[10px] text-slate-300">
                        일일 출하량 많은 순서대로 정렬됨
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setItemPopupOpen(false)}
                      className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="border-b border-slate-100 p-2.5">
                    <div className="relative flex items-center">
                      <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
                      <input
                        type="text"
                        value={itemSearch}
                        onChange={(e) => setItemSearch(e.target.value)}
                        placeholder="품목명 검색..."
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
                    {filteredPopupItems.length === 0 ? (
                      <div className="px-4 py-6 text-center text-xs text-slate-400">
                        일치하는 품목이 없습니다.
                      </div>
                    ) : (
                      filteredPopupItems.map((it, idx) => {
                        const isActive = it.item_name === data?.selected_item;
                        return (
                          <button
                            key={it.item_name}
                            type="button"
                            onClick={() => {
                              onSelectItem(it.item_name);
                              setItemPopupOpen(false);
                              setItemSearch("");
                            }}
                            className={`flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left transition ${
                              isActive
                                ? "bg-indigo-50/90"
                                : "hover:bg-slate-50"
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <span
                                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[10px] font-black ${
                                  idx === 0
                                    ? "bg-indigo-600 text-white"
                                    : "bg-slate-100 text-slate-600"
                                }`}
                              >
                                {idx + 1}
                              </span>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate text-xs font-extrabold text-slate-900">
                                    {it.item_name}
                                  </span>
                                  {it.surge_ratio >= 200 && (
                                    <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[9px] font-extrabold text-rose-700">
                                      +{Math.round(it.surge_ratio)}%
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] font-semibold text-slate-500">
                                  일일 출하{" "}
                                  <strong className="text-cyan-700">
                                    {it.today_volume_kg != null
                                      ? `${Math.round(it.today_volume_kg).toLocaleString()} kg`
                                      : "-"}
                                  </strong>
                                  {it.record_days != null
                                    ? ` · 실측 ${it.record_days}일`
                                    : ""}
                                </div>
                              </div>
                            </div>

                            <div className="shrink-0 text-right">
                              <div className="text-xs font-black text-slate-900">
                                {Number(it.today_price).toLocaleString()}원
                              </div>
                              <div className="text-[10px] text-slate-400">
                                /kg
                              </div>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Period Toggle */}
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
              {PERIOD_OPTIONS.map((opt) => (
                <button
                  key={opt.days}
                  type="button"
                  onClick={() => setDays(opt.days)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                    days === opt.days
                      ? "bg-indigo-600 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {error && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
            {error}
          </div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>기준일 경락가 ({data?.latest_date || "-"})</span>
              <Calendar className="h-4 w-4 text-slate-400" />
            </div>
            <div className="mt-1.5 text-2xl font-black text-slate-900">
              {Number(summary.today_price || 0).toLocaleString()}
              <span className="ml-1 text-xs font-bold text-slate-500">원/kg</span>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>30일 평균 경락가</span>
              <TrendingUp className="h-4 w-4 text-indigo-500" />
            </div>
            <div className="mt-1.5 text-2xl font-black text-slate-900">
              {Number(summary.avg_30d_price || 0).toLocaleString()}
              <span className="ml-1 text-xs font-bold text-slate-500">원/kg</span>
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              최저 {Number(summary.min_30d_price || 0).toLocaleString()}원 ~ 최고{" "}
              {Number(summary.max_30d_price || 0).toLocaleString()}원
            </div>
          </div>

          <div className="rounded-2xl border border-cyan-200 bg-cyan-50/40 p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-semibold text-cyan-800">
              <span>DL 향후 {periodUnit} 예측 최저가</span>
              <TrendingDown className="h-4 w-4 text-cyan-600" />
            </div>
            <div className="mt-1.5 text-2xl font-black text-cyan-900">
              {Number(summary.forecast_min_price || 0).toLocaleString()}
              <span className="ml-1 text-xs font-bold text-cyan-700">원/kg</span>
            </div>
            <div className="mt-1 text-[11px] font-semibold text-cyan-700">
              예상 최저일: {summary.forecast_min_date || "-"}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>기간 내 가격 변동폭</span>
              <BrainCircuit className="h-4 w-4 text-amber-500" />
            </div>
            <div className="mt-1.5 text-2xl font-black text-slate-900">
              {summary.volatility_pct ?? 0}
              <span className="ml-0.5 text-sm font-bold text-slate-500">%</span>
            </div>
            <div className="mt-1 flex items-center gap-1 text-[11px] text-slate-500">
              <span>AI 7일 시세 예측</span>
              <InfoTooltip
                tone="light"
                label="예측 모델 정보"
                content={`예측 모델: ${summary.model_name || "MLPRegressor(64,32)-TimeSeries"}`}
              />
            </div>
          </div>
        </div>

        {/* Main Price Chart */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                {data?.market?.short_name || "-"} · {theme.emoji} {data?.selected_item || "-"} 일일 경락가 · 출하량 변동 추이
              </h3>
              <p className="text-xs text-slate-500">
                실선(주황): 과거 {periodUnit} 실측 경락가 · 점선(남색): 향후 {periodUnit} AI 예측 단가 · 영역(청록): 출하량 (kg) · 회색 점선: 30일 평균가
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-600">
              <span className="inline-flex items-center gap-1">
                <span
                  className="h-2.5 w-2.5 rounded-sm"
                  style={{ backgroundColor: theme.hex.primary }}
                />
                출하량 (kg)
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-0.5 w-3.5 bg-amber-500" />
                실측 경락가
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-0.5 w-3.5 border-t-2 border-dashed border-indigo-600" />
                AI 예측 단가
              </span>
            </div>
          </div>

          {loading ? (
            <div className="h-72 animate-pulse rounded-xl bg-slate-100" />
          ) : (
            <div className="h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={series} margin={{ top: 10, right: 12, left: 0, bottom: 4 }}>
                  <defs>
                    <linearGradient id="trendVolAreaGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={theme.hex.primary} stopOpacity={0.34} />
                      <stop offset="95%" stopColor={theme.hex.primary} stopOpacity={0.04} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  {series.length > 0 && (
                    <ReferenceArea
                      yAxisId="price"
                      x1={forecastStartLabel}
                      x2={forecastEndLabel}
                      fill="#6366f1"
                      fillOpacity={0.08}
                    />
                  )}
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: "#64748b" }}
                    minTickGap={18}
                  />
                  <YAxis
                    yAxisId="vol"
                    tick={{ fontSize: 10, fill: "#64748b" }}
                    tickLine={false}
                    axisLine={false}
                    width={46}
                    tickFormatter={(v) =>
                      v >= 1000 ? `${(v / 1000).toFixed(0)}t` : `${Math.round(v)}`
                    }
                  />
                  <YAxis
                    yAxisId="price"
                    orientation="right"
                    tick={{ fontSize: 10, fill: "#d97706" }}
                    tickLine={false}
                    axisLine={false}
                    width={56}
                    tickFormatter={(v) =>
                      v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)}`
                    }
                  />
                  <Tooltip content={<PriceTrendTooltip />} />
                  {summary.avg_30d_price > 0 && (
                    <ReferenceLine
                      yAxisId="price"
                      y={summary.avg_30d_price}
                      stroke="#94a3b8"
                      strokeDasharray="4 4"
                    />
                  )}
                  <Area
                    yAxisId="vol"
                    type="monotone"
                    dataKey="volume_kg"
                    stroke={theme.hex.primary}
                    strokeWidth={2}
                    fill="url(#trendVolAreaGrad)"
                    connectNulls
                    name="출하량 (kg)"
                  />
                  <Line
                    yAxisId="price"
                    type="monotone"
                    dataKey="actual_price"
                    stroke="#f59e0b"
                    strokeWidth={2.5}
                    dot={{ r: 2.5, fill: "#f59e0b" }}
                    connectNulls
                    name="실측 경락가"
                  />
                  <Line
                    yAxisId="price"
                    type="monotone"
                    dataKey="predicted_price"
                    stroke="#4f46e5"
                    strokeWidth={2.5}
                    strokeDasharray="5 4"
                    dot={{ r: 3.5, fill: "#4f46e5" }}
                    connectNulls={false}
                    name="AI 예측 단가"
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}

          {summary.optimal_buy_comment && (
            <div className="mt-3 rounded-xl border border-indigo-100 bg-indigo-50/70 px-3.5 py-2.5 text-xs font-medium text-indigo-900">
              <span className="font-extrabold">🤖 AI 구매 최적기 분석:</span>{" "}
              {summary.optimal_buy_comment}
            </div>
          )}
        </div>

        {/* Bottom 2-Column Tables */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          {/* Daily Price Fluctuation Table */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-2">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-slate-900">
                일자별 가격 변동 내역 ({reversedSeries.length}일)
              </h3>
              <button
                type="button"
                onClick={handleExportExcel}
                disabled={!reversedSeries.length || loading}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-600/30 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Excel (.xlsx) 내보내기</span>
              </button>
            </div>
            <div className="max-h-96 overflow-x-auto overflow-y-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 text-[11px] font-bold text-slate-600">
                  <tr>
                    <th className="px-3 py-2">구분</th>
                    <th className="px-3 py-2">일자</th>
                    <th className="px-3 py-2 text-right">최소가 (원/kg)</th>
                    <th className="px-3 py-2 text-right">평균 경락가 (원/kg)</th>
                    <th className="px-3 py-2 text-right">최대가 (원/kg)</th>
                    <th className="px-3 py-2 text-right">전일 대비</th>
                    <th className="px-3 py-2 text-right">출하량 (kg)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {reversedSeries.map((row) => {
                    const avgP = row.avg_price ?? (row.is_forecast ? row.predicted_price : row.actual_price);
                    return (
                      <tr
                        key={`${row.date}-${row.day_offset}`}
                        className={row.is_forecast ? "bg-indigo-50/40" : "hover:bg-slate-50"}
                      >
                        <td className="px-3 py-2">
                          <span
                            className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              row.is_forecast
                                ? "bg-indigo-100 text-indigo-700"
                                : row.day_offset === 0
                                ? "bg-amber-100 text-amber-800"
                                : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {row.is_forecast ? "AI 예측" : row.day_offset === 0 ? "기준일" : "실측"}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 font-semibold text-slate-800">
                          {row.date} <span className="text-slate-400">({row.label})</span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right font-semibold text-cyan-700">
                          {row.min_price != null ? `${Number(row.min_price).toLocaleString()}원` : "-"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right font-extrabold text-slate-900">
                          {avgP != null ? `${Number(avgP).toLocaleString()}원` : "-"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right font-semibold text-rose-700">
                          {row.max_price != null ? `${Number(row.max_price).toLocaleString()}원` : "-"}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-bold ${
                            row.daily_change_pct > 0
                              ? "text-rose-600"
                              : row.daily_change_pct < 0
                              ? "text-emerald-600"
                              : "text-slate-400"
                          }`}
                        >
                          {row.daily_change_pct != null
                            ? row.daily_change_pct > 0
                              ? `+${row.daily_change_pct}%`
                              : `${row.daily_change_pct}%`
                            : "-"}
                        </td>
                        <td className="px-3 py-2 text-right text-slate-600">
                          {row.volume_kg != null ? `${Math.round(row.volume_kg).toLocaleString()} kg` : "-"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Same-Market Item Price Comparison */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h3 className="mb-3 text-sm font-extrabold text-slate-900">
              같은 시장 품목별 단가 비교 (출하량 순)
            </h3>
            <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
              {sortedAvailableItems.map((it) => {
                const isActive = it.item_name === data?.selected_item;
                return (
                  <button
                    key={it.item_name}
                    type="button"
                    onClick={() => onSelectItem(it.item_name)}
                    className={`w-full rounded-xl border p-3 text-left transition ${
                      isActive
                        ? "border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-300"
                        : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold text-slate-900">
                        {it.item_name}
                        {it.record_days != null && (
                          <span className="ml-1.5 text-[10px] font-semibold text-slate-400">
                            실측 {it.record_days}일
                          </span>
                        )}
                      </span>
                      <span className="text-xs font-black text-slate-900">
                        {Number(it.today_price).toLocaleString()}원/kg
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px]">
                      <span className="text-slate-500">
                        {it.today_volume_kg != null
                          ? `출하 ${Math.round(it.today_volume_kg).toLocaleString()}kg · `
                          : ""}
                        30일 평균 {Number(it.avg_30d_price).toLocaleString()}원
                      </span>
                      <span
                        className={`font-bold ${
                          it.price_change_pct < 0 ? "text-emerald-600" : "text-rose-600"
                        }`}
                      >
                        {it.price_change_pct > 0 ? `+${it.price_change_pct}%` : `${it.price_change_pct}%`}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
