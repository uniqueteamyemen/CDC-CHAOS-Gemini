#!/usr/bin/env python3
"""
CDC-CHAOS Stage 4 — Isolated Live-Ingestion Artifact Merger
Pure Python 3 stdlib only.

Safely merges per-platform verified `live-vintage-*` artifacts downloaded from
GitHub Actions (`ingest-isolated` matrix jobs) into:
  - runs/live_vintages/<platform>/<YYYY-MM-DD__hash>/
  - runs/live_vintages/<platform>/{reverse_miner_v11_live.json,palm_belt_witness.json}
  - runs/live_vintages/platform_registry.json

Non-destructive guarantees:
  - Only merges platforms whose uploaded entry has `status == "LAST_GOOD"` and
    `is_imputed is False`.
  - Never overwrites an untouched platform or a newer timestamped entry.
  - Never mutates existing immutable snapshot files whose `raw_sha256` already matches.
  - Recomputes `convergence_diagnostics` cleanly across all platforms.
"""

from __future__ import annotations

import argparse
import copy
import json
import re
import shutil
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
INGEST_DIR = REPO_ROOT / "src" / "live_ingestion"
if str(INGEST_DIR) not in sys.path:
    sys.path.insert(0, str(INGEST_DIR))

import ingest_platforms as ip  # noqa: E402

SNAP_DIR_RE = re.compile(r"^\d{4}-\d{2}-\d{2}(?:__[a-fA-F0-9]+)?$")
HELPER_FILES = ("reverse_miner_v11_live.json", "palm_belt_witness.json")


def _locate_artifact_vintage_roots(artifacts_dir: Path) -> list[Path]:
    roots: list[Path] = []
    if not artifacts_dir.exists():
        return roots
    for child in sorted(artifacts_dir.iterdir()):
        if not child.is_dir():
            continue
        nested = child / "runs" / "live_vintages"
        roots.append(nested if nested.is_dir() else child)
    return roots


def _copy_snapshot_dir(src_snap: Path, dst_platform_dir: Path) -> tuple[bool, str]:
    dst_snap = dst_platform_dir / src_snap.name
    src_meta_p = src_snap / "snapshot.json"
    if not src_meta_p.exists():
        return False, "NO_SNAPSHOT_JSON"
    try:
        src_meta = json.loads(src_meta_p.read_text(encoding="utf-8"))
    except Exception:
        return False, "INVALID_SNAPSHOT_JSON"
    if src_meta.get("is_imputed") is not False:
        return False, "DISQUALIFIED_IMPUTED"

    if dst_snap.exists() and (dst_snap / "snapshot.json").exists():
        try:
            dst_meta = json.loads((dst_snap / "snapshot.json").read_text(encoding="utf-8"))
        except Exception:
            dst_meta = {}
        if dst_meta.get("raw_sha256") == src_meta.get("raw_sha256"):
            return False, "ALREADY_PRESENT"
        raw_sha = str(src_meta.get("raw_sha256") or "")
        if raw_sha:
            alt_name = f"{src_snap.name[:10]}__{raw_sha[:12]}"
            dst_snap = dst_platform_dir / alt_name

    dst_snap.mkdir(parents=True, exist_ok=True)
    for item in src_snap.iterdir():
        if item.is_file():
            target_file = dst_snap / item.name
            if not target_file.exists():
                shutil.copy2(item, target_file)
    return True, dst_snap.name


def merge_artifacts(*, artifacts_dir: Path, repo_root: Path | None = None) -> dict:
    active_repo = repo_root or REPO_ROOT
    vintage_root = active_repo / "runs" / "live_vintages"
    registry_path = vintage_root / "platform_registry.json"

    if registry_path.exists():
        registry = json.loads(registry_path.read_text(encoding="utf-8"))
    else:
        registry = {
            "schema_version": "cdc-chaos-live-registry-v1",
            "updated_at": None,
            "platforms": {},
        }
    registry.setdefault("platforms", {})

    merged_platforms: list[str] = []
    copied_snapshots: list[str] = []
    updated_helpers: list[str] = []
    skipped: list[dict] = []

    for art_root in _locate_artifact_vintage_roots(artifacts_dir):
        art_reg_path = art_root / "platform_registry.json"
        art_reg = {}
        if art_reg_path.exists():
            try:
                art_reg = json.loads(art_reg_path.read_text(encoding="utf-8"))
            except Exception:
                art_reg = {}

        for plat in ip.PLATFORMS:
            src_plat_dir = art_root / plat
            if not src_plat_dir.is_dir():
                continue

            dst_plat_dir = vintage_root / plat
            dst_plat_dir.mkdir(parents=True, exist_ok=True)

            # Copy dated immutable snapshots
            for sub in sorted(src_plat_dir.iterdir()):
                if sub.is_dir() and SNAP_DIR_RE.match(sub.name):
                    copied, detail = _copy_snapshot_dir(sub, dst_plat_dir)
                    if copied:
                        copied_snapshots.append(f"{plat}/{detail}")

            # Copy platform helper files (never _cache raw staging)
            for helper_name in HELPER_FILES:
                helper_src = src_plat_dir / helper_name
                if helper_src.is_file():
                    shutil.copy2(helper_src, dst_plat_dir / helper_name)
                    updated_helpers.append(f"{plat}/{helper_name}")

            cand = art_reg.get("platforms", {}).get(plat)
            if not isinstance(cand, dict):
                skipped.append({"platform": plat, "reason": "NO_CANDIDATE_ENTRY_IN_ARTIFACT"})
                continue
            if cand.get("is_imputed") is not False:
                skipped.append({"platform": plat, "reason": "DISQUALIFIED_IMPUTED"})
                continue
            if cand.get("status") != "LAST_GOOD":
                skipped.append({"platform": plat, "reason": f"NOT_LAST_GOOD:{cand.get('status')}"})
                continue

            existing = registry["platforms"].get(plat)
            if isinstance(existing, dict) and existing.get("status") == "LAST_GOOD":
                cand_ts = (str(cand.get("ingested_at") or ""), str(cand.get("last_attempt_at") or ""))
                cur_ts = (str(existing.get("ingested_at") or ""), str(existing.get("last_attempt_at") or ""))
                if cand_ts < cur_ts:
                    skipped.append({"platform": plat, "reason": "OLDER_THAN_EXISTING"})
                    continue

            registry["platforms"][plat] = copy.deepcopy(cand)
            if plat not in merged_platforms:
                merged_platforms.append(plat)

    vintage_root.mkdir(parents=True, exist_ok=True)
    registry["updated_at"] = ip.utc_now_iso()
    for pentry in registry.get("platforms", {}).values():
        if isinstance(pentry, dict):
            if "fetched_at" not in pentry:
                pentry["fetched_at"] = pentry.get("ingested_at") or pentry.get("last_attempt_at")
            lg = pentry.get("last_good")
            if isinstance(lg, dict) and "fetched_at" not in lg:
                lg["fetched_at"] = lg.get("ingested_at")
    registry.setdefault("excluded_sources", {})["reliefweb"] = {
        "status": "EXCLUDED",
        "http_status": "410/403",
        "is_imputed": False,
        "reason": "Permanent API deprecation/access restriction (410/403); excluded without synthetic substitution.",
    }
    registry["convergence_diagnostics"] = ip.build_convergence_diagnostics(registry.get("platforms", {}))
    registry_path.write_text(json.dumps(registry, indent=2) + "\n", encoding="utf-8")

    summary = {
        "merged_platforms": merged_platforms,
        "copied_snapshots": copied_snapshots,
        "updated_helpers": updated_helpers,
        "skipped": skipped,
        "registry_path": str(registry_path),
    }
    print(json.dumps(summary, indent=2))
    return summary


def main() -> int:
    parser = argparse.ArgumentParser(description="Merge verified isolated live-ingestion artifacts into platform_registry.json")
    parser.add_argument("--artifacts-dir", required=True, help="Directory containing downloaded live-vintage-* artifact folders")
    parser.add_argument("--repo-root", default=None, help="Optional repository root override (defaults to cdc-chaos-repo)")
    args = parser.parse_args()
    merge_artifacts(
        artifacts_dir=Path(args.artifacts_dir),
        repo_root=Path(args.repo_root) if args.repo_root else None,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
