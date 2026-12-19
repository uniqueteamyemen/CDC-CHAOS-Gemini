#!/usr/bin/env python3
"""
CDC-CHAOS Stage 4 — Free Public Refresh for L5_SELECTIVE Benchmarks & External Specialists
Pure Python 3 stdlib only (zero pip dependencies, zero paid API keys).

Safely refreshes:
  1) 9 free Yahoo Finance institutional benchmarks (^OVX, ^GVZ, DX-Y.NYB, ^TNX, BZ=F, ZW=F, TLT, HYG, XLE)
     -> runs/live_vintages/yahoo_benchmarks/<key>.json + manifest.json
  2) 9 free public external specialist files (USMPD, EPU Daily, GEPU, TPU, NY Fed GSCPI, GPR Daily/Monthly, CPU Monthly)
     -> runs/live_vintages/external_specialists/<file> + manifest.json

Non-destructive guarantees:
  - Uses exponential backoff + Retry-After on HTTP 429/5xx.
  - Strictly validates downloaded payloads (JSON chart schema, ZIP PK magic for .xlsx,
    OLE2 magic for .xls, non-HTML CSV header check) BEFORE atomically replacing any file.
  - Never deletes or corrupts an existing valid LAST_GOOD archived file on transient outage.
  - Records full SHA-256 provenance and per-source status in manifest.json.
"""

from __future__ import annotations

import argparse
import datetime
import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
YAHOO_DIR = REPO_ROOT / "runs" / "live_vintages" / "yahoo_benchmarks"
EXT_DIR = REPO_ROOT / "runs" / "live_vintages" / "external_specialists"

USER_AGENT = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"
)
YAHOO_USER_AGENT = (
    "CDC-CHAOS-Live-Ingestor/1.0 (+https://github.com/uniqueteamyemen/CDC-CHAOS-Gemini)"
)

YAHOO_SYMBOLS: dict[str, str] = {
    "ovx": "^OVX",
    "gvz": "^GVZ",
    "dxy": "DX-Y.NYB",
    "tnx": "^TNX",
    "bzf": "BZ=F",
    "zwf": "ZW=F",
    "tlt": "TLT",
    "hyg": "HYG",
    "xle": "XLE",
}

CPU_PINNED_URL = (
    "https://raw.githubusercontent.com/dkaenzig/Climate-Policy-Uncertainty-Index/main/cpu_2026-05.xlsx"
)
CPU_CONTENTS_API = (
    "https://api.github.com/repos/dkaenzig/Climate-Policy-Uncertainty-Index/contents"
)

SPECIALIST_FILES: list[tuple[str, str, str]] = [
    ("usmpd.xlsx", "https://www.frbsf.org/wp-content/uploads/USMPD.xlsx", "xlsx"),
    ("usmpd_fomc_timeseries.csv", "https://www.frbsf.org/wp-content/uploads/usmpd-chart2-time-series.csv", "csv"),
    ("epu_daily.csv", "https://www.policyuncertainty.com/media/All_Daily_Policy_Data.csv", "csv"),
    ("gepu_monthly.csv", "https://www.policyuncertainty.com/media/Global_Policy_Uncertainty_Data.csv", "csv"),
    ("tpu_latest.xlsx", "https://www.matteoiacoviello.com/tpu_files/tpu_web_latest.xlsx", "xlsx"),
    ("gscpi_data.xlsx", "https://www.newyorkfed.org/medialibrary/research/interactives/gscpi/downloads/gscpi_data.xlsx", "xlsx"),
    ("gpr_daily_recent.xls", "https://www.matteoiacoviello.com/gpr_files/data_gpr_daily_recent.xls", "xls"),
    ("gpr_monthly.xls", "https://www.matteoiacoviello.com/gpr_files/data_gpr_export.xls", "xls"),
    ("cpu_index.xlsx", CPU_PINNED_URL, "xlsx"),
]


def utc_now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def http_get_bytes(
    url: str,
    timeout: int = 30,
    retries: int = 2,
    referer: str | None = None,
    user_agent: str | None = None,
) -> bytes:
    last_err: Exception | None = None
    for attempt in range(retries):
        headers = {
            "User-Agent": user_agent or USER_AGENT,
            "Accept": "*/*",
            "Accept-Language": "en-US,en;q=0.9",
        }
        if referer:
            headers["Referer"] = referer
        req = urllib.request.Request(url, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read()
        except urllib.error.HTTPError as exc:
            last_err = exc
            if exc.code in (429, 500, 502, 503, 504) and attempt < retries - 1:
                ra = exc.headers.get("Retry-After") if exc.headers else None
                wait_s = min(10.0, float(ra)) if (ra and ra.isdigit()) else float(2 ** (attempt + 1))
                time.sleep(wait_s)
                continue
            raise
        except Exception as exc:  # noqa: BLE001
            last_err = exc
            if attempt < retries - 1:
                time.sleep(float(2 ** (attempt + 1)))
                continue
            raise
    raise RuntimeError(str(last_err or "HTTP fetch failed"))


def validate_yahoo_json(raw: bytes) -> tuple[bool, str, int]:
    try:
        obj = json.loads(raw.decode("utf-8"))
        res = obj["chart"]["result"][0]
        ts = res.get("timestamp") or []
        closes = res["indicators"]["quote"][0].get("close") or []
        valid_n = sum(1 for c in closes if c is not None)
        if len(ts) < 250 or valid_n < 250:
            return False, f"TOO_FEW_POINTS:{valid_n}", valid_n
        return True, "OK", valid_n
    except Exception as exc:  # noqa: BLE001
        return False, f"INVALID_JSON:{exc}", 0


def validate_specialist_bytes(raw: bytes, kind: str) -> tuple[bool, str]:
    if len(raw) < 1024:
        return False, f"TOO_SMALL:{len(raw)}"
    if kind == "xlsx":
        # Some official servers (e.g., NY Fed GSCPI) serve legacy OLE2 .xls content under a .xlsx filename.
        if not (raw.startswith(b"PK\x03\x04") or raw.startswith(b"\xd0\xcf\x11\xe0")):
            return False, "BAD_XLSX_MAGIC"
        return True, "OK"
    if kind == "xls":
        if not raw.startswith(b"\xd0\xcf\x11\xe0"):
            return False, "BAD_XLS_MAGIC"
        return True, "OK"
    if kind == "csv":
        head = raw[:512].decode("utf-8", errors="ignore").lstrip().lower()
        if head.startswith("<!doctype html") or head.startswith("<html"):
            return False, "HTML_ERROR_PAGE"
        if "," not in head:
            return False, "NO_CSV_DELIMITERS"
        return True, "OK"
    return False, f"UNKNOWN_KIND:{kind}"


def atomic_write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_bytes(data)
    os.replace(tmp, path)


def refresh_yahoo() -> dict:
    YAHOO_DIR.mkdir(parents=True, exist_ok=True)
    manifest_path = YAHOO_DIR / "manifest.json"
    prev = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {}
    prev_series = prev.get("series", {})

    out_series: dict[str, dict] = {}
    ok_count = 0
    preserved_count = 0
    failed_no_archive: list[str] = []

    for key, sym in YAHOO_SYMBOLS.items():
        dst = YAHOO_DIR / f"{key}.json"
        encoded = urllib.parse.quote(sym, safe="")
        urls = [
            f"https://query1.finance.yahoo.com/v8/finance/chart/{encoded}?period1=946684800&period2=1900000000&interval=1d",
            f"https://query2.finance.yahoo.com/v8/finance/chart/{encoded}?period1=946684800&period2=1900000000&interval=1d",
        ]
        try:
            raw: bytes | None = None
            last_exc: Exception | None = None
            for u in urls:
                try:
                    cand = http_get_bytes(
                        u,
                        timeout=20,
                        retries=2,
                        referer=None,
                        user_agent=YAHOO_USER_AGENT,
                    )
                    valid, reason, n_pts = validate_yahoo_json(cand)
                    if not valid:
                        raise RuntimeError(reason)
                    raw = cand
                    break
                except Exception as exc:  # noqa: BLE001
                    last_exc = exc
            if raw is None:
                raise RuntimeError(str(last_exc or "ALL_YAHOO_ENDPOINTS_FAILED"))
            atomic_write(dst, raw)
            out_series[key] = {
                "symbol": sym,
                "status": "REFRESHED_LIVE",
                "points": n_pts,
                "bytes": len(raw),
                "sha256": sha256_bytes(raw),
            }
            ok_count += 1
            time.sleep(0.8)
        except Exception as exc:  # noqa: BLE001
            if dst.exists() and dst.stat().st_size > 1000:
                old_entry = dict(prev_series.get(key, {}))
                old_entry.update({
                    "symbol": sym,
                    "status": "PRESERVED_LAST_GOOD",
                    "bytes": dst.stat().st_size,
                    "sha256": sha256_file(dst),
                    "last_error": str(exc)[:180],
                })
                out_series[key] = old_entry
                preserved_count += 1
            else:
                out_series[key] = {
                    "symbol": sym,
                    "status": "FAILED_NO_ARCHIVE",
                    "last_error": str(exc)[:180],
                }
                failed_no_archive.append(key)

    manifest = {
        "fetched_at": utc_now_iso(),
        "refreshed_live": ok_count,
        "preserved_last_good": preserved_count,
        "failed_no_archive": failed_no_archive,
        "series": out_series,
    }
    atomic_write(manifest_path, (json.dumps(manifest, indent=2) + "\n").encode("utf-8"))
    return manifest


def resolve_latest_cpu_url() -> str:
    """Resolve the newest cpu_YYYY-MM.xlsx file in the official repo, falling back to CPU_PINNED_URL."""
    try:
        raw = http_get_bytes(
            CPU_CONTENTS_API,
            timeout=15,
            retries=1,
            user_agent=YAHOO_USER_AGENT,
        )
        items = json.loads(raw.decode("utf-8"))
        candidates: list[tuple[str, str]] = []
        if isinstance(items, list):
            for it in items:
                if not isinstance(it, dict):
                    continue
                name = str(it.get("name") or "")
                dl = str(it.get("download_url") or "")
                if re.fullmatch(r"cpu_\d{4}-\d{2}\.xlsx", name) and dl.startswith("https://"):
                    candidates.append((name, dl))
        if candidates:
            candidates.sort(key=lambda pair: pair[0])
            return candidates[-1][1]
    except Exception:  # noqa: BLE001
        pass
    return CPU_PINNED_URL


def refresh_specialists() -> dict:
    EXT_DIR.mkdir(parents=True, exist_ok=True)
    manifest_path = EXT_DIR / "manifest.json"
    out_files: dict[str, dict] = {}
    ok_count = 0
    preserved_count = 0
    failed_no_archive: list[str] = []

    for fname, url, kind in SPECIALIST_FILES:
        dst = EXT_DIR / fname
        if fname == "cpu_index.xlsx":
            url = resolve_latest_cpu_url()
        referer = None
        if "policyuncertainty.com" in url:
            referer = "https://www.policyuncertainty.com/"
        elif "newyorkfed.org" in url:
            referer = "https://www.newyorkfed.org/research/policy/gscpi"
        elif "frbsf.org" in url:
            referer = "https://www.frbsf.org/"
        try:
            raw = http_get_bytes(url, timeout=30, retries=2, referer=referer)
            valid, reason = validate_specialist_bytes(raw, kind)
            if not valid:
                raise RuntimeError(reason)
            atomic_write(dst, raw)
            out_files[fname] = {
                "url": url,
                "kind": kind,
                "status": "REFRESHED_LIVE",
                "bytes": len(raw),
                "sha256": sha256_bytes(raw),
            }
            ok_count += 1
        except Exception as exc:  # noqa: BLE001
            if dst.exists() and dst.stat().st_size > 1000:
                out_files[fname] = {
                    "url": url,
                    "kind": kind,
                    "status": "PRESERVED_LAST_GOOD",
                    "bytes": dst.stat().st_size,
                    "sha256": sha256_file(dst),
                    "last_error": str(exc)[:180],
                }
                preserved_count += 1
            else:
                out_files[fname] = {
                    "url": url,
                    "kind": kind,
                    "status": "FAILED_NO_ARCHIVE",
                    "last_error": str(exc)[:180],
                }
                failed_no_archive.append(fname)

    manifest = {
        "fetched_at": utc_now_iso(),
        "refreshed_live": ok_count,
        "preserved_last_good": preserved_count,
        "failed_no_archive": failed_no_archive,
        "files": out_files,
    }
    atomic_write(manifest_path, (json.dumps(manifest, indent=2) + "\n").encode("utf-8"))
    return manifest


def main() -> int:
    parser = argparse.ArgumentParser(description="Refresh free Yahoo benchmarks and external specialist files safely.")
    parser.add_argument("--only-yahoo", action="store_true")
    parser.add_argument("--only-specialists", action="store_true")
    args = parser.parse_args()

    do_yahoo = not args.only_specialists
    do_spec = not args.only_yahoo

    result: dict = {"executed_at": utc_now_iso()}
    hard_fail = False
    if do_yahoo:
        y_res = refresh_yahoo()
        result["yahoo_benchmarks"] = {
            "refreshed_live": y_res["refreshed_live"],
            "preserved_last_good": y_res["preserved_last_good"],
            "failed_no_archive": y_res["failed_no_archive"],
        }
        if y_res["failed_no_archive"]:
            hard_fail = True
    if do_spec:
        s_res = refresh_specialists()
        result["external_specialists"] = {
            "refreshed_live": s_res["refreshed_live"],
            "preserved_last_good": s_res["preserved_last_good"],
            "failed_no_archive": s_res["failed_no_archive"],
        }
        if s_res["failed_no_archive"]:
            hard_fail = True

    print(json.dumps(result, indent=2))
    return 1 if hard_fail else 0


if __name__ == "__main__":
    raise SystemExit(main())
