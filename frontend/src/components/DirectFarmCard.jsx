import { useEffect, useState } from "react";
import {
  Award,
  CheckCircle2,
  ExternalLink,
  Leaf,
  MapPin,
  PackageCheck,
  ShoppingBag,
  Sparkles,
  Sprout,
  TrendingUp,
  Truck,
  Utensils,
  X,
} from "lucide-react";
import { getCategoryTheme } from "../theme";

function DirectOrderModal({ farm, topOriginLabel, onClose, theme }) {
  const [quantity, setQuantity] = useState(1);
  const [buyerName, setBuyerName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    setQuantity(1);
    setBuyerName("");
    setPhone("");
    setAddress("");
    setSubmitted(false);
  }, [farm?.id]);

  if (!farm) return null;

  const totalDirect = farm.direct_price * quantity;
  const totalRetail = farm.market_retail_price * quantity;
  const totalSaved = Math.max(0, totalRetail - totalDirect);

  const handleSubmit = (e) => {
    e.preventDefault();
    setSubmitted(true);
  };

  return (
    <div
      className="fixed inset-0 z-[1050] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className={`w-full max-w-md overflow-hidden rounded-3xl border bg-white shadow-2xl ${theme.tw.modalBorder}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={`bg-gradient-to-r px-6 py-4 text-white ${theme.tw.modalHeader}`}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${theme.tw.modalBadge}`}
              >
                <Truck className="h-3 w-3" />
                산지 직송 농가 직거래 (D2C)
              </span>
              <h3 className="mt-1.5 text-lg font-extrabold">
                {farm.farmer_name}
              </h3>
              <p className="text-xs text-slate-300">
                {farm.item_name} · {farm.unit_label} · {topOriginLabel}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-slate-400 transition hover:bg-white/10 hover:text-white"
              aria-label="주문 창 닫기"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="p-6">
          {submitted ? (
            <div className="py-3 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                <CheckCircle2 className="h-9 w-9" />
              </div>
              <h4 className="mt-3 text-lg font-extrabold text-slate-900">
                산지 직송 택배 주문이 완료되었습니다!
              </h4>
              <p className="mt-1 text-xs text-slate-600">
                <strong className="text-slate-900">{farm.farmer_name}</strong>에서{" "}
                오늘({farm.harvest_date}) 산지 선별 후 바로 출고합니다.
              </p>

              <div className="mt-4 space-y-1.5 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-left text-xs text-slate-700">
                <p>
                  <strong className="text-slate-900">주문 상품:</strong>{" "}
                  {farm.item_name} ({farm.unit_label}) × {quantity}박스
                </p>
                <p>
                  <strong className="text-slate-900">수령인:</strong>{" "}
                  {buyerName || "산지직송 고객"} ({phone || "연락처 등록 완료"})
                </p>
                <p>
                  <strong className="text-slate-900">배송지:</strong>{" "}
                  {address || "전국 당일 신선 배송"}
                </p>
                <p className="pt-1 font-extrabold text-emerald-700">
                  총 결제 {totalDirect.toLocaleString()}원 · 유통 마진{" "}
                  {totalSaved.toLocaleString()}원 절약!
                </p>
              </div>

              <div className="mt-5 flex gap-2">
                <a
                  href={farm.order_url || "https://smartstore.naver.com"}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-slate-300 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
                >
                  스마트스토어 보기
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <button
                  type="button"
                  onClick={onClose}
                  className={`flex-1 rounded-xl py-2.5 text-xs font-bold transition ${theme.tw.reserveBtn}`}
                >
                  확인
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className={`rounded-2xl border p-3.5 ${theme.tw.modalInfoBox}`}>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-500">
                    시중 소매가 {totalRetail.toLocaleString()}원
                  </span>
                  <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                    {totalSaved.toLocaleString()}원 절약 🟢
                  </span>
                </div>
                <div className="mt-2 flex items-center justify-between">
                  <div>
                    <p className={`text-xs font-bold ${theme.tw.modalInfoTitle}`}>
                      산지 직송가 ({farm.unit_label})
                    </p>
                    <p className="text-xl font-black text-slate-900">
                      {totalDirect.toLocaleString()}
                      <span className="ml-0.5 text-xs font-semibold">원</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-2 py-1">
                    <button
                      type="button"
                      onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                      className="flex h-6 w-6 items-center justify-center rounded-lg bg-slate-100 text-sm font-bold text-slate-700 hover:bg-slate-200"
                    >
                      -
                    </button>
                    <span className="w-6 text-center text-xs font-extrabold text-slate-900">
                      {quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => setQuantity((q) => Math.min(10, q + 1))}
                      className="flex h-6 w-6 items-center justify-center rounded-lg bg-slate-100 text-sm font-bold text-slate-700 hover:bg-slate-200"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">
                    수령인 성함
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="홍길동"
                    value={buyerName}
                    onChange={(e) => setBuyerName(e.target.value)}
                    className={`w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:outline-none focus:ring-2 ${theme.tw.modalInputFocus}`}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">
                    연락처
                  </label>
                  <input
                    type="tel"
                    required
                    placeholder="010-1234-5678"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className={`w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:outline-none focus:ring-2 ${theme.tw.modalInputFocus}`}
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  산지 직배송 주소
                </label>
                <input
                  type="text"
                  required
                  placeholder="배송받으실 도로명 주소를 입력하세요"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className={`w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:outline-none focus:ring-2 ${theme.tw.modalInputFocus}`}
                />
              </div>

              <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                <span>
                  🌱 농가 소득 <strong className="text-emerald-700">+{farm.farmer_income_increase_rate}</strong>
                </span>
                <span>
                  🌍 물류 탄소 <strong className="text-cyan-700">-{farm.carbon_reduction_rate}</strong>
                </span>
              </div>

              <div className="flex gap-2 pt-1">
                <a
                  href={farm.order_url || "https://smartstore.naver.com"}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-300 px-3 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
                >
                  스마트스토어
                  <ExternalLink className="h-3 w-3" />
                </a>
                <button
                  type="submit"
                  className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r py-2.5 text-xs font-extrabold shadow-md transition ${theme.tw.ctaSolid}`}
                >
                  <ShoppingBag className="h-4 w-4" />
                  {totalDirect.toLocaleString()}원 산지 직송 주문하기
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

export default function DirectFarmCard({
  selectedItem,
  directFarmData,
  loading,
  activeCategory,
  onScrollToPlaces,
  onClearItem,
}) {
  const [selectedFarmIdx, setSelectedFarmIdx] = useState(0);
  const [orderOpen, setOrderOpen] = useState(false);

  const theme = getCategoryTheme(activeCategory);

  useEffect(() => {
    setSelectedFarmIdx(0);
    setOrderOpen(false);
  }, [selectedItem, activeCategory, directFarmData?.item_name]);

  if (!selectedItem) return null;

  if (loading) {
    return (
      <section className="animate-pulse rounded-2xl border border-emerald-200 bg-white p-4 shadow-sm">
        <div className="h-5 w-44 rounded-lg bg-slate-200" />
        <div className="mt-3 h-8 w-full rounded-xl bg-slate-100" />
        <div className="mt-3 h-24 w-full rounded-xl bg-slate-100" />
        <div className="mt-3 flex gap-2">
          <div className="h-9 flex-1 rounded-xl bg-slate-200" />
          <div className="h-9 flex-1 rounded-xl bg-slate-100" />
        </div>
      </section>
    );
  }

  if (!directFarmData) return null;

  const farms = directFarmData.farms || [];
  const activeFarm = farms[selectedFarmIdx] || {
    id: 0,
    item_name: directFarmData.item_name,
    origin_region: directFarmData.top_origin_region,
    farmer_name: directFarmData.farmer_name,
    story: directFarmData.story,
    direct_price: directFarmData.direct_price,
    market_retail_price: directFarmData.market_retail_price,
    consumer_saving: directFarmData.consumer_saving,
    saving_rate_pct: directFarmData.saving_rate_pct,
    unit_label: directFarmData.unit_label || "1박스",
    farmer_income_increase_rate: directFarmData.farmer_income_increase_rate,
    carbon_reduction_rate: directFarmData.carbon_reduction_rate,
    order_url: directFarmData.order_url,
    harvest_date: directFarmData.harvest_date,
    is_top_origin_match: true,
  };

  const retailPrice = Math.max(activeFarm.market_retail_price || 1, 1);
  const directPrice = Math.max(activeFarm.direct_price || 0, 0);
  const directBarPct = Math.min(100, Math.max(18, Math.round((directPrice / retailPrice) * 100)));
  const avatarEmoji =
    activeCategory === "SEAFOOD" ? "⚓" : activeCategory === "FRUIT" ? "🧑‍🌾" : "🌾";

  return (
    <>
      <section
        data-testid="direct-farm-card"
        className="overflow-hidden rounded-2xl border-2 border-emerald-400/70 bg-gradient-to-b from-emerald-50/75 via-white to-white shadow-lg shadow-emerald-950/5"
      >
        {/* Dark Emerald Header + Top Origin Verification Badge */}
        <div className="bg-gradient-to-r from-slate-900 via-emerald-950 to-slate-900 px-4 py-3 text-white">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-base leading-none">🚜</span>
              <h3 className="text-sm font-extrabold tracking-tight">
                산지 직송 농가 직거래
              </h3>
              <span className="rounded-full bg-emerald-400/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300 ring-1 ring-emerald-400/30">
                {theme.emoji} {directFarmData.item_name}
              </span>
            </div>
            {onClearItem && (
              <button
                type="button"
                onClick={onClearItem}
                className="rounded-lg p-1 text-slate-400 transition hover:bg-white/10 hover:text-white"
                title="선택 품목 해제"
                aria-label="선택 품목 해제"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* 1. 산지 인증 뱃지 */}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 rounded-xl border border-emerald-400/30 bg-emerald-900/50 px-2.5 py-2 text-xs">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
            <span className="font-extrabold text-emerald-100">
              📍 산지 1위: {directFarmData.top_origin_region} (당일 출하 비중{" "}
              {Math.round(directFarmData.origin_share * 10) / 10}%)
            </span>
          </div>

          {/* Wholesale Origin Traceback Breakdown Pills */}
          {directFarmData.origin_breakdown && directFarmData.origin_breakdown.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
              <span className="text-slate-400">전국 도매 반입 역추적:</span>
              {directFarmData.origin_breakdown.slice(0, 3).map((ob, idx) => (
                <span
                  key={ob.origin_region}
                  className={`rounded-md px-1.5 py-0.5 font-semibold ${
                    idx === 0
                      ? "bg-emerald-500/25 text-emerald-200 ring-1 ring-emerald-400/40"
                      : "bg-white/10 text-slate-300"
                  }`}
                >
                  {ob.origin_region} {ob.share_pct}%
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-3.5 p-4">
          {/* Multiple farms toggle if available */}
          {farms.length > 1 && (
            <div className="flex flex-wrap gap-1.5">
              {farms.map((farm, idx) => (
                <button
                  key={farm.id}
                  type="button"
                  onClick={() => setSelectedFarmIdx(idx)}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                    idx === selectedFarmIdx
                      ? "bg-emerald-700 text-white shadow-sm"
                      : "border border-slate-200 bg-white text-slate-600 hover:border-emerald-300 hover:text-emerald-800"
                  }`}
                >
                  {farm.origin_region}
                  {farm.is_top_origin_match ? " (1위 산지)" : ""}
                </button>
              ))}
            </div>
          )}

          {/* 2. 농부 스토리 */}
          {directFarmData.has_direct_farm ? (
            <>
              <div className="flex items-start gap-3 rounded-2xl border border-slate-200/80 bg-white p-3 shadow-sm">
                <div className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-2xl shadow-md shadow-emerald-500/20">
                  <span>{avatarEmoji}</span>
                  <span
                    className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-amber-400 text-slate-950 ring-2 ring-white"
                    title="산지 직송 인증 생산자"
                  >
                    <Award className="h-3 w-3" />
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <h4 className="text-xs font-extrabold text-slate-900">
                      {activeFarm.farmer_name}
                    </h4>
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                      <PackageCheck className="h-3 w-3" />
                      오늘 수확 ({activeFarm.harvest_date})
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                    “{activeFarm.story}”
                  </p>
                </div>
              </div>

              {/* 3. 유통 마진 비교 차트 / 비교 뷰 */}
              <div className="rounded-2xl border border-emerald-200/90 bg-slate-50/90 p-3.5">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-slate-800">
                    <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
                    유통 단계 축소 상생 마진 비교
                  </span>
                  <span className="rounded-md bg-white px-2 py-0.5 text-[10px] font-bold text-slate-600 ring-1 ring-slate-200">
                    기준: {activeFarm.unit_label}
                  </span>
                </div>

                {/* Retail Comparison Bar */}
                <div className="space-y-2.5">
                  <div>
                    <div className="mb-1 flex items-center justify-between text-[11px]">
                      <span className="font-medium text-slate-500">
                        기존 복잡 유통 <span className="text-[10px]">(도매+중도매+소매 마진 포함)</span>
                      </span>
                      <span className="font-bold text-slate-400 line-through">
                        {activeFarm.market_retail_price.toLocaleString()}원
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                      <div className="h-full w-full rounded-full bg-slate-400/75" />
                    </div>
                  </div>

                  {/* Direct Price Bar */}
                  <div>
                    <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                      <span className="font-extrabold text-emerald-800">
                        산지 직송가
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-extrabold text-white shadow-sm">
                          소비자 {activeFarm.consumer_saving.toLocaleString()}원 절약! 🟢
                        </span>
                        <span className="text-sm font-black text-emerald-700">
                          {activeFarm.direct_price.toLocaleString()}원
                        </span>
                      </div>
                    </div>
                    <div className="h-3 w-full overflow-hidden rounded-full bg-emerald-100">
                      <div
                        style={{ width: `${directBarPct}%` }}
                        className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 transition-all duration-500"
                      />
                    </div>
                  </div>
                </div>

                {/* 하단 ESG 지표 태그 */}
                <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-200/80 pt-2.5">
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-100/80 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-800">
                    <TrendingUp className="h-3 w-3" />
                    농가 소득 +{activeFarm.farmer_income_increase_rate} 증대
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-teal-300 bg-teal-100/80 px-2.5 py-0.5 text-[10px] font-extrabold text-teal-800">
                    <Leaf className="h-3 w-3" />
                    물류 탄소 -{activeFarm.carbon_reduction_rate} 감축
                  </span>
                </div>
              </div>
            </>
          ) : (
            <div className="rounded-xl border border-dashed border-emerald-300 bg-white p-3 text-xs text-slate-600">
              <div className="flex items-center gap-1.5 font-bold text-emerald-800">
                <Sprout className="h-4 w-4" />
                <span>{directFarmData.top_origin_region} 산지 연계 준비 중</span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                현재 도매시장 반입 산지 분석이 완료되었으며, 직송 농가 파트너십을 매칭 중입니다.
              </p>
            </div>
          )}

          {/* 4. 액션 버튼 */}
          <div className="grid grid-cols-2 gap-2">
            {directFarmData.has_direct_farm && (
              <button
                type="button"
                onClick={() => setOrderOpen(true)}
                className="inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-2 py-2.5 text-[11px] font-extrabold tracking-tight text-white shadow-md shadow-emerald-600/20 transition hover:from-emerald-500 hover:to-teal-500 active:scale-[0.98]"
              >
                <Truck className="h-3.5 w-3.5 shrink-0" />
                <span>산지 직송 택배 주문</span>
              </button>
            )}

            <button
              type="button"
              onClick={onScrollToPlaces}
              className={`inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-2 py-2.5 text-[11px] font-extrabold tracking-tight text-slate-800 shadow-sm transition hover:border-slate-400 hover:bg-slate-50 active:scale-[0.98] ${
                directFarmData.has_direct_farm ? "" : "col-span-2"
              }`}
            >
              <Utensils className={`h-3.5 w-3.5 shrink-0 ${theme.tw.iconStrong}`} />
              <span>인근 식당에서 바로 맛보기</span>
            </button>
          </div>
        </div>
      </section>

      {orderOpen && (
        <DirectOrderModal
          farm={activeFarm}
          topOriginLabel={directFarmData.top_origin_region}
          onClose={() => setOrderOpen(false)}
          theme={theme}
        />
      )}
    </>
  );
}
