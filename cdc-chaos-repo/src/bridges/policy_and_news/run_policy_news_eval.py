#!/usr/bin/env python3
"""
CDC-CHAOS Stage 4 — Empirical Policy & News Hypothesis Evaluation
Zero external Python packages required (Python 3 stdlib only).

Evaluates two domains strictly causally (zero lookahead, zero post-hoc peak selection, zero weekly price disaggregation):
  1) Federal Register (1994-2026): Biofuels (EPA/RFS) + Trade/Sanctions (OFAC/BIS/USTR) + PRESDOCU
     Split strictly via official API fields (type, publication_date, effective_on, agencies) into:
       - Telegraphed_Proposed: PRORULE
       - Immediate_Action: PRESDOCU + RULE with non-null effective_on <= publication_date + 7 days
       - Unmatched_Final: residual RULE (including unknown / effective_on = null logged explicitly without fabrication)
     Rule: Do NOT label PRESDOCU as surprise solely from document type; explicitly count & log effective_on = null.

  2) GDELT DOC 2.0 (2017-2026):
     - Polite throttling + retry + disk caching for 429 avoidance.
     - Monthly Causal Exhaustion/Saturation Reversal (+1, +3, +6 months) firing strictly from expanding/rolling <= t_D peak
       on Approved & Watchlist commodities (Palm_oil, Wheat_US_HRW, Urea, Maize).
     - Weekly comparison strictly vs FRED API source-derived weekly Ending Friday average
       (fq=Weekly, Ending Friday & f=wef & agg=avg, explicitly tagged source_derived_weekly, zero monthly price disaggregation).
     - Auxiliary Wikimedia Pageviews check (2015-2026).
"""

from __future__ import annotations

import argparse
import csv
import datetime
import hashlib
import json
import math
import re
import sys
import time
import urllib.request
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
ENSO_BRIDGE_DIR = REPO_ROOT / "src" / "bridges" / "enso_palm_oil"
sys.path.insert(0, str(ENSO_BRIDGE_DIR))
import run_bridge as rb  # noqa: E402

INGEST_DIR = REPO_ROOT / "src" / "live_ingestion"
sys.path.insert(0, str(INGEST_DIR))
import ingest_platforms as ip  # noqa: E402

RAW_ARCHIVES = REPO_ROOT / "data" / "archives" / "enso_palm_oil_2026_11"
OUT_DIR = REPO_ROOT / "runs" / "stage4" / "policy_and_news"
CACHE_DIR = REPO_ROOT / "runs" / "live_vintages" / "policy_news_raw"
USER_AGENT = "CDC-CHAOS-Policy-News-Eval/1.1 (+https://github.com/uniqueteamyemen/CDC-CHAOS)"


def hac_one_sided_p(t_stat: float) -> float:
    return round(0.5 * math.erfc(t_stat / math.sqrt(2.0)), 6)


def quantile_sorted(arr: list[float], q: float) -> float | None:
    if not arr:
        return None
    s = sorted(arr)
    pos = (len(s) - 1) * q
    lo = int(math.floor(pos))
    hi = int(math.ceil(pos))
    if lo == hi:
        return s[lo]
    return s[lo] * (hi - pos) + s[hi] * (pos - lo)


def fetch_or_load_bytes(
    filename: str,
    url: str | None,
    timeout: int = 18,
    force_fetch: bool = False,
    retries: int = 3,
) -> tuple[bytes | None, str | None]:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    cache_path = CACHE_DIR / filename
    if (force_fetch or not cache_path.exists()) and url:
        for attempt in range(retries):
            try:
                if attempt > 0:
                    time.sleep(2.5 * attempt)
                req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "*/*"})
                with urllib.request.urlopen(req, timeout=timeout) as resp:
                    raw = resp.read()
                    cache_path.write_bytes(raw)
                    break
            except Exception as err:
                if "429" in str(err) and attempt < retries - 1:
                    time.sleep(3.5 * (attempt + 1))
                    continue
                if attempt == retries - 1 and not cache_path.exists():
                    return None, None
    if cache_path.exists():
        raw_bytes = cache_path.read_bytes()
        return raw_bytes, hashlib.sha256(raw_bytes).hexdigest()
    return None, None


def fetch_or_load_json(name: str, url: str | None, timeout: int = 18, force_fetch: bool = False) -> tuple[dict | None, str | None]:
    raw_bytes, sha = fetch_or_load_bytes(f"{name}.json", url, timeout=timeout, force_fetch=force_fetch)
    if raw_bytes is None:
        return None, None
    return json.loads(raw_bytes.decode("utf-8", "replace")), sha


def load_wb_series_prices() -> tuple[dict[str, list[float | None]], int]:
    rows = rb.read_xlsx_sheet(RAW_ARCHIVES / "CMO-Historical-Data-Monthly.xlsx", 1)
    hdr = [h.strip() for h in rows[4]]
    want = {
        "Palm_oil": "Palm oil",
        "Wheat_US_HRW": "Wheat, US HRW",
        "Urea": "Urea",
        "Maize": "Maize",
    }
    col_idx = {k: hdr.index(v) for k, v in want.items()}
    tables = {}
    max_idx = 0
    for r in rows:
        if r and re.match(r"^\d{4}M\d{2}$", str(r[0]).strip()):
            y, m = int(r[0][:4]), int(r[0][5:7])
            tables[(y, m)] = r
            max_idx = max(max_idx, rb.ym_to_idx(y, m))
    n_grid = max_idx + 1
    out = {}
    for k, ci in col_idx.items():
        arr = [None] * n_grid
        for idx in range(1, n_grid):
            row = tables.get(rb.idx_to_ym(idx))
            if row and ci < len(row):
                v = str(row[ci]).strip()
                if v not in ("", "...", "nan", "NaN"):
                    try:
                        val = float(v)
                        if val > 0:
                            arr[idx] = val
                    except ValueError:
                        pass
        out[k] = arr
    return out, n_grid


def load_fedreg_cohorts(n_grid: int, force_fetch: bool) -> tuple[dict[str, list[float]], dict]:
    """
    Official Federal Register API field cohorts (1994-01..2026-11):
      - Telegraphed_Proposed: PRORULE
      - Immediate_Action: PRESDOCU + RULE with non-null effective_on <= publication_date + 7d
      - Unmatched_Final: residual RULE (effective_on > pub + 7d OR unknown/null)
    Safeguards:
      - PRESDOCU is NOT classified as surprise solely due to document type (kept in Immediate_Action).
      - Missing effective_on is recorded explicitly as null / unknown (zero inferred dates).
    """
    urls = {
        "fedreg_bio_prorule": "https://www.federalregister.gov/api/v1/documents/facets/monthly.json?conditions%5Bterm%5D=biofuel+%7C+%22renewable+fuel+standard%22&conditions%5Btype%5D%5B%5D=PRORULE",
        "fedreg_bio_presdocu": "https://www.federalregister.gov/api/v1/documents/facets/monthly.json?conditions%5Bterm%5D=biofuel+%7C+%22renewable+fuel+standard%22&conditions%5Btype%5D%5B%5D=PRESDOCU",
        "fedreg_bio_rules_docs": "https://www.federalregister.gov/api/v1/documents.json?per_page=1000&conditions%5Bterm%5D=biofuel+%7C+%22renewable+fuel+standard%22&conditions%5Btype%5D%5B%5D=RULE&fields%5B%5D=document_number&fields%5B%5D=publication_date&fields%5B%5D=effective_on&fields%5B%5D=type",
        "fedreg_trade_prorule": "https://www.federalregister.gov/api/v1/documents/facets/monthly.json?conditions%5Bagencies%5D%5B%5D=foreign-assets-control-office&conditions%5Bagencies%5D%5B%5D=industry-and-security-bureau&conditions%5Bagencies%5D%5B%5D=trade-representative-office-of-united-states&conditions%5Btype%5D%5B%5D=PRORULE",
        "fedreg_trade_presdocu": "https://www.federalregister.gov/api/v1/documents/facets/monthly.json?conditions%5Bterm%5D=tariff+%7C+sanctions+%7C+%22export+controls%22&conditions%5Btype%5D%5B%5D=PRESDOCU",
        "fedreg_trade_rules_p1": "https://www.federalregister.gov/api/v1/documents.json?per_page=1000&page=1&conditions%5Bagencies%5D%5B%5D=foreign-assets-control-office&conditions%5Bagencies%5D%5B%5D=industry-and-security-bureau&conditions%5Bagencies%5D%5B%5D=trade-representative-office-of-united-states&conditions%5Btype%5D%5B%5D=RULE&fields%5B%5D=document_number&fields%5B%5D=publication_date&fields%5B%5D=effective_on&fields%5B%5D=type",
        "fedreg_trade_rules_p2": "https://www.federalregister.gov/api/v1/documents.json?per_page=1000&page=2&conditions%5Bagencies%5D%5B%5D=foreign-assets-control-office&conditions%5Bagencies%5D%5B%5D=industry-and-security-bureau&conditions%5Bagencies%5D%5B%5D=trade-representative-office-of-united-states&conditions%5Btype%5D%5B%5D=RULE&fields%5B%5D=document_number&fields%5B%5D=publication_date&fields%5B%5D=effective_on&fields%5B%5D=type",
        "fedreg_presdocu_docs": "https://www.federalregister.gov/api/v1/documents.json?per_page=1000&conditions%5Bterm%5D=biofuel+%7C+%22renewable+fuel+standard%22+%7C+tariff+%7C+sanctions+%7C+%22export+controls%22&conditions%5Btype%5D%5B%5D=PRESDOCU&fields%5B%5D=document_number&fields%5B%5D=publication_date&fields%5B%5D=effective_on&fields%5B%5D=type",
        "fedreg_prorule_docs": "https://www.federalregister.gov/api/v1/documents.json?per_page=1000&conditions%5Bterm%5D=biofuel+%7C+%22renewable+fuel+standard%22+%7C+tariff+%7C+sanctions+%7C+%22export+controls%22&conditions%5Btype%5D%5B%5D=PRORULE&fields%5B%5D=document_number&fields%5B%5D=publication_date&fields%5B%5D=effective_on&fields%5B%5D=type",
    }
    raw = {}
    hashes = {}
    for k, u in urls.items():
        data, h = fetch_or_load_json(k, u, timeout=20, force_fetch=force_fetch)
        raw[k] = data or {}
        if h:
            hashes[k] = h

    cohorts = {
        "Telegraphed_Proposed": [0.0] * n_grid,
        "Immediate_Action": [0.0] * n_grid,
        "Unmatched_Final": [0.0] * n_grid,
        "Biofuel_All_Cohort": [0.0] * n_grid,
    }

    def add_facet_map(facet_obj: dict, target_arr: list[float], bio_only: bool = False) -> int:
        tot = 0
        for ym_key, info in facet_obj.items():
            if not isinstance(info, dict):
                continue
            m_ym = re.match(r"^(\d{4})-(\d{2})", str(ym_key))
            if not m_ym:
                continue
            y, m = int(m_ym.group(1)), int(m_ym.group(2))
            idx = rb.ym_to_idx(y, m)
            cnt = int(info.get("count", 0))
            tot += cnt
            if 0 <= idx < n_grid:
                target_arr[idx] += cnt
                if bio_only:
                    cohorts["Biofuel_All_Cohort"][idx] += cnt
        return tot

    bio_pro_tot = add_facet_map(raw["fedreg_bio_prorule"], cohorts["Telegraphed_Proposed"], bio_only=True)
    bio_pres_tot = add_facet_map(raw["fedreg_bio_presdocu"], cohorts["Immediate_Action"], bio_only=True)
    trade_pro_tot = add_facet_map(raw["fedreg_trade_prorule"], cohorts["Telegraphed_Proposed"])
    trade_pres_tot = add_facet_map(raw["fedreg_trade_presdocu"], cohorts["Immediate_Action"])

    seen_rules = set()
    imm_rule_count = 0
    unmatched_rule_count = 0
    rule_eff_null_count = 0
    for key, is_bio in [("fedreg_bio_rules_docs", True), ("fedreg_trade_rules_p1", False), ("fedreg_trade_rules_p2", False)]:
        for doc in raw[key].get("results", []):
            dnum = doc.get("document_number")
            if not dnum or dnum in seen_rules:
                continue
            seen_rules.add(dnum)
            pub_s = doc.get("publication_date")
            eff_s = doc.get("effective_on")
            if not eff_s:
                rule_eff_null_count += 1
            if not pub_s:
                continue
            try:
                pub_d = datetime.date.fromisoformat(pub_s)
            except ValueError:
                continue
            idx = rb.ym_to_idx(pub_d.year, pub_d.month)
            if not (0 <= idx < n_grid):
                continue
            is_immediate = False
            if eff_s:
                try:
                    eff_d = datetime.date.fromisoformat(eff_s)
                    if (eff_d - pub_d).days <= 7:
                        is_immediate = True
                except ValueError:
                    pass
            if is_immediate:
                cohorts["Immediate_Action"][idx] += 1.0
                imm_rule_count += 1
            else:
                # Residual RULE including effective_on = null ("unknown") -> never infer or fabricate effective_on
                cohorts["Unmatched_Final"][idx] += 1.0
                unmatched_rule_count += 1
            if is_bio:
                cohorts["Biofuel_All_Cohort"][idx] += 1.0

    # Explicitly audit effective_on = null across PRESDOCU & PRORULE doc payloads (zero inferred dates)
    seen_pres = set()
    presdocu_docs_inspected = 0
    presdocu_eff_null = 0
    for doc in raw["fedreg_presdocu_docs"].get("results", []):
        dnum = doc.get("document_number")
        if not dnum or dnum in seen_pres:
            continue
        seen_pres.add(dnum)
        presdocu_docs_inspected += 1
        if doc.get("effective_on") is None:
            presdocu_eff_null += 1

    seen_pro = set()
    prorule_docs_inspected = 0
    prorule_eff_null = 0
    for doc in raw["fedreg_prorule_docs"].get("results", []):
        dnum = doc.get("document_number")
        if not dnum or dnum in seen_pro:
            continue
        seen_pro.add(dnum)
        prorule_docs_inspected += 1
        if doc.get("effective_on") is None:
            prorule_eff_null += 1

    meta = {
        "span": "1994-01..2026-11",
        "is_imputed": False,
        "classification_basis": "Official Federal Register API fields only (type, publication_date, effective_on, agencies)",
        "presdocu_classified_as_surprise_by_type_alone": False,
        "missing_effective_on_handling": "explicitly_logged_as_null_unknown_never_inferred",
        "counts": {
            "Telegraphed_Proposed_PRORULE": bio_pro_tot + trade_pro_tot,
            "Immediate_Action_PRESDOCU": bio_pres_tot + trade_pres_tot,
            "Immediate_Action_RULE_eff_le_pub_plus_7d": imm_rule_count,
            "Immediate_Action_Total": bio_pres_tot + trade_pres_tot + imm_rule_count,
            "Unmatched_Final_Residual_RULE": unmatched_rule_count,
            "inspected_docs_total": len(seen_rules) + presdocu_docs_inspected + prorule_docs_inspected,
            "effective_on_null_total": rule_eff_null_count + presdocu_eff_null + prorule_eff_null,
            "effective_on_null_by_type": {
                "RULE": rule_eff_null_count,
                "RULE_inspected": len(seen_rules),
                "PRESDOCU": presdocu_eff_null,
                "PRESDOCU_inspected": presdocu_docs_inspected,
                "PRORULE": prorule_eff_null,
                "PRORULE_inspected": prorule_docs_inspected,
            },
        },
        "source_hashes": hashes,
    }
    return cohorts, meta


def eval_monthly_signal(
    price_arr: list[float | None],
    signal_arr: list[float],
    n_grid: int,
    L: int,
    oos_start_ym: tuple[int, int],
    start_ym: tuple[int, int] = (1994, 1),
    threshold_gate: float | None = None,
    binary_mode: bool = False,
) -> dict:
    start_idx = rb.ym_to_idx(*start_ym)
    oos_idx = rb.ym_to_idx(*oos_start_ym)
    samples, step_cache, d_b = rb.build_base_samples(
        price_arr, L, start_idx, oos_idx, n_grid, extra_lag_after_m=1, include_6m_momentum=True
    )
    if binary_mode:
        preds = []
        BtE = [0.0] * d_b
        EtE = 1.0
        Ety = 0.0
        n_fires = 0
        for item in step_cache:
            i, t_D, t_M, yv, pred_b, xb, inv_B, beta_b, newly_matured = item
            for j in newly_matured:
                _, tm_j, xbj, yj = samples[j]
                ej = float(signal_arr[tm_j])
                if ej > 0.0:
                    n_fires += 1
                    for r in range(d_b):
                        BtE[r] += xbj[r] * ej
                    Ety += ej * yj
                    EtE += ej * ej
            if i is None:
                continue
            e_now = float(signal_arr[t_M])
            if n_fires < 3:
                pe = pred_b
            else:
                M_b = [sum(inv_B[r][k] * BtE[k] for k in range(d_b)) for r in range(d_b)]
                S = EtE - sum(BtE[k] * M_b[k] for k in range(d_b))
                rhs_e = Ety - sum(BtE[k] * beta_b[k] for k in range(d_b))
                gamma = rhs_e / max(1e-6, S)
                adj_e = e_now - sum(M_b[k] * xb[k] for k in range(d_b))
                pe = pred_b + adj_e * gamma
            preds.append((t_D, yv, pred_b, pe, abs(e_now), e_now))
    else:
        sig_vec = [[0.0, 0.0, 0.0] for _ in range(n_grid)]
        hist: list[float] = []
        for idx in range(start_idx, n_grid):
            val = float(signal_arr[idx])
            hist.append(val)
            mu = sum(hist) / len(hist)
            sd = math.sqrt(sum((v - mu) ** 2 for v in hist) / max(1, len(hist) - 1)) if len(hist) >= 12 else 1.0
            sd = max(sd, 1e-6)
            z0 = (val - mu) / sd
            v3 = sum(signal_arr[max(start_idx, idx - 2): idx + 1]) / 3.0
            z3 = (v3 - mu) / sd
            dz = val - signal_arr[max(start_idx, idx - 1)]
            sig_vec[idx] = [max(-5.0, min(5.0, z0)), max(-5.0, min(5.0, z3)), max(-5.0, min(5.0, dz / sd))]

        raw_preds = rb.eval_with_enso(samples, step_cache, sig_vec, d_b, 0)
        if threshold_gate is not None:
            preds = [
                (t_D, yv, pb, pe if signal_arr[t_D - 1] >= threshold_gate else pb, abs_a, a0)
                for (t_D, yv, pb, pe, abs_a, a0) in raw_preds
            ]
        else:
            preds = raw_preds

    n = len(preds)
    eb2 = [(pb - yv) ** 2 for _, yv, pb, _, _, _ in preds]
    ec2 = [(pe - yv) ** 2 for _, yv, _, pe, _, _ in preds]
    rmse_b = math.sqrt(sum(eb2) / n)
    rmse_c = math.sqrt(sum(ec2) / n)
    oos_skill = 1.0 - (sum(ec2) / sum(eb2))
    med_skill = 1.0 - rb.median_val(ec2) / max(1e-18, rb.median_val(eb2))
    dir_c = sum((pe > 0) == (yv > 0) for _, yv, _, pe, _, _ in preds) / n
    dir_b = sum((pb > 0) == (yv > 0) for _, yv, pb, _, _, _ in preds) / n
    max_lag = max(1, L - 1)
    dm_t = rb.nw_tstat([b - c for b, c in zip(eb2, ec2)], max_lag)
    cw_t = rb.nw_tstat([b - (c - (pe - pb) ** 2) for b, c, (_, _, pb, pe, _, _) in zip(eb2, ec2, preds)], max_lag)
    y_actuals = [yv for _, yv, _, _, _, _ in preds]
    p10_log = quantile_sorted(y_actuals, 0.10) or 0.0
    p10_pct = (math.exp(p10_log) - 1.0) * 100.0
    return {
        "n_oos": n,
        "oos_skill": round(oos_skill, 5),
        "medae_skill": round(med_skill, 5),
        "rmse_baseline": round(rmse_b, 5),
        "rmse_model": round(rmse_c, 5),
        "dir_acc": round(dir_c, 4),
        "baseline_acc": round(dir_b, 4),
        "dir_lift": round(dir_c - dir_b, 4),
        "cw_nw_hac_t": round(cw_t, 4),
        "cw_p_value": hac_one_sided_p(cw_t),
        "dm_nw_hac_t": round(dm_t, 4),
        "dm_p_value": hac_one_sided_p(dm_t),
        "p10_tail_pct": round(p10_pct, 2),
        "classification": "Approved" if (oos_skill > 0 and med_skill > 0 and cw_t > 2.681 and dm_t > 1.740) else "Killed",
        "preds": preds,
    }


def parse_weekly_fred_derived_csv(raw_bytes: bytes) -> dict[datetime.date, float]:
    out: dict[datetime.date, float] = {}
    reader = csv.reader(raw_bytes.decode("utf-8", errors="replace").splitlines())
    next(reader, None)
    for row in reader:
        if len(row) < 2:
            continue
        d_s, v_s = row[0].strip(), row[1].strip()
        if v_s in ("", ".", "NaN", "nan"):
            continue
        try:
            out[datetime.date.fromisoformat(d_s)] = float(v_s)
        except ValueError:
            continue
    return out


def eval_gdelt_suite(prices: dict[str, list[float | None]], n_grid: int, rm_weeks: list[dict], force_fetch: bool) -> dict:
    gdelt_paths = [
        REPO_ROOT / "runs" / "live_vintages" / "gdelt" / ip.today_utc_date() / "GDELT_FERTILIZER_WHEAT_SHOCK_2017_2026.json",
        REPO_ROOT / "runs" / "live_vintages" / "gdelt" / "2026-12-13" / "GDELT_FERTILIZER_WHEAT_SHOCK_2017_2026.json",
        Path("/tmp/multi_platform_convergence/raw/GDELT_FERTILIZER_WHEAT_SHOCK.json"),
    ]
    gdelt_data = None
    gdelt_sha = None
    for gp in gdelt_paths:
        if gp.exists():
            raw_b = gp.read_bytes()
            gdelt_data = json.loads(raw_b.decode("utf-8", "replace"))
            gdelt_sha = hashlib.sha256(raw_b).hexdigest()
            break

    if not gdelt_data:
        return {"status": "UNAVAILABLE", "reason": "No historical GDELT archive on disk"}

    pts = gdelt_data.get("timeline", [{}])[0].get("data", [])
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

    # Strictly causal expanding <= t peak detection for coverage saturation reversal
    g_monthly = [0.0] * n_grid
    exhaustion_sig = [0.0] * n_grid
    hist_m: list[float] = []
    start_2017 = rb.ym_to_idx(2017, 1)
    for idx in range(start_2017, n_grid):
        ym = rb.idx_to_ym(idx)
        vals = monthly_vals.get(ym)
        if not vals:
            continue
        mval = sum(vals) / len(vals)
        g_monthly[idx] = mval
        hist_m.append(mval)
        if idx >= start_2017 + 3 and len(hist_m) >= 6:
            q75_causal = quantile_sorted(hist_m, 0.75) or 0.0
            peak_prior = max(g_monthly[idx - 3], g_monthly[idx - 2])
            declining_2m = g_monthly[idx] < g_monthly[idx - 1] < g_monthly[idx - 2]
            if peak_prior >= q75_causal and declining_2m:
                exhaustion_sig[idx] = 1.0

    # Evaluate across ALL Approved & Watchlist commodities (Palm_oil, Wheat_US_HRW, Urea, Maize)
    monthly_results = []
    for target in ("Palm_oil", "Wheat_US_HRW", "Urea", "Maize"):
        for L in (1, 3, 6):
            res_exh = eval_monthly_signal(
                prices[target],
                exhaustion_sig,
                n_grid,
                L=L,
                oos_start_ym=(2019, 1),
                start_ym=(2017, 1),
                threshold_gate=None,
                binary_mode=True,
            )
            res_lvl = eval_monthly_signal(
                prices[target],
                g_monthly,
                n_grid,
                L=L,
                oos_start_ym=(2019, 1),
                start_ym=(2017, 1),
                threshold_gate=None,
            )
            monthly_results.append({
                "target": target,
                "lag_months": L,
                "n_oos": res_exh["n_oos"],
                "exhaustion_reversal": {k: v for k, v in res_exh.items() if k != "preds"},
                "raw_attention_level": {k: v for k, v in res_lvl.items() if k != "preds"},
            })

    # Weekly FRED Server-Derived Weekly Ending Friday Average (frequency=wef, agg=avg) — ZERO local daily resampling
    brent_wef_url = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=DCOILBRENTEU&fq=Weekly%2C+Ending+Friday&f=wef&agg=avg&cosd=2017-01-01"
    hh_wef_url = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=DHHNGSP&fq=Weekly%2C+Ending+Friday&f=wef&agg=avg&cosd=2017-01-01"

    brent_bytes, brent_sha = fetch_or_load_bytes("fred_DCOILBRENTEU_wef_avg.csv", brent_wef_url, timeout=25, force_fetch=force_fetch)
    hh_bytes, hh_sha = fetch_or_load_bytes("fred_DHHNGSP_wef_avg.csv", hh_wef_url, timeout=25, force_fetch=force_fetch)

    weekly_fred_results = []
    missing_gdelt_weeks = 0
    missing_fred_weeks = 0
    total_target_weeks = 0
    if brent_bytes and hh_bytes:
        brent_wef = parse_weekly_fred_derived_csv(brent_bytes)
        hh_wef = parse_weekly_fred_derived_csv(hh_bytes)
        rm_map = {w["date"]: w for w in rm_weeks}
        fridays = sorted(d for d in rm_map if d >= "2017-01-01")
        total_target_weeks = len(fridays)
        aligned_rows = []
        for d_str in fridays:
            dt = datetime.date.fromisoformat(d_str)
            week_vols = [
                daily_vol[dt - datetime.timedelta(days=k)]
                for k in range(7)
                if (dt - datetime.timedelta(days=k)) in daily_vol
            ]
            if not week_vols:
                missing_gdelt_weeks += 1
                continue
            if dt not in brent_wef or dt not in hh_wef:
                missing_fred_weeks += 1
                continue
            aligned_rows.append({
                "date": d_str,
                "gdelt_mean": sum(week_vols) / len(week_vols),
                "breadth": float(rm_map[d_str]["breadth"]),
                "brent": brent_wef[dt],
                "hh_gas": hh_wef[dt],
            })

        for target_key, is_log, origin_tag in [
            ("brent", True, "source_derived_weekly"),
            ("hh_gas", True, "source_derived_weekly"),
            ("breadth", False, "native_weekly_engine_v11"),
        ]:
            for lw in (1, 2, 4):
                xs, ys, base_ys = [], [], []
                for idx in range(4, len(aligned_rows) - lw):
                    g0 = math.log1p(aligned_rows[idx]["gdelt_mean"]) - math.log1p(aligned_rows[idx - 1]["gdelt_mean"])
                    v_now = aligned_rows[idx][target_key]
                    v_prev = aligned_rows[idx - 1][target_key]
                    v_fut = aligned_rows[idx + lw][target_key]
                    if is_log:
                        y_fut = math.log(v_fut) - math.log(v_now)
                        y_prev = math.log(v_now) - math.log(v_prev)
                    else:
                        y_fut = v_fut - v_now
                        y_prev = v_now - v_prev
                    xs.append(g0)
                    ys.append(y_fut)
                    base_ys.append(y_prev)

                eb2, ec2, cw_arr = [], [], []
                n_w = len(xs)
                for t in range(52, n_w):
                    tr_end = t - lw
                    if tr_end < 30:
                        continue
                    tr_y_lag = base_ys[:tr_end]
                    tr_g = xs[:tr_end]
                    tr_target = ys[:tr_end]
                    sb00 = float(tr_end)
                    sb01 = sum(tr_y_lag)
                    sb11 = sum(v * v for v in tr_y_lag) + 1e-4
                    sy0 = sum(tr_target)
                    sy1 = sum(tr_y_lag[j] * tr_target[j] for j in range(tr_end))
                    bb = rb.solve_sym([[sb00, sb01], [sb01, sb11]], [sy0, sy1])
                    pb = bb[0] + bb[1] * base_ys[t]

                    sc = [[0.0] * 3 for _ in range(3)]
                    syc = [0.0] * 3
                    for j in range(tr_end):
                        vec = [1.0, tr_y_lag[j], tr_g[j]]
                        for r in range(3):
                            syc[r] += vec[r] * tr_target[j]
                            for c in range(3):
                                sc[r][c] += vec[r] * vec[c]
                    sc[1][1] += 1e-4
                    sc[2][2] += 1e-4
                    bc = rb.solve_sym(sc, syc)
                    pc = bc[0] + bc[1] * base_ys[t] + bc[2] * xs[t]
                    e_b = (pb - ys[t]) ** 2
                    e_c = (pc - ys[t]) ** 2
                    eb2.append(e_b)
                    ec2.append(e_c)
                    cw_arr.append(e_b - (e_c - (pc - pb) ** 2))

                n_eval = len(eb2)
                if n_eval >= 40:
                    oos_sk = 1.0 - sum(ec2) / max(1e-18, sum(eb2))
                    dm_t = rb.nw_tstat([b - c for b, c in zip(eb2, ec2)], max(1, lw))
                    cw_t = rb.nw_tstat(cw_arr, max(1, lw))
                    weekly_fred_results.append({
                        "fred_target": target_key,
                        "cadence_origin": origin_tag,
                        "fred_frequency": "wef (Weekly, Ending Friday)",
                        "fred_aggregation_method": "avg",
                        "lead_weeks": lw,
                        "n_oos_weeks": n_eval,
                        "oos_skill": round(oos_sk, 5),
                        "cw_nw_hac_t": round(cw_t, 4),
                        "cw_p_value": hac_one_sided_p(cw_t),
                        "dm_nw_hac_t": round(dm_t, 4),
                        "dm_p_value": hac_one_sided_p(dm_t),
                        "classification": "Killed" if dm_t < 1.96 or oos_sk <= 0 else "Watchlist",
                    })

    return {
        "status": "CONNECTED_RECONSTRUCTED",
        "is_imputed": False,
        "monthly_price_disaggregation": False,
        "raw_sha256": gdelt_sha,
        "span": "2017-01..2026-12",
        "missing_gdelt_weeks_logged_non_imputed": missing_gdelt_weeks,
        "missing_fred_source_weeks_logged_non_imputed": missing_fred_weeks,
        "total_target_fridays_2017_2026": total_target_weeks,
        "weekly_fred_metadata": {
            "cadence_origin": "source_derived_weekly",
            "series": ["DCOILBRENTEU", "DHHNGSP"],
            "fred_api_params": "fq=Weekly, Ending Friday & f=wef & agg=avg",
            "gdelt_alignment": "7-day causal window [Friday-6d .. Friday] mean matching FRED wef avg",
            "brent_wef_sha256": brent_sha,
            "hh_gas_wef_sha256": hh_sha,
        },
        "monthly_wb_evaluations": monthly_results,
        "native_weekly_fred_evaluations": weekly_fred_results,
    }


def main():
    parser = argparse.ArgumentParser(description="CDC-CHAOS Stage 4 Policy & News Empirical Suite")
    parser.add_argument("--fetch", action="store_true", help="Refresh Federal Register, FRED weekly wef, and Wikimedia API caches.")
    args = parser.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    prices, n_grid = load_wb_series_prices()
    fed_cohorts, fed_meta = load_fedreg_cohorts(n_grid, force_fetch=args.fetch)

    fred_snap_dir = REPO_ROOT / "runs" / "live_vintages" / "fred" / "2026-12-13"
    today_snap = REPO_ROOT / "runs" / "live_vintages" / "fred" / ip.today_utc_date()
    if (today_snap / "fred_VIXCLS.csv").exists():
        fred_snap_dir = today_snap

    rm_weeks: list[dict] = []
    if (fred_snap_dir / "fred_VIXCLS.csv").exists() and (fred_snap_dir / "yahoo_gspc.json").exists():
        series_map = {
            "S_01": ip.parse_yahoo_chart_json((fred_snap_dir / "yahoo_gspc.json").read_text())[0],
            "S_02": ip.parse_yahoo_chart_json((fred_snap_dir / "yahoo_gold.json").read_text())[0],
            "S_03": ip.parse_fred_csv((fred_snap_dir / "fred_VIXCLS.csv").read_text(), 0)[0],
            "S_04": ip.parse_fred_csv((fred_snap_dir / "fred_T10Y2Y.csv").read_text(), 0)[0],
            "S_05": ip.parse_fred_csv((fred_snap_dir / "fred_BAA10Y.csv").read_text(), 0)[0],
            "S_06": ip.parse_fred_csv((fred_snap_dir / "fred_NFCI.csv").read_text(), 4)[0],
            "S_07": ip.parse_fred_csv((fred_snap_dir / "fred_ICSA.csv").read_text(), 4)[0],
            "S_08": ip.parse_fred_csv((fred_snap_dir / "fred_DCOILBRENTEU.csv").read_text(), 0)[0],
        }
        start_d = datetime.date(2000, 8, 30)
        end_d = datetime.date(2026, 12, 11)
        b_days = [start_d + datetime.timedelta(days=k) for k in range((end_d - start_d).days + 1) if (start_d + datetime.timedelta(days=k)).weekday() < 5]
        last_v = {k: None for k in series_map}
        for k, mp in series_map.items():
            prior = [dt for dt in mp if dt < start_d]
            if prior:
                last_v[k] = mp[max(prior)]
        all_upd = {k: sorted(mp.items()) for k, mp in series_map.items()}
        ptrs = {k: 0 for k in series_map}
        weekly_rows = []
        for dt in b_days:
            for k, items in all_upd.items():
                p = ptrs[k]
                while p < len(items) and items[p][0] <= dt:
                    last_v[k] = items[p][1]
                    p += 1
                ptrs[k] = p
            if dt.weekday() == 4 and all(last_v[k] is not None for k in series_map):
                weekly_rows.append((dt, {k: float(v) for k, v in last_v.items() if v is not None}))
        dirs = ip.RM_V11_CONFIG["directions"]
        log_cols = set(ip.RM_V11_CONFIG["log_returns"])
        abs_cols = set(ip.RM_V11_CONFIG["absolute_move"])
        cols = list(dirs.keys())
        dates = [w[0] for w in weekly_rows]
        changes = {c: [] for c in cols}
        for i in range(len(weekly_rows)):
            for c in cols:
                if i == 0:
                    changes[c].append(None)
                else:
                    v0, v1 = weekly_rows[i - 1][1][c], weekly_rows[i][1][c]
                    changes[c].append((math.log(v1) - math.log(v0)) if c in log_cols else (v1 - v0))
        stats = {}
        for c in cols:
            cal = [changes[c][i] for i in range(len(dates)) if dates[i] < datetime.date(2005, 1, 1) and changes[c][i] is not None]
            mu = sum(cal) / len(cal)
            sd = max(math.sqrt(sum((x - mu) ** 2 for x in cal) / (len(cal) - 1)), 1e-9)
            stats[c] = (mu, sd)
        cur_state, calm_run = "QUIET", 0
        for i, dt in enumerate(dates):
            b = 0
            for c in cols:
                ch = changes[c][i]
                if ch is None:
                    continue
                mu, sd = stats[c]
                z = max(-6.0, min(6.0, (ch - mu) / sd))
                s = abs(z) if c in abs_cols else z * float(dirs[c])
                if s > 1.5:
                    b += 1
            if b >= 4:
                cur_state, calm_run = "ALARM", 0
            elif b >= 3:
                cur_state, calm_run = "WATCH", 0
            else:
                calm_run += 1
                if cur_state != "QUIET" and calm_run >= 2:
                    cur_state = "QUIET"
            rm_weeks.append({"date": dt.isoformat(), "ym": (dt.year, dt.month), "breadth": b, "state": cur_state})

    rm_stress_by_idx = {}
    for w in rm_weeks:
        idx = rb.ym_to_idx(*w["ym"])
        prev = rm_stress_by_idx.get(idx, False)
        rm_stress_by_idx[idx] = prev or (w["state"] in ("WATCH", "ALARM") or w["breadth"] >= 3)

    fedreg_evals = []
    for cohort_name in ("Telegraphed_Proposed", "Immediate_Action", "Unmatched_Final"):
        for target, oos_ym, tag in [
            ("Palm_oil", (1998, 1), "full_1998_2026"),
            ("Palm_oil", (2015, 1), "post2015_biofuel_regime"),
            ("Wheat_US_HRW", (1998, 1), "full_1998_2026"),
            ("Urea", (1998, 1), "full_1998_2026"),
        ]:
            for L in (3, 6):
                res = eval_monthly_signal(prices[target], fed_cohorts[cohort_name], n_grid, L=L, oos_start_ym=oos_ym)
                preds = res.pop("preds")
                st_sub = [p for p in preds if rm_stress_by_idx.get(p[0] - 1) is True]
                ca_sub = [p for p in preds if rm_stress_by_idx.get(p[0] - 1) is False]

                def sub_summary(sub):
                    if not sub:
                        return None
                    rmse_b = math.sqrt(sum((p[2] - p[1]) ** 2 for p in sub) / len(sub))
                    rmse_m = math.sqrt(sum((p[3] - p[1]) ** 2 for p in sub) / len(sub))
                    p10 = quantile_sorted([p[1] for p in sub], 0.10) or 0.0
                    dl = (sum((p[3] > 0) == (p[1] > 0) for p in sub) - sum((p[2] > 0) == (p[1] > 0) for p in sub)) / len(sub)
                    return {
                        "n": len(sub),
                        "rmse_baseline": round(rmse_b, 5),
                        "rmse_model": round(rmse_m, 5),
                        "dir_lift": round(dl, 4),
                        "p10_tail_pct": round((math.exp(p10) - 1.0) * 100.0, 2),
                    }

                fedreg_evals.append({
                    "cohort": cohort_name,
                    "target": target,
                    "window": tag,
                    "lag_months": L,
                    **res,
                    "v11_interaction": {
                        "during_v11_stress": sub_summary(st_sub),
                        "during_v11_calm": sub_summary(ca_sub),
                    },
                })

    bio_post2015_palm_L6 = eval_monthly_signal(
        prices["Palm_oil"], fed_cohorts["Biofuel_All_Cohort"], n_grid, L=6, oos_start_ym=(2015, 1)
    )
    bio_post2015_palm_L6.pop("preds")

    gdelt_suite = eval_gdelt_suite(prices, n_grid, rm_weeks, force_fetch=args.fetch)

    wiki_checks = {}
    for article, target in [("Palm_oil", "Palm_oil"), ("Urea", "Urea"), ("Wheat", "Wheat_US_HRW")]:
        wurl = f"https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/{article}/monthly/2015070100/2026113000"
        wjson, whash = fetch_or_load_json(f"wiki_{article}", wurl, timeout=8, force_fetch=args.fetch)
        if wjson and wjson.get("items"):
            warr = [0.0] * n_grid
            for it in wjson["items"]:
                ts = str(it.get("timestamp", ""))
                if len(ts) >= 6:
                    idx = rb.ym_to_idx(int(ts[:4]), int(ts[4:6]))
                    if 0 <= idx < n_grid:
                        warr[idx] = float(it.get("views", 0.0))
            w_res = eval_monthly_signal(prices[target], warr, n_grid, L=3, oos_start_ym=(2018, 1), start_ym=(2015, 7))
            w_res.pop("preds")
            wiki_checks[article] = {"status": "CONNECTED", "raw_sha256": whash, "L3": w_res}
        else:
            wiki_checks[article] = {"status": "SKIPPED_OR_UNAVAILABLE"}

    promotable_fedreg = [
        e for e in fedreg_evals
        if e["oos_skill"] > 0 and e["medae_skill"] > 0 and e["cw_nw_hac_t"] > 2.681 and e["dm_nw_hac_t"] > 1.740
    ]
    promotable_gdelt = [
        e for e in gdelt_suite.get("monthly_wb_evaluations", [])
        if e["exhaustion_reversal"]["oos_skill"] > 0
        and e["exhaustion_reversal"]["medae_skill"] > 0
        and e["exhaustion_reversal"]["cw_nw_hac_t"] > 2.681
        and e["exhaustion_reversal"]["dm_nw_hac_t"] > 1.740
    ]

    report = {
        "generated_at": ip.utc_now_iso(),
        "is_imputed": False,
        "protocol_safeguards": {
            "no_post_hoc_peak_selection": True,
            "no_monthly_to_weekly_price_disaggregation": True,
            "strict_official_api_field_classification": True,
            "presdocu_not_labeled_surprise_by_type_alone": True,
            "effective_on_null_logged_explicitly_without_fabrication": True,
        },
        "federal_register": {
            "metadata": fed_meta,
            "evaluations": fedreg_evals,
            "biofuel_only_palm_post2015_L6": bio_post2015_palm_L6,
            "promotable_count": len(promotable_fedreg),
            "verdict": "Approved" if promotable_fedreg else "Killed (0/24 under Pivotal CW+DM HAC)",
        },
        "gdelt": {
            **gdelt_suite,
            "promotable_monthly_count": len(promotable_gdelt),
            "verdict": "Approved" if promotable_gdelt else "Killed (0/12 monthly / fails weekly FRED HAC)",
        },
        "wikimedia_pageviews_auxiliary": wiki_checks,
    }

    (OUT_DIR / "policy_and_news_report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    md_lines = [
        "# CDC-CHAOS Stage 4 — Policy & News Empirical Evaluation (Federal Register & GDELT)",
        f"Generated: {report['generated_at']} (`is_imputed=false`, zero post-hoc peak selection, zero weekly price disaggregation)\n",
        "## 1. Federal Register (1994–2026) — Official API Field Cohorts",
        f"- `Telegraphed_Proposed (PRORULE)`: {fed_meta['counts']['Telegraphed_Proposed_PRORULE']} docs",
        f"- `Immediate_Action (PRESDOCU + RULE eff <= pub+7d)`: {fed_meta['counts']['Immediate_Action_Total']} docs",
        f"- `Unmatched_Final (residual RULE)`: {fed_meta['counts']['Unmatched_Final_Residual_RULE']} docs",
        f"- Inspected docs with `effective_on = null / unknown` (never fabricated): **{fed_meta['counts']['effective_on_null_total']} / {fed_meta['counts']['inspected_docs_total']}** "
        f"(RULE={fed_meta['counts']['effective_on_null_by_type']['RULE']}, PRESDOCU={fed_meta['counts']['effective_on_null_by_type']['PRESDOCU']}, PRORULE={fed_meta['counts']['effective_on_null_by_type']['PRORULE']})",
        f"- Promoted under Pivotal CW+DM HAC: **{len(promotable_fedreg)}/{len(fedreg_evals)}**\n",
        "| Cohort | Target | Window | L | n_oos | OOS Skill | MedAE | Dir Lift | CW t (p) | DM t (p) | P10 Tail |",
        "|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for e in fedreg_evals:
        md_lines.append(
            f"| {e['cohort']} | {e['target']} | {e['window']} | {e['lag_months']} | {e['n_oos']} | "
            f"{e['oos_skill']:+.4f} | {e['medae_skill']:+.4f} | {e['dir_lift']:+.4f} | "
            f"{e['cw_nw_hac_t']:+.3f} ({e['cw_p_value']:.4f}) | {e['dm_nw_hac_t']:+.3f} ({e['dm_p_value']:.4f}) | {e['p10_tail_pct']:+.1f}% |"
        )
    md_lines.extend([
        "\n## 2. GDELT (2017–2026) — Monthly Exhaustion Reversal & Weekly source_derived_weekly FRED",
        f"- Missing GDELT weeks (non-imputed): `{gdelt_suite.get('missing_gdelt_weeks_logged_non_imputed')}` / `{gdelt_suite.get('total_target_fridays_2017_2026')}` | Missing FRED wef weeks: `{gdelt_suite.get('missing_fred_source_weeks_logged_non_imputed')}`",
        "\n### Monthly Matched to WB Pink Sheet (L in {1, 3, 6})",
        "| Target | L | n_oos | Exhaustion OOS Skill | Exhaustion MedAE | Dir Lift | CW t (p) | DM t (p) |",
        "|---|---:|---:|---:|---:|---:|---:|---:|",
    ])
    for m in gdelt_suite.get("monthly_wb_evaluations", []):
        ex = m["exhaustion_reversal"]
        md_lines.append(
            f"| {m['target']} | {m['lag_months']} | {m['n_oos']} | {ex['oos_skill']:+.4f} | {ex['medae_skill']:+.4f} | "
            f"{ex['dir_lift']:+.4f} | {ex['cw_nw_hac_t']:+.3f} ({ex['cw_p_value']:.4f}) | {ex['dm_nw_hac_t']:+.3f} ({ex['dm_p_value']:.4f}) |"
        )
    md_lines.extend([
        "\n### Weekly Matched to FRED API Weekly (`source_derived_weekly`, wef + avg)",
        "| Target | Cadence Origin | Lead (w) | n_oos weeks | OOS Skill | CW t (p) | DM t (p) | Verdict |",
        "|---|---|---:|---:|---:|---:|---:|---|",
    ])
    for w in gdelt_suite.get("native_weekly_fred_evaluations", []):
        md_lines.append(
            f"| {w['fred_target']} | {w['cadence_origin']} | {w['lead_weeks']} | {w['n_oos_weeks']} | "
            f"{w['oos_skill']:+.5f} | {w['cw_nw_hac_t']:+.3f} ({w['cw_p_value']:.4f}) | {w['dm_nw_hac_t']:+.3f} ({w['dm_p_value']:.4f}) | {w['classification']} |"
        )

    (OUT_DIR / "POLICY_AND_NEWS_REPORT.md").write_text("\n".join(md_lines) + "\n", encoding="utf-8")
    print(json.dumps({
        "fedreg_counts": fed_meta["counts"],
        "fedreg_evals_count": len(fedreg_evals),
        "fedreg_promotable": len(promotable_fedreg),
        "gdelt_monthly_count": len(gdelt_suite.get("monthly_wb_evaluations", [])),
        "gdelt_promotable": len(promotable_gdelt),
        "gdelt_weekly_count": len(gdelt_suite.get("native_weekly_fred_evaluations", [])),
    }, indent=2))


if __name__ == "__main__":
    main()
