# 식탁의 바다와 대지 (AgriSea Table)

전국 수산물 위판장 및 농산물·종합 도매시장 22곳의 **45일 일일 경매 출하량 빅데이터**를 분석하여 3대 품목군(`수산물 / 채소·나물 / 과일·디저트`)의 진짜 제철 산지를 역추적하고, **딥러닝 시계열 예측(scikit-learn `MLPRegressor` 7일 예측)**과 **LLM 맞춤형 페어링 레시피·마케팅 카피(OpenAI API + Mock LLM Fallback)**를 결합해 **산지 직송 농어가(D2C)** 및 **인근 로컬푸드 식당/카페(반경 10km)**를 연결하는 차세대 상생 AI 풀스택 플랫폼입니다.

---

## 주요 아키텍처 & 기술 스택

### 1. Backend (`backend_django/` — Django 5 + DRF + AI Engines)
- **Django ORM & Admin 백오피스 (`table_core/models.py`, `admin.py`)**:
  - `Market` (22개 전국 수산/농산/종합 도매시장), `AuctionRecord` (45일 산지별 경매 시계열 9,211건)
  - `SeasonalPrediction` (`D+0 ~ D+7` 출하량·경락가 예측 및 AI 구매 최적기 코멘트 1,584건)
  - `FarmDirect` (65개 산지 직송 농어가·선주 D2C 파트너), `LocalPlace` (153개 인근 인증 식당/카페)
  - `PairingRecipeLog` (홈쿠킹/캠핑/점주 카피 LLM 생성 로그)
  - Django Admin(`/admin/`)에서 산지 농가/식당 점주/관리자 계정 권한 관리 및 선택한 시장 대상 `AI 7일 딥러닝 예측 재실행` 액션 지원
- **Deep Learning 7일 예측 엔진 (`table_core/services/predictor.py`)**:
  - `StandardScaler` + 다층 퍼셉트론 신경망(`MLPRegressor(64, 32)`)으로 전일·3일·7일 이동평균/모멘텀/요일 주기성을 학습해 향후 7일(`D+1 ~ D+7`) 출하량 및 경락가 변동 예측 + 구매 최적기 코멘트 자동 도출 (`scikit-learn` 미가용 시 NumPy Ridge 회귀 자동 Fallback)
- **LLM 큐레이터 엔진 (`table_core/services/llm_curator.py`)**:
  - `OPENAI_API_KEY` 환경변수 설정 시 OpenAI Chat Completions 연동, 미설정 시 한국 농수산물 도메인 특화 고품질 Fallback으로 제철 브리핑, 3단계 레시피(`홈쿠킹` / `캠핑·야외` / `점주 카피`), 보관 꿀팁, 매장 홍보 카피 즉시 생성
- **기존 FastAPI v3 백엔드 (`backend/`)**: 하위 호환 참조용으로 온전히 보존되어 있습니다.

### 2. Frontend (`frontend/` — React 18 + Vite + Tailwind + Recharts + Leaflet)
- **AI 제철 브리핑 & 딥러닝 7일 예측 차트 (`ForecastChartCard.jsx`, Recharts)**:
  - 최근 7일 실측 추이(`D-7 ~ 오늘`) + 향후 7일 AI 예측(`D+1 ~ D+7`) 출하량(kg) & 경락가(원/kg) 듀얼 축 차트와 최적 구매 타이밍 배너 제공
- **산지 역추적 & D2C 상생 대시보드 (`DirectFarmCard.jsx`)**:
  - 전국 경매 산지 비중 1위(예: 딸기=충남 논산 68.5%) 역추적 및 유통 마진 절감 비교, 농가 소득/탄소 감축 ESG 지표, 직배송 주문 모달 제공
- **LLM 맞춤형 제철 레시피 & 점주 카피 (`LlmRecipeCard.jsx`)**:
  - `홈쿠킹` / `캠핑·야외` / `점주 카피` 모드 실시간 전환, 3단계 조리법, 보관 팁, 원클릭 마케팅 문구 복사 지원
- **인터랙티브 10km 맛집/카페 지도 (`MarketMap.jsx`, Leaflet MarkerCluster)**:
  - 카테고리별 테마(Cyan / Emerald / Rose) 및 마커 클러스터링, 카카오맵 길찾기, 간편 예약 모달

---

## 실행 방법 (포트: 백엔드 `8001` / 프론트엔드 `5174`)

### 1. Django 백엔드 실행 (Port 8001)
```powershell
cd backend_django
.\.venv\Scripts\python.exe manage.py runserver 0.0.0.0:8001
```
- `db.sqlite3`가 없는 초기 상태에서도 `runserver` 실행 시 자동으로 `migrate`와 `seed_agrisea`를 수행해 즉시 기동됩니다.
- 수동 재시딩 및 MLP 모델 재학습:
  ```powershell
  .\.venv\Scripts\python.exe manage.py seed_agrisea --force
  ```
- **Django Admin 백오피스**: `http://localhost:5174/admin/` 또는 `http://localhost:8001/admin/`
  - 관리자 데모 계정: `admin` / `agrisea2026!`
  - 농가·점주 데모 계정: `farmer_nonsan` / `farmer1234!`, `owner_jagalchi` / `owner1234!`

### 2. React 프론트엔드 실행 (Port 5174)
```powershell
cd frontend
npm run dev
```
- 접속 URL: `http://localhost:5174` (Vite 프록시가 `/api`, `/admin`, `/static` 요청을 `http://127.0.0.1:8001`로 전달)

---

## 주요 REST API 명세
- `GET /api/markets?category={SEAFOOD|VEGETABLE|FRUIT|ALL}`: 카테고리별 도매시장 목록 및 당일 1위 급등 품목 반환
- `GET /api/seasonal/dashboard?market_id={id}&category={cat}&item_name={optional}`: 제철 브리핑, 급상승 랭킹, `MLPRegressor` 7일 예측 시계열(`forecast_7d`) 및 구매 최적기 코멘트 반환 (`/api/seasonal/today` 호환 별칭 지원)
- `GET /api/d2c/origin-match?item_name={item}&category={cat}&market_id={id}`: 전국 도매시장 1위 산지 역추적 및 D2C 직송 농가 매칭 (`/api/direct-farms` 호환 별칭 지원)
- `GET /api/places/recommend?market_id={id}&category={cat}&item_name={item}`: 시장 반경 10km 내 추천 식당/카페 목록
- `POST /api/llm/recipe`: 품목·산지·스타일(`home|camping|biz`) 기반 LLM 페어링 레시피 & 마케팅 카피 실시간 생성
- `POST /api/batch/run-detection`: 딥러닝 7일 예측 배치 즉시 재실행
- `GET /api/health`: Django · ML 엔진 상태 및 DB 적재 현황 조회
