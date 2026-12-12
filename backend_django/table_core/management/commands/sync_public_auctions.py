from datetime import datetime

from django.core.management.base import BaseCommand

from table_core.services.predictor import run_forecast_pipeline
from table_core.services.public_data_sync import (
    check_at_api_status,
    sync_at_auctions,
    sync_at_markets,
    sync_mof_auctions,
    sync_mof_markets,
)


class Command(BaseCommand):
    help = "공공데이터포털(해양수산부 수협 위판장 · aT 도매시장) 데이터를 동기화합니다."

    def add_arguments(self, parser):
        parser.add_argument(
            "--days",
            type=int,
            default=3,
            help="최근 며칠치 위탁판매 데이터를 동기화할지 지정 (기본: 3일)",
        )
        parser.add_argument(
            "--base-date",
            type=str,
            default="",
            help="기준 일자 (YYYYMMDD). 미지정 시 오늘 날짜 기준",
        )
        parser.add_argument(
            "--max-pages",
            type=int,
            default=60,
            help="일자별 최대 조회 페이지 수 (페이지당 100건, 기본: 60)",
        )
        parser.add_argument(
            "--create-markets",
            action="store_true",
            help="기존 22개 시장에 매칭되지 않는 신규 수협 위판장도 Market 테이블에 추가",
        )
        parser.add_argument(
            "--retrain",
            action="store_true",
            help="동기화 후 딥러닝 7일 예측 배치를 재실행",
        )
        parser.add_argument(
            "--check-at",
            action="store_true",
            help="한국농수산식품유통공사(aT) API 응답 상태도 함께 점검",
        )

    def handle(self, *args, **options):
        base_dt = None
        if options["base_date"]:
            base_dt = datetime.strptime(options["base_date"], "%Y%m%d").date()

        self.stdout.write("🌊 [1/2] 해양수산부 수협 산지조합 위판장 마스터 동기화...")
        mkt_stats = sync_mof_markets(create_missing=options["create_markets"])
        self.stdout.write(
            self.style.SUCCESS(
                f"  -> 조회 {mkt_stats['fetched']}곳 / 기존 시장 매칭 {mkt_stats['linked']}곳 / 신규 생성 {mkt_stats['created']}곳"
            )
        )

        self.stdout.write("🐟 [2/4] 해양수산부 위판장별 위탁판매 현황 동기화...")
        sale_stats = sync_mof_auctions(
            days=options["days"],
            base_date=base_dt,
            max_pages=options["max_pages"],
        )
        self.stdout.write(
            self.style.SUCCESS(
                f"  -> {sale_stats['days']}일치 원본 {sale_stats['raw_rows']}건 중 "
                f"이상치 {sale_stats.get('outliers_excluded', 0)}건 제외 · "
                f"매칭 {sale_stats['matched_rows']}건 -> AuctionRecord {sale_stats['upserted']}건 적재 완료"
            )
        )

        self.stdout.write("🏛️ [3/4] aT(농수산유통공사) 공영도매시장 마스터 동기화...")
        at_mkt_stats = sync_at_markets()
        self.stdout.write(
            self.style.SUCCESS(
                f"  -> 조회 {at_mkt_stats['fetched']}곳 / 기존 시장 코드 연결 {at_mkt_stats['linked']}곳"
            )
        )

        self.stdout.write("🥬 [4/4] aT 공영도매시장 정산정보(katSale) 동기화...")
        at_sale_stats = sync_at_auctions(
            days=options["days"],
            base_date=base_dt,
            max_pages=min(options["max_pages"], 3),
        )
        self.stdout.write(
            self.style.SUCCESS(
                f"  -> {at_sale_stats['markets']}개 시장 · {at_sale_stats['days']}일치 원본 {at_sale_stats['raw_rows']}건 "
                f"(이상치 {at_sale_stats.get('outliers_excluded', 0)}건 제외) "
                f"-> AuctionRecord {at_sale_stats['upserted']}건 적재 완료"
            )
        )
        post = at_sale_stats.get("post_filter") or sale_stats.get("post_filter")
        if post:
            self.stdout.write(
                self.style.SUCCESS(
                    f"🛡️ [후처리] 전체 {post['checked']}건 점검 · 신규 격리 {post['newly_isolated']}건 · "
                    f"복구 {post['recovered']}건 (누적 격리 {post['total_isolated']}건)"
                )
            )

        if options["retrain"]:
            self.stdout.write("🤖 딥러닝 7일 예측 배치 재실행 중...")
            pred_stats = run_forecast_pipeline()
            self.stdout.write(self.style.SUCCESS(f"  -> 예측 완료: {pred_stats}"))

        if options["check_at"]:
            self.stdout.write("🥬 aT(한국농수산식품유통공사) API 상태 점검...")
            for label, info in check_at_api_status().items():
                status = "OK" if info["ok"] else "NOT READY"
                self.stdout.write(f"  - {label}: [{status}] {info['snippet']}")
