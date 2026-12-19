#!/usr/bin/env python3
"""
CDC-CHAOS Stage 4 — Automated Drift Monitor & Official Monthly CPU / Jordà Local Projections Engine
Pure Python 3 stdlib only (zero pip dependencies, zero paid APIs, is_imputed=false).

Purpose:
  1) Monitor live L5_SELECTIVE frozen ledger maturation and accuracy honestly (INSUFFICIENT_LIVE_N when n < 10).
  2) Monitor tactical 1w..12w forecast drift on matured predictive_validity_ledgers rows using:
       - Scale-normalized Page-Hinkley sequential drift detector on ordered absolute percentage errors
       - Rolling Population Stability Index (PSI) comparing recent vs prior error halves
       - P10-P90 empirical band coverage gap vs nominal 80% target
       - Combined with short_horizon_forecast.json recent 26w rolling OOS health
  3) Audit L5_SELECTIVE vs dense L4_SPECIALISTS and L0_BASELINE across all 18 asset-horizons (ADVISORY ONLY —
     never silently mutates frozen production weights outside formal Friday ablation).
  4) Evaluate the official monthly Climate Policy Uncertainty (CPU) index (dkaenzig/Climate-Policy-Uncertainty-Index,
     native monthly frequency 1985M01..2026M04 — ZERO fake weekly disaggregation) alongside GPR Monthly via:
       - Strictly causal expanding-window OOS marginal lift (CW/DM Newey-West HAC)
       - Jordà (2005) Local Projections impulse responses (h = 1, 3, 6, 9 months, Newey-West HAC SE & t-stat)
     Report honest classification: PROVEN_LIFT / WATCHLIST / REJECTED.

Output:
  - runs/stage4/drift_monitor_report.json
"""

from __future__ import annotations

import csv
import datetime
import json
import math
import os
import sys
from collections import defaultdict
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
STAGE4_DIR = REPO_ROOT / "runs" / "stage4"
LIVE_DIR = REPO_ROOT / "runs" / "live_vintages"
EXT_DIR = LIVE_DIR / "external_specialists"
ENGINES_DIR = REPO_ROOT / "src" / "engines"
if str(ENGINES_DIR) not in sys.path:
    sys.path.insert(0, str(ENGINES_DIR))

import external_specialists_adapter as esa  # noqa: E402

SCHEMA_VERSION = "cdc-chaos-drift-monitor-v1"
REPORT_PATH = STAGE4_DIR / "drift_monitor_report.json"


def utc_now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def read_json(path: Path) -> dict:
    if not path.exists():
        return {}
    return json.loads(path.read_text(encoding="utf-8"))


def mean(xs: list[float]) -> float:
    return sum(xs) / len(xs) if xs else 0.0


def std_sample(xs: list[float]) -> float:
    n = len(xs)
    if n < 2:
        return 0.0
    m = mean(xs)
    return math.sqrt(sum((x - m) ** 2 for x in xs) / (n - 1))


def normal_cdf(x: float) -> float:
    return 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))


def two_sided_p_normal(t_stat: float) -> float:
    return max(0.0, min(1.0, 2.0 * (1.0 - normal_cdf(abs(t_stat)))))


def round_opt(v: float | None, digits: int = 3) -> float | None:
    if v is None or not math.isfinite(v):
        return None
    return round(v, digits)


def page_hinkley_test(
    values: list[float],
    delta: float = 0.25,
    threshold: float = 3.5,
) -> dict:
    """Scale-normalized one-sided Page-Hinkley drift test for rising forecast error."""
    n = len(values)
    if n < 6:
        return {
            "n": n,
            "ph_stat": 0.0,
            "ph_delta": delta,
            "ph_lambda": threshold,
            "ph_alert": False,
            "ph_peak_idx": None,
            "note": "SMALL_SAMPLE",
        }
    mu0 = mean(values[: max(3, n // 2)])
    sd0 = std_sample(values)
    scale = sd0 if sd0 > 1e-6 else max(abs(mu0), 1.0)
    z_vals = [(x - mu0) / scale for x in values]

    cum = 0.0
    min_cum = 0.0
    running_mean = 0.0
    ph_max = 0.0
    peak_idx = 0
    for i, z in enumerate(z_vals, 1):
        running_mean += (z - running_mean) / i
        cum += z - running_mean - delta
        if cum < min_cum:
            min_cum = cum
        stat = cum - min_cum
        if stat > ph_max:
            ph_max = stat
            peak_idx = i - 1
    return {
        "n": n,
        "ph_stat": round(ph_max, 3),
        "ph_delta": delta,
        "ph_lambda": threshold,
        "ph_alert": ph_max >= threshold,
        "ph_peak_idx": peak_idx if ph_max > 0 else None,
        "note": "OK" if n >= 10 else "SMALL_SAMPLE",
    }


def compute_psi(values: list[float]) -> dict:
    """Rolling Population Stability Index comparing recent half vs prior half of errors.

    Standard thresholds:
      < 0.10       : STABLE
      0.10 - 0.25  : MODERATE_SHIFT
      0.25 - 0.50  : HIGH_SHIFT
      >= 0.50      : SEVERE_SHIFT
    Samples with n < 24 are flagged SMALL_SAMPLE_INDICATIVE because split-half tertiles
    have high sampling variance and must not trigger standalone drift alarms.
    """
    n = len(values)
    if n < 12:
        return {
            "psi": None,
            "severity": "INSUFFICIENT_N",
            "status": "SMALL_SAMPLE",
            "reliable_sample": False,
            "bins": 0,
        }
    mid = n // 2
    base = sorted(values[:mid])
    curr = values[mid:]
    # 3 quantile buckets (tertiles) for robust small-to-medium sample PSI
    q1 = base[max(0, int(len(base) * 0.333))]
    q2 = base[max(0, int(len(base) * 0.666))]
    if q2 <= q1:
        q2 = q1 + 1e-6

    def bucket_counts(xs: list[float]) -> list[float]:
        c = [0.0, 0.0, 0.0]
        for x in xs:
            if x <= q1:
                c[0] += 1.0
            elif x <= q2:
                c[1] += 1.0
            else:
                c[2] += 1.0
        total = max(1.0, sum(c))
        eps = 0.01
        return [max(v / total, eps) for v in c]

    p = bucket_counts(values[:mid])
    q = bucket_counts(curr)
    psi_val = sum((qi - pi) * math.log(qi / pi) for pi, qi in zip(p, q))
    if psi_val >= 0.50:
        severity = "SEVERE_SHIFT"
    elif psi_val >= 0.25:
        severity = "HIGH_SHIFT"
    elif psi_val >= 0.10:
        severity = "MODERATE_SHIFT"
    else:
        severity = "STABLE"
    reliable = n >= 24
    return {
        "psi": round(psi_val, 4),
        "severity": severity,
        "status": severity if reliable else "SMALL_SAMPLE_INDICATIVE",
        "reliable_sample": reliable,
        "bins": 3,
    }


def build_l5_live_monitor() -> dict:
    rep = read_json(STAGE4_DIR / "frozen_l5_desk_report.json")
    led = rep.get("immutable_live_ledger", {})
    preds = led.get("predictions", [])
    vers = led.get("verifications", [])
    pred_map = {p.get("record_id"): p for p in preds if p.get("record_id")}

    matured = [v for v in vers if v.get("status") == "MATURED_VERIFIED"]
    matured.sort(key=lambda r: (str(r.get("target_date") or ""), str(r.get("asset_id") or "")))
    pending = [v for v in vers if v.get("status") != "MATURED_VERIFIED"]

    n_mat = len(matured)
    n_tot = len(vers)
    abs_errs = [float(v["abs_err_pct"]) for v in matured if v.get("abs_err_pct") is not None]
    in_band = [bool(v["in_band"]) for v in matured if v.get("in_band") is not None]
    dir_ok = [bool(v["dir_correct"]) for v in matured if v.get("dir_correct") is not None]

    by_horizon: dict[str, dict] = {}
    for h in ("1w", "2w", "4w"):
        h_all = [v for v in vers if v.get("horizon") == h]
        h_mat = [v for v in matured if v.get("horizon") == h]
        h_err = [float(v["abs_err_pct"]) for v in h_mat if v.get("abs_err_pct") is not None]
        h_band = [bool(v["in_band"]) for v in h_mat if v.get("in_band") is not None]
        h_dir = [bool(v["dir_correct"]) for v in h_mat if v.get("dir_correct") is not None]
        by_horizon[h] = {
            "total": len(h_all),
            "matured": len(h_mat),
            "mean_abs_err_pct": round_opt(mean(h_err), 2) if h_err else None,
            "in_band_pct": round_opt(100.0 * sum(h_band) / len(h_band), 1) if h_band else None,
            "dir_acc_pct": round_opt(100.0 * sum(h_dir) / len(h_dir), 1) if h_dir else None,
        }

    next_dates = sorted({str(p.get("target_date") or "") for p in pending if p.get("target_date")})
    if not next_dates:
        next_dates = sorted(
            {
                str(pred_map[v["record_id"]].get("target_date") or "")
                for v in pending
                if v.get("record_id") in pred_map and pred_map[v["record_id"]].get("target_date")
            }
        )

    ph = page_hinkley_test(abs_errs)
    readiness = "INSUFFICIENT_LIVE_N" if n_mat < 10 else ("DRIFT_ALERT" if ph["ph_alert"] else "MONITORING_ACTIVE")

    return {
        "as_of_generated_at": rep.get("generated_at"),
        "active_model_layer": rep.get("production_policy", {}).get("active_model_layer", "L5_SELECTIVE"),
        "lag_policy": rep.get("production_policy", {}).get("lag_policy", "LAG0_ONLY_L6_EXCLUDED"),
        "n_total": n_tot,
        "n_matured": n_mat,
        "n_awaiting": len(pending),
        "next_maturation_date": next_dates[0] if next_dates else None,
        "in_band_pct": round_opt(100.0 * sum(in_band) / len(in_band), 1) if in_band else None,
        "dir_acc_pct": round_opt(100.0 * sum(dir_ok) / len(dir_ok), 1) if dir_ok else None,
        "mean_abs_err_pct": round_opt(mean(abs_errs), 2) if abs_errs else None,
        "required_min_n_for_drift": 10,
        "drift_status": readiness,
        "page_hinkley": ph,
        "by_horizon": by_horizon,
        "matured_records": [
            {
                "record_id": v.get("record_id"),
                "asset_id": v.get("asset_id"),
                "horizon": v.get("horizon"),
                "target_date": v.get("target_date"),
                "predicted_pct": v.get("predicted_pct"),
                "actual_pct": v.get("actual_pct"),
                "abs_err_pct": v.get("abs_err_pct"),
                "in_band": v.get("in_band"),
                "dir_correct": v.get("dir_correct"),
            }
            for v in matured
        ],
    }


def _map_series_to_short_key(series_name: str) -> str | None:
    s = series_name.lower()
    if "brent" in s:
        return "brent"
    if "henry hub" in s or "hh" in s:
        return "hh_gas"
    if "gold" in s:
        return "gold"
    if "s&p" in s or "sp500" in s:
        return "sp500"
    return None


def build_tactical_drift_monitor() -> dict:
    ledgers = read_json(STAGE4_DIR / "predictive_validity_ledgers.json")
    short_fc = read_json(STAGE4_DIR / "short_horizon_forecast.json")
    short_assets = short_fc.get("assets", {}) if isinstance(short_fc.get("assets"), dict) else {}

    v_rows = ledgers.get("verification_ledger", [])
    matured = [r for r in v_rows if r.get("status") == "MATURED"]
    grouped: dict[str, list[dict]] = defaultdict(list)
    for r in matured:
        grouped[str(r.get("series") or "unknown")].append(r)

    horizon_order = {"1w": 1, "2w": 2, "4w": 4, "12w": 12, "L6": 26, "L9": 39}
    series_reports: list[dict] = []
    all_band_hits: list[bool] = []
    all_legacy_band_hits: list[bool] = []
    all_dir_hits: list[bool] = []
    all_beat_base: list[bool] = []
    status_counts = {"STABLE": 0, "WATCH": 0, "DRIFT_ALERT": 0, "COLLECTING_SAMPLE": 0}

    for series_name in sorted(grouped.keys()):
        rows = sorted(
            grouped[series_name],
            key=lambda r: (str(r.get("target_period") or ""), horizon_order.get(str(r.get("horizon")), 99)),
        )
        errs = [float(r["abs_err_pct"]) for r in rows if r.get("abs_err_pct") is not None]
        dirs = [bool(r["direction_correct"]) for r in rows if r.get("direction_correct") is not None]
        bands = [bool(r["in_p10_p90"]) for r in rows if r.get("in_p10_p90") is not None]
        legacy_bands = [
            bool(r.get("legacy_in_p10_p90", r["in_p10_p90"]))
            for r in rows
            if r.get("legacy_in_p10_p90", r.get("in_p10_p90")) is not None
        ]
        modes_seen = sorted({str(r.get("band_mode")) for r in rows if r.get("band_mode")})
        if not modes_seen:
            active_band_mode = "D1_MONTHLY"
        elif len(modes_seen) == 1:
            active_band_mode = modes_seen[0]
        else:
            active_band_mode = "MIXED"
        beats = [bool(r["beat_baseline"]) for r in rows if r.get("beat_baseline") is not None]
        observed_actuals = [r for r in rows if r.get("actual_first_release_price") is not None]
        data_completeness_pct = (100.0 * len(observed_actuals) / len(rows)) if rows else None

        all_band_hits.extend(bands)
        all_legacy_band_hits.extend(legacy_bands)
        all_dir_hits.extend(dirs)
        all_beat_base.extend(beats)

        dir_pct = 100.0 * sum(dirs) / len(dirs) if dirs else None
        band_pct = 100.0 * sum(bands) / len(bands) if bands else None
        legacy_band_pct = 100.0 * sum(legacy_bands) / len(legacy_bands) if legacy_bands else None
        beat_pct = 100.0 * sum(beats) / len(beats) if beats else None
        band_gap = (band_pct - 80.0) if band_pct is not None else None
        mae_pct = mean(errs) if errs else None
        # Brier-style coverage miscalibration score against nominal 0.80 probability
        brier_band_cov = (
            mean([((1.0 if b else 0.0) - 0.80) ** 2 for b in bands]) if bands else None
        )

        ph = page_hinkley_test(errs)
        psi = compute_psi(errs)

        # Recent vs prior error delta (positive = worsening MAE, negative = improving/cooling)
        mid = len(errs) // 2
        mae_prior = mean(errs[:mid]) if mid > 0 else None
        mae_recent = mean(errs[mid:]) if len(errs) - mid > 0 else None
        mae_trend_pct = (
            ((mae_recent - mae_prior) / mae_prior * 100.0)
            if (mae_prior is not None and mae_prior > 1e-6 and mae_recent is not None)
            else None
        )
        if mae_trend_pct is None:
            psi_direction = "UNKNOWN"
        elif mae_trend_pct > 5.0:
            psi_direction = "WORSENING_ERR_HIGHER"
        elif mae_trend_pct < -5.0:
            psi_direction = "IMPROVING_ERR_LOWER"
        else:
            psi_direction = "FLAT"

        # Pull rolling 26w OOS snapshot from short_horizon_forecast.json if mapped
        short_key = _map_series_to_short_key(series_name)
        rolling_26w = None
        if short_key and short_key in short_assets:
            rh = short_assets[short_key].get("return_horizons", {})
            h2 = rh.get("2w") or rh.get("1w") or {}
            if isinstance(h2, dict):
                rolling_26w = {
                    "horizon": "2w" if "2w" in rh else "1w",
                    "oos_skill": h2.get("oos_skill"),
                    "dir_acc_pct": round_opt(float(h2["dir_acc"]) * 100.0, 1)
                    if isinstance(h2.get("dir_acc"), (int, float))
                    else None,
                    "p10_p90_coverage_pct": h2.get("p10_p90_coverage_pct"),
                    "cw_nw_hac_t": h2.get("cw_nw_hac_t"),
                    "dm_nw_hac_t": h2.get("dm_nw_hac_t"),
                }

        n_m = len(rows)
        reliable_worsening_psi = (
            bool(psi.get("reliable_sample"))
            and psi["psi"] is not None
            and psi["psi"] >= 0.25
            and psi_direction == "WORSENING_ERR_HIGHER"
        )
        reliable_moderate_psi = (
            bool(psi.get("reliable_sample"))
            and psi["psi"] is not None
            and psi["psi"] >= 0.10
            and psi_direction != "IMPROVING_ERR_LOWER"
        )
        if n_m < 8:
            status = "COLLECTING_SAMPLE"
            diagnosis = "COLLECTING_SAMPLE"
        elif data_completeness_pct is not None and data_completeness_pct < 95.0:
            status = "DRIFT_ALERT"
            diagnosis = "DATA_COMPLETENESS_ISSUE"
        elif ph["ph_alert"] or reliable_worsening_psi or (band_pct is not None and band_pct < 55.0):
            status = "DRIFT_ALERT"
            diagnosis = "MODEL_INTERVAL_TOO_NARROW" if (band_pct is not None and band_pct < 55.0) else "ERROR_DRIFT_WORSENING"
        elif (
            reliable_moderate_psi
            or (band_gap is not None and abs(band_gap) > 20.0)
            or (dir_pct is not None and dir_pct < 45.0)
        ):
            status = "WATCH"
            diagnosis = "MODEL_CALIBRATION_WATCH"
        else:
            status = "STABLE"
            diagnosis = "IMPROVING_OR_STABLE" if psi_direction == "IMPROVING_ERR_LOWER" else "STABLE"

        status_counts[status] += 1
        series_reports.append(
            {
                "series": series_name,
                "n_matured": n_m,
                "data_completeness_pct": round_opt(data_completeness_pct, 1),
                "missing_actual_count": len(rows) - len(observed_actuals),
                "mean_abs_err_pct": round_opt(mae_pct, 2),
                "mae_prior_half_pct": round_opt(mae_prior, 2),
                "mae_recent_half_pct": round_opt(mae_recent, 2),
                "mae_trend_pct": round_opt(mae_trend_pct, 1),
                "psi_direction": psi_direction,
                "dir_hit_pct": round_opt(dir_pct, 1),
                "active_band_mode": active_band_mode,
                "band_cov_pct": round_opt(band_pct, 1),
                "legacy_band_cov_pct": round_opt(legacy_band_pct, 1),
                "band_cov_gap_vs_80_pct": round_opt(band_gap, 1),
                "brier_band_cov": round_opt(brier_band_cov, 4),
                "beat_baseline_pct": round_opt(beat_pct, 1),
                "page_hinkley": ph,
                "psi": psi,
                "drift_diagnosis": diagnosis,
                "rolling_26w_oos": rolling_26w,
                "status": status,
            }
        )

    overall_band = 100.0 * sum(all_band_hits) / len(all_band_hits) if all_band_hits else None
    overall_legacy_band = (
        100.0 * sum(all_legacy_band_hits) / len(all_legacy_band_hits) if all_legacy_band_hits else None
    )
    overall_dir = 100.0 * sum(all_dir_hits) / len(all_dir_hits) if all_dir_hits else None
    overall_beat = 100.0 * sum(all_beat_base) / len(all_beat_base) if all_beat_base else None
    overall_data_completeness = (
        100.0 * sum(1 for r in matured if r.get("actual_first_release_price") is not None) / len(matured)
        if matured
        else None
    )

    return {
        "ledgers_generated_at": ledgers.get("generated_at"),
        "short_horizon_generated_at": short_fc.get("generated_at"),
        "total_matured_rows": len(matured),
        "total_awaiting_rows": len(v_rows) - len(matured),
        "overall_data_completeness_pct": round_opt(overall_data_completeness, 1),
        "overall_dir_hit_pct": round_opt(overall_dir, 1),
        "overall_band_cov_pct": round_opt(overall_band, 1),
        "overall_legacy_band_cov_pct": round_opt(overall_legacy_band, 1),
        "overall_band_cov_gap_vs_80_pct": round_opt((overall_band - 80.0), 1) if overall_band is not None else None,
        "overall_beat_baseline_pct": round_opt(overall_beat, 1),
        "psi_thresholds": {
            "stable": "< 0.10",
            "moderate": "0.10 - 0.25",
            "high": "0.25 - 0.50",
            "severe": ">= 0.50",
            "min_reliable_n": 24,
        },
        "status_counts": status_counts,
        "series": series_reports,
    }


def _find_layer(layers: list[dict], layer_id: str) -> dict:
    for item in layers:
        if item.get("layer_id") == layer_id:
            return item
    return {}


def build_l5_feature_advantage_audit() -> dict:
    ab = read_json(STAGE4_DIR / "controlled_ablation_report.json")
    assets = ab.get("assets", {}) if isinstance(ab.get("assets"), dict) else {}
    ps = ab.get("pruning_and_lag_summary", {})

    rows: list[dict] = []
    counts = {"STRONG_EDGE": 0, "STABLE": 0, "THIN_WATCH": 0}
    for asset_id, a_obj in assets.items():
        label_ar = a_obj.get("label_ar", asset_id)
        horizons = a_obj.get("horizons", {})
        for h in ("1w", "2w", "4w"):
            hz = horizons.get(h, {})
            if not hz:
                continue
            r_layers = hz.get("return_layers", [])
            v_layers = hz.get("volatility_layers", [])
            r_l5 = _find_layer(r_layers, "L5_SELECTIVE")
            r_l4 = _find_layer(r_layers, "L4_SPECIALISTS")
            v_l5 = _find_layer(v_layers, "L5_SELECTIVE")
            v_l4 = _find_layer(v_layers, "L4_SPECIALISTS")

            r_l5_r2 = float(r_l5.get("oos_r2_vs_l0_pct") or 0.0)
            r_l4_r2 = float(r_l4.get("oos_r2_vs_l0_pct") or 0.0)
            v_l5_r2 = float(v_l5.get("oos_r2_vs_l0_pct") or 0.0)
            v_l4_r2 = float(v_l4.get("oos_r2_vs_l0_pct") or 0.0)
            r_cw = float(r_l5.get("cw_t_vs_l0") or 0.0)
            v_cw = float(v_l5.get("cw_t_vs_l0") or 0.0)
            d_r_vs_l4 = r_l5_r2 - r_l4_r2
            d_v_vs_l4 = v_l5_r2 - v_l4_r2

            if (r_l5_r2 > 0 and r_cw >= 1.96) and (v_l5_r2 >= 3.0 and v_cw >= 1.96):
                flag = "STRONG_EDGE"
            elif d_r_vs_l4 >= 0 and d_v_vs_l4 >= 0 and v_l5_r2 > 0:
                flag = "STABLE"
            else:
                flag = "THIN_WATCH"
            counts[flag] += 1

            r_sel = (r_l5.get("selection_summary") or {}).get("top_features") or []
            v_sel = (v_l5.get("selection_summary") or {}).get("top_features") or []
            rows.append(
                {
                    "asset_id": asset_id,
                    "label_ar": label_ar,
                    "horizon": h,
                    "ret_r2_vs_l0_pct": round(r_l5_r2, 2),
                    "vol_r2_vs_l0_pct": round(v_l5_r2, 2),
                    "delta_ret_r2_vs_l4_pct": round(d_r_vs_l4, 2),
                    "delta_vol_r2_vs_l4_pct": round(d_v_vs_l4, 2),
                    "ret_cw_t_vs_l0": round(r_cw, 2),
                    "vol_cw_t_vs_l0": round(v_cw, 2),
                    "dir_acc_pct": r_l5.get("dir_acc_pct"),
                    "last52_band_cov_pct": r_l5.get("last52_band_coverage_pct"),
                    "ret_top_features": r_sel[:3],
                    "vol_top_features": v_sel[:3],
                    "advisory_status": flag,
                }
            )

    return {
        "ablation_generated_at": ab.get("generated_at"),
        "advisory_only": True,
        "auto_mutates_frozen_weights": False,
        "pruning_summary": {
            "total_asset_horizons": ps.get("total_asset_horizons", len(rows)),
            "vol_l5_beats_l4_dense": ps.get("vol_l5_beats_l4_dense"),
            "ret_l5_beats_l4_dense": ps.get("ret_l5_beats_l4_dense"),
        },
        "status_counts": counts,
        "rows": rows,
    }


def _aggregate_month_end(pts: list[tuple[datetime.date, float]]) -> dict[str, float]:
    """Take the last strictly observed value in each calendar YYYY-MM month (zero imputation)."""
    out: dict[str, float] = {}
    for d, v in sorted(pts, key=lambda x: x[0]):
        if v is None or not math.isfinite(v) or v <= 0:
            continue
        out[f"{d.year:04d}-{d.month:02d}"] = float(v)
    return out


def _parse_cpu_monthly() -> tuple[dict[str, dict[str, float]], dict]:
    path = EXT_DIR / "cpu_index.xlsx"
    if not path.exists():
        return {}, {"status": "MISSING_FILE", "rows": 0}
    headers, rows = esa.read_xlsx_sheet_rows(path, "data")
    if not headers:
        return {}, {"status": "PARSE_EMPTY", "rows": 0}
    hidx = {h.strip(): i for i, h in enumerate(headers)}
    signals = ("cpu_index_narrow", "cpu_index_broad", "cpu_shock")
    data: dict[str, dict[str, float]] = {s: {} for s in signals}
    all_months: list[str] = []
    for r in rows:
        raw_d = r[0].strip() if r else ""
        if len(raw_d) != 7 or "M" not in raw_d:
            continue
        yyyy, mm = raw_d.split("M", 1)
        ym = f"{yyyy}-{mm}"
        all_months.append(ym)
        for s in signals:
            ci = hidx.get(s)
            if ci is not None and ci < len(r):
                val = esa.parse_float(r[ci])
                if val is not None:
                    data[s][ym] = val
    all_months.sort()
    spans = {}
    for s in signals:
        ks = sorted(data[s].keys())
        spans[s] = {"count": len(ks), "first": ks[0] if ks else None, "last": ks[-1] if ks else None}
    return data, {
        "status": "LIVE_PARSED",
        "source_name": "Gavriilidis, Känzig, Raghavan & Stock (2026) — Official CPU Dataset",
        "source_url": "https://github.com/dkaenzig/Climate-Policy-Uncertainty-Index",
        "frequency": "MONTHLY_NATIVE",
        "disaggregated_to_weekly": False,
        "raw_sha256": esa.sha256_file(path),
        "rows": len(all_months),
        "first_month": all_months[0] if all_months else None,
        "last_month": all_months[-1] if all_months else None,
        "signal_spans": spans,
        "source_cutoff_note": (
            "In the official upstream cpu_2026-05.xlsx file, news indices (cpu_index_narrow/broad) run through 2026M04, "
            "LLM/sentiment indices stop at 2020M12, and identified SVAR series (cpu_instrument/cpu_shock) are blank after 2019M12 "
            "by upstream authors' design (not a pipeline truncation)."
        ),
        "is_imputed": False,
    }


def _parse_gpr_monthly_clean() -> tuple[dict[str, float], dict]:
    """Parse gpr_monthly.csv with monotonic 1900-01 calendar alignment verified against M/D/YY."""
    path = EXT_DIR / "gpr_monthly.csv"
    if not path.exists():
        return {}, {"status": "MISSING_FILE", "rows": 0}
    out: dict[str, float] = {}
    y, m = 1900, 1
    with path.open("r", encoding="utf-8", errors="replace") as fh:
        reader = csv.DictReader(fh)
        for row in reader:
            raw_m = str(row.get("month") or "").strip()
            parts = raw_m.split("/")
            if len(parts) == 3:
                try:
                    rm, _rd, ry = int(parts[0]), int(parts[1]), int(parts[2])
                    if rm != m or (ry % 100) != (y % 100):
                        # Fallback to direct reconstruction if sequence breaks
                        m = rm
                        y = (1900 + ry) if ry >= 85 and y < 2000 else (2000 + ry)
                except ValueError:
                    pass
            val = esa.parse_float(row.get("GPR"))
            if val is not None and val > 0:
                out[f"{y:04d}-{m:02d}"] = val
            m += 1
            if m > 12:
                m = 1
                y += 1
    ks = sorted(out.keys())
    return out, {
        "status": "LIVE_PARSED" if ks else "EMPTY",
        "frequency": "MONTHLY_NATIVE",
        "rows": len(ks),
        "first_month": ks[0] if ks else None,
        "last_month": ks[-1] if ks else None,
    }


def _ols_with_nw_hac(X: list[list[float]], y: list[float], nw_lag: int) -> tuple[list[float], list[float], list[float]]:
    """Pure-stdlib OLS + Newey-West HAC standard errors for small design matrices."""
    n = len(y)
    k = len(X[0])
    if n <= k + 5:
        return [0.0] * k, [1.0] * k, [0.0] * k
    xtx = [[0.0] * k for _ in range(k)]
    xty = [0.0] * k
    for xi, yi in zip(X, y):
        for i in range(k):
            xty[i] += xi[i] * yi
            for j in range(k):
                xtx[i][j] += xi[i] * xi[j]
    beta = esa.solve_ridge(xtx, xty, lam=1e-8)
    # Invert X'X using column solves
    inv_xtx = [[0.0] * k for _ in range(k)]
    for col in range(k):
        e = [1.0 if i == col else 0.0 for i in range(k)]
        # Regularize all diagonal entries slightly for numerical safety
        a = [row[:] for row in xtx]
        for i in range(k):
            a[i][i] += 1e-8
        # Gaussian elimination
        aug = [a[i] + [e[i]] for i in range(k)]
        for i in range(k):
            piv = max(range(i, k), key=lambda r: abs(aug[r][i]))
            aug[i], aug[piv] = aug[piv], aug[i]
            pv = aug[i][i]
            if abs(pv) < 1e-12:
                return beta, [1e9] * k, [0.0] * k
            for j in range(i, k + 1):
                aug[i][j] /= pv
            for r in range(k):
                if r != i:
                    fac = aug[r][i]
                    for j in range(i, k + 1):
                        aug[r][j] -= fac * aug[i][j]
        for i in range(k):
            inv_xtx[i][col] = aug[i][k]

    resids = [yi - sum(xi[j] * beta[j] for j in range(k)) for xi, yi in zip(X, y)]
    # Score vectors u_t = x_t * e_t
    U = [[X[t][j] * resids[t] for j in range(k)] for t in range(n)]
    S = [[0.0] * k for _ in range(k)]
    for t in range(n):
        for i in range(k):
            for j in range(k):
                S[i][j] += U[t][i] * U[t][j]
    L = min(max(0, nw_lag), n // 4)
    for lag in range(1, L + 1):
        w = 1.0 - lag / (L + 1.0)
        for t in range(lag, n):
            for i in range(k):
                for j in range(k):
                    g = U[t][i] * U[t - lag][j]
                    S[i][j] += w * (g + U[t - lag][i] * U[t][j])
    # V = (X'X)^-1 S (X'X)^-1
    tmp = [[sum(inv_xtx[i][m] * S[m][j] for m in range(k)) for j in range(k)] for i in range(k)]
    V = [[sum(tmp[i][m] * inv_xtx[m][j] for m in range(k)) for j in range(k)] for i in range(k)]
    ses = [math.sqrt(max(1e-18, V[i][i])) for i in range(k)]
    ts = [beta[i] / ses[i] if ses[i] > 1e-12 else 0.0 for i in range(k)]
    return beta, ses, ts


def _expanding_oos_lift_monthly(
    y: list[float],
    y_lag: list[float],
    z: list[float],
    h: int,
    min_train: int = 84,
) -> dict:
    """Strictly causal expanding OLS marginal lift comparing [1, y_lag] vs [1, y_lag, z]."""
    n = len(y)
    if n < min_train + 24:
        return {
            "n_oos": 0,
            "oos_r2_lift_pct": None,
            "cw_t": None,
            "dm_t": None,
        }
    e_base: list[float] = []
    e_aug: list[float] = []
    f_base: list[float] = []
    f_aug: list[float] = []

    # Respect h-step overlap purging: only train on indices <= t - h
    for t in range(min_train, n):
        tr_end = t - h
        if tr_end < 48:
            continue
        xb = [[1.0, y_lag[i]] for i in range(tr_end)]
        xa = [[1.0, y_lag[i], z[i]] for i in range(tr_end)]
        yt = y[:tr_end]

        def fit_pred(Xtr: list[list[float]], xnew: list[float], ytr: list[float]) -> float:
            d = len(xnew)
            xtx = [[0.0] * d for _ in range(d)]
            xty = [0.0] * d
            for xi, yi in zip(Xtr, ytr):
                for a in range(d):
                    xty[a] += xi[a] * yi
                    for b in range(d):
                        xtx[a][b] += xi[a] * xi[b]
            bhat = esa.solve_ridge(xtx, xty, lam=1.0)
            return sum(bhat[a] * xnew[a] for a in range(d))

        fb = fit_pred(xb, [1.0, y_lag[t]], yt)
        fa = fit_pred(xa, [1.0, y_lag[t], z[t]], yt)
        f_base.append(fb)
        f_aug.append(fa)
        e_base.append(y[t] - fb)
        e_aug.append(y[t] - fa)

    if len(e_base) < 24:
        return {"n_oos": len(e_base), "oos_r2_lift_pct": None, "cw_t": None, "dm_t": None}
    mse_b = mean([e * e for e in e_base])
    mse_a = mean([e * e for e in e_aug])
    r2_lift = (1.0 - mse_a / mse_b) * 100.0 if mse_b > 1e-12 else 0.0
    cw_t, _cw_p, dm_t, _dm_p = esa.cw_dm_stats(e_base, e_aug, f_base, f_aug, nw_lag=max(h, 3))
    return {
        "n_oos": len(e_base),
        "oos_r2_lift_pct": round(r2_lift, 2),
        "cw_t": round(cw_t, 2),
        "dm_t": round(dm_t, 2),
    }


def _next_ym(ym: str, k: int) -> str:
    yy, mm = int(ym[:4]), int(ym[5:7])
    total = yy * 12 + (mm - 1) + k
    return f"{total // 12:04d}-{(total % 12) + 1:02d}"


def build_cpu_and_local_projections() -> dict:
    cpu_signals, cpu_meta = _parse_cpu_monthly()
    gpr_monthly, gpr_meta = _parse_gpr_monthly_clean()

    fred_dirs = sorted(p for p in (LIVE_DIR / "fred").glob("20*") if p.is_dir())
    if not fred_dirs:
        return {"status": "MISSING_FRED_VINTAGE", "cpu_meta": cpu_meta, "gpr_meta": gpr_meta, "results": []}
    latest_fred = fred_dirs[-1]

    assets_spec = [
        ("brent", "برنت (FRED)", latest_fred / "fred_DCOILBRENTEU.csv", "fred"),
        ("hh_gas", "هنري هب (FRED)", latest_fred / "fred_DHHNGSP.csv", "fred"),
        ("gold", "الذهب (Yahoo)", latest_fred / "yahoo_gold.json", "yahoo"),
        ("sp500", "S&P 500 (Yahoo)", latest_fred / "yahoo_gspc.json", "yahoo"),
    ]
    monthly_prices: dict[str, dict[str, float]] = {}
    asset_labels: dict[str, str] = {}
    for aid, label, path, kind in assets_spec:
        asset_labels[aid] = label
        pts = esa.load_daily_fred_csv(path) if kind == "fred" else esa.load_yahoo_daily(path)
        monthly_prices[aid] = _aggregate_month_end(pts)

    signal_pack = [
        ("cpu_index_narrow", "CPU ضيق", "CPU", cpu_signals.get("cpu_index_narrow", {})),
        ("cpu_index_broad", "CPU واسع", "CPU", cpu_signals.get("cpu_index_broad", {})),
        ("cpu_shock", "صدمة CPU (Känzig)", "CPU", cpu_signals.get("cpu_shock", {})),
        ("gpr_monthly", "GPR شهري (مقارنة)", "GPR", gpr_monthly),
    ]

    horizons = (1, 3, 6, 9)
    results: list[dict] = []
    verdict_counts = {
        "CPU": {"PROVEN_LIFT": 0, "WATCHLIST": 0, "REJECTED": 0},
        "GPR": {"PROVEN_LIFT": 0, "WATCHLIST": 0, "REJECTED": 0},
    }

    for sig_id, sig_label, sig_group, sig_map in signal_pack:
        if not sig_map:
            continue
        for aid, _label, _path, _kind in assets_spec:
            px_map = monthly_prices[aid]
            for target in ("return", "abs_return"):
                for h in horizons:
                    aligned: list[tuple[str, float, float, float]] = []
                    for ym in sorted(sig_map.keys()):
                        ym_prev = _next_ym(ym, -1)
                        ym_fwd = _next_ym(ym, h)
                        if ym not in px_map or ym_prev not in px_map or ym_fwd not in px_map:
                            continue
                        p0 = px_map[ym]
                        pp = px_map[ym_prev]
                        pf = px_map[ym_fwd]
                        if p0 <= 0 or pp <= 0 or pf <= 0:
                            continue
                        ret_lag = 100.0 * math.log(p0 / pp)
                        ret_fwd = 100.0 * math.log(pf / p0)
                        y_lag = abs(ret_lag) if target == "abs_return" else ret_lag
                        y_fwd = abs(ret_fwd) if target == "abs_return" else ret_fwd
                        aligned.append((ym, float(sig_map[ym]), y_lag, y_fwd))
                    if len(aligned) < 96:
                        continue
                    # Standardize signal over aligned window ONLY for LP impulse interpretation (1 SD shock)
                    s_raw = [a[1] for a in aligned]
                    s_mu = mean(s_raw)
                    s_sd = std_sample(s_raw)
                    if s_sd < 1e-8:
                        continue
                    z_lp = [(x - s_mu) / s_sd for x in s_raw]
                    y_lag = [a[2] for a in aligned]
                    y_fwd = [a[3] for a in aligned]

                    # Jordà (2005) Local Projections with Newey-West HAC
                    X_lp = [[1.0, z_lp[i], y_lag[i]] for i in range(len(aligned))]
                    beta, ses, ts = _ols_with_nw_hac(X_lp, y_fwd, nw_lag=max(h, 3))
                    irf_pct = beta[1]
                    hac_se = ses[1]
                    hac_t = ts[1]
                    p_val = two_sided_p_normal(hac_t)

                    # Strictly causal expanding OOS lift (using RAW signal; Ridge standardizes no future data)
                    # Build expanding z-score using strictly past observations up to t-1
                    z_causal: list[float] = []
                    for i in range(len(s_raw)):
                        if i < 24:
                            z_causal.append(0.0)
                        else:
                            hist = s_raw[:i]
                            hm = mean(hist)
                            hs = std_sample(hist)
                            z_causal.append((s_raw[i] - hm) / hs if hs > 1e-8 else 0.0)
                    oos = _expanding_oos_lift_monthly(y_fwd, y_lag, z_causal, h=h, min_train=84)

                    lift = oos.get("oos_r2_lift_pct")
                    cw_t = oos.get("cw_t")
                    dm_t = oos.get("dm_t")
                    if lift is not None and lift > 0 and cw_t is not None and cw_t >= 1.96 and dm_t is not None and dm_t >= 1.645:
                        verdict = "PROVEN_LIFT"
                    elif lift is not None and lift > 0 and ((cw_t is not None and cw_t >= 1.645) or abs(hac_t) >= 1.96):
                        verdict = "WATCHLIST"
                    else:
                        verdict = "REJECTED"

                    verdict_counts[sig_group][verdict] += 1
                    results.append(
                        {
                            "signal_id": sig_id,
                            "signal_label": sig_label,
                            "signal_group": sig_group,
                            "asset_id": aid,
                            "asset_label_ar": asset_labels[aid],
                            "target": target,
                            "horizon_months": h,
                            "span": f"{aligned[0][0]}..{aligned[-1][0]}",
                            "n_obs": len(aligned),
                            "lp_irf_1sd_pct": round(irf_pct, 3),
                            "lp_hac_se": round(hac_se, 3),
                            "lp_hac_t": round(hac_t, 2),
                            "lp_p_two_sided": round(p_val, 4),
                            "oos_n": oos.get("n_oos", 0),
                            "oos_r2_lift_pct": lift,
                            "oos_cw_hac_t": cw_t,
                            "oos_dm_hac_t": dm_t,
                            "verdict": verdict,
                        }
                    )

    # Sort best highlights (PROVEN_LIFT first, then WATCHLIST, then largest |oos_r2_lift_pct|)
    rank_map = {"PROVEN_LIFT": 0, "WATCHLIST": 1, "REJECTED": 2}
    cpu_rows = [r for r in results if r["signal_group"] == "CPU"]
    cpu_highlights = sorted(
        cpu_rows,
        key=lambda r: (
            rank_map.get(r["verdict"], 9),
            -(r["oos_r2_lift_pct"] if r["oos_r2_lift_pct"] is not None else -999.0),
        ),
    )[:12]
    gpr_rows = [r for r in results if r["signal_group"] == "GPR"]
    gpr_highlights = sorted(
        gpr_rows,
        key=lambda r: (
            rank_map.get(r["verdict"], 9),
            -(r["oos_r2_lift_pct"] if r["oos_r2_lift_pct"] is not None else -999.0),
        ),
    )[:6]

    cpu_vc = verdict_counts["CPU"]
    if cpu_vc["PROVEN_LIFT"] > 0:
        headline_ar = (
            f"مؤشر CPU الشهري حقق تحسناً سببياً خارج العينة في {cpu_vc['PROVEN_LIFT']} اختباراً "
            f"(ومراقبة {cpu_vc['WATCHLIST']}، ورفض {cpu_vc['REJECTED']})."
        )
    elif cpu_vc["WATCHLIST"] > 0:
        headline_ar = (
            f"مؤشر CPU الشهري لم يثبت تفوقاً قطعياً بعد (0 PROVEN_LIFT)، لكن لديه {cpu_vc['WATCHLIST']} إشارات "
            f"قيد المراقبة ورفض {cpu_vc['REJECTED']}."
        )
    else:
        headline_ar = f"مؤشر CPU الشهري لم يُضف قيمة تنبؤية خارج العينة (0 PROVEN_LIFT، رفض {cpu_vc['REJECTED']})."

    return {
        "status": "COMPUTED",
        "frequency": "MONTHLY_NATIVE",
        "disaggregated_to_weekly": False,
        "fred_vintage_dir": latest_fred.name,
        "cpu_meta": cpu_meta,
        "gpr_meta": gpr_meta,
        "verdict_counts": verdict_counts,
        "cpu_headline_ar": headline_ar,
        "cpu_highlights": cpu_highlights,
        "gpr_comparison_highlights": gpr_highlights,
        "all_tests_count": len(results),
        "results": results,
    }


def build_conformal_calibration_summary() -> dict:
    sf = read_json(STAGE4_DIR / "short_horizon_forecast.json")
    assets = sf.get("assets", {}) if isinstance(sf.get("assets"), dict) else {}
    rows: list[dict] = []
    conformal_recommended_count = 0
    conformal_promoted_count = 0
    for aid in ("gold", "brent", "hh_gas", "sp500"):
        a = assets.get(aid)
        if not isinstance(a, dict):
            continue
        rh = a.get("return_horizons", {})
        for h in ("1w", "2w", "4w", "12w"):
            hz = rh.get(h)
            if not isinstance(hz, dict):
                continue
            cc = hz.get("conformal_calibration")
            lf = hz.get("live_forward") or {}
            if not isinstance(cc, dict):
                continue
            mode = cc.get("recommended_band_mode", "LEGACY_STATIC_260W")
            promoted = bool(cc.get("promoted_to_active", False))
            if mode == "CONFORMAL_ADAPTIVE":
                conformal_recommended_count += 1
            if promoted:
                conformal_promoted_count += 1
            rows.append(
                {
                    "asset_id": aid,
                    "label_ar": a.get("label_ar", aid),
                    "horizon": h,
                    "spot_price": a.get("spot_price"),
                    "method": cc.get("method"),
                    "full_oos_raw_cov_pct": cc.get("full_oos_raw_cov_pct"),
                    "full_oos_conformal_cov_pct": cc.get("full_oos_conformal_cov_pct"),
                    "full_oos_raw_winkler_pct": cc.get("full_oos_raw_winkler_pct"),
                    "full_oos_conformal_winkler_pct": cc.get("full_oos_conformal_winkler_pct"),
                    "recent_26w_raw_cov_pct": cc.get("recent_26w_raw_cov_pct"),
                    "recent_26w_conformal_cov_pct": cc.get("recent_26w_conformal_cov_pct"),
                    "recent_26w_raw_winkler_pct": cc.get("recent_26w_raw_winkler_pct"),
                    "recent_26w_conformal_winkler_pct": cc.get("recent_26w_conformal_winkler_pct"),
                    "winkler_improved_full_oos": cc.get("winkler_improved_full_oos"),
                    "winkler_improved_recent_26w": cc.get("winkler_improved_recent_26w"),
                    "live_legacy_p10_pct": lf.get("legacy_p10_pct", lf.get("p10_pct")),
                    "live_legacy_p90_pct": lf.get("legacy_p90_pct", lf.get("p90_pct")),
                    "live_conformal_p10_pct": lf.get("conformal_p10_pct"),
                    "live_conformal_p90_pct": lf.get("conformal_p90_pct"),
                    "live_conformal_p10_price": lf.get("conformal_p10_price"),
                    "live_conformal_p90_price": lf.get("conformal_p90_price"),
                    "recommended_band_mode": mode,
                    "promoted_to_active": promoted,
                }
            )
    return {
        "short_horizon_generated_at": sf.get("generated_at"),
        "method": "VOL_SCALED_SPLIT_CONFORMAL_104W_RMS12W",
        "target_coverage_pct": 80.0,
        "total_asset_horizons": len(rows),
        "conformal_recommended_count": conformal_recommended_count,
        "conformal_promoted_count": conformal_promoted_count,
        "rows": rows,
    }


def main() -> int:
    STAGE4_DIR.mkdir(parents=True, exist_ok=True)
    report = {
        "schema_version": SCHEMA_VERSION,
        "generated_at": utc_now_iso(),
        "is_imputed": False,
        "advisory_only_on_frozen_weights": True,
        "l5_live_monitor": build_l5_live_monitor(),
        "tactical_drift_monitor": build_tactical_drift_monitor(),
        "conformal_calibration_summary": build_conformal_calibration_summary(),
        "l5_feature_advantage_audit": build_l5_feature_advantage_audit(),
        "cpu_and_local_projections": build_cpu_and_local_projections(),
    }
    tmp = REPORT_PATH.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, REPORT_PATH)

    summary = {
        "generated_at": report["generated_at"],
        "l5_live_drift_status": report["l5_live_monitor"]["drift_status"],
        "l5_matured": f"{report['l5_live_monitor']['n_matured']}/{report['l5_live_monitor']['n_total']}",
        "tactical_status_counts": report["tactical_drift_monitor"]["status_counts"],
        "conformal_recommended": f"{report['conformal_calibration_summary']['conformal_recommended_count']}/{report['conformal_calibration_summary']['total_asset_horizons']}",
        "l5_audit_counts": report["l5_feature_advantage_audit"]["status_counts"],
        "cpu_verdict_counts": report["cpu_and_local_projections"]["verdict_counts"],
    }
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
