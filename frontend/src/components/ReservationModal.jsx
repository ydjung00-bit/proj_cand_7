import { useEffect, useState } from "react";
import { CalendarCheck, CheckCircle2, Clock, Phone, Users, X } from "lucide-react";
import { getCategoryTheme } from "../theme";

export default function ReservationModal({
  restaurant,
  market,
  onClose,
  activeCategory,
}) {
  const [visitTime, setVisitTime] = useState("18:30");
  const [partySize, setPartySize] = useState(2);
  const [guestName, setGuestName] = useState("");
  const [confirmed, setConfirmed] = useState(false);

  const theme = getCategoryTheme(restaurant?.category_type || activeCategory);

  useEffect(() => {
    setVisitTime("18:30");
    setPartySize(2);
    setGuestName("");
    setConfirmed(false);
  }, [restaurant?.id]);

  if (!restaurant) return null;

  const matchedItem = restaurant.matched_item || restaurant.matched_species;

  const handleSubmit = (e) => {
    e.preventDefault();
    setConfirmed(true);
  };

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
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
                className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold ${theme.tw.modalBadge}`}
              >
                {restaurant.match_rank_label}
              </span>
              <h3 className="mt-1.5 text-lg font-extrabold">{restaurant.name}</h3>
              <p className="text-xs text-slate-300">
                {restaurant.category} · {market?.short_name} 인근{" "}
                {restaurant.distance_m}m
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-slate-400 transition hover:bg-white/10 hover:text-white"
              aria-label="닫기"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="p-6">
          {confirmed ? (
            <div className="py-4 text-center">
              <div className={`mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-slate-100 ${theme.tw.iconStrong}`}>
                <CheckCircle2 className="h-9 w-9" />
              </div>
              <h4 className="mt-3 text-lg font-extrabold text-slate-900">
                방문 예약 요청이 접수되었습니다!
              </h4>
              <p className="mt-1.5 text-sm text-slate-600">
                <span className="font-bold text-slate-900">
                  {guestName || "고객"}
                </span>
                님 ({partySize}명) · 오늘{" "}
                <span className={`font-bold ${theme.tw.priceDown}`}>{visitTime}</span>
              </p>
              <div className="mt-4 rounded-2xl bg-slate-50 p-3.5 text-left text-xs text-slate-600">
                <p>
                  <strong className="text-slate-900">추천 메뉴:</strong>{" "}
                  {restaurant.signature_menu}
                </p>
                <p className="mt-1">
                  <strong className="text-slate-900">{theme.placeDetailNoun} 연락처:</strong>{" "}
                  {restaurant.phone}
                </p>
                <p className="mt-1">
                  <strong className="text-slate-900">주소:</strong>{" "}
                  {restaurant.address}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className={`mt-5 w-full rounded-xl py-2.5 text-sm font-bold transition ${theme.tw.reserveBtn}`}
              >
                확인
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className={`rounded-2xl border p-3.5 text-xs ${theme.tw.modalInfoBox}`}>
                <p className={`font-bold ${theme.tw.modalInfoTitle}`}>
                  대표 제철 메뉴: {restaurant.signature_menu}
                </p>
                {restaurant.today_price_per_kg && (
                  <p className={`mt-1 ${theme.tw.modalInfoSub}`}>
                    연계 도매시장({matchedItem}) 당일 경매가:{" "}
                    <strong>
                      {Math.round(restaurant.today_price_per_kg).toLocaleString()}원/kg
                    </strong>{" "}
                    (평월 대비 {Math.round(restaurant.surge_ratio || 100)}% 출하)
                  </p>
                )}
                <p className="mt-1 flex items-center gap-1 text-slate-600">
                  <Phone className={`h-3.5 w-3.5 ${theme.tw.iconStrong}`} />
                  <span>{restaurant.phone}</span>
                </p>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  예약자명
                </label>
                <input
                  type="text"
                  required
                  placeholder="성함을 입력해 주세요"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  className={`w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 ${theme.tw.modalInputFocus}`}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 flex items-center gap-1 text-xs font-bold text-slate-700">
                    <Clock className={`h-3.5 w-3.5 ${theme.tw.iconStrong}`} />
                    방문 시간
                  </label>
                  <select
                    value={visitTime}
                    onChange={(e) => setVisitTime(e.target.value)}
                    className={`w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none ${theme.tw.modalInputFocus}`}
                  >
                    <option value="12:00">12:00 (점심)</option>
                    <option value="13:30">13:30</option>
                    <option value="17:30">17:30</option>
                    <option value="18:30">18:30 (저녁)</option>
                    <option value="19:30">19:30</option>
                    <option value="20:30">20:30</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1 text-xs font-bold text-slate-700">
                    <Users className={`h-3.5 w-3.5 ${theme.tw.iconStrong}`} />
                    인원
                  </label>
                  <select
                    value={partySize}
                    onChange={(e) => setPartySize(Number(e.target.value))}
                    className={`w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none ${theme.tw.modalInputFocus}`}
                  >
                    {[1, 2, 3, 4, 5, 6, 8].map((n) => (
                      <option key={n} value={n}>
                        {n}명
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 rounded-xl border border-slate-300 py-2.5 text-sm font-bold text-slate-700 transition hover:bg-slate-50"
                >
                  취소
                </button>
                <button
                  type="submit"
                  className={`inline-flex flex-[2] items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r py-2.5 text-sm font-bold shadow-md transition ${theme.tw.ctaSolid}`}
                >
                  <CalendarCheck className="h-4 w-4" />
                  예약 확정하기
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
