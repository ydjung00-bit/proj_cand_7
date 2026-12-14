import { useEffect, useRef, useState } from "react";
import { Anchor, Bell, ChevronDown, Heart, Leaf, LineChart, MapPin, Package, RefreshCw, Search, ShieldCheck, Sparkles, Sprout, Waves, X } from "lucide-react";
import { getCategoryTheme } from "../theme";

const REGION_GROUPS = [
  { label: "수도권 (서울 · 인천 · 경기)", regions: ["서울", "인천", "경기"] },
  { label: "충청권 (대전 · 충남 · 충북)", regions: ["대전", "충남", "충북"] },
  { label: "영남권 (부산 · 대구 · 울산 · 경남 · 경북)", regions: ["부산", "대구", "울산", "경남", "경북"] },
  { label: "호남권 (광주 · 전남 · 전북)", regions: ["광주", "전남", "전북"] },
  { label: "강원 · 제주", regions: ["강원", "제주"] },
];

const COAST_GROUPS = [
  { label: "동해안 위판장 (강원 · 경북)", ids: [30, 31, 32, 33, 34, 35] },
  { label: "남해안 위판장 (전남 · 경남)", ids: [36, 37, 38, 39, 40, 41, 42] },
  { label: "서해안 위판장 (인천 · 경기 · 충남 · 전북 · 전남)", ids: [43, 44, 45, 46, 47, 48, 49] },
];
const COAST_MARKET_IDS = new Set(COAST_GROUPS.flatMap((g) => g.ids));

export default function Navbar({
  markets,
  selectedMarketId,
  onSelectMarket,
  onRefreshDetection,
  isBatchRunning,
  lastBatchInfo,
  activeCategory,
  activeView = "dashboard",
  onTogglePriceTrends,
  onToggleAdmin,
  isMarketFavorited = false,
  onToggleFavoriteMarket,
  alerts = [],
  onSelectAlert,
  browserPushEnabled = false,
  onToggleBrowserPush,
  browserPushNote = "",
  marketItems = [],
  selectedItem = null,
  onSelectItem,
  onOpenItemPriceTrend,
}) {
  const [alertMenuOpen, setAlertMenuOpen] = useState(false);
  const [itemMenuOpen, setItemMenuOpen] = useState(false);
  const [itemSearch, setItemSearch] = useState("");
  const alertMenuRef = useRef(null);
  const itemMenuRef = useRef(null);

  useEffect(() => {
    if (!itemMenuOpen) return;
    const handleOutside = (e) => {
      if (itemMenuRef.current && !itemMenuRef.current.contains(e.target)) {
        setItemMenuOpen(false);
      }
    };
    const handleKey = (e) => {
      if (e.key === "Escape") setItemMenuOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [itemMenuOpen]);

  const sortedMarketItems = [...marketItems].sort(
    (a, b) => (b.today_volume_kg || 0) - (a.today_volume_kg || 0)
  );
  const filteredMarketItems = itemSearch.trim()
    ? sortedMarketItems.filter((it) =>
        (it.item_name || it.species_name || "")
          .toLowerCase()
          .includes(itemSearch.trim().toLowerCase())
      )
    : sortedMarketItems;

  useEffect(() => {
    if (!alertMenuOpen) return;
    const handleOutside = (e) => {
      if (alertMenuRef.current && !alertMenuRef.current.contains(e.target)) {
        setAlertMenuOpen(false);
      }
    };
    const handleKey = (e) => {
      if (e.key === "Escape") setAlertMenuOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [alertMenuOpen]);
  const apiBase = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/+$/, "");
  const adminHref = `${apiBase}/admin/`;
  const theme = getCategoryTheme(activeCategory);
  const activeMarket = markets.find((m) => m.market_id === selectedMarketId);
  const coveredRegions = new Set(REGION_GROUPS.flatMap((g) => g.regions));
  const hubMarkets = markets.filter((m) => !COAST_MARKET_IDS.has(m.market_id));
  const extraMarkets = hubMarkets.filter((m) => !coveredRegions.has(m.region));

  const BrandIcon =
    activeCategory === "VEGETABLE"
      ? Leaf
      : activeCategory === "FRUIT"
      ? Sprout
      : Waves;

  return (
    <header className={`relative z-30 border-b bg-slate-900 text-white shadow-lg transition-colors ${theme.tw.headerBorder}`}>
      <div className="mx-auto flex flex-wrap items-center justify-between gap-3 px-4 py-3 lg:px-6">
        {/* Brand Logo */}
        <div className="flex items-center gap-3">
          <div
            className={`flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br shadow-md transition-all ${theme.tw.brandGradient}`}
          >
            <BrandIcon className="h-5 w-5 text-white" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-extrabold tracking-tight text-white">
                식탁의 바다와 대지{" "}
                <span className={`text-sm font-black sm:text-base ${theme.tw.brandAccent}`}>
                  · AgriSea Table
                </span>
              </h1>
              <span
                className={`hidden items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold sm:inline-flex ${theme.tw.badgeBorder}`}
              >
                <Sparkles className="h-3 w-3" />
                전국 {markets.length || 0}개 {theme.label} 시장 · DL 7일 예측 &amp; LLM
              </span>
            </div>
            <p className="text-xs text-slate-400">{theme.subtitle}</p>
          </div>
        </div>

        {/* Market Selector & AI Detection Batch Trigger */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
          <div className="relative flex items-center">
            <MapPin className={`pointer-events-none absolute left-3 h-4 w-4 ${theme.tw.iconText}`} />
            <select
              aria-label="도매시장 선택"
              value={selectedMarketId || ""}
              onChange={(e) => onSelectMarket(Number(e.target.value))}
              className={`appearance-none rounded-xl border border-slate-700 bg-slate-800/95 py-2 pl-9 pr-9 text-sm font-semibold text-white shadow-inner transition focus:outline-none focus:ring-2 ${theme.tw.selectHover}`}
            >
              {REGION_GROUPS.map((group) => {
                const groupMarkets = hubMarkets.filter((m) =>
                  group.regions.includes(m.region)
                );
                if (groupMarkets.length === 0) return null;
                return (
                  <optgroup key={group.label} label={group.label}>
                    {groupMarkets.map((m) => {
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
                  </optgroup>
                );
              })}
              {COAST_GROUPS.map((group) => {
                const groupMarkets = markets.filter((m) =>
                  group.ids.includes(m.market_id)
                );
                if (groupMarkets.length === 0) return null;
                return (
                  <optgroup key={group.label} label={group.label}>
                    {groupMarkets.map((m) => {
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
                  </optgroup>
                );
              })}
              {extraMarkets.length > 0 && (
                <optgroup label="기타 권역">
                  {extraMarkets.map((m) => {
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
                </optgroup>
              )}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 h-4 w-4 text-slate-400" />
          </div>

          {onToggleFavoriteMarket && selectedMarketId && (
            <button
              type="button"
              onClick={onToggleFavoriteMarket}
              title={isMarketFavorited ? "관심 시장 해제" : "관심 시장 찜하기"}
              aria-label="관심 시장 찜하기"
              className={`inline-flex items-center justify-center rounded-xl border p-2 transition ${
                isMarketFavorited
                  ? "border-rose-400/60 bg-rose-500/20 text-rose-300 hover:bg-rose-500/30"
                  : "border-slate-700 bg-slate-800/90 text-slate-300 hover:border-slate-500 hover:text-white"
              }`}
            >
              <Heart className={`h-4 w-4 ${isMarketFavorited ? "fill-rose-400 text-rose-400" : ""}`} />
            </button>
          )}

          {/* Market Handled Items Popup (sorted by daily volume desc) */}
          {selectedMarketId && onSelectItem && (
            <div className="relative" ref={itemMenuRef}>
              <button
                type="button"
                data-testid="navbar-item-picker-btn"
                onClick={() => setItemMenuOpen((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-bold transition ${
                  itemMenuOpen || selectedItem
                    ? "border-cyan-400/70 bg-cyan-500/20 text-cyan-200 hover:bg-cyan-500/30"
                    : "border-slate-700 bg-slate-800/90 text-slate-200 hover:border-slate-500 hover:text-white"
                }`}
              >
                <Package className="h-3.5 w-3.5 text-cyan-300" />
                <span>
                  {selectedItem
                    ? `${selectedItem} (${sortedMarketItems.length})`
                    : `취급 품목 (${sortedMarketItems.length})`}
                </span>
                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
              </button>

              {itemMenuOpen && (
                <div
                  data-testid="navbar-item-picker-popup"
                  className="absolute right-0 z-50 mt-2 w-80 overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl sm:w-96"
                >
                  <div className="flex items-center justify-between border-b border-slate-100 bg-slate-900 px-4 py-2.5 text-white">
                    <div>
                      <div className="text-xs font-extrabold">
                        {activeMarket?.short_name || "선택 시장"} 취급 품목
                      </div>
                      <div className="text-[10px] text-slate-300">
                        일일 출하량 많은 순서대로 정렬됨
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setItemMenuOpen(false)}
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
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs font-semibold text-slate-800 focus:border-cyan-500 focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
                    {filteredMarketItems.length === 0 ? (
                      <div className="px-4 py-6 text-center text-xs text-slate-400">
                        취급 품목 정보가 없습니다.
                      </div>
                    ) : (
                      filteredMarketItems.map((it, idx) => {
                        const name = it.item_name || it.species_name;
                        const isActive = selectedItem === name;
                        return (
                          <div
                            key={name}
                            className={`flex items-center justify-between gap-2 px-4 py-2.5 transition ${
                              isActive ? "bg-cyan-50/80" : "hover:bg-slate-50"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                onSelectItem(isActive ? null : name);
                                setItemMenuOpen(false);
                                setItemSearch("");
                              }}
                              className="flex min-w-0 flex-1 items-center gap-2 text-left"
                            >
                              <span
                                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[10px] font-black ${
                                  idx === 0
                                    ? "bg-cyan-600 text-white"
                                    : "bg-slate-100 text-slate-600"
                                }`}
                              >
                                {idx + 1}
                              </span>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate text-xs font-extrabold text-slate-900">
                                    {name}
                                  </span>
                                  <span className="text-[10px] font-bold text-cyan-700">
                                    {Math.round(it.today_volume_kg || 0).toLocaleString()}kg
                                  </span>
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  {Math.round(it.today_price_per_kg || 0).toLocaleString()}원/kg · 평월 대비 {Math.round(it.surge_ratio || 0)}%
                                </div>
                              </div>
                            </button>

                            {onOpenItemPriceTrend && (
                              <button
                                type="button"
                                onClick={() => {
                                  setItemMenuOpen(false);
                                  setItemSearch("");
                                  onOpenItemPriceTrend(name);
                                }}
                                className="shrink-0 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[10px] font-extrabold text-indigo-700 hover:bg-indigo-100"
                              >
                                추이 보기
                              </button>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {activeMarket && (
            <div className="hidden items-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-800/60 px-3 py-2 text-xs text-slate-300 xl:flex">
              <Anchor className={`h-3.5 w-3.5 ${theme.tw.iconText}`} />
              <span>{activeMarket.region} 권역</span>
            </div>
          )}

          <button
            type="button"
            onClick={onTogglePriceTrends}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-bold transition ${
              activeView === "price-trends"
                ? "border-indigo-400 bg-indigo-600 text-white shadow-sm"
                : "border-slate-700 bg-slate-800/80 text-slate-200 hover:border-slate-500 hover:bg-slate-800 hover:text-white"
            }`}
          >
            <LineChart className={`h-3.5 w-3.5 ${activeView === "price-trends" ? "text-white" : theme.tw.iconText}`} />
            <span>일일 가격 추이</span>
          </button>

          <button
            type="button"
            onClick={onToggleAdmin}
            title="관리자 운영 대시보드"
            className={`hidden items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-semibold transition lg:inline-flex ${
              activeView === "admin"
                ? "border-cyan-400 bg-cyan-600 text-white shadow-sm"
                : "border-slate-700 bg-slate-800/80 text-slate-300 hover:border-slate-500 hover:bg-slate-800 hover:text-white"
            }`}
          >
            <ShieldCheck className={`h-3.5 w-3.5 ${activeView === "admin" ? "text-white" : theme.tw.iconText}`} />
            <span>Admin</span>
          </button>

          <button
            type="button"
            onClick={onRefreshDetection}
            disabled={isBatchRunning}
            className={`inline-flex items-center gap-2 rounded-xl bg-gradient-to-r px-3.5 py-2 text-sm font-bold shadow-md transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-65 ${theme.tw.ctaBtn}`}
          >
            <RefreshCw
              className={`h-4 w-4 ${isBatchRunning ? "animate-spin" : ""}`}
            />
            <span>
              {isBatchRunning ? "DL 예측 분석중..." : "오늘의 AI 탐지 새로고침"}
            </span>
          </button>

          {/* In-App & Browser Push Notification Bell */}
          <div className="relative" ref={alertMenuRef}>
            <button
              type="button"
              onClick={() => setAlertMenuOpen((prev) => !prev)}
              aria-label="제철 가성비 알림"
              aria-expanded={alertMenuOpen}
              data-testid="alert-bell-button"
              className={`relative inline-flex items-center justify-center rounded-xl border p-2 transition ${
                alerts.length > 0
                  ? "border-amber-400/60 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25"
                  : "border-slate-700 bg-slate-800/90 text-slate-300 hover:border-slate-500 hover:text-white"
              }`}
            >
              <Bell className="h-4 w-4" />
              {alerts.length > 0 && (
                <span
                  data-testid="alert-badge-count"
                  className="absolute -right-1.5 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-black text-white shadow"
                >
                  {alerts.length > 9 ? "9+" : alerts.length}
                </span>
              )}
            </button>

            {alertMenuOpen && (
              <div
                role="menu"
                data-testid="alert-dropdown"
                className="absolute right-0 mt-2 w-80 overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl sm:w-96"
              >
                <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-4 py-2.5">
                  <span className="text-xs font-extrabold text-slate-800">
                    제철 가성비 알림 ({alerts.length})
                  </span>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-bold text-slate-600">
                    <span>브라우저 알림 받기</span>
                    <input
                      type="checkbox"
                      checked={browserPushEnabled}
                      onChange={(e) => onToggleBrowserPush?.(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 accent-cyan-600"
                    />
                  </label>
                </div>

                {browserPushNote && (
                  <div className="border-b border-amber-100 bg-amber-50 px-4 py-1.5 text-[11px] font-semibold text-amber-800">
                    {browserPushNote}
                  </div>
                )}

                <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
                  {alerts.length === 0 ? (
                    <div className="px-4 py-6 text-center text-xs text-slate-500">
                      목표 조건에 도달한 관심 품목이 아직 없습니다.
                      <br />
                      <span className="text-[11px] text-slate-400">
                        품목 카드 또는 내 관심 목록의 종 아이콘에서 조건을 설정해 보세요.
                      </span>
                    </div>
                  ) : (
                    alerts.map((alert) => (
                      <button
                        key={alert.id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setAlertMenuOpen(false);
                          onSelectAlert?.(alert);
                        }}
                        className="flex w-full flex-col gap-1 px-4 py-3 text-left transition hover:bg-cyan-50/60"
                      >
                        <span className="text-xs font-bold leading-snug text-slate-900">
                          {alert.message}
                        </span>
                        <span className="text-[10px] font-semibold text-cyan-700">
                          클릭하여 {alert.marketShortName} · {alert.itemName} 바로 보기 →
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Optional live batch toast bar */}
      {lastBatchInfo && (
        <div className={`border-t px-4 py-1.5 text-xs lg:px-6 ${theme.tw.toastBar}`}>
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">
              ✅ {lastBatchInfo.message} ({lastBatchInfo.duration_ms}ms)
            </span>
            <span className={`hidden sm:inline ${theme.tw.toastSub}`}>
              기준일 {lastBatchInfo.target_date} · 실행시각{" "}
              {lastBatchInfo.run_at?.replace("T", " ")}
            </span>
          </div>
        </div>
      )}
    </header>
  );
}
