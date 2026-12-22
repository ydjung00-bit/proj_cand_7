from datetime import date, datetime, timedelta
import logging
import os
import threading
from typing import Optional

from django.core.cache import cache
from django.core.management import call_command
from django.db.models import Count, F, FloatField, Max, Sum
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from table_core.models import (
    AuctionRecord,
    CategoryType,
    FarmDirect,
    LocalPlace,
    Market,
    MarketType,
    PairingRecipeLog,
    SeasonalPrediction,
)
from table_core.serializers import LlmRecipeRequestSerializer
from table_core.services.llm_curator import (
    generate_pairing_recipe,
    generate_seasonal_briefing,
)
from table_core.services.origin_matcher import (
    get_d2c_origin_match,
    recommend_local_places,
    trace_top_origin,
)
from table_core.services.predictor import (
    BASELINE_LABELS,
    STATUS_ENTERING,
    STATUS_NEW_SMALL,
    STATUS_PEAK,
    WEEKDAY_KO,
    classify_seasonal_status,
    resolve_latest_auction_date,
    run_forecast_pipeline,
)
from table_core.services.public_data_sync import sync_recent_public_data_safe

_SEED_LOCK = threading.Lock()
_AUTO_SYNC_LOCK = threading.Lock()
_LAST_AUTO_SYNC_DATE: Optional[date] = None
_logger = logging.getLogger(__name__)


def _trigger_daily_auto_sync_async() -> None:
    """When running locally on a new day with DATA_GO_KR_API_KEY, sync today's data in background."""
    global _LAST_AUTO_SYNC_DATE
    # Render free tier has 512MB RAM and 1 worker; avoid OOM/502 during user web requests.
    if os.environ.get("RENDER") or os.environ.get("AUTO_SYNC_ON_REQUEST", "").lower() == "false":
        return
    if not os.environ.get("DATA_GO_KR_API_KEY", "").strip():
        return
    today = date.today()
    if _LAST_AUTO_SYNC_DATE == today:
        return
    with _AUTO_SYNC_LOCK:
        if _LAST_AUTO_SYNC_DATE == today:
            return
        latest = resolve_latest_auction_date()
        if latest >= today:
            _LAST_AUTO_SYNC_DATE = today
            return
        _LAST_AUTO_SYNC_DATE = today

    def _worker():
        try:
            sync_recent_public_data_safe(days=2)
            run_forecast_pipeline()
        except Exception as exc:
            _logger.warning("일일 자동 공공데이터 동기화 실패: %s", exc)

    threading.Thread(target=_worker, daemon=True, name="daily-public-sync").start()


def ensure_agrisea_ready() -> None:
    """Thread-safe lazy bootstrap and daily auto-sync trigger."""
    if Market.objects.exists() and SeasonalPrediction.objects.exists():
        _trigger_daily_auto_sync_async()
        return
    with _SEED_LOCK:
        if not Market.objects.exists():
            if os.environ.get("DATABASE_URL", "").strip() or os.environ.get("DATA_GO_KR_API_KEY", "").strip():
                call_command("seed_agrisea", "--masters-only")
            else:
                call_command("seed_agrisea")
        elif not SeasonalPrediction.objects.exists() and AuctionRecord.objects.filter(is_outlier=False).exists():
            run_forecast_pipeline()
    _trigger_daily_auto_sync_async()


def _parse_int(val: Optional[str], default: Optional[int] = None) -> Optional[int]:
    if val is None or str(val).strip() == "":
        return default
    try:
        return int(str(val).strip())
    except ValueError:
        return default


def _build_market_payload(
    m: Market,
    top_pred: Optional[SeasonalPrediction | dict] = None,
    total_vol: Optional[float] = None,
) -> dict:
    if isinstance(top_pred, dict):
        top_item = top_pred.get("item_name")
        top_surge = top_pred.get("surge_ratio")
    elif top_pred is not None:
        top_item = top_pred.item_name
        top_surge = top_pred.surge_ratio
    else:
        top_item = None
        top_surge = None
    return {
        "id": m.id,
        "market_id": m.id,
        "name": m.name,
        "market_name": m.name,
        "short_name": m.short_name,
        "market_type": m.market_type,
        "region": m.region,
        "address": m.address,
        "lat": m.lat,
        "lon": m.lon,
        "supported_categories": m.supported_categories,
        "top_peak_item": top_item,
        "top_peak_species": top_item,
        "top_surge_ratio": top_surge,
        "total_today_volume_kg": total_vol,
    }


def _build_7d_forecast_payload(
    market: Market,
    active_cat: str,
    item_name: str,
    resolved_date: date,
    avg_30d_vol: float,
    avg_30d_price: float,
) -> dict:
    # 1) Load Today (D+0) + Future DL Forecasts (D+1..D+7) first so anchor_date matches series_date
    pred_rows = list(
        SeasonalPrediction.objects.filter(
            market_id=market.id,
            category_type=active_cat,
            item_name=item_name,
        ).order_by("day_offset")
    )
    anchor_date = pred_rows[0].target_date if pred_rows else resolved_date

    # 2) Recent 7 actual days (D-7 .. D-1 relative to anchor_date)
    hist_start = anchor_date - timedelta(days=7)
    hist_records = list(
        AuctionRecord.objects.filter(
            market_id=market.id,
            category_type=active_cat,
            item_name=item_name,
            auction_date__gte=hist_start,
            auction_date__lt=anchor_date,
            is_outlier=False,
        )
        .values("auction_date", "volume_kg", "avg_price_per_kg")
        .order_by("auction_date")
    )

    daily_hist: dict[date, list[float]] = {}
    for rec in hist_records:
        d = rec["auction_date"]
        acc = daily_hist.setdefault(d, [0.0, 0.0])
        vol = float(rec["volume_kg"])
        acc[0] += vol
        acc[1] += vol * float(rec["avg_price_per_kg"])

    points: list[dict] = []
    for day_diff in range(-7, 0):
        d = anchor_date + timedelta(days=day_diff)
        wd = WEEKDAY_KO[d.weekday()]
        if d in daily_hist:
            vol_sum, price_weighted = daily_hist[d]
            avg_p = (price_weighted / vol_sum) if vol_sum > 0 else avg_30d_price
            surge = round((vol_sum / max(avg_30d_vol, 1.0)) * 100.0, 1)
            st, pt = classify_seasonal_status(surge, avg_p, avg_30d_price)
            points.append(
                {
                    "day_offset": day_diff,
                    "label": f"{d.month}/{d.day}({wd})",
                    "short_label": f"D{day_diff}",
                    "date": d.isoformat(),
                    "is_forecast": False,
                    "predicted_volume_kg": round(vol_sum, 1),
                    "volume_kg": round(vol_sum, 1),
                    "predicted_price_per_kg": round(avg_p, -1),
                    "price_per_kg": round(avg_p, -1),
                    "surge_ratio": surge,
                    "seasonal_status": st,
                    "price_trend": pt,
                }
            )
        else:
            points.append(
                {
                    "day_offset": day_diff,
                    "label": f"{d.month}/{d.day}({wd})",
                    "short_label": f"D{day_diff}",
                    "date": d.isoformat(),
                    "is_forecast": False,
                    "predicted_volume_kg": None,
                    "volume_kg": None,
                    "predicted_price_per_kg": None,
                    "price_per_kg": None,
                    "surge_ratio": None,
                    "seasonal_status": None,
                    "price_trend": None,
                }
            )

    model_name = pred_rows[0].model_name if pred_rows else "MLPRegressor(64,32)-TimeSeries"
    optimal_comment = pred_rows[0].optimal_buy_comment if pred_rows else ""

    for pr in pred_rows:
        wd = WEEKDAY_KO[pr.target_date.weekday()]
        is_future = pr.day_offset > 0
        short_lbl = "오늘" if pr.day_offset == 0 else f"D+{pr.day_offset}"
        date_lbl = f"{pr.target_date.month}/{pr.target_date.day}({wd})"
        points.append(
            {
                "day_offset": pr.day_offset,
                "label": "오늘" if pr.day_offset == 0 else f"D+{pr.day_offset}({wd})",
                "short_label": short_lbl,
                "date_label": date_lbl,
                "date": pr.target_date.isoformat(),
                "is_forecast": is_future,
                "predicted_volume_kg": round(pr.predicted_volume_kg, 1),
                "volume_kg": round(pr.predicted_volume_kg, 1),
                "predicted_price_per_kg": round(pr.predicted_price_per_kg, -1),
                "price_per_kg": round(pr.predicted_price_per_kg, -1),
                "surge_ratio": pr.surge_ratio,
                "seasonal_status": pr.seasonal_status,
                "price_trend": pr.price_trend,
            }
        )

    origin_info = trace_top_origin(
        item_name, category_type=active_cat, target_date=anchor_date
    )

    future_only = [p for p in points if p["day_offset"] >= 0]
    peak_future = (
        max(future_only, key=lambda p: p["predicted_volume_kg"])
        if future_only
        else None
    )
    min_future_price = (
        min(p["predicted_price_per_kg"] for p in future_only)
        if future_only
        else avg_30d_price
    )

    return {
        "item_name": item_name,
        "category_type": active_cat,
        "origin_region": origin_info["top_origin"],
        "origin_share": origin_info["origin_share"],
        "model_name": model_name,
        "optimal_buy_comment": optimal_comment
        or f"{item_name} 향후 7일 AI 출하·단가 예측이 완료되었습니다.",
        "avg_30d_volume_kg": round(avg_30d_vol, 1),
        "avg_30d_price_per_kg": round(avg_30d_price, -1),
        "peak_day_label": peak_future["label"] if peak_future else "오늘",
        "peak_surge_ratio": peak_future["surge_ratio"] if peak_future else 100.0,
        "min_predicted_price_per_kg": round(min_future_price, -1),
        "points": points,
    }


@api_view(["GET"])
def health_check(request):
    if request.query_params.get("detailed") == "1":
        ensure_agrisea_ready()
        return Response(
            {
                "status": "ok",
                "service": "식탁의 바다와 대지 (AgriSea Table)",
                "framework": "Django + Django REST Framework",
                "dl_engine": "scikit-learn MLPRegressor(64,32) Time-Series",
                "markets": Market.objects.count(),
                "auction_records": AuctionRecord.objects.filter(is_outlier=False).count(),
                "auction_outliers_isolated": AuctionRecord.objects.filter(is_outlier=True).count(),
                "seasonal_predictions": SeasonalPrediction.objects.count(),
                "farm_directs": FarmDirect.objects.count(),
                "local_places": LocalPlace.objects.count(),
                "recipes_logged": PairingRecipeLog.objects.count(),
            }
        )
    return Response(
        {
            "status": "ok",
            "service": "식탁의 바다와 대지 (AgriSea Table)",
            "framework": "Django + Django REST Framework",
        }
    )


@api_view(["GET"])
def list_markets(request):
    ensure_agrisea_ready()
    raw_cat = request.query_params.get("category")
    clean_cat = (
        raw_cat.strip().upper()
        if raw_cat and raw_cat.strip() and raw_cat.strip().upper() != "ALL"
        else None
    )

    cache_key = f"markets_list:{clean_cat or 'ALL'}"
    cached_payload = cache.get(cache_key)
    if cached_payload is not None:
        return Response(cached_payload)

    qs = Market.objects.all().order_by("id")
    if clean_cat == CategoryType.SEAFOOD:
        qs = qs.filter(market_type__in=[MarketType.SEAFOOD, MarketType.ALL])
    elif clean_cat in (CategoryType.VEGETABLE, CategoryType.FRUIT):
        qs = qs.filter(market_type__in=[MarketType.AGRI, MarketType.ALL])

    markets = list(qs)

    pred_qs = (
        SeasonalPrediction.objects.filter(day_offset=0)
        .values(
            "market_id",
            "item_name",
            "seasonal_status",
            "surge_ratio",
            "predicted_volume_kg",
        )
        .order_by("-surge_ratio")
    )
    if clean_cat:
        pred_qs = pred_qs.filter(category_type=clean_cat)

    preds_by_market: dict[int, list[dict]] = {}
    for pred in pred_qs:
        preds_by_market.setdefault(pred["market_id"], []).append(pred)

    payload = []
    for m in markets:
        m_preds = preds_by_market.get(m.id, [])
        top_pred = next(
            (p for p in m_preds if p["seasonal_status"] != STATUS_NEW_SMALL),
            m_preds[0] if m_preds else None,
        )
        total_vol = (
            round(sum(p["predicted_volume_kg"] for p in m_preds), 1) if m_preds else None
        )
        payload.append(_build_market_payload(m, top_pred=top_pred, total_vol=total_vol))

    cache.set(cache_key, payload, timeout=300)
    return Response(payload)


@api_view(["GET"])
def seasonal_dashboard(request):
    ensure_agrisea_ready()
    market_id = _parse_int(request.query_params.get("market_id"), default=1)
    market = Market.objects.filter(id=market_id).first()
    if not market:
        return Response(
            {"detail": f"도매시장(id={market_id})을 찾을 수 없습니다."},
            status=status.HTTP_404_NOT_FOUND,
        )

    raw_cat = request.query_params.get("category")
    requested_cat = (
        raw_cat.strip().upper()
        if raw_cat and raw_cat.strip() and raw_cat.strip().upper() != "ALL"
        else None
    )
    supported_cats = market.supported_categories
    if requested_cat and requested_cat in supported_cats:
        active_cat = requested_cat
    else:
        active_cat = (
            CategoryType.VEGETABLE
            if market.market_type == MarketType.AGRI
            else CategoryType.SEAFOOD
        )

    dash_cache_key = f"seasonal_dashboard:{market.id}:{active_cat}"
    cached_dash = cache.get(dash_cache_key)
    if cached_dash is not None:
        return Response(cached_dash)

    d0_preds = list(
        SeasonalPrediction.objects.filter(
            market_id=market.id,
            category_type=active_cat,
            day_offset=0,
        ).order_by("-surge_ratio")
    )

    if not d0_preds:
        run_forecast_pipeline(market_ids=[market.id])
        dash_cache_key = f"seasonal_dashboard:{market.id}:{active_cat}"
    cached_dash = cache.get(dash_cache_key)
    if cached_dash is not None:
        return Response(cached_dash)

    d0_preds = list(
            SeasonalPrediction.objects.filter(
                market_id=market.id,
                category_type=active_cat,
                day_offset=0,
            ).order_by("-surge_ratio")
        )

    if not d0_preds:
        return Response(
            {"detail": "제철 탐지 및 예측 데이터가 존재하지 않습니다."},
            status=status.HTTP_404_NOT_FOUND,
        )

    ranked_d0 = [p for p in d0_preds if p.seasonal_status != STATUS_NEW_SMALL]
    resolved_date = max(p.target_date for p in (ranked_d0 or d0_preds))
    hist_start = resolved_date - timedelta(days=30)

    history_rows = list(
        AuctionRecord.objects.filter(
            market_id=market.id,
            category_type=active_cat,
            auction_date__gte=hist_start,
            auction_date__lte=resolved_date,
            is_outlier=False,
        )
        .values("item_name", "auction_date")
        .annotate(
            vol_sum=Sum("volume_kg"),
            rev_sum=Sum(F("volume_kg") * F("avg_price_per_kg"), output_field=FloatField()),
        )
        .order_by("auction_date")
    )

    chart_by_item: dict[str, list[dict]] = {}
    for row in history_rows:
        vol_sum = float(row["vol_sum"] or 0.0)
        rev_sum = float(row["rev_sum"] or 0.0)
        avg_p = (rev_sum / vol_sum) if vol_sum > 0 else 0.0
        chart_by_item.setdefault(row["item_name"], []).append(
            {
                "date": row["auction_date"].isoformat(),
                "volume_kg": round(vol_sum, 1),
                "avg_price_per_kg": round(avg_p, 0),
            }
        )

    detections_out: list[dict] = []
    small_or_new_out: list[dict] = []
    for p in d0_preds:
        price_change_pct = (
            round(
                ((p.predicted_price_per_kg - p.avg_30d_price_per_kg) / p.avg_30d_price_per_kg)
                * 100.0,
                1,
            )
            if p.avg_30d_price_per_kg > 0
            else 0.0
        )
        b_type = getattr(p, "baseline_type", "RECENT_90D") or "RECENT_90D"
        item_payload = {
            "id": p.id,
            "date": p.target_date.isoformat(),
            "market_id": p.market_id,
            "category_type": p.category_type,
            "item_name": p.item_name,
            "species_name": p.item_name,
            "today_volume_kg": round(p.predicted_volume_kg, 1),
            "avg_30d_volume_kg": round(p.avg_30d_volume_kg, 1),
            "today_price_per_kg": round(p.predicted_price_per_kg, -1),
            "avg_30d_price_per_kg": round(p.avg_30d_price_per_kg, -1),
            "price_change_pct": price_change_pct,
            "surge_ratio": p.surge_ratio,
            "baseline_type": b_type,
            "baseline_label": BASELINE_LABELS.get(b_type, "최근 90일 대비"),
            "seasonal_status": p.seasonal_status,
            "price_trend": p.price_trend,
            "optimal_buy_comment": p.optimal_buy_comment,
            "detected_at": p.generated_at.isoformat() if p.generated_at else "",
            "chart_history": chart_by_item.get(p.item_name, []),
        }
        if p.seasonal_status == STATUS_NEW_SMALL:
            small_or_new_out.append(item_payload)
        else:
            detections_out.append(item_payload)

    total_today_vol = round(sum(d["today_volume_kg"] for d in detections_out), 1)
    total_avg_vol = round(sum(d["avg_30d_volume_kg"] for d in detections_out), 1)
    overall_surge = (
        round((total_today_vol / total_avg_vol) * 100.0, 1)
        if total_avg_vol > 0
        else 100.0
    )
    peak_count = sum(1 for d in detections_out if d["seasonal_status"] == STATUS_PEAK)
    entering_count = sum(
        1 for d in detections_out if d["seasonal_status"] == STATUS_ENTERING
    )

    all_d0_out = detections_out + small_or_new_out
    requested_item = request.query_params.get("item_name")
    selected_det = None
    if requested_item and requested_item.strip():
        clean_req = requested_item.strip()
        selected_det = next(
            (d for d in all_d0_out if d["item_name"] == clean_req), None
        )
    if selected_det is None:
        selected_det = detections_out[0] if detections_out else small_or_new_out[0]

    forecast_7d = _build_7d_forecast_payload(
        market=market,
        active_cat=active_cat,
        item_name=selected_det["item_name"],
        resolved_date=resolved_date,
        avg_30d_vol=selected_det["avg_30d_volume_kg"],
        avg_30d_price=selected_det["avg_30d_price_per_kg"],
    )
    forecast_7d["baseline_type"] = selected_det.get("baseline_type", "RECENT_90D")
    forecast_7d["baseline_label"] = selected_det.get("baseline_label", "최근 90일 대비")

    top_det = detections_out[0] if detections_out else small_or_new_out[0]
    top_origin_info = trace_top_origin(
        top_det["item_name"], category_type=active_cat, target_date=resolved_date
    )

    briefing = generate_seasonal_briefing(
        market_name=market.name,
        category_type=active_cat,
        detections=detections_out or small_or_new_out,
        total_today_vol=total_today_vol,
        total_avg_vol=total_avg_vol,
        top_origin_region=top_origin_info["top_origin"],
        origin_share=top_origin_info["origin_share"],
        optimal_buy_comment=forecast_7d["optimal_buy_comment"],
    )

    top_ranked_pred = next(
        (p for p in d0_preds if p.seasonal_status != STATUS_NEW_SMALL),
        d0_preds[0],
    )
    market_out = _build_market_payload(
        market, top_pred=top_ranked_pred, total_vol=total_today_vol
    )

    dash_payload = {
        "market": market_out,
        "category_type": active_cat,
        "date": resolved_date.isoformat(),
        "detected_at": top_det["detected_at"],
        "total_today_volume_kg": total_today_vol,
        "total_avg_30d_volume_kg": total_avg_vol,
        "overall_surge_ratio": overall_surge,
        "peak_count": peak_count,
        "entering_count": entering_count,
        "peak_species_count": peak_count,
        "entering_species_count": entering_count,
        "ai_briefing": briefing,
        "llm_briefing": briefing,
        "detections": detections_out,
        "small_or_new_items": small_or_new_out,
        "forecast_7d": forecast_7d,
    }
    cache.set(dash_cache_key, dash_payload, timeout=300)
    return Response(dash_payload)


@api_view(["GET"])
def d2c_origin_match(request):
    ensure_agrisea_ready()
    item_name = request.query_params.get("item_name", "").strip()
    if not item_name:
        return Response(
            {"detail": "품목명(item_name) 쿼리 파라미터가 필요합니다."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    category = request.query_params.get("category")
    market_id = _parse_int(request.query_params.get("market_id"))

    result = get_d2c_origin_match(
        item_name=item_name,
        category_type=category,
        market_id=market_id,
    )
    if not result:
        return Response(
            {"detail": f"'{item_name}' 품목에 대한 산지 역추적 또는 농가 정보가 없습니다."},
            status=status.HTTP_404_NOT_FOUND,
        )
    return Response(result)


@api_view(["GET"])
def places_recommend(request):
    ensure_agrisea_ready()
    market_id = _parse_int(request.query_params.get("market_id"), default=1)
    category = request.query_params.get("category")
    item_name = request.query_params.get("item_name")

    result = recommend_local_places(
        market_id=market_id,
        category=category,
        item_name=item_name,
    )
    if not result:
        return Response(
            {"detail": f"도매시장(id={market_id})을 찾을 수 없습니다."},
            status=status.HTTP_404_NOT_FOUND,
        )
    return Response(result)


@api_view(["POST"])
def llm_recipe_view(request):
    ensure_agrisea_ready()
    serializer = LlmRecipeRequestSerializer(data=request.data)
    if not serializer.is_valid():
        return Response(
            {"detail": "입력값이 올바르지 않습니다.", "errors": serializer.errors},
            status=status.HTTP_400_BAD_REQUEST,
        )

    v = serializer.validated_data
    item_name = v["item_name"].strip()
    origin_region = v.get("origin_region", "").strip()
    cat = v.get("category_type", "").strip().upper()
    style = v.get("style", "home")
    market_name = v.get("market_name", "").strip()
    market_id = v.get("market_id")

    if not origin_region:
        origin_info = trace_top_origin(item_name, category_type=cat or None)
        origin_region = origin_info.get("top_origin", "")

    if not market_name and market_id:
        mkt = Market.objects.filter(id=market_id).first()
        if mkt:
            market_name = mkt.name

    recipe_payload = generate_pairing_recipe(
        item_name=item_name,
        origin_region=origin_region,
        style=style,
        category_type=cat,
        market_name=market_name,
        save_to_db=True,
    )
    return Response(recipe_payload, status=status.HTTP_200_OK)


@api_view(["GET"])
def forecast_price_trends(request):
    """Return 30-day actual daily price trend + 7-day DL predicted price curve for a market & item."""
    ensure_agrisea_ready()

    category_param = (request.query_params.get("category") or "SEAFOOD").strip().upper()
    if category_param not in (CategoryType.SEAFOOD, CategoryType.VEGETABLE, CategoryType.FRUIT):
        category_param = CategoryType.SEAFOOD

    market_id = _parse_int(request.query_params.get("market_id"))
    if market_id:
        market = Market.objects.filter(id=market_id).first()
    else:
        allowed_types = (
            [MarketType.SEAFOOD, MarketType.ALL]
            if category_param == CategoryType.SEAFOOD
            else [MarketType.AGRI, MarketType.ALL]
        )
        market = Market.objects.filter(market_type__in=allowed_types).order_by("id").first()

    if not market:
        return Response({"detail": "시장을 찾을 수 없습니다."}, status=status.HTTP_404_NOT_FOUND)

    days = min(max(_parse_int(request.query_params.get("days"), 30) or 30, 7), 365)
    resolved_date = resolve_latest_auction_date()

    d0_preds = list(
        SeasonalPrediction.objects.filter(
            market_id=market.id,
            category_type=category_param,
            day_offset=0,
        ).order_by("-surge_ratio")
    )
    if not d0_preds:
        d0_preds = list(
            SeasonalPrediction.objects.filter(
                market_id=market.id,
                day_offset=0,
            ).order_by("-surge_ratio")
        )
        if d0_preds:
            category_param = d0_preds[0].category_type

    record_days_map = {
        row["item_name"]: row["cnt"]
        for row in AuctionRecord.objects.filter(
            market_id=market.id,
            category_type=category_param,
            is_outlier=False,
        )
        .values("item_name")
        .annotate(cnt=Count("auction_date", distinct=True))
    }

    requested_item = (request.query_params.get("item_name") or "").strip()
    selected_pred = next((p for p in d0_preds if p.item_name == requested_item), None)
    if not selected_pred and d0_preds:
        # When no item is explicitly requested, prefer an item with >=5 actual trading days
        selected_pred = next(
            (p for p in d0_preds if record_days_map.get(p.item_name, 0) >= 5),
            None,
        ) or max(d0_preds, key=lambda p: (record_days_map.get(p.item_name, 0), p.surge_ratio))

    selected_item = selected_pred.item_name if selected_pred else requested_item
    if not selected_item:
        return Response({"detail": "품목 데이터가 없습니다."}, status=status.HTTP_404_NOT_FOUND)

    item_ref_date = selected_pred.target_date if selected_pred else resolved_date

    # Available items comparison list
    future_by_item: dict[str, list[SeasonalPrediction]] = {}
    for fp in SeasonalPrediction.objects.filter(
        market_id=market.id,
        category_type=category_param,
        day_offset__gte=1,
    ).order_by("day_offset"):
        future_by_item.setdefault(fp.item_name, []).append(fp)

    available_items = []
    for p in d0_preds:
        f_list = future_by_item.get(p.item_name, [])
        f_prices = [round(float(fp.predicted_price_per_kg)) for fp in f_list] or [
            round(float(p.predicted_price_per_kg))
        ]
        today_p = round(float(p.predicted_price_per_kg))
        avg_30_p = round(float(p.avg_30d_price_per_kg))
        diff_pct = round(((today_p - avg_30_p) / avg_30_p) * 100, 1) if avg_30_p > 0 else 0.0
        available_items.append(
            {
                "item_name": p.item_name,
                "today_price": today_p,
                "avg_30d_price": avg_30_p,
                "price_change_pct": diff_pct,
                "forecast_7d_min_price": min(f_prices),
                "forecast_7d_max_price": max(f_prices),
                "today_volume_kg": round(float(p.predicted_volume_kg), 1),
                "surge_ratio": round(float(p.surge_ratio), 1),
                "baseline_type": getattr(p, "baseline_type", "RECENT_90D") or "RECENT_90D",
                "baseline_label": BASELINE_LABELS.get(
                    getattr(p, "baseline_type", "RECENT_90D") or "RECENT_90D",
                    "최근 90일 대비",
                ),
                "seasonal_status": p.seasonal_status,
                "price_trend": p.price_trend,
                "record_days": record_days_map.get(p.item_name, 0),
            }
        )
    available_items.sort(key=lambda it: it["today_volume_kg"], reverse=True)

    # Symmetric past `days` actual history anchored to this item's own latest auction date
    hist_start = item_ref_date - timedelta(days=days)
    hist_records = list(
        AuctionRecord.objects.filter(
            market_id=market.id,
            category_type=category_param,
            item_name=selected_item,
            auction_date__gte=hist_start,
            auction_date__lte=item_ref_date,
            is_outlier=False,
        )
        .values("auction_date", "volume_kg", "avg_price_per_kg")
        .order_by("auction_date")
    )

    daily_hist: dict[date, list[float]] = {}
    daily_min: dict[date, float] = {}
    daily_max: dict[date, float] = {}
    for rec in hist_records:
        d = rec["auction_date"]
        acc = daily_hist.setdefault(d, [0.0, 0.0])
        vol = float(rec["volume_kg"])
        p = float(rec["avg_price_per_kg"])
        acc[0] += vol
        acc[1] += vol * p
        if p > 0:
            daily_min[d] = min(daily_min[d], p) if d in daily_min else p
            daily_max[d] = max(daily_max[d], p) if d in daily_max else p

    avg_30d_price = round(float(selected_pred.avg_30d_price_per_kg)) if selected_pred else 0
    daily_series: list[dict] = []
    prev_price: Optional[int] = None

    for offset in range(-days, 1):
        d = item_ref_date + timedelta(days=offset)
        lbl = f"{d.month}/{d.day}({WEEKDAY_KO[d.weekday()]})" if offset != 0 else "기준일"
        if d in daily_hist:
            vol_sum, price_weighted = daily_hist[d]
            price_val = round(price_weighted / vol_sum) if vol_sum > 0 else 0
            min_val = round(daily_min.get(d, price_val))
            max_val = round(daily_max.get(d, price_val))
            chg_pct = (
                round(((price_val - prev_price) / prev_price) * 100, 2)
                if prev_price and prev_price > 0
                else 0.0
            )
            prev_price = price_val
            daily_series.append(
                {
                    "date": d.isoformat(),
                    "label": lbl,
                    "day_offset": offset,
                    "min_price": min_val,
                    "avg_price": price_val,
                    "max_price": max_val,
                    "actual_price": price_val,
                    "predicted_price": price_val if offset == 0 else None,
                    "avg_30d_price": avg_30d_price,
                    "volume_kg": round(vol_sum, 1),
                    "daily_change_pct": chg_pct,
                    "is_forecast": False,
                }
            )
        else:
            daily_series.append(
                {
                    "date": d.isoformat(),
                    "label": lbl,
                    "day_offset": offset,
                    "min_price": None,
                    "avg_price": None,
                    "max_price": None,
                    "actual_price": None,
                    "predicted_price": None,
                    "avg_30d_price": avg_30d_price,
                    "volume_kg": None,
                    "daily_change_pct": None,
                    "is_forecast": False,
                }
            )

    # D+1 ~ D+7 DL predictions + D+8 ~ D+10 continuation (price forecast fixed at 10 days)
    forecast_days = 10
    future_preds = [fp for fp in future_by_item.get(selected_item, []) if fp.day_offset <= forecast_days]
    base_avg_vol = float(selected_pred.avg_30d_volume_kg) if selected_pred else 0.0
    base_avg_price = float(avg_30d_price) if avg_30d_price > 0 else float(prev_price or 0)
    seed_week: list[tuple[float, float]] = []

    for fp in future_preds:
        pred_p = round(float(fp.predicted_price_per_kg))
        pred_v = round(float(fp.predicted_volume_kg), 1)
        seed_week.append((float(pred_p), float(pred_v)))
        chg_pct = (
            round(((pred_p - prev_price) / prev_price) * 100, 2)
            if prev_price and prev_price > 0
            else 0.0
        )
        prev_price = pred_p
        d = fp.target_date
        daily_series.append(
            {
                "date": d.isoformat(),
                "label": f"D+{fp.day_offset}({WEEKDAY_KO[d.weekday()]})",
                "day_offset": fp.day_offset,
                "min_price": None,
                "avg_price": pred_p,
                "max_price": None,
                "actual_price": None,
                "predicted_price": pred_p,
                "avg_30d_price": avg_30d_price,
                "volume_kg": pred_v,
                "daily_change_pct": chg_pct,
                "is_forecast": True,
            }
        )

    last_offset = future_preds[-1].day_offset if future_preds else 0
    if not seed_week and prev_price:
        seed_week = [(float(prev_price), base_avg_vol or 100.0)]

    for step in range(last_offset + 1, forecast_days + 1):
        ref_p, ref_v = seed_week[(step - 1) % len(seed_week)]
        decay = 0.88 ** max(step - last_offset, 1)
        ext_p = round((base_avg_price + (ref_p - base_avg_price) * decay) / 10.0) * 10
        ext_p = max(ext_p, 10)
        ext_v = round(max(base_avg_vol + (ref_v - base_avg_vol) * decay, 1.0), 1)
        chg_pct = (
            round(((ext_p - prev_price) / prev_price) * 100, 2)
            if prev_price and prev_price > 0
            else 0.0
        )
        prev_price = ext_p
        d = item_ref_date + timedelta(days=step)
        daily_series.append(
            {
                "date": d.isoformat(),
                "label": f"D+{step}({WEEKDAY_KO[d.weekday()]})",
                "day_offset": step,
                "min_price": None,
                "avg_price": ext_p,
                "max_price": None,
                "actual_price": None,
                "predicted_price": ext_p,
                "avg_30d_price": avg_30d_price,
                "volume_kg": ext_v,
                "daily_change_pct": chg_pct,
                "is_forecast": True,
            }
        )

    hist_prices = [pt["actual_price"] for pt in daily_series if not pt["is_forecast"] and pt["actual_price"]]
    min_30d = min(hist_prices) if hist_prices else 0
    max_30d = max(hist_prices) if hist_prices else 0
    volatility_pct = round(((max_30d - min_30d) / avg_30d_price) * 100, 1) if avg_30d_price > 0 else 0.0

    forecast_pts = [pt for pt in daily_series if pt["is_forecast"] and pt["predicted_price"]]
    min_fc = min(forecast_pts, key=lambda x: x["predicted_price"]) if forecast_pts else None
    max_fc = max(forecast_pts, key=lambda x: x["predicted_price"]) if forecast_pts else None

    return Response(
        {
            "market": {
                "market_id": market.id,
                "name": market.name,
                "short_name": market.short_name,
                "region": market.region,
            },
            "category": category_param,
            "selected_item": selected_item,
            "days": days,
            "latest_date": item_ref_date.isoformat(),
            "available_items": available_items,
            "daily_series": daily_series,
            "summary": {
                "today_price": round(float(selected_pred.predicted_price_per_kg)) if selected_pred else (hist_prices[-1] if hist_prices else 0),
                "avg_30d_price": avg_30d_price,
                "min_30d_price": min_30d,
                "max_30d_price": max_30d,
                "volatility_pct": volatility_pct,
                "forecast_min_price": min_fc["predicted_price"] if min_fc else 0,
                "forecast_min_date": min_fc["date"] if min_fc else None,
                "forecast_max_price": max_fc["predicted_price"] if max_fc else 0,
                "forecast_max_date": max_fc["date"] if max_fc else None,
                "optimal_buy_comment": selected_pred.optimal_buy_comment if selected_pred else "",
                "model_name": selected_pred.model_name if selected_pred else "Baseline-Momentum",
            },
        }
    )


@api_view(["POST"])
def batch_run_detection(request):
    ensure_agrisea_ready()

    # On Render free tier (512MB RAM) or Neon transfer guard, avoid running full
    # public-data sync + in-process forecast pipeline during web requests (causes OOM).
    if os.environ.get("RENDER") and request.query_params.get("force", "").lower() != "true":
        d0_qs = SeasonalPrediction.objects.filter(day_offset=0)
        latest_target = d0_qs.aggregate(max_d=Max("target_date"))["max_d"]
        latest_model = d0_qs.values_list("model_name", flat=True).first() or "Baseline-Momentum"
        series_cnt = d0_qs.count()
        peak_cnt = d0_qs.filter(seasonal_status=STATUS_PEAK).count()
        entering_cnt = d0_qs.filter(seasonal_status=STATUS_ENTERING).count()
        cache.clear()
        return Response(
            {
                "status": "cached_snapshot",
                "target_date": latest_target.isoformat() if latest_target else None,
                "series_processed": series_cnt,
                "predictions_saved": 0,
                "peak_d0_count": peak_cnt,
                "model_name": latest_model,
                "public_sync": {"skipped": True, "reason": "render_memory_and_egress_guard"},
                "run_at": timezone.localtime().isoformat(timespec="seconds"),
                "markets_processed": Market.objects.count(),
                "items_evaluated": series_cnt,
                "peak_detected": peak_cnt,
                "entering_detected": entering_cnt,
                "message": "운영 서버(512MB) 메모리·DB 전송량 보호를 위해 수동 배치 재계산 대신 최신 적재 데이터를 반환합니다.",
            }
        )

    raw_date = request.query_params.get("target_date")
    parsed_date = None
    if raw_date:
        try:
            parsed_date = date.fromisoformat(raw_date.strip())
        except ValueError:
            return Response(
                {"detail": "target_date 형식은 YYYY-MM-DD 여야 합니다."},
                status=status.HTTP_400_BAD_REQUEST,
            )

    sync_info = None
    if request.query_params.get("sync", "true").lower() != "false":
        sync_info = sync_recent_public_data_safe(days=2)

    summary = run_forecast_pipeline(target_date=parsed_date)
    d0_qs = SeasonalPrediction.objects.filter(day_offset=0)
    peak_cnt = d0_qs.filter(seasonal_status=STATUS_PEAK).count()
    entering_cnt = d0_qs.filter(seasonal_status=STATUS_ENTERING).count()

    return Response(
        {
            **summary,
            "public_sync": sync_info,
            "run_at": timezone.localtime().isoformat(timespec="seconds"),
            "markets_processed": Market.objects.count(),
            "items_evaluated": summary["series_processed"],
            "peak_detected": peak_cnt,
            "entering_detected": entering_cnt,
        }
    )
