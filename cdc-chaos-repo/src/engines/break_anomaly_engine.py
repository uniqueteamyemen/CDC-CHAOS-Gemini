#!/usr/bin/env python3
"""
CDC-CHAOS Unified Stage A — Break & Anomaly Discovery Engine (Pure Python 3 stdlib)

Ports the blind structural-break & co-fracture detector (Page-Hinkley up/down,
60-day OLS slope z-score, 252-day vol-normalised drawdown, L1 slope-break
magnitude, and causal 3-year rolling quantiles shifted 1 day) directly onto
CDC-CHAOS's live FRED + Yahoo + NOAA + WB + NASA POWER vintages, requiring
ZERO external Python packages (no numpy/pandas/scipy).

Strict invariants:
  - is_imputed = false (never interpolates missing prints; business-day state
    uses only observed prints with NFCI +4d and ICSA +4d publication lag).
  - Strictly causal rolling quantiles (window=756, min_periods=252, shift(1)).
  - Outputs runs/stage4/break_anomaly_live.json and BREAK_ANOMALY_LIVE.md.
"""

from __future__ import annotations

import bisect
import datetime
import json
import math
import re
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
INGEST_DIR = REPO_ROOT / "src" / "live_ingestion"
OUT_DIR = REPO_ROOT / "runs" / "stage4"
sys.path.insert(0, str(INGEST_DIR))

import ingest_platforms as ip  # noqa: E402

COLUMNS = [f"S_{i:02d}" for i in range(1, 9)]
COLUMN_META = {
    "S_01": {"series": "Yahoo ^GSPC", "role": "US Equity Benchmark"},
    "S_02": {"series": "Yahoo GC=F", "role": "Gold Safe-Haven Surge"},
    "S_03": {"series": "FRED VIXCLS", "role": "Equity Implied Volatility"},
    "S_04": {"series": "FRED T10Y2Y", "role": "10Y-2Y Yield Curve"},
    "S_05": {"series": "FRED BAA10Y", "role": "Moody's Baa Credit Spread"},
    "S_06": {"series": "FRED NFCI (+4d)", "role": "Chicago Fed Financial Conditions"},
    "S_07": {"series": "FRED ICSA (+4d)", "role": "Initial Jobless Claims"},
    "S_08": {"series": "FRED DCOILBRENTEU", "role": "Brent Crude Spot"},
}

PH_ALPHA = 0.1
MAD_SCALE = 1.4826
EPS = 1e-12
Z_CAP = 6.0
Q_WINDOW = 756
Q_MIN = 252


def utc_now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def find_latest_fred_snapshot_dir() -> Path:
    fred_root = REPO_ROOT / "runs" / "live_vintages" / "fred"
    if not fred_root.exists():
        raise FileNotFoundError("Missing runs/live_vintages/fred directory")
    dirs = sorted(
        [
            d
            for d in fred_root.iterdir()
            if d.is_dir() and re.match(r"^\d{4}-\d{2}-\d{2}(?:__[a-fA-F0-9]+)?$", d.name)
        ],
        key=lambda d: (d.name[:10], d.stat().st_mtime),
        reverse=True,
    )
    for d in dirs:
        if (d / "fred_VIXCLS.csv").exists() and (d / "yahoo_gspc.json").exists():
            return d
    raise FileNotFoundError("No valid FRED+Yahoo snapshot found under runs/live_vintages/fred/")


def load_daily_matrix_from_live_vintage(snap: Path) -> tuple[list[datetime.date], dict[str, list[float]]]:
    # NFCI (+4d) and ICSA (+4d) enforce actual release publication availability lag
    series_map = {
        "S_01": ip.parse_yahoo_chart_json((snap / "yahoo_gspc.json").read_text(encoding="utf-8"))[0],
        "S_02": ip.parse_yahoo_chart_json((snap / "yahoo_gold.json").read_text(encoding="utf-8"))[0],
        "S_03": ip.parse_fred_csv((snap / "fred_VIXCLS.csv").read_text(encoding="utf-8"), 0)[0],
        "S_04": ip.parse_fred_csv((snap / "fred_T10Y2Y.csv").read_text(encoding="utf-8"), 0)[0],
        "S_05": ip.parse_fred_csv((snap / "fred_BAA10Y.csv").read_text(encoding="utf-8"), 0)[0],
        "S_06": ip.parse_fred_csv((snap / "fred_NFCI.csv").read_text(encoding="utf-8"), 4)[0],
        "S_07": ip.parse_fred_csv((snap / "fred_ICSA.csv").read_text(encoding="utf-8"), 4)[0],
        "S_08": ip.parse_fred_csv((snap / "fred_DCOILBRENTEU.csv").read_text(encoding="utf-8"), 0)[0],
    }

    start_d = datetime.date(2000, 8, 30)
    end_d = max(max(mp.keys()) for mp in series_map.values() if mp)
    b_days = [
        start_d + datetime.timedelta(days=k)
        for k in range((end_d - start_d).days + 1)
        if (start_d + datetime.timedelta(days=k)).weekday() < 5
    ]

    last_v: dict[str, float | None] = {col: None for col in COLUMNS}
    for col in COLUMNS:
        prior = [dt for dt in series_map[col] if dt < start_d]
        if prior:
            last_v[col] = series_map[col][max(prior)]

    all_upd = {col: sorted(series_map[col].items()) for col in COLUMNS}
    ptrs = {col: 0 for col in COLUMNS}

    dates: list[datetime.date] = []
    matrix: dict[str, list[float]] = {col: [] for col in COLUMNS}
    for dt in b_days:
        for col in COLUMNS:
            items = all_upd[col]
            p = ptrs[col]
            while p < len(items) and items[p][0] <= dt:
                last_v[col] = items[p][1]
                p += 1
            ptrs[col] = p
        if all(last_v[col] is not None for col in COLUMNS):
            dates.append(dt)
            for col in COLUMNS:
                matrix[col].append(float(last_v[col]))  # type: ignore[arg-type]
    return dates, matrix


def _median_sorted(s: list[float]) -> float:
    m = len(s)
    mid = m // 2
    if m % 2 == 1:
        return s[mid]
    return 0.5 * (s[mid - 1] + s[mid])


def _quantile_linear(sorted_vals: list[float], q: float) -> float:
    m = len(sorted_vals)
    if m == 0:
        return math.nan
    if m == 1:
        return sorted_vals[0]
    pos = (m - 1) * q
    lo = int(math.floor(pos))
    hi = int(math.ceil(pos))
    if lo == hi:
        return sorted_vals[lo]
    return sorted_vals[lo] * (hi - pos) + sorted_vals[hi] * (pos - lo)


def _std_ddof1(vals: list[float]) -> float:
    m = len(vals)
    if m < 2:
        return math.nan
    mean = sum(vals) / m
    var = sum((v - mean) ** 2 for v in vals) / (m - 1)
    return math.sqrt(max(0.0, var))


def _rolling_ols_slopes(vals: list[float], window: int) -> list[float]:
    n = len(vals)
    out = [math.nan] * n
    if n < window or window < 2:
        return out
    mean_x = 0.5 * (window - 1)
    xc = [j - mean_x for j in range(window)]
    denom = sum(x * x for x in xc)
    for i in range(window - 1, n):
        chunk = vals[i - window + 1 : i + 1]
        if any(math.isnan(v) for v in chunk):
            continue
        num = sum(xc[j] * chunk[j] for j in range(window))
        out[i] = num / denom
    return out


def page_hinkley(changes: list[float], alpha: float = PH_ALPHA) -> tuple[list[float], list[float]]:
    n = len(changes)
    up = [0.0] * n
    down = [0.0] * n
    mean = math.nan
    for i, value in enumerate(changes):
        if math.isnan(value):
            up[i] = up[i - 1] if i > 0 else 0.0
            down[i] = down[i - 1] if i > 0 else 0.0
            continue
        mean = value if math.isnan(mean) else alpha * value + (1.0 - alpha) * mean
        dev = value - mean
        prev_up = up[i - 1] if i > 0 else 0.0
        prev_down = down[i - 1] if i > 0 else 0.0
        up[i] = max(0.0, (1.0 - alpha) * prev_up + dev)
        down[i] = max(0.0, (1.0 - alpha) * prev_down - dev)
    return up, down


def drawdown_norm_series(levels: list[float], changes: list[float], window: int = 252) -> tuple[list[float], list[float]]:
    n = len(levels)
    dd = [math.nan] * n
    dd_norm = [math.nan] * n
    for i in range(window - 1, n):
        peak = max(levels[i - window + 1 : i + 1])
        d_val = levels[i] - peak
        dd[i] = d_val
        ch_win = [v for v in changes[i - window + 1 : i + 1] if not math.isnan(v)]
        if len(ch_win) >= window - 1:
            vol = _std_ddof1(ch_win)
            if not math.isnan(vol) and vol > 0.0:
                dd_norm[i] = d_val / vol
    return dd, dd_norm


def robust_z_rolling(series: list[float], baseline: int) -> list[float]:
    n = len(series)
    meds = [math.nan] * n
    stds = [math.nan] * n
    for i in range(baseline - 1, n):
        win = series[i - baseline + 1 : i + 1]
        if any(math.isnan(v) for v in win):
            continue
        meds[i] = _median_sorted(sorted(win))
        stds[i] = _std_ddof1(win)

    abs_dev = [math.nan if math.isnan(meds[i]) or math.isnan(series[i]) else abs(series[i] - meds[i]) for i in range(n)]
    out = [math.nan] * n
    for i in range(baseline - 1, n):
        if math.isnan(meds[i]):
            continue
        dev_win = abs_dev[i - baseline + 1 : i + 1]
        if any(math.isnan(v) for v in dev_win):
            continue
        mad = _median_sorted(sorted(dev_win))
        std = stds[i] if not math.isnan(stds[i]) else 0.0
        scale = max(mad * MAD_SCALE, EPS * 10.0, 0.25 * std)
        z = (series[i] - meds[i]) / scale
        out[i] = max(-Z_CAP, min(Z_CAP, z))
    return out


def l1_slope_break_daily(changes: list[float], window: int = 252) -> list[float]:
    n = len(changes)
    half = max(3, window // 2)
    slopes = _rolling_ols_slopes(changes, half)
    magnitude = [math.nan] * n
    for i in range(half, n):
        r = slopes[i]
        p = slopes[i - half]
        if not math.isnan(r) and not math.isnan(p):
            magnitude[i] = abs(r - p)

    diffs2 = [math.nan] * n
    for i in range(1, n):
        if not math.isnan(changes[i]) and not math.isnan(changes[i - 1]):
            diffs2[i] = changes[i] - changes[i - 1]

    meds = [math.nan] * n
    stds = [math.nan] * n
    for i in range(window - 1, n):
        win = diffs2[i - window + 1 : i + 1]
        if any(math.isnan(v) for v in win):
            continue
        meds[i] = _median_sorted(sorted(win))
        stds[i] = _std_ddof1(win)

    abs_dev = [math.nan if math.isnan(meds[i]) or math.isnan(diffs2[i]) else abs(diffs2[i] - meds[i]) for i in range(n)]
    out = [math.nan] * n
    for i in range(window - 1, n):
        if math.isnan(magnitude[i]) or math.isnan(meds[i]):
            continue
        dev_win = abs_dev[i - window + 1 : i + 1]
        if any(math.isnan(v) for v in dev_win):
            continue
        mad = _median_sorted(sorted(dev_win))
        std = stds[i] if not math.isnan(stds[i]) else 0.0
        scale = max(mad * MAD_SCALE, EPS * 10.0, 0.25 * std)
        out[i] = magnitude[i] / scale
    return out


def causal_rolling_quantile_shift1(
    series: list[float],
    q: float,
    window: int = Q_WINDOW,
    min_periods: int = Q_MIN,
) -> list[float]:
    """Strictly causal quantile at index i using series[max(0, i-window):i] (shift(1))."""
    n = len(series)
    out = [math.nan] * n
    buf: list[float] = []
    for i in range(1, n):
        add_v = series[i - 1]
        if not math.isnan(add_v):
            bisect.insort(buf, add_v)
        rem_idx = i - 1 - window
        if rem_idx >= 0:
            rem_v = series[rem_idx]
            if not math.isnan(rem_v):
                pos = bisect.bisect_left(buf, rem_v)
                if pos < len(buf):
                    buf.pop(pos)
        if len(buf) >= min_periods:
            out[i] = _quantile_linear(buf, q)
    return out


def compute_blind_co_fracture(dates: list[datetime.date], matrix: dict[str, list[float]]) -> dict:
    n = len(dates)
    col_states: dict[str, list[str]] = {}
    snapshot: dict[str, dict] = {}
    q_recent_episodes: list[dict] = []
    candidates: list[dict] = []

    cutoff_90d = dates[-1] - datetime.timedelta(days=90)

    for col in COLUMNS:
        levels = matrix[col]
        changes = [math.nan] + [levels[i] - levels[i - 1] for i in range(1, n)]
        ph_up, ph_down = page_hinkley(changes)
        _, dd_norm = drawdown_norm_series(levels, changes, 252)
        slopes_60 = _rolling_ols_slopes(levels, 60)
        trend_z = robust_z_rolling(slopes_60, 252)
        l1_sb = l1_slope_break_daily(changes, 252)

        q_up = causal_rolling_quantile_shift1(ph_up, 0.98)
        q_trend = causal_rolling_quantile_shift1(trend_z, 0.95)
        q_down = causal_rolling_quantile_shift1(ph_down, 0.98)
        q_dd = causal_rolling_quantile_shift1(dd_norm, 0.02)
        q_slope = causal_rolling_quantile_shift1(l1_sb, 0.98)

        states = ["NORMAL"] * n
        up_ratio = [math.nan] * n
        down_ratio = [math.nan] * n

        for i in range(n):
            u_core = (
                not math.isnan(q_up[i])
                and not math.isnan(q_trend[i])
                and ph_up[i] >= q_up[i]
                and trend_z[i] >= q_trend[i]
            )
            d_core = (
                not math.isnan(q_down[i])
                and ph_down[i] >= q_down[i]
                and (
                    (not math.isnan(q_dd[i]) and not math.isnan(dd_norm[i]) and dd_norm[i] <= q_dd[i])
                    or (not math.isnan(q_slope[i]) and not math.isnan(l1_sb[i]) and l1_sb[i] >= q_slope[i])
                )
            )
            u_tens = (
                (not math.isnan(q_up[i]) and ph_up[i] >= q_up[i])
                or (not math.isnan(q_trend[i]) and not math.isnan(trend_z[i]) and trend_z[i] >= q_trend[i])
            )
            d_tens = (
                (not math.isnan(q_down[i]) and ph_down[i] >= q_down[i])
                or (not math.isnan(q_dd[i]) and not math.isnan(dd_norm[i]) and dd_norm[i] <= q_dd[i])
                or (not math.isnan(q_slope[i]) and not math.isnan(l1_sb[i]) and l1_sb[i] >= q_slope[i])
            )
            if u_core:
                states[i] = "UPWARD_BREAK"
            elif d_core:
                states[i] = "DOWNWARD_BREAK"
            elif u_tens or d_tens:
                states[i] = "PRE_BREAK_TENSION"

            if not math.isnan(q_up[i]) and q_up[i] > 0:
                up_ratio[i] = ph_up[i] / q_up[i]
            if not math.isnan(q_down[i]) and q_down[i] > 0:
                down_ratio[i] = ph_down[i] / q_down[i]

        col_states[col] = states
        last = n - 1
        s_now = states[last]
        u_p = up_ratio[last]
        d_p = down_ratio[last]

        recent_slice = states[max(0, n - 20) : n]
        days_break_20 = sum(1 for s in recent_slice if s in ("UPWARD_BREAK", "DOWNWARD_BREAK"))
        days_tens_20 = sum(1 for s in recent_slice if s == "PRE_BREAK_TENSION")
        pressure = max(0.0 if math.isnan(u_p) else u_p, 0.0 if math.isnan(d_p) else d_p)
        score = pressure + 0.15 * days_break_20 + 0.05 * days_tens_20
        direction = (
            "upward"
            if (0.0 if math.isnan(u_p) else u_p) >= (0.0 if math.isnan(d_p) else d_p)
            else "downward"
        )

        snapshot[col] = {
            "series": COLUMN_META[col]["series"],
            "role": COLUMN_META[col]["role"],
            "state": s_now,
            "level": round(levels[last], 4),
            "ph_up": round(ph_up[last], 4),
            "ph_down": round(ph_down[last], 4),
            "drawdown_norm": round(dd_norm[last], 4) if not math.isnan(dd_norm[last]) else None,
            "trend_slope_z": round(trend_z[last], 4) if not math.isnan(trend_z[last]) else None,
            "l1_slope_break": round(l1_sb[last], 4) if not math.isnan(l1_sb[last]) else None,
            "up_pressure_ratio": round(u_p, 3) if not math.isnan(u_p) else None,
            "down_pressure_ratio": round(d_p, 3) if not math.isnan(d_p) else None,
            "days_in_break_20d": days_break_20,
            "days_tension_20d": days_tens_20,
        }

        if s_now != "NORMAL" or days_break_20 > 0 or days_tens_20 >= 3 or score >= 1.0:
            candidates.append(
                {
                    "column": col,
                    "series": COLUMN_META[col]["series"],
                    "state": s_now,
                    "direction": direction,
                    "score": round(score, 3),
                    "days_in_break_20d": days_break_20,
                    "days_tension_20d": days_tens_20,
                    "up_pressure": round(u_p, 3) if not math.isnan(u_p) else None,
                    "down_pressure": round(d_p, 3) if not math.isnan(d_p) else None,
                }
            )

        active_state = None
        ep_start = None
        ep_days = 0
        for i, dt in enumerate(dates):
            if dt < cutoff_90d:
                continue
            st = states[i]
            if st != "NORMAL":
                if active_state == st:
                    ep_days += 1
                else:
                    if active_state is not None and ep_start is not None:
                        q_recent_episodes.append(
                            {
                                "column": col,
                                "series": COLUMN_META[col]["series"],
                                "state": active_state,
                                "start": ep_start.isoformat(),
                                "end": dates[i - 1].isoformat(),
                                "days": ep_days,
                            }
                        )
                    active_state = st
                    ep_start = dt
                    ep_days = 1
            else:
                if active_state is not None and ep_start is not None:
                    q_recent_episodes.append(
                        {
                            "column": col,
                            "series": COLUMN_META[col]["series"],
                            "state": active_state,
                            "start": ep_start.isoformat(),
                            "end": dates[i - 1].isoformat(),
                            "days": ep_days,
                        }
                    )
                    active_state = None
                    ep_start = None
                    ep_days = 0
        if active_state is not None and ep_start is not None:
            q_recent_episodes.append(
                {
                    "column": col,
                    "series": COLUMN_META[col]["series"],
                    "state": active_state,
                    "start": ep_start.isoformat(),
                    "end": dates[-1].isoformat(),
                    "days": ep_days,
                }
            )

    candidates.sort(key=lambda item: -item["score"])

    cf_daily = [
        sum(1 for col in COLUMNS if col_states[col][i] in ("UPWARD_BREAK", "DOWNWARD_BREAK"))
        for i in range(n)
    ]
    tension_daily = [
        sum(1 for col in COLUMNS if col_states[col][i] == "PRE_BREAK_TENSION")
        for i in range(n)
    ]
    cf_now = cf_daily[-1]
    tension_now = tension_daily[-1]
    cf_20 = cf_daily[max(0, n - 20) : n]
    cf_recent_mean = sum(cf_20) / len(cf_20)
    cf_slope = cf_now - cf_20[0]

    if cf_now >= 4 or cf_recent_mean >= 3.0:
        regime = "elevated co-fracture regime"
    elif cf_now >= 2 or cf_recent_mean >= 1.5:
        regime = "moderate co-fracture regime"
    elif cf_now >= 1 or tension_now >= 2:
        regime = "localised stress"
    else:
        regime = "calm"

    return {
        "engine": "CDC-CHAOS/blind-break-co-fracture (pure stdlib)",
        "as_of": dates[-1].isoformat(),
        "rows_evaluated": n,
        "co_fracture_now": cf_now,
        "tension_now": tension_now,
        "co_fracture_20d_mean": round(cf_recent_mean, 2),
        "co_fracture_20d_change": int(cf_slope),
        "regime": regime,
        "active_break_columns": [c for c in COLUMNS if snapshot[c]["state"] in ("UPWARD_BREAK", "DOWNWARD_BREAK")],
        "tension_columns": [c for c in COLUMNS if snapshot[c]["state"] == "PRE_BREAK_TENSION"],
        "snapshot": snapshot,
        "candidates": candidates,
        "recent_90d_episodes": q_recent_episodes,
    }, cf_daily, tension_daily


def compute_co_fracture_vs_v11_quiet_telemetry(
    dates: list[datetime.date],
    matrix: dict[str, list[float]],
    cf_daily: list[int],
    tension_daily: list[int],
) -> dict:
    """Measure Co-Fracture (cf>=1 or tension>=2) frequency & annualized episodes while v1.1 == QUIET (2005-2026)."""
    friday_indices = [i for i, dt in enumerate(dates) if dt.weekday() == 4]
    cols = list(ip.RM_V11_CONFIG["directions"].keys())
    dirs = ip.RM_V11_CONFIG["directions"]
    log_cols = set(ip.RM_V11_CONFIG["log_returns"])
    abs_cols = set(ip.RM_V11_CONFIG["absolute_move"])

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
    weekly_states: list[tuple[datetime.date, str]] = []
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
        weekly_states.append((dates[idx], cur_state))

    post_2005_start = datetime.date(2005, 1, 7)
    w_ptr = 0
    common_days = 0
    quiet_days = 0
    active_quiet_days = 0
    hard_break_quiet_days = 0
    episodes_any = 0
    episodes_hard = 0
    prev_any = False
    prev_hard = False
    first_common_dt: datetime.date | None = None

    for i, dt in enumerate(dates):
        while w_ptr + 1 < len(weekly_states) and weekly_states[w_ptr + 1][0] <= dt:
            w_ptr += 1
        if dt < post_2005_start or weekly_states[w_ptr][0] > dt:
            continue
        if first_common_dt is None:
            first_common_dt = dt
        common_days += 1
        is_quiet = weekly_states[w_ptr][1] == "QUIET"
        if is_quiet:
            quiet_days += 1
        is_any = is_quiet and (cf_daily[i] >= 1 or tension_daily[i] >= 2)
        is_hard = is_quiet and (cf_daily[i] >= 1)
        if is_any:
            active_quiet_days += 1
            if not prev_any:
                episodes_any += 1
        if is_hard:
            hard_break_quiet_days += 1
            if not prev_hard:
                episodes_hard += 1
        prev_any = is_any
        prev_hard = is_hard

    years = ((dates[-1] - first_common_dt).days / 365.25) if first_common_dt else 1.0
    quiet_years = years * (quiet_days / max(1, common_days))
    return {
        "evaluation_span": f"{first_common_dt.isoformat() if first_common_dt else '—'}..{dates[-1].isoformat()}",
        "matrix_total_business_days": len(dates),
        "common_post_2005_days": common_days,
        "v11_quiet_days": quiet_days,
        "years_common_span": round(years, 2),
        "years_in_v11_quiet": round(quiet_years, 2),
        "co_fracture_or_tension_during_quiet_days": active_quiet_days,
        "co_fracture_or_tension_pct_of_quiet_days": round(100.0 * active_quiet_days / max(1, quiet_days), 2),
        "co_fracture_or_tension_episodes_during_quiet": episodes_any,
        "co_fracture_or_tension_episodes_per_quiet_year": round(episodes_any / max(0.1, quiet_years), 2),
        "co_fracture_or_tension_episodes_per_total_year": round(episodes_any / max(0.1, years), 2),
        "hard_break_cf_ge_1_during_quiet_days": hard_break_quiet_days,
        "hard_break_cf_ge_1_pct_of_quiet_days": round(100.0 * hard_break_quiet_days / max(1, quiet_days), 2),
        "hard_break_cf_ge_1_episodes_during_quiet": episodes_hard,
        "hard_break_cf_ge_1_episodes_per_quiet_year": round(episodes_hard / max(0.1, quiet_years), 2),
    }


def load_json_safe(p: Path) -> dict | None:
    if not p.exists():
        return None
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        return None


def main() -> int:
    snap = find_latest_fred_snapshot_dir()
    dates, matrix = load_daily_matrix_from_live_vintage(snap)
    co_fracture, cf_daily, tension_daily = compute_blind_co_fracture(dates, matrix)
    quiet_telemetry = compute_co_fracture_vs_v11_quiet_telemetry(dates, matrix, cf_daily, tension_daily)

    v11_live = load_json_safe(REPO_ROOT / "runs" / "live_vintages" / "fred" / "reverse_miner_v11_live.json") or {}
    registry = load_json_safe(REPO_ROOT / "runs" / "live_vintages" / "platform_registry.json") or {}
    nasa_witness = load_json_safe(REPO_ROOT / "runs" / "live_vintages" / "nasa_power" / "palm_belt_witness.json") or {}

    platforms = registry.get("platforms", {})
    noaa_reading = (platforms.get("noaa_cpc") or {}).get("reading", {})
    wb_reading = (platforms.get("wb_pink_sheet") or {}).get("reading", {})
    prices = wb_reading.get("prices_usd_mt", {})

    v11_latest = v11_live.get("latest", {})
    v11_state = v11_latest.get("state", "QUIET")
    v11_breadth = int(v11_latest.get("breadth", 0) or 0)

    dashboard = load_json_safe(REPO_ROOT / "runs" / "stage4" / "live_dashboard.json") or {}
    approved = dashboard.get("approved_frozen_bridges", [])
    enso_state = (approved[0].get("enso_state") if approved else {}) or {}
    rel_nino = enso_state.get("nino34_causal_rel_anom_C")

    # Operational CLSD stress tail activation is strictly gated by backtested v1.1 (WATCH/ALARM)
    v11_stress_active = v11_state in ("WATCH", "ALARM")
    co_fracture_local_active = co_fracture["co_fracture_now"] >= 1 or co_fracture["tension_now"] >= 2
    telemetry_status = (
        "COINCIDES_WITH_V11_STRESS"
        if (v11_stress_active and co_fracture_local_active)
        else "UNBACKTESTED_LOCAL_TENSION"
        if co_fracture_local_active
        else "QUIET"
    )
    climate_break_active = rel_nino is not None and abs(float(rel_nino)) >= 0.5

    payload = {
        "schema_version": "cdc-chaos-break-anomaly-live-v2",
        "generated_at": utc_now_iso(),
        "is_imputed": False,
        "fred_snapshot_dir": str(snap.relative_to(REPO_ROOT)),
        "financial_co_fracture": co_fracture,
        "co_fracture_quiet_telemetry": quiet_telemetry,
        "financial_v11_breadth": {
            "as_of": v11_latest.get("date"),
            "state": v11_state,
            "breadth": v11_breadth,
            "stressed_layers": v11_latest.get("stressed_layers", []),
            "z_scores": v11_latest.get("z_scores", {}),
        },
        "climate_and_physical_anomalies": {
            "noaa_latest_nino34_ym": noaa_reading.get("latest_nino34_ym"),
            "noaa_latest_roni": noaa_reading.get("latest_roni"),
            "causal_rel_nino34_C": rel_nino,
            "climate_break_gate_active": climate_break_active,
            "nasa_palm_belt_witness": nasa_witness.get("monthly_clean_belt_latest"),
            "wb_pink_sheet_reference_period": wb_reading.get("latest_reference_period"),
            "wb_latest_prices_usd_mt": prices,
        },
        "unified_trigger_summary": {
            "financial_break_active": v11_stress_active,
            "tail_gate_source": "Reverse-Miner v1.1 (WATCH/ALARM only)",
            "co_fracture_telemetry_status": telemetry_status,
            "co_fracture_overrides_forecast_tails": False,
            "climate_break_active": climate_break_active,
            "co_fracture_regime": co_fracture["regime"],
            "v11_state": v11_state,
            "recommended_mode": (
                "CLSD_STRESS_TAIL_AND_CLIMATE_FORECAST"
                if (v11_stress_active and climate_break_active)
                else "CLIMATE_BREAK_FORECAST_ACTIVE"
                if climate_break_active
                else "FINANCIAL_STRESS_WATCH"
                if v11_stress_active
                else "BASELINE_CALM"
            ),
        },
    }

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    (OUT_DIR / "break_anomaly_live.json").write_text(
        json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )

    lines = [
        "# CDC-CHAOS Break & Anomaly Discovery Live Report",
        f"Generated: {payload['generated_at']} (`is_imputed=false`, zero external packages)",
        f"- Financial Co-Fracture As-Of (`{telemetry_status}` — telemetry only, does not flip tails): `{co_fracture['as_of']}` · Regime: **{co_fracture['regime']}** (`co_fracture={co_fracture['co_fracture_now']}`, `tension={co_fracture['tension_now']}`)",
        f"- Co-Fracture During `v1.1==QUIET` ({quiet_telemetry['evaluation_span']}): `{quiet_telemetry['co_fracture_or_tension_during_quiet_days']}/{quiet_telemetry['v11_quiet_days']}` quiet days (`{quiet_telemetry['co_fracture_or_tension_pct_of_quiet_days']}%`, `{quiet_telemetry['co_fracture_or_tension_episodes_per_quiet_year']} ep/quiet-yr`); hard `cf>=1`: `{quiet_telemetry['hard_break_cf_ge_1_pct_of_quiet_days']}%` (`{quiet_telemetry['hard_break_cf_ge_1_episodes_per_quiet_year']} ep/quiet-yr`)",
        f"- Financial Breadth v1.1 (Operational Tail Gate): `{v11_latest.get('date')}` -> **{v11_state}** (`{v11_breadth}/8`, stressed={v11_latest.get('stressed_layers', [])})",
        f"- Climate Causal Relative Niño 3.4: `{rel_nino}°C` (gate active=`{climate_break_active}`)",
        f"- Pipeline Trigger Mode: **{payload['unified_trigger_summary']['recommended_mode']}**",
        "",
        "| Col | Series | State | ph_up | ph_down | drawdown_norm | trend_slope_z | l1_slope_break |",
        "|---|---|---|---:|---:|---:|---:|---:|",
    ]
    for col in COLUMNS:
        s = co_fracture["snapshot"][col]
        lines.append(
            f"| {col} | {s['series']} | {s['state']} | {s['ph_up']} | {s['ph_down']} | {s['drawdown_norm']} | {s['trend_slope_z']} | {s['l1_slope_break']} |"
        )
    (OUT_DIR / "BREAK_ANOMALY_LIVE.md").write_text("\n".join(lines) + "\n", encoding="utf-8")

    print(
        f"[break_anomaly] as_of={co_fracture['as_of']} regime={co_fracture['regime']} "
        f"cf={co_fracture['co_fracture_now']} tension={co_fracture['tension_now']} "
        f"telemetry={telemetry_status} quiet_fire={quiet_telemetry['co_fracture_or_tension_pct_of_quiet_days']}% "
        f"({quiet_telemetry['co_fracture_or_tension_episodes_per_quiet_year']}ep/qyr) "
        f"v11={v11_state}({v11_breadth}/8) trigger={payload['unified_trigger_summary']['recommended_mode']}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
