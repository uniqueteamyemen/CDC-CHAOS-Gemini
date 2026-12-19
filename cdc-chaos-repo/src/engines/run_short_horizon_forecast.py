#!/usr/bin/env python3
"""
CDC-CHAOS Stage 4 — Short-Horizon Tactical Engine & 3-Ledger Predictive Validity
Pure Python 3 stdlib only (no external Python packages).

Implements:
  1. Incremental O(N*D^2) strictly causal Walk-Forward weekly forecasts (1w, 2w, 4w, 12w)
     on live FRED + Yahoo vintages:
       - Brent Crude (DCOILBRENTEU)
       - Henry Hub Natural Gas (DHHNGSP)
       - Gold Futures (GC=F via Yahoo)
       - S&P 500 (^GSPC via Yahoo)
     Drivers: VIXCLS, T10Y2Y, BAA10Y, NFCI, ICSA, cross-asset momentum, seasonality.
  2. Multi-type predictive validity (honest, zero sugarcoating):
       - Numeric return/price forecast (OOS Skill, MedAE Skill, MAE, CW/DM NW HAC, P10..P90)
       - Directional forecast (UP/DOWN probability & realized hit rate)
       - Break/shock onset forecast (|r_future| > 1.5 * trailing vol -> Hits / Misses / FA)
       - Realized magnitude / volatility forecast (|r_future| OOS Skill vs trailing vol baseline)
       - Cross-series stress transmission (optimal lag 1w..12w correlation & hit rate)
  3. Three linked immutable ledgers (Prediction -> Observation -> Verification) with
     first-release observation preservation & separate revision tracking.

Outputs:
  - runs/stage4/short_horizon_forecast.json
  - runs/stage4/predictive_validity_ledgers.json
"""

from __future__ import annotations

import csv
import datetime
import hashlib
import json
import math
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
ENSO_BRIDGE_DIR = REPO_ROOT / "src" / "bridges" / "enso_palm_oil"
POLICY_DIR = REPO_ROOT / "src" / "bridges" / "policy_and_news"
ENGINES_DIR = REPO_ROOT / "src" / "engines"
for d in (ENSO_BRIDGE_DIR, POLICY_DIR, ENGINES_DIR):
    if str(d) not in sys.path:
        sys.path.insert(0, str(d))

import run_bridge as rb  # noqa: E402
import run_policy_news_eval as pne  # noqa: E402
import run_break_to_forecast as rbf  # noqa: E402

OUT_DIR = REPO_ROOT / "runs" / "stage4"
ENGINE_VERSION = "cdc-chaos-short-tactical-v1.0"
HORIZONS_WEEKS = (1, 2, 4, 12)


def utc_now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def sha256_file_short(path: Path) -> str:
    if not path.exists():
        return ""
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def parse_fred_csv(path: Path) -> list[tuple[datetime.date, float]]:
    out: list[tuple[datetime.date, float]] = []
    if not path.exists():
        return out
    with path.open("r", encoding="utf-8", errors="replace") as fh:
        reader = csv.reader(fh)
        next(reader, None)
        for row in reader:
            if len(row) < 2:
                continue
            ds, vs = row[0].strip(), row[1].strip()
            if not ds or not vs or vs in (".", "nan", "NaN"):
                continue
            try:
                dt = datetime.date.fromisoformat(ds[:10])
                val = float(vs)
                if math.isfinite(val):
                    out.append((dt, val))
            except ValueError:
                continue
    out.sort(key=lambda x: x[0])
    return out


def parse_yahoo_json(path: Path) -> list[tuple[datetime.date, float]]:
    out: list[tuple[datetime.date, float]] = []
    if not path.exists():
        return out
    raw = json.loads(path.read_text(encoding="utf-8"))
    res = (raw.get("chart") or {}).get("result") or []
    if not res:
        return out
    ts_list = res[0].get("timestamp") or []
    closes = ((res[0].get("indicators") or {}).get("quote") or [{}])[0].get("close") or []
    seen: dict[datetime.date, float] = {}
    for ts, cl in zip(ts_list, closes):
        if ts is None or cl is None:
            continue
        try:
            dt = datetime.datetime.fromtimestamp(int(ts), tz=datetime.timezone.utc).date()
            val = float(cl)
            if math.isfinite(val) and val > 0:
                seen[dt] = val
        except (ValueError, TypeError, OSError):
            continue
    return sorted(seen.items(), key=lambda x: x[0])


def build_weekly_friday_map(
    series: list[tuple[datetime.date, float]],
    fridays: list[datetime.date],
    mode: str = "last_le",
) -> list[float | None]:
    """
    Strictly causal alignment: for each Friday `f`, take the latest observed value
    with `obs_date <= f` within a bounded 14-day window (no future peek, no long stale carry).
    """
    out: list[float | None] = []
    i = 0
    n = len(series)
    last_dt: datetime.date | None = None
    last_val: float | None = None
    for f in fridays:
        if mode == "mean_7d":
            w_vals: list[float] = []
            while i < n and series[i][0] <= f:
                last_dt, last_val = series[i]
                i += 1
            # Walk back from i-1 within 7 days
            k = i - 1
            while k >= 0 and (f - series[k][0]).days < 7:
                w_vals.append(series[k][1])
                k -= 1
            if w_vals:
                out.append(sum(w_vals) / len(w_vals))
            elif last_dt is not None and (f - last_dt).days <= 14:
                out.append(last_val)
            else:
                out.append(None)
        else:
            while i < n and series[i][0] <= f:
                last_dt, last_val = series[i]
                i += 1
            if last_dt is not None and (f - last_dt).days <= 14:
                out.append(last_val)
            else:
                out.append(None)
    return out


def zscore_trailing(arr: list[float | None], t: int, lookback: int = 52) -> float:
    vals = [arr[k] for k in range(max(0, t - lookback + 1), t + 1) if arr[k] is not None]
    if len(vals) < 12 or arr[t] is None:
        return 0.0
    mu = sum(vals) / len(vals)
    var = sum((v - mu) ** 2 for v in vals) / max(1, len(vals) - 1)
    sd = math.sqrt(var)
    if sd < 1e-8:
        return 0.0
    return max(-4.0, min(4.0, (float(arr[t]) - mu) / sd))


def classify_horizon(oos_skill: float, medae_skill: float, cw_p: float, dm_p: float, dir_acc: float) -> tuple[str, str]:
    if oos_skill > 0.005 and cw_p < 0.05 and dm_p < 0.05:
        return "APPROVED_SHORT_TACTICAL", "معتمد تكتيكياً (اجتاز CW+DM)"
    if oos_skill > 0.0 and (cw_p < 0.05 or (medae_skill > 0.01 and dir_acc >= 0.53)):
        return "WATCHLIST", "قائمة مراقبة (إشارة جزئية)"
    return "NO_EDGE_RETURN_KILLED", "لا يتفوق على خط الأساس (مرصود فقط)"


def _incremental_ridge_eval(
    dates: list[datetime.date],
    spot_arr: list[float | None],
    base_feats: list[list[float] | None],
    full_feats: list[list[float] | None],
    h_weeks: int,
    *,
    target_mode: str = "return",
    ridge_b: float = 2.0,
    ridge_f: float = 40.0,
    min_train_weeks: int = 156,
    eval_start_date: datetime.date = datetime.date(2005, 1, 1),
) -> dict:
    """
    Strictly causal incremental O(N*D^2) Walk-Forward Ridge regression.
    For decision index `t`, only pairs `j` with `j + h_weeks <= t` (already matured
    as of Friday `t`) are included in XtX / Xty.
    """
    n = len(dates)
    d_b = len(next(x for x in base_feats if x is not None))
    d_f = len(next(x for x in full_feats if x is not None))

    # Build target y[j] = log(P[j+h]/P[j]) or |log(P[j+h]/P[j])|
    y_arr: list[float | None] = [None] * n
    for j in range(n - h_weeks):
        p0, p1 = spot_arr[j], spot_arr[j + h_weeks]
        if p0 is not None and p1 is not None and p0 > 0 and p1 > 0:
            lr = math.log(p1) - math.log(p0)
            y_arr[j] = abs(lr) if target_mode == "abs_return" else lr

    XtX_b = [[ridge_b if r == c and r > 0 else 0.0 for c in range(d_b)] for r in range(d_b)]
    Xty_b = [0.0] * d_b
    XtX_f = [[ridge_f if r == c and r > 0 else 0.0 for c in range(d_f)] for r in range(d_f)]
    Xty_f = [0.0] * d_f

    matured_count = 0
    j_ptr = 0
    oos_rows: list[dict] = []
    past_resids: list[float] = []
    pending_resids: list[tuple[int, float, float]] = []
    past_norm_resids: list[float] = []
    latest_live: dict | None = None

    # Trailing realized weekly volatility for break/shock threshold & conformal scaling
    trail_abs_r: list[float] = []
    trail_r2: list[float] = []
    break_hits = 0
    break_misses = 0
    break_fa = 0
    break_tn = 0

    for t in range(n):
        # Update trailing 1w realized return stats strictly <= t
        if t >= 1 and spot_arr[t] is not None and spot_arr[t - 1] is not None and spot_arr[t - 1] > 0:
            lr_1w = math.log(spot_arr[t]) - math.log(spot_arr[t - 1])
            trail_abs_r.append(abs(lr_1w))
            trail_r2.append(lr_1w * lr_1w)

        # Strictly causal current h-week volatility scale sigma_t (trailing 12w RMS scaled by sqrt(h))
        if len(trail_r2) >= 8:
            w_r2 = trail_r2[-12:]
            sigma_1w = math.sqrt(sum(w_r2) / len(w_r2))
        else:
            sigma_1w = 0.02
        sigma_h_t = max(0.005, sigma_1w * math.sqrt(h_weeks))

        # Add newly matured training pairs (j + h_weeks <= t)
        while j_ptr <= t - h_weeks:
            xb_j = base_feats[j_ptr]
            xf_j = full_feats[j_ptr]
            y_j = y_arr[j_ptr]
            if xb_j is not None and xf_j is not None and y_j is not None:
                for r in range(d_b):
                    vr = xb_j[r]
                    Xty_b[r] += vr * y_j
                    for c in range(d_b):
                        XtX_b[r][c] += vr * xb_j[c]
                for r in range(d_f):
                    vr = xf_j[r]
                    Xty_f[r] += vr * y_j
                    for c in range(d_f):
                        XtX_f[r][c] += vr * xf_j[c]
                matured_count += 1
            j_ptr += 1

        xb_t = base_feats[t]
        xf_t = full_feats[t]
        p_t = spot_arr[t]
        if xb_t is None or xf_t is None or p_t is None or matured_count < min_train_weeks:
            continue

        beta_b = rb.solve_sym(XtX_b, Xty_b)
        beta_f = rb.solve_sym(XtX_f, Xty_f)
        pred_b = sum(beta_b[r] * xb_t[r] for r in range(d_b))
        pred_f = sum(beta_f[r] * xf_t[r] for r in range(d_f))

        # Clamp extreme linear extrapolations to realistic weekly bounds
        cap = 0.35 if h_weeks <= 4 else 0.55
        pred_b = max(-cap, min(cap, pred_b))
        pred_f = max(-cap, min(cap, pred_f))
        if target_mode == "abs_return":
            pred_b = max(0.0, pred_b)
            pred_f = max(0.0, pred_f)

        # Admit residuals strictly by calendar maturation index (mature_t <= t) to avoid gap drift
        if pending_resids:
            still_pending: list[tuple[int, float, float]] = []
            for mat_t, resid, sig_orig in pending_resids:
                if mat_t <= t:
                    past_resids.append(resid)
                    past_norm_resids.append(max(-6.0, min(6.0, resid / max(0.005, sig_orig))))
                else:
                    still_pending.append((mat_t, resid, sig_orig))
            pending_resids = still_pending

        # Legacy empirical trailing P10..P90 residual quantiles (last 260 matured residuals)
        if len(past_resids) >= 52:
            sr = sorted(past_resids[-260:])
            q10 = rb.quantile_sorted(sr, 0.10)
            q90 = rb.quantile_sorted(sr, 0.90)
            rmse = math.sqrt(sum(e * e for e in sr) / len(sr))
        else:
            q10, q90, rmse = -0.05, 0.05, 0.04

        # Strictly causal volatility-scaled Split-Conformal P10..P90 (trailing 104 normalized scores)
        if len(past_norm_resids) >= 52:
            snr = sorted(past_norm_resids[-104:])
            nc = len(snr)
            # Finite-sample conformal quantile levels for 80% target coverage (alpha = 0.20)
            lo_q = max(0.0, math.floor((nc + 1) * 0.10) / nc)
            hi_q = min(1.0, math.ceil((nc + 1) * 0.90) / nc)
            z10 = max(-3.5, min(3.5, rb.quantile_sorted(snr, lo_q)))
            z90 = max(-3.5, min(3.5, rb.quantile_sorted(snr, hi_q)))
            # Prevent exponential tail blow-up on 12w gas/crude spikes
            band_cap = 0.45 if h_weeks <= 4 else 0.65
            q10_conf = max(-band_cap, min(band_cap, z10 * sigma_h_t))
            q90_conf = max(-band_cap, min(band_cap, z90 * sigma_h_t))
        else:
            q10_conf, q90_conf = q10, q90

        if target_mode == "return":
            p10_pct = (math.exp(pred_f + q10) - 1.0) * 100.0
            p90_pct = (math.exp(pred_f + q90) - 1.0) * 100.0
            p10_conf_pct = (math.exp(pred_f + q10_conf) - 1.0) * 100.0
            p90_conf_pct = (math.exp(pred_f + q90_conf) - 1.0) * 100.0
            prob_up = rb.norm_cdf(pred_f / max(1e-6, rmse))
        else:
            p10_pct = max(0.0, (math.exp(pred_f + q10) - 1.0) * 100.0)
            p90_pct = max(0.0, (math.exp(pred_f + q90) - 1.0) * 100.0)
            p10_conf_pct = max(0.0, (math.exp(pred_f + q10_conf) - 1.0) * 100.0)
            p90_conf_pct = max(0.0, (math.exp(pred_f + q90_conf) - 1.0) * 100.0)
            prob_up = 1.0

        y_t = y_arr[t]
        if y_t is not None:
            pending_resids.append((t + h_weeks, y_t - pred_f, sigma_h_t))

        if y_t is not None and dates[t] >= eval_start_date:
            t_target = dates[t + h_weeks]
            p_act = spot_arr[t + h_weeks]
            pred_pct = (math.exp(pred_f) - 1.0) * 100.0
            base_pct = (math.exp(pred_b) - 1.0) * 100.0
            act_pct = (math.exp(y_t) - 1.0) * 100.0
            proj_px = p_t * (1.0 + pred_pct / 100.0) if target_mode == "return" else p_t
            base_px = p_t * (1.0 + base_pct / 100.0) if target_mode == "return" else p_t
            c_err_pct = abs(act_pct - pred_pct)
            b_err_pct = abs(act_pct - base_pct)
            dir_ok = None if target_mode != "return" else bool((pred_f > 0) == (y_t > 0))
            in_band = bool(p10_pct <= act_pct <= p90_pct)
            in_band_conf = bool(p10_conf_pct <= act_pct <= p90_conf_pct)

            # Winkler interval score (alpha = 0.20 => 2/alpha = 10.0); lower is strictly better
            def _winkler(lo: float, hi: float, act: float) -> float:
                w = max(0.0, hi - lo)
                if act < lo:
                    w += 10.0 * (lo - act)
                elif act > hi:
                    w += 10.0 * (act - hi)
                return w

            wink_raw = _winkler(p10_pct, p90_pct, act_pct)
            wink_conf = _winkler(p10_conf_pct, p90_conf_pct, act_pct)

            # Break/shock classification on 1w..12w magnitude (> 1.5x scaled trailing median weekly abs move)
            if target_mode == "return" and len(trail_abs_r) >= 20:
                med_1w = rb.median_val(trail_abs_r[-52:])
                shock_thr = max(0.015, 1.8 * math.sqrt(h_weeks) * med_1w)
                pred_shock = (rmse * 1.15) >= shock_thr or abs(pred_f) >= (0.55 * shock_thr)
                act_shock = abs(y_t) >= shock_thr
                if pred_shock and act_shock:
                    break_hits += 1
                elif not pred_shock and act_shock:
                    break_misses += 1
                elif pred_shock and not act_shock:
                    break_fa += 1
                else:
                    break_tn += 1

            oos_rows.append({
                "as_of_date": dates[t].isoformat(),
                "target_date": t_target.isoformat(),
                "spot_price": round(float(p_t), 2),
                "projected_price": round(float(proj_px), 2),
                "baseline_price": round(float(base_px), 2),
                "actual_price": round(float(p_act), 2) if p_act is not None else None,
                "predicted_pct": round(pred_pct, 2),
                "baseline_pct": round(base_pct, 2),
                "actual_pct": round(act_pct, 2),
                "abs_err_pct": round(c_err_pct, 2),
                "baseline_abs_err_pct": round(b_err_pct, 2),
                "beat_baseline": bool(c_err_pct < b_err_pct),
                "direction_correct": dir_ok,
                "prob_up": round(prob_up, 3),
                "p10_pct": round(p10_pct, 2),
                "p90_pct": round(p90_pct, 2),
                "in_p10_p90": in_band,
                "conformal_p10_pct": round(p10_conf_pct, 2),
                "conformal_p90_pct": round(p90_conf_pct, 2),
                "in_conformal_p10_p90": in_band_conf,
                "_winkler_raw": wink_raw,
                "_winkler_conf": wink_conf,
                "_width_raw": max(0.0, p90_pct - p10_pct),
                "_width_conf": max(0.0, p90_conf_pct - p10_conf_pct),
                "_y_log": y_t,
                "_pred_b_log": pred_b,
                "_pred_f_log": pred_f,
            })

        # Always keep the latest valid Friday as live forward prediction
        if t == n - 1:
            t_target_live = dates[t] + datetime.timedelta(days=7 * h_weeks)
            pred_pct_l = (math.exp(pred_f) - 1.0) * 100.0
            base_pct_l = (math.exp(pred_b) - 1.0) * 100.0
            latest_live = {
                "as_of_date": dates[t].isoformat(),
                "target_date": t_target_live.isoformat(),
                "spot_price": round(float(p_t), 2),
                "projected_price": round(float(p_t * (1.0 + pred_pct_l / 100.0)), 2) if target_mode == "return" else None,
                "baseline_price": round(float(p_t * (1.0 + base_pct_l / 100.0)), 2) if target_mode == "return" else None,
                "predicted_pct": round(pred_pct_l, 2),
                "baseline_pct": round(base_pct_l, 2),
                "prob_up": round(prob_up, 3),
                "p10_pct": round(p10_pct, 2),
                "p90_pct": round(p90_pct, 2),
                "p10_price": round(float(p_t * (1.0 + p10_pct / 100.0)), 2) if target_mode == "return" else None,
                "p90_price": round(float(p_t * (1.0 + p90_pct / 100.0)), 2) if target_mode == "return" else None,
                "conformal_p10_pct": round(p10_conf_pct, 2),
                "conformal_p90_pct": round(p90_conf_pct, 2),
                "conformal_p10_price": round(float(p_t * (1.0 + p10_conf_pct / 100.0)), 2) if target_mode == "return" else None,
                "conformal_p90_price": round(float(p_t * (1.0 + p90_conf_pct / 100.0)), 2) if target_mode == "return" else None,
                "n_train_weeks": matured_count,
            }

    if not oos_rows:
        return {"error": "insufficient_oos"}

    eb2 = [(r["_pred_b_log"] - r["_y_log"]) ** 2 for r in oos_rows]
    ef2 = [(r["_pred_f_log"] - r["_y_log"]) ** 2 for r in oos_rows]
    cw_vec = [b - (f - (r["_pred_f_log"] - r["_pred_b_log"]) ** 2) for b, f, r in zip(eb2, ef2, oos_rows)]
    dm_vec = [b - f for b, f in zip(eb2, ef2)]

    oos_skill = 1.0 - sum(ef2) / max(1e-18, sum(eb2))
    medae_skill = 1.0 - rb.median_val(ef2) / max(1e-18, rb.median_val(eb2))
    cw_t = rb.nw_tstat(cw_vec, max(1, h_weeks))
    dm_t = rb.nw_tstat(dm_vec, max(1, h_weeks))
    cw_p = pne.hac_one_sided_p(cw_t)
    dm_p = pne.hac_one_sided_p(dm_t)

    mae_c = sum(r["abs_err_pct"] for r in oos_rows) / len(oos_rows)
    mae_b = sum(r["baseline_abs_err_pct"] for r in oos_rows) / len(oos_rows)
    cov = sum(1 for r in oos_rows if r["in_p10_p90"]) / len(oos_rows)
    cov_conf = sum(1 for r in oos_rows if r["in_conformal_p10_p90"]) / len(oos_rows)
    wink_raw_mean = sum(r["_winkler_raw"] for r in oos_rows) / len(oos_rows)
    wink_conf_mean = sum(r["_winkler_conf"] for r in oos_rows) / len(oos_rows)
    width_raw_mean = sum(r["_width_raw"] for r in oos_rows) / len(oos_rows)
    width_conf_mean = sum(r["_width_conf"] for r in oos_rows) / len(oos_rows)
    tail26 = oos_rows[-26:]
    cov_raw_26 = sum(1 for r in tail26 if r["in_p10_p90"]) / len(tail26)
    cov_conf_26 = sum(1 for r in tail26 if r["in_conformal_p10_p90"]) / len(tail26)
    wink_raw_26 = sum(r["_winkler_raw"] for r in tail26) / len(tail26)
    wink_conf_26 = sum(r["_winkler_conf"] for r in tail26) / len(tail26)

    if target_mode == "return":
        dir_acc = sum(1 for r in oos_rows if r["direction_correct"]) / len(oos_rows)
        base_dir = sum(1 for r in oos_rows if (r["_pred_b_log"] > 0) == (r["_y_log"] > 0)) / len(oos_rows)
    else:
        dir_acc = 0.0
        base_dir = 0.0

    recommended_band_mode = (
        "CONFORMAL_ADAPTIVE"
        if (
            h_weeks <= 4
            and wink_conf_26 < wink_raw_26
            and abs(cov_conf * 100.0 - 80.0) <= abs(cov * 100.0 - 80.0) + 1.5
        )
        else "LEGACY_STATIC_260W"
    )
    promote_conformal = recommended_band_mode == "CONFORMAL_ADAPTIVE"

    # Promote validated conformal bands to active primary fields while retaining legacy audit columns
    for r in oos_rows:
        r["legacy_p10_pct"] = r["p10_pct"]
        r["legacy_p90_pct"] = r["p90_pct"]
        r["legacy_in_p10_p90"] = r["in_p10_p90"]
        r["band_mode"] = recommended_band_mode
        if promote_conformal:
            r["p10_pct"] = r["conformal_p10_pct"]
            r["p90_pct"] = r["conformal_p90_pct"]
            r["in_p10_p90"] = r["in_conformal_p10_p90"]

    if latest_live is not None:
        latest_live["legacy_p10_pct"] = latest_live["p10_pct"]
        latest_live["legacy_p90_pct"] = latest_live["p90_pct"]
        latest_live["legacy_p10_price"] = latest_live["p10_price"]
        latest_live["legacy_p90_price"] = latest_live["p90_price"]
        latest_live["band_mode"] = recommended_band_mode
        if promote_conformal:
            latest_live["p10_pct"] = latest_live["conformal_p10_pct"]
            latest_live["p90_pct"] = latest_live["conformal_p90_pct"]
            latest_live["p10_price"] = latest_live["conformal_p10_price"]
            latest_live["p90_price"] = latest_live["conformal_p90_price"]

    # Last 26 matured weeks for instant Predicted vs Actual verification
    recent_26 = [
        {k: v for k, v in r.items() if not k.startswith("_")}
        for r in reversed(tail26)
    ]

    # Break / shock onset metrics
    total_brk = break_hits + break_misses + break_fa + break_tn
    prec = break_hits / max(1, break_hits + break_fa) if (break_hits + break_fa) > 0 else 0.0
    rec = break_hits / max(1, break_hits + break_misses) if (break_hits + break_misses) > 0 else 0.0
    fa_rate = break_fa / max(1, break_fa + break_tn) if (break_fa + break_tn) > 0 else 0.0
    base_rate = (break_hits + break_misses) / max(1, total_brk) if total_brk > 0 else 0.0

    status, status_ar = classify_horizon(oos_skill, medae_skill, cw_p, dm_p, dir_acc)
    active_cov_pct = round((cov_conf if promote_conformal else cov) * 100.0, 1)

    return {
        "lead_weeks": h_weeks,
        "target_mode": target_mode,
        "n_oos_weeks": len(oos_rows),
        "oos_range": f"{oos_rows[0]['as_of_date']}..{oos_rows[-1]['target_date']}",
        "oos_skill": round(oos_skill, 5),
        "medae_skill": round(medae_skill, 5),
        "mae_pct": round(mae_c, 2),
        "baseline_mae_pct": round(mae_b, 2),
        "dir_acc": round(dir_acc, 4),
        "baseline_dir_acc": round(base_dir, 4),
        "dir_lift": round(dir_acc - base_dir, 4),
        "cw_nw_hac_t": round(cw_t, 4),
        "cw_p_value": round(cw_p, 5),
        "dm_nw_hac_t": round(dm_t, 4),
        "dm_p_value": round(dm_p, 5),
        "active_band_mode": recommended_band_mode,
        "p10_p90_coverage_pct": active_cov_pct,
        "legacy_p10_p90_coverage_pct": round(cov * 100.0, 1),
        "conformal_calibration": {
            "method": "VOL_SCALED_SPLIT_CONFORMAL_104W_RMS12W",
            "target_coverage_pct": 80.0,
            "full_oos_raw_cov_pct": round(cov * 100.0, 1),
            "full_oos_conformal_cov_pct": round(cov_conf * 100.0, 1),
            "full_oos_raw_winkler_pct": round(wink_raw_mean, 2),
            "full_oos_conformal_winkler_pct": round(wink_conf_mean, 2),
            "full_oos_raw_width_pct": round(width_raw_mean, 2),
            "full_oos_conformal_width_pct": round(width_conf_mean, 2),
            "recent_26w_raw_cov_pct": round(cov_raw_26 * 100.0, 1),
            "recent_26w_conformal_cov_pct": round(cov_conf_26 * 100.0, 1),
            "recent_26w_raw_winkler_pct": round(wink_raw_26, 2),
            "recent_26w_conformal_winkler_pct": round(wink_conf_26, 2),
            "winkler_improved_full_oos": bool(wink_conf_mean < wink_raw_mean),
            "winkler_improved_recent_26w": bool(wink_conf_26 < wink_raw_26),
            "recommended_band_mode": recommended_band_mode,
            "promoted_to_active": promote_conformal,
        },
        "status": status,
        "status_ar": status_ar,
        "live_forward": latest_live,
        "break_onset_eval": (
            {
                "events_total": total_brk,
                "hits": break_hits,
                "misses": break_misses,
                "false_alarms": break_fa,
                "true_negatives": break_tn,
                "precision_pct": round(prec * 100.0, 1),
                "recall_pct": round(rec * 100.0, 1),
                "false_alarm_rate_pct": round(fa_rate * 100.0, 1),
                "base_shock_rate_pct": round(base_rate * 100.0, 1),
            }
            if target_mode == "return"
            else None
        ),
        "recent_26w_matured": recent_26,
    }


def compute_cross_series_transmission(
    fridays: list[datetime.date],
    weekly_series: dict[str, list[float | None]],
) -> list[dict]:
    """
    Measure causal lagged cross-series stress transmission (no guessing future events):
    does a 1w change in Driver(t) correlate with and predict Target(t+lag) at lag in [1,2,4,12] weeks?
    """
    pairs = [
        ("brent", "vix", "نفط برنت ← مؤشر التقلب VIX", "Brent_to_VIX", False),
        ("brent", "sp500", "نفط برنت ← مؤشر S&P 500", "Brent_to_SP500", False),
        ("brent", "hh_gas", "نفط برنت ← الغاز الطبيعي Henry Hub", "Brent_to_HHGas", False),
        ("vix", "sp500", "التقلب VIX ← مؤشر S&P 500", "VIX_to_SP500", True),
        ("vix", "gold", "التقلب VIX ← الذهب Gold", "VIX_to_Gold", True),
        ("baa10y", "sp500", "هامش الائتمان BAA10Y ← مؤشر S&P 500", "BAA10Y_to_SP500", True),
    ]
    n = len(fridays)
    results: list[dict] = []

    def _chg(arr: list[float | None], t: int, is_level: bool) -> float | None:
        if t < 1 or arr[t] is None or arr[t - 1] is None:
            return None
        if is_level:
            return float(arr[t]) - float(arr[t - 1])
        if arr[t] <= 0 or arr[t - 1] <= 0:
            return None
        return math.log(arr[t]) - math.log(arr[t - 1])

    for drv, tgt, label_ar, pair_id, drv_is_diff in pairs:
        da = weekly_series[drv]
        ta = weekly_series[tgt]
        tgt_is_diff = tgt in ("vix", "baa10y", "t10y2y", "nfci")
        lag_stats = []
        best = None
        for lw in HORIZONS_WEEKS:
            xs, ys = [], []
            for t in range(1, n - lw):
                if fridays[t] < datetime.date(2005, 1, 1):
                    continue
                x = _chg(da, t, drv_is_diff)
                if ta[t] is None or ta[t + lw] is None:
                    continue
                y = (float(ta[t + lw]) - float(ta[t])) if tgt_is_diff else (
                    math.log(ta[t + lw]) - math.log(ta[t]) if ta[t] > 0 and ta[t + lw] > 0 else None
                )
                if x is not None and y is not None and math.isfinite(x) and math.isfinite(y):
                    xs.append(x)
                    ys.append(y)
            if len(xs) < 60:
                continue
            mx, my = sum(xs) / len(xs), sum(ys) / len(ys)
            num = sum((a - mx) * (b - my) for a, b in zip(xs, ys))
            den = math.sqrt(sum((a - mx) ** 2 for a in xs) * sum((b - my) ** 2 for b in ys))
            corr = num / den if den > 1e-12 else 0.0
            tstat = corr * math.sqrt(max(1, len(xs) - 2) / max(1e-8, 1.0 - corr * corr))
            # Directional shock transmission (when driver jumped > 1 sd, % target moved in corr sign)
            sd_x = math.sqrt(sum((a - mx) ** 2 for a in xs) / max(1, len(xs) - 1))
            sign_c = 1.0 if corr >= 0 else -1.0
            shock_hits = [
                1 for a, b in zip(xs, ys) if abs(a - mx) >= 1.5 * sd_x and (b * sign_c > 0)
            ]
            shock_tot = sum(1 for a in xs if abs(a - mx) >= 1.5 * sd_x)
            hit_pct = (len(shock_hits) / shock_tot * 100.0) if shock_tot > 0 else 50.0
            stat = {
                "lag_weeks": lw,
                "n_pairs": len(xs),
                "corr": round(corr, 4),
                "t_stat": round(tstat, 2),
                "shock_count": shock_tot,
                "shock_follow_through_pct": round(hit_pct, 1),
            }
            lag_stats.append(stat)
            if best is None or abs(stat["corr"]) > abs(best["corr"]):
                best = stat

        if best:
            results.append({
                "pair_id": pair_id,
                "driver": drv,
                "target": tgt,
                "label_ar": label_ar,
                "optimal_lag_weeks": best["lag_weeks"],
                "best_corr": best["corr"],
                "best_t_stat": best["t_stat"],
                "shock_follow_through_pct": best["shock_follow_through_pct"],
                "signal_strength": (
                    "STRONG" if abs(best["t_stat"]) >= 2.6 else "MODERATE" if abs(best["t_stat"]) >= 1.8 else "WEAK"
                ),
                "lags": lag_stats,
            })
    return results


def build_three_linked_ledgers(
    short_payload: dict,
    replay_24m: dict | None,
    btf: dict | None,
    fred_man: dict,
    wb_man: dict,
) -> dict:
    """
    Construct the 3 linked ledgers explicitly requested by the user's Predictive Validity model:
      1. Prediction Ledger (T0 frozen forecast records, version + SHA-256)
      2. Observation Ledger (observed value + published_at + first_seen_at + revision tracking)
      3. Verification Ledger (matched prediction_id -> observation_id + error / hit / beat baseline)
    """
    now_iso = utc_now_iso()
    pred_ledger: list[dict] = []
    obs_ledger: list[dict] = []
    ver_ledger: list[dict] = []

    fred_pub = str(fred_man.get("published_at") or now_iso)
    fred_ing = str(fred_man.get("ingested_at") or now_iso)
    fred_sha = str(fred_man.get("raw_sha256") or "")[:16]
    wb_pub = str(wb_man.get("published_at") or now_iso)
    wb_ing = str(wb_man.get("ingested_at") or now_iso)
    wb_sha = str(wb_man.get("raw_sha256") or "")[:16]

    # Persistent append-only Observation Ledger vintage history (true revision tracking)
    vintage_hist_path = OUT_DIR / "observation_vintages_history.json"
    vintage_hist: dict[str, dict] = {}
    if vintage_hist_path.exists():
        try:
            loaded_vh = json.loads(vintage_hist_path.read_text(encoding="utf-8"))
            if isinstance(loaded_vh, dict):
                vintage_hist = loaded_vh
        except Exception:
            vintage_hist = {}

    def record_observation_with_revision(
        oid: str,
        series_id: str,
        target_period: str,
        observed_val: float | None,
        published_at: str,
        first_seen_at: str,
        source_sha: str,
    ) -> dict:
        existing = vintage_hist.get(oid)
        if existing is None:
            entry = {
                "observation_id": oid,
                "series_id": series_id,
                "target_period": target_period,
                "first_release_value": observed_val,
                "latest_revised_value": observed_val,
                "revision_detected": False,
                "revision_delta": 0.0,
                "published_at": published_at,
                "first_seen_at": first_seen_at,
                "last_checked_at": now_iso,
                "source_vintage_sha256": source_sha,
                "vintages_seen": [
                    {
                        "value": observed_val,
                        "seen_at": first_seen_at,
                        "source_sha256": source_sha,
                    }
                ],
            }
            vintage_hist[oid] = entry
            return entry
        first_val = existing.get("first_release_value")
        rev_detected = False
        rev_delta = 0.0
        if first_val is not None and observed_val is not None:
            rev_delta = round(float(observed_val) - float(first_val), 6)
            rev_detected = abs(rev_delta) > 1e-6
        seen_list = list(existing.get("vintages_seen") or [])
        if observed_val is not None and (not seen_list or seen_list[-1].get("value") != observed_val or seen_list[-1].get("source_sha256") != source_sha):
            seen_list.append({
                "value": observed_val,
                "seen_at": now_iso,
                "source_sha256": source_sha,
            })
        updated = {
            **existing,
            "latest_revised_value": observed_val,
            "revision_detected": bool(existing.get("revision_detected")) or rev_detected,
            "revision_delta": rev_delta,
            "last_checked_at": now_iso,
            "source_vintage_sha256": source_sha,
            "vintages_seen": seen_list[-12:],
        }
        vintage_hist[oid] = updated
        return updated

    # A. Short-horizon live forward predictions (awaiting observation maturation)
    for asset_id, asset_obj in (short_payload.get("assets") or {}).items():
        for h_key, h_obj in (asset_obj.get("return_horizons") or {}).items():
            lf = h_obj.get("live_forward") or {}
            if not lf.get("target_date"):
                continue
            pid = f"PRED:SH:{asset_id}:{h_key}:{lf['as_of_date']}->{lf['target_date']}"
            pred_ledger.append({
                "prediction_id": pid,
                "issued_at_t0": short_payload["generated_at"],
                "engine_version": ENGINE_VERSION,
                "prediction_type": "NUMERIC_AND_DIRECTION",
                "series": asset_obj["label_ar"],
                "series_id": asset_id,
                "horizon": h_key,
                "as_of_period": lf["as_of_date"],
                "target_period": lf["target_date"],
                "predicted_value": lf["projected_price"],
                "predicted_pct": lf["predicted_pct"],
                "baseline_pct": lf["baseline_pct"],
                "prob_up": lf["prob_up"],
                "governance_status": h_obj["status"],
                "inputs_sha256": fred_sha,
            })
            ver_ledger.append({
                "prediction_id": pid,
                "observation_id": None,
                "status": "AWAITING_MATURATION",
                "series": asset_obj["label_ar"],
                "horizon": h_key,
                "target_period": lf["target_date"],
                "predicted_price": lf["projected_price"],
                "actual_first_release_price": None,
                "abs_err_pct": None,
                "direction_correct": None,
                "beat_baseline": None,
                "in_p10_p90": None,
                "legacy_in_p10_p90": None,
                "band_mode": lf.get("band_mode") or h_obj.get("active_band_mode") or "LEGACY_STATIC_260W",
                "revision_note": None,
            })

        # B. Recent 12 matured weeks for Brent + S&P 500 + Gold + HH Gas (2w + 4w snapshots)
        for h_key in ("2w", "4w"):
            h_obj = (asset_obj.get("return_horizons") or {}).get(h_key) or {}
            for row in (h_obj.get("recent_26w_matured") or [])[:6]:
                pid = f"PRED:WF:{asset_id}:{h_key}:{row['as_of_date']}->{row['target_date']}"
                oid = f"OBS:FRED_YAHOO:{asset_id}:{row['target_date']}"
                pred_ledger.append({
                    "prediction_id": pid,
                    "issued_at_t0": f"{row['as_of_date']}T21:00:00Z",
                    "engine_version": ENGINE_VERSION,
                    "prediction_type": "NUMERIC_AND_DIRECTION",
                    "series": asset_obj["label_ar"],
                    "series_id": asset_id,
                    "horizon": h_key,
                    "as_of_period": row["as_of_date"],
                    "target_period": row["target_date"],
                    "predicted_value": row["projected_price"],
                    "predicted_pct": row["predicted_pct"],
                    "baseline_pct": row["baseline_pct"],
                    "prob_up": row["prob_up"],
                    "governance_status": h_obj.get("status"),
                    "inputs_sha256": fred_sha,
                })
                obs_entry = record_observation_with_revision(
                    oid=oid,
                    series_id=asset_id,
                    target_period=row["target_date"],
                    observed_val=row["actual_price"],
                    published_at=f"{row['target_date']}T22:00:00Z",
                    first_seen_at=fred_ing,
                    source_sha=fred_sha,
                )
                obs_ledger.append(obs_entry)
                ver_ledger.append({
                    "prediction_id": pid,
                    "observation_id": oid,
                    "status": "MATURED",
                    "series": asset_obj["label_ar"],
                    "horizon": h_key,
                    "target_period": row["target_date"],
                    "predicted_price": row["projected_price"],
                    "actual_first_release_price": obs_entry["first_release_value"],
                    "abs_err_pct": row["abs_err_pct"],
                    "direction_correct": row["direction_correct"],
                    "beat_baseline": row["beat_baseline"],
                    "in_p10_p90": row["in_p10_p90"],
                    "legacy_in_p10_p90": row.get("legacy_in_p10_p90", row["in_p10_p90"]),
                    "band_mode": row.get("band_mode") or h_obj.get("active_band_mode") or "LEGACY_STATIC_260W",
                    "revision_note": (
                        f"رُصدت مراجعة لاحقة ({obs_entry['revision_delta']:+.4f}) — التقييم مجمّد على أول إصدار"
                        if obs_entry["revision_detected"]
                        else "قيمة أول إصدار محفوظة (لا مراجعة مرصودة حتى الآن)"
                    ),
                })

    # C. Monthly 6-9m pending live forward entries (from live_break_to_forecast)
    if btf:
        dw = btf.get("decision_window")
        asof = btf.get("as_of_reference_period")
        b_sha = str((btf.get("stage3_gate_audit") or {}).get("input_vintages_sha256") or "")[:16]
        for b in btf.get("stage2_conditional_forecasts") or []:
            c_name = b.get("target") or b.get("bridge_id")
            spot = b.get("spot_usd_mt")
            for h_key in ("L6", "L9"):
                hd = b.get(h_key) or {}
                t_ym = hd.get("target_month")
                if not t_ym or spot is None or hd.get("causal_linear_pct") is None:
                    continue
                proj = round(float(spot) * (1.0 + float(hd["causal_linear_pct"]) / 100.0), 2)
                pid = f"PRED:M:{b.get('bridge_id')}:{h_key}:{dw}->{t_ym}"
                pred_ledger.append({
                    "prediction_id": pid,
                    "issued_at_t0": btf.get("generated_at"),
                    "engine_version": "cdc-chaos-monthly-stage4-v3",
                    "prediction_type": "NUMERIC_AND_TAIL_RANGE",
                    "series": c_name,
                    "series_id": b.get("bridge_id"),
                    "horizon": h_key,
                    "as_of_period": asof,
                    "target_period": t_ym,
                    "predicted_value": proj,
                    "predicted_pct": hd.get("causal_linear_pct"),
                    "baseline_pct": hd.get("baseline_pct"),
                    "prob_up": hd.get("prob_up"),
                    "governance_status": b.get(f"{h_key}_status") or b.get("status"),
                    "inputs_sha256": b_sha,
                })
                ver_ledger.append({
                    "prediction_id": pid,
                    "observation_id": None,
                    "status": "AWAITING_MATURATION",
                    "series": c_name,
                    "horizon": h_key,
                    "target_period": t_ym,
                    "predicted_price": proj,
                    "actual_first_release_price": None,
                    "abs_err_pct": None,
                    "direction_correct": None,
                    "beat_baseline": None,
                    "in_p10_p90": None,
                    "revision_note": f"نشر البنك الدولي متاح بعد {t_ym}",
                })

    # D. Sample recent matured monthly replay observations into ALL 3 linked ledgers (1-to-1 parity)
    if replay_24m:
        for row in (replay_24m.get("evaluations") or [])[:16]:
            pid = f"PRED:R24:{row['commodity']}:{row['horizon']}:{row['decision_window']}->{row['target_month']}"
            oid = f"OBS:WB_PINK:{row['commodity']}:{row['target_month']}"
            pred_ledger.append({
                "prediction_id": pid,
                "issued_at_t0": f"{row['decision_window']}-01T00:00:00Z",
                "engine_version": "cdc-chaos-monthly-replay-24m",
                "prediction_type": "NUMERIC_AND_DIRECTION",
                "series": row["commodity"],
                "series_id": row["commodity"],
                "horizon": row["horizon"],
                "as_of_period": row.get("as_of_reference_period") or row["decision_window"],
                "target_period": row["target_month"],
                "predicted_value": row["projected_price_usd_mt"],
                "predicted_pct": row.get("causal_linear_pct"),
                "baseline_pct": row.get("baseline_pct"),
                "prob_up": row.get("prob_up"),
                "governance_status": row.get("governance_tier") or "REPLAY_24M",
                "inputs_sha256": wb_sha,
            })
            obs_entry = record_observation_with_revision(
                oid=oid,
                series_id=row["commodity"],
                target_period=row["target_month"],
                observed_val=row["actual_price_usd_mt"],
                published_at=wb_pub,
                first_seen_at=wb_ing,
                source_sha=wb_sha,
            )
            obs_ledger.append(obs_entry)
            ver_ledger.append({
                "prediction_id": pid,
                "observation_id": oid,
                "status": "MATURED",
                "series": row["commodity"],
                "horizon": row["horizon"],
                "target_period": row["target_month"],
                "predicted_price": row["projected_price_usd_mt"],
                "actual_first_release_price": obs_entry["first_release_value"],
                "abs_err_pct": row["causal_abs_err_pct"],
                "direction_correct": row["direction_correct"],
                "beat_baseline": row["beat_baseline_mae"],
                "in_p10_p90": row["in_d1_p10_p90"],
                "revision_note": (
                    f"رُصدت مراجعة لاحقة ({obs_entry['revision_delta']:+.4f}) — التقييم مجمّد على أول إصدار"
                    if obs_entry["revision_detected"]
                    else "قراءة البنك الدولي الموثقة (غير مستكملة)"
                ),
            })

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    vintage_hist_path.write_text(
        json.dumps(vintage_hist, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    revisions_detected = sum(1 for o in obs_ledger if o.get("revision_detected"))
    return {
        "schema_version": "cdc-chaos-three-ledgers-v2",
        "generated_at": now_iso,
        "is_imputed": False,
        "revision_policy": "FIRST_RELEASE_SCORED_SEPARATE_REVISION_TRACKING",
        "parity_ok": len(pred_ledger) == len(ver_ledger),
        "counts": {
            "prediction_ledger": len(pred_ledger),
            "observation_ledger": len(obs_ledger),
            "verification_ledger": len(ver_ledger),
            "matured_verified": sum(1 for r in ver_ledger if r["status"] == "MATURED"),
            "awaiting_maturation": sum(1 for r in ver_ledger if r["status"] == "AWAITING_MATURATION"),
            "revisions_detected": revisions_detected,
        },
        "prediction_ledger": pred_ledger,
        "observation_ledger": obs_ledger,
        "verification_ledger": ver_ledger,
    }


def run_short_horizon_engine() -> dict:
    fred_dir = rbf.find_latest_live_dir(
        "fred",
        ["fred_DCOILBRENTEU.csv", "fred_DHHNGSP.csv", "fred_VIXCLS.csv", "fred_T10Y2Y.csv", "fred_BAA10Y.csv", "fred_NFCI.csv", "fred_ICSA.csv"],
    )
    if fred_dir is None:
        raise FileNotFoundError("No live FRED vintage directory found.")

    wb_dir = rbf.find_latest_live_dir("wb_pink_sheet", ["CMO-Historical-Data-Monthly.xlsx"])
    fred_man = json.loads((fred_dir / "snapshot.json").read_text(encoding="utf-8")) if (fred_dir / "snapshot.json").exists() else {}
    wb_man = json.loads((wb_dir / "snapshot.json").read_text(encoding="utf-8")) if wb_dir and (wb_dir / "snapshot.json").exists() else {}

    brent_raw = parse_fred_csv(fred_dir / "fred_DCOILBRENTEU.csv")
    hh_raw = parse_fred_csv(fred_dir / "fred_DHHNGSP.csv")
    vix_raw = parse_fred_csv(fred_dir / "fred_VIXCLS.csv")
    t10y2y_raw = parse_fred_csv(fred_dir / "fred_T10Y2Y.csv")
    baa_raw = parse_fred_csv(fred_dir / "fred_BAA10Y.csv")
    nfci_raw = parse_fred_csv(fred_dir / "fred_NFCI.csv")
    icsa_raw = parse_fred_csv(fred_dir / "fred_ICSA.csv")
    gold_raw = parse_yahoo_json(fred_dir / "yahoo_gold.json")
    gspc_raw = parse_yahoo_json(fred_dir / "yahoo_gspc.json")

    # Weekly Friday grid from 2000-01-07 through latest available Friday <= max obs date
    max_dt = max(
        brent_raw[-1][0] if brent_raw else datetime.date(2000, 1, 7),
        hh_raw[-1][0] if hh_raw else datetime.date(2000, 1, 7),
        vix_raw[-1][0] if vix_raw else datetime.date(2000, 1, 7),
        gold_raw[-1][0] if gold_raw else datetime.date(2000, 1, 7),
        gspc_raw[-1][0] if gspc_raw else datetime.date(2000, 1, 7),
    )
    # Snap down to Friday (weekday=4)
    days_back = (max_dt.weekday() - 4) % 7
    last_fri = max_dt - datetime.timedelta(days=days_back)
    start_fri = datetime.date(2000, 1, 7)
    fridays: list[datetime.date] = []
    cur = start_fri
    while cur <= last_fri:
        fridays.append(cur)
        cur += datetime.timedelta(days=7)

    w = {
        "brent": build_weekly_friday_map(brent_raw, fridays, "mean_7d"),
        "hh_gas": build_weekly_friday_map(hh_raw, fridays, "mean_7d"),
        "gold": build_weekly_friday_map(gold_raw, fridays, "last_le"),
        "sp500": build_weekly_friday_map(gspc_raw, fridays, "last_le"),
        "vix": build_weekly_friday_map(vix_raw, fridays, "last_le"),
        "t10y2y": build_weekly_friday_map(t10y2y_raw, fridays, "last_le"),
        "baa10y": build_weekly_friday_map(baa_raw, fridays, "last_le"),
        "nfci": build_weekly_friday_map(nfci_raw, fridays, "last_le"),
        "icsa": build_weekly_friday_map(icsa_raw, fridays, "last_le"),
    }

    # Load live two-platform news/policy indicator catalysts
    intel_path = OUT_DIR / "policy_news_live_intel.json"
    intel = json.loads(intel_path.read_text(encoding="utf-8")) if intel_path.exists() else {}
    ind_trans = intel.get("indicator_transmission") or {}

    # Load repaired GDELT weekly Brent result for marginal news value-added evidence
    repaired_path = OUT_DIR / "policy_news_repaired_diagnostic.json"
    repaired = json.loads(repaired_path.read_text(encoding="utf-8")) if repaired_path.exists() else {}
    gdelt_brent_wk = {
        f"{x['lead_weeks']}w": x
        for x in ((repaired.get("repaired_results") or {}).get("gdelt_weekly_norm_ridge_vs_fred") or [])
        if x.get("target") == "brent"
    }

    asset_specs = [
        ("brent", "نفط برنت (Brent Crude)", "DCOILBRENTEU", "USD/bbl", "Brent_Oil"),
        ("hh_gas", "الغاز الطبيعي (Henry Hub)", "DHHNGSP", "USD/mmBtu", "Henry_Hub_Gas"),
        ("gold", "الذهب (Gold Futures)", "GC=F (Yahoo)", "USD/oz", "Gold"),
        ("sp500", "مؤشر S&P 500", "^GSPC (Yahoo)", "pts", "SP500_VIX"),
    ]

    n = len(fridays)
    assets_out: dict[str, dict] = {}
    summary_rows: list[dict] = []

    def _logret(arr: list[float | None], t: int, lag: int) -> float | None:
        if t < lag or arr[t] is None or arr[t - lag] is None or arr[t] <= 0 or arr[t - lag] <= 0:
            return None
        return math.log(arr[t]) - math.log(arr[t - lag])

    for aid, label_ar, series_code, unit, intel_key in asset_specs:
        sa = w[aid]
        base_feats: list[list[float] | None] = [None] * n
        full_feats: list[list[float] | None] = [None] * n
        vol_base_feats: list[list[float] | None] = [None] * n
        vol_full_feats: list[list[float] | None] = [None] * n

        for t in range(52, n):
            r1 = _logret(sa, t, 1)
            r4 = _logret(sa, t, 4)
            r12 = _logret(sa, t, 12)
            if r1 is None or r4 is None or r12 is None:
                continue
            doy = fridays[t].timetuple().tm_yday
            ang = 2.0 * math.pi * doy / 365.25
            xb = [1.0, math.sin(ang), math.cos(ang), r1, r4, r12]

            zvix = zscore_trailing(w["vix"], t, 52)
            dvix = (w["vix"][t] - w["vix"][t - 1]) / 10.0 if w["vix"][t] is not None and w["vix"][t - 1] is not None else 0.0
            zt10 = zscore_trailing(w["t10y2y"], t, 52)
            zbaa = zscore_trailing(w["baa10y"], t, 52)
            znfci = zscore_trailing(w["nfci"], t, 52)
            zicsa = zscore_trailing(w["icsa"], t, 52)
            # Cross-asset momentum
            other_m = []
            for ok in ("brent", "hh_gas", "gold", "sp500"):
                if ok != aid:
                    om1 = _logret(w[ok], t, 1)
                    om4 = _logret(w[ok], t, 4)
                    other_m.append(om1 if om1 is not None else 0.0)
                    other_m.append(om4 if om4 is not None else 0.0)

            xf = xb + [zvix, dvix, zt10, zbaa, znfci, zicsa] + other_m
            base_feats[t] = xb
            full_feats[t] = xf

            abs_r1 = abs(r1)
            abs_r4 = abs(r4) / 2.0
            vol_base_feats[t] = [1.0, abs_r1, abs_r4, math.sin(ang), math.cos(ang)]
            vol_full_feats[t] = [1.0, abs_r1, abs_r4, math.sin(ang), math.cos(ang), zvix, max(0.0, dvix), abs(zbaa), max(0.0, znfci)]

        ret_horizons: dict[str, dict] = {}
        vol_horizons: dict[str, dict] = {}
        for lw in HORIZONS_WEEKS:
            h_key = f"{lw}w"
            r_eval = _incremental_ridge_eval(
                fridays, sa, base_feats, full_feats, lw, target_mode="return", ridge_b=2.0, ridge_f=45.0
            )
            ret_horizons[h_key] = r_eval
            if lw in (1, 2, 4):
                v_eval = _incremental_ridge_eval(
                    fridays, sa, vol_base_feats, vol_full_feats, lw, target_mode="abs_return", ridge_b=2.0, ridge_f=30.0
                )
                # Strip duplicate recent_26w for vol to keep payload lean
                v_eval.pop("recent_26w_matured", None)
                vol_horizons[h_key] = v_eval

            summary_rows.append({
                "asset_id": aid,
                "label_ar": label_ar,
                "unit": unit,
                "horizon": h_key,
                "lead_weeks": lw,
                "spot_price": (r_eval.get("live_forward") or {}).get("spot_price"),
                "projected_price": (r_eval.get("live_forward") or {}).get("projected_price"),
                "predicted_pct": (r_eval.get("live_forward") or {}).get("predicted_pct"),
                "target_date": (r_eval.get("live_forward") or {}).get("target_date"),
                "oos_skill": r_eval.get("oos_skill"),
                "medae_skill": r_eval.get("medae_skill"),
                "dir_acc": r_eval.get("dir_acc"),
                "cw_nw_hac_t": r_eval.get("cw_nw_hac_t"),
                "dm_nw_hac_t": r_eval.get("dm_nw_hac_t"),
                "cw_p_value": r_eval.get("cw_p_value"),
                "dm_p_value": r_eval.get("dm_p_value"),
                "status": r_eval.get("status"),
                "status_ar": r_eval.get("status_ar"),
                "news_gdelt_norm_overlay": (
                    gdelt_brent_wk.get(h_key) if aid == "brent" and h_key in gdelt_brent_wk else None
                ),
            })

        # Latest non-null actual date & spot price for exact transparency
        last_obs_idx = max((i for i, v in enumerate(sa) if v is not None), default=None)
        assets_out[aid] = {
            "asset_id": aid,
            "label_ar": label_ar,
            "series_code": series_code,
            "unit": unit,
            "latest_friday": fridays[last_obs_idx].isoformat() if last_obs_idx is not None else None,
            "spot_price": round(float(sa[last_obs_idx]), 2) if last_obs_idx is not None and sa[last_obs_idx] is not None else None,
            "news_policy_catalyst": ind_trans.get(intel_key),
            "return_horizons": ret_horizons,
            "volatility_horizons": vol_horizons,
        }

    cross_tx = compute_cross_series_transmission(fridays, w)

    payload = {
        "schema_version": "cdc-chaos-short-horizon-v1",
        "engine_version": ENGINE_VERSION,
        "generated_at": utc_now_iso(),
        "is_imputed": False,
        "vintage_source": {
            "fred_dir": fred_dir.name,
            "vintage_id": fred_man.get("vintage_id"),
            "raw_sha256": fred_man.get("raw_sha256"),
            "published_at": fred_man.get("published_at"),
            "ingested_at": fred_man.get("ingested_at"),
            "latest_friday": last_fri.isoformat(),
        },
        "summary_counts": {
            "total_return_horizons": len(summary_rows),
            "approved_count": sum(1 for r in summary_rows if r["status"] == "APPROVED_SHORT_TACTICAL"),
            "watchlist_count": sum(1 for r in summary_rows if r["status"] == "WATCHLIST"),
            "killed_no_edge_count": sum(1 for r in summary_rows if r["status"] == "NO_EDGE_RETURN_KILLED"),
            "volatility_pass_count": sum(
                1
                for a in assets_out.values()
                for v in (a.get("volatility_horizons") or {}).values()
                if v.get("oos_skill", -1) > 0 and v.get("cw_p_value", 1) < 0.05 and v.get("dm_p_value", 1) < 0.05
            ),
        },
        "summary_matrix": summary_rows,
        "assets": assets_out,
        "cross_series_transmission": cross_tx,
    }

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    (OUT_DIR / "short_horizon_forecast.json").write_text(
        json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )

    replay_p = OUT_DIR / "d3_rolling_24m_replay.json"
    replay_24m = json.loads(replay_p.read_text(encoding="utf-8")) if replay_p.exists() else None
    btf_p = OUT_DIR / "live_break_to_forecast.json"
    btf = json.loads(btf_p.read_text(encoding="utf-8")) if btf_p.exists() else None

    ledgers = build_three_linked_ledgers(payload, replay_24m, btf, fred_man, wb_man)
    (OUT_DIR / "predictive_validity_ledgers.json").write_text(
        json.dumps(ledgers, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )

    print(json.dumps({
        "latest_friday": last_fri.isoformat(),
        "counts": payload["summary_counts"],
        "ledgers": ledgers["counts"],
        "brent_2w": {
            "oos": assets_out["brent"]["return_horizons"]["2w"]["oos_skill"],
            "cw_t": assets_out["brent"]["return_horizons"]["2w"]["cw_nw_hac_t"],
            "dm_t": assets_out["brent"]["return_horizons"]["2w"]["dm_nw_hac_t"],
            "status": assets_out["brent"]["return_horizons"]["2w"]["status"],
            "live": assets_out["brent"]["return_horizons"]["2w"]["live_forward"],
        },
        "brent_4w": {
            "oos": assets_out["brent"]["return_horizons"]["4w"]["oos_skill"],
            "cw_t": assets_out["brent"]["return_horizons"]["4w"]["cw_nw_hac_t"],
            "dm_t": assets_out["brent"]["return_horizons"]["4w"]["dm_nw_hac_t"],
            "status": assets_out["brent"]["return_horizons"]["4w"]["status"],
        },
    }, indent=2))
    return payload


if __name__ == "__main__":
    run_short_horizon_engine()
