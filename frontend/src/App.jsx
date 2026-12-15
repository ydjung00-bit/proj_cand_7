import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Loader2,
  Store,
  TrendingUp,
  User,
} from "lucide-react";

import {
  fetchD2cOriginMatch,
  fetchMarkets,
  fetchRecommendedPlaces,
  fetchSeasonalDashboard,
  generateLlmRecipe,
  triggerBatchDetection,
} from "./api/client";
import {
  buildItemOverrideKey,
  buildLlmOverrideKey,
  getHiddenItemsMap,
  getLlmOverridesMap,
  getPlaceOverridesMap,
} from "./api/adminService";
import AdminPage from "./components/AdminPage";
import AlertRuleModal from "./components/AlertRuleModal";
import CategoryTab from "./components/CategoryTab";
import DirectFarmCard from "./components/DirectFarmCard";
import ForecastChartCard from "./components/ForecastChartCard";
import LlmRecipeCard from "./components/LlmRecipeCard";
import MarketMap from "./components/MarketMap";
import Navbar from "./components/Navbar";
import PriceTrendPage from "./components/PriceTrendPage";
import ReservationModal from "./components/ReservationModal";
import RestaurantList from "./components/RestaurantList";
import SeasonalBriefingCard from "./components/SeasonalBriefingCard";
import SeasonalRankingList from "./components/SeasonalRankingList";

const DEFAULT_USER_MODE = "buyer"; // "buyer" (사장님·바이어) | "consumer" (일반 소비자)

const SWR_CACHE_PREFIX = "agrisea_swr_v1_";
const FAVORITES_STORAGE_KEY = "agrisea_favorites_v1";
const ALERT_RULES_STORAGE_KEY = "agrisea_alert_rules_v1";
const BROWSER_PUSH_STORAGE_KEY = "agrisea_browser_push_v1";

function readAlertRules() {
  try {
    const raw = window.localStorage.getItem(ALERT_RULES_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function readBrowserPushEnabled() {
  try {
    return window.localStorage.getItem(BROWSER_PUSH_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function readFavorites() {
  try {
    const raw = window.localStorage.getItem(FAVORITES_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readSwrCache(key) {
  try {
    const raw = window.localStorage.getItem(`${SWR_CACHE_PREFIX}${key}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeSwrCache(key, value) {
  try {
    window.localStorage.setItem(`${SWR_CACHE_PREFIX}${key}`, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export default function App() {
  const [activeView, setActiveView] = useState(() => {
    if (window.location.hash === "#price-trends") return "price-trends";
    if (window.location.hash === "#admin") return "admin";
    return "dashboard";
  });
  const [adminOverridesTick, setAdminOverridesTick] = useState(0);
  const [activeCategory, setActiveCategory] = useState("SEAFOOD");
  const [markets, setMarkets] = useState([]);
  const [selectedMarketId, setSelectedMarketId] = useState(null);
  const [seasonalData, setSeasonalData] = useState(null);
  const [forecastData, setForecastData] = useState(null);
  const [loadingForecast, setLoadingForecast] = useState(true);

  const [restaurants, setRestaurants] = useState([]);
  const [selectedItem, setSelectedItem] = useState(null);
  const [directFarmData, setDirectFarmData] = useState(null);
  const [loadingDirectFarm, setLoadingDirectFarm] = useState(false);

  const [userMode, setUserMode] = useState(DEFAULT_USER_MODE);
  const [forecastExpanded, setForecastExpanded] = useState(
    DEFAULT_USER_MODE === "buyer"
  );
  const [sheetState, setSheetState] = useState("half");
  const sheetTouchStartY = useRef(null);

  const initialRecipeStyle = DEFAULT_USER_MODE === "buyer" ? "biz" : "home";
  const [recipeStyle, setRecipeStyle] = useState(initialRecipeStyle);
  const recipeStyleRef = useRef(initialRecipeStyle);
  const recipeEpochRef = useRef(0);
  const [recipeData, setRecipeData] = useState(null);
  const [loadingRecipe, setLoadingRecipe] = useState(false);

  const [focusedRestaurantId, setFocusedRestaurantId] = useState(null);
  const [focusTick, setFocusTick] = useState(0);
  const [highlightedRestaurantId, setHighlightedRestaurantId] = useState(null);
  const highlightTimerRef = useRef(null);
  const [favorites, setFavorites] = useState(() => readFavorites());
  const [alertRules, setAlertRules] = useState(() => readAlertRules());
  const [alertTarget, setAlertTarget] = useState(null);
  const [matchedAlerts, setMatchedAlerts] = useState([]);
  const [browserPushEnabled, setBrowserPushEnabled] = useState(() => readBrowserPushEnabled());
  const [browserPushNote, setBrowserPushNote] = useState("");
  const marketDashSnapshotsRef = useRef({});
  const notifiedAlertIdsRef = useRef(new Set());
  const [reservingRestaurant, setReservingRestaurant] = useState(null);
  const [recenterTick, setRecenterTick] = useState(0);

  useEffect(() => {
    try {
      window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(favorites));
    } catch {
      // Ignore storage quota errors
    }
  }, [favorites]);

  useEffect(() => {
    try {
      window.localStorage.setItem(ALERT_RULES_STORAGE_KEY, JSON.stringify(alertRules));
    } catch {
      // Ignore storage quota errors
    }
  }, [alertRules]);

  useEffect(() => {
    try {
      window.localStorage.setItem(BROWSER_PUSH_STORAGE_KEY, String(browserPushEnabled));
    } catch {
      // Ignore storage quota errors
    }
  }, [browserPushEnabled]);

  const asideRef = useRef(null);
  const directFarmRef = useRef(null);
  const placesSectionRef = useRef(null);
  const selectionEpochRef = useRef(0);

  const [loadingSeasonal, setLoadingSeasonal] = useState(true);
  const [loadingRestaurants, setLoadingRestaurants] = useState(true);
  const [isRevalidating, setIsRevalidating] = useState(false);
  const [loadingPhase, setLoadingPhase] = useState("connecting");
  const [elapsedSec, setElapsedSec] = useState(0);
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [lastBatchInfo, setLastBatchInfo] = useState(null);
  const [error, setError] = useState(null);

  const isFetchingMain = loadingSeasonal || isRevalidating;
  useEffect(() => {
    if (!isFetchingMain) {
      setElapsedSec(0);
      return;
    }
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isFetchingMain]);

  const loadMarkets = useCallback(async (category) => {
    const data = await fetchMarkets(category);
    setMarkets(data);
    writeSwrCache(`markets_${category}`, data);
    return data;
  }, []);

  const loadRecipe = useCallback(
    async (itemName, style, category, marketId, originRegion = "", epoch = null) => {
      if (!itemName) {
        setRecipeData(null);
        return;
      }
      const rEpoch = ++recipeEpochRef.current;
      setLoadingRecipe(true);
      try {
        const res = await generateLlmRecipe({
          item_name: itemName,
          origin_region: originRegion,
          style,
          category_type: category,
          market_id: marketId,
        });
        if (epoch !== null && epoch !== selectionEpochRef.current) return;
        if (rEpoch !== recipeEpochRef.current) return;
        setRecipeData(res);
      } catch {
        if (epoch !== null && epoch !== selectionEpochRef.current) return;
      } finally {
        if (
          (epoch === null || epoch === selectionEpochRef.current) &&
          rEpoch === recipeEpochRef.current
        ) {
          setLoadingRecipe(false);
        }
      }
    },
    []
  );

  const loadMarketDashboard = useCallback(
    async (
      marketId,
      category,
      itemName = null,
      epoch = null,
      styleOverride = null,
      silent = false
    ) => {
      if (!marketId) return;
      setError(null);
      if (silent) {
        setIsRevalidating(true);
      } else {
        setLoadingSeasonal(true);
        setLoadingForecast(true);
        setLoadingRestaurants(true);
      }
      setLoadingPhase("syncing");
      try {
        const [seasonalRes, restRes] = await Promise.all([
          fetchSeasonalDashboard(marketId, category, itemName),
          fetchRecommendedPlaces(marketId, category, itemName),
        ]);
        if (epoch !== null && epoch !== selectionEpochRef.current) return;
        setLoadingPhase("rendering");
        const nextPlaces = restRes.places || restRes.restaurants || [];
        setSeasonalData(seasonalRes);
        setForecastData(seasonalRes.forecast_7d || null);
        setRestaurants(nextPlaces);

        if (!itemName) {
          writeSwrCache(`dash_${category}_${marketId}`, {
            seasonalData: seasonalRes,
            restaurants: nextPlaces,
          });
        }

        const targetRecipeItem =
          itemName || seasonalRes?.detections?.[0]?.item_name || null;
        const targetOrigin = seasonalRes?.forecast_7d?.origin_region || "";
        loadRecipe(
          targetRecipeItem,
          styleOverride || recipeStyleRef.current,
          category,
          marketId,
          targetOrigin,
          epoch
        );
      } catch (err) {
        if (epoch !== null && epoch !== selectionEpochRef.current) return;
        setError(err.message || "데이터를 불러오는 중 오류가 발생했습니다.");
      } finally {
        if (epoch === null || epoch === selectionEpochRef.current) {
          setLoadingSeasonal(false);
          setLoadingForecast(false);
          setLoadingRestaurants(false);
          setIsRevalidating(false);
        }
      }
    },
    [loadRecipe]
  );

  // Initial load (SEAFOOD) with Stale-While-Revalidate cache
  useEffect(() => {
    let active = true;
    const cachedMarkets = readSwrCache("markets_SEAFOOD");
    let hasCachedDash = false;
    if (Array.isArray(cachedMarkets) && cachedMarkets.length > 0) {
      setMarkets(cachedMarkets);
      const cachedId = cachedMarkets[0].market_id;
      setSelectedMarketId(cachedId);
      const cachedDash = readSwrCache(`dash_SEAFOOD_${cachedId}`);
      if (cachedDash?.seasonalData) {
        setSeasonalData(cachedDash.seasonalData);
        setForecastData(cachedDash.seasonalData.forecast_7d || null);
        setRestaurants(cachedDash.restaurants || []);
        setLoadingSeasonal(false);
        setLoadingForecast(false);
        setLoadingRestaurants(false);
        setIsRevalidating(true);
        hasCachedDash = true;
      }
    }

    setLoadingPhase("connecting");
    (async () => {
      try {
        const marketList = await loadMarkets("SEAFOOD");
        if (!active) return;
        if (marketList.length > 0) {
          const initialId = marketList[0].market_id;
          setSelectedMarketId(initialId);
          await loadMarketDashboard(initialId, "SEAFOOD", null, null, null, hasCachedDash);
        } else {
          setIsRevalidating(false);
        }
      } catch (err) {
        if (!active) return;
        setError(err.message || "백엔드 서버에 연결할 수 없습니다.");
        setLoadingSeasonal(false);
        setLoadingForecast(false);
        setLoadingRestaurants(false);
        setIsRevalidating(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadMarkets, loadMarketDashboard]);

  const handleSelectCategory = useCallback(
    async (newCategory) => {
      if (newCategory === activeCategory) return;
      const epoch = ++selectionEpochRef.current;
      const previousMarket = markets.find((m) => m.market_id === selectedMarketId);
      setActiveCategory(newCategory);
      setSelectedItem(null);
      setDirectFarmData(null);
      setLoadingDirectFarm(false);
      setForecastData(null);
      setRecipeData(null);
      setFocusedRestaurantId(null);
      setReservingRestaurant(null);
      setError(null);
      setLoadingSeasonal(true);
      setLoadingForecast(true);
      setLoadingRestaurants(true);
      asideRef.current?.scrollTo({ top: 0, behavior: "smooth" });

      try {
        const marketList = await loadMarkets(newCategory);
        if (epoch !== selectionEpochRef.current) return;
        if (marketList.length === 0) {
          setSelectedMarketId(null);
          setSeasonalData(null);
          setForecastData(null);
          setRestaurants([]);
          setLoadingSeasonal(false);
          setLoadingForecast(false);
          setLoadingRestaurants(false);
          return;
        }

        const exactMatch = marketList.find(
          (m) => m.market_id === selectedMarketId
        );
        const regionalMatch =
          previousMarket &&
          marketList.find((m) => m.region === previousMarket.region);
        const nextMarketId = (exactMatch || regionalMatch || marketList[0]).market_id;

        setSelectedMarketId(nextMarketId);
        await loadMarketDashboard(nextMarketId, newCategory, null, epoch);
      } catch (err) {
        if (epoch !== selectionEpochRef.current) return;
        setError(err.message || "카테고리 전환 중 오류가 발생했습니다.");
        setLoadingSeasonal(false);
        setLoadingForecast(false);
        setLoadingRestaurants(false);
      }
    },
    [activeCategory, markets, selectedMarketId, loadMarkets, loadMarketDashboard]
  );

  const handleSelectMarket = useCallback(
    async (marketId) => {
      const epoch = ++selectionEpochRef.current;
      setSelectedMarketId(marketId);
      setSelectedItem(null);
      setDirectFarmData(null);
      setLoadingDirectFarm(false);
      setForecastData(null);
      setRecipeData(null);
      setFocusedRestaurantId(null);
      asideRef.current?.scrollTo({ top: 0, behavior: "smooth" });
      await loadMarketDashboard(marketId, activeCategory, null, epoch);
    },
    [activeCategory, loadMarketDashboard]
  );

  const handleSelectItem = useCallback(
    async (itemName) => {
      const epoch = selectionEpochRef.current;
      setSelectedItem(itemName);
      setFocusedRestaurantId(null);

      if (!itemName) {
        setDirectFarmData(null);
        setLoadingDirectFarm(false);
      } else {
        setLoadingDirectFarm(true);
        setTimeout(() => {
          directFarmRef.current?.scrollIntoView({
            behavior: "smooth",
            block: "nearest",
          });
        }, 80);
      }

      if (!selectedMarketId && !itemName) return;

      if (selectedMarketId) {
        setLoadingRestaurants(true);
        setLoadingForecast(true);
      }

      const fallbackTopItem = seasonalData?.detections?.[0]?.item_name || null;
      const targetItemForAi = itemName || fallbackTopItem;

      try {
        const placesPromise = selectedMarketId
          ? fetchRecommendedPlaces(selectedMarketId, activeCategory, itemName)
          : Promise.resolve(null);
        const farmPromise = itemName
          ? fetchD2cOriginMatch(itemName, activeCategory, selectedMarketId)
          : Promise.resolve(null);
        const dashForecastPromise = selectedMarketId
          ? fetchSeasonalDashboard(selectedMarketId, activeCategory, targetItemForAi)
          : Promise.resolve(null);

        if (targetItemForAi) {
          loadRecipe(
            targetItemForAi,
            recipeStyleRef.current,
            activeCategory,
            selectedMarketId,
            "",
            epoch
          );
        }

        const [placesOutcome, farmOutcome, dashOutcome] =
          await Promise.allSettled([
            placesPromise,
            farmPromise,
            dashForecastPromise,
          ]);

        if (epoch !== selectionEpochRef.current) return;

        if (placesOutcome.status === "fulfilled" && placesOutcome.value) {
          const restRes = placesOutcome.value;
          setRestaurants(restRes.places || restRes.restaurants || []);
        } else if (placesOutcome.status === "rejected") {
          setError(
            placesOutcome.reason?.message || "상가 필터링 중 오류가 발생했습니다."
          );
        }

        if (dashOutcome.status === "fulfilled" && dashOutcome.value) {
          setForecastData(dashOutcome.value.forecast_7d || null);
        }

        if (itemName) {
          if (farmOutcome.status === "fulfilled") {
            setDirectFarmData(farmOutcome.value);
          } else {
            setDirectFarmData(null);
          }
        }
      } finally {
        if (epoch === selectionEpochRef.current) {
          setLoadingRestaurants(false);
          setLoadingDirectFarm(false);
          setLoadingForecast(false);
        }
      }
    },
    [selectedMarketId, activeCategory, seasonalData, loadRecipe]
  );

  const handleSelectRecipeStyle = useCallback(
    async (newStyle) => {
      recipeStyleRef.current = newStyle;
      setRecipeStyle(newStyle);
      const targetItem =
        selectedItem || seasonalData?.detections?.[0]?.item_name || null;
      const originReg =
        directFarmData?.top_origin_region ||
        forecastData?.origin_region ||
        "";
      await loadRecipe(
        targetItem,
        newStyle,
        activeCategory,
        selectedMarketId,
        originReg,
        selectionEpochRef.current
      );
    },
    [
      selectedItem,
      seasonalData,
      directFarmData,
      forecastData,
      activeCategory,
      selectedMarketId,
      loadRecipe,
    ]
  );

  const handleSwitchUserMode = useCallback(
    (nextMode) => {
      if (nextMode === userMode) return;
      setUserMode(nextMode);
      asideRef.current?.scrollTo({ top: 0, behavior: "smooth" });
      if (nextMode === "buyer") {
        setForecastExpanded(true);
        if (recipeStyleRef.current !== "biz") {
          handleSelectRecipeStyle("biz");
        }
      } else {
        setForecastExpanded(false);
        if (recipeStyleRef.current === "biz") {
          handleSelectRecipeStyle("home");
        }
      }
    },
    [userMode, handleSelectRecipeStyle]
  );

  const handleSheetTouchStart = (e) => {
    sheetTouchStartY.current = e.touches?.[0]?.clientY ?? null;
  };

  const handleSheetTouchEnd = (e) => {
    if (sheetTouchStartY.current === null) return;
    const endY = e.changedTouches?.[0]?.clientY ?? sheetTouchStartY.current;
    const delta = endY - sheetTouchStartY.current;
    sheetTouchStartY.current = null;
    if (delta < -35) {
      setSheetState((prev) => (prev === "peek" ? "half" : "full"));
    } else if (delta > 35) {
      setSheetState((prev) => (prev === "full" ? "half" : "peek"));
    }
  };

  const handleRegenerateRecipe = useCallback(async () => {
    const targetItem =
      selectedItem || seasonalData?.detections?.[0]?.item_name || null;
    const originReg =
      directFarmData?.top_origin_region || forecastData?.origin_region || "";
    await loadRecipe(
      targetItem,
      recipeStyleRef.current,
      activeCategory,
      selectedMarketId,
      originReg,
      selectionEpochRef.current
    );
  }, [
    selectedItem,
    seasonalData,
    directFarmData,
    forecastData,
    activeCategory,
    selectedMarketId,
    loadRecipe,
  ]);

  const evaluateAndNotifyAlerts = useCallback(
    (forceBrowserNotify = false) => {
      const rules = Object.values(alertRules);
      if (rules.length === 0) {
        setMatchedAlerts([]);
        return;
      }

      const nextAlerts = [];
      rules.forEach((rule) => {
        const snapKey = `${rule.category}::${rule.marketId}`;
        const snapshot =
          marketDashSnapshotsRef.current[snapKey] ||
          readSwrCache(`dash_${rule.category}_${rule.marketId}`)?.seasonalData ||
          null;

        const detection = snapshot?.detections?.find(
          (d) => (d.item_name || d.species_name) === rule.itemName
        );

        let surgeRatio = detection?.surge_ratio ?? null;
        const pricePerKg = detection?.today_price_per_kg ?? null;

        if (surgeRatio == null && rule.category === activeCategory) {
          const marketRow = markets.find((m) => m.market_id === rule.marketId);
          if (
            marketRow &&
            (marketRow.top_peak_item || marketRow.top_peak_species) === rule.itemName
          ) {
            surgeRatio = marketRow.top_surge_ratio ?? null;
          }
        }

        const matchedSurge =
          rule.minSurgeRatio != null &&
          surgeRatio != null &&
          surgeRatio >= rule.minSurgeRatio;
        const matchedPrice =
          rule.maxPricePerKg != null &&
          pricePerKg != null &&
          pricePerKg > 0 &&
          pricePerKg <= rule.maxPricePerKg;

        if (matchedSurge || matchedPrice) {
          const reasons = [];
          if (matchedSurge) {
            reasons.push(`출하량 ${Math.round(surgeRatio)}%`);
          }
          if (matchedPrice) {
            reasons.push(`단가 ${Math.round(pricePerKg).toLocaleString()}원/kg`);
          }
          const alertId = `${rule.id}_${reasons.join("_")}`;
          nextAlerts.push({
            id: alertId,
            ruleId: rule.id,
            category: rule.category,
            marketId: rule.marketId,
            marketShortName: rule.marketShortName,
            itemName: rule.itemName,
            surgeRatio,
            pricePerKg,
            message: `🔥 ${rule.marketShortName} ${rule.itemName}이(가) 목표 조건(${reasons.join(" · ")})에 도달했습니다`,
          });
        }
      });

      setMatchedAlerts(nextAlerts);

      if (
        browserPushEnabled &&
        typeof window !== "undefined" &&
        "Notification" in window &&
        window.Notification.permission === "granted"
      ) {
        if (forceBrowserNotify) {
          notifiedAlertIdsRef.current.clear();
        }
        nextAlerts.forEach((alert) => {
          if (!notifiedAlertIdsRef.current.has(alert.id)) {
            notifiedAlertIdsRef.current.add(alert.id);
            try {
              new window.Notification("식탁의 바다와 대지 · 제철 가성비 알림", {
                body: alert.message,
              });
            } catch {
              // Ignore browser notification runtime errors
            }
          }
        });
      }
    },
    [alertRules, activeCategory, markets, browserPushEnabled]
  );

  useEffect(() => {
    if (seasonalData?.market?.market_id) {
      const snapKey = `${activeCategory}::${seasonalData.market.market_id}`;
      marketDashSnapshotsRef.current[snapKey] = seasonalData;
    }
    evaluateAndNotifyAlerts(false);
  }, [seasonalData, activeCategory, evaluateAndNotifyAlerts]);

  const handleRefreshDetection = useCallback(async () => {
    setIsBatchRunning(true);
    setError(null);
    try {
      const batchResult = await triggerBatchDetection();
      setLastBatchInfo(batchResult);
      await loadMarkets(activeCategory);
      if (selectedMarketId) {
        await loadMarketDashboard(
          selectedMarketId,
          activeCategory,
          selectedItem
        );
      }

      // Also refresh any other markets that have configured alert rules
      const extraRuleTargets = [];
      const seenTargets = new Set(
        selectedMarketId ? [`${activeCategory}::${selectedMarketId}`] : []
      );
      Object.values(alertRules).forEach((rule) => {
        const key = `${rule.category}::${rule.marketId}`;
        if (!seenTargets.has(key)) {
          seenTargets.add(key);
          extraRuleTargets.push(rule);
        }
      });

      if (extraRuleTargets.length > 0) {
        const results = await Promise.allSettled(
          extraRuleTargets.map((r) =>
            fetchSeasonalDashboard(r.marketId, r.category, null).then((res) => ({
              key: `${r.category}::${r.marketId}`,
              res,
            }))
          )
        );
        results.forEach((outcome) => {
          if (outcome.status === "fulfilled" && outcome.value?.res) {
            marketDashSnapshotsRef.current[outcome.value.key] = outcome.value.res;
          }
        });
      }

      evaluateAndNotifyAlerts(true);

      if (selectedItem) {
        try {
          const farmRes = await fetchD2cOriginMatch(
            selectedItem,
            activeCategory,
            selectedMarketId
          );
          setDirectFarmData(farmRes);
        } catch {
          setDirectFarmData(null);
        }
      }
    } catch (err) {
      setError(err.message || "AI 딥러닝 배치 실행에 실패했습니다.");
    } finally {
      setIsBatchRunning(false);
    }
  }, [
    loadMarkets,
    loadMarketDashboard,
    activeCategory,
    selectedMarketId,
    selectedItem,
    alertRules,
    evaluateAndNotifyAlerts,
  ]);

  const handleScrollToPlaces = useCallback(() => {
    placesSectionRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
    if (restaurants.length > 0) {
      setFocusedRestaurantId(restaurants[0].id);
    }
  }, [restaurants]);

  const handleClearItem = useCallback(() => {
    handleSelectItem(null);
  }, [handleSelectItem]);

  const handleFocusRestaurant = useCallback((rest) => {
    setFocusedRestaurantId(rest.id);
    setFocusTick((t) => t + 1);
  }, []);

  const handleSelectRestaurantFromMap = useCallback((rest) => {
    setFocusedRestaurantId(rest.id);
    setHighlightedRestaurantId(rest.id);
    setSheetState((prev) => (prev === "peek" ? "half" : prev));
    if (highlightTimerRef.current) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedRestaurantId(null);
    }, 2600);
  }, []);

  const handleOpenReserve = useCallback((rest) => {
    setReservingRestaurant(rest);
  }, []);

  const handleCloseReserve = useCallback(() => {
    setReservingRestaurant(null);
  }, []);

  const handleRecenter = useCallback(() => {
    setRecenterTick((t) => t + 1);
  }, []);

  const openPriceTrends = useCallback(() => {
    window.location.hash = "price-trends";
    setActiveView("price-trends");
  }, []);

  const closePriceTrends = useCallback(() => {
    if (window.location.hash === "#price-trends") {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    setActiveView("dashboard");
  }, []);

  const openAdmin = useCallback(() => {
    window.location.hash = "admin";
    setActiveView("admin");
  }, []);

  const closeAdmin = useCallback(() => {
    if (window.location.hash === "#admin") {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    setActiveView("dashboard");
  }, []);

  useEffect(() => {
    const onHashChange = () => {
      if (window.location.hash === "#price-trends") {
        setActiveView("price-trends");
      } else if (window.location.hash === "#admin") {
        setActiveView("admin");
      } else {
        setActiveView("dashboard");
      }
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const activeMarket =
    markets.find((m) => m.market_id === selectedMarketId) ||
    seasonalData?.market ||
    null;

  const isMarketFavorited = favorites.some(
    (f) =>
      f.type === "market" &&
      f.marketId === selectedMarketId &&
      f.category === activeCategory
  );

  const toggleFavoriteMarket = useCallback(() => {
    if (!selectedMarketId || !activeMarket) return;
    const favId = `mkt_${activeCategory}_${selectedMarketId}`;
    setFavorites((prev) =>
      prev.some((f) => f.id === favId)
        ? prev.filter((f) => f.id !== favId)
        : [
            {
              id: favId,
              type: "market",
              marketId: selectedMarketId,
              marketShortName: activeMarket.short_name || activeMarket.market_name,
              category: activeCategory,
            },
            ...prev,
          ]
    );
  }, [selectedMarketId, activeMarket, activeCategory]);

  const isItemFavorited = useCallback(
    (itemName) =>
      favorites.some(
        (f) =>
          f.type === "item" &&
          f.marketId === selectedMarketId &&
          f.category === activeCategory &&
          f.itemName === itemName
      ),
    [favorites, selectedMarketId, activeCategory]
  );

  const toggleFavoriteItem = useCallback(
    (itemName) => {
      if (!selectedMarketId || !activeMarket || !itemName) return;
      const favId = `item_${activeCategory}_${selectedMarketId}_${itemName}`;
      setFavorites((prev) =>
        prev.some((f) => f.id === favId)
          ? prev.filter((f) => f.id !== favId)
          : [
              {
                id: favId,
                type: "item",
                marketId: selectedMarketId,
                marketShortName: activeMarket.short_name || activeMarket.market_name,
                category: activeCategory,
                itemName,
              },
              ...prev,
            ]
      );
    },
    [selectedMarketId, activeMarket, activeCategory]
  );

  const handleRemoveFavorite = useCallback((favId) => {
    setFavorites((prev) => prev.filter((f) => f.id !== favId));
  }, []);

  const hasItemAlertRule = useCallback(
    (itemName) => {
      if (!selectedMarketId || !itemName) return false;
      const ruleKey = `${activeCategory}::${selectedMarketId}::${itemName}`;
      return Boolean(alertRules[ruleKey]);
    },
    [alertRules, activeCategory, selectedMarketId]
  );

  const handleOpenAlertRuleFromCard = useCallback(
    ({ itemName, currentSurgeRatio, currentPricePerKg }) => {
      if (!selectedMarketId || !activeMarket || !itemName) return;
      setAlertTarget({
        category: activeCategory,
        marketId: selectedMarketId,
        marketShortName: activeMarket.short_name || activeMarket.market_name,
        itemName,
        currentSurgeRatio,
        currentPricePerKg,
      });
    },
    [activeCategory, selectedMarketId, activeMarket]
  );

  const handleOpenFavoriteAlert = useCallback(
    (fav) => {
      if (!fav?.itemName || !fav?.marketId) return;
      const snapKey = `${fav.category}::${fav.marketId}`;
      const snapshot =
        marketDashSnapshotsRef.current[snapKey] ||
        readSwrCache(`dash_${fav.category}_${fav.marketId}`)?.seasonalData ||
        null;
      const det = snapshot?.detections?.find(
        (d) => (d.item_name || d.species_name) === fav.itemName
      );
      setAlertTarget({
        category: fav.category || activeCategory,
        marketId: fav.marketId,
        marketShortName: fav.marketShortName,
        itemName: fav.itemName,
        currentSurgeRatio: det?.surge_ratio ?? null,
        currentPricePerKg: det?.today_price_per_kg ?? null,
      });
    },
    [activeCategory]
  );

  const handleSaveAlertRule = useCallback((ruleInput) => {
    const ruleId = `${ruleInput.category}::${ruleInput.marketId}::${ruleInput.itemName}`;
    setAlertRules((prev) => ({
      ...prev,
      [ruleId]: {
        id: ruleId,
        ...ruleInput,
        updatedAt: new Date().toISOString(),
      },
    }));

    // Ensure the item is also in favorites so it's accessible from '내 관심 목록'
    const favId = `item_${ruleInput.category}_${ruleInput.marketId}_${ruleInput.itemName}`;
    setFavorites((prev) =>
      prev.some((f) => f.id === favId)
        ? prev
        : [
            {
              id: favId,
              type: "item",
              marketId: ruleInput.marketId,
              marketShortName: ruleInput.marketShortName,
              category: ruleInput.category,
              itemName: ruleInput.itemName,
            },
            ...prev,
          ]
    );
  }, []);

  const handleDeleteAlertRule = useCallback((ruleId) => {
    setAlertRules((prev) => {
      const next = { ...prev };
      delete next[ruleId];
      return next;
    });
  }, []);

  const handleToggleBrowserPush = useCallback(async (nextEnabled) => {
    if (!nextEnabled) {
      setBrowserPushEnabled(false);
      setBrowserPushNote("");
      return;
    }
    if (typeof window === "undefined" || !("Notification" in window)) {
      setBrowserPushEnabled(false);
      setBrowserPushNote("현재 브라우저는 데스크톱 알림을 지원하지 않아 인앱 알림만 동작합니다.");
      return;
    }
    try {
      if (window.Notification.permission === "granted") {
        setBrowserPushEnabled(true);
        setBrowserPushNote("");
        return;
      }
      if (window.Notification.permission === "denied") {
        setBrowserPushEnabled(false);
        setBrowserPushNote("브라우저 알림 권한이 거부되어 인앱 알림만 동작합니다.");
        return;
      }
      const permission = await window.Notification.requestPermission();
      if (permission === "granted") {
        setBrowserPushEnabled(true);
        setBrowserPushNote("");
      } else {
        setBrowserPushEnabled(false);
        setBrowserPushNote("브라우저 알림 권한이 허용되지 않아 인앱 알림만 동작합니다.");
      }
    } catch {
      setBrowserPushEnabled(false);
      setBrowserPushNote("브라우저 알림 설정 중 오류가 발생해 인앱 알림만 동작합니다.");
    }
  }, []);

  const handleSelectFavorite = useCallback(
    async (fav) => {
      const epoch = ++selectionEpochRef.current;
      const targetCat = fav.category || activeCategory;
      const targetMktId = fav.marketId;
      const targetItem = fav.itemName || null;

      setActiveView("dashboard");
      setError(null);
      setFocusedRestaurantId(null);
      setHighlightedRestaurantId(null);
      setSelectedItem(targetItem);
      setDirectFarmData(null);

      if (targetCat !== activeCategory) {
        setActiveCategory(targetCat);
        await loadMarkets(targetCat);
        if (epoch !== selectionEpochRef.current) return;
      }
      setSelectedMarketId(targetMktId);
      await loadMarketDashboard(targetMktId, targetCat, targetItem, epoch);
      if (targetItem) {
        setLoadingDirectFarm(true);
        try {
          const farmRes = await fetchD2cOriginMatch(targetItem, targetCat, targetMktId);
          if (epoch === selectionEpochRef.current) {
            setDirectFarmData(farmRes);
          }
        } catch {
          // ignore optional D2C match failure
        } finally {
          if (epoch === selectionEpochRef.current) {
            setLoadingDirectFarm(false);
          }
        }
      }
    },
    [activeCategory, loadMarkets, loadMarketDashboard]
  );

  const briefingCard = (
    <SeasonalBriefingCard
      key="briefing"
      seasonalData={seasonalData}
      loading={loadingSeasonal}
      activeCategory={activeCategory}
    />
  );

  const hiddenItemsMap = adminOverridesTick >= 0 ? getHiddenItemsMap() : {};
  const llmOverridesMap = adminOverridesTick >= 0 ? getLlmOverridesMap() : {};
  const placeOverridesMap = adminOverridesTick >= 0 ? getPlaceOverridesMap() : {};

  const visibleDetections = (seasonalData?.detections || []).filter((d) => {
    const name = d.item_name || d.species_name;
    return !hiddenItemsMap[buildItemOverrideKey(activeCategory, selectedMarketId, name)];
  });
  const visibleSmallOrNewItems = (seasonalData?.small_or_new_items || []).filter((d) => {
    const name = d.item_name || d.species_name;
    return !hiddenItemsMap[buildItemOverrideKey(activeCategory, selectedMarketId, name)];
  });

  const activeRecipeTargetItem =
    selectedItem || visibleDetections[0]?.item_name || seasonalData?.detections?.[0]?.item_name || null;
  const activeLlmOverride = activeRecipeTargetItem
    ? llmOverridesMap[
        buildLlmOverrideKey(activeCategory, selectedMarketId, activeRecipeTargetItem, recipeStyle)
      ]
    : null;
  const effectiveRecipeData =
    recipeData && activeLlmOverride ? { ...recipeData, ...activeLlmOverride } : recipeData;

  const curatedRestaurants = restaurants
    .filter((r) => !placeOverridesMap[String(r.id)]?.disabled)
    .map((r) =>
      placeOverridesMap[String(r.id)]?.pinned ? { ...r, is_pinned: true } : r
    )
    .sort((a, b) => (b.is_pinned ? 1 : 0) - (a.is_pinned ? 1 : 0));

  const rankingCard = (
    <SeasonalRankingList
      key="ranking"
      detections={visibleDetections}
      smallOrNewItems={visibleSmallOrNewItems}
      selectedItem={selectedItem}
      onSelectItem={handleSelectItem}
      activeCategory={activeCategory}
      isItemFavorited={isItemFavorited}
      onToggleFavoriteItem={toggleFavoriteItem}
      hasItemAlertRule={hasItemAlertRule}
      onOpenAlertRule={handleOpenAlertRuleFromCard}
    />
  );

  const directFarmCard = (
    <div key="direct-farm" ref={directFarmRef}>
      <DirectFarmCard
        selectedItem={selectedItem}
        directFarmData={directFarmData}
        loading={loadingDirectFarm}
        activeCategory={activeCategory}
        onScrollToPlaces={handleScrollToPlaces}
        onClearItem={handleClearItem}
      />
    </div>
  );

  const recipeCard = (
    <LlmRecipeCard
      key="recipe"
      recipeData={effectiveRecipeData}
      loading={loadingRecipe}
      activeStyle={recipeStyle}
      onSelectStyle={handleSelectRecipeStyle}
      onRegenerate={handleRegenerateRecipe}
      activeCategory={activeCategory}
    />
  );

  const placesCard = (
    <div key="places" ref={placesSectionRef}>
      <RestaurantList
        restaurants={curatedRestaurants}
        selectedItem={selectedItem}
        focusedRestaurantId={focusedRestaurantId}
        highlightedRestaurantId={highlightedRestaurantId}
        onFocusRestaurant={handleFocusRestaurant}
        onOpenReserve={handleOpenReserve}
        onClearItem={handleClearItem}
        loading={loadingRestaurants}
        activeCategory={activeCategory}
      />
    </div>
  );

  const forecastCard =
    userMode === "buyer" ? (
      <ForecastChartCard
        key="forecast"
        forecastData={forecastData}
        loading={loadingForecast}
        activeCategory={activeCategory}
        onOpenPriceTrends={openPriceTrends}
      />
    ) : (
      <div key="forecast-accordion" className="space-y-2">
        <button
          type="button"
          onClick={() => setForecastExpanded((prev) => !prev)}
          className="flex w-full items-center justify-between rounded-2xl border border-indigo-200 bg-white px-4 py-3 text-left shadow-sm transition hover:bg-indigo-50/50"
        >
          <span className="inline-flex items-center gap-2 text-xs font-extrabold text-slate-800">
            <TrendingUp className="h-4 w-4 text-indigo-600" />
            <span>AI 7일 시세 예측 차트</span>
          </span>
          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600">
            <span>{forecastExpanded ? "접기" : "펼쳐보기"}</span>
            {forecastExpanded ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </span>
        </button>
        {forecastExpanded && (
          <ForecastChartCard
            forecastData={forecastData}
            loading={loadingForecast}
            activeCategory={activeCategory}
            onOpenPriceTrends={openPriceTrends}
          />
        )}
      </div>
    );

  const orderedSidebarCards =
    userMode === "buyer"
      ? [briefingCard, forecastCard, recipeCard, rankingCard, directFarmCard, placesCard]
      : [briefingCard, rankingCard, recipeCard, placesCard, directFarmCard, forecastCard];

  const mobileSheetHeightClass =
    sheetState === "peek"
      ? "h-[144px]"
      : sheetState === "full"
      ? "h-[86vh]"
      : "h-[52vh]";

  return (
    <div className="flex min-h-screen flex-col bg-slate-100 lg:h-screen lg:overflow-hidden">
      <Navbar
        markets={markets}
        selectedMarketId={selectedMarketId}
        onSelectMarket={handleSelectMarket}
        onRefreshDetection={handleRefreshDetection}
        isBatchRunning={isBatchRunning}
        lastBatchInfo={lastBatchInfo}
        activeCategory={activeCategory}
        activeView={activeView}
        onTogglePriceTrends={() =>
          activeView === "price-trends" ? closePriceTrends() : openPriceTrends()
        }
        onToggleAdmin={() =>
          activeView === "admin" ? closeAdmin() : openAdmin()
        }
        isMarketFavorited={isMarketFavorited}
        onToggleFavoriteMarket={toggleFavoriteMarket}
        alerts={matchedAlerts}
        onSelectAlert={handleSelectFavorite}
        browserPushEnabled={browserPushEnabled}
        onToggleBrowserPush={handleToggleBrowserPush}
        browserPushNote={browserPushNote}
        marketItems={visibleDetections}
        selectedItem={selectedItem}
        onSelectItem={handleSelectItem}
        onOpenItemPriceTrend={(itemName) => {
          setSelectedItem(itemName);
          openPriceTrends();
        }}
      />

      {activeView === "admin" ? (
        <AdminPage
          onBack={closeAdmin}
          onOverridesChanged={() => setAdminOverridesTick((t) => t + 1)}
        />
      ) : activeView === "price-trends" ? (
        <PriceTrendPage
          markets={markets}
          selectedMarketId={selectedMarketId}
          onSelectMarket={handleSelectMarket}
          activeCategory={activeCategory}
          onSelectCategory={handleSelectCategory}
          selectedItem={selectedItem}
          onSelectItem={handleSelectItem}
          onBack={closePriceTrends}
        />
      ) : (
        <>
      <CategoryTab
        activeCategory={activeCategory}
        onSelectCategory={handleSelectCategory}
        marketCount={markets.length}
        selectedMarketName={activeMarket?.market_name}
        favorites={favorites}
        onSelectFavorite={handleSelectFavorite}
        onRemoveFavorite={handleRemoveFavorite}
        alertRules={alertRules}
        onOpenFavoriteAlert={handleOpenFavoriteAlert}
      />

      {isFetchingMain && elapsedSec >= 3 && !error && (
        <div
          data-testid="cold-start-banner"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-200 bg-indigo-50/90 px-4 py-2 text-xs font-semibold text-indigo-900 lg:px-6"
        >
          <div className="flex items-center gap-2">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo-600" />
            <span>
              전국 40개 도매시장 AI 데이터를 불러오고 있습니다. (최초 접속 시 서버 기동으로 15~30초 정도 소요될 수 있습니다)
            </span>
          </div>
          <div className="flex items-center gap-2 text-[11px] font-bold text-indigo-700">
            <span>
              {loadingPhase === "connecting"
                ? "1/3 서버 연결 중"
                : loadingPhase === "syncing"
                ? "2/3 시장 데이터 동기화 중"
                : "3/3 지도 렌더링 중"}
            </span>
            <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-indigo-800">
              {elapsedSec}초 경과
            </span>
          </div>
        </div>
      )}

      {error && (
        <div className="flex items-center justify-between gap-3 border-b border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800 lg:px-6">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() =>
              selectedMarketId
                ? loadMarketDashboard(
                    selectedMarketId,
                    activeCategory,
                    selectedItem
                  )
                : window.location.reload()
            }
            className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-700"
          >
            다시 시도
          </button>
        </div>
      )}

      <main className="relative flex flex-1 flex-col md:min-h-0 md:flex-row">
        {/* Left Analytics, DL Forecast, D2C, LLM Recipe & Place Panel (Bottom Sheet on mobile <768px, 440px sidebar on lg+) */}
        <aside
          ref={asideRef}
          className={`fixed inset-x-0 bottom-0 z-[900] flex flex-col rounded-t-3xl border-t border-slate-200 bg-slate-50 shadow-[0_-12px_36px_rgba(15,23,42,0.18)] transition-[height] duration-300 md:static md:z-auto md:block md:h-auto md:w-[380px] md:shrink-0 md:overflow-y-auto md:rounded-none md:border-b-0 md:border-r md:border-t-0 md:shadow-none lg:w-[440px] ${mobileSheetHeightClass}`}
        >
          {/* Mobile Bottom Sheet Handle (<768px) */}
          <div
            onTouchStart={handleSheetTouchStart}
            onTouchEnd={handleSheetTouchEnd}
            className="flex shrink-0 flex-col items-center border-b border-slate-200/80 bg-white/95 px-4 pb-2.5 pt-2 md:hidden"
          >
            <div className="mb-2 h-1.5 w-10 rounded-full bg-slate-300" />
            <div className="flex w-full items-center justify-between gap-2">
              <span className="truncate text-xs font-extrabold text-slate-800">
                {activeMarket?.short_name || "시장 정보"}
              </span>
              <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 text-[10px] font-bold">
                {[
                  { key: "peek", label: "접기" },
                  { key: "half", label: "중간" },
                  { key: "full", label: "전체" },
                ].map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setSheetState(opt.key)}
                    className={`rounded-md px-2 py-0.5 transition ${
                      sheetState === opt.key
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Scrollable Sidebar Body */}
          <div className="ocean-scroll flex-1 space-y-5 overflow-y-auto p-4 md:overflow-visible">
            {/* User Mode Switcher */}
            <div
              data-testid="user-mode-toggle"
              className="grid grid-cols-2 gap-1.5 rounded-2xl border border-slate-200 bg-white p-1 shadow-sm"
            >
              <button
                type="button"
                onClick={() => handleSwitchUserMode("consumer")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-extrabold transition ${
                  userMode === "consumer"
                    ? "bg-slate-900 text-white shadow-sm"
                    : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                }`}
              >
                <User className="h-3.5 w-3.5" />
                <span>일반 소비자</span>
              </button>
              <button
                type="button"
                onClick={() => handleSwitchUserMode("buyer")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-extrabold transition ${
                  userMode === "buyer"
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                }`}
              >
                <Store className="h-3.5 w-3.5" />
                <span>사장님·바이어</span>
              </button>
            </div>

            {orderedSidebarCards}
          </div>
        </aside>

        {/* Right Responsive Leaflet Map (Full screen on mobile <768px) */}
        <section className="relative h-[calc(100vh-112px)] flex-1 md:h-auto md:min-h-0">
          {loadingSeasonal && elapsedSec >= 3 && !error && (
            <div className="pointer-events-none absolute inset-x-4 top-4 z-[500] mx-auto max-w-md rounded-2xl border border-indigo-200 bg-white/95 p-4 text-center shadow-xl backdrop-blur">
              <div className="mx-auto flex h-9 w-9 items-center justify-center rounded-full bg-indigo-50 text-indigo-600">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
              <p className="mt-2 text-xs font-extrabold text-slate-900">
                전국 40개 도매시장 AI 데이터를 불러오고 있습니다
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                최초 접속 시 서버 기동으로 15~30초 정도 소요될 수 있습니다. ({elapsedSec}초 경과)
              </p>
              <div className="mt-2.5 flex items-center justify-center gap-1.5 text-[10px] font-bold">
                <span className={loadingPhase === "connecting" ? "text-indigo-700" : "text-emerald-600"}>
                  ● 서버 연결 중
                </span>
                <span className="text-slate-300">→</span>
                <span className={loadingPhase === "syncing" ? "text-indigo-700" : loadingPhase === "rendering" ? "text-emerald-600" : "text-slate-400"}>
                  ● 시장 데이터 동기화 중
                </span>
                <span className="text-slate-300">→</span>
                <span className={loadingPhase === "rendering" ? "text-indigo-700" : "text-slate-400"}>
                  ● 지도 렌더링 중
                </span>
              </div>
            </div>
          )}
          <MarketMap
            markets={markets}
            market={activeMarket}
            seasonalData={seasonalData}
            restaurants={curatedRestaurants}
            selectedItem={selectedItem}
            focusedRestaurantId={focusedRestaurantId}
            focusTick={focusTick}
            onSelectMarket={handleSelectMarket}
            onSelectRestaurant={handleSelectRestaurantFromMap}
            onOpenReserve={handleOpenReserve}
            recenterTick={recenterTick}
            onRecenter={handleRecenter}
            activeCategory={activeCategory}
          />
        </section>
      </main>

      <ReservationModal
        restaurant={reservingRestaurant}
        market={activeMarket}
        onClose={handleCloseReserve}
        activeCategory={activeCategory}
      />

      <AlertRuleModal
        target={alertTarget}
        existingRule={
          alertTarget
            ? alertRules[
                `${alertTarget.category}::${alertTarget.marketId}::${alertTarget.itemName}`
              ] || null
            : null
        }
        onSave={handleSaveAlertRule}
        onDelete={handleDeleteAlertRule}
        onClose={() => setAlertTarget(null)}
      />
        </>
      )}
    </div>
  );
}
