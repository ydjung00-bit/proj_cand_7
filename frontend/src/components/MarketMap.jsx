import { useEffect, useMemo, useRef, useState } from "react";
import { Circle, MapContainer, Marker, Popup, TileLayer, useMap } from "react-leaflet";
import { Compass, Flame, Globe, Layers, Navigation } from "lucide-react";

import L from "../leafletSetup";
import "leaflet.markercluster";
import "leaflet.markercluster/dist/MarkerCluster.css";
import "leaflet.markercluster/dist/MarkerCluster.Default.css";
import { getCategoryTheme } from "../theme";

const MAP_LAYERS = {
  osm: {
    id: "osm",
    label: "표준 지도",
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 19,
  },
  hot: {
    id: "hot",
    label: "클린 지도",
    url: "https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png",
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, Tiles style by Humanitarian OSM Team',
    maxZoom: 19,
  },
  satellite: {
    id: "satellite",
    label: "위성 지도",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution: "Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics",
    maxZoom: 18,
  },
};

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function createMarketIcon(market, theme) {
  const label = escapeHtml(market?.short_name || market?.market_name || "도매시장");
  return L.divIcon({
    className: "seatable-market-pin",
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);">
        <div class="market-anchor-pulse" style="width:40px;height:40px;border-radius:9999px;background:${theme.hex.markerBg};border:3px solid #ffffff;display:flex;align-items:center;justify-content:center;color:#ffffff;font-size:19px;box-shadow:0 8px 20px rgba(15,23,42,0.45);">
          ${theme.marketEmoji}
        </div>
        <div style="margin-top:5px;background:#0f172a;color:${theme.hex.light};font-size:11px;font-weight:800;padding:3px 9px;border-radius:9999px;border:1.5px solid ${theme.hex.border};white-space:nowrap;box-shadow:0 8px 18px rgba(15,23,42,0.45);">
          ${theme.emoji} ${label}
        </div>
      </div>
    `,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

function createOtherMarketIcon(m, theme) {
  const shortTitle = escapeHtml(m.short_name.replace(/\(.*\)/, ""));
  const peakName = m.top_peak_item || m.top_peak_species;
  const peakText = peakName
    ? ` · 🔥${escapeHtml(peakName)} ${Math.round(m.top_surge_ratio || 100)}%`
    : "";
  return L.divIcon({
    className: "seatable-other-market-pin",
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);cursor:pointer;">
        <div style="background:rgba(15,23,42,0.92);color:#e2e8f0;font-size:10px;font-weight:700;padding:4px 9px;border-radius:9999px;border:1.5px solid ${theme.hex.ring};white-space:nowrap;box-shadow:0 6px 14px rgba(15,23,42,0.35);">
          ${theme.marketEmoji} ${shortTitle}<span style="color:${theme.hex.light};font-weight:800;">${peakText}</span>
        </div>
      </div>
    `,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

function createPlaceIcon(rest, isFocused, theme) {
  const isSeasonal = Boolean(rest.is_seasonal_match);
  const itemTag = escapeHtml(
    rest.matched_item || rest.matched_species || theme.placeNoun
  );
  const nameShort = escapeHtml(
    rest.name.length > 8 ? `${rest.name.slice(0, 8)}…` : rest.name
  );

  if (isSeasonal) {
    const bg = isFocused
      ? "linear-gradient(135deg,#f59e0b 0%,#d97706 100%)"
      : theme.hex.placeBg;
    const border = isFocused ? "#fef08a" : "#ffffff";
    const arrowColor = isFocused ? "#d97706" : theme.hex.placeArrow;

    return L.divIcon({
      className: "seatable-rest-pin",
      html: `
        <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
          <div style="background:${bg};color:#ffffff;font-size:11px;font-weight:800;padding:3px 9px;border-radius:9999px;border:2px solid ${border};white-space:nowrap;box-shadow:0 6px 14px rgba(15,23,42,0.32);display:flex;align-items:center;gap:4px;">
            <span>${theme.emoji}</span>
            <span>${itemTag}</span>
            <span style="opacity:0.88;font-weight:600;">· ${nameShort}</span>
          </div>
          <div style="width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-top:6px solid ${arrowColor};margin-top:-1px;"></div>
        </div>
      `,
      iconSize: [0, 0],
      iconAnchor: [0, 0],
    });
  }

  return L.divIcon({
    className: "seatable-rest-pin-normal",
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
        <div style="background:${
          isFocused ? "#0f172a" : "#475569"
        };color:#ffffff;font-size:10px;font-weight:700;padding:3px 7px;border-radius:9999px;border:1.5px solid #ffffff;white-space:nowrap;box-shadow:0 4px 10px rgba(15,23,42,0.25);display:flex;align-items:center;gap:3px;">
          <span>${theme.emoji}</span>
          <span>${nameShort}</span>
        </div>
        <div style="width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-top:6px solid ${
          isFocused ? "#0f172a" : "#475569"
        };margin-top:-1px;"></div>
      </div>
    `,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

function buildPopupHtml(rest, theme) {
  const isSeasonal = Boolean(rest.is_seasonal_match);
  const matchedItem = rest.matched_item || rest.matched_species;
  const priceLine = rest.today_price_per_kg
    ? `<div style="margin-top:8px;padding:7px 10px;border-radius:10px;background:${theme.popupPriceBg};border:1px solid ${theme.popupPriceBorder};font-size:11px;color:${theme.popupPriceText};">
         <strong>${escapeHtml(matchedItem)}</strong> 당일 경매 시세:
         <strong>${Math.round(rest.today_price_per_kg).toLocaleString()}원/kg</strong>
         ${
           rest.surge_ratio
             ? `<span style="color:${theme.popupPriceAccent};font-weight:700;"> (평월 대비 ${Math.round(
                 rest.surge_ratio
               )}%)</span>`
             : ""
         }
       </div>`
    : "";

  const kakaoUrl = `https://map.kakao.com/link/to/${encodeURIComponent(
    rest.name
  )},${rest.lat},${rest.lon}`;

  return `
    <div style="font-family:Pretendard,'Noto Sans KR',sans-serif;overflow:hidden;">
      <div style="background:${
        isSeasonal ? theme.popupHeaderGradient : "#1e293b"
      };padding:11px 14px;color:#ffffff;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
          <span style="font-size:10px;font-weight:700;padding:2px 8px;border-radius:9999px;background:${
            theme.popupBadgeBg
          };color:${theme.popupBadgeText};">
            ${escapeHtml(rest.match_rank_label)}
          </span>
          <span style="font-size:12px;font-weight:800;color:#fbbf24;">★ ${rest.rating.toFixed(
            1
          )}</span>
        </div>
        <div style="margin-top:6px;font-size:15px;font-weight:800;line-height:1.25;">
          ${escapeHtml(rest.name)}
        </div>
        <div style="margin-top:2px;font-size:11px;color:#e2e8f0;">
          ${escapeHtml(rest.category)} · ${
            rest.distance_m > 2000
              ? `차량 약 ${Math.max(4, Math.round(rest.distance_m / 450))}분 (${(
                  rest.distance_m / 1000
                ).toFixed(1)}km)`
              : `도보 ${rest.walk_minutes}분 (${rest.distance_m}m)`
          }
        </div>
      </div>

      <div style="padding:12px 14px;background:#ffffff;">
        <div style="font-size:12px;color:#0f172a;font-weight:700;">
          ${theme.emoji} 대표메뉴: ${escapeHtml(rest.signature_menu)}
        </div>
        <div style="margin-top:4px;font-size:11px;color:#64748b;">
          📍 ${escapeHtml(rest.address)}
        </div>
        ${priceLine}
        <div style="margin-top:10px;display:flex;gap:6px;">
          <a href="${kakaoUrl}" target="_blank" rel="noreferrer"
             style="flex:1;text-align:center;text-decoration:none;padding:7px 8px;border-radius:10px;border:1px solid ${theme.popupDirBorder};background:${theme.popupDirBg};color:${theme.popupDirText};font-size:11px;font-weight:700;">
            길찾기 ↗
          </a>
          <button type="button" data-reserve-id="${rest.id}"
             style="flex:1;padding:7px 8px;border-radius:10px;border:none;background:${theme.popupBtnBg};color:${theme.popupBtnText};font-size:11px;font-weight:700;cursor:pointer;">
            간편 예약
          </button>
        </div>
      </div>
    </div>
  `;
}

function MapFlyController({ market, recenterTick, nationwideTick }) {
  const map = useMap();

  useEffect(() => {
    if (!market) return;
    map.flyTo([market.lat, market.lon], 13, {
      animate: true,
      duration: 0.85,
    });
  }, [map, market?.market_id, recenterTick]);

  useEffect(() => {
    if (nationwideTick === 0) return;
    map.flyTo([35.85, 127.85], 7, {
      animate: true,
      duration: 0.9,
    });
  }, [map, nationwideTick]);

  return null;
}

function ClusteredRestaurantMarkers({
  restaurants,
  focusedRestaurantId,
  focusTick = 0,
  onSelectRestaurant,
  onOpenReserve,
  theme,
}) {
  const map = useMap();
  const clusterRef = useRef(null);
  const markersByIdRef = useRef(new Map());
  const restaurantsRef = useRef(restaurants);
  const onSelectRestaurantRef = useRef(onSelectRestaurant);
  const onOpenReserveRef = useRef(onOpenReserve);

  restaurantsRef.current = restaurants;
  onSelectRestaurantRef.current = onSelectRestaurant;
  onOpenReserveRef.current = onOpenReserve;

  useEffect(() => {
    const useCluster = typeof L.markerClusterGroup === "function";
    const clusterClass = theme.hex.clusterClass;
    const layerGroup = useCluster
      ? L.markerClusterGroup({
          maxClusterRadius: 55,
          spiderfyOnMaxZoom: true,
          showCoverageOnHover: false,
          zoomToBoundsOnClick: true,
          iconCreateFunction: (cluster) => {
            const children = cluster.getAllChildMarkers();
            const count = cluster.getChildCount();
            const hasSeasonal = children.some(
              (m) => m.options && m.options.isSeasonal
            );
            return L.divIcon({
              className: "seatable-cluster-icon",
              html: `<div class="seatable-cluster-badge ${
                hasSeasonal ? clusterClass : "normal"
              }">${count}</div>`,
              iconSize: [40, 40],
            });
          },
        })
      : L.layerGroup();

    clusterRef.current = layerGroup;
    map.addLayer(layerGroup);

    const handlePopupOpen = (e) => {
      const popupEl = e.popup.getElement();
      if (!popupEl) return;
      const btn = popupEl.querySelector("[data-reserve-id]");
      if (btn) {
        btn.onclick = () => {
          const restId = Number(btn.getAttribute("data-reserve-id"));
          const found = restaurantsRef.current.find((r) => r.id === restId);
          if (found && onOpenReserveRef.current) {
            onOpenReserveRef.current(found);
          }
        };
      }
    };

    map.on("popupopen", handlePopupOpen);

    return () => {
      map.off("popupopen", handlePopupOpen);
      map.removeLayer(layerGroup);
      clusterRef.current = null;
      markersByIdRef.current.clear();
    };
  }, [map, theme.key, theme.hex.clusterClass]);

  useEffect(() => {
    const group = clusterRef.current;
    if (!group) return;

    group.clearLayers();
    markersByIdRef.current.clear();

    restaurants.forEach((rest) => {
      const isFocused = rest.id === focusedRestaurantId;
      const marker = L.marker([rest.lat, rest.lon], {
        icon: createPlaceIcon(rest, isFocused, theme),
        isSeasonal: Boolean(rest.is_seasonal_match),
        zIndexOffset: rest.is_seasonal_match ? 500 : 100,
      });

      marker.bindPopup(buildPopupHtml(rest, theme), {
        className: "seatable-popup",
        maxWidth: 280,
        offset: [0, -28],
      });

      marker.on("click", () => {
        if (onSelectRestaurantRef.current) {
          onSelectRestaurantRef.current(rest);
        }
      });

      group.addLayer(marker);
      markersByIdRef.current.set(rest.id, marker);
    });
  }, [restaurants, focusedRestaurantId, theme]);

  useEffect(() => {
    if (!focusedRestaurantId) return;
    const marker = markersByIdRef.current.get(focusedRestaurantId);
    const group = clusterRef.current;
    if (!marker || !group) return;

    const focusAndOpen = () => {
      const targetZoom = Math.max(map.getZoom(), 16);
      map.setView(marker.getLatLng(), targetZoom, { animate: true });
      marker.openPopup();
    };

    if (typeof group.zoomToShowLayer === "function") {
      group.zoomToShowLayer(marker, focusAndOpen);
    } else {
      focusAndOpen();
    }
  }, [focusedRestaurantId, focusTick, map]);

  return null;
}

export default function MarketMap({
  markets,
  market,
  seasonalData,
  restaurants,
  selectedItem,
  focusedRestaurantId,
  focusTick = 0,
  onSelectMarket,
  onSelectRestaurant,
  onOpenReserve,
  recenterTick,
  onRecenter,
  activeCategory,
}) {
  const [layerKey, setLayerKey] = useState("osm");
  const [nationwideTick, setNationwideTick] = useState(0);
  const theme = getCategoryTheme(activeCategory);
  const activeLayer = MAP_LAYERS[layerKey] || MAP_LAYERS.osm;

  const marketIcon = useMemo(() => createMarketIcon(market, theme), [market, theme]);
  const otherMarkets = useMemo(
    () => (markets || []).filter((m) => m.market_id !== market?.market_id),
    [markets, market?.market_id]
  );

  if (!market) {
    return (
      <div className="flex h-full items-center justify-center bg-slate-100 text-sm text-slate-500">
        지도를 불러오는 중입니다...
      </div>
    );
  }

  const peakItemName = market.top_peak_item || market.top_peak_species;

  return (
    <div className="relative h-full w-full overflow-hidden bg-slate-200">
      <MapContainer
        center={[market.lat, market.lon]}
        zoom={13}
        className="h-full w-full"
        zoomControl={true}
      >
        <TileLayer
          key={activeLayer.id}
          attribution={activeLayer.attribution}
          url={activeLayer.url}
          maxZoom={activeLayer.maxZoom}
        />

        <MapFlyController
          market={market}
          recenterTick={recenterTick}
          nationwideTick={nationwideTick}
        />

        {/* 10km Smart Recommendation Radius */}
        <Circle
          center={[market.lat, market.lon]}
          radius={10000}
          pathOptions={{
            color: theme.hex.primary,
            weight: 1.8,
            dashArray: "6 6",
            fillColor: theme.hex.fill,
            fillOpacity: 0.06,
          }}
        />

        {/* Other National Markets in active category (clickable to switch) */}
        {otherMarkets.map((m) => (
          <Marker
            key={`other-market-${theme.key}-${m.market_id}`}
            position={[m.lat, m.lon]}
            icon={createOtherMarketIcon(m, theme)}
            zIndexOffset={700}
            eventHandlers={{
              click: () => {
                if (onSelectMarket) onSelectMarket(m.market_id);
              },
            }}
          />
        ))}

        {/* Selected Wholesale Market Marker */}
        <Marker position={[market.lat, market.lon]} icon={marketIcon} zIndexOffset={1000}>
          <Popup className="seatable-popup">
            <div className="bg-slate-900 px-3.5 py-3 text-white">
              <p className={`text-[10px] font-bold uppercase tracking-wider ${theme.tw.briefingTag}`}>
                {theme.marketEmoji} 기준 {theme.label} 도매시장
              </p>
              <h4 className="mt-0.5 text-sm font-extrabold">{market.market_name}</h4>
              <p className="mt-0.5 text-[11px] text-slate-300">{market.address}</p>
            </div>
            <div className="bg-white px-3.5 py-3 text-xs text-slate-700">
              {seasonalData ? (
                <>
                  <p>
                    오늘 총 출하량:{" "}
                    <strong className="text-slate-900">
                      {Math.round(seasonalData.total_today_volume_kg).toLocaleString()} kg
                    </strong>
                  </p>
                  {peakItemName && (
                    <p className={`mt-1 font-semibold ${theme.tw.priceDown}`}>
                      🔥 최고 급등 {theme.itemNoun}: <strong>{peakItemName}</strong> (평월 대비{" "}
                      {Math.round(market.top_surge_ratio)}%)
                    </p>
                  )}
                </>
              ) : (
                <p>경매 데이터 로딩 중...</p>
              )}
            </div>
          </Popup>
        </Marker>

        {/* Clustered Nearby Place Markers */}
        <ClusteredRestaurantMarkers
          restaurants={restaurants}
          focusedRestaurantId={focusedRestaurantId}
          focusTick={focusTick}
          onSelectRestaurant={onSelectRestaurant}
          onOpenReserve={onOpenReserve}
          theme={theme}
        />
      </MapContainer>

      {/* Top-right Map Controls */}
      <div className="pointer-events-none absolute right-4 top-4 z-[400] flex flex-col items-end gap-2">
        <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-slate-200/90 bg-white/95 p-1 shadow-lg backdrop-blur">
          <Layers className={`ml-1.5 h-3.5 w-3.5 ${theme.tw.iconStrong}`} />
          {Object.values(MAP_LAYERS).map((layer) => {
            const active = layer.id === layerKey;
            return (
              <button
                key={layer.id}
                type="button"
                onClick={() => setLayerKey(layer.id)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                  active
                    ? theme.tw.pillActive
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                {layer.label}
              </button>
            );
          })}
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => setNationwideTick((t) => t + 1)}
            className={`inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/95 px-3 py-2 text-xs font-bold text-slate-800 shadow-lg backdrop-blur transition ${theme.tw.outlineHover}`}
          >
            <Globe className={`h-4 w-4 ${theme.tw.iconStrong}`} />
            전국 {markets?.length || 0}개 {theme.label} 시장 보기
          </button>

          <button
            type="button"
            onClick={onRecenter}
            className={`inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/95 px-3 py-2 text-xs font-bold text-slate-800 shadow-lg backdrop-blur transition ${theme.tw.outlineHover}`}
          >
            <Compass className={`h-4 w-4 ${theme.tw.iconStrong}`} />
            시장 중심으로 이동
          </button>
        </div>

        {selectedItem && (
          <div
            className={`pointer-events-auto inline-flex items-center gap-1.5 rounded-xl border bg-slate-900/95 px-3 py-1.5 text-xs font-bold shadow-lg backdrop-blur ${theme.tw.filterOverlayBorder}`}
          >
            <Flame className="h-3.5 w-3.5 text-amber-400" />
            <span>
              필터 중: {selectedItem} 취급 {theme.placeNoun}
            </span>
          </div>
        )}
      </div>

      {/* Bottom-left Legend Overlay */}
      <div className="pointer-events-none absolute bottom-5 left-4 z-[400] hidden rounded-2xl border border-slate-200/90 bg-white/95 px-3.5 py-2.5 text-[11px] shadow-lg backdrop-blur sm:block">
        <p className="mb-1.5 font-extrabold text-slate-800">
          {theme.emoji} 지도 범례 (반경 10km 큐레이션)
        </p>
        <div className="space-y-1 text-slate-600">
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] text-white ${theme.tw.legendSwatch}`}
            >
              {theme.marketEmoji}
            </span>
            <span className="font-semibold text-slate-800">{theme.marketLabel}</span>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center rounded-full px-1.5 py-0.5 text-[9px] font-bold text-white ${theme.tw.legendSwatch}`}
            >
              {theme.emoji} 품목
            </span>
            <span>{theme.seasonalLegendLabel}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-0.5 rounded-full bg-slate-600 px-1.5 py-0.5 text-[9px] font-bold text-white">
              {theme.emoji} 일반
            </span>
            <span>{theme.normalLegendLabel}</span>
          </div>
          <div className="flex items-center gap-2">
            <Navigation className={`h-3.5 w-3.5 ${theme.tw.iconStrong}`} />
            <span>{theme.radiusLegendLabel}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
