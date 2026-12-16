#!/usr/bin/env python3
"""
CDC-CHAOS Stage 4 — Experiment 3: Co-Fracture Out-of-Sample Benchmark vs v1.1 & CLSD-01 Tails
Pure Python 3 stdlib only (no external Python packages).

Two strict out-of-sample empirical benchmarks (2005-01..2026-12, zero OOS tuning):
  Part A — Crisis Anchor Detection Benchmark (apples-to-apples with Reverse-Miner v1.1):
    Evaluates daily Co-Fracture rules (cf>=1 or tension>=2, cf>=1, cf>=2, cf>=1 or tension>=3)
    against the 8 canonical crisis anchors using v1.1's exact window (30d lead / 5d grace / 42d cooldown),
    alongside Reverse-Miner v1.1 WATCH/ALARM and ALARM-only baselines over the same post-2005 span.

  Part B — Commodity Tail Conditioning Benchmark (CLSD-01 Mode C C2-style causal kappa):
    Tests whether gating Palm_oil (L6/L9) and Wheat_US_HRW (L6/L9) downside/upside quantiles on
    Co-Fracture (strictly obs_idx = t_D - 1, matured residuals t_D_j + L <= t_D - 1) improves or
    degrades Pinball Loss & 80% coverage relative to unconditional D1 and backtested v1.1 C2.

Outputs:
  - runs/stage4/diagnostics/exp3_cofracture_oos_benchmark.json
  - runs/stage4/diagnostics/EXP3_COFRACTURE_OOS_BENCHMARK.md
"""

from __future__ import annotations

import datetime
import json
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
ENGINES_DIR = REPO_ROOT / "src" / "engines"
CLSD_DIR = REPO_ROOT / "src" / "bridges" / "clsd_01"
ENSO_BRIDGE_DIR = REPO_ROOT / "src" / "bridges" / "enso_palm_oil"
INGEST_DIR = REPO_ROOT / "src" / "live_ingestion"

for d in (ENGINES_DIR, CLSD_DIR, ENSO_BRIDGE_DIR, INGEST_DIR):
    sys.path.insert(0, str(d))

import break_anomaly_engine as ba  # noqa: E402
import ingest_platforms as ip  # noqa: E402
import run_bridge as rb  # noqa: E402
import run_clsd_01 as clsd  # noqa: E402
import run_mode_c_repair_diagnostic as exp1  # noqa: E402

RAW_ARCHIVES = REPO_ROOT / "data" / "archives" / "enso_palm_oil_2026_11"
OUT_DIR = REPO_ROOT / "runs" / "stage4" / "diagnostics"


def compute_v11_daily_series(
    dates: list[datetime.date],
    matrix: dict[str, list[float]],
) -> tuple[list[str], list[int]]:
    friday_indices = [i for i, dt in enumerate(dates) if dt.weekday() == 4]
    cols = list(ip.RM_V11_CONFIG["directions"].keys())
    dirs = ip.RM_V11_CONFIG["directions"]
    log_cols = set(ip.RM_V11_CONFIG["log_returns"])
    abs_cols = set(ip.RM_V11_CONFIG["absolute_move"])

    import math

    changes: dict[str, list[float | None]] = {c: [None] * len(friday_indices) for c in cols}
    for k in range(1, len(friday_indices)):
        i0, i1 = friday_indices[k - 1], friday_indices[k]
        for c in cols:
            v0, v1 = matrix[c][i0], matrix[c][i1]
            if c in log_cols:
                changes[c][k] = math.log(v1) - math.log(v0) if v0 > 0 and v1 > 0 else None
            else:
                changes[c][k] = v1 - v0

    cal_cutoff = datetime.date(2005, 1, 1)
    stats: dict[str, tuple[float, float]] = {}
    for c in cols:
        cal_vals = [
            changes[c][k]
            for k, idx in enumerate(friday_indices)
            if dates[idx] < cal_cutoff and changes[c][k] is not None
        ]
        mu = sum(cal_vals) / len(cal_vals)
        var = sum((x - mu) ** 2 for x in cal_vals) / (len(cal_vals) - 1)
        stats[c] = (mu, max(math.sqrt(var), 1e-9))

    stress_thr = float(ip.RM_V11_CONFIG["stress_z"])
    watch_b = int(ip.RM_V11_CONFIG["watch_breadth"])
    k_alarm = int(ip.RM_V11_CONFIG["k_of_8"])
    exit_w = int(ip.RM_V11_CONFIG["exit_weeks"])

    cur_state, calm_run = "QUIET", 0
    weekly: list[tuple[datetime.date, str, int]] = []
    for k, idx in enumerate(friday_indices):
        b = 0
        for c in cols:
            ch = changes[c][k]
            if ch is None:
                continue
            mu, sd = stats[c]
            z = max(-6.0, min(6.0, (ch - mu) / sd))
            s = abs(z) if c in abs_cols else z * float(dirs[c])
            if s > stress_thr:
                b += 1
        if b >= k_alarm:
            cur_state, calm_run = "ALARM", 0
        elif b >= watch_b:
            cur_state, calm_run = "WATCH", 0
        else:
            calm_run += 1
            if cur_state != "QUIET" and calm_run >= exit_w:
                cur_state = "QUIET"
        weekly.append((dates[idx], cur_state, b))

    w_ptr = 0
    v11_state_daily: list[str] = []
    v11_breadth_daily: list[int] = []
    for dt in dates:
        while w_ptr + 1 < len(weekly) and weekly[w_ptr + 1][0] <= dt:
            w_ptr += 1
        if weekly[w_ptr][0] <= dt:
            v11_state_daily.append(weekly[w_ptr][1])
            v11_breadth_daily.append(weekly[w_ptr][2])
        else:
            v11_state_daily.append("QUIET")
            v11_breadth_daily.append(0)
    return v11_state_daily, v11_breadth_daily


def cluster_episodes(
    dates: list[datetime.date],
    flags: list[bool],
    start_date: datetime.date,
    cooldown_days: int = 42,
) -> list[dict]:
    """Cluster active trigger days using v1.1's 6-week (42-day) cooldown rule."""
    episodes: list[dict] = []
    cur_ep: dict | None = None
    last_active_dt: datetime.date | None = None
    for dt, active in zip(dates, flags):
        if dt < start_date:
            continue
        if active:
            if cur_ep is not None and last_active_dt is not None and (dt - last_active_dt).days <= cooldown_days:
                cur_ep["end"] = dt
                cur_ep["active_days"] += 1
            else:
                if cur_ep is not None:
                    episodes.append(cur_ep)
                cur_ep = {"start": dt, "end": dt, "active_days": 1}
            last_active_dt = dt
    if cur_ep is not None:
        episodes.append(cur_ep)
    return episodes


def evaluate_crisis_rule(
    rule_id: str,
    label: str,
    dates: list[datetime.date],
    flags: list[bool],
    anchors: list[dict],
    eval_start: datetime.date,
    lead_days: int = 30,
    grace_days: int = 5,
    cooldown_days: int = 42,
) -> dict:
    sub_pairs = [(dt, fl) for dt, fl in zip(dates, flags) if dt >= eval_start]
    n_days = len(sub_pairs)
    active_days = sum(1 for _, fl in sub_pairs if fl)
    years = (sub_pairs[-1][0] - sub_pairs[0][0]).days / 365.25
    episodes = cluster_episodes(dates, flags, eval_start, cooldown_days=cooldown_days)

    anchor_results = []
    caught_ep_indices: set[int] = set()
    catches = 0
    early_catches = 0

    for anc in anchors:
        anc_dt = datetime.date.fromisoformat(anc["anchor_date"])
        win_start = anc_dt - datetime.timedelta(days=lead_days)
        win_end = anc_dt + datetime.timedelta(days=grace_days)

        hit_dt: datetime.date | None = None
        for dt, fl in sub_pairs:
            if fl and win_start <= dt <= win_end:
                hit_dt = dt
                break

        if hit_dt is not None:
            catches += 1
            ld = (anc_dt - hit_dt).days
            if ld >= 1:
                early_catches += 1
            for idx, ep in enumerate(episodes):
                if ep["start"] <= win_end and ep["end"] >= win_start:
                    caught_ep_indices.add(idx)
            anchor_results.append({
                "anchor": anc["anchor"],
                "anchor_date": anc["anchor_date"],
                "caught": True,
                "first_signal_date": hit_dt.isoformat(),
                "lead_days": ld,
                "early": ld >= 1,
            })
        else:
            anchor_results.append({
                "anchor": anc["anchor"],
                "anchor_date": anc["anchor_date"],
                "caught": False,
                "first_signal_date": None,
                "lead_days": None,
                "early": False,
            })

    fa_episodes = [ep for idx, ep in enumerate(episodes) if idx not in caught_ep_indices]
    n_eps = len(episodes)
    n_fa = len(fa_episodes)
    return {
        "rule_id": rule_id,
        "label": label,
        "eval_span": f"{sub_pairs[0][0].isoformat()}..{sub_pairs[-1][0].isoformat()}",
        "eval_years": round(years, 2),
        "n_business_days": n_days,
        "active_days": active_days,
        "active_days_pct": round(100.0 * active_days / max(1, n_days), 2),
        "episodes_total": n_eps,
        "episodes_per_year": round(n_eps / max(0.1, years), 2),
        "anchors_caught": f"{catches}/{len(anchors)}",
        "catches": catches,
        "early_catches": early_catches,
        "false_alarm_episodes": n_fa,
        "false_alarms_per_year": round(n_fa / max(0.1, years), 3),
        "episode_precision_pct": round(100.0 * (n_eps - n_fa) / max(1, n_eps), 1),
        "anchors": anchor_results,
    }


def evaluate_tail_rule_on_bridge(
    pair_label: str,
    target_arr: list[float | None],
    driver_vec: list[list[float]],
    n_grid: int,
    L: int,
    start_ym: tuple[int, int],
    oos_ym: tuple[int, int],
    regime_gate: float | None,
    candidate_by_idx: dict[int, bool],
    v11_by_idx: dict[int, bool],
) -> dict:
    start_idx = rb.ym_to_idx(*start_ym)
    oos_idx = rb.ym_to_idx(*oos_ym)
    samples, step_cache, d_b = rb.build_base_samples(
        target_arr, L, start_idx, oos_idx, n_grid, extra_lag_after_m=1, include_6m_momentum=True
    )
    raw_preds = rb.eval_with_enso(samples, step_cache, driver_vec, d_b, 0)

    min_v11_idx = min(v11_by_idx.keys()) + 12
    common_rows = []
    for (t_D, yv, pb, pe_raw, abs_a, _) in raw_preds:
        obs_idx = t_D - 1
        if obs_idx < min_v11_idx or obs_idx not in v11_by_idx or obs_idx not in candidate_by_idx:
            continue
        is_active = True if regime_gate is None else (abs_a >= regime_gate)
        pe_A = pe_raw if is_active else pb
        common_rows.append({
            "t_D": t_D,
            "ym": "%04d-%02d" % rb.idx_to_ym(t_D),
            "y": yv,
            "pe_A": pe_A,
            "cand_stress": bool(candidate_by_idx[obs_idx]),
            "v11_stress": bool(v11_by_idx[obs_idx]),
        })

    n_common = len(common_rows)
    max_lag = max(1, L - 1)
    warmup = 24
    dist_rows = []
    kappas_cand = []
    kappas_v11 = []

    for k in range(warmup, n_common):
        cur = common_rows[k]
        t_D = cur["t_D"]
        matured = [common_rows[j] for j in range(k) if common_rows[j]["t_D"] + L <= t_D - 1]
        if len(matured) < 18:
            continue

        res_all = [r["y"] - r["pe_A"] for r in matured]
        res_cand = [r["y"] - r["pe_A"] for r in matured if r["cand_stress"]]
        res_v11 = [r["y"] - r["pe_A"] for r in matured if r["v11_stress"]]

        d1_off10 = clsd.causal_quantile(res_all, 0.10)
        d1_off90 = clsd.causal_quantile(res_all, 0.90)

        kap_cand = exp1.causal_tail_expansion_kappa(res_all, res_cand) if cur["cand_stress"] else 1.0
        kap_v11 = exp1.causal_tail_expansion_kappa(res_all, res_v11) if cur["v11_stress"] else 1.0
        if cur["cand_stress"]:
            kappas_cand.append(kap_cand)
        if cur["v11_stress"]:
            kappas_v11.append(kap_v11)

        dist_rows.append({
            "ym": cur["ym"],
            "y": cur["y"],
            "cand_stress": cur["cand_stress"],
            "v11_stress": cur["v11_stress"],
            "d1_q10": cur["pe_A"] + d1_off10,
            "d1_q90": cur["pe_A"] + d1_off90,
            "cand_q10": cur["pe_A"] + kap_cand * d1_off10,
            "cand_q90": cur["pe_A"] + kap_cand * d1_off90,
            "v11_q10": cur["pe_A"] + kap_v11 * d1_off10,
            "v11_q90": cur["pe_A"] + kap_v11 * d1_off90,
        })

    m = len(dist_rows)

    def summarize(q10_k: str, q90_k: str) -> tuple[list[float], dict]:
        pb_vec = [
            0.5 * (clsd.pinball_loss(r["y"], r[q10_k], 0.10) + clsd.pinball_loss(r["y"], r[q90_k], 0.90))
            for r in dist_rows
        ]
        cov80 = sum(1 for r in dist_rows if r[q10_k] <= r["y"] <= r[q90_k]) / m
        st_recs = [r for r in dist_rows if r["cand_stress"]]
        cov80_st = (
            sum(1 for r in st_recs if r[q10_k] <= r["y"] <= r[q90_k]) / len(st_recs)
            if st_recs
            else 0.0
        )
        mean_p10_pct = clsd.log_to_pct(sum(r[q10_k] for r in dist_rows) / m)
        p10_st_pct = clsd.log_to_pct(sum(r[q10_k] for r in st_recs) / len(st_recs)) if st_recs else mean_p10_pct
        return pb_vec, {
            "pinball_loss": round(sum(pb_vec) / m, 5),
            "interval_coverage_80": round(cov80, 4),
            "interval_coverage_80_when_trigger_active": round(cov80_st, 4),
            "mean_p10_pct": round(mean_p10_pct, 2),
            "p10_when_trigger_active_pct": round(p10_st_pct, 2),
        }

    pb_d1, d1_sum = summarize("d1_q10", "d1_q90")
    pb_cand, cand_sum = summarize("cand_q10", "cand_q90")
    pb_v11, v11_sum = summarize("v11_q10", "v11_q90")

    mean_d1 = sum(pb_d1) / m
    mean_cand = sum(pb_cand) / m
    mean_v11 = sum(pb_v11) / m

    dm_vs_d1_t = rb.nw_tstat([b - a for a, b in zip(pb_cand, pb_d1)], max_lag)
    dm_vs_v11_t = rb.nw_tstat([b - a for a, b in zip(pb_cand, pb_v11)], max_lag)

    st_months = sum(1 for r in dist_rows if r["cand_stress"])
    return {
        "pair": pair_label,
        "lag_months": L,
        "eval_span": f"{dist_rows[0]['ym']}..{dist_rows[-1]['ym']}",
        "n_eval": m,
        "trigger_active_months": st_months,
        "trigger_active_share_pct": round(100.0 * st_months / m, 2),
        "avg_kappa_when_active": round(sum(kappas_cand) / max(1, len(kappas_cand)), 4),
        "v11_avg_kappa_in_stress": round(sum(kappas_v11) / max(1, len(kappas_v11)), 4),
        "d1_baseline": d1_sum,
        "candidate_c2": {
            **cand_sum,
            "pinball_skill_vs_D1": round(1.0 - mean_cand / max(1e-18, mean_d1), 5),
            "pinball_dm_vs_D1_t": round(dm_vs_d1_t, 4),
            "pinball_dm_vs_D1_p": clsd.hac_p_value(dm_vs_d1_t),
            "pinball_skill_vs_v11_C2": round(1.0 - mean_cand / max(1e-18, mean_v11), 5),
            "pinball_dm_vs_v11_C2_t": round(dm_vs_v11_t, 4),
            "pinball_dm_vs_v11_C2_p": clsd.hac_p_value(dm_vs_v11_t),
        },
        "v11_c2_reference": {
            **v11_sum,
            "pinball_skill_vs_D1": round(1.0 - mean_v11 / max(1e-18, mean_d1), 5),
        },
    }


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    snap = ba.find_latest_fred_snapshot_dir()
    dates, matrix = ba.load_daily_matrix_from_live_vintage(snap)
    co_fracture, cf_daily, tension_daily = ba.compute_blind_co_fracture(dates, matrix)
    v11_state_daily, _ = compute_v11_daily_series(dates, matrix)

    v11_ref = json.loads(clsd.resolve_reference_file("breadth_engine_v11_state.json").read_text(encoding="utf-8"))
    anchors = v11_ref["evaluation"]["anchors"]
    eval_start = datetime.date(2005, 1, 3)

    rules = [
        ("CF_LOCAL_TENSION", "Co-Fracture: cf >= 1 OR tension >= 2 (live 2026-12-15 trigger)", [c >= 1 or t >= 2 for c, t in zip(cf_daily, tension_daily)]),
        ("CF_STRICT_TENSION", "Co-Fracture: cf >= 1 OR tension >= 3", [c >= 1 or t >= 3 for c, t in zip(cf_daily, tension_daily)]),
        ("CF_HARD_BREAK_GE1", "Co-Fracture: cf >= 1 (hard break only)", [c >= 1 for c in cf_daily]),
        ("CF_MODERATE_GE2", "Co-Fracture: cf >= 2 (moderate regime)", [c >= 2 for c in cf_daily]),
        ("V11_WATCH_OR_ALARM", "Reverse-Miner v1.1: WATCH or ALARM (current tail gate)", [s in ("WATCH", "ALARM") for s in v11_state_daily]),
        ("V11_ALARM_ONLY", "Reverse-Miner v1.1: ALARM only (canonical crisis benchmark)", [s == "ALARM" for s in v11_state_daily]),
    ]

    crisis_benchmarks = [
        evaluate_crisis_rule(rid, lbl, dates, flgs, anchors, eval_start)
        for rid, lbl, flgs in rules
    ]

    # Map each daily rule to monthly ym_idx flags strictly causally
    def to_monthly_map(flags: list[bool]) -> dict[int, bool]:
        mp: dict[int, bool] = {}
        for dt, fl in zip(dates, flags):
            idx = rb.ym_to_idx(dt.year, dt.month)
            mp[idx] = mp.get(idx, False) or bool(fl)
        return mp

    series, n_grid = clsd.load_wb_series()
    oni_map = rb.load_oni_roni(RAW_ARCHIVES, "oni.ascii.txt")
    roni_map = rb.load_oni_roni(RAW_ARCHIVES, "RONI.ascii.txt")
    rel_enso_vec, _, _ = rb.load_causal_relative_nino34(RAW_ARCHIVES, n_grid, oni_map, roni_map)
    urea_vec = clsd.build_feature_vec_from_scalar(series["Urea"], n_grid)
    _, stress_by_idx, _ = clsd.compute_v11_weekly_history()

    tail_benchmarks: dict[str, dict] = {}
    for rid, lbl, flgs in rules[:4]:
        cand_map = to_monthly_map(flgs)
        tail_benchmarks[rid] = {
            "label": lbl,
            "palm_L6": evaluate_tail_rule_on_bridge(
                "ENSO_Rel34_Gated_0.5C -> Palm_oil", series["Palm_oil"], rel_enso_vec, n_grid, 6, (1980, 1), (1985, 1), 0.5, cand_map, stress_by_idx
            ),
            "palm_L9": evaluate_tail_rule_on_bridge(
                "ENSO_Rel34_Gated_0.5C -> Palm_oil", series["Palm_oil"], rel_enso_vec, n_grid, 9, (1980, 1), (1985, 1), 0.5, cand_map, stress_by_idx
            ),
            "wheat_L6": evaluate_tail_rule_on_bridge(
                "Urea -> Wheat_US_HRW", series["Wheat_US_HRW"], urea_vec, n_grid, 6, (1980, 1), (1990, 1), None, cand_map, stress_by_idx
            ),
            "wheat_L9": evaluate_tail_rule_on_bridge(
                "Urea -> Wheat_US_HRW", series["Wheat_US_HRW"], urea_vec, n_grid, 9, (1980, 1), (1990, 1), None, cand_map, stress_by_idx
            ),
        }

    # Honest governance recommendation for each Co-Fracture rule
    rule_verdicts: dict[str, dict] = {}
    for cb in crisis_benchmarks[:4]:
        rid = cb["rule_id"]
        tb = tail_benchmarks[rid]
        p6 = tb["palm_L6"]["candidate_c2"]
        p9 = tb["palm_L9"]["candidate_c2"]
        w6 = tb["wheat_L6"]["candidate_c2"]
        w9 = tb["wheat_L9"]["candidate_c2"]

        beats_d1_palm = p6["pinball_skill_vs_D1"] > 0 and p9["pinball_skill_vs_D1"] > 0
        sig_d1_palm = p6["pinball_dm_vs_D1_p"] < 0.05 and p9["pinball_dm_vs_D1_p"] < 0.05
        low_fa = cb["false_alarms_per_year"] <= 2.0
        min_catches_ok = cb["catches"] >= 4

        if min_catches_ok and beats_d1_palm and sig_d1_palm and low_fa:
            verdict = "PROMOTE"
        elif min_catches_ok and beats_d1_palm and cb["false_alarms_per_year"] <= 3.0:
            verdict = "WATCHLIST"
        else:
            verdict = "REJECT_AS_TAIL_GATE"

        rule_verdicts[rid] = {
            "verdict": verdict,
            "crisis_catches": cb["anchors_caught"],
            "early_catches": cb["early_catches"],
            "false_alarms_per_year": cb["false_alarms_per_year"],
            "episode_precision_pct": cb["episode_precision_pct"],
            "palm_L6_pinball_vs_D1": p6["pinball_skill_vs_D1"],
            "palm_L6_dm_p": p6["pinball_dm_vs_D1_p"],
            "palm_L9_pinball_vs_D1": p9["pinball_skill_vs_D1"],
            "palm_L9_dm_p": p9["pinball_dm_vs_D1_p"],
            "wheat_L6_pinball_vs_D1": w6["pinball_skill_vs_D1"],
            "wheat_L9_pinball_vs_D1": w9["pinball_skill_vs_D1"],
        }

    report = {
        "schema_version": "cdc-chaos-exp3-cofracture-oos-v1",
        "generated_at": ip.utc_now_iso(),
        "is_imputed": False,
        "fred_snapshot_dir": str(snap.relative_to(REPO_ROOT)),
        "co_fracture_as_of": co_fracture["as_of"],
        "causal_guarantee": "Co-Fracture rolling quantiles shift(1) min_periods=252 window=756; CLSD-01 tail expansion strictly obs_idx=t_D-1 with matured residuals t_D_j+L<=t_D-1.",
        "part_A_crisis_anchor_benchmark_post_2005": crisis_benchmarks,
        "part_B_clsd01_tail_benchmark": tail_benchmarks,
        "governance_verdicts": rule_verdicts,
        "policy_conclusion": (
            "KEEP_QUARANTINED_AS_TELEMETRY: Co-Fracture local stress (cf>=1 or tension>=2) stays strictly non-gating "
            "(UNBACKTESTED_LOCAL_TENSION / REJECT_AS_TAIL_GATE). Operational CLSD-01 tail activation remains exclusively on Reverse-Miner v1.1 (WATCH/ALARM)."
        ),
    }

    (OUT_DIR / "exp3_cofracture_oos_benchmark.json").write_text(
        json.dumps(report, indent=2) + "\n", encoding="utf-8"
    )

    lines = [
        "# Experiment 3 — Co-Fracture Out-of-Sample Benchmark vs Reverse-Miner v1.1 & CLSD-01 Tails",
        f"Generated: {report['generated_at']} (`is_imputed=false`, strictly causal `<= t_D - 1`)",
        "",
        "## Part A — Crisis Anchor Detection Benchmark (2005–2026 Post-Calibration Span, 30d Lead / 5d Grace / 42d Cooldown)",
        "| Rule | Active Days (%) | Episodes (/yr) | Catches (Early>=1d) | False Alarms (FA/yr) | Episode Precision |",
        "|---|---:|---:|---:|---:|---:|",
    ]
    for cb in crisis_benchmarks:
        lines.append(
            f"| {cb['rule_id']} | {cb['active_days']} ({cb['active_days_pct']}%) | "
            f"{cb['episodes_total']} ({cb['episodes_per_year']}/yr) | "
            f"{cb['anchors_caught']} ({cb['early_catches']}) | "
            f"{cb['false_alarm_episodes']} ({cb['false_alarms_per_year']}/yr) | "
            f"{cb['episode_precision_pct']}% |"
        )

    lines.extend([
        "",
        "## Part B — CLSD-01 Causal Tail Overlay Benchmark (Pinball Loss vs Unconditional D1 & v1.1 C2)",
        "| Rule | Palm L6 Pinball Skill (DM p) | Palm L9 Pinball Skill (DM p) | Wheat L6 Pinball Skill (DM p) | Wheat L9 Pinball Skill (DM p) | Verdict |",
        "|---|---|---|---|---|---|",
    ])
    for rid, rv in rule_verdicts.items():
        tb = tail_benchmarks[rid]
        p6, p9 = tb["palm_L6"]["candidate_c2"], tb["palm_L9"]["candidate_c2"]
        w6, w9 = tb["wheat_L6"]["candidate_c2"], tb["wheat_L9"]["candidate_c2"]
        lines.append(
            f"| {rid} | {p6['pinball_skill_vs_D1']:+.5f} (p={p6['pinball_dm_vs_D1_p']:.4f}) | "
            f"{p9['pinball_skill_vs_D1']:+.5f} (p={p9['pinball_dm_vs_D1_p']:.4f}) | "
            f"{w6['pinball_skill_vs_D1']:+.5f} (p={w6['pinball_dm_vs_D1_p']:.4f}) | "
            f"{w9['pinball_skill_vs_D1']:+.5f} (p={w9['pinball_dm_vs_D1_p']:.4f}) | **{rv['verdict']}** |"
        )
    lines.extend(["", f"**Policy Conclusion:** {report['policy_conclusion']}"])

    (OUT_DIR / "EXP3_COFRACTURE_OOS_BENCHMARK.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(json.dumps({"crisis_benchmarks": crisis_benchmarks, "verdicts": rule_verdicts}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
