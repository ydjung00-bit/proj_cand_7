from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, timedelta
import logging
import math
from typing import Any, Optional

from django.db import transaction

from table_core.models import Market, SeaTemperatureRecord
from table_core.services.public_data_sync import _safe_get_json, get_data_go_kr_key

logger = logging.getLogger(__name__)

KHOA_WATER_TEMP_URL = (
    "https://apis.data.go.kr/1192136/surveyWaterTemp/GetSurveyWaterTempApiService"
)
TIDE_STATION_MAX_DISTANCE_KM = 30.0
MISSING_CONSECUTIVE_THRESHOLD = 3

# Active KHOA Tide Observation Stations providing surveyWaterTemp (15142506)
KHOA_TIDE_STATIONS: list[dict[str, Any]] = [
    {"code": "DT_0001", "name": "인천", "lat": 37.45194, "lon": 126.59222},
    {"code": "DT_0002", "name": "평택", "lat": 36.96694, "lon": 126.82277},
    {"code": "DT_0004", "name": "제주", "lat": 33.52750, "lon": 126.54305},
    {"code": "DT_0005", "name": "부산", "lat": 35.09638, "lon": 129.03527},
    {"code": "DT_0006", "name": "묵호", "lat": 37.55027, "lon": 129.11638},
    {"code": "DT_0007", "name": "목포", "lat": 34.77972, "lon": 126.37555},
    {"code": "DT_0008", "name": "안산", "lat": 37.19222, "lon": 126.64722},
    {"code": "DT_0010", "name": "서귀포", "lat": 33.24000, "lon": 126.56166},
    {"code": "DT_0011", "name": "후포", "lat": 36.67750, "lon": 129.45305},
    {"code": "DT_0012", "name": "속초", "lat": 38.20722, "lon": 128.59416},
    {"code": "DT_0013", "name": "울릉도", "lat": 37.49138, "lon": 130.91361},
    {"code": "DT_0014", "name": "통영", "lat": 34.82777, "lon": 128.43472},
    {"code": "DT_0016", "name": "여수", "lat": 34.74722, "lon": 127.76555},
    {"code": "DT_0017", "name": "대산", "lat": 37.00750, "lon": 126.35277},
    {"code": "DT_0018", "name": "군산", "lat": 35.97555, "lon": 126.56305},
    {"code": "DT_0020", "name": "울산", "lat": 35.50194, "lon": 129.38722},
    {"code": "DT_0021", "name": "추자도", "lat": 33.96194, "lon": 126.30027},
    {"code": "DT_0022", "name": "성산포", "lat": 33.47472, "lon": 126.92777},
    {"code": "DT_0023", "name": "모슬포", "lat": 33.21444, "lon": 126.25111},
    {"code": "DT_0025", "name": "보령", "lat": 36.40638, "lon": 126.48611},
    {"code": "DT_0026", "name": "고흥발포", "lat": 34.48111, "lon": 127.34277},
    {"code": "DT_0027", "name": "완도", "lat": 34.31555, "lon": 126.75972},
    {"code": "DT_0028", "name": "진도", "lat": 34.37777, "lon": 126.30861},
    {"code": "DT_0029", "name": "거제도", "lat": 34.80138, "lon": 128.69916},
    {"code": "DT_0031", "name": "거문도", "lat": 34.02833, "lon": 127.30888},
    {"code": "DT_0035", "name": "흑산도", "lat": 34.68416, "lon": 125.43555},
    {"code": "DT_0037", "name": "어청도", "lat": 36.11722, "lon": 125.98472},
]


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Compute great-circle distance in kilometers between two WGS84 coordinates."""
    r = 6371.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2.0) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2.0) ** 2
    return 2.0 * r * math.asin(min(1.0, math.sqrt(a)))


def map_markets_to_tide_stations(
    max_distance_km: float = TIDE_STATION_MAX_DISTANCE_KM,
) -> dict[str, Any]:
    """Map each Market to its nearest KHOA tide station if within max_distance_km."""
    mapped: list[dict[str, Any]] = []
    unmapped: list[dict[str, Any]] = []

    markets = list(Market.objects.all().order_by("id"))
    for market in markets:
        best_station = None
        best_dist = float("inf")
        for st in KHOA_TIDE_STATIONS:
            dist = haversine_km(market.lat, market.lon, st["lat"], st["lon"])
            if dist < best_dist:
                best_dist = dist
                best_station = st

        rounded_dist = round(best_dist, 2)
        if best_station is not None and best_dist <= max_distance_km:
            market.tide_station_code = best_station["code"]
            market.tide_station_name = best_station["name"]
            market.tide_station_distance_km = rounded_dist
            mapped.append(
                {
                    "market_id": market.id,
                    "market_name": market.name,
                    "station_code": best_station["code"],
                    "station_name": best_station["name"],
                    "distance_km": rounded_dist,
                }
            )
        else:
            market.tide_station_code = ""
            market.tide_station_name = ""
            market.tide_station_distance_km = rounded_dist
            unmapped.append(
                {
                    "market_id": market.id,
                    "market_name": market.name,
                    "nearest_station_name": best_station["name"] if best_station else "",
                    "distance_km": rounded_dist,
                }
            )
        market.save(
            update_fields=[
                "tide_station_code",
                "tide_station_name",
                "tide_station_distance_km",
            ]
        )

    return {
        "mapped_count": len(mapped),
        "unmapped_count": len(unmapped),
        "mapped": mapped,
        "unmapped": unmapped,
    }


def fetch_khoa_daily_avg_temp(
    station_code: str, obs_date: date
) -> tuple[Optional[float], int]:
    """Fetch 1-minute water temp observations (max 300 rows/page) and return daily mean."""
    key = get_data_go_kr_key()
    raw_items = None
    for page_no in (3, 1):
        payload = _safe_get_json(
            KHOA_WATER_TEMP_URL,
            {
                "serviceKey": key,
                "type": "json",
                "obsCode": station_code,
                "reqDate": obs_date.strftime("%Y%m%d"),
                "pageNo": page_no,
                "numOfRows": 300,
            },
            timeout=20,
            retries=2,
        )
        header = payload.get("header") or {}
        if str(header.get("resultCode", "")) != "00":
            continue
        items = ((payload.get("body") or {}).get("items") or {}).get("item")
        if items:
            raw_items = items
            break

    if not raw_items:
        return None, 0
    if isinstance(raw_items, dict):
        raw_items = [raw_items]

    temps: list[float] = []
    for it in raw_items:
        raw_val = it.get("wtem")
        if raw_val in (None, "", "-"):
            continue
        try:
            val = float(raw_val)
        except (TypeError, ValueError):
            continue
        if -2.0 <= val <= 40.0:
            temps.append(val)

    if not temps:
        return None, 0
    # Treat constant 0.0 across the entire day as a disabled/missing sensor
    if all(v == 0.0 for v in temps):
        return None, 0

    return round(sum(temps) / len(temps), 2), len(temps)


def fill_missing_sea_temp_series(
    observed_by_date: dict[date, tuple[Optional[float], int]],
    start_date: date,
    end_date: date,
    fallback_temp: Optional[float] = None,
) -> list[dict[str, Any]]:
    """Forward-fill missing days and flag >= MISSING_CONSECUTIVE_THRESHOLD consecutive misses."""
    rows: list[dict[str, Any]] = []
    last_valid = fallback_temp
    consecutive_missing = 0

    cur = start_date
    while cur <= end_date:
        obs_temp, cnt = observed_by_date.get(cur, (None, 0))
        if obs_temp is not None and cnt > 0:
            consecutive_missing = 0
            last_valid = obs_temp
            rows.append(
                {
                    "obs_date": cur,
                    "avg_temp_c": round(obs_temp, 2),
                    "is_missing": False,
                    "consecutive_missing_days": 0,
                    "sample_count": cnt,
                }
            )
        else:
            consecutive_missing += 1
            if last_valid is not None:
                rows.append(
                    {
                        "obs_date": cur,
                        "avg_temp_c": round(last_valid, 2),
                        "is_missing": consecutive_missing >= MISSING_CONSECUTIVE_THRESHOLD,
                        "consecutive_missing_days": consecutive_missing,
                        "sample_count": 0,
                    }
                )
        cur += timedelta(days=1)

    return rows


def _sync_station_window(
    station_code: str,
    station_name: str,
    start_date: date,
    end_date: date,
) -> tuple[int, int]:
    """Fetch, forward-fill, and persist daily sea temperatures for one station window."""
    dates = [
        start_date + timedelta(days=i)
        for i in range((end_date - start_date).days + 1)
    ]
    observed: dict[date, tuple[Optional[float], int]] = {}
    with ThreadPoolExecutor(max_workers=6) as pool:
        fut_map = {
            pool.submit(fetch_khoa_daily_avg_temp, station_code, d): d for d in dates
        }
        for fut in as_completed(fut_map):
            d = fut_map[fut]
            try:
                observed[d] = fut.result()
            except Exception as exc:
                logger.warning("KHOA fetch failed %s %s: %s", station_code, d, exc)
                observed[d] = (None, 0)

    prev_rec = (
        SeaTemperatureRecord.objects.filter(
            station_code=station_code, obs_date__lt=start_date
        )
        .order_by("-obs_date")
        .first()
    )
    fallback = prev_rec.avg_temp_c if prev_rec else None
    filled_rows = fill_missing_sea_temp_series(
        observed, start_date, end_date, fallback_temp=fallback
    )

    missing_flagged = 0
    with transaction.atomic():
        for row in filled_rows:
            if row["is_missing"]:
                missing_flagged += 1
            SeaTemperatureRecord.objects.update_or_create(
                station_code=station_code,
                obs_date=row["obs_date"],
                defaults={
                    "station_name": station_name,
                    "avg_temp_c": row["avg_temp_c"],
                    "is_missing": row["is_missing"],
                    "consecutive_missing_days": row["consecutive_missing_days"],
                    "sample_count": row["sample_count"],
                },
            )
    return len(filled_rows), missing_flagged


def sync_sea_temperatures(
    days: int = 35,
    include_prev_year: bool = True,
    anchor_date: Optional[date] = None,
) -> dict[str, Any]:
    """Map markets to KHOA tide stations and ingest daily sea temperature records."""
    mapping = map_markets_to_tide_stations()
    anchor = anchor_date or date.today()
    start_date = anchor - timedelta(days=max(1, days) - 1)

    station_names: dict[str, str] = {}
    for m in mapping["mapped"]:
        station_names[m["station_code"]] = m["station_name"]

    upserted = 0
    missing_flagged = 0
    prev_year_upserted = 0

    for code, name in sorted(station_names.items()):
        cnt, miss = _sync_station_window(code, name, start_date, anchor)
        upserted += cnt
        missing_flagged += miss

        if include_prev_year:
            prev_anchor = anchor - timedelta(days=365)
            prev_start = prev_anchor - timedelta(days=max(1, days) - 1)
            pcnt, _ = _sync_station_window(code, name, prev_start, prev_anchor)
            prev_year_upserted += pcnt

    return {
        "stations_mapped": len(station_names),
        "markets_mapped": mapping["mapped_count"],
        "markets_unmapped": mapping["unmapped_count"],
        "unmapped_markets": mapping["unmapped"],
        "mapped_markets": mapping["mapped"],
        "days": days,
        "records_upserted": upserted,
        "prev_year_upserted": prev_year_upserted,
        "missing_flagged_days": missing_flagged,
    }
