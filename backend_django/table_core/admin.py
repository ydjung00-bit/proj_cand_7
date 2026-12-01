from django.contrib import admin, messages

from table_core.models import (
    AuctionRecord,
    FarmDirect,
    LocalPlace,
    Market,
    PairingRecipeLog,
    SeasonalPrediction,
)
from table_core.services.predictor import run_forecast_pipeline

admin.site.site_header = "식탁의 바다와 대지 (AgriSea Table) 백오피스"
admin.site.site_title = "AgriSea Table Admin"
admin.site.index_title = "도매시장 빅데이터 · D2C 농어가 · 로컬 상가 통합 관리"


@admin.action(description="선택한 시장의 AI 7일 딥러닝 예측 재실행")
def rerun_dl_forecast_action(modeladmin, request, queryset):
    market_ids = list(queryset.values_list("id", flat=True))
    summary = run_forecast_pipeline(market_ids=market_ids)
    messages.success(
        request,
        f"AI 7일 예측 갱신 완료: {summary['series_processed']}개 품목 시리즈, 총 {summary['predictions_saved']}건 반영 ({summary['duration_ms']}ms)",
    )


@admin.register(Market)
class MarketAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "short_name", "market_type", "region", "lat", "lon")
    list_filter = ("market_type", "region")
    search_fields = ("name", "short_name", "region", "address")
    actions = [rerun_dl_forecast_action]


@admin.register(AuctionRecord)
class AuctionRecordAdmin(admin.ModelAdmin):
    list_display = (
        "auction_date",
        "market",
        "category_type",
        "item_name",
        "origin_region",
        "volume_kg",
        "avg_price_per_kg",
    )
    list_filter = ("category_type", "auction_date", "origin_region", "market__region")
    search_fields = ("item_name", "origin_region", "market__name")
    date_hierarchy = "auction_date"
    list_select_related = ("market",)


@admin.register(SeasonalPrediction)
class SeasonalPredictionAdmin(admin.ModelAdmin):
    list_display = (
        "day_offset",
        "target_date",
        "market",
        "category_type",
        "item_name",
        "surge_ratio",
        "is_peak_season",
        "predicted_volume_kg",
        "predicted_price_per_kg",
        "model_name",
    )
    list_filter = ("day_offset", "is_peak_season", "category_type", "market__region")
    search_fields = ("item_name", "market__name", "optimal_buy_comment")
    list_select_related = ("market",)


@admin.register(FarmDirect)
class FarmDirectAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "item_name",
        "category_type",
        "origin_region",
        "producer_name",
        "direct_price",
        "retail_market_price",
        "income_boost_rate",
        "carbon_cut_rate",
        "harvest_date",
        "owner",
    )
    list_filter = ("category_type", "origin_region", "harvest_date")
    search_fields = ("item_name", "origin_region", "producer_name", "story")
    list_select_related = ("owner",)


@admin.register(LocalPlace)
class LocalPlaceAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "name",
        "market",
        "category_type",
        "place_category",
        "target_item",
        "rating",
        "distance_from_market_km",
        "owner",
    )
    list_filter = ("category_type", "place_category", "market__region")
    search_fields = ("name", "target_item", "signature_menu", "address", "market__name")
    list_select_related = ("market", "owner")


@admin.register(PairingRecipeLog)
class PairingRecipeLogAdmin(admin.ModelAdmin):
    list_display = (
        "created_at",
        "style",
        "item_name",
        "origin_region",
        "partner_item",
        "title",
        "engine_name",
    )
    list_filter = ("style", "engine_name", "created_at")
    search_fields = ("item_name", "origin_region", "title", "marketing_copy")
