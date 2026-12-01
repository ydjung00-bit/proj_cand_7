from pathlib import Path
from typing import AsyncGenerator

from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy.pool import NullPool

BASE_DIR = Path(__file__).resolve().parent.parent
DB_PATH = BASE_DIR / "seatable.db"
DATABASE_URL = f"sqlite+aiosqlite:///{DB_PATH.as_posix()}"

engine = create_async_engine(
    DATABASE_URL,
    echo=False,
    poolclass=NullPool,
    connect_args={"timeout": 30},
)

AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autoflush=False,
    autocommit=False,
)


class Base(DeclarativeBase):
    pass


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with AsyncSessionLocal() as session:
        await session.execute(text("PRAGMA foreign_keys=ON"))
        yield session


async def _needs_schema_upgrade(conn) -> bool:
    tables = {
        row[0]
        for row in (
            await conn.execute(
                text("SELECT name FROM sqlite_master WHERE type='table'")
            )
        ).fetchall()
    }
    if not tables:
        return False

    if "farm_directs" not in tables:
        return True

    if "markets" in tables:
        cols = {
            row[1]
            for row in (await conn.execute(text("PRAGMA table_info(markets)"))).fetchall()
        }
        if "market_type" not in cols:
            return True

    if "restaurants" in tables:
        cols = {
            row[1]
            for row in (
                await conn.execute(text("PRAGMA table_info(restaurants)"))
            ).fetchall()
        }
        if "target_item" not in cols or "category_type" not in cols:
            return True

    if "seasonal_detection_logs" in tables:
        cols = {
            row[1]
            for row in (
                await conn.execute(text("PRAGMA table_info(seasonal_detection_logs)"))
            ).fetchall()
        }
        if "category_type" not in cols or "item_name" not in cols:
            return True

    if "auction_records" in tables:
        cols = {
            row[1]
            for row in (
                await conn.execute(text("PRAGMA table_info(auction_records)"))
            ).fetchall()
        }
        if "origin_region" not in cols:
            return True

    if "seafood_auction_records" in tables and "auction_records" not in tables:
        return True

    return False


async def init_db() -> None:
    async with engine.begin() as conn:
        await conn.execute(text("PRAGMA foreign_keys=OFF"))
        if await _needs_schema_upgrade(conn):
            for tbl in (
                "farm_directs",
                "seasonal_detection_logs",
                "seafood_auction_records",
                "auction_records",
                "restaurants",
                "markets",
            ):
                await conn.execute(text(f"DROP TABLE IF EXISTS {tbl}"))
        await conn.execute(text("PRAGMA foreign_keys=ON"))
        await conn.execute(text("PRAGMA journal_mode=WAL"))
        await conn.run_sync(Base.metadata.create_all)
