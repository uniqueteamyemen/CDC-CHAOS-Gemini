#!/usr/bin/env python3
"""
CDC-CHAOS Stage 4 — Autonomous Silent Shadow Experiments & Ranked Change Proposals
Pure Python 3 stdlib only (no external Python packages).

Purpose:
  1. Reads live drift & tail-miss diagnostics (drift_monitor_report.json, short_horizon_forecast.json).
  2. Silently backtests 5 strictly causal P10-P90 interval calibration candidates side-by-side
     across Gold, Brent, Henry Hub Gas, and S&P 500 (1w, 2w, 4w, 12w) on real historical series:
       - CURRENT_ACTIVE            : Current production rule (promoted CONFORMAL_104W / LEGACY_260W)
       - CONFORMAL_52W_ADAPTIVE    : Shorter 52w trailing volatility-scaled conformal window
       - CONFORMAL_EWMA_26W        : Exponentially-weighted asymmetric quantiles (half-life 26w)
       - ZERO_CENTERED_CONFORMAL   : 0%-drift centered 104w conformal band (fixes trend overshoot)
       - LEGACY_STATIC_260W        : Static 260w residual quantiles control
  3. Detects actionable issues crossing explicit thresholds (CRITICAL / WARNING) and ranks
     the tested solutions for each issue by objective OOS + 26w Winkler score, coverage accuracy,
     and lower/upper tail balance.
  4. Advisory-only: NEVER auto-mutates frozen L5_SELECTIVE weights or active production models.

Output:
  - runs/stage4/shadow_change_proposals.json
"""

from __future__ import annotations

import datetime
import json
import math
import os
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
import run_break_to_forecast as rbf  # noqa: E402
import run_short_horizon_forecast as shf  # noqa: E402

STAGE4_DIR = REPO_ROOT / "runs" / "stage4"
OUT_PATH = STAGE4_DIR / "shadow_change_proposals.json"
SCHEMA_VERSION = "cdc-chaos-shadow-proposals-v1"

CANDIDATE_META = {
    "CURRENT_ACTIVE": {
        "title_ar": "الإبقاء على الإعداد الفعّال الحالي (خط الأساس)",
        "mechanism_ar": "المقارنة المرجعية: النطاق المعتمد حالياً (Conformal 104w للمتفوق، وLegacy 260w للبقية).",
    },
    "CONFORMAL_52W_ADAPTIVE": {
        "title_ar": "تقليص نافذة Conformal إلى 52 أسبوعاً (تكيّف أسرع)",
        "mechanism_ar": "يستخدم آخر 52 خطأ مُطبَّعاً بالتقلب بدل 104، ليستجيب بضعف السرعة لتبدّل أنظمة التقلب.",
    },
    "CONFORMAL_EWMA_26W": {
        "title_ar": "معايرة أسّية غير متماثلة EWMA (نصف عمر 26 أسبوعاً)",
        "mechanism_ar": "يعطي وزناً أكبر للأسابيع الأحدث بشكل منفصل للذيل السفلي P10 والعلوي P90 لامتصاص الانحياز الاتجاهي.",
    },
    "ZERO_CENTERED_CONFORMAL": {
        "title_ar": "توسيط النطاق حول الصفر (إلغاء انحراف التوقّع الخطي)",
        "mechanism_ar": "يثبّت مركز P10–P90 عند العائد الصفري لتفادي رفع النطاق للأعلى وقت التصحيحات الحادة بعد الصعود.",
    },
    "LEGACY_STATIC_260W": {
        "title_ar": "العودة للنطاق التقليدي الثابت (260 أسبوعاً)",
        "mechanism_ar": "شرائح ثابتة من آخر 5 سنوات دون تطبيع بالتقلب (خط تحكم للمقارنة فقط).",
    },
}


def utc_now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def round_opt(v: float | None, digits: int = 2) -> float | None:
    if v is None or not math.isfinite(v):
        return None
    return round(float(v), digits)


def weighted_quantile(values: list[float], weights: list[float], q: float) -> float:
    if not values:
        return 0.0
    pairs = sorted(zip(values, weights), key=lambda x: x[0])
    total_w = sum(w for _, w in pairs)
    if total_w <= 0:
        return pairs[len(pairs) // 2][0]
    target = max(0.0, min(1.0, q)) * total_w
    acc = 0.0
    for val, w in pairs:
        acc += w
        if acc >= target:
            return val
    return pairs[-1][0]


def winkler_score(lo: float, hi: float, act: float) -> float:
    w = max(0.0, hi - lo)
    if act < lo:
        w += 10.0 * (lo - act)
    elif act > hi:
        w += 10.0 * (act - hi)
    return w


def read_json(path: Path) -> dict:
    if not path.exists():
        return {}
    return json.loads(path.read_text(encoding="utf-8"))


def evaluate_shadow_candidates_for_horizon(
    fridays: list[datetime.date],
    spot_arr: list[float | None],
    base_feats: list[list[float] | None],
    full_feats: list[list[float] | None],
    h_weeks: int,
    active_mode: str,
    ridge_b: float = 2.0,
    ridge_f: float = 45.0,
    min_train_weeks: int = 104,
) -> dict:
    """Strictly causal shadow comparison of 5 P10-P90 band candidates on the exact same Ridge predictions."""
    n = len(fridays)
    y_arr: list[float | None] = [None] * n
    for t in range(n - h_weeks):
        p0, p1 = spot_arr[t], spot_arr[t + h_weeks]
        if p0 is not None and p1 is not None and p0 > 0 and p1 > 0:
            y_arr[t] = math.log(p1) - math.log(p0)

    first_valid_t = next((i for i, xf in enumerate(full_feats) if xf is not None), 0)
    d_b = len(base_feats[first_valid_t]) if first_valid_t < n and base_feats[first_valid_t] else 1
    d_f = len(full_feats[first_valid_t]) if first_valid_t < n and full_feats[first_valid_t] else 1

    XtX_b = [[ridge_b if i == j else 0.0 for j in range(d_b)] for i in range(d_b)]
    XtX_f = [[ridge_f if i == j else 0.0 for j in range(d_f)] for i in range(d_f)]
    Xty_b = [0.0] * d_b
    Xty_f = [0.0] * d_f
    matured_count = 0
    j_ptr = 0

    past_resids: list[float] = []
    past_norm_resids: list[float] = []
    past_raw_y: list[float] = []
    past_norm_y: list[float] = []
    pending_resids: list[tuple[int, float, float, float]] = []
    trail_r2: list[float] = []

    eval_start_date = datetime.date(2005, 1, 1)
    cand_names = list(CANDIDATE_META.keys())
    records: dict[str, list[tuple[bool, bool, bool, float, float]]] = {c: [] for c in cand_names}
    live_bands: dict[str, dict] = {}
    band_cap = 0.45 if h_weeks <= 4 else 0.65

    def _conf_bounds(scores: list[float], center: float, sigma_h: float) -> tuple[float, float]:
        snr = sorted(scores)
        nc = len(snr)
        lo_q = max(0.0, math.floor((nc + 1) * 0.10) / nc)
        hi_q = min(1.0, math.ceil((nc + 1) * 0.90) / nc)
        z10 = max(-3.5, min(3.5, rb.quantile_sorted(snr, lo_q)))
        z90 = max(-3.5, min(3.5, rb.quantile_sorted(snr, hi_q)))
        q10 = max(-band_cap, min(band_cap, z10 * sigma_h))
        q90 = max(-band_cap, min(band_cap, z90 * sigma_h))
        return (math.exp(center + q10) - 1.0) * 100.0, (math.exp(center + q90) - 1.0) * 100.0

    for t in range(n):
        if t >= 1 and spot_arr[t] is not None and spot_arr[t - 1] is not None and spot_arr[t - 1] > 0:
            lr_1w = math.log(spot_arr[t]) - math.log(spot_arr[t - 1])
            trail_r2.append(lr_1w * lr_1w)

        if len(trail_r2) >= 8:
            w_r2 = trail_r2[-12:]
            sigma_1w = math.sqrt(sum(w_r2) / len(w_r2))
        else:
            sigma_1w = 0.02
        sigma_h_t = max(0.005, sigma_1w * math.sqrt(h_weeks))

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

        xf_t = full_feats[t]
        p_t = spot_arr[t]
        if xf_t is None or p_t is None or matured_count < min_train_weeks:
            continue

        beta_f = rb.solve_sym(XtX_f, Xty_f)
        pred_f = sum(beta_f[r] * xf_t[r] for r in range(d_f))
        cap = 0.35 if h_weeks <= 4 else 0.55
        pred_f = max(-cap, min(cap, pred_f))

        if pending_resids:
            still_pending: list[tuple[int, float, float, float]] = []
            for mat_t, resid, y_val, sig_orig in pending_resids:
                if mat_t <= t:
                    past_resids.append(resid)
                    past_norm_resids.append(max(-6.0, min(6.0, resid / max(0.005, sig_orig))))
                    past_raw_y.append(y_val)
                    past_norm_y.append(max(-6.0, min(6.0, y_val / max(0.005, sig_orig))))
                else:
                    still_pending.append((mat_t, resid, y_val, sig_orig))
            pending_resids = still_pending

        # 1) Legacy 260w
        if len(past_resids) >= 52:
            sr = sorted(past_resids[-260:])
            leg_lo = (math.exp(pred_f + rb.quantile_sorted(sr, 0.10)) - 1.0) * 100.0
            leg_hi = (math.exp(pred_f + rb.quantile_sorted(sr, 0.90)) - 1.0) * 100.0
        else:
            leg_lo = (math.exp(pred_f - 0.05) - 1.0) * 100.0
            leg_hi = (math.exp(pred_f + 0.05) - 1.0) * 100.0

        # 2) Conformal 104w (used inside CURRENT_ACTIVE when promoted)
        if len(past_norm_resids) >= 52:
            c104_lo, c104_hi = _conf_bounds(past_norm_resids[-104:], pred_f, sigma_h_t)
            c52_lo, c52_hi = _conf_bounds(past_norm_resids[-52:], pred_f, sigma_h_t)
            zc_lo, zc_hi = _conf_bounds(past_norm_y[-104:], 0.0, sigma_h_t)
            # EWMA asymmetric quantiles (half-life = 26 weeks)
            tail_w = past_norm_resids[-156:]
            m_w = len(tail_w)
            lam = math.log(2.0) / 26.0
            wts = [math.exp(-lam * (m_w - 1 - i)) for i in range(m_w)]
            z10_e = max(-3.5, min(3.5, weighted_quantile(tail_w, wts, 0.10)))
            z90_e = max(-3.5, min(3.5, weighted_quantile(tail_w, wts, 0.90)))
            ewma_lo = (math.exp(pred_f + max(-band_cap, min(band_cap, z10_e * sigma_h_t))) - 1.0) * 100.0
            ewma_hi = (math.exp(pred_f + max(-band_cap, min(band_cap, z90_e * sigma_h_t))) - 1.0) * 100.0
        else:
            c104_lo, c104_hi = leg_lo, leg_hi
            c52_lo, c52_hi = leg_lo, leg_hi
            zc_lo, zc_hi = leg_lo, leg_hi
            ewma_lo, ewma_hi = leg_lo, leg_hi

        cur_lo, cur_hi = (c104_lo, c104_hi) if active_mode == "CONFORMAL_ADAPTIVE" else (leg_lo, leg_hi)

        cand_map = {
            "CURRENT_ACTIVE": (cur_lo, cur_hi),
            "CONFORMAL_52W_ADAPTIVE": (c52_lo, c52_hi),
            "CONFORMAL_EWMA_26W": (ewma_lo, ewma_hi),
            "ZERO_CENTERED_CONFORMAL": (zc_lo, zc_hi),
            "LEGACY_STATIC_260W": (leg_lo, leg_hi),
        }

        y_t = y_arr[t]
        if y_t is not None:
            pending_resids.append((t + h_weeks, y_t - pred_f, y_t, sigma_h_t))

        if y_t is not None and fridays[t] >= eval_start_date:
            act_pct = (math.exp(y_t) - 1.0) * 100.0
            for cname, (lo, hi) in cand_map.items():
                is_low = act_pct < lo
                is_high = act_pct > hi
                is_hit = (not is_low) and (not is_high)
                records[cname].append((is_hit, is_low, is_high, winkler_score(lo, hi, act_pct), max(0.0, hi - lo)))

        if t == n - 1:
            for cname, (lo, hi) in cand_map.items():
                live_bands[cname] = {
                    "p10_pct": round_opt(lo, 2),
                    "p90_pct": round_opt(hi, 2),
                    "p10_price": round_opt(float(p_t * (1.0 + lo / 100.0)), 2),
                    "p90_price": round_opt(float(p_t * (1.0 + hi / 100.0)), 2),
                }

    def _agg(rows: list[tuple[bool, bool, bool, float, float]]) -> dict:
        m = len(rows)
        if m == 0:
            return {
                "n": 0,
                "cov_pct": None,
                "low_miss": 0,
                "high_miss": 0,
                "low_miss_pct": None,
                "high_miss_pct": None,
                "skew_gap_pts": None,
                "winkler": None,
                "mean_width_pct": None,
            }
        hits = sum(1 for r in rows if r[0])
        lows = sum(1 for r in rows if r[1])
        highs = sum(1 for r in rows if r[2])
        wink = sum(r[3] for r in rows) / m
        wid = sum(r[4] for r in rows) / m
        low_p = 100.0 * lows / m
        high_p = 100.0 * highs / m
        return {
            "n": m,
            "cov_pct": round_opt(100.0 * hits / m, 1),
            "low_miss": lows,
            "high_miss": highs,
            "low_miss_pct": round_opt(low_p, 1),
            "high_miss_pct": round_opt(high_p, 1),
            "skew_gap_pts": round_opt(abs(low_p - high_p), 1),
            "winkler": round_opt(wink, 2),
            "mean_width_pct": round_opt(wid, 2),
        }

    raw_stats: dict[str, dict] = {}
    for cname in cand_names:
        rs = records[cname]
        raw_stats[cname] = {
            "full_oos": _agg(rs),
            "recent_26w": _agg(rs[-26:]),
            "live_band": live_bands.get(cname, {}),
        }

    cur_full_w = raw_stats["CURRENT_ACTIVE"]["full_oos"]["winkler"] or 0.0
    cur_26_w = raw_stats["CURRENT_ACTIVE"]["recent_26w"]["winkler"] or 0.0
    cur_full_cov = raw_stats["CURRENT_ACTIVE"]["full_oos"]["cov_pct"] or 80.0
    cur_26_cov = raw_stats["CURRENT_ACTIVE"]["recent_26w"]["cov_pct"] or 80.0
    cur_26_skew = raw_stats["CURRENT_ACTIVE"]["recent_26w"]["skew_gap_pts"] or 0.0

    # Score & rank candidates: combine 26w Winkler improvement, full OOS Winkler stability, and coverage closeness
    ranked: list[dict] = []
    for cname in cand_names:
        st = raw_stats[cname]
        fo = st["full_oos"]
        r26 = st["recent_26w"]
        dw_26 = round((r26["winkler"] - cur_26_w), 2) if (r26["winkler"] is not None) else 0.0
        dw_full = round((fo["winkler"] - cur_full_w), 2) if (fo["winkler"] is not None) else 0.0
        cov_err_full = abs((fo["cov_pct"] or 80.0) - 80.0)
        cov_err_26 = abs((r26["cov_pct"] or 80.0) - 80.0)
        skew_delta = round(((r26["skew_gap_pts"] or 0.0) - cur_26_skew), 1)

        # Strict composite penalty (lower is strictly better)
        # Prioritize real recent-26w Winkler & coverage gain without harming 21-year full OOS calibration
        full_guard_pen = max(0.0, dw_full) * 3.0 + max(0.0, cov_err_full - abs(cur_full_cov - 80.0)) * 0.5
        composite_score = (dw_26 * 1.0) + (cov_err_26 * 0.15) + full_guard_pen

        if cname == "CURRENT_ACTIVE":
            gate = "BASELINE_CURRENT"
            rationale_ar = "المعيار الحالي المعتمد في المنصة (خط المقارنة الأساسي)."
        elif (
            (dw_26 <= -0.25 or (r26["cov_pct"] or 0) >= cur_26_cov + 7.0)
            and dw_full <= 0.35
            and abs((fo["cov_pct"] or 80.0) - 80.0) <= abs(cur_full_cov - 80.0) + 2.5
            and cov_err_26 <= abs(cur_26_cov - 80.0) + 1.0
        ):
            gate = "RECOMMEND_ADOPT"
            rationale_ar = (
                f"تحسّن فعلي في آخر 26 أسبوعاً (Winkler {dw_26:+.2f}، تغطية {cur_26_cov:.1f}%←{r26['cov_pct']:.1f}%) "
                f"دون الإضرار بمعايرة 21 سنة ({fo['cov_pct']:.1f}%)."
            )
        elif dw_26 < 0 and dw_full <= 1.5:
            gate = "SHADOW_WATCH"
            rationale_ar = (
                f"تحسّن جزئي في آخر 26 أسبوعاً (Winkler {dw_26:+.2f}) مع هامش مراقبة على كامل التاريخ ({dw_full:+.2f})."
            )
        else:
            gate = "REJECT_NO_GAIN"
            rationale_ar = (
                f"لا يتفوّق على الإعداد الحالي خارج العينة (Winkler 26w {dw_26:+.2f}، تاريخي {dw_full:+.2f})."
            )

        ranked.append(
            {
                "candidate_id": cname,
                "title_ar": CANDIDATE_META[cname]["title_ar"],
                "mechanism_ar": CANDIDATE_META[cname]["mechanism_ar"],
                "full_oos": fo,
                "recent_26w": r26,
                "live_band": st["live_band"],
                "delta_winkler_26w": dw_26,
                "delta_winkler_full_oos": dw_full,
                "delta_skew_26w_pts": skew_delta,
                "composite_penalty": round(composite_score, 3),
                "gate_verdict": gate,
                "rationale_ar": rationale_ar,
            }
        )

    ranked.sort(key=lambda x: x["composite_penalty"])
    for idx, item in enumerate(ranked, start=1):
        item["rank"] = idx

    return {
        "horizon": f"{h_weeks}w",
        "lead_weeks": h_weeks,
        "active_band_mode": active_mode,
        "best_candidate_id": ranked[0]["candidate_id"],
        "best_gate_verdict": ranked[0]["gate_verdict"],
        "ranked_candidates": ranked,
    }


def load_weekly_inputs():
    fred_dir = rbf.find_latest_live_dir(
        "fred",
        ["fred_DCOILBRENTEU.csv", "fred_DHHNGSP.csv", "fred_VIXCLS.csv", "fred_T10Y2Y.csv", "fred_BAA10Y.csv", "fred_NFCI.csv", "fred_ICSA.csv"],
    )
    if fred_dir is None:
        raise FileNotFoundError("No live FRED vintage directory found.")

    brent_raw = shf.parse_fred_csv(fred_dir / "fred_DCOILBRENTEU.csv")
    hh_raw = shf.parse_fred_csv(fred_dir / "fred_DHHNGSP.csv")
    vix_raw = shf.parse_fred_csv(fred_dir / "fred_VIXCLS.csv")
    t10y2y_raw = shf.parse_fred_csv(fred_dir / "fred_T10Y2Y.csv")
    baa_raw = shf.parse_fred_csv(fred_dir / "fred_BAA10Y.csv")
    nfci_raw = shf.parse_fred_csv(fred_dir / "fred_NFCI.csv")
    icsa_raw = shf.parse_fred_csv(fred_dir / "fred_ICSA.csv")
    gold_raw = shf.parse_yahoo_json(fred_dir / "yahoo_gold.json")
    gspc_raw = shf.parse_yahoo_json(fred_dir / "yahoo_gspc.json")

    max_dt = max(
        brent_raw[-1][0] if brent_raw else datetime.date(2000, 1, 7),
        hh_raw[-1][0] if hh_raw else datetime.date(2000, 1, 7),
        vix_raw[-1][0] if vix_raw else datetime.date(2000, 1, 7),
        gold_raw[-1][0] if gold_raw else datetime.date(2000, 1, 7),
        gspc_raw[-1][0] if gspc_raw else datetime.date(2000, 1, 7),
    )
    days_back = (max_dt.weekday() - 4) % 7
    last_fri = max_dt - datetime.timedelta(days=days_back)
    fridays: list[datetime.date] = []
    cur = datetime.date(2000, 1, 7)
    while cur <= last_fri:
        fridays.append(cur)
        cur += datetime.timedelta(days=7)

    w = {
        "brent": shf.build_weekly_friday_map(brent_raw, fridays, "mean_7d"),
        "hh_gas": shf.build_weekly_friday_map(hh_raw, fridays, "mean_7d"),
        "gold": shf.build_weekly_friday_map(gold_raw, fridays, "last_le"),
        "sp500": shf.build_weekly_friday_map(gspc_raw, fridays, "last_le"),
        "vix": shf.build_weekly_friday_map(vix_raw, fridays, "last_le"),
        "t10y2y": shf.build_weekly_friday_map(t10y2y_raw, fridays, "last_le"),
        "baa10y": shf.build_weekly_friday_map(baa_raw, fridays, "last_le"),
        "nfci": shf.build_weekly_friday_map(nfci_raw, fridays, "last_le"),
        "icsa": shf.build_weekly_friday_map(icsa_raw, fridays, "last_le"),
    }
    return fridays, w


def build_feature_matrices(fridays: list[datetime.date], w: dict[str, list[float | None]], aid: str):
    n = len(fridays)
    sa = w[aid]
    base_feats: list[list[float] | None] = [None] * n
    full_feats: list[list[float] | None] = [None] * n

    def _logret(arr: list[float | None], t: int, lag: int) -> float | None:
        if t < lag or arr[t] is None or arr[t - lag] is None or arr[t] <= 0 or arr[t - lag] <= 0:
            return None
        return math.log(arr[t]) - math.log(arr[t - lag])

    for t in range(52, n):
        r1 = _logret(sa, t, 1)
        r4 = _logret(sa, t, 4)
        r12 = _logret(sa, t, 12)
        if r1 is None or r4 is None or r12 is None:
            continue
        doy = fridays[t].timetuple().tm_yday
        ang = 2.0 * math.pi * doy / 365.25
        xb = [1.0, math.sin(ang), math.cos(ang), r1, r4, r12]

        zvix = shf.zscore_trailing(w["vix"], t, 52)
        dvix = (w["vix"][t] - w["vix"][t - 1]) / 10.0 if w["vix"][t] is not None and w["vix"][t - 1] is not None else 0.0
        zt10 = shf.zscore_trailing(w["t10y2y"], t, 52)
        zbaa = shf.zscore_trailing(w["baa10y"], t, 52)
        znfci = shf.zscore_trailing(w["nfci"], t, 52)
        zicsa = shf.zscore_trailing(w["icsa"], t, 52)
        other_m: list[float] = []
        for ok in ("brent", "hh_gas", "gold", "sp500"):
            if ok != aid:
                om1 = _logret(w[ok], t, 1)
                om4 = _logret(w[ok], t, 4)
                other_m.append(om1 if om1 is not None else 0.0)
                other_m.append(om4 if om4 is not None else 0.0)
        base_feats[t] = xb
        full_feats[t] = xb + [zvix, dvix, zt10, zbaa, znfci, zicsa] + other_m
    return base_feats, full_feats


def _map_series_to_aid(name: str) -> str | None:
    s = name.lower()
    if "gold" in s or "ذهب" in s:
        return "gold"
    if "brent" in s or "برنت" in s:
        return "brent"
    if "henry" in s or "غاز" in s:
        return "hh_gas"
    if "s&p" in s or "sp500" in s:
        return "sp500"
    return None


def main() -> int:
    STAGE4_DIR.mkdir(parents=True, exist_ok=True)
    drift = read_json(STAGE4_DIR / "drift_monitor_report.json")
    short_fc = read_json(STAGE4_DIR / "short_horizon_forecast.json")
    short_assets = short_fc.get("assets", {}) if isinstance(short_fc.get("assets"), dict) else {}

    fridays, w = load_weekly_inputs()
    asset_labels = {
        "gold": "الذهب (Gold Futures)",
        "brent": "نفط برنت (Brent Crude)",
        "hh_gas": "الغاز الطبيعي (Henry Hub)",
        "sp500": "مؤشر S&P 500",
    }

    experiments: dict[str, dict[str, dict]] = {}
    for aid in ("gold", "brent", "hh_gas", "sp500"):
        bf, ff = build_feature_matrices(fridays, w, aid)
        rh_meta = (short_assets.get(aid) or {}).get("return_horizons") or {}
        experiments[aid] = {}
        for lw in (1, 2, 4, 12):
            hk = f"{lw}w"
            active_mode = (rh_meta.get(hk) or {}).get("active_band_mode") or "LEGACY_STATIC_260W"
            experiments[aid][hk] = evaluate_shadow_candidates_for_horizon(
                fridays=fridays,
                spot_arr=w[aid],
                base_feats=bf,
                full_feats=ff,
                h_weeks=lw,
                active_mode=active_mode,
            )

    issues: list[dict] = []
    tac_series = (drift.get("tactical_drift_monitor") or {}).get("series") or []

    # 1) Tactical DRIFT_ALERT / WATCH issues mapped directly to real shadow experiment leaderboards
    for s in tac_series:
        st = s.get("status")
        if st not in ("DRIFT_ALERT", "WATCH"):
            continue
        aid = _map_series_to_aid(str(s.get("series") or ""))
        diag = s.get("drift_diagnosis") or st
        cov = s.get("band_cov_pct")
        leg_cov = s.get("legacy_band_cov_pct")
        comp = s.get("data_completeness_pct")
        severity = "CRITICAL" if st == "DRIFT_ALERT" else "WARNING"

        # Pick worst horizon (preferring 4w or 2w if short-horizon asset)
        chosen_exp = None
        if aid and aid in experiments:
            for pref_h in ("4w", "2w", "1w", "12w"):
                exp = experiments[aid].get(pref_h)
                if exp and exp["best_gate_verdict"] == "RECOMMEND_ADOPT":
                    chosen_exp = exp
                    break
            if chosen_exp is None:
                # Otherwise pick horizon with largest 26w gap from 80%
                cands_h = [experiments[aid][hk] for hk in ("4w", "2w", "1w")]
                chosen_exp = max(
                    cands_h,
                    key=lambda e: abs((e["ranked_candidates"][0]["recent_26w"]["cov_pct"] or 80.0) - 80.0),
                )

        if diag == "MODEL_INTERVAL_TOO_NARROW":
            title_ar = f"إنذار نطاق {s.get('series')}: تغطية P10–P90 منخفضة ({cov}% مقابل هدف 80%)"
            why_ar = (
                f"اكتمال البيانات {comp}% (لا يوجد نقص بالمصدر)، لكن التغطية الحالية {cov}% "
                f"(كانت {leg_cov}% قبل Conformal) أقل من عتبة الإنذار 55%."
            )
        elif diag == "DATA_COMPLETENESS_ISSUE":
            title_ar = f"خلل مصدر بيانات: {s.get('series')} (اكتمال {comp}%)"
            why_ar = "يجب فحص مصدر الجلب وتقارير GitHub Actions قبل أي تعديل على النماذج."
        else:
            title_ar = f"مراقبة معايرة {s.get('series')} ({st})"
            why_ar = f"التغطية الحالية {cov}% (هدف 80%) واكتمال البيانات {comp}%."

        best_cand = chosen_exp["ranked_candidates"][0] if chosen_exp else None
        issues.append(
            {
                "issue_id": f"ISSUE:TAC:{aid or s.get('series')}:{diag}",
                "severity": severity,
                "category": "CALIBRATION" if diag != "DATA_COMPLETENESS_ISSUE" else "DATA_SOURCE",
                "series_label_ar": s.get("series"),
                "asset_id": aid,
                "horizon": chosen_exp["horizon"] if chosen_exp else None,
                "title_ar": title_ar,
                "metric_summary_ar": why_ar,
                "data_completeness_pct": comp,
                "current_cov_pct": cov,
                "legacy_cov_pct": leg_cov,
                "action_recommended": bool(best_cand and best_cand["gate_verdict"] == "RECOMMEND_ADOPT"),
                "top_solution_title_ar": best_cand["title_ar"] if best_cand else "الاستمرار في المراقبة (عينة شهرية/قصيرة)",
                "top_solution_verdict": best_cand["gate_verdict"] if best_cand else "SHADOW_WATCH",
                "experiment": chosen_exp,
            }
        )

    # 2) One-sided tail-miss skew detector (recent 26w) — catches downward overshoot even before DRIFT_ALERT
    for aid in ("gold", "brent", "hh_gas", "sp500"):
        for hk in ("1w", "2w", "4w", "12w"):
            exp = experiments[aid][hk]
            cur_row = next((c for c in exp["ranked_candidates"] if c["candidate_id"] == "CURRENT_ACTIVE"), None)
            if not cur_row:
                continue
            r26 = cur_row["recent_26w"]
            lows, highs = r26["low_miss"], r26["high_miss"]
            mx, mn = max(lows, highs), min(lows, highs)
            # Flag severe asymmetry: at least 7 misses on one side and >= 2.5x the opposite side
            if mx >= 7 and mx >= 2.5 * max(1, mn):
                issue_id = f"ISSUE:SKEW:{aid}:{hk}"
                # Avoid duplicate critical noise if already flagged on exact same asset+horizon
                if any(i["asset_id"] == aid and i["horizon"] == hk for i in issues):
                    continue
                side_ar = "نزولياً تحت P10" if lows > highs else "صعودياً فوق P90"
                best_cand = exp["ranked_candidates"][0]
                issues.append(
                    {
                        "issue_id": issue_id,
                        "severity": "CRITICAL" if (hk != "12w" and mx >= 7 and mn == 0) else "WARNING",
                        "category": "TAIL_SKEW",
                        "series_label_ar": asset_labels[aid],
                        "asset_id": aid,
                        "horizon": hk,
                        "title_ar": f"انحياز ذيل {side_ar}: {asset_labels[aid]} ({hk})",
                        "metric_summary_ar": (
                            f"في آخر 26 أسبوعاً: {lows} اختراقات تحت P10 مقابل {highs} فوق P90 "
                            f"(تغطية {r26['cov_pct']}% مقابل هدف 80%)."
                        ),
                        "data_completeness_pct": 100.0,
                        "current_cov_pct": r26["cov_pct"],
                        "legacy_cov_pct": None,
                        "action_recommended": bool(best_cand["gate_verdict"] == "RECOMMEND_ADOPT"),
                        "top_solution_title_ar": best_cand["title_ar"],
                        "top_solution_verdict": best_cand["gate_verdict"],
                        "experiment": exp,
                    }
                )

    # 3) Live L5_SELECTIVE ledger readiness / drift alert
    l5_mon = drift.get("l5_live_monitor") or {}
    if l5_mon.get("drift_status") == "DRIFT_ALERT":
        issues.append(
            {
                "issue_id": "ISSUE:L5:LIVE_DRIFT_ALERT",
                "severity": "CRITICAL",
                "category": "L5_LIVE_DRIFT",
                "series_label_ar": "مكتب L5_SELECTIVE الحي",
                "asset_id": None,
                "horizon": "1w-4w",
                "title_ar": "إنذار انحراف حي في دفتر L5_SELECTIVE المجمّد",
                "metric_summary_ar": (
                    f"نضج {l5_mon.get('n_matured')}/{l5_mon.get('n_total')} وتجاوز Page-Hinkley عتبة الإنذار."
                ),
                "data_completeness_pct": 100.0,
                "current_cov_pct": l5_mon.get("in_band_pct"),
                "legacy_cov_pct": None,
                "action_recommended": True,
                "top_solution_title_ar": "تشغيل إعادة تقليم أسبوعية كاملة (run_controlled_ablation.py) ومراجعة الميزات",
                "top_solution_verdict": "RECOMMEND_ADOPT",
                "experiment": None,
            }
        )

    sev_rank = {"CRITICAL": 0, "WARNING": 1, "INFO": 2}
    issues.sort(key=lambda x: (sev_rank.get(x["severity"], 9), 0 if x["action_recommended"] else 1))

    critical_count = sum(1 for i in issues if i["severity"] == "CRITICAL")
    warning_count = sum(1 for i in issues if i["severity"] == "WARNING")
    recommended_fixes_count = sum(1 for i in issues if i["action_recommended"])

    if critical_count > 0:
        overall_alert_level = "CRITICAL"
    elif warning_count > 0:
        overall_alert_level = "WARNING"
    else:
        overall_alert_level = "OK"

    payload = {
        "schema_version": SCHEMA_VERSION,
        "generated_at": utc_now_iso(),
        "is_imputed": False,
        "auto_mutates_production": False,
        "overall_alert_level": overall_alert_level,
        "counts": {
            "critical": critical_count,
            "warning": warning_count,
            "total_issues": len(issues),
            "recommended_fixes": recommended_fixes_count,
        },
        "l5_live_readiness": {
            "n_matured": l5_mon.get("n_matured", 0),
            "n_total": l5_mon.get("n_total", 18),
            "required_min_n": l5_mon.get("required_min_n_for_drift", 10),
            "drift_status": l5_mon.get("drift_status", "INSUFFICIENT_LIVE_N"),
        },
        "issues": issues,
        "candidate_catalog": CANDIDATE_META,
        "experiments_summary": [
            {
                "asset_id": aid,
                "label_ar": asset_labels[aid],
                "horizon": hk,
                "active_band_mode": experiments[aid][hk]["active_band_mode"],
                "best_candidate_id": experiments[aid][hk]["best_candidate_id"],
                "best_gate_verdict": experiments[aid][hk]["best_gate_verdict"],
                "current_26w_cov_pct": next(
                    c["recent_26w"]["cov_pct"]
                    for c in experiments[aid][hk]["ranked_candidates"]
                    if c["candidate_id"] == "CURRENT_ACTIVE"
                ),
                "best_26w_cov_pct": experiments[aid][hk]["ranked_candidates"][0]["recent_26w"]["cov_pct"],
                "current_26w_winkler": next(
                    c["recent_26w"]["winkler"]
                    for c in experiments[aid][hk]["ranked_candidates"]
                    if c["candidate_id"] == "CURRENT_ACTIVE"
                ),
                "best_26w_winkler": experiments[aid][hk]["ranked_candidates"][0]["recent_26w"]["winkler"],
            }
            for aid in ("gold", "brent", "hh_gas", "sp500")
            for hk in ("1w", "2w", "4w", "12w")
        ],
    }

    tmp = OUT_PATH.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, OUT_PATH)

    print(
        json.dumps(
            {
                "generated_at": payload["generated_at"],
                "overall_alert_level": overall_alert_level,
                "counts": payload["counts"],
                "top_issues": [
                    {
                        "id": i["issue_id"],
                        "severity": i["severity"],
                        "horizon": i["horizon"],
                        "top_solution": i["experiment"]["best_candidate_id"] if i.get("experiment") else None,
                        "verdict": i["top_solution_verdict"],
                    }
                    for i in issues
                ],
            },
            ensure_ascii=False,
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
