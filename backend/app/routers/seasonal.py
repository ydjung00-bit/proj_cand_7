from datetime import date, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import asc, desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import (
    AuctionRecord,
    CategoryType,
    Market,
    MarketType,
    SeasonalDetectionLog,
)
from app.routers.markets import _supported_cats_for_market_type
from app.schemas import (
    AuctionChartPoint,
    BatchDetectionResponse,
    MarketOut,
    SeasonalDetectionOut,
    SeasonalTodayResponse,
)
from app.services.detector import (
    STATUS_ENTERING,
    STATUS_PEAK,
    build_ai_briefing,
    run_daily_seasonal_detection,
)

router = APIRouter(prefix="/api", tags=["Seasonal Detection"])


@router.get("/seasonal/today", response_model=SeasonalTodayResponse)
async def get_seasonal_today(
    market_id: int = Query(1, description="도매시장 ID"),
    category: Optional[str] = Query(
        None, description="카테고리 (SEAFOOD | VEGETABLE | FRUIT)"
    ),
    db: AsyncSession = Depends(get_db),
):
    market = await db.get(Market, market_id)
    if not market:
        raise HTTPException(
            status_code=404, detail=f"도매시장(id={market_id})을 찾을 수 없습니다."
        )

    latest_date = await db.scalar(
        select(SeasonalDetectionLog.date)
        .where(SeasonalDetectionLog.market_id == market_id)
        .order_by(desc(SeasonalDetectionLog.date))
        .limit(1)
    )

    if not latest_date:
        await run_daily_seasonal_detection(db)
        latest_date = await db.scalar(
            select(SeasonalDetectionLog.date)
            .where(SeasonalDetectionLog.market_id == market_id)
            .order_by(desc(SeasonalDetectionLog.date))
            .limit(1)
        )

    if not latest_date:
        raise HTTPException(status_code=404, detail="제철 탐지 로그 데이터가 없습니다.")

    supported_cats = _supported_cats_for_market_type(market.market_type)
    requested_cat = (
        category.strip().upper()
        if category and category.strip() and category.strip().upper() != "ALL"
        else None
    )

    if requested_cat and requested_cat in supported_cats:
        active_cat = requested_cat
    else:
        active_cat = (
            CategoryType.VEGETABLE.value
            if market.market_type == MarketType.AGRI.value
            else CategoryType.SEAFOOD.value
        )

    det_stmt = (
        select(SeasonalDetectionLog)
        .where(
            SeasonalDetectionLog.market_id == market_id,
            SeasonalDetectionLog.date == latest_date,
            SeasonalDetectionLog.category_type == active_cat,
        )
        .order_by(desc(SeasonalDetectionLog.surge_ratio))
    )
    detections = list((await db.scalars(det_stmt)).all())

    target_dt = date.fromisoformat(latest_date)
    start_date_str = (target_dt - timedelta(days=30)).isoformat()

    history_rows = list(
        (
            await db.scalars(
                select(AuctionRecord)
                .where(
                    AuctionRecord.market_id == market_id,
                    AuctionRecord.category_type == active_cat,
                    AuctionRecord.auction_date >= start_date_str,
                    AuctionRecord.auction_date <= latest_date,
                )
                .order_by(asc(AuctionRecord.auction_date))
            )
        ).all()
    )

    daily_agg: dict[tuple[str, str], list[float]] = {}
    for row in history_rows:
        key = (row.item_name, row.auction_date)
        acc = daily_agg.setdefault(key, [0.0, 0.0])
        acc[0] += float(row.volume_kg)
        acc[1] += float(row.volume_kg) * float(row.avg_price_per_kg)

    chart_by_item: dict[str, list[AuctionChartPoint]] = {}
    for (item_name, auction_date), (vol_sum, price_weighted) in daily_agg.items():
        avg_price = (price_weighted / vol_sum) if vol_sum > 0 else 0.0
        chart_by_item.setdefault(item_name, []).append(
            AuctionChartPoint(
                date=auction_date,
                volume_kg=round(vol_sum, 1),
                avg_price_per_kg=round(avg_price, 0),
            )
        )

    total_today_vol = round(sum(d.today_volume_kg for d in detections), 1)
    total_avg_vol = round(sum(d.avg_30d_volume_kg for d in detections), 1)
    overall_surge = (
        round((total_today_vol / total_avg_vol) * 100.0, 1)
        if total_avg_vol > 0
        else 100.0
    )
    peak_count = sum(1 for d in detections if d.seasonal_status == STATUS_PEAK)
    entering_count = sum(1 for d in detections if d.seasonal_status == STATUS_ENTERING)

    top_det = detections[0] if detections else None
    market_out = MarketOut(
        market_id=market.market_id,
        market_name=market.market_name,
        short_name=market.short_name,
        market_type=market.market_type,
        region=market.region,
        address=market.address,
        lat=market.lat,
        lon=market.lon,
        supported_categories=supported_cats,
        top_peak_item=top_det.item_name if top_det else None,
        top_peak_species=top_det.item_name if top_det else None,
        top_surge_ratio=top_det.surge_ratio if top_det else None,
        total_today_volume_kg=total_today_vol,
    )

    detection_outs: list[SeasonalDetectionOut] = []
    for d in detections:
        price_change_pct = (
            round(
                ((d.today_price_per_kg - d.avg_30d_price_per_kg) / d.avg_30d_price_per_kg)
                * 100.0,
                1,
            )
            if d.avg_30d_price_per_kg > 0
            else 0.0
        )
        detection_outs.append(
            SeasonalDetectionOut(
                id=d.id,
                date=d.date,
                market_id=d.market_id,
                category_type=d.category_type,
                item_name=d.item_name,
                species_name=d.item_name,
                today_volume_kg=d.today_volume_kg,
                avg_30d_volume_kg=d.avg_30d_volume_kg,
                today_price_per_kg=d.today_price_per_kg,
                avg_30d_price_per_kg=d.avg_30d_price_per_kg,
                price_change_pct=price_change_pct,
                surge_ratio=d.surge_ratio,
                seasonal_status=d.seasonal_status,
                price_trend=d.price_trend,
                detected_at=d.detected_at,
                chart_history=chart_by_item.get(d.item_name, []),
            )
        )

    briefing = build_ai_briefing(
        market, active_cat, detections, total_today_vol, total_avg_vol
    )

    return SeasonalTodayResponse(
        market=market_out,
        category_type=active_cat,
        date=latest_date,
        detected_at=detections[0].detected_at if detections else "",
        total_today_volume_kg=total_today_vol,
        total_avg_30d_volume_kg=total_avg_vol,
        overall_surge_ratio=overall_surge,
        peak_count=peak_count,
        entering_count=entering_count,
        peak_species_count=peak_count,
        entering_species_count=entering_count,
        ai_briefing=briefing,
        detections=detection_outs,
    )


@router.post("/batch/run-detection", response_model=BatchDetectionResponse)
async def trigger_batch_detection(
    target_date: Optional[str] = Query(
        None, description="분석 기준일 (YYYY-MM-DD, 미지정 시 최신일)"
    ),
    db: AsyncSession = Depends(get_db),
):
    result = await run_daily_seasonal_detection(db, target_date=target_date)
    return BatchDetectionResponse(**result)
