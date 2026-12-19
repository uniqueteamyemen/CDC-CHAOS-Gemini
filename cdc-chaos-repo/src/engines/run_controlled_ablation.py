#!/usr/bin/env python3
"""
CDC-CHAOS Stage 4 — Controlled Layer-by-Layer Ablation, Selective Pruning & Lag Selection (v2)
Pure Python 3 stdlib only (zero pip packages).

Compares 7 strictly causal expanding-window models on IDENTICAL calendar dates, targets,
min_train, and Ridge penalties:
  L0_BASELINE     : Trailing 12w volatility / own 1w+4w momentum only
  L1_HAR_RV       : + multi-horizon realized vol (rv1, rv4, rv12) / longer momentum (r12, r26)
  L2_IMPLIED_VOL  : + options-implied volatility (VIX, ^OVX, ^GVZ)
  L3_CROSS_ASSET  : + ALL 7 FX/rates/credit features (dense benchmark)
  L4_SPECIALISTS  : + ALL 4 external specialists (dense benchmark)
  L5_SELECTIVE    : Noise-pruned sparse model — picks best core (L1 vs L2) on train only,
                    then admits at most 2 external features with |t| >= 2.0 on core residuals
                    (strict active-window mask, zero fill prohibited, re-screened every 8w)
  L6_LAG_SELECTED : Automated causal lag selection — tests lags {0, 1, 2, 4} weeks per
                    external feature strictly inside train, picks best lag per feature, and
                    admits at most 2 (feature, lag) pairs with stricter multiple-testing |t| >= 2.2

Explicitly isolates Brent spot (FRED DCOILBRENTEU) vs Brent futures (Yahoo BZ=F).
Exports full last-52-week numeric audit trails and live latest forward forecasts.

Outputs:
  - runs/stage4/controlled_ablation_report.json
"""

from __future__ import annotations

import datetime
import json
import math
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
ENSO_BRIDGE_DIR = REPO_ROOT / "src" / "bridges" / "enso_palm_oil"
ENGINES_DIR = REPO_ROOT / "src" / "engines"
for d in (ENSO_BRIDGE_DIR, ENGINES_DIR):
    if str(d) not in sys.path:
        sys.path.insert(0, str(d))

import run_bridge as rb  # noqa: E402
import run_break_to_forecast as rbf  # noqa: E402
import external_specialists_adapter as esa  # noqa: E402

OUT_DIR = REPO_ROOT / "runs" / "stage4"
YAHOO_BM_DIR = REPO_ROOT / "runs" / "live_vintages" / "yahoo_benchmarks"
REPORT_PATH = OUT_DIR / "controlled_ablation_report.json"

SCHEMA_VERSION = "cdc-chaos-controlled-ablation-v2"
LAYER_ORDER = [
    ("L0_BASELINE", "L0 خط الأساس (تقلب/زخم محلي)"),
    ("L1_HAR_RV", "L1 + الذاكرة متعددة الآفاق (HAR-RV / Momentum)"),
    ("L2_IMPLIED_VOL", "L2 + التقلب الضمني للخيارات (VIX / OVX / GVZ)"),
    ("L3_CROSS_ASSET", "L3 + العملات والعوائد والائتمان (كامل 7 ميزات)"),
    ("L4_SPECIALISTS", "L4 + المؤشرات المتخصصة (كامل 4 ميزات)"),
    ("L5_SELECTIVE", "L5 الانتقاء الصارم (نواة مثلى + تقليم الضجيج)"),
    ("L6_LAG_SELECTED", "L6 التأخر الزمني الآلي (lags 0/1/2/4 أسابيع)"),
]
CANDIDATE_LAGS = (0, 1, 2, 4)


def utc_now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def zscore_rolling_masked(
    vals: list[float | None], win: int = 52, log_mode: bool = False
) -> tuple[list[float], list[bool]]:
    """Strictly causal rolling z-score returning explicit active/valid mask (no fake zero history)."""
    out: list[float] = []
    mask: list[bool] = []
    hist: list[float] = []
    for v in vals:
        if v is None or (log_mode and v <= 0):
            out.append(0.0)
            mask.append(False)
            continue
        x = math.log(v) if log_mode else float(v)
        if len(hist) >= 12:
            tail = hist[-win:]
            mu = sum(tail) / len(tail)
            sd = math.sqrt(sum((a - mu) ** 2 for a in tail) / len(tail))
            out.append(max(-3.5, min(3.5, (x - mu) / max(1e-5, sd))))
            mask.append(True)
        else:
            out.append(0.0)
            mask.append(False)
        hist.append(x)
    return out, mask


def zscore_rolling(vals: list[float | None], win: int = 52, log_mode: bool = False) -> list[float]:
    out, _ = zscore_rolling_masked(vals, win=win, log_mode=log_mode)
    return out


def log_ret_at(px: list[float | None], i: int, lag: int) -> float:
    if i - lag < 0:
        return 0.0
    a, b = px[i], px[i - lag]
    if a is None or b is None or a <= 0 or b <= 0:
        return 0.0
    return max(-0.5, min(0.5, math.log(a / b)))


def log_ret_valid(px: list[float | None], i: int, lag: int) -> bool:
    if i - lag < 0:
        return False
    a, b = px[i], px[i - lag]
    return a is not None and b is not None and a > 0 and b > 0


def rv_at(px: list[float | None], i: int, win: int) -> float:
    rs = []
    for k in range(max(1, i - win + 1), i + 1):
        if px[k] and px[k - 1] and px[k] > 0 and px[k - 1] > 0:
            rs.append(abs(math.log(px[k] / px[k - 1])))
    return (sum(rs) / len(rs)) if rs else 0.02


def fit_and_predict_ridge(
    X_rows: list[list[float]],
    y_rows: list[float],
    xt: list[float],
    lam: float,
) -> float:
    """Strictly causal standardized Ridge fit on matured rows only."""
    m = len(y_rows)
    d = len(xt)
    y_mean = sum(y_rows) / m
    if d == 1:
        return y_mean

    mu = [0.0] * d
    sd = [1.0] * d
    for j in range(1, d):
        s = 0.0
        s2 = 0.0
        for row in X_rows:
            v = row[j]
            s += v
            s2 += v * v
        mj = s / m
        var = max(1e-8, (s2 / m) - mj * mj)
        mu[j] = mj
        sd[j] = math.sqrt(var)

    A = [[0.0] * d for _ in range(d)]
    b = [0.0] * d
    A[0][0] = 1.0
    b[0] = y_mean

    # Center & standardize into z matrix for exact numerical stability
    inv_m = 1.0 / m
    lam_scaled = lam * inv_m
    for row, yi in zip(X_rows, y_rows):
        yc = yi - y_mean
        zs = [(row[j] - mu[j]) / sd[j] for j in range(1, d)]
        for r in range(d - 1):
            zr = zs[r]
            b[r + 1] += zr * yc
            ar = A[r + 1]
            for c in range(d - 1):
                ar[c + 1] += zr * zs[c]

    for r in range(1, d):
        b[r] *= inv_m
        ar = A[r]
        for c in range(1, d):
            ar[c] *= inv_m
        ar[r] += lam_scaled

    beta = esa.solve_ridge(A, b, 0.0)
    pred = beta[0]
    for j in range(1, d):
        pred += beta[j] * ((xt[j] - mu[j]) / sd[j])
    return pred


def pearson_tstat(xs: list[float], ys: list[float]) -> tuple[float, float]:
    """Returns (r, t_stat) for simple screening on training residuals."""
    n = len(xs)
    if n < 30:
        return 0.0, 0.0
    mx = sum(xs) / n
    my = sum(ys) / n
    num = 0.0
    dx2 = 0.0
    dy2 = 0.0
    for x, y in zip(xs, ys):
        dx = x - mx
        dy = y - my
        num += dx * dy
        dx2 += dx * dx
        dy2 += dy * dy
    den = math.sqrt(dx2 * dy2)
    if den < 1e-12:
        return 0.0, 0.0
    r = max(-0.99, min(0.99, num / den))
    t_val = r * math.sqrt(max(1, n - 2) / max(1e-6, 1.0 - r * r))
    return r, t_val


def finalize_metrics(
    dates: list[str],
    px: list[float | None],
    preds: list[float],
    errs: list[float],
    audit_rows: list[dict],
    live_pred: float | None,
    live_band_half: float | None,
    h_w: int,
    mode: str,
    prev_errors: list[float] | None,
    prev_preds: list[float] | None,
    baseline_errors: list[float] | None,
    baseline_preds: list[float] | None,
    extra: dict | None = None,
) -> dict:
    m = len(errs)
    mse = sum(e * e for e in errs) / max(1, m)
    mae = sum(abs(e) for e in errs) / max(1, m)
    rmse = math.sqrt(mse)

    vs_l0_r2 = vs_l0_dm_t = vs_l0_cw_t = 0.0
    if baseline_errors is not None and baseline_preds is not None and len(baseline_errors) == m:
        mse_0 = sum(e * e for e in baseline_errors) / max(1, m)
        vs_l0_r2 = (1.0 - mse / max(1e-12, mse_0)) * 100.0
        vs_l0_cw_t, _, vs_l0_dm_t, _ = esa.cw_dm_stats(
            baseline_errors, errs, baseline_preds, preds, max(2, h_w + 1)
        )

    delta_prev_r2 = delta_prev_dm_t = delta_prev_cw_t = 0.0
    if prev_errors is not None and prev_preds is not None and len(prev_errors) == m:
        mse_p = sum(e * e for e in prev_errors) / max(1, m)
        delta_prev_r2 = (1.0 - mse / max(1e-12, mse_p)) * 100.0
        delta_prev_cw_t, _, delta_prev_dm_t, _ = esa.cw_dm_stats(
            prev_errors, errs, prev_preds, preds, max(2, h_w + 1)
        )

    dir_acc = None
    if mode == "return" and m > 0:
        hits = sum(1 for i in range(m) if (preds[i] > 0) == ((preds[i] + errs[i]) > 0))
        dir_acc = round(100.0 * hits / m, 2)

    band_cov = None
    if audit_rows:
        band_cov = round(100.0 * sum(1 for r in audit_rows if r["in_band"]) / len(audit_rows), 1)

    p_last = px[-1]
    live_obj = None
    if live_pred is not None and p_last is not None:
        if mode == "return":
            live_obj = {
                "as_of_date": dates[-1],
                "target_date": (
                    datetime.date.fromisoformat(dates[-1]) + datetime.timedelta(days=7 * h_w)
                ).isoformat(),
                "spot_price": round(float(p_last), 2),
                "projected_price": round(float(p_last * math.exp(live_pred)), 2),
                "predicted_pct": round((math.exp(live_pred) - 1.0) * 100.0, 2),
                "band_low_price": round(
                    float(p_last * math.exp(live_pred - (live_band_half or 0.03))), 2
                ),
                "band_high_price": round(
                    float(p_last * math.exp(live_pred + (live_band_half or 0.03))), 2
                ),
            }
        else:
            live_obj = {
                "as_of_date": dates[-1],
                "target_date": (
                    datetime.date.fromisoformat(dates[-1]) + datetime.timedelta(days=7 * h_w)
                ).isoformat(),
                "spot_price": round(float(p_last), 2),
                "expected_abs_move_pct": round((math.exp(live_pred) - 1.0) * 100.0, 2),
                "band_low_price": round(float(p_last * math.exp(-1.65 * live_pred)), 2),
                "band_high_price": round(float(p_last * math.exp(1.65 * live_pred)), 2),
            }

    out = {
        "n_oos": m,
        "mae_pct": round(mae * 100.0, 3),
        "rmse_pct": round(rmse * 100.0, 3),
        "oos_r2_vs_l0_pct": round(vs_l0_r2, 2),
        "cw_t_vs_l0": round(vs_l0_cw_t, 2),
        "dm_t_vs_l0": round(vs_l0_dm_t, 2),
        "delta_r2_vs_prev_pct": round(delta_prev_r2, 2),
        "delta_cw_t_vs_prev": round(delta_prev_cw_t, 2),
        "delta_dm_t_vs_prev": round(delta_prev_dm_t, 2),
        "dir_acc_pct": dir_acc,
        "last52_band_coverage_pct": band_cov,
        "live_latest": live_obj,
    }
    if extra:
        out.update(extra)
    return out


def make_audit_row(
    dates: list[str],
    px: list[float | None],
    t: int,
    h_w: int,
    pred: float,
    yt: float,
    err: float,
    half_band: float,
    mode: str,
) -> dict:
    p_spot = px[t]
    p_act = px[t + h_w] if (t + h_w < len(px)) else None
    assert p_spot is not None
    if mode == "return":
        proj_px = p_spot * math.exp(pred)
        band_lo = p_spot * math.exp(pred - half_band)
        band_hi = p_spot * math.exp(pred + half_band)
        in_band = p_act is not None and band_lo <= p_act <= band_hi
        dir_ok = (pred > 0) == (yt > 0)
    else:
        proj_px = p_spot * math.exp(pred)
        band_lo = p_spot * math.exp(-1.65 * pred)
        band_hi = p_spot * math.exp(1.65 * pred)
        in_band = p_act is not None and band_lo <= p_act <= band_hi
        dir_ok = None
    return {
        "as_of_date": dates[t],
        "target_date": dates[t + h_w],
        "spot_price": round(float(p_spot), 2),
        "actual_price": round(float(p_act), 2) if p_act is not None else None,
        "projected_price": round(float(proj_px), 2),
        "pred_pct": round((math.exp(pred) - 1.0) * 100.0, 2),
        "actual_pct": round((math.exp(yt) - 1.0) * 100.0, 2),
        "abs_err_pct": round(abs(err) * 100.0, 2),
        "band_low_price": round(float(band_lo), 2),
        "band_high_price": round(float(band_hi), 2),
        "in_band": bool(in_band),
        "dir_correct": dir_ok,
    }


def eval_expanding_ridge(
    dates: list[str],
    px: list[float | None],
    X: list[list[float]],
    y: list[float | None],
    h_w: int,
    min_train: int,
    lam: float,
    mode: str,
    keep_last_n: int = 0,
    prev_errors: list[float] | None = None,
    prev_preds: list[float] | None = None,
    baseline_errors: list[float] | None = None,
    baseline_preds: list[float] | None = None,
) -> tuple[dict, list[float], list[float], list[dict]]:
    """Fast O(N*D^2) strictly causal expanding Ridge with standardized scaling updated incrementally."""
    n = len(dates)
    d = len(X[0])
    sum_x = [0.0] * d
    sum_x2 = [0.0] * d
    xtx = [[0.0] * d for _ in range(d)]
    xty = [0.0] * d
    tr_n = 0
    ptr = 0

    preds: list[float] = []
    errs: list[float] = []
    audit_rows: list[dict] = []
    past_abs_err: list[float] = []
    pending_err: list[tuple[int, float]] = []
    live_pred: float | None = None
    live_band_half: float | None = None

    for t in range(n):
        while ptr <= t - h_w:
            yp = y[ptr]
            if yp is not None and px[ptr] is not None:
                xp = X[ptr]
                tr_n += 1
                for r in range(d):
                    vr = xp[r]
                    sum_x[r] += vr
                    sum_x2[r] += vr * vr
                    xty[r] += vr * yp
                    for c in range(d):
                        xtx[r][c] += vr * xp[c]
            ptr += 1

        if pending_err:
            still = []
            for mat_t, ae in pending_err:
                if mat_t <= t:
                    past_abs_err.append(ae)
                else:
                    still.append((mat_t, ae))
            pending_err = still

        if tr_n < min_train or px[t] is None:
            continue

        mu = [0.0] * d
        sd = [1.0] * d
        for j in range(1, d):
            m = sum_x[j] / tr_n
            var = max(1e-8, (sum_x2[j] / tr_n) - m * m)
            mu[j] = m
            sd[j] = math.sqrt(var)

        A = [[0.0] * d for _ in range(d)]
        b = [0.0] * d
        b[0] = xty[0] / tr_n
        A[0][0] = 1.0
        for r in range(1, d):
            sr = sd[r]
            mr = mu[r]
            cov_ry = (xty[r] / tr_n) - mr * (xty[0] / tr_n)
            b[r] = cov_ry / sr
            for c in range(1, d):
                cov_rc = (xtx[r][c] / tr_n) - mr * mu[c]
                A[r][c] = cov_rc / (sr * sd[c])
            A[r][r] += lam / tr_n

        beta = esa.solve_ridge(A, b, 0.0)
        xt = X[t]
        pred = beta[0]
        for j in range(1, d):
            pred += beta[j] * ((xt[j] - mu[j]) / sd[j])

        cap = 0.35 if h_w <= 4 else 0.55
        pred = max(-cap, min(cap, pred))
        if mode == "abs_return":
            pred = max(0.002, pred)

        q_mult = sorted(past_abs_err[-156:]) if len(past_abs_err) >= 26 else None
        half_band = q_mult[int(0.85 * (len(q_mult) - 1))] if q_mult else max(0.015, pred * 1.65)

        if t == n - 1:
            live_pred = pred
            live_band_half = half_band

        yt = y[t]
        if yt is None:
            continue

        err = yt - pred
        pending_err.append((t + h_w, abs(err)))
        preds.append(pred)
        errs.append(err)

        if keep_last_n > 0:
            audit_rows.append(make_audit_row(dates, px, t, h_w, pred, yt, err, half_band, mode))

    stats = finalize_metrics(
        dates, px, preds, errs, audit_rows, live_pred, live_band_half,
        h_w, mode, prev_errors, prev_preds, baseline_errors, baseline_preds,
    )
    return stats, errs, preds, audit_rows[-keep_last_n:] if keep_last_n > 0 else []


def fit_ridge_params(
    X_rows: list[list[float]],
    y_rows: list[float],
    lam: float,
) -> tuple[list[float], list[float], list[float]]:
    """Returns (beta, mu, sd) for strictly causal standardized Ridge fit."""
    m = len(y_rows)
    d = len(X_rows[0])
    y_mean = sum(y_rows) / m
    if d == 1:
        return [y_mean], [0.0], [1.0]

    mu = [0.0] * d
    sd = [1.0] * d
    inv_m = 1.0 / m
    for j in range(1, d):
        s = 0.0
        s2 = 0.0
        for row in X_rows:
            v = row[j]
            s += v
            s2 += v * v
        mj = s * inv_m
        mu[j] = mj
        sd[j] = math.sqrt(max(1e-8, s2 * inv_m - mj * mj))

    A = [[0.0] * d for _ in range(d)]
    b = [0.0] * d
    A[0][0] = 1.0
    b[0] = y_mean
    lam_scaled = lam * inv_m
    inv_sd = [1.0 / sd[j] for j in range(1, d)]
    mu_sub = mu[1:]
    dm1 = d - 1
    for row, yi in zip(X_rows, y_rows):
        yc = yi - y_mean
        zs = [(row[j + 1] - mu_sub[j]) * inv_sd[j] for j in range(dm1)]
        for r in range(dm1):
            zr = zs[r]
            b[r + 1] += zr * yc
            ar = A[r + 1]
            for c in range(r, dm1):
                ar[c + 1] += zr * zs[c]

    for r in range(1, d):
        b[r] *= inv_m
        ar = A[r]
        for c in range(r, d):
            v = ar[c] * inv_m
            ar[c] = v
            A[c][r] = v
        ar[r] += lam_scaled

    beta = esa.solve_ridge(A, b, 0.0)
    return beta, mu, sd


def eval_selective_walk_forward(
    dates: list[str],
    px: list[float | None],
    core_l1: list[list[float]],
    core_l2: list[list[float]],
    candidates: list[tuple[str, list[float], list[bool]]],
    y: list[float | None],
    h_w: int,
    min_train: int,
    lam: float,
    mode: str,
    lags_to_test: tuple[int, ...],
    t_thresh: float,
    max_selected: int = 2,
    screen_every: int = 12,
    refit_every: int = 4,
    keep_last_n: int = 52,
    prev_errors: list[float] | None = None,
    prev_preds: list[float] | None = None,
    baseline_errors: list[float] | None = None,
    baseline_preds: list[float] | None = None,
) -> tuple[dict, list[float], list[float], list[dict]]:
    """
    Strictly causal walk-forward sparse feature & lag selection:
      1) Picks best core (L1 vs L2) on the past-only matured training window MSE (70/30 inner split).
      2) Computes training-window residuals of the chosen core.
      3) Screens each candidate feature across `lags_to_test` on active-mask valid matured rows ONLY.
         Picks the single best lag per feature (if multiple lags tested) and admits at most
         `max_selected` features whose |t| >= t_thresh (strict multiple-testing noise gate).
      4) Fits Ridge strictly on matured rows (refit every `refit_every` weeks + whenever selection
         changes + on final live week `n - 1`).
    """
    n = len(dates)
    matured_indices: list[int] = []
    ptr = 0
    last_screen_t = -999
    last_fit_t = -999
    cached_key: tuple | None = None
    cached_beta: list[float] = [0.0]
    cached_mu: list[float] = [0.0]
    cached_sd: list[float] = [1.0]

    chosen_core = "L1_HAR_RV"
    selected_specs: list[tuple[str, int, int, float, float]] = []
    core_counts = {"L1_HAR_RV": 0, "L2_IMPLIED_VOL": 0}
    feature_counts: dict[str, int] = {}
    decision_steps = 0

    preds: list[float] = []
    errs: list[float] = []
    audit_rows: list[dict] = []
    past_abs_err: list[float] = []
    pending_err: list[tuple[int, float]] = []
    live_pred: float | None = None
    live_band_half: float | None = None

    cand_shifted: list[dict[int, tuple[list[float], list[bool]]]] = []
    for _, vals, mask in candidates:
        dmap: dict[int, tuple[list[float], list[bool]]] = {}
        for lg in lags_to_test:
            if lg == 0:
                dmap[lg] = (vals, mask)
            else:
                dmap[lg] = (
                    [0.0] * lg + vals[:-lg],
                    [False] * lg + mask[:-lg],
                )
        cand_shifted.append(dmap)

    for t in range(n):
        while ptr <= t - h_w:
            if y[ptr] is not None and px[ptr] is not None:
                matured_indices.append(ptr)
            ptr += 1

        if pending_err:
            still = []
            for mat_t, ae in pending_err:
                if mat_t <= t:
                    past_abs_err.append(ae)
                else:
                    still.append((mat_t, ae))
            pending_err = still

        if len(matured_indices) < min_train or px[t] is None:
            continue

        screen_updated = False
        if (t - last_screen_t >= screen_every) or (t == n - 1):
            last_screen_t = t
            screen_updated = True
            split = max(60, int(0.70 * len(matured_indices)))
            tr_idx = matured_indices[:split]
            va_idx = matured_indices[split:]
            if len(va_idx) >= 20:
                y_tr = [y[i] for i in tr_idx]  # type: ignore[misc]

                def inner_mse(X_tr_c: list[list[float]], X_all: list[list[float]]) -> float:
                    beta_i, mu_i, sd_i = fit_ridge_params(X_tr_c, y_tr, lam)
                    d_c = len(beta_i)
                    se = 0.0
                    for idx in va_idx:
                        xi = X_all[idx]
                        p = beta_i[0]
                        for j in range(1, d_c):
                            p += beta_i[j] * ((xi[j] - mu_i[j]) / sd_i[j])
                        e = (y[idx] or 0.0) - p
                        se += e * e
                    return se / len(va_idx)

                mse_l1 = inner_mse([core_l1[i] for i in tr_idx], core_l1)
                mse_l2 = inner_mse([core_l2[i] for i in tr_idx], core_l2)
                chosen_core = "L2_IMPLIED_VOL" if (mse_l2 < mse_l1 * 0.995) else "L1_HAR_RV"
            else:
                chosen_core = "L1_HAR_RV"

            core_mat = core_l2 if chosen_core == "L2_IMPLIED_VOL" else core_l1
            X_core_full = [core_mat[i] for i in matured_indices]
            y_full = [y[i] for i in matured_indices]  # type: ignore[misc]
            beta_c, mu_c, sd_c = fit_ridge_params(X_core_full, y_full, lam)
            d_core = len(beta_c)
            resids = []
            for row, yi in zip(X_core_full, y_full):
                p = beta_c[0]
                for j in range(1, d_core):
                    p += beta_c[j] * ((row[j] - mu_c[j]) / sd_c[j])
                resids.append(yi - p)

            scored_cands: list[tuple[str, int, int, float, float]] = []
            for ci, (cname, _, _) in enumerate(candidates):
                best_choice = None
                best_abs_t = 0.0
                for lg in lags_to_test:
                    s_vals, s_mask = cand_shifted[ci][lg]
                    xs_v: list[float] = []
                    ys_v: list[float] = []
                    for pos, idx in enumerate(matured_indices):
                        if s_mask[idx]:
                            xs_v.append(s_vals[idx])
                            ys_v.append(resids[pos])
                    if len(xs_v) < 104:
                        continue
                    r_val, t_val = pearson_tstat(xs_v, ys_v)
                    if abs(t_val) > best_abs_t:
                        best_abs_t = abs(t_val)
                        best_choice = (cname, ci, lg, r_val, t_val)
                if best_choice is not None and abs(best_choice[4]) >= t_thresh:
                    scored_cands.append(best_choice)

            scored_cands.sort(key=lambda item: abs(item[4]), reverse=True)
            selected_specs = scored_cands[:max_selected]

        decision_steps += 1
        core_counts[chosen_core] += 1
        for cname, _, lg, _, _ in selected_specs:
            fkey = f"{cname}@L{lg}" if len(lags_to_test) > 1 else cname
            feature_counts[fkey] = feature_counts.get(fkey, 0) + 1

        core_mat = core_l2 if chosen_core == "L2_IMPLIED_VOL" else core_l1
        active_sel = [
            spec for spec in selected_specs
            if cand_shifted[spec[1]][spec[2]][1][t]
        ]
        active_key = (chosen_core, tuple((sp[1], sp[2]) for sp in active_sel))

        if screen_updated or (active_key != cached_key) or (t - last_fit_t >= refit_every) or (t == n - 1):
            last_fit_t = t
            X_tr: list[list[float]] = []
            y_tr_fit: list[float] = []
            if active_sel:
                sel_data = [cand_shifted[sp[1]][sp[2]] for sp in active_sel]
                for idx in matured_indices:
                    ok = True
                    for _, mk in sel_data:
                        if not mk[idx]:
                            ok = False
                            break
                    if not ok:
                        continue
                    row = list(core_mat[idx])
                    for sv, _ in sel_data:
                        row.append(sv[idx])
                    X_tr.append(row)
                    y_tr_fit.append(y[idx])  # type: ignore[arg-type]

            if len(X_tr) < 104:
                active_sel = []
                active_key = (chosen_core, ())
                X_tr = [list(core_mat[idx]) for idx in matured_indices]
                y_tr_fit = [y[idx] for idx in matured_indices]  # type: ignore[misc]

            cached_beta, cached_mu, cached_sd = fit_ridge_params(X_tr, y_tr_fit, lam)
            cached_key = active_key
        elif active_key != cached_key:
            active_sel = []

        xt = list(core_mat[t])
        if cached_key and cached_key[1]:
            for ci_s, lg_s in cached_key[1]:
                xt.append(cand_shifted[ci_s][lg_s][0][t])

        pred = cached_beta[0]
        for j in range(1, len(cached_beta)):
            pred += cached_beta[j] * ((xt[j] - cached_mu[j]) / cached_sd[j])
        cap = 0.35 if h_w <= 4 else 0.55
        pred = max(-cap, min(cap, pred))
        if mode == "abs_return":
            pred = max(0.002, pred)

        q_mult = sorted(past_abs_err[-156:]) if len(past_abs_err) >= 26 else None
        half_band = q_mult[int(0.85 * (len(q_mult) - 1))] if q_mult else max(0.015, pred * 1.65)

        if t == n - 1:
            live_pred = pred
            live_band_half = half_band

        yt = y[t]
        if yt is None:
            continue

        err = yt - pred
        pending_err.append((t + h_w, abs(err)))
        preds.append(pred)
        errs.append(err)

        if keep_last_n > 0:
            audit_rows.append(make_audit_row(dates, px, t, h_w, pred, yt, err, half_band, mode))

    top_feats = sorted(
        [
            {"feature": k, "selected_pct": round(100.0 * v / max(1, decision_steps), 1)}
            for k, v in feature_counts.items()
        ],
        key=lambda x: x["selected_pct"],
        reverse=True,
    )[:6]
    live_selected = [
        {"feature": sp[0], "lag_weeks": sp[2], "train_corr": round(sp[3], 3), "train_t": round(sp[4], 2)}
        for sp in selected_specs
    ]
    sel_summary = {
        "core_choice_pct": {
            "L1_HAR_RV": round(100.0 * core_counts["L1_HAR_RV"] / max(1, decision_steps), 1),
            "L2_IMPLIED_VOL": round(100.0 * core_counts["L2_IMPLIED_VOL"] / max(1, decision_steps), 1),
        },
        "t_gate": t_thresh,
        "lags_tested": list(lags_to_test),
        "top_selected_features": top_feats,
        "live_chosen_core": chosen_core,
        "live_selected_features": live_selected,
    }

    stats = finalize_metrics(
        dates, px, preds, errs, audit_rows, live_pred, live_band_half,
        h_w, mode, prev_errors, prev_preds, baseline_errors, baseline_preds,
        extra={"selection_summary": sel_summary},
    )
    return stats, errs, preds, audit_rows[-keep_last_n:] if keep_last_n > 0 else []


def run_ablation() -> dict:
    fred_dir = rbf.find_latest_live_dir("fred", ["fred_DCOILBRENTEU.csv", "fred_DHHNGSP.csv", "fred_VIXCLS.csv"])
    if fred_dir is None:
        raise RuntimeError("Missing live FRED snapshot directory.")

    s_brent_fred = esa.load_daily_fred_csv(fred_dir / "fred_DCOILBRENTEU.csv")
    s_hh = esa.load_daily_fred_csv(fred_dir / "fred_DHHNGSP.csv")
    s_vix = esa.load_daily_fred_csv(fred_dir / "fred_VIXCLS.csv")
    s_t10 = esa.load_daily_fred_csv(fred_dir / "fred_T10Y2Y.csv")
    s_baa = esa.load_daily_fred_csv(fred_dir / "fred_BAA10Y.csv")
    s_nfci = esa.load_daily_fred_csv(fred_dir / "fred_NFCI.csv")
    s_gold = esa.load_yahoo_daily(fred_dir / "yahoo_gold.json")
    s_gspc = esa.load_yahoo_daily(fred_dir / "yahoo_gspc.json")

    s_ovx = esa.load_yahoo_daily(YAHOO_BM_DIR / "ovx.json")
    s_gvz = esa.load_yahoo_daily(YAHOO_BM_DIR / "gvz.json")
    s_dxy = esa.load_yahoo_daily(YAHOO_BM_DIR / "dxy.json")
    s_tnx = esa.load_yahoo_daily(YAHOO_BM_DIR / "tnx.json")
    s_bzf = esa.load_yahoo_daily(YAHOO_BM_DIR / "bzf.json")
    s_zwf = esa.load_yahoo_daily(YAHOO_BM_DIR / "zwf.json")
    s_tlt = esa.load_yahoo_daily(YAHOO_BM_DIR / "tlt.json")
    s_hyg = esa.load_yahoo_daily(YAHOO_BM_DIR / "hyg.json")
    s_xle = esa.load_yahoo_daily(YAHOO_BM_DIR / "xle.json")

    usmpd_events, _ = esa.parse_usmpd()
    epu_daily, _ = esa.parse_epu_daily()
    gprd_daily, _, _, _ = esa.parse_gpr_daily_csv()
    tpu_daily, _, _ = esa.parse_tpu_xlsx()

    latest_dt = max((d if isinstance(d, datetime.date) else datetime.date.fromisoformat(str(d)) for d, _ in s_gspc), default=datetime.date(2026, 12, 11))
    end_friday = latest_dt - datetime.timedelta(days=(latest_dt.weekday() - 4) % 7)
    fridays = esa.build_weekly_fridays(datetime.date(2008, 7, 4), end_friday)
    n = len(fridays)
    dates = [f.isoformat() for f in fridays]

    def wk(daily, lb=10):
        return [esa.friday_asof(daily, f, lb) for f in fridays]

    px_vix = wk(s_vix)
    px_ovx = wk(s_ovx)
    px_gvz = wk(s_gvz)
    px_dxy = wk(s_dxy)
    px_tnx = wk(s_tnx)
    px_t10 = wk(s_t10)
    px_baa = wk(s_baa)
    px_nfci = wk(s_nfci, 18)
    px_tlt = wk(s_tlt)
    px_hyg = wk(s_hyg)
    px_xle = wk(s_xle)
    px_gspc = wk(s_gspc)

    hyg_tlt = [(px_hyg[i] / px_tlt[i]) if (px_hyg[i] and px_tlt[i]) else None for i in range(n)]
    xle_spx = [(px_xle[i] / px_gspc[i]) if (px_xle[i] and px_gspc[i]) else None for i in range(n)]

    z_vix, m_vix = zscore_rolling_masked(px_vix, 52, log_mode=True)
    z_ovx, _ = zscore_rolling_masked(px_ovx, 52, log_mode=True)
    z_gvz, _ = zscore_rolling_masked(px_gvz, 52, log_mode=True)
    dxy4 = [log_ret_at(px_dxy, i, 4) for i in range(n)]
    m_dxy = [log_ret_valid(px_dxy, i, 4) for i in range(n)]
    tnx4 = [
        ((px_tnx[i] - px_tnx[i - 4]) if (i >= 4 and px_tnx[i] is not None and px_tnx[i - 4] is not None) else 0.0)
        for i in range(n)
    ]
    m_tnx = [i >= 4 and px_tnx[i] is not None and px_tnx[i - 4] is not None for i in range(n)]
    z_t10, m_t10 = zscore_rolling_masked(px_t10, 52, log_mode=False)
    z_baa, m_baa = zscore_rolling_masked(px_baa, 52, log_mode=True)
    z_nfci, m_nfci = zscore_rolling_masked(px_nfci, 52, log_mode=False)
    hyg4 = [log_ret_at(hyg_tlt, i, 4) for i in range(n)]
    m_hyg = [log_ret_valid(hyg_tlt, i, 4) for i in range(n)]
    xle4 = [log_ret_at(xle_spx, i, 4) for i in range(n)]
    m_xle = [log_ret_valid(xle_spx, i, 4) for i in range(n)]

    epu_z, m_epu = zscore_rolling_masked(wk(epu_daily, 7), 52, log_mode=True)
    gpr_z, m_gpr = zscore_rolling_masked(wk(gprd_daily, 7), 52, log_mode=True)
    tpu_z, m_tpu = zscore_rolling_masked(wk(tpu_daily, 7), 52, log_mode=True)
    mp1_sig = esa.compute_weekly_fomc_signal(usmpd_events, fridays, "mp1")
    first_fomc = min((str(e["date"]) for e in usmpd_events), default="2099-01-01")
    m_mp1 = [f.isoformat() >= first_fomc for f in fridays]

    # Candidate pools with strict active-window masks (zero fake pre-history!)
    vol_candidates: list[tuple[str, list[float], list[bool]]] = [
        ("BAA10Y", z_baa, m_baa),
        ("NFCI", z_nfci, m_nfci),
        ("T10Y2Y", z_t10, m_t10),
        ("ABS_DXY4", [abs(x) for x in dxy4], m_dxy),
        ("ABS_TNX4", [abs(x) for x in tnx4], m_tnx),
        ("ABS_HYG_TLT4", [abs(x) for x in hyg4], m_hyg),
        ("ABS_XLE_SPX4", [abs(x) for x in xle4], m_xle),
        ("USMPD_MP1", [abs(x) for x in mp1_sig], m_mp1),
        ("EPU_DAILY", epu_z, m_epu),
        ("GPR_DAILY", gpr_z, m_gpr),
        ("TPU_DAILY", tpu_z, m_tpu),
    ]
    ret_candidates: list[tuple[str, list[float], list[bool]]] = [
        ("DXY4", dxy4, m_dxy),
        ("TNX4", tnx4, m_tnx),
        ("T10Y2Y", z_t10, m_t10),
        ("BAA10Y", z_baa, m_baa),
        ("NFCI", z_nfci, m_nfci),
        ("HYG_TLT4", hyg4, m_hyg),
        ("XLE_SPX4", xle4, m_xle),
        ("USMPD_MP1", mp1_sig, m_mp1),
        ("EPU_DAILY", epu_z, m_epu),
        ("GPR_DAILY", gpr_z, m_gpr),
        ("TPU_DAILY", tpu_z, m_tpu),
    ]

    assets = [
        ("sp500", "S&P 500 (^GSPC)", s_gspc, px_vix, z_vix),
        ("brent_fred", "نفط برنت الفوري (FRED DCOILBRENTEU)", s_brent_fred, px_ovx, z_ovx),
        ("brent_bzf", "عقود برنت الآجلة (Yahoo BZ=F)", s_bzf, px_ovx, z_ovx),
        ("gold", "الذهب (GC=F)", s_gold, px_gvz, z_gvz),
        ("wheat", "القمح (ZW=F)", s_zwf, px_vix, z_vix),
        ("hh_gas", "الغاز الطبيعي (Henry Hub)", s_hh, px_ovx, z_ovx),
    ]

    out_assets: dict[str, dict] = {}
    attribution_highlights: list[dict] = []
    audit_trail_sample: list[dict] = []
    pruning_comparison: list[dict] = []

    for aid, label_ar, daily, iv_px, z_iv in assets:
        px = wk(daily)
        rv1 = [rv_at(px, i, 1) for i in range(n)]
        rv4 = [rv_at(px, i, 4) for i in range(n)]
        rv12 = [rv_at(px, i, 12) for i in range(n)]
        r1 = [log_ret_at(px, i, 1) for i in range(n)]
        r4 = [log_ret_at(px, i, 4) for i in range(n)]
        r12 = [log_ret_at(px, i, 12) for i in range(n)]
        r26 = [log_ret_at(px, i, 26) for i in range(n)]

        horizons: dict[str, dict] = {}
        for h_w in (1, 2, 4):
            hk = f"{h_w}w"
            iv_est = [
                ((iv_px[i] / 100.0) / math.sqrt(52.0)) * math.sqrt(h_w)
                if (iv_px[i] and iv_px[i] > 0)
                else rv4[i] * math.sqrt(h_w)
                for i in range(n)
            ]

            y_abs: list[float | None] = [None] * n
            y_ret: list[float | None] = [None] * n
            for i in range(n - h_w):
                if px[i] and px[i + h_w] and px[i] > 0 and px[i + h_w] > 0:
                    lr = math.log(px[i + h_w] / px[i])
                    y_ret[i] = lr
                    y_abs[i] = abs(lr)

            vol_mats = {
                "L0_BASELINE": [[1.0, rv12[i]] for i in range(n)],
                "L1_HAR_RV": [[1.0, rv12[i], rv1[i], rv4[i]] for i in range(n)],
                "L2_IMPLIED_VOL": [[1.0, rv12[i], rv1[i], rv4[i], iv_est[i], z_vix[i]] for i in range(n)],
                "L3_CROSS_ASSET": [[1.0, rv12[i], rv1[i], rv4[i], iv_est[i], z_vix[i], z_baa[i], z_nfci[i], z_t10[i], abs(dxy4[i]), abs(tnx4[i]), abs(hyg4[i]), abs(xle4[i])] for i in range(n)],
                "L4_SPECIALISTS": [[1.0, rv12[i], rv1[i], rv4[i], iv_est[i], z_vix[i], z_baa[i], z_nfci[i], z_t10[i], abs(dxy4[i]), abs(tnx4[i]), abs(hyg4[i]), abs(xle4[i]), mp1_sig[i], epu_z[i], gpr_z[i], tpu_z[i]] for i in range(n)],
            }
            ret_mats = {
                "L0_BASELINE": [[1.0, r1[i], r4[i]] for i in range(n)],
                "L1_HAR_RV": [[1.0, r1[i], r4[i], r12[i], r26[i]] for i in range(n)],
                "L2_IMPLIED_VOL": [[1.0, r1[i], r4[i], r12[i], r26[i], z_iv[i], z_vix[i]] for i in range(n)],
                "L3_CROSS_ASSET": [[1.0, r1[i], r4[i], r12[i], r26[i], z_iv[i], z_vix[i], dxy4[i], tnx4[i], z_t10[i], z_baa[i], z_nfci[i], hyg4[i], xle4[i]] for i in range(n)],
                "L4_SPECIALISTS": [[1.0, r1[i], r4[i], r12[i], r26[i], z_iv[i], z_vix[i], dxy4[i], tnx4[i], z_t10[i], z_baa[i], z_nfci[i], hyg4[i], xle4[i], mp1_sig[i], epu_z[i], gpr_z[i], tpu_z[i]] for i in range(n)],
            }

            vol_layers = []
            ret_layers = []
            v_base_e = v_base_p = v_prev_e = v_prev_p = None
            r_base_e = r_base_p = r_prev_e = r_prev_p = None
            v_audit_map: dict[str, list[dict]] = {}
            r_audit_map: dict[str, list[dict]] = {}

            for lid, lar in LAYER_ORDER[:5]:
                vs, ve, vp, va = eval_expanding_ridge(
                    dates, px, vol_mats[lid], y_abs, h_w, min_train=208, lam=25.0, mode="abs_return",
                    keep_last_n=52 if lid in ("L2_IMPLIED_VOL", "L4_SPECIALISTS") else 0,
                    prev_errors=v_prev_e, prev_preds=v_prev_p,
                    baseline_errors=v_base_e, baseline_preds=v_base_p,
                )
                rs, re_, rp, ra = eval_expanding_ridge(
                    dates, px, ret_mats[lid], y_ret, h_w, min_train=208, lam=120.0, mode="return",
                    keep_last_n=52 if lid in ("L2_IMPLIED_VOL", "L4_SPECIALISTS") else 0,
                    prev_errors=r_prev_e, prev_preds=r_prev_p,
                    baseline_errors=r_base_e, baseline_preds=r_base_p,
                )
                if v_base_e is None:
                    v_base_e, v_base_p = ve, vp
                if r_base_e is None:
                    r_base_e, r_base_p = re_, rp
                v_prev_e, v_prev_p = ve, vp
                r_prev_e, r_prev_p = re_, rp

                vol_layers.append({"layer_id": lid, "layer_ar": lar, **vs})
                ret_layers.append({"layer_id": lid, "layer_ar": lar, **rs})
                if va:
                    v_audit_map[lid] = va
                if ra:
                    r_audit_map[lid] = ra
                if lid != "L0_BASELINE" and abs(vs["delta_r2_vs_prev_pct"]) >= 1.0:
                    attribution_highlights.append({
                        "asset_id": aid,
                        "label_ar": label_ar,
                        "horizon": hk,
                        "mode": "volatility",
                        "layer_id": lid,
                        "delta_r2_vs_prev_pct": vs["delta_r2_vs_prev_pct"],
                        "delta_dm_t": vs["delta_dm_t_vs_prev"],
                        "cum_r2_vs_l0_pct": vs["oos_r2_vs_l0_pct"],
                    })

            # L5_SELECTIVE: noise-pruned sparse model (fixed lag=0, |t| >= 2.0)
            lid5, lar5 = LAYER_ORDER[5]
            vs5, ve5, vp5, va5 = eval_selective_walk_forward(
                dates, px, vol_mats["L1_HAR_RV"], vol_mats["L2_IMPLIED_VOL"],
                vol_candidates, y_abs, h_w, min_train=208, lam=25.0, mode="abs_return",
                lags_to_test=(0,), t_thresh=2.0, max_selected=2, screen_every=12, refit_every=4, keep_last_n=52,
                prev_errors=v_prev_e, prev_preds=v_prev_p,
                baseline_errors=v_base_e, baseline_preds=v_base_p,
            )
            rs5, re5, rp5, ra5 = eval_selective_walk_forward(
                dates, px, ret_mats["L1_HAR_RV"], ret_mats["L2_IMPLIED_VOL"],
                ret_candidates, y_ret, h_w, min_train=208, lam=120.0, mode="return",
                lags_to_test=(0,), t_thresh=2.0, max_selected=2, screen_every=12, refit_every=4, keep_last_n=52,
                prev_errors=r_prev_e, prev_preds=r_prev_p,
                baseline_errors=r_base_e, baseline_preds=r_base_p,
            )
            vol_layers.append({"layer_id": lid5, "layer_ar": lar5, **vs5})
            ret_layers.append({"layer_id": lid5, "layer_ar": lar5, **rs5})
            v_audit_map[lid5] = va5
            r_audit_map[lid5] = ra5

            # L6_LAG_SELECTED: automated causal lag selection across lags {0,1,2,4} (|t| >= 2.2)
            lid6, lar6 = LAYER_ORDER[6]
            vs6, ve6, vp6, va6 = eval_selective_walk_forward(
                dates, px, vol_mats["L1_HAR_RV"], vol_mats["L2_IMPLIED_VOL"],
                vol_candidates, y_abs, h_w, min_train=208, lam=25.0, mode="abs_return",
                lags_to_test=CANDIDATE_LAGS, t_thresh=2.2, max_selected=2, screen_every=12, refit_every=4, keep_last_n=52,
                prev_errors=ve5, prev_preds=vp5,
                baseline_errors=v_base_e, baseline_preds=v_base_p,
            )
            rs6, re6, rp6, ra6 = eval_selective_walk_forward(
                dates, px, ret_mats["L1_HAR_RV"], ret_mats["L2_IMPLIED_VOL"],
                ret_candidates, y_ret, h_w, min_train=208, lam=120.0, mode="return",
                lags_to_test=CANDIDATE_LAGS, t_thresh=2.2, max_selected=2, screen_every=12, refit_every=4, keep_last_n=52,
                prev_errors=re5, prev_preds=rp5,
                baseline_errors=r_base_e, baseline_preds=r_base_p,
            )
            vol_layers.append({"layer_id": lid6, "layer_ar": lar6, **vs6})
            ret_layers.append({"layer_id": lid6, "layer_ar": lar6, **rs6})
            v_audit_map[lid6] = va6
            r_audit_map[lid6] = ra6

            # Pick empirical best layers strictly on OOS R2 vs L0
            best_vol = max(vol_layers, key=lambda l: l["oos_r2_vs_l0_pct"])
            best_ret = max(ret_layers, key=lambda l: l["oos_r2_vs_l0_pct"])

            pruning_comparison.append({
                "asset_id": aid,
                "label_ar": label_ar,
                "horizon": hk,
                "vol_l2_r2_pct": vol_layers[2]["oos_r2_vs_l0_pct"],
                "vol_l4_dense_r2_pct": vol_layers[4]["oos_r2_vs_l0_pct"],
                "vol_l5_selective_r2_pct": vs5["oos_r2_vs_l0_pct"],
                "vol_l6_lag_r2_pct": vs6["oos_r2_vs_l0_pct"],
                "vol_l5_vs_l4_gain_pct": round(vs5["oos_r2_vs_l0_pct"] - vol_layers[4]["oos_r2_vs_l0_pct"], 2),
                "vol_l6_vs_l5_gain_pct": round(vs6["oos_r2_vs_l0_pct"] - vs5["oos_r2_vs_l0_pct"], 2),
                "vol_winner": best_vol["layer_id"],
                "ret_l4_dense_r2_pct": ret_layers[4]["oos_r2_vs_l0_pct"],
                "ret_l5_selective_r2_pct": rs5["oos_r2_vs_l0_pct"],
                "ret_l6_lag_r2_pct": rs6["oos_r2_vs_l0_pct"],
                "ret_l5_vs_l4_gain_pct": round(rs5["oos_r2_vs_l0_pct"] - ret_layers[4]["oos_r2_vs_l0_pct"], 2),
                "ret_l6_vs_l5_gain_pct": round(rs6["oos_r2_vs_l0_pct"] - rs5["oos_r2_vs_l0_pct"], 2),
                "ret_winner": best_ret["layer_id"],
                "l5_live_features": [f["feature"] for f in vs5["selection_summary"]["live_selected_features"]],
                "l6_live_features": [f"{f['feature']}@L{f['lag_weeks']}" for f in vs6["selection_summary"]["live_selected_features"]],
            })

            # Expose the cleaned L5/L6 audit rows as primary last-52-week audit trails
            chosen_v_audit = v_audit_map.get(best_vol["layer_id"]) or va5
            chosen_r_audit = r_audit_map.get(best_ret["layer_id"]) or ra5

            horizons[hk] = {
                "horizon": hk,
                "best_volatility_layer": best_vol["layer_id"],
                "best_return_layer": best_ret["layer_id"],
                "audit_source_vol_layer": best_vol["layer_id"] if best_vol["layer_id"] in v_audit_map else "L5_SELECTIVE",
                "audit_source_ret_layer": best_ret["layer_id"] if best_ret["layer_id"] in r_audit_map else "L5_SELECTIVE",
                "volatility_layers": vol_layers,
                "return_layers": ret_layers,
                "last52_volatility_numeric_audit": chosen_v_audit,
                "last52_return_numeric_audit": chosen_r_audit,
                "last52_l5_return_numeric_audit": ra5,
                "last52_l6_return_numeric_audit": ra6,
            }

            if hk == "2w" and aid in ("sp500", "brent_bzf", "brent_fred", "hh_gas"):
                for row in ra5[-12:]:
                    audit_trail_sample.append({"asset_id": aid, "label_ar": label_ar, "horizon": hk, **row})

        out_assets[aid] = {
            "asset_id": aid,
            "label_ar": label_ar,
            "horizons": horizons,
        }

    attribution_highlights.sort(key=lambda x: x["delta_r2_vs_prev_pct"], reverse=True)

    # Summary counters: how often did L5 beat L4 dense? How often did L6 lag-selection beat L5?
    vol_l5_beats_l4 = sum(1 for p in pruning_comparison if p["vol_l5_selective_r2_pct"] > p["vol_l4_dense_r2_pct"])
    vol_l6_beats_l5 = sum(1 for p in pruning_comparison if p["vol_l6_lag_r2_pct"] > p["vol_l5_selective_r2_pct"])
    ret_l5_beats_l4 = sum(1 for p in pruning_comparison if p["ret_l5_selective_r2_pct"] > p["ret_l4_dense_r2_pct"])
    ret_l6_beats_l5 = sum(1 for p in pruning_comparison if p["ret_l6_lag_r2_pct"] > p["ret_l5_selective_r2_pct"])

    brent_switch_comparison = []
    for hk in ("1w", "2w", "4w"):
        vf = out_assets["brent_fred"]["horizons"][hk]["volatility_layers"]
        vb = out_assets["brent_bzf"]["horizons"][hk]["volatility_layers"]
        brent_switch_comparison.append({
            "horizon": hk,
            "fred_spot_l4_r2_vs_l0_pct": vf[4]["oos_r2_vs_l0_pct"],
            "yahoo_bzf_l4_r2_vs_l0_pct": vb[4]["oos_r2_vs_l0_pct"],
            "fred_spot_l5_r2_vs_l0_pct": vf[5]["oos_r2_vs_l0_pct"],
            "yahoo_bzf_l5_r2_vs_l0_pct": vb[5]["oos_r2_vs_l0_pct"],
            "fred_spot_l6_r2_vs_l0_pct": vf[6]["oos_r2_vs_l0_pct"],
            "yahoo_bzf_l6_r2_vs_l0_pct": vb[6]["oos_r2_vs_l0_pct"],
            "fred_spot_l2_iv_delta_pct": vf[2]["delta_r2_vs_prev_pct"],
            "yahoo_bzf_l2_iv_delta_pct": vb[2]["delta_r2_vs_prev_pct"],
            "fred_spot_l4_spec_delta_pct": vf[4]["delta_r2_vs_prev_pct"],
            "yahoo_bzf_l4_spec_delta_pct": vb[4]["delta_r2_vs_prev_pct"],
        })

    report = {
        "schema_version": SCHEMA_VERSION,
        "generated_at": utc_now_iso(),
        "is_imputed": False,
        "common_window": {"start": dates[0], "end": dates[-1], "weeks": n},
        "layer_definitions": [{"id": lid, "label_ar": lar} for lid, lar in LAYER_ORDER],
        "pruning_and_lag_summary": {
            "total_asset_horizons": len(pruning_comparison),
            "vol_l5_beats_l4_dense": vol_l5_beats_l4,
            "vol_l6_lag_beats_l5": vol_l6_beats_l5,
            "ret_l5_beats_l4_dense": ret_l5_beats_l4,
            "ret_l6_lag_beats_l5": ret_l6_beats_l5,
            "candidate_lags_weeks": list(CANDIDATE_LAGS),
        },
        "pruning_comparison_table": pruning_comparison,
        "brent_spot_vs_futures_check": brent_switch_comparison,
        "top_marginal_layer_gains": attribution_highlights[:16],
        "sample_numeric_audit_2w": audit_trail_sample,
        "assets": out_assets,
    }

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    REPORT_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    return report


if __name__ == "__main__":
    rep = run_ablation()
    print("=== CONTROLLED ABLATION v2: L0..L4 + L5_SELECTIVE + L6_LAG_SELECTED ===")
    print("WINDOW:", rep["common_window"])
    print("SUMMARY:", rep["pruning_and_lag_summary"])
    print("\n--- VOLATILITY CUMULATIVE OOS R2 vs L0 ---")
    for aid, a in rep["assets"].items():
        for hk in ("1w", "2w", "4w"):
            ls = a["horizons"][hk]["volatility_layers"]
            line = " | ".join(f"{l['layer_id'][:2]}:{l['oos_r2_vs_l0_pct']:+.1f}%" for l in ls)
            win = a["horizons"][hk]["best_volatility_layer"][:2]
            l5_feats = ls[5]["selection_summary"]["live_selected_features"]
            l6_feats = ls[6]["selection_summary"]["live_selected_features"]
            print(f"  {aid:10s} {hk} [WIN={win}]: {line}")
            if l5_feats or l6_feats:
                print(
                    f"      L5_live={[f['feature'] for f in l5_feats]} | "
                    f"L6_live={[f['feature'] + '@L' + str(f['lag_weeks']) for f in l6_feats]}"
                )
    print("\n--- RETURN OOS R2 vs L0 (L4 dense vs L5 selective vs L6 lag-selected) ---")
    for p in rep["pruning_comparison_table"]:
        print(
            f"  {p['asset_id']:10s} {p['horizon']}: L4={p['ret_l4_dense_r2_pct']:+.2f}% -> "
            f"L5={p['ret_l5_selective_r2_pct']:+.2f}% -> L6={p['ret_l6_lag_r2_pct']:+.2f}% (win={p['ret_winner'][:2]})"
        )
