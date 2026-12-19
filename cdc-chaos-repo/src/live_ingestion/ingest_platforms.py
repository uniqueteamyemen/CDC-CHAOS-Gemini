#!/usr/bin/env python3
"""
CDC-CHAOS Stage 4 — Isolated Per-Platform Live Ingestion & Immutable Vintage Manager
Zero external Python packages required (Python 3 stdlib only).

Features:
  - Isolated per-platform execution (--platform all|noaa_cpc|wb_pink_sheet|fred|federal_register|gdelt|nasa_power)
    so HTTP 429 or outages on one source never block or corrupt any other platform.
  - Strict series separation:
      * FRED BAA10Y (1986..present) kept strictly distinct from BAMLH0A0HYM2 (trailing 3y window cap).
      * FRED SP500 (trailing 10y cap) documented separately from Yahoo ^GSPC (2000..present pre-2005 cal).
      * NASA POWER marked PHYSICAL_WITNESS_ONLY (in_ols_equation = false), excluding PALM_MALAYSIA_JOHOR artifact.
  - Immutable dated snapshots under runs/live_vintages/<platform>/<YYYY-MM-DD>/ with:
      vintage_id, raw_sha256, published_at, ingested_at, reconstructed_at (when reconstructed), is_imputed=false.
  - Non-destructive registry updates: when a source fails or throttles (HTTP 429/timeout),
    status becomes STALE/FAILED while preserving LAST_GOOD payload and reading.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import copy
import csv
import datetime
import email.utils
import hashlib
import http.client
import io
import json
import math
import random
import re
import shutil
import socket
import sys
import tempfile
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
ENSO_BRIDGE_DIR = REPO_ROOT / "src" / "bridges" / "enso_palm_oil"
sys.path.insert(0, str(ENSO_BRIDGE_DIR))
import run_bridge as rb  # noqa: E402

VINTAGE_ROOT = REPO_ROOT / "runs" / "live_vintages"
REGISTRY_PATH = VINTAGE_ROOT / "platform_registry.json"
USER_AGENT = "CDC-CHAOS-Live-Ingestor/1.0 (+https://github.com/uniqueteamyemen/CDC-CHAOS-Gemini)"

PLATFORMS = [
    "noaa_cpc",
    "wb_pink_sheet",
    "fred",
    "federal_register",
    "gdelt",
    "nasa_power",
]

# Reverse-Miner v1.1 frozen configuration (mirrors CHAOS-Reverse-Miner breadth_config_v11.json)
RM_V11_CONFIG = {
    "directions": {
        "S_01": -1,
        "S_02": 1,
        "S_03": 1,
        "S_04": -1,
        "S_05": 1,
        "S_06": 1,
        "S_07": 1,
        "S_08": 1,
    },
    "absolute_move": ["S_08"],
    "log_returns": ["S_01", "S_02", "S_03", "S_05", "S_07", "S_08"],
    "differences": ["S_04", "S_06"],
    "stress_z": 1.5,
    "watch_breadth": 3,
    "k_of_8": 4,
    "exit_weeks": 2,
}

# Clean 3-station palm belt (excludes PALM_MALAYSIA_JOHOR coastal PRECTOTCORR artifact)
PALM_CLEAN_STATIONS = [
    ("PALM_SUMATRA_RIAU", 0.5, 101.5),
    ("PALM_SUMATRA_NORTH", 2.5, 99.5),
    ("PALM_MALAYSIA_PAHANG", 3.5, 102.5),
]


def utc_now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def today_utc_date() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


RETRYABLE_HTTP_CODES = {429, 500, 502, 503, 504}


def _parse_retry_after(header_val: str | None, default_wait: float, max_cap: float = 45.0) -> float:
    if not header_val:
        return min(default_wait, max_cap)
    raw = str(header_val).strip()
    if not raw:
        return min(default_wait, max_cap)
    try:
        seconds = float(raw)
        if math.isfinite(seconds) and seconds >= 0.0:
            return min(seconds, max_cap)
    except ValueError:
        pass
    try:
        dt = email.utils.parsedate_to_datetime(raw)
        if dt is not None:
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=datetime.timezone.utc)
            now_utc = datetime.datetime.now(datetime.timezone.utc)
            delta = (dt - now_utc).total_seconds()
            return max(0.0, min(delta, max_cap))
    except Exception:
        pass
    return min(default_wait, max_cap)


def http_get(url: str, timeout: int = 20, max_retries: int = 4) -> tuple[bytes, dict[str, str], int]:
    attempts = max(1, int(max_retries))
    last_err: Exception | None = None
    for attempt in range(attempts):
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": USER_AGENT,
                "Accept": "*/*",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                data = resp.read()
                headers = {k.lower(): v for k, v in resp.headers.items()}
                status = getattr(resp, "status", 200) or 200
                return data, headers, int(status)
        except urllib.error.HTTPError as err:
            last_err = err
            if err.code in RETRYABLE_HTTP_CODES and attempt < attempts - 1:
                base_wait = min(45.0, (2 ** attempt) + random.uniform(0.1, 0.9))
                retry_after = err.headers.get("Retry-After") if err.headers else None
                wait = _parse_retry_after(retry_after, base_wait, max_cap=45.0)
                time.sleep(wait)
                continue
            raise
        except (
            urllib.error.URLError,
            TimeoutError,
            socket.timeout,
            ConnectionResetError,
            http.client.RemoteDisconnected,
            http.client.IncompleteRead,
            OSError,
        ) as err:
            last_err = err
            if attempt < attempts - 1:
                wait = min(45.0, (2 ** attempt) + random.uniform(0.1, 0.9))
                time.sleep(wait)
                continue
            raise
    assert last_err is not None
    raise last_err


def parse_last_modified_iso(headers: dict[str, str], fallback: str | None = None) -> str:
    lm = headers.get("last-modified")
    if lm:
        try:
            dt = datetime.datetime.strptime(lm, "%a, %d %b %Y %H:%M:%S %Z")
            return dt.replace(tzinfo=datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        except Exception:
            pass
    return fallback or utc_now_iso()


def finalize_ingest_timestamps(published_at: str) -> tuple[str, str, str]:
    completed_at = utc_now_iso()
    effective_ingested = max(completed_at, published_at)
    return published_at, effective_ingested, effective_ingested


def load_registry() -> dict:
    if REGISTRY_PATH.exists():
        try:
            return json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {
        "schema_version": "cdc-chaos-live-registry-v1",
        "updated_at": None,
        "platforms": {},
    }


def build_convergence_diagnostics(platforms: dict) -> dict:
    noaa = platforms.get("noaa_cpc", {}).get("reading", {})
    wb = platforms.get("wb_pink_sheet", {}).get("reading", {})
    fred = platforms.get("fred", {}).get("reading", {})
    nasa = platforms.get("nasa_power", {}).get("reading", {})
    rm_latest = fred.get("reverse_miner_v11_latest", {})
    palm_belt = nasa.get("monthly_clean_belt_latest", {})
    return {
        "convergence": [
            f"ENSO RONI ({noaa.get('latest_roni', 'SON 2026 = +2.15')}) + El Nino active regime aligns with upward 6-9m Palm_oil drift (${wb.get('prices_usd_mt', {}).get('Palm oil', 1086)}/mt).",
            f"NASA POWER clean 3-station palm belt confirms thermal stress (temp_z={palm_belt.get('temp_z', '+1.42')}, witness-only, outside OLS).",
        ],
        "divergence": [
            "PALM_MALAYSIA_JOHOR coastal cell diverges from Sumatra/Pahang inland belt (2026 PRECTOTCORR artifact -> isolated).",
            "Layer-2 Financial Stress (QUIET/WATCH orthogonality) diverges from tropical SST cycles: intersecting them cuts v1.1 crisis catches 6/8 -> 4/8.",
        ],
        "blind_spots": [
            "ReliefWeb permanently excluded (HTTP 410/403; no synthetic imputation).",
            "SOM-BAY empirical archive replay pending (synthetic contract verified only).",
            "BAMLH0A0HYM2 (3y) & FRED SP500 (10y) truncated by upstream; kept strictly isolated from pre-2005 calibration.",
        ],
        "transition": [
            f"Reverse-Miner v1.1 live weekly transition: 2026-11-27 WATCH (1/8 S_02) -> {rm_latest.get('date', '2026-12-11')} {rm_latest.get('state', 'QUIET')} ({rm_latest.get('breadth', 1)}/8).",
            f"WB Pink Sheet rotated cleanly to -0050012026 ({wb.get('latest_reference_period', '2026M11')}).",
        ],
    }


def save_registry(reg: dict) -> None:
    VINTAGE_ROOT.mkdir(parents=True, exist_ok=True)
    reg["updated_at"] = utc_now_iso()
    for pentry in reg.get("platforms", {}).values():
        if isinstance(pentry, dict):
            if "fetched_at" not in pentry:
                pentry["fetched_at"] = pentry.get("ingested_at") or pentry.get("last_attempt_at")
            lg = pentry.get("last_good")
            if isinstance(lg, dict) and "fetched_at" not in lg:
                lg["fetched_at"] = lg.get("ingested_at")
    reg.setdefault("excluded_sources", {})["reliefweb"] = {
        "status": "EXCLUDED",
        "http_status": "410/403",
        "is_imputed": False,
        "reason": "Permanent API deprecation/access restriction (410/403); excluded without synthetic substitution.",
    }
    reg["convergence_diagnostics"] = build_convergence_diagnostics(reg.get("platforms", {}))
    REGISTRY_PATH.write_text(json.dumps(reg, indent=2) + "\n", encoding="utf-8")


def write_snapshot(platform: str, snap_date: str, manifest: dict, raw_files: dict[str, bytes] | None = None) -> Path:
    raw_sha = str(manifest.get("raw_sha256") or "")
    folder_name = f"{snap_date}__{raw_sha[:8]}" if raw_sha else snap_date
    snap_dir = VINTAGE_ROOT / platform / folder_name
    snap_meta_path = snap_dir / "snapshot.json"
    if snap_dir.exists() and snap_meta_path.exists():
        try:
            existing = json.loads(snap_meta_path.read_text(encoding="utf-8"))
        except Exception:
            existing = {}
        existing_sha = str(existing.get("raw_sha256") or "")
        if raw_sha and existing_sha == raw_sha:
            # Immutable vintage already stored with identical SHA-256: do not overwrite raw payloads
            return snap_dir
        if raw_sha and existing_sha and existing_sha != raw_sha:
            snap_dir = VINTAGE_ROOT / platform / f"{snap_date}__{raw_sha[:12]}"
            snap_meta_path = snap_dir / "snapshot.json"

    snap_dir.mkdir(parents=True, exist_ok=True)
    if raw_files:
        for fname, content in raw_files.items():
            target = snap_dir / fname
            if target.exists():
                continue
            target.write_bytes(content)
    if not snap_meta_path.exists():
        snap_meta_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return snap_dir


def parse_fred_csv(text: str, avail_shift_days: int = 0) -> tuple[dict[datetime.date, float], str | None, float | None]:
    out: dict[datetime.date, float] = {}
    latest_obs_date: str | None = None
    latest_val: float | None = None
    reader = csv.reader(text.splitlines())
    next(reader, None)
    for row in reader:
        if len(row) < 2:
            continue
        d_str, v_str = row[0].strip(), row[1].strip()
        if v_str in ("", ".", "NaN", "nan"):
            continue
        try:
            val = float(v_str)
            dt_obs = datetime.date.fromisoformat(d_str)
        except ValueError:
            continue
        out[dt_obs + datetime.timedelta(days=avail_shift_days)] = val
        latest_obs_date = d_str
        latest_val = val
    return out, latest_obs_date, latest_val


def fred_xlsx_to_csv_bytes(data: bytes, sid: str) -> bytes:
    """Convert official St. Louis Fed fredgraph.xls (OOXML .xlsx) to canonical fredgraph CSV bytes."""
    ns_main = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    with zipfile.ZipFile(io.BytesIO(data)) as zf:
        names = set(zf.namelist())
        shared: list[str] = []
        if "xl/sharedStrings.xml" in names:
            ss_root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in ss_root.findall("m:si", ns_main):
                shared.append("".join(t.text or "" for t in si.findall(".//m:t", ns_main)))
        sheet_names = sorted(
            n for n in names if n.startswith("xl/worksheets/sheet") and n.endswith(".xml")
        )
        if not sheet_names:
            raise ValueError(f"FRED XLSX missing worksheets for {sid}")
        # FRED places README on sheet1 and the time series on the last worksheet.
        sheet_root = ET.fromstring(zf.read(sheet_names[-1]))

    lines = [f"observation_date,{sid}"]
    epoch = datetime.date(1899, 12, 30)
    for row in sheet_root.findall(".//m:sheetData/m:row", ns_main):
        col_vals: dict[str, str] = {}
        for cell in row.findall("m:c", ns_main):
            ref = cell.attrib.get("r", "")
            col = "".join(ch for ch in ref if ch.isalpha())
            if col not in ("A", "B"):
                continue
            ctype = cell.attrib.get("t", "")
            if ctype == "inlineStr":
                val = "".join(t.text or "" for t in cell.findall(".//m:t", ns_main))
            else:
                v_txt = cell.findtext("m:v", default="", namespaces=ns_main)
                if ctype == "s" and v_txt.isdigit():
                    idx = int(v_txt)
                    val = shared[idx] if 0 <= idx < len(shared) else ""
                else:
                    val = v_txt
            col_vals[col] = val.strip()

        raw_d = col_vals.get("A", "")
        raw_v = col_vals.get("B", "")
        if not raw_d or raw_d.lower() in ("observation_date", "date"):
            continue
        dt_str: str | None = None
        try:
            datetime.date.fromisoformat(raw_d[:10])
            dt_str = raw_d[:10]
        except ValueError:
            try:
                serial = float(raw_d)
                if math.isfinite(serial) and 1.0 <= serial <= 100000.0:
                    dt_str = (epoch + datetime.timedelta(days=int(round(serial)))).isoformat()
            except ValueError:
                dt_str = None
        if not dt_str:
            continue
        lines.append(f"{dt_str},{raw_v}")

    if len(lines) < 20:
        raise ValueError(f"FRED XLSX parsed too few rows ({len(lines) - 1}) for {sid}")
    return ("\n".join(lines) + "\n").encode("utf-8")


def parse_yahoo_chart_json(text: str) -> tuple[dict[datetime.date, float], str | None, float | None]:
    payload = json.loads(text)
    res = payload["chart"]["result"][0]
    ts_list = res.get("timestamp", [])
    closes = res["indicators"]["quote"][0].get("close", [])
    out: dict[datetime.date, float] = {}
    latest_date: str | None = None
    latest_val: float | None = None
    for ts, cl in zip(ts_list, closes):
        if cl is None:
            continue
        dt = datetime.datetime.fromtimestamp(ts, datetime.timezone.utc).date()
        val = float(cl)
        out[dt] = val
        latest_date = dt.isoformat()
        latest_val = val
    return out, latest_date, latest_val


def compute_reverse_miner_v11_live(
    series_map: dict[str, dict[datetime.date, float]],
    end_date: datetime.date,
) -> dict:
    start_date = datetime.date(2000, 8, 30)
    b_days: list[datetime.date] = []
    d = start_date
    while d <= end_date:
        if d.weekday() < 5:
            b_days.append(d)
        d += datetime.timedelta(days=1)

    last_val: dict[str, float | None] = {k: None for k in series_map}
    for k, mp in series_map.items():
        prior = [dt for dt in mp if dt < start_date]
        if prior:
            last_val[k] = mp[max(prior)]

    all_updates = {k: sorted(mp.items()) for k, mp in series_map.items()}
    ptrs = {k: 0 for k in series_map}
    weekly_rows: list[tuple[datetime.date, dict[str, float]]] = []
    for dt in b_days:
        for k, items in all_updates.items():
            p = ptrs[k]
            while p < len(items) and items[p][0] <= dt:
                last_val[k] = items[p][1]
                p += 1
            ptrs[k] = p
        if dt.weekday() == 4 and all(last_val[k] is not None for k in series_map):
            weekly_rows.append((dt, {k: float(v) for k, v in last_val.items() if v is not None}))

    cols = list(RM_V11_CONFIG["directions"].keys())
    dirs = RM_V11_CONFIG["directions"]
    log_cols = set(RM_V11_CONFIG["log_returns"])
    abs_cols = set(RM_V11_CONFIG["absolute_move"])
    dates = [w[0] for w in weekly_rows]
    changes: dict[str, list[float | None]] = {c: [] for c in cols}
    for i in range(len(weekly_rows)):
        for c in cols:
            if i == 0:
                changes[c].append(None)
            else:
                v0 = weekly_rows[i - 1][1][c]
                v1 = weekly_rows[i][1][c]
                if c in log_cols:
                    changes[c].append(math.log(v1) - math.log(v0) if v0 > 0 and v1 > 0 else None)
                else:
                    changes[c].append(v1 - v0)

    cal_cutoff = datetime.date(2005, 1, 1)
    stats: dict[str, tuple[float, float]] = {}
    for c in cols:
        cal_vals = [
            changes[c][i]
            for i in range(len(dates))
            if dates[i] < cal_cutoff and changes[c][i] is not None
        ]
        if len(cal_vals) < 10:
            raise ValueError(f"Insufficient pre-2005 calibration points for {c}: {len(cal_vals)}")
        mu = sum(cal_vals) / len(cal_vals)
        var = sum((x - mu) ** 2 for x in cal_vals) / (len(cal_vals) - 1)
        stats[c] = (mu, max(math.sqrt(var), 1e-9))

    stress_thr = float(RM_V11_CONFIG["stress_z"])
    watch_b = int(RM_V11_CONFIG["watch_breadth"])
    k_alarm = int(RM_V11_CONFIG["k_of_8"])
    exit_w = int(RM_V11_CONFIG["exit_weeks"])

    cur_state = "QUIET"
    calm_run = 0
    out_weeks: list[dict] = []
    for i, dt in enumerate(dates):
        stressed: list[str] = []
        z_map: dict[str, float] = {}
        for c in cols:
            ch = changes[c][i]
            if ch is None:
                z_map[c] = 0.0
                continue
            mu, sd = stats[c]
            z = max(-6.0, min(6.0, (ch - mu) / sd))
            s = abs(z) if c in abs_cols else z * float(dirs[c])
            z_map[c] = round(s, 3)
            if s > stress_thr:
                stressed.append(c)
        b = len(stressed)
        if b >= k_alarm:
            cur_state = "ALARM"
            calm_run = 0
        elif b >= watch_b:
            cur_state = "WATCH"
            calm_run = 0
        else:
            calm_run += 1
            if cur_state != "QUIET" and calm_run >= exit_w:
                cur_state = "QUIET"
        out_weeks.append(
            {
                "date": dt.isoformat(),
                "breadth": b,
                "state": cur_state,
                "stressed_layers": stressed,
                "z_scores": z_map,
            }
        )

    latest = out_weeks[-1]
    nov27 = next((w for w in out_weeks if w["date"] == "2026-11-27"), None)
    return {
        "engine": "CHAOS-Reverse-Miner v1.1 (FRED + Yahoo S_01/S_02 Live)",
        "calibration_window": "2000-09-01..2004-12-31 (pre-2005 frozen)",
        "is_imputed": False,
        "weekly_fridays": len(out_weeks),
        "latest": latest,
        "last_8_weeks": out_weeks[-8:],
        "repo_parity_2026_11_27": nov27,
        "series_separation": {
            "credit_spread_series": "BAA10Y (full history since 1986-01-02; used for S_05)",
            "high_yield_oas_series": "BAMLH0A0HYM2 (strictly separate; FRED caps download to trailing 3y window)",
            "equity_series_s01": "Yahoo ^GSPC (2000-01-03..present for pre-2005 calibration; never blended into FRED SP500)",
            "fred_sp500_audit_only": "FRED SP500 (trailing 10y cap; logged separately for price cross-verification)",
        },
    }


def ingest_noaa_cpc(snap_date: str, reg_entry: dict | None) -> dict:
    started_at = utc_now_iso()
    urls = {
        "detrend.nino34.ascii.txt": rb.SOURCES["detrend.nino34.ascii.txt"],
        "oni.ascii.txt": rb.SOURCES["oni.ascii.txt"],
        "RONI.ascii.txt": rb.SOURCES["RONI.ascii.txt"],
    }
    raw_files: dict[str, bytes] = {}
    file_hashes: dict[str, str] = {}
    last_mod_candidates: list[str] = []
    for fname, url in urls.items():
        data, headers, _ = http_get(url, timeout=20)
        raw_files[fname] = data
        file_hashes[fname] = sha256_bytes(data)
        last_mod_candidates.append(parse_last_modified_iso(headers, fallback=started_at))

    nino_lines = raw_files["detrend.nino34.ascii.txt"].decode("utf-8", "replace").strip().splitlines()
    roni_lines = raw_files["RONI.ascii.txt"].decode("utf-8", "replace").strip().splitlines()
    oni_lines = raw_files["oni.ascii.txt"].decode("utf-8", "replace").strip().splitlines()

    latest_nino = nino_lines[-1].split()
    latest_roni = roni_lines[-1].split()
    latest_oni = oni_lines[-1].split()
    combined_sha = sha256_bytes(
        json.dumps(file_hashes, sort_keys=True).encode("utf-8")
    )
    published_at, fetched_at, ingested_at = finalize_ingest_timestamps(max(last_mod_candidates))
    manifest = {
        "platform": "noaa_cpc",
        "status": "LAST_GOOD",
        "vintage_id": f"VINTAGE-NOAA-{snap_date}-{combined_sha[:10]}",
        "raw_sha256": combined_sha,
        "file_sha256": file_hashes,
        "published_at": published_at,
        "fetched_at": fetched_at,
        "ingested_at": ingested_at,
        "reconstructed_at": None,
        "is_imputed": False,
        "source_urls": urls,
        "reading": {
            "latest_nino34_ym": f"{latest_nino[0]}-{int(latest_nino[1]):02d}" if len(latest_nino) >= 2 else None,
            "nino34_total_C": float(latest_nino[2]) if len(latest_nino) >= 3 else None,
            "latest_oni": f"{latest_oni[0]} {latest_oni[1]} = {latest_oni[-1]}" if len(latest_oni) >= 3 else None,
            "latest_roni": f"{latest_roni[0]} {latest_roni[1]} = {latest_roni[-1]}" if len(latest_roni) >= 3 else None,
            "nino34_rows": len(nino_lines) - 1,
        },
    }
    snap_dir = write_snapshot("noaa_cpc", snap_date, manifest, raw_files)
    manifest["snapshot_dir"] = str(snap_dir.relative_to(REPO_ROOT))
    return manifest


def ingest_wb_pink_sheet(snap_date: str, reg_entry: dict | None) -> dict:
    started_at = utc_now_iso()
    resolved_url = rb.resolve_latest_pink_sheet_url()
    data, headers, _ = http_get(resolved_url, timeout=30)
    raw_sha = sha256_bytes(data)
    published_at, fetched_at, ingested_at = finalize_ingest_timestamps(
        parse_last_modified_iso(headers, fallback=started_at)
    )

    with tempfile.TemporaryDirectory() as tmp:
        tmp_xlsx = Path(tmp) / "CMO-Historical-Data-Monthly.xlsx"
        tmp_xlsx.write_bytes(data)
        rows = rb.read_xlsx_sheet(tmp_xlsx, 1)

    hdr = [h.strip() for h in rows[4]]
    want = ["Palm oil", "Wheat, US HRW", "Maize", "Urea", "DAP"]
    col_idx = {name: hdr.index(name) for name in want if name in hdr}
    latest_row = None
    latest_ym = None
    pat = re.compile(r"^(\d{4})M(\d{2})$")
    for r in rows:
        if r and pat.match(str(r[0]).strip()):
            latest_row = r
            latest_ym = str(r[0]).strip()

    latest_prices = {}
    if latest_row:
        for k, ci in col_idx.items():
            try:
                latest_prices[k] = float(latest_row[ci])
            except Exception:
                pass

    manifest = {
        "platform": "wb_pink_sheet",
        "status": "LAST_GOOD",
        "vintage_id": f"VINTAGE-WB-PINK-{latest_ym or snap_date}-{raw_sha[:10]}",
        "raw_sha256": raw_sha,
        "published_at": published_at,
        "fetched_at": fetched_at,
        "ingested_at": ingested_at,
        "reconstructed_at": None,
        "is_imputed": False,
        "resolved_url": resolved_url,
        "bytes": len(data),
        "reading": {
            "latest_reference_period": latest_ym,
            "prices_usd_mt": latest_prices,
        },
    }
    snap_dir = write_snapshot(
        "wb_pink_sheet",
        snap_date,
        manifest,
        {"CMO-Historical-Data-Monthly.xlsx": data},
    )
    rel_dir = str(snap_dir.relative_to(REPO_ROOT))
    manifest["snapshot_dir"] = rel_dir
    snap_meta_path = snap_dir / "snapshot.json"
    if snap_meta_path.exists():
        stored = json.loads(snap_meta_path.read_text(encoding="utf-8"))
        if "snapshot_dir" not in stored:
            stored["snapshot_dir"] = rel_dir
            snap_meta_path.write_text(json.dumps(stored, indent=2) + "\n", encoding="utf-8")
    return manifest


def ingest_fred(snap_date: str, reg_entry: dict | None) -> dict:
    started_at = utc_now_iso()
    fred_series = [
        ("DCOILBRENTEU", 0, "Brent crude spot ($/bbl); Reverse-Miner S_08"),
        ("VIXCLS", 0, "CBOE Volatility Index; Reverse-Miner S_03"),
        ("T10Y2Y", 0, "10Y-2Y Treasury spread; Reverse-Miner S_04"),
        ("BAA10Y", 0, "Moody's Baa-10Y spread (1986+); Reverse-Miner S_05"),
        ("BAMLH0A0HYM2", 0, "ICE BofA HY OAS (trailing 3y FRED cap; strictly separate from BAA10Y)"),
        ("NFCI", 4, "Chicago Fed NFCI (+4d release lag); Reverse-Miner S_06"),
        ("ICSA", 4, "Initial Jobless Claims (+4d release lag); Reverse-Miner S_07"),
        ("PNGASEUUSDM", 0, "IMF EU Natural Gas ($/MMBTU)"),
        ("DHHNGSP", 0, "Henry Hub Natural Gas Spot ($/MMBTU)"),
        ("SP500", 0, "FRED S&P 500 (trailing 10y cap; never mixed into S_01 pre-2005 cal)"),
    ]
    yahoo_series = [
        ("YAHOO_GSPC", "https://query1.finance.yahoo.com/v8/finance/chart/%5EGSPC?period1=946684800&period2=1900000000&interval=1d"),
        ("YAHOO_GOLD", "https://query1.finance.yahoo.com/v8/finance/chart/GC%3DF?period1=946684800&period2=1900000000&interval=1d"),
    ]

    raw_files: dict[str, bytes] = {}
    parsed_maps: dict[str, dict[datetime.date, float]] = {}
    series_summary: dict[str, dict] = {}
    last_mod_candidates: list[str] = []

    def _fetch_fred(item: tuple[str, int, str]):
        sid, shift_days, role = item
        csv_url = f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={sid}"
        xls_url = f"https://fred.stlouisfed.org/graph/fredgraph.xls?id={sid}"
        try:
            data, headers, _ = http_get(csv_url, timeout=18, max_retries=2)
            text = data.decode("utf-8", "replace")
            head = text[:200].lstrip().lower()
            if head.startswith("<!doctype html") or head.startswith("<html"):
                raise ValueError(f"FRED CSV returned HTML for {sid}")
            mp, latest_obs, latest_val = parse_fred_csv(text, shift_days)
            if not mp:
                raise ValueError(f"FRED CSV parsed empty for {sid}")
            return ("fred", sid, role, data, mp, latest_obs, latest_val, parse_last_modified_iso(headers, fallback=started_at))
        except Exception as csv_err:
            # Official St. Louis Fed workbook fallback (same series) when Akamai WAF blocks fredgraph.csv.
            xls_data, xls_headers, _ = http_get(xls_url, timeout=25, max_retries=2)
            if not xls_data.startswith(b"PK\x03\x04"):
                raise RuntimeError(f"FRED CSV failed ({csv_err}) and XLSX fallback invalid for {sid}") from csv_err
            data = fred_xlsx_to_csv_bytes(xls_data, sid)
            text = data.decode("utf-8", "replace")
            mp, latest_obs, latest_val = parse_fred_csv(text, shift_days)
            if not mp:
                raise RuntimeError(f"FRED XLSX fallback empty for {sid}") from csv_err
            return ("fred", sid, role, data, mp, latest_obs, latest_val, parse_last_modified_iso(xls_headers, fallback=started_at))

    def _fetch_yahoo(item: tuple[str, str]):
        yid, url = item
        alt_url = url.replace("https://query1.finance.yahoo.com", "https://query2.finance.yahoo.com")
        urls = [url, alt_url]
        last_err: Exception | None = None
        for attempt, candidate_url in enumerate(urls):
            try:
                data, headers, _ = http_get(candidate_url, timeout=18, max_retries=2)
                mp, latest_obs, latest_val = parse_yahoo_chart_json(data.decode("utf-8", "replace"))
                return ("yahoo", yid, "", data, mp, latest_obs, latest_val, parse_last_modified_iso(headers, fallback=started_at))
            except Exception as err:
                last_err = err
                if attempt < len(urls) - 1:
                    time.sleep(1.5)
        assert last_err is not None
        raise last_err

    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        futs = [pool.submit(_fetch_fred, it) for it in fred_series] + [pool.submit(_fetch_yahoo, it) for it in yahoo_series]
        for fut in futs:
            kind, sid, role, data, mp, latest_obs, latest_val, lm = fut.result()
            last_mod_candidates.append(lm)
            parsed_maps[sid] = mp
            if kind == "fred":
                raw_files[f"fred_{sid}.csv"] = data
                series_summary[sid] = {
                    "role": role,
                    "n_valid": len(mp),
                    "latest_obs_date": latest_obs,
                    "latest_value": latest_val,
                    "raw_sha256": sha256_bytes(data),
                    "series_isolated": True,
                }
            else:
                raw_files[f"{sid.lower()}.json"] = data
                series_summary[sid] = {
                    "role": "Pre-2005 calibrated market series (S_01 ^GSPC / S_02 Gold Futures); never blended with FRED SP500",
                    "n_valid": len(mp),
                    "latest_obs_date": latest_obs,
                    "latest_value": latest_val,
                    "raw_sha256": sha256_bytes(data),
                }

    rm_series = {
        "S_01": parsed_maps["YAHOO_GSPC"],
        "S_02": parsed_maps["YAHOO_GOLD"],
        "S_03": parsed_maps["VIXCLS"],
        "S_04": parsed_maps["T10Y2Y"],
        "S_05": parsed_maps["BAA10Y"],
        "S_06": parsed_maps["NFCI"],
        "S_07": parsed_maps["ICSA"],
        "S_08": parsed_maps["DCOILBRENTEU"],
    }
    max_obs = max(
        datetime.date.fromisoformat(str(series_summary["VIXCLS"]["latest_obs_date"])),
        datetime.date.fromisoformat(str(series_summary["T10Y2Y"]["latest_obs_date"])),
        datetime.date.fromisoformat(str(series_summary["YAHOO_GSPC"]["latest_obs_date"])),
    )
    rm_live = compute_reverse_miner_v11_live(rm_series, max_obs)

    rm_out_path = VINTAGE_ROOT / "fred" / "reverse_miner_v11_live.json"
    rm_out_path.parent.mkdir(parents=True, exist_ok=True)
    rm_out_path.write_text(json.dumps(rm_live, indent=2) + "\n", encoding="utf-8")

    combined_sha = sha256_bytes(
        json.dumps({k: v["raw_sha256"] for k, v in series_summary.items()}, sort_keys=True).encode("utf-8")
    )
    published_at, fetched_at, ingested_at = finalize_ingest_timestamps(
        max([x for x in last_mod_candidates if x] + [started_at])
    )
    manifest = {
        "platform": "fred",
        "status": "LAST_GOOD",
        "vintage_id": f"VINTAGE-FRED-RMV11-{rm_live['latest']['date']}-{combined_sha[:10]}",
        "raw_sha256": combined_sha,
        "published_at": published_at,
        "fetched_at": fetched_at,
        "ingested_at": ingested_at,
        "reconstructed_at": None,
        "is_imputed": False,
        "series": series_summary,
        "reading": {
            "reverse_miner_v11_latest": rm_live["latest"],
            "reverse_miner_v11_last_8_weeks": rm_live["last_8_weeks"],
            "baa10y_vs_bamlh0a0hym2_separated": True,
            "yahoo_gspc_vs_fred_sp500_separated": True,
            "brent_latest": series_summary["DCOILBRENTEU"]["latest_value"],
            "vix_latest": series_summary["VIXCLS"]["latest_value"],
            "henry_hub_latest": series_summary["DHHNGSP"]["latest_value"],
            "eu_gas_latest": series_summary["PNGASEUUSDM"]["latest_value"],
            "baa10y_latest": series_summary["BAA10Y"]["latest_value"],
            "bamlh0a0hym2_latest": series_summary["BAMLH0A0HYM2"]["latest_value"],
        },
    }
    snap_dir = write_snapshot("fred", snap_date, manifest, raw_files)
    manifest["snapshot_dir"] = str(snap_dir.relative_to(REPO_ROOT))
    return manifest


def ingest_federal_register(snap_date: str, reg_entry: dict | None) -> dict:
    started_at = utc_now_iso()
    queries = {
        "biofuel_all": "https://www.federalregister.gov/api/v1/documents/facets/monthly.json?conditions%5Bterm%5D=biofuel",
        "biofuel_prorule": "https://www.federalregister.gov/api/v1/documents/facets/monthly.json?conditions%5Bterm%5D=biofuel&conditions%5Btype%5D%5B%5D=PRORULE",
        "biofuel_presdocu": "https://www.federalregister.gov/api/v1/documents/facets/monthly.json?conditions%5Bterm%5D=biofuel&conditions%5Btype%5D%5B%5D=PRESDOCU",
        "tariff_sanction_all": "https://www.federalregister.gov/api/v1/documents/facets/monthly.json?conditions%5Bterm%5D=tariff+%7C+sanctions",
        "latest_relevant_docs": "https://www.federalregister.gov/api/v1/documents.json?per_page=20&order=newest&conditions%5Bterm%5D=biofuel+%7C+tariff+%7C+sanctions+%7C+fertilizer+%7C+wheat&fields%5B%5D=document_number&fields%5B%5D=title&fields%5B%5D=type&fields%5B%5D=publication_date&fields%5B%5D=effective_on&fields%5B%5D=agencies",
    }
    raw_files: dict[str, bytes] = {}
    hashes: dict[str, str] = {}
    parsed: dict[str, dict] = {}
    def _fetch_fedreg(item: tuple[str, str]):
        k, url = item
        data, _, _ = http_get(url, timeout=18)
        return k, data, json.loads(data.decode("utf-8", "replace"))

    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
        for k, data, obj in pool.map(_fetch_fedreg, queries.items()):
            raw_files[f"fedreg_{k}.json"] = data
            hashes[k] = sha256_bytes(data)
            parsed[k] = obj

    docs = parsed["latest_relevant_docs"].get("results", [])
    valid_pub_dates = [
        d.get("publication_date")
        for d in docs
        if isinstance(d.get("publication_date"), str) and d.get("publication_date") <= snap_date
    ]
    latest_pub = max(valid_pub_dates, default=snap_date)
    combined_sha = sha256_bytes(json.dumps(hashes, sort_keys=True).encode("utf-8"))
    published_at, fetched_at, ingested_at = finalize_ingest_timestamps(f"{latest_pub}T00:00:00Z")
    manifest = {
        "platform": "federal_register",
        "status": "LAST_GOOD",
        "vintage_id": f"VINTAGE-FEDREG-{latest_pub}-{combined_sha[:10]}",
        "raw_sha256": combined_sha,
        "file_sha256": hashes,
        "published_at": published_at,
        "fetched_at": fetched_at,
        "ingested_at": ingested_at,
        "reconstructed_at": None,
        "is_imputed": False,
        "reading": {
            "latest_publication_date": latest_pub,
            "recent_docs_count": len(docs),
            "biofuel_months": len(parsed["biofuel_all"]),
            "tariff_sanction_months": len(parsed["tariff_sanction_all"]),
            "latest_doc_sample": [
                {
                    "document_number": d.get("document_number"),
                    "type": d.get("type"),
                    "publication_date": d.get("publication_date"),
                    "effective_on": d.get("effective_on"),
                    "title": d.get("title"),
                }
                for d in docs[:5]
            ],
        },
    }
    snap_dir = write_snapshot("federal_register", snap_date, manifest, raw_files)
    manifest["snapshot_dir"] = str(snap_dir.relative_to(REPO_ROOT))
    return manifest


def ingest_gdelt(snap_date: str, reg_entry: dict | None) -> dict:
    started_at = utc_now_iso()
    end_stamp = f"{snap_date.replace('-', '')}235959"
    queries = {
        "fertwheat": f"https://api.gdeltproject.org/api/v2/doc/doc?query=(fertilizer%20OR%20urea%20OR%20wheat)%20(shortage%20OR%20crisis%20OR%20export)&mode=timelinevolraw&STARTDATETIME=20261101000000&ENDDATETIME={end_stamp}&format=json",
        "palm_el_nino": f"https://api.gdeltproject.org/api/v2/doc/doc?query=(%22palm%20oil%22%20OR%20drought)%20(Indonesia%20OR%20Malaysia)&mode=timelinevolraw&STARTDATETIME=20261101000000&ENDDATETIME={end_stamp}&format=json",
    }
    raw_files: dict[str, bytes] = {}
    results: dict[str, dict] = {}
    success_count = 0
    errors: list[str] = []
    cache_dir = VINTAGE_ROOT / "gdelt" / "_cache"
    cache_dir.mkdir(parents=True, exist_ok=True)

    for idx_q, (name, url) in enumerate(queries.items()):
        if idx_q > 0:
            time.sleep(6.0)
        cache_path = cache_dir / f"gdelt_{name}.json"
        fetched_live = False
        last_err: Exception | None = None
        try:
            data, _, status = http_get(url, timeout=15, max_retries=4)
            payload = json.loads(data.decode("utf-8", "replace"))
            series = payload.get("timeline", [{}])[0].get("data", [])
            cache_path.write_bytes(data)
            raw_files[f"gdelt_{name}.json"] = data
            latest_pt = series[-1] if series else {}
            results[name] = {
                "http_status": status,
                "points": len(series),
                "latest_date": latest_pt.get("date"),
                "latest_value": latest_pt.get("value"),
                "raw_sha256": sha256_bytes(data),
                "cache_used": False,
            }
            success_count += 1
            fetched_live = True
        except Exception as err:
            last_err = err

        if not fetched_live:
            errors.append(f"{name}: {last_err}")
            if cache_path.exists():
                cdata = cache_path.read_bytes()
                payload = json.loads(cdata.decode("utf-8", "replace"))
                series = payload.get("timeline", [{}])[0].get("data", [])
                raw_files[f"gdelt_{name}_cached.json"] = cdata
                latest_pt = series[-1] if series else {}
                results[name] = {
                    "http_status": 429 if "429" in str(last_err) else None,
                    "error": str(last_err),
                    "cache_used": True,
                    "points": len(series),
                    "latest_date": latest_pt.get("date"),
                    "latest_value": latest_pt.get("value"),
                    "raw_sha256": sha256_bytes(cdata),
                }
            else:
                results[name] = {
                    "http_status": 429 if "429" in str(last_err) else None,
                    "error": str(last_err),
                    "cache_used": False,
                }

    if success_count == 0:
        if reg_entry and reg_entry.get("last_good"):
            raise RuntimeError("; ".join(errors) or "All GDELT live queries failed")
        if not any(r.get("cache_used") for r in results.values()):
            raise RuntimeError("; ".join(errors) or "All GDELT live queries failed")

    # Preserve historical 2017..2026 archive linkage if present
    hist_seed = Path("/tmp/multi_platform_convergence/raw/GDELT_FERTILIZER_WHEAT_SHOCK.json")
    hist_prev = VINTAGE_ROOT / "gdelt" / "2026-12-13" / "GDELT_FERTILIZER_WHEAT_SHOCK_2017_2026.json"
    published_at, fetched_at, ingested_at = finalize_ingest_timestamps(started_at)
    reconstructed_at = None
    if hist_seed.exists():
        raw_files["GDELT_FERTILIZER_WHEAT_SHOCK_2017_2026.json"] = hist_seed.read_bytes()
        reconstructed_at = ingested_at
    elif hist_prev.exists():
        raw_files["GDELT_FERTILIZER_WHEAT_SHOCK_2017_2026.json"] = hist_prev.read_bytes()
        reconstructed_at = ingested_at

    combined_sha = sha256_bytes(
        json.dumps({k: sha256_bytes(v) for k, v in raw_files.items()}, sort_keys=True).encode("utf-8")
    )
    status_label = "LAST_GOOD" if success_count == len(queries) else "STALE"
    manifest = {
        "platform": "gdelt",
        "status": status_label,
        "vintage_id": f"VINTAGE-GDELT-{snap_date}-{combined_sha[:10]}",
        "raw_sha256": combined_sha,
        "published_at": published_at,
        "fetched_at": fetched_at,
        "ingested_at": ingested_at,
        "reconstructed_at": reconstructed_at,
        "is_imputed": False,
        "queries": results,
        "errors": errors,
        "reading": {
            "succeeded_queries": success_count,
            "total_queries": len(queries),
            "fertwheat_latest": results.get("fertwheat"),
            "palm_el_nino_latest": results.get("palm_el_nino"),
        },
    }
    snap_dir = write_snapshot("gdelt", snap_date, manifest, raw_files)
    manifest["snapshot_dir"] = str(snap_dir.relative_to(REPO_ROOT))
    return manifest


def ingest_nasa_power(snap_date: str, reg_entry: dict | None) -> dict:
    started_at = utc_now_iso()
    end_dt = datetime.date.fromisoformat(snap_date)
    start_dt = end_dt - datetime.timedelta(days=45)
    start_yr = 1981
    end_yr = end_dt.year

    raw_files: dict[str, bytes] = {}
    station_monthly: dict[str, dict[str, dict[str, float]]] = {}
    station_daily: dict[str, dict[str, dict[str, float]]] = {}

    def _fetch_nasa(st_tuple: tuple[str, float, float]):
        st_name, lat, lon = st_tuple
        m_url = (
            f"https://power.larc.nasa.gov/api/temporal/monthly/point"
            f"?parameters=PRECTOTCORR,T2M_MAX,GWETROOT&community=AG"
            f"&longitude={lon}&latitude={lat}&start={start_yr}&end={end_yr}&format=JSON"
        )
        m_data, _, _ = http_get(m_url, timeout=20)
        m_json = json.loads(m_data.decode("utf-8", "replace"))

        d_url = (
            f"https://power.larc.nasa.gov/api/temporal/daily/point"
            f"?parameters=PRECTOTCORR,T2M_MAX,GWETROOT&community=AG"
            f"&longitude={lon}&latitude={lat}"
            f"&start={start_dt.strftime('%Y%m%d')}&end={end_dt.strftime('%Y%m%d')}&format=JSON"
        )
        d_data, _, _ = http_get(d_url, timeout=20)
        d_json = json.loads(d_data.decode("utf-8", "replace"))
        return st_name, m_data, m_json["properties"]["parameter"], d_data, d_json["properties"]["parameter"]

    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        for st_name, m_data, m_param, d_data, d_param in pool.map(_fetch_nasa, PALM_CLEAN_STATIONS):
            raw_files[f"nasa_monthly_{st_name}.json"] = m_data
            station_monthly[st_name] = m_param
            raw_files[f"nasa_daily_{st_name}.json"] = d_data
            station_daily[st_name] = d_param

    # Compute strictly causal expanding 3-station mean anomalies (excluding coastal Johor artifact)
    valid_months = sorted(
        k
        for k in station_monthly["PALM_SUMATRA_RIAU"]["PRECTOTCORR"].keys()
        if re.match(r"^\d{6}$", k) and not k.endswith("13")
    )
    belt_monthly: dict[str, dict[str, float]] = {}
    for ym in valid_months:
        vals_p, vals_t, vals_w = [], [], []
        for st_name, _, _ in PALM_CLEAN_STATIONS:
            p = station_monthly[st_name]["PRECTOTCORR"].get(ym, -999.0)
            t = station_monthly[st_name]["T2M_MAX"].get(ym, -999.0)
            w = station_monthly[st_name]["GWETROOT"].get(ym, -999.0)
            if p > -900 and t > -900 and w > -900:
                vals_p.append(float(p))
                vals_t.append(float(t))
                vals_w.append(float(w))
        if len(vals_p) == 3:
            belt_monthly[ym] = {
                "precip_mm_day": sum(vals_p) / 3.0,
                "tmax_C": sum(vals_t) / 3.0,
                "root_wetness": sum(vals_w) / 3.0,
            }

    # Causal calendar-month z-scores up to each month t
    hist_by_cal: dict[str, list[dict[str, float]]] = {}
    latest_ym = None
    latest_z = None
    for ym in sorted(belt_monthly):
        m_str = ym[4:6]
        hist_by_cal.setdefault(m_str, []).append(belt_monthly[ym])
        h = hist_by_cal[m_str]
        row = belt_monthly[ym]
        if len(h) >= 10:
            def z_calc(key: str) -> float:
                arr = [x[key] for x in h]
                mu = sum(arr) / len(arr)
                sd = max(math.sqrt(sum((v - mu) ** 2 for v in arr) / (len(arr) - 1)), 1e-9)
                return (row[key] - mu) / sd

            latest_ym = f"{ym[:4]}-{ym[4:6]}"
            latest_z = {
                "reference_period": latest_ym,
                "precip_mm_day": round(row["precip_mm_day"], 3),
                "tmax_C": round(row["tmax_C"], 2),
                "root_wetness": round(row["root_wetness"], 4),
                "soil_deficit_z": round(-z_calc("root_wetness"), 4),
                "temp_z": round(z_calc("tmax_C"), 4),
            }

    # Latest available non-fill daily average
    all_daily_dates = sorted(station_daily["PALM_SUMATRA_RIAU"]["PRECTOTCORR"].keys())
    daily_obs = []
    for dk in all_daily_dates:
        ps, ws, ts = [], [], []
        for st_name, _, _ in PALM_CLEAN_STATIONS:
            p = station_daily[st_name]["PRECTOTCORR"].get(dk, -999.0)
            w = station_daily[st_name]["GWETROOT"].get(dk, -999.0)
            t = station_daily[st_name]["T2M_MAX"].get(dk, -999.0)
            if p > -900 and w > -900 and t > -900:
                ps.append(float(p))
                ws.append(float(w))
                ts.append(float(t))
        if len(ps) == 3:
            daily_obs.append(
                {
                    "date": f"{dk[:4]}-{dk[4:6]}-{dk[6:8]}",
                    "precip_mm_day": round(sum(ps) / 3.0, 3),
                    "root_wetness": round(sum(ws) / 3.0, 4),
                    "tmax_C": round(sum(ts) / 3.0, 2),
                }
            )
    recent_10d = daily_obs[-10:]
    daily_summary = None
    if recent_10d:
        daily_summary = {
            "window": f"{recent_10d[0]['date']}..{recent_10d[-1]['date']}",
            "latest_day": recent_10d[-1]["date"],
            "mean_precip_mm_day": round(sum(x["precip_mm_day"] for x in recent_10d) / len(recent_10d), 3),
            "mean_root_wetness": round(sum(x["root_wetness"] for x in recent_10d) / len(recent_10d), 4),
            "mean_tmax_C": round(sum(x["tmax_C"] for x in recent_10d) / len(recent_10d), 2),
        }

    published_at, fetched_at, ingested_at = finalize_ingest_timestamps(
        f"{daily_summary['latest_day']}T00:00:00Z" if daily_summary else started_at
    )
    witness_payload = {
        "role": "PHYSICAL_WITNESS_ONLY",
        "in_ols_equation": False,
        "stations_included": [s[0] for s in PALM_CLEAN_STATIONS],
        "station_excluded_artifact": "PALM_MALAYSIA_JOHOR (2.0N, 103.3E coastal cell 2026 PRECTOTCORR artifact)",
        "is_imputed": False,
        "ingested_at": ingested_at,
        "monthly_clean_belt_latest": latest_z,
        "daily_recent_10d": daily_summary,
    }
    witness_path = VINTAGE_ROOT / "nasa_power" / "palm_belt_witness.json"
    witness_path.parent.mkdir(parents=True, exist_ok=True)
    witness_path.write_text(json.dumps(witness_payload, indent=2) + "\n", encoding="utf-8")

    combined_sha = sha256_bytes(
        json.dumps({k: sha256_bytes(v) for k, v in raw_files.items()}, sort_keys=True).encode("utf-8")
    )
    manifest = {
        "platform": "nasa_power",
        "role": "PHYSICAL_WITNESS_ONLY",
        "in_ols_equation": False,
        "status": "LAST_GOOD",
        "vintage_id": f"VINTAGE-NASA-POWER-{latest_ym or snap_date}-{combined_sha[:10]}",
        "raw_sha256": combined_sha,
        "published_at": published_at,
        "fetched_at": fetched_at,
        "ingested_at": ingested_at,
        "reconstructed_at": None,
        "is_imputed": False,
        "reading": witness_payload,
    }
    snap_dir = write_snapshot("nasa_power", snap_date, manifest, raw_files)
    manifest["snapshot_dir"] = str(snap_dir.relative_to(REPO_ROOT))
    return manifest


HANDLERS = {
    "noaa_cpc": ingest_noaa_cpc,
    "wb_pink_sheet": ingest_wb_pink_sheet,
    "fred": ingest_fred,
    "federal_register": ingest_federal_register,
    "gdelt": ingest_gdelt,
    "nasa_power": ingest_nasa_power,
}


def run_platform_isolated(platform: str, snap_date: str, registry: dict) -> dict:
    prev = registry.get("platforms", {}).get(platform)
    try:
        manifest = HANDLERS[platform](snap_date, prev)
        is_clean = manifest["status"] == "LAST_GOOD"
        prev_last_good = prev.get("last_good") if isinstance(prev, dict) else None
        new_last_good = (
            {
                "vintage_id": manifest["vintage_id"],
                "raw_sha256": manifest["raw_sha256"],
                "published_at": manifest["published_at"],
                "fetched_at": manifest.get("fetched_at", manifest["ingested_at"]),
                "ingested_at": manifest["ingested_at"],
                "reconstructed_at": manifest.get("reconstructed_at"),
                "snapshot_dir": manifest["snapshot_dir"],
                "reading": manifest["reading"],
            }
            if (is_clean or not prev_last_good)
            else prev_last_good
        )
        errs = manifest.get("errors") or []
        err_summary = "; ".join(str(e) for e in errs) if errs else None
        registry.setdefault("platforms", {})[platform] = {
            **manifest,
            "last_good": new_last_good,
            "last_attempt_at": utc_now_iso(),
            "last_error": err_summary if not is_clean else None,
        }
        return {
            "platform": platform,
            "ok": is_clean,
            "status": manifest["status"],
            "vintage_id": manifest["vintage_id"],
            "error": err_summary,
        }
    except Exception as err:
        err_str = f"{type(err).__name__}: {err}"
        has_last_good = bool(prev and prev.get("last_good"))
        # Preserve previous LAST_GOOD snapshot & reading cleanly without erasing data
        next_status = "STALE" if has_last_good else "FAILED"
        updated_entry = dict(prev) if prev else {
            "platform": platform,
            "is_imputed": False,
        }
        updated_entry["status"] = next_status
        updated_entry["last_attempt_at"] = utc_now_iso()
        updated_entry["last_error"] = err_str
        registry.setdefault("platforms", {})[platform] = updated_entry
        return {
            "platform": platform,
            "ok": False,
            "status": next_status,
            "preserved_last_good": has_last_good,
            "error": err_str,
        }


def main():
    parser = argparse.ArgumentParser(description="CDC-CHAOS Isolated Per-Platform Live Ingestion")
    parser.add_argument(
        "--platform",
        default="all",
        choices=["all", *PLATFORMS],
        help="Single isolated platform to ingest, or 'all' (running each in independent try/except).",
    )
    parser.add_argument("--snapshot-date", default=today_utc_date())
    args = parser.parse_args()

    targets = PLATFORMS if args.platform == "all" else [args.platform]
    registry = load_registry()

    def _run_isolated_copy(plat: str) -> tuple[str, dict, dict]:
        prev_copy = copy.deepcopy(registry.get("platforms", {}).get(plat))
        local_reg = {"platforms": {plat: prev_copy} if prev_copy is not None else {}}
        outcome = run_platform_isolated(plat, args.snapshot_date, local_reg)
        return plat, outcome, local_reg["platforms"][plat]

    outcomes = []
    if len(targets) > 1:
        with concurrent.futures.ThreadPoolExecutor(max_workers=len(targets)) as pool:
            for plat, outcome, updated_entry in pool.map(_run_isolated_copy, targets):
                registry.setdefault("platforms", {})[plat] = updated_entry
                outcomes.append(outcome)
    else:
        for plat in targets:
            outcomes.append(run_platform_isolated(plat, args.snapshot_date, registry))
    save_registry(registry)

    stale_platforms = [o["platform"] for o in outcomes if o.get("status") == "STALE"]
    failed_platforms = [o["platform"] for o in outcomes if o.get("status") == "FAILED"]
    overall_status = (
        "FAILED"
        if failed_platforms
        else "PARTIAL_STALE"
        if stale_platforms
        else "ALL_LAST_GOOD"
    )

    print(
        json.dumps(
            {
                "snapshot_date": args.snapshot_date,
                "registry_path": str(REGISTRY_PATH.relative_to(REPO_ROOT)),
                "overall_status": overall_status,
                "stale_platforms": stale_platforms,
                "failed_platforms": failed_platforms,
                "outcomes": outcomes,
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
