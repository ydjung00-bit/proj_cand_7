from enum import Enum

from sqlalchemy import Float, ForeignKey, Index, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


class CategoryType(str, Enum):
    SEAFOOD = "SEAFOOD"
    VEGETABLE = "VEGETABLE"
    FRUIT = "FRUIT"


class MarketType(str, Enum):
    ALL = "ALL"
    SEAFOOD = "SEAFOOD"
    AGRI = "AGRI"


class Market(Base):
    __tablename__ = "markets"

    market_id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    market_name: Mapped[str] = mapped_column(String(100), nullable=False)
    short_name: Mapped[str] = mapped_column(String(60), nullable=False)
    market_type: Mapped[str] = mapped_column(
        String(20), nullable=False, default=MarketType.SEAFOOD.value, index=True
    )
    region: Mapped[str] = mapped_column(String(40), nullable=False)
    address: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    lat: Mapped[float] = mapped_column(Float, nullable=False)
    lon: Mapped[float] = mapped_column(Float, nullable=False)

    auction_records: Mapped[list["AuctionRecord"]] = relationship(
        back_populates="market", cascade="all, delete-orphan"
    )
    detection_logs: Mapped[list["SeasonalDetectionLog"]] = relationship(
        back_populates="market", cascade="all, delete-orphan"
    )
    restaurants: Mapped[list["Restaurant"]] = relationship(
        back_populates="market", cascade="all, delete-orphan"
    )


class AuctionRecord(Base):
    __tablename__ = "auction_records"
    __table_args__ = (
        UniqueConstraint(
            "market_id",
            "category_type",
            "item_name",
            "auction_date",
            "origin_region",
            name="uq_auction_market_cat_item_date_origin",
        ),
        Index("ix_auction_market_cat_date", "market_id", "category_type", "auction_date"),
        Index("ix_auction_item_date_origin", "item_name", "auction_date", "origin_region"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    market_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("markets.market_id", ondelete="CASCADE"), nullable=False, index=True
    )
    category_type: Mapped[str] = mapped_column(
        String(20), nullable=False, default=CategoryType.SEAFOOD.value, index=True
    )
    item_name: Mapped[str] = mapped_column(String(50), nullable=False, index=True)
    origin_region: Mapped[str] = mapped_column(
        String(60), nullable=False, default="", index=True
    )
    auction_date: Mapped[str] = mapped_column(String(10), nullable=False, index=True)
    volume_kg: Mapped[float] = mapped_column(Float, nullable=False)
    avg_price_per_kg: Mapped[float] = mapped_column(Float, nullable=False)

    market: Mapped["Market"] = relationship(back_populates="auction_records")

    @property
    def species_name(self) -> str:
        return self.item_name


class SeasonalDetectionLog(Base):
    __tablename__ = "seasonal_detection_logs"
    __table_args__ = (
        UniqueConstraint(
            "date",
            "market_id",
            "category_type",
            "item_name",
            name="uq_detection_date_market_cat_item",
        ),
        Index("ix_detection_market_cat_date", "market_id", "category_type", "date"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    date: Mapped[str] = mapped_column(String(10), nullable=False, index=True)
    market_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("markets.market_id", ondelete="CASCADE"), nullable=False, index=True
    )
    category_type: Mapped[str] = mapped_column(
        String(20), nullable=False, default=CategoryType.SEAFOOD.value, index=True
    )
    item_name: Mapped[str] = mapped_column(String(50), nullable=False, index=True)
    today_volume_kg: Mapped[float] = mapped_column(Float, nullable=False)
    avg_30d_volume_kg: Mapped[float] = mapped_column(Float, nullable=False)
    today_price_per_kg: Mapped[float] = mapped_column(Float, nullable=False)
    avg_30d_price_per_kg: Mapped[float] = mapped_column(Float, nullable=False)
    surge_ratio: Mapped[float] = mapped_column(Float, nullable=False)
    seasonal_status: Mapped[str] = mapped_column(String(40), nullable=False)
    price_trend: Mapped[str] = mapped_column(String(40), nullable=False)
    detected_at: Mapped[str] = mapped_column(String(30), nullable=False)

    market: Mapped["Market"] = relationship(back_populates="detection_logs")

    @property
    def species_name(self) -> str:
        return self.item_name


class Restaurant(Base):
    __tablename__ = "restaurants"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    market_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("markets.market_id", ondelete="CASCADE"), nullable=False, index=True
    )
    category_type: Mapped[str] = mapped_column(
        String(20), nullable=False, default=CategoryType.SEAFOOD.value, index=True
    )
    category: Mapped[str] = mapped_column(String(50), nullable=False)
    target_item: Mapped[str] = mapped_column(String(100), nullable=False)
    signature_menu: Mapped[str] = mapped_column(String(150), nullable=False)
    lat: Mapped[float] = mapped_column(Float, nullable=False)
    lon: Mapped[float] = mapped_column(Float, nullable=False)
    address: Mapped[str] = mapped_column(String(200), nullable=False)
    phone: Mapped[str] = mapped_column(String(30), nullable=False)
    rating: Mapped[float] = mapped_column(Float, nullable=False)
    distance_from_market_km: Mapped[float] = mapped_column(Float, nullable=False)

    market: Mapped["Market"] = relationship(back_populates="restaurants")

    @property
    def signature_seafood(self) -> str:
        return self.target_item


class FarmDirect(Base):
    __tablename__ = "farm_directs"
    __table_args__ = (
        Index("ix_farm_direct_cat_item", "category_type", "item_name"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    category_type: Mapped[str] = mapped_column(
        String(20), nullable=False, default=CategoryType.FRUIT.value, index=True
    )
    item_name: Mapped[str] = mapped_column(String(50), nullable=False, index=True)
    origin_region: Mapped[str] = mapped_column(String(60), nullable=False, index=True)
    farmer_name: Mapped[str] = mapped_column(String(100), nullable=False)
    story: Mapped[str] = mapped_column(String(300), nullable=False)
    direct_price: Mapped[int] = mapped_column(Integer, nullable=False)
    market_retail_price: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_label: Mapped[str] = mapped_column(String(40), nullable=False, default="1kg 산지직송")
    farmer_income_increase_rate: Mapped[str] = mapped_column(
        String(20), nullable=False, default="38%"
    )
    carbon_reduction_rate: Mapped[str] = mapped_column(
        String(20), nullable=False, default="55%"
    )
    order_url: Mapped[str] = mapped_column(
        String(255), nullable=False, default="https://smartstore.naver.com"
    )
    harvest_date: Mapped[str] = mapped_column(String(10), nullable=False)
