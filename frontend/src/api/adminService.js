import {
  fetchMarkets,
  fetchRecommendedPlaces,
  fetchSeasonalDashboard,
  generateLlmRecipe,
} from "./client";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "";
const HIDDEN_ITEMS_KEY = "agrisea_admin_hidden_items_v1";
const LLM_OVERRIDES_KEY = "agrisea_admin_llm_overrides_v1";
const PLACE_OVERRIDES_KEY = "agrisea_admin_place_overrides_v1";

function readJsonStorage(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJsonStorage(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Health check against backend API; measures round-trip latency in ms.
 */
export async function runServerHealthCheck() {
  const start = performance.now();
  try {
    const res = await fetch(`${API_BASE}/api/markets?category=SEAFOOD`);
    const latencyMs = Math.round(performance.now() - start);
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        latencyMs,
        checkedAt: new Date().toISOString(),
        marketCount: 0,
        error: `HTTP ${res.status}`,
      };
    }
    const data = await res.json();
    return {
      ok: true,
      status: res.status,
      latencyMs,
      checkedAt: new Date().toISOString(),
      marketCount: Array.isArray(data) ? data.length : 0,
      error: null,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      latencyMs: Math.round(performance.now() - start),
      checkedAt: new Date().toISOString(),
      marketCount: 0,
      error: err?.message || "네트워크 연결 실패",
    };
  }
}

/**
 * Fetches market summaries across all 3 categories to inspect sync freshness and delayed/missing markets.
 */
export async function fetchPipelineOverview() {
  const categories = [
    { key: "SEAFOOD", label: "수산물" },
    { key: "VEGETABLE", label: "채소·나물" },
    { key: "FRUIT", label: "과일·디저트" },
  ];

  const results = await Promise.all(
    categories.map(async (cat) => {
      try {
        const list = await fetchMarkets(cat.key);
        return { ...cat, markets: Array.isArray(list) ? list : [], ok: true };
      } catch (err) {
        return { ...cat, markets: [], ok: false, error: err?.message };
      }
    })
  );

  const delayedMarkets = [];
  const categoryStats = results.map((cat) => {
    const dates = cat.markets
      .map((m) => m.latest_date || m.target_date)
      .filter(Boolean)
      .sort();
    const latestDate = dates.length > 0 ? dates[dates.length - 1] : null;

    let normalCount = 0;
    cat.markets.forEach((m) => {
      const mDate = m.latest_date || m.target_date || null;
      const hasPeak = Boolean(m.top_peak_item || m.top_peak_species);
      const isDelayed = !hasPeak || (latestDate && mDate && mDate < latestDate);
      if (isDelayed) {
        delayedMarkets.push({
          category: cat.key,
          categoryLabel: cat.label,
          marketId: m.market_id,
          marketName: m.short_name || m.market_name,
          region: m.region,
          latestDate: mDate || "-",
          reason: !hasPeak ? "탐지 품목 누락" : `기준일 지연 (${mDate})`,
        });
      } else {
        normalCount += 1;
      }
    });

    return {
      category: cat.key,
      label: cat.label,
      total: cat.markets.length,
      normalCount,
      delayedCount: cat.markets.length - normalCount,
      latestDate: latestDate || "-",
      ok: cat.ok,
    };
  });

  const totalMarkets = categoryStats.reduce((sum, c) => sum + c.total, 0);
  const normalMarkets = categoryStats.reduce((sum, c) => sum + c.normalCount, 0);

  return {
    checkedAt: new Date().toISOString(),
    totalMarkets,
    normalMarkets,
    delayedCount: delayedMarkets.length,
    categoryStats,
    delayedMarkets,
    marketsByCategory: Object.fromEntries(
      results.map((r) => [r.key, r.markets])
    ),
  };
}

export function fetchAdminMarketDetections(marketId, category) {
  return fetchSeasonalDashboard(marketId, category, null);
}

export function fetchAdminMarketPlaces(marketId, category) {
  return fetchRecommendedPlaces(marketId, category, null);
}

// --- Item Visibility (Outlier Hide/Show) ---
export function getHiddenItemsMap() {
  return readJsonStorage(HIDDEN_ITEMS_KEY, {});
}

export function buildItemOverrideKey(category, marketId, itemName) {
  return `${category}::${marketId}::${itemName}`;
}

export function setAdminItemVisibility(category, marketId, itemName, visible) {
  const current = getHiddenItemsMap();
  const key = buildItemOverrideKey(category, marketId, itemName);
  const next = { ...current };
  if (visible) {
    delete next[key];
  } else {
    next[key] = true;
  }
  writeJsonStorage(HIDDEN_ITEMS_KEY, next);
  return next;
}

// --- LLM Curation Overrides ---
export function getLlmOverridesMap() {
  return readJsonStorage(LLM_OVERRIDES_KEY, {});
}

export function buildLlmOverrideKey(category, marketId, itemName, style) {
  return `${category}::${marketId}::${itemName}::${style}`;
}

export function saveAdminLlmOverride(category, marketId, itemName, style, payload) {
  const current = getLlmOverridesMap();
  const key = buildLlmOverrideKey(category, marketId, itemName, style);
  const next = {
    ...current,
    [key]: {
      ...payload,
      editedByAdmin: true,
      updatedAt: new Date().toISOString(),
    },
  };
  writeJsonStorage(LLM_OVERRIDES_KEY, next);
  return next;
}

export function clearAdminLlmOverride(category, marketId, itemName, style) {
  const current = getLlmOverridesMap();
  const key = buildLlmOverrideKey(category, marketId, itemName, style);
  const next = { ...current };
  delete next[key];
  writeJsonStorage(LLM_OVERRIDES_KEY, next);
  return next;
}

export async function regenerateAdminLlmCopy({
  itemName,
  category,
  marketId,
  style,
  originRegion = "",
}) {
  return generateLlmRecipe({
    item_name: itemName,
    origin_region: originRegion,
    style,
    category_type: category,
    market_id: marketId,
  });
}

// --- Restaurant / Place Curation Overrides ---
export function getPlaceOverridesMap() {
  return readJsonStorage(PLACE_OVERRIDES_KEY, {});
}

export function updateAdminPlaceOverride(placeId, patch) {
  const current = getPlaceOverridesMap();
  const key = String(placeId);
  const prev = current[key] || { pinned: false, disabled: false };
  const merged = { ...prev, ...patch };
  const next = { ...current };
  if (!merged.pinned && !merged.disabled) {
    delete next[key];
  } else {
    next[key] = { ...merged, updatedAt: new Date().toISOString() };
  }
  writeJsonStorage(PLACE_OVERRIDES_KEY, next);
  return next;
}
