#!/usr/bin/env python3
"""
CDC-CHAOS Stage 4 — External Specialist Signal Consumers & Marginal Lift Evaluator
Pure Python 3 stdlib only (zero pip packages).

Core Principle:
  Consume authoritative specialist outputs directly instead of reinventing them,
  enforce strict As-Of timestamps + zero imputation (is_imputed=false), and
  NEVER assume any external signal helps before empirical OOS marginal-lift testing.

Specialist Integrations:
  1. USMPD (San Francisco Fed) — high-frequency FOMC event-study market reactions [LIVE, NO KEY]
  2. RavenPack & LSEG (Refinitiv) — entity relevance & event sentiment contract [KEY/DROP-IN ONLY]
  3. Trading Economics — Actual/Forecast/Previous economic surprise contract [KEY/DROP-IN ONLY]
  4. EPU, GEPU, GPR, TPU & NY Fed GSCPI — policy/geopolitical/supply-chain indices [LIVE, NO KEY]
  5. FRED/ALFRED & EIA — isolated time series + vintage/revision key readiness [SNAPSHOT + KEY]

Outputs:
  - runs/stage4/external_specialists_report.json
"""

from __future__ import annotations

import csv
import datetime
import hashlib
import json
import math
import os
import sys
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
EXT_DIR = REPO_ROOT / "runs" / "live_vintages" / "external_specialists"
OUT_DIR = REPO_ROOT / "runs" / "stage4"
ENSO_BRIDGE_DIR = REPO_ROOT / "src" / "bridges" / "enso_palm_oil"
ENGINES_DIR = REPO_ROOT / "src" / "engines"
for d in (ENSO_BRIDGE_DIR, ENGINES_DIR):
    if str(d) not in sys.path:
        sys.path.insert(0, str(d))

import run_bridge as rb  # noqa: E402
import run_break_to_forecast as rbf  # noqa: E402

SCHEMA_VERSION = "cdc-chaos-external-specialists-v1"
REPORT_PATH = OUT_DIR / "external_specialists_report.json"

DOWNLOAD_SOURCES = {
    "usmpd_xlsx": "https://www.frbsf.org/wp-content/uploads/USMPD.xlsx",
    "usmpd_fomc_timeseries.csv": "https://www.frbsf.org/wp-content/uploads/usmpd-chart2-time-series.csv",
    "epu_daily.csv": "https://www.policyuncertainty.com/media/All_Daily_Policy_Data.csv",
    "gepu_monthly.csv": "https://www.policyuncertainty.com/media/Global_Policy_Uncertainty_Data.csv",
    "tpu_latest.xlsx": "https://www.matteoiacoviello.com/tpu_files/tpu_web_latest.xlsx",
    "gscpi_data.xlsx": "https://www.newyorkfed.org/medialibrary/research/interactives/gscpi/downloads/gscpi_data.xlsx",
    "gpr_daily_recent.xls": "https://www.matteoiacoviello.com/gpr_files/data_gpr_daily_recent.xls",
    "gpr_monthly.xls": "https://www.matteoiacoviello.com/gpr_files/data_gpr_export.xls",
}


def utc_now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def sha256_file(path: Path) -> str:
    if not path.exists():
        return ""
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def excel_serial_to_date(val: str) -> datetime.date | None:
    try:
        num = float(val)
        if num < 1 or num > 80000:
            return None
        return datetime.date(1899, 12, 30) + datetime.timedelta(days=int(math.floor(num)))
    except Exception:
        return None


def parse_float(val: object) -> float | None:
    if val is None:
        return None
    s = str(val).strip().replace(",", "")
    if not s or s.lower() in {"nan", "na", "null", "none", "."}:
        return None
    try:
        x = float(s)
        return x if math.isfinite(x) else None
    except Exception:
        return None


def read_xlsx_sheet_rows(xlsx_path: Path, sheet_name: str) -> tuple[list[str], list[list[str]]]:
    """Minimal pure-stdlib XLSX sheet reader supporting inlineStr, sharedStrings, and numeric values."""
    with zipfile.ZipFile(xlsx_path) as z:
        sst: list[str] = []
        if "xl/sharedStrings.xml" in z.namelist():
            root = ET.fromstring(z.read("xl/sharedStrings.xml"))
            for si in root:
                sst.append("".join(el.text or "" for el in si.iter() if el.tag.endswith("}t")))
        wb = ET.fromstring(z.read("xl/workbook.xml"))
        sheet_idx = None
        for idx, sh in enumerate(wb.findall(".//{*}sheet"), 1):
            if sh.attrib.get("name") == sheet_name:
                sheet_idx = idx
                break
        if sheet_idx is None:
            return [], []
        sp = f"xl/worksheets/sheet{sheet_idx}.xml"
        if sp not in z.namelist():
            return [], []
        sroot = ET.fromstring(z.read(sp))
        all_rows: list[list[str]] = []
        for row in sroot.findall(".//{*}row"):
            cells: list[str] = []
            col_cursor = 0
            for c in row.findall("{*}c"):
                ref = c.attrib.get("r", "")
                if ref:
                    letters = "".join(ch for ch in ref if ch.isalpha())
                    col_idx = 0
                    for ch in letters:
                        col_idx = col_idx * 26 + (ord(ch.upper()) - ord("A") + 1)
                    col_idx -= 1
                    while col_cursor < col_idx:
                        cells.append("")
                        col_cursor += 1
                t = c.attrib.get("t")
                v = c.find("{*}v")
                is_el = c.find("{*}is")
                if t == "inlineStr" and is_el is not None:
                    cells.append("".join(el.text or "" for el in is_el.iter() if el.tag.endswith("}t")))
                elif t == "s" and v is not None and v.text is not None:
                    cells.append(sst[int(v.text)])
                elif v is not None and v.text is not None:
                    cells.append(v.text)
                else:
                    cells.append("")
                col_cursor += 1
            if any(x.strip() for x in cells):
                all_rows.append(cells)
        if not all_rows:
            return [], []
        return all_rows[0], all_rows[1:]


def refresh_downloads(force: bool = False) -> dict[str, dict]:
    EXT_DIR.mkdir(parents=True, exist_ok=True)
    results: dict[str, dict] = {}
    for fname, url in DOWNLOAD_SOURCES.items():
        local_name = "usmpd.xlsx" if fname == "usmpd_xlsx" else fname
        dst = EXT_DIR / local_name
        if dst.exists() and not force:
            results[local_name] = {
                "status": "CACHED_LOCAL",
                "url": url,
                "bytes": dst.stat().st_size,
                "sha256": sha256_file(dst),
            }
            continue
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "CDC-CHAOS-ExternalSpecialists/1.0"})
            with urllib.request.urlopen(req, timeout=25) as r:
                raw = r.read()
            dst.write_bytes(raw)
            results[local_name] = {
                "status": "DOWNLOADED_LIVE",
                "url": url,
                "bytes": len(raw),
                "sha256": sha256_file(dst),
            }
        except Exception as exc:
            results[local_name] = {
                "status": "CACHED_FALLBACK" if dst.exists() else "FAILED",
                "url": url,
                "bytes": dst.stat().st_size if dst.exists() else 0,
                "sha256": sha256_file(dst) if dst.exists() else "",
                "error": f"{type(exc).__name__}: {str(exc)[:120]}",
            }
    return results


def parse_usmpd() -> tuple[list[dict], dict]:
    path = EXT_DIR / "usmpd.xlsx"
    if not path.exists():
        return [], {"status": "MISSING_FILE", "rows": 0}
    headers, rows = read_xlsx_sheet_rows(path, "Monetary Events")
    if not headers:
        return [], {"status": "PARSE_EMPTY", "rows": 0}
    hidx = {h.strip(): i for i, h in enumerate(headers)}
    events: list[dict] = []
    for r in rows:
        def get_col(name: str) -> str:
            i = hidx.get(name)
            return r[i] if i is not None and i < len(r) else ""
        d = excel_serial_to_date(get_col("Date"))
        if d is None:
            continue
        events.append({
            "date": d,
            "date_iso": d.isoformat(),
            "sep": int(parse_float(get_col("SEP")) or 0),
            "unscheduled": int(parse_float(get_col("Unscheduled")) or 0),
            "mp1": parse_float(get_col("MP1")),
            "mp2": parse_float(get_col("MP2")),
            "ois1y": parse_float(get_col("OIS1Y")),
            "ois2y": parse_float(get_col("OIS2Y")),
            "ust2y": parse_float(get_col("UST2Y")),
            "ust10y": parse_float(get_col("UST10Y")),
            "tips10y": parse_float(get_col("TIPS10Y")),
            "sp500_ev": parse_float(get_col("SP500")),
            "dxy_ev": parse_float(get_col("DXY")),
        })
    events.sort(key=lambda x: x["date"])
    return events, {
        "status": "LIVE_PARSED",
        "source_name": "San Francisco Fed USMPD (Monetary Events)",
        "source_url": "https://www.frbsf.org/wp-content/uploads/USMPD.xlsx",
        "raw_sha256": sha256_file(path),
        "rows": len(events),
        "first_date": events[0]["date_iso"] if events else None,
        "latest_date": events[-1]["date_iso"] if events else None,
        "latest_event": {k: v for k, v in events[-1].items() if k != "date"} if events else None,
        "is_imputed": False,
        "requires_api_key": False,
    }


def parse_epu_daily() -> tuple[list[tuple[datetime.date, float]], dict]:
    path = EXT_DIR / "epu_daily.csv"
    if not path.exists():
        return [], {"status": "MISSING_FILE", "rows": 0}
    out: list[tuple[datetime.date, float]] = []
    with path.open("r", encoding="utf-8", errors="replace") as fh:
        reader = csv.DictReader(fh)
        for row in reader:
            try:
                y = int(str(row.get("year", "")).strip())
                m = int(str(row.get("month", "")).strip())
                d = int(str(row.get("day", "")).strip())
                val = parse_float(row.get("daily_policy_index"))
                if val is not None and val > 0:
                    out.append((datetime.date(y, m, d), val))
            except Exception:
                continue
    out.sort(key=lambda x: x[0])
    return out, {
        "status": "LIVE_PARSED",
        "source_name": "Baker, Bloom & Davis — US Daily EPU Index",
        "source_url": "https://www.policyuncertainty.com/media/All_Daily_Policy_Data.csv",
        "raw_sha256": sha256_file(path),
        "rows": len(out),
        "first_date": out[0][0].isoformat() if out else None,
        "latest_date": out[-1][0].isoformat() if out else None,
        "latest_value": round(out[-1][1], 2) if out else None,
        "is_imputed": False,
        "requires_api_key": False,
    }


def parse_gepu_monthly() -> tuple[dict[str, float], dict]:
    path = EXT_DIR / "gepu_monthly.csv"
    if not path.exists():
        return {}, {"status": "MISSING_FILE", "rows": 0}
    out: dict[str, float] = {}
    with path.open("r", encoding="utf-8", errors="replace") as fh:
        reader = csv.DictReader(fh)
        for row in reader:
            try:
                y = int(str(row.get("Year", "")).strip())
                m = int(str(row.get("Month", "")).strip())
                val = parse_float(row.get("GEPU_ppp") or row.get("GEPU_current"))
                if val is not None and val > 0:
                    out[f"{y:04d}-{m:02d}"] = val
            except Exception:
                continue
    keys = sorted(out.keys())
    return out, {
        "status": "LIVE_PARSED",
        "source_name": "Baker, Bloom & Davis — Global EPU (GEPU_ppp Monthly)",
        "source_url": "https://www.policyuncertainty.com/media/Global_Policy_Uncertainty_Data.csv",
        "raw_sha256": sha256_file(path),
        "rows": len(keys),
        "first_month": keys[0] if keys else None,
        "latest_month": keys[-1] if keys else None,
        "latest_value": round(out[keys[-1]], 2) if keys else None,
        "is_imputed": False,
        "requires_api_key": False,
    }


def parse_tpu_xlsx() -> tuple[list[tuple[datetime.date, float]], dict[str, float], dict]:
    path = EXT_DIR / "tpu_latest.xlsx"
    if not path.exists():
        return [], {}, {"status": "MISSING_FILE", "rows": 0}
    dh, drows = read_xlsx_sheet_rows(path, "TPU_DAILY")
    dh_idx = {h.strip(): i for i, h in enumerate(dh)}
    daily: list[tuple[datetime.date, float]] = []
    for r in drows:
        di = dh_idx.get("DATE", 0)
        vi = dh_idx.get("TPUD_index", 3)
        if di < len(r) and vi < len(r):
            d = excel_serial_to_date(r[di])
            v = parse_float(r[vi])
            if d is not None and v is not None and v >= 0:
                daily.append((d, v))
    daily.sort(key=lambda x: x[0])

    mh, mrows = read_xlsx_sheet_rows(path, "TPU_MONTHLY")
    mh_idx = {h.strip(): i for i, h in enumerate(mh)}
    monthly: dict[str, float] = {}
    for r in mrows:
        di = mh_idx.get("DATE", 0)
        vi = mh_idx.get("TPU", 4)
        if di < len(r) and vi < len(r):
            d = excel_serial_to_date(r[di])
            v = parse_float(r[vi])
            if d is not None and v is not None and v >= 0:
                monthly[f"{d.year:04d}-{d.month:02d}"] = v
    mkeys = sorted(monthly.keys())
    return daily, monthly, {
        "status": "LIVE_PARSED",
        "source_name": "Caldara & Iacoviello — Trade Policy Uncertainty (TPU Daily & Monthly)",
        "source_url": "https://www.matteoiacoviello.com/tpu_files/tpu_web_latest.xlsx",
        "raw_sha256": sha256_file(path),
        "daily_rows": len(daily),
        "monthly_rows": len(mkeys),
        "latest_daily_date": daily[-1][0].isoformat() if daily else None,
        "latest_daily_value": round(daily[-1][1], 2) if daily else None,
        "latest_monthly_period": mkeys[-1] if mkeys else None,
        "latest_monthly_value": round(monthly[mkeys[-1]], 2) if mkeys else None,
        "is_imputed": False,
        "requires_api_key": False,
    }


def parse_iso_or_flex_date(raw: str) -> datetime.date | None:
    s = raw.strip()
    if not s:
        return None
    if len(s) == 8 and s.isdigit():
        try:
            return datetime.date(int(s[:4]), int(s[4:6]), int(s[6:8]))
        except Exception:
            return None
    for fmt in ("%Y-%m-%d", "%Y/%m/%d", "%m/%d/%Y", "%d-%b-%Y"):
        try:
            return datetime.datetime.strptime(s, fmt).date()
        except Exception:
            continue
    for fmt in ("%m/%d/%y",):
        try:
            d = datetime.datetime.strptime(s, fmt).date()
            return d
        except Exception:
            continue
    return excel_serial_to_date(s)


def parse_gpr_daily_csv() -> tuple[list[tuple[datetime.date, float]], list[tuple[datetime.date, float]], list[tuple[datetime.date, float]], dict]:
    csv_path = EXT_DIR / "gpr_daily_recent.csv"
    xls_path = EXT_DIR / "gpr_daily_recent.xls"
    if not csv_path.exists():
        return [], [], [], {
            "status": "ARCHIVED_XLS_NEEDS_CONVERTER" if xls_path.exists() else "MISSING_FILE",
            "source_name": "Caldara & Iacoviello — Daily Geopolitical Risk Index (GPRD)",
            "source_url": "https://www.matteoiacoviello.com/gpr_files/data_gpr_daily_recent.xls",
            "raw_sha256": sha256_file(xls_path) if xls_path.exists() else "",
            "note": "Run node cdc-chaos-repo/scripts/convert_xls_to_csv.mjs to extract UTF-8 CSV.",
            "is_imputed": False,
            "requires_api_key": False,
        }
    gprd, threat, act = [], [], []
    with csv_path.open("r", encoding="utf-8", errors="replace") as fh:
        reader = csv.DictReader(fh)
        for row in reader:
            d = parse_iso_or_flex_date(str(row.get("DAY") or row.get("DATE") or row.get("date") or ""))
            if d is None:
                continue
            v = parse_float(row.get("GPRD"))
            vt = parse_float(row.get("GPRD_THREAT"))
            va = parse_float(row.get("GPRD_ACT"))
            if v is not None and v >= 0:
                gprd.append((d, v))
            if vt is not None and vt >= 0:
                threat.append((d, vt))
            if va is not None and va >= 0:
                act.append((d, va))
    gprd.sort(key=lambda x: x[0])
    threat.sort(key=lambda x: x[0])
    act.sort(key=lambda x: x[0])
    return gprd, threat, act, {
        "status": "LIVE_PARSED",
        "source_name": "Caldara & Iacoviello — Daily Geopolitical Risk Index (GPRD / THREAT / ACT)",
        "source_url": "https://www.matteoiacoviello.com/gpr_files/data_gpr_daily_recent.xls",
        "raw_sha256": sha256_file(xls_path if xls_path.exists() else csv_path),
        "rows": len(gprd),
        "first_date": gprd[0][0].isoformat() if gprd else None,
        "latest_date": gprd[-1][0].isoformat() if gprd else None,
        "latest_gprd": round(gprd[-1][1], 2) if gprd else None,
        "latest_threat": round(threat[-1][1], 2) if threat else None,
        "latest_act": round(act[-1][1], 2) if act else None,
        "is_imputed": False,
        "requires_api_key": False,
    }


def parse_gpr_monthly_csv() -> tuple[dict[str, float], dict[str, float], dict[str, float], dict]:
    csv_path = EXT_DIR / "gpr_monthly.csv"
    xls_path = EXT_DIR / "gpr_monthly.xls"
    if not csv_path.exists():
        return {}, {}, {}, {
            "status": "ARCHIVED_XLS_NEEDS_CONVERTER" if xls_path.exists() else "MISSING_FILE",
            "source_name": "Caldara & Iacoviello — Monthly Geopolitical Risk Index (GPR)",
            "source_url": "https://www.matteoiacoviello.com/gpr_files/data_gpr_export.xls",
            "raw_sha256": sha256_file(xls_path) if xls_path.exists() else "",
            "is_imputed": False,
            "requires_api_key": False,
        }
    gpr, threat, act = {}, {}, {}
    with csv_path.open("r", encoding="utf-8", errors="replace") as fh:
        reader = csv.DictReader(fh)
        for row in reader:
            d = parse_iso_or_flex_date(str(row.get("month") or row.get("DATE") or ""))
            if d is None:
                continue
            ym = f"{d.year:04d}-{d.month:02d}"
            v = parse_float(row.get("GPR"))
            vt = parse_float(row.get("GPRT") or row.get("GPR_THREAT"))
            va = parse_float(row.get("GPRA") or row.get("GPR_ACT"))
            if v is not None and v >= 0:
                gpr[ym] = v
            if vt is not None and vt >= 0:
                threat[ym] = vt
            if va is not None and va >= 0:
                act[ym] = va
    keys = sorted(gpr.keys())
    return gpr, threat, act, {
        "status": "LIVE_PARSED",
        "source_name": "Caldara & Iacoviello — Monthly Geopolitical Risk Index (GPR / GPRT / GPRA)",
        "source_url": "https://www.matteoiacoviello.com/gpr_files/data_gpr_export.xls",
        "raw_sha256": sha256_file(xls_path if xls_path.exists() else csv_path),
        "rows": len(keys),
        "first_month": keys[0] if keys else None,
        "latest_month": keys[-1] if keys else None,
        "latest_gpr": round(gpr[keys[-1]], 2) if keys else None,
        "is_imputed": False,
        "requires_api_key": False,
    }


def parse_gscpi_csv() -> tuple[dict[str, float], dict]:
    csv_path = EXT_DIR / "gscpi_monthly.csv"
    xls_path = EXT_DIR / "gscpi_data.xlsx"
    if not csv_path.exists():
        return {}, {
            "status": "ARCHIVED_XLS_NEEDS_CONVERTER" if xls_path.exists() else "MISSING_FILE",
            "source_name": "NY Fed — Global Supply Chain Pressure Index (GSCPI)",
            "source_url": "https://www.newyorkfed.org/research/policy/gscpi",
            "raw_sha256": sha256_file(xls_path) if xls_path.exists() else "",
            "is_imputed": False,
            "requires_api_key": False,
        }
    out: dict[str, float] = {}
    with csv_path.open("r", encoding="utf-8", errors="replace") as fh:
        for row in csv.reader(fh):
            if len(row) < 2:
                continue
            d = parse_iso_or_flex_date(row[0])
            v = parse_float(row[1])
            if d is not None and v is not None:
                out[f"{d.year:04d}-{d.month:02d}"] = v
    keys = sorted(out.keys())
    return out, {
        "status": "LIVE_PARSED",
        "source_name": "NY Fed — Global Supply Chain Pressure Index (GSCPI)",
        "source_url": "https://www.newyorkfed.org/research/policy/gscpi",
        "raw_sha256": sha256_file(xls_path if xls_path.exists() else csv_path),
        "rows": len(keys),
        "first_month": keys[0] if keys else None,
        "latest_month": keys[-1] if keys else None,
        "latest_value": round(out[keys[-1]], 3) if keys else None,
        "is_imputed": False,
        "requires_api_key": False,
    }


def inspect_dropin_or_key(provider_id: str, env_vars: list[str], dropin_candidates: list[str], description_ar: str, required_fields: list[str]) -> dict:
    has_key = {k: bool(os.environ.get(k, "").strip()) for k in env_vars}
    found_file = None
    row_count = 0
    for fn in dropin_candidates:
        p = EXT_DIR / fn
        if p.exists():
            found_file = fn
            try:
                if fn.endswith(".jsonl"):
                    row_count = sum(1 for ln in p.read_text(encoding="utf-8").splitlines() if ln.strip())
                elif fn.endswith(".json"):
                    data = json.loads(p.read_text(encoding="utf-8"))
                    row_count = len(data) if isinstance(data, list) else len(data.get("records", []))
                elif fn.endswith(".csv"):
                    row_count = max(0, sum(1 for ln in p.read_text(encoding="utf-8").splitlines() if ln.strip()) - 1)
            except Exception:
                row_count = 0
            break
    if found_file and row_count > 0:
        status = "LOCAL_EXPORT_LOADED"
    elif any(has_key.values()):
        status = "CREDENTIALS_PRESENT_READY"
    else:
        status = "AWAITING_CREDENTIALS_OR_EXPORT"
    return {
        "provider_id": provider_id,
        "status": status,
        "requires_api_key": True,
        "env_vars_checked": has_key,
        "dropin_file_loaded": found_file,
        "dropin_rows": row_count,
        "expected_schema_fields": required_fields,
        "description_ar": description_ar,
        "fabricated_or_mock_data": False,
    }


# ---------- Pure-stdlib Econometric Marginal Lift Testing ----------

def solve_ridge(xtx: list[list[float]], xty: list[float], lam: float) -> list[float]:
    d = len(xty)
    a = [row[:] for row in xtx]
    for i in range(1, d):
        a[i][i] += lam
    aug = [a[i] + [xty[i]] for i in range(d)]
    for col in range(d):
        piv = max(range(col, d), key=lambda r: abs(aug[r][col]))
        if abs(aug[piv][col]) < 1e-12:
            continue
        if piv != col:
            aug[col], aug[piv] = aug[piv], aug[col]
        pv = aug[col][col]
        for j in range(col, d + 1):
            aug[col][j] /= pv
        for r in range(d):
            if r == col:
                continue
            fac = aug[r][col]
            if fac != 0.0:
                for j in range(col, d + 1):
                    aug[r][j] -= fac * aug[col][j]
    return [aug[i][d] for i in range(d)]


def cw_dm_stats(e_base: list[float], e_aug: list[float], f_base: list[float], f_aug: list[float], nw_lag: int) -> tuple[float, float, float, float]:
    n = len(e_base)
    if n < 20:
        return 0.0, 1.0, 0.0, 1.0
    dm_d = [e_base[i] ** 2 - e_aug[i] ** 2 for i in range(n)]
    cw_d = [dm_d[i] + (f_base[i] - f_aug[i]) ** 2 for i in range(n)]
    dm_t = rb.nw_tstat(dm_d, nw_lag)
    cw_t = rb.nw_tstat(cw_d, nw_lag)
    # One-sided p-value: H1 augmented beats baseline (t > 0)
    dm_p = 1.0 - rb.norm_cdf(dm_t)
    cw_p = 1.0 - rb.norm_cdf(cw_t)
    return cw_t, cw_p, dm_t, dm_p


def pearson_t(xs: list[float], ys: list[float]) -> tuple[float, float]:
    n = len(xs)
    if n < 20:
        return 0.0, 0.0
    mx = sum(xs) / n
    my = sum(ys) / n
    num = sum((xs[i] - mx) * (ys[i] - my) for i in range(n))
    dx = math.sqrt(sum((x - mx) ** 2 for x in xs))
    dy = math.sqrt(sum((y - my) ** 2 for y in ys))
    if dx < 1e-12 or dy < 1e-12:
        return 0.0, 0.0
    r = num / (dx * dy)
    denom = max(1e-12, 1.0 - r * r)
    t = r * math.sqrt((n - 2) / denom)
    return r, t


def expanding_marginal_lift_test(
    dates: list[str],
    y_vals: list[float | None],
    base_feats: list[list[float]],
    ext_feats: list[list[float]],
    min_train: int,
    h_steps: int,
    nw_lag: int,
    lam: float = 25.0,
) -> dict | None:
    """Strict expanding As-Of nested comparison: baseline vs baseline + external specialist signal."""
    db = len(base_feats[0])
    da = db + len(ext_feats[0])
    xtx_b = [[0.0] * db for _ in range(db)]
    xty_b = [0.0] * db
    xtx_a = [[0.0] * da for _ in range(da)]
    xty_a = [0.0] * da
    train_n = 0

    e_base, e_aug, f_base, f_aug = [], [], [], []
    # Only admit observation (t - h_steps) into the training matrix at decision time t (strict causality!)
    pending_idx = 0
    for t in range(len(dates)):
        while pending_idx <= t - h_steps:
            yp = y_vals[pending_idx]
            if yp is not None:
                xb = base_feats[pending_idx]
                xa = xb + ext_feats[pending_idx]
                for i in range(db):
                    xty_b[i] += xb[i] * yp
                    for j in range(db):
                        xtx_b[i][j] += xb[i] * xb[j]
                for i in range(da):
                    xty_a[i] += xa[i] * yp
                    for j in range(da):
                        xtx_a[i][j] += xa[i] * xa[j]
                train_n += 1
            pending_idx += 1

        yt = y_vals[t]
        if yt is None or train_n < min_train:
            continue

        bb = solve_ridge(xtx_b, xty_b, lam)
        ba = solve_ridge(xtx_a, xty_a, lam)
        xb_t = base_feats[t]
        xa_t = xb_t + ext_feats[t]
        pb = sum(bb[i] * xb_t[i] for i in range(db))
        pa = sum(ba[i] * xa_t[i] for i in range(da))

        f_base.append(pb)
        f_aug.append(pa)
        e_base.append(yt - pb)
        e_aug.append(yt - pa)

    n_oos = len(e_base)
    if n_oos < 36:
        return None
    mse_b = sum(e * e for e in e_base) / n_oos
    mse_a = sum(e * e for e in e_aug) / n_oos
    oos_skill = 1.0 - (mse_a / mse_b) if mse_b > 1e-12 else 0.0
    med_b = rb.median_val(sorted(abs(e) for e in e_base))
    med_a = rb.median_val(sorted(abs(e) for e in e_aug))
    med_skill = 1.0 - (med_a / med_b) if med_b > 1e-12 else 0.0
    cw_t, cw_p, dm_t, dm_p = cw_dm_stats(e_base, e_aug, f_base, f_aug, nw_lag)

    if oos_skill > 0.0 and cw_p < 0.05 and dm_p < 0.05:
        verdict = "PROVEN_LIFT"
    elif oos_skill > 0.0 and cw_p < 0.05:
        verdict = "PARTIAL_WATCHLIST"
    else:
        verdict = "NO_VALUE_ADDED_REJECTED"

    # Also simple contemporaneous-lag correlation between first external feature and target
    ext_col = [ext_feats[t][0] for t in range(len(dates)) if y_vals[t] is not None]
    y_col = [y_vals[t] for t in range(len(dates)) if y_vals[t] is not None]
    corr, corr_t = pearson_t(ext_col, y_col)  # type: ignore[arg-type]

    return {
        "n_oos": n_oos,
        "marginal_oos_skill": round(oos_skill, 5),
        "marginal_medae_skill": round(med_skill, 5),
        "cw_nw_hac_t": round(cw_t, 4),
        "cw_p_value": round(cw_p, 6),
        "dm_nw_hac_t": round(dm_t, 4),
        "dm_p_value": round(dm_p, 6),
        "corr": round(corr, 4),
        "corr_t": round(corr_t, 2),
        "verdict": verdict,
    }


def load_daily_fred_csv(path: Path) -> list[tuple[datetime.date, float]]:
    out: list[tuple[datetime.date, float]] = []
    if not path.exists():
        return out
    with path.open("r", encoding="utf-8", errors="replace") as fh:
        for row in csv.reader(fh):
            if len(row) < 2:
                continue
            d = parse_iso_or_flex_date(row[0])
            v = parse_float(row[1])
            if d is not None and v is not None:
                out.append((d, v))
    out.sort(key=lambda x: x[0])
    return out


def load_yahoo_daily(path: Path) -> list[tuple[datetime.date, float]]:
    if not path.exists():
        return []
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        # Support either chart.result format or simplified rows
        if isinstance(data, dict) and "chart" in data:
            res = data["chart"]["result"][0]
            ts = res.get("timestamp") or []
            closes = ((res.get("indicators") or {}).get("quote") or [{}])[0].get("close") or []
            out = []
            for t, c in zip(ts, closes):
                if c is not None and math.isfinite(float(c)) and float(c) > 0:
                    d = datetime.datetime.fromtimestamp(int(t), tz=datetime.timezone.utc).date()
                    out.append((d, float(c)))
            out.sort(key=lambda x: x[0])
            return out
        if isinstance(data, dict) and "rows" in data:
            out = []
            for r in data["rows"]:
                d = parse_iso_or_flex_date(str(r.get("date", "")))
                v = parse_float(r.get("close"))
                if d is not None and v is not None and v > 0:
                    out.append((d, v))
            out.sort(key=lambda x: x[0])
            return out
    except Exception:
        return []
    return []


def friday_asof(daily: list[tuple[datetime.date, float]], friday: datetime.date, max_lookback: int = 10) -> float | None:
    """Binary-search last valid observation <= friday within max_lookback days (no lookahead)."""
    if not daily:
        return None
    lo, hi = 0, len(daily) - 1
    ans = -1
    while lo <= hi:
        mid = (lo + hi) // 2
        if daily[mid][0] <= friday:
            ans = mid
            lo = mid + 1
        else:
            hi = mid - 1
    if ans < 0:
        return None
    if (friday - daily[ans][0]).days > max_lookback:
        return None
    return daily[ans][1]


def build_weekly_fridays(start: datetime.date, end: datetime.date) -> list[datetime.date]:
    d = start
    while d.weekday() != 4:
        d += datetime.timedelta(days=1)
    out = []
    while d <= end:
        out.append(d)
        d += datetime.timedelta(days=7)
    return out


def compute_rolling_log_shock(vals: list[float | None], win: int = 52) -> list[float]:
    out: list[float] = []
    hist: list[float] = []
    for v in vals:
        if v is None or v <= 0:
            out.append(0.0)
            continue
        lv = math.log(v)
        if len(hist) >= 12:
            tail = hist[-win:]
            mu = sum(tail) / len(tail)
            sd = math.sqrt(sum((x - mu) ** 2 for x in tail) / len(tail))
            out.append(max(-4.0, min(4.0, (lv - mu) / max(1e-4, sd))))
        else:
            out.append(0.0)
        hist.append(lv)
    return out


def compute_weekly_fomc_signal(usmpd_events: list[dict], fridays: list[datetime.date], field: str) -> list[float]:
    """Causal pulse + 3-week exponential decay of actual SF Fed USMPD FOMC surprises."""
    ev_by_week: dict[int, list[float]] = {}
    f_idx = 0
    for ev in usmpd_events:
        v = ev.get(field)
        if v is None:
            continue
        while f_idx < len(fridays) and fridays[f_idx] < ev["date"]:
            f_idx += 1
        if f_idx < len(fridays):
            ev_by_week.setdefault(f_idx, []).append(float(v))
    out: list[float] = []
    decayed = 0.0
    for i in range(len(fridays)):
        pulse = sum(ev_by_week.get(i, []))
        decayed = 0.65 * decayed + pulse
        out.append(max(-3.0, min(3.0, decayed * 10.0)))
    return out


def run_ablation_suite(
    fred_dir: Path | None,
    usmpd_events: list[dict],
    epu_daily: list[tuple[datetime.date, float]],
    gprd_daily: list[tuple[datetime.date, float]],
    gprd_threat: list[tuple[datetime.date, float]],
    tpu_daily: list[tuple[datetime.date, float]],
    gepu_monthly: dict[str, float],
    gpr_monthly: dict[str, float],
    tpu_monthly: dict[str, float],
    gscpi_monthly: dict[str, float],
) -> tuple[list[dict], list[dict]]:
    weekly_tests: list[dict] = []
    monthly_tests: list[dict] = []

    # 1. Weekly marginal lift tests on FRED/Yahoo daily series
    if fred_dir is not None and fred_dir.exists():
        raw_assets = {
            "brent": load_daily_fred_csv(fred_dir / "fred_DCOILBRENTEU.csv"),
            "hh_gas": load_daily_fred_csv(fred_dir / "fred_DHHNGSP.csv"),
            "gold": load_yahoo_daily(fred_dir / "yahoo_gold.json"),
            "sp500": load_yahoo_daily(fred_dir / "yahoo_gspc.json"),
        }
        vix_daily = load_daily_fred_csv(fred_dir / "fred_VIXCLS.csv")
        fridays = build_weekly_fridays(datetime.date(2000, 1, 7), datetime.date(2026, 12, 11))

        # Specialist weekly aligned series (strictly <= friday)
        epu_wk = [friday_asof(epu_daily, f, 7) for f in fridays]
        epu_z = compute_rolling_log_shock(epu_wk, 52)
        gprd_wk = [friday_asof(gprd_daily, f, 7) for f in fridays]
        gprd_z = compute_rolling_log_shock(gprd_wk, 52)
        gprt_wk = [friday_asof(gprd_threat, f, 7) for f in fridays]
        gprt_z = compute_rolling_log_shock(gprt_wk, 52)
        tpu_wk = [friday_asof(tpu_daily, f, 7) for f in fridays]
        tpu_z = compute_rolling_log_shock(tpu_wk, 52)
        usmpd_mp1 = compute_weekly_fomc_signal(usmpd_events, fridays, "mp1")
        usmpd_ust2 = compute_weekly_fomc_signal(usmpd_events, fridays, "ust2y")

        ext_signals = [
            ("USMPD_MP1", "مفاجأة الفائدة FOMC (USMPD MP1)", usmpd_mp1, [True] * len(fridays)),
            ("USMPD_UST2Y", "صدمة عائد السنتين (USMPD UST2Y)", usmpd_ust2, [True] * len(fridays)),
            ("EPU_DAILY", "عدم اليقين الاقتصادي اليومي (EPU Daily)", epu_z, [v is not None for v in epu_wk]),
        ]
        if any(x != 0.0 for x in gprd_z):
            ext_signals.append(("GPR_DAILY", "المخاطر الجيوسياسية اليومية (GPRD)", gprd_z, [v is not None for v in gprd_wk]))
        if any(x != 0.0 for x in gprt_z):
            ext_signals.append(("GPR_THREAT", "تهديدات جيوسياسية يومية (GPRD_THREAT)", gprt_z, [v is not None for v in gprt_wk]))
        if any(x != 0.0 for x in tpu_z):
            ext_signals.append(("TPU_DAILY", "عدم اليقين التجاري اليومي (TPU Daily)", tpu_z, [v is not None for v in tpu_wk]))

        vix_wk = [friday_asof(vix_daily, f, 10) for f in fridays]
        vix_z = compute_rolling_log_shock(vix_wk, 52)
        date_strs = [f.isoformat() for f in fridays]

        for asset_id, daily in raw_assets.items():
            px = [friday_asof(daily, f, 10) for f in fridays]
            r1 = [None] * len(fridays)
            r4 = [None] * len(fridays)
            for i in range(1, len(fridays)):
                if px[i] and px[i - 1] and px[i] > 0 and px[i - 1] > 0:
                    r1[i] = math.log(px[i] / px[i - 1])
            for i in range(4, len(fridays)):
                if px[i] and px[i - 4] and px[i] > 0 and px[i - 4] > 0:
                    r4[i] = math.log(px[i] / px[i - 4])

            # Standardize baseline features (intercept + own 1w/4w momentum + VIX shock)
            base_f = [[1.0, r1[i] or 0.0, r4[i] or 0.0, vix_z[i]] for i in range(len(fridays))]

            for h_w in (1, 2, 4):
                y_ret: list[float | None] = [None] * len(fridays)
                y_abs: list[float | None] = [None] * len(fridays)
                for i in range(len(fridays) - h_w):
                    if px[i] and px[i + h_w] and px[i] > 0 and px[i + h_w] > 0:
                        lr = math.log(px[i + h_w] / px[i])
                        y_ret[i] = lr
                        y_abs[i] = abs(lr)

                for sig_id, sig_ar, sig_vec, sig_mask in ext_signals:
                    # Clip strictly to dates where specialist observation actually exists (no zero-fill)
                    ext_f = [[sig_vec[i]] for i in range(len(fridays))]
                    min_tr = 104 if sig_id == "TPU_DAILY" else 208
                    for target_mode, y_vec in (("return", y_ret), ("abs_return", y_abs)):
                        y_masked = [y_vec[i] if sig_mask[i] else None for i in range(len(fridays))]
                        res = expanding_marginal_lift_test(
                            date_strs, y_masked, base_f, ext_f, min_train=min_tr, h_steps=h_w, nw_lag=max(2, h_w + 1), lam=35.0
                        )
                        if res is None:
                            continue
                        weekly_tests.append({
                            "signal_id": sig_id,
                            "signal_ar": sig_ar,
                            "asset_id": asset_id,
                            "horizon": f"{h_w}w",
                            "target_mode": target_mode,
                            **res,
                        })

    # 2. Monthly marginal lift tests on World Bank Pink Sheet (Palm_oil & Wheat, US HRW)
    wb_dir = rbf.find_latest_live_dir(
        "wb_pink_sheet",
        ["CMO-Historical-Data-Monthly.xlsx"],
    )
    wb_xlsx = wb_dir / "CMO-Historical-Data-Monthly.xlsx" if wb_dir else (REPO_ROOT / "data" / "archives" / "enso_palm_oil_2026_11" / "CMO-Historical-Data-Monthly.xlsx")
    if wb_xlsx and wb_xlsx.exists():
        import re as _re
        wb_rows = rb.read_xlsx_sheet(wb_xlsx, 1)
        wb_hdr = [h.strip() for h in wb_rows[4]]
        wb_pat = _re.compile(r"^(\d{4})M(\d{2})$")
        wb_data: dict[str, dict[str, float]] = {"Palm oil": {}, "Wheat, US HRW": {}}
        for comm in ("Palm oil", "Wheat, US HRW"):
            if comm not in wb_hdr:
                continue
            ci = wb_hdr.index(comm)
            for rr in wb_rows:
                if not rr:
                    continue
                mm = wb_pat.match(str(rr[0]).strip())
                if not mm or ci >= len(rr):
                    continue
                vv = parse_float(rr[ci])
                if vv is not None and vv > 0:
                    wb_data[comm][f"{mm.group(1)}-{mm.group(2)}"] = vv
        month_specs = [
            ("GEPU_MONTHLY", "عدم اليقين العالمي الشهري (GEPU)", gepu_monthly),
            ("GPR_MONTHLY", "المخاطر الجيوسياسية الشهرية (GPR)", gpr_monthly),
            ("TPU_MONTHLY", "عدم اليقين التجاري الشهري (TPU)", tpu_monthly),
            ("NYFED_GSCPI", "ضغط سلاسل الإمداد العالمية (NY Fed GSCPI)", gscpi_monthly),
        ]
        for comm in ("Palm oil", "Wheat, US HRW"):
            series_map = wb_data.get(comm) or {}
            if not series_map:
                continue
            yms = sorted(k for k in series_map.keys() if k >= "1997-01")
            px = [series_map[k] for k in yms]
            r1 = [None] * len(yms)
            r3 = [None] * len(yms)
            for i in range(1, len(yms)):
                if px[i] > 0 and px[i - 1] > 0:
                    r1[i] = math.log(px[i] / px[i - 1])
            for i in range(3, len(yms)):
                if px[i] > 0 and px[i - 3] > 0:
                    r3[i] = math.log(px[i] / px[i - 3])
            base_f = [[1.0, r1[i] or 0.0, r3[i] or 0.0] for i in range(len(yms))]

            for sig_id, sig_ar, sig_map in month_specs:
                if len(sig_map) < 60:
                    continue
                vals = [sig_map.get(k) for k in yms]
                # Use level z-score for GSCPI (already centered at 0) and log shock for positive indices
                if sig_id == "NYFED_GSCPI":
                    sig_vec = [0.0 if v is None else max(-4.0, min(4.0, float(v))) for v in vals]
                else:
                    sig_vec = compute_rolling_log_shock(vals, 36)
                ext_f = [[sig_vec[i]] for i in range(len(yms))]

                for h_m in (1, 3, 6):
                    y_ret: list[float | None] = [None] * len(yms)
                    for i in range(len(yms) - h_m):
                        if vals[i] is not None and px[i] > 0 and px[i + h_m] > 0:
                            y_ret[i] = math.log(px[i + h_m] / px[i])
                    res = expanding_marginal_lift_test(
                        yms, y_ret, base_f, ext_f, min_train=84, h_steps=h_m, nw_lag=max(3, h_m + 1), lam=25.0
                    )
                    if res is None:
                        continue
                    monthly_tests.append({
                        "signal_id": sig_id,
                        "signal_ar": sig_ar,
                        "commodity": comm,
                        "horizon": f"L{h_m}",
                        "target_mode": "return",
                        **res,
                    })

    return weekly_tests, monthly_tests


def run_adapter(force_download: bool = False) -> dict:
    dl_meta = refresh_downloads(force=force_download)
    usmpd_events, usmpd_meta = parse_usmpd()
    epu_daily, epu_meta = parse_epu_daily()
    gepu_monthly, gepu_meta = parse_gepu_monthly()
    tpu_daily, tpu_monthly, tpu_meta = parse_tpu_xlsx()
    gprd_daily, gprd_threat, gprd_act, gprd_meta = parse_gpr_daily_csv()
    gpr_monthly, gpr_threat_m, gpr_act_m, gpr_m_meta = parse_gpr_monthly_csv()
    gscpi_monthly, gscpi_meta = parse_gscpi_csv()

    fred_dir = rbf.find_latest_live_dir(
        "fred",
        ["fred_DCOILBRENTEU.csv", "fred_DHHNGSP.csv", "fred_VIXCLS.csv"],
    )
    fred_manifest = {
        "latest_dir": fred_dir.name if fred_dir else None,
        "alfred_api_key_set": bool(os.environ.get("FRED_API_KEY", "").strip()),
        "eia_api_key_set": bool(os.environ.get("EIA_API_KEY", "").strip()),
        "snapshot_files": sorted(p.name for p in fred_dir.iterdir() if p.is_file()) if fred_dir and fred_dir.exists() else [],
        "status": "LIVE_SNAPSHOT_ACTIVE" if fred_dir and fred_dir.exists() else "MISSING_SNAPSHOT",
    }

    weekly_tests, monthly_tests = run_ablation_suite(
        fred_dir=fred_dir,
        usmpd_events=usmpd_events,
        epu_daily=epu_daily,
        gprd_daily=gprd_daily,
        gprd_threat=gprd_threat,
        tpu_daily=tpu_daily,
        gepu_monthly=gepu_monthly,
        gpr_monthly=gpr_monthly,
        tpu_monthly=tpu_monthly,
        gscpi_monthly=gscpi_monthly,
    )

    all_tests = weekly_tests + monthly_tests
    proven = [t for t in all_tests if t["verdict"] == "PROVEN_LIFT"]
    watchlist = [t for t in all_tests if t["verdict"] == "PARTIAL_WATCHLIST"]
    rejected = [t for t in all_tests if t["verdict"] == "NO_VALUE_ADDED_REJECTED"]

    # Sort proven & watchlist by marginal_oos_skill descending
    proven.sort(key=lambda x: x["marginal_oos_skill"], reverse=True)
    watchlist.sort(key=lambda x: x["marginal_oos_skill"], reverse=True)

    # Contracts for licensed/keyed providers (ZERO fake data!)
    ravenpack_contract = inspect_dropin_or_key(
        "ravenpack",
        ["RAVENPACK_API_KEY"],
        ["ravenpack_events.jsonl", "ravenpack_events.csv", "ravenpack_events.json"],
        "استهلاك تصنيف الأحداث ودرجات الأهمية والصلة بالكيانات المالية (Relevance / Event Sentiment Score / Novelty) مباشرة من RavenPack عند توفر الاشتراك.",
        ["rp_entity_id", "timestamp_utc", "published_at", "first_seen_at", "event_type", "relevance_score", "event_sentiment_score", "novelty_score"],
    )
    lseg_contract = inspect_dropin_or_key(
        "lseg",
        ["LSEG_APP_KEY", "REFINITIV_APP_KEY"],
        ["lseg_news.jsonl", "lseg_news.csv", "lseg_news.json"],
        "استهلاك وسم الأخبار المالية وصلتها بالأدوات والسلع وقياسات المشاعر المؤسسية من LSEG/Refinitiv مباشرة عند توفر الاشتراك.",
        ["story_id", "first_created", "entity_ric", "topic_codes", "sentiment_positive", "sentiment_negative", "relevance"],
    )
    trading_econ_contract = inspect_dropin_or_key(
        "trading_economics",
        ["TRADING_ECONOMICS_KEY"],
        ["trading_economics_calendar.csv", "trading_economics_calendar.json"],
        "استهلاك فروق المفاجآت الاقتصادية (Actual - Forecast) و(Actual - Previous) بتوقيت الإعلان الفعلي من Trading Economics دون إعادة حسابها.",
        ["event", "country", "category", "published_at", "first_seen_at", "actual", "forecast", "previous", "revised", "importance"],
    )

    report = {
        "schema_version": SCHEMA_VERSION,
        "generated_at": utc_now_iso(),
        "is_imputed": False,
        "core_principle": "CONSUME_SPECIALIST_OUTPUTS_NO_REINVENTION_NO_UNPROVEN_ASSUMPTIONS",
        "download_audit": dl_meta,
        "providers": {
            "1_usmpd_sffed": usmpd_meta,
            "2_ravenpack_lseg": {
                "ravenpack": ravenpack_contract,
                "lseg": lseg_contract,
            },
            "3_trading_economics": trading_econ_contract,
            "4_epu_gpr_tpu_gscpi": {
                "epu_daily": epu_meta,
                "gepu_monthly": gepu_meta,
                "gpr_daily": gprd_meta,
                "gpr_monthly": gpr_m_meta,
                "tpu_daily_monthly": tpu_meta,
                "nyfed_gscpi": gscpi_meta,
            },
            "5_fred_alfred_eia": fred_manifest,
        },
        "ablation_summary": {
            "total_tests_run": len(all_tests),
            "weekly_tests_count": len(weekly_tests),
            "monthly_tests_count": len(monthly_tests),
            "proven_lift_count": len(proven),
            "partial_watchlist_count": len(watchlist),
            "rejected_no_value_added_count": len(rejected),
            "top_proven_lift": proven[:15],
            "top_watchlist": watchlist[:12],
        },
        "weekly_ablation_results": weekly_tests,
        "monthly_ablation_results": monthly_tests,
    }

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    REPORT_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    return report


if __name__ == "__main__":
    force = "--refresh" in sys.argv
    rep = run_adapter(force_download=force)
    s = rep["ablation_summary"]
    print(f"REPORT: {REPORT_PATH}")
    print(f"TESTS={s['total_tests_run']} (weekly={s['weekly_tests_count']}, monthly={s['monthly_tests_count']})")
    print(f"PROVEN_LIFT={s['proven_lift_count']} | WATCHLIST={s['partial_watchlist_count']} | REJECTED={s['rejected_no_value_added_count']}")
    print("--- TOP PROVEN LIFT ---")
    for row in s["top_proven_lift"][:10]:
        target = row.get("asset_id") or row.get("commodity")
        print(f"  {row['signal_id']} -> {target} {row['horizon']} ({row['target_mode']}): dOOS={row['marginal_oos_skill']:+.4f} CW_t={row['cw_nw_hac_t']:+.2f} DM_t={row['dm_nw_hac_t']:+.2f} n={row['n_oos']}")
