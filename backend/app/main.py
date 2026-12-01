from contextlib import asynccontextmanager
import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.database import AsyncSessionLocal, engine
from app.routers import direct_farms, markets, restaurants, seasonal
from app.services.detector import run_daily_seasonal_detection
from app.services.seed_data import seed_database

logger = logging.getLogger("seatable")

try:
    from apscheduler.schedulers.asyncio import AsyncIOScheduler
    from apscheduler.triggers.cron import CronTrigger
except ImportError:  # pragma: no cover
    AsyncIOScheduler = None
    CronTrigger = None


async def scheduled_seasonal_job() -> None:
    async with AsyncSessionLocal() as db:
        result = await run_daily_seasonal_detection(db)
        logger.info("Scheduled daily detection finished: %s", result.get("message"))


@asynccontextmanager
async def lifespan(app: FastAPI):
    await seed_database(force=False)

    scheduler = None
    if AsyncIOScheduler is not None and CronTrigger is not None:
        scheduler = AsyncIOScheduler(timezone="Asia/Seoul")
        scheduler.add_job(
            scheduled_seasonal_job,
            trigger=CronTrigger(hour=0, minute=5),
            id="daily_seasonal_detector",
            replace_existing=True,
        )
        scheduler.start()
        app.state.scheduler = scheduler
    else:
        app.state.scheduler = None

    try:
        yield
    finally:
        if scheduler is not None and scheduler.running:
            scheduler.shutdown(wait=False)
        await engine.dispose()


app = FastAPI(
    title="바다식탁 (SeaTable) API",
    description="전국 도매시장 3대 품목군(수산·채소·과일) 출하량 빅데이터 기반 실시간 제철 탐지 및 인근 연계 맛집·카페 스마트 큐레이션 플랫폼",
    version="2.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(markets.router)
app.include_router(seasonal.router)
app.include_router(restaurants.router)
app.include_router(direct_farms.router)


@app.get("/api/health")
async def health_check():
    scheduler = getattr(app.state, "scheduler", None)
    return {
        "status": "ok",
        "service": "SeaTable (바다식탁)",
        "scheduler_running": bool(scheduler and scheduler.running),
    }
