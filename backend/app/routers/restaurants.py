from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.schemas import PlaceRecommendResponse
from app.services.recommender import recommend_places

router = APIRouter(prefix="/api", tags=["Places & Restaurants"])


@router.get("/places/recommend", response_model=PlaceRecommendResponse)
async def get_recommended_places(
    market_id: int = Query(1, description="도매시장 ID"),
    category: Optional[str] = Query(
        None, description="카테고리 필터 (SEAFOOD | VEGETABLE | FRUIT | ALL)"
    ),
    item_name: Optional[str] = Query(
        None, description="필터링할 식재료/품목명 (예: 방어, 미나리, 딸기)"
    ),
    db: AsyncSession = Depends(get_db),
):
    result = await recommend_places(
        db=db, market_id=market_id, category=category, item_name=item_name
    )
    if result is None:
        raise HTTPException(
            status_code=404, detail=f"도매시장(id={market_id})을 찾을 수 없습니다."
        )
    return PlaceRecommendResponse(**result)


@router.get("/restaurants/recommend", response_model=PlaceRecommendResponse)
async def get_recommended_restaurants(
    market_id: int = Query(1, description="도매시장 ID"),
    category: Optional[str] = Query(
        None, description="카테고리 필터 (SEAFOOD | VEGETABLE | FRUIT | ALL)"
    ),
    species: Optional[str] = Query(None, description="필터링할 수산물/품목명"),
    item_name: Optional[str] = Query(None, description="필터링할 품목명"),
    db: AsyncSession = Depends(get_db),
):
    resolved_item = item_name or species
    result = await recommend_places(
        db=db, market_id=market_id, category=category, item_name=resolved_item
    )
    if result is None:
        raise HTTPException(
            status_code=404, detail=f"도매시장(id={market_id})을 찾을 수 없습니다."
        )
    return PlaceRecommendResponse(**result)
