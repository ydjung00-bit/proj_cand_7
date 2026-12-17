from __future__ import annotations

import calendar
import csv
from datetime import date, datetime, timedelta
import io
import logging
from typing import Any, Optional

import requests

from table_core.models import AuctionRecord, BackfillCheckpoint, CategoryType, Market, MarketType
from table_core.services.public_data_sync import (
    ApiRateLimitError,
    CANNERY_PRIORITY_ITEMS,
    _bulk_upsert_auction_rows,
    _load_db_prices_by_item,
    _match_seeded_market,
    _normalize_seafood_name,
    _parse_positive_float,
    filter_outliers,
    flag_db_outliers,
    sync_at_auctions,
    sync_mof_auctions,
)

logger = logging.getLogger(__name__)

MOF_CSV_SWAGGER_URL = "https://infuser.odcloud.kr/oas/docs?namespace=15102794/v1"
DATA_GO_KR_FILE_META_URL = "https://www.data.go.kr/tcs/dss/selectFileDataDownload.do"
DATA_GO_KR_FILE_DL_URL = "https://www.data.go.kr/cmm/cmm/fileDownload.do"


def build_priority_date_list(
    start_date: date,
    end_date: date,
    priority_only: bool = False,
    reference_date: Optional[date] = None,
) -> list[date]:
    """
    Order dates so 1st-priority windows run first:
      1) Recent 35 days (ref - 34d .. ref, newest first)
      2) Same month of previous year (e.g. 2025-12-01 .. 2025-12-31)
      3) Remaining dates in [start_date, end_date] (omitted when priority_only=True)
    """
    if end_date < start_date:
        return []

    ref = reference_date or end_date
    recent_start = max(start_date, ref - timedelta(days=34))
    recent_end = min(end_date, ref)

    prev_year = ref.year - 1
    last_dom = calendar.monthrange(prev_year, ref.month)[1]
    yoy_start = max(start_date, date(prev_year, ref.month, 1))
    yoy_end = min(end_date, date(prev_year, ref.month, last_dom))

    ordered: list[date] = []
    seen: set[date] = set()

    cur = recent_end
    while cur >= recent_start:
        if cur not in seen:
            ordered.append(cur)
            seen.add(cur)
        cur -= timedelta(days=1)

    cur = yoy_start
    while cur <= yoy_end:
        if cur not in seen:
            ordered.append(cur)
            seen.add(cur)
        cur += timedelta(days=1)

    if priority_only:
        return ordered

    cur = start_date
    while cur <= end_date:
        if cur not in seen:
            ordered.append(cur)
            seen.add(cur)
        cur += timedelta(days=1)

    return ordered


def backfill_source_range(
    source: str,
    start_date: date,
    end_date: date,
    num_of_rows: Optional[int] = None,
    max_pages: Optional[int] = None,
    retry_errors: bool = False,
    run_post_filter: bool = False,
    priority_only: bool = False,
    market_ids: Optional[list[int]] = None,
    skip_existing_min_records: int = 5,
    cannery_priority: bool = False,
    cannery_only: bool = False,
    priority_items: Optional[tuple[str, ...]] = None,
) -> dict[str, Any]:
    """
    Resumable priority-ordered backfill for MOF or AT from start_date to end_date.
    Skips dates already marked SUCCESS/EMPTY_HOLIDAY in BackfillCheckpoint or already populated in AuctionRecord.
    Stops immediately on ApiRateLimitError (HTTP 429 / code 22) for next-day resume.
    """
    src = source.upper().strip()
    if src not in ("MOF", "AT"):
        raise ValueError(f"Unsupported backfill source: {source}")

    n_rows = num_of_rows or (100 if src == "MOF" else 1000)
    m_pages = max_pages or (80 if src == "MOF" else 10)

    target_dates = build_priority_date_list(
        start_date=start_date,
        end_date=end_date,
        priority_only=priority_only,
    )

    existing_qs = BackfillCheckpoint.objects.filter(
        source=src, target_date__in=target_dates
    )
    skip_statuses = {
        BackfillCheckpoint.STATUS_SUCCESS,
        BackfillCheckpoint.STATUS_EMPTY_HOLIDAY,
    }
    if not retry_errors:
        skip_statuses.add(BackfillCheckpoint.STATUS_ERROR)

    done_dates = set(
        existing_qs.filter(status__in=skip_statuses).values_list("target_date", flat=True)
    )

    db_prices = _load_db_prices_by_item()
    skipped_days = 0
    success_days = 0
    empty_days = 0
    error_days: list[dict[str, str]] = []
    total_raw = 0
    total_upserted = 0
    total_excluded = 0
    stopped_reason: Optional[str] = None
    resume_from: Optional[str] = None

    effective_items = priority_items or (
        CANNERY_PRIORITY_ITEMS if (cannery_priority or cannery_only) else None
    )

    for cur in target_dates:
        if cur in done_dates and not cannery_only:
            skipped_days += 1
            continue

        if src == "MOF" and skip_existing_min_records > 0:
            if cannery_only and effective_items:
                existing_mof = AuctionRecord.objects.filter(
                    auction_date=cur,
                    market__market_type=MarketType.SEAFOOD,
                    item_name__in=list(effective_items),
                    is_outlier=False,
                ).count()
                if existing_mof >= len(effective_items):
                    skipped_days += 1
                    continue
            else:
                existing_mof = AuctionRecord.objects.filter(
                    auction_date=cur,
                    market__market_type=MarketType.SEAFOOD,
                    is_outlier=False,
                ).count()
                if existing_mof >= max(skip_existing_min_records, 50):
                    skipped_days += 1
                    continue

        day_stats = None
        last_exc: Optional[Exception] = None
        for attempt in range(2):
            try:
                if src == "MOF":
                    day_stats = sync_mof_auctions(
                        days=1,
                        base_date=cur,
                        max_pages=m_pages,
                        num_of_rows=n_rows,
                        run_post_filter=False,
                        db_prices=db_prices,
                        priority_items=effective_items,
                        priority_items_only=cannery_only,
                    )
                else:
                    day_stats = sync_at_auctions(
                        days=1,
                        base_date=cur,
                        max_pages=m_pages,
                        num_of_rows=n_rows,
                        run_post_filter=False,
                        db_prices=db_prices,
                        market_ids=market_ids,
                        skip_existing_min_records=skip_existing_min_records,
                        priority_items=effective_items,
                        priority_items_only=cannery_only,
                        cannery_priority=cannery_priority or cannery_only,
                    )
                last_exc = None
                break
            except ApiRateLimitError as exc:
                BackfillCheckpoint.objects.update_or_create(
                    source=src,
                    target_date=cur,
                    defaults={
                        "status": BackfillCheckpoint.STATUS_RATE_LIMITED,
                        "error_message": str(exc)[:500],
                    },
                )
                stopped_reason = "RATE_LIMITED"
                resume_from = cur.isoformat()
                logger.warning("[%s] %s 일일 트래픽 제한 도달 -> 중단", src, cur)
                break
            except Exception as exc:
                last_exc = exc

        if stopped_reason == "RATE_LIMITED":
            break

        if last_exc is not None:
            err_msg = str(last_exc)[:500]
            BackfillCheckpoint.objects.update_or_create(
                source=src,
                target_date=cur,
                defaults={
                    "status": BackfillCheckpoint.STATUS_ERROR,
                    "error_message": err_msg,
                },
            )
            error_days.append({"date": cur.isoformat(), "error": err_msg})
            logger.error("[%s] %s 백필 오류: %s", src, cur, err_msg)
        elif day_stats is not None:
            raw_cnt = int(day_stats.get("raw_rows", 0))
            ups_cnt = int(day_stats.get("upserted", 0))
            exc_cnt = int(day_stats.get("outliers_excluded", 0))
            status = (
                BackfillCheckpoint.STATUS_EMPTY_HOLIDAY
                if raw_cnt == 0
                else BackfillCheckpoint.STATUS_SUCCESS
            )
            BackfillCheckpoint.objects.update_or_create(
                source=src,
                target_date=cur,
                defaults={
                    "status": status,
                    "raw_rows": raw_cnt,
                    "upserted_rows": ups_cnt,
                    "outliers_excluded": exc_cnt,
                    "error_message": "",
                },
            )
            if status == BackfillCheckpoint.STATUS_EMPTY_HOLIDAY:
                empty_days += 1
            else:
                success_days += 1
            total_raw += raw_cnt
            total_upserted += ups_cnt
            total_excluded += exc_cnt

    post_filter = flag_db_outliers() if run_post_filter else None
    return {
        "source": src,
        "start_date": start_date.isoformat(),
        "end_date": end_date.isoformat(),
        "skipped_days": skipped_days,
        "success_days": success_days,
        "empty_holiday_days": empty_days,
        "error_days": error_days,
        "total_raw_rows": total_raw,
        "total_upserted": total_upserted,
        "total_outliers_excluded": total_excluded,
        "stopped_reason": stopped_reason,
        "resume_from": resume_from,
        "post_filter": post_filter,
    }


def _decode_kr_csv(csv_bytes: bytes) -> str:
    for enc in ("cp949", "euc-kr", "utf-8-sig", "utf-8"):
        try:
            return csv_bytes.decode(enc)
        except UnicodeDecodeError:
            continue
    return csv_bytes.decode("cp949", errors="replace")


def ingest_mof_csv_bytes(
    csv_bytes: bytes,
    start_date: date,
    end_date: date,
    db_prices: Optional[dict[str, list[float]]] = None,
) -> dict[str, Any]:
    """Parse one monthly MOF 15102794 CSV, apply unit_price + filter_outliers, and bulk-upsert."""
    markets = list(
        Market.objects.filter(market_type__in=[MarketType.SEAFOOD, MarketType.ALL])
    )
    by_code = {m.external_code: m for m in markets if m.external_code}
    if db_prices is None:
        db_prices = _load_db_prices_by_item()

    done_dates = set(
        BackfillCheckpoint.objects.filter(
            source="MOF",
            target_date__gte=start_date,
            target_date__lte=end_date,
            status__in=[
                BackfillCheckpoint.STATUS_SUCCESS,
                BackfillCheckpoint.STATUS_EMPTY_HOLIDAY,
            ],
        ).values_list("target_date", flat=True)
    )

    text = _decode_kr_csv(csv_bytes)
    reader = csv.DictReader(io.StringIO(text))
    rows_by_date: dict[date, list[dict[str, Any]]] = {}
    for row in reader:
        raw_dt = str(row.get("위판일자") or "").strip()
        if not raw_dt:
            continue
        try:
            auc_dt = datetime.strptime(raw_dt[:10], "%Y-%m-%d").date()
        except ValueError:
            continue
        if auc_dt < start_date or auc_dt > end_date:
            continue
        if auc_dt in done_dates:
            continue
        rows_by_date.setdefault(auc_dt, []).append(row)

    skipped_days = len(done_dates)
    success_days = 0
    total_raw = 0
    total_upserted = 0
    total_excluded = 0

    for auc_dt in sorted(rows_by_date.keys()):
        day_rows = rows_by_date[auc_dt]
        total_raw += len(day_rows)
        clean_rows = filter_outliers(day_rows, db_prices=db_prices)
        excluded_cnt = len(day_rows) - len(clean_rows)
        total_excluded += excluded_cnt

        grouped: dict[tuple[int, str, date, str], list[float]] = {}
        for item in clean_rows:
            code = str(item.get("위판장코드") or "").strip()
            mxtr_nm = str(item.get("산지조합명") or "").strip()
            mkt_nm = str(item.get("위판장명") or "").strip()
            market = by_code.get(code) or _match_seeded_market(
                code, mxtr_nm, mkt_nm, "", markets
            )
            if market is None:
                continue

            item_name = _normalize_seafood_name(str(item.get("수산물표준코드명") or ""))
            if not item_name:
                continue
            wt_kg = _parse_positive_float(item.get("물량(킬로그램)"))
            amount = _parse_positive_float(item.get("총 판매액"))
            if wt_kg <= 0 or amount <= 0:
                continue

            origin = f"{market.region} 연안"[:80]
            key = (market.id, item_name, auc_dt, origin)
            entry = grouped.get(key)
            if entry is None:
                grouped[key] = [wt_kg, amount]
            else:
                entry[0] += wt_kg
                entry[1] += amount

        rows_map: dict[tuple[int, str, str, date, str], tuple[float, float]] = {}
        for (market_id, item_name, d, origin), (total_wt, total_amt) in grouped.items():
            avg_price = round(total_amt / total_wt, 2)
            rows_map[(market_id, CategoryType.SEAFOOD, item_name, d, origin)] = (
                round(total_wt, 2),
                avg_price,
            )
            db_prices[item_name].append(avg_price)

        upserted = _bulk_upsert_auction_rows(rows_map)
        total_upserted += upserted
        success_days += 1

        BackfillCheckpoint.objects.update_or_create(
            source="MOF",
            target_date=auc_dt,
            defaults={
                "status": BackfillCheckpoint.STATUS_SUCCESS,
                "raw_rows": len(day_rows),
                "upserted_rows": upserted,
                "outliers_excluded": excluded_cnt,
                "error_message": "",
            },
        )

    return {
        "skipped_days": skipped_days,
        "success_days": success_days,
        "total_raw_rows": total_raw,
        "total_upserted": total_upserted,
        "total_outliers_excluded": total_excluded,
    }


def backfill_mof_csv_months(
    start_date: date,
    end_date: date,
    run_post_filter: bool = False,
) -> dict[str, Any]:
    """Download and ingest all available monthly CSVs from data.go.kr 15102794."""
    sess = requests.Session()
    sess.headers.update(
        {
            "User-Agent": "Mozilla/5.0",
            "Referer": "https://www.data.go.kr/data/15102794/fileData.do",
        }
    )
    sess.get("https://www.data.go.kr/data/15102794/fileData.do", timeout=20)
    sw = sess.get(MOF_CSV_SWAGGER_URL, timeout=20).json()
    paths = sw.get("paths", {})

    start_ym = start_date.strftime("%Y%m")
    end_ym = end_date.strftime("%Y%m")
    targets: list[tuple[str, str]] = []
    for p, meta in paths.items():
        summary = meta.get("get", {}).get("summary", "")
        ym = summary.split("_")[-1][:6]
        if len(ym) == 6 and ym.isdigit() and start_ym <= ym <= end_ym:
            targets.append((ym, p.split("/")[-1]))
    targets.sort()

    db_prices = _load_db_prices_by_item()
    months_processed: list[str] = []
    total_raw = 0
    total_upserted = 0
    total_excluded = 0
    total_days = 0

    for ym, uddi in targets:
        # Check if all dates in this month are already done in BackfillCheckpoint
        m_start = max(start_date, date(int(ym[:4]), int(ym[4:6]), 1))
        if int(ym[4:6]) == 12:
            m_end_cal = date(int(ym[:4]), 12, 31)
        else:
            m_end_cal = date(int(ym[:4]), int(ym[4:6]) + 1, 1) - timedelta(days=1)
        m_end = min(end_date, m_end_cal)
        expected_days = (m_end - m_start).days + 1
        done_cnt = BackfillCheckpoint.objects.filter(
            source="MOF",
            target_date__gte=m_start,
            target_date__lte=m_end,
            status__in=[
                BackfillCheckpoint.STATUS_SUCCESS,
                BackfillCheckpoint.STATUS_EMPTY_HOLIDAY,
            ],
        ).count()
        if done_cnt >= expected_days:
            logger.info("[MOF_CSV] %s 이미 완료 (%d일) -> 건너뜀", ym, done_cnt)
            continue

        meta_resp = sess.post(
            DATA_GO_KR_FILE_META_URL,
            data={
                "publicDataPk": "15102794",
                "publicDataDetailPk": uddi,
                "atchFileId": "",
                "fileDetailSn": "1",
                "publicDataTyCode": "PR0051",
            },
            timeout=20,
        ).json()
        atch_id = meta_resp.get("atchFileId")
        file_sn = meta_resp.get("fileDetailSn") or "1"
        if not atch_id:
            logger.warning("[MOF_CSV] %s 다운로드 ID 조회 실패", ym)
            continue

        dl = sess.get(
            DATA_GO_KR_FILE_DL_URL,
            params={"atchFileId": atch_id, "fileDetailSn": file_sn},
            timeout=60,
        )
        dl.raise_for_status()
        res = ingest_mof_csv_bytes(dl.content, m_start, m_end, db_prices=db_prices)
        months_processed.append(f"{ym[:4]}-{ym[4:6]}")
        total_days += res["success_days"]
        total_raw += res["total_raw_rows"]
        total_upserted += res["total_upserted"]
        total_excluded += res["total_outliers_excluded"]
        logger.info(
            "[MOF_CSV] %s-%s 완료: %d일 · 원본 %d건 -> 적재 %d건",
            ym[:4],
            ym[4:6],
            res["success_days"],
            res["total_raw_rows"],
            res["total_upserted"],
        )

    post_filter = flag_db_outliers() if run_post_filter else None
    return {
        "source": "MOF_CSV",
        "months_processed": months_processed,
        "success_days": total_days,
        "total_raw_rows": total_raw,
        "total_upserted": total_upserted,
        "total_outliers_excluded": total_excluded,
        "post_filter": post_filter,
    }
