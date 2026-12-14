import { useEffect, useState } from "react";
import {
  Check,
  ChefHat,
  Copy,
  Flame,
  Home,
  Megaphone,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Tent,
} from "lucide-react";
import { getCategoryTheme } from "../theme";
import InfoTooltip from "./InfoTooltip";

const STYLE_TABS = [
  { key: "home", label: "홈쿠킹", icon: Home },
  { key: "camping", label: "캠핑·야외", icon: Tent },
  { key: "biz", label: "점주 카피", icon: Megaphone },
];

export default function LlmRecipeCard({
  recipeData,
  loading,
  activeStyle,
  onSelectStyle,
  onRegenerate,
  activeCategory,
}) {
  const [copied, setCopied] = useState(false);
  const theme = getCategoryTheme(activeCategory);

  useEffect(() => {
    setCopied(false);
  }, [recipeData?.title, recipeData?.style]);

  if (loading && !recipeData) {
    return (
      <section className="animate-pulse rounded-2xl border border-amber-200 bg-white p-4 shadow-sm">
        <div className="h-5 w-48 rounded bg-slate-200" />
        <div className="mt-3 h-10 w-full rounded-xl bg-slate-100" />
        <div className="mt-3 h-28 w-full rounded-xl bg-amber-50/70" />
      </section>
    );
  }

  if (!recipeData) return null;

  const handleCopyMarketing = async () => {
    try {
      if (navigator.clipboard && recipeData.marketing_copy) {
        await navigator.clipboard.writeText(recipeData.marketing_copy);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <section
      data-testid="llm-recipe-card"
      className="overflow-hidden rounded-2xl border border-amber-300/80 bg-gradient-to-b from-amber-50/50 via-white to-white shadow-sm"
    >
      {/* Header */}
      <div className="bg-gradient-to-r from-slate-900 via-amber-950 to-slate-900 px-4 py-3 text-white">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <ChefHat className="h-4 w-4 shrink-0 text-amber-300" />
            <h3 className="truncate text-xs font-extrabold tracking-tight sm:text-[13px]">
              AI 제철 페어링 레시피 &amp; 마케팅 카피
            </h3>
            <InfoTooltip
              label="큐레이션 엔진 정보"
              content={`큐레이션 엔진: ${recipeData.engine_name || "agrisea-llm-curator-v1"} · 산지·제철 식재료 궁합과 점주용 홍보 문구를 자동 생성합니다.`}
            />
          </div>
          <button
            type="button"
            onClick={onRegenerate}
            disabled={loading}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-amber-400/35 bg-amber-500/20 px-2 py-1 text-[10px] font-bold text-amber-200 transition hover:bg-amber-500/30 disabled:opacity-60"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
            <span>{loading ? "생성중..." : "AI 다시 생성"}</span>
          </button>
        </div>

        {/* Style Mode Switcher */}
        <div className="mt-2.5 grid grid-cols-3 gap-1.5 rounded-xl bg-slate-950/60 p-1">
          {STYLE_TABS.map(({ key, label, icon: Icon }) => {
            const isActive = activeStyle === key;
            return (
              <button
                key={key}
                type="button"
                data-recipe-style={key}
                onClick={() => onSelectStyle(key)}
                className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-bold transition ${
                  isActive
                    ? "bg-amber-400 text-slate-950 shadow-sm"
                    : "text-slate-300 hover:bg-white/10 hover:text-white"
                }`}
              >
                <Icon className="h-3 w-3" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Content */}
      <div className={`space-y-3 p-4 transition-opacity ${loading ? "opacity-60" : "opacity-100"}`}>
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-800">
              <Sparkles className="h-3 w-3" />
              환상 궁합: {recipeData.partner_item}
            </span>
            {recipeData.origin_region && (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                {recipeData.origin_region} 원물
              </span>
            )}
          </div>
          <h4 className="mt-1.5 text-sm font-extrabold leading-snug text-slate-900">
            {recipeData.title}
          </h4>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">
            {recipeData.pairing_summary}
          </p>
        </div>

        {/* Ingredients */}
        {recipeData.ingredients && recipeData.ingredients.length > 0 && (
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/90 p-2.5">
            <p className="mb-1.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
              핵심 제철 재료
            </p>
            <ul className="space-y-1 text-[11px] text-slate-700">
              {recipeData.ingredients.map((ing, i) => (
                <li key={i} className="flex items-start gap-1.5">
                  <span className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${theme.tw.legendSwatch}`} />
                  <span>{ing}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* 3 Steps */}
        {recipeData.steps && recipeData.steps.length > 0 && (
          <div className="space-y-1.5">
            <p className="flex items-center gap-1 text-[11px] font-extrabold text-slate-800">
              <Flame className="h-3.5 w-3.5 text-amber-600" />
              AI 셰프 3단계 초간단 레시피
            </p>
            <ol className="space-y-1.5">
              {recipeData.steps.map((st, idx) => (
                <li
                  key={idx}
                  className="rounded-xl border border-amber-100 bg-white px-3 py-2 text-[11px] leading-relaxed text-slate-700 shadow-sm"
                >
                  {st}
                </li>
              ))}
            </ol>
          </div>
        )}

        {/* Storage Tip */}
        {recipeData.storage_tip && (
          <div className="flex items-start gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/70 px-3 py-2 text-[11px] text-emerald-900">
            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" />
            <span>
              <strong>신선 보관 꿀팁:</strong> {recipeData.storage_tip}
            </span>
          </div>
        )}

        {/* Owner Marketing Copy Box */}
        {recipeData.marketing_copy && (
          <div className="rounded-xl border border-slate-200 bg-slate-900 p-3 text-white">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-300">
                <Megaphone className="h-3 w-3" />
                사장님 매장 POP · 인스타그램 추천 카피
              </span>
              <button
                type="button"
                onClick={handleCopyMarketing}
                className="inline-flex items-center gap-1 rounded-md bg-white/10 px-2 py-0.5 text-[10px] font-bold text-slate-200 transition hover:bg-white/20"
              >
                {copied ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-400" />
                    <span className="text-emerald-300">복사됨</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>문구 복사</span>
                  </>
                )}
              </button>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-200">
              “{recipeData.marketing_copy}”
            </p>
            <p className="mt-1.5 text-right text-[9px] text-slate-400">
              AI 제철 큐레이터
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
