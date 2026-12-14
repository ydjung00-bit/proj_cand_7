import { Bell, Star, X } from "lucide-react";
import { CATEGORY_KEYS, CATEGORY_THEMES } from "../theme";

export default function CategoryTab({
  activeCategory,
  onSelectCategory,
  marketCount,
  selectedMarketName,
  favorites = [],
  onSelectFavorite,
  onRemoveFavorite,
  alertRules = {},
  onOpenFavoriteAlert,
}) {
  return (
    <div className="relative z-20 border-b border-slate-200 bg-white/95 px-4 py-2.5 shadow-sm backdrop-blur lg:px-6">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div
          role="tablist"
          aria-label="실시간 제철 품목 대분류"
          className="inline-flex flex-wrap items-center gap-2"
        >
          {CATEGORY_KEYS.map((key) => {
            const theme = CATEGORY_THEMES[key];
            const isActive = activeCategory === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={isActive}
                data-category-tab={key}
                onClick={() => onSelectCategory(key)}
                className={`group flex items-center gap-2 rounded-xl border px-3.5 py-2 text-left transition-all ${
                  isActive
                    ? theme.tw.tabActive
                    : "border-slate-200 bg-slate-50/80 text-slate-700 hover:border-slate-300 hover:bg-white"
                }`}
              >
                <span className="text-base leading-none">{theme.emoji}</span>
                <div className="flex flex-col sm:flex-row sm:items-baseline sm:gap-1.5">
                  <span className="text-xs font-extrabold tracking-tight sm:text-sm">
                    {theme.label}
                  </span>
                  <span
                    className={`hidden text-[10px] font-semibold md:inline ${
                      isActive ? theme.tw.tabActiveSub : "text-slate-400"
                    }`}
                  >
                    {theme.tabSubtitle}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        <div className="hidden items-center gap-2 text-xs text-slate-500 xl:flex">
          <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">
            활성 시장 {marketCount || 0}곳
          </span>
          {selectedMarketName && (
            <span className="text-slate-400">
              현재 기준: <strong className="text-slate-700">{selectedMarketName}</strong>
            </span>
          )}
        </div>
      </div>

      {favorites.length > 0 && (
        <div
          data-testid="favorites-bar"
          className="mt-2 flex items-center gap-1.5 overflow-x-auto border-t border-slate-100 pt-2"
        >
          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-extrabold text-amber-600">
            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
            내 관심 목록
          </span>
          {favorites.map((fav) => {
            const ruleKey = fav.itemName
              ? `${fav.category}::${fav.marketId}::${fav.itemName}`
              : null;
            const hasRule = Boolean(ruleKey && alertRules[ruleKey]);
            return (
              <span
                key={fav.id}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-200 bg-amber-50/80 pl-2.5 pr-1 py-0.5 text-[11px] font-bold text-amber-900"
              >
                <button
                  type="button"
                  onClick={() => onSelectFavorite?.(fav)}
                  className="hover:underline"
                >
                  ⭐ {fav.marketShortName}
                  {fav.itemName ? ` · ${fav.itemName}` : ""}
                </button>
                {fav.itemName && onOpenFavoriteAlert && (
                  <button
                    type="button"
                    onClick={() => onOpenFavoriteAlert(fav)}
                    title={hasRule ? "알림 조건 수정" : "알림 조건 설정"}
                    aria-label={`${fav.itemName} 알림 조건 설정`}
                    className={`rounded-full p-0.5 transition ${
                      hasRule
                        ? "bg-amber-200/80 text-amber-800"
                        : "text-amber-600/70 hover:bg-amber-200/70 hover:text-amber-900"
                    }`}
                  >
                    <Bell className={`h-3 w-3 ${hasRule ? "fill-amber-500 text-amber-700" : ""}`} />
                  </button>
                )}
                {onRemoveFavorite && (
                  <button
                    type="button"
                    onClick={() => onRemoveFavorite(fav.id)}
                    aria-label="관심 목록 삭제"
                    className="rounded-full p-0.5 text-amber-600/70 hover:bg-amber-200/70 hover:text-amber-900"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
