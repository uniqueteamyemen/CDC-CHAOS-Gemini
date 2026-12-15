import type {WorkspaceState} from '../types/workspace';
import {
  buildActivitiesCsv,
  resolveActivityGoal,
  resolveActivityKpis,
  resolveCompletionPercent,
  resolveD1D2ReadinessPercent,
  resolveD3AttainmentPercent,
  resolveExecutionStatus,
  resolveWorkflowStatus,
  resolveWorkspaceGoals,
} from './activitiesCsv';
import {buildArchitectureDesignMd} from './architectureDesignDoc';
import {buildExecutionAndStaffingPlanMd} from './executionAndStaffingPlan';
import {
  ADR_0001_MD,
  AGENTS_V0_CONTRACT_TEST_MJS,
  HANDOVER_CONTRACT_MJS,
  ROLE01_DATA_INTAKE_MJS,
  ROLE02_STRUCTURAL_ANALYST_MJS,
} from './stage4AgentsArtifacts';
import {
  AS_OF_ACCEPT_MIN_JSON,
  AS_OF_REJECT_FUTURE_JSON,
  AS_OF_REJECT_IMPUTED_JSON,
  AS_OF_REJECT_MISSING_TIMESTAMP_JSON,
  CONTRACTS_ACCEPT_MIN_JSON,
  CONTRACTS_REJECT_IMPUTED_RESERVE_JSON,
  VALIDATE_ACTIVITIES_MJS,
  VALIDATE_SCHEMA_BEHAVIOR_MJS,
} from './stage3FixturesAndValidators';
import {
  SOP_STAGE3_MD,
  STAGE3_CONTRACTS_SCHEMA_JSON,
  STAGE3_GATES_CI_YML,
  STAGE3_GATES_TEST_MJS,
  STAGE3_GATE_ENGINE_MJS,
  STAGE4_HEAVY_EXPERIMENTS_YML,
  TRACEABILITY_MATRIX_MD,
  VALIDATE_ACTIVITIES_YML,
} from './stage3RepoArtifacts';

export interface RepoExportFile {
  path: string;
  titleAr: string;
  language: 'markdown' | 'json' | 'javascript' | 'csv' | 'yaml';
  content: string;
}

export function buildRepoExportFiles(state: WorkspaceState): RepoExportFile[] {
  const seatMap = new Map(state.seats.map((s) => [s.id, s]));

  const agentsMd = `# AGENTS.md — ${state.project.name}

Repository: ${state.project.repoUrl}

## Operational Rules (Non-Negotiable)
1. **Strict Lifecycle Sequence**: Never jump to Stage 4 (engine implementation or dataset probing) before Stage 1 (Integrated Idea), Stage 2 (Literature & Charter), and Stage 3 (Unambiguous Activities & Gates) are formally closed.
2. **Zero Fabrication / No Imputed Ground Truth**: Never invent, estimate, interpolate, or simulate data, results, or metrics. Model-imputed series are disqualified as ground truth unless raw non-imputed observations are isolated.
3. **7-Timestamp As-Of Discipline (No Lookahead)**: Every record must separate \`event_time\`, \`reference_period\`, \`published_at\`, \`first_seen_at\`, \`ingested_at\`, \`revised_at\`, and \`decision_time\`. Never inject post-hoc revisions into historical replay.
4. **Immutable Archives & Provenance**: Store external outputs unmodified with \`vintage_id\`, \`source_uri\`, \`raw_sha256\`, and \`ingest_run_id\`.
5. **Evidence Dependency Hygiene**: Never treat overlapping outputs sharing common upstream inputs as independent confirmations. Distinguish \`No Evidence\`, \`Evidence of Absence\`, and \`Evidence of Suppression\`.
6. **Decision vs. Result Separation**: Keep Architectural Decision Records (\`ADRs\`) separate from execution run logs; never modify historical outcomes or recycle closed hypotheses silently.
7. **Epistemic Tagging**: Label every claim \`[Verified]\`, \`[Hypothesis]\`, \`[Deferred]\`, or \`[Rejected]\`.
8. **GitHub Actions CI & Heavy Experiments Mandate**: All test suites (\`tests/stage3_gates.test.mjs\`), activity matrix push validations (\`.github/workflows/validate-activities.yml\`), and all large-scale historical archive backtests or rolling-origin experiments MUST execute exclusively inside **GitHub Actions** (\`.github/workflows/stage3-gates-ci.yml\`, \`.github/workflows/validate-activities.yml\`, and \`.github/workflows/stage4-heavy-experiments.yml\`) with actor, timestamp, \`github.run_id\`, and \`adr_id\` provenance — never as untracked ad-hoc runs.
9. **Workflow Success != Numerical Results Success**: A green GitHub Actions workflow run confirms only that validation checks ran without technical failure; it NEVER proves empirical or numerical KPI success. Activity completion percentage (\`completionPercent\`) remains empty/locked until its workflow succeeds, and thereafter reflects verified KPI attainment independently of CI exit code.
`;

  const readmeMd = `# ${state.project.name}

**Repository:** ${state.project.repoUrl}

## Founding Sequential Lifecycle
1. **Stage 1 — Integrated Idea** (\`docs/IDEA_AND_VISION.md\`)
2. **Stage 2 — Foundational Literature & Integrity Charter** (\`AGENTS.md\`, \`docs/CHARTER.md\`)
3. **Stage 3 — Unambiguous Activities, Architecture Design, SOP, Traceability & Gate Tests** (\`docs/ARCHITECTURE_DESIGN.md\`, \`docs/ACTIVITIES_AND_GATES.md\`, \`docs/SOP_STAGE3.md\`, \`docs/TRACEABILITY_MATRIX.md\`, \`data/registry/*.schema.json\`, \`src/stage3/stage3_gate_engine.mjs\`, \`tests/stage3_gates.test.mjs\`, \`.github/workflows/stage3-gates-ci.yml\`, \`.github/workflows/validate-activities.yml\`)
4. **Stage 4 — Engine Blueprints, Staffing Plan & Heavy Experiments on GitHub Actions** (\`docs/STAGE4_ENGINE_BACKLOG.md\`, \`docs/EXECUTION_AND_STAFFING_PLAN.md\`, \`ACT-04A..D\`, \`.github/workflows/stage4-heavy-experiments.yml\` — **Frozen until Stages 1–3 close**)
`;

  const ideaSections = state.charterSections.filter((s) => s.category === 'idea');
  const ideaMd = `# ${state.project.name} — Stage 1: Integrated Idea & Conceptual Scope

${ideaSections
  .map(
    (sec) => `## ${sec.code} — ${sec.titleAr}
- **Status**: \`${sec.ratification}\` · \`${sec.epistemicStatus}\`

${sec.bodyAr}
`,
  )
  .join('\n---\n\n')}
`;

  const charterSections = state.charterSections.filter((s) => s.category !== 'idea');
  const councilSummaryMd =
    state.councilEntries.length === 0
      ? '_لم تُسجل مداخلات مجلس حتى الآن._'
      : state.councilEntries
          .map((entry) => {
            const seat = seatMap.get(entry.seatId);
            return `### [${entry.sessionDate}] ${seat?.titleEn ?? entry.seatId}${entry.guestRoleLabel ? ` (${entry.guestRoleLabel})` : ''}
- **Epistemic Status**: \`${entry.epistemicStatus}\`
- **Prompt Asked**: ${entry.promptAsked}
- **Verbatim Council Output**:
> ${entry.verbatimResponse.replace(/\n/g, '\n> ')}
- **Engineering Critique**: ${entry.engineeringCritique}
- **Decision**: ${entry.decisionSummary}
`;
          })
          .join('\n');

  const charterMd = `# ${state.project.name} — Stage 2: Foundational Literature & Charter

${charterSections
  .map(
    (sec) => `## ${sec.code} — ${sec.titleAr}
- **Category**: \`${sec.category}\`
- **Ratification**: \`${sec.ratification}\`
- **Epistemic Tag**: \`${sec.epistemicStatus}\`
- **Updated**: \`${sec.updatedAt}\`

${sec.bodyAr}
`,
  )
  .join('\n---\n\n')}

---

# Council Deliberation & Distribution Ledger (${state.councilEntries.length} Entries)

${councilSummaryMd}
`;

  const charterMap = new Map(state.charterSections.map((c) => [c.id, c]));
  const goals = resolveWorkspaceGoals(state);
  const stage4OpenPrecheck =
    state.project.bridgeStatus === 'locked' &&
    state.activities.some(
      (a) => a.code === 'ACT-04' && resolveExecutionStatus(a) === 'completed',
    );
  const execStatusLabel: Record<'completed' | 'partial' | 'unavailable', string> = {
    completed: 'مكتمل (completed)',
    partial: 'جزئي (partial)',
    unavailable: 'غير متاح (unavailable)',
  };
  const wfStatusLabel: Record<'success' | 'pending' | 'failed' | 'not_run', string> = {
    success: 'نجح (success)',
    pending: 'قيد التشغيل (pending)',
    failed: 'فشل (failed)',
    not_run: 'لم يُشغّل بعد (not_run)',
  };
  const activitiesMd = `# ${state.project.name} — Stage 3: Unambiguous Activities, Objectives & Gates

${state.activities
  .map((act) => {
    const ref = charterMap.get(act.charterRefId);
    const goal = resolveActivityGoal(act, goals);
    const execStatus = resolveExecutionStatus(act);
    const wfStatus = resolveWorkflowStatus(act);
    const completionPct = resolveCompletionPercent(act);
    const readinessPct = resolveD1D2ReadinessPercent(act);
    const d3Pct = resolveD3AttainmentPercent(act, stage4OpenPrecheck);
    const completionText =
      wfStatus !== 'success'
        ? 'غير معبأ (بانتظار نجاح Workflow)'
        : completionPct === null
          ? 'غير معبأ (الـ Workflow ناجح — بانتظار التقييم الرقمي)'
          : `${completionPct}%`;
    const realizationLabel =
      act.realizationStatus === 'complete'
        ? '100% (complete)'
        : act.realizationStatus === 'partial'
          ? 'partial'
          : act.realizationStatus === 'none'
            ? '0% (none)'
            : 'unspecified';
    const kpiScopeLines =
      act.kpiItems && act.kpiItems.length > 0
        ? `\n- **KPIs & Measurement Scopes**:\n${act.kpiItems
            .map((k) => `  - ${k.nameAr}: \`${k.measurementScopeAr}\``)
            .join('\n')}`
        : act.kpisAr
          ? `\n- **KPIs**: ${act.kpisAr}`
          : '';
    return `## ${act.code} (Stage ${act.stageOrder}) — ${act.titleAr}
- **Goal**: \`${goal?.code ?? 'ORPHAN_GOAL'}\` — ${goal?.titleAr ?? ''}
- **Execution Status**: \`${execStatusLabel[execStatus]}\` | **Workflow Status**: \`${wfStatusLabel[wfStatus]}\` | **D1+D2 Readiness (%)**: \`${readinessPct !== null ? `${readinessPct}%` : 'مقفل'}\` | **D3 Attainment (%)**: \`${d3Pct !== null ? `${d3Pct}%` : '[Deferred — Stage 4]'}\` | **Completion (%)**: \`${completionText}\` | **Gate Status**: \`${act.status}\` | **Realization**: \`${realizationLabel}\`${act.epistemicStatus ? ` | **Epistemic**: \`${act.epistemicStatus}\`` : ''}
- **Executor**: ${act.executorAr ?? 'غير محدد'} | **Executed At**: \`${act.executedAt ?? 'غير محدد'}\`
- **Charter Reference**: \`${ref?.code ?? act.charterRefId}\` — ${ref?.titleAr ?? ''}
- **Inputs**: ${act.inputsAr}
- **Outputs**: ${act.outputsAr}
- **Acceptance Gate (Pass/Fail)**: ${act.acceptanceGateAr}${kpiScopeLines}${act.executionMethodAr ? `\n- **Execution & Measurement**: ${act.executionMethodAr}` : ''}${act.verificationEvidenceAr ? `\n- **Verification Evidence**: ${act.verificationEvidenceAr}` : ''}
`;
  })
  .join('\n---\n\n')}
`;

  const stage4BacklogMd = `# ${state.project.name} — Stage 4: Frozen Engine Backlog (Do Not Execute Yet)

> **Status: FROZEN / DEFERRED.** No engine implementation, bridge selection, or archive extraction may start until Stages 1–3 (\`ACT-01\`, \`ACT-02\`, \`ACT-03\`) are formally closed.

## 1. Proposed Implementation Skeleton (Deferred to Stage 4)
5-directory V0 layout proposed by Systems Seat:
- \`docs/decisions/\`, \`data/{archives,ledger,registry}/\`, \`src/{adapters,constraints,linking,baseline}/\`, \`tests/\`, \`runs/\`

## 2. Candidate Engines & Bridges Parked from Council Deliberations
${state.engineCandidates
  .map(
    (eng) => `### ${eng.name}
- **Provider**: ${eng.provider}
- **Domain**: ${eng.domainAr}
- **Cadence**: ${eng.publicationCadence}
- **Revision Behavior**: ${eng.revisionBehaviorAr}
- **As-Of / Shared Data Constraint**: ${eng.asOfConstraintAr}
- **Backlog Status**: ${eng.deliberationNoteAr}
`,
  )
  .join('\n')}

## 3. Parked Validation & Pruning Mechanics (For Stage 4 Design Only)
- **Candidate Target Example**: \`SOM-BAY\` \`IPC Phase 2 -> Phase 3+\` (3-month horizon, polygon-level).
- **Candidate Physical Pruning Equation**: \`Q_max = S_0 + H + I_max - E - L\` (conditional: only apply where documented \`As-Of\` physical bounds exist; never estimate missing stocks).
- **Candidate Kill Gate**: Persistence Baseline + Rolling-Origin Holdout + \`BSS = 1 - (BS_Bridge / BS_Baseline)\` (\`BSS <= 0\` or \`< 5\` transitions => permanent closure).
`;

  const asOfSchema = {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'CDC-CHAOS Domain-Agnostic As-Of Observation Record',
    type: 'object',
    additionalProperties: false,
    required: [
      'record_id',
      'source_id',
      'series_id',
      'geo_id',
      'reference_period',
      'value',
      'unit',
      'is_imputed',
      'time',
      'vintage_id',
      'source_uri',
      'raw_sha256',
      'ingest_run_id',
      'epistemic_status',
    ],
    'x-temporal-invariants': [
      'event_time <= published_at',
      'published_at <= first_seen_at',
      'first_seen_at <= ingested_at',
      'published_at <= decision_time',
      'if revised_at != null then published_at <= revised_at and revised_at <= decision_time',
    ],
    properties: {
      record_id: {type: 'string', minLength: 1},
      source_id: {type: 'string', minLength: 1},
      series_id: {type: 'string', minLength: 1},
      geo_id: {type: 'string', minLength: 1},
      reference_period: {type: 'string', minLength: 1},
      value: {type: ['number', 'string']},
      unit: {type: 'string', minLength: 1},
      is_imputed: {
        type: 'boolean',
        const: false,
        description: 'ART-01 / ACT-03A hard gate: imputed values are disqualified as ground truth.',
      },
      time: {
        type: 'object',
        additionalProperties: false,
        required: [
          'event_time',
          'reference_period',
          'published_at',
          'first_seen_at',
          'ingested_at',
          'revised_at',
          'decision_time',
        ],
        properties: {
          event_time: {type: 'string', format: 'date-time'},
          reference_period: {type: 'string', minLength: 1},
          published_at: {type: 'string', format: 'date-time'},
          first_seen_at: {type: 'string', format: 'date-time'},
          ingested_at: {type: 'string', format: 'date-time'},
          revised_at: {type: ['string', 'null']},
          decision_time: {type: 'string', format: 'date-time'},
        },
      },
      vintage_id: {type: 'string', minLength: 1},
      source_uri: {type: 'string', format: 'uri'},
      raw_sha256: {type: 'string', pattern: '^[a-fA-F0-9]{64}$'},
      ingest_run_id: {type: 'string', minLength: 1},
      epistemic_status: {
        type: 'string',
        enum: ['verified', 'hypothesis', 'deferred', 'rejected'],
      },
    },
  };

  const stage4Open =
    state.project.bridgeStatus === 'locked' &&
    state.activities.some(
      (a) => a.code === 'ACT-04' && resolveExecutionStatus(a) === 'completed',
    );
  const stage3Closed = state.activities
    .filter((a) => a.stageOrder === 3)
    .every((a) => a.status === 'locked');

  const ARTIFACTS_BY_CODE: Record<string, string[]> = {
    'ACT-01': ['docs/IDEA_AND_VISION.md'],
    'ACT-02': ['AGENTS.md', 'docs/CHARTER.md'],
    'ACT-03A': [
      'data/registry/as_of_record.schema.json',
      'data/registry/fixtures/as_of_accept_min.json',
      'data/registry/fixtures/as_of_reject_imputed.json',
      'data/registry/fixtures/as_of_reject_future.json',
      'data/registry/fixtures/as_of_reject_missing_timestamp.json',
      'src/stage3/stage3_gate_engine.mjs',
      'tests/stage3_gates.test.mjs',
    ],
    'ACT-03E': [
      'data/registry/stage3_contracts.schema.json',
      'data/registry/fixtures/contracts_accept_min.json',
      'data/registry/fixtures/contracts_reject_imputed_reserve.json',
      'src/stage3/stage3_gate_engine.mjs',
      'tests/stage3_gates.test.mjs',
    ],
    'ACT-03B': [
      'data/registry/stage3_contracts.schema.json',
      'data/registry/fixtures/contracts_accept_min.json',
      'src/stage3/stage3_gate_engine.mjs',
      'tests/stage3_gates.test.mjs',
    ],
    'ACT-03C': [
      'data/registry/stage3_contracts.schema.json',
      'data/registry/fixtures/contracts_reject_imputed_reserve.json',
      'src/stage3/stage3_gate_engine.mjs',
      'tests/stage3_gates.test.mjs',
    ],
    'ACT-03D': [
      'data/registry/stage3_contracts.schema.json',
      'docs/SOP_STAGE3.md',
      'src/stage3/stage3_gate_engine.mjs',
      'tests/stage3_gates.test.mjs',
    ],
    'ACT-03F': [
      'docs/ARCHITECTURE_DESIGN.md',
      'data/registry/activities_matrix.json',
      'scripts/validate-activities.mjs',
    ],
    'ACT-04': [
      'docs/STAGE4_ENGINE_BACKLOG.md',
      'docs/decisions/ADR-0001-enso-palm-oil-bridge.md',
      '.github/workflows/stage4-heavy-experiments.yml',
    ],
    'ACT-04A': [
      'docs/EXECUTION_AND_STAFFING_PLAN.md',
      'src/agents/role01_data_intake.mjs',
      'src/agents/handover_contract.mjs',
      '.github/workflows/stage4-heavy-experiments.yml',
    ],
    'ACT-04B': [
      'docs/EXECUTION_AND_STAFFING_PLAN.md',
      'src/agents/handover_contract.mjs',
      'src/agents/role02_structural_analyst.mjs',
      '.github/workflows/stage4-heavy-experiments.yml',
    ],
    'ACT-04C': [
      'docs/EXECUTION_AND_STAFFING_PLAN.md',
      'src/agents/role02_structural_analyst.mjs',
      '.github/workflows/stage4-heavy-experiments.yml',
    ],
    'ACT-04D': [
      'docs/EXECUTION_AND_STAFFING_PLAN.md',
      'src/agents/role02_structural_analyst.mjs',
      'tests/agents_v0_contract.test.mjs',
      '.github/workflows/stage4-heavy-experiments.yml',
    ],
  };

  const FIXTURES_BY_CODE: Record<string, Array<[string, 'accept' | 'reject']>> = {
    'ACT-03A': [
      ['as_of_accept_min.json', 'accept'],
      ['as_of_reject_imputed.json', 'reject'],
      ['as_of_reject_future.json', 'reject'],
      ['as_of_reject_missing_timestamp.json', 'reject'],
    ],
    'ACT-03E': [
      ['contracts_accept_min.json', 'accept'],
      ['contracts_reject_imputed_reserve.json', 'reject'],
    ],
    'ACT-03B': [['contracts_accept_min.json', 'accept']],
    'ACT-03C': [['contracts_reject_imputed_reserve.json', 'reject']],
  };

  const activitiesMatrixJson = {
    version: '1.1.0',
    updated_at: state.project.lastSavedAt || new Date().toISOString(),
    goals: goals.map((g) => ({
      id: g.code,
      title: g.titleAr,
      charter_ref: charterMap.get(g.charterRefId)?.code ?? g.charterRefId,
      success_criteria: g.successCriteriaAr,
      linked_activities: state.activities
        .filter((a) => resolveActivityGoal(a, goals)?.id === g.id)
        .map((a) => a.code),
      d3_status: g.d3Status,
    })),
    activities: state.activities.map((act) => {
      const execStatus = resolveExecutionStatus(act);
      const wfStatus = resolveWorkflowStatus(act);
      const completionPct = resolveCompletionPercent(act);
      const readinessPct = resolveD1D2ReadinessPercent(act);
      const d3AttainmentPct = resolveD3AttainmentPercent(act, stage4Open);
      const goal = resolveActivityGoal(act, goals);
      const kpis = resolveActivityKpis(act);
      return {
        id: act.code,
        stage: act.stageOrder,
        goal_id: goal?.code ?? 'ORPHAN_GOAL',
        status:
          execStatus === 'completed'
            ? 'مكتمل'
            : execStatus === 'partial'
              ? 'جزئي'
              : 'غير متاح',
        workflow_status: wfStatus,
        completion_percent: completionPct,
        D1_D2_readiness_percent: readinessPct,
        D3_attainment_percent: d3AttainmentPct,
        expected_artifacts: ARTIFACTS_BY_CODE[act.code] ?? ['docs/ACTIVITIES_AND_GATES.md'],
        linked_experiments:
          act.stageOrder === 4
            ? ['stage4-heavy-experiments']
            : act.code === 'ACT-03F'
              ? ['validate-activities']
              : act.stageOrder === 3
                ? ['stage3-gates-ci', 'validate-activities']
                : ['validate-activities'],
        linked_fixtures: FIXTURES_BY_CODE[act.code] ?? [],
        completion_evidence: {
          D1_exists: execStatus === 'completed',
          D2_behavior_tested: act.stageOrder <= 3 && execStatus === 'completed',
          D3_purpose_achieved: stage4Open ? true : '[Deferred — Stage 4]',
        },
        executed_by: act.executorAr ?? 'uniqueteamyemen',
        executed_at: act.executedAt ?? act.updatedAt,
        kpi: kpis.map((k) => `${k.nameAr}: ${k.measurementScopeAr}`).join('؛ '),
        scope: kpis.map((k) => k.measurementScopeAr).join('؛ '),
      };
    }),
    gates: {
      stage3_closed: stage3Closed,
      stage4_open: stage4Open,
      reason_stage4_closed:
        'ACT-04 يفتح فقط بعد موافقة المؤسس على إغلاق المرحلة الثالثة (ACT-03A..F)',
    },
  };

  return [
    {
      path: 'AGENTS.md',
      titleAr: 'ميثاق النزاهة وقواعد التشغيل الصارمة (مختصر ملزم)',
      language: 'markdown',
      content: agentsMd,
    },
    {
      path: 'README.md',
      titleAr: 'الدليل التعريفي لتسلسل المراحل الأربع',
      language: 'markdown',
      content: readmeMd,
    },
    {
      path: 'docs/IDEA_AND_VISION.md',
      titleAr: 'المرحلة 1 — الفكرة المتكاملة ونطاقها المفهومي',
      language: 'markdown',
      content: ideaMd,
    },
    {
      path: 'docs/CHARTER.md',
      titleAr: 'المرحلة 2 — الأدبيات التأسيسية وسجل المجلس',
      language: 'markdown',
      content: charterMd,
    },
    {
      path: 'docs/ARCHITECTURE_DESIGN.md',
      titleAr: 'المرحلة 3 — وثيقة التصميم المعماري المحسومة ونموذج الأهداف GOAL-*',
      language: 'markdown',
      content: buildArchitectureDesignMd(state),
    },
    {
      path: 'docs/ACTIVITIES_AND_GATES.md',
      titleAr: 'المرحلة 3 — الأنشطة والأهداف وبوابات القبول',
      language: 'markdown',
      content: activitiesMd,
    },
    {
      path: 'docs/ACTIVITIES_INDICATORS_SOP.csv',
      titleAr: 'جدول Excel للمؤشرات وطريقة التنفيذ والقياس (CSV UTF-8)',
      language: 'csv',
      content: buildActivitiesCsv(state),
    },
    {
      path: 'docs/SOP_STAGE3.md',
      titleAr: 'المرحلة 3 — دليل الإجراءات التنفيذية والقياسية (SOP)',
      language: 'markdown',
      content: SOP_STAGE3_MD,
    },
    {
      path: 'docs/TRACEABILITY_MATRIX.md',
      titleAr: 'المرحلة 3 — مصفوفة التتبع ثنائية الاتجاه وإغلاق الفجوات',
      language: 'markdown',
      content: TRACEABILITY_MATRIX_MD,
    },
    {
      path: 'docs/STAGE4_ENGINE_BACKLOG.md',
      titleAr: 'المرحلة 4 — رف المحركات المؤجّلة (مجمّد لحين إغلاق 1–3)',
      language: 'markdown',
      content: stage4BacklogMd,
    },
    {
      path: 'docs/EXECUTION_AND_STAFFING_PLAN.md',
      titleAr: 'خطة التنفيذ، تفاصيل الموظفين المطلوبين، وخريطة تدفق الأنشطة الكاملة',
      language: 'markdown',
      content: buildExecutionAndStaffingPlanMd(state),
    },
    {
      path: 'data/registry/as_of_record.schema.json',
      titleAr: 'عقد السجل الزمني السباعي مع حظر الاستكمال التقديري (ACT-03A)',
      language: 'json',
      content: JSON.stringify(asOfSchema, null, 2),
    },
    {
      path: 'data/registry/stage3_contracts.schema.json',
      titleAr: 'عقود المرحلة 3 الكاملة (ACT-03B / C / D / E)',
      language: 'json',
      content: STAGE3_CONTRACTS_SCHEMA_JSON,
    },
    {
      path: 'data/registry/activities_matrix.json',
      titleAr: 'مصفوفة الأنشطة المهيكلة بأبعاد الإثبات الثلاثة (D1 + D2 + D3)',
      language: 'json',
      content: JSON.stringify(activitiesMatrixJson, null, 2),
    },
    {
      path: 'data/registry/fixtures/as_of_accept_min.json',
      titleAr: 'حالة اختبار D2 (قبول): سجل As-Of مكتمل وغير مقدّر',
      language: 'json',
      content: AS_OF_ACCEPT_MIN_JSON,
    },
    {
      path: 'data/registry/fixtures/as_of_reject_imputed.json',
      titleAr: 'حالة اختبار D2 (رفض): سجل مستكمل تقديرياً (is_imputed=true)',
      language: 'json',
      content: AS_OF_REJECT_IMPUTED_JSON,
    },
    {
      path: 'data/registry/fixtures/as_of_reject_future.json',
      titleAr: 'حالة اختبار D2 (رفض): تسرب مستقبلي (published_at > decision_time)',
      language: 'json',
      content: AS_OF_REJECT_FUTURE_JSON,
    },
    {
      path: 'data/registry/fixtures/as_of_reject_missing_timestamp.json',
      titleAr: 'حالة اختبار D2 (رفض): نقص طابع decision_time',
      language: 'json',
      content: AS_OF_REJECT_MISSING_TIMESTAMP_JSON,
    },
    {
      path: 'data/registry/fixtures/contracts_accept_min.json',
      titleAr: 'حالة اختبار D2 (قبول): CanonicalOutput + ReserveObservation مقيس',
      language: 'json',
      content: CONTRACTS_ACCEPT_MIN_JSON,
    },
    {
      path: 'data/registry/fixtures/contracts_reject_imputed_reserve.json',
      titleAr: 'حالة اختبار D2 (رفض): احتياطي مستكمل تقديرياً لـ ACT-03C/E',
      language: 'json',
      content: CONTRACTS_REJECT_IMPUTED_RESERVE_JSON,
    },
    {
      path: 'src/stage3/stage3_gate_engine.mjs',
      titleAr: 'محرك التحقق الحتمي لبوابات المرحلة 3 (ACT-03A..E)',
      language: 'javascript',
      content: STAGE3_GATE_ENGINE_MJS,
    },
    {
      path: 'tests/stage3_gates.test.mjs',
      titleAr: 'حزمة اختبارات القبول القطعية للمرحلة 3 (Pass / Fail / Abstain)',
      language: 'javascript',
      content: STAGE3_GATES_TEST_MJS,
    },
    {
      path: 'scripts/validate-schema-behavior.mjs',
      titleAr: 'فحص سلوك المخططات الدلالية (D2) بالقبول والرفض + x-temporal-invariants',
      language: 'javascript',
      content: VALIDATE_SCHEMA_BEHAVIOR_MJS,
    },
    {
      path: 'scripts/validate-activities.mjs',
      titleAr: 'فحص مصفوفة الأنشطة المتكامل (D1 + D2 + D3 Gate)',
      language: 'javascript',
      content: VALIDATE_ACTIVITIES_MJS,
    },
    {
      path: '.github/workflows/stage3-gates-ci.yml',
      titleAr: 'تشغيل اختبارات المرحلة 3 وبوابات القبول تلقائياً في GitHub Actions',
      language: 'yaml',
      content: STAGE3_GATES_CI_YML,
    },
    {
      path: '.github/workflows/validate-activities.yml',
      titleAr: 'فحص مصفوفة الأنشطة (D1 + D2 + D3) عند كل دفع (push)',
      language: 'yaml',
      content: VALIDATE_ACTIVITIES_YML,
    },
    {
      path: 'docs/decisions/ADR-0000-som-bay-draft.md',
      titleAr: 'مسودة القرار المعماري المؤرشفة لنسخة V0: SOM-BAY (ADR-0000)',
      language: 'markdown',
      content: ADR_0001_MD,
    },
    {
      path: 'src/agents/handover_contract.mjs',
      titleAr: 'عقد التسليم المشترك المختوم SHA-256 بين ROLE-01 وROLE-02',
      language: 'javascript',
      content: HANDOVER_CONTRACT_MJS,
    },
    {
      path: 'src/agents/role01_data_intake.mjs',
      titleAr: 'الوكيل التنفيذي ROLE-01 — سحب الخام، الطوابع الـ 7، والمهارات الـ 6',
      language: 'javascript',
      content: ROLE01_DATA_INTAKE_MJS,
    },
    {
      path: 'src/agents/role02_structural_analyst.mjs',
      titleAr: 'الوكيل التنفيذي ROLE-02 — الاستدلال البنيوي والتكذيب والمهارات الـ 6',
      language: 'javascript',
      content: ROLE02_STRUCTURAL_ANALYST_MJS,
    },
    {
      path: 'tests/agents_v0_contract.test.mjs',
      titleAr: 'اختبارات العقود والمهارات لـ ROLE-01 وROLE-02 (4 اختبارات حتمية)',
      language: 'javascript',
      content: AGENTS_V0_CONTRACT_TEST_MJS,
    },
    {
      path: '.github/workflows/stage4-heavy-experiments.yml',
      titleAr: 'تشغيل التجارب الكبيرة والاختبارات التاريخية في GitHub Actions (مقفول لحين إغلاق 3)',
      language: 'yaml',
      content: STAGE4_HEAVY_EXPERIMENTS_YML,
    },
  ];
}
