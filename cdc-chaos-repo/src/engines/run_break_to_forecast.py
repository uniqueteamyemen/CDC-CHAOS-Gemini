#!/usr/bin/env python3
"""
CDC-CHAOS Unified Stage B — Break/Anomaly-Driven Live Forecast Pipeline
Pure Python 3 stdlib only (no external Python packages).

Connects Stage A (live NOAA/WB/FRED/NASA vintages + Co-Fracture + v1.1 breadth)
directly to Stage B (the approved physical forecast bridges + CLSD-01 conditional
downside/upside quantiles):
  1. Causal Relative Nino 3.4 (|anom| >= 0.5C Regime-Gated) -> WB Palm Oil (L=6, L=9)
  2. WB Urea -> Wheat, US HRW (L=9 Approved, L=6 Watchlist preserved explicitly)
  3. Conditional Risk Tail Overlay (D1 Operational Tail in QUIET and WATCH/ALARM;
     C2 remains strictly non-operational shadow telemetry)
  4. Stage 3 Live As-Of Gate + Source Provenance + Archive-Fallback Downgrade +
     Append-only Forward Predictions Log (runs/stage4/forward_predictions_log.jsonl)

Outputs:
  - runs/stage4/live_break_to_forecast.json
  - runs/stage4/LIVE_BREAK_TO_FORECAST.md
  - runs/stage4/forward_predictions_log.jsonl (append-only on clean passing live runs)
"""

from __future__ import annotations

import argparse
import datetime
import hashlib
import json
import math
import re
import shutil
import sys
import tempfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
ENSO_BRIDGE_DIR = REPO_ROOT / "src" / "bridges" / "enso_palm_oil"
POOL_DIR = REPO_ROOT / "src" / "bridges" / "structural_pool"
CLSD_DIR = REPO_ROOT / "src" / "bridges" / "clsd_01"
ENGINES_DIR = REPO_ROOT / "src" / "engines"
OUT_DIR = REPO_ROOT / "runs" / "stage4"

for d in (ENSO_BRIDGE_DIR, POOL_DIR, CLSD_DIR, ENGINES_DIR):
    sys.path.insert(0, str(d))

import run_bridge as rb  # noqa: E402
import verify_and_build_dashboard as vb  # noqa: E402
import break_anomaly_engine as ba  # noqa: E402

ARCHIVE_FALLBACK = REPO_ROOT / "data" / "archives" / "enso_palm_oil_2026_11"
VINTAGE_DIR_RE = re.compile(r"^(\d{4}-\d{2}-\d{2})(?:__[a-fA-F0-9]+)?$")
SHA256_RE = re.compile(r"^[a-fA-F0-9]{64}$")
ALLOWED_EPISTEMIC = {"verified", "hypothesis", "deferred", "rejected"}


def utc_now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def r2(v):
    return round(v, 2) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def parse_iso_dt(value: object) -> datetime.datetime | None:
    if not isinstance(value, str) or not value.strip():
        return None
    s = value.strip()
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    try:
        dt = datetime.datetime.fromisoformat(s)
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=datetime.timezone.utc)
    return dt.astimezone(datetime.timezone.utc)


def find_latest_live_dir(
    platform: str,
    required_files: list[str],
    vintage_root: Path | None = None,
) -> Path | None:
    base = (vintage_root or (REPO_ROOT / "runs" / "live_vintages")) / platform
    if not base.exists():
        return None
    candidates = [
        d for d in base.iterdir()
        if d.is_dir() and VINTAGE_DIR_RE.match(d.name)
    ]
    dirs = sorted(
        candidates,
        key=lambda d: (d.name[:10], d.stat().st_mtime),
        reverse=True,
    )
    for d in dirs:
        if all((d / name).exists() for name in required_files):
            return d
    return None


def load_live_pink_series_map(xlsx_path: Path, n_grid: int) -> dict[str, list[float | None]]:
    rows = rb.read_xlsx_sheet(xlsx_path, 1)
    hdr = [h.strip() for h in rows[4]]
    want = ["Palm oil", "Wheat, US HRW", "Maize", "Urea", "DAP"]
    col_idx = {name: hdr.index(name) for name in want}
    prices: dict[str, list[float | None]] = {name: [None] * n_grid for name in want}
    pat = re.compile(r"^(\d{4})M(\d{2})$")
    for r in rows:
        if not r:
            continue
        m = pat.match(str(r[0]).strip())
        if not m:
            continue
        idx = rb.ym_to_idx(int(m.group(1)), int(m.group(2)))
        if 0 <= idx < n_grid:
            for name, ci in col_idx.items():
                val = str(r[ci]).strip() if ci < len(r) else ""
                if val and val not in ("...", "nan", "NaN"):
                    try:
                        prices[name][idx] = float(val)
                    except ValueError:
                        pass
    return prices


def build_tail_spec(exp1_horizons: dict, lag_key: str, v11_stress_active: bool) -> dict:
    """
    Keep verified D1 as the operational tail reference in BOTH QUIET and WATCH/ALARM
    (D1 outperformed legacy Mode C in EXP1 Pinball Loss 0.03855 vs 0.03869).
    C2 stays strictly in shadow watchlist fields.
    """
    h = exp1_horizons.get(lag_key, {})
    models = h.get("models", {})
    d1 = models.get("D1", {})
    c2 = models.get("C2", {})
    c2_p90_raw = c2.get("p90_stress_pct") if c2.get("p90_stress_pct") is not None else c2.get("mean_p90_pct")
    if v11_stress_active:
        return {
            "conditional_tail_regime": "D1_OPERATIONAL_V11_STRESS_WATCH",
            "tail_basis": "EXP1_D1_OPERATIONAL_CONVERGENCE_WIN",
            "conditional_p10_pct": r2(d1.get("mean_p10_pct")),
            "conditional_p90_pct": r2(d1.get("mean_p90_pct")),
            "watchlist_c2_stress_p10_pct": r2(c2.get("p10_stress_pct")),
            "watchlist_c2_stress_p90_pct": r2(c2_p90_raw),
            "watchlist_c2_status": "WATCHLIST_NON_OPERATIONAL",
            "d1_baseline_p10_pct": r2(d1.get("mean_p10_pct")),
            "d1_baseline_p90_pct": r2(d1.get("mean_p90_pct")),
        }
    return {
        "conditional_tail_regime": "D1_BASELINE_QUIET",
        "tail_basis": "EXP1_D1_HISTORICAL_SAMPLE_MEAN",
        "conditional_p10_pct": r2(d1.get("mean_p10_pct")),
        "conditional_p90_pct": r2(d1.get("mean_p90_pct")),
        "watchlist_c2_stress_p10_pct": r2(c2.get("p10_stress_pct")),
        "watchlist_c2_stress_p90_pct": r2(c2_p90_raw),
        "watchlist_c2_status": "WATCHLIST_NON_OPERATIONAL",
        "d1_baseline_p10_pct": r2(d1.get("mean_p10_pct")),
        "d1_baseline_p90_pct": r2(d1.get("mean_p90_pct")),
    }


def build_wheat_tail_spec(exp4_horizons: dict, lag_key: str, v11_stress_active: bool) -> dict:
    """
    Expose EXP4's verified D1 unconditional quantiles on Urea -> Wheat_US_HRW
    (EXP4 rejected C1/C2/C3 for grains because D1 beat all conditional variants on Pinball loss).
    """
    h = exp4_horizons.get(lag_key, {})
    models = h.get("models", {})
    d1 = models.get("D1", {})
    return {
        "conditional_tail_regime": "D1_OPERATIONAL_V11_STRESS_WATCH" if v11_stress_active else "D1_BASELINE_QUIET",
        "tail_basis": "EXP4_WHEAT_D1_UNCONDITIONAL_WINNER",
        "conditional_p10_pct": r2(d1.get("mean_p10_pct")),
        "conditional_p90_pct": r2(d1.get("mean_p90_pct")),
        "c2_tail_status": "REJECTED_IN_EXP4_NON_OPERATIONAL",
        "d1_baseline_p10_pct": r2(d1.get("mean_p10_pct")),
        "d1_baseline_p90_pct": r2(d1.get("mean_p90_pct")),
    }


def validate_as_of_live_record(record: object) -> dict:
    """Python parity implementation of stage3_gate_engine.mjs validateAsOfRecord(mode='live')."""
    errors: list[str] = []
    if not isinstance(record, dict):
        return {"passed": False, "status": "FAIL", "errors": ["RECORD_NOT_OBJECT"]}

    required_strings = [
        "record_id",
        "source_id",
        "series_id",
        "geo_id",
        "reference_period",
        "unit",
        "vintage_id",
        "source_uri",
        "ingest_run_id",
    ]
    for key in required_strings:
        val = record.get(key)
        if not isinstance(val, str) or len(val.strip()) == 0:
            errors.append(f"MISSING_OR_EMPTY_{key.upper()}")

    val = record.get("value")
    if isinstance(val, bool) or not isinstance(val, (int, float, str)):
        errors.append("INVALID_VALUE_TYPE")
    elif isinstance(val, (int, float)) and not math.isfinite(float(val)):
        errors.append("NON_FINITE_VALUE")

    if record.get("is_imputed") is not False:
        errors.append("DISQUALIFIED_IMPUTED_OR_UNFLAGGED")

    raw_sha = record.get("raw_sha256")
    if not isinstance(raw_sha, str) or not SHA256_RE.match(raw_sha):
        errors.append("INVALID_RAW_SHA256")

    if record.get("epistemic_status") not in ALLOWED_EPISTEMIC:
        errors.append("INVALID_EPISTEMIC_STATUS")

    t = record.get("time")
    if not isinstance(t, dict):
        errors.append("MISSING_TIME_OBJECT")
        return {"passed": False, "status": "FAIL", "errors": errors}

    if not isinstance(t.get("reference_period"), str) or len(t.get("reference_period", "").strip()) == 0:
        errors.append("MISSING_TIME_REFERENCE_PERIOD")

    event_dt = parse_iso_dt(t.get("event_time"))
    pub_dt = parse_iso_dt(t.get("published_at"))
    first_dt = parse_iso_dt(t.get("first_seen_at"))
    ing_dt = parse_iso_dt(t.get("ingested_at"))
    dec_dt = parse_iso_dt(t.get("decision_time"))

    if event_dt is None:
        errors.append("INVALID_EVENT_TIME")
    if pub_dt is None:
        errors.append("INVALID_PUBLISHED_AT")
    if first_dt is None:
        errors.append("INVALID_FIRST_SEEN_AT")
    if ing_dt is None:
        errors.append("INVALID_INGESTED_AT")
    if dec_dt is None:
        errors.append("INVALID_DECISION_TIME")

    rev_raw = t.get("revised_at")
    rev_dt = None
    if rev_raw is not None:
        rev_dt = parse_iso_dt(rev_raw)
        if rev_dt is None:
            errors.append("INVALID_REVISED_AT")

    if all(x is not None for x in (event_dt, pub_dt, first_dt, ing_dt, dec_dt)):
        if event_dt > pub_dt:
            errors.append("TEMPORAL_VIOLATION_EVENT_AFTER_PUBLISHED")
        if pub_dt > first_dt:
            errors.append("TEMPORAL_VIOLATION_PUBLISHED_AFTER_FIRST_SEEN")
        if first_dt > ing_dt:
            errors.append("TEMPORAL_VIOLATION_FIRST_SEEN_AFTER_INGESTED")
        if pub_dt > dec_dt:
            errors.append("LOOKAHEAD_VIOLATION_PUBLISHED_AFTER_DECISION")
        if ing_dt > dec_dt:
            errors.append("LOOKAHEAD_VIOLATION_INGESTED_AFTER_DECISION")
        if rev_dt is not None:
            if rev_dt < pub_dt:
                errors.append("TEMPORAL_VIOLATION_REVISED_BEFORE_PUBLISHED")
            if rev_dt > dec_dt:
                errors.append("LOOKAHEAD_VIOLATION_REVISED_AFTER_DECISION")

    return {
        "passed": len(errors) == 0,
        "status": "PASS" if len(errors) == 0 else "FAIL",
        "errors": errors,
    }


def _read_snapshot_manifest(snap_dir: Path | None) -> dict | None:
    if snap_dir is None:
        return None
    snap_path = snap_dir / "snapshot.json"
    if not snap_path.exists():
        return None
    try:
        return json.loads(snap_path.read_text(encoding="utf-8"))
    except Exception:
        return None


def _month_to_event_iso(ym: str | None) -> str | None:
    if not isinstance(ym, str):
        return None
    m1 = re.match(r"^(\d{4})-(\d{2})$", ym.strip())
    if m1:
        return f"{m1.group(1)}-{m1.group(2)}-01T00:00:00Z"
    m2 = re.match(r"^(\d{4})M(\d{2})$", ym.strip())
    if m2:
        return f"{m2.group(1)}-{m2.group(2)}-01T00:00:00Z"
    m3 = re.match(r"^(\d{4}-\d{2}-\d{2})$", ym.strip())
    if m3:
        return f"{m3.group(1)}T00:00:00Z"
    return None


def evaluate_stage3_live_gate(
    *,
    decision_time: str,
    as_of_ym: str,
    rel_now: float | None,
    palm_spot: float | None,
    v11_breadth: int | None,
    v11_as_of: str | None,
    noaa_dir: Path | None,
    wb_dir: Path | None,
    fred_dir: Path | None,
    registry: dict | None,
) -> dict:
    platforms_reg = (registry or {}).get("platforms", {}) if isinstance(registry, dict) else {}
    stale_platforms = sorted(
        p for p, entry in platforms_reg.items()
        if isinstance(entry, dict) and entry.get("status") == "STALE"
    )
    failed_platforms = sorted(
        p for p, entry in platforms_reg.items()
        if isinstance(entry, dict) and entry.get("status") == "FAILED"
    )

    archive_fallback_sources: list[str] = []
    if noaa_dir is None:
        archive_fallback_sources.append("noaa_cpc")
    if wb_dir is None:
        archive_fallback_sources.append("wb_pink_sheet")
    if fred_dir is None:
        archive_fallback_sources.append("fred")
    archive_fallback_used = len(archive_fallback_sources) > 0

    noaa_man = _read_snapshot_manifest(noaa_dir)
    wb_man = _read_snapshot_manifest(wb_dir)
    fred_man = _read_snapshot_manifest(fred_dir)

    def _build_record(
        platform: str,
        snap_dir: Path | None,
        man: dict | None,
        series_id: str,
        geo_id: str,
        ref_period: str,
        unit: str,
        value: object,
        fallback_uri: str,
    ) -> tuple[dict | None, list[str]]:
        if snap_dir is None:
            return None, ["ARCHIVE_FALLBACK_ACTIVE"]
        if man is None:
            return None, ["MISSING_SNAPSHOT_MANIFEST"]
        reading = man.get("reading", {}) if isinstance(man.get("reading"), dict) else {}
        source_uri = str(
            man.get("resolved_url")
            or (man.get("source_urls") or {}).get("detrend.nino34.ascii.txt")
            or fallback_uri
        )
        event_iso = _month_to_event_iso(ref_period) or _month_to_event_iso(as_of_ym)
        published_at = man.get("published_at")
        first_seen_at = man.get("fetched_at") or man.get("ingested_at")
        ingested_at = man.get("ingested_at")
        record = {
            "record_id": f"stage3:{platform}:{ref_period}:{str(man.get('raw_sha256') or '')[:10]}",
            "source_id": platform,
            "series_id": series_id,
            "geo_id": geo_id,
            "reference_period": ref_period,
            "unit": unit,
            "value": value,
            "vintage_id": man.get("vintage_id"),
            "raw_sha256": man.get("raw_sha256"),
            "is_imputed": man.get("is_imputed"),
            "epistemic_status": "verified" if man.get("status") == "LAST_GOOD" else "hypothesis",
            "source_uri": source_uri,
            "ingest_run_id": str(man.get("vintage_id") or f"run-{platform}-{ref_period}"),
            "time": {
                "reference_period": ref_period,
                "event_time": event_iso,
                "published_at": published_at,
                "first_seen_at": first_seen_at,
                "ingested_at": ingested_at,
                "decision_time": decision_time,
                "revised_at": man.get("reconstructed_at"),
            },
        }
        return record, []

    noaa_ref = str((noaa_man or {}).get("reading", {}).get("latest_nino34_ym") or as_of_ym)
    wb_ref = str((wb_man or {}).get("reading", {}).get("latest_reference_period") or as_of_ym)
    fred_ref = str(
        v11_as_of
        or (fred_man or {}).get("reading", {}).get("reverse_miner_v11_latest", {}).get("date")
        or as_of_ym
    )

    specs = [
        (
            "noaa_cpc",
            noaa_dir,
            noaa_man,
            "REL_NINO34_CAUSAL",
            "NINO34_TROPICAL_PACIFIC",
            noaa_ref,
            "degC",
            round(rel_now, 4) if rel_now is not None else None,
            "https://www.cpc.ncep.noaa.gov/data/indices/",
        ),
        (
            "wb_pink_sheet",
            wb_dir,
            wb_man,
            "WB_PINK_PALM_OIL",
            "GLOBAL",
            wb_ref,
            "USD/mt",
            palm_spot,
            "https://www.worldbank.org/en/research/commodity-markets",
        ),
        (
            "fred",
            fred_dir,
            fred_man,
            "REVERSE_MINER_V11_BREADTH",
            "US_GLOBAL_FINANCIAL",
            fred_ref,
            "layers_of_8",
            v11_breadth,
            "https://fred.stlouisfed.org/",
        ),
    ]

    per_source: dict[str, dict] = {}
    validated_records: dict[str, dict] = {}
    provenance: dict[str, dict] = {}

    for plat, sdir, man, sid, gid, ref_p, unit, val, uri in specs:
        rec, pre_errs = _build_record(plat, sdir, man, sid, gid, ref_p, unit, val, uri)
        if pre_errs:
            per_source[plat] = {
                "passed": False,
                "status": "FAIL",
                "errors": pre_errs,
                "vintage_id": man.get("vintage_id") if man else None,
                "raw_sha256": man.get("raw_sha256") if man else None,
            }
        else:
            assert rec is not None
            res = validate_as_of_live_record(rec)
            if plat in failed_platforms and "PLATFORM_REGISTRY_FAILED" not in res["errors"]:
                res["errors"].append("PLATFORM_REGISTRY_FAILED")
                res["passed"] = False
                res["status"] = "FAIL"
            per_source[plat] = {
                **res,
                "vintage_id": rec.get("vintage_id"),
                "raw_sha256": rec.get("raw_sha256"),
                "ingested_at": rec["time"]["ingested_at"],
                "published_at": rec["time"]["published_at"],
            }
            validated_records[plat] = rec

        provenance[plat] = {
            "source_dir": (
                str(sdir.relative_to(REPO_ROOT))
                if sdir and sdir.is_relative_to(REPO_ROOT)
                else str(sdir)
                if sdir
                else str(ARCHIVE_FALLBACK.relative_to(REPO_ROOT))
            ),
            "vintage_id": man.get("vintage_id") if man else None,
            "raw_sha256": man.get("raw_sha256") if man else None,
            "published_at": man.get("published_at") if man else None,
            "ingested_at": man.get("ingested_at") if man else None,
            "is_imputed": man.get("is_imputed") if man else False,
            "archive_fallback": sdir is None,
        }

    all_sources_passed = all(v["passed"] for v in per_source.values())
    gate_passed = bool(all_sources_passed and not archive_fallback_used)

    digest_payload = {
        plat: {
            "vintage_id": provenance[plat]["vintage_id"],
            "raw_sha256": provenance[plat]["raw_sha256"],
            "source_dir": provenance[plat]["source_dir"],
        }
        for plat in ("noaa_cpc", "wb_pink_sheet", "fred")
    }
    input_vintages_sha256 = hashlib.sha256(
        json.dumps(digest_payload, sort_keys=True).encode("utf-8")
    ).hexdigest()

    return {
        "passed": gate_passed,
        "status": "PASS" if gate_passed else ("DEGRADED_ARCHIVE_FALLBACK" if archive_fallback_used else "BLOCKED_STAGE3_GATE"),
        "mode": "live",
        "decision_time": decision_time,
        "archive_fallback_used": archive_fallback_used,
        "archive_fallback_sources": archive_fallback_sources,
        "stale_platforms": stale_platforms,
        "failed_platforms": failed_platforms,
        "input_vintages_sha256": input_vintages_sha256,
        "per_source": per_source,
        "provenance": provenance,
        "validated_records": validated_records,
    }


def append_forward_prediction_log(
    payload: dict,
    log_path: Path | None = None,
) -> dict:
    """
    Append an immutable forward-prediction record ONLY when:
      1. stage3_gate_audit.passed is True
      2. stage3_gate_audit.archive_fallback_used is False
      3. payload.is_imputed is False
    Deduplicates on (decision_window, input_vintages_sha256). Never overwrites prior rows.
    """
    target = log_path or (OUT_DIR / "forward_predictions_log.jsonl")
    display_path = str(target.relative_to(REPO_ROOT)) if target.is_relative_to(REPO_ROOT) else str(target)
    audit = payload.get("stage3_gate_audit", {})
    if payload.get("is_imputed") is not False:
        return {"appended": False, "reason": "IMPUTED_DISQUALIFIED", "log_path": display_path}
    if not audit.get("passed"):
        return {"appended": False, "reason": "STAGE3_GATE_NOT_PASSED", "log_path": display_path}
    if audit.get("archive_fallback_used"):
        return {"appended": False, "reason": "ARCHIVE_FALLBACK_DISQUALIFIED", "log_path": display_path}
    core_stale = sorted(
        p for p in (audit.get("stale_platforms") or [])
        if p in ("noaa_cpc", "wb_pink_sheet", "fred")
    )
    if core_stale:
        return {
            "appended": False,
            "reason": "CORE_PLATFORM_STALE_DISQUALIFIED",
            "stale_core_platforms": core_stale,
            "log_path": display_path,
        }

    decision_window = payload.get("decision_window")
    input_sha = audit.get("input_vintages_sha256")
    if not isinstance(decision_window, str) or not decision_window or not isinstance(input_sha, str) or not input_sha:
        return {"appended": False, "reason": "MISSING_DEDUP_KEY", "log_path": display_path}

    existing_keys: set[tuple[str, str]] = set()
    if target.exists():
        for raw_line in target.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line:
                continue
            try:
                obj = json.loads(line)
                dw = obj.get("decision_window")
                sha = obj.get("input_vintages_sha256")
                if isinstance(dw, str) and isinstance(sha, str):
                    existing_keys.add((dw, sha))
            except json.JSONDecodeError:
                continue

    dedup_key = (decision_window, input_sha)
    if dedup_key in existing_keys:
        return {
            "appended": False,
            "reason": "DUPLICATE_ENTRY",
            "entry_count": len(existing_keys),
            "log_path": display_path,
        }

    s1 = payload.get("stage1_break_and_anomaly_discovery", {})
    s2 = payload.get("stage2_conditional_forecasts", [])
    palm = s2[0] if len(s2) > 0 else {}
    wheat = s2[1] if len(s2) > 1 else {}

    entry = {
        "schema_version": "cdc-chaos-forward-prediction-log-v1",
        "logged_at": utc_now_iso(),
        "generated_at": payload.get("generated_at"),
        "as_of_reference_period": payload.get("as_of_reference_period"),
        "decision_window": decision_window,
        "input_vintages_sha256": input_sha,
        "is_imputed": False,
        "stage3_gate_passed": True,
        "archive_fallback_used": False,
        "trigger_mode": s1.get("trigger_mode"),
        "v11_state": s1.get("v11_state"),
        "v11_breadth": s1.get("v11_breadth"),
        "climate_rel_nino34_C": s1.get("climate_rel_nino34_C"),
        "live_sources_used": payload.get("live_sources_used"),
        "palm_oil": {
            "status": palm.get("status"),
            "spot_usd_mt": palm.get("spot_usd_mt"),
            "L6": palm.get("L6"),
            "L9": palm.get("L9"),
        },
        "wheat_us_hrw": {
            "status": wheat.get("status"),
            "stage3_status": wheat.get("stage3_status"),
            "spot_usd_mt": wheat.get("spot_usd_mt"),
            "driver_spot_usd_mt": wheat.get("driver_spot_usd_mt"),
            "L6_status": wheat.get("L6_status"),
            "L9_status": wheat.get("L9_status"),
            "L6": wheat.get("L6"),
            "L9": wheat.get("L9"),
        },
    }

    target.parent.mkdir(parents=True, exist_ok=True)
    needs_leading_newline = False
    if target.exists() and target.stat().st_size > 0:
        with target.open("rb") as rfh:
            rfh.seek(-1, 2)
            needs_leading_newline = rfh.read(1) != b"\n"
    with target.open("a", encoding="utf-8") as fh:
        if needs_leading_newline:
            fh.write("\n")
        fh.write(json.dumps(entry, ensure_ascii=False) + "\n")

    return {
        "appended": True,
        "reason": "LOGGED",
        "entry_count": len(existing_keys) + 1,
        "log_path": display_path,
    }


def run_pipeline(
    *,
    v11_state_override: str | None = None,
    vintage_root: Path | None = None,
    out_dir: Path | None = None,
    log_path: Path | None = None,
    registry_path: Path | None = None,
    skip_stage_a_refresh: bool = False,
) -> dict:
    active_out_dir = out_dir or OUT_DIR
    active_vintage_root = vintage_root or (REPO_ROOT / "runs" / "live_vintages")
    active_registry_path = registry_path or (active_vintage_root / "platform_registry.json")

    if not skip_stage_a_refresh:
        ba.main()
    break_path = OUT_DIR / "break_anomaly_live.json"
    break_state = json.loads(break_path.read_text(encoding="utf-8"))

    noaa_dir = find_latest_live_dir("noaa_cpc", ["detrend.nino34.ascii.txt", "oni.ascii.txt", "RONI.ascii.txt"], active_vintage_root)
    wb_dir = find_latest_live_dir("wb_pink_sheet", ["CMO-Historical-Data-Monthly.xlsx"], active_vintage_root)
    fred_dir = find_latest_live_dir("fred", ["fred_DCOILBRENTEU.csv", "fred_VIXCLS.csv", "fred_T10Y2Y.csv", "fred_BAA10Y.csv", "fred_NFCI.csv", "fred_ICSA.csv"], active_vintage_root)

    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        for name in ("detrend.nino34.ascii.txt", "oni.ascii.txt", "RONI.ascii.txt"):
            src = (noaa_dir / name) if noaa_dir else (ARCHIVE_FALLBACK / name)
            shutil.copy2(src, tmp_dir / name)
        xlsx_src = (wb_dir / "CMO-Historical-Data-Monthly.xlsx") if wb_dir else (ARCHIVE_FALLBACK / "CMO-Historical-Data-Monthly.xlsx")
        shutil.copy2(xlsx_src, tmp_dir / "CMO-Historical-Data-Monthly.xlsx")

        pink, n_grid = rb.load_pink_sheet(tmp_dir)
        oni_map = rb.load_oni_roni(tmp_dir, "oni.ascii.txt")
        roni_map = rb.load_oni_roni(tmp_dir, "RONI.ascii.txt")
        enso_rel, enso_exp, nino_total = rb.load_causal_relative_nino34(tmp_dir, n_grid, oni_map, roni_map)
        prices_map = load_live_pink_series_map(tmp_dir / "CMO-Historical-Data-Monthly.xlsx", n_grid)

        latest_idx = n_grid - 1
        y_asof, m_asof = rb.idx_to_ym(latest_idx)
        as_of_ym = f"{y_asof}-{m_asof:02d}"
        entry_y, entry_m = rb.idx_to_ym(latest_idx + 1)
        decision_ym = f"{entry_y}-{entry_m:02d}"

        rel_now = enso_rel[latest_idx][0]
        exp_now = enso_exp[latest_idx][0]
        tot_now = nino_total.get((y_asof, m_asof))
        climate_gate_active = rel_now is not None and abs(rel_now) >= 0.5

        palm_fc_l6 = rb.live_forecast(pink["Palm_oil"], enso_rel, latest_idx, 6, 0.5)
        palm_fc_l9 = rb.live_forecast(pink["Palm_oil"], enso_rel, latest_idx, 9, 0.5)

        wheat_fc_l6 = vb.live_forecast_fert(prices_map, n_grid, "Urea", "Wheat, US HRW", 6)
        wheat_fc_l9 = vb.live_forecast_fert(prices_map, n_grid, "Urea", "Wheat, US HRW", 9)

        palm_spot = pink["Palm_oil"][latest_idx]
        wheat_spot = prices_map["Wheat, US HRW"][latest_idx]
        urea_spot = prices_map["Urea"][latest_idx]

    cf = break_state.get("financial_co_fracture", {})
    v11 = break_state.get("financial_v11_breadth", {})
    trig = break_state.get("unified_trigger_summary", {})
    quiet_tel = break_state.get("co_fracture_quiet_telemetry", {})

    # Operational tail overlay is gated EXCLUSIVELY by backtested v1.1 (WATCH/ALARM)
    v11_state = str(v11_state_override or v11.get("state") or "QUIET")
    v11_stress_active = v11_state in ("WATCH", "ALARM")
    rec_mode = (
        "CLSD_STRESS_TAIL_AND_CLIMATE_FORECAST"
        if (v11_stress_active and climate_gate_active)
        else "CLIMATE_BREAK_FORECAST_ACTIVE"
        if climate_gate_active
        else "FINANCIAL_STRESS_WATCH"
        if v11_stress_active
        else "BASELINE_CALM"
    )

    exp1_path = OUT_DIR / "diagnostics" / "exp1_clsd01_mode_c_repair.json"
    exp1 = json.loads(exp1_path.read_text(encoding="utf-8")) if exp1_path.exists() else {}
    exp1_horizons = exp1.get("horizons", {})

    exp4_path = OUT_DIR / "diagnostics" / "exp4_wheat_mode_c.json"
    exp4 = json.loads(exp4_path.read_text(encoding="utf-8")) if exp4_path.exists() else {}
    exp4_horizons = exp4.get("horizons", {})

    tail_l6 = build_tail_spec(exp1_horizons, "L6", v11_stress_active)
    tail_l9 = build_tail_spec(exp1_horizons, "L9", v11_stress_active)
    wheat_tail_l6 = build_wheat_tail_spec(exp4_horizons, "L6", v11_stress_active)
    wheat_tail_l9 = build_wheat_tail_spec(exp4_horizons, "L9", v11_stress_active)

    registry = None
    if active_registry_path.exists():
        try:
            registry = json.loads(active_registry_path.read_text(encoding="utf-8"))
        except Exception:
            registry = None

    decision_time = utc_now_iso()
    stage3_audit = evaluate_stage3_live_gate(
        decision_time=decision_time,
        as_of_ym=as_of_ym,
        rel_now=rel_now,
        palm_spot=palm_spot,
        v11_breadth=v11.get("breadth"),
        v11_as_of=v11.get("as_of"),
        noaa_dir=noaa_dir,
        wb_dir=wb_dir,
        fred_dir=fred_dir,
        registry=registry,
    )

    prov = stage3_audit["provenance"]
    stage3_ok = stage3_audit["passed"]
    archive_used = stage3_audit["archive_fallback_used"]

    if archive_used:
        palm_status = "DEGRADED_ARCHIVE_FALLBACK"
        wheat_status = "DEGRADED_ARCHIVE_FALLBACK"
        wheat_stage3_status = "DEGRADED_ARCHIVE_FALLBACK"
    elif not stage3_ok:
        palm_status = "BLOCKED_STAGE3_GATE"
        wheat_status = "BLOCKED_STAGE3_GATE"
        wheat_stage3_status = "BLOCKED_STAGE3_GATE"
    else:
        palm_status = "APPROVED_ACTIVE" if climate_gate_active else "APPROVED_BASELINE_HOLD"
        wheat_status = "APPROVED_ACTIVE"
        wheat_stage3_status = "PASS"

    payload = {
        "schema_version": "cdc-chaos-live-break-to-forecast-v3",
        "generated_at": decision_time,
        "is_imputed": False,
        "live_sources_used": {
            "noaa_cpc": prov["noaa_cpc"],
            "wb_pink_sheet": prov["wb_pink_sheet"],
            "fred_yahoo": prov["fred"],
        },
        "stage3_gate_audit": stage3_audit,
        "as_of_reference_period": as_of_ym,
        "decision_window": decision_ym,
        "stage1_break_and_anomaly_discovery": {
            "financial_co_fracture_as_of": cf.get("as_of"),
            "co_fracture_now": cf.get("co_fracture_now"),
            "tension_now": cf.get("tension_now"),
            "co_fracture_regime": cf.get("regime"),
            "co_fracture_telemetry_status": trig.get("co_fracture_telemetry_status", "UNBACKTESTED_LOCAL_TENSION"),
            "co_fracture_overrides_forecast_tails": False,
            "co_fracture_telemetry_vs_v11_quiet": quiet_tel,
            "tension_columns": cf.get("tension_columns", []),
            "active_break_columns": cf.get("active_break_columns", []),
            "v11_as_of": v11.get("as_of"),
            "v11_state": v11_state,
            "v11_breadth": v11.get("breadth"),
            "tail_gate_active": v11_stress_active,
            "climate_rel_nino34_C": round(rel_now, 4) if rel_now is not None else None,
            "climate_raw_exp_anom_C": round(exp_now, 4) if exp_now is not None else None,
            "climate_nino34_total_C": round(tot_now, 2) if tot_now is not None else None,
            "climate_break_gate_active": climate_gate_active,
            "trigger_mode": rec_mode,
        },
        "stage2_conditional_forecasts": [
            {
                "bridge_id": "ENSO_NINO34_TO_WB_PALM_OIL",
                "target": "Palm oil",
                "spot_usd_mt": palm_spot,
                "status": palm_status,
                "stage3_status": "PASS" if stage3_ok else stage3_audit["status"],
                "gate_trigger": f"Causal Rel Nino 3.4 = {rel_now:+.3f}C (|anom| >= 0.5C)" if rel_now is not None else "inactive",
                "L6": {
                    "target_month": palm_fc_l6.get("target_month"),
                    "baseline_pct": r2(palm_fc_l6.get("baseline_seasonal_ar_mom", {}).get("pct_change")),
                    "causal_linear_pct": r2(palm_fc_l6.get("causal_linear_forecast", {}).get("pct_change")),
                    "prob_up": r2(palm_fc_l6.get("causal_linear_forecast", {}).get("prob_up")),
                    "analog_median_pct": r2(palm_fc_l6.get("empirical_analog_band", {}).get("median_pct")),
                    "analog_iqr_p25_pct": r2(palm_fc_l6.get("empirical_analog_band", {}).get("iqr_p25_pct")),
                    "analog_iqr_p75_pct": r2(palm_fc_l6.get("empirical_analog_band", {}).get("iqr_p75_pct")),
                    **tail_l6,
                },
                "L9": {
                    "target_month": palm_fc_l9.get("target_month"),
                    "baseline_pct": r2(palm_fc_l9.get("baseline_seasonal_ar_mom", {}).get("pct_change")),
                    "causal_linear_pct": r2(palm_fc_l9.get("causal_linear_forecast", {}).get("pct_change")),
                    "prob_up": r2(palm_fc_l9.get("causal_linear_forecast", {}).get("prob_up")),
                    "analog_median_pct": r2(palm_fc_l9.get("empirical_analog_band", {}).get("median_pct")),
                    "analog_iqr_p25_pct": r2(palm_fc_l9.get("empirical_analog_band", {}).get("iqr_p25_pct")),
                    "analog_iqr_p75_pct": r2(palm_fc_l9.get("empirical_analog_band", {}).get("iqr_p75_pct")),
                    **tail_l9,
                },
            },
            {
                "bridge_id": "WB_UREA_TO_WB_WHEAT_US_HRW",
                "target": "Wheat, US HRW",
                "driver_spot_usd_mt": urea_spot,
                "spot_usd_mt": wheat_spot,
                "status": wheat_status,
                "stage3_status": wheat_stage3_status,
                "L9_status": "Approved",
                "L6_status": "Watchlist",
                "L6": {
                    "target_month": wheat_fc_l6.get("target_month"),
                    "governance_note": "L6 Watchlist on common post-2001 CLSD window (no promotion without L9 confirmation)",
                    "baseline_pct": r2(wheat_fc_l6.get("baseline_seasonal_ar_mom", {}).get("pct_change")),
                    "causal_linear_pct": r2(wheat_fc_l6.get("causal_linear_forecast", {}).get("pct_change")),
                    "prob_up": r2(wheat_fc_l6.get("causal_linear_forecast", {}).get("prob_up")),
                    **wheat_tail_l6,
                },
                "L9": {
                    "target_month": wheat_fc_l9.get("target_month"),
                    "governance_note": "L9 Approved under Pivotal CW+DM HAC and CLSD-01 Mode C (D1 operational tail)",
                    "baseline_pct": r2(wheat_fc_l9.get("baseline_seasonal_ar_mom", {}).get("pct_change")),
                    "causal_linear_pct": r2(wheat_fc_l9.get("causal_linear_forecast", {}).get("pct_change")),
                    "prob_up": r2(wheat_fc_l9.get("causal_linear_forecast", {}).get("prob_up")),
                    "analog_median_pct": r2(wheat_fc_l9.get("empirical_analog_band", {}).get("median_pct")),
                    **wheat_tail_l9,
                },
            },
        ],
    }

    log_result = append_forward_prediction_log(
        payload,
        log_path=log_path or (active_out_dir / "forward_predictions_log.jsonl"),
    )
    payload["forward_prediction_log"] = log_result

    active_out_dir.mkdir(parents=True, exist_ok=True)
    (active_out_dir / "live_break_to_forecast.json").write_text(
        json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )

    palm_b = payload["stage2_conditional_forecasts"][0]
    wheat_b = payload["stage2_conditional_forecasts"][1]
    md = "\n".join(
        [
            "# CDC-CHAOS Live Break-to-Forecast Pipeline",
            f"Generated: {payload['generated_at']} · As-Of: `{as_of_ym}` · Entry: `{decision_ym}` (`is_imputed=false`)",
            f"- Stage 3 Live Gate: **{stage3_audit['status']}** (`passed={stage3_audit['passed']}`, `archive_fallback={archive_used}`, `stale={stage3_audit['stale_platforms']}`, `sha={stage3_audit['input_vintages_sha256'][:12]}`)",
            f"- Stage 1 Financial Breadth v1.1 (Operational Tail Gate): **{v11_state}** (`{v11.get('breadth')}/8`, `tail_gate_active={v11_stress_active}`)",
            f"- Stage 1 Financial Co-Fracture Telemetry (`{trig.get('co_fracture_telemetry_status')}` — non-gating): **{cf.get('regime')}** (`cf={cf.get('co_fracture_now')}`, `tension={cf.get('tension_now')}`; during v1.1 QUIET: `{quiet_tel.get('co_fracture_or_tension_pct_of_quiet_days')}%` days / `{quiet_tel.get('co_fracture_or_tension_episodes_per_quiet_year')} ep/quiet-yr`)",
            f"- Stage 1 Climate Break: Causal Rel Niño 3.4 = `{payload['stage1_break_and_anomaly_discovery']['climate_rel_nino34_C']}°C` (`gate={climate_gate_active}` · mode=`{rec_mode}`)",
            f"- Stage 2 `Palm_oil` (`${palm_spot}/mt`, status=`{palm_b['status']}`): L6 `{palm_b['L6']['causal_linear_pct']}%` (baseline `{palm_b['L6']['baseline_pct']}%`, IQR `[{palm_b['L6']['analog_iqr_p25_pct']}..{palm_b['L6']['analog_iqr_p75_pct']}%]`, tail `{palm_b['L6']['conditional_tail_regime']}` hist-mean P10 `{palm_b['L6']['conditional_p10_pct']}%` / C2 Watchlist `{palm_b['L6']['watchlist_c2_stress_p10_pct']}%`) | L9 `{palm_b['L9']['causal_linear_pct']}%` (`{palm_b['L9']['conditional_tail_regime']}` hist-mean P10 `{palm_b['L9']['conditional_p10_pct']}%`)",
            f"- Stage 2 `Wheat, US HRW` (`${wheat_spot}/mt`, Urea `${urea_spot}/mt`, status=`{wheat_b['status']}`): L9 (Approved) `{wheat_b['L9']['causal_linear_pct']}%` vs baseline `{wheat_b['L9']['baseline_pct']}%` | L6 (Watchlist) `{wheat_b['L6']['causal_linear_pct']}%`",
            f"- Forward Prediction Log: `{log_result.get('reason')}` (`entry_count={log_result.get('entry_count')}`)",
        ]
    )
    (active_out_dir / "LIVE_BREAK_TO_FORECAST.md").write_text(md + "\n", encoding="utf-8")
    print(
        f"[break_to_forecast] as_of={as_of_ym} stage3={stage3_audit['status']} mode={rec_mode} "
        f"palm_L6={palm_b['L6']['causal_linear_pct']}% ({palm_b['L6']['conditional_tail_regime']} P10={palm_b['L6']['conditional_p10_pct']}%) "
        f"palm_L9={palm_b['L9']['causal_linear_pct']}% (P10={palm_b['L9']['conditional_p10_pct']}%) "
        f"wheat_L9={wheat_b['L9']['causal_linear_pct']}% fwd_log={log_result.get('reason')}"
    )
    return payload


def main() -> int:
    parser = argparse.ArgumentParser(description="CDC-CHAOS Unified Stage B Live Forecast Pipeline")
    parser.add_argument("--v11-state", default=None, choices=["QUIET", "WATCH", "ALARM"], help="Optional v1.1 state override for testing.")
    parser.add_argument("--out-dir", default=None, help="Optional output directory (defaults to runs/stage4).")
    parser.add_argument("--log-path", default=None, help="Optional forward_predictions_log.jsonl path.")
    args = parser.parse_args()
    run_pipeline(
        v11_state_override=args.v11_state,
        out_dir=Path(args.out_dir) if args.out_dir else None,
        log_path=Path(args.log_path) if args.log_path else None,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
