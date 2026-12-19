import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validateAsOfRecord } from '../src/stage3/stage3_gate_engine.mjs';
import { verifyLivePlatformEntry } from '../scripts/verify_live_ingestion_platform.mjs';
import {
  buildWebAppSummary,
  buildStage3GatesSummary,
  buildActivitiesSummary,
  buildLiveIngestAggregateSummary,
} from '../scripts/write_workflow_summary.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

function readJson(relPath) {
  const abs = path.join(REPO_ROOT, relPath);
  return JSON.parse(fs.readFileSync(abs, 'utf8'));
}

test('Live platform registry preserves vintage invariants, ReliefWeb exclusion, NASA witness isolation, and convergence diagnostics', () => {
  const reg = readJson('runs/live_vintages/platform_registry.json');
  assert.equal(reg.schema_version, 'cdc-chaos-live-registry-v1');
  for (const pid of ['noaa_cpc', 'wb_pink_sheet', 'fred', 'federal_register', 'gdelt', 'nasa_power']) {
    const p = reg.platforms[pid];
    assert.ok(p, `Missing platform ${pid}`);
    assert.equal(p.is_imputed, false, `${pid} must have is_imputed=false`);
    assert.ok(p.published_at, `${pid} must carry published_at`);
    assert.ok(p.fetched_at, `${pid} must carry fetched_at`);
    assert.ok(['LAST_GOOD', 'STALE', 'FAILED'].includes(p.status));
  }

  assert.match(reg.platforms.wb_pink_sheet.resolved_url, /-0050012026/);
  assert.equal(reg.platforms.wb_pink_sheet.reading.latest_reference_period, '2026M11');

  assert.ok(reg.platforms.fred.series.BAA10Y, 'FRED must preserve long BAA10Y history');
  assert.ok(reg.platforms.fred.series.BAMLH0A0HYM2, 'BAMLH0A0HYM2 must be tracked separately');
  assert.equal(reg.platforms.fred.series.BAMLH0A0HYM2.series_isolated, true);
  assert.notEqual(
    reg.platforms.fred.series.BAA10Y.raw_sha256,
    reg.platforms.fred.series.BAMLH0A0HYM2.raw_sha256,
  );
  assert.notEqual(
    reg.platforms.fred.series.SP500.raw_sha256,
    reg.platforms.fred.series.YAHOO_GSPC.raw_sha256,
  );

  assert.equal(reg.platforms.nasa_power.in_ols_equation, false);
  assert.equal(reg.platforms.nasa_power.role, 'PHYSICAL_WITNESS_ONLY');
  assert.match(reg.platforms.nasa_power.reading.station_excluded_artifact, /PALM_MALAYSIA_JOHOR/);

  assert.equal(reg.excluded_sources?.reliefweb?.status, 'EXCLUDED');
  assert.equal(reg.excluded_sources?.reliefweb?.is_imputed, false);

  assert.ok(Array.isArray(reg.convergence_diagnostics?.convergence));
  assert.ok(Array.isArray(reg.convergence_diagnostics?.divergence));
  assert.ok(Array.isArray(reg.convergence_diagnostics?.blind_spots));
  assert.ok(Array.isArray(reg.convergence_diagnostics?.transition));
});

test('Policy & News evaluation enforces effective_on=null logging, zero PRESDOCU type-only surprise, zero weekly disaggregation, and includes Maize', () => {
  const pnr = readJson('runs/stage4/policy_and_news/policy_and_news_report.json');
  assert.equal(pnr.is_imputed, false);
  assert.equal(pnr.protocol_safeguards.no_monthly_to_weekly_price_disaggregation, true);
  assert.equal(pnr.protocol_safeguards.presdocu_not_labeled_surprise_by_type_alone, true);
  assert.equal(pnr.protocol_safeguards.effective_on_null_logged_explicitly_without_fabrication, true);

  const fedMeta = pnr.federal_register.metadata;
  assert.equal(fedMeta.presdocu_classified_as_surprise_by_type_alone, false);
  assert.ok(fedMeta.counts.effective_on_null_total > 0);
  assert.equal(pnr.federal_register.evaluations.length, 24);
  assert.equal(pnr.federal_register.promotable_count, 0);

  const gdelt = pnr.gdelt;
  assert.equal(gdelt.monthly_price_disaggregation, false);
  assert.equal(gdelt.weekly_fred_metadata.cadence_origin, 'source_derived_weekly');
  const monthlyTargets = new Set(gdelt.monthly_wb_evaluations.map((r) => r.target));
  for (const t of ['Palm_oil', 'Wheat_US_HRW', 'Urea', 'Maize']) {
    assert.ok(monthlyTargets.has(t), `GDELT monthly evaluations must cover ${t}`);
  }
  assert.equal(gdelt.promotable_monthly_count, 0);
});

test('CLSD-01 verifies Modes A/B/C/D across Approved and Maize Watchlist tiers, D3 crisis rejection, and Obama independence', () => {
  const clsd = readJson('runs/stage4/clsd_01/clsd_01_report.json');
  assert.equal(clsd.is_imputed, false);
  assert.equal(clsd.evaluations.length, 6);

  const pairs = new Set(clsd.evaluations.map((e) => `${e.pair}@L${e.lag_months}`));
  for (const key of [
    'ENSO_Rel34_Gated_0.5C -> Palm_oil@L6',
    'ENSO_Rel34_Gated_0.5C -> Palm_oil@L9',
    'Urea -> Wheat_US_HRW@L6',
    'Urea -> Wheat_US_HRW@L9',
    'Urea -> Maize (Watchlist)@L6',
    'Urea -> Maize (Watchlist)@L9',
  ]) {
    assert.ok(pairs.has(key), `Missing CLSD-01 evaluation ${key}`);
  }

  for (const ev of clsd.evaluations) {
    assert.equal(ev.mode_B_naive_intersection.classification, 'Killed');
    assert.equal(ev.mode_D_ablations.D2_remove_physical_mean_shift.classification, 'Killed');
    const expectsApproved =
      ev.pair === 'ENSO_Rel34_Gated_0.5C -> Palm_oil' ||
      (ev.pair === 'Urea -> Wheat_US_HRW' && ev.lag_months === 9);
    if (expectsApproved) {
      assert.equal(ev.mode_C_conditional_distribution.classification, 'Approved');
    } else {
      assert.equal(ev.mode_C_conditional_distribution.classification, 'Watchlist');
    }
  }

  const d3 = clsd.ablation_D3_c6_and_v11_layer1_intersection;
  assert.equal(d3.classification, 'Killed');
  assert.equal(d3.v11_crisis_anchors_caught_standalone, '6/8');
  assert.equal(d3.v11_crisis_anchors_caught_if_intersected, '4/8');
  assert.deepEqual(d3.dropped_crisis_anchors, ['GFC_2008', 'EURO_DEBT_2011']);

  assert.equal(clsd.obama_juncture_independence_audit.status, 'INDEPENDENT_INSTITUTIONAL_ARCHIVE');
  assert.equal(clsd.obama_juncture_independence_audit.forced_commodity_coupling, false);
});

test('ADR governance collisions are resolved, ADR-0004 supersedes SOM-BAY out of scope, and ACT-04A..04D carry synthetic_contract_verified tag', () => {
  const adrDir = path.join(REPO_ROOT, 'docs/decisions');
  assert.equal(fs.existsSync(path.join(adrDir, 'ADR-0001.md')), false, 'Duplicate ADR-0001.md must be deleted');
  assert.equal(fs.existsSync(path.join(adrDir, 'ADR-0000-som-bay-draft.md')), true);
  assert.equal(fs.existsSync(path.join(adrDir, 'ADR-0001-enso-palm-oil-bridge.md')), true);
  assert.equal(fs.existsSync(path.join(adrDir, 'ADR-0004-som-bay-superseded-and-live-forward-d3.md')), true);
  const adr0 = fs.readFileSync(path.join(adrDir, 'ADR-0000-som-bay-draft.md'), 'utf8');
  assert.match(adr0, /superseded_out_of_scope/);
  const adr2 = fs.readFileSync(path.join(adrDir, 'ADR-0002-structural-pool-screening-and-watchlist.md'), 'utf8');
  assert.match(adr2, /SUPERSEDED_BY_ADR_0003/);

  const reg = readJson('data/registry/activities_matrix.json');
  const byId = new Map(reg.activities.map((a) => [a.id, a]));
  for (const code of ['ACT-04A', 'ACT-04B', 'ACT-04C', 'ACT-04D']) {
    const act = byId.get(code);
    assert.equal(act?.status, 'synthetic_contract_verified', `${code} must be synthetic_contract_verified`);
    assert.equal(act?.completion_evidence?.empirical_execution, 'SUPERSEDED_OUT_OF_SCOPE_BY_ADR_0004');
  }
});

test('Diagnostic Experiments 1 & 2 enforce strict causality, zero promotion inflation, and preserve Urea -> Wheat L6/L9 split', () => {
  const exp1 = readJson('runs/stage4/diagnostics/exp1_clsd01_mode_c_repair.json');
  assert.equal(exp1.preserved_governance['Urea -> Wheat_US_HRW L=6'], 'Watchlist');
  assert.equal(exp1.preserved_governance['Urea -> Wheat_US_HRW L=9'], 'Approved');
  assert.equal(exp1.recommendations.C1.recommendation, 'REJECT');
  assert.equal(exp1.recommendations.C2.recommendation, 'WATCHLIST');
  assert.equal(exp1.recommendations.C3.recommendation, 'REJECT');
  assert.ok(exp1.horizons.L6.models.C2.pinball_loss < exp1.horizons.L6.models.D1.pinball_loss);
  assert.ok(exp1.horizons.L9.models.C2.pinball_loss < exp1.horizons.L9.models.D1.pinball_loss);

  const exp2 = readJson('runs/stage4/diagnostics/exp2_policy_news_shock_magnitude.json');
  assert.equal(exp2.is_imputed, false);
  assert.equal(exp2.safeguards_preserved.monthly_to_weekly_disaggregation, false);
  assert.equal(exp2.safeguards_preserved.weekly_cadence_origin, 'source_derived_weekly');
  assert.equal(exp2.summary_recommendations.federal_register_shock_vol.promoted_count, 0);
  assert.equal(exp2.summary_recommendations.gdelt_monthly_exhaustion_vol.promoted_count, 0);
  assert.equal(exp2.summary_recommendations.gdelt_weekly_fred_vol.promoted_count, 0);
});

test('Pure-stdlib Break & Anomaly (Stage A) -> Conditional Forecast (Stage B) pipeline enforces non-imputation, v1.1 tail gate, and governance splits', () => {
  const ba = readJson('runs/stage4/break_anomaly_live.json');
  assert.equal(ba.schema_version, 'cdc-chaos-break-anomaly-live-v2');
  assert.equal(ba.is_imputed, false);
  assert.equal(ba.unified_trigger_summary?.co_fracture_overrides_forecast_tails, false);

  const qt = ba.co_fracture_quiet_telemetry;
  assert.ok(qt && qt.v11_quiet_days > 3000, 'Missing Co-Fracture vs v1.1 QUIET historical telemetry');
  assert.equal(typeof qt.co_fracture_or_tension_pct_of_quiet_days, 'number');
  assert.equal(typeof qt.co_fracture_or_tension_episodes_per_quiet_year, 'number');

  const snap = ba.financial_co_fracture?.snapshot;
  assert.ok(snap, 'Missing co-fracture snapshot');
  for (const key of ['S_01', 'S_02', 'S_03', 'S_04', 'S_05', 'S_06', 'S_07', 'S_08']) {
    assert.ok(snap[key], `Missing co-fracture series ${key}`);
    assert.ok(
      ['NORMAL', 'PRE_BREAK_TENSION', 'UPWARD_BREAK', 'DOWNWARD_BREAK'].includes(snap[key].state),
      `Invalid break state for ${key}: ${snap[key].state}`,
    );
  }
  assert.ok(
    ['calm', 'quiet', 'pre-break tension', 'localised stress', 'moderate co-fracture regime', 'elevated co-fracture regime', 'systemic fracture'].includes(
      ba.financial_co_fracture.regime,
    ),
  );

  const btf = readJson('runs/stage4/live_break_to_forecast.json');
  assert.equal(btf.schema_version, 'cdc-chaos-live-break-to-forecast-v3');
  assert.equal(btf.is_imputed, false);
  assert.equal(btf.stage3_gate_audit?.passed, true);
  assert.equal(btf.stage3_gate_audit?.archive_fallback_used, false);
  const st1 = btf.stage1_break_and_anomaly_discovery;
  assert.equal(st1?.co_fracture_overrides_forecast_tails, false);
  if (st1?.v11_state === 'QUIET') {
    assert.equal(st1.tail_gate_active, false);
    assert.equal(
      st1.trigger_mode,
      st1.climate_break_gate_active ? 'CLIMATE_BREAK_FORECAST_ACTIVE' : 'BASELINE_CALM',
    );
  }

  const palm = btf.stage2_conditional_forecasts?.find((b) => b.bridge_id === 'ENSO_NINO34_TO_WB_PALM_OIL');
  const wheat = btf.stage2_conditional_forecasts?.find((b) => b.bridge_id === 'WB_UREA_TO_WB_WHEAT_US_HRW');
  assert.ok(palm?.L6 && palm?.L9, 'Palm oil L6 & L9 conditional forecasts must be present');
  assert.equal(typeof palm.L6.causal_linear_pct, 'number');
  assert.equal(typeof palm.L9.causal_linear_pct, 'number');
  assert.equal(typeof palm.L6.conditional_p10_pct, 'number');
  if (st1?.v11_state === 'QUIET') {
    assert.equal(palm.L6.conditional_tail_regime, 'D1_BASELINE_QUIET');
    assert.equal(palm.L6.conditional_p10_pct, -15.77);
    assert.equal(palm.L6.conditional_p90_pct, 31.77);
    assert.equal(palm.L6.watchlist_c2_stress_p10_pct, -21.36);
    assert.equal(palm.L6.watchlist_c2_status, 'WATCHLIST_NON_OPERATIONAL');
    assert.equal(palm.L9.conditional_tail_regime, 'D1_BASELINE_QUIET');
    assert.equal(palm.L9.conditional_p10_pct, -20.01);
    assert.equal(palm.L9.conditional_p90_pct, 44.62);
    assert.equal(palm.L9.watchlist_c2_stress_p10_pct, -23.85);
  }

  assert.ok(wheat?.L6 && wheat?.L9, 'Urea -> Wheat L6 & L9 forecasts must be present');
  assert.equal(wheat.stage3_status, 'PASS');
  assert.equal(wheat.L9_status, 'Approved');
  assert.equal(wheat.L6_status, 'Watchlist');
  assert.equal(wheat.L9.tail_basis, 'EXP4_WHEAT_D1_UNCONDITIONAL_WINNER');
  assert.equal(wheat.L9.conditional_p10_pct, -24.12);
  assert.equal(wheat.L9.conditional_p90_pct, 42.92);
  assert.equal(wheat.L9.c2_tail_status, 'REJECTED_IN_EXP4_NON_OPERATIONAL');
  assert.equal(wheat.L6.conditional_p10_pct, -20.29);
  assert.equal(wheat.L6.conditional_p90_pct, 37.76);

  const fwdPath = path.join(REPO_ROOT, 'runs/stage4/forward_predictions_log.jsonl');
  assert.equal(fs.existsSync(fwdPath), true, 'forward_predictions_log.jsonl must exist');
  const fwdLines = fs.readFileSync(fwdPath, 'utf8').trim().split(/\r?\n/).filter(Boolean);
  assert.ok(fwdLines.length >= 1, 'forward_predictions_log.jsonl must hold at least 1 clean live record');
  for (const line of fwdLines) {
    const rec = JSON.parse(line);
    assert.equal(rec.is_imputed, false);
    assert.equal(rec.stage3_gate_passed, true);
    assert.equal(rec.archive_fallback_used, false);
    assert.ok(rec.decision_window && rec.input_vintages_sha256);
  }

  // Cross-verify Stage 3 JS live gate engine against Python live_break_to_forecast validated_records
  const valRecords = btf.stage3_gate_audit?.validated_records || {};
  for (const key of ['noaa_cpc', 'wb_pink_sheet', 'fred']) {
    assert.ok(valRecords[key], `Missing validated Stage 3 record for ${key}`);
    const jsGate = validateAsOfRecord(valRecords[key], { mode: 'live' });
    assert.equal(jsGate.passed, true, `JS Stage 3 live gate failed for ${key}: ${jsGate.errors.join(', ')}`);
  }
});

test('WATCH/ALARM tail discipline keeps verified D1 operational, keeps C2 in shadow watchlist, enforces ARCHIVE_FALLBACK/Stage3 downgrade, and appends forward_predictions_log idempotently', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdc-chaos-stageb-'));
  try {
    const pyScript = `
import json, shutil, sys
from pathlib import Path
repo_root = Path(${JSON.stringify(REPO_ROOT)})
sys.path.insert(0, str(repo_root / "src" / "engines"))
import run_break_to_forecast as rbf

tmp = Path(${JSON.stringify(tmpDir)})

# 1. Clean PASS + WATCH & ALARM states (D1 operational, C2 shadow only, idempotent log)
log_clean = tmp / "forward_watch.jsonl"
res_watch = rbf.run_pipeline(
    v11_state_override="WATCH",
    out_dir=tmp / "out_watch",
    log_path=log_clean,
    skip_stage_a_refresh=True,
)
res_alarm = rbf.run_pipeline(
    v11_state_override="ALARM",
    out_dir=tmp / "out_alarm",
    log_path=log_clean,
    skip_stage_a_refresh=True,
)
res_watch_dup = rbf.run_pipeline(
    v11_state_override="WATCH",
    out_dir=tmp / "out_watch_dup",
    log_path=log_clean,
    skip_stage_a_refresh=True,
)

# 2. ARCHIVE_FALLBACK (empty vintage root) -> must downgrade status and NOT append log
empty_vintages = tmp / "empty_vintages"
empty_vintages.mkdir(parents=True, exist_ok=True)
log_fallback = tmp / "forward_fallback.jsonl"
res_fallback = rbf.run_pipeline(
    vintage_root=empty_vintages,
    out_dir=tmp / "out_fallback",
    log_path=log_fallback,
    skip_stage_a_refresh=True,
)

# 3. Corrupted Stage 3 live gate (is_imputed=True + future ingested_at) -> BLOCKED_STAGE3_GATE & NO log
bad_vintages = tmp / "bad_vintages"
for plat in ("noaa_cpc", "wb_pink_sheet", "fred"):
    src_dir = rbf.find_latest_live_dir(plat, ["snapshot.json"])
    dst_dir = bad_vintages / plat / src_dir.name
    shutil.copytree(src_dir, dst_dir)
    if plat == "fred":
        snap_p = dst_dir / "snapshot.json"
        snap = json.loads(snap_p.read_text(encoding="utf-8"))
        snap["is_imputed"] = True
        snap["ingested_at"] = "2099-01-01T00:00:00Z"
        snap_p.write_text(json.dumps(snap, indent=2), encoding="utf-8")

log_blocked = tmp / "forward_blocked.jsonl"
res_blocked = rbf.run_pipeline(
    vintage_root=bad_vintages,
    out_dir=tmp / "out_blocked",
    log_path=log_blocked,
    skip_stage_a_refresh=True,
)

# 4. STALE core platform (e.g. fred=STALE in registry) -> must NOT append forward prediction log
stale_reg_path = tmp / "stale_registry.json"
real_reg = json.loads((repo_root / "runs" / "live_vintages" / "platform_registry.json").read_text(encoding="utf-8"))
real_reg["platforms"]["fred"]["status"] = "STALE"
stale_reg_path.write_text(json.dumps(real_reg, indent=2), encoding="utf-8")
log_stale = tmp / "forward_stale.jsonl"
res_stale = rbf.run_pipeline(
    registry_path=stale_reg_path,
    out_dir=tmp / "out_stale",
    log_path=log_stale,
    skip_stage_a_refresh=True,
)

print(json.dumps({
    "res_watch": res_watch,
    "res_alarm": res_alarm,
    "res_watch_dup_log": res_watch_dup["forward_prediction_log"],
    "log_clean_lines": len(log_clean.read_text(encoding="utf-8").splitlines()) if log_clean.exists() else 0,
    "res_fallback": res_fallback,
    "fallback_log_exists": log_fallback.exists(),
    "res_blocked": res_blocked,
    "blocked_log_exists": log_blocked.exists(),
    "res_stale_log": res_stale["forward_prediction_log"],
    "stale_log_exists": log_stale.exists(),
}))
`;
    const stdout = execFileSync('python3', ['-c', pyScript], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    });
    // Grab the JSON line (skipping stdout prints from run_pipeline)
    const lines = stdout.trim().split(/\r?\n/);
    const report = JSON.parse(lines[lines.length - 1]);

    // Check WATCH & ALARM keep verified D1 as operational conditional_p10_pct / p90 and C2 as shadow
    for (const key of ['res_watch', 'res_alarm']) {
      const payload = report[key];
      assert.equal(payload.stage1_break_and_anomaly_discovery.tail_gate_active, true);
      const palm = payload.stage2_conditional_forecasts[0];
      assert.equal(palm.status, 'APPROVED_ACTIVE');
      assert.equal(palm.L6.conditional_tail_regime, 'D1_OPERATIONAL_V11_STRESS_WATCH');
      assert.equal(palm.L6.conditional_p10_pct, -15.77);
      assert.equal(palm.L6.conditional_p90_pct, 31.77);
      assert.equal(palm.L6.watchlist_c2_stress_p10_pct, -21.36);
      assert.equal(palm.L6.watchlist_c2_stress_p90_pct, 33.75);
      assert.equal(palm.L6.watchlist_c2_status, 'WATCHLIST_NON_OPERATIONAL');
      assert.equal(palm.L9.conditional_tail_regime, 'D1_OPERATIONAL_V11_STRESS_WATCH');
      assert.equal(palm.L9.conditional_p10_pct, -20.01);
      assert.equal(palm.L9.conditional_p90_pct, 44.62);
      assert.equal(palm.L9.watchlist_c2_stress_p10_pct, -23.85);
      assert.equal(palm.L9.watchlist_c2_stress_p90_pct, 45.23);
    }

    // Check idempotent forward prediction log (1 entry for the same decision_window + vintages hash)
    assert.equal(report.log_clean_lines, 1);
    assert.equal(report.res_watch_dup_log.appended, false);
    assert.equal(report.res_watch_dup_log.reason, 'DUPLICATE_ENTRY');

    // Check ARCHIVE_FALLBACK downgrades forecast statuses and blocks forward prediction logging
    assert.equal(report.res_fallback.stage3_gate_audit.passed, false);
    assert.equal(report.res_fallback.stage3_gate_audit.archive_fallback_used, true);
    assert.equal(report.res_fallback.stage2_conditional_forecasts[0].status, 'DEGRADED_ARCHIVE_FALLBACK');
    assert.equal(report.res_fallback.stage2_conditional_forecasts[1].status, 'DEGRADED_ARCHIVE_FALLBACK');
    assert.equal(report.res_fallback.stage2_conditional_forecasts[1].stage3_status, 'DEGRADED_ARCHIVE_FALLBACK');
    assert.equal(report.fallback_log_exists, false);

    // Check failed Stage 3 live gate downgrades forecast statuses to BLOCKED_STAGE3_GATE and blocks log
    assert.equal(report.res_blocked.stage3_gate_audit.passed, false);
    assert.equal(report.res_blocked.stage3_gate_audit.archive_fallback_used, false);
    assert.equal(report.res_blocked.stage2_conditional_forecasts[0].status, 'BLOCKED_STAGE3_GATE');
    assert.equal(report.res_blocked.stage2_conditional_forecasts[1].status, 'BLOCKED_STAGE3_GATE');
    assert.ok(report.res_blocked.stage3_gate_audit.per_source.fred.errors.includes('DISQUALIFIED_IMPUTED_OR_UNFLAGGED'));
    assert.ok(report.res_blocked.stage3_gate_audit.per_source.fred.errors.includes('LOOKAHEAD_VIOLATION_INGESTED_AFTER_DECISION'));
    assert.equal(report.blocked_log_exists, false);

    // Check STALE core platform blocks forward_predictions_log.jsonl appending
    assert.equal(report.res_stale_log.appended, false);
    assert.equal(report.res_stale_log.reason, 'CORE_PLATFORM_STALE_DISQUALIFIED');
    assert.deepEqual(report.res_stale_log.stale_core_platforms, ['fred']);
    assert.equal(report.stale_log_exists, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Diagnostic Experiments 3 & 4 enforce Co-Fracture tail quarantine and preserve Wheat D1 unconditional tails', () => {
  const exp3 = readJson('runs/stage4/diagnostics/exp3_cofracture_oos_benchmark.json');
  assert.equal(exp3.schema_version, 'cdc-chaos-exp3-cofracture-oos-v1');
  assert.equal(exp3.is_imputed, false);
  assert.equal(exp3.governance_verdicts.CF_LOCAL_TENSION.verdict, 'REJECT_AS_TAIL_GATE');
  assert.equal(exp3.governance_verdicts.CF_HARD_BREAK_GE1.verdict, 'REJECT_AS_TAIL_GATE');
  assert.equal(exp3.governance_verdicts.CF_MODERATE_GE2.verdict, 'REJECT_AS_TAIL_GATE');
  assert.ok(exp3.part_A_crisis_anchor_benchmark_post_2005.some((r) => r.rule_id === 'CF_LOCAL_TENSION' && r.active_days_pct > 30));
  assert.ok(exp3.part_B_clsd01_tail_benchmark.CF_LOCAL_TENSION.palm_L6.candidate_c2.pinball_skill_vs_D1 < 0);
  assert.ok(exp3.part_B_clsd01_tail_benchmark.CF_LOCAL_TENSION.palm_L9.candidate_c2.pinball_skill_vs_D1 < 0);

  const exp4 = readJson('runs/stage4/diagnostics/exp4_wheat_mode_c.json');
  assert.equal(exp4.schema_version, 'cdc-chaos-exp4-wheat-mode-c-v1');
  assert.equal(exp4.is_imputed, false);
  assert.equal(exp4.preserved_governance['Urea -> Wheat_US_HRW L=6 (post-2001 common window)'], 'Watchlist');
  assert.equal(exp4.preserved_governance['Urea -> Wheat_US_HRW L=9'], 'Approved');
  assert.equal(exp4.recommendations.C1.recommendation, 'REJECT');
  assert.equal(exp4.recommendations.C2.recommendation, 'REJECT');
  assert.equal(exp4.recommendations.C3.recommendation, 'REJECT');
  assert.ok(exp4.horizons.L6.models.D1.pinball_loss < exp4.horizons.L6.models.C2.pinball_loss);
  assert.ok(exp4.horizons.L9.models.D1.pinball_loss < exp4.horizons.L9.models.C2.pinball_loss);
});

test('Live ingestion CI verifier rejects empty/missing, STALE/FAILED, and ingested_at > decision_time (mode=live) while passing valid LAST_GOOD platforms', () => {
  const reg = readJson('runs/live_vintages/platform_registry.json');
  for (const pid of ['noaa_cpc', 'wb_pink_sheet', 'fred', 'federal_register', 'gdelt', 'nasa_power']) {
    const res = verifyLivePlatformEntry({
      platform: pid,
      registry: reg,
      repoDir: REPO_ROOT,
      decisionTime: '2026-12-31T23:59:59Z',
    });
    assert.equal(res.passed, true, `${pid} failed verification: ${res.errors.join(', ')}`);
  }

  // 1. Missing or empty `{}` entry must FAIL (would previously pass `{}.get('is_imputed', False) is False`)
  const missingRes = verifyLivePlatformEntry({
    platform: 'fred',
    registry: { platforms: {} },
    repoDir: REPO_ROOT,
    decisionTime: '2026-12-31T23:59:59Z',
  });
  assert.equal(missingRes.passed, false);
  assert.ok(missingRes.errors.includes('MISSING_OR_EMPTY_PLATFORM_ENTRY'));

  // 2. STALE / FAILED entry must FAIL even when is_imputed === false
  const staleReg = structuredClone(reg);
  staleReg.platforms.fred.status = 'STALE';
  const staleRes = verifyLivePlatformEntry({
    platform: 'fred',
    registry: staleReg,
    repoDir: REPO_ROOT,
    decisionTime: '2026-12-31T23:59:59Z',
  });
  assert.equal(staleRes.passed, false);
  assert.ok(staleRes.errors.includes('PLATFORM_STATUS_NOT_LAST_GOOD:STALE'));

  // 3. Stage 3 mode='live' must reject ingested_at > decision_time
  const lookaheadRes = verifyLivePlatformEntry({
    platform: 'noaa_cpc',
    registry: reg,
    repoDir: REPO_ROOT,
    decisionTime: '2026-12-10T00:00:00Z',
  });
  assert.equal(lookaheadRes.passed, false);
  assert.ok(lookaheadRes.errors.includes('LOOKAHEAD_VIOLATION_INGESTED_AFTER_DECISION'));
});

test('Automatic workflow summary generator renders both PASS and FAIL diagnostics cleanly', () => {
  const webFail = buildWebAppSummary({
    jobStatus: 'failure',
    installOutcome: 'success',
    typecheckOutcome: 'failure',
    buildOutcome: 'skipped',
    sha: 'abcdef1234567890',
  });
  assert.ok(webFail.includes('Web App Build Summary (FAIL)'));
  assert.ok(webFail.includes('| TypeScript typecheck (`tsc --noEmit`) | `failure` | FAIL |'));

  const s3Pass = buildStage3GatesSummary({
    jobStatus: 'success',
    schemaOutcome: 'success',
    csvOutcome: 'success',
    testsOutcome: 'success',
    btfOutcome: 'success',
    repoDir: REPO_ROOT,
  });
  assert.ok(s3Pass.includes('Stage 3 Deterministic Gates & Stage A->B Summary (PASS)'));
  assert.ok(s3Pass.includes('Live Break-to-Forecast Telemetry'));

  const actFail = buildActivitiesSummary({
    jobStatus: 'failure',
    installOutcome: 'success',
    validateOutcome: 'failure',
    repoDir: REPO_ROOT,
  });
  assert.ok(actFail.includes('Validate Activities Matrix Summary (FAIL)'));

  const tmpReports = fs.mkdtempSync(path.join(os.tmpdir(), 'cdc-chaos-wf-sum-'));
  try {
    fs.mkdirSync(path.join(tmpReports, 'verify-noaa_cpc'));
    fs.writeFileSync(
      path.join(tmpReports, 'verify-noaa_cpc', 'verify_noaa_cpc.json'),
      JSON.stringify({
        results: [
          {
            platform: 'noaa_cpc',
            status: 'LAST_GOOD',
            vintage_id: 'VINTAGE-NOAA-2026-12-16',
            ingested_at: '2026-12-16T16:00:00Z',
            passed: true,
            errors: [],
          },
        ],
      }),
    );
    fs.mkdirSync(path.join(tmpReports, 'verify-gdelt'));
    fs.writeFileSync(
      path.join(tmpReports, 'verify-gdelt', 'verify_gdelt.json'),
      JSON.stringify({
        results: [
          {
            platform: 'gdelt',
            status: 'STALE',
            vintage_id: 'VINTAGE-GDELT-STALE',
            ingested_at: '2026-12-16T16:00:00Z',
            passed: false,
            errors: ['PLATFORM_STATUS_NOT_LAST_GOOD:STALE'],
          },
        ],
      }),
    );
    const agg = buildLiveIngestAggregateSummary({ reportsDir: tmpReports });
    assert.ok(agg.includes('Live Ingestion Aggregate Summary (FAIL)'));
    assert.ok(agg.includes('**Passed**: 1 | **Failed**: 1 | **Not Run**: 4'));
    assert.ok(agg.includes('`noaa_cpc` | PASS'));
    assert.ok(agg.includes('`gdelt` | FAIL'));
    assert.ok(agg.includes('PLATFORM_STATUS_NOT_LAST_GOOD:STALE'));
  } finally {
    fs.rmSync(tmpReports, { recursive: true, force: true });
  }
});

test('live-ingestion-cron.yml uses select-platforms dynamic matrix without matrix.* in job-level if, and ingest_platforms.http_get honors Retry-After and backoff retries', () => {
  const wfPaths = [
    path.resolve(REPO_ROOT, '../.github/workflows/live-ingestion-cron.yml'),
    path.join(REPO_ROOT, '.github/workflows/live-ingestion-cron.yml'),
  ];
  for (const wfPath of wfPaths) {
    assert.equal(fs.existsSync(wfPath), true, `Missing workflow file ${wfPath}`);
    const text = fs.readFileSync(wfPath, 'utf8');
    assert.match(text, /^\s{2}select-platforms:/m);
    assert.match(text, /platforms:\s*\$\{\{\s*steps\.pick\.outputs\.platforms\s*\}\}/);
    assert.match(text, /has_platforms:\s*\$\{\{\s*steps\.pick\.outputs\.has_platforms\s*\}\}/);
    assert.match(text, /fromJSON\(needs\.select-platforms\.outputs\.platforms\)/);
    assert.match(text, /max-parallel:\s*3/);
    assert.match(text, /timeout-minutes:\s*30/);
    assert.match(text, /group:\s*ingestion-\$\{\{\s*matrix\.platform\s*\}\}/);

    // Ensure no job-level `if:` (4 spaces indentation under `jobs:<job>:`) references `matrix.`
    const jobIfLines = text.match(/^ {4}if:.*$/gm) || [];
    assert.ok(jobIfLines.length >= 3, `Expected job-level if clauses in ${wfPath}`);
    for (const line of jobIfLines) {
      assert.equal(/matrix\./.test(line), false, `Illegal matrix context in job-level if (${wfPath}): ${line}`);
    }
  }

  const pyScript = `
import email.utils, datetime, io, json, sys, urllib.error, urllib.request
from pathlib import Path
repo_root = Path(${JSON.stringify(REPO_ROOT)})
sys.path.insert(0, str(repo_root / "src" / "live_ingestion"))
import ingest_platforms as ip

# 1. _parse_retry_after numeric, capped, HTTP-date, and fallback
assert ip._parse_retry_after("7", 2.0, max_cap=45.0) == 7.0
assert ip._parse_retry_after("120", 2.0, max_cap=45.0) == 45.0
assert ip._parse_retry_after(None, 3.5, max_cap=45.0) == 3.5
future_dt = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(seconds=12)
future_hdr = email.utils.format_datetime(future_dt, usegmt=True)
parsed_future = ip._parse_retry_after(future_hdr, 2.0, max_cap=45.0)
assert 5.0 <= parsed_future <= 15.0, f"Unexpected HTTP-date delta: {parsed_future}"

# 2. http_get retries transient 429 with Retry-After and succeeds on 3rd attempt
calls = {"n": 0}
sleeps = []
orig_urlopen = urllib.request.urlopen
orig_sleep = ip.time.sleep

class FakeResp:
    def __init__(self, body):
        self._body = body
        self.status = 200
        self.headers = {"Content-Type": "application/json"}
    def read(self):
        return self._body
    def __enter__(self):
        return self
    def __exit__(self, *args):
        return False

def fake_urlopen(req, timeout=20):
    calls["n"] += 1
    if calls["n"] == 1:
        raise urllib.error.HTTPError(req.full_url, 429, "Too Many Requests", {"Retry-After": "1"}, io.BytesIO(b"rate limit"))
    if calls["n"] == 2:
        raise TimeoutError("transient tls timeout")
    return FakeResp(b'{"ok":true}')

try:
    urllib.request.urlopen = fake_urlopen
    ip.time.sleep = lambda s: sleeps.append(s)
    data, hdrs, status = ip.http_get("https://example.invalid/test", timeout=5, max_retries=4)
finally:
    urllib.request.urlopen = orig_urlopen
    ip.time.sleep = orig_sleep

assert status == 200
assert data == b'{"ok":true}'
assert calls["n"] == 3
assert len(sleeps) == 2 and sleeps[0] == 1.0 and 0.0 < sleeps[1] <= 45.0
print(json.dumps({"ok": True, "calls": calls["n"], "sleeps": sleeps}))
`;
  const stdout = execFileSync('python3', ['-c', pyScript], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  const parsed = JSON.parse(stdout.trim());
  assert.equal(parsed.ok, true);
  assert.equal(parsed.calls, 3);
});

test('stage4-heavy-experiments.yml delegates cleanly to run_stage4_experiment.py and live-ingestion-cron.yml persists [skip ci] safely with least privilege', () => {
  const s4Paths = [
    path.resolve(REPO_ROOT, '../.github/workflows/stage4-heavy-experiments.yml'),
    path.join(REPO_ROOT, '.github/workflows/stage4-heavy-experiments.yml'),
  ];
  for (const wfPath of s4Paths) {
    assert.equal(fs.existsSync(wfPath), true, `Missing workflow file ${wfPath}`);
    const text = fs.readFileSync(wfPath, 'utf8');
    assert.match(text, /stage3_locked_confirmed:\s*\n\s+description:.*\n\s+required:\s*false\s*\n\s+type:\s*boolean/);
    assert.equal(/required:\s*true\s*\n\s+type:\s*boolean/.test(text), false, `Must not combine required:true with type:boolean in ${wfPath}`);
    assert.match(text, /INPUT_STAGE3_LOCKED:\s*\$\{\{\s*inputs\.stage3_locked_confirmed\s*\}\}/);
    assert.match(text, /ENSO_PALM_OIL_MAXSTAT_1000/);
    assert.match(text, /STRUCTURAL_POOL_PIVOTAL_HAC/);
    assert.match(text, /CLSD_01_AND_DIAGNOSTICS/);
    assert.match(text, /FORWARD_D3_MATURATION/);
    assert.match(text, /ALL_STAGE4_HEAVY_REPLAY/);
    assert.match(text, /src\/engines\/run_stage4_experiment\.py/);
  }

  const runnerSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/engines/run_stage4_experiment.py'), 'utf8');
  assert.match(runnerSrc, /src\/bridges\/enso_palm_oil\/run_bridge\.py/);
  assert.match(runnerSrc, /src\/bridges\/structural_pool\/verify_and_build_dashboard\.py/);
  assert.match(runnerSrc, /src\/engines\/score_forward_predictions\.py/);

  const cronPaths = [
    path.resolve(REPO_ROOT, '../.github/workflows/live-ingestion-cron.yml'),
    path.join(REPO_ROOT, '.github/workflows/live-ingestion-cron.yml'),
  ];
  for (const wfPath of cronPaths) {
    const text = fs.readFileSync(wfPath, 'utf8');
    assert.match(text, /^permissions:\s*\n\s+contents:\s*read/m);
    assert.match(text, /live-ingestion-summary:[\s\S]*permissions:\s*\n\s+contents:\s*write/);
    assert.match(text, /merge_registry_artifacts\.py/);
    assert.match(text, /score_forward_predictions\.py/);
    assert.match(text, /\[skip ci\]/);
  }
});

test('Empirical D3 forward prediction maturation scorer leaves future windows unmatured, scores historical non-imputed actuals accurately, and quarantines disqualified rows', () => {
  const scorecard = readJson('runs/stage4/d3_forward_scorecard.json');
  assert.equal(scorecard.schema_version, 'cdc-chaos-d3-forward-scorecard-v1');
  assert.equal(scorecard.governance_adr, 'ADR-0004');
  assert.equal(scorecard.is_imputed, false);
  assert.equal(scorecard.d3_status, 'AWAITING_FORWARD_MATURATION');
  assert.equal(scorecard.summary.approved_horizons.matured_count, 0);
  assert.ok(scorecard.summary.approved_horizons.pending_count >= 9);
  assert.equal(scorecard.summary.approved_horizons.next_maturation_month, '2027-06');
  for (const ev of scorecard.evaluations) {
    assert.equal(ev.maturation_status, 'AWAITING_MATURATION');
    assert.equal(ev.actual_price_usd_mt, null);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdc-chaos-d3-score-'));
  try {
    const pyScript = `
import json, sys
from pathlib import Path
repo_root = Path(${JSON.stringify(REPO_ROOT)})
sys.path.insert(0, str(repo_root / "src" / "engines"))
import score_forward_predictions as sfp

tmp = Path(${JSON.stringify(tmpDir)})
xlsx_path, _ = sfp.resolve_wb_xlsx_source()
obs, latest_ym = sfp.load_observed_pink_prices(xlsx_path)

# Use real non-imputed 2025-12 -> 2026-06 / 2026-09 WB Pink Sheet actuals
palm_spot = obs["Palm oil"]["2025-12"]
wheat_spot = obs["Wheat, US HRW"]["2025-12"]
log_path = tmp / "hist_log.jsonl"
clean_entry = {
    "schema_version": "cdc-chaos-forward-prediction-log-v1",
    "decision_window": "2025-12",
    "as_of_reference_period": "2025-11",
    "input_vintages_sha256": "a" * 64,
    "is_imputed": False,
    "stage3_gate_passed": True,
    "archive_fallback_used": False,
    "palm_oil": {
        "status": "APPROVED_ACTIVE",
        "spot_usd_mt": palm_spot,
        "L6": {
            "target_month": "2026-06",
            "baseline_pct": -10.0,
            "causal_linear_pct": 1.0,
            "prob_up": 0.65,
            "conditional_p10_pct": -15.0,
            "conditional_p90_pct": 30.0,
        },
        "L9": {
            "target_month": "2026-09",
            "baseline_pct": -12.0,
            "causal_linear_pct": 2.0,
            "prob_up": 0.70,
            "conditional_p10_pct": -20.0,
            "conditional_p90_pct": 40.0,
        },
    },
    "wheat_us_hrw": {
        "status": "APPROVED_ACTIVE",
        "spot_usd_mt": wheat_spot,
        "L6_status": "Watchlist",
        "L9_status": "Approved",
        "L6": {
            "target_month": "2026-06",
            "baseline_pct": 5.0,
            "causal_linear_pct": 4.0,
            "prob_up": 0.55,
            "conditional_p10_pct": -20.0,
            "conditional_p90_pct": 35.0,
        },
        "L9": {
            "target_month": "2026-09",
            "baseline_pct": -15.0,
            "causal_linear_pct": -1.0,
            "prob_up": 0.45,
            "conditional_p10_pct": -25.0,
            "conditional_p90_pct": 40.0,
        },
    },
}
bad_entry = {
    "decision_window": "2025-11",
    "is_imputed": True,
    "stage3_gate_passed": False,
    "archive_fallback_used": True,
}
log_path.write_text(json.dumps(clean_entry) + "\\n" + json.dumps(bad_entry) + "\\n", encoding="utf-8")

res = sfp.score_forward_log(log_path=log_path, xlsx_path=xlsx_path, out_dir=tmp / "out")
print(json.dumps(res))
`;
    const stdout = execFileSync('python3', ['-c', pyScript], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    });
    const lines = stdout.trim().split(/\r?\n/);
    const sc = JSON.parse(lines[lines.length - 1]);
    assert.equal(sc.clean_log_records_count, 1);
    assert.equal(sc.quarantined_records_count, 1);
    assert.equal(sc.quarantined_records[0].reason, 'ART01_ART02_GATE_DISQUALIFIED');
    assert.equal(sc.summary.approved_horizons.matured_count, 3);
    assert.equal(sc.summary.approved_horizons.pending_count, 0);
    assert.equal(sc.summary.watchlist_horizons.matured_count, 1);
    assert.equal(sc.d3_status, 'MATURED_PASS');
    assert.ok(sc.summary.approved_horizons.mae_skill_vs_baseline_pct > 0);
    assert.equal(typeof sc.summary.approved_horizons.d1_p10_p90_coverage_pct, 'number');
    assert.ok(sc.summary.approved_horizons.d1_p10_p90_coverage_pct >= 0 && sc.summary.approved_horizons.d1_p10_p90_coverage_pct <= 100);
    for (const ev of sc.evaluations) {
      assert.equal(ev.maturation_status, 'MATURED');
      assert.equal(
        ev.in_d1_p10_p90,
        ev.actual_pct >= ev.conditional_p10_pct && ev.actual_pct <= ev.conditional_p90_pct,
      );
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('merge_registry_artifacts.py updates only verified LAST_GOOD artifact platforms while preserving all other registry entries and immutable snapshots', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdc-chaos-merge-'));
  try {
    const pyScript = `
import datetime, json, shutil, sys
from pathlib import Path
repo_root = Path(${JSON.stringify(REPO_ROOT)})
sys.path.insert(0, str(repo_root / "src" / "live_ingestion"))
import merge_registry_artifacts as mra

tmp = Path(${JSON.stringify(tmpDir)})
fake_repo = tmp / "repo"
(fake_repo / "runs" / "live_vintages").mkdir(parents=True, exist_ok=True)
orig_reg = json.loads((repo_root / "runs" / "live_vintages" / "platform_registry.json").read_text(encoding="utf-8"))
orig_wb_ingested = orig_reg["platforms"]["wb_pink_sheet"]["ingested_at"]
orig_noaa_ingested = orig_reg["platforms"]["noaa_cpc"]["ingested_at"]
base_dt = datetime.datetime.fromisoformat(orig_noaa_ingested.replace("Z", "+00:00"))
future_dt = base_dt + datetime.timedelta(days=1)
future_date = future_dt.strftime("%Y-%m-%d")
future_ts = future_dt.strftime("%Y-%m-%dT%H:%M:%SZ")
future_vintage = f"VINTAGE-NOAA-{future_date}-dddddddd"
(fake_repo / "runs" / "live_vintages" / "platform_registry.json").write_text(json.dumps(orig_reg, indent=2), encoding="utf-8")

art_root = tmp / "artifacts" / "live-vintage-noaa_cpc-777"
snap_src = next((repo_root / "runs" / "live_vintages" / "noaa_cpc").iterdir())
snap_dst = art_root / "noaa_cpc" / f"{future_date}__deadbeef"
shutil.copytree(snap_src, snap_dst)
snap_meta = json.loads((snap_dst / "snapshot.json").read_text(encoding="utf-8"))
snap_meta["raw_sha256"] = "d" * 64
snap_meta["vintage_id"] = future_vintage
snap_meta["ingested_at"] = future_ts
(snap_dst / "snapshot.json").write_text(json.dumps(snap_meta, indent=2), encoding="utf-8")

art_reg = json.loads(json.dumps(orig_reg))
art_reg["platforms"]["noaa_cpc"]["vintage_id"] = future_vintage
art_reg["platforms"]["noaa_cpc"]["ingested_at"] = future_ts
art_reg["platforms"]["noaa_cpc"]["status"] = "LAST_GOOD"
# Simulate stale local value on unrelated platform inside single-job artifact (must be ignored because dir not uploaded)
art_reg["platforms"]["wb_pink_sheet"]["ingested_at"] = "2020-01-01T00:00:00Z"
(art_root / "platform_registry.json").write_text(json.dumps(art_reg, indent=2), encoding="utf-8")

res = mra.merge_artifacts(artifacts_dir=tmp / "artifacts", repo_root=fake_repo)
merged = json.loads((fake_repo / "runs" / "live_vintages" / "platform_registry.json").read_text(encoding="utf-8"))
print(json.dumps({
    "res": res,
    "noaa_vintage": merged["platforms"]["noaa_cpc"]["vintage_id"],
    "expected_vintage": future_vintage,
    "wb_ingested": merged["platforms"]["wb_pink_sheet"]["ingested_at"],
    "orig_wb_ingested": orig_wb_ingested,
    "copied_snap_exists": (fake_repo / "runs" / "live_vintages" / "noaa_cpc" / f"{future_date}__deadbeef" / "snapshot.json").exists(),
}))
`;
    const stdout = execFileSync('python3', ['-c', pyScript], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    });
    const lines = stdout.trim().split(/\r?\n/);
    const out = JSON.parse(lines[lines.length - 1]);
    assert.deepEqual(out.res.merged_platforms, ['noaa_cpc']);
    assert.equal(out.noaa_vintage, out.expected_vintage);
    assert.equal(out.wb_ingested, out.orig_wb_ingested);
    assert.equal(out.copied_snap_exists, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
