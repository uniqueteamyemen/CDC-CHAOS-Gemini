#!/usr/bin/env python3
"""
CDC-CHAOS Unified Stage 4 Experiment Orchestrator
Pure Python 3 stdlib only.

Routes `experiment_target` from `stage4-heavy-experiments.yml` (or local CLI)
directly through the canonical repo engines, Stage 3 receipts, empirical `D3`
maturation scorer, and contract test suites, emitting `runs/stage4/run_manifest.json`.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
ADR_RE = re.compile(r"^ADR-\d{4}$")

EXPERIMENT_TARGETS = [
    "ENSO_PALM_OIL_MAXSTAT_1000",
    "STRUCTURAL_POOL_PIVOTAL_HAC",
    "CLSD_01_AND_DIAGNOSTICS",
    "FORWARD_D3_MATURATION",
    "ALL_STAGE4_HEAVY_REPLAY",
]


def _run_step(
    label: str,
    cmd: list[str],
    executed: list[dict],
    cwd: Path = REPO_ROOT,
) -> str:
    s0 = time.time()
    print(f"\n=== [{label}] Running: {' '.join(cmd)} ===", flush=True)
    proc = subprocess.run(cmd, cwd=str(cwd), capture_output=True, text=True)
    dt = round(time.time() - s0, 2)
    if proc.stdout:
        print(proc.stdout[-3000:], flush=True)
    if proc.stderr:
        print(proc.stderr[-1500:], file=sys.stderr, flush=True)
    if proc.returncode != 0:
        raise SystemExit(f"Step '{label}' failed with exit code {proc.returncode}")
    executed.append(
        {
            "step": label,
            "cmd": " ".join(cmd),
            "elapsed_sec": dt,
            "exit_code": proc.returncode,
        }
    )
    return proc.stdout.strip()


def run_experiment(
    *,
    target: str,
    adr_id: str,
    run_id: str | None = None,
    actor: str | None = None,
    sha: str | None = None,
    out_dir: Path | None = None,
    replay_dir: Path | None = None,
) -> dict:
    if target not in EXPERIMENT_TARGETS:
        raise ValueError(f"Unsupported experiment_target: {target}")
    if not ADR_RE.match(adr_id):
        raise ValueError(f"Invalid adr_id format (expected ADR-XXXX): {adr_id}")

    active_out_dir = out_dir or (REPO_ROOT / "runs" / "stage4")
    active_replay_dir = replay_dir or Path("/tmp/stage4_replay")
    active_out_dir.mkdir(parents=True, exist_ok=True)
    active_replay_dir.mkdir(parents=True, exist_ok=True)

    started_at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    t0 = time.time()
    executed: list[dict] = []
    metrics: dict = {}

    _run_step(
        "stage3_bridge_receipts",
        ["node", "src/bridges/enso_palm_oil/verify_stage3_gates.mjs"],
        executed,
    )

    if target in ("ENSO_PALM_OIL_MAXSTAT_1000", "ALL_STAGE4_HEAVY_REPLAY"):
        enso_replay = active_replay_dir / "enso_palm_oil"
        enso_replay.mkdir(parents=True, exist_ok=True)
        out = _run_step(
            "enso_palm_oil_1000_rep_maxstat",
            ["python3", "src/bridges/enso_palm_oil/run_bridge.py", "--out-dir", str(enso_replay)],
            executed,
        )
        try:
            metrics["enso_palm_oil"] = json.loads(out[out.rfind("{"):])
        except Exception:
            metrics["enso_palm_oil"] = {"raw_tail": out[-400:]}
        _run_step(
            "enso_palm_oil_contract_tests",
            ["node", "--test", "tests/enso_palm_oil_bridge.test.mjs"],
            executed,
        )

    if target in ("STRUCTURAL_POOL_PIVOTAL_HAC", "ALL_STAGE4_HEAVY_REPLAY"):
        out = _run_step(
            "structural_pool_pivotal_hac",
            ["python3", "src/bridges/structural_pool/verify_and_build_dashboard.py"],
            executed,
        )
        try:
            parsed = json.loads(out.splitlines()[-1])
            metrics["structural_pool"] = {
                "pool_g_cells_verified": parsed.get("pool_g_cells_verified"),
                "pool_g_null": parsed.get("pool_g_null"),
                "urea_wheat_L9_cw_t": parsed.get("urea_wheat_L9", {}).get("cw_nw_hac_tstat"),
                "urea_wheat_L9_dm_t": parsed.get("urea_wheat_L9", {}).get("dm_nw_hac_tstat"),
            }
        except Exception:
            metrics["structural_pool"] = {"raw_tail": out[-400:]}
        _run_step(
            "structural_pool_dashboard_tests",
            ["node", "--test", "tests/structural_pool_and_dashboard.test.mjs"],
            executed,
        )

    if target in ("CLSD_01_AND_DIAGNOSTICS", "ALL_STAGE4_HEAVY_REPLAY"):
        _run_step("clsd_01_modes_abcd", ["python3", "src/bridges/clsd_01/run_clsd_01.py"], executed)
        _run_step("exp1_mode_c_repair", ["python3", "src/bridges/clsd_01/run_mode_c_repair_diagnostic.py"], executed)
        _run_step("exp4_wheat_mode_c", ["python3", "src/bridges/clsd_01/run_exp4_wheat_mode_c.py"], executed)
        _run_step("exp3_cofracture_benchmark", ["python3", "src/engines/run_exp3_cofracture_benchmark.py"], executed)
        _run_step("policy_and_news_eval", ["python3", "src/bridges/policy_and_news/run_policy_news_eval.py"], executed)
        _run_step("exp2_shock_magnitude", ["python3", "src/bridges/policy_and_news/run_shock_magnitude_diagnostic.py"], executed)
        _run_step("stage_ab_break_to_forecast", ["python3", "src/engines/run_break_to_forecast.py"], executed)
        _run_step("d3_forward_scorecard", ["python3", "src/engines/score_forward_predictions.py"], executed)
        _run_step("stage4_governance_tests", ["node", "--test", "tests/stage4_convergence_and_ingestion.test.mjs"], executed)

    if target == "FORWARD_D3_MATURATION":
        btf_log = REPO_ROOT / "runs" / "stage4" / "forward_predictions_log.jsonl"
        btf_cmd = ["python3", "src/engines/run_break_to_forecast.py"]
        score_cmd = ["python3", "src/engines/score_forward_predictions.py"]
        if active_out_dir != (REPO_ROOT / "runs" / "stage4"):
            btf_cmd += ["--out-dir", str(active_out_dir), "--log-path", str(active_out_dir / "forward_predictions_log.jsonl")]
            # Score tracked live log into active_out_dir when running isolated verification
            score_cmd += ["--log-path", str(btf_log), "--out-dir", str(active_out_dir)]
        _run_step("stage_ab_break_to_forecast", btf_cmd, executed)
        _run_step("d3_forward_scorecard", score_cmd, executed)
        _run_step("stage4_governance_tests", ["node", "--test", "tests/stage4_convergence_and_ingestion.test.mjs"], executed)

    scorecard_file = active_out_dir / "d3_forward_scorecard.json"
    if not scorecard_file.exists():
        scorecard_file = REPO_ROOT / "runs" / "stage4" / "d3_forward_scorecard.json"
    if scorecard_file.exists():
        try:
            sc = json.loads(scorecard_file.read_text(encoding="utf-8"))
            app = sc.get("summary", {}).get("approved_horizons", {})
            metrics["d3_forward_scorecard"] = {
                "d3_status": sc.get("d3_status"),
                "clean_log_records_count": sc.get("clean_log_records_count"),
                "approved_matured": app.get("matured_count"),
                "approved_total": app.get("total_evaluations"),
                "next_maturation_month": app.get("next_maturation_month"),
                "mae_skill_vs_baseline_pct": app.get("mae_skill_vs_baseline_pct"),
            }
        except Exception:
            pass

    total_sec = round(time.time() - t0, 2)
    effective_run_id = run_id or os.environ.get("GITHUB_RUN_ID_VAL") or os.environ.get("GITHUB_RUN_ID") or "local"
    manifest = {
        "adr_id": adr_id,
        "run_id": f"RUN-GHA-{effective_run_id}" if not str(effective_run_id).startswith("RUN-") else effective_run_id,
        "github_actor": actor or os.environ.get("GITHUB_ACTOR_VAL") or os.environ.get("GITHUB_ACTOR") or "local",
        "git_sha": sha or os.environ.get("GITHUB_SHA_VAL") or os.environ.get("GITHUB_SHA") or "local",
        "experiment_target": target,
        "execution_environment": "github-actions-ubuntu-latest" if os.environ.get("GITHUB_ACTIONS") else "local-python-stdlib",
        "started_at": started_at,
        "completed_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "elapsed_sec": total_sec,
        "executed_steps": executed,
        "metrics": metrics,
    }
    manifest_path = active_out_dir / "run_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print("\n=== STAGE 4 RUN MANIFEST ===")
    print(json.dumps(manifest, indent=2))
    return manifest


def main() -> int:
    parser = argparse.ArgumentParser(description="CDC-CHAOS Unified Stage 4 Experiment Orchestrator")
    parser.add_argument("--target", required=True, choices=EXPERIMENT_TARGETS)
    parser.add_argument("--adr-id", required=True)
    parser.add_argument("--run-id", default=None)
    parser.add_argument("--actor", default=None)
    parser.add_argument("--sha", default=None)
    parser.add_argument("--out-dir", default=None)
    parser.add_argument("--replay-dir", default=None)
    args = parser.parse_args()

    run_experiment(
        target=args.target,
        adr_id=args.adr_id,
        run_id=args.run_id,
        actor=args.actor,
        sha=args.sha,
        out_dir=Path(args.out_dir) if args.out_dir else None,
        replay_dir=Path(args.replay_dir) if args.replay_dir else None,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
