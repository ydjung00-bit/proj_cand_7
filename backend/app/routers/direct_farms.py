from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.schemas import DirectFarmResponse
from app.services.origin_tracker import get_direct_farms_by_item

router = APIRouter(prefix="/api", tags=["Direct Farms (D2C)"])


@router.get("/direct-farms", response_model=DirectFarmResponse)
async def list_direct_farms(
    item_name: str = Query(..., description="품목명 (예: 딸기, 미나리, 감귤, 굴, 방어)"),
    category: Optional[str] = Query(
        None, description="카테고리 필터 (SEAFOOD | VEGETABLE | FRUIT)"
    ),
    market_id: Optional[int] = Query(
        None, description="선택된 도매시장 ID (선택 시 해당 시장 급증율 참고)"
    ),
    db: AsyncSession = Depends(get_db),
):
    result = await get_direct_farms_by_item(
        db=db,
        item_name=item_name,
        category_type=category,
        market_id=market_id,
    )
    if result is None:
        raise HTTPException(
            status_code=404,
            detail=f"품목 '{item_name}'에 대한 산지 및 직송 농가 데이터를 찾을 수 없습니다.",
        )
    return DirectFarmResponse(**result)
