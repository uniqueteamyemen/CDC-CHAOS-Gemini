#!/usr/bin/env python3
"""
CDC-CHAOS Stage 4 — Empirical D3 Forward Prediction Maturation Scorer
Pure Python 3 stdlib only (no external Python packages).

Evaluates immutable forward forecast records logged in:
  runs/stage4/forward_predictions_log.jsonl
against newly released non-imputed World Bank Pink Sheet actuals
(runs/live_vintages/wb_pink_sheet/.../CMO-Historical-Data-Monthly.xlsx).

Strict ART-01 / ART-02 invariants:
  - Zero fabricated or imputed actuals: if `target_month` has not yet appeared in
    observed WB Pink Sheet releases, the horizon remains explicitly
    `AWAITING_MATURATION` with `actual_price_usd_mt = null`.
  - Records missing `stage3_gate_passed === true`, `is_imputed === false`, or
    `archive_fallback_used === false` are quarantined and excluded from D3 scoring.
  - Approved horizons (`Palm oil` L6/L9, `Wheat, US HRW` L9) are scored separately
    from Watchlist horizons (`Wheat, US HRW` L6).

Outputs:
  - runs/stage4/d3_forward_scorecard.json
  - runs/stage4/D3_FORWARD_SCORECARD.md
"""

from __future__ import annotations

import argparse
import datetime
import json
import math
import re
import shutil
import sys
import tempfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
ENSO_BRIDGE_DIR = REPO_ROOT / "src" / "bridges" / "enso_palm_oil"
POOL_DIR = REPO_ROOT / "src" / "bridges" / "structural_pool"
ENGINES_DIR = REPO_ROOT / "src" / "engines"
DEFAULT_VINTAGE_ROOT = REPO_ROOT / "runs" / "live_vintages"
DEFAULT_OUT_DIR = REPO_ROOT / "runs" / "stage4"

for d in (ENSO_BRIDGE_DIR, POOL_DIR, ENGINES_DIR):
    if str(d) not in sys.path:
        sys.path.insert(0, str(d))

import run_bridge as rb  # noqa: E402
import verify_and_build_dashboard as vb  # noqa: E402
import run_break_to_forecast as rbf  # noqa: E402

YM_HYPHEN_RE = re.compile(r"^(\d{4})-(\d{2})$")
YM_WB_RE = re.compile(r"^(\d{4})M(\d{2})$")


def utc_now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def r2(v: float | None) -> float | None:
    if v is None or isinstance(v, bool):
        return None
    return round(float(v), 2)


def r4(v: float | None) -> float | None:
    if v is None or isinstance(v, bool):
        return None
    return round(float(v), 4)


def normalize_ym(raw: object) -> str | None:
    if not isinstance(raw, str):
        return None
    s = raw.strip()
    m = YM_HYPHEN_RE.match(s)
    if m:
        return f"{m.group(1)}-{m.group(2)}"
    m2 = YM_WB_RE.match(s)
    if m2:
        return f"{m2.group(1)}-{m2.group(2)}"
    return None


def month_diff(from_ym: str | None, to_ym: str | None) -> int | None:
    if not from_ym or not to_ym:
        return None
    m1 = YM_HYPHEN_RE.match(from_ym)
    m2 = YM_HYPHEN_RE.match(to_ym)
    if not m1 or not m2:
        return None
    y1, mo1 = int(m1.group(1)), int(m1.group(2))
    y2, mo2 = int(m2.group(1)), int(m2.group(2))
    return (y2 - y1) * 12 + (mo2 - mo1)


def load_observed_pink_prices(
    xlsx_path: Path,
    commodities: tuple[str, ...] = ("Palm oil", "Wheat, US HRW", "Urea", "Maize"),
) -> tuple[dict[str, dict[str, float]], str | None]:
    rows = rb.read_xlsx_sheet(xlsx_path, 1)
    hdr = [str(h).strip() for h in rows[4]]
    col_idx = {name: hdr.index(name) for name in commodities if name in hdr}
    observed: dict[str, dict[str, float]] = {name: {} for name in col_idx}
    latest_ym: str | None = None

    for r in rows:
        if not r:
            continue
        m = YM_WB_RE.match(str(r[0]).strip())
        if not m:
            continue
        ym = f"{m.group(1)}-{m.group(2)}"
        any_val = False
        for name, ci in col_idx.items():
            raw = str(r[ci]).strip() if ci < len(r) else ""
            if raw and raw not in ("...", "nan", "NaN"):
                try:
                    observed[name][ym] = float(raw)
                    any_val = True
                except ValueError:
                    pass
        if any_val and (latest_ym is None or ym > latest_ym):
            latest_ym = ym

    return observed, latest_ym


def resolve_wb_xlsx_source(
    *,
    xlsx_path: Path | None = None,
    vintage_root: Path | None = None,
) -> tuple[Path, dict]:
    if xlsx_path is not None:
        return xlsx_path, {
            "source_kind": "explicit_cli_xlsx",
            "xlsx_path": str(xlsx_path),
            "vintage_id": None,
            "raw_sha256": None,
            "is_imputed": False,
        }

    v_root = vintage_root or DEFAULT_VINTAGE_ROOT
    wb_dir = rbf.find_latest_live_dir("wb_pink_sheet", ["CMO-Historical-Data-Monthly.xlsx"], v_root)
    if wb_dir is None:
        raise FileNotFoundError(
            f"No clean live wb_pink_sheet vintage found under {v_root / 'wb_pink_sheet'}; refusing to fabricate observed prices."
        )
    snap_path = wb_dir / "snapshot.json"
    snap = json.loads(snap_path.read_text(encoding="utf-8")) if snap_path.exists() else {}
    if snap.get("is_imputed") is not False:
        raise ValueError(f"Disqualified wb_pink_sheet snapshot {wb_dir}: is_imputed must be false")
    return wb_dir / "CMO-Historical-Data-Monthly.xlsx", {
        "source_kind": "live_wb_pink_sheet_vintage",
        "xlsx_path": str(wb_dir / "CMO-Historical-Data-Monthly.xlsx"),
        "vintage_id": snap.get("vintage_id"),
        "raw_sha256": snap.get("raw_sha256"),
        "published_at": snap.get("published_at"),
        "ingested_at": snap.get("ingested_at"),
        "is_imputed": False,
    }


def _aggregate_tier(items: list[dict]) -> dict:
    matured = [x for x in items if x["maturation_status"] == "MATURED"]
    pending = [x for x in items if x["maturation_status"] == "AWAITING_MATURATION"]
    pending_months = sorted({x["target_month"] for x in pending if x.get("target_month")})

    causal_errs = [x["causal_abs_err_pct"] for x in matured if x.get("causal_abs_err_pct") is not None]
    base_errs = [x["baseline_abs_err_pct"] for x in matured if x.get("baseline_abs_err_pct") is not None]
    dir_hits = [1.0 if x["direction_correct"] else 0.0 for x in matured if x.get("direction_correct") is not None]
    briers = [x["brier_prob_up"] for x in matured if x.get("brier_prob_up") is not None]
    tail_cov = [1.0 if x["in_d1_p10_p90"] else 0.0 for x in matured if x.get("in_d1_p10_p90") is not None]

    mean_causal = (sum(causal_errs) / len(causal_errs)) if causal_errs else None
    mean_base = (sum(base_errs) / len(base_errs)) if base_errs else None
    mae_skill = (
        round((1.0 - (mean_causal / mean_base)) * 100.0, 2)
        if mean_causal is not None and mean_base is not None and mean_base > 0
        else None
    )

    return {
        "total_evaluations": len(items),
        "matured_count": len(matured),
        "pending_count": len(pending),
        "next_maturation_month": pending_months[0] if pending_months else None,
        "mean_causal_abs_err_pct": r2(mean_causal),
        "mean_baseline_abs_err_pct": r2(mean_base),
        "mae_skill_vs_baseline_pct": mae_skill,
        "directional_accuracy_pct": round((sum(dir_hits) / len(dir_hits)) * 100.0, 2) if dir_hits else None,
        "mean_brier_prob_up": r4(sum(briers) / len(briers)) if briers else None,
        "d1_p10_p90_coverage_pct": round((sum(tail_cov) / len(tail_cov)) * 100.0, 2) if tail_cov else None,
    }


def compute_rolling_24m_replay(
    *,
    xlsx_path: Path,
    vintage_root: Path | None = None,
    window_months: int = 24,
) -> dict:
    """
    Immediate empirical Walk-Forward As-Of replay across the last `window_months`
    observed non-imputed World Bank Pink Sheet months (e.g. 2025-01 .. 2026-11).
    At each target month T = t_D + L, training uses strictly matured pairs t_D_j + L <= t_D - 1
    and signal information strictly <= t_D - 1 (zero lookahead).
    """
    v_root = vintage_root or DEFAULT_VINTAGE_ROOT
    noaa_dir = (
        rbf.find_latest_live_dir(
            "noaa_cpc",
            ["detrend.nino34.ascii.txt", "oni.ascii.txt", "RONI.ascii.txt"],
            v_root,
        )
        or rbf.ARCHIVE_FALLBACK
    )

    exp1_p = DEFAULT_OUT_DIR / "diagnostics" / "exp1_clsd01_mode_c_repair.json"
    exp4_p = DEFAULT_OUT_DIR / "diagnostics" / "exp4_wheat_mode_c.json"
    exp1_h = json.loads(exp1_p.read_text(encoding="utf-8")).get("horizons", {}) if exp1_p.exists() else {}
    exp4_h = json.loads(exp4_p.read_text(encoding="utf-8")).get("horizons", {}) if exp4_p.exists() else {}

    def _d1_bounds(h_map: dict, key: str, dflt: tuple[float, float]) -> tuple[float, float]:
        d1 = (h_map.get(key, {}).get("models", {}) or {}).get("D1", {})
        lo = d1.get("mean_p10_pct")
        hi = d1.get("mean_p90_pct")
        return (round(float(lo), 2), round(float(hi), 2)) if lo is not None and hi is not None else dflt

    d1_map = {
        ("Palm oil", "L6"): _d1_bounds(exp1_h, "L6", (-15.77, 31.77)),
        ("Palm oil", "L9"): _d1_bounds(exp1_h, "L9", (-20.01, 44.62)),
        ("Wheat, US HRW", "L9"): _d1_bounds(exp4_h, "L9", (-24.12, 42.92)),
        ("Wheat, US HRW", "L6"): _d1_bounds(exp4_h, "L6", (-20.29, 37.76)),
    }

    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        for name in ("detrend.nino34.ascii.txt", "oni.ascii.txt", "RONI.ascii.txt"):
            shutil.copy2(noaa_dir / name, tmp_dir / name)
        shutil.copy2(xlsx_path, tmp_dir / "CMO-Historical-Data-Monthly.xlsx")

        pink, n_grid = rb.load_pink_sheet(tmp_dir)
        oni_map = rb.load_oni_roni(tmp_dir, "oni.ascii.txt")
        roni_map = rb.load_oni_roni(tmp_dir, "RONI.ascii.txt")
        enso_rel, _, _ = rb.load_causal_relative_nino34(tmp_dir, n_grid, oni_map, roni_map)
        prices_map = rbf.load_live_pink_series_map(tmp_dir / "CMO-Historical-Data-Monthly.xlsx", n_grid)

        latest_idx = n_grid - 1
        replay_start_target_idx = max(rb.ym_to_idx(2005, 1), latest_idx - window_months + 1)
        eval_start_dec_idx = replay_start_target_idx - 12

        rows_out: list[dict] = []

        def _fmt_ym(idx: int) -> str:
            yy, mm = rb.idx_to_ym(idx)
            return f"{yy:04d}-{mm:02d}"

        # 1. Palm oil L6 & L9 (ENSO Causal Relative Nino3.4, regime threshold |rel| >= 0.5C)
        palm_arr = pink["Palm_oil"]
        for L in (6, 9):
            h_key = f"L{L}"
            p10_b, p90_b = d1_map[("Palm oil", h_key)]
            samples, step_cache, d_b = rb.build_base_samples(
                palm_arr, L, 1, eval_start_dec_idx, n_grid, extra_lag_after_m=1, include_6m_momentum=True
            )
            preds = rb.eval_with_enso(samples, step_cache, enso_rel, d_b, shift_months=0)
            for t_D, _yv, pb, pe, abs_a, rel_a in preds:
                target_idx = t_D + L
                if not (replay_start_target_idx <= target_idx <= latest_idx):
                    continue
                t_M = t_D - 1
                spot = palm_arr[t_M]
                actual_px = palm_arr[target_idx]
                if spot is None or actual_px is None or spot <= 0:
                    continue
                gate_active = abs_a >= 0.5
                pred_log = pe if gate_active else pb
                causal_pct = round((math.exp(pred_log) - 1.0) * 100.0, 2)
                base_pct = round((math.exp(pb) - 1.0) * 100.0, 2)
                proj_px = round(float(spot) * (1.0 + causal_pct / 100.0), 2)
                actual_pct = round(((float(actual_px) / float(spot)) - 1.0) * 100.0, 2)
                c_err = round(abs(actual_pct - causal_pct), 2)
                b_err = round(abs(actual_pct - base_pct), 2)
                dir_ok = None if causal_pct == 0 else bool((causal_pct > 0) == (actual_pct > 0))
                rows_out.append({
                    "decision_window": _fmt_ym(t_D),
                    "as_of_reference_period": _fmt_ym(t_M),
                    "target_month": _fmt_ym(target_idx),
                    "bridge_id": "ENSO_NINO34_TO_WB_PALM_OIL",
                    "commodity": "Palm oil",
                    "horizon": h_key,
                    "governance_tier": "Approved",
                    "regime_gate_active": bool(gate_active),
                    "driver_signal": f"Rel Nino3.4 {rel_a:+.2f}C",
                    "spot_usd_mt": round(float(spot), 2),
                    "projected_price_usd_mt": proj_px,
                    "actual_price_usd_mt": round(float(actual_px), 2),
                    "causal_linear_pct": causal_pct,
                    "baseline_pct": base_pct,
                    "actual_pct": actual_pct,
                    "causal_abs_err_pct": c_err,
                    "baseline_abs_err_pct": b_err,
                    "beat_baseline_mae": bool(c_err < b_err),
                    "direction_correct": dir_ok,
                    "conditional_p10_pct": p10_b,
                    "conditional_p90_pct": p90_b,
                    "in_d1_p10_p90": bool(p10_b <= actual_pct <= p90_b),
                    "maturation_status": "MATURED",
                })

        # 2. Wheat, US HRW L9 (Approved) & L6 (Watchlist) driven by Urea
        urea_vec, urea_first = vb.price_to_driver_vec(prices_map["Urea"], n_grid)
        wheat_arr = prices_map["Wheat, US HRW"]
        wheat_first = next(i for i, v in enumerate(wheat_arr) if v is not None)
        w_start = max(wheat_first, (urea_first or 12) - 12)
        for L, tier in ((9, "Approved"), (6, "Watchlist")):
            h_key = f"L{L}"
            p10_b, p90_b = d1_map[("Wheat, US HRW", h_key)]
            samples, step_cache, d_b = rb.build_base_samples(
                wheat_arr, L, w_start, eval_start_dec_idx, n_grid, extra_lag_after_m=1, include_6m_momentum=True
            )
            preds = rb.eval_with_enso(samples, step_cache, urea_vec, d_b, shift_months=0)
            for t_D, _yv, pb, pe, _abs_a, u1m in preds:
                target_idx = t_D + L
                if not (replay_start_target_idx <= target_idx <= latest_idx):
                    continue
                t_M = t_D - 1
                spot = wheat_arr[t_M]
                actual_px = wheat_arr[target_idx]
                if spot is None or actual_px is None or spot <= 0:
                    continue
                causal_pct = round((math.exp(pe) - 1.0) * 100.0, 2)
                base_pct = round((math.exp(pb) - 1.0) * 100.0, 2)
                proj_px = round(float(spot) * (1.0 + causal_pct / 100.0), 2)
                actual_pct = round(((float(actual_px) / float(spot)) - 1.0) * 100.0, 2)
                c_err = round(abs(actual_pct - causal_pct), 2)
                b_err = round(abs(actual_pct - base_pct), 2)
                dir_ok = None if causal_pct == 0 else bool((causal_pct > 0) == (actual_pct > 0))
                rows_out.append({
                    "decision_window": _fmt_ym(t_D),
                    "as_of_reference_period": _fmt_ym(t_M),
                    "target_month": _fmt_ym(target_idx),
                    "bridge_id": "WB_UREA_TO_WB_WHEAT_US_HRW",
                    "commodity": "Wheat, US HRW",
                    "horizon": h_key,
                    "governance_tier": tier,
                    "regime_gate_active": True,
                    "driver_signal": f"Urea 12m log {urea_vec[t_M][2]:+.2f} (1m {u1m:+.2f})",
                    "spot_usd_mt": round(float(spot), 2),
                    "projected_price_usd_mt": proj_px,
                    "actual_price_usd_mt": round(float(actual_px), 2),
                    "causal_linear_pct": causal_pct,
                    "baseline_pct": base_pct,
                    "actual_pct": actual_pct,
                    "causal_abs_err_pct": c_err,
                    "baseline_abs_err_pct": b_err,
                    "beat_baseline_mae": bool(c_err < b_err),
                    "direction_correct": dir_ok,
                    "conditional_p10_pct": p10_b,
                    "conditional_p90_pct": p90_b,
                    "in_d1_p10_p90": bool(p10_b <= actual_pct <= p90_b),
                    "maturation_status": "MATURED",
                })

    rows_out.sort(key=lambda r: (r["target_month"], r["commodity"], r["horizon"]), reverse=True)
    app_rows = [r for r in rows_out if r["governance_tier"] == "Approved"]
    watch_rows = [r for r in rows_out if r["governance_tier"] != "Approved"]
    by_bh: dict[str, dict] = {}
    for bh_key in ("Palm oil@L6", "Palm oil@L9", "Wheat, US HRW@L9", "Wheat, US HRW@L6"):
        c_name, h_name = bh_key.split("@", 1)
        sub = [r for r in rows_out if r["commodity"] == c_name and r["horizon"] == h_name]
        agg = _aggregate_tier(sub)
        agg["beat_baseline_count"] = sum(1 for r in sub if r["beat_baseline_mae"])
        agg["regime_active_count"] = sum(1 for r in sub if r["regime_gate_active"])
        by_bh[bh_key] = agg

    return {
        "schema_version": "cdc-chaos-d3-rolling-24m-replay-v1",
        "generated_at": utc_now_iso(),
        "is_imputed": False,
        "window_months": window_months,
        "target_month_range": f"{_fmt_ym(replay_start_target_idx)}..{_fmt_ym(latest_idx)}",
        "summary": {
            "approved_horizons": _aggregate_tier(app_rows),
            "watchlist_horizons": _aggregate_tier(watch_rows),
            "by_bridge_horizon": by_bh,
        },
        "evaluations": rows_out,
    }


def score_forward_log(
    *,
    log_path: Path | None = None,
    xlsx_path: Path | None = None,
    vintage_root: Path | None = None,
    out_dir: Path | None = None,
) -> dict:
    active_out_dir = out_dir or DEFAULT_OUT_DIR
    active_log = log_path or (active_out_dir / "forward_predictions_log.jsonl")
    resolved_xlsx, wb_meta = resolve_wb_xlsx_source(xlsx_path=xlsx_path, vintage_root=vintage_root)
    observed, latest_observed_ym = load_observed_pink_prices(resolved_xlsx)

    clean_records: list[dict] = []
    quarantined_lines: list[dict] = []

    if active_log.exists():
        for line_no, raw in enumerate(active_log.read_text(encoding="utf-8").splitlines(), start=1):
            s = raw.strip()
            if not s:
                continue
            try:
                obj = json.loads(s)
            except json.JSONDecodeError as err:
                quarantined_lines.append({"line": line_no, "reason": f"JSON_DECODE_ERROR:{err}"})
                continue

            if (
                obj.get("is_imputed") is not False
                or obj.get("stage3_gate_passed") is not True
                or obj.get("archive_fallback_used") is True
            ):
                quarantined_lines.append(
                    {
                        "line": line_no,
                        "decision_window": obj.get("decision_window"),
                        "reason": "ART01_ART02_GATE_DISQUALIFIED",
                    }
                )
                continue
            clean_records.append(obj)

    evaluations: list[dict] = []
    specs = [
        ("palm_oil", "ENSO_NINO34_TO_WB_PALM_OIL", "Palm oil", "L6", "Approved"),
        ("palm_oil", "ENSO_NINO34_TO_WB_PALM_OIL", "Palm oil", "L9", "Approved"),
        ("wheat_us_hrw", "WB_UREA_TO_WB_WHEAT_US_HRW", "Wheat, US HRW", "L9", "Approved"),
        ("wheat_us_hrw", "WB_UREA_TO_WB_WHEAT_US_HRW", "Wheat, US HRW", "L6", "Watchlist"),
    ]

    for rec in clean_records:
        decision_win = rec.get("decision_window")
        as_of_ref = rec.get("as_of_reference_period")
        input_sha = rec.get("input_vintages_sha256")
        logged_at = rec.get("logged_at")

        for field_key, bridge_id, commodity_col, horizon_key, default_tier in specs:
            bridge_obj = rec.get(field_key)
            if not isinstance(bridge_obj, dict):
                continue
            h_obj = bridge_obj.get(horizon_key)
            if not isinstance(h_obj, dict):
                continue
            spot = bridge_obj.get("spot_usd_mt")
            target_ym = normalize_ym(h_obj.get("target_month"))
            if target_ym is None:
                continue

            tier = bridge_obj.get(f"{horizon_key}_status", default_tier)
            causal_pct = h_obj.get("causal_linear_pct")
            baseline_pct = h_obj.get("baseline_pct")
            prob_up = h_obj.get("prob_up")
            p10_pct = h_obj.get("conditional_p10_pct")
            p90_pct = h_obj.get("conditional_p90_pct")

            projected_px = (
                round(float(spot) * (1.0 + float(causal_pct) / 100.0), 2)
                if isinstance(spot, (int, float)) and isinstance(causal_pct, (int, float))
                else None
            )

            actual_px = observed.get(commodity_col, {}).get(target_ym)
            if actual_px is not None and isinstance(spot, (int, float)) and float(spot) > 0:
                actual_pct = round(((float(actual_px) / float(spot)) - 1.0) * 100.0, 2)
                causal_abs_err = (
                    round(abs(actual_pct - float(causal_pct)), 2)
                    if isinstance(causal_pct, (int, float))
                    else None
                )
                base_abs_err = (
                    round(abs(actual_pct - float(baseline_pct)), 2)
                    if isinstance(baseline_pct, (int, float))
                    else None
                )
                beat_base = (
                    bool(causal_abs_err < base_abs_err)
                    if causal_abs_err is not None and base_abs_err is not None
                    else None
                )
                actual_up = 1 if actual_pct > 0 else 0
                pred_dir = (
                    1 if float(causal_pct) > 0 else (0 if float(causal_pct) < 0 else None)
                    if isinstance(causal_pct, (int, float))
                    else None
                )
                dir_correct = bool(pred_dir == actual_up) if pred_dir is not None else None
                brier = (
                    round((float(prob_up) - actual_up) ** 2, 4)
                    if isinstance(prob_up, (int, float))
                    else None
                )
                in_band = (
                    bool(float(p10_pct) <= actual_pct <= float(p90_pct))
                    if isinstance(p10_pct, (int, float)) and isinstance(p90_pct, (int, float))
                    else None
                )
                ev_row = {
                    "decision_window": decision_win,
                    "as_of_reference_period": as_of_ref,
                    "logged_at": logged_at,
                    "input_vintages_sha256": input_sha,
                    "bridge_id": bridge_id,
                    "commodity": commodity_col,
                    "horizon": horizon_key,
                    "governance_tier": tier,
                    "bridge_status": bridge_obj.get("status"),
                    "target_month": target_ym,
                    "spot_usd_mt": spot,
                    "projected_price_usd_mt": projected_px,
                    "baseline_pct": baseline_pct,
                    "causal_linear_pct": causal_pct,
                    "prob_up": prob_up,
                    "conditional_p10_pct": p10_pct,
                    "conditional_p90_pct": p90_pct,
                    "maturation_status": "MATURED",
                    "months_remaining": 0,
                    "actual_price_usd_mt": round(float(actual_px), 2),
                    "actual_pct": actual_pct,
                    "causal_abs_err_pct": causal_abs_err,
                    "baseline_abs_err_pct": base_abs_err,
                    "beat_baseline_mae": beat_base,
                    "direction_correct": dir_correct,
                    "brier_prob_up": brier,
                    "in_d1_p10_p90": in_band,
                }
            else:
                rem = month_diff(latest_observed_ym, target_ym)
                ev_row = {
                    "decision_window": decision_win,
                    "as_of_reference_period": as_of_ref,
                    "logged_at": logged_at,
                    "input_vintages_sha256": input_sha,
                    "bridge_id": bridge_id,
                    "commodity": commodity_col,
                    "horizon": horizon_key,
                    "governance_tier": tier,
                    "bridge_status": bridge_obj.get("status"),
                    "target_month": target_ym,
                    "spot_usd_mt": spot,
                    "projected_price_usd_mt": projected_px,
                    "baseline_pct": baseline_pct,
                    "causal_linear_pct": causal_pct,
                    "prob_up": prob_up,
                    "conditional_p10_pct": p10_pct,
                    "conditional_p90_pct": p90_pct,
                    "maturation_status": "AWAITING_MATURATION",
                    "months_remaining": max(0, rem) if rem is not None else None,
                    "actual_price_usd_mt": None,
                    "actual_pct": None,
                    "causal_abs_err_pct": None,
                    "baseline_abs_err_pct": None,
                    "beat_baseline_mae": None,
                    "direction_correct": None,
                    "brier_prob_up": None,
                    "in_d1_p10_p90": None,
                }
            evaluations.append(ev_row)

    approved_evals = [e for e in evaluations if e["governance_tier"] == "Approved"]
    watchlist_evals = [e for e in evaluations if e["governance_tier"] != "Approved"]

    approved_summary = _aggregate_tier(approved_evals)
    watchlist_summary = _aggregate_tier(watchlist_evals)

    by_bridge_horizon: dict[str, dict] = {}
    keys_seen = sorted({f"{e['bridge_id']}@{e['horizon']}" for e in evaluations})
    for key in keys_seen:
        b_id, h_id = key.split("@", 1)
        subset = [e for e in evaluations if e["bridge_id"] == b_id and e["horizon"] == h_id]
        by_bridge_horizon[key] = _aggregate_tier(subset)

    if len(clean_records) == 0:
        d3_status = "NO_CLEAN_FORWARD_RECORDS"
    elif approved_summary["matured_count"] == 0:
        d3_status = "AWAITING_FORWARD_MATURATION"
    else:
        skill = approved_summary["mae_skill_vs_baseline_pct"]
        if skill is not None and skill > 0:
            d3_status = "MATURED_PASS"
        else:
            d3_status = "MATURED_FAIL"

    rolling_24m_replay = compute_rolling_24m_replay(
        xlsx_path=resolved_xlsx,
        vintage_root=vintage_root,
        window_months=24,
    )

    scorecard = {
        "schema_version": "cdc-chaos-d3-forward-scorecard-v1",
        "generated_at": utc_now_iso(),
        "governance_adr": "ADR-0004",
        "is_imputed": False,
        "d3_status": d3_status,
        "forward_log_path": str(active_log),
        "clean_log_records_count": len(clean_records),
        "quarantined_records_count": len(quarantined_lines),
        "quarantined_records": quarantined_lines,
        "observed_actuals_source": {
            **wb_meta,
            "latest_observed_ym": latest_observed_ym,
        },
        "summary": {
            "approved_horizons": approved_summary,
            "watchlist_horizons": watchlist_summary,
            "by_bridge_horizon": by_bridge_horizon,
        },
        "evaluations": evaluations,
        "rolling_24m_replay": rolling_24m_replay,
    }

    active_out_dir.mkdir(parents=True, exist_ok=True)
    json_path = active_out_dir / "d3_forward_scorecard.json"
    replay_path = active_out_dir / "d3_rolling_24m_replay.json"
    md_path = active_out_dir / "D3_FORWARD_SCORECARD.md"
    json_path.write_text(json.dumps(scorecard, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    replay_path.write_text(json.dumps(rolling_24m_replay, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    r24_app = rolling_24m_replay["summary"]["approved_horizons"]
    md_lines = [
        "# CDC-CHAOS Stage 4 — D3 Forward Prediction Maturation Scorecard",
        f"- **Generated At**: `{scorecard['generated_at']}` | **Governance**: `{scorecard['governance_adr']}` | **is_imputed**: `false`",
        f"- **D3 Status**: **{d3_status}** | **Latest Non-Imputed WB Actual Month**: `{latest_observed_ym}` (`{wb_meta.get('vintage_id') or 'custom_xlsx'}`)",
        f"- **Clean Logged Entries**: `{len(clean_records)}` | **Quarantined**: `{len(quarantined_lines)}`",
        "",
        "## Approved Horizons Summary (`Palm oil L6/L9` + `Wheat, US HRW L9`)",
        f"- **Evaluations**: `{approved_summary['total_evaluations']}` (`matured={approved_summary['matured_count']}`, `pending={approved_summary['pending_count']}`)",
        f"- **Next Maturation Month**: `{approved_summary['next_maturation_month']}`",
        f"- **Mean MAE (Causal vs Baseline)**: `{approved_summary['mean_causal_abs_err_pct']}` vs `{approved_summary['mean_baseline_abs_err_pct']}` | **MAE Skill**: `{approved_summary['mae_skill_vs_baseline_pct']}%`",
        f"- **Directional Accuracy**: `{approved_summary['directional_accuracy_pct']}%` | **Mean Brier (prob_up)**: `{approved_summary['mean_brier_prob_up']}` | **D1 P10..P90 Coverage**: `{approved_summary['d1_p10_p90_coverage_pct']}%`",
        "",
        f"## Immediate 24-Month Causal Walk-Forward Replay (`{rolling_24m_replay['target_month_range']}`)",
        f"- **Approved Matured Evaluations**: `{r24_app['matured_count']}` | **Mean MAE (Causal vs Baseline)**: `{r24_app['mean_causal_abs_err_pct']}%` vs `{r24_app['mean_baseline_abs_err_pct']}%` | **MAE Skill**: `{r24_app['mae_skill_vs_baseline_pct']}%`",
        f"- **Directional Accuracy**: `{r24_app['directional_accuracy_pct']}%` | **D1 P10..P90 Coverage**: `{r24_app['d1_p10_p90_coverage_pct']}%`",
        "",
        "## Watchlist Horizon Summary (`Wheat, US HRW L6`)",
        f"- **Evaluations**: `{watchlist_summary['total_evaluations']}` (`matured={watchlist_summary['matured_count']}`, `pending={watchlist_summary['pending_count']}`)",
        f"- **Next Maturation Month**: `{watchlist_summary['next_maturation_month']}` | **MAE Skill**: `{watchlist_summary['mae_skill_vs_baseline_pct']}%`",
        "",
        "## Bridge / Horizon Matrix",
        "| Bridge @ Horizon | Tier | Window -> Target | Spot | Causal % | Baseline % | Status | Actual % | Beat Base | In P10..P90 |",
        "|---|---|---|---|---|---|---|---|---|---|",
    ]
    for ev in evaluations:
        beat_txt = "—" if ev["beat_baseline_mae"] is None else str(ev["beat_baseline_mae"])
        band_txt = "—" if ev["in_d1_p10_p90"] is None else str(ev["in_d1_p10_p90"])
        act_txt = "AWAITING" if ev["actual_pct"] is None else f"{ev['actual_pct']}%"
        md_lines.append(
            f"| `{ev['commodity']} {ev['horizon']}` | `{ev['governance_tier']}` | `{ev['decision_window']} -> {ev['target_month']}` | `{ev['spot_usd_mt']}` | `{ev['causal_linear_pct']}%` | `{ev['baseline_pct']}%` | `{ev['maturation_status']}` | `{act_txt}` | `{beat_txt}` | `{band_txt}` |"
        )

    md_path.write_text("\n".join(md_lines) + "\n", encoding="utf-8")
    print(
        f"[d3_scorecard] status={d3_status} clean_records={len(clean_records)} "
        f"approved_matured={approved_summary['matured_count']}/{approved_summary['total_evaluations']} "
        f"rolling24m={r24_app['matured_count']} skill={r24_app['mae_skill_vs_baseline_pct']}% "
        f"next_maturation={approved_summary['next_maturation_month']} latest_actual={latest_observed_ym}"
    )
    return scorecard


def main() -> int:
    parser = argparse.ArgumentParser(description="CDC-CHAOS Stage 4 D3 Forward Prediction Maturation Scorer")
    parser.add_argument("--log-path", default=None, help="Path to forward_predictions_log.jsonl")
    parser.add_argument("--xlsx-path", default=None, help="Optional explicit CMO Pink Sheet XLSX path")
    parser.add_argument("--vintage-root", default=None, help="Optional live_vintages directory root")
    parser.add_argument("--out-dir", default=None, help="Output directory (defaults to runs/stage4)")
    args = parser.parse_args()

    score_forward_log(
        log_path=Path(args.log_path) if args.log_path else None,
        xlsx_path=Path(args.xlsx_path) if args.xlsx_path else None,
        vintage_root=Path(args.vintage_root) if args.vintage_root else None,
        out_dir=Path(args.out_dir) if args.out_dir else None,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
