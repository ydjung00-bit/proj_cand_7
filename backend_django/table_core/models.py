from django.conf import settings
from django.db import models


class CategoryType(models.TextChoices):
    SEAFOOD = "SEAFOOD", "수산물"
    VEGETABLE = "VEGETABLE", "채소·나물"
    FRUIT = "FRUIT", "과일·디저트"


class MarketType(models.TextChoices):
    SEAFOOD = "SEAFOOD", "수산물 위판장·시장"
    AGRI = "AGRI", "농산물 도매시장"
    ALL = "ALL", "종합 농수산물 도매시장"


class Market(models.Model):
    market_type = models.CharField(
        "시장 구분",
        max_length=20,
        choices=MarketType.choices,
        default=MarketType.SEAFOOD,
        db_index=True,
    )
    name = models.CharField("시장명", max_length=120, unique=True)
    short_name = models.CharField("약칭", max_length=80)
    region = models.CharField("권역", max_length=40, db_index=True)
    address = models.CharField("주소", max_length=255)
    lat = models.FloatField("위도")
    lon = models.FloatField("경도")
    external_code = models.CharField(
        "외부 연동 코드", max_length=40, blank=True, default="", db_index=True
    )
    data_source = models.CharField(
        "데이터 출처", max_length=30, blank=True, default="SEED", db_index=True
    )
    tide_station_code = models.CharField(
        "조위관측소 코드", max_length=20, blank=True, default="", db_index=True
    )
    tide_station_name = models.CharField(
        "조위관측소명", max_length=60, blank=True, default=""
    )
    tide_station_distance_km = models.FloatField(
        "관측소 거리 (km)", null=True, blank=True
    )

    class Meta:
        verbose_name = "도매시장 / 위판장"
        verbose_name_plural = "1. 도매시장 / 위판장 목록"
        ordering = ["id"]

    def __str__(self) -> str:
        return f"{self.name} ({self.region})"

    @property
    def supported_categories(self) -> list[str]:
        if self.market_type == MarketType.ALL:
            return [CategoryType.SEAFOOD, CategoryType.VEGETABLE, CategoryType.FRUIT]
        if self.market_type == MarketType.AGRI:
            return [CategoryType.VEGETABLE, CategoryType.FRUIT]
        return [CategoryType.SEAFOOD]


class AuctionRecord(models.Model):
    market = models.ForeignKey(
        Market,
        verbose_name="도매시장",
        on_delete=models.CASCADE,
        related_name="auction_records",
    )
    category_type = models.CharField(
        "품목군",
        max_length=20,
        choices=CategoryType.choices,
        default=CategoryType.SEAFOOD,
    )
    item_name = models.CharField("품목명", max_length=60)
    origin_region = models.CharField("산지", max_length=80)
    volume_kg = models.FloatField("출하량 (kg)")
    avg_price_per_kg = models.FloatField("kg당 평균 경락가 (원)")
    auction_date = models.DateField("경매일자", db_index=True)
    is_outlier = models.BooleanField("이상치 격리 여부", default=False)

    class Meta:
        verbose_name = "경매 출하 시계열"
        verbose_name_plural = "2. 일일 경매 출하량 이력"
        ordering = ["-auction_date", "market", "item_name"]
        constraints = [
            models.UniqueConstraint(
                fields=[
                    "market",
                    "category_type",
                    "item_name",
                    "auction_date",
                    "origin_region",
                ],
                name="uq_auction_market_cat_item_date_origin",
            )
        ]
        indexes = [
            models.Index(
                fields=["item_name", "auction_date"],
                name="idx_auc_item_dt",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.auction_date} · {self.market.short_name} · {self.item_name} ({self.origin_region})"


class SeasonalPrediction(models.Model):
    market = models.ForeignKey(
        Market,
        verbose_name="도매시장",
        on_delete=models.CASCADE,
        related_name="predictions",
    )
    category_type = models.CharField(
        "품목군",
        max_length=20,
        choices=CategoryType.choices,
        default=CategoryType.SEAFOOD,
        db_index=True,
    )
    item_name = models.CharField("품목명", max_length=60, db_index=True)
    target_date = models.DateField("예측/기준 일자", db_index=True)
    day_offset = models.IntegerField("예측 일차 (0=오늘~7=D+7)", default=0, db_index=True)
    predicted_volume_kg = models.FloatField("예측/실측 출하량 (kg)")
    predicted_price_per_kg = models.FloatField("예측/실측 경락가 (원/kg)")
    avg_30d_volume_kg = models.FloatField("30일 일평균 출하량 (kg)")
    avg_30d_price_per_kg = models.FloatField("30일 평균 경락가 (원/kg)")
    surge_ratio = models.FloatField("평월 대비 급증율 (%)", db_index=True)
    baseline_type = models.CharField(
        "평월 기준 유형",
        max_length=20,
        default="RECENT_90D",
    )
    is_peak_season = models.BooleanField("제철 절정 여부", default=False)
    seasonal_status = models.CharField("제철 상태 판정", max_length=40)
    price_trend = models.CharField("가격 추세", max_length=40)
    optimal_buy_comment = models.TextField("딥러닝 구매 최적기 코멘트", blank=True)
    model_name = models.CharField(
        "예측 모델", max_length=80, default="MLPRegressor-TimeSeries"
    )
    generated_at = models.DateTimeField("생성 시각", auto_now=True)

    class Meta:
        verbose_name = "딥러닝 제철 예측"
        verbose_name_plural = "3. AI 딥러닝 7일 예측 로그"
        ordering = ["day_offset", "-surge_ratio"]
        constraints = [
            models.UniqueConstraint(
                fields=["market", "category_type", "item_name", "target_date"],
                name="uq_pred_mkt_cat_item_dt",
            )
        ]
        indexes = [
            models.Index(
                fields=["market", "category_type", "day_offset", "-surge_ratio"],
                name="idx_pred_mkt_cat_off_surge",
            )
        ]

    def __str__(self) -> str:
        return f"D+{self.day_offset} ({self.target_date}) · {self.market.short_name} · {self.item_name} ({self.surge_ratio}%)"


class FarmDirect(models.Model):
    category_type = models.CharField(
        "품목군",
        max_length=20,
        choices=CategoryType.choices,
        default=CategoryType.FRUIT,
        db_index=True,
    )
    item_name = models.CharField("품목명", max_length=60, db_index=True)
    origin_region = models.CharField("산지 지역", max_length=80, db_index=True)
    producer_name = models.CharField("생산자 / 농어가명", max_length=120)
    story = models.TextField("산지 직송 스토리")
    direct_price = models.PositiveIntegerField("산지 직송가 (원)")
    retail_market_price = models.PositiveIntegerField("기존 소매가 (원)")
    unit_label = models.CharField("판매 규격", max_length=60, default="1kg")
    income_boost_rate = models.PositiveIntegerField("농어가 소득 증대율 (%)", default=35)
    carbon_cut_rate = models.PositiveIntegerField("물류 탄소 감축율 (%)", default=50)
    order_url = models.URLField("직배송 주문 링크", default="https://smartstore.naver.com")
    harvest_date = models.DateField("수확 / 출하 일자")
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        verbose_name="등록 농어가 계정",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="farm_directs",
    )

    class Meta:
        verbose_name = "산지 직송 농어가 (D2C)"
        verbose_name_plural = "4. 산지 직송 농어가 파트너"
        ordering = ["category_type", "item_name", "id"]

    def __str__(self) -> str:
        return f"[{self.origin_region}] {self.item_name} - {self.producer_name}"

    @property
    def consumer_saving(self) -> int:
        return max(0, self.retail_market_price - self.direct_price)


class LocalPlace(models.Model):
    market = models.ForeignKey(
        Market,
        verbose_name="연계 도매시장",
        on_delete=models.CASCADE,
        related_name="local_places",
    )
    category_type = models.CharField(
        "품목군",
        max_length=20,
        choices=CategoryType.choices,
        default=CategoryType.SEAFOOD,
        db_index=True,
    )
    place_category = models.CharField("업종", max_length=60)
    name = models.CharField("상호명", max_length=120)
    target_item = models.CharField("주력 취급 식재료", max_length=60, db_index=True)
    signature_menu = models.CharField("대표 메뉴", max_length=160)
    lat = models.FloatField("위도")
    lon = models.FloatField("경도")
    address = models.CharField("주소", max_length=255)
    phone = models.CharField("연락처", max_length=40, default="02-000-0000")
    rating = models.FloatField("평점", default=4.6)
    distance_from_market_km = models.FloatField("시장과의 거리 (km)", default=0.5)
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        verbose_name="식당 점주 계정",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="local_places",
    )

    class Meta:
        verbose_name = "인근 연계 식당 / 카페"
        verbose_name_plural = "5. 시장 인근 연계 상가 (로컬푸드)"
        ordering = ["market", "-rating", "distance_from_market_km"]

    def __str__(self) -> str:
        return f"{self.name} ({self.market.short_name} · {self.target_item})"


class PairingRecipeLog(models.Model):
    STYLE_CHOICES = [
        ("home", "홈쿠킹"),
        ("camping", "캠핑·야외"),
        ("biz", "식당 점주 마케팅"),
    ]

    item_name = models.CharField("주 식재료", max_length=60, db_index=True)
    origin_region = models.CharField("산지", max_length=80, blank=True)
    partner_item = models.CharField("페어링 제철 재료", max_length=80, blank=True)
    style = models.CharField("큐레이션 스타일", max_length=20, choices=STYLE_CHOICES, default="home")
    title = models.CharField("레시피 / 콘텐츠 제목", max_length=200)
    pairing_summary = models.TextField("제철 궁합 요약")
    ingredients = models.JSONField("재료 목록", default=list)
    steps = models.JSONField("3단계 조리법", default=list)
    storage_tip = models.TextField("신선 보관 꿀팁")
    marketing_copy = models.TextField("점주용 마케팅 카피")
    engine_name = models.CharField("생성 엔진", max_length=60, default="agrisea-llm-curator")
    created_at = models.DateTimeField("생성 일시", auto_now_add=True)

    class Meta:
        verbose_name = "LLM 제철 레시피 큐레이션"
        verbose_name_plural = "6. LLM 맞춤형 레시피 & 마케팅 로그"
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return f"[{self.get_style_display()}] {self.title}"


class SeaTemperatureRecord(models.Model):
    station_code = models.CharField("조위관측소 코드", max_length=20, db_index=True)
    station_name = models.CharField("조위관측소명", max_length=60, blank=True, default="")
    obs_date = models.DateField("관측일자", db_index=True)
    avg_temp_c = models.FloatField("일평균 수온 (℃)")
    is_missing = models.BooleanField("결측 보간 여부", default=False, db_index=True)
    consecutive_missing_days = models.PositiveSmallIntegerField("연속 결측 일수", default=0)
    sample_count = models.PositiveIntegerField("원본 관측 건수", default=0)

    class Meta:
        verbose_name = "연안 해수온 일별 관측"
        verbose_name_plural = "7. 연안 해수온 일별 관측 데이터"
        ordering = ["station_code", "obs_date"]
        unique_together = [("station_code", "obs_date")]

    def __str__(self) -> str:
        flag = " [결측]" if self.is_missing else ""
        return f"{self.station_name or self.station_code} {self.obs_date}: {self.avg_temp_c:.1f}℃{flag}"


class BackfillCheckpoint(models.Model):
    STATUS_SUCCESS = "SUCCESS"
    STATUS_EMPTY_HOLIDAY = "EMPTY_HOLIDAY"
    STATUS_ERROR = "ERROR"
    STATUS_RATE_LIMITED = "RATE_LIMITED"

    source = models.CharField("데이터 출처", max_length=16, db_index=True)
    target_date = models.DateField("대상 일자", db_index=True)
    status = models.CharField("상태", max_length=24, db_index=True)
    raw_rows = models.PositiveIntegerField("원본 수신 건수", default=0)
    upserted_rows = models.PositiveIntegerField("적재 건수", default=0)
    outliers_excluded = models.PositiveIntegerField("수집 시 제외 건수", default=0)
    error_message = models.TextField("오류 메시지", blank=True, default="")
    updated_at = models.DateTimeField("갱신 일시", auto_now=True)

    class Meta:
        verbose_name = "과거 데이터 백필 진행 상태"
        verbose_name_plural = "8. 과거 데이터 백필 진행 상태"
        ordering = ["source", "target_date"]
        unique_together = [("source", "target_date")]

    def __str__(self) -> str:
        return f"[{self.source}] {self.target_date} -> {self.status} ({self.upserted_rows}건)"
