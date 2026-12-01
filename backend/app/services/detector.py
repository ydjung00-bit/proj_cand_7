from datetime import date, datetime, timedelta
import time
from typing import Optional

import pandas as pd
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AuctionRecord, CategoryType, Market, SeasonalDetectionLog

STATUS_PEAK = "🔥제철 절정(출하폭발)"
STATUS_ENTERING = "🌱제철 진입"
STATUS_STABLE = "안정(평년수준)"
STATUS_ENDING = "끝물/감소"

PRICE_GOOD = "단가안정(가성비최고)"
PRICE_HIGH = "단가상승"
PRICE_NORMAL = "보통"


def classify_seasonal_status(
    surge_ratio: float, today_price: float, avg_30d_price: float
) -> tuple[str, str]:
    """
    AI 제철 품목 판정 규칙:
    - 🔥제철 절정(출하폭발): Surge Ratio >= 250% 이면서 가격이 평월 대비 하락/유지
    - 🌱제철 진입: 150% <= Surge Ratio < 250% (또는 출하 폭증이나 단가가 상승세인 경우)
    - 끝물/감소: Surge Ratio < 50%
    - 안정(평년수준): 그 외 평년 출하 수준
    """
    price_ratio = (today_price / avg_30d_price) if avg_30d_price > 0 else 1.0

    if surge_ratio >= 250.0 and price_ratio <= 1.05:
        seasonal_status = STATUS_PEAK
    elif 150.0 <= surge_ratio < 250.0 or (surge_ratio >= 250.0 and price_ratio > 1.05):
        seasonal_status = STATUS_ENTERING
    elif surge_ratio < 50.0:
        seasonal_status = STATUS_ENDING
    else:
        seasonal_status = STATUS_STABLE

    if price_ratio <= 0.96 or (surge_ratio >= 250.0 and price_ratio <= 1.05):
        price_trend = PRICE_GOOD
    elif price_ratio >= 1.10:
        price_trend = PRICE_HIGH
    else:
        price_trend = PRICE_NORMAL

    return seasonal_status, price_trend


async def resolve_target_date(db: AsyncSession, requested_date: Optional[str] = None) -> str:
    if requested_date:
        return requested_date
    today_str = date.today().isoformat()
    today_exists = await db.scalar(
        select(func.count(AuctionRecord.id)).where(
            AuctionRecord.auction_date == today_str
        )
    )
    if today_exists and today_exists > 0:
        return today_str
    latest = await db.scalar(select(func.max(AuctionRecord.auction_date)))
    return latest or today_str


async def run_daily_seasonal_detection(
    db: AsyncSession, target_date: Optional[str] = None
) -> dict:
    """
    매일 실행(APScheduler 또는 수동 트리거)되는 '출하량 기반 3대 카테고리 제철 품목 자동 탐지 엔진'.
    Pandas로 시장·카테고리·품목별 최근 30일 평균 대비 당일 출하 급증율(Surge Ratio) 및 단가 추이를 분석하여
    SeasonalDetectionLog 테이블에 반영한다.
    """
    started = time.perf_counter()
    resolved_date = await resolve_target_date(db, target_date)
    target_dt = date.fromisoformat(resolved_date)
    window_start_str = (target_dt - timedelta(days=30)).isoformat()

    stmt = select(
        AuctionRecord.market_id,
        AuctionRecord.category_type,
        AuctionRecord.item_name,
        AuctionRecord.auction_date,
        AuctionRecord.volume_kg,
        AuctionRecord.avg_price_per_kg,
    ).where(
        AuctionRecord.auction_date >= window_start_str,
        AuctionRecord.auction_date <= resolved_date,
    )
    rows = (await db.execute(stmt)).all()

    if not rows:
        return {
            "status": "no_data",
            "message": "분석할 경매 출하량 데이터가 없습니다.",
            "target_date": resolved_date,
            "run_at": datetime.now().isoformat(timespec="seconds"),
            "markets_processed": 0,
            "logs_updated": 0,
            "species_logs_updated": 0,
            "peak_detections": 0,
            "entering_detections": 0,
            "duration_ms": round((time.perf_counter() - started) * 1000, 2),
        }

    df = pd.DataFrame(
        rows,
        columns=[
            "market_id",
            "category_type",
            "item_name",
            "auction_date",
            "volume_kg",
            "avg_price_per_kg",
        ],
    )
    df["weighted_price"] = df["volume_kg"] * df["avg_price_per_kg"]
    df = (
        df.groupby(
            ["market_id", "category_type", "item_name", "auction_date"],
            as_index=False,
        )
        .agg(
            volume_kg=("volume_kg", "sum"),
            weighted_price=("weighted_price", "sum"),
        )
    )
    df["avg_price_per_kg"] = df["weighted_price"] / df["volume_kg"].clip(lower=1.0)
    df = df.drop(columns=["weighted_price"])

    today_df = df[df["auction_date"] == resolved_date].copy()
    history_df = df[df["auction_date"] < resolved_date].copy()

    if today_df.empty:
        return {
            "status": "no_today_data",
            "message": f"{resolved_date} 기준 당일 경매 데이터가 없습니다.",
            "target_date": resolved_date,
            "run_at": datetime.now().isoformat(timespec="seconds"),
            "markets_processed": 0,
            "logs_updated": 0,
            "species_logs_updated": 0,
            "peak_detections": 0,
            "entering_detections": 0,
            "duration_ms": round((time.perf_counter() - started) * 1000, 2),
        }

    if not history_df.empty:
        agg_30d = (
            history_df.groupby(["market_id", "category_type", "item_name"], as_index=False)
            .agg(
                avg_30d_volume_kg=("volume_kg", "mean"),
                avg_30d_price_per_kg=("avg_price_per_kg", "mean"),
            )
        )
        merged = today_df.merge(
            agg_30d, on=["market_id", "category_type", "item_name"], how="left"
        )
    else:
        merged = today_df.copy()
        merged["avg_30d_volume_kg"] = merged["volume_kg"]
        merged["avg_30d_price_per_kg"] = merged["avg_price_per_kg"]

    merged["avg_30d_volume_kg"] = merged["avg_30d_volume_kg"].fillna(merged["volume_kg"])
    merged["avg_30d_price_per_kg"] = merged["avg_30d_price_per_kg"].fillna(
        merged["avg_price_per_kg"]
    )

    await db.execute(
        delete(SeasonalDetectionLog).where(SeasonalDetectionLog.date == resolved_date)
    )

    run_at = datetime.now().isoformat(timespec="seconds")
    new_logs: list[SeasonalDetectionLog] = []
    peak_count = 0
    entering_count = 0
    markets_seen: set[int] = set()

    for row in merged.itertuples(index=False):
        today_vol = float(row.volume_kg)
        avg_30d_vol = max(float(row.avg_30d_volume_kg), 1.0)
        today_price = float(row.avg_price_per_kg)
        avg_30d_price = max(float(row.avg_30d_price_per_kg), 1.0)

        surge_ratio = round((today_vol / avg_30d_vol) * 100.0, 1)
        seasonal_status, price_trend = classify_seasonal_status(
            surge_ratio, today_price, avg_30d_price
        )

        if seasonal_status == STATUS_PEAK:
            peak_count += 1
        elif seasonal_status == STATUS_ENTERING:
            entering_count += 1

        markets_seen.add(int(row.market_id))
        new_logs.append(
            SeasonalDetectionLog(
                date=resolved_date,
                market_id=int(row.market_id),
                category_type=str(row.category_type),
                item_name=str(row.item_name),
                today_volume_kg=round(today_vol, 1),
                avg_30d_volume_kg=round(avg_30d_vol, 1),
                today_price_per_kg=round(today_price, 0),
                avg_30d_price_per_kg=round(avg_30d_price, 0),
                surge_ratio=surge_ratio,
                seasonal_status=seasonal_status,
                price_trend=price_trend,
                detected_at=run_at,
            )
        )

    db.add_all(new_logs)
    await db.commit()

    duration_ms = round((time.perf_counter() - started) * 1000, 2)
    return {
        "status": "completed",
        "message": (
            f"AI 3대 품목군 제철 탐지 완료: {len(markets_seen)}개 시장 {len(new_logs)}개 품목 분석 "
            f"(제철 절정 {peak_count}건, 제철 진입 {entering_count}건)"
        ),
        "target_date": resolved_date,
        "run_at": run_at,
        "markets_processed": len(markets_seen),
        "logs_updated": len(new_logs),
        "species_logs_updated": len(new_logs),
        "peak_detections": peak_count,
        "entering_detections": entering_count,
        "duration_ms": duration_ms,
    }


def build_ai_briefing(
    market: Market,
    category_type: str,
    detections: list[SeasonalDetectionLog],
    total_today_vol: float,
    total_avg_vol: float,
) -> str:
    if not detections:
        return f"{market.market_name}의 오늘 경매 출하량 데이터를 집계 중입니다."

    peak_list = [d for d in detections if d.seasonal_status == STATUS_PEAK]
    entering_list = [d for d in detections if d.seasonal_status == STATUS_ENTERING]
    overall_pct = round((total_today_vol / max(total_avg_vol, 1.0)) * 100)

    if category_type == CategoryType.VEGETABLE.value:
        venue_hint = "시장 인근 신선한 쌈밥/나물정식·삼겹살 맛집을 추천합니다."
    elif category_type == CategoryType.FRUIT.value:
        venue_hint = "인근 생과일 디저트·타르트/빙수 카페로 안내합니다."
    else:
        venue_hint = "시장 인근 싱싱한 활어회·초장집·해산물 맛집을 추천합니다."

    if peak_list:
        top = peak_list[0]
        price_diff_pct = round(
            ((top.today_price_per_kg - top.avg_30d_price_per_kg) / max(top.avg_30d_price_per_kg, 1.0))
            * 100
        )
        if price_diff_pct <= -5:
            price_msg = f"단가도 평월 대비 {abs(price_diff_pct)}% 하락해 지금이 가장 신선하고 가성비가 뛰어납니다."
        else:
            price_msg = "시세 또한 안정세를 유지해 지금이 가장 맛과 가성비가 좋은 시기입니다."

        extra = ""
        if len(peak_list) > 1:
            extra = f" '{peak_list[1].item_name}'({round(peak_list[1].surge_ratio)}%) 역시 동반 출하 절정입니다."
        elif entering_list:
            extra = f" '{entering_list[0].item_name}'({round(entering_list[0].surge_ratio)}%)도 본격 출하에 진입했습니다."

        if category_type == CategoryType.FRUIT.value:
            return (
                f"오늘 {market.market_name}에 '{top.item_name}' 출하 물량이 평월 대비 "
                f"{round(top.surge_ratio)}% 최대로 들어왔습니다! {price_msg}{extra} {venue_hint}"
            )
        return (
            f"오늘 {market.market_name}에 '{top.item_name}' 출하량이 평월 대비 "
            f"{round(top.surge_ratio)}% 급증했습니다! {price_msg}{extra} {venue_hint}"
        )

    if entering_list:
        top = entering_list[0]
        return (
            f"{market.market_name}에 '{top.item_name}' 출하량이 평월 대비 "
            f"{round(top.surge_ratio)}% 증가하며 본격적인 제철 출하가 시작되었습니다. {venue_hint}"
        )

    top = detections[0]
    return (
        f"{market.market_name}은 오늘 총 {round(total_today_vol):,}kg이 경매 출하되어 평년 수준({overall_pct}%)을 유지 중이며, "
        f"'{top.item_name}' 물량이 가장 활발합니다. {venue_hint}"
    )
