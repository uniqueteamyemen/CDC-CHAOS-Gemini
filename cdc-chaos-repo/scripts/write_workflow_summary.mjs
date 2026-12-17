#!/usr/bin/env node
/**
 * Writes automatic Markdown summaries to GITHUB_STEP_SUMMARY (or stdout locally)
 * for both passing and failing GitHub Actions runs (`if: always()`).
 */

import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

function readJsonSafe(filePath) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function readTextSafe(filePath) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return '';
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return '';
  }
}

function badge(status) {
  if (status === 'success' || status === 'PASS' || status === 'LAST_GOOD' || status === true) return 'PASS';
  if (status === 'skipped') return 'SKIPPED';
  if (status === 'cancelled') return 'CANCELLED';
  if (!status || status === 'unknown') return 'UNKNOWN';
  return 'FAIL';
}

function appendSummary(markdown) {
  const outPath = process.env.GITHUB_STEP_SUMMARY;
  const content = markdown.endsWith('\n') ? markdown : `${markdown}\n`;
  if (outPath) {
    fs.appendFileSync(outPath, content, 'utf8');
  } else {
    process.stdout.write(content);
  }
}

export function buildWebAppSummary(opts = {}) {
  const jobStatus = opts.jobStatus || process.env.JOB_STATUS || 'unknown';
  const typecheck = opts.typecheckOutcome || process.env.STEP_TYPECHECK_OUTCOME || 'unknown';
  const viteBuild = opts.buildOutcome || process.env.STEP_BUILD_OUTCOME || 'unknown';
  const install = opts.installOutcome || process.env.STEP_INSTALL_OUTCOME || 'unknown';
  const sha = (opts.sha || process.env.GITHUB_SHA || 'local').slice(0, 12);

  return [
    `## Web App Build Summary (${badge(jobStatus)})`,
    '',
    `- **Commit**: \`${sha}\` | **Event**: \`${process.env.GITHUB_EVENT_NAME || 'local'}\` | **Job Outcome**: \`${jobStatus}\``,
    '',
    '| Check | Outcome | Status |',
    '|---|---|---|',
    `| npm dependencies install | \`${install}\` | ${badge(install)} |`,
    `| TypeScript typecheck (\`tsc --noEmit\`) | \`${typecheck}\` | ${badge(typecheck)} |`,
    `| Vite production build (\`npm run build\`) | \`${viteBuild}\` | ${badge(viteBuild)} |`,
    '',
  ].join('\n');
}

export function buildStage3GatesSummary(opts = {}) {
  const jobStatus = opts.jobStatus || process.env.JOB_STATUS || 'unknown';
  const schemaOut = opts.schemaOutcome || process.env.STEP_SCHEMAS_OUTCOME || 'unknown';
  const csvOut = opts.csvOutcome || process.env.STEP_CSV_OUTCOME || 'unknown';
  const testsOut = opts.testsOutcome || process.env.STEP_TESTS_OUTCOME || 'unknown';
  const btfOut = opts.btfOutcome || process.env.STEP_BTF_OUTCOME || 'unknown';
  const repoDir = opts.repoDir || process.cwd();
  const sha = (opts.sha || process.env.GITHUB_SHA || 'local').slice(0, 12);

  const btf = readJsonSafe(path.join(repoDir, 'runs/stage4/live_break_to_forecast.json'));
  const fwdRaw = readTextSafe(path.join(repoDir, 'runs/stage4/forward_predictions_log.jsonl'));
  const fwdCount = fwdRaw.split(/\r?\n/).filter((l) => l.trim().length > 0).length;
  const tapText = readTextSafe(opts.testLogPath || '/tmp/stage3_tests.log');
  const passMatch = tapText.match(/^# pass (\d+)/m);
  const failMatch = tapText.match(/^# fail (\d+)/m);
  const testsLine = passMatch
    ? `${passMatch[1]} passed, ${failMatch ? failMatch[1] : '0'} failed`
    : testsOut;

  const lines = [
    `## Stage 3 Deterministic Gates & Stage A->B Summary (${badge(jobStatus)})`,
    '',
    `- **Commit**: \`${sha}\` | **Job Outcome**: \`${jobStatus}\``,
    '',
    '| Gate | Outcome | Details |',
    '|---|---|---|',
    `| JSON Schemas (ART-01 / ART-02) | ${badge(schemaOut)} | \`${schemaOut}\` |`,
    `| UTF-8 BOM SOP Matrix CSV | ${badge(csvOut)} | \`${csvOut}\` |`,
    `| Deterministic Test Suite | ${badge(testsOut)} | ${testsLine} |`,
    `| Stage A -> Stage B Pipeline | ${badge(btfOut)} | \`${btfOut}\` |`,
    '',
  ];

  const d3Score = readJsonSafe(path.join(repoDir, 'runs/stage4/d3_forward_scorecard.json'));

  if (btf) {
    const audit = btf.stage3_gate_audit || {};
    const s1 = btf.stage1_break_and_anomaly_discovery || {};
    const palm = btf.stage2_conditional_forecasts?.[0] || {};
    const wheat = btf.stage2_conditional_forecasts?.[1] || {};
    const d3App = d3Score?.summary?.approved_horizons;
    lines.push(
      '### Live Break-to-Forecast Telemetry',
      `- **As-Of / Window**: \`${btf.as_of_reference_period ?? '—'}\` -> \`${btf.decision_window ?? '—'}\` | **Trigger**: \`${s1.trigger_mode ?? '—'}\` | **v1.1**: \`${s1.v11_state ?? '—'}\` (\`${s1.v11_breadth ?? '—'}/8\`)`,
      `- **Stage 3 Live Audit**: \`${audit.status ?? '—'}\` (\`passed=${String(audit.passed)}\`, \`archive_fallback=${String(audit.archive_fallback_used)}\`)`,
      `- **Palm oil**: \`${palm.status ?? '—'}\` (L6 \`${palm.L6?.causal_linear_pct ?? '—'}%\` / L9 \`${palm.L9?.causal_linear_pct ?? '—'}%\`, D1 P10 \`${palm.L6?.conditional_p10_pct ?? '—'}%\` / \`${palm.L9?.conditional_p10_pct ?? '—'}%\`)`,
      `- **Wheat, US HRW**: \`${wheat.status ?? '—'}\` (L9 Approved \`${wheat.L9?.causal_linear_pct ?? '—'}%\`, D1 P10 \`${wheat.L9?.conditional_p10_pct ?? '—'}%\`)`,
      `- **Forward Predictions Log**: \`${fwdCount}\` immutable entry/entries`,
      ...(d3Score
        ? [
            `- **D3 Forward Scorecard**: \`${d3Score.d3_status ?? '—'}\` (Approved matured: \`${d3App?.matured_count ?? 0}/${d3App?.total_evaluations ?? 0}\`, next maturation: \`${d3App?.next_maturation_month ?? '—'}\`)`,
          ]
        : []),
      '',
    );
  }
  return lines.join('\n');
}

export function buildActivitiesSummary(opts = {}) {
  const jobStatus = opts.jobStatus || process.env.JOB_STATUS || 'unknown';
  const installOut = opts.installOutcome || process.env.STEP_INSTALL_OUTCOME || 'unknown';
  const validateOut = opts.validateOutcome || process.env.STEP_VALIDATE_OUTCOME || 'unknown';
  const repoDir = opts.repoDir || process.cwd();
  const sha = (opts.sha || process.env.GITHUB_SHA || 'local').slice(0, 12);

  const matrix = readJsonSafe(path.join(repoDir, 'data/registry/activities_matrix.json'));
  const receipt = readJsonSafe(path.join(repoDir, 'runs/ci/activities_validation_receipt.json'));
  const logText = readTextSafe(opts.validateLogPath || '/tmp/validate_activities.log');
  const errors = logText
    .split(/\r?\n/)
    .filter((l) => l.includes('❌'))
    .slice(0, 10);
  const warningsCount = logText.split(/\r?\n/).filter((l) => l.includes('⚠️')).length;

  const lines = [
    `## Validate Activities Matrix Summary (${badge(jobStatus)})`,
    '',
    `- **Commit**: \`${sha}\` | **Job Outcome**: \`${jobStatus}\``,
    `- **Activities**: \`${matrix?.activities?.length ?? '—'}\` | **Goals**: \`${matrix?.goals?.length ?? '—'}\` | **Stage 4 Open**: \`${String(matrix?.gates?.stage4_open ?? '—')}\``,
    '',
    '| Step | Outcome | Status |',
    '|---|---|---|',
    `| Install governance validator (Ajv 2020) | \`${installOut}\` | ${badge(installOut)} |`,
    `| D1+D2 Matrix & Stage 3 Gate Validation | \`${validateOut}\` | ${badge(validateOut)} |`,
    '',
    `- **Non-blocking git provenance warnings**: ${warningsCount}`,
    `- **D3 Empirical Attainment**: ${receipt?.dimensions_verified?.D3_purpose_achieved ?? '[Deferred — Stage 4]'}`,
  ];

  if (errors.length > 0) {
    lines.push('', '### Validation Errors', ...errors.map((e) => `- ${e}`));
  }
  lines.push('');
  return lines.join('\n');
}

export function buildLiveIngestPlatformSummary(opts = {}) {
  const platform = opts.platform || process.env.MATRIX_PLATFORM || 'unknown';
  const jobStatus = opts.jobStatus || process.env.JOB_STATUS || 'unknown';
  const ingestOut = opts.ingestOutcome || process.env.STEP_INGEST_OUTCOME || 'unknown';
  const verifyOut = opts.verifyOutcome || process.env.STEP_VERIFY_OUTCOME || 'unknown';
  const ingestReport = readJsonSafe(opts.ingestReportPath || `/tmp/ingest_${platform}.json`);
  const verifyReport = readJsonSafe(opts.verifyReportPath || `/tmp/verify_${platform}.json`);
  const outcome = ingestReport?.outcomes?.find((o) => o.platform === platform) || ingestReport?.outcomes?.[0];
  const vRes = verifyReport?.results?.[0];

  const errText = vRes?.errors?.length
    ? vRes.errors.join(', ')
    : outcome?.error || 'none';

  return [
    `### Platform \`${platform}\` (${badge(jobStatus)})`,
    '',
    '| Platform | Ingest Step | Registry Status | Stage 3 Verify (`mode=live`) | Vintage ID | Errors |',
    '|---|---|---|---|---|---|',
    `| \`${platform}\` | ${badge(ingestOut)} | \`${outcome?.status ?? vRes?.status ?? '—'}\` | ${badge(vRes ? vRes.passed : verifyOut)} | \`${vRes?.vintage_id ?? outcome?.vintage_id ?? '—'}\` | ${errText} |`,
    '',
  ].join('\n');
}

export function buildLiveIngestAggregateSummary(opts = {}) {
  const dir = opts.reportsDir || '/tmp/live-ingest-reports';
  const platforms = ['noaa_cpc', 'wb_pink_sheet', 'fred', 'federal_register', 'gdelt', 'nasa_power'];
  const rows = [];
  let passed = 0;
  let failed = 0;
  let skipped = 0;

  for (const p of platforms) {
    const file = path.join(dir, `verify-${p}`, `verify_${p}.json`);
    const altFile = path.join(dir, `verify_${p}.json`);
    const vJson = readJsonSafe(fs.existsSync(file) ? file : altFile);
    const ingestFile = path.join(dir, `verify-${p}`, `ingest_${p}.json`);
    const altIngest = path.join(dir, `ingest_${p}.json`);
    const iJson = readJsonSafe(fs.existsSync(ingestFile) ? ingestFile : altIngest);

    const vRes = vJson?.results?.[0];
    const oRes = iJson?.outcomes?.[0];
    if (!vRes && !oRes) {
      skipped++;
      rows.push(`| \`${p}\` | SKIPPED | — | — | — | Not run in this dispatch |`);
      continue;
    }
    const ok = Boolean(vRes?.passed);
    if (ok) passed++;
    else failed++;
    const errs = vRes?.errors?.length ? vRes.errors.join(', ') : oRes?.error || 'none';
    rows.push(
      `| \`${p}\` | ${ok ? 'PASS' : 'FAIL'} | \`${vRes?.status ?? oRes?.status ?? '—'}\` | \`${vRes?.vintage_id ?? oRes?.vintage_id ?? '—'}\` | \`${vRes?.ingested_at ?? '—'}\` | ${errs} |`,
    );
  }

  const overall = failed > 0 ? 'FAIL' : passed > 0 ? 'PASS' : 'SKIPPED';
  const lines = [
    `## Live Ingestion Aggregate Summary (${overall})`,
    '',
    `- **Passed**: ${passed} | **Failed**: ${failed} | **Not Run**: ${skipped} | **Run ID**: \`${process.env.GITHUB_RUN_ID || 'local'}\``,
    '',
    '| Platform | Overall | Registry Status | Vintage ID | Ingested At | Errors |',
    '|---|---|---|---|---|---|',
    ...rows,
    '',
  ];

  const repoDir = opts.repoDir || process.env.REPO_DIR || '';
  if (repoDir) {
    const btf = readJsonSafe(path.join(repoDir, 'runs/stage4/live_break_to_forecast.json'));
    const d3Score = readJsonSafe(path.join(repoDir, 'runs/stage4/d3_forward_scorecard.json'));
    if (btf || d3Score) {
      const app = d3Score?.summary?.approved_horizons;
      lines.push(
        '### Live Stage A->B & D3 Maturation Update',
        ...(btf
          ? [
              `- **Break-to-Forecast Window**: \`${btf.as_of_reference_period ?? '—'}\` -> \`${btf.decision_window ?? '—'}\` | **Stage 3 Audit**: \`${btf.stage3_gate_audit?.status ?? '—'}\` | **Forward Log**: \`${btf.forward_prediction_log?.reason ?? '—'}\``,
            ]
          : []),
        ...(d3Score
          ? [
              `- **D3 Scorecard**: \`${d3Score.d3_status ?? '—'}\` (Approved matured: \`${app?.matured_count ?? 0}/${app?.total_evaluations ?? 0}\`, next maturation: \`${app?.next_maturation_month ?? '—'}\`, latest actual: \`${d3Score.observed_actuals_source?.latest_observed_ym ?? '—'}\`)`,
            ]
          : []),
        '',
      );
    }
  }
  return lines.join('\n');
}

export function buildStage4Summary(opts = {}) {
  const phase = opts.phase || process.env.STAGE4_PHASE || 'gate';
  const jobStatus = opts.jobStatus || process.env.JOB_STATUS || 'unknown';
  const adrId = opts.adrId || process.env.INPUT_ADR_ID || 'ADR-0001';
  const target = opts.experimentTarget || process.env.INPUT_EXPERIMENT_TARGET || '—';
  const locked = opts.locked || process.env.INPUT_STAGE3_LOCKED || 'false';
  const repoDir = opts.repoDir || process.cwd();
  const manifest = readJsonSafe(path.join(repoDir, 'runs/stage4/run_manifest.json'));

  const lines = [
    `## Stage 4 Heavy Experiments (${phase}) — ${badge(jobStatus)}`,
    '',
    `- **ADR**: \`${adrId}\` | **Stage 3 Locked Confirmed**: \`${locked}\` | **Target**: \`${target}\` | **Status**: \`${jobStatus}\``,
  ];
  if (manifest && phase === 'runner') {
    lines.push(
      `- **Run ID**: \`${manifest.run_id ?? '—'}\` | **Started At**: \`${manifest.started_at ?? '—'}\` | **Elapsed**: \`${manifest.elapsed_sec ?? '—'}s\``,
    );
    if (Array.isArray(manifest.executed_steps) && manifest.executed_steps.length > 0) {
      lines.push(
        '',
        '| Step | Duration (s) | Exit Code | Command |',
        '|---|---|---|---|',
        ...manifest.executed_steps.map(
          (s) => `| \`${s.step}\` | \`${s.elapsed_sec}\` | \`${s.exit_code}\` | \`${s.cmd}\` |`,
        ),
      );
    }
    const enso = manifest.metrics?.enso_palm_oil;
    if (enso) {
      lines.push(
        '',
        `### ENSO -> Palm_oil 1,000-Rep Circular-Shift MaxStat`,
        `- **Passed**: \`${String(enso.BRIDGE_PASSED)}\` | **Elapsed**: \`${enso.elapsed_sec ?? '—'}s\` | **L6 Skill / CW_t**: \`${typeof enso.L6_rel_gated_skill === 'number' ? enso.L6_rel_gated_skill.toFixed(4) : '—'}\` / \`${typeof enso.L6_cw_t === 'number' ? enso.L6_cw_t.toFixed(3) : '—'}\` | **L9 Skill / CW_t**: \`${typeof enso.L9_rel_gated_skill === 'number' ? enso.L9_rel_gated_skill.toFixed(4) : '—'}\` / \`${typeof enso.L9_cw_t === 'number' ? enso.L9_cw_t.toFixed(3) : '—'}\``,
      );
    }
    const pool = manifest.metrics?.structural_pool;
    if (pool) {
      lines.push(
        '',
        `### Structural Pool (Pool G Pivotal NW-HAC)`,
        `- **Cells Verified**: \`${pool.pool_g_cells_verified ?? '—'}\` | **Urea->Wheat L9 CW_t / DM_t**: \`${pool.urea_wheat_L9_cw_t ?? '—'}\` / \`${pool.urea_wheat_L9_dm_t ?? '—'}\``,
      );
    }
    const d3 = manifest.metrics?.d3_forward_scorecard;
    if (d3) {
      lines.push(
        '',
        `### Empirical D3 Forward Prediction Scorecard`,
        `- **Status**: \`${d3.d3_status ?? '—'}\` | **Clean Logged Entries**: \`${d3.clean_log_records_count ?? '—'}\` | **Approved Matured**: \`${d3.approved_matured ?? 0}/${d3.approved_total ?? 0}\` | **Next Maturation**: \`${d3.next_maturation_month ?? '—'}\``,
      );
    }
  }
  lines.push('');
  return lines.join('\n');
}

function main() {
  const args = process.argv.slice(2);
  let kind = '';
  let platform = '';
  let phase = '';
  let reportsDir = '';
  let testLogPath = '';
  let validateLogPath = '';
  let repoDir = '';
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--kind' && args[i + 1]) kind = args[++i];
    else if (args[i] === '--platform' && args[i + 1]) platform = args[++i];
    else if (args[i] === '--phase' && args[i + 1]) phase = args[++i];
    else if (args[i] === '--reports-dir' && args[i + 1]) reportsDir = args[++i];
    else if (args[i] === '--test-log' && args[i + 1]) testLogPath = args[++i];
    else if (args[i] === '--validate-log' && args[i + 1]) validateLogPath = args[++i];
    else if (args[i] === '--repo-dir' && args[i + 1]) repoDir = args[++i];
  }

  let md = '';
  if (kind === 'webapp') md = buildWebAppSummary();
  else if (kind === 'stage3') md = buildStage3GatesSummary({testLogPath});
  else if (kind === 'activities') md = buildActivitiesSummary({validateLogPath});
  else if (kind === 'live-ingest') md = buildLiveIngestPlatformSummary({platform});
  else if (kind === 'live-ingest-aggregate') md = buildLiveIngestAggregateSummary({reportsDir, repoDir});
  else if (kind === 'stage4') md = buildStage4Summary({phase});
  else {
    console.error(`Unknown --kind: ${kind}`);
    process.exit(1);
  }

  appendSummary(md);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
