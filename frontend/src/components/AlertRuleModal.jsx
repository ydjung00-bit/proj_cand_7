import { useEffect, useState } from "react";
import { Bell, Check, Trash2, X } from "lucide-react";

const SURGE_PRESETS = [
  { label: "설정 안 함", value: null },
  { label: "+200% 이상", value: 200 },
  { label: "+300% 이상", value: 300 },
  { label: "+500% 이상", value: 500 },
];

export default function AlertRuleModal({
  target,
  existingRule,
  onSave,
  onDelete,
  onClose,
}) {
  const [minSurgeRatio, setMinSurgeRatio] = useState(
    existingRule?.minSurgeRatio ?? 200
  );
  const [maxPriceInput, setMaxPriceInput] = useState(
    existingRule?.maxPricePerKg != null ? String(existingRule.maxPricePerKg) : ""
  );

  useEffect(() => {
    setMinSurgeRatio(existingRule?.minSurgeRatio ?? 200);
    setMaxPriceInput(
      existingRule?.maxPricePerKg != null ? String(existingRule.maxPricePerKg) : ""
    );
  }, [target, existingRule]);

  if (!target) return null;

  const currentPrice =
    target.currentPricePerKg != null ? Math.round(target.currentPricePerKg) : null;
  const currentSurge =
    target.currentSurgeRatio != null ? Math.round(target.currentSurgeRatio) : null;

  const handleSubmit = (e) => {
    e.preventDefault();
    const parsedPrice = Number(String(maxPriceInput).replace(/,/g, "").trim());
    const validPrice =
      maxPriceInput.trim() !== "" && Number.isFinite(parsedPrice) && parsedPrice > 0
        ? Math.round(parsedPrice)
        : null;

    if (minSurgeRatio == null && validPrice == null) {
      if (existingRule) {
        onDelete?.(existingRule.id);
      }
      onClose();
      return;
    }

    onSave({
      category: target.category,
      marketId: target.marketId,
      marketShortName: target.marketShortName,
      itemName: target.itemName,
      minSurgeRatio,
      maxPricePerKg: validPrice,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="alert-rule-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-900 px-5 py-3.5 text-white">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-amber-400" />
            <h2 id="alert-rule-modal-title" className="text-sm font-extrabold">
              제철 가성비 알림 조건 설정
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5">
            <div className="text-xs font-extrabold text-amber-900">
              ⭐ {target.marketShortName} · {target.itemName}
            </div>
            {(currentSurge != null || currentPrice != null) && (
              <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] font-semibold text-amber-800/80">
                {currentSurge != null && (
                  <span>현재 출하량: 평월 대비 {currentSurge}%</span>
                )}
                {currentPrice != null && (
                  <span>현재 경락가: {currentPrice.toLocaleString()}원/kg</span>
                )}
              </div>
            )}
          </div>

          {/* Condition A: Surge Ratio */}
          <div className="space-y-2">
            <label className="block text-xs font-extrabold text-slate-800">
              1. 출하량 급증 조건 (평월 대비)
            </label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {SURGE_PRESETS.map((preset) => {
                const active = minSurgeRatio === preset.value;
                return (
                  <button
                    key={String(preset.value)}
                    type="button"
                    onClick={() => setMinSurgeRatio(preset.value)}
                    className={`rounded-xl border px-2.5 py-2 text-xs font-bold transition ${
                      active
                        ? "border-cyan-600 bg-cyan-50 text-cyan-800 ring-2 ring-cyan-500/20"
                        : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Condition B: Target Price */}
          <div className="space-y-2">
            <label
              htmlFor="alert-target-price-input"
              className="block text-xs font-extrabold text-slate-800"
            >
              2. 목표 단가 조건 (kg당 경락가 이하 도달 시)
            </label>
            <div className="relative flex items-center">
              <input
                id="alert-target-price-input"
                type="number"
                min="0"
                step="100"
                placeholder="예: 8000 (비워두면 미사용)"
                value={maxPriceInput}
                onChange={(e) => setMaxPriceInput(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 pr-14 text-sm font-bold text-slate-900 focus:border-cyan-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-cyan-500/20"
              />
              <span className="pointer-events-none absolute right-3.5 text-xs font-bold text-slate-400">
                원/kg
              </span>
            </div>
            {currentPrice != null && currentPrice > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setMaxPriceInput(String(Math.round((currentPrice * 0.9) / 100) * 100))
                  }
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                >
                  현재가 -10%
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setMaxPriceInput(String(Math.round((currentPrice * 0.8) / 100) * 100))
                  }
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                >
                  현재가 -20%
                </button>
                {maxPriceInput && (
                  <button
                    type="button"
                    onClick={() => setMaxPriceInput("")}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-50"
                  >
                    단가 조건 해제
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
            {existingRule ? (
              <button
                type="button"
                onClick={() => {
                  onDelete?.(existingRule.id);
                  onClose();
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
                알림 삭제
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-600 transition hover:bg-slate-50"
              >
                취소
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-extrabold text-white shadow-sm transition hover:bg-slate-800"
              >
                <Check className="h-3.5 w-3.5" />
                조건 저장
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
