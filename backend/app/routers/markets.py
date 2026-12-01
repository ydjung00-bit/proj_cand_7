from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import CategoryType, Market, MarketType, SeasonalDetectionLog
from app.schemas import MarketOut

router = APIRouter(prefix="/api", tags=["Markets"])


def _supported_cats_for_market_type(market_type: str) -> list[str]:
    if market_type == MarketType.ALL.value:
        return [
            CategoryType.SEAFOOD.value,
            CategoryType.VEGETABLE.value,
            CategoryType.FRUIT.value,
        ]
    if market_type == MarketType.AGRI.value:
        return [
            CategoryType.VEGETABLE.value,
            CategoryType.FRUIT.value,
        ]
    return [CategoryType.SEAFOOD.value]


@router.get("/markets", response_model=list[MarketOut])
async def list_markets(
    category: Optional[str] = Query(
        None, description="카테고리 필터 (SEAFOOD | VEGETABLE | FRUIT | ALL)"
    ),
    db: AsyncSession = Depends(get_db),
):
    clean_cat = (
        category.strip().upper()
        if category and category.strip() and category.strip().upper() != "ALL"
        else None
    )

    stmt = select(Market).order_by(Market.market_id)
    if clean_cat == CategoryType.SEAFOOD.value:
        stmt = stmt.where(
            Market.market_type.in_([MarketType.SEAFOOD.value, MarketType.ALL.value])
        )
    elif clean_cat in (CategoryType.VEGETABLE.value, CategoryType.FRUIT.value):
        stmt = stmt.where(
            Market.market_type.in_([MarketType.AGRI.value, MarketType.ALL.value])
        )

    markets = list((await db.scalars(stmt)).all())
    latest_date = await db.scalar(select(func.max(SeasonalDetectionLog.date)))

    logs_by_market: dict[int, list[SeasonalDetectionLog]] = {}
    if latest_date:
        log_stmt = (
            select(SeasonalDetectionLog)
            .where(SeasonalDetectionLog.date == latest_date)
            .order_by(desc(SeasonalDetectionLog.surge_ratio))
        )
        if clean_cat:
            log_stmt = log_stmt.where(SeasonalDetectionLog.category_type == clean_cat)
        logs = list((await db.scalars(log_stmt)).all())
        for log in logs:
            logs_by_market.setdefault(log.market_id, []).append(log)

    result: list[MarketOut] = []
    for m in markets:
        m_logs = logs_by_market.get(m.market_id, [])
        top_log = m_logs[0] if m_logs else None
        total_vol = round(sum(l.today_volume_kg for l in m_logs), 1) if m_logs else None
        result.append(
            MarketOut(
                market_id=m.market_id,
                market_name=m.market_name,
                short_name=m.short_name,
                market_type=m.market_type,
                region=m.region,
                address=m.address,
                lat=m.lat,
                lon=m.lon,
                supported_categories=_supported_cats_for_market_type(m.market_type),
                top_peak_item=top_log.item_name if top_log else None,
                top_peak_species=top_log.item_name if top_log else None,
                top_surge_ratio=top_log.surge_ratio if top_log else None,
                total_today_volume_kg=total_vol,
            )
        )
    return result
