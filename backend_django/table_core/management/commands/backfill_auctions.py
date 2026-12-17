from datetime import date, datetime

from django.core.management.base import BaseCommand

from table_core.services.backfill_service import (
    backfill_mof_csv_months,
    backfill_source_range,
)
from table_core.services.public_data_sync import flag_db_outliers


class Command(BaseCommand):
    help = "2025-01-01~오늘 과거 경매 데이터를 재실행 가능하게 백필합니다."

    def add_arguments(self, parser):
        parser.add_argument(
            "--source",
            type=str,
            default="ALL",
            choices=["MOF", "MOF_CSV", "AT", "ALL"],
            help="백필 대상 (MOF, MOF_CSV, AT, ALL)",
        )
        parser.add_argument(
            "--start-date",
            type=str,
            default="2025-01-01",
            help="시작 일자 (YYYY-MM-DD)",
        )
        parser.add_argument(
            "--end-date",
            type=str,
            default=date.today().isoformat(),
            help="종료 일자 (YYYY-MM-DD)",
        )
        parser.add_argument(
            "--num-of-rows",
            type=int,
            default=0,
            help="페이지당 조회 건수 (0이면 기본값: MOF 100 / AT 1000)",
        )
        parser.add_argument(
            "--max-pages",
            type=int,
            default=0,
            help="일자/시장당 최대 페이지 수 (0이면 기본값: MOF 80 / AT 10)",
        )
        parser.add_argument(
            "--retry-errors",
            action="store_true",
            help="이전 실행에서 ERROR로 기록된 날짜도 재시도",
        )
        parser.add_argument(
            "--post-filter",
            action="store_true",
            help="백필 전체 종료 후 전체 기간 기준 이상치 후처리(flag_db_outliers) 1회 실행",
        )
        parser.add_argument(
            "--priority-only",
            action="store_true",
            help="1순위 구간(최근 35일 + 전년 동월)만 우선 백필",
        )
        parser.add_argument(
            "--market-ids",
            type=str,
            default="",
            help="대상 시장 ID 목록 (쉼표 구분, 예: 2,5)",
        )
        parser.add_argument(
            "--skip-min-records",
            type=int,
            default=5,
            help="이미 DB에 해당 건수 이상 적재된 시장·날짜는 API 재호출 스킵 (0이면 비활성)",
        )
        parser.add_argument(
            "--cannery-priority",
            action="store_true",
            help="통조림 주요 해산물(굴·고등어·꽁치 등) 및 주산지 위판장 우선 백필",
        )
        parser.add_argument(
            "--cannery-only",
            action="store_true",
            help="통조림 주요 해산물(굴·고등어·꽁치 등)만 필터링해 백필",
        )
        parser.add_argument(
            "--items",
            type=str,
            default="",
            help="우선/대상 품목 목록 (쉼표 구분, 예: 굴,고등어,꽁치)",
        )

    def handle(self, *args, **options):
        start_dt = datetime.strptime(options["start_date"], "%Y-%m-%d").date()
        end_dt = datetime.strptime(options["end_date"], "%Y-%m-%d").date()
        n_rows = options["num_of_rows"] or None
        m_pages = options["max_pages"] or None
        raw_mkt_ids = (options.get("market_ids") or "").strip()
        market_ids = [
            int(x.strip()) for x in raw_mkt_ids.split(",") if x.strip().isdigit()
        ] or None
        priority_only = bool(options.get("priority_only"))
        skip_min_records = max(0, int(options.get("skip_min_records") or 0))
        cannery_priority = bool(options.get("cannery_priority"))
        cannery_only = bool(options.get("cannery_only"))
        raw_items = (options.get("items") or "").strip()
        priority_items = tuple(
            x.strip() for x in raw_items.split(",") if x.strip()
        ) or None

        if options["source"] == "MOF_CSV":
            self.stdout.write(f"📁 [MOF_CSV] 월간 파일데이터 백필 시작: {start_dt} ~ {end_dt}")
            stats = backfill_mof_csv_months(
                start_date=start_dt,
                end_date=end_dt,
                run_post_filter=False,
            )
            self.stdout.write(
                f"  -> 월 {len(stats['months_processed'])}개 ({stats['success_days']}일) | "
                f"원본 {stats['total_raw_rows']:,}건 -> 적재 {stats['total_upserted']:,}건 "
                f"(수집 제외 {stats['total_outliers_excluded']:,}건)"
            )
            sources = []
        else:
            sources = ["MOF", "AT"] if options["source"] == "ALL" else [options["source"]]
        for src in sources:
            self.stdout.write(f"📦 [{src}] 백필 시작: {start_dt} ~ {end_dt}")
            stats = backfill_source_range(
                source=src,
                start_date=start_dt,
                end_date=end_dt,
                num_of_rows=n_rows,
                max_pages=m_pages,
                retry_errors=options["retry_errors"],
                run_post_filter=False,
                priority_only=priority_only,
                market_ids=market_ids,
                skip_existing_min_records=skip_min_records,
                cannery_priority=cannery_priority,
                cannery_only=cannery_only,
                priority_items=priority_items,
            )
            self.stdout.write(
                f"  -> 완료 {stats['success_days']}일 / 휴장(빈응답) {stats['empty_holiday_days']}일 / "
                f"건너뜀 {stats['skipped_days']}일 / 오류 {len(stats['error_days'])}일 | "
                f"원본 {stats['total_raw_rows']:,}건 -> 적재 {stats['total_upserted']:,}건 "
                f"(수집 제외 {stats['total_outliers_excluded']:,}건)"
            )
            if stats["stopped_reason"] == "RATE_LIMITED":
                self.stdout.write(
                    self.style.WARNING(
                        f"  ⚠️ [{src}] 일일 트래픽 한도 도달로 중단 (재개 일자: {stats['resume_from']})"
                    )
                )

        if options["post_filter"]:
            post = flag_db_outliers()
            self.stdout.write(
                self.style.SUCCESS(
                    f"🧹 전체 기간 후처리 완료: 점검 {post.get('checked', 0):,}건 · "
                    f"신규 격리 {post['newly_isolated']:,}건 · 누적 격리 {post['total_isolated']:,}건"
                )
            )
