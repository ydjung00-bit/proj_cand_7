from datetime import date
from unittest.mock import patch

from django.test import TestCase

from table_core.models import (
    AuctionRecord,
    BackfillCheckpoint,
    CategoryType,
    Market,
    MarketType,
    SeasonalPrediction,
)
from table_core.services.backfill_service import (
    backfill_source_range,
    ingest_mof_csv_bytes,
)
from table_core.services.origin_matcher import trace_top_origin
from table_core.services.predictor import (
    _build_optimal_buy_comment,
    compute_sea_temp_features_for_date,
    run_forecast_pipeline,
)
from table_core.services.sea_temp_sync import (
    fill_missing_sea_temp_series,
    map_markets_to_tide_stations,
)
from table_core.services.public_data_sync import (
    ApiRateLimitError,
    OUTLIER_HIGH_RATIO,
    OUTLIER_LOW_RATIO,
    _safe_get_json,
    filter_outliers,
    flag_db_outliers,
    sync_mof_auctions,
    unit_price,
)


class MofUnitPriceAndOutlierTests(TestCase):
    def setUp(self):
        self.oyster_rows = [
            # 굴수하식수산업협동조합 유통판매과 (5행 -> 정상 통과)
            {
                "위판일자": "2026-10-22",
                "조합명": "굴수하식수산업협동조합",
                "위판장명": "유통판매과",
                "수산물표준코드명": "굴(참굴)",
                "물량(킬로그램)": 68680,
                "총 판매액": "594,924,000",
                "평균가": 85945,
            },
            {
                "위판일자": "2026-10-23",
                "조합명": "굴수하식수산업협동조합",
                "위판장명": "유통판매과",
                "수산물표준코드명": "굴(참굴)",
                "물량(킬로그램)": 76500,
                "총 판매액": "581,968,000",
                "평균가": 85945,
            },
            {
                "위판일자": "2026-10-26",
                "조합명": "굴수하식수산업협동조합",
                "위판장명": "유통판매과",
                "수산물표준코드명": "굴(참굴)",
                "물량(킬로그램)": 106580,
                "총 판매액": "846,735,000",
                "평균가": 85945,
            },
            {
                "위판일자": "2026-10-28",
                "조합명": "굴수하식수산업협동조합",
                "위판장명": "유통판매과",
                "수산물표준코드명": "굴(참굴)",
                "물량(킬로그램)": 108810,
                "총 판매액": "898,829,000",
                "평균가": 85945,
            },
            {
                "위판일자": "2026-10-30",
                "조합명": "굴수하식수산업협동조합",
                "위판장명": "유통판매과",
                "수산물표준코드명": "굴(참굴)",
                "물량(킬로그램)": 106260,
                "총 판매액": "1,082,615,000",
                "평균가": 85945,
            },
            # 통영수산업협동조합 도천위판장 (3행 -> 250원/kg, 이상치 제외)
            {
                "위판일자": "2026-10-07",
                "조합명": "통영수산업협동조합",
                "위판장명": "도천위판장",
                "수산물표준코드명": "굴(참굴)",
                "물량(킬로그램)": 13040,
                "총 판매액": "3,260,000",
                "평균가": 2500,
            },
            {
                "위판일자": "2026-10-09",
                "조합명": "통영수산업협동조합",
                "위판장명": "도천위판장",
                "수산물표준코드명": "굴(참굴)",
                "물량(킬로그램)": 15190,
                "총 판매액": "3,797,500",
                "평균가": 2500,
            },
            {
                "위판일자": "2026-10-21",
                "조합명": "통영수산업협동조합",
                "위판장명": "도천위판장",
                "수산물표준코드명": "굴(참굴)",
                "물량(킬로그램)": 14000,
                "총 판매액": "3,500,000",
                "평균가": 2500,
            },
            # 통영수산업협동조합 견유위판장 (4행 -> 정상 통과)
            {
                "위판일자": "2026-10-23",
                "조합명": "통영수산업협동조합",
                "위판장명": "견유위판장",
                "수산물표준코드명": "굴(참굴)",
                "물량(킬로그램)": 10495,
                "총 판매액": "88,335,800",
                "평균가": 84170,
            },
            {
                "위판일자": "2026-10-26",
                "조합명": "통영수산업협동조합",
                "위판장명": "견유위판장",
                "수산물표준코드명": "굴(참굴)",
                "물량(킬로그램)": 8921,
                "총 판매액": "73,403,400",
                "평균가": 82280,
            },
            {
                "위판일자": "2026-10-27",
                "조합명": "통영수산업협동조합",
                "위판장명": "견유위판장",
                "수산물표준코드명": "굴(참굴)",
                "물량(킬로그램)": 13548,
                "총 판매액": "105,967,400",
                "평균가": 78220,
            },
            {
                "위판일자": "2026-10-29",
                "조합명": "통영수산업협동조합",
                "위판장명": "견유위판장",
                "수산물표준코드명": "굴(참굴)",
                "물량(킬로그램)": 15331,
                "총 판매액": "127,605,200",
                "평균가": 83230,
            },
        ]

    def test_oyster_october_2026_sample_filtering_and_logging(self):
        self.assertEqual(OUTLIER_LOW_RATIO, 0.2)
        self.assertEqual(OUTLIER_HIGH_RATIO, 5.0)

        with self.assertLogs("table_core.services.public_data_sync", level="WARNING") as cm:
            filtered = filter_outliers(self.oyster_rows)

        self.assertEqual(len(filtered), 9)

        gulsu = [r for r in filtered if r["조합명"] == "굴수하식수산업협동조합"]
        self.assertEqual(len(gulsu), 5)
        self.assertEqual(
            [round(r["단가_원perkg"]) for r in gulsu],
            [8662, 7607, 7945, 8261, 10188],
        )

        gyeonyu = [r for r in filtered if r["위판장명"] == "견유위판장"]
        self.assertEqual(len(gyeonyu), 4)
        self.assertEqual(
            [round(r["단가_원perkg"]) for r in gyeonyu],
            [8417, 8228, 7822, 8323],
        )

        docheon = [r for r in filtered if r["위판장명"] == "도천위판장"]
        self.assertEqual(len(docheon), 0)

        log_text = "\n".join(cm.output)
        self.assertIn("이상치 3건 제외", log_text)
        self.assertIn("도천위판장", log_text)
        self.assertIn("250원/kg", log_text)

    def test_under_five_rows_skips_median_outlier_filter(self):
        rows = [
            {"수산물표준코드명": "소량어종", "물량(킬로그램)": 100, "총 판매액": 1000000},
            {"수산물표준코드명": "소량어종", "물량(킬로그램)": 100, "총 판매액": 1000000},
            {"수산물표준코드명": "소량어종", "물량(킬로그램)": 100, "총 판매액": 1000000},
            {"수산물표준코드명": "소량어종", "물량(킬로그램)": 100, "총 판매액": 10000},  # 100원/kg
        ]
        filtered = filter_outliers(rows)
        self.assertEqual(len(filtered), 4)

    def test_zero_or_negative_volume_and_amount_excluded(self):
        self.assertIsNone(unit_price({"물량(킬로그램)": 0, "총 판매액": 10000}))
        self.assertIsNone(unit_price({"물량(킬로그램)": -5, "총 판매액": 10000}))
        self.assertIsNone(unit_price({"물량(킬로그램)": 10, "총 판매액": 0}))
        self.assertIsNone(unit_price({"물량(킬로그램)": 10, "총 판매액": -500}))

    def test_sync_mof_auctions_uses_total_over_kg_and_drops_outliers(self):
        tongyeong = Market.objects.create(
            id=3,
            name="통영수협위판장",
            short_name="통영수협(경남)",
            market_type=MarketType.SEAFOOD,
            region="경남",
            address="경남 통영시",
            lat=34.8414,
            lon=128.4256,
            external_code="351001",
            data_source="MOF_SUHYUP",
        )
        mof_api_rows = [
            {
                "csmtDe": "20261023",
                "mxtrCode": "351",
                "mxtrNm": "통영수산업협동조합",
                "csmtmktCode": "351001",
                "csmtmktNm": "견유위판장",
                "mprcStdCodeNm": "굴(참굴)",
                "csmtWt": "10495",
                "csmtAmount": "88335800",
                "csmtUntpc": "84170",
                "orgplceSeNm": "경남 통영",
            },
            {
                "csmtDe": "20261023",
                "mxtrCode": "351",
                "mxtrNm": "통영수산업협동조합",
                "csmtmktCode": "351001",
                "csmtmktNm": "도천위판장",
                "mprcStdCodeNm": "굴(참굴)",
                "csmtWt": "14000",
                "csmtAmount": "3500000",
                "csmtUntpc": "2500",
                "orgplceSeNm": "경남 통영",
            },
            # Add 3 more normal rows so sample size >= 5
            {
                "csmtDe": "20261023",
                "mxtrCode": "999",
                "mxtrNm": "굴수하식수산업협동조합",
                "csmtmktCode": "999001",
                "csmtmktNm": "유통판매과",
                "mprcStdCodeNm": "굴(참굴)",
                "csmtWt": "68680",
                "csmtAmount": "594924000",
                "csmtUntpc": "85945",
                "orgplceSeNm": "경남 통영",
            },
            {
                "csmtDe": "20261023",
                "mxtrCode": "999",
                "mxtrNm": "굴수하식수산업협동조합",
                "csmtmktCode": "999001",
                "csmtmktNm": "유통판매과",
                "mprcStdCodeNm": "굴(참굴)",
                "csmtWt": "76500",
                "csmtAmount": "581968000",
                "csmtUntpc": "85945",
                "orgplceSeNm": "경남 통영",
            },
            {
                "csmtDe": "20261023",
                "mxtrCode": "999",
                "mxtrNm": "굴수하식수산업협동조합",
                "csmtmktCode": "999001",
                "csmtmktNm": "유통판매과",
                "mprcStdCodeNm": "굴(참굴)",
                "csmtWt": "106580",
                "csmtAmount": "846735000",
                "csmtUntpc": "85945",
                "orgplceSeNm": "경남 통영",
            },
        ]

        with patch(
            "table_core.services.public_data_sync.fetch_mof_sales_for_date",
            return_value=mof_api_rows,
        ):
            stats = sync_mof_auctions(days=1, base_date=date(2026, 10, 23), max_pages=1)

        self.assertEqual(stats["outliers_excluded"], 1)
        rec = AuctionRecord.objects.get(
            market=tongyeong,
            category_type=CategoryType.SEAFOOD,
            item_name="굴",
            auction_date=date(2026, 10, 23),
        )
        self.assertEqual(rec.volume_kg, 262255.0)
        self.assertEqual(round(rec.avg_price_per_kg), 8053)


class PostFilterAndIsolationTests(TestCase):
    def setUp(self):
        self.market = Market.objects.create(
            id=101,
            name="테스트수협위판장",
            short_name="테스트수협(경남)",
            market_type=MarketType.SEAFOOD,
            region="경남",
            address="경남 테스트",
            lat=35.0,
            lon=128.0,
        )

    def test_filter_outliers_uses_db_history_plus_incoming_batch(self):
        # 4 normal DB records (~10,000원/kg) -> below 5 alone, reaches 5 with 2 incoming rows
        for idx in range(4):
            AuctionRecord.objects.create(
                market=self.market,
                category_type=CategoryType.SEAFOOD,
                item_name="굴",
                origin_region="경남 통영",
                volume_kg=1000.0,
                avg_price_per_kg=10000.0,
                auction_date=date(2026, 12, idx + 1),
            )
        incoming = [
            {
                "csmtDe": "20261205",
                "mprcStdCodeNm": "굴(참굴)",
                "csmtWt": "100",
                "csmtAmount": "950000",  # 9,500원/kg -> pass
            },
            {
                "csmtDe": "20261205",
                "mprcStdCodeNm": "굴(참굴)",
                "csmtWt": "100",
                "csmtAmount": "25000",  # 250원/kg -> outlier against DB+batch median (10,000)
            },
        ]
        filtered = filter_outliers(incoming)
        self.assertEqual(len(filtered), 1)
        self.assertEqual(round(filtered[0]["단가_원perkg"]), 9500)

    def test_flag_db_outliers_isolates_and_excludes_from_predictor_and_origin(self):
        for idx in range(5):
            AuctionRecord.objects.create(
                market=self.market,
                category_type=CategoryType.SEAFOOD,
                item_name="방어",
                origin_region="제주 모슬포",
                volume_kg=500.0,
                avg_price_per_kg=18000.0,
                auction_date=date(2026, 12, idx + 1),
            )
        bad_row = AuctionRecord.objects.create(
            market=self.market,
            category_type=CategoryType.SEAFOOD,
            item_name="방어",
            origin_region="이상치산지",
            volume_kg=99999.0,
            avg_price_per_kg=500.0,  # < 18,000 * 0.2 (3,600)
            auction_date=date(2026, 12, 5),
        )

        with self.assertLogs("table_core.services.public_data_sync", level="WARNING"):
            post = flag_db_outliers()

        self.assertEqual(post["newly_isolated"], 1)
        self.assertEqual(post["total_isolated"], 1)
        bad_row.refresh_from_db()
        self.assertTrue(bad_row.is_outlier)

        # Excluded from origin matcher & predictor (99,999kg bad origin must NOT win)
        origin_res = trace_top_origin("방어", category_type=CategoryType.SEAFOOD)
        self.assertEqual(origin_res["top_origin"], "제주 모슬포")

        run_forecast_pipeline()
        d0 = SeasonalPrediction.objects.get(
            market=self.market, item_name="방어", day_offset=0
        )
        self.assertEqual(d0.predicted_volume_kg, 500.0)
        self.assertEqual(d0.predicted_price_per_kg, 18000.0)


class SeaTemperatureFeatureTests(TestCase):
    def test_station_mapping_within_30km_and_unmapped_over_30km(self):
        coastal = Market.objects.create(
            id=201,
            name="통영수협위판장_테스트",
            short_name="통영_테스트",
            market_type=MarketType.SEAFOOD,
            region="경남",
            address="경남 통영시",
            lat=34.8414,
            lon=128.4256,
        )
        inland = Market.objects.create(
            id=202,
            name="대전도매시장_테스트",
            short_name="대전_테스트",
            market_type=MarketType.AGRI,
            region="대전",
            address="대전 대덕구",
            lat=36.3504,
            lon=127.3845,
        )
        res = map_markets_to_tide_stations(max_distance_km=30.0)
        self.assertEqual(res["mapped_count"], 1)
        self.assertEqual(res["unmapped_count"], 1)

        coastal.refresh_from_db()
        inland.refresh_from_db()
        self.assertEqual(coastal.tide_station_code, "DT_0014")
        self.assertLessEqual(coastal.tide_station_distance_km, 30.0)
        self.assertEqual(inland.tide_station_code, "")
        self.assertGreater(inland.tide_station_distance_km, 30.0)

    def test_missing_day_forward_fill_and_three_day_missing_flag(self):
        observed = {
            date(2026, 12, 1): (15.0, 300),
            # 12-02 missing (1 day) -> forward fill 15.0, is_missing=False
            date(2026, 12, 3): (14.6, 300),
            # 12-04..12-07 missing (4 days) -> 12-06, 12-07 flagged is_missing=True
        }
        rows = fill_missing_sea_temp_series(
            observed, date(2026, 12, 1), date(2026, 12, 7)
        )
        self.assertEqual(len(rows), 7)
        self.assertEqual(rows[1]["avg_temp_c"], 15.0)
        self.assertFalse(rows[1]["is_missing"])
        self.assertEqual(rows[1]["consecutive_missing_days"], 1)

        self.assertEqual(rows[4]["avg_temp_c"], 14.6)
        self.assertFalse(rows[4]["is_missing"])  # 2nd consecutive missing day
        self.assertTrue(rows[5]["is_missing"])  # 3rd consecutive missing day
        self.assertEqual(rows[5]["consecutive_missing_days"], 3)
        self.assertTrue(rows[6]["is_missing"])  # 4th consecutive missing day

    def test_sea_temp_delta_rapid_flag_lags_anomaly_and_missing(self):
        temp_by_date = {
            date(2025, 12, 10): (14.5, False),
            date(2026, 12, 3): (16.0, False),
            date(2026, 12, 5): (15.8, False),
            date(2026, 12, 6): (15.5, False),
            date(2026, 12, 7): (15.2, False),
            date(2026, 12, 8): (15.0, False),
            date(2026, 12, 9): (14.2, False),
            date(2026, 12, 10): (12.9, False),  # d3 = 12.9 - 15.2 = -2.3
        }
        feats = compute_sea_temp_features_for_date(temp_by_date, date(2026, 12, 10))
        self.assertEqual(feats["temp_avg"], 12.9)
        self.assertAlmostEqual(feats["temp_d1"], -1.3, places=2)
        self.assertAlmostEqual(feats["temp_d3"], -2.3, places=2)
        self.assertAlmostEqual(feats["temp_d7"], -3.1, places=2)
        self.assertEqual(feats["temp_rapid_flag"], 1.0)
        self.assertAlmostEqual(feats["temp_anomaly"], -1.6, places=2)
        self.assertAlmostEqual(feats["temp_d3_lag1"], -1.3, places=2)  # 14.2 - 15.5
        self.assertAlmostEqual(feats["temp_d3_lag2"], -0.8, places=2)  # 15.0 - 15.8
        self.assertEqual(feats["temp_missing_flag"], 0.0)

        missing_feats = compute_sea_temp_features_for_date({}, date(2026, 12, 10))
        self.assertEqual(missing_feats["temp_avg"], 0.0)
        self.assertEqual(missing_feats["temp_rapid_flag"], 0.0)
        self.assertEqual(missing_feats["temp_missing_flag"], 1.0)

    def test_briefing_comment_rapid_change_only_for_mapped_markets(self):
        pts = [
            {
                "day_offset": 1,
                "target_date": date(2026, 12, 11),
                "predicted_volume_kg": 1000.0,
                "predicted_price_per_kg": 8000.0,
                "surge_ratio": 180.0,
            }
        ]
        sea_info = {"temp_rapid_flag": 1.0, "temp_d3": -2.3}
        mapped_msg = _build_optimal_buy_comment(
            item_name="굴",
            top_origin="경남 통영",
            future_points=pts,
            avg_30d_price=8200.0,
            sea_temp_info=sea_info,
            is_mapped_station=True,
        )
        self.assertIn("인근 해수온이 3일간 2.3℃ 하락해 출하량 변동이 예상됩니다.", mapped_msg)

        unmapped_msg = _build_optimal_buy_comment(
            item_name="굴",
            top_origin="경남 통영",
            future_points=pts,
            avg_30d_price=8200.0,
            sea_temp_info=sea_info,
            is_mapped_station=False,
        )
        self.assertNotIn("인근 해수온", unmapped_msg)


class BackfillResumableTests(TestCase):
    def setUp(self):
        self.market = Market.objects.create(
            id=301,
            name="통영수협위판장_백필",
            short_name="통영_백필",
            market_type=MarketType.SEAFOOD,
            region="경남",
            address="경남 통영시",
            lat=34.8414,
            lon=128.4256,
            external_code="351001",
            data_source="MOF_SUHYUP",
        )

    def test_backfill_skips_completed_and_distinguishes_holiday_vs_error(self):
        BackfillCheckpoint.objects.create(
            source="MOF",
            target_date=date(2025, 1, 1),
            status=BackfillCheckpoint.STATUS_SUCCESS,
            raw_rows=10,
            upserted_rows=1,
        )

        def fake_sync(days=1, base_date=None, **kwargs):
            if base_date == date(2025, 1, 2):
                return {"raw_rows": 0, "upserted": 0, "outliers_excluded": 0}
            if base_date == date(2025, 1, 3):
                raise RuntimeError("temporary network failure")
            return {"raw_rows": 5, "upserted": 2, "outliers_excluded": 0}

        with patch(
            "table_core.services.backfill_service.sync_mof_auctions",
            side_effect=fake_sync,
        ):
            res = backfill_source_range(
                source="MOF",
                start_date=date(2025, 1, 1),
                end_date=date(2025, 1, 4),
                run_post_filter=False,
            )

        self.assertEqual(res["skipped_days"], 1)
        self.assertEqual(res["empty_holiday_days"], 1)
        self.assertEqual(res["success_days"], 1)
        self.assertEqual(len(res["error_days"]), 1)
        self.assertEqual(res["error_days"][0]["date"], "2025-01-03")
        self.assertIsNone(res["post_filter"])
        self.assertEqual(
            BackfillCheckpoint.objects.get(source="MOF", target_date=date(2025, 1, 2)).status,
            BackfillCheckpoint.STATUS_EMPTY_HOLIDAY,
        )
        self.assertEqual(
            BackfillCheckpoint.objects.get(source="MOF", target_date=date(2025, 1, 3)).status,
            BackfillCheckpoint.STATUS_ERROR,
        )

    def test_backfill_stops_cleanly_on_rate_limit_and_skips_mid_run_post_filter(self):
        calls = []

        def fake_sync(days=1, base_date=None, **kwargs):
            calls.append((base_date, kwargs.get("run_post_filter")))
            if base_date == date(2025, 1, 2):
                raise ApiRateLimitError("429 quota exceeded")
            return {"raw_rows": 3, "upserted": 1, "outliers_excluded": 0}

        with patch(
            "table_core.services.backfill_service.sync_mof_auctions",
            side_effect=fake_sync,
        ), patch(
            "table_core.services.backfill_service.flag_db_outliers"
        ) as mock_post:
            res = backfill_source_range(
                source="MOF",
                start_date=date(2025, 1, 1),
                end_date=date(2025, 1, 3),
                run_post_filter=False,
            )

        mock_post.assert_not_called()
        self.assertEqual(res["stopped_reason"], "RATE_LIMITED")
        self.assertEqual(res["resume_from"], "2025-01-02")
        self.assertEqual(len(calls), 2)
        self.assertFalse(calls[0][1])
        self.assertEqual(
            BackfillCheckpoint.objects.get(source="MOF", target_date=date(2025, 1, 2)).status,
            BackfillCheckpoint.STATUS_RATE_LIMITED,
        )

    def test_safe_get_json_raises_rate_limit_error_on_429(self):
        class FakeResp:
            status_code = 429
            text = "LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS_ERROR"

        with patch(
            "table_core.services.public_data_sync.requests.get",
            return_value=FakeResp(),
        ):
            with self.assertRaises(ApiRateLimitError):
                _safe_get_json("https://example.com", {"serviceKey": "secret"})

    def test_ingest_mof_csv_applies_unit_price_outliers_and_skips_checkpoint(self):
        BackfillCheckpoint.objects.create(
            source="MOF",
            target_date=date(2026, 10, 22),
            status=BackfillCheckpoint.STATUS_SUCCESS,
            raw_rows=1,
            upserted_rows=1,
        )
        csv_text = (
            '"위판일자","산지조합코드","산지조합명","위판장코드","위판장명","수산물표준코드","수산물표준코드명","어종상태코드","어종상태명","상품규격명","상품단위명","수량","물량(킬로그램)","최고가","최저가","평균가","총 판매액","데이터기준일자"\n'
            '"2026-10-22","351","통영수산업협동조합","351001","견유위판장","1","굴(참굴)","10","활어","상","상자","1","1000","8000","8000","8000","8000000","2026-10-31"\n'
            '"2026-10-23","351","통영수산업협동조합","351001","견유위판장","1","굴(참굴)","10","활어","상","상자","1","10495","84170","84170","84170","88335800","2026-10-31"\n'
            '"2026-10-23","351","통영수산업협동조합","351001","견유위판장","1","굴(참굴)","10","활어","상","상자","1","10000","82000","82000","82000","82000000","2026-10-31"\n'
            '"2026-10-23","351","통영수산업협동조합","351001","견유위판장","1","굴(참굴)","10","활어","상","상자","1","10000","80000","80000","80000","80000000","2026-10-31"\n'
            '"2026-10-23","351","통영수산업협동조합","351001","견유위판장","1","굴(참굴)","10","활어","상","상자","1","10000","81000","81000","81000","81000000","2026-10-31"\n'
            '"2026-10-23","351","통영수산업협동조합","351001","도천위판장","1","굴(참굴)","10","활어","상","상자","1","14000","2500","2500","2500","3500000","2026-10-31"\n'
        )
        res = ingest_mof_csv_bytes(
            csv_text.encode("cp949"),
            start_date=date(2026, 10, 22),
            end_date=date(2026, 10, 23),
        )
        self.assertEqual(res["skipped_days"], 1)
        self.assertEqual(res["success_days"], 1)
        self.assertEqual(res["total_outliers_excluded"], 1)
        rec = AuctionRecord.objects.get(
            market=self.market,
            item_name="굴",
            auction_date=date(2026, 10, 23),
        )
        self.assertEqual(rec.volume_kg, 40495.0)
        self.assertAlmostEqual(rec.avg_price_per_kg, 8182.14, places=1)


class SeasonalBaselineAndStatusTests(TestCase):
    def test_yoy_same_month_priority_and_recent_90d_fallback(self):
        import pandas as pd
        from table_core.services.predictor import (
            BASELINE_TYPE_RECENT_90D,
            BASELINE_TYPE_YOY,
            compute_seasonal_baseline,
        )

        # Case 1: Has previous year same month (2025-10) -> YOY_SAME_MONTH
        rows = [
            {"auction_date": date(2025, 10, 1), "volume_kg": 100.0, "avg_price_per_kg": 8000.0},
            {"auction_date": date(2025, 10, 5), "volume_kg": 200.0, "avg_price_per_kg": 8200.0},
            {"auction_date": date(2025, 10, 10), "volume_kg": 300.0, "avg_price_per_kg": 8400.0},
            {"auction_date": date(2025, 11, 1), "volume_kg": 999.0, "avg_price_per_kg": 9999.0},
            {"auction_date": date(2026, 9, 15), "volume_kg": 50.0, "avg_price_per_kg": 9000.0},
            {"auction_date": date(2026, 10, 20), "volume_kg": 400.0, "avg_price_per_kg": 7500.0},
        ]
        df = pd.DataFrame(rows)
        avg_v, avg_p, b_type, b_days, is_small = compute_seasonal_baseline(
            df, date(2026, 10, 20), CategoryType.SEAFOOD
        )
        self.assertEqual(b_type, BASELINE_TYPE_YOY)
        self.assertEqual(b_days, 3)
        self.assertAlmostEqual(avg_v, 200.0, places=1)
        self.assertAlmostEqual(avg_p, 8200.0, places=1)
        self.assertFalse(is_small)

        # Case 2: No previous year same month -> RECENT_90D fallback
        df_no_yoy = pd.DataFrame(
            [
                {"auction_date": date(2026, 8, 1), "volume_kg": 60.0, "avg_price_per_kg": 5000.0},
                {"auction_date": date(2026, 8, 15), "volume_kg": 80.0, "avg_price_per_kg": 5200.0},
                {"auction_date": date(2026, 9, 1), "volume_kg": 100.0, "avg_price_per_kg": 5400.0},
                {"auction_date": date(2026, 10, 20), "volume_kg": 240.0, "avg_price_per_kg": 4800.0},
            ]
        )
        avg_v2, avg_p2, b_type2, b_days2, is_small2 = compute_seasonal_baseline(
            df_no_yoy, date(2026, 10, 20), CategoryType.SEAFOOD
        )
        self.assertEqual(b_type2, BASELINE_TYPE_RECENT_90D)
        self.assertEqual(b_days2, 3)
        self.assertAlmostEqual(avg_v2, 80.0, places=1)
        self.assertFalse(is_small2)

    def test_category_volume_floor_and_min_days_small_status(self):
        import pandas as pd
        from table_core.services.predictor import (
            STATUS_ENTERING,
            STATUS_ENDING,
            STATUS_NEW_SMALL,
            STATUS_PEAK,
            STATUS_STABLE,
            classify_seasonal_status,
            compute_seasonal_baseline,
        )

        # 30kg average: small for SEAFOOD (<50kg), valid for VEGETABLE (>=20kg)
        df = pd.DataFrame(
            [
                {"auction_date": date(2026, 9, 1), "volume_kg": 30.0, "avg_price_per_kg": 4000.0},
                {"auction_date": date(2026, 9, 10), "volume_kg": 30.0, "avg_price_per_kg": 4000.0},
                {"auction_date": date(2026, 9, 20), "volume_kg": 30.0, "avg_price_per_kg": 4000.0},
                {"auction_date": date(2026, 10, 20), "volume_kg": 90.0, "avg_price_per_kg": 3800.0},
            ]
        )
        _, _, _, _, seafood_small = compute_seasonal_baseline(
            df, date(2026, 10, 20), CategoryType.SEAFOOD
        )
        _, _, _, _, veg_small = compute_seasonal_baseline(
            df, date(2026, 10, 20), CategoryType.VEGETABLE
        )
        self.assertTrue(seafood_small)
        self.assertFalse(veg_small)

        # Fewer than 3 trading days -> always small/new
        df_short = pd.DataFrame(
            [
                {"auction_date": date(2026, 9, 1), "volume_kg": 500.0, "avg_price_per_kg": 4000.0},
                {"auction_date": date(2026, 9, 10), "volume_kg": 500.0, "avg_price_per_kg": 4000.0},
                {"auction_date": date(2026, 10, 20), "volume_kg": 900.0, "avg_price_per_kg": 3800.0},
            ]
        )
        _, _, _, days_short, is_short_small = compute_seasonal_baseline(
            df_short, date(2026, 10, 20), CategoryType.SEAFOOD
        )
        self.assertEqual(days_short, 2)
        self.assertTrue(is_short_small)

        # Adjusted status classification thresholds & high-price fallback
        self.assertEqual(
            classify_seasonal_status(300.0, 5000.0, 5000.0, is_small_or_new=True)[0],
            STATUS_NEW_SMALL,
        )
        self.assertEqual(
            classify_seasonal_status(260.0, 5000.0, 5000.0, is_small_or_new=False)[0],
            STATUS_PEAK,
        )
        # Surge >= 250% but price > 1.05x -> falls into STATUS_ENTERING
        self.assertEqual(
            classify_seasonal_status(280.0, 6000.0, 5000.0, is_small_or_new=False)[0],
            STATUS_ENTERING,
        )
        self.assertEqual(
            classify_seasonal_status(135.0, 5000.0, 5000.0, is_small_or_new=False)[0],
            STATUS_ENTERING,
        )
        self.assertEqual(
            classify_seasonal_status(45.0, 5000.0, 5000.0, is_small_or_new=False)[0],
            STATUS_STABLE,
        )
        self.assertEqual(
            classify_seasonal_status(35.0, 5000.0, 5000.0, is_small_or_new=False)[0],
            STATUS_ENDING,
        )

    def test_seasonal_dashboard_excludes_new_small_from_top_ranking(self):
        from django.test import Client
        from table_core.models import Market, SeasonalPrediction
        from table_core.services.predictor import (
            BASELINE_TYPE_YOY,
            STATUS_NEW_SMALL,
            STATUS_PEAK,
        )

        mkt = Market.objects.create(
            name="테스트수협위판장",
            short_name="테스트수협",
            market_type="SEAFOOD_PORT",
            region="경남",
            address="경남 테스트시",
            lat=35.0,
            lon=128.0,
        )
        SeasonalPrediction.objects.create(
            market=mkt,
            category_type=CategoryType.SEAFOOD,
            item_name="극소량품목",
            target_date=date(2026, 12, 12),
            day_offset=0,
            predicted_volume_kg=1500.0,
            predicted_price_per_kg=5000.0,
            avg_30d_volume_kg=2.0,
            avg_30d_price_per_kg=5000.0,
            surge_ratio=75000.0,
            baseline_type=BASELINE_TYPE_YOY,
            is_peak_season=False,
            seasonal_status=STATUS_NEW_SMALL,
            price_trend="보통",
        )
        SeasonalPrediction.objects.create(
            market=mkt,
            category_type=CategoryType.SEAFOOD,
            item_name="참굴",
            target_date=date(2026, 12, 12),
            day_offset=0,
            predicted_volume_kg=5000.0,
            predicted_price_per_kg=8000.0,
            avg_30d_volume_kg=1500.0,
            avg_30d_price_per_kg=9000.0,
            surge_ratio=333.3,
            baseline_type=BASELINE_TYPE_YOY,
            is_peak_season=True,
            seasonal_status=STATUS_PEAK,
            price_trend="단가안정(가성비최고)",
        )

        client = Client()
        resp = client.get(f"/api/seasonal/dashboard?market_id={mkt.id}&category=SEAFOOD")
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        det_names = [d["item_name"] for d in body["detections"]]
        self.assertEqual(det_names, ["참굴"])
        self.assertEqual(body["detections"][0]["baseline_type"], BASELINE_TYPE_YOY)
        self.assertEqual(body["detections"][0]["baseline_label"], "전년 동월 대비")
        self.assertEqual(
            [d["item_name"] for d in body["small_or_new_items"]],
            ["극소량품목"],
        )

    def test_priority_date_list_and_market_priority_sorting(self):
        from table_core.models import Market, MarketType
        from table_core.services.backfill_service import build_priority_date_list
        from table_core.services.public_data_sync import get_prioritized_at_markets

        p_only = build_priority_date_list(
            start_date=date(2025, 1, 1),
            end_date=date(2026, 12, 15),
            priority_only=True,
            reference_date=date(2026, 12, 15),
        )
        # 35 recent days (2026-11-11..12-15) + 31 Dec 2025 days = 66 days
        self.assertEqual(len(p_only), 66)
        self.assertEqual(p_only[0], date(2026, 12, 15))
        self.assertIn(date(2025, 12, 1), p_only)
        self.assertNotIn(date(2025, 6, 1), p_only)

        full_ordered = build_priority_date_list(
            start_date=date(2025, 1, 1),
            end_date=date(2026, 12, 15),
            priority_only=False,
            reference_date=date(2026, 12, 15),
        )
        self.assertEqual(full_ordered[:66], p_only)
        self.assertIn(date(2025, 6, 1), full_ordered)

        m_filled = Market.objects.create(
            name="일반도매시장",
            short_name="일반",
            market_type=MarketType.AGRI,
            external_code="999001",
            region="충청",
            address="충청",
            lat=36.0,
            lon=127.0,
        )
        m_empty_hub = Market.objects.create(
            name="가락시장테스트",
            short_name="가락테스트",
            market_type=MarketType.ALL,
            external_code="999002",
            region="서울",
            address="서울",
            lat=37.5,
            lon=127.1,
        )
        AuctionRecord.objects.create(
            market=m_filled,
            category_type=CategoryType.VEGETABLE,
            item_name="배추",
            auction_date=date(2026, 12, 15),
            volume_kg=100.0,
            avg_price_per_kg=1000.0,
        )
        ordered_mkts = get_prioritized_at_markets(
            target_dates=[date(2026, 12, 15)],
            market_ids=[m_filled.id, m_empty_hub.id],
        )
        self.assertEqual([m.id for m in ordered_mkts], [m_empty_hub.id, m_filled.id])

    def test_cannery_priority_rank_and_filtered_sync(self):
        from table_core.models import Market, MarketType
        from table_core.services.public_data_sync import (
            CANNERY_PRIORITY_ITEMS,
            cannery_item_sort_rank,
            is_cannery_priority_item,
            sync_mof_auctions,
        )

        self.assertEqual(cannery_item_sort_rank("굴"), 0)
        self.assertEqual(cannery_item_sort_rank("고등어"), 1)
        self.assertEqual(cannery_item_sort_rank("꽁치"), 2)
        self.assertEqual(cannery_item_sort_rank("광어"), 999)
        self.assertTrue(is_cannery_priority_item("참굴"))
        self.assertFalse(is_cannery_priority_item("광어"))

        mkt = Market.objects.create(
            name="통영수협테스트",
            short_name="통영테스트",
            market_type=MarketType.SEAFOOD,
            external_code="362001",
            region="경남",
            address="경남 통영시",
            lat=34.85,
            lon=128.43,
        )
        fake_rows = [
            {
                "csmtmktCode": "362001",
                "mxtrNm": "통영수협",
                "csmtmktNm": "위판장",
                "mprcStdCodeNm": "굴(참굴)",
                "csmtWt": "5000",
                "csmtAmount": "40000000",
                "csmtDe": "20261215",
            },
            {
                "csmtmktCode": "362001",
                "mxtrNm": "통영수협",
                "csmtmktNm": "위판장",
                "mprcStdCodeNm": "광어",
                "csmtWt": "3000",
                "csmtAmount": "30000000",
                "csmtDe": "20261215",
            },
        ]
        with patch(
            "table_core.services.public_data_sync.fetch_mof_sales_for_date",
            return_value=fake_rows,
        ):
            res = sync_mof_auctions(
                days=1,
                base_date=date(2026, 12, 15),
                run_post_filter=False,
                priority_items=CANNERY_PRIORITY_ITEMS,
                priority_items_only=True,
            )

        self.assertEqual(res["upserted"], 1)
        self.assertTrue(
            AuctionRecord.objects.filter(market=mkt, item_name="굴").exists()
        )
        self.assertFalse(
            AuctionRecord.objects.filter(market=mkt, item_name="광어").exists()
        )


class RenderMemoryAndEgressGuardTests(TestCase):
    def test_batch_run_detection_skips_heavy_sync_on_render(self):
        mkt = Market.objects.create(
            id=1,
            name="부산 자갈치공동어시장",
            short_name="자갈치(부산)",
            market_type=MarketType.SEAFOOD,
            region="부산",
            address="부산 중구",
            lat=35.0968,
            lon=129.0306,
        )
        SeasonalPrediction.objects.create(
            market=mkt,
            category_type=CategoryType.SEAFOOD,
            item_name="고등어",
            target_date=date(2026, 12, 21),
            day_offset=0,
            predicted_volume_kg=1000.0,
            predicted_price_per_kg=5000.0,
            avg_30d_volume_kg=800.0,
            avg_30d_price_per_kg=5200.0,
            surge_ratio=125.0,
            seasonal_status="제철 진입",
            price_trend="하락세",
            model_name="Baseline-Momentum",
        )
        with (
            patch.dict("os.environ", {"RENDER": "true"}),
            patch("table_core.views.sync_recent_public_data_safe") as mock_sync,
            patch("table_core.views.run_forecast_pipeline") as mock_pipe,
        ):
            resp = self.client.post("/api/batch/run-detection")
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["status"], "cached_snapshot")
        self.assertEqual(data["target_date"], "2026-12-21")
        self.assertEqual(data["series_processed"], 1)
        mock_sync.assert_not_called()
        mock_pipe.assert_not_called()

    def test_list_markets_and_seasonal_dashboard_use_sql_agg_and_cache(self):
        from django.core.cache import cache

        cache.clear()
        try:
            mkt = Market.objects.create(
                id=1,
                name="부산 자갈치공동어시장",
                short_name="자갈치(부산)",
                market_type=MarketType.SEAFOOD,
                region="부산",
                address="부산 중구",
                lat=35.0968,
                lon=129.0306,
            )
            AuctionRecord.objects.create(
                market=mkt,
                category_type=CategoryType.SEAFOOD,
                item_name="고등어",
                auction_date=date(2026, 12, 21),
                volume_kg=500.0,
                avg_price_per_kg=4000.0,
                is_outlier=False,
            )
            SeasonalPrediction.objects.create(
                market=mkt,
                category_type=CategoryType.SEAFOOD,
                item_name="고등어",
                target_date=date(2026, 12, 21),
                day_offset=0,
                predicted_volume_kg=500.0,
                predicted_price_per_kg=4000.0,
                avg_30d_volume_kg=400.0,
                avg_30d_price_per_kg=4200.0,
                surge_ratio=125.0,
                seasonal_status="제철 진입",
                price_trend="하락세",
                model_name="Baseline-Momentum",
            )
            r_mkt = self.client.get("/api/markets?category=SEAFOOD")
            self.assertEqual(r_mkt.status_code, 200)
            self.assertEqual(r_mkt.json()[0]["top_peak_item"], "고등어")

            r_dash = self.client.get("/api/seasonal/dashboard?market_id=1&category=SEAFOOD")
            self.assertEqual(r_dash.status_code, 200)
            self.assertEqual(r_dash.json()["date"], "2026-12-21")
            self.assertEqual(r_dash.json()["detections"][0]["item_name"], "고등어")
        finally:
            cache.clear()
