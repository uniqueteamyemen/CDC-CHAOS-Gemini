import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const DASHBOARD_PATH = path.join(REPO_ROOT, 'runs/stage4/live_dashboard.json');
const SUMMARY_PATH = path.join(REPO_ROOT, 'runs/stage4/structural_pool_summary.json');
const VERIFY_SCRIPT = path.join(REPO_ROOT, 'src/bridges/structural_pool/verify_and_build_dashboard.py');

test('ADR-0003 Governance: live_dashboard promotes ADR-0001 & WB_UREA->Wheat via Pivotal HAC and blocks failing/negative-MedAE watchlist bridges', () => {
  const dash = JSON.parse(fs.readFileSync(DASHBOARD_PATH, 'utf8'));
  const summary = JSON.parse(fs.readFileSync(SUMMARY_PATH, 'utf8'));

  assert.equal(dash.is_imputed, false);
  assert.equal(dash.approved_frozen_bridges.length, 2);

  const b1 = dash.approved_frozen_bridges[0];
  const b2 = dash.approved_frozen_bridges[1];
  assert.equal(b1.adr_id, 'ADR-0001');
  assert.equal(b1.bridge_id, 'ENSO_NINO34_TO_WB_PALM_OIL');
  assert.equal(b1.status, 'APPROVED_FROZEN_PRODUCTION');
  assert.ok(b1.forecasts.L6 && b1.forecasts.L9);

  assert.equal(b2.adr_id, 'ADR-0003');
  assert.equal(b2.bridge_id, 'WB_UREA_TO_WB_WHEAT_US_HRW');
  assert.equal(b2.status, 'APPROVED_FROZEN_PRODUCTION');
  assert.ok(b2.forecasts.L6 && b2.forecasts.L9);
  assert.ok(b2.validation_summary.cw_t_L9 > 3.5 && b2.validation_summary.dm_t_L9 > 2.0);
  assert.ok(b2.validation_summary.medae_skill_L9 > 0.1 && b2.validation_summary.medae_skill_L6 > 0.1);

  // Every watchlist bridge must suppress operational forecast emission (honest Kill Gate)
  assert.ok(dash.watchlist_non_operational.length >= 1);
  const ureaMaize = dash.watchlist_non_operational.find((w) => w.bridge_id === 'WB_UREA_TO_WB_MAIZE');
  assert.ok(ureaMaize);
  assert.equal(ureaMaize.status, 'WATCHLIST_NEGATIVE_MEDAE_AND_DM');
  for (const w of dash.watchlist_non_operational) {
    assert.equal(w.promoted_to_production, false);
    assert.equal(w.operational_forecast_emitted, false);
  }

  // Pool W & Cascade must reflect exact empirical rejection under Pivotal HAC
  assert.equal(summary.protocol.new_bridges_promoted, 1);
  assert.equal(summary.pool_w_wfp_structural.bridges_count, 518);
  assert.equal(summary.pool_w_wfp_structural.passed_pool_structural_count, 0);
  assert.equal(summary.two_step_cascade_audit.decision, 'REJECTED_NEGATIVE_CASCADE_SKILL');
  assert.ok(summary.two_step_cascade_audit.results.cascade_forward_usdprice.oos_skill < 0);
  assert.ok(summary.two_step_cascade_audit.results.cascade_forward_JOD.oos_skill < 0);
});

test('Reproducibility: Pool G Pivotal CW/DM NW HAC MaxStat, MedAE_skill, and 4-decade stability match frozen archive', () => {
  const out = JSON.parse(execFileSync('python3', [VERIFY_SCRIPT], {encoding: 'utf8'}));
  assert.equal(out.pool_g_cells_verified, 9);

  // WB_UREA -> Wheat, US HRW L=9 & L=6: Promoted via Pivotal CW+DM HAC + MedAE > 0 + 4/4 decades
  assert.equal(out.urea_wheat_L9.pivotal_verdict, 'PROMOTED_ADR_0003');
  assert.ok(Math.abs(out.urea_wheat_L9.oos_skill - 0.08303) < 1e-4);
  assert.ok(out.urea_wheat_L9.medae_skill > 0.14);
  assert.ok(out.urea_wheat_L9.cw_nw_hac_tstat > 4.0 && out.urea_wheat_L9.p_pool_cw < 0.05);
  assert.ok(out.urea_wheat_L9.dm_nw_hac_tstat > 2.2 && out.urea_wheat_L9.p_pool_dm < 0.05);
  assert.equal(out.urea_wheat_L9.decades_positive, 4);

  assert.equal(out.urea_wheat_L6.pivotal_verdict, 'PROMOTED_ADR_0003');
  assert.ok(Math.abs(out.urea_wheat_L6.oos_skill - 0.080643) < 1e-4);
  assert.ok(out.urea_wheat_L6.medae_skill > 0.14);
  assert.ok(out.urea_wheat_L6.cw_nw_hac_tstat > 3.8 && out.urea_wheat_L6.p_pool_cw < 0.05);
  assert.ok(out.urea_wheat_L6.dm_nw_hac_tstat > 2.3 && out.urea_wheat_L6.p_pool_dm < 0.05);
  assert.equal(out.urea_wheat_L6.decades_positive, 4);

  // L=3 fails Pivotal MaxStat
  assert.equal(out.urea_wheat_L3.pivotal_verdict, 'KILLED_BY_PIVOTAL_HAC');
  assert.ok(out.urea_wheat_L3.p_pool_cw >= 0.05);

  // WB_UREA -> Maize L=6 stays watchlist because MedAE_skill < 0 & DM fails pool null
  assert.equal(out.urea_maize_L6.pivotal_verdict, 'WATCHLIST_NEGATIVE_MEDAE_AND_DM');
  assert.ok(out.urea_maize_L6.medae_skill < 0);
  assert.ok(out.urea_maize_L6.p_pool_dm >= 0.05);

  // WB_DAP -> Maize & Wheat killed under Pivotal HAC
  assert.equal(out.dap_maize_L6.pivotal_verdict, 'KILLED_BY_PIVOTAL_HAC');
  assert.ok(out.dap_maize_L6.p_pool_cw >= 0.05);
  assert.equal(out.dap_wheat_L6.pivotal_verdict, 'KILLED_BY_PIVOTAL_HAC');
  assert.ok(out.dap_wheat_L6.p_pool_cw >= 0.05);
});
