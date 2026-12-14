import { useEffect, useMemo, useState } from "react";
import {
  CalendarCheck,
  ExternalLink,
  Footprints,
  MapPin,
  Navigation,
  Star,
  Store,
  Utensils,
} from "lucide-react";
import { getCategoryTheme } from "../theme";

export default function RestaurantList({
  restaurants,
  selectedItem,
  focusedRestaurantId,
  highlightedRestaurantId = null,
  onFocusRestaurant,
  onOpenReserve,
  onClearItem,
  loading,
  activeCategory,
}) {
  const theme = getCategoryTheme(activeCategory);
  const [selectedSubCategory, setSelectedSubCategory] = useState("전체");
  const [visibleCount, setVisibleCount] = useState(24);

  useEffect(() => {
    setSelectedSubCategory("전체");
    setVisibleCount(24);
  }, [activeCategory]);

  useEffect(() => {
    setVisibleCount(24);
  }, [selectedItem, selectedSubCategory, restaurants.length]);

  const filteredRestaurants = useMemo(() => {
    if (selectedSubCategory === "전체") return restaurants;
    return restaurants.filter((r) => r.category === selectedSubCategory);
  }, [restaurants, selectedSubCategory]);

  const visibleRestaurants = useMemo(
    () => filteredRestaurants.slice(0, visibleCount),
    [filteredRestaurants, visibleCount]
  );

  useEffect(() => {
    if (!highlightedRestaurantId) return;
    const idx = filteredRestaurants.findIndex((r) => r.id === highlightedRestaurantId);
    if (idx === -1 && selectedSubCategory !== "전체") {
      setSelectedSubCategory("전체");
      return;
    }
    if (idx >= visibleCount) {
      setVisibleCount(idx + 6);
    }
    const timer = window.setTimeout(() => {
      const el = document.querySelector(
        `[data-restaurant-id="${highlightedRestaurantId}"]`
      );
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 90);
    return () => window.clearTimeout(timer);
  }, [highlightedRestaurantId, filteredRestaurants, visibleCount, selectedSubCategory]);

  const titleText = selectedItem
    ? `오늘 들어온 '${selectedItem}' 취급 ${theme.placeNoun}`
    : `시장 인근 스마트 추천 ${theme.placeNoun}`;

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Store className={`h-4 w-4 ${theme.tw.iconStrong}`} />
          <h3 className="text-sm font-extrabold text-slate-900">{titleText}</h3>
          <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[11px] font-bold text-slate-700">
            {filteredRestaurants.length}
          </span>
        </div>

        {selectedItem && (
          <button
            type="button"
            onClick={onClearItem}
            className={`text-xs font-bold hover:underline ${theme.tw.linkText}`}
          >
            전체 보기
          </button>
        )}
      </div>

      {/* Category Filter Pills */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {theme.placeCategoryChips.map((cat) => {
          const active = selectedSubCategory === cat;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedSubCategory(cat)}
              className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                active
                  ? theme.tw.pillActive
                  : `border border-slate-200 bg-white text-slate-600 ${theme.tw.outlineHover}`
              }`}
            >
              {cat}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="space-y-2.5">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-28 animate-pulse rounded-2xl border border-slate-200 bg-white p-3.5"
            />
          ))}
        </div>
      ) : filteredRestaurants.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500">
          선택한 조건({selectedItem || "전체"} / {selectedSubCategory})에 맞는
          반경 10km 내 등록된 {theme.emptyPlaceMessage}이 없습니다.
        </div>
      ) : (
        <div className="space-y-2.5">
          {visibleRestaurants.map((rest) => {
            const isFocused = focusedRestaurantId === rest.id;
            const isHighlighted = highlightedRestaurantId === rest.id;
            const kakaoDirUrl = `https://map.kakao.com/link/to/${encodeURIComponent(
              rest.name
            )},${rest.lat},${rest.lon}`;

            return (
              <article
                key={rest.id}
                data-restaurant-id={rest.id}
                onClick={() => onFocusRestaurant(rest)}
                className={`cursor-pointer rounded-2xl border p-3.5 transition-all ${
                  isHighlighted
                    ? "border-cyan-500 bg-cyan-50/60 shadow-lg ring-4 ring-cyan-400/80 animate-pulse"
                    : isFocused
                    ? `${theme.tw.cardSelected} shadow-md ring-2`
                    : rest.is_seasonal_match
                    ? `${theme.tw.cardSeasonalBorder} bg-white shadow-sm hover:shadow-md`
                    : "border-slate-200 bg-white shadow-sm hover:border-slate-300"
                }`}
              >
                {/* Seasonal Match Banner */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1">
                    {rest.is_pinned && (
                      <span className="inline-flex items-center rounded-full bg-cyan-600 px-2 py-0.5 text-[10px] font-extrabold text-white shadow-sm">
                        📌 제철 우선 추천
                      </span>
                    )}
                    <span
                      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        rest.is_seasonal_match
                          ? `bg-gradient-to-r ${theme.tw.matchBanner}`
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {rest.match_rank_label}
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-0.5 text-xs font-extrabold text-amber-500">
                    <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                    <span className="text-slate-900">{rest.rating.toFixed(1)}</span>
                  </span>
                </div>

                {/* Title & Category */}
                <div className="mt-2 flex items-baseline justify-between gap-2">
                  <h4 className="text-sm font-extrabold text-slate-900">
                    {rest.name}
                  </h4>
                  <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                    {rest.category}
                  </span>
                </div>

                {/* Signature Menu */}
                <div className="mt-1.5 flex items-start gap-1.5 text-xs text-slate-700">
                  <Utensils className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${theme.tw.iconStrong}`} />
                  <span className="font-semibold">{rest.signature_menu}</span>
                </div>

                {/* Distance & Address */}
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                  <span className={`inline-flex items-center gap-1 font-bold ${theme.tw.priceDown}`}>
                    <Footprints className="h-3.5 w-3.5" />
                    {rest.distance_m > 2000
                      ? `시장에서 ${(rest.distance_m / 1000).toFixed(1)}km (차량 약 ${Math.max(4, Math.round(rest.distance_m / 450))}분)`
                      : `시장에서 ${rest.distance_m.toLocaleString()}m (도보 ${rest.walk_minutes}분)`}
                  </span>
                  <span className="inline-flex items-center gap-1 truncate">
                    <MapPin className="h-3 w-3 shrink-0" />
                    {rest.address}
                  </span>
                </div>

                {/* Action Buttons */}
                <div
                  className="mt-3 flex items-center gap-2 border-t border-slate-100 pt-2.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => onFocusRestaurant(rest)}
                    className={`inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-700 transition ${theme.tw.focusBtnHover}`}
                  >
                    <MapPin className="h-3.5 w-3.5" />
                    지도 보기
                  </button>

                  <a
                    href={kakaoDirUrl}
                    target="_blank"
                    rel="noreferrer"
                    className={`inline-flex flex-1 items-center justify-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-bold transition ${theme.tw.dirBtn}`}
                  >
                    <Navigation className="h-3.5 w-3.5" />
                    길찾기
                    <ExternalLink className="h-2.5 w-2.5 opacity-70" />
                  </a>

                  <button
                    type="button"
                    onClick={() => onOpenReserve(rest)}
                    className={`inline-flex flex-1 items-center justify-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-bold transition ${theme.tw.reserveBtn}`}
                  >
                    <CalendarCheck className="h-3.5 w-3.5" />
                    예약
                  </button>
                </div>
              </article>
            );
          })}
          {filteredRestaurants.length > visibleCount && (
            <button
              type="button"
              onClick={() => setVisibleCount((prev) => prev + 24)}
              className={`w-full rounded-xl border border-slate-200 bg-white py-2.5 text-xs font-bold text-slate-700 shadow-sm transition ${theme.tw.outlineHover}`}
            >
              추천 {theme.placeNoun} 더 보기 ({visibleCount} / {filteredRestaurants.length}곳 표시 중)
            </button>
          )}
        </div>
      )}
    </section>
  );
}
