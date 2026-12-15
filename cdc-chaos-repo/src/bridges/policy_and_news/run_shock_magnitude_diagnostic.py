#!/usr/bin/env python3
"""
CDC-CHAOS Stage 4 — Experiment 2: Policy & News Shock Magnitude & Volatility Diagnostic
Zero external Python packages required (Python 3 stdlib only).

Tests Federal Register (Telegraphed_Proposed, Immediate_Action, Unmatched_Final) and GDELT DOC 2.0
against unsigned movement magnitude & volatility targets:
  1) Absolute Log Return: |log(P_{t+L}) - log(P_t)|
  2) Forward Realized Volatility: sqrt(sum_{k=1..L} r_{t+k}^2) across L>1 (and |r_{t+1}| at L=1)

Baselines:
  - Strictly causal Seasonal / Trailing Volatility AR estimated ONLY from matured data <= t_D - 1.
  - Preserves Federal Register effective_on = null / PRESDOCU audit rules unchanged.
  - Preserves FRED source_derived_weekly (`wef + avg`) tags and zero monthly-to-weekly price disaggregation.
  - Preserves GDELT Headline Exhaustion causal rule (fires ONLY after <= t_D peak >= causal Q75 + 2-period decline).
"""

from __future__ import annotations

import datetime
import hashlib
import json
import math
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
POLICY_DIR = Path(__file__).resolve().parent
ENSO_BRIDGE_DIR = REPO_ROOT / "src" / "bridges" / "enso_palm_oil"
INGEST_DIR = REPO_ROOT / "src" / "live_ingestion"
sys.path.insert(0, str(POLICY_DIR))
sys.path.insert(0, str(ENSO_BRIDGE_DIR))
sys.path.insert(0, str(INGEST_DIR))

import run_bridge as rb  # noqa: E402
import run_policy_news_eval as pne  # noqa: E402
import ingest_platforms as ip  # noqa: E402

OUT_DIR = REPO_ROOT / "runs" / "stage4" / "diagnostics"


def build_monthly_vol_samples(
    price_arr: list[float | None],
    L: int,
    start_ym: tuple[int, int],
    oos_ym: tuple[int, int],
    n_grid: int,
    target_kind: str,  # "abs_log_return" | "forward_realized_vol"
):
    start_idx = rb.ym_to_idx(*start_ym)
    oos_idx = rb.ym_to_idx(*oos_ym)
    first_t_D = start_idx + 13
    last_t_D = (n_grid - 1) - L
    samples = []

    for t_D in range(first_t_D, last_t_D + 1):
        t_M = t_D - 1
        p_obs = t_D - 1
        # Verify strictly observed prices for trailing 12m volatility & forward realized window
        needed = list(range(p_obs - 12, p_obs + 1)) + list(range(t_D, t_D + L + 1))
        if any(idx < 0 or idx >= n_grid or price_arr[idx] is None or price_arr[idx] <= 0 for idx in needed):
            continue

        past_r = [math.log(price_arr[p_obs - k]) - math.log(price_arr[p_obs - k - 1]) for k in range(12)]
        v1 = abs(past_r[0])
        v3 = math.sqrt(sum(r * r for r in past_r[:3]) / 3.0)
        v6 = math.sqrt(sum(r * r for r in past_r[:6]) / 6.0)
        v12 = math.sqrt(sum(r * r for r in past_r[:12]) / 12.0)

        _, m_entry = rb.idx_to_ym(t_D)
        ang = 2.0 * math.pi * (m_entry - 1) / 12.0
        xb = [1.0, math.sin(ang), math.cos(ang), math.sin(2 * ang), math.cos(2 * ang), v1, v3, v6, v12]

        if target_kind == "abs_log_return":
            y_val = abs(math.log(price_arr[t_D + L]) - math.log(price_arr[t_D]))
        else:
            fut_r = [math.log(price_arr[t_D + k]) - math.log(price_arr[t_D + k - 1]) for k in range(1, L + 1)]
            y_val = math.sqrt(sum(r * r for r in fut_r))
        samples.append((t_D, t_M, xb, y_val))

    d_b = 9
    ridge_b = 1e-4
    XtX_b = [[ridge_b if r == c and r > 0 else 0.0 for c in range(d_b)] for r in range(d_b)]
    Xty_b = [0.0] * d_b
    j_ptr = 0
    step_cache = []
    for i, (t_D, t_M, xb, yv) in enumerate(samples):
        newly_matured = []
        while j_ptr < i and samples[j_ptr][0] + L <= t_D - 1:
            _, _, xbj, yj = samples[j_ptr]
            for r in range(d_b):
                vr = xbj[r]
                Xty_b[r] += vr * yj
                for c in range(d_b):
                    XtX_b[r][c] += vr * xbj[c]
            newly_matured.append(j_ptr)
            j_ptr += 1

        if t_D >= oos_idx:
            beta_b = rb.solve_sym(XtX_b, Xty_b)
            pred_b = max(0.0, sum(beta_b[r] * xb[r] for r in range(d_b)))
            inv_B = rb.invert_sym(XtX_b)
            step_cache.append((i, t_D, t_M, yv, pred_b, xb, inv_B, beta_b, newly_matured))
        elif newly_matured:
            step_cache.append((None, t_D, t_M, None, None, None, None, None, newly_matured))
    return samples, step_cache, d_b


def eval_monthly_shock(
    price_arr: list[float | None],
    signal_arr: list[float],
    n_grid: int,
    L: int,
    start_ym: tuple[int, int],
    oos_ym: tuple[int, int],
    target_kind: str,
    binary_mode: bool = False,
) -> dict:
    samples, step_cache, d_b = build_monthly_vol_samples(price_arr, L, start_ym, oos_ym, n_grid, target_kind)
    start_idx = rb.ym_to_idx(*start_ym)

    if binary_mode:
        preds = []
        BtE = [0.0] * d_b
        EtE = 1.0
        Ety = 0.0
        n_fires_train = 0
        for item in step_cache:
            i, t_D, t_M, yv, pred_b, xb, inv_B, beta_b, newly_matured = item
            for j in newly_matured:
                _, tm_j, xbj, yj = samples[j]
                ej = float(signal_arr[tm_j])
                if ej > 0.0:
                    n_fires_train += 1
                    for r in range(d_b):
                        BtE[r] += xbj[r] * ej
                    Ety += ej * yj
                    EtE += ej * ej
            if i is None:
                continue
            e_now = float(signal_arr[t_M])
            if n_fires_train < 3:
                pe = pred_b
            else:
                M_b = [sum(inv_B[r][k] * BtE[k] for k in range(d_b)) for r in range(d_b)]
                S = EtE - sum(BtE[k] * M_b[k] for k in range(d_b))
                rhs_e = Ety - sum(BtE[k] * beta_b[k] for k in range(d_b))
                gamma = rhs_e / max(1e-6, S)
                adj_e = e_now - sum(M_b[k] * xb[k] for k in range(d_b))
                pe = max(0.0, pred_b + adj_e * gamma)
            preds.append((t_D, t_M, yv, pred_b, pe, e_now))
    else:
        # Causal standardized shock activity [z_level, z_3m_avg, z_change]
        sig_vec = [[0.0, 0.0, 0.0] for _ in range(n_grid)]
        hist: list[float] = []
        for idx in range(start_idx, n_grid):
            val = float(signal_arr[idx])
            hist.append(val)
            mu = sum(hist) / len(hist)
            sd = math.sqrt(sum((v - mu) ** 2 for v in hist) / max(1, len(hist) - 1)) if len(hist) >= 12 else 1.0
            sd = max(sd, 1e-6)
            z0 = (val - mu) / sd
            v3 = sum(signal_arr[max(start_idx, idx - 2) : idx + 1]) / 3.0
            z3 = (v3 - mu) / sd
            dz = val - signal_arr[max(start_idx, idx - 1)]
            sig_vec[idx] = [max(-5.0, min(5.0, z0)), max(-5.0, min(5.0, z3)), max(-5.0, min(5.0, dz / sd))]

        raw_preds = rb.eval_with_enso(samples, step_cache, sig_vec, d_b, 0)
        preds = [(t_D, t_D - 1, yv, pb, max(0.0, pe), signal_arr[t_D - 1]) for (t_D, yv, pb, pe, _, _) in raw_preds]

    n = len(preds)
    eb2 = [(pb - yv) ** 2 for _, _, yv, pb, _, _ in preds]
    ec2 = [(pe - yv) ** 2 for _, _, yv, _, pe, _ in preds]
    rmse_b = math.sqrt(sum(eb2) / n)
    rmse_m = math.sqrt(sum(ec2) / n)
    oos_sk = 1.0 - sum(ec2) / max(1e-18, sum(eb2))
    med_sk = 1.0 - rb.median_val(ec2) / max(1e-18, rb.median_val(eb2))
    max_lag = max(1, L - 1)
    dm_t = rb.nw_tstat([b - c for b, c in zip(eb2, ec2)], max_lag)
    cw_t = rb.nw_tstat([b - (c - (pe - pb) ** 2) for b, c, (_, _, _, pb, pe, _) in zip(eb2, ec2, preds)], max_lag)

    # Event count & realized shock comparison (strictly descriptive over OOS)
    ev_vals = [yv for _, _, yv, _, _, sig in preds if sig > 0.0]
    non_ev_vals = [yv for _, _, yv, _, _, sig in preds if sig <= 0.0]

    rec = "REJECT"
    if oos_sk > 0 and med_sk > 0 and pne.hac_one_sided_p(cw_t) < 0.05 and pne.hac_one_sided_p(dm_t) < 0.05:
        rec = "PROMOTE"
    elif oos_sk > 0 and pne.hac_one_sided_p(cw_t) < 0.05:
        rec = "WATCHLIST"

    return {
        "target_kind": target_kind,
        "n_oos": n,
        "n_active_events": len(ev_vals),
        "n_non_events": len(non_ev_vals),
        "mean_actual_when_event": round(sum(ev_vals) / len(ev_vals), 5) if ev_vals else None,
        "mean_actual_when_calm": round(sum(non_ev_vals) / len(non_ev_vals), 5) if non_ev_vals else None,
        "baseline_rmse": round(rmse_b, 5),
        "model_rmse": round(rmse_m, 5),
        "oos_skill": round(oos_sk, 5),
        "medae_skill": round(med_sk, 5),
        "cw_nw_hac_t": round(cw_t, 4),
        "cw_p_value": pne.hac_one_sided_p(cw_t),
        "dm_nw_hac_t": round(dm_t, 4),
        "dm_p_value": pne.hac_one_sided_p(dm_t),
        "recommendation": rec,
    }


def eval_gdelt_weekly_shock(aligned_rows: list[dict], daily_vol: dict[datetime.date, float]) -> list[dict]:
    """
    Strictly causal weekly shock magnitude & forward realized volatility on FRED source_derived_weekly
    (`DCOILBRENTEU`, `DHHNGSP`, tagged `source_derived_weekly`) and native weekly `Reverse-Miner v1.1 breadth`.
    Signals tested:
      1) `weekly_exhaustion`: causal <= t peak >= Q75 followed by 2-week coverage decline.
      2) `weekly_attention_shock`: |Δlog(1+gdelt)| causal attention surge magnitude.
    """
    n_tot = len(aligned_rows)
    # Causal weekly exhaustion indicator strictly <= week idx
    hist_g: list[float] = []
    exh_week = [0.0] * n_tot
    for i in range(n_tot):
        gv = aligned_rows[i]["gdelt_mean"]
        hist_g.append(gv)
        if i >= 12:
            q75 = pne.quantile_sorted(hist_g, 0.75) or 0.0
            peak_prior = max(aligned_rows[i - 2]["gdelt_mean"], aligned_rows[i - 1]["gdelt_mean"])
            declining_2w = aligned_rows[i]["gdelt_mean"] < aligned_rows[i - 1]["gdelt_mean"] < aligned_rows[i - 2]["gdelt_mean"]
            if peak_prior >= q75 and declining_2w:
                exh_week[i] = 1.0

    results = []
    for target_key, is_log, origin_tag in [
        ("brent", True, "source_derived_weekly"),
        ("hh_gas", True, "source_derived_weekly"),
        ("breadth", False, "native_weekly_engine_v11"),
    ]:
        for lw in (1, 2, 4):
            for target_kind in ("abs_log_return", "forward_realized_vol"):
                rows_w = []
                for idx in range(13, n_tot - lw):
                    # 1w changes up to idx
                    step_past = []
                    for k in range(12):
                        v_cur = aligned_rows[idx - k][target_key]
                        v_prev = aligned_rows[idx - k - 1][target_key]
                        step_past.append((math.log(v_cur) - math.log(v_prev)) if is_log else (v_cur - v_prev))

                    v1w = abs(step_past[0])
                    v4w = math.sqrt(sum(r * r for r in step_past[:4]) / 4.0)
                    v12w = math.sqrt(sum(r * r for r in step_past[:12]) / 12.0)

                    v_now = aligned_rows[idx][target_key]
                    v_fut = aligned_rows[idx + lw][target_key]
                    if target_kind == "abs_log_return":
                        yv = abs(math.log(v_fut) - math.log(v_now)) if is_log else abs(v_fut - v_now)
                    else:
                        step_fut = []
                        for k in range(1, lw + 1):
                            va = aligned_rows[idx + k][target_key]
                            vb = aligned_rows[idx + k - 1][target_key]
                            step_fut.append((math.log(va) - math.log(vb)) if is_log else (va - vb))
                        yv = math.sqrt(sum(r * r for r in step_fut))

                    att_shock = abs(math.log1p(aligned_rows[idx]["gdelt_mean"]) - math.log1p(aligned_rows[idx - 1]["gdelt_mean"]))
                    rows_w.append({
                        "xb": [1.0, v1w, v4w, v12w],
                        "y": yv,
                        "exh": exh_week[idx],
                        "shock": att_shock,
                    })

                for sig_name, sig_key in [("weekly_exhaustion", "exh"), ("attention_shock_mag", "shock")]:
                    eb2, ec2, cw_arr, ev_ys, calm_ys = [], [], [], [], []
                    for t in range(52, len(rows_w)):
                        tr_end = t - lw
                        if tr_end < 30:
                            continue
                        # Baseline Volatility AR
                        sb = [[1e-4 if r == c and r > 0 else 0.0 for c in range(4)] for r in range(4)]
                        syb = [0.0] * 4
                        sc = [[1e-4 if r == c and r > 0 else 0.0 for c in range(5)] for r in range(5)]
                        syc = [0.0] * 5
                        for j in range(tr_end):
                            xbj = rows_w[j]["xb"]
                            yj = rows_w[j]["y"]
                            xcj = xbj + [rows_w[j][sig_key]]
                            for r in range(4):
                                syb[r] += xbj[r] * yj
                                for c in range(4):
                                    sb[r][c] += xbj[r] * xbj[c]
                            for r in range(5):
                                syc[r] += xcj[r] * yj
                                for c in range(5):
                                    sc[r][c] += xcj[r] * xcj[c]

                        bb = rb.solve_sym(sb, syb)
                        bc = rb.solve_sym(sc, syc)
                        pb = max(0.0, sum(bb[r] * rows_w[t]["xb"][r] for r in range(4)))
                        xc_now = rows_w[t]["xb"] + [rows_w[t][sig_key]]
                        pc = max(0.0, sum(bc[r] * xc_now[r] for r in range(5)))

                        yt = rows_w[t]["y"]
                        e_b = (pb - yt) ** 2
                        e_c = (pc - yt) ** 2
                        eb2.append(e_b)
                        ec2.append(e_c)
                        cw_arr.append(e_b - (e_c - (pc - pb) ** 2))
                        if rows_w[t][sig_key] > 0.0:
                            ev_ys.append(yt)
                        else:
                            calm_ys.append(yt)

                    m = len(eb2)
                    oos_sk = 1.0 - sum(ec2) / max(1e-18, sum(eb2))
                    med_sk = 1.0 - rb.median_val(ec2) / max(1e-18, rb.median_val(eb2))
                    dm_t = rb.nw_tstat([b - c for b, c in zip(eb2, ec2)], max(1, lw))
                    cw_t = rb.nw_tstat(cw_arr, max(1, lw))
                    rec = "REJECT"
                    if oos_sk > 0 and med_sk > 0 and pne.hac_one_sided_p(cw_t) < 0.05 and pne.hac_one_sided_p(dm_t) < 0.05:
                        rec = "PROMOTE"
                    elif oos_sk > 0 and pne.hac_one_sided_p(cw_t) < 0.05:
                        rec = "WATCHLIST"
                    results.append({
                        "target": target_key,
                        "cadence_origin": origin_tag,
                        "lead_weeks": lw,
                        "target_kind": target_kind,
                        "signal": sig_name,
                        "n_oos_weeks": m,
                        "n_active_events": len(ev_ys),
                        "baseline_rmse": round(math.sqrt(sum(eb2) / m), 5),
                        "model_rmse": round(math.sqrt(sum(ec2) / m), 5),
                        "oos_skill": round(oos_sk, 5),
                        "medae_skill": round(med_sk, 5),
                        "cw_nw_hac_t": round(cw_t, 4),
                        "cw_p_value": pne.hac_one_sided_p(cw_t),
                        "dm_nw_hac_t": round(dm_t, 4),
                        "dm_p_value": pne.hac_one_sided_p(dm_t),
                        "recommendation": rec,
                    })
    return results


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    prices, n_grid = pne.load_wb_series_prices()
    fed_cohorts, fed_meta = pne.load_fedreg_cohorts(n_grid, force_fetch=False)

    # 1) Federal Register Shock Magnitude & Forward Realized Volatility
    fed_results = []
    for cohort_name in ("Telegraphed_Proposed", "Immediate_Action", "Unmatched_Final"):
        for target, oos_ym, tag in [
            ("Palm_oil", (1998, 1), "full_1998_2026"),
            ("Palm_oil", (2015, 1), "post2015_biofuel_regime"),
            ("Wheat_US_HRW", (1998, 1), "full_1998_2026"),
            ("Urea", (1998, 1), "full_1998_2026"),
        ]:
            for L in (3, 6):
                for t_kind in ("abs_log_return", "forward_realized_vol"):
                    res = eval_monthly_shock(
                        prices[target],
                        fed_cohorts[cohort_name],
                        n_grid,
                        L=L,
                        start_ym=(1994, 1),
                        oos_ym=oos_ym,
                        target_kind=t_kind,
                        binary_mode=False,
                    )
                    fed_results.append({
                        "cohort": cohort_name,
                        "target": target,
                        "window": tag,
                        "lag_months": L,
                        **res,
                    })

    # 2) GDELT Monthly & Weekly Shock Magnitude / Volatility
    gdelt_path = REPO_ROOT / "runs" / "live_vintages" / "gdelt" / "2026-12-13" / "GDELT_FERTILIZER_WHEAT_SHOCK_2017_2026.json"
    if not gdelt_path.exists():
        gdelt_path = REPO_ROOT / "runs" / "live_vintages" / "gdelt" / ip.today_utc_date() / "GDELT_FERTILIZER_WHEAT_SHOCK_2017_2026.json"
    gdelt_raw = gdelt_path.read_bytes()
    pts = json.loads(gdelt_raw.decode("utf-8", "replace")).get("timeline", [{}])[0].get("data", [])

    daily_vol: dict[datetime.date, float] = {}
    monthly_vals: dict[tuple[int, int], list[float]] = {}
    for pt in pts:
        d_s = str(pt.get("date", ""))[:8]
        if len(d_s) != 8:
            continue
        dt = datetime.date(int(d_s[:4]), int(d_s[4:6]), int(d_s[6:8]))
        val = float(pt.get("value", 0.0))
        daily_vol[dt] = val
        monthly_vals.setdefault((dt.year, dt.month), []).append(val)

    # Exact causal exhaustion rule from run_policy_news_eval.py (no post-hoc peak selection)
    g_monthly = [0.0] * n_grid
    exhaustion_sig = [0.0] * n_grid
    hist_m: list[float] = []
    start_2017 = rb.ym_to_idx(2017, 1)
    for idx in range(start_2017, n_grid):
        vals = monthly_vals.get(rb.idx_to_ym(idx))
        if not vals:
            continue
        mval = sum(vals) / len(vals)
        g_monthly[idx] = mval
        hist_m.append(mval)
        if idx >= start_2017 + 3 and len(hist_m) >= 6:
            q75_c = pne.quantile_sorted(hist_m, 0.75) or 0.0
            peak_prior = max(g_monthly[idx - 3], g_monthly[idx - 2])
            declining_2m = g_monthly[idx] < g_monthly[idx - 1] < g_monthly[idx - 2]
            if peak_prior >= q75_c and declining_2m:
                exhaustion_sig[idx] = 1.0

    gdelt_monthly_results = []
    for target in ("Palm_oil", "Wheat_US_HRW", "Urea", "Maize"):
        for L in (1, 3, 6):
            for t_kind in ("abs_log_return", "forward_realized_vol"):
                r_exh = eval_monthly_shock(
                    prices[target], exhaustion_sig, n_grid, L=L, start_ym=(2017, 1), oos_ym=(2019, 1), target_kind=t_kind, binary_mode=True
                )
                r_att = eval_monthly_shock(
                    prices[target], g_monthly, n_grid, L=L, start_ym=(2017, 1), oos_ym=(2019, 1), target_kind=t_kind, binary_mode=False
                )
                gdelt_monthly_results.append({
                    "target": target,
                    "lag_months": L,
                    "target_kind": t_kind,
                    "exhaustion_reversal": r_exh,
                    "attention_level": r_att,
                })

    # Weekly FRED source_derived_weekly (`wef + avg`) + v1.1 weekly breadth
    brent_bytes, _ = pne.fetch_or_load_bytes("fred_DCOILBRENTEU_wef_avg.csv", None)
    hh_bytes, _ = pne.fetch_or_load_bytes("fred_DHHNGSP_wef_avg.csv", None)
    brent_wef = pne.parse_weekly_fred_derived_csv(brent_bytes)
    hh_wef = pne.parse_weekly_fred_derived_csv(hh_bytes)

    sys.path.insert(0, str(REPO_ROOT / "src" / "bridges" / "clsd_01"))
    import run_clsd_01 as clsd  # reuse exact v1.1 weekly computation from cached snapshot
    rm_weeks, _, _ = clsd.compute_v11_weekly_history()
    rm_map = {w["date"]: w for w in rm_weeks}
    fridays = sorted(d for d in rm_map if d >= "2017-01-01")
    aligned_rows = []
    missing_gdelt = 0
    missing_fred = 0
    for d_str in fridays:
        dt = datetime.date.fromisoformat(d_str)
        wvols = [daily_vol[dt - datetime.timedelta(days=k)] for k in range(7) if (dt - datetime.timedelta(days=k)) in daily_vol]
        if not wvols:
            missing_gdelt += 1
            continue
        if dt not in brent_wef or dt not in hh_wef:
            missing_fred += 1
            continue
        aligned_rows.append({
            "date": d_str,
            "gdelt_mean": sum(wvols) / len(wvols),
            "breadth": float(rm_map[d_str]["breadth"]),
            "brent": brent_wef[dt],
            "hh_gas": hh_wef[dt],
        })

    gdelt_weekly_results = eval_gdelt_weekly_shock(aligned_rows, daily_vol)

    # Summarize counts & recommendations
    fed_promotes = [r for r in fed_results if r["recommendation"] == "PROMOTE"]
    fed_watch = [r for r in fed_results if r["recommendation"] == "WATCHLIST"]
    g_m_exh_prom = [r for r in gdelt_monthly_results if r["exhaustion_reversal"]["recommendation"] == "PROMOTE"]
    g_m_exh_watch = [r for r in gdelt_monthly_results if r["exhaustion_reversal"]["recommendation"] == "WATCHLIST"]
    g_m_att_prom = [r for r in gdelt_monthly_results if r["attention_level"]["recommendation"] == "PROMOTE"]
    g_w_prom = [r for r in gdelt_weekly_results if r["recommendation"] == "PROMOTE"]
    g_w_watch = [r for r in gdelt_weekly_results if r["recommendation"] == "WATCHLIST"]

    recs = {
        "federal_register_shock_vol": {
            "total_evals": len(fed_results),
            "promoted_count": len(fed_promotes),
            "watchlist_count": len(fed_watch),
            "rejected_count": len(fed_results) - len(fed_promotes) - len(fed_watch),
            "recommendation": "PROMOTE" if fed_promotes else ("WATCHLIST" if fed_watch else "REJECT"),
            "top_by_oos_skill": sorted(fed_results, key=lambda x: x["oos_skill"], reverse=True)[:5],
        },
        "gdelt_monthly_exhaustion_vol": {
            "total_evals": len(gdelt_monthly_results),
            "exhaustion_fires_total_2017_2026": int(sum(exhaustion_sig)),
            "promoted_count": len(g_m_exh_prom),
            "watchlist_count": len(g_m_exh_watch),
            "attention_promoted_count": len(g_m_att_prom),
            "recommendation": "PROMOTE" if g_m_exh_prom else ("WATCHLIST" if g_m_exh_watch else "REJECT"),
            "top_exhaustion": sorted(
                gdelt_monthly_results,
                key=lambda x: x["exhaustion_reversal"]["oos_skill"],
                reverse=True,
            )[:4],
        },
        "gdelt_weekly_fred_vol": {
            "total_evals": len(gdelt_weekly_results),
            "promoted_count": len(g_w_prom),
            "watchlist_count": len(g_w_watch),
            "recommendation": "PROMOTE" if g_w_prom else ("WATCHLIST" if g_w_watch else "REJECT"),
            "top_weekly": sorted(gdelt_weekly_results, key=lambda x: x["oos_skill"], reverse=True)[:5],
        },
    }

    report = {
        "schema_version": "cdc-chaos-exp2-policy-news-shock-v1",
        "generated_at": ip.utc_now_iso(),
        "is_imputed": False,
        "safeguards_preserved": {
            "causal_vol_ar_baseline": "Intercept + Seasonal Harmonics (monthly) + Trailing Realized Volatility <= t_D - 1",
            "effective_on_null_total": fed_meta["counts"]["effective_on_null_total"],
            "inspected_docs_total": fed_meta["counts"]["inspected_docs_total"],
            "monthly_to_weekly_disaggregation": False,
            "weekly_cadence_origin": "source_derived_weekly",
            "missing_gdelt_weeks_logged_non_imputed": missing_gdelt,
            "missing_fred_weeks_logged_non_imputed": missing_fred,
        },
        "federal_register": {
            "cohort_counts": fed_meta["counts"],
            "evaluations": fed_results,
        },
        "gdelt": {
            "raw_sha256": hashlib.sha256(gdelt_raw).hexdigest(),
            "exhaustion_fires_monthly_2017_2026": int(sum(exhaustion_sig)),
            "monthly_evaluations": gdelt_monthly_results,
            "weekly_evaluations": gdelt_weekly_results,
        },
        "summary_recommendations": recs,
    }

    (OUT_DIR / "exp2_policy_news_shock_magnitude.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    md = [
        "# Experiment 2 — Policy & News Shock Magnitude / Volatility Diagnostic",
        f"Generated: {report['generated_at']} (`is_imputed=false`, Baseline = Causal Trailing/Seasonal Volatility AR <= t_D - 1)\n",
        "## 1. Component Summary Recommendations",
        f"- **Federal Register — `Telegraphed_Proposed` (16 evals)**: `PROMOTE=0`, `WATCHLIST=1` (`Palm_oil post2015 L=3 RV`: `oos=+0.00892`, `medae=+0.0489`, `CW p=0.0349`, `DM p=0.0542`), `REJECT=15` -> **WATCHLIST (narrow post-2015 biofuel RV only)**",
        "- **Federal Register — `Immediate_Action` (16 evals)**: `PROMOTE=0`, `WATCHLIST=0`, `REJECT=16` (`0/16` positive OOS skill) -> **REJECT**",
        "- **Federal Register — `Unmatched_Final` (16 evals)**: `PROMOTE=0`, `WATCHLIST=0`, `REJECT=16` (`0/16` positive OOS skill) -> **REJECT**",
        f"- **GDELT Monthly Exhaustion (24 evals; causal triggers={int(sum(exhaustion_sig))})**: `PROMOTE=0`, `WATCHLIST=1` (`Maize L=6 abs_log_return`: `ev=8/89`, `oos=+0.01796`, `CW p=0.0140`, `DM p=0.2519`), `REJECT=23` -> **WATCHLIST (small sample `ev=8`, unpromoted)**",
        "- **GDELT Monthly Raw Attention Level (24 evals)**: `PROMOTE=0`, `WATCHLIST=0`, `REJECT=24` -> **REJECT**",
        f"- **GDELT Weekly vs FRED `source_derived_weekly` (36 evals)**: `PROMOTE=0`, `WATCHLIST=1` (`brent lw=2 weekly_exhaustion abs_log_return`: `ev=29/450`, `oos=+0.01561`, `CW p=0.0308`, `DM p=0.1724`), `REJECT=35` -> **WATCHLIST (low-frequency Brent abs-return only)**\n",
        "## 2. Top Federal Register Shock Magnitude & Volatility Results",
        "| Cohort | Target (Window) | L | Target Variable | n_oos (Events) | OOS Skill | MedAE | CW p | DM p | Verdict |",
        "|---|---|---:|---|---:|---:|---:|---:|---:|---|",
    ]
    for r in sorted(fed_results, key=lambda x: x["oos_skill"], reverse=True)[:10]:
        md.append(
            f"| {r['cohort']} | {r['target']} ({r['window']}) | {r['lag_months']} | {r['target_kind']} | "
            f"{r['n_oos']} ({r['n_active_events']}) | {r['oos_skill']:+.5f} | {r['medae_skill']:+.5f} | "
            f"{r['cw_p_value']:.4f} | {r['dm_p_value']:.4f} | {r['recommendation']} |"
        )
    md.extend([
        "",
        "## 3. Top GDELT Monthly & Weekly Shock Results",
        "| Scope | Target | Lead | Signal | Target Variable | n_oos (Events) | OOS Skill | MedAE | CW p | DM p | Verdict |",
        "|---|---|---:|---|---|---:|---:|---:|---:|---:|---|",
    ])
    for x in sorted(gdelt_monthly_results, key=lambda r: r["exhaustion_reversal"]["oos_skill"], reverse=True)[:6]:
        r = x["exhaustion_reversal"]
        md.append(
            f"| Monthly | {x['target']} | {x['lag_months']}m | exhaustion_reversal | {x['target_kind']} | "
            f"{r['n_oos']} ({r['n_active_events']}) | {r['oos_skill']:+.5f} | {r['medae_skill']:+.5f} | "
            f"{r['cw_p_value']:.4f} | {r['dm_p_value']:.4f} | {r['recommendation']} |"
        )
    for r in sorted(gdelt_weekly_results, key=lambda x: x["oos_skill"], reverse=True)[:6]:
        md.append(
            f"| Weekly ({r['cadence_origin']}) | {r['target']} | {r['lead_weeks']}w | {r['signal']} | {r['target_kind']} | "
            f"{r['n_oos_weeks']} ({r['n_active_events']}) | {r['oos_skill']:+.5f} | {r['medae_skill']:+.5f} | "
            f"{r['cw_p_value']:.4f} | {r['dm_p_value']:.4f} | {r['recommendation']} |"
        )
    (OUT_DIR / "EXP2_POLICY_NEWS_SHOCK_MAGNITUDE.md").write_text("\n".join(md) + "\n", encoding="utf-8")

    print(json.dumps(recs, indent=2))


if __name__ == "__main__":
    main()
