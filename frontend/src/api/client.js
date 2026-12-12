const API_BASE = import.meta.env.VITE_API_BASE_URL || "";

async function request(path, options = {}) {
  const url = `${API_BASE}${path}`;
  const fetchOpts = {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    ...options,
  };

  let res;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      res = await fetch(url, fetchOpts);
      if (res.status >= 502 && res.status <= 504 && attempt === 0) {
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      break;
    } catch (err) {
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      throw err;
    }
  }

  if (!res.ok) {
    let detail = `요청 실패 (${res.status})`;
    try {
      const errData = await res.json();
      if (errData?.detail) detail = errData.detail;
    } catch {
      // ignore json parse failure
    }
    throw new Error(detail);
  }
  return res.json();
}

export function fetchMarkets(category = null) {
  const params = new URLSearchParams();
  if (category) {
    params.set("category", category);
  }
  const qs = params.toString();
  return request(`/api/markets${qs ? `?${qs}` : ""}`);
}

export function fetchSeasonalDashboard(marketId, category = null, itemName = null) {
  const params = new URLSearchParams({ market_id: String(marketId) });
  if (category) {
    params.set("category", category);
  }
  if (itemName) {
    params.set("item_name", String(itemName));
  }
  return request(`/api/seasonal/dashboard?${params.toString()}`);
}

export function fetchSeasonalToday(marketId, category = null, itemName = null) {
  return fetchSeasonalDashboard(marketId, category, itemName);
}

export function fetchRecommendedPlaces(marketId, category = null, itemName = null) {
  const params = new URLSearchParams({ market_id: String(marketId) });
  if (category) {
    params.set("category", category);
  }
  if (itemName) {
    params.set("item_name", itemName);
  }
  return request(`/api/places/recommend?${params.toString()}`);
}

export function fetchD2cOriginMatch(itemName, category = null, marketId = null) {
  const params = new URLSearchParams({ item_name: String(itemName) });
  if (category) {
    params.set("category", category);
  }
  if (marketId) {
    params.set("market_id", String(marketId));
  }
  return request(`/api/d2c/origin-match?${params.toString()}`);
}

export function fetchDirectFarms(itemName, category = null, marketId = null) {
  return fetchD2cOriginMatch(itemName, category, marketId);
}

export function generateLlmRecipe({
  item_name,
  origin_region = "",
  style = "home",
  category_type = "",
  market_id = null,
}) {
  return request("/api/llm/recipe", {
    method: "POST",
    body: JSON.stringify({
      item_name,
      origin_region,
      style,
      category_type,
      market_id,
    }),
  });
}

export function triggerBatchDetection() {
  return request("/api/batch/run-detection", { method: "POST" });
}

export function fetchPriceTrends(marketId, category = "SEAFOOD", itemName = null, days = 30) {
  const params = new URLSearchParams();
  if (marketId) params.set("market_id", String(marketId));
  if (category) params.set("category", category);
  if (itemName) params.set("item_name", String(itemName));
  if (days) params.set("days", String(days));
  return request(`/api/forecast/price-trends?${params.toString()}`);
}
