import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  ExternalLink,
  KeyRound,
  Loader2,
  Lock,
  Pin,
  RefreshCw,
  Save,
  Search,
  Server,
  ShieldCheck,
  Sparkles,
  Store,
  Trash2,
} from "lucide-react";
import {
  buildItemOverrideKey,
  buildLlmOverrideKey,
  clearAdminLlmOverride,
  fetchAdminMarketDetections,
  fetchAdminMarketPlaces,
  fetchPipelineOverview,
  getHiddenItemsMap,
  getLlmOverridesMap,
  getPlaceOverridesMap,
  regenerateAdminLlmCopy,
  runServerHealthCheck,
  saveAdminLlmOverride,
  setAdminItemVisibility,
  updateAdminPlaceOverride,
} from "../api/adminService";

const ADMIN_SESSION_KEY = "agrisea_admin_unlocked_v1";
const CATEGORY_OPTIONS = [
  { key: "SEAFOOD", label: "수산물" },
  { key: "VEGETABLE", label: "채소·나물" },
  { key: "FRUIT", label: "과일·디저트" },
];
const STYLE_OPTIONS = [
  { key: "home", label: "홈쿠킹 레시피" },
  { key: "camping", label: "캠핑·야외" },
  { key: "biz", label: "점주 홍보 카피" },
];

export default function AdminPage({ onBack, onOverridesChanged }) {
  const configuredPassword = (import.meta.env.VITE_ADMIN_PASSWORD || "").trim();
  const apiBase = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/+$/, "");
  const djangoAdminHref = `${apiBase}/admin/`;

  const [unlocked, setUnlocked] = useState(() => {
    try {
      return window.sessionStorage.getItem(ADMIN_SESSION_KEY) === "true";
    } catch {
      return false;
    }
  });
  const [passwordInput, setPasswordInput] = useState("");
  const [authError, setAuthError] = useState("");

  const [activeTab, setActiveTab] = useState("pipeline");
  const [health, setHealth] = useState(null);
  const [checkingHealth, setCheckingHealth] = useState(false);

  const [pipeline, setPipeline] = useState(null);
  const [loadingPipeline, setLoadingPipeline] = useState(false);

  // Tab 2: Outliers & LLM
  const [inspectCategory, setInspectCategory] = useState("SEAFOOD");
  const [inspectMarketId, setInspectMarketId] = useState(null);
  const [detections, setDetections] = useState([]);
  const [loadingDetections, setLoadingDetections] = useState(false);
  const [hiddenItems, setHiddenItems] = useState(() => getHiddenItemsMap());

  const [llmItemName, setLlmItemName] = useState("");
  const [llmStyle, setLlmStyle] = useState("home");
  const [llmOverrides, setLlmOverrides] = useState(() => getLlmOverridesMap());
  const [llmPreview, setLlmPreview] = useState(null);
  const [loadingLlm, setLoadingLlm] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editSummary, setEditSummary] = useState("");
  const [editMarketing, setEditMarketing] = useState("");
  const [llmSavedNotice, setLlmSavedNotice] = useState("");

  // Tab 3: Places
  const [placesMarketId, setPlacesMarketId] = useState(null);
  const [places, setPlaces] = useState([]);
  const [loadingPlaces, setLoadingPlaces] = useState(false);
  const [placeSearch, setPlaceSearch] = useState("");
  const [placeCategoryFilter, setPlaceCategoryFilter] = useState("전체");
  const [placeOverrides, setPlaceOverrides] = useState(() => getPlaceOverridesMap());

  const handleUnlock = (e) => {
    e.preventDefault();
    if (configuredPassword && passwordInput !== configuredPassword) {
      setAuthError("관리자 비밀번호가 일치하지 않습니다.");
      return;
    }
    setAuthError("");
    setUnlocked(true);
    try {
      window.sessionStorage.setItem(ADMIN_SESSION_KEY, "true");
    } catch {
      // ignore
    }
  };

  const handleDemoEnter = () => {
    setAuthError("");
    setUnlocked(true);
    try {
      window.sessionStorage.setItem(ADMIN_SESSION_KEY, "true");
    } catch {
      // ignore
    }
  };

  const handleLock = () => {
    setUnlocked(false);
    setPasswordInput("");
    try {
      window.sessionStorage.removeItem(ADMIN_SESSION_KEY);
    } catch {
      // ignore
    }
  };

  const handleHealthCheck = useCallback(async () => {
    setCheckingHealth(true);
    const res = await runServerHealthCheck();
    setHealth(res);
    setCheckingHealth(false);
  }, []);

  const loadPipeline = useCallback(async () => {
    setLoadingPipeline(true);
    try {
      const overview = await fetchPipelineOverview();
      setPipeline(overview);
      const firstSeafood = overview.marketsByCategory?.SEAFOOD?.[0]?.market_id || null;
      setInspectMarketId((prev) => prev || firstSeafood);
      setPlacesMarketId((prev) => prev || firstSeafood);
    } finally {
      setLoadingPipeline(false);
    }
  }, []);

  useEffect(() => {
    if (!unlocked) return;
    handleHealthCheck();
    loadPipeline();
  }, [unlocked, handleHealthCheck, loadPipeline]);

  // Load detections when category/market changes in Tab 2
  useEffect(() => {
    if (!unlocked || !pipeline) return;
    const catMarkets = pipeline.marketsByCategory?.[inspectCategory] || [];
    if (catMarkets.length === 0) {
      setDetections([]);
      return;
    }
    const targetId = catMarkets.some((m) => m.market_id === inspectMarketId)
      ? inspectMarketId
      : catMarkets[0].market_id;
    if (targetId !== inspectMarketId) {
      setInspectMarketId(targetId);
      return;
    }

    let active = true;
    setLoadingDetections(true);
    fetchAdminMarketDetections(targetId, inspectCategory)
      .then((res) => {
        if (!active) return;
        const list = res?.detections || [];
        setDetections(list);
        if (list.length > 0) {
          setLlmItemName((prev) =>
            list.some((d) => (d.item_name || d.species_name) === prev)
              ? prev
              : list[0].item_name || list[0].species_name
          );
        } else {
          setLlmItemName("");
        }
      })
      .catch(() => {
        if (active) setDetections([]);
      })
      .finally(() => {
        if (active) setLoadingDetections(false);
      });
    return () => {
      active = false;
    };
  }, [unlocked, pipeline, inspectCategory, inspectMarketId]);

  // Load LLM preview for selected item & style
  const loadLlmForItem = useCallback(
    async (itemName, style, category, marketId, forceRemote = false) => {
      if (!itemName || !marketId) {
        setLlmPreview(null);
        return;
      }
      setLlmSavedNotice("");
      const overrideKey = buildLlmOverrideKey(category, marketId, itemName, style);
      const existingOverride = !forceRemote ? llmOverrides[overrideKey] : null;

      setLoadingLlm(true);
      try {
        const live = await regenerateAdminLlmCopy({
          itemName,
          category,
          marketId,
          style,
        });
        const merged = existingOverride ? { ...live, ...existingOverride } : live;
        setLlmPreview(merged);
        setEditTitle(merged.title || "");
        setEditSummary(merged.pairing_summary || "");
        setEditMarketing(merged.marketing_copy || "");
      } catch {
        if (existingOverride) {
          setLlmPreview(existingOverride);
          setEditTitle(existingOverride.title || "");
          setEditSummary(existingOverride.pairing_summary || "");
          setEditMarketing(existingOverride.marketing_copy || "");
        }
      } finally {
        setLoadingLlm(false);
      }
    },
    [llmOverrides]
  );

  useEffect(() => {
    if (!unlocked || !llmItemName || !inspectMarketId) return;
    loadLlmForItem(llmItemName, llmStyle, inspectCategory, inspectMarketId, false);
  }, [unlocked, llmItemName, llmStyle, inspectCategory, inspectMarketId, loadLlmForItem]);

  // Load places in Tab 3
  useEffect(() => {
    if (!unlocked || !placesMarketId) return;
    let active = true;
    setLoadingPlaces(true);
    fetchAdminMarketPlaces(placesMarketId, inspectCategory)
      .then((res) => {
        if (!active) return;
        setPlaces(res?.places || res?.restaurants || []);
      })
      .catch(() => {
        if (active) setPlaces([]);
      })
      .finally(() => {
        if (active) setLoadingPlaces(false);
      });
    return () => {
      active = false;
    };
  }, [unlocked, placesMarketId, inspectCategory]);

  const handleToggleItemVisibility = (itemName, currentlyHidden) => {
    const next = setAdminItemVisibility(
      inspectCategory,
      inspectMarketId,
      itemName,
      currentlyHidden
    );
    setHiddenItems(next);
    onOverridesChanged?.();
  };

  const handleSaveLlmEdit = () => {
    if (!llmItemName || !inspectMarketId) return;
    const next = saveAdminLlmOverride(
      inspectCategory,
      inspectMarketId,
      llmItemName,
      llmStyle,
      {
        title: editTitle,
        pairing_summary: editSummary,
        marketing_copy: editMarketing,
      }
    );
    setLlmOverrides(next);
    setLlmSavedNotice("수정 내용이 저장되어 대시보드에 즉시 반영됩니다.");
    onOverridesChanged?.();
  };

  const handleRegenerateLlm = async () => {
    if (!llmItemName || !inspectMarketId) return;
    const next = clearAdminLlmOverride(
      inspectCategory,
      inspectMarketId,
      llmItemName,
      llmStyle
    );
    setLlmOverrides(next);
    await loadLlmForItem(llmItemName, llmStyle, inspectCategory, inspectMarketId, true);
    setLlmSavedNotice("AI가 해당 품목의 문구를 새로 생성했습니다.");
    onOverridesChanged?.();
  };

  const handleTogglePinPlace = (placeId) => {
    const prev = placeOverrides[String(placeId)] || {};
    const next = updateAdminPlaceOverride(placeId, { pinned: !prev.pinned });
    setPlaceOverrides(next);
    onOverridesChanged?.();
  };

  const handleToggleDisablePlace = (placeId) => {
    const prev = placeOverrides[String(placeId)] || {};
    const next = updateAdminPlaceOverride(placeId, { disabled: !prev.disabled });
    setPlaceOverrides(next);
    onOverridesChanged?.();
  };

  const allMarketsFlat = useMemo(() => {
    if (!pipeline?.marketsByCategory) return [];
    const seen = new Set();
    const list = [];
    Object.values(pipeline.marketsByCategory).forEach((arr) => {
      (arr || []).forEach((m) => {
        if (!seen.has(m.market_id)) {
          seen.add(m.market_id);
          list.push(m);
        }
      });
    });
    return list;
  }, [pipeline]);

  const placeCategories = useMemo(() => {
    const cats = Array.from(new Set(places.map((p) => p.category).filter(Boolean)));
    return ["전체", ...cats];
  }, [places]);

  const filteredPlaces = useMemo(() => {
    const q = placeSearch.trim().toLowerCase();
    return places
      .filter((p) => {
        if (placeCategoryFilter !== "전체" && p.category !== placeCategoryFilter) {
          return false;
        }
        if (q) {
          const hay = `${p.name || ""} ${p.signature_menu || ""} ${p.address || ""}`.toLowerCase();
          return hay.includes(q);
        }
        return true;
      })
      .sort((a, b) => {
        const aPin = placeOverrides[String(a.id)]?.pinned ? 1 : 0;
        const bPin = placeOverrides[String(b.id)]?.pinned ? 1 : 0;
        return bPin - aPin;
      });
  }, [places, placeSearch, placeCategoryFilter, placeOverrides]);

  // Auth / Demo Gate
  if (!unlocked) {
    return (
      <div className="flex flex-1 items-center justify-center bg-slate-100 p-4">
        <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
          <div className="bg-slate-900 px-6 py-5 text-white">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-500/20 text-cyan-300">
                <Lock className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold">관리자 운영 대시보드 인증</h2>
                <p className="text-xs text-slate-400">
                  AgriSea Table 운영자·큐레이션 검수 전용 페이지
                </p>
              </div>
            </div>
          </div>

          <form onSubmit={handleUnlock} className="space-y-4 p-6">
            {configuredPassword ? (
              <div className="space-y-1.5">
                <label
                  htmlFor="admin-password-input"
                  className="block text-xs font-extrabold text-slate-700"
                >
                  관리자 비밀번호 (VITE_ADMIN_PASSWORD)
                </label>
                <div className="relative flex items-center">
                  <KeyRound className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400" />
                  <input
                    id="admin-password-input"
                    type="password"
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder="비밀번호를 입력하세요"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-sm font-semibold text-slate-900 focus:border-cyan-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-cyan-500/20"
                  />
                </div>
                {authError && (
                  <p className="text-xs font-bold text-rose-600">{authError}</p>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-cyan-200 bg-cyan-50/70 p-3.5 text-xs leading-relaxed text-cyan-900">
                <p className="font-extrabold">데모 체험 모드 안내</p>
                <p className="mt-1 text-cyan-800">
                  현재 환경변수 <code className="rounded bg-cyan-100 px-1">VITE_ADMIN_PASSWORD</code>가
                  설정되지 않아 운영자 데모 모드로 바로 체험할 수 있습니다. (수정한 노출/LLM/맛집 설정은 브라우저에 즉시 반영됩니다.)
                </p>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                대시보드로 돌아가기
              </button>

              {configuredPassword ? (
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-extrabold text-white hover:bg-slate-800"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-cyan-400" />
                  관리자 입장
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleDemoEnter}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-extrabold text-white hover:bg-slate-800"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-cyan-400" />
                  데모 모드로 입장
                </button>
              )}
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto bg-slate-100 px-4 py-5 lg:px-8">
      <div className="mx-auto max-w-7xl space-y-5">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              대시보드로 돌아가기
            </button>
            <div>
              <h2 className="flex items-center gap-1.5 text-base font-extrabold text-slate-900">
                <ShieldCheck className="h-4 w-4 text-cyan-600" />
                AgriSea Table 관리자 운영 대시보드
              </h2>
              <p className="text-[11px] text-slate-500">
                데이터 파이프라인 모니터링 · 이상치/LLM 문구 검수 · 인근 맛집 큐레이션
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleHealthCheck}
              disabled={checkingHealth}
              className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-200 bg-cyan-50 px-3 py-2 text-xs font-extrabold text-cyan-800 transition hover:bg-cyan-100 disabled:opacity-60"
            >
              {checkingHealth ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Activity className="h-3.5 w-3.5" />
              )}
              <span>Health Check 실행</span>
              {health && (
                <span
                  className={`ml-1 rounded-md px-1.5 py-0.5 text-[10px] font-black ${
                    health.ok
                      ? "bg-emerald-600 text-white"
                      : "bg-rose-600 text-white"
                  }`}
                >
                  {health.ok ? `${health.latencyMs}ms` : "ERROR"}
                </span>
              )}
            </button>

            <a
              href={djangoAdminHref}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
            >
              <span>Django Admin</span>
              <ExternalLink className="h-3 w-3" />
            </a>

            <button
              type="button"
              onClick={handleLock}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-500 hover:bg-slate-50"
            >
              <Lock className="h-3.5 w-3.5" />
              잠금
            </button>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500">
              <span>전체 활성 시장 (3대 카테고리)</span>
              <Server className="h-4 w-4 text-slate-400" />
            </div>
            <div className="mt-2 text-2xl font-black text-slate-900">
              {pipeline ? `${pipeline.totalMarkets}개` : "-"}
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              수산물·채소·과일 통합 엔드포인트 기준
            </p>
          </div>

          <div className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-bold text-emerald-700">
              <span>정상 응답 시장</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
            </div>
            <div className="mt-2 text-2xl font-black text-emerald-700">
              {pipeline ? `${pipeline.normalMarkets}개` : "-"}
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              최신 기준일 &amp; AI 탐지 품목 정상
            </p>
          </div>

          <div className="rounded-2xl border border-amber-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-bold text-amber-700">
              <span>지연·누락 시장</span>
              <AlertTriangle className="h-4 w-4 text-amber-500" />
            </div>
            <div className="mt-2 text-2xl font-black text-amber-700">
              {pipeline ? `${pipeline.delayedCount}개` : "-"}
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              기준일 경과 또는 탐지 품목 미생성
            </p>
          </div>

          <div className="rounded-2xl border border-cyan-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-bold text-cyan-700">
              <span>서버 응답 지연 (Render API)</span>
              <Activity className="h-4 w-4 text-cyan-500" />
            </div>
            <div className="mt-2 text-2xl font-black text-slate-900">
              {health ? (health.ok ? `${health.latencyMs} ms` : "장애") : "-"}
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              {health?.checkedAt
                ? `최근 확인: ${new Date(health.checkedAt).toLocaleTimeString()}`
                : "확인 중..."}
            </p>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2">
          {[
            { id: "pipeline", label: "1. 데이터 파이프라인 & 서버 상태" },
            { id: "curation", label: "2. 급상승 이상치 & LLM 큐레이션 검수" },
            { id: "places", label: "3. 인근 맛집 큐레이션 관리" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-xl px-4 py-2 text-xs font-extrabold transition ${
                activeTab === tab.id
                  ? "bg-slate-900 text-white shadow-sm"
                  : "bg-white text-slate-600 hover:bg-slate-200/70"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Tab 1: Pipeline & Server Status */}
        {activeTab === "pipeline" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-800">
                카테고리별 데이터 동기화 현황
              </h3>
              <button
                type="button"
                onClick={loadPipeline}
                disabled={loadingPipeline}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingPipeline ? "animate-spin" : ""}`} />
                새로고침
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {(pipeline?.categoryStats || []).map((cat) => (
                <div
                  key={cat.category}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-extrabold text-slate-900">
                      {cat.label}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        cat.ok
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-rose-50 text-rose-700"
                      }`}
                    >
                      {cat.ok ? "API 정상" : "API 오류"}
                    </span>
                  </div>
                  <div className="mt-3 space-y-1 text-xs text-slate-600">
                    <div className="flex justify-between">
                      <span>최신 기준일</span>
                      <strong className="text-slate-900">{cat.latestDate}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span>정상 시장 / 전체</span>
                      <strong className="text-emerald-700">
                        {cat.normalCount} / {cat.total}
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span>지연·누락</span>
                      <strong className="text-amber-700">{cat.delayedCount}곳</strong>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Delayed Markets Table */}
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-100 px-5 py-3">
                <h4 className="text-xs font-extrabold text-slate-800">
                  지연·누락 시장 목록 ({pipeline?.delayedMarkets?.length || 0}건)
                </h4>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-bold text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">카테고리</th>
                      <th className="px-4 py-2.5">시장명</th>
                      <th className="px-4 py-2.5">권역</th>
                      <th className="px-4 py-2.5">최근 기준일</th>
                      <th className="px-4 py-2.5">상태 사유</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {!pipeline || pipeline.delayedMarkets.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                          지연되거나 누락된 시장이 없습니다. 모든 시장이 최신 상태입니다.
                        </td>
                      </tr>
                    ) : (
                      pipeline.delayedMarkets.map((m) => (
                        <tr key={`${m.category}-${m.marketId}`} className="hover:bg-slate-50">
                          <td className="px-4 py-2.5 font-semibold text-slate-700">
                            {m.categoryLabel}
                          </td>
                          <td className="px-4 py-2.5 font-extrabold text-slate-900">
                            {m.marketName}
                          </td>
                          <td className="px-4 py-2.5 text-slate-600">{m.region}</td>
                          <td className="px-4 py-2.5 text-slate-600">{m.latestDate}</td>
                          <td className="px-4 py-2.5">
                            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                              {m.reason}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: Outliers & LLM Inspection */}
        {activeTab === "curation" && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Left: Surge Ranking Outlier Table */}
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-extrabold text-slate-900">
                  급상승 품목 이상치 노출 관리
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={inspectCategory}
                    onChange={(e) => setInspectCategory(e.target.value)}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-800"
                  >
                    {CATEGORY_OPTIONS.map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <select
                    value={inspectMarketId || ""}
                    onChange={(e) => setInspectMarketId(Number(e.target.value))}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-800"
                  >
                    {(pipeline?.marketsByCategory?.[inspectCategory] || []).map((m) => (
                      <option key={m.market_id} value={m.market_id}>
                        {m.short_name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-bold text-slate-500">
                    <tr>
                      <th className="px-3 py-2">품목명</th>
                      <th className="px-3 py-2">평월 대비</th>
                      <th className="px-3 py-2">평균 경락가</th>
                      <th className="px-3 py-2">상태</th>
                      <th className="px-3 py-2 text-right">대시보드 노출</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {loadingDetections ? (
                      <tr>
                        <td colSpan={5} className="px-3 py-8 text-center text-slate-400">
                          데이터를 불러오는 중...
                        </td>
                      </tr>
                    ) : detections.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-3 py-8 text-center text-slate-400">
                          탐지된 품목이 없습니다.
                        </td>
                      </tr>
                    ) : (
                      detections.map((d) => {
                        const name = d.item_name || d.species_name;
                        const hiddenKey = buildItemOverrideKey(
                          inspectCategory,
                          inspectMarketId,
                          name
                        );
                        const isHidden = Boolean(hiddenItems[hiddenKey]);
                        const isInspecting = llmItemName === name;
                        return (
                          <tr
                            key={name}
                            onClick={() => setLlmItemName(name)}
                            className={`cursor-pointer transition ${
                              isInspecting ? "bg-cyan-50/70" : "hover:bg-slate-50"
                            } ${isHidden ? "opacity-55" : ""}`}
                          >
                            <td className="px-3 py-2.5 font-extrabold text-slate-900">
                              {name}
                            </td>
                            <td className="px-3 py-2.5 font-bold text-rose-600">
                              {Math.round(d.surge_ratio)}%
                            </td>
                            <td className="px-3 py-2.5 text-slate-700">
                              {Math.round(d.today_price_per_kg).toLocaleString()}원/kg
                            </td>
                            <td className="px-3 py-2.5 text-slate-600">
                              {d.seasonal_status}
                            </td>
                            <td
                              className="px-3 py-2.5 text-right"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => handleToggleItemVisibility(name, isHidden)}
                                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-extrabold transition ${
                                  isHidden
                                    ? "border-slate-300 bg-slate-100 text-slate-600"
                                    : "border-emerald-300 bg-emerald-50 text-emerald-700"
                                }`}
                              >
                                {isHidden ? (
                                  <>
                                    <EyeOff className="h-3 w-3" />
                                    노출 OFF
                                  </>
                                ) : (
                                  <>
                                    <Eye className="h-3 w-3" />
                                    노출 ON
                                  </>
                                )}
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Right: LLM Curation Inspection & Edit */}
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
                  <Sparkles className="h-4 w-4 text-amber-500" />
                  LLM 레시피·점주 카피 검수
                </h3>
                <button
                  type="button"
                  onClick={handleRegenerateLlm}
                  disabled={!llmItemName || loadingLlm}
                  className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-extrabold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${loadingLlm ? "animate-spin" : ""}`} />
                  해당 품목 AI 재생성
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-extrabold text-slate-800">
                  품목: {llmItemName || "-"}
                </span>
                <div className="flex rounded-xl border border-slate-200 bg-slate-50 p-0.5">
                  {STYLE_OPTIONS.map((st) => (
                    <button
                      key={st.key}
                      type="button"
                      onClick={() => setLlmStyle(st.key)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                        llmStyle === st.key
                          ? "bg-slate-900 text-white"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>

              {llmPreview ? (
                <div className="space-y-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-600">
                      제목 (Title)
                    </label>
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-900 focus:border-cyan-500 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-600">
                      제철 페어링 요약
                    </label>
                    <textarea
                      rows={3}
                      value={editSummary}
                      onChange={(e) => setEditSummary(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-800 focus:border-cyan-500 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-600">
                      점주 홍보·마케팅 카피
                    </label>
                    <textarea
                      rows={3}
                      value={editMarketing}
                      onChange={(e) => setEditMarketing(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-800 focus:border-cyan-500 focus:bg-white focus:outline-none"
                    />
                  </div>

                  {llmSavedNotice && (
                    <p className="text-[11px] font-bold text-emerald-700">
                      ✅ {llmSavedNotice}
                    </p>
                  )}

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleSaveLlmEdit}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-extrabold text-white hover:bg-slate-800"
                    >
                      <Save className="h-3.5 w-3.5" />
                      수정 저장
                    </button>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-400">
                  좌측 표에서 검수할 품목을 선택하세요.
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 3: Places Curation */}
        {activeTab === "places" && (
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Store className="h-4 w-4 text-cyan-600" />
                <h3 className="text-sm font-extrabold text-slate-900">
                  시장 반경 10km 추천 맛집 큐레이션 관리
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={placesMarketId || ""}
                  onChange={(e) => setPlacesMarketId(Number(e.target.value))}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-800"
                >
                  {allMarketsFlat.map((m) => (
                    <option key={m.market_id} value={m.market_id}>
                      {m.short_name}
                    </option>
                  ))}
                </select>

                <select
                  value={placeCategoryFilter}
                  onChange={(e) => setPlaceCategoryFilter(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-800"
                >
                  {placeCategories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>

                <div className="relative flex items-center">
                  <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={placeSearch}
                    onChange={(e) => setPlaceSearch(e.target.value)}
                    placeholder="식당명·메뉴 검색"
                    className="rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs font-semibold text-slate-800 focus:border-cyan-500 focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[11px] font-bold text-slate-500">
                  <tr>
                    <th className="px-3 py-2">식당명</th>
                    <th className="px-3 py-2">업종</th>
                    <th className="px-3 py-2">평점 / 거리</th>
                    <th className="px-3 py-2">상태</th>
                    <th className="px-3 py-2 text-right">큐레이션 제어</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loadingPlaces ? (
                    <tr>
                      <td colSpan={5} className="px-3 py-8 text-center text-slate-400">
                        맛집 목록을 불러오는 중...
                      </td>
                    </tr>
                  ) : filteredPlaces.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-3 py-8 text-center text-slate-400">
                        조건에 맞는 맛집이 없습니다.
                      </td>
                    </tr>
                  ) : (
                    filteredPlaces.map((p) => {
                      const ov = placeOverrides[String(p.id)] || {};
                      return (
                        <tr
                          key={p.id}
                          className={`transition hover:bg-slate-50 ${
                            ov.disabled ? "opacity-50" : ""
                          }`}
                        >
                          <td className="px-3 py-2.5">
                            <div className="font-extrabold text-slate-900">{p.name}</div>
                            {p.signature_menu && (
                              <div className="text-[11px] text-slate-500">
                                대표: {p.signature_menu}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-slate-600">{p.category}</td>
                          <td className="px-3 py-2.5 text-slate-600">
                            ★ {p.rating ?? "-"} · {p.distance_km ?? "-"}km
                          </td>
                          <td className="px-3 py-2.5">
                            {ov.disabled ? (
                              <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                                비활성화
                              </span>
                            ) : ov.pinned ? (
                              <span className="rounded-full bg-cyan-100 px-2 py-0.5 text-[10px] font-bold text-cyan-800">
                                제철 우선 추천 (Pin)
                              </span>
                            ) : (
                              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                                정상 노출
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleTogglePinPlace(p.id)}
                                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                                  ov.pinned
                                    ? "border-cyan-400 bg-cyan-50 text-cyan-800"
                                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                                }`}
                              >
                                <Pin className="h-3 w-3" />
                                {ov.pinned ? "고정 해제" : "우선 추천 고정"}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleDisablePlace(p.id)}
                                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                                  ov.disabled
                                    ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                                    : "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                                }`}
                              >
                                <Trash2 className="h-3 w-3" />
                                {ov.disabled ? "다시 활성화" : "비활성화"}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
