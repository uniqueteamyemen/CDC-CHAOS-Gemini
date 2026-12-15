#!/usr/bin/env python3
"""
CDC-CHAOS Stage 4 — Experiment 1: CLSD-01 Mode C Repair Diagnostic
Targets: ENSO_Rel34_Gated_0.5C -> Palm_oil on pre-defined common OOS samples:
  - L=6: 2001-10..2026-05 (n_common=296; causal quantile sample n=272 from 2003-10)
  - L=9: 2001-10..2026-02 (n_common=293; causal quantile sample n=266 from 2003-10)

Strict non-leakage rules:
  - Reverse-Miner v1.1 state strictly known at obs_idx = t_D - 1 (published_at <= t_D).
  - C1: ENSO x v1.1 Stress interaction term added to Palm_oil mean equation with causal
        James-Stein / Empirical Bayes shrinkage estimated ONLY from matured training obs (t_D_j + L <= t_D - 1);
        paired with D1 unconditional tails.
  - C2: Mode A physical mean + Regime-Conditional Tail Overlay:
        * QUIET -> exact D1 unconditional tails (zero distortion on ~81% quiet months).
        * WATCH/ALARM -> causal tail expansion multiplier kappa >= 1.0 estimated ONLY from matured training obs <= t_D - 1.
  - C3: Combined C1 (Interaction mean) + C2 (Causal regime-conditional tail overlay).
  - Comparison against Mode A, D1, D2, C1, C2, C3 reporting:
        OOS Skill, MedAE, RMSE, P10, Pinball Loss, Tail Coverage (P10/P90/80%), CW & DM NW-HAC p-values.
  - Preserves Urea -> Wheat_US_HRW unchanged (L6 Watchlist, L9 Approved).
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
CLSD_DIR = Path(__file__).resolve().parent
ENSO_BRIDGE_DIR = REPO_ROOT / "src" / "bridges" / "enso_palm_oil"
INGEST_DIR = REPO_ROOT / "src" / "live_ingestion"
sys.path.insert(0, str(CLSD_DIR))
sys.path.insert(0, str(ENSO_BRIDGE_DIR))
sys.path.insert(0, str(INGEST_DIR))

import run_bridge as rb  # noqa: E402
import run_clsd_01 as clsd  # noqa: E402
import ingest_platforms as ip  # noqa: E402

RAW_ARCHIVES = REPO_ROOT / "data" / "archives" / "enso_palm_oil_2026_11"
OUT_DIR = REPO_ROOT / "runs" / "stage4" / "diagnostics"


def empirical_bayes_interaction_step(
    matured_records: list[dict],
    cur_z: float,
    min_stress_active: int = 6,
) -> tuple[float, float]:
    """
    Causal shrinkage slope on interaction feature z_j = a0_j * 1(stress_j and active_j)
    fitted ONLY against matured residuals e_j = y_j - pe_A_j where j.t_D + L <= t_D - 1.
    Returns (additive_mean_shift, shrinkage_weight).
    """
    if cur_z == 0.0:
        return 0.0, 0.0
    matured_sa = [r for r in matured_records if r["active"] and r["v11_stress"]]
    if len(matured_sa) < min_stress_active:
        return 0.0, 0.0

    zs = [r["z_int"] for r in matured_records]
    es = [r["y"] - r["pe_A"] for r in matured_records]
    s_zz = sum(z * z for z in zs)
    if s_zz <= 1e-8:
        return 0.0, 0.0
    beta_ols = sum(z * e for z, e in zip(zs, es)) / s_zz
    rss = sum((e - beta_ols * z) ** 2 for z, e in zip(zs, es))
    sigma2 = rss / max(1, len(matured_records) - 1)
    se2 = sigma2 / s_zz
    t2 = (beta_ols * beta_ols) / max(1e-12, se2)
    # Positive-part James-Stein / Empirical Bayes shrinkage estimated strictly from training residuals
    shrink = max(0.0, 1.0 - 1.0 / max(1e-12, t2))
    return shrink * beta_ols * cur_z, shrink


def causal_tail_expansion_kappa(
    matured_res_all: list[float],
    matured_res_stress: list[float],
    min_full_weight: int = 12,
) -> float:
    """
    Causal tail-expansion factor kappa >= 1.0 for WATCH/ALARM regimes ONLY,
    estimated strictly from matured training residuals <= t_D - 1.
    """
    if len(matured_res_all) < 18 or len(matured_res_stress) < 4:
        return 1.0
    w_all = clsd.causal_quantile(matured_res_all, 0.90) - clsd.causal_quantile(matured_res_all, 0.10)
    w_stress = clsd.causal_quantile(matured_res_stress, 0.90) - clsd.causal_quantile(matured_res_stress, 0.10)
    raw_ratio = max(1.0, w_stress / max(1e-9, w_all))
    wt = min(1.0, len(matured_res_stress) / float(min_full_weight))
    return 1.0 + wt * (raw_ratio - 1.0)


def run_horizon_diagnostic(
    palm_arr: list[float | None],
    rel_enso_vec: list[list[float]],
    n_grid: int,
    L: int,
    stress_by_idx: dict[int, bool],
) -> dict:
    start_idx = rb.ym_to_idx(1980, 1)
    oos_idx = rb.ym_to_idx(1985, 1)
    samples, step_cache, d_b = rb.build_base_samples(
        palm_arr, L, start_idx, oos_idx, n_grid, extra_lag_after_m=1, include_6m_momentum=True
    )
    raw_preds = rb.eval_with_enso(samples, step_cache, rel_enso_vec, d_b, 0)

    min_v11_idx = min(stress_by_idx.keys()) + 12
    common_rows = []
    for (t_D, yv, pb, pe_raw, abs_a, a0) in raw_preds:
        obs_idx = t_D - 1
        if obs_idx < min_v11_idx or obs_idx not in stress_by_idx:
            continue
        is_active = abs_a >= 0.5
        pe_A = pe_raw if is_active else pb
        v11_stress = bool(stress_by_idx[obs_idx])
        z_int = a0 if (is_active and v11_stress) else 0.0
        common_rows.append({
            "t_D": t_D,
            "ym": "%04d-%02d" % rb.idx_to_ym(t_D),
            "y": yv,
            "pb": pb,
            "pe_A": pe_A,
            "active": is_active,
            "v11_stress": v11_stress,
            "z_int": z_int,
        })

    n_common = len(common_rows)
    max_lag = max(1, L - 1)
    warmup = 24

    # Step 1: Compute causal C1 mean predictions across common_rows (strictly matured <= t_D - 1)
    c1_shrinks = []
    for k, cur in enumerate(common_rows):
        t_D = cur["t_D"]
        matured = [common_rows[j] for j in range(k) if common_rows[j]["t_D"] + L <= t_D - 1]
        shift, sh_w = empirical_bayes_interaction_step(matured, cur["z_int"])
        cur["pe_C1"] = cur["pe_A"] + shift
        c1_shrinks.append(sh_w)

    # Step 2: Build causal distributional bounds on exact common quantile sample (k >= warmup -> n=272 L6, 266 L9)
    dist_rows = []
    kappas_c2 = []
    kappas_c3 = []
    for k in range(warmup, n_common):
        cur = common_rows[k]
        t_D = cur["t_D"]
        matured = [common_rows[j] for j in range(k) if common_rows[j]["t_D"] + L <= t_D - 1]
        if len(matured) < 18:
            continue

        res_all_A = [r["y"] - r["pe_A"] for r in matured]
        res_stress_A = [r["y"] - r["pe_A"] for r in matured if r["v11_stress"]]

        res_all_B = [r["y"] - r["pb"] for r in matured]
        res_stress_B = [r["y"] - r["pb"] for r in matured if r["v11_stress"]]
        res_calm_B = [r["y"] - r["pb"] for r in matured if not r["v11_stress"]]

        res_all_C1 = [r["y"] - r["pe_C1"] for r in matured]
        res_stress_C1 = [r["y"] - r["pe_C1"] for r in matured if r["v11_stress"]]

        # Mode A / D1: Mode A physical mean + pooled unconditional residual quantiles
        d1_q10_off = clsd.causal_quantile(res_all_A, 0.10)
        d1_q90_off = clsd.causal_quantile(res_all_A, 0.90)
        d1_q10 = cur["pe_A"] + d1_q10_off
        d1_q90 = cur["pe_A"] + d1_q90_off

        # D2: Baseline mean (pb) + v1.1 conditioned residual quantiles (from run_clsd_01 logic)
        def bucket_bounds(pool: list[float], bucket: list[float]) -> tuple[float, float]:
            qp10, qp90 = clsd.causal_quantile(pool, 0.10), clsd.causal_quantile(pool, 0.90)
            if len(bucket) >= 12:
                return clsd.causal_quantile(bucket, 0.10), clsd.causal_quantile(bucket, 0.90)
            if len(bucket) >= 4:
                wt = len(bucket) / 12.0
                return (
                    wt * clsd.causal_quantile(bucket, 0.10) + (1.0 - wt) * qp10,
                    wt * clsd.causal_quantile(bucket, 0.90) + (1.0 - wt) * qp90,
                )
            return qp10, qp90

        d2_off10, d2_off90 = bucket_bounds(res_all_B, res_stress_B if cur["v11_stress"] else res_calm_B)
        d2_q10 = cur["pb"] + d2_off10
        d2_q90 = cur["pb"] + d2_off90

        # C1: C1 interaction mean + D1-style unconditional pooled tails of C1 residuals
        c1_q10 = cur["pe_C1"] + clsd.causal_quantile(res_all_C1, 0.10)
        c1_q90 = cur["pe_C1"] + clsd.causal_quantile(res_all_C1, 0.90)

        # C2: Mode A mean + Regime-Conditional Tail Overlay (QUIET exact D1; WATCH/ALARM causal kappa >= 1.0)
        kappa_c2 = causal_tail_expansion_kappa(res_all_A, res_stress_A) if cur["v11_stress"] else 1.0
        if cur["v11_stress"]:
            kappas_c2.append(kappa_c2)
        c2_q10 = cur["pe_A"] + kappa_c2 * d1_q10_off
        c2_q90 = cur["pe_A"] + kappa_c2 * d1_q90_off

        # C3: Combined C1 interaction mean + C2 causal regime-conditional tail overlay
        c1_off10 = clsd.causal_quantile(res_all_C1, 0.10)
        c1_off90 = clsd.causal_quantile(res_all_C1, 0.90)
        kappa_c3 = causal_tail_expansion_kappa(res_all_C1, res_stress_C1) if cur["v11_stress"] else 1.0
        if cur["v11_stress"]:
            kappas_c3.append(kappa_c3)
        c3_q10 = cur["pe_C1"] + kappa_c3 * c1_off10
        c3_q90 = cur["pe_C1"] + kappa_c3 * c1_off90

        dist_rows.append({
            "t_D": t_D,
            "ym": cur["ym"],
            "y": cur["y"],
            "pb": cur["pb"],
            "pe_A": cur["pe_A"],
            "pe_C1": cur["pe_C1"],
            "v11_stress": cur["v11_stress"],
            "active": cur["active"],
            "d1_q10": d1_q10,
            "d1_q90": d1_q90,
            "d2_q10": d2_q10,
            "d2_q90": d2_q90,
            "c1_q10": c1_q10,
            "c1_q90": c1_q90,
            "c2_q10": c2_q10,
            "c2_q90": c2_q90,
            "c3_q10": c3_q10,
            "c3_q90": c3_q90,
        })

    def evaluate_model(name: str, mean_key: str, q10_key: str, q90_key: str) -> dict:
        m = len(dist_rows)
        ys = [r["y"] for r in dist_rows]
        pbs = [r["pb"] for r in dist_rows]
        pms = [r[mean_key] for r in dist_rows]

        eb2 = [(b - y) ** 2 for b, y in zip(pbs, ys)]
        em2 = [(p - y) ** 2 for p, y in zip(pms, ys)]
        rmse_b = math.sqrt(sum(eb2) / m)
        rmse_m = math.sqrt(sum(em2) / m)
        oos_skill = 1.0 - sum(em2) / max(1e-18, sum(eb2))
        medae_skill = 1.0 - rb.median_val(em2) / max(1e-18, rb.median_val(eb2))
        medae_abs_err_ratio = math.sqrt(rb.median_val(em2))

        if mean_key == "pb":
            cw_t, dm_t = 0.0, 0.0
            cw_p, dm_p = 0.5, 0.5
        else:
            dm_t = rb.nw_tstat([b - e for b, e in zip(eb2, em2)], max_lag)
            cw_t = rb.nw_tstat([b - (e - (pm - pb) ** 2) for b, e, pb, pm in zip(eb2, em2, pbs, pms)], max_lag)
            cw_p, dm_p = clsd.hac_p_value(cw_t), clsd.hac_p_value(dm_t)

        # Quantile / Pinball metrics
        pb_vec = [
            0.5 * (clsd.pinball_loss(r["y"], r[q10_key], 0.10) + clsd.pinball_loss(r["y"], r[q90_key], 0.90))
            for r in dist_rows
        ]
        pb_d1 = [
            0.5 * (clsd.pinball_loss(r["y"], r["d1_q10"], 0.10) + clsd.pinball_loss(r["y"], r["d1_q90"], 0.90))
            for r in dist_rows
        ]
        pb_d2 = [
            0.5 * (clsd.pinball_loss(r["y"], r["d2_q10"], 0.10) + clsd.pinball_loss(r["y"], r["d2_q90"], 0.90))
            for r in dist_rows
        ]
        mean_pb = sum(pb_vec) / m
        pb_p10 = sum(clsd.pinball_loss(r["y"], r[q10_key], 0.10) for r in dist_rows) / m
        pb_p90 = sum(clsd.pinball_loss(r["y"], r[q90_key], 0.90) for r in dist_rows) / m
        cov_p10 = sum(1 for r in dist_rows if r["y"] <= r[q10_key]) / m
        cov_p90 = sum(1 for r in dist_rows if r["y"] >= r[q90_key]) / m
        cov_80 = sum(1 for r in dist_rows if r[q10_key] <= r["y"] <= r[q90_key]) / m
        mean_p10_pct = clsd.log_to_pct(sum(r[q10_key] for r in dist_rows) / m)
        mean_p90_pct = clsd.log_to_pct(sum(r[q90_key] for r in dist_rows) / m)

        stress_recs = [r for r in dist_rows if r["v11_stress"]]
        calm_recs = [r for r in dist_rows if not r["v11_stress"]]
        p10_stress_pct = clsd.log_to_pct(sum(r[q10_key] for r in stress_recs) / len(stress_recs))
        p10_calm_pct = clsd.log_to_pct(sum(r[q10_key] for r in calm_recs) / len(calm_recs))
        cov80_stress = sum(1 for r in stress_recs if r[q10_key] <= r["y"] <= r[q90_key]) / len(stress_recs)
        cov80_calm = sum(1 for r in calm_recs if r[q10_key] <= r["y"] <= r[q90_key]) / len(calm_recs)
        pb_stress = sum(
            0.5 * (clsd.pinball_loss(r["y"], r[q10_key], 0.10) + clsd.pinball_loss(r["y"], r[q90_key], 0.90))
            for r in stress_recs
        ) / len(stress_recs)

        pb_sk_d1 = 1.0 - mean_pb / max(1e-18, sum(pb_d1) / m)
        pb_sk_d2 = 1.0 - mean_pb / max(1e-18, sum(pb_d2) / m)
        pb_dm_vs_d1_t = 0.0 if q10_key == "d1_q10" else rb.nw_tstat([b - a for a, b in zip(pb_vec, pb_d1)], max_lag)
        pb_dm_vs_d2_t = 0.0 if q10_key == "d2_q10" else rb.nw_tstat([b - a for a, b in zip(pb_vec, pb_d2)], max_lag)

        # Also check full common_oos point metrics (n=296 L6 / 293 L9)
        eb2_full = [(r["pb"] - r["y"]) ** 2 for r in common_rows]
        em2_full = [(r[mean_key if mean_key != "pe_C1" else "pe_C1"] - r["y"]) ** 2 for r in common_rows]
        oos_full = 1.0 - sum(em2_full) / max(1e-18, sum(eb2_full))
        medae_full = 1.0 - rb.median_val(em2_full) / max(1e-18, rb.median_val(eb2_full))

        return {
            "model": name,
            "n_eval": m,
            "n_common_full": n_common,
            "oos_skill_eval_sample": round(oos_skill, 5),
            "oos_skill_full_common": round(oos_full, 5),
            "medae_skill": round(medae_skill, 5),
            "medae_skill_full_common": round(medae_full, 5),
            "medae_abs_err_log": round(medae_abs_err_ratio, 5),
            "rmse": round(rmse_m, 5),
            "rmse_baseline": round(rmse_b, 5),
            "cw_nw_hac_t": round(cw_t, 4),
            "cw_p_value": cw_p,
            "dm_nw_hac_t": round(dm_t, 4),
            "dm_p_value": dm_p,
            "mean_p10_pct": round(mean_p10_pct, 2),
            "mean_p90_pct": round(mean_p90_pct, 2),
            "p10_stress_pct": round(p10_stress_pct, 2),
            "p10_calm_pct": round(p10_calm_pct, 2),
            "delta_p10_stress_vs_calm_pp": round(p10_stress_pct - p10_calm_pct, 2),
            "pinball_loss": round(mean_pb, 5),
            "pinball_p10": round(pb_p10, 5),
            "pinball_p90": round(pb_p90, 5),
            "pinball_stress": round(pb_stress, 5),
            "pinball_skill_vs_D1": round(pb_sk_d1, 5),
            "pinball_dm_vs_D1_t": round(pb_dm_vs_d1_t, 4),
            "pinball_dm_vs_D1_p": 0.5 if q10_key == "d1_q10" else clsd.hac_p_value(pb_dm_vs_d1_t),
            "pinball_skill_vs_D2": round(pb_sk_d2, 5),
            "pinball_dm_vs_D2_t": round(pb_dm_vs_d2_t, 4),
            "pinball_dm_vs_D2_p": 0.5 if q10_key == "d2_q10" else clsd.hac_p_value(pb_dm_vs_d2_t),
            "tail_coverage_p10": round(cov_p10, 4),
            "tail_coverage_p90": round(cov_p90, 4),
            "interval_coverage_80": round(cov_80, 4),
            "interval_coverage_80_stress": round(cov80_stress, 4),
            "interval_coverage_80_calm": round(cov80_calm, 4),
        }

    models = {
        "Mode_A": evaluate_model("Mode A (Point + D1 Unconditional Quantiles)", "pe_A", "d1_q10", "d1_q90"),
        "D1": evaluate_model("D1 (Remove v1.1 Tail Conditioning)", "pe_A", "d1_q10", "d1_q90"),
        "D2": evaluate_model("D2 (Remove Physical Mean Shift; Baseline + v1.1 Tails)", "pb", "d2_q10", "d2_q90"),
        "C1": evaluate_model("C1 (Causal ENSO x v1.1 Interaction + D1 Tails)", "pe_C1", "c1_q10", "c1_q90"),
        "C2": evaluate_model("C2 (Mode A Mean + Regime-Conditional Tail Overlay)", "pe_A", "c2_q10", "c2_q90"),
        "C3": evaluate_model("C3 (Combined C1 Interaction + C2 Tail Overlay)", "pe_C1", "c3_q10", "c3_q90"),
    }

    # Check point-MSE improvement of C1 over Mode A on identical eval sample
    eb_a = [(r["pe_A"] - r["y"]) ** 2 for r in dist_rows]
    eb_c1 = [(r["pe_C1"] - r["y"]) ** 2 for r in dist_rows]
    c1_dm_vs_a_t = rb.nw_tstat([a - c for a, c in zip(eb_a, eb_c1)], max_lag)
    c1_cw_vs_a_t = rb.nw_tstat([a - (c - (r["pe_C1"] - r["pe_A"]) ** 2) for a, c, r in zip(eb_a, eb_c1, dist_rows)], max_lag)

    return {
        "pair": "ENSO_Rel34_Gated_0.5C -> Palm_oil",
        "lag_months": L,
        "common_span": f"{common_rows[0]['ym']}..{common_rows[-1]['ym']}",
        "eval_span": f"{dist_rows[0]['ym']}..{dist_rows[-1]['ym']}",
        "n_common_full": n_common,
        "n_eval": len(dist_rows),
        "stress_eval_months": sum(1 for r in dist_rows if r["v11_stress"]),
        "calm_eval_months": sum(1 for r in dist_rows if not r["v11_stress"]),
        "c1_avg_shrinkage_when_active_stress": round(
            sum(s for s, r in zip(c1_shrinks, common_rows) if r["active"] and r["v11_stress"])
            / max(1, sum(1 for r in common_rows if r["active"] and r["v11_stress"])),
            4,
        ),
        "c2_avg_kappa_in_stress": round(sum(kappas_c2) / max(1, len(kappas_c2)), 4),
        "c3_avg_kappa_in_stress": round(sum(kappas_c3) / max(1, len(kappas_c3)), 4),
        "c1_incremental_vs_mode_A": {
            "delta_oos_skill": round(models["C1"]["oos_skill_eval_sample"] - models["Mode_A"]["oos_skill_eval_sample"], 5),
            "cw_vs_A_t": round(c1_cw_vs_a_t, 4),
            "cw_vs_A_p": clsd.hac_p_value(c1_cw_vs_a_t),
            "dm_vs_A_t": round(c1_dm_vs_a_t, 4),
            "dm_vs_A_p": clsd.hac_p_value(c1_dm_vs_a_t),
        },
        "models": models,
    }


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    series, n_grid = clsd.load_wb_series()
    oni_map = rb.load_oni_roni(RAW_ARCHIVES, "oni.ascii.txt")
    roni_map = rb.load_oni_roni(RAW_ARCHIVES, "RONI.ascii.txt")
    rel_enso_vec, _, _ = rb.load_causal_relative_nino34(RAW_ARCHIVES, n_grid, oni_map, roni_map)
    _, stress_by_idx, _ = clsd.compute_v11_weekly_history()

    res_l6 = run_horizon_diagnostic(series["Palm_oil"], rel_enso_vec, n_grid, 6, stress_by_idx)
    res_l9 = run_horizon_diagnostic(series["Palm_oil"], rel_enso_vec, n_grid, 9, stress_by_idx)

    # Strict promotion logic: must strictly improve over Mode A / D1 out-of-sample with p < 0.05
    def recommend_component(comp_key: str) -> dict:
        m6, m9 = res_l6["models"][comp_key], res_l9["models"][comp_key]
        if comp_key == "C1":
            d6 = res_l6["c1_incremental_vs_mode_A"]
            d9 = res_l9["c1_incremental_vs_mode_A"]
            beats_both = d6["delta_oos_skill"] > 0 and d9["delta_oos_skill"] > 0
            sig_both = d6["dm_vs_A_p"] < 0.05 and d9["dm_vs_A_p"] < 0.05
            sig_either = d6["cw_vs_A_p"] < 0.05 or d9["cw_vs_A_p"] < 0.05
            rec = "PROMOTE" if (beats_both and sig_both) else ("WATCHLIST" if ((d6["delta_oos_skill"] > 0 or d9["delta_oos_skill"] > 0) and sig_either) else "REJECT")
            return {
                "component": "A / C1: ENSO x v1.1 Stress Interaction",
                "recommendation": rec,
                "l6_delta_oos": d6["delta_oos_skill"],
                "l6_cw_vs_A_p": d6["cw_vs_A_p"],
                "l6_dm_vs_A_p": d6["dm_vs_A_p"],
                "l9_delta_oos": d9["delta_oos_skill"],
                "l9_cw_vs_A_p": d9["cw_vs_A_p"],
                "l9_dm_vs_A_p": d9["dm_vs_A_p"],
            }
        beats_d1_both = m6["pinball_skill_vs_D1"] > 0 and m9["pinball_skill_vs_D1"] > 0
        sig_d1_both = m6["pinball_dm_vs_D1_p"] < 0.05 and m9["pinball_dm_vs_D1_p"] < 0.05
        beats_d1_either = m6["pinball_skill_vs_D1"] > 0 or m9["pinball_skill_vs_D1"] > 0
        cov_ok = (m6["interval_coverage_80_stress"] > res_l6["models"]["D1"]["interval_coverage_80_stress"]) or (
            m9["interval_coverage_80_stress"] > res_l9["models"]["D1"]["interval_coverage_80_stress"]
        )
        if comp_key == "C3":
            c2_6, c2_9 = res_l6["models"]["C2"], res_l9["models"]["C2"]
            beats_c2 = (m6["pinball_loss"] < c2_6["pinball_loss"]) or (m9["pinball_loss"] < c2_9["pinball_loss"])
            if beats_d1_both and sig_d1_both and beats_c2:
                rec = "PROMOTE"
            elif beats_d1_both and beats_c2:
                rec = "WATCHLIST"
            else:
                rec = "REJECT"
        else:
            if beats_d1_both and sig_d1_both:
                rec = "PROMOTE"
            elif beats_d1_both or (cov_ok and (m6["pinball_skill_vs_D2"] > 0 and m9["pinball_skill_vs_D2"] > 0)):
                rec = "WATCHLIST"
            else:
                rec = "REJECT"
        return {
            "component": "B / C2: Regime-Conditional Tail Overlay" if comp_key == "C2" else "C / C3: Combined C1 + C2",
            "recommendation": rec,
            "l6_pinball_vs_D1": m6["pinball_skill_vs_D1"],
            "l6_pinball_dm_vs_D1_p": m6["pinball_dm_vs_D1_p"],
            "l6_stress_cov80": m6["interval_coverage_80_stress"],
            "l9_pinball_vs_D1": m9["pinball_skill_vs_D1"],
            "l9_pinball_dm_vs_D1_p": m9["pinball_dm_vs_D1_p"],
            "l9_stress_cov80": m9["interval_coverage_80_stress"],
        }

    recs = {
        "C1": recommend_component("C1"),
        "C2": recommend_component("C2"),
        "C3": recommend_component("C3"),
    }

    report = {
        "schema_version": "cdc-chaos-exp1-clsd01-repair-v1",
        "generated_at": ip.utc_now_iso(),
        "target": "ENSO_Rel34_Gated_0.5C -> Palm_oil",
        "preserved_governance": {"Urea -> Wheat_US_HRW L=6": "Watchlist", "Urea -> Wheat_US_HRW L=9": "Approved"},
        "horizons": {"L6": res_l6, "L9": res_l9},
        "recommendations": recs,
    }

    (OUT_DIR / "exp1_clsd01_mode_c_repair.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    lines = [
        "# Experiment 1 — CLSD-01 Mode C Repair Diagnostic (Palm_oil L=6 & L=9)",
        f"Generated: {report['generated_at']} (`is_imputed=false`, strictly causal `<= t_D - 1`)\n",
    ]
    for hk in ("L6", "L9"):
        h = report["horizons"][hk]
        lines.append(f"## {hk} ({h['eval_span']}, n_eval={h['n_eval']}, common_full={h['n_common_full']}, stress_months={h['stress_eval_months']})")
        lines.append(f"- C1 active-stress avg shrinkage: `{h['c1_avg_shrinkage_when_active_stress']}` | C2 stress avg kappa: `{h['c2_avg_kappa_in_stress']}` | C3 stress avg kappa: `{h['c3_avg_kappa_in_stress']}`")
        lines.append(f"- C1 incremental vs Mode A: `ΔOOS={h['c1_incremental_vs_mode_A']['delta_oos_skill']:+.5f}`, `CW p={h['c1_incremental_vs_mode_A']['cw_vs_A_p']:.4f}`, `DM p={h['c1_incremental_vs_mode_A']['dm_vs_A_p']:.4f}`\n")
        lines.append("| Model | OOS Skill | MedAE | RMSE | P10 (%) | Pinball Loss (vs D1 / D2) | DM Pinball vs D1 (p) | Tail Cov P10 / P90 / 80% (Stress 80%) | Point CW p / DM p |")
        lines.append("|---|---:|---:|---:|---:|---|---:|---|---|")
        for mk in ("Mode_A", "D1", "D2", "C1", "C2", "C3"):
            m = h["models"][mk]
            lines.append(
                f"| {mk} | {m['oos_skill_eval_sample']:+.5f} | {m['medae_skill']:+.5f} | {m['rmse']:.5f} | "
                f"{m['mean_p10_pct']:.2f}% | {m['pinball_loss']:.5f} ({m['pinball_skill_vs_D1']:+.4f} / {m['pinball_skill_vs_D2']:+.4f}) | "
                f"{m['pinball_dm_vs_D1_t']:+.3f} ({m['pinball_dm_vs_D1_p']:.4f}) | "
                f"{m['tail_coverage_p10']:.3f} / {m['tail_coverage_p90']:.3f} / {m['interval_coverage_80']:.3f} ({m['interval_coverage_80_stress']:.3f}) | "
                f"{m['cw_p_value']:.4f} / {m['dm_p_value']:.4f} |"
            )
        lines.append("")

    lines.append("## Component Recommendations")
    for k, rec in recs.items():
        lines.append(f"- **{rec['component']}**: `{rec['recommendation']}` -> {json.dumps(rec)}")

    (OUT_DIR / "EXP1_CLSD01_MODE_C_REPAIR.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(json.dumps({"recommendations": recs, "L6_models": res_l6["models"], "L9_models": res_l9["models"]}, indent=2))


if __name__ == "__main__":
    main()
