from typing import Optional

from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AuctionRecord, CategoryType, FarmDirect, SeasonalDetectionLog
from app.services.detector import resolve_target_date


def _is_origin_match(origin_a: str, origin_b: str) -> bool:
    if not origin_a or not origin_b:
        return False
    a = origin_a.strip()
    b = origin_b.strip()
    if a == b or a in b or b in a:
        return True
    tokens_a = {t for t in a.split() if len(t) >= 2}
    tokens_b = {t for t in b.split() if len(t) >= 2}
    return bool(tokens_a & tokens_b)


async def trace_top_origin(
    db: AsyncSession,
    item_name: str,
    category_type: Optional[str] = None,
    target_date: Optional[str] = None,
) -> dict:
    """
    전국 도매시장 경매 빅데이터(AuctionRecord)의 산지(origin_region)별 반입량을 집계하여
    해당 품목의 1위 산지(Top Origin Region)와 전국 출하 비중(%)을 역추적한다.
    """
    clean_item = item_name.strip()
    resolved_date = await resolve_target_date(db, target_date)

    stmt = (
        select(
            AuctionRecord.origin_region,
            func.sum(AuctionRecord.volume_kg).label("total_vol"),
        )
        .where(
            AuctionRecord.item_name == clean_item,
            AuctionRecord.auction_date == resolved_date,
            AuctionRecord.origin_region != "",
        )
        .group_by(AuctionRecord.origin_region)
        .order_by(desc("total_vol"))
    )
    if category_type:
        stmt = stmt.where(AuctionRecord.category_type == category_type)

    rows = (await db.execute(stmt)).all()

    if not rows:
        fallback_stmt = (
            select(
                AuctionRecord.origin_region,
                func.sum(AuctionRecord.volume_kg).label("total_vol"),
            )
            .where(
                AuctionRecord.item_name == clean_item,
                AuctionRecord.origin_region != "",
            )
            .group_by(AuctionRecord.origin_region)
            .order_by(desc("total_vol"))
        )
        if category_type:
            fallback_stmt = fallback_stmt.where(
                AuctionRecord.category_type == category_type
            )
        rows = (await db.execute(fallback_stmt)).all()

    total_vol = sum(float(r.total_vol) for r in rows) if rows else 0.0
    breakdown: list[dict] = []
    for r in rows:
        vol = float(r.total_vol)
        share_pct = round((vol / total_vol) * 100.0, 1) if total_vol > 0 else 0.0
        breakdown.append(
            {
                "origin_region": r.origin_region,
                "volume_kg": round(vol, 1),
                "share_pct": share_pct,
            }
        )

    top_region = breakdown[0]["origin_region"] if breakdown else ""
    top_share = breakdown[0]["share_pct"] if breakdown else 0.0

    return {
        "item_name": clean_item,
        "target_date": resolved_date,
        "total_national_volume_kg": round(total_vol, 1),
        "top_origin": top_region,
        "origin_share": top_share,
        "origin_breakdown": breakdown[:5],
    }


async def get_direct_farms_by_item(
    db: AsyncSession,
    item_name: str,
    category_type: Optional[str] = None,
    market_id: Optional[int] = None,
) -> Optional[dict]:
    clean_item = item_name.strip()
    clean_cat = (
        category_type.strip().upper()
        if category_type and category_type.strip() and category_type.strip().upper() != "ALL"
        else None
    )

    farm_stmt = select(FarmDirect).where(FarmDirect.item_name == clean_item)
    if clean_cat:
        farm_stmt = farm_stmt.where(FarmDirect.category_type == clean_cat)
    farms = list((await db.scalars(farm_stmt)).all())

    if not farms and clean_cat:
        # Fallback if item queried without exact category match
        farms = list(
            (await db.scalars(select(FarmDirect).where(FarmDirect.item_name == clean_item))).all()
        )

    inferred_cat = clean_cat or (
        farms[0].category_type if farms else CategoryType.SEAFOOD.value
    )
    origin_info = await trace_top_origin(db, clean_item, category_type=clean_cat)
    top_region = origin_info["top_origin"] or (farms[0].origin_region if farms else "")
    origin_share = origin_info["origin_share"] or (100.0 if farms else 0.0)

    if not farms and not origin_info["origin_breakdown"]:
        return None

    # Resolve seasonal detection context for badge / surge metadata
    det_stmt = select(SeasonalDetectionLog).where(
        SeasonalDetectionLog.item_name == clean_item,
        SeasonalDetectionLog.date == origin_info["target_date"],
    )
    if clean_cat:
        det_stmt = det_stmt.where(SeasonalDetectionLog.category_type == clean_cat)
    if market_id is not None:
        det_stmt = det_stmt.where(SeasonalDetectionLog.market_id == market_id)
    det_stmt = det_stmt.order_by(desc(SeasonalDetectionLog.surge_ratio)).limit(1)
    det = await db.scalar(det_stmt)
    if not det and market_id is not None:
        det = await db.scalar(
            select(SeasonalDetectionLog)
            .where(
                SeasonalDetectionLog.item_name == clean_item,
                SeasonalDetectionLog.date == origin_info["target_date"],
            )
            .order_by(desc(SeasonalDetectionLog.surge_ratio))
            .limit(1)
        )

    sorted_farms = sorted(
        farms,
        key=lambda f: (
            0 if _is_origin_match(f.origin_region, top_region) else 1,
            f.direct_price,
            f.id,
        ),
    )

    farm_items: list[dict] = []
    for f in sorted_farms:
        saving = max(0, int(f.market_retail_price) - int(f.direct_price))
        saving_pct = (
            round((saving / f.market_retail_price) * 100.0, 1)
            if f.market_retail_price > 0
            else 0.0
        )
        farm_items.append(
            {
                "id": f.id,
                "category_type": f.category_type,
                "item_name": f.item_name,
                "origin_region": f.origin_region,
                "farmer_name": f.farmer_name,
                "story": f.story,
                "direct_price": f.direct_price,
                "market_retail_price": f.market_retail_price,
                "consumer_saving": saving,
                "saving_rate_pct": saving_pct,
                "unit_label": f.unit_label,
                "farmer_income_increase_rate": f.farmer_income_increase_rate,
                "carbon_reduction_rate": f.carbon_reduction_rate,
                "order_url": f.order_url,
                "harvest_date": f.harvest_date,
                "is_top_origin_match": _is_origin_match(f.origin_region, top_region),
            }
        )

    lead = farm_items[0] if farm_items else None
    formatted_top_origin = (
        f"{top_region} (전국 출하량의 {origin_share:.1f}% 집중)"
        if top_region and origin_share > 0
        else (top_region or "산지 확인 중")
    )

    return {
        "item_name": clean_item,
        "category_type": lead["category_type"] if lead else inferred_cat,
        "top_origin": formatted_top_origin,
        "top_origin_region": top_region,
        "origin_share": origin_share,
        "total_national_volume_kg": origin_info["total_national_volume_kg"],
        "seasonal_status": det.seasonal_status if det else None,
        "surge_ratio": det.surge_ratio if det else None,
        "farmer_name": lead["farmer_name"] if lead else "",
        "direct_price": lead["direct_price"] if lead else 0,
        "market_retail_price": lead["market_retail_price"] if lead else 0,
        "consumer_saving": lead["consumer_saving"] if lead else 0,
        "saving_rate_pct": lead["saving_rate_pct"] if lead else 0.0,
        "unit_label": lead["unit_label"] if lead else "",
        "farmer_income_increase_rate": (
            lead["farmer_income_increase_rate"] if lead else "0%"
        ),
        "carbon_reduction_rate": lead["carbon_reduction_rate"] if lead else "0%",
        "story": lead["story"] if lead else "",
        "order_url": lead["order_url"] if lead else "https://smartstore.naver.com",
        "harvest_date": lead["harvest_date"] if lead else origin_info["target_date"],
        "has_direct_farm": bool(lead),
        "origin_breakdown": origin_info["origin_breakdown"],
        "farms": farm_items,
    }
