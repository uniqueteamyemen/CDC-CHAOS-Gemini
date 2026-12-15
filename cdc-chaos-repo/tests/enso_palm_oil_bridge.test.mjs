import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

import {
  validateAsOfRecord,
  evaluateCouplingAndAssimilationLag,
  evaluateEvidenceIndependenceAndOutput,
} from '../src/stage3/stage3_gate_engine.mjs';
import {verifyEnsoPalmOilStage3Gates} from '../src/bridges/enso_palm_oil/verify_stage3_gates.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const RUN_DIR = path.join(REPO_ROOT, 'runs/stage4/enso_palm_oil');
const RAW_DIR = path.join(REPO_ROOT, 'data/archives/enso_palm_oil_2026_11');
const BRIDGE_PY_DIR = path.join(REPO_ROOT, 'src/bridges/enso_palm_oil');

test('Zero Climatology Leakage: perturbing post-1984 SST rows does not alter 1959-1984 causal anomalies', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'enso-leak-test-'));
  try {
    const origLines = fs
      .readFileSync(path.join(RAW_DIR, 'detrend.nino34.ascii.txt'), 'utf8')
      .split(/\r?\n/);

    const perturbedLines = origLines.map((line, idx) => {
      if (idx === 0 || !line.trim()) return line;
      const parts = line.trim().split(/\s+/);
      const yr = Number(parts[0]);
      if (yr >= 1985) {
        // Inject massive +50C shock in future period 1985-2026
        parts[2] = (Number(parts[2]) + 50.0).toFixed(2);
        return parts.join('   ');
      }
      return line;
    });
    fs.writeFileSync(path.join(tmpDir, 'detrend.nino34.ascii.txt'), perturbedLines.join('\n'), 'utf8');

    const pyScript = `
import json, sys
from pathlib import Path
sys.path.insert(0, ${JSON.stringify(BRIDGE_PY_DIR)})
import run_bridge as rb

orig_vec, _ = rb.load_causal_nino34(Path(${JSON.stringify(RAW_DIR)}), 804)
pert_vec, _ = rb.load_causal_nino34(Path(${JSON.stringify(tmpDir)}), 804)
cutoff = rb.ym_to_idx(1984, 12)
max_diff_pre = max(
    abs(orig_vec[i][c] - pert_vec[i][c])
    for i in range(cutoff + 1)
    for c in range(3)
)
min_diff_post = abs(orig_vec[cutoff + 12][0] - pert_vec[cutoff + 12][0])
print(json.dumps({"max_diff_pre": max_diff_pre, "min_diff_post": min_diff_post}))
`;
    const out = JSON.parse(execFileSync('python3', ['-c', pyScript], {encoding: 'utf8'}));
    assert.equal(out.max_diff_pre, 0);
    assert.ok(out.min_diff_post > 40);
  } finally {
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
});

test('Zero Sample Lookahead: OOS predictions at t_D are invariant to future Palm_oil shocks and strictly respect matured targets', () => {
  const pyScript = `
import json, sys
from pathlib import Path
sys.path.insert(0, ${JSON.stringify(BRIDGE_PY_DIR)})
import run_bridge as rb

pink, n_grid = rb.load_pink_sheet(Path(${JSON.stringify(RAW_DIR)}))
enso_vec, _ = rb.load_causal_nino34(Path(${JSON.stringify(RAW_DIR)}), n_grid)
palm = pink["Palm_oil"][:]

# Pick an OOS decision date: 2010-01 -> target exit 2010-10 (L=9)
t_D_check = rb.ym_to_idx(2010, 1)
oos_1985 = rb.ym_to_idx(1985, 1)

s1, sc1, db1 = rb.build_base_samples(palm, 9, 1, oos_1985, n_grid, extra_lag_after_m=1, include_6m_momentum=True)
p1 = rb.eval_with_enso(s1, sc1, enso_vec, db1, 0)

# Perturb Palm_oil strictly after t_D_check + 9
palm_fut = palm[:]
for k in range(t_D_check + 10, n_grid):
    palm_fut[k] *= 3.0

s2, sc2, db2 = rb.build_base_samples(palm_fut, 9, 1, oos_1985, n_grid, extra_lag_after_m=1, include_6m_momentum=True)
p2 = rb.eval_with_enso(s2, sc2, enso_vec, db2, 0)

pred1 = [x for x in p1 if x[0] <= t_D_check]
pred2 = [x for x in p2 if x[0] <= t_D_check]
max_pred_diff = max(abs(a[3] - b[3]) for a, b in zip(pred1, pred2))

# Check matured training invariant on every OOS step
matured_leak = False
for item in sc1:
    i, t_D, _, _, _, _, _, _, newly_matured = item
    for j in newly_matured:
        if s1[j][0] + 9 > t_D - 1:
            matured_leak = True
print(json.dumps({"max_pred_diff": max_pred_diff, "matured_leak": matured_leak}))
`;
  const out = JSON.parse(execFileSync('python3', ['-c', pyScript], {encoding: 'utf8'}));
  assert.equal(out.max_pred_diff, 0);
  assert.equal(out.matured_leak, false);
});

test('Non-imputation & Stage 3 Gate Integration: rejects is_imputed=true, lookahead, and INSTANT_ABSORPTION while passing live bridge honestly', () => {
  const receipt = verifyEnsoPalmOilStage3Gates(RUN_DIR, false);
  assert.equal(receipt.overall_decision, 'PASS');
  assert.equal(receipt.checks.act_03a_as_of_7_timestamps_and_non_imputed.both_is_imputed_false, true);
  assert.equal(receipt.checks.act_03b_source_lineage_independence.output.independent_cluster_count, 2);

  // ACT-03E: Must abstain honestly (zero conflation of price with physical inventory ReserveObservation)
  assert.equal(receipt.checks.act_03e_observed_state_readiness.decision, 'ABSTAIN_NO_INVENTORY_EVIDENCE');
  assert.equal(receipt.checks.act_03e_observed_state_readiness.inventory_measured, false);
  assert.equal(receipt.checks.act_03e_observed_state_readiness.engine_result.readiness, 'ABSTAIN_NO_EVIDENCE');
  assert.equal(receipt.checks.act_03e_observed_state_readiness.engine_result.erosion_ratio, null);

  // ACT-03C: Rejects INSTANT_ABSORPTION, abstains on reserve-gated coupling, documents direct lag coupling
  assert.equal(
    receipt.checks.act_03c_absorption_and_lag_gate.instant_absorption_counterexample.decision,
    'EXCLUDED_INSTANT_ABSORPTION',
  );
  assert.equal(
    receipt.checks.act_03c_absorption_and_lag_gate.inventory_gated_coupling_check.decision,
    'ABSTAIN_UNMEASURED_RESERVE',
  );
  assert.equal(
    receipt.checks.act_03c_absorption_and_lag_gate.direct_cross_domain_lag_coupling.mode,
    'DIRECT_CROSS_DOMAIN_PHYSICAL_LAG',
  );
  assert.equal(
    receipt.checks.act_03c_absorption_and_lag_gate.direct_cross_domain_lag_coupling.inventory_mediation_claimed,
    false,
  );

  assert.equal(receipt.checks.act_03d_adr_separation_and_kill_gate.adr_separated_from_run, true);
  assert.equal(receipt.checks.act_03d_adr_separation_and_kill_gate.kill_gate_result.decision, 'PASS');
  assert.ok(receipt.checks.act_03d_adr_separation_and_kill_gate.kill_gate_result.mean_bss > 0.1);

  // Verify Draft 2020-12 structural contract compliance of committed receipt & activities_matrix
  const committedReceipt = JSON.parse(
    fs.readFileSync(path.join(RUN_DIR, 'stage3_gate_receipt.json'), 'utf8'),
  );
  assert.equal(committedReceipt.checks.act_03e_observed_state_readiness.decision, 'ABSTAIN_NO_INVENTORY_EVIDENCE');
  assert.equal(committedReceipt.checks.act_03e_observed_state_readiness.engine_result.erosion_ratio, null);
  assert.ok(committedReceipt.schema_contracts);

  const asOfSchema = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'data/registry/as_of_record.schema.json'), 'utf8'),
  );
  const contractsSchema = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'data/registry/stage3_contracts.schema.json'), 'utf8'),
  );
  assert.equal(asOfSchema.$schema, 'https://json-schema.org/draft/2020-12/schema');
  assert.equal(contractsSchema.$schema, 'https://json-schema.org/draft/2020-12/schema');

  // Strict additionalProperties & required keys check against Draft 2020-12 schemas
  for (const rec of committedReceipt.schema_contracts.as_of_records) {
    assert.deepEqual(Object.keys(rec).sort(), [...asOfSchema.required].sort());
    assert.deepEqual(Object.keys(rec.time).sort(), [...asOfSchema.properties.time.required].sort());
    assert.equal(rec.is_imputed, false);
  }
  const adrSchema = contractsSchema.$defs.AdrAndRunRecord;
  assert.deepEqual(
    Object.keys(committedReceipt.schema_contracts.adr_and_run_record).sort(),
    [...adrSchema.required].sort(),
  );
  for (const fold of committedReceipt.schema_contracts.adr_and_run_record.rolling_origin_folds) {
    assert.deepEqual(
      Object.keys(fold).sort(),
      [...adrSchema.properties.rolling_origin_folds.items.required].sort(),
    );
  }
  const canonSchema = contractsSchema.$defs.CanonicalOutput;
  assert.deepEqual(
    Object.keys(committedReceipt.schema_contracts.canonical_output).sort(),
    [...canonSchema.required].sort(),
  );

  const matrix = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'data/registry/activities_matrix.json'), 'utf8'),
  );
  assert.equal(matrix.gates.stage3_closed, true);
  assert.equal(matrix.gates.stage4_open, true);
  const act04 = matrix.activities.find((a) => a.id === 'ACT-04');
  assert.equal(act04.status, 'مكتمل');
  assert.equal(act04.workflow_status, 'success');

  const live = JSON.parse(fs.readFileSync(path.join(RUN_DIR, 'live_signal.json'), 'utf8'));
  assert.equal(live.is_imputed, false);
  for (const meta of Object.values(live.provenance)) {
    assert.equal(meta.is_imputed, false);
    assert.match(meta.raw_sha256, /^[a-f0-9]{64}$/);
  }
  assert.ok(live.forecasts.L6.causal_linear_forecast);
  assert.ok(live.forecasts.L6.empirical_analog_band);
  assert.ok(live.forecasts.L9.causal_linear_forecast);
  assert.ok(live.forecasts.L9.empirical_analog_band);

  // Confirm Stage 3 engine explicitly rejects imputed & lookahead copies of real NOAA As-Of record
  const baseAsOf = {
    record_id: 'REC-TEST-NINO34',
    source_id: 'NOAA-CPC-NINO34',
    series_id: 'NINO34-TOTAL',
    geo_id: 'NINO34',
    reference_period: '2026-11',
    value: live.enso_state.nino34_causal_rel_anom_C ?? live.enso_state.nino34_causal_anom_C,
    unit: 'degC',
    is_imputed: false,
    time: {
      event_time: '2026-11-01T00:00:00Z',
      reference_period: '2026-11',
      published_at: '2026-12-05T00:00:00Z',
      first_seen_at: '2026-12-05T06:00:00Z',
      ingested_at: '2026-12-11T12:00:00Z',
      revised_at: null,
      decision_time: '2026-12-11T12:25:00Z',
    },
    vintage_id: 'VINTAGE-ENSO-PALM-2026-11',
    source_uri: live.provenance['detrend.nino34.ascii.txt'].source_uri,
    raw_sha256: live.provenance['detrend.nino34.ascii.txt'].raw_sha256,
    ingest_run_id: 'RUN-TEST',
    epistemic_status: 'verified',
  };
  assert.equal(validateAsOfRecord(baseAsOf).passed, true);
  assert.equal(validateAsOfRecord({...baseAsOf, is_imputed: true}).passed, false);
  assert.equal(
    validateAsOfRecord({
      ...baseAsOf,
      time: {...baseAsOf.time, decision_time: '2026-11-25T00:00:00Z'},
    }).passed,
    false,
  );

  // Confirm Shared Data Trap collapses if roots were identical vs disjoint (NOAA != WB)
  const disjoint = evaluateEvidenceIndependenceAndOutput(
    [
      {source_id: 'NOAA', polarity: 'support'},
      {source_id: 'WB', polarity: 'support'},
    ],
    {
      sources: [
        {source_id: 'NOAA', upstream_root_ids: ['ROOT-NOAA']},
        {source_id: 'WB', upstream_root_ids: ['ROOT-WB']},
      ],
    },
  );
  assert.equal(disjoint.status, 'PASS');
  assert.equal(disjoint.output.independent_cluster_count, 2);

  // Confirm INSTANT_ABSORPTION is excluded even with valid shock
  const instantCheck = evaluateCouplingAndAssimilationLag({
    system_id: 'TEST-PALM',
    absorption_class: 'INSTANT_ABSORPTION',
    fragility_threshold: 0.35,
  });
  assert.equal(instantCheck.passed, false);
  assert.equal(instantCheck.decision, 'EXCLUDED_INSTANT_ABSORPTION');
});

test('Empirical Reproducibility Artifacts: Causal Relative Regime-Gated L6+L9 pass MedAE, CW HAC, 4/4 decades, and 9/9 non-overlap', () => {
  const maxstat = JSON.parse(fs.readFileSync(path.join(RUN_DIR, 'maxstat_summary.json'), 'utf8'));
  assert.equal(maxstat.BRIDGE_PASSED, true);
  assert.ok(maxstat.maxstat_p_value_oos_skill < 0.05);
  assert.ok(maxstat.maxstat_p_value_cw_hac < 0.05);

  const l6 = maxstat.stronger_momentum_baseline_palm_oil.L6;
  const l9 = maxstat.stronger_momentum_baseline_palm_oil.L9;
  assert.ok(l6.oos_skill > 0.08 && l6.medae_skill > 0.05 && l6.cw_nw_hac_tstat > 3.5);
  assert.ok(l9.oos_skill > 0.13 && l9.medae_skill > 0.05 && l9.cw_nw_hac_tstat > 3.5);
  assert.ok(l9.p_value_oos_skill < 0.05 && l9.p_value_cw_hac < 0.05);
  assert.ok(l9.split_1985_2005_skill > 0 && l9.split_2006_2026_skill > 0);
  assert.ok(Object.values(l6.decades_oos_skill).every((v) => v > 0));
  assert.ok(Object.values(l9.decades_oos_skill).every((v) => v > 0));

  const foldsCsv = fs.readFileSync(path.join(RUN_DIR, 'non_overlapping_folds.csv'), 'utf8').trim().split(/\r?\n/);
  assert.equal(foldsCsv.length, 19); // header + 9 seasonal_ar + 9 seasonal_ar_plus_momentum
  for (const row of foldsCsv.slice(1)) {
    const [baselineType, , , , , liftStr, skillStr] = row.split(',');
    assert.ok(Number(skillStr) > 0, `Expected positive oos_skill for ${row}`);
    if (baselineType === 'seasonal_ar_plus_momentum') {
      assert.ok(Number(liftStr) > 0, `Expected positive lift over momentum for ${row}`);
    }
  }

  const gridCsv = fs.readFileSync(path.join(RUN_DIR, 'grid_results.csv'), 'utf8').trim().split(/\r?\n/);
  assert.equal(gridCsv.length, 26); // header + 25 grid cells
});
