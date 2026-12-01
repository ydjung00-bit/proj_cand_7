from typing import Optional
from pydantic import BaseModel


class MarketOut(BaseModel):
    market_id: int
    market_name: str
    short_name: str
    market_type: str
    region: str
    address: str
    lat: float
    lon: float
    supported_categories: list[str] = []
    top_peak_item: Optional[str] = None
    top_peak_species: Optional[str] = None
    top_surge_ratio: Optional[float] = None
    total_today_volume_kg: Optional[float] = None


class AuctionChartPoint(BaseModel):
    date: str
    volume_kg: float
    avg_price_per_kg: float


class SeasonalDetectionOut(BaseModel):
    id: int
    date: str
    market_id: int
    category_type: str
    item_name: str
    species_name: str
    today_volume_kg: float
    avg_30d_volume_kg: float
    today_price_per_kg: float
    avg_30d_price_per_kg: float
    price_change_pct: float
    surge_ratio: float
    seasonal_status: str
    price_trend: str
    detected_at: str
    chart_history: list[AuctionChartPoint]


class SeasonalTodayResponse(BaseModel):
    market: MarketOut
    category_type: str
    date: str
    detected_at: str
    total_today_volume_kg: float
    total_avg_30d_volume_kg: float
    overall_surge_ratio: float
    peak_count: int
    entering_count: int
    peak_species_count: int
    entering_species_count: int
    ai_briefing: str
    detections: list[SeasonalDetectionOut]


class PlaceRecommendOut(BaseModel):
    id: int
    name: str
    market_id: int
    category_type: str
    category: str
    target_item: str
    signature_seafood: str
    signature_menu: str
    lat: float
    lon: float
    address: str
    phone: str
    rating: float
    distance_from_market_km: float
    distance_m: int
    walk_minutes: int
    is_seasonal_match: bool
    match_rank_label: str
    matched_item: Optional[str] = None
    matched_species: Optional[str] = None
    seasonal_status: Optional[str] = None
    surge_ratio: Optional[float] = None
    today_price_per_kg: Optional[float] = None
    price_trend: Optional[str] = None


class PlaceRecommendResponse(BaseModel):
    market_id: int
    market_name: str
    category_type: Optional[str] = None
    filter_item: Optional[str] = None
    active_peak_items: list[str]
    total_count: int
    places: list[PlaceRecommendOut]
    restaurants: list[PlaceRecommendOut]


class OriginShareOut(BaseModel):
    origin_region: str
    volume_kg: float
    share_pct: float


class DirectFarmItemOut(BaseModel):
    id: int
    category_type: str
    item_name: str
    origin_region: str
    farmer_name: str
    story: str
    direct_price: int
    market_retail_price: int
    consumer_saving: int
    saving_rate_pct: float
    unit_label: str
    farmer_income_increase_rate: str
    carbon_reduction_rate: str
    order_url: str
    harvest_date: str
    is_top_origin_match: bool


class DirectFarmResponse(BaseModel):
    item_name: str
    category_type: str
    top_origin: str
    top_origin_region: str
    origin_share: float
    total_national_volume_kg: float
    seasonal_status: Optional[str] = None
    surge_ratio: Optional[float] = None
    farmer_name: str
    direct_price: int
    market_retail_price: int
    consumer_saving: int
    saving_rate_pct: float
    unit_label: str
    farmer_income_increase_rate: str
    carbon_reduction_rate: str
    story: str
    order_url: str
    harvest_date: str
    has_direct_farm: bool
    origin_breakdown: list[OriginShareOut]
    farms: list[DirectFarmItemOut]


class BatchDetectionResponse(BaseModel):
    status: str
    message: str
    target_date: str
    run_at: str
    markets_processed: int
    logs_updated: int
    species_logs_updated: int
    peak_detections: int
    entering_detections: int
    duration_ms: float
