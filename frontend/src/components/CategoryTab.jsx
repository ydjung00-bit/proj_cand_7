import { CATEGORY_KEYS, CATEGORY_THEMES } from "../theme";

export default function CategoryTab({
  activeCategory,
  onSelectCategory,
  marketCount,
  selectedMarketName,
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
    </div>
  );
}
