import re
from typing import Optional

from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import CategoryType, Market, Restaurant, SeasonalDetectionLog
from app.services.detector import STATUS_ENTERING, STATUS_PEAK


def _parse_item_tokens(target_item: str) -> list[str]:
    return [
        token.strip()
        for token in re.split(r"[,/·|]+", target_item)
        if token.strip()
    ]


def _matches_item(target_item: str, query_item: str) -> bool:
    tokens = _parse_item_tokens(target_item)
    target = query_item.strip()
    return any(target == t or target in t or t in target for t in tokens)


async def recommend_places(
    db: AsyncSession,
    market_id: int,
    category: Optional[str] = None,
    item_name: Optional[str] = None,
    max_distance_km: float = 3.0,
) -> Optional[dict]:
    market = await db.get(Market, market_id)
    if not market:
        return None

    clean_cat = (
        category.strip().upper()
        if category and category.strip() and category.strip().upper() != "ALL"
        else None
    )

    latest_date = await db.scalar(
        select(SeasonalDetectionLog.date)
        .where(SeasonalDetectionLog.market_id == market_id)
        .order_by(desc(SeasonalDetectionLog.date))
        .limit(1)
    )

    detections: list[SeasonalDetectionLog] = []
    if latest_date:
        det_stmt = select(SeasonalDetectionLog).where(
            SeasonalDetectionLog.market_id == market_id,
            SeasonalDetectionLog.date == latest_date,
        )
        if clean_cat:
            det_stmt = det_stmt.where(SeasonalDetectionLog.category_type == clean_cat)
        det_stmt = det_stmt.order_by(desc(SeasonalDetectionLog.surge_ratio))
        detections = list((await db.scalars(det_stmt)).all())

    detection_by_item = {d.item_name: d for d in detections}
    peak_detections = [d for d in detections if d.seasonal_status == STATUS_PEAK]
    entering_detections = [d for d in detections if d.seasonal_status == STATUS_ENTERING]
    active_peak_items = [d.item_name for d in peak_detections]

    place_stmt = select(Restaurant).where(
        Restaurant.market_id == market_id,
        Restaurant.distance_from_market_km <= max_distance_km,
    )
    if clean_cat:
        place_stmt = place_stmt.where(Restaurant.category_type == clean_cat)

    all_places = list((await db.scalars(place_stmt)).all())

    clean_item = (
        item_name.strip()
        if item_name and item_name.strip() and item_name.strip().upper() != "ALL"
        else None
    )

    ranked_items: list[tuple[tuple, dict]] = []

    for place in all_places:
        tokens = _parse_item_tokens(place.target_item)
        cat_emoji = (
            "🍓"
            if place.category_type == CategoryType.FRUIT.value
            else "🥬"
            if place.category_type == CategoryType.VEGETABLE.value
            else "🐟"
        )

        if clean_item:
            if not _matches_item(place.target_item, clean_item):
                continue

            matched_det = detection_by_item.get(clean_item)
            if not matched_det:
                for tok in tokens:
                    if (clean_item in tok or tok in clean_item) and tok in detection_by_item:
                        matched_det = detection_by_item[tok]
                        break

            is_peak = matched_det is not None and matched_det.seasonal_status in (
                STATUS_PEAK,
                STATUS_ENTERING,
            )
            if matched_det and matched_det.seasonal_status == STATUS_PEAK:
                match_label = f"🔥 오늘 들어온 {clean_item} 제철 절정 취급점"
            elif matched_det and matched_det.seasonal_status == STATUS_ENTERING:
                match_label = f"🌱 오늘 들어온 {clean_item} 제철 진입 취급점"
            else:
                match_label = f"{cat_emoji} {clean_item} 전문 취급점"

            sort_key = (
                0 if is_peak else 1,
                -place.rating,
                place.distance_from_market_km,
                place.id,
            )
            matched_item_name = matched_det.item_name if matched_det else clean_item
        else:
            best_det: Optional[SeasonalDetectionLog] = None
            best_tier = 2

            for det in detections:
                if _matches_item(place.target_item, det.item_name):
                    if det.seasonal_status == STATUS_PEAK:
                        tier = 0
                    elif det.seasonal_status == STATUS_ENTERING:
                        tier = 1
                    else:
                        tier = 2

                    if best_det is None or tier < best_tier or (
                        tier == best_tier and det.surge_ratio > best_det.surge_ratio
                    ):
                        best_det = det
                        best_tier = tier

            matched_det = best_det
            is_peak = best_tier in (0, 1)
            matched_item_name = (
                matched_det.item_name if matched_det else (tokens[0] if tokens else None)
            )

            if best_tier == 0 and matched_det:
                match_label = f"🔥 오늘 들어온 {matched_det.item_name} 취급점"
            elif best_tier == 1 and matched_det:
                match_label = f"🌱 제철 진입 {matched_det.item_name} 취급점"
            else:
                match_label = f"{cat_emoji} 시장 인근 추천 맛집"

            sort_key = (
                best_tier,
                -place.rating,
                place.distance_from_market_km,
                -(matched_det.surge_ratio if matched_det else 0.0),
                place.id,
            )

        distance_m = int(round(place.distance_from_market_km * 1000))
        walk_minutes = max(1, int(round(distance_m / 67.0)))

        payload = {
            "id": place.id,
            "name": place.name,
            "market_id": place.market_id,
            "category_type": place.category_type,
            "category": place.category,
            "target_item": place.target_item,
            "signature_seafood": place.target_item,
            "signature_menu": place.signature_menu,
            "lat": place.lat,
            "lon": place.lon,
            "address": place.address,
            "phone": place.phone,
            "rating": place.rating,
            "distance_from_market_km": round(place.distance_from_market_km, 2),
            "distance_m": distance_m,
            "walk_minutes": walk_minutes,
            "is_seasonal_match": is_peak,
            "match_rank_label": match_label,
            "matched_item": matched_item_name,
            "matched_species": matched_item_name,
            "seasonal_status": matched_det.seasonal_status if matched_det else None,
            "surge_ratio": matched_det.surge_ratio if matched_det else None,
            "today_price_per_kg": matched_det.today_price_per_kg if matched_det else None,
            "price_trend": matched_det.price_trend if matched_det else None,
        }
        ranked_items.append((sort_key, payload))

    ranked_items.sort(key=lambda item: item[0])
    places_out = [item[1] for item in ranked_items]

    return {
        "market_id": market.market_id,
        "market_name": market.market_name,
        "category_type": clean_cat or "ALL",
        "filter_item": clean_item,
        "active_peak_items": active_peak_items
        or [d.item_name for d in entering_detections],
        "total_count": len(places_out),
        "places": places_out,
        "restaurants": places_out,
    }


# Backward-compatible alias
recommend_restaurants = recommend_places
