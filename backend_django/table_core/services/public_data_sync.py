from __future__ import annotations

from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, datetime, timedelta
import logging
import math
import os
import re
from statistics import median
import time
from typing import Any, Optional

import requests
from django.db import connection, transaction
from django.db.models import Count

from table_core.models import AuctionRecord, CategoryType, Market, MarketType

logger = logging.getLogger(__name__)

OUTLIER_LOW_RATIO = 0.2
OUTLIER_HIGH_RATIO = 5.0
MIN_OUTLIER_SAMPLE_COUNT = 5

MOF_MARKET_URL = "https://apis.data.go.kr/1192000/select0020List/getselect0020List"
MOF_SALE_URL = "https://apis.data.go.kr/1192000/select0040List/getselect0040List"
AT_WHOLESALE_MARKETS_URL = "https://apis.data.go.kr/B552845/katCode/wholesaleMarkets"
AT_TRADES_URL = "https://apis.data.go.kr/B552845/katSale/trades"

REGION_CENTERS: dict[str, tuple[float, float]] = {
    "서울": (37.5665, 126.9780),
    "인천": (37.4563, 126.7052),
    "경기": (37.4138, 127.5183),
    "부산": (35.1796, 129.0756),
    "대구": (35.8714, 128.6014),
    "대전": (36.3504, 127.3845),
    "광주": (35.1595, 126.8526),
    "울산": (35.5384, 129.3114),
    "강원": (37.8228, 128.1555),
    "충남": (36.5184, 126.8000),
    "충북": (36.6357, 127.4912),
    "전남": (34.8161, 126.4629),
    "전북": (35.7175, 127.1530),
    "경남": (35.2383, 128.6922),
    "경북": (36.5760, 128.5056),
    "제주": (33.4996, 126.5312),
}

# Existing seeded seafood market keywords -> Market.id
SEEDED_SUHYUP_HINTS: dict[int, tuple[str, ...]] = {
    1: ("부산시수협", "자갈치", "공동어시장"),
    3: ("통영수협", "통영", "굴수하식"),
    4: ("여수수협", "여수"),
    6: ("인천수협", "경인", "연안부두"),
    7: ("포항수협", "죽도", "구룡포"),
    8: ("속초시수협", "속초"),
    9: ("강릉시수협", "주문진"),
    10: ("군산시수협", "비응항", "군산"),
    11: ("목포수협", "목포"),
    12: ("완도금일수협", "완도"),
    13: ("제주시수협", "한림수협", "제주"),
    14: ("보령수협", "대천서부수협", "대천"),
    15: ("기장수협", "대변"),
    29: ("울산수협", "방어진"),
}

# Existing seeded agricultural/all market keywords -> aT whsl_mrkt_cd
SEEDED_AT_CODES: dict[int, str] = {
    5: "110001",   # 서울가락
    16: "210001",  # 부산엄궁
    17: "210009",  # 부산반여
    18: "220001",  # 대구북부
    19: "110008",  # 서울강서
    20: "311201",  # 구리
    21: "250001",  # 대전오정
    22: "240001",  # 광주각화
    23: "330101",  # 청주
    24: "380201",  # 울산
    25: "310101",  # 수원
    26: "370401",  # 안동
    27: "350101",  # 전주
    28: "320101",  # 춘천
}

FRUIT_KEYWORDS = (
    "과실", "수실", "사과", "배", "감귤", "귤", "포도", "샤인머스캣",
    "딸기", "복숭아", "수박", "참외", "멜론", "단감", "자두", "블루베리", "키위", "밤",
)
SEAFOOD_KEYWORDS = ("수산", "어류", "패류", "갑각", "연체", "해조", "건어")


def get_data_go_kr_key() -> str:
    key = os.environ.get("DATA_GO_KR_API_KEY", "").strip()
    if not key:
        raise RuntimeError(
            "DATA_GO_KR_API_KEY 환경변수가 설정되어 있지 않습니다. "
            "backend_django/.env 또는 시스템 환경변수를 확인하세요."
        )
    return key


def _extract_region(addr: str) -> str:
    text = (addr or "").strip()
    for prefix, region in (
        ("서울", "서울"),
        ("인천", "인천"),
        ("경기", "경기"),
        ("부산", "부산"),
        ("대구", "대구"),
        ("대전", "대전"),
        ("광주", "광주"),
        ("울산", "울산"),
        ("강원", "강원"),
        ("충청남", "충남"),
        ("충남", "충남"),
        ("충청북", "충북"),
        ("충북", "충북"),
        ("전라남", "전남"),
        ("전남", "전남"),
        ("전라북", "전북"),
        ("전북", "전북"),
        ("경상남", "경남"),
        ("경남", "경남"),
        ("경상북", "경북"),
        ("경북", "경북"),
        ("제주", "제주"),
    ):
        if text.startswith(prefix):
            return region
    return "기타"


class ApiRateLimitError(RuntimeError):
    """Raised when public data API daily traffic quota is exceeded (HTTP 429 / code 22)."""


def _safe_get_json(url: str, query: dict[str, Any], timeout: int = 25, retries: int = 3) -> dict[str, Any]:
    """Perform GET with retries and raise sanitized errors (never leaking serviceKey in logs)."""
    last_err = ""
    for attempt in range(retries):
        try:
            resp = requests.get(url, params=query, timeout=timeout)
            if resp.status_code == 429 or "LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS_ERROR" in resp.text:
                raise ApiRateLimitError(f"일일 서비스 요청제한 횟수 초과 ({url})")
            resp.raise_for_status()
            data = resp.json()
            cmm = (data.get("OpenAPI_ServiceResponse") or {}).get("cmmMsgHeader") or {}
            if str(cmm.get("returnReasonCode", "")) == "22":
                raise ApiRateLimitError(f"일일 서비스 요청제한 횟수 초과 ({url})")
            return data
        except ApiRateLimitError:
            raise
        except (requests.RequestException, ValueError) as exc:
            last_err = re.sub(r"serviceKey=[^&\s]+", "serviceKey=***", str(exc))
            if attempt + 1 < retries:
                time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"공공데이터 API 호출 실패 ({url}): {last_err}")


def _mof_get(url: str, params: dict[str, Any], timeout: int = 25) -> dict[str, Any]:
    key = get_data_go_kr_key()
    query = {"serviceKey": key, "type": "json", **params}
    data = _safe_get_json(url, query, timeout=timeout)
    if "responseJson" not in data:
        raise RuntimeError(f"해수부 API 예외 응답: {str(data)[:250]}")
    return data["responseJson"]


def fetch_mof_markets(num_of_rows: int = 100) -> list[dict[str, Any]]:
    """Fetch nationwide Suhyup consignment market directory from MOF select0020List."""
    collected: list[dict[str, Any]] = []
    page_no = 1
    while True:
        payload = _mof_get(MOF_MARKET_URL, {"pageNo": page_no, "numOfRows": num_of_rows})
        header = payload.get("header") or {}
        code = header.get("resultCode")
        if code == "03":
            break
        if code != "00":
            raise RuntimeError(
                f"해수부 위판장 정보 API 오류: {code} - {header.get('resultMsg')}"
            )
        items = (payload.get("body") or {}).get("item") or []
        batch = items if isinstance(items, list) else [items]
        if not batch:
            break
        collected.extend(batch)
        total_count = int(header.get("totalCount") or 0)
        if page_no * num_of_rows >= total_count:
            break
        page_no += 1
    return collected


def _match_seeded_market(
    csmtmkt_code: str, mxtr_nm: str, csmtmkt_nm: str, addr: str, markets: list[Market]
) -> Optional[Market]:
    for m in markets:
        if m.external_code and m.external_code == csmtmkt_code:
            return m

    combined = f"{mxtr_nm} {csmtmkt_nm} {addr}".replace(" ", "")
    for m in markets:
        hints = SEEDED_SUHYUP_HINTS.get(m.id, ())
        if any(h in combined for h in hints):
            return m
    return None


@transaction.atomic
def sync_mof_markets(create_missing: bool = False) -> dict[str, int]:
    """Link MOF Suhyup consignment market codes to existing Market rows (and optionally create new ones)."""
    mof_items = fetch_mof_markets()
    existing_markets = list(
        Market.objects.filter(market_type__in=[MarketType.SEAFOOD, MarketType.ALL])
    )
    linked = 0
    created = 0

    for item in mof_items:
        code = str(item.get("csmtmktCode") or "").strip()
        mxtr_nm = str(item.get("mxtrNm") or "").strip()
        mkt_nm = str(item.get("csmtmktNm") or "").strip()
        addr = str(item.get("addr") or "").strip()
        if not code or not mkt_nm:
            continue

        matched = _match_seeded_market(code, mxtr_nm, mkt_nm, addr, existing_markets)
        if matched is not None:
            if not matched.external_code:
                matched.external_code = code
                matched.data_source = "MOF_SUHYUP"
                matched.save(update_fields=["external_code", "data_source"])
                linked += 1
            continue

        if not create_missing:
            continue

        region = _extract_region(addr)
        lat, lon = REGION_CENTERS.get(region, (35.1796, 129.0756))
        full_name = f"{mxtr_nm.replace('수산업협동조합', '수협')} {mkt_nm}".strip()
        if Market.objects.filter(name=full_name).exists():
            continue

        new_market = Market.objects.create(
            market_type=MarketType.SEAFOOD,
            name=full_name[:120],
            short_name=f"{mkt_nm}({region})"[:80],
            region=region,
            address=addr[:255] or f"{region} 수협 위판장",
            lat=lat,
            lon=lon,
            external_code=code,
            data_source="MOF_SUHYUP",
        )
        existing_markets.append(new_market)
        created += 1

    return {"fetched": len(mof_items), "linked": linked, "created": created}


SEAFOOD_ALIASES: dict[str, str] = {
    "참굴": "굴",
    "석화": "굴",
    "넙치": "광어",
    "조피볼락": "우럭",
    "살오징어": "오징어",
    "갑오징어": "오징어",
    "붉은대게": "홍게",
    "대방어": "방어",
}


def _normalize_seafood_name(raw_name: str) -> str:
    name = (raw_name or "").strip()
    name = re.sub(r"\s*\([^)]*\)\s*$", "", name).strip()
    if name.endswith("류") and len(name) > 1:
        name = name[:-1].strip()
    name = SEAFOOD_ALIASES.get(name, name)
    return name[:60]


def fetch_mof_sales_for_date(
    target_date: date,
    num_of_rows: int = 100,
    max_pages: int = 60,
) -> list[dict[str, Any]]:
    """Fetch consignment sales records from MOF select0040List for a single date (parallelized)."""
    base_dt = target_date.strftime("%Y%m%d")

    def _fetch_page(page_no: int) -> tuple[dict[str, Any], list[dict[str, Any]]]:
        payload = _mof_get(
            MOF_SALE_URL,
            {"pageNo": page_no, "numOfRows": num_of_rows, "baseDt": base_dt},
        )
        header = payload.get("header") or {}
        code = header.get("resultCode")
        if code == "03":
            return header, []
        if code != "00":
            raise RuntimeError(
                f"해수부 위탁판매 현황 API 오류 ({base_dt}): {code} - {header.get('resultMsg')}"
            )
        items = (payload.get("body") or {}).get("item") or []
        batch = items if isinstance(items, list) else [items]
        return header, batch

    header1, batch1 = _fetch_page(1)
    if not batch1:
        return []

    collected: list[dict[str, Any]] = list(batch1)
    total_count = int(header1.get("totalCount") or 0)
    last_page = min(max_pages, math.ceil(total_count / num_of_rows))
    if last_page <= 1:
        return collected

    with ThreadPoolExecutor(max_workers=8) as pool:
        futures = {pool.submit(_fetch_page, p): p for p in range(2, last_page + 1)}
        page_results: dict[int, list[dict[str, Any]]] = {}
        for fut in as_completed(futures):
            p = futures[fut]
            _, batch = fut.result()
            page_results[p] = batch
        for p in sorted(page_results.keys()):
            collected.extend(page_results[p])

    return collected


def _parse_positive_float(val: Any) -> float:
    if val is None:
        return 0.0
    try:
        cleaned = str(val).replace(",", "").strip()
        if not cleaned:
            return 0.0
        return float(cleaned)
    except (TypeError, ValueError):
        return 0.0


def unit_price(row: dict[str, Any]) -> Optional[float]:
    """Compute kg unit price strictly as total_amount / volume_kg; return None if either <= 0."""
    if "물량(킬로그램)" in row:
        raw_kg = row["물량(킬로그램)"]
    elif "csmtWt" in row:
        raw_kg = row.get("csmtWt")
    else:
        raw_kg = row.get("unit_tot_qty")

    if "총 판매액" in row:
        raw_total = row["총 판매액"]
    elif "csmtAmount" in row:
        raw_total = row.get("csmtAmount")
    else:
        raw_total = row.get("totprc")

    kg = _parse_positive_float(raw_kg)
    total = _parse_positive_float(raw_total)
    if kg <= 0 or total <= 0:
        return None
    return total / kg


def _row_item_key(row: dict[str, Any]) -> str:
    return str(
        row.get("수산물표준코드명")
        or row.get("mprcStdCodeNm")
        or row.get("gds_mclsf_nm")
        or row.get("gds_sclsf_nm")
        or ""
    ).strip()


def _load_db_prices_by_item() -> dict[str, list[float]]:
    """Load existing non-outlier AuctionRecord prices grouped by normalized item_name."""
    prices: dict[str, list[float]] = defaultdict(list)
    if connection.vendor == "postgresql":
        rare_items: list[str] = []
        with connection.cursor() as cur:
            cur.execute(
                """
                SELECT item_name,
                       COUNT(*),
                       PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY avg_price_per_kg)
                FROM table_core_auctionrecord
                WHERE is_outlier = FALSE AND avg_price_per_kg > 0 AND item_name <> ''
                GROUP BY item_name
                """
            )
            for item_name, cnt, med_val in cur.fetchall():
                if cnt >= MIN_OUTLIER_SAMPLE_COUNT and med_val is not None:
                    prices[item_name] = [float(med_val)] * MIN_OUTLIER_SAMPLE_COUNT
                else:
                    rare_items.append(item_name)
        if rare_items:
            for item_name, price in AuctionRecord.objects.filter(
                is_outlier=False, avg_price_per_kg__gt=0, item_name__in=rare_items
            ).values_list("item_name", "avg_price_per_kg"):
                prices[item_name].append(float(price))
        return prices

    for item_name, price in AuctionRecord.objects.filter(
        is_outlier=False, avg_price_per_kg__gt=0
    ).values_list("item_name", "avg_price_per_kg"):
        if item_name:
            prices[item_name].append(float(price))
    return prices


def filter_outliers(
    rows: list[dict[str, Any]],
    low: float = OUTLIER_LOW_RATIO,
    high: float = OUTLIER_HIGH_RATIO,
    min_samples: int = MIN_OUTLIER_SAMPLE_COUNT,
    db_prices: Optional[dict[str, list[float]]] = None,
    include_db: bool = True,
) -> list[dict[str, Any]]:
    """Filter per-item unit price outliers outside [median * low, median * high] using DB + batch history."""
    batch_prices: dict[str, list[float]] = defaultdict(list)
    for r in rows:
        p = unit_price(r)
        r["단가_원perkg"] = p
        raw_key = _row_item_key(r)
        norm_key = _normalize_seafood_name(raw_key) or raw_key
        if p is not None and p > 0 and norm_key:
            batch_prices[norm_key].append(p)

    base_db = (
        db_prices
        if db_prices is not None
        else (_load_db_prices_by_item() if include_db else {})
    )

    med: dict[str, float] = {}
    for norm_key, b_vals in batch_prices.items():
        combined = list(base_db.get(norm_key, ())) + b_vals
        if len(combined) >= min_samples:
            med[norm_key] = median(combined)

    kept: list[dict[str, Any]] = []
    outliers: list[tuple[dict[str, Any], float]] = []

    for r in rows:
        p = r.get("단가_원perkg")
        if p is None or p <= 0:
            continue
        raw_key = _row_item_key(r)
        norm_key = _normalize_seafood_name(raw_key) or raw_key
        m = med.get(norm_key)
        if m is not None and not (m * low <= p <= m * high):
            outliers.append((r, m))
            continue
        kept.append(r)

    if outliers:
        samples = []
        for r, m in outliers[:5]:
            dt = r.get("위판일자") or r.get("csmtDe") or r.get("trd_clcln_ymd") or "-"
            coop = r.get("조합명") or r.get("mxtrNm") or r.get("whsl_mrkt_nm") or "-"
            mkt = r.get("위판장명") or r.get("csmtmktNm") or "-"
            item_nm = _row_item_key(r) or "-"
            samples.append(
                f"{dt} · {coop} · {mkt} · {item_nm} · {round(r['단가_원perkg']):,}원/kg (중앙값 {round(m):,}원)"
            )
        logger.warning(
            "위판·정산 이상치 %d건 제외 (기준: 중앙값×%.2f~%.2f): %s",
            len(outliers),
            low,
            high,
            " | ".join(samples),
        )

    return kept


def flag_db_outliers(
    low: float = OUTLIER_LOW_RATIO,
    high: float = OUTLIER_HIGH_RATIO,
    min_samples: int = MIN_OUTLIER_SAMPLE_COUNT,
) -> dict[str, Any]:
    """Post-sync full-DB outlier check: converge until 0 remaining outliers (recoverable, not deleted)."""
    total_isolated_run = 0
    total_recovered_run = 0
    checked_count = 0
    isolated_examples: list[tuple[str, str, str, float, float]] = []

    for _ in range(3):
        to_isolate: list[int] = []
        to_recover: list[int] = []

        if connection.vendor == "postgresql":
            checked_count = AuctionRecord.objects.count()
            with connection.cursor() as cur:
                cur.execute(
                    """
                    WITH item_stats AS (
                        SELECT item_name,
                               PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY avg_price_per_kg) AS med
                        FROM table_core_auctionrecord
                        WHERE is_outlier = FALSE AND avg_price_per_kg > 0 AND item_name <> ''
                        GROUP BY item_name
                        HAVING COUNT(*) >= %s
                    )
                    SELECT ar.id, ar.item_name, ar.avg_price_per_kg, ar.is_outlier,
                           ar.auction_date, COALESCE(m.short_name, '-'), s.med
                    FROM table_core_auctionrecord ar
                    LEFT JOIN table_core_market m ON m.id = ar.market_id
                    LEFT JOIN item_stats s ON s.item_name = ar.item_name
                    WHERE ar.avg_price_per_kg <= 0
                       OR ar.is_outlier = TRUE
                       OR (s.med IS NOT NULL AND (ar.avg_price_per_kg < s.med * %s OR ar.avg_price_per_kg > s.med * %s))
                    """,
                    [min_samples, low, high],
                )
                for rec_id, item_name, avg_p, is_out, auc_dt, mkt_short, med_val in cur.fetchall():
                    p = float(avg_p or 0.0)
                    m = float(med_val) if med_val is not None else None
                    is_bad = p <= 0 or (m is not None and not (m * low <= p <= m * high))
                    if is_bad:
                        if not is_out:
                            to_isolate.append(rec_id)
                            if m is not None:
                                isolated_examples.append(
                                    (item_name, mkt_short or "-", str(auc_dt), p, m)
                                )
                    elif is_out:
                        to_recover.append(rec_id)
        else:
            records = list(
                AuctionRecord.objects.values(
                    "id",
                    "item_name",
                    "avg_price_per_kg",
                    "is_outlier",
                    "auction_date",
                    "market__short_name",
                )
            )
            checked_count = len(records)
            prices_by_item: dict[str, list[float]] = defaultdict(list)
            for rec in records:
                p = float(rec["avg_price_per_kg"] or 0.0)
                if p > 0 and rec["item_name"] and not rec["is_outlier"]:
                    prices_by_item[rec["item_name"]].append(p)

            med = {k: median(v) for k, v in prices_by_item.items() if len(v) >= min_samples}

            for rec in records:
                p = float(rec["avg_price_per_kg"] or 0.0)
                item_name = rec["item_name"]
                m = med.get(item_name)
                is_bad = p <= 0 or (m is not None and not (m * low <= p <= m * high))
                if is_bad:
                    if not rec["is_outlier"]:
                        to_isolate.append(rec["id"])
                        if m is not None:
                            isolated_examples.append(
                                (
                                    item_name,
                                    rec["market__short_name"] or "-",
                                    str(rec["auction_date"]),
                                    p,
                                    m,
                                )
                            )
                elif rec["is_outlier"]:
                    to_recover.append(rec["id"])

        if not to_isolate and not to_recover:
            break

        with transaction.atomic():
            if to_isolate:
                AuctionRecord.objects.filter(id__in=to_isolate).update(is_outlier=True)
            if to_recover:
                AuctionRecord.objects.filter(id__in=to_recover).update(is_outlier=False)

        total_isolated_run += len(to_isolate)
        total_recovered_run += len(to_recover)

    total_isolated = AuctionRecord.objects.filter(is_outlier=True).count()
    top_examples = [
        f"{item} · {mkt} · {dt} · {round(p):,}원/kg (중앙값 {round(m):,}원)"
        for item, mkt, dt, p, m in isolated_examples[:8]
    ]
    if total_isolated_run or total_recovered_run:
        logger.warning(
            "적재 후 후처리 이상치 점검: 전체 %d건 중 신규 격리 %d건 / 복구 %d건 (누적 격리 %d건) | 사례: %s",
            checked_count,
            total_isolated_run,
            total_recovered_run,
            total_isolated,
            " | ".join(top_examples[:5]),
        )

    return {
        "checked": checked_count,
        "newly_isolated": total_isolated_run,
        "recovered": total_recovered_run,
        "total_isolated": total_isolated,
        "top_examples": top_examples,
    }


def _bulk_upsert_auction_rows(
    rows_map: dict[tuple[int, str, str, date, str], tuple[float, float]],
) -> int:
    """Bulk-upsert aggregated AuctionRecord rows in 1 SELECT + bulk_create/bulk_update."""
    if not rows_map:
        return 0
    mkt_ids = {k[0] for k in rows_map}
    dates = {k[3] for k in rows_map}
    with transaction.atomic():
        existing_qs = AuctionRecord.objects.filter(
            market_id__in=mkt_ids, auction_date__in=dates
        )
        existing_by_key = {
            (r.market_id, r.category_type, r.item_name, r.auction_date, r.origin_region): r
            for r in existing_qs
        }
        to_create: list[AuctionRecord] = []
        to_update: list[AuctionRecord] = []
        for key, (vol_kg, avg_price) in rows_map.items():
            m_id, cat_type, item_name, auc_dt, origin = key
            existing = existing_by_key.get(key)
            if existing is not None:
                existing.volume_kg = vol_kg
                existing.avg_price_per_kg = avg_price
                existing.is_outlier = False
                to_update.append(existing)
            else:
                to_create.append(
                    AuctionRecord(
                        market_id=m_id,
                        category_type=cat_type,
                        item_name=item_name,
                        auction_date=auc_dt,
                        origin_region=origin,
                        volume_kg=vol_kg,
                        avg_price_per_kg=avg_price,
                        is_outlier=False,
                    )
                )
        if to_create:
            AuctionRecord.objects.bulk_create(to_create, batch_size=1000)
        if to_update:
            AuctionRecord.objects.bulk_update(
                to_update, ["volume_kg", "avg_price_per_kg", "is_outlier"], batch_size=1000
            )
    return len(rows_map)


def sync_mof_auctions(
    days: int = 3,
    base_date: Optional[date] = None,
    max_pages: int = 60,
    num_of_rows: int = 100,
    run_post_filter: bool = True,
    db_prices: Optional[dict[str, list[float]]] = None,
    priority_items: Optional[tuple[str, ...]] = None,
    priority_items_only: bool = False,
) -> dict[str, Any]:
    """Sync MOF Suhyup consignment sales into AuctionRecord for matched markets."""
    anchor = base_date or date.today()
    markets = list(
        Market.objects.filter(market_type__in=[MarketType.SEAFOOD, MarketType.ALL])
    )
    by_code = {m.external_code: m for m in markets if m.external_code}
    if db_prices is None:
        db_prices = _load_db_prices_by_item()

    raw_rows = 0
    outliers_excluded = 0
    matched_rows = 0
    upserted = 0

    for offset in range(days):
        target_dt = anchor - timedelta(days=offset)
        items = fetch_mof_sales_for_date(target_dt, num_of_rows=num_of_rows, max_pages=max_pages)
        raw_rows += len(items)
        clean_items = filter_outliers(items, db_prices=db_prices)
        outliers_excluded += len(items) - len(clean_items)

        grouped: dict[tuple[int, str, date, str], list[float]] = defaultdict(
            lambda: [0.0, 0.0]
        )
        for item in clean_items:
            code = str(item.get("csmtmktCode") or "").strip()
            mxtr_nm = str(item.get("mxtrNm") or "").strip()
            mkt_nm = str(item.get("csmtmktNm") or "").strip()

            market = by_code.get(code) or _match_seeded_market(
                code, mxtr_nm, mkt_nm, "", markets
            )
            if market is None:
                continue

            item_name = _normalize_seafood_name(str(item.get("mprcStdCodeNm") or ""))
            if not item_name:
                continue
            if priority_items_only and not is_cannery_priority_item(
                item_name, priority_items=priority_items
            ):
                continue

            wt_kg = _parse_positive_float(item.get("csmtWt"))
            amount = _parse_positive_float(item.get("csmtAmount"))
            if wt_kg <= 0 or amount <= 0:
                continue

            raw_dt = str(item.get("csmtDe") or "").strip()
            try:
                auc_dt = datetime.strptime(raw_dt, "%Y%m%d").date()
            except ValueError:
                auc_dt = target_dt

            origin = str(item.get("orgplceSeNm") or "").strip() or f"{market.region} 연안"
            key = (market.id, item_name, auc_dt, origin[:80])
            grouped[key][0] += wt_kg
            grouped[key][1] += amount
            matched_rows += 1

        if not grouped:
            continue

        rows_map: dict[tuple[int, str, str, date, str], tuple[float, float]] = {}
        sorted_grouped = sorted(
            grouped.items(),
            key=lambda kv: (
                cannery_item_sort_rank(kv[0][1], priority_items=priority_items),
                -kv[1][0],
            ),
        )
        for (market_id, item_name, auc_dt, origin), (total_wt, total_amt) in sorted_grouped:
            avg_price = round(total_amt / total_wt, 2)
            rows_map[(market_id, CategoryType.SEAFOOD, item_name, auc_dt, origin)] = (
                round(total_wt, 2),
                avg_price,
            )
            db_prices[item_name].append(avg_price)
        upserted += _bulk_upsert_auction_rows(rows_map)

    post_filter = flag_db_outliers() if run_post_filter else None if run_post_filter else None
    return {
        "days": days,
        "raw_rows": raw_rows,
        "outliers_excluded": outliers_excluded,
        "matched_rows": matched_rows,
        "upserted": upserted,
        "post_filter": post_filter,
    }


def _at_get(url: str, params: dict[str, Any], timeout: int = 25) -> dict[str, Any]:
    key = get_data_go_kr_key()
    query = {"serviceKey": key, "returnType": "json", **params}
    data = _safe_get_json(url, query, timeout=timeout)
    if "response" not in data:
        raise RuntimeError(f"aT API 예외 응답: {str(data)[:250]}")
    return data["response"]


def fetch_at_markets() -> list[dict[str, Any]]:
    """Fetch nationwide 33 public wholesale markets from aT katCode/wholesaleMarkets."""
    payload = _at_get(AT_WHOLESALE_MARKETS_URL, {"pageNo": 1, "numOfRows": 100})
    header = payload.get("header") or {}
    if str(header.get("resultCode")) != "0":
        raise RuntimeError(
            f"aT 도매시장 코드 API 오류: {header.get('resultCode')} - {header.get('resultMsg')}"
        )
    items = ((payload.get("body") or {}).get("items") or {}).get("item") or []
    return items if isinstance(items, list) else [items]


@transaction.atomic
def sync_at_markets() -> dict[str, int]:
    """Ensure existing AGRI/ALL markets are linked to official aT whsl_mrkt_cd codes."""
    at_items = fetch_at_markets()
    valid_codes = {str(it.get("whsl_mrkt_cd") or "").strip() for it in at_items}
    linked = 0
    for market_id, code in SEEDED_AT_CODES.items():
        if code not in valid_codes:
            continue
        market = Market.objects.filter(id=market_id).first()
        if market and not market.external_code:
            market.external_code = code
            market.data_source = "AT_WHOLESALE"
            market.save(update_fields=["external_code", "data_source"])
            linked += 1
    return {"fetched": len(at_items), "linked": linked}


def _classify_at_category(lclsf_nm: str, mclsf_nm: str) -> str:
    combined = f"{lclsf_nm} {mclsf_nm}"
    if any(k in combined for k in SEAFOOD_KEYWORDS):
        return CategoryType.SEAFOOD
    if any(k in combined for k in FRUIT_KEYWORDS):
        return CategoryType.FRUIT
    return CategoryType.VEGETABLE


def fetch_at_trades_for_market_date(
    whsl_mrkt_cd: str,
    target_date: date,
    num_of_rows: int = 100,
    max_pages: int = 3,
) -> list[dict[str, Any]]:
    """Fetch settled wholesale trade records from aT katSale/trades for one market & date."""
    ymd = target_date.strftime("%Y-%m-%d")
    collected: list[dict[str, Any]] = []
    for page_no in range(1, max_pages + 1):
        payload = _at_get(
            AT_TRADES_URL,
            {
                "pageNo": page_no,
                "numOfRows": num_of_rows,
                "cond[whsl_mrkt_cd::EQ]": whsl_mrkt_cd,
                "cond[trd_clcln_ymd::EQ]": ymd,
            },
        )
        header = payload.get("header") or {}
        if str(header.get("resultCode")) != "0":
            raise RuntimeError(
                f"aT 정산정보 API 오류 ({whsl_mrkt_cd}, {ymd}): {header.get('resultCode')} - {header.get('resultMsg')}"
            )
        body = payload.get("body") or {}
        items = (body.get("items") or {}).get("item") or []
        batch = items if isinstance(items, list) else [items]
        if not batch:
            break
        collected.extend(batch)
        total_count = int(body.get("totalCount") or 0)
        if page_no * num_of_rows >= total_count:
            break
    return collected


CORE_HUB_KEYWORDS = ("노량진", "가락", "강서", "부산", "구리", "대전", "대구")
CANNERY_PRIORITY_ITEMS: tuple[str, ...] = (
    "굴",
    "고등어",
    "꽁치",
    "참치",
    "다랑어",
    "방어",
    "정어리",
    "오징어",
    "골뱅이",
    "소라",
    "홍합",
    "바지락",
)
CANNERY_HUB_KEYWORDS = (
    "통영",
    "거제",
    "굴수하식",
    "부산",
    "자갈치",
    "포항",
    "구룡포",
    "삼천포",
    "여수",
    "완도",
    "울산",
    "속초",
)
DEFAULT_SKIP_EXISTING_MARKET_RECORDS = 5


def cannery_item_sort_rank(
    item_name: str, priority_items: Optional[tuple[str, ...]] = None
) -> int:
    """Return priority rank (0 = highest) for cannery seafood items, or 999 otherwise."""
    targets = priority_items or CANNERY_PRIORITY_ITEMS
    clean = (item_name or "").strip()
    if not clean:
        return 999
    for idx, kw in enumerate(targets):
        if clean == kw or kw in clean:
            return idx
    return 999


def is_cannery_priority_item(
    item_name: str, priority_items: Optional[tuple[str, ...]] = None
) -> bool:
    return cannery_item_sort_rank(item_name, priority_items=priority_items) < 999


def get_prioritized_at_markets(
    target_dates: Optional[list[date]] = None,
    market_ids: Optional[list[int]] = None,
    cannery_priority: bool = False,
) -> list[Market]:
    """Order aT-linked markets so empty core hub (or cannery hub) markets are fetched first."""
    qs = Market.objects.filter(
        market_type__in=[MarketType.AGRI, MarketType.ALL],
        external_code__gt="",
    )
    if market_ids:
        qs = qs.filter(id__in=market_ids)
    markets = list(qs.order_by("id"))
    if not markets:
        return []

    rec_qs = AuctionRecord.objects.filter(
        market_id__in=[m.id for m in markets],
        is_outlier=False,
    )
    if target_dates:
        rec_qs = rec_qs.filter(auction_date__in=target_dates)
    counts = {
        row["market_id"]: row["cnt"]
        for row in rec_qs.values("market_id").annotate(cnt=Count("id"))
    }

    hub_kws = CANNERY_HUB_KEYWORDS if cannery_priority else CORE_HUB_KEYWORDS

    def _sort_key(m: Market) -> tuple[int, int, int, int, int]:
        cnt = counts.get(m.id, 0)
        is_empty = 0 if cnt == 0 else 1
        is_seafood_capable = 0 if (not cannery_priority or m.market_type == MarketType.ALL) else 1
        is_core = 0 if any(kw in (m.short_name or m.name) for kw in hub_kws) else 1
        return (is_seafood_capable, is_empty, is_core, cnt, m.id)

    return sorted(markets, key=_sort_key)


def sync_at_auctions(
    days: int = 2,
    base_date: Optional[date] = None,
    max_pages: int = 2,
    max_markets: Optional[int] = None,
    num_of_rows: int = 100,
    run_post_filter: bool = True,
    db_prices: Optional[dict[str, list[float]]] = None,
    market_ids: Optional[list[int]] = None,
    skip_existing_min_records: int = 0,
    priority_items: Optional[tuple[str, ...]] = None,
    priority_items_only: bool = False,
    cannery_priority: bool = False,
) -> dict[str, int]:
    """Sync aT katSale/trades into AuctionRecord for linked AGRI/ALL markets."""
    anchor = base_date or (date.today() - timedelta(days=1))
    target_dates = [anchor - timedelta(days=offset) for offset in range(days)]
    markets = get_prioritized_at_markets(
        target_dates=target_dates,
        market_ids=market_ids,
        cannery_priority=cannery_priority,
    )
    if max_markets is not None:
        markets = markets[:max_markets]

    raw_rows = 0
    outliers_excluded = 0
    upserted = 0
    skipped_pairs = 0
    if db_prices is None:
        db_prices = _load_db_prices_by_item()

    existing_pair_counts: dict[tuple[int, date], int] = {}
    if skip_existing_min_records > 0 and markets:
        for row in (
            AuctionRecord.objects.filter(
                market_id__in=[m.id for m in markets],
                auction_date__in=target_dates,
                is_outlier=False,
            )
            .values("market_id", "auction_date")
            .annotate(cnt=Count("id"))
        ):
            existing_pair_counts[(row["market_id"], row["auction_date"])] = row["cnt"]

    tasks = []
    for market in markets:
        for dt in target_dates:
            if (
                skip_existing_min_records > 0
                and existing_pair_counts.get((market.id, dt), 0) >= skip_existing_min_records
            ):
                skipped_pairs += 1
                continue
            tasks.append((market, dt))

    def _fetch_pair(pair: tuple[Market, date]) -> tuple[Market, date, list[dict[str, Any]]]:
        mkt, dt = pair
        return mkt, dt, fetch_at_trades_for_market_date(
            mkt.external_code, dt, num_of_rows=num_of_rows, max_pages=max_pages
        )

    fetched_batches: list[tuple[Market, date, list[dict[str, Any]]]] = []
    with ThreadPoolExecutor(max_workers=8) as pool:
        futures = [pool.submit(_fetch_pair, pair) for pair in tasks]
        for fut in as_completed(futures):
            fetched_batches.append(fut.result())

    for market, target_dt, items in fetched_batches:
        raw_rows += len(items)
        kg_items = [
            it for it in items if str(it.get("unit_nm") or "").strip().lower() == "kg"
        ]
        clean_items = filter_outliers(kg_items, db_prices=db_prices)
        outliers_excluded += len(kg_items) - len(clean_items)

        grouped: dict[tuple[str, str, date], list[Any]] = {}
        for item in clean_items:
            wt_kg = _parse_positive_float(item.get("unit_tot_qty"))
            tot_prc = _parse_positive_float(item.get("totprc"))
            if wt_kg <= 0 or tot_prc <= 0:
                continue

            lclsf = str(item.get("gds_lclsf_nm") or "").strip()
            mclsf = str(item.get("gds_mclsf_nm") or "").strip()
            sclsf = str(item.get("gds_sclsf_nm") or "").strip()
            item_name = (sclsf if mclsf in ("", "기타") else mclsf)[:60]
            if not item_name:
                continue

            cat_type = _classify_at_category(lclsf, item_name)
            if cat_type not in market.supported_categories:
                continue
            if priority_items_only and not is_cannery_priority_item(
                item_name, priority_items=priority_items
            ):
                continue

            origin = (str(item.get("plor_nm") or "").strip() or f"{market.region} 산지")[:80]
            key = (cat_type, item_name, target_dt)
            entry = grouped.get(key)
            if entry is None:
                grouped[key] = [wt_kg, tot_prc, {origin: wt_kg}]
            else:
                entry[0] += wt_kg
                entry[1] += tot_prc
                entry[2][origin] = entry[2].get(origin, 0.0) + wt_kg

        if not grouped:
            continue

        rows_map: dict[tuple[int, str, str, date, str], tuple[float, float]] = {}
        for (cat_type, item_name, auc_dt), (total_wt, total_amt, orig_vols) in grouped.items():
            top_origin = max(orig_vols.items(), key=lambda kv: kv[1])[0]
            avg_price = round(total_amt / total_wt, 2)
            rows_map[(market.id, cat_type, item_name, auc_dt, top_origin)] = (
                round(total_wt, 2),
                avg_price,
            )
            db_prices[item_name].append(avg_price)
        upserted += _bulk_upsert_auction_rows(rows_map)

    post_filter = flag_db_outliers() if run_post_filter else None
    return {
        "markets": len(markets),
        "days": days,
        "skipped_pairs": skipped_pairs,
        "raw_rows": raw_rows,
        "outliers_excluded": outliers_excluded,
        "upserted": upserted,
        "post_filter": post_filter,
    }


def sync_recent_public_data_safe(days: int = 2) -> dict[str, Any]:
    """Best-effort recent sync for web-triggered refresh when DATA_GO_KR_API_KEY is configured."""
    if not os.environ.get("DATA_GO_KR_API_KEY", "").strip():
        return {"enabled": False, "reason": "DATA_GO_KR_API_KEY not set"}

    result: dict[str, Any] = {"enabled": True, "mof": None, "at": None, "sea_temp": None, "errors": []}
    try:
        sync_mof_markets(create_missing=False)
        result["mof"] = sync_mof_auctions(days=days, max_pages=60)
    except Exception as exc:
        result["errors"].append(f"mof: {exc}")

    try:
        sync_at_markets()
        result["at"] = sync_at_auctions(days=days, max_pages=1, max_markets=5)
    except Exception as exc:
        result["errors"].append(f"at: {exc}")

    try:
        from table_core.services.sea_temp_sync import sync_sea_temperatures

        result["sea_temp"] = sync_sea_temperatures(days=max(days, 7), include_prev_year=False)
    except Exception as exc:
        result["errors"].append(f"sea_temp: {exc}")

    return result


def check_at_api_status() -> dict[str, dict[str, Any]]:
    """Check whether aT (katCode / katSale) endpoints are responding normally."""
    key = get_data_go_kr_key()
    results: dict[str, dict[str, Any]] = {}
    for label, url in (
        ("katCode.wholesaleMarkets", AT_WHOLESALE_MARKETS_URL),
        ("katSale.trades", AT_TRADES_URL),
    ):
        try:
            resp = requests.get(
                url,
                params={"serviceKey": key, "pageNo": 1, "numOfRows": 1, "returnType": "json"},
                timeout=10,
            )
            results[label] = {
                "status_code": resp.status_code,
                "ok": "HTTP_ERROR" not in resp.text and resp.status_code == 200,
                "snippet": resp.text[:200].strip(),
            }
        except requests.RequestException as exc:
            results[label] = {"status_code": None, "ok": False, "snippet": str(exc)}
    return results
