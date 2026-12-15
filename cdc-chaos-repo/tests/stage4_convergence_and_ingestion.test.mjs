import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

test('ADR governance collisions are resolved and ACT-04A..04D carry synthetic_contract_verified tag', () => {
  const adrDir = path.join(REPO_ROOT, 'docs/decisions');
  assert.equal(fs.existsSync(path.join(adrDir, 'ADR-0001.md')), false, 'Duplicate ADR-0001.md must be deleted');
  assert.equal(fs.existsSync(path.join(adrDir, 'ADR-0000-som-bay-draft.md')), true);
  assert.equal(fs.existsSync(path.join(adrDir, 'ADR-0001-enso-palm-oil-bridge.md')), true);
  const adr2 = fs.readFileSync(path.join(adrDir, 'ADR-0002-structural-pool-screening-and-watchlist.md'), 'utf8');
  assert.match(adr2, /SUPERSEDED_BY_ADR_0003/);

  const reg = readJson('data/registry/activities_matrix.json');
  const byId = new Map(reg.activities.map((a) => [a.id, a]));
  for (const code of ['ACT-04A', 'ACT-04B', 'ACT-04C', 'ACT-04D']) {
    assert.equal(byId.get(code)?.status, 'synthetic_contract_verified', `${code} must be synthetic_contract_verified`);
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
    ['quiet', 'pre-break tension', 'localised stress', 'systemic fracture'].includes(
      ba.financial_co_fracture.regime,
    ),
  );

  const btf = readJson('runs/stage4/live_break_to_forecast.json');
  assert.equal(btf.schema_version, 'cdc-chaos-live-break-to-forecast-v2');
  assert.equal(btf.is_imputed, false);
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
    assert.equal(palm.L9.conditional_tail_regime, 'D1_BASELINE_QUIET');
    assert.equal(palm.L9.conditional_p10_pct, -20.01);
  }

  assert.ok(wheat?.L6 && wheat?.L9, 'Urea -> Wheat L6 & L9 forecasts must be present');
  assert.equal(wheat.L9_status, 'Approved');
  assert.equal(wheat.L6_status, 'Watchlist');
});
