"""
Time-series split evaluation script comparing:
1. Existing 90-day window MLPRegressor(64,32)
2. Baseline-Momentum
3. Retrained 2-year seasonal MLPRegressor(64,32)

Usage:
  backend_django\.venv\Scripts\python.exe scripts\evaluate_forecast_models.py
"""
from datetime import date, timedelta
import math
import os
import sys

import django
import numpy as np
import pandas as pd
from sklearn.neural_network import MLPRegressor
from sklearn.preprocessing import StandardScaler

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(PROJECT_ROOT, "backend_django"))
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "agrisea_config.settings")
django.setup()

from table_core.models import AuctionRecord
from table_core.services.predictor import (
    _cat_to_num,
    _train_neural_forecasters,
    classify_seasonal_status,
)


def main() -> None:
    train_end = date(2026, 10, 31)
    val_start = date(2026, 11, 1)
    val_end = date(2026, 12, 12)
    min_train_days = 30

    qs = AuctionRecord.objects.filter(
        auction_date__gte=date(2025, 1, 1),
        auction_date__lte=val_end,
        is_outlier=False,
    ).values(
        "market_id",
        "category_type",
        "item_name",
        "auction_date",
        "volume_kg",
        "avg_price_per_kg",
    )
    df = pd.DataFrame.from_records(list(qs))
    df["rev"] = df["volume_kg"] * df["avg_price_per_kg"]
    daily = (
        df.groupby(
            ["market_id", "category_type", "item_name", "auction_date"],
            as_index=False,
        )
        .agg({"volume_kg": "sum", "rev": "sum"})
        .sort_values(["market_id", "category_type", "item_name", "auction_date"])
    )
    daily["avg_price_per_kg"] = daily["rev"] / daily["volume_kg"].clip(lower=1.0)

    old_train_groups = {}
    full_train_groups = {}
    val_groups = {}
    excluded_cnt = 0
    total_series = 0

    cutoff_90 = train_end - timedelta(days=90)
    for k, grp in daily.groupby(["market_id", "category_type", "item_name"]):
        total_series += 1
        grp = grp.reset_index(drop=True)
        tr_full = grp[grp["auction_date"] <= train_end].reset_index(drop=True)
        va = grp[(grp["auction_date"] >= val_start) & (grp["auction_date"] <= val_end)]
        if len(tr_full) < min_train_days:
            excluded_cnt += 1
            continue
        full_train_groups[k] = tr_full
        tr_90 = tr_full[tr_full["auction_date"] >= cutoff_90].reset_index(drop=True)
        if len(tr_90) >= 12:
            old_train_groups[k] = tr_90
        if not va.empty:
            val_groups[k] = grp

    print(
        f"Total series={total_series}, Trainable(>={min_train_days}d)={len(full_train_groups)}, "
        f"Excluded(<{min_train_days}d)={excluded_cnt}, With val rows={len(val_groups)}"
    )

    sc_old, vm_old, _, _ = _train_neural_forecasters(old_train_groups, use_sea_temp=False)

    def build_yoy_map(grp: pd.DataFrame) -> dict[tuple[int, int], float]:
        m: dict[tuple[int, int], list[float]] = {}
        for _, r in grp.iterrows():
            d = r["auction_date"]
            m.setdefault((d.year, d.month), []).append(float(r["volume_kg"]))
        return {km: float(np.mean(vs)) for km, vs in m.items()}

    X_tr, y_tr = [], []
    for (_, cat, _), grp in full_train_groups.items():
        vols = grp["volume_kg"].to_numpy(dtype=float)
        prices = grp["avg_price_per_kg"].to_numpy(dtype=float)
        dates = grp["auction_date"].tolist()
        yoy_m = build_yoy_map(grp)
        base_v = max(float(np.mean(vols)), 1.0)
        base_p = max(float(np.mean(prices)), 1.0)
        cat_num = _cat_to_num(cat)
        for idx in range(30, len(vols)):
            d = dates[idx]
            yoy_v = max(
                yoy_m.get((d.year - 1, d.month), float(np.mean(vols[max(0, idx - 90) : idx]))),
                1.0,
            )
            v1, v2, v3, v7 = (
                vols[idx - 1] / base_v,
                vols[idx - 2] / base_v,
                vols[idx - 3] / base_v,
                vols[idx - 7] / base_v,
            )
            roll7 = float(np.mean(vols[idx - 7 : idx])) / base_v
            roll30 = float(np.mean(vols[idx - 30 : idx])) / base_v
            mom3 = v1 - float(np.mean(vols[idx - 4 : idx - 1])) / base_v
            yoy_ratio = min(5.0, vols[idx - 1] / yoy_v)
            p1 = prices[idx - 1] / base_p
            wd = d.weekday()
            X_tr.append(
                [
                    v1,
                    v2,
                    v3,
                    v7,
                    roll7,
                    roll30,
                    mom3,
                    yoy_ratio,
                    p1,
                    math.sin(2 * math.pi * wd / 7),
                    math.cos(2 * math.pi * wd / 7),
                    cat_num,
                ]
            )
            y_tr.append(min(5.0, max(0.15, vols[idx] / base_v)))

    sc_new = StandardScaler()
    X_tr_s = sc_new.fit_transform(np.asarray(X_tr, dtype=float))
    vm_new = MLPRegressor(
        hidden_layer_sizes=(64, 32),
        activation="relu",
        solver="adam",
        alpha=0.02,
        max_iter=120,
        early_stopping=True,
        validation_fraction=0.1,
        random_state=20261111,
    )
    vm_new.fit(X_tr_s, np.asarray(y_tr, dtype=float))

    err_old, err_base, err_new = [], [], []
    rapid_old, rapid_base, rapid_new = [], [], []
    acc_old, acc_base, acc_new = [0, 0], [0, 0], [0, 0]

    for (mid, cat, item), grp in val_groups.items():
        tr_full = full_train_groups[(mid, cat, item)]
        tr_90 = old_train_groups.get((mid, cat, item))
        vols = grp["volume_kg"].to_numpy(dtype=float)
        prices = grp["avg_price_per_kg"].to_numpy(dtype=float)
        dates = grp["auction_date"].tolist()
        yoy_m = build_yoy_map(grp)

        base_v_full = max(float(tr_full["volume_kg"].mean()), 1.0)
        base_p_full = max(float(tr_full["avg_price_per_kg"].mean()), 1.0)
        base_v_old = max(float(tr_90["volume_kg"].mean()), 1.0) if tr_90 is not None else base_v_full
        base_p_old = max(float(tr_90["avg_price_per_kg"].mean()), 1.0) if tr_90 is not None else base_p_full
        cat_num = _cat_to_num(cat)

        for idx in range(30, len(vols)):
            d = dates[idx]
            if d < val_start or d > val_end:
                continue
            actual_v = vols[idx]
            yoy_v = max(
                yoy_m.get((d.year - 1, d.month), float(np.mean(vols[max(0, idx - 90) : idx]))),
                1.0,
            )
            actual_surge = (actual_v / yoy_v) * 100.0
            actual_st, _ = classify_seasonal_status(actual_surge, prices[idx], base_p_full)
            is_rapid = actual_surge >= 250.0

            roll7_raw = float(np.mean(vols[idx - 7 : idx]))
            pred_base = max(0.0, 0.5 * vols[idx - 1] + 0.5 * roll7_raw)

            v1o, v2o, v3o, v7o = (
                vols[idx - 1] / base_v_old,
                vols[idx - 2] / base_v_old,
                vols[idx - 3] / base_v_old,
                vols[idx - 7] / base_v_old,
            )
            r7o = float(np.mean(vols[idx - 7 : idx])) / base_v_old
            m3o = v1o - float(np.mean(vols[idx - 4 : idx - 1])) / base_v_old
            p1o = prices[idx - 1] / base_p_old
            wd = d.weekday()
            Xo = np.array(
                [[v1o, v2o, v3o, v7o, r7o, m3o, p1o, math.sin(2 * math.pi * wd / 7), math.cos(2 * math.pi * wd / 7), cat_num]]
            )
            pred_old = max(0.0, min(5.2, float(vm_old.predict(sc_old.transform(Xo))[0]))) * base_v_old

            v1n, v2n, v3n, v7n = (
                vols[idx - 1] / base_v_full,
                vols[idx - 2] / base_v_full,
                vols[idx - 3] / base_v_full,
                vols[idx - 7] / base_v_full,
            )
            r7n = float(np.mean(vols[idx - 7 : idx])) / base_v_full
            r30n = float(np.mean(vols[idx - 30 : idx])) / base_v_full
            m3n = v1n - float(np.mean(vols[idx - 4 : idx - 1])) / base_v_full
            yoy_r = min(5.0, vols[idx - 1] / yoy_v)
            p1n = prices[idx - 1] / base_p_full
            Xn = np.array(
                [[v1n, v2n, v3n, v7n, r7n, r30n, m3n, yoy_r, p1n, math.sin(2 * math.pi * wd / 7), math.cos(2 * math.pi * wd / 7), cat_num]]
            )
            pred_new = max(0.0, min(5.2, float(vm_new.predict(sc_new.transform(Xn))[0]))) * base_v_full

            err_base.append(pred_base - actual_v)
            err_old.append(pred_old - actual_v)
            err_new.append(pred_new - actual_v)

            if is_rapid:
                rapid_base.append(pred_base - actual_v)
                rapid_old.append(pred_old - actual_v)
                rapid_new.append(pred_new - actual_v)

            st_b, _ = classify_seasonal_status((pred_base / yoy_v) * 100.0, prices[idx], base_p_full)
            st_o, _ = classify_seasonal_status((pred_old / yoy_v) * 100.0, prices[idx], base_p_full)
            st_n, _ = classify_seasonal_status((pred_new / yoy_v) * 100.0, prices[idx], base_p_full)
            acc_base[1] += 1
            acc_old[1] += 1
            acc_new[1] += 1
            if st_b == actual_st:
                acc_base[0] += 1
            if st_o == actual_st:
                acc_old[0] += 1
            if st_n == actual_st:
                acc_new[0] += 1

    def metrics(arr):
        a = np.array(arr)
        return (len(a), round(float(np.mean(np.abs(a))), 1), round(float(np.sqrt(np.mean(a ** 2))), 1))

    print("ALL VAL (n, MAE, RMSE):")
    print("  Existing 90d MLP :", metrics(err_old), f"StatusAcc={acc_old[0]*100/acc_old[1]:.1f}%")
    print("  Baseline-Momentum:", metrics(err_base), f"StatusAcc={acc_base[0]*100/acc_base[1]:.1f}%")
    print("  Retrained 2yr MLP:", metrics(err_new), f"StatusAcc={acc_new[0]*100/acc_new[1]:.1f}%")
    print("RAPID SURGE >=250% (n, MAE, RMSE):")
    print("  Existing 90d MLP :", metrics(rapid_old))
    print("  Baseline-Momentum:", metrics(rapid_base))
    print("  Retrained 2yr MLP:", metrics(rapid_new))


if __name__ == "__main__":
    main()
