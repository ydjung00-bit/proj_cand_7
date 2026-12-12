from typing import Optional

from django.db.models import Sum

from table_core.models import (
    AuctionRecord,
    CategoryType,
    FarmDirect,
    LocalPlace,
    Market,
    MarketType,
    SeasonalPrediction,
)
from table_core.services.predictor import resolve_latest_auction_date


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


def trace_top_origin(
    item_name: str,
    category_type: Optional[str] = None,
    target_date=None,
) -> dict:
    clean_item = item_name.strip()
    resolved_date = resolve_latest_auction_date(target_date)

    qs = AuctionRecord.objects.filter(
        item_name=clean_item,
        auction_date=resolved_date,
        is_outlier=False,
    ).exclude(origin_region="")
    if category_type and category_type.upper() != "ALL":
        qs = qs.filter(category_type=category_type.upper())

    rows = list(
        qs.values("origin_region")
        .annotate(total_vol=Sum("volume_kg"))
        .order_by("-total_vol")
    )

    if not rows:
        fallback_qs = AuctionRecord.objects.filter(
            item_name=clean_item, is_outlier=False
        ).exclude(origin_region="")
        if category_type and category_type.upper() != "ALL":
            fallback_qs = fallback_qs.filter(category_type=category_type.upper())
        rows = list(
            fallback_qs.values("origin_region")
            .annotate(total_vol=Sum("volume_kg"))
            .order_by("-total_vol")
        )

    total_vol = sum(float(r["total_vol"] or 0.0) for r in rows)
    breakdown = []
    for r in rows:
        vol = float(r["total_vol"] or 0.0)
        share_pct = round((vol / total_vol) * 100.0, 1) if total_vol > 0 else 0.0
        breakdown.append(
            {
                "origin_region": r["origin_region"],
                "volume_kg": round(vol, 1),
                "share_pct": share_pct,
            }
        )

    top_region = breakdown[0]["origin_region"] if breakdown else ""
    top_share = breakdown[0]["share_pct"] if breakdown else 0.0

    return {
        "item_name": clean_item,
        "target_date": resolved_date.isoformat(),
        "total_national_volume_kg": round(total_vol, 1),
        "top_origin": top_region,
        "origin_share": top_share,
        "origin_breakdown": breakdown[:5],
    }


def get_d2c_origin_match(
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

    farms_qs = FarmDirect.objects.filter(item_name=clean_item)
    if clean_cat:
        farms_qs = farms_qs.filter(category_type=clean_cat)
    farms = list(farms_qs)
    if not farms and clean_cat:
        farms = list(FarmDirect.objects.filter(item_name=clean_item))

    inferred_cat = clean_cat or (farms[0].category_type if farms else CategoryType.SEAFOOD)
    origin_info = trace_top_origin(clean_item, category_type=clean_cat)
    top_region = origin_info["top_origin"] or (farms[0].origin_region if farms else "")
    origin_share = origin_info["origin_share"] or (100.0 if farms else 0.0)

    if not farms and not origin_info["origin_breakdown"]:
        return None

    pred_qs = SeasonalPrediction.objects.filter(item_name=clean_item, day_offset=0)
    if clean_cat:
        pred_qs = pred_qs.filter(category_type=clean_cat)
    if market_id is not None:
        pred_qs = pred_qs.filter(market_id=market_id)
    pred = pred_qs.order_by("-surge_ratio").first()
    if not pred and market_id is not None:
        pred = (
            SeasonalPrediction.objects.filter(item_name=clean_item, day_offset=0)
            .order_by("-surge_ratio")
            .first()
        )

    sorted_farms = sorted(
        farms,
        key=lambda f: (
            0 if _is_origin_match(f.origin_region, top_region) else 1,
            f.direct_price,
            f.id,
        ),
    )

    farm_items = []
    for f in sorted_farms:
        saving = max(0, int(f.retail_market_price) - int(f.direct_price))
        saving_pct = (
            round((saving / f.retail_market_price) * 100.0, 1)
            if f.retail_market_price > 0
            else 0.0
        )
        farm_items.append(
            {
                "id": f.id,
                "category_type": f.category_type,
                "item_name": f.item_name,
                "origin_region": f.origin_region,
                "producer_name": f.producer_name,
                "farmer_name": f.producer_name,
                "story": f.story,
                "direct_price": f.direct_price,
                "retail_market_price": f.retail_market_price,
                "market_retail_price": f.retail_market_price,
                "consumer_saving": saving,
                "saving_rate_pct": saving_pct,
                "unit_label": f.unit_label,
                "income_boost_rate": f.income_boost_rate,
                "carbon_cut_rate": f.carbon_cut_rate,
                "farmer_income_increase_rate": f"{f.income_boost_rate}%",
                "carbon_reduction_rate": f"{f.carbon_cut_rate}%",
                "order_url": f.order_url,
                "harvest_date": f.harvest_date.isoformat(),
                "is_top_origin_match": _is_origin_match(f.origin_region, top_region),
            }
        )

    lead = farm_items[0] if farm_items else None
    formatted_top_origin = (
        f"{top_region} (출하 점유율 {origin_share:.1f}%)"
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
        "seasonal_status": pred.seasonal_status if pred else None,
        "surge_ratio": pred.surge_ratio if pred else None,
        "producer_name": lead["producer_name"] if lead else "",
        "farmer_name": lead["farmer_name"] if lead else "",
        "direct_price": lead["direct_price"] if lead else 0,
        "retail_market_price": lead["retail_market_price"] if lead else 0,
        "market_retail_price": lead["market_retail_price"] if lead else 0,
        "consumer_saving": lead["consumer_saving"] if lead else 0,
        "saving_rate_pct": lead["saving_rate_pct"] if lead else 0.0,
        "unit_label": lead["unit_label"] if lead else "",
        "income_boost_rate": lead["income_boost_rate"] if lead else 0,
        "carbon_cut_rate": lead["carbon_cut_rate"] if lead else 0,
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


def _category_fallback_order(market_type: str) -> str:
    if market_type == MarketType.AGRI:
        return CategoryType.VEGETABLE
    return CategoryType.SEAFOOD


def recommend_local_places(
    market_id: int,
    category: Optional[str] = None,
    item_name: Optional[str] = None,
) -> Optional[dict]:
    market = Market.objects.filter(id=market_id).first()
    if not market:
        return None

    clean_cat = (
        category.strip().upper()
        if category and category.strip() and category.strip().upper() != "ALL"
        else None
    )
    active_cat = clean_cat or _category_fallback_order(market.market_type)

    pred_qs = SeasonalPrediction.objects.filter(market_id=market_id, day_offset=0)
    if clean_cat:
        pred_qs = pred_qs.filter(category_type=clean_cat)
    preds = list(pred_qs)
    pred_map = {p.item_name: p for p in preds}

    active_peak_items = [
        p.item_name for p in sorted(preds, key=lambda x: -x.surge_ratio) if p.is_peak_season
    ]
    if not active_peak_items:
        active_peak_items = [
            p.item_name
            for p in sorted(preds, key=lambda x: -x.surge_ratio)
            if p.surge_ratio >= 150.0
        ]

    places_qs = LocalPlace.objects.filter(
        market_id=market_id,
        distance_from_market_km__lte=10.0,
    )
    if clean_cat:
        places_qs = places_qs.filter(category_type=clean_cat)

    clean_item = item_name.strip() if item_name and item_name.strip() else None
    if clean_item:
        filtered = [
            pl
            for pl in places_qs
            if clean_item in pl.target_item or clean_item in pl.signature_menu
        ]
    else:
        filtered = list(places_qs)

    items_out = []
    for pl in filtered:
        pred = pred_map.get(pl.target_item)
        matched_name = pl.target_item
        if not pred and clean_item and clean_item in pred_map:
            pred = pred_map[clean_item]
            matched_name = clean_item

        is_seasonal = bool(pred and (pred.is_peak_season or pred.surge_ratio >= 150.0))
        if is_seasonal and pred:
            rank_label = (
                f"🔥 오늘 들어온 {matched_name} 제철 절정 취급점"
                if pred.is_peak_season
                else f"🌱 제철 {matched_name} 추천 매장"
            )
        elif pl.category_type == CategoryType.FRUIT:
            rank_label = "🍓 시장 인근 디저트·과일 핫플"
        elif pl.category_type == CategoryType.VEGETABLE:
            rank_label = "🥬 시장 인근 로컬 채소 맛집"
        else:
            rank_label = "🐟 시장 인근 생생 해산물 식당"

        dist_m = int(round(pl.distance_from_market_km * 1000))
        walk_min = max(1, int(round(dist_m / 67.0)))

        items_out.append(
            {
                "id": pl.id,
                "name": pl.name,
                "market_id": pl.market_id,
                "category_type": pl.category_type,
                "category": pl.place_category,
                "place_category": pl.place_category,
                "target_item": pl.target_item,
                "signature_seafood": pl.target_item,
                "signature_menu": pl.signature_menu,
                "lat": pl.lat,
                "lon": pl.lon,
                "address": pl.address,
                "phone": pl.phone,
                "rating": pl.rating,
                "distance_from_market_km": round(pl.distance_from_market_km, 2),
                "distance_m": dist_m,
                "walk_minutes": walk_min,
                "is_seasonal_match": is_seasonal,
                "match_rank_label": rank_label,
                "matched_item": matched_name,
                "matched_species": matched_name,
                "seasonal_status": pred.seasonal_status if pred else None,
                "surge_ratio": pred.surge_ratio if pred else None,
                "today_price_per_kg": pred.predicted_price_per_kg if pred else None,
                "price_trend": pred.price_trend if pred else None,
            }
        )

    items_out.sort(
        key=lambda r: (
            0 if r["is_seasonal_match"] else 1,
            -(r["surge_ratio"] or 0.0),
            -r["rating"],
            r["distance_from_market_km"],
        )
    )

    return {
        "market_id": market.id,
        "market_name": market.name,
        "category_type": active_cat if clean_cat else None,
        "filter_item": clean_item,
        "active_peak_items": active_peak_items,
        "total_count": len(items_out),
        "places": items_out,
        "restaurants": items_out,
    }
