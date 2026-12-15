// Behavioral D2 fixtures and D1+D2+D3 validators for Stage 3 (CDC-CHAOS)

export const AS_OF_ACCEPT_MIN_JSON = `{
  "record_id": "r-accept-001",
  "source_id": "NOAA-CPC",
  "series_id": "ONI",
  "geo_id": "GLOBAL",
  "reference_period": "2026-09",
  "value": 0.8,
  "unit": "celsius_anomaly",
  "time": {
    "event_time": "2026-09-01T00:00:00Z",
    "reference_period": "2026-09",
    "published_at": "2026-10-10T00:00:00Z",
    "first_seen_at": "2026-10-10T01:00:00Z",
    "ingested_at": "2026-10-10T02:00:00Z",
    "revised_at": null,
    "decision_time": "2026-10-15T00:00:00Z"
  },
  "vintage_id": "NOAA-CPC-ONI-2026-10",
  "source_uri": "https://www.cpc.ncep.noaa.gov/products/analysis_monitoring/enso_advisory/",
  "raw_sha256": "0000000000000000000000000000000000000000000000000000000000000000",
  "ingest_run_id": "run-2026-10-10-001",
  "epistemic_status": "verified",
  "is_imputed": false
}
`;

export const AS_OF_REJECT_IMPUTED_JSON = `{
  "record_id": "r-reject-imputed",
  "source_id": "FAO",
  "series_id": "RTFP",
  "geo_id": "SOM",
  "reference_period": "2026-08",
  "value": 42.1,
  "unit": "index",
  "time": {
    "event_time": "2026-08-01T00:00:00Z",
    "reference_period": "2026-08",
    "published_at": "2026-09-15T00:00:00Z",
    "first_seen_at": "2026-09-15T01:00:00Z",
    "ingested_at": "2026-09-15T02:00:00Z",
    "revised_at": null,
    "decision_time": "2026-09-20T00:00:00Z"
  },
  "vintage_id": "FAO-RTFP-2026-09",
  "source_uri": "https://www.fao.org/",
  "raw_sha256": "1111111111111111111111111111111111111111111111111111111111111111",
  "ingest_run_id": "run-2026-09-15-002",
  "epistemic_status": "verified",
  "is_imputed": true
}
`;

export const AS_OF_REJECT_FUTURE_JSON = `{
  "record_id": "r-reject-future",
  "source_id": "FEWS-NET",
  "series_id": "IPC-PHASE",
  "geo_id": "SOM-BAY",
  "reference_period": "2026-10",
  "value": "Phase 3",
  "unit": "ipc_phase",
  "time": {
    "event_time": "2026-10-01T00:00:00Z",
    "reference_period": "2026-10",
    "published_at": "2026-12-01T00:00:00Z",
    "first_seen_at": "2026-12-01T01:00:00Z",
    "ingested_at": "2026-12-01T02:00:00Z",
    "revised_at": null,
    "decision_time": "2026-10-15T00:00:00Z"
  },
  "vintage_id": "FEWS-NET-IPC-2026-12",
  "source_uri": "https://fews.net/",
  "raw_sha256": "2222222222222222222222222222222222222222222222222222222222222222",
  "ingest_run_id": "run-2026-12-01-003",
  "epistemic_status": "verified",
  "is_imputed": false
}
`;

export const AS_OF_REJECT_MISSING_TIMESTAMP_JSON = `{
  "record_id": "r-reject-missing",
  "source_id": "USGS",
  "series_id": "PAGER",
  "geo_id": "GLOBAL",
  "reference_period": "2026-11",
  "value": 3.2,
  "unit": "alert_level",
  "time": {
    "event_time": "2026-11-01T00:00:00Z",
    "reference_period": "2026-11",
    "published_at": "2026-11-02T00:00:00Z",
    "first_seen_at": "2026-11-02T01:00:00Z",
    "ingested_at": "2026-11-02T02:00:00Z",
    "revised_at": null
  },
  "vintage_id": "USGS-2026-11",
  "source_uri": "https://earthquake.usgs.gov/",
  "raw_sha256": "3333333333333333333333333333333333333333333333333333333333333333",
  "ingest_run_id": "run-2026-11-02-004",
  "epistemic_status": "verified",
  "is_imputed": false
}
`;

export const CONTRACTS_ACCEPT_MIN_JSON = `{
  "canonical_output": {
    "independent_cluster_count": 2,
    "convergence": [
      "cluster[root-chirps]: CHIRPS + cluster[root-noaa]: NOAA-CPC"
    ],
    "divergence": [],
    "blind_spots": [],
    "epistemic_absence_class": "PRESENT",
    "abstain_reason": null
  },
  "reserve_observation": {
    "reserve_id": "res-001",
    "system_id": "SYS-TEST-01",
    "measured_capacity": 2000,
    "current_level": 1200,
    "unit": "MT",
    "measurement_method": "audited_stock",
    "is_imputed": false,
    "as_of_record": {
      "record_id": "r-res-001",
      "source_id": "AUDIT-STOCK",
      "series_id": "buffer-stock",
      "geo_id": "SYS-TEST-01",
      "reference_period": "2026-09",
      "value": 1200,
      "unit": "MT",
      "is_imputed": false,
      "time": {
        "event_time": "2026-09-01T00:00:00Z",
        "reference_period": "2026-09",
        "published_at": "2026-09-02T00:00:00Z",
        "first_seen_at": "2026-09-02T01:00:00Z",
        "ingested_at": "2026-09-02T02:00:00Z",
        "revised_at": null,
        "decision_time": "2026-09-10T00:00:00Z"
      },
      "vintage_id": "AUDIT-2026-09",
      "source_uri": "https://example.org/audit/buffer-stock",
      "raw_sha256": "4444444444444444444444444444444444444444444444444444444444444444",
      "ingest_run_id": "run-2026-09-02-001",
      "epistemic_status": "verified"
    }
  }
}
`;

export const CONTRACTS_REJECT_IMPUTED_RESERVE_JSON = `{
  "canonical_output": {
    "independent_cluster_count": 0,
    "convergence": [],
    "divergence": [],
    "blind_spots": ["NO_QUALIFYING_CLAIMS_AT_DECISION_TIME"],
    "epistemic_absence_class": "NO_EVIDENCE",
    "abstain_reason": "Abstaining: insufficient evidence; not treated as Evidence of Absence."
  },
  "reserve_observation": {
    "reserve_id": "res-002",
    "system_id": "SYS-TEST-02",
    "measured_capacity": 2000,
    "current_level": 800,
    "unit": "MT",
    "measurement_method": "audited_stock",
    "is_imputed": true,
    "as_of_record": {
      "record_id": "r-res-002",
      "source_id": "ESTIMATED-SOURCE",
      "series_id": "buffer-stock",
      "geo_id": "SYS-TEST-02",
      "reference_period": "2026-09",
      "value": 800,
      "unit": "MT",
      "is_imputed": true,
      "time": {
        "event_time": "2026-09-01T00:00:00Z",
        "reference_period": "2026-09",
        "published_at": "2026-09-02T00:00:00Z",
        "first_seen_at": "2026-09-02T01:00:00Z",
        "ingested_at": "2026-09-02T02:00:00Z",
        "revised_at": null,
        "decision_time": "2026-09-10T00:00:00Z"
      },
      "vintage_id": "EST-2026-09",
      "source_uri": "https://example.org/imputed/buffer-stock",
      "raw_sha256": "5555555555555555555555555555555555555555555555555555555555555555",
      "ingest_run_id": "run-2026-09-02-002",
      "epistemic_status": "hypothesis"
    }
  }
}
`;

export const VALIDATE_SCHEMA_BEHAVIOR_MJS = `import fs from 'node:fs';
import path from 'node:path';
import {
  validateAsOfRecord,
  evaluateReserveAndReadiness,
} from '../src/stage3/stage3_gate_engine.mjs';

function resolvePath(obj, dotPath) {
  if (obj && typeof obj === 'object') {
    if (dotPath in obj) return obj[dotPath];
    if (obj.time && typeof obj.time === 'object' && dotPath in obj.time) {
      return obj.time[dotPath];
    }
  }
  const parts = dotPath.split('.');
  let cur = obj;
  for (const p of parts) {
    if (cur == null) return undefined;
    cur = cur[p];
  }
  return cur;
}

function checkTemporalInvariant(inv, data) {
  const condMatch = inv.match(/^if\\s+(.+?)\\s+then\\s+(.+)$/);
  if (condMatch) {
    const [, condExpr, thenExpr] = condMatch;
    const neNull = condExpr.match(/^(\\S+)\\s*!=\\s*null$/);
    if (neNull) {
      const val = resolvePath(data, neNull[1]);
      if (val === null || val === undefined) return {ok: true};
    }
    const clauses = thenExpr.split(/\\s+and\\s+/);
    for (const c of clauses) {
      const r = checkTemporalInvariant(c, data);
      if (!r.ok) return r;
    }
    return {ok: true};
  }

  const m = inv.match(/^\\s*(\\S+)\\s*(<=|>=|<|>)\\s*(\\S+)\\s*$/);
  if (!m) return {ok: true};
  const [, left, op, right] = m;
  const lv = resolvePath(data, left);
  const rv = resolvePath(data, right);
  if (lv == null || rv == null) return {ok: true};
  const l = new Date(lv).getTime();
  const r = new Date(rv).getTime();
  if (Number.isNaN(l) || Number.isNaN(r)) return {ok: true};
  const ok =
    (op === '<=' && l <= r) ||
    (op === '>=' && l >= r) ||
    (op === '<' && l < r) ||
    (op === '>' && l > r);
  if (!ok) {
    return {
      ok: false,
      message: \`temporal invariant failed: \${inv} (\${left}=\${lv}, \${right}=\${rv})\`,
    };
  }
  return {ok: true};
}

let ajv = null;
try {
  const {default: Ajv2020} = await import('ajv/dist/2020.js');
  const {default: addFormats} = await import('ajv-formats');
  ajv = new Ajv2020({allErrors: true, strict: false});
  addFormats(ajv);
  ajv.addKeyword({
    keyword: 'x-temporal-invariants',
    type: 'object',
    schemaType: 'array',
    validate: function validateInvariants(invariants, data) {
      for (const inv of invariants) {
        const res = checkTemporalInvariant(inv, data);
        if (!res.ok) {
          validateInvariants.errors = [{message: res.message}];
          return false;
        }
      }
      return true;
    },
  });
} catch (err) {
  if (process.env.CI === 'true' || process.env.REQUIRE_AJV === '1') {
    console.error('❌ Ajv2020 مطلوب في بيئة CI لكنه غير مثبت:', err.message);
    process.exit(1);
  }
  console.warn('ℹ️ ajv غير مثبت محلياً — سيتم الاعتماد على محرك Stage 3 وفحص القيود المدمج.');
}

const asOfSchemaPath = 'data/registry/as_of_record.schema.json';
const contractsSchemaPath = 'data/registry/stage3_contracts.schema.json';

if (!fs.existsSync(asOfSchemaPath) || !fs.existsSync(contractsSchemaPath)) {
  console.error('❌ ملفات المخططات في data/registry/ مفقودة.');
  process.exit(1);
}

const asOfSchemaRaw = JSON.parse(fs.readFileSync(asOfSchemaPath, 'utf8'));
const contractsSchemaRaw = JSON.parse(fs.readFileSync(contractsSchemaPath, 'utf8'));

let validateAsOfAjv = null;
let validateCanonicalAjv = null;
let validateReserveAjv = null;

if (ajv) {
  const baseUri = 'https://cdc-chaos.local/schemas/';
  const asOfSchema = {
    ...asOfSchemaRaw,
    $id: \`\${baseUri}as_of_record.schema.json\`,
  };
  const contractsSchema = {
    ...contractsSchemaRaw,
    $id: \`\${baseUri}stage3_contracts.schema.json\`,
  };
  ajv.addSchema(asOfSchema);
  ajv.addSchema(contractsSchema);
  validateAsOfAjv = ajv.getSchema(\`\${baseUri}as_of_record.schema.json\`);
  validateCanonicalAjv = ajv.getSchema(
    \`\${baseUri}stage3_contracts.schema.json#/$defs/CanonicalOutput\`,
  );
  validateReserveAjv = ajv.getSchema(
    \`\${baseUri}stage3_contracts.schema.json#/$defs/ReserveObservation\`,
  );
  if (!validateAsOfAjv || !validateCanonicalAjv || !validateReserveAjv) {
    console.error('❌ تعذر تجميع تعريفات Schema في Ajv2020.');
    process.exit(1);
  }
}

const asOfCases = [
  ['data/registry/fixtures/as_of_accept_min.json', 'accept'],
  ['data/registry/fixtures/as_of_reject_imputed.json', 'reject'],
  ['data/registry/fixtures/as_of_reject_future.json', 'reject'],
  ['data/registry/fixtures/as_of_reject_missing_timestamp.json', 'reject'],
];

const contractCases = [
  ['data/registry/fixtures/contracts_accept_min.json', 'accept'],
  ['data/registry/fixtures/contracts_reject_imputed_reserve.json', 'reject'],
];

let failed = 0;

for (const [fixturePath, expected] of asOfCases) {
  if (!fs.existsSync(fixturePath)) {
    console.error(\`❌ fixture مفقود: \${fixturePath}\`);
    failed++;
    continue;
  }
  const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
  const engineRes = validateAsOfRecord(fixture);
  const ajvOk = validateAsOfAjv ? validateAsOfAjv(fixture) : engineRes.passed;
  const actual = engineRes.passed && ajvOk ? 'accept' : 'reject';

  if (actual !== expected) {
    console.error(\`❌ \${fixturePath}: متوقع \${expected}, حصلنا على \${actual}\`);
    if (validateAsOfAjv?.errors) {
      console.error('   ajv errors:', JSON.stringify(validateAsOfAjv.errors));
    }
    if (!engineRes.passed) {
      console.error('   engine errors:', JSON.stringify(engineRes.errors));
    }
    failed++;
  } else {
    console.log(\`✅ \${path.basename(fixturePath)}: \${actual}\`);
  }
}

for (const [fixturePath, expected] of contractCases) {
  if (!fs.existsSync(fixturePath)) {
    console.error(\`❌ fixture مفقود: \${fixturePath}\`);
    failed++;
    continue;
  }
  const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
  const canonAjvOk = validateCanonicalAjv
    ? validateCanonicalAjv(fixture.canonical_output)
    : Boolean(fixture.canonical_output);
  const reserveAjvOk = validateReserveAjv
    ? validateReserveAjv(fixture.reserve_observation)
    : Boolean(fixture.reserve_observation);
  const reserveEngineRes = evaluateReserveAndReadiness(fixture.reserve_observation, 0.5);
  const actual =
    canonAjvOk && reserveAjvOk && reserveEngineRes.passed ? 'accept' : 'reject';

  if (actual !== expected) {
    console.error(\`❌ \${fixturePath}: متوقع \${expected}, حصلنا على \${actual}\`);
    if (validateCanonicalAjv?.errors) {
      console.error('   canonical errors:', JSON.stringify(validateCanonicalAjv.errors));
    }
    if (validateReserveAjv?.errors) {
      console.error('   reserve ajv errors:', JSON.stringify(validateReserveAjv.errors));
    }
    if (!reserveEngineRes.passed) {
      console.error('   reserve engine errors:', JSON.stringify(reserveEngineRes.errors));
    }
    failed++;
  } else {
    console.log(\`✅ \${path.basename(fixturePath)}: \${actual}\`);
  }
}

const totalCases = asOfCases.length + contractCases.length;
if (failed > 0) {
  console.error(\`\\n❌ \${failed} من \${totalCases} فشلت في الفحص السلوكي (D2)\`);
  process.exit(1);
}
console.log(\`\\n✅ \${totalCases} حالة سلوكية اجتازت (D2)\`);
`;

export const VALIDATE_ACTIVITIES_MJS = `import fs from 'node:fs';
import {execSync} from 'node:child_process';

function parseCsv(text) {
  const clean = text.replace(/^\\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cell);
        cell = '';
      } else if (ch === '\\r' && next === '\\n') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
        i++;
      } else if (ch === '\\n' || ch === '\\r') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

const errors = [];
const warnings = [];

// 1) Check JSON Activity Matrix (D1 + D2 + D3)
const matrixPath = 'data/registry/activities_matrix.json';
if (!fs.existsSync(matrixPath)) {
  console.error('❌ data/registry/activities_matrix.json مفقود');
  process.exit(1);
}
const matrix = JSON.parse(fs.readFileSync(matrixPath, 'utf8'));
const stage4Open = matrix.gates?.stage4_open === true;

const heavyWorkflows = fs.existsSync('.github/workflows')
  ? fs
      .readdirSync('.github/workflows')
      .filter((f) => f.includes('heavy-experiments'))
      .map((f) => f.replace(/\\.ya?ml$/, ''))
  : [];

const requiredPrereqs = [
  'ACT-01',
  'ACT-02',
  'ACT-03A',
  'ACT-03E',
  'ACT-03B',
  'ACT-03C',
  'ACT-03D',
  'ACT-03F',
];

const goalsList = Array.isArray(matrix.goals) ? matrix.goals : [];
if (goalsList.length === 0) {
  errors.push('data/registry/activities_matrix.json يفتقر إلى كيان goals (GOAL-*)');
}
const goalByCode = new Map(goalsList.map((g) => [g.id, g]));
const servedGoalIds = new Set();

const jsonById = new Map();
for (const act of matrix.activities ?? []) {
  jsonById.set(act.id, act);

  for (const f of ['id', 'stage', 'goal_id', 'status', 'expected_artifacts', 'completion_evidence']) {
    if (act[f] === undefined) errors.push(\`[\${act.id}] حقل مفقود في JSON: \${f}\`);
  }

  if (act.goal_id) {
    if (!goalByCode.has(act.goal_id)) {
      errors.push(\`[\${act.id}] goal_id="\${act.goal_id}" غير مسجل في goals (ORPHAN_GOAL)\`);
    } else {
      servedGoalIds.add(act.goal_id);
    }
  }

  // Prerequisite activities feeding heavy experiments MUST be مكتمل
  if (requiredPrereqs.includes(act.id) && act.status !== 'مكتمل') {
    errors.push(
      \`[\${act.id}] نشاط ممهد للتجارب الكبرى لكن حالته "\${act.status}" (المطلوب: مكتمل)\`,
    );
  }

  // Stage 4 activity linked to heavy-experiments cannot claim completion while Stage 4 is frozen,
  // and if Stage 4 is open it must be completed before merge
  const linkedHeavy = (act.linked_experiments || []).filter((e) =>
    heavyWorkflows.includes(e),
  );
  if (linkedHeavy.length > 0 && stage4Open && act.status !== 'مكتمل') {
    errors.push(
      \`[\${act.id}] مرتبط بتجربة كبرى (\${linkedHeavy.join(',')}) مع فتح المرحلة 4 لكن حالته "\${act.status}"\`,
    );
  }
  if ((act.id === 'ACT-04' || act.stage === 4) && !stage4Open && act.status === 'مكتمل') {
    errors.push(\`[\${act.id}] حالة "مكتمل" قبل فتح المرحلة 4 غير مسموحة\`);
  }

  // Completion % gating invariant in JSON
  if (act.workflow_status !== 'success' && act.completion_percent != null) {
    errors.push(
      \`[\${act.id}] نسبة الإنجاز (\${act.completion_percent}) لا يجوز تعبئتها لأن workflow_status="\${act.workflow_status}"\`,
    );
  }
  if (
    act.completion_percent != null &&
    (typeof act.completion_percent !== 'number' ||
      act.completion_percent < 0 ||
      act.completion_percent > 100)
  ) {
    errors.push(\`[\${act.id}] قيمة completion_percent غير صالحة: \${act.completion_percent}\`);
  }

  // D1+D2 readiness vs D3 empirical attainment guard
  if (!stage4Open && act.stage >= 3 && act.D3_attainment_percent != null) {
    errors.push(\`[\${act.id}] D3_attainment_percent يجب أن يبقى null ما دامت المرحلة 4 مغلقة\`);
  }

  // D1: "مكتمل" requires all expected artifacts on disk
  if (act.status === 'مكتمل') {
    for (const art of act.expected_artifacts || []) {
      if (!fs.existsSync(art)) {
        errors.push(\`[\${act.id}] مكتمل لكن الأثر مفقود: \${art}\`);
      }
    }
  }

  // D2: Every declared fixture must exist on disk
  for (const [fixtureName] of act.linked_fixtures || []) {
    const fixturePath = \`data/registry/fixtures/\${fixtureName}\`;
    if (!fs.existsSync(fixturePath)) {
      errors.push(\`[\${act.id}] fixture معلن لكن مفقود: \${fixturePath}\`);
    }
  }
  if (
    act.completion_evidence?.D2_behavior_tested === true &&
    act.stage === 3 &&
    (act.linked_fixtures || []).length === 0 &&
    !['ACT-03D', 'ACT-03F'].includes(act.id)
  ) {
    errors.push(\`[\${act.id}] D2_behavior_tested=true لكن لا fixtures معلنة\`);
  }

  // D3: Strict ban on claiming purpose achieved before Stage 4 opens
  const d3 = act.completion_evidence?.D3_purpose_achieved;
  if (d3 === true && !stage4Open) {
    errors.push(\`[\${act.id}] D3_purpose_achieved=true قبل فتح Stage 4 — ادعاء غير مسموح\`);
  }
  if (d3 !== true && d3 !== '[Deferred — Stage 4]') {
    errors.push(\`[\${act.id}] D3_purpose_achieved قيمة غير صالحة: \${JSON.stringify(d3)}\`);
  }

  // Non-blocking provenance check against git commit history
  if (act.status === 'مكتمل' && act.executed_at && act.executed_by && (act.expected_artifacts || []).length > 0) {
    try {
      const out = execSync(
        \`git log -1 --format="%an|%aI" -- \${act.expected_artifacts.join(' ')}\`,
        {encoding: 'utf8'},
      ).trim();
      if (out) {
        const [author, date] = out.split('|');
        const diffH = Math.abs(new Date(act.executed_at).getTime() - new Date(date).getTime()) / 36e5;
        if (Number.isFinite(diffH) && diffH > 48) {
          warnings.push(\`[\${act.id}] executed_at يبعد \${diffH.toFixed(0)}h عن آخر commit\`);
        }
        if (author && !act.executed_by.includes(author)) {
          warnings.push(\`[\${act.id}] executed_by="\${act.executed_by}" يختلف عن git author="\${author}"\`);
        }
      }
    } catch {
      // Ignore if git history is unavailable
    }
  }
}

for (const g of goalsList) {
  if (!servedGoalIds.has(g.id)) {
    errors.push(\`[\${g.id}] هدف غير مخدوم بأي نشاط (UNSERVED_GOAL)\`);
  }
  if (g.id === 'GOAL-004' && !stage4Open && g.d3_status === 'achieved') {
    errors.push('[GOAL-004] لا يجوز وسم هدف المرحلة 4 كـ achieved قبل فتح Stage 4');
  }
}

for (const code of [...requiredPrereqs, 'ACT-04']) {
  if (!jsonById.has(code)) {
    errors.push(\`[\${code}] مفقود من data/registry/activities_matrix.json\`);
  }
}

// 2) Check CSV Excel SOP Matrix + Markdown Cross-Checks
const csvRaw = fs.readFileSync('docs/ACTIVITIES_INDICATORS_SOP.csv', 'utf8');
if (!csvRaw.startsWith('\\uFEFF')) {
  errors.push('Missing UTF-8 BOM in docs/ACTIVITIES_INDICATORS_SOP.csv');
} else {
  const rows = parseCsv(csvRaw).filter((r) => r.some((c) => c.trim().length > 0));
  const headers = rows[0] || [];
  const col = (name) => headers.indexOf(name);
  const idxCode = col('رمز النشاط');
  const idxGoal = col('الهدف المربوط (GOAL)');
  const idxExec = col('حالة التنفيذ (مكتمل/جزئي/غير متاح)');
  const idxWf = col('حالة Workflow');
  const idxPct = col('نسبة الإنجاز الفعلي (%)');
  const idxExecutor = col('المنفّذ (Executor)');
  const idxWhen = col('تاريخ/موعد التنفيذ');
  const idxKpis = col('المؤشرات القابلة للقياس (KPIs)');
  const idxScopes = col('نطاق القياس لكل مؤشر');
  const idxGate = col('طريقة القياس ومعيار القبول (Pass/Fail)');

  if ([idxCode, idxGoal, idxExec, idxWf, idxPct, idxExecutor, idxWhen, idxKpis, idxScopes, idxGate].includes(-1)) {
    errors.push('CSV header missing required columns');
  } else {
    const activitiesMd = fs.readFileSync('docs/ACTIVITIES_AND_GATES.md', 'utf8');
    const traceMd = fs.readFileSync('docs/TRACEABILITY_MATRIX.md', 'utf8');

    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      const code = (r[idxCode] || '').trim();
      const goalCode = (r[idxGoal] || '').trim();
      const execState = (r[idxExec] || '').trim();
      const wfState = (r[idxWf] || '').trim();
      const pctRaw = (r[idxPct] || '').trim();

      if (!['مكتمل', 'جزئي', 'غير متاح'].includes(execState)) {
        errors.push(\`\${code}: حالة تنفيذ غير صالحة "\${execState}"\`);
      }
      if (!goalCode || !goalByCode.has(goalCode)) {
        errors.push(\`\${code}: الهدف المربوط في CSV غير صالح "\${goalCode}"\`);
      } else if (jsonById.get(code)?.goal_id && jsonById.get(code).goal_id !== goalCode) {
        errors.push(\`\${code}: عدم تطابق goal_id بين JSON (\${jsonById.get(code).goal_id}) وCSV (\${goalCode})\`);
      }
      if (!(r[idxExecutor] || '').trim() || !(r[idxWhen] || '').trim()) {
        errors.push(\`\${code}: المنفذ أو وقت التنفيذ مفقود في CSV\`);
      }
      if (!(r[idxKpis] || '').trim() || !(r[idxScopes] || '').trim() || !(r[idxGate] || '').trim()) {
        errors.push(\`\${code}: المؤشرات أو نطاق القياس أو البوابة مفقود في CSV\`);
      }
      if (!activitiesMd.includes(\`## \${code} \`)) {
        errors.push(\`\${code}: غير معرف في docs/ACTIVITIES_AND_GATES.md\`);
      }
      const pctMatch = pctRaw.match(/^(\\d+(?:\\.\\d+)?)%$/);
      if (wfState !== 'نجح' && pctMatch) {
        errors.push(\`\${code}: نسبة الإنجاز "\${pctRaw}" في CSV ممنوعة ما دام Workflow="\${wfState}"\`);
      }
      if (requiredPrereqs.includes(code) && execState !== 'مكتمل') {
        errors.push(\`\${code}: في CSV حالته "\${execState}" والمطلوب "مكتمل"\`);
      }
    }

    if (!traceMd.includes('0 ORPHAN') || !traceMd.includes('0 UNSERVED')) {
      errors.push('docs/TRACEABILITY_MATRIX.md يجب أن يؤكد 0 ORPHAN و 0 UNSERVED');
    }
  }
}

// 3) Run D2 behavioral schema tests + deterministic gate suite
try {
  execSync('node scripts/validate-schema-behavior.mjs', {stdio: 'inherit'});
} catch {
  errors.push('scripts/validate-schema-behavior.mjs فشل — D2 غير محقق');
}

try {
  execSync('node --test tests/stage3_gates.test.mjs', {stdio: 'inherit'});
} catch {
  errors.push('tests/stage3_gates.test.mjs فشل');
}

for (const w of warnings) console.warn('⚠️  ' + w);
if (errors.length > 0) {
  for (const e of errors) console.error('❌ ' + e);
  process.exit(1);
}

console.log(
  \`\\n✅ \${(matrix.activities ?? []).length} نشاطاً و \${goalsList.length} أهداف — D1+D2 اجتازا، وD3 التجريبي مؤجل حتى المرحلة 4 كما يجب\`,
);
`;
