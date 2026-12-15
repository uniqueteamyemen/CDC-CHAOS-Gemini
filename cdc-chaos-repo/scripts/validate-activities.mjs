import fs from 'node:fs';
import {execSync} from 'node:child_process';

function parseCsv(text) {
  const clean = text.replace(/^\uFEFF/, '');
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
      } else if (ch === '\r' && next === '\n') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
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
      .map((f) => f.replace(/\.ya?ml$/, ''))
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
    if (act[f] === undefined) errors.push(`[${act.id}] حقل مفقود في JSON: ${f}`);
  }

  if (act.goal_id) {
    if (!goalByCode.has(act.goal_id)) {
      errors.push(`[${act.id}] goal_id="${act.goal_id}" غير مسجل في goals (ORPHAN_GOAL)`);
    } else {
      servedGoalIds.add(act.goal_id);
    }
  }

  // Prerequisite activities feeding heavy experiments MUST be مكتمل
  if (requiredPrereqs.includes(act.id) && act.status !== 'مكتمل') {
    errors.push(
      `[${act.id}] نشاط ممهد للتجارب الكبرى لكن حالته "${act.status}" (المطلوب: مكتمل)`,
    );
  }

  // Stage 4 activity linked to heavy-experiments cannot claim completion while Stage 4 is frozen,
  // and if Stage 4 is open it must be completed before merge
  const linkedHeavy = (act.linked_experiments || []).filter((e) =>
    heavyWorkflows.includes(e),
  );
  if (linkedHeavy.length > 0 && stage4Open && act.status !== 'مكتمل') {
    errors.push(
      `[${act.id}] مرتبط بتجربة كبرى (${linkedHeavy.join(',')}) مع فتح المرحلة 4 لكن حالته "${act.status}"`,
    );
  }
  if ((act.id === 'ACT-04' || act.stage === 4) && !stage4Open && act.status === 'مكتمل') {
    errors.push(`[${act.id}] حالة "مكتمل" قبل فتح المرحلة 4 غير مسموحة`);
  }

  // Completion % gating invariant in JSON
  if (act.workflow_status !== 'success' && act.completion_percent != null) {
    errors.push(
      `[${act.id}] نسبة الإنجاز (${act.completion_percent}) لا يجوز تعبئتها لأن workflow_status="${act.workflow_status}"`,
    );
  }
  if (
    act.completion_percent != null &&
    (typeof act.completion_percent !== 'number' ||
      act.completion_percent < 0 ||
      act.completion_percent > 100)
  ) {
    errors.push(`[${act.id}] قيمة completion_percent غير صالحة: ${act.completion_percent}`);
  }

  // D1+D2 readiness vs D3 empirical attainment guard
  if (!stage4Open && act.stage >= 3 && act.D3_attainment_percent != null) {
    errors.push(`[${act.id}] D3_attainment_percent يجب أن يبقى null ما دامت المرحلة 4 مغلقة`);
  }

  // D1: "مكتمل" or "synthetic_contract_verified" requires all expected artifacts on disk
  if (act.status === 'مكتمل' || act.status === 'synthetic_contract_verified') {
    for (const art of act.expected_artifacts || []) {
      if (!fs.existsSync(art)) {
        errors.push(`[${act.id}] ${act.status} لكن الأثر مفقود: ${art}`);
      }
    }
  }

  // D2: Every declared fixture must exist on disk
  for (const [fixtureName] of act.linked_fixtures || []) {
    const fixturePath = `data/registry/fixtures/${fixtureName}`;
    if (!fs.existsSync(fixturePath)) {
      errors.push(`[${act.id}] fixture معلن لكن مفقود: ${fixturePath}`);
    }
  }
  if (
    act.completion_evidence?.D2_behavior_tested === true &&
    act.stage === 3 &&
    (act.linked_fixtures || []).length === 0 &&
    !['ACT-03D', 'ACT-03F'].includes(act.id)
  ) {
    errors.push(`[${act.id}] D2_behavior_tested=true لكن لا fixtures معلنة`);
  }

  // D3: Strict ban on claiming purpose achieved before Stage 4 opens
  const d3 = act.completion_evidence?.D3_purpose_achieved;
  if (d3 === true && !stage4Open) {
    errors.push(`[${act.id}] D3_purpose_achieved=true قبل فتح Stage 4 — ادعاء غير مسموح`);
  }
  if (d3 !== true && d3 !== '[Deferred — Stage 4]') {
    errors.push(`[${act.id}] D3_purpose_achieved قيمة غير صالحة: ${JSON.stringify(d3)}`);
  }

  // Non-blocking provenance check against git commit history
  if (act.status === 'مكتمل' && act.executed_at && act.executed_by && (act.expected_artifacts || []).length > 0) {
    try {
      const out = execSync(
        `git log -1 --format="%an|%aI" -- ${act.expected_artifacts.join(' ')}`,
        {encoding: 'utf8'},
      ).trim();
      if (out) {
        const [author, date] = out.split('|');
        const diffH = Math.abs(new Date(act.executed_at).getTime() - new Date(date).getTime()) / 36e5;
        if (Number.isFinite(diffH) && diffH > 48) {
          warnings.push(`[${act.id}] executed_at يبعد ${diffH.toFixed(0)}h عن آخر commit`);
        }
        if (author && !act.executed_by.includes(author)) {
          warnings.push(`[${act.id}] executed_by="${act.executed_by}" يختلف عن git author="${author}"`);
        }
      }
    } catch {
      // Ignore if git history is unavailable
    }
  }
}

for (const g of goalsList) {
  if (!servedGoalIds.has(g.id)) {
    errors.push(`[${g.id}] هدف غير مخدوم بأي نشاط (UNSERVED_GOAL)`);
  }
  if (g.id === 'GOAL-004' && !stage4Open && g.d3_status === 'achieved') {
    errors.push('[GOAL-004] لا يجوز وسم هدف المرحلة 4 كـ achieved قبل فتح Stage 4');
  }
}

for (const code of [...requiredPrereqs, 'ACT-04']) {
  if (!jsonById.has(code)) {
    errors.push(`[${code}] مفقود من data/registry/activities_matrix.json`);
  }
}

// 2) Check CSV Excel SOP Matrix + Markdown Cross-Checks
const csvRaw = fs.readFileSync('docs/ACTIVITIES_INDICATORS_SOP.csv', 'utf8');
if (!csvRaw.startsWith('\uFEFF')) {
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

      if (!['مكتمل', 'جزئي', 'غير متاح', 'synthetic_contract_verified'].includes(execState)) {
        errors.push(`${code}: حالة تنفيذ غير صالحة "${execState}"`);
      }
      if (!goalCode || !goalByCode.has(goalCode)) {
        errors.push(`${code}: الهدف المربوط في CSV غير صالح "${goalCode}"`);
      } else if (jsonById.get(code)?.goal_id && jsonById.get(code).goal_id !== goalCode) {
        errors.push(`${code}: عدم تطابق goal_id بين JSON (${jsonById.get(code).goal_id}) وCSV (${goalCode})`);
      }
      if (!(r[idxExecutor] || '').trim() || !(r[idxWhen] || '').trim()) {
        errors.push(`${code}: المنفذ أو وقت التنفيذ مفقود في CSV`);
      }
      if (!(r[idxKpis] || '').trim() || !(r[idxScopes] || '').trim() || !(r[idxGate] || '').trim()) {
        errors.push(`${code}: المؤشرات أو نطاق القياس أو البوابة مفقود في CSV`);
      }
      if (!activitiesMd.includes(`## ${code} `)) {
        errors.push(`${code}: غير معرف في docs/ACTIVITIES_AND_GATES.md`);
      }
      const pctMatch = pctRaw.match(/^(\d+(?:\.\d+)?)%$/);
      if (wfState !== 'نجح' && pctMatch) {
        errors.push(`${code}: نسبة الإنجاز "${pctRaw}" في CSV ممنوعة ما دام Workflow="${wfState}"`);
      }
      if (requiredPrereqs.includes(code) && execState !== 'مكتمل') {
        errors.push(`${code}: في CSV حالته "${execState}" والمطلوب "مكتمل"`);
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
  `\n✅ ${(matrix.activities ?? []).length} نشاطاً و ${goalsList.length} أهداف — D1+D2 اجتازا، وD3 التجريبي مؤجل حتى المرحلة 4 كما يجب`,
);
