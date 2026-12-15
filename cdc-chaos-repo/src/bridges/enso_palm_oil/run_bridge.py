#!/usr/bin/env python3
"""
CDC-CHAOS Stage 4 Bridge Engine: ENSO -> Palm_oil
Strictly causal, non-imputed, zero-climatology-leakage rolling-origin pipeline.
"""

import argparse
import csv
import datetime
import hashlib
import json
import math
import os
import random
import re
import subprocess
import time
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_RAW_DIR = REPO_ROOT / "data" / "archives" / "enso_palm_oil_2026_11"
DEFAULT_OUT_DIR = REPO_ROOT / "runs" / "stage4" / "enso_palm_oil"

SEED = 20260828
REPS = 1000
LAGS = [3, 4, 6, 9, 12]

WB_MARKETS_PAGE = "https://www.worldbank.org/en/research/commodity-markets"
WB_PINK_SHEET_LIVE_URL = (
    "https://thedocs.worldbank.org/en/doc/"
    "74e8be41ceb20fa0da750cda2f6b9e4e-0050012026/related/CMO-Historical-Data-Monthly.xlsx"
)

SOURCES = {
    "detrend.nino34.ascii.txt": "https://www.cpc.ncep.noaa.gov/data/indices/detrend.nino34.ascii.txt",
    "oni.ascii.txt": "https://www.cpc.ncep.noaa.gov/data/indices/oni.ascii.txt",
    "RONI.ascii.txt": "https://www.cpc.ncep.noaa.gov/data/indices/RONI.ascii.txt",
    "CMO-Historical-Data-Monthly.xlsx": WB_PINK_SHEET_LIVE_URL,
    "fao_ffpi.csv": "https://www.fao.org/media/docs/default-source/worldfoodsituation/food_price_indices_data_nov26.csv?sfvrsn=1596f13a_43",
}

PINK_SERIES = [
    ("Grains_Index", "indices", 8),
    ("Maize", "prices", 30),
    ("Palm_oil", "prices", 22),
    ("Food_Index", "indices", 6),
]


def resolve_latest_pink_sheet_url(default_url: str = WB_PINK_SHEET_LIVE_URL) -> str:
    """Resolve current CMO-Historical-Data-Monthly.xlsx URL from World Bank Commodity Markets page."""
    try:
        out = subprocess.check_output(
            ["curl", "-fsSL", "--max-time", "12", WB_MARKETS_PAGE],
            stderr=subprocess.DEVNULL,
            text=True,
        )
        m = re.search(
            r"https://thedocs\.worldbank\.org/en/doc/[a-f0-9-]+/related/CMO-Historical-Data-Monthly\.xlsx",
            out,
        )
        if m:
            return m.group(0)
    except Exception:
        pass
    return default_url


def ym_to_idx(y: int, m: int) -> int:
    # 1959-12 -> 0, 1960-01 -> 1, 2026-11 -> 803
    return (y - 1960) * 12 + m


def idx_to_ym(idx: int) -> tuple[int, int]:
    # 0 -> (1959, 12), 1 -> (1960, 1)
    total = 1959 * 12 + 11 + idx
    return total // 12, (total % 12) + 1


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def fetch_sources(raw_dir: Path) -> None:
    raw_dir.mkdir(parents=True, exist_ok=True)
    resolved = dict(SOURCES)
    resolved["CMO-Historical-Data-Monthly.xlsx"] = resolve_latest_pink_sheet_url()
    for fname, url in resolved.items():
        dest = raw_dir / fname
        subprocess.run(
            ["curl", "-fsSL", "--max-time", "60", "-o", str(dest), url],
            check=True,
        )


def read_xlsx_sheet(path: Path, sheet_idx: int):
    with zipfile.ZipFile(path) as z:
        wb = ET.fromstring(z.read("xl/workbook.xml"))
        ns = {
            "s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
            "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
        }
        rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
        rel_map = {el.attrib["Id"]: el.attrib["Target"] for el in rels}
        shared = []
        if "xl/sharedStrings.xml" in z.namelist():
            sst = ET.fromstring(z.read("xl/sharedStrings.xml"))
            for si in sst.findall("{http://schemas.openxmlformats.org/spreadsheetml/2006/main}si"):
                shared.append(
                    "".join(t.text or "" for t in si.iter("{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t"))
                )
        sh = wb.findall(".//s:sheet", ns)[sheet_idx]
        target = rel_map[sh.attrib["{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"]]
        if not target.startswith("xl/"):
            target = "xl/" + target.lstrip("/")
        root = ET.fromstring(z.read(target))
        rows = []
        for row in root.findall(".//s:row", ns):
            vals = {}
            mc = 0
            for c in row.findall("s:c", ns):
                ref = c.attrib.get("r", "")
                ci = 0
                for ch in ref:
                    if ch.isalpha():
                        ci = ci * 26 + (ord(ch) - ord("A") + 1)
                ci -= 1
                mc = max(mc, ci)
                t = c.attrib.get("t")
                v_el = c.find("s:v", ns)
                if v_el is None:
                    is_el = c.find("s:is", ns)
                    val = (
                        "".join(
                            x.text or ""
                            for x in is_el.iter("{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t")
                        )
                        if is_el is not None
                        else ""
                    )
                else:
                    raw = v_el.text or ""
                    val = shared[int(raw)] if t == "s" else raw
                vals[ci] = val
            row_list = [vals.get(i, "") for i in range(mc + 1)]
            if any(str(v).strip() for v in row_list):
                rows.append(row_list)
        return rows


def load_causal_nino34(raw_dir: Path, n_grid: int):
    raw_total = {}
    with open(raw_dir / "detrend.nino34.ascii.txt", "r", encoding="utf-8") as f:
        next(f)
        for line in f:
            p = line.split()
            if len(p) >= 3:
                raw_total[(int(p[0]), int(p[1]))] = float(p[2])

    # Strictly causal expanding same-calendar-month baseline <= t (zero future climatology leakage)
    sum_by_m = {m: 0.0 for m in range(1, 13)}
    cnt_by_m = {m: 0 for m in range(1, 13)}
    anom = {}
    for (y, m) in sorted(raw_total):
        sum_by_m[m] += raw_total[(y, m)]
        cnt_by_m[m] += 1
        clim = sum_by_m[m] / cnt_by_m[m]
        anom[(y, m)] = raw_total[(y, m)] - clim

    enso_vec = []
    for idx in range(n_grid):
        y, m = idx_to_ym(idx)
        ym1_y, ym1_m = idx_to_ym(idx - 1)
        ym2_y, ym2_m = idx_to_ym(idx - 2)
        ym3_y, ym3_m = idx_to_ym(idx - 3)
        a0 = anom[(y, m)]
        a1 = anom[(ym1_y, ym1_m)]
        a2 = anom[(ym2_y, ym2_m)]
        a3 = anom[(ym3_y, ym3_m)]
        enso_vec.append([a0, (a0 + a1 + a2) / 3.0, a0 - a3])
    return enso_vec, raw_total


def load_causal_relative_nino34(raw_dir: Path, n_grid: int, oni_map: dict, roni_map: dict):
    """
    Strictly causal Relative Nino 3.4:
    Removes tropical SST warming trend up to month t using NOAA's tropical SST background
    offset (ONI(t) - RONI(t)) subtracted from causal expanding 1950..t Nino 3.4 anomaly.
    Zero future climatology or post-t information leakage.
    """
    exp_vec, raw_total = load_causal_nino34(raw_dir, n_grid)
    rel_anom = {}
    for idx in range(n_grid):
        ym = idx_to_ym(idx)
        bg = oni_map.get(ym, 0.0) - roni_map.get(ym, 0.0)
        rel_anom[ym] = exp_vec[idx][0] - bg

    rel_vec = []
    for idx in range(n_grid):
        ym = idx_to_ym(idx)
        ym1 = idx_to_ym(idx - 1) if idx >= 1 else ym
        ym2 = idx_to_ym(idx - 2) if idx >= 2 else ym
        ym3 = idx_to_ym(idx - 3) if idx >= 3 else ym
        a0 = rel_anom[ym]
        a1 = rel_anom[ym1]
        a2 = rel_anom[ym2]
        a3 = rel_anom[ym3]
        rel_vec.append([a0, (a0 + a1 + a2) / 3.0, a0 - a3])
    return rel_vec, exp_vec, raw_total


def load_oni_roni(raw_dir: Path, filename: str):
    seas_to_end_m = {
        "DJF": 2, "JFM": 3, "FMA": 4, "MAM": 5, "AMJ": 6, "MJJ": 7,
        "JJA": 8, "JAS": 9, "ASO": 10, "SON": 11, "OND": 12, "NDJ": 1,
    }
    res = {}
    with open(raw_dir / filename, "r", encoding="utf-8") as f:
        next(f)
        for line in f:
            p = line.split()
            if len(p) >= 3:
                seas = p[0]
                yr = int(p[1])
                val = float(p[-1])
                end_m = seas_to_end_m[seas]
                end_y = yr + 1 if seas == "NDJ" else yr
                res[(end_y, end_m)] = val
    return res


def load_pink_sheet(raw_dir: Path):
    mp = read_xlsx_sheet(raw_dir / "CMO-Historical-Data-Monthly.xlsx", 1)
    mi = read_xlsx_sheet(raw_dir / "CMO-Historical-Data-Monthly.xlsx", 2)
    tables = {"prices": {}, "indices": {}}
    max_idx = 0
    for key, rows in [("prices", mp), ("indices", mi)]:
        for r in rows:
            if r and re.match(r"^\d{4}M\d{2}$", str(r[0]).strip()):
                y, m = int(r[0][:4]), int(r[0][5:7])
                tables[key][(y, m)] = r
                max_idx = max(max_idx, ym_to_idx(y, m))
    n_grid = max_idx + 1  # 804 when latest is 2026M11
    series = {}
    for name, kind, col_idx in PINK_SERIES:
        arr = [None] * n_grid
        for idx in range(1, n_grid):
            ym = idx_to_ym(idx)
            arr[idx] = float(tables[kind][ym][col_idx])
        series[name] = arr
    return series, n_grid


def load_fao_cereals(raw_dir: Path, n_grid: int):
    arr = [None] * n_grid
    with open(raw_dir / "fao_ffpi.csv", "r", encoding="utf-8") as f:
        rows = list(csv.reader(f))
        for r in rows[3:]:
            if r and re.match(r"^\d{4}-\d{2}$", r[0].strip()):
                y, m = int(r[0][:4]), int(r[0][5:7])
                idx = ym_to_idx(y, m)
                if 0 <= idx < n_grid:
                    arr[idx] = float(r[4])
    return arr


def solve_sym(A, b):
    n = len(b)
    M = [A[i][:] + [b[i]] for i in range(n)]
    for col in range(n):
        piv = max(range(col, n), key=lambda r: abs(M[r][col]))
        if piv != col:
            M[col], M[piv] = M[piv], M[col]
        diag = M[col][col]
        if abs(diag) < 1e-12:
            diag = 1e-12
        inv_d = 1.0 / diag
        for j in range(col, n + 1):
            M[col][j] *= inv_d
        for r in range(n):
            if r != col and M[r][col] != 0.0:
                f = M[r][col]
                for j in range(col, n + 1):
                    M[r][j] -= f * M[col][j]
    return [M[i][n] for i in range(n)]


def invert_sym(A):
    n = len(A)
    M = [A[i][:] + [1.0 if i == j else 0.0 for j in range(n)] for i in range(n)]
    for col in range(n):
        piv = max(range(col, n), key=lambda r: abs(M[r][col]))
        if piv != col:
            M[col], M[piv] = M[piv], M[col]
        diag = M[col][col]
        if abs(diag) < 1e-12:
            diag = 1e-12
        inv_d = 1.0 / diag
        for j in range(col, 2 * n):
            M[col][j] *= inv_d
        for r in range(n):
            if r != col and M[r][col] != 0.0:
                f = M[r][col]
                for j in range(col, 2 * n):
                    M[r][j] -= f * M[col][j]
    return [M[i][n:] for i in range(n)]


def build_base_samples(
    price_arr,
    L: int,
    start_price_idx: int,
    oos_start_dec_idx: int,
    n_grid: int,
    extra_lag_after_m: int = 1,
    include_6m_momentum: bool = False,
):
    samples = []
    first_t_D = start_price_idx + 12 + extra_lag_after_m
    last_t_D = (n_grid - 1) - L
    for t_D in range(first_t_D, last_t_D + 1):
        t_M = t_D - extra_lag_after_m
        if t_M < 3:
            continue
        p_obs = t_D - 1
        if (
            price_arr[p_obs] is None
            or price_arr[p_obs - 12] is None
            or price_arr[t_D] is None
            or price_arr[t_D + L] is None
        ):
            continue
        _, m_entry = idx_to_ym(t_D)
        ang = 2.0 * math.pi * (m_entry - 1) / 12.0
        r1 = math.log(price_arr[p_obs]) - math.log(price_arr[p_obs - 1])
        r3 = math.log(price_arr[p_obs]) - math.log(price_arr[p_obs - 3])
        r12 = math.log(price_arr[p_obs]) - math.log(price_arr[p_obs - 12])
        if include_6m_momentum:
            r6 = math.log(price_arr[p_obs]) - math.log(price_arr[p_obs - 6])
            x_base = [1.0, math.sin(ang), math.cos(ang), math.sin(2 * ang), math.cos(2 * ang), r1, r3, r6, r12]
        else:
            x_base = [1.0, math.sin(ang), math.cos(ang), math.sin(2 * ang), math.cos(2 * ang), r1, r3, r12]
        y_val = math.log(price_arr[t_D + L]) - math.log(price_arr[t_D])
        samples.append((t_D, t_M, x_base, y_val))

    d_b = 9 if include_6m_momentum else 8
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

        if t_D >= oos_start_dec_idx:
            beta_b = solve_sym(XtX_b, Xty_b)
            pred_b = sum(beta_b[r] * xb[r] for r in range(d_b))
            inv_B = invert_sym(XtX_b)
            step_cache.append((i, t_D, t_M, yv, pred_b, xb, inv_B, beta_b, newly_matured))
        else:
            if newly_matured:
                step_cache.append((None, t_D, t_M, None, None, None, None, None, newly_matured))
    return samples, step_cache, d_b


def eval_with_enso(samples, step_cache, enso_vec, d_b: int, shift_months: int = 0):
    d_e = 3
    ridge_e = 1e-4
    n_grid = len(enso_vec)
    BtE = [[0.0] * d_e for _ in range(d_b)]
    EtE = [[ridge_e if r == c else 0.0 for c in range(d_e)] for r in range(d_e)]
    Ety = [0.0] * d_e
    preds_out = []

    for item in step_cache:
        i, t_D, t_M, yv, pred_b, xb, inv_B, beta_b, newly_matured = item
        for j in newly_matured:
            _, tm_j, xbj, yj = samples[j]
            xej = enso_vec[(tm_j + shift_months) % n_grid]
            for r in range(d_b):
                vr = xbj[r]
                for c in range(d_e):
                    BtE[r][c] += vr * xej[c]
            for r in range(d_e):
                er = xej[r]
                Ety[r] += er * yj
                for c in range(d_e):
                    EtE[r][c] += er * xej[c]

        if i is None:
            continue

        xe = enso_vec[(t_M + shift_months) % n_grid]
        M_b = [[sum(inv_B[r][k] * BtE[k][c] for k in range(d_b)) for c in range(d_e)] for r in range(d_b)]
        S = [
            [EtE[r][c] - sum(BtE[k][r] * M_b[k][c] for k in range(d_b)) for c in range(d_e)]
            for r in range(d_e)
        ]
        rhs_e = [Ety[r] - sum(BtE[k][r] * beta_b[k] for k in range(d_b)) for r in range(d_e)]
        gamma_e = solve_sym(S, rhs_e)
        adj_xe = [xe[c] - sum(M_b[k][c] * xb[k] for k in range(d_b)) for c in range(d_e)]
        pred_e = pred_b + sum(adj_xe[c] * gamma_e[c] for c in range(d_e))
        preds_out.append((t_D, yv, pred_b, pred_e, abs(xe[0]), xe[0]))
    return preds_out


def nw_tstat(d: list[float], max_lag: int) -> float:
    n = len(d)
    if n < 15:
        return 0.0
    mu = sum(d) / n
    g0 = sum((x - mu) ** 2 for x in d) / n
    v = g0
    for l in range(1, max_lag + 1):
        gl = sum((d[i] - mu) * (d[i - l] - mu) for i in range(l, n)) / n
        v += 2.0 * (1.0 - l / (max_lag + 1.0)) * gl
    if v <= 1e-18:
        return 0.0
    return mu / math.sqrt(v / n)


def median_val(vals: list[float]) -> float:
    s = sorted(vals)
    n = len(s)
    if n == 0:
        return 0.0
    mid = n // 2
    return s[mid] if n % 2 == 1 else 0.5 * (s[mid - 1] + s[mid])


def apply_regime_gate(preds_out, threshold: float | None):
    if threshold is None:
        return preds_out
    return [
        (t_D, yv, pb, pe if abs_a >= threshold else pb, abs_a, a0)
        for (t_D, yv, pb, pe, abs_a, a0) in preds_out
    ]


def compute_metrics(preds_out, split_cutoff_idx: int, L: int = 9, gate_threshold: float | None = None):
    gated = apply_regime_gate(preds_out, gate_threshold)
    n = len(gated)
    eb2 = [(pb - yv) ** 2 for _, yv, pb, _, _, _ in gated]
    ec2 = [(pe - yv) ** 2 for _, yv, _, pe, _, _ in gated]
    dir_e = sum((pe > 0) == (yv > 0) for _, yv, _, pe, _, _ in gated) / n
    dir_b = sum((pb > 0) == (yv > 0) for _, yv, pb, _, _, _ in gated) / n
    mse_e = sum(ec2) / n
    mse_b = sum(eb2) / n
    skill = 1.0 - mse_e / mse_b
    med_e = median_val(ec2)
    med_b = median_val(eb2)
    medae_skill = 1.0 - med_e / max(1e-18, med_b)

    max_lag = max(1, L - 1)
    dm_tstat = nw_tstat([b - c for b, c in zip(eb2, ec2)], max_lag)
    cw_tstat = nw_tstat(
        [b - (c - (pe - pb) ** 2) for b, c, (_, _, pb, pe, _, _) in zip(eb2, ec2, gated)],
        max_lag,
    )

    half1 = [x for x in gated if x[0] < split_cutoff_idx]
    half2 = [x for x in gated if x[0] >= split_cutoff_idx]

    def sub_stats(sub):
        if not sub:
            return 0.0, 0.0, 0.0, 0.0
        de = sum((pe > 0) == (yv > 0) for _, yv, _, pe, _, _ in sub) / len(sub)
        db = sum((pb > 0) == (yv > 0) for _, yv, pb, _, _, _ in sub) / len(sub)
        me = sum((pe - yv) ** 2 for _, yv, _, pe, _, _ in sub) / len(sub)
        mb = sum((pb - yv) ** 2 for _, yv, pb, _, _, _ in sub) / len(sub)
        return de - db, 1.0 - me / mb, de, db

    h1_lift, h1_skill, _, _ = sub_stats(half1)
    h2_lift, h2_skill, _, _ = sub_stats(half2)

    decades = {}
    for label, y1, y2 in [
        ("1985_1994", 1985, 1994),
        ("1995_2004", 1995, 2004),
        ("2005_2014", 2005, 2014),
        ("2015_2026", 2015, 2026),
    ]:
        i1, i2 = ym_to_idx(y1, 1), ym_to_idx(y2, 12)
        sub = [x for x in gated if i1 <= x[0] <= i2]
        _, sk_d, _, _ = sub_stats(sub)
        decades[label] = round(sk_d, 6)

    thr = gate_threshold if gate_threshold is not None else 0.5
    active = [x for x in gated if x[4] >= thr]
    act_cov = len(active) / n
    if active:
        act_lift, act_skill, act_dir, act_base = sub_stats(active)
    else:
        act_lift = act_skill = act_dir = act_base = 0.0

    return {
        "n_oos": n,
        "coverage": 1.0,
        "gate_threshold_C": gate_threshold,
        "dir_acc": dir_e,
        "baseline_acc": dir_b,
        "lift": dir_e - dir_b,
        "oos_skill": skill,
        "medae_skill": medae_skill,
        "dm_nw_hac_tstat": dm_tstat,
        "cw_nw_hac_tstat": cw_tstat,
        "mse_enso": mse_e,
        "mse_baseline": mse_b,
        "split_1985_2005_lift": h1_lift,
        "split_2006_2026_lift": h2_lift,
        "split_1985_2005_skill": h1_skill,
        "split_2006_2026_skill": h2_skill,
        "decades_oos_skill": decades,
        "active_coverage": act_cov,
        "active_dir_acc": act_dir,
        "active_baseline_acc": act_base,
        "active_lift": act_lift,
        "active_oos_skill": act_skill,
    }


def norm_cdf(z: float) -> float:
    return 0.5 * (1.0 + math.erf(z / math.sqrt(2.0)))


def quantile_sorted(arr: list[float], q: float) -> float:
    if not arr:
        return 0.0
    pos = (len(arr) - 1) * q
    lo = int(math.floor(pos))
    hi = int(math.ceil(pos))
    if lo == hi:
        return arr[lo]
    return arr[lo] * (hi - pos) + arr[hi] * (pos - lo)


def live_forecast(price_arr, enso_vec, latest_idx: int, L: int, gate_threshold: float = 0.5):
    ridge = 1e-4
    train_X_b = []
    train_X_full = []
    train_y = []

    for t_D in range(1 + 13, latest_idx - L + 1):
        t_M = t_D - 1
        p_obs = t_D - 1
        _, m_entry = idx_to_ym(t_D)
        ang = 2.0 * math.pi * (m_entry - 1) / 12.0
        r1 = math.log(price_arr[p_obs]) - math.log(price_arr[p_obs - 1])
        r3 = math.log(price_arr[p_obs]) - math.log(price_arr[p_obs - 3])
        r6 = math.log(price_arr[p_obs]) - math.log(price_arr[p_obs - 6])
        r12 = math.log(price_arr[p_obs]) - math.log(price_arr[p_obs - 12])
        xb = [1.0, math.sin(ang), math.cos(ang), math.sin(2 * ang), math.cos(2 * ang), r1, r3, r6, r12]
        xe = enso_vec[t_M]
        yv = math.log(price_arr[t_D + L]) - math.log(price_arr[t_D])
        train_X_b.append(xb)
        train_X_full.append(xb + xe)
        train_y.append(yv)

    def fit_pred(X_tr, y_tr, x_q):
        d = len(X_tr[0])
        XtX = [[(ridge if r == c and r > 0 else 0.0) for c in range(d)] for r in range(d)]
        Xty = [0.0] * d
        for x, y in zip(X_tr, y_tr):
            for r in range(d):
                vr = x[r]
                Xty[r] += vr * y
                for c in range(d):
                    XtX[r][c] += vr * x[c]
        beta = solve_sym(XtX, Xty)
        pred = sum(beta[r] * x_q[r] for r in range(d))
        resid = [y - sum(beta[r] * x[r] for r in range(d)) for x, y in zip(X_tr, y_tr)]
        rmse = math.sqrt(sum(e * e for e in resid) / (len(resid) - d))
        return pred, rmse

    t_D_live = latest_idx + 1
    _, m_live = idx_to_ym(t_D_live)
    ang_live = 2.0 * math.pi * (m_live - 1) / 12.0
    r1 = math.log(price_arr[latest_idx]) - math.log(price_arr[latest_idx - 1])
    r3 = math.log(price_arr[latest_idx]) - math.log(price_arr[latest_idx - 3])
    r6 = math.log(price_arr[latest_idx]) - math.log(price_arr[latest_idx - 6])
    r12 = math.log(price_arr[latest_idx]) - math.log(price_arr[latest_idx - 12])
    xb_live = [1.0, math.sin(ang_live), math.cos(ang_live), math.sin(2 * ang_live), math.cos(2 * ang_live), r1, r3, r6, r12]
    xe_live = enso_vec[latest_idx]

    pred_b, rmse_b = fit_pred(train_X_b, train_y, xb_live)
    pred_e_raw, rmse_e = fit_pred(train_X_full, train_y, xb_live + xe_live)
    gate_active = abs(xe_live[0]) >= gate_threshold
    pred_e = pred_e_raw if gate_active else pred_b
    rmse_eff = rmse_e if gate_active else rmse_b

    # Empirical historical analog band for strong El Nino (relative anom >= +1.5 C)
    analog_pcts = sorted(
        (math.exp(train_y[k]) - 1.0) * 100.0
        for k in range(len(train_y))
        if train_X_full[k][9] >= 1.5
    )
    analog_logs = [train_y[k] for k in range(len(train_y)) if train_X_full[k][9] >= 1.5]
    ty, tm = idx_to_ym(t_D_live + L)

    return {
        "lag_months": L,
        "entry_month": "%04d-%02d" % idx_to_ym(t_D_live),
        "target_month": f"{ty:04d}-{tm:02d}",
        "n_train": len(train_y),
        "regime_gate": {
            "threshold_C": gate_threshold,
            "active": gate_active,
            "current_rel_anom_C": round(xe_live[0], 4),
            "mode": "CLIMATE_ACTIVE" if gate_active else "NEUTRAL_BASELINE_ONLY",
        },
        "baseline_seasonal_ar_mom": {
            "log_return": pred_b,
            "pct_change": (math.exp(pred_b) - 1.0) * 100.0,
            "prob_up": norm_cdf(pred_b / rmse_b),
        },
        "causal_linear_forecast": {
            "log_return": pred_e,
            "pct_change": (math.exp(pred_e) - 1.0) * 100.0,
            "prob_up": norm_cdf(pred_e / rmse_eff),
            "rmse_log": rmse_eff,
        },
        "empirical_analog_band": {
            "condition": "causal_relative_nino34_anom >= +1.5 C",
            "n_analogs": len(analog_pcts),
            "up_rate": sum(1 for v in analog_logs if v > 0) / len(analog_logs) if analog_logs else None,
            "mean_pct": (math.exp(sum(analog_logs) / len(analog_logs)) - 1.0) * 100.0 if analog_logs else None,
            "median_pct": quantile_sorted(analog_pcts, 0.5),
            "iqr_p25_pct": quantile_sorted(analog_pcts, 0.25),
            "iqr_p75_pct": quantile_sorted(analog_pcts, 0.75),
            "min_pct": analog_pcts[0] if analog_pcts else None,
            "max_pct": analog_pcts[-1] if analog_pcts else None,
        },
    }


def main():
    parser = argparse.ArgumentParser(description="Run CDC-CHAOS Stage 4 ENSO -> Palm_oil bridge (Causal Relative + Regime-Gated).")
    parser.add_argument("--raw-dir", type=Path, default=DEFAULT_RAW_DIR)
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_OUT_DIR)
    parser.add_argument("--fetch", action="store_true", help="Download latest live NOAA/WB/FAO sources before running.")
    args = parser.parse_args()

    t0 = time.time()
    if args.fetch:
        fetch_sources(args.raw_dir)
    args.out_dir.mkdir(parents=True, exist_ok=True)

    provenance = {
        fn: {
            "source_uri": SOURCES[fn],
            "raw_sha256": sha256_file(args.raw_dir / fn),
            "is_imputed": False,
        }
        for fn in SOURCES
    }

    pink, n_grid = load_pink_sheet(args.raw_dir)
    latest_idx = n_grid - 1
    oni_map = load_oni_roni(args.raw_dir, "oni.ascii.txt")
    roni_map = load_oni_roni(args.raw_dir, "RONI.ascii.txt")
    enso_vec, exp_vec, raw_total = load_causal_relative_nino34(args.raw_dir, n_grid, oni_map, roni_map)
    fao_cereals = load_fao_cereals(args.raw_dir, n_grid)

    oos_1985 = ym_to_idx(1985, 1)
    split_2006 = ym_to_idx(2006, 1)
    fao_start = ym_to_idx(1990, 1)
    oos_2000 = ym_to_idx(2000, 1)

    pink_caches = {
        (name, L): build_base_samples(pink[name], L, 1, oos_1985, n_grid, extra_lag_after_m=1, include_6m_momentum=False)
        for name, _, _ in PINK_SERIES
        for L in LAGS
    }
    fao_caches = {
        ("FAO_Cereals", L): build_base_samples(fao_cereals, L, fao_start, oos_2000, n_grid, extra_lag_after_m=1, include_6m_momentum=False)
        for L in LAGS
    }

    # Verify FWL == Full Joint OLS (< 1e-9)
    s_t, sc_t, db_t = pink_caches[("Grains_Index", 6)]
    fwl_res = eval_with_enso(s_t, sc_t, enso_vec, db_t, 0)
    last_i = sc_t[-1][0]
    last_tD, last_tM, xb_last, _ = s_t[last_i]
    X_full, y_full = [], []
    for j in range(last_i):
        if s_t[j][0] + 6 <= last_tD - 1:
            X_full.append(s_t[j][2] + enso_vec[s_t[j][1]])
            y_full.append(s_t[j][3])
    XtX = [[(1e-4 if r == c and r > 0 else 0.0) + sum(X_full[k][r] * X_full[k][c] for k in range(len(X_full))) for c in range(11)] for r in range(11)]
    Xty = [sum(X_full[k][r] * y_full[k] for k in range(len(X_full))) for r in range(11)]
    beta_full = solve_sym(XtX, Xty)
    pred_brute = sum(beta_full[r] * (xb_last + enso_vec[last_tM])[r] for r in range(11))
    fwl_diff = abs(pred_brute - fwl_res[-1][3])
    assert fwl_diff < 1e-9, f"FWL mismatch: {fwl_diff}"

    # Observed grid (Causal Relative Nino 3.4, Regime-Gated |anom| >= 0.5C)
    PRIMARY_GATE = 0.5
    obs_pink = {
        key: compute_metrics(eval_with_enso(s, sc, enso_vec, db, 0), split_2006, L=key[1], gate_threshold=PRIMARY_GATE)
        for key, (s, sc, db) in pink_caches.items()
    }
    obs_fao = {
        key: compute_metrics(eval_with_enso(s, sc, enso_vec, db, 0), split_2006, L=key[1], gate_threshold=PRIMARY_GATE)
        for key, (s, sc, db) in fao_caches.items()
    }

    # Seasonal-phase-preserving circular shift MaxStat (1000 reps, shift=12*k, |k|>=2)
    max_k = (n_grid // 12) - 2
    valid_ks = [k for k in range(-max_k, max_k + 1) if abs(k) >= 2]
    rng = random.Random(SEED)
    null_lifts_by_cell = {key: [] for key in pink_caches}
    null_skills_by_cell = {key: [] for key in pink_caches}
    null_act_lifts_by_cell = {key: [] for key in pink_caches}
    null_fao_lifts = {key: [] for key in fao_caches}
    null_fao_skills = {key: [] for key in fao_caches}
    max_null_lifts, max_null_skills, max_null_cw, max_null_dm = [], [], [], []
    max_fao_lifts, max_fao_skills = [], []

    cache_pink_by_k = {}
    cache_fao_by_k = {}
    selected_shifts = [rng.choice(valid_ks) * 12 for _ in range(REPS)]
    for sh in selected_shifts:
        if sh not in cache_pink_by_k:
            cache_pink_by_k[sh] = {
                key: compute_metrics(eval_with_enso(s, sc, enso_vec, db, sh), split_2006, L=key[1], gate_threshold=PRIMARY_GATE)
                for key, (s, sc, db) in pink_caches.items()
            }
        if sh not in cache_fao_by_k:
            cache_fao_by_k[sh] = {
                key: compute_metrics(eval_with_enso(s, sc, enso_vec, db, sh), split_2006, L=key[1], gate_threshold=PRIMARY_GATE)
                for key, (s, sc, db) in fao_caches.items()
            }
        rp = cache_pink_by_k[sh]
        rf = cache_fao_by_k[sh]
        for key in pink_caches:
            null_lifts_by_cell[key].append(rp[key]["lift"])
            null_skills_by_cell[key].append(rp[key]["oos_skill"])
            null_act_lifts_by_cell[key].append(rp[key]["active_lift"])
        max_null_lifts.append(max(rp[key]["lift"] for key in pink_caches))
        max_null_skills.append(max(rp[key]["oos_skill"] for key in pink_caches))
        max_null_cw.append(max(rp[key]["cw_nw_hac_tstat"] for key in pink_caches))
        max_null_dm.append(max(rp[key]["dm_nw_hac_tstat"] for key in pink_caches))

        for key in fao_caches:
            null_fao_lifts[key].append(rf[key]["lift"])
            null_fao_skills[key].append(rf[key]["oos_skill"])
        max_fao_lifts.append(max(rf[key]["lift"] for key in fao_caches))
        max_fao_skills.append(max(rf[key]["oos_skill"] for key in fao_caches))

    rows_csv = []
    for name, _, _ in PINK_SERIES:
        for L in LAGS:
            key = (name, L)
            m = obs_pink[key]
            raw_p_lift = (sum(1 for x in null_lifts_by_cell[key] if x >= m["lift"]) + 1) / (REPS + 1)
            raw_p_skill = (sum(1 for x in null_skills_by_cell[key] if x >= m["oos_skill"]) + 1) / (REPS + 1)
            raw_p_act = (sum(1 for x in null_act_lifts_by_cell[key] if x >= m["active_lift"]) + 1) / (REPS + 1)
            rows_csv.append({
                "series": name,
                "lag": L,
                "n_oos": m["n_oos"],
                "coverage": f"{m['coverage']:.4f}",
                "dir_acc": f"{m['dir_acc']:.6f}",
                "baseline_acc": f"{m['baseline_acc']:.6f}",
                "lift": f"{m['lift']:.6f}",
                "oos_skill": f"{m['oos_skill']:.6f}",
                "medae_skill": f"{m['medae_skill']:.6f}",
                "dm_nw_hac_t": f"{m['dm_nw_hac_tstat']:.4f}",
                "cw_nw_hac_t": f"{m['cw_nw_hac_tstat']:.4f}",
                "raw_p": f"{raw_p_lift:.6f}",
                "raw_p_skill": f"{raw_p_skill:.6f}",
                "split_1985_2005_lift": f"{m['split_1985_2005_lift']:.6f}",
                "split_2006_2026_lift": f"{m['split_2006_2026_lift']:.6f}",
                "active_coverage": f"{m['active_coverage']:.4f}",
                "active_lift": f"{m['active_lift']:.6f}",
                "active_oos_skill": f"{m['active_oos_skill']:.6f}",
                "raw_p_active_lift": f"{raw_p_act:.6f}",
            })
    for L in LAGS:
        key = ("FAO_Cereals", L)
        m = obs_fao[key]
        raw_p_lift = (sum(1 for x in null_fao_lifts[key] if x >= m["lift"]) + 1) / (REPS + 1)
        raw_p_skill = (sum(1 for x in null_fao_skills[key] if x >= m["oos_skill"]) + 1) / (REPS + 1)
        rows_csv.append({
            "series": "FAO_Cereals",
            "lag": L,
            "n_oos": m["n_oos"],
            "coverage": f"{m['coverage']:.4f}",
            "dir_acc": f"{m['dir_acc']:.6f}",
            "baseline_acc": f"{m['baseline_acc']:.6f}",
            "lift": f"{m['lift']:.6f}",
            "oos_skill": f"{m['oos_skill']:.6f}",
            "medae_skill": f"{m['medae_skill']:.6f}",
            "dm_nw_hac_t": f"{m['dm_nw_hac_tstat']:.4f}",
            "cw_nw_hac_t": f"{m['cw_nw_hac_tstat']:.4f}",
            "raw_p": f"{raw_p_lift:.6f}",
            "raw_p_skill": f"{raw_p_skill:.6f}",
            "split_1985_2005_lift": "NA",
            "split_2006_2026_lift": f"{m['split_2006_2026_lift']:.6f}",
            "active_coverage": f"{m['active_coverage']:.4f}",
            "active_lift": f"{m['active_lift']:.6f}",
            "active_oos_skill": f"{m['active_oos_skill']:.6f}",
            "raw_p_active_lift": "NA",
        })

    with open(args.out_dir / "grid_results.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows_csv[0].keys()))
        w.writeheader()
        w.writerows(rows_csv)

    best_lift_key = max(obs_pink, key=lambda k: obs_pink[k]["lift"])
    best_skill_key = max(obs_pink, key=lambda k: obs_pink[k]["oos_skill"])

    p_max_lift = (sum(1 for x in max_null_lifts if x >= obs_pink[best_lift_key]["lift"]) + 1) / (REPS + 1)
    p_max_skill = (sum(1 for x in max_null_skills if x >= obs_pink[best_skill_key]["oos_skill"]) + 1) / (REPS + 1)
    p_max_cw = (sum(1 for x in max_null_cw if x >= obs_pink[best_skill_key]["cw_nw_hac_tstat"]) + 1) / (REPS + 1)
    p_max_dm = (sum(1 for x in max_null_dm if x >= obs_pink[best_skill_key]["dm_nw_hac_tstat"]) + 1) / (REPS + 1)

    best_fao_lift_key = max(obs_fao, key=lambda k: obs_fao[k]["lift"])
    best_fao_skill_key = max(obs_fao, key=lambda k: obs_fao[k]["oos_skill"])
    p_fao_max_lift = (sum(1 for x in max_fao_lifts if x >= obs_fao[best_fao_lift_key]["lift"]) + 1) / (REPS + 1)
    p_fao_max_skill = (sum(1 for x in max_fao_skills if x >= obs_fao[best_fao_skill_key]["oos_skill"]) + 1) / (REPS + 1)

    # Sensitivity: Official NOAA ONI & RONI (+2m revision lag, both Always-On and Regime-Gated 0.5C / 0.75C)
    oni_vec, roni_vec = [], []
    for idx in range(n_grid):
        ym = idx_to_ym(idx)
        ym3 = idx_to_ym(idx - 3)
        vo, vr = oni_map.get(ym, 0.0), roni_map.get(ym, 0.0)
        vo3, vr3 = oni_map.get(ym3, 0.0), roni_map.get(ym3, 0.0)
        oni_vec.append([vo, vo, vo - vo3])
        roni_vec.append([vr, vr, vr - vr3])

    sens_results = {}
    for lbl, evec in [("ONI_rev_lag2", oni_vec), ("RONI_rev_lag2", roni_vec)]:
        best_s = None
        for name, _, _ in PINK_SERIES:
            for L in LAGS:
                s, sc, db = build_base_samples(pink[name], L, 1, oos_1985, n_grid, extra_lag_after_m=3, include_6m_momentum=False)
                m = compute_metrics(eval_with_enso(s, sc, evec, db, 0), split_2006, L=L, gate_threshold=0.5)
                cand = {
                    "series": name,
                    "lag": L,
                    "lift": m["lift"],
                    "oos_skill": m["oos_skill"],
                    "medae_skill": m["medae_skill"],
                    "dm_nw_hac_tstat": m["dm_nw_hac_tstat"],
                    "cw_nw_hac_tstat": m["cw_nw_hac_tstat"],
                    "decades_oos_skill": m["decades_oos_skill"],
                }
                if best_s is None or cand["oos_skill"] > best_s["oos_skill"]:
                    best_s = cand
        sens_results[lbl] = best_s

    # Stronger Baseline: Seasonal AR + Momentum (1m, 3m, 6m, 12m) on Palm_oil (L=6, 9, 12)
    # Document Regime-Gated (0.5C primary, 0.75C sensitivity) AND Always-On (None) side by side
    palm = pink["Palm_oil"]
    mom_results = {}
    mom_raw_preds_by_L = {}
    mom_gated_preds_by_L = {}
    regime_gate_matrix = {}

    for L in [6, 9, 12]:
        sM, scM, dbM = build_base_samples(palm, L, 1, oos_1985, n_grid, extra_lag_after_m=1, include_6m_momentum=True)
        obs_out = eval_with_enso(sM, scM, enso_vec, dbM, 0)
        mom_raw_preds_by_L[L] = obs_out
        mom_gated_preds_by_L[L] = apply_regime_gate(obs_out, PRIMARY_GATE)

        obs_m = compute_metrics(obs_out, split_2006, L=L, gate_threshold=PRIMARY_GATE)
        cache_m = {}
        n_lifts, n_skills, n_cw, n_dm = [], [], [], []
        for sh in selected_shifts:
            if sh not in cache_m:
                cache_m[sh] = compute_metrics(eval_with_enso(sM, scM, enso_vec, dbM, sh), split_2006, L=L, gate_threshold=PRIMARY_GATE)
            nm = cache_m[sh]
            n_lifts.append(nm["lift"])
            n_skills.append(nm["oos_skill"])
            n_cw.append(nm["cw_nw_hac_tstat"])
            n_dm.append(nm["dm_nw_hac_tstat"])
        mom_results[f"L{L}"] = {
            **obs_m,
            "p_value_lift": (sum(1 for x in n_lifts if x >= obs_m["lift"]) + 1) / (REPS + 1),
            "p_value_oos_skill": (sum(1 for x in n_skills if x >= obs_m["oos_skill"]) + 1) / (REPS + 1),
            "p_value_cw_hac": (sum(1 for x in n_cw if x >= obs_m["cw_nw_hac_tstat"]) + 1) / (REPS + 1),
            "p_value_dm_hac": (sum(1 for x in n_dm if x >= obs_m["dm_nw_hac_tstat"]) + 1) / (REPS + 1),
        }

        if L in (6, 9):
            sR, scR, dbR = build_base_samples(palm, L, 1, oos_1985, n_grid, extra_lag_after_m=3, include_6m_momentum=True)
            roni_out = eval_with_enso(sR, scR, roni_vec, dbR, 0)
            exp_out = eval_with_enso(sM, scM, exp_vec, dbM, 0)
            regime_gate_matrix[f"L{L}"] = {
                "causal_relative_always_on": compute_metrics(obs_out, split_2006, L=L, gate_threshold=None),
                "causal_relative_gate_0.5C": obs_m,
                "causal_relative_gate_0.75C": compute_metrics(obs_out, split_2006, L=L, gate_threshold=0.75),
                "legacy_raw_exp1950_always_on": compute_metrics(exp_out, split_2006, L=L, gate_threshold=None),
                "noaa_roni_revlag2_gate_0.5C": compute_metrics(roni_out, split_2006, L=L, gate_threshold=0.5),
                "noaa_roni_revlag2_gate_0.75C": compute_metrics(roni_out, split_2006, L=L, gate_threshold=0.75),
            }

    # 9-fold non-overlapping check at L=9 (Regime-Gated >= 0.5C Causal Relative Nino 3.4)
    s9, sc9, db9 = pink_caches[("Palm_oil", 9)]
    orig_preds_9 = apply_regime_gate(eval_with_enso(s9, sc9, enso_vec, db9, 0), PRIMARY_GATE)
    mom_preds_9 = mom_gated_preds_by_L[9]

    fold_rows = []
    for base_label, preds in [("seasonal_ar", orig_preds_9), ("seasonal_ar_plus_momentum", mom_preds_9)]:
        for off in range(9):
            sub = [x for idx, x in enumerate(preds) if idx % 9 == off]
            de = sum((pe > 0) == (yv > 0) for _, yv, _, pe, _, _ in sub) / len(sub)
            db = sum((pb > 0) == (yv > 0) for _, yv, pb, _, _, _ in sub) / len(sub)
            me = sum((pe - yv) ** 2 for _, yv, _, pe, _, _ in sub) / len(sub)
            mb = sum((pb - yv) ** 2 for _, yv, pb, _, _, _ in sub) / len(sub)
            fold_rows.append({
                "baseline_type": base_label,
                "offset": off,
                "n": len(sub),
                "dir_acc": f"{de:.6f}",
                "baseline_acc": f"{db:.6f}",
                "lift": f"{de - db:.6f}",
                "oos_skill": f"{1.0 - me / mb:.6f}",
            })

    with open(args.out_dir / "non_overlapping_folds.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(fold_rows[0].keys()))
        w.writeheader()
        w.writerows(fold_rows)

    # Regime symmetry across L=6, 9, 12 (on Causal Relative Nino 3.4)
    orig_preds_by_L = {}
    for L in [6, 9, 12]:
        sL, scL, dbL = pink_caches[("Palm_oil", L)]
        orig_preds_by_L[L] = eval_with_enso(sL, scL, enso_vec, dbL, 0)
    regimes = {}
    for rname, cond in [
        ("El_Nino_ge_+0.5", lambda a: a >= 0.5),
        ("La_Nina_le_-0.5", lambda a: a <= -0.5),
        ("Neutral_abs_lt_0.5", lambda a: abs(a) < 0.5),
    ]:
        sub9 = [x for x in orig_preds_by_L[9] if cond(x[5])]
        de = sum((pe > 0) == (yv > 0) for _, yv, _, pe, _, _ in sub9) / len(sub9)
        db = sum((pb > 0) == (yv > 0) for _, yv, pb, _, _, _ in sub9) / len(sub9)
        me = sum((pe - yv) ** 2 for _, yv, _, pe, _, _ in sub9) / len(sub9)
        mb = sum((pb - yv) ** 2 for _, yv, pb, _, _, _ in sub9) / len(sub9)
        actual_by_L = {}
        for L in [6, 9, 12]:
            subL = [x[1] for x in orig_preds_by_L[L] if cond(x[5])]
            m_log = sum(subL) / len(subL)
            actual_by_L[f"L{L}"] = {
                "n": len(subL),
                "mean_pct": (math.exp(m_log) - 1.0) * 100.0,
                "up_rate": sum(1 for v in subL if v > 0) / len(subL),
            }
        regimes[rname] = {
            "n_L9": len(sub9),
            "dir_acc_L9": de,
            "baseline_acc_L9": db,
            "lift_L9": de - db,
            "oos_skill_L9": 1.0 - me / mb,
            "actual_returns_by_L": actual_by_L,
        }

    epochs = [
        ("E1_1985_1993", (1984, 12), (1985, 1), (1993, 12)),
        ("E2_1994_2002", (1993, 12), (1994, 1), (2002, 12)),
        ("E3_2003_2011", (2002, 12), (2003, 1), (2011, 12)),
        ("E4_2012_2020", (2011, 12), (2012, 1), (2020, 12)),
        ("E5_2021_2026", (2020, 12), (2021, 1), idx_to_ym(latest_idx - 9)),
    ]
    rolling_origin_epochs = []
    for fid, tr_end, ev_s, ev_e in epochs:
        s_i, e_i = ym_to_idx(*ev_s), ym_to_idx(*ev_e)
        sub = [x for x in mom_preds_9 if s_i <= x[0] <= e_i]
        mse_c = sum((pe - yv) ** 2 for _, yv, _, pe, _, _ in sub) / len(sub)
        mse_b = sum((pb - yv) ** 2 for _, yv, pb, _, _, _ in sub) / len(sub)
        rolling_origin_epochs.append({
            "fold_id": fid,
            "n": len(sub),
            "train_end": f"{tr_end[0]:04d}-{tr_end[1]:02d}-01T00:00:00Z",
            "eval_start": f"{ev_s[0]:04d}-{ev_s[1]:02d}-01T00:00:00Z",
            "eval_end": f"{ev_e[0]:04d}-{ev_e[1]:02d}-28T00:00:00Z",
            "bs_candidate": round(mse_c, 8),
            "bs_baseline": round(mse_b, 8),
            "epoch_skill": round(1.0 - mse_c / mse_b, 6),
        })

    # Upgraded Kill Gate checks (Regime-Gated Causal Relative Nino 3.4 + MedAE > 0 + Pivotal CW HAC + 4/4 decades)
    maxstat_pass = (p_max_skill < 0.05) or (p_max_cw < 0.05)
    best_cell = obs_pink[best_skill_key]
    split_stable = (best_cell["split_1985_2005_lift"] > 0 and best_cell["split_2006_2026_lift"] > 0)
    fao_consistent = (p_fao_max_lift < 0.05 or p_fao_max_skill < 0.05)
    mom9 = mom_results["L9"]
    mom6 = mom_results["L6"]
    mom_folds_all_pos = all(
        float(r["oos_skill"]) > 0 and float(r["lift"]) > 0
        for r in fold_rows if r["baseline_type"] == "seasonal_ar_plus_momentum"
    )
    orig_folds_all_pos = all(
        float(r["oos_skill"]) > 0
        for r in fold_rows if r["baseline_type"] == "seasonal_ar"
    )
    all_decades_pos = all(v > 0 for v in mom9["decades_oos_skill"].values()) and all(
        v > 0 for v in mom6["decades_oos_skill"].values()
    )
    gate_passed = bool(
        maxstat_pass
        and split_stable
        and fao_consistent
        and mom9["oos_skill"] > 0
        and mom9["medae_skill"] > 0
        and mom6["medae_skill"] > 0
        and mom9["p_value_cw_hac"] < 0.05
        and mom6["p_value_cw_hac"] < 0.05
        and all_decades_pos
        and mom_folds_all_pos
        and orig_folds_all_pos
    )

    summary = {
        "adr_id": "ADR-0001",
        "engine_upgrade": "Causal Relative Nino 3.4 (tropical background subtracted <= t) + Regime-Gating (|anom| >= 0.5C)",
        "experiment": "ENSO -> Palm_oil Bridge (Rolling-Origin OOS, Zero Climatology Leakage)",
        "vintage_id": "VINTAGE-ENSO-PALM-2026-11",
        "fwl_exactness_abs_diff": fwl_diff,
        "seed": SEED,
        "reps": REPS,
        "n_grid": n_grid,
        "provenance": provenance,
        "best_by_lift": {"series": best_lift_key[0], "lag": best_lift_key[1], **obs_pink[best_lift_key]},
        "best_by_oos_skill": {"series": best_skill_key[0], "lag": best_skill_key[1], **obs_pink[best_skill_key]},
        "maxstat_p_value_lift": p_max_lift,
        "maxstat_p_value_oos_skill": p_max_skill,
        "maxstat_p_value_cw_hac": p_max_cw,
        "maxstat_p_value_dm_hac": p_max_dm,
        "fao_cereals_best_skill": {"series": best_fao_skill_key[0], "lag": best_fao_skill_key[1], **obs_fao[best_fao_skill_key]},
        "fao_maxstat_p_value_lift": p_fao_max_lift,
        "fao_maxstat_p_value_oos_skill": p_fao_max_skill,
        "oni_roni_revision_sensitivity": sens_results,
        "stronger_momentum_baseline_palm_oil": mom_results,
        "regime_gate_and_warming_audit": regime_gate_matrix,
        "regime_symmetry_palm_oil": regimes,
        "rolling_origin_epochs_palm_oil_L9": rolling_origin_epochs,
        "kill_gate_checks": {
            "maxstat_pass": maxstat_pass,
            "split_stable_both_halves": split_stable,
            "fao_consistent": fao_consistent,
            "medae_skill_positive_L6_L9": mom6["medae_skill"] > 0 and mom9["medae_skill"] > 0,
            "all_4_decades_positive_L6_L9": all_decades_pos,
            "beats_momentum_both_halves": mom9["split_1985_2005_skill"] > 0 and mom9["split_2006_2026_skill"] > 0,
            "non_overlapping_9_of_9_positive_skill": orig_folds_all_pos and mom_folds_all_pos,
        },
        "BRIDGE_PASSED": gate_passed,
        "elapsed_sec": round(time.time() - t0, 2),
    }

    with open(args.out_dir / "maxstat_summary.json", "w", encoding="utf-8") as f:
        json.dump(summary, f, indent=2)

    # Live operational signal (as-of latest_idx = 2026-11)
    latest_ym = idx_to_ym(latest_idx)
    latest_ym_str = f"{latest_ym[0]:04d}-{latest_ym[1]:02d}"
    bg_latest = oni_map.get(latest_ym, 0.0) - roni_map.get(latest_ym, 0.0)
    live_signal = {
        "adr_id": "ADR-0001",
        "bridge_id": "ENSO_NINO34_TO_WB_PALM_OIL",
        "as_of_reference_period": latest_ym_str,
        "generated_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "is_imputed": False,
        "engine_upgrade": "Causal Relative Nino 3.4 + Regime-Gated (|anom| >= 0.5C)",
        "enso_state": {
            "source_id": "NOAA-CPC-NINO34+RONI",
            "published_at": "2026-12-05T00:00:00Z",
            "nino34_raw_total_C": raw_total[latest_ym],
            "nino34_raw_expanding_1950_anom_C": exp_vec[latest_idx][0],
            "tropical_background_offset_C": round(bg_latest, 4),
            "nino34_causal_rel_anom_C": enso_vec[latest_idx][0],
            "nino34_causal_rel_3m_anom_C": enso_vec[latest_idx][1],
            "nino34_causal_rel_3m_change_C": enso_vec[latest_idx][2],
            "oni_latest_SON_2026": oni_map.get((2026, 11)),
            "roni_latest_SON_2026": roni_map.get((2026, 11)),
            "oni_rev_final_JAS_2026": oni_map.get((2026, 9)),
            "roni_rev_final_JAS_2026": roni_map.get((2026, 9)),
            "regime_gate_active": abs(enso_vec[latest_idx][0]) >= PRIMARY_GATE,
            "regime_classification": "EXTREME_EL_NINO" if enso_vec[latest_idx][0] >= 2.0 else "EL_NINO",
        },
        "palm_oil_state": {
            "source_id": "WB-PINK-SHEET-PALM-OIL",
            "published_at": "2026-12-02T00:00:00Z",
            "price_usd_mt": palm[latest_idx],
            "prev_month_price_usd_mt": palm[latest_idx - 1],
            "historical_peak_usd_mt": max(v for v in palm if v is not None),
            "momentum_1m_pct": (palm[latest_idx] / palm[latest_idx - 1] - 1.0) * 100.0,
            "momentum_3m_pct": (palm[latest_idx] / palm[latest_idx - 3] - 1.0) * 100.0,
            "momentum_6m_pct": (palm[latest_idx] / palm[latest_idx - 6] - 1.0) * 100.0,
            "momentum_12m_pct": (palm[latest_idx] / palm[latest_idx - 12] - 1.0) * 100.0,
        },
        "forecasts": {
            "L6": live_forecast(palm, enso_vec, latest_idx, 6, gate_threshold=PRIMARY_GATE),
            "L9": live_forecast(palm, enso_vec, latest_idx, 9, gate_threshold=PRIMARY_GATE),
        },
        "tail_extrapolation_safeguard": (
            f"Causal Relative Nino 3.4 (+{enso_vec[latest_idx][0]:.2f}C, RONI SON=+{roni_map.get((2026, 11)):.2f}C after stripping +{bg_latest:.2f}C tropical SST warming from +{exp_vec[latest_idx][0]:.2f}C raw expanding anomaly) lies in the strong El Nino tail. Report BOTH regime-gated linear forecast and empirical_analog_band (anom >= +1.5C)."
        ),
        "provenance": provenance,
    }

    with open(args.out_dir / "live_signal.json", "w", encoding="utf-8") as f:
        json.dump(live_signal, f, indent=2)

    print(
        json.dumps(
            {
                "BRIDGE_PASSED": gate_passed,
                "out_dir": str(args.out_dir),
                "elapsed_sec": summary["elapsed_sec"],
                "L6_rel_gated_skill": mom6["oos_skill"],
                "L6_rel_gated_medae": mom6["medae_skill"],
                "L6_cw_t": mom6["cw_nw_hac_tstat"],
                "L6_dm_t": mom6["dm_nw_hac_tstat"],
                "L9_rel_gated_skill": mom9["oos_skill"],
                "L9_rel_gated_medae": mom9["medae_skill"],
                "L9_cw_t": mom9["cw_nw_hac_tstat"],
                "L9_dm_t": mom9["dm_nw_hac_tstat"],
            },
            indent=2,
        )
    )
    if not gate_passed:
        raise SystemExit(1)


if __name__ == "__main__":
    main()

