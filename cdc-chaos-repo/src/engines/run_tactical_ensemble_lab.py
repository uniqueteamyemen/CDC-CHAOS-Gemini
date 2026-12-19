#!/usr/bin/env python3
"""
CDC-CHAOS Tactical Ensemble Lab (Pure Python 3 stdlib, strictly causal walk-forward)

Purpose:
  Move beyond weak naive single-linear-Ridge forecasts by combining:
    1. Free institutional benchmark/implied-vol/credit/FX feeds (OVX, GVZ, DXY, TNX, TLT, HYG, XLE, BZ=F, ZW=F)
    2. Already-ingested specialist indices (SF Fed USMPD, EPU Daily, GPR Daily, TPU Daily)
    3. Core FRED/Yahoo series (Brent, HH Gas, Gold, S&P 500, VIX, T10Y2Y, BAA10Y, NFCI)
  into a 3-family strictly causal Walk-Forward Ensemble:
    - Family A: Ridge regression (standardized expanding macro/cross-asset features)
    - Family B: L2-Regularized Logistic Regression (direct probability P(target=1))
    - Family C: Historical Analog k-NN Regime Matcher (strictly past matured states)

Evaluates 4 practical real-world prediction products (honestly, zero lookahead, 10bps cost):
  1. Expected Move / Volatility (|r_{t+h}|): OOS R^2 vs trailing-vol + P10..P90 calibration
  2. High-Volatility Regime Alert (P(|r_{t+h}| > trailing_median)): Accuracy, ROC-AUC, Precision, Recall, Brier Skill
  3. Selective Conviction Direction (Unanimous / High-Conviction gating vs Always-Long drift + Sharpe after 10bps!)
  4. Downside Drawdown / Tail Risk Alert (r_{t+h} < -3% / -5%): Precision, Lift vs Base Rate, ROC-AUC

Outputs:
  - runs/stage4/tactical_ensemble_report.json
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
REPORT_PATH = OUT_DIR / "tactical_ensemble_report.json"

SCHEMA_VERSION = "cdc-chaos-tactical-ensemble-v1"
TX_COST = 0.0010  # 10 bps round-trip


def utc_now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def sigmoid(z: float) -> float:
    if z >= 35.0:
        return 1.0
    if z <= -35.0:
        return 0.0
    return 1.0 / (1.0 + math.exp(-z))


def roc_auc(labels: list[int], scores: list[float]) -> float:
    pos = sum(labels)
    neg = len(labels) - pos
    if pos == 0 or neg == 0:
        return 0.5
    pairs = sorted(zip(scores, labels), key=lambda x: x[0])
    rank_sum = 0.0
    i = 0
    while i < len(pairs):
        j = i
        while j < len(pairs) and pairs[j][0] == pairs[i][0]:
            j += 1
        avg_rank = 0.5 * (i + j - 1) + 1.0
        for k in range(i, j):
            if pairs[k][1] == 1:
                rank_sum += avg_rank
        i = j
    return (rank_sum - pos * (pos + 1) / 2.0) / (pos * neg)


def brier_score(labels: list[int], probs: list[float]) -> float:
    if not labels:
        return 0.25
    return sum((probs[i] - labels[i]) ** 2 for i in range(len(labels))) / len(labels)


def zscore_rolling(vals: list[float | None], win: int = 52, log_mode: bool = False) -> list[float]:
    out: list[float] = []
    hist: list[float] = []
    for v in vals:
        if v is None or (log_mode and v <= 0):
            out.append(0.0)
            continue
        x = math.log(v) if log_mode else float(v)
        if len(hist) >= 12:
            tail = hist[-win:]
            mu = sum(tail) / len(tail)
            sd = math.sqrt(sum((a - mu) ** 2 for a in tail) / len(tail))
            out.append(max(-3.5, min(3.5, (x - mu) / max(1e-5, sd))))
        else:
            out.append(0.0)
        hist.append(x)
    return out


def log_ret_at(px: list[float | None], i: int, lag: int) -> float:
    if i - lag < 0:
        return 0.0
    a, b = px[i], px[i - lag]
    if a is None or b is None or a <= 0 or b <= 0:
        return 0.0
    return max(-0.5, min(0.5, math.log(a / b)))


def realized_vol_at(px: list[float | None], i: int, win: int) -> float:
    rs = []
    for k in range(max(1, i - win + 1), i + 1):
        if px[k] and px[k - 1] and px[k] > 0 and px[k - 1] > 0:
            rs.append(abs(math.log(px[k] / px[k - 1])))
    if not rs:
        return 0.02
    return sum(rs) / len(rs)


def fit_logit_gd(
    X: list[list[float]],
    y: list[int],
    l2: float = 12.0,
    steps: int = 18,
    lr: float = 0.30,
    w_init: list[float] | None = None,
) -> list[float]:
    n = len(y)
    d = len(X[0])
    w = w_init[:] if (w_init is not None and len(w_init) == d) else [0.0] * d
    inv_n = 1.0 / max(1, n)
    for _ in range(steps):
        g = [0.0] * d
        for i in range(n):
            xi = X[i]
            z = 0.0
            for j in range(d):
                z += w[j] * xi[j]
            err = sigmoid(z) - y[i]
            for j in range(d):
                g[j] += err * xi[j]
        w[0] -= lr * g[0] * inv_n
        for j in range(1, d):
            w[j] -= lr * (g[j] + l2 * w[j]) * inv_n
    return w


def fit_ridge_std(X: list[list[float]], y: list[float], lam: float = 40.0) -> tuple[list[float], list[float], list[float]]:
    n = len(y)
    d = len(X[0])
    mu = [0.0] * d
    sd = [1.0] * d
    for j in range(1, d):
        col = [X[i][j] for i in range(n)]
        m = sum(col) / n
        s = math.sqrt(sum((a - m) ** 2 for a in col) / n)
        mu[j] = m
        sd[j] = max(1e-5, s)
    xtx = [[0.0] * d for _ in range(d)]
    xty = [0.0] * d
    for i in range(n):
        xs = [1.0] + [(X[i][j] - mu[j]) / sd[j] for j in range(1, d)]
        yi = y[i]
        for r in range(d):
            xty[r] += xs[r] * yi
            for c in range(d):
                xtx[r][c] += xs[r] * xs[c]
    beta = esa.solve_ridge(xtx, xty, lam)
    return beta, mu, sd


def std_row(row: list[float], mu: list[float], sd: list[float]) -> list[float]:
    return [1.0] + [(row[j] - mu[j]) / sd[j] for j in range(1, len(row))]


def knn_analog_prob(X_train: list[list[float]], y_train: list[int], x_query: list[float], k: int = 41) -> float:
    start = max(0, len(X_train) - 260)
    dists: list[tuple[float, int]] = []
    d = len(x_query)
    for i in range(start, len(X_train)):
        xi = X_train[i]
        dist2 = 0.0
        for j in range(1, d):
            diff = xi[j] - x_query[j]
            dist2 += diff * diff
        dists.append((dist2, y_train[i]))
    dists.sort(key=lambda t: t[0])
    top = dists[: min(k, len(dists))]
    if not top:
        return 0.5
    # Inverse-distance weighting
    ws = 0.0
    wy = 0.0
    for d2, yi in top:
        w = 1.0 / (0.5 + d2)
        ws += w
        wy += w * yi
    return wy / max(1e-9, ws)


def eval_conviction_bucket(records: list[dict], name: str, filt) -> dict:
    sub = [r for r in records if filt(r)]
    n = len(sub)
    if n < 10:
        return {"bucket": name, "n_signals": n, "coverage_pct": round(100.0 * n / max(1, len(records)), 1), "status": "INSUFFICIENT_SAMPLES"}
    hits = sum(1 for r in sub if (r["pred_dir"] > 0) == (r["actual_r"] > 0))
    hit_rate = hits / n
    # Realized strategy returns after 10 bps cost per signal trade
    strat_r = [(r["pred_dir"] * r["actual_r"]) - TX_COST for r in sub]
    h_w = sub[0]["h_weeks"]
    mu = sum(strat_r) / n
    sd = math.sqrt(sum((x - mu) ** 2 for x in strat_r) / max(1, n - 1))
    sharpe = (mu / max(1e-8, sd)) * math.sqrt(52.0 / h_w)
    wins = sum(x for x in strat_r if x > 0)
    losses = abs(sum(x for x in strat_r if x < 0))
    pf = wins / max(1e-8, losses)
    cum = (math.exp(sum(strat_r)) - 1.0) * 100.0
    recent = [r for r in sub if r["date"] >= "2024-01-01"]
    rec_hit = (sum(1 for r in recent if (r["pred_dir"] > 0) == (r["actual_r"] > 0)) / len(recent) * 100.0) if recent else None
    return {
        "bucket": name,
        "n_signals": n,
        "coverage_pct": round(100.0 * n / max(1, len(records)), 1),
        "hit_rate_pct": round(100.0 * hit_rate, 2),
        "avg_ret_bps": round(mu * 10000.0, 1),
        "annualized_sharpe_after_10bps": round(sharpe, 2),
        "profit_factor": round(min(9.99, pf), 2),
        "cum_log_pct": round(cum, 1),
        "recent_2024_2026_n": len(recent),
        "recent_2024_2026_hit_pct": round(rec_hit, 1) if rec_hit is not None else None,
        "status": (
            "STRONG_EDGE"
            if hit_rate >= 0.62 and sharpe >= 0.7 and n >= 25
            else "MODERATE_EDGE"
            if hit_rate >= 0.57 and sharpe >= 0.35 and n >= 25
            else "WEAK_OR_NO_EDGE"
        ),
    }


def run_lab() -> dict:
    fred_dir = rbf.find_latest_live_dir("fred", ["fred_DCOILBRENTEU.csv", "fred_DHHNGSP.csv", "fred_VIXCLS.csv"])
    if fred_dir is None:
        raise RuntimeError("Missing live FRED snapshot directory.")

    # Load all core + Yahoo benchmark series
    s_brent = esa.load_daily_fred_csv(fred_dir / "fred_DCOILBRENTEU.csv")
    s_hh = esa.load_daily_fred_csv(fred_dir / "fred_DHHNGSP.csv")
    s_vix = esa.load_daily_fred_csv(fred_dir / "fred_VIXCLS.csv")
    s_t10y2y = esa.load_daily_fred_csv(fred_dir / "fred_T10Y2Y.csv")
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

    # External specialists
    usmpd_events, _ = esa.parse_usmpd()
    epu_daily, _ = esa.parse_epu_daily()
    gprd_daily, gprd_threat, _, _ = esa.parse_gpr_daily_csv()
    tpu_daily, _, _ = esa.parse_tpu_xlsx()

    fridays = esa.build_weekly_fridays(datetime.date(2007, 6, 1), datetime.date(2026, 12, 11))
    n = len(fridays)
    date_strs = [f.isoformat() for f in fridays]

    def wk(daily, lb=10):
        return [esa.friday_asof(daily, f, lb) for f in fridays]

    # Shared cross-asset macro feature series (strictly <= friday)
    px_vix = wk(s_vix)
    px_ovx = wk(s_ovx)
    px_gvz = wk(s_gvz)
    px_dxy = wk(s_dxy)
    px_tnx = wk(s_tnx)
    px_t10 = wk(s_t10y2y)
    px_baa = wk(s_baa)
    px_nfci = wk(s_nfci, 18)
    px_tlt = wk(s_tlt)
    px_hyg = wk(s_hyg)
    px_xle = wk(s_xle)
    px_gspc = wk(s_gspc)
    px_bzf = wk(s_bzf)

    # Risk ratios (credit appetite HYG/TLT & energy leadership XLE/GSPC)
    hyg_tlt = [(px_hyg[i] / px_tlt[i]) if (px_hyg[i] and px_tlt[i]) else None for i in range(n)]
    xle_spx = [(px_xle[i] / px_gspc[i]) if (px_xle[i] and px_gspc[i]) else None for i in range(n)]

    z_vix = zscore_rolling(px_vix, 52, log_mode=True)
    z_ovx = zscore_rolling(px_ovx, 52, log_mode=True)
    z_gvz = zscore_rolling(px_gvz, 52, log_mode=True)
    z_dxy4 = [log_ret_at(px_dxy, i, 4) * 20.0 for i in range(n)]
    z_tnx4 = [((px_tnx[i] - px_tnx[i - 4]) if (i >= 4 and px_tnx[i] is not None and px_tnx[i - 4] is not None) else 0.0) for i in range(n)]
    z_t10 = zscore_rolling(px_t10, 52, log_mode=False)
    z_baa = zscore_rolling(px_baa, 52, log_mode=True)
    z_nfci = zscore_rolling(px_nfci, 52, log_mode=False)
    z_hyg_tlt = [log_ret_at(hyg_tlt, i, 4) * 15.0 for i in range(n)]
    z_xle_spx = [log_ret_at(xle_spx, i, 4) * 12.0 for i in range(n)]

    epu_z = zscore_rolling(wk(epu_daily, 7), 52, log_mode=True)
    gpr_z = zscore_rolling(wk(gprd_daily, 7), 52, log_mode=True)
    tpu_z = zscore_rolling(wk(tpu_daily, 7), 52, log_mode=True)
    mp1_sig = esa.compute_weekly_fomc_signal(usmpd_events, fridays, "mp1")

    asset_specs = [
        ("sp500", "مؤشر S&P 500", s_gspc, px_vix, -0.04, 1.0),
        ("brent", "نفط برنت (BZ=F)", s_bzf if len(s_bzf) > 3000 else s_brent, px_ovx, -0.06, 1.0),
        ("gold", "الذهب (GC=F)", s_gold, px_gvz, -0.04, 1.0),
        ("wheat", "القمح (ZW=F)", s_zwf, px_vix, -0.06, 1.0),
        ("hh_gas", "الغاز الطبيعي (Henry Hub)", s_hh, px_ovx, -0.08, 1.0),
    ]

    results_assets: dict[str, dict] = {}
    headline_vol_passes: list[dict] = []
    headline_regime_passes: list[dict] = []
    headline_conviction_edges: list[dict] = []
    headline_crash_passes: list[dict] = []

    for aid, label_ar, daily, iv_series, crash_thr, _scale in asset_specs:
        px = wk(daily)
        z_iv = zscore_rolling(iv_series, 52, log_mode=True)
        # Build rich strictly causal feature vector per week
        X_all: list[list[float]] = []
        rv1 = [realized_vol_at(px, i, 1) for i in range(n)]
        rv4 = [realized_vol_at(px, i, 4) for i in range(n)]
        rv12 = [realized_vol_at(px, i, 12) for i in range(n)]
        iv_weekly_est = [
            ((iv_series[i] / 100.0) / math.sqrt(52.0)) if (iv_series[i] and iv_series[i] > 0) else rv4[i]
            for i in range(n)
        ]

        for i in range(n):
            r1 = log_ret_at(px, i, 1)
            r4 = log_ret_at(px, i, 4)
            r12 = log_ret_at(px, i, 12)
            r26 = log_ret_at(px, i, 26)
            rv_ratio = (rv4[i] / max(1e-4, rv12[i])) - 1.0
            X_all.append([
                1.0,
                r1 * 20.0,
                r4 * 10.0,
                r12 * 6.0,
                r26 * 4.0,
                rv_ratio * 2.0,
                z_iv[i],
                z_vix[i],
                z_dxy4[i],
                z_tnx4[i],
                z_t10[i],
                z_baa[i],
                z_nfci[i],
                z_hyg_tlt[i],
                z_xle_spx[i],
                epu_z[i],
                gpr_z[i],
                tpu_z[i],
                mp1_sig[i],
            ])

        horizons_out: dict[str, dict] = {}
        for h_w in (1, 2, 4):
            h_key = f"{h_w}w"
            y_ret: list[float | None] = [None] * n
            y_abs: list[float | None] = [None] * n
            y_up: list[int | None] = [None] * n
            y_hivol: list[int | None] = [None] * n
            y_crash: list[int | None] = [None] * n
            hist_abs: list[float] = []

            for i in range(n - h_w):
                if px[i] and px[i + h_w] and px[i] > 0 and px[i + h_w] > 0:
                    lr = math.log(px[i + h_w] / px[i])
                    ab = abs(lr)
                    y_ret[i] = lr
                    y_abs[i] = ab
                    y_up[i] = 1 if lr > 0 else 0
                    thr_crash = crash_thr * math.sqrt(h_w / 2.0)
                    y_crash[i] = 1 if lr <= thr_crash else 0
                    # Causal trailing median |r| threshold strictly from matured observations
                    if i >= 26:
                        past_ab = [y_abs[k] for k in range(max(0, i - 104), i - h_w + 1) if y_abs[k] is not None]
                        if len(past_ab) >= 20:
                            med_ab = rb.median_val(sorted(past_ab))
                            y_hivol[i] = 1 if ab > med_ab else 0
                hist_abs.append(rv4[i])

            # Volatility HAR + ImpliedVol + Specialists feature set
            X_vol = [
                [
                    1.0,
                    rv1[i],
                    rv4[i],
                    rv12[i],
                    iv_weekly_est[i] * math.sqrt(h_w),
                    z_baa[i] * 0.01,
                    z_nfci[i] * 0.01,
                    tpu_z[i] * 0.01,
                    gpr_z[i] * 0.01,
                    epu_z[i] * 0.01,
                    mp1_sig[i] * 0.01,
                ]
                for i in range(n)
            ]

            # Walk-Forward training (refit every 4 weeks for speed & stability — strictly <= t - h_w)
            min_tr = 208
            vol_preds, vol_base, vol_acts = [], [], []
            vol_cls_labels, vol_cls_probs = [], []
            crash_labels, crash_probs = [], []
            dir_records: list[dict] = []

            tr_X, tr_y_ret, tr_y_up, tr_y_vol, tr_y_hv, tr_y_cr = [], [], [], [], [], []
            tr_X_vol = []
            tr_ptr = 0
            # Model parameters cache
            cached_beta_v = None
            cached_mu_v = cached_sd_v = None
            cached_beta_r = None
            cached_mu_r = cached_sd_r = None
            cached_w_up = cached_w_hv = cached_w_cr = None
            cached_X_std = []
            last_fit_t = -999
            live_snapshot = None

            for t in range(n):
                while tr_ptr <= t - h_w:
                    if px[tr_ptr] is not None and y_ret[tr_ptr] is not None and y_hivol[tr_ptr] is not None:
                        tr_X.append(X_all[tr_ptr])
                        tr_X_vol.append(X_vol[tr_ptr])
                        tr_y_ret.append(y_ret[tr_ptr])
                        tr_y_up.append(y_up[tr_ptr])
                        tr_y_vol.append(y_abs[tr_ptr])
                        tr_y_hv.append(y_hivol[tr_ptr])
                        tr_y_cr.append(y_crash[tr_ptr])
                    tr_ptr += 1

                if len(tr_X) < min_tr or px[t] is None:
                    continue

                if t - last_fit_t >= 8 or cached_beta_v is None:
                    cached_beta_v, cached_mu_v, cached_sd_v = fit_ridge_std(tr_X_vol, tr_y_vol, lam=15.0)
                    cached_beta_r, cached_mu_r, cached_sd_r = fit_ridge_std(tr_X, tr_y_ret, lam=180.0)
                    cached_X_std = [std_row(xr, cached_mu_r, cached_sd_r) for xr in tr_X]
                    xv_std_all = [std_row(xv, cached_mu_v, cached_sd_v) for xv in tr_X_vol]
                    cached_w_up = fit_logit_gd(cached_X_std, tr_y_up, l2=35.0, steps=16 if cached_w_up else 35, lr=0.30, w_init=cached_w_up)
                    cached_w_hv = fit_logit_gd(xv_std_all, tr_y_hv, l2=20.0, steps=16 if cached_w_hv else 35, lr=0.32, w_init=cached_w_hv)
                    cached_w_cr = fit_logit_gd(cached_X_std, tr_y_cr, l2=40.0, steps=16 if cached_w_cr else 35, lr=0.30, w_init=cached_w_cr)
                    last_fit_t = t

                # Predict strictly out-of-sample at week t
                xv_s = std_row(X_vol[t], cached_mu_v, cached_sd_v)
                pred_v = max(0.002, sum(cached_beta_v[j] * xv_s[j] for j in range(len(xv_s))))
                base_v = max(0.002, rv12[t] * math.sqrt(h_w) * 0.90)

                xr_s = std_row(X_all[t], cached_mu_r, cached_sd_r)
                pred_r = max(-0.25, min(0.25, sum(cached_beta_r[j] * xr_s[j] for j in range(len(xr_s)))))
                rmse_r = max(0.01, base_v * 1.15)
                p_ridge = rb.norm_cdf(pred_r / rmse_r)
                p_logit = sigmoid(sum(cached_w_up[j] * xr_s[j] for j in range(len(xr_s))))
                p_knn = knn_analog_prob(cached_X_std, tr_y_up, xr_s, k=45)
                p_ens = (p_ridge + p_logit + p_knn) / 3.0

                votes_up = int(p_ridge > 0.5) + int(p_logit > 0.5) + int(p_knn > 0.5)
                unanimous = votes_up in (0, 3)

                p_hv = sigmoid(sum(cached_w_hv[j] * xv_s[j] for j in range(len(xv_s))))
                p_cr = sigmoid(sum(cached_w_cr[j] * xr_s[j] for j in range(len(xr_s))))

                # Store live latest Friday snapshot
                if t == n - 1:
                    live_snapshot = {
                        "as_of_date": date_strs[t],
                        "target_date": (fridays[t] + datetime.timedelta(days=7 * h_w)).isoformat(),
                        "spot_price": round(px[t], 2),
                        "expected_move_pct": round((math.exp(pred_v) - 1.0) * 100.0, 2),
                        "band_low_price": round(px[t] * math.exp(-1.65 * pred_v), 2),
                        "band_high_price": round(px[t] * math.exp(1.65 * pred_v), 2),
                        "high_vol_regime_prob_pct": round(p_hv * 100.0, 1),
                        "crash_risk_prob_pct": round(p_cr * 100.0, 1),
                        "direction_ensemble_prob_up_pct": round(p_ens * 100.0, 1),
                        "model_votes_up": f"{votes_up}/3",
                        "direction_signal": (
                            "UP_CONVICTION" if (unanimous and abs(p_ens - 0.5) >= 0.06) and p_ens > 0.5
                            else "DOWN_CONVICTION" if (unanimous and abs(p_ens - 0.5) >= 0.06) and p_ens < 0.5
                            else "ABSTAIN_LOW_EDGE"
                        ),
                    }

                if y_ret[t] is None or y_hivol[t] is None:
                    continue

                vol_preds.append(pred_v)
                vol_base.append(base_v)
                vol_acts.append(y_abs[t])
                vol_cls_labels.append(y_hivol[t])
                vol_cls_probs.append(p_hv)
                crash_labels.append(y_crash[t])
                crash_probs.append(p_cr)

                dir_records.append({
                    "date": date_strs[t],
                    "h_weeks": h_w,
                    "p_ens": p_ens,
                    "p_ridge": p_ridge,
                    "p_logit": p_logit,
                    "p_knn": p_knn,
                    "unanimous": unanimous,
                    "pred_dir": 1 if p_ens >= 0.5 else -1,
                    "actual_r": y_ret[t],
                })

            if len(vol_preds) < 100:
                continue

            # 1) Expected Move / Volatility metrics
            mse_v = sum((vol_acts[i] - vol_preds[i]) ** 2 for i in range(len(vol_acts))) / len(vol_acts)
            mse_b = sum((vol_acts[i] - vol_base[i]) ** 2 for i in range(len(vol_acts))) / len(vol_acts)
            vol_oos_r2 = 1.0 - (mse_v / max(1e-12, mse_b))
            # Band coverage P(|r| <= 1.65 * pred_v) ~ 80-90% realistic move range
            in_band = sum(1 for i in range(len(vol_acts)) if vol_acts[i] <= 1.65 * vol_preds[i]) / len(vol_acts)
            e_b = [vol_acts[i] - vol_base[i] for i in range(len(vol_acts))]
            e_v = [vol_acts[i] - vol_preds[i] for i in range(len(vol_acts))]
            dm_d = [e_b[i] ** 2 - e_v[i] ** 2 for i in range(len(e_b))]
            vol_dm_t = rb.nw_tstat(dm_d, max(2, h_w + 1))

            # 2) High-Volatility Regime Classifier
            hv_acc = sum(1 for i in range(len(vol_cls_labels)) if (vol_cls_probs[i] >= 0.5) == (vol_cls_labels[i] == 1)) / len(vol_cls_labels)
            hv_auc = roc_auc(vol_cls_labels, vol_cls_probs)
            hv_base_rate = sum(vol_cls_labels) / len(vol_cls_labels)
            hv_brier = brier_score(vol_cls_labels, vol_cls_probs)
            hv_base_brier = hv_base_rate * (1.0 - hv_base_rate)
            hv_bss = 1.0 - (hv_brier / max(1e-9, hv_base_brier))

            # 3) Crash / Downside Tail Risk Classifier
            cr_auc = roc_auc(crash_labels, crash_probs)
            cr_base_rate = sum(crash_labels) / len(crash_labels)
            top_cr = sorted(zip(crash_probs, crash_labels), key=lambda x: x[0], reverse=True)[: max(1, int(len(crash_labels) * 0.15))]
            cr_top_prec = sum(lbl for _, lbl in top_cr) / len(top_cr)
            cr_lift = cr_top_prec / max(1e-6, cr_base_rate)

            # 4) Selective Conviction Direction Buckets
            b_all = eval_conviction_bucket(dir_records, "ALL_WEEKS", lambda r: True)
            b_unim = eval_conviction_bucket(dir_records, "UNANIMOUS_3OF3", lambda r: r["unanimous"])
            b_mod = eval_conviction_bucket(dir_records, "CONVICTION_GE_0.06", lambda r: r["unanimous"] and abs(r["p_ens"] - 0.5) >= 0.06)
            b_hi = eval_conviction_bucket(dir_records, "HIGH_CONVICTION_GE_0.10", lambda r: r["unanimous"] and abs(r["p_ens"] - 0.5) >= 0.10)
            always_long_hit = sum(1 for r in dir_records if r["actual_r"] > 0) / len(dir_records) * 100.0

            rec_out = {
                "horizon": h_key,
                "n_oos_weeks": len(vol_preds),
                "always_long_base_hit_pct": round(always_long_hit, 2),
                "expected_move_vol": {
                    "oos_r2_vs_trailing_vol_pct": round(vol_oos_r2 * 100.0, 2),
                    "dm_nw_hac_t": round(vol_dm_t, 2),
                    "band_1_65x_coverage_pct": round(in_band * 100.0, 1),
                    "verdict": "STRONG_EDGE" if vol_oos_r2 >= 0.08 and vol_dm_t >= 2.0 else "MODERATE_EDGE" if vol_oos_r2 > 0.0 and vol_dm_t >= 1.65 else "WEAK",
                },
                "high_vol_regime_classifier": {
                    "accuracy_pct": round(hv_acc * 100.0, 2),
                    "roc_auc": round(hv_auc, 3),
                    "brier_skill_pct": round(hv_bss * 100.0, 2),
                    "base_rate_pct": round(hv_base_rate * 100.0, 1),
                    "verdict": "STRONG_EDGE" if hv_acc >= 0.65 and hv_auc >= 0.68 else "MODERATE_EDGE" if hv_acc >= 0.60 and hv_auc >= 0.62 else "WEAK",
                },
                "crash_risk_classifier": {
                    "threshold_pct": round(crash_thr * math.sqrt(h_w / 2.0) * 100.0, 1),
                    "base_rate_pct": round(cr_base_rate * 100.0, 1),
                    "top15pct_precision_pct": round(cr_top_prec * 100.0, 1),
                    "lift_vs_base_rate": round(cr_lift, 2),
                    "roc_auc": round(cr_auc, 3),
                    "verdict": "STRONG_EDGE" if cr_lift >= 1.8 and cr_auc >= 0.65 else "MODERATE_EDGE" if cr_lift >= 1.4 and cr_auc >= 0.60 else "WEAK",
                },
                "direction_conviction_tiers": [b_all, b_unim, b_mod, b_hi],
                "live_latest": live_snapshot,
            }
            horizons_out[h_key] = rec_out

            if rec_out["expected_move_vol"]["verdict"] in ("STRONG_EDGE", "MODERATE_EDGE"):
                headline_vol_passes.append({"asset": aid, "horizon": h_key, **rec_out["expected_move_vol"]})
            if rec_out["high_vol_regime_classifier"]["verdict"] in ("STRONG_EDGE", "MODERATE_EDGE"):
                headline_regime_passes.append({"asset": aid, "horizon": h_key, **rec_out["high_vol_regime_classifier"]})
            if rec_out["crash_risk_classifier"]["verdict"] in ("STRONG_EDGE", "MODERATE_EDGE"):
                headline_crash_passes.append({"asset": aid, "horizon": h_key, **rec_out["crash_risk_classifier"]})
            for bk in (b_unim, b_mod, b_hi):
                if bk.get("status") in ("STRONG_EDGE", "MODERATE_EDGE"):
                    headline_conviction_edges.append({
                        "asset": aid,
                        "horizon": h_key,
                        "always_long_hit_pct": round(always_long_hit, 2),
                        **bk,
                    })

        results_assets[aid] = {
            "asset_id": aid,
            "label_ar": label_ar,
            "horizons": horizons_out,
        }

    headline_vol_passes.sort(key=lambda x: x["oos_r2_vs_trailing_vol_pct"], reverse=True)
    headline_regime_passes.sort(key=lambda x: x["accuracy_pct"], reverse=True)
    headline_conviction_edges.sort(key=lambda x: (x["annualized_sharpe_after_10bps"], x["hit_rate_pct"]), reverse=True)
    headline_crash_passes.sort(key=lambda x: x["lift_vs_base_rate"], reverse=True)

    report = {
        "schema_version": SCHEMA_VERSION,
        "generated_at": utc_now_iso(),
        "is_imputed": False,
        "transaction_cost_bps": 10,
        "benchmarks_added": ["^OVX", "^GVZ", "DX-Y.NYB", "^TNX", "BZ=F", "ZW=F", "TLT", "HYG", "XLE"],
        "headline_summary": {
            "volatility_range_edges": len(headline_vol_passes),
            "high_vol_regime_edges": len(headline_regime_passes),
            "crash_risk_edges": len(headline_crash_passes),
            "conviction_direction_edges": len(headline_conviction_edges),
            "top_volatility_range": headline_vol_passes[:8],
            "top_high_vol_regimes": headline_regime_passes[:8],
            "top_crash_risk": headline_crash_passes[:6],
            "top_conviction_direction": headline_conviction_edges[:8],
        },
        "assets": results_assets,
    }

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    REPORT_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    return report


if __name__ == "__main__":
    rep = run_lab()
    hs = rep["headline_summary"]
    print("=== TACTICAL ENSEMBLE LAB (STRICT WALK-FORWARD OOS) ===")
    print(f"VOL_EDGES={hs['volatility_range_edges']} | REGIME_EDGES={hs['high_vol_regime_edges']} | CRASH_EDGES={hs['crash_risk_edges']} | CONV_DIR_EDGES={hs['conviction_direction_edges']}")
    print("\n--- TOP VOLATILITY / EXPECTED MOVE ---")
    for r in hs["top_volatility_range"]:
        print(f"  {r['asset']} {r['horizon']}: OOS_R2={r['oos_r2_vs_trailing_vol_pct']:+.2f}% DM_t={r['dm_nw_hac_t']:+.2f} band_cov={r['band_1_65x_coverage_pct']}% [{r['verdict']}]")
    print("\n--- TOP HIGH-VOL REGIME CLASSIFIER ---")
    for r in hs["top_high_vol_regimes"]:
        print(f"  {r['asset']} {r['horizon']}: Acc={r['accuracy_pct']}% AUC={r['roc_auc']} BSS={r['brier_skill_pct']:+.2f}% [{r['verdict']}]")
    print("\n--- TOP CRASH / DOWNSIDE TAIL RISK ---")
    for r in hs["top_crash_risk"]:
        print(f"  {r['asset']} {r['horizon']}: thr={r['threshold_pct']}% top15%_prec={r['top15pct_precision_pct']}% lift={r['lift_vs_base_rate']}x AUC={r['roc_auc']} [{r['verdict']}]")
    print("\n--- TOP SELECTIVE CONVICTION DIRECTION (AFTER 10 BPS) ---")
    for r in hs["top_conviction_direction"]:
        print(f"  {r['asset']} {r['horizon']} {r['bucket']}: n={r['n_signals']} ({r['coverage_pct']}%) Hit={r['hit_rate_pct']}% (base={r['always_long_hit_pct']}%) Sharpe={r['annualized_sharpe_after_10bps']} PF={r['profit_factor']} 2024-26={r['recent_2024_2026_hit_pct']}% (n={r['recent_2024_2026_n']}) [{r['status']}]")
