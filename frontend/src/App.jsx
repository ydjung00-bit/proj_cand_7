import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle } from "lucide-react";

import {
  fetchD2cOriginMatch,
  fetchMarkets,
  fetchRecommendedPlaces,
  fetchSeasonalDashboard,
  generateLlmRecipe,
  triggerBatchDetection,
} from "./api/client";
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

export default function App() {
  const [activeView, setActiveView] = useState(() =>
    window.location.hash === "#price-trends" ? "price-trends" : "dashboard"
  );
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

  const [recipeStyle, setRecipeStyle] = useState("home");
  const recipeStyleRef = useRef("home");
  const recipeEpochRef = useRef(0);
  const [recipeData, setRecipeData] = useState(null);
  const [loadingRecipe, setLoadingRecipe] = useState(false);

  const [focusedRestaurantId, setFocusedRestaurantId] = useState(null);
  const [reservingRestaurant, setReservingRestaurant] = useState(null);
  const [recenterTick, setRecenterTick] = useState(0);

  const asideRef = useRef(null);
  const directFarmRef = useRef(null);
  const placesSectionRef = useRef(null);
  const selectionEpochRef = useRef(0);

  const [loadingSeasonal, setLoadingSeasonal] = useState(true);
  const [loadingRestaurants, setLoadingRestaurants] = useState(true);
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [lastBatchInfo, setLastBatchInfo] = useState(null);
  const [error, setError] = useState(null);

  const loadMarkets = useCallback(async (category) => {
    const data = await fetchMarkets(category);
    setMarkets(data);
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
      styleOverride = null
    ) => {
      if (!marketId) return;
      setError(null);
      setLoadingSeasonal(true);
      setLoadingForecast(true);
      setLoadingRestaurants(true);
      try {
        const [seasonalRes, restRes] = await Promise.all([
          fetchSeasonalDashboard(marketId, category, itemName),
          fetchRecommendedPlaces(marketId, category, itemName),
        ]);
        if (epoch !== null && epoch !== selectionEpochRef.current) return;
        setSeasonalData(seasonalRes);
        setForecastData(seasonalRes.forecast_7d || null);
        setRestaurants(restRes.places || restRes.restaurants || []);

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
        }
      }
    },
    [loadRecipe]
  );

  // Initial load (SEAFOOD)
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const marketList = await loadMarkets("SEAFOOD");
        if (!active) return;
        if (marketList.length > 0) {
          const initialId = marketList[0].market_id;
          setSelectedMarketId(initialId);
          await loadMarketDashboard(initialId, "SEAFOOD", null);
        }
      } catch (err) {
        if (!active) return;
        setError(err.message || "백엔드 서버(포트 8001)에 연결할 수 없습니다.");
        setLoadingSeasonal(false);
        setLoadingForecast(false);
        setLoadingRestaurants(false);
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

  useEffect(() => {
    const onHashChange = () => {
      setActiveView(
        window.location.hash === "#price-trends" ? "price-trends" : "dashboard"
      );
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const activeMarket =
    markets.find((m) => m.market_id === selectedMarketId) ||
    seasonalData?.market ||
    null;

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
      />

      {activeView === "price-trends" ? (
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
      />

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

      <main className="flex flex-1 flex-col lg:min-h-0 lg:flex-row">
        {/* Left Analytics, DL Forecast, D2C, LLM Recipe & Place Panel (440px on desktop) */}
        <aside
          ref={asideRef}
          className="ocean-scroll w-full shrink-0 space-y-5 border-b border-slate-200 bg-slate-50 p-4 lg:w-[440px] lg:overflow-y-auto lg:border-b-0 lg:border-r"
        >
          <SeasonalBriefingCard
            seasonalData={seasonalData}
            loading={loadingSeasonal}
            activeCategory={activeCategory}
          />

          <ForecastChartCard
            forecastData={forecastData}
            loading={loadingForecast}
            activeCategory={activeCategory}
            onOpenPriceTrends={openPriceTrends}
          />

          <SeasonalRankingList
            detections={seasonalData?.detections || []}
            selectedItem={selectedItem}
            onSelectItem={handleSelectItem}
            activeCategory={activeCategory}
          />

          <div ref={directFarmRef}>
            <DirectFarmCard
              selectedItem={selectedItem}
              directFarmData={directFarmData}
              loading={loadingDirectFarm}
              activeCategory={activeCategory}
              onScrollToPlaces={handleScrollToPlaces}
              onClearItem={handleClearItem}
            />
          </div>

          <LlmRecipeCard
            recipeData={recipeData}
            loading={loadingRecipe}
            activeStyle={recipeStyle}
            onSelectStyle={handleSelectRecipeStyle}
            onRegenerate={handleRegenerateRecipe}
            activeCategory={activeCategory}
          />

          <div ref={placesSectionRef}>
            <RestaurantList
              restaurants={restaurants}
              selectedItem={selectedItem}
              focusedRestaurantId={focusedRestaurantId}
              onFocusRestaurant={handleFocusRestaurant}
              onOpenReserve={handleOpenReserve}
              onClearItem={handleClearItem}
              loading={loadingRestaurants}
              activeCategory={activeCategory}
            />
          </div>
        </aside>

        {/* Right Responsive Leaflet Map */}
        <section className="relative h-[520px] flex-1 lg:h-auto lg:min-h-0">
          <MarketMap
            markets={markets}
            market={activeMarket}
            seasonalData={seasonalData}
            restaurants={restaurants}
            selectedItem={selectedItem}
            focusedRestaurantId={focusedRestaurantId}
            onSelectMarket={handleSelectMarket}
            onSelectRestaurant={handleFocusRestaurant}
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
        </>
      )}
    </div>
  );
}
