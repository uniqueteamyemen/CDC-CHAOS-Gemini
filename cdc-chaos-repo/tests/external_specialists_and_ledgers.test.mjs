import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STAGE4_DIR = path.resolve(__dirname, '../runs/stage4');

function readJson(name) {
  const p = path.join(STAGE4_DIR, name);
  assert.equal(fs.existsSync(p), true, `Missing required artifact: ${name}`);
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

test('external_specialists_report enforces zero-fabrication and covers all 5 specialist groups', () => {
  const rep = readJson('external_specialists_report.json');
  assert.equal(rep.is_imputed, false);
  assert.equal(rep.schema_version, 'cdc-chaos-external-specialists-v1');

  const p = rep.providers;
  assert.ok(p['1_usmpd_sffed']);
  assert.ok(p['2_ravenpack_lseg']);
  assert.ok(p['3_trading_economics']);
  assert.ok(p['4_epu_gpr_tpu_gscpi']);
  assert.ok(p['5_fred_alfred_eia']);

  // Free public specialists must be live parsed
  assert.equal(p['1_usmpd_sffed'].status, 'LIVE_PARSED');
  assert.ok(p['1_usmpd_sffed'].rows > 200);
  assert.equal(p['4_epu_gpr_tpu_gscpi'].epu_daily.status, 'LIVE_PARSED');
  assert.equal(p['4_epu_gpr_tpu_gscpi'].gepu_monthly.status, 'LIVE_PARSED');
  assert.equal(p['4_epu_gpr_tpu_gscpi'].gpr_daily.status, 'LIVE_PARSED');
  assert.equal(p['4_epu_gpr_tpu_gscpi'].gpr_monthly.status, 'LIVE_PARSED');
  assert.equal(p['4_epu_gpr_tpu_gscpi'].tpu_daily_monthly.status, 'LIVE_PARSED');
  assert.equal(p['4_epu_gpr_tpu_gscpi'].nyfed_gscpi.status, 'LIVE_PARSED');

  // Keyed/licensed specialists must never fabricate data
  assert.equal(p['2_ravenpack_lseg'].ravenpack.fabricated_or_mock_data, false);
  assert.equal(p['2_ravenpack_lseg'].lseg.fabricated_or_mock_data, false);
  assert.equal(p['3_trading_economics'].fabricated_or_mock_data, false);

  const s = rep.ablation_summary;
  assert.ok(s.total_tests_run > 100);
  assert.equal(
    s.proven_lift_count + s.partial_watchlist_count + s.rejected_no_value_added_count,
    s.total_tests_run,
  );
});

test('predictive_validity_ledgers v2 preserves 1-to-1 prediction/verification parity and revision schema', () => {
  const ledgers = readJson('predictive_validity_ledgers.json');
  assert.equal(ledgers.is_imputed, false);
  assert.equal(ledgers.parity_ok, true);
  assert.equal(
    ledgers.counts.prediction_ledger,
    ledgers.counts.verification_ledger,
  );
  assert.equal(
    ledgers.prediction_ledger.length,
    ledgers.verification_ledger.length,
  );
  assert.equal(
    ledgers.counts.matured_verified + ledgers.counts.awaiting_maturation,
    ledgers.counts.verification_ledger,
  );
  assert.ok(ledgers.observation_ledger.length > 0);
  assert.ok('vintages_seen' in ledgers.observation_ledger[0]);
  assert.ok('revision_detected' in ledgers.observation_ledger[0]);
});

test('tactical_ensemble_report enforces non-imputed walk-forward metrics across 5 assets', () => {
  const rep = readJson('tactical_ensemble_report.json');
  assert.equal(rep.is_imputed, false);
  assert.equal(rep.schema_version, 'cdc-chaos-tactical-ensemble-v1');
  assert.equal(rep.transaction_cost_bps, 10);
  const assets = Object.keys(rep.assets);
  assert.equal(assets.length, 5);
  assert.ok(rep.headline_summary.volatility_range_edges >= 1);
  assert.ok(rep.headline_summary.crash_risk_edges >= 1);
});

test('controlled_ablation_report v2 enforces L0..L6 layer ablation, selective pruning, lag selection, Brent split, and 52-week audit', () => {
  const rep = readJson('controlled_ablation_report.json');
  assert.equal(rep.is_imputed, false);
  assert.equal(rep.schema_version, 'cdc-chaos-controlled-ablation-v2');
  assert.ok(rep.common_window && rep.common_window.weeks >= 500);

  const ps = rep.pruning_and_lag_summary;
  assert.equal(ps.total_asset_horizons, 18);
  assert.ok(ps.vol_l5_beats_l4_dense >= 10);
  assert.ok(ps.ret_l5_beats_l4_dense >= 10);
  assert.deepEqual(ps.candidate_lags_weeks, [0, 1, 2, 4]);

  const assetKeys = Object.keys(rep.assets);
  assert.equal(assetKeys.length, 6);
  assert.ok(rep.assets.brent_fred);
  assert.ok(rep.assets.brent_bzf);

  assert.equal(rep.brent_spot_vs_futures_check.length, 3);

  for (const key of assetKeys) {
    const asset = rep.assets[key];
    for (const h of ['1w', '2w', '4w']) {
      const hz = asset.horizons[h];
      assert.ok(hz, `Missing horizon ${h} for ${key}`);
      assert.equal(hz.volatility_layers.length, 7);
      assert.equal(hz.return_layers.length, 7);
      assert.ok(hz.volatility_layers[5].selection_summary);
      assert.ok(hz.volatility_layers[6].selection_summary);
      assert.ok(hz.return_layers[5].live_latest);
      assert.equal(hz.last52_return_numeric_audit.length, 52);
      assert.equal(hz.last52_volatility_numeric_audit.length, 52);
      assert.equal(hz.last52_l5_return_numeric_audit.length, 52);
      const sample = hz.last52_l5_return_numeric_audit[0];
      assert.equal(typeof sample.projected_price, 'number');
      assert.equal(typeof sample.abs_err_pct, 'number');
    }
  }
});

test('frozen_l5_desk_report enforces LAG0_ONLY_L6_EXCLUDED immutable ledger parity, risk sizing, and non-fabricated paid-data gate', () => {
  const rep = readJson('frozen_l5_desk_report.json');
  assert.equal(rep.is_imputed, false);
  assert.equal(rep.schema_version, 'cdc-chaos-frozen-l5-desk-v1');
  assert.equal(rep.production_policy.active_model_layer, 'L5_SELECTIVE');
  assert.equal(rep.production_policy.lag_policy, 'LAG0_ONLY_L6_EXCLUDED');

  const led = rep.immutable_live_ledger;
  assert.equal(led.parity_ok, true);
  assert.equal(led.counts.prediction_ledger, led.counts.verification_ledger);
  assert.ok(led.counts.prediction_ledger >= 18);
  assert.equal(
    led.counts.matured_verified + led.counts.awaiting_maturation,
    led.counts.verification_ledger,
  );

  // Verify append-only JSONL ledger file exists with valid SHA-256 fingerprints
  const jsonlPath = path.join(STAGE4_DIR, 'l5_frozen_prediction_ledger.jsonl');
  assert.equal(fs.existsSync(jsonlPath), true);
  const lines = fs
    .readFileSync(jsonlPath, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => JSON.parse(l));
  assert.equal(lines.length, led.counts.prediction_ledger);
  const ids = new Set(lines.map((r) => r.record_id));
  assert.equal(ids.size, lines.length);
  assert.equal(lines[0].lag_mode, 'LAG0_ONLY_L6_EXCLUDED');
  assert.match(lines[0].payload_sha256, /^[a-f0-9]{64}$/);

  assert.equal(rep.risk_sizing_backtest_oos.assets.length, 6);
  assert.equal(rep.event_window_regimes.length, 4);
  for (const h of rep.paid_data_gate.subscription_hurdles) {
    assert.equal(h.fabricated_data, false);
  }
});

test('L5 automation workflows and live free-source manifests stay valid and non-destructive', () => {
  const repoRoot = path.resolve(__dirname, '..');
  const cronPaths = [
    path.resolve(repoRoot, '../.github/workflows/live-ingestion-cron.yml'),
    path.join(repoRoot, '.github/workflows/live-ingestion-cron.yml'),
  ];
  for (const wfPath of cronPaths) {
    const text = fs.readFileSync(wfPath, 'utf8');
    assert.match(text, /refresh_l5_sources\.py/);
    assert.match(text, /convert_xls_to_csv\.mjs/);
    assert.match(text, /external_specialists_adapter\.py/);
    assert.match(text, /run_controlled_ablation\.py/);
    assert.match(text, /run_frozen_l5_desk\.py/);
    assert.match(text, /run_drift_monitor\.py/);
    assert.match(text, /run_shadow_change_proposals\.py/);
    assert.match(text, /run_ablation:/);
    assert.equal(/required:\s*true\s*\n\s+type:\s*boolean/.test(text), false);
  }

  const yahooManifest = JSON.parse(
    fs.readFileSync(path.join(repoRoot, 'runs/live_vintages/yahoo_benchmarks/manifest.json'), 'utf8'),
  );
  assert.equal(Object.keys(yahooManifest.series).length, 9);
  assert.deepEqual(yahooManifest.failed_no_archive ?? [], []);

  const specManifest = JSON.parse(
    fs.readFileSync(path.join(repoRoot, 'runs/live_vintages/external_specialists/manifest.json'), 'utf8'),
  );
  assert.equal(Object.keys(specManifest.files).length, 9);
  assert.ok(specManifest.files['cpu_index.xlsx']);
  assert.deepEqual(specManifest.failed_no_archive ?? [], []);
});

test('drift_monitor_report enforces zero-fabrication, advisory L5 audit, honest live readiness, and native monthly CPU / Jordà LP evaluation', () => {
  const rep = readJson('drift_monitor_report.json');
  assert.equal(rep.is_imputed, false);
  assert.equal(rep.schema_version, 'cdc-chaos-drift-monitor-v1');
  assert.equal(rep.advisory_only_on_frozen_weights, true);

  // Section A: L5 live readiness honesty
  assert.ok(rep.l5_live_monitor);
  assert.ok(rep.l5_live_monitor.n_total >= 18);
  if (rep.l5_live_monitor.n_matured < 10) {
    assert.equal(rep.l5_live_monitor.drift_status, 'INSUFFICIENT_LIVE_N');
  }

  // Section B: Tactical drift monitor
  assert.ok(rep.tactical_drift_monitor);
  assert.ok(rep.tactical_drift_monitor.series.length >= 4);
  const sc = rep.tactical_drift_monitor.status_counts;
  assert.equal(
    sc.STABLE + sc.WATCH + sc.DRIFT_ALERT + sc.COLLECTING_SAMPLE,
    rep.tactical_drift_monitor.series.length,
  );

  // Section C: Advisory-only L5 feature advantage audit
  assert.ok(rep.l5_feature_advantage_audit);
  assert.equal(rep.l5_feature_advantage_audit.advisory_only, true);
  assert.equal(rep.l5_feature_advantage_audit.auto_mutates_frozen_weights, false);
  assert.equal(rep.l5_feature_advantage_audit.rows.length, 18);

  // Section D: Official CPU monthly native + Jordà Local Projections (no fake weekly disaggregation)
  const cpu = rep.cpu_and_local_projections;
  assert.ok(cpu);
  assert.equal(cpu.frequency, 'MONTHLY_NATIVE');
  assert.equal(cpu.disaggregated_to_weekly, false);
  assert.equal(cpu.cpu_meta.is_imputed, false);
  assert.ok(cpu.all_tests_count >= 96);
  const cpuVc = cpu.verdict_counts.CPU;
  assert.equal(
    cpuVc.PROVEN_LIFT + cpuVc.WATCHLIST + cpuVc.REJECTED,
    cpu.results.filter((r) => r.signal_group === 'CPU').length,
  );

  // Section E: Volatility-Scaled Split-Conformal P10-P90 calibration & active promotion
  const conf = rep.conformal_calibration_summary;
  assert.ok(conf);
  assert.equal(conf.total_asset_horizons, 16);
  assert.ok(conf.conformal_recommended_count >= 1);
  assert.equal(conf.conformal_promoted_count, conf.conformal_recommended_count);
  assert.equal(conf.rows.length, 16);
  for (const r of conf.rows) {
    assert.ok(
      r.recommended_band_mode === 'CONFORMAL_ADAPTIVE' ||
        r.recommended_band_mode === 'LEGACY_STATIC_260W',
    );
    assert.equal(
      r.promoted_to_active,
      r.recommended_band_mode === 'CONFORMAL_ADAPTIVE',
    );
  }
  for (const s of rep.tactical_drift_monitor.series) {
    assert.ok('active_band_mode' in s);
    assert.ok('legacy_band_cov_pct' in s);
  }
});

test('shadow_change_proposals enforces zero-fabrication, non-mutating silent experiments, and ranked candidate leaderboards', () => {
  const rep = readJson('shadow_change_proposals.json');
  assert.equal(rep.is_imputed, false);
  assert.equal(rep.schema_version, 'cdc-chaos-shadow-proposals-v1');
  assert.equal(rep.auto_mutates_production, false);
  assert.ok(['CRITICAL', 'WARNING', 'OK'].includes(rep.overall_alert_level));
  assert.equal(
    rep.counts.critical + rep.counts.warning,
    rep.issues.filter((i) => i.severity === 'CRITICAL' || i.severity === 'WARNING').length,
  );
  assert.equal(rep.experiments_summary.length, 16);
  for (const iss of rep.issues) {
    if (iss.experiment) {
      const cands = iss.experiment.ranked_candidates;
      assert.equal(cands.length, 5);
      for (let i = 0; i < cands.length; i++) {
        assert.equal(cands[i].rank, i + 1);
      }
    }
  }
});
