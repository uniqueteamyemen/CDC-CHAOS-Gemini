import type {
  ActivityKpiItem,
  ProjectGoal,
  WorkActivity,
  WorkflowRunStatus,
  WorkspaceState,
} from '../types/workspace';
import {DEFAULT_GOALS} from './architectureDesignDoc';

interface ActivitySopDetail {
  kpisAr: string;
  executionMethodAr: string;
  measurementRuleAr: string;
  verificationEvidenceAr: string;
}

const SOP_DETAILS_BY_CODE: Record<string, ActivitySopDetail> = {
  'ACT-01': {
    kpisAr: 'نسبة تغطية البنود المفهومية 4/4 (100%)؛ عدد التناقضات المنطقية = 0',
    executionMethodAr:
      '1) صياغة القدرات الثلاث (IDEA-01). 2) إسقاط الهمسات واعتماد مساري الاقتران (IDEA-02). 3) ضبط فجوة الاستيعاب واستبعاد الأسواق الفورية (IDEA-03). 4) تثبيت المخرج الثلاثي (IDEA-04).',
    measurementRuleAr:
      'PASS: اكتمال البنود IDEA-01..04 وخلوها من التناقض ومطابقتها لمداولات المجلس 1-3 | FAIL: أي خلط مفاهيمي أو ادعاء تنبؤ 100%.',
    verificationEvidenceAr: 'docs/IDEA_AND_VISION.md (معتمد ومقفول)',
  },
  'ACT-02': {
    kpisAr: 'نسبة تغطية بنود الميثاق 4/4 (100%)؛ توثيق جلسات المجلس = 7/7',
    executionMethodAr:
      '1) فصل القواعد التشغيلية في AGENTS.md. 2) تثبيت بنود ART-01..04 في CHARTER.md. 3) أرشفة مخرجات المجلس السبعة حرفياً مع النقد الهندسي.',
    measurementRuleAr:
      'PASS: اتساق الأدبيات وخلوها من الاختلاق ومن خلط المراحل | FAIL: غياب وسم معرفي أو خلط التوقعات بالحقائق.',
    verificationEvidenceAr: 'AGENTS.md + docs/CHARTER.md (معتمد ومقفول)',
  },
  'ACT-03A': {
    kpisAr:
      'الحقول الإلزامية المفحوصة 14/14؛ نسبة رفض is_imputed=true = 100%؛ نسبة رفض published_at > decision_time = 100%',
    executionMethodAr:
      '1) فحص مخطط as_of_record.schema.json. 2) فحص raw_sha256 (64-hex) وis_imputed === false. 3) فحص ترتيب الطوابع السبعة وشرط published_at <= decision_time عبر validateAsOfRecord.',
    measurementRuleAr:
      'PASS: errors.length === 0 | FAIL: نقص أي طابع أو is_imputed !== false أو وجود تسرب زمني.',
    verificationEvidenceAr:
      'data/registry/as_of_record.schema.json + validateAsOfRecord + tests/stage3_gates.test.mjs (2/2 PASS)',
  },
  'ACT-03E': {
    kpisAr:
      'نسبة رفض طرق القياس التخمينية = 100%؛ نسبة التآكل erosion_ratio = 1 - (current_level / measured_capacity) ضمن [0, 1]',
    executionMethodAr:
      '1) التحقق من as_of_record. 2) قبول طرق القياس المقيسة فقط (direct_gauge / audited_stock / instrumented_inventory) مع is_imputed === false. 3) حساب erosion_ratio ومقارنته بعتبة fragilityThreshold.',
    measurementRuleAr:
      'FRAGILE: erosion_ratio >= threshold | STABLE: erosion_ratio < threshold | ABSTAIN_NO_EVIDENCE: عند غياب قياس غير مستكمل.',
    verificationEvidenceAr:
      'stage3_contracts.schema.json ($defs.ReserveObservation) + evaluateReserveAndReadiness + tests/stage3_gates.test.mjs (1/1 PASS)',
  },
  'ACT-03B': {
    kpisAr:
      'عدد العناقيد المستقلة independent_cluster_count؛ نسبة دمج المصادر المشتركة = 100%؛ حالات خلط No Evidence بـ Absence = 0',
    executionMethodAr:
      '1) فحص تسجيل upstream_root_ids لكل مصدر في EvidenceDependencyGraph. 2) دمج المصادر المشتركة في جذر واحد داخل عنقود وحيد. 3) إصدار CanonicalOutput مع وسم فئة الغياب.',
    measurementRuleAr:
      'PASS: توفر عنقودين مستقلين (>=2) أو تعارض موثق | ABSTAIN: عنقود وحيد أو فراغ الأدلة | FAIL: مصدر مجهول النسب.',
    verificationEvidenceAr:
      'stage3_contracts.schema.json (CanonicalOutput) + evaluateEvidenceIndependenceAndOutput + tests/stage3_gates.test.mjs (1/1 PASS)',
  },
  'ACT-03C': {
    kpisAr:
      'نسبة استبعاد الأسواق الفورية = 100%؛ إثبات تآكل الاحتياطي/التشغيل بعد published_at؛ مجموع حمل صدمتين مستقلتين > current_level',
    executionMethodAr:
      '1) استبعاد INSTANT_ABSORPTION فوراً. 2) استدعاء مخرج ACT-03E عند decision_time وpublished_at. 3) إثبات Consequential Assimilation Lag. 4) تقييم مسار الهشاشة أو Compound Shock Override.',
    measurementRuleAr:
      'ACTIVATED: تحقق مسار منضبط + فجوة استيعاب مؤثرة | EXCLUDED / NO_LAG / PRUNED خلاف ذلك.',
    verificationEvidenceAr:
      'stage3_contracts.schema.json (CouplingEvaluationInput) + evaluateCouplingAndAssimilationLag + tests/stage3_gates.test.mjs (1/1 PASS)',
  },
  'ACT-03D': {
    kpisAr:
      'استقلال adr_id عن run_id = 100%؛ طيّات Rolling-Origin >= min_folds؛ تحولات فعلية >= min_transitions؛ mean_bss = mean(1 - bs_candidate/bs_baseline)',
    executionMethodAr:
      '1) فصل ADR-XXXX عن RUN-ID وتوثيق replay_hash. 2) فحص تسلسل الطيّات بدون تسرب (train_end <= eval_start < eval_end). 3) مقارنة mean_bss بعتبة kill_gate_min_bss.',
    measurementRuleAr:
      'PASS: actual_transitions >= min_transitions و mean_bss > kill_gate_min_bss | KILL_PERMANENTLY: عند العجز أمام خط الأساس | FAIL: تسرب أو خلط هويات.',
    verificationEvidenceAr:
      'stage3_contracts.schema.json (AdrAndRunRecord) + evaluateAdrSeparationAndKillGate + tests/stage3_gates.test.mjs (1/1 PASS)',
  },
  'ACT-03F': {
    kpisAr:
      'تغطية ربط الأنشطة بالأهداف (GOAL-001..004) = 100% (0 يتيمة/غير مخدومة)؛ حسم القرارات المعمارية = 5/5 قرارات في ARCHITECTURE_DESIGN.md',
    executionMethodAr:
      '1) توثيق القرارات الخمسة في ARCHITECTURE_DESIGN.md. 2) ترقية Goal إلى كيان أولي GOAL-*. 3) فرض التزامن وفصل D1+D2 عن D3 عبر validate-activities.yml.',
    measurementRuleAr:
      'PASS: وجود docs/ARCHITECTURE_DESIGN.md و0 ORPHAN_GOALS و0 UNSERVED_GOALS | FAIL: أي هدف غير مخدوم أو نشاط بلا GOAL-*.',
    verificationEvidenceAr:
      'docs/ARCHITECTURE_DESIGN.md + scripts/validate-activities.mjs (GOAL-* & D1+D2/D3)',
  },
  'ACT-04': {
    kpisAr: 'نسبة نجاح tests/stage3_gates.test.mjs = 7/7 (100%)؛ نسبة قفل ACT-03A..F = 6/6',
    executionMethodAr:
      '1) اعتماد قفل ACT-03A..F من المؤسس. 2) إصدار ADR-0001 مع Frozen Vintage Snapshot. 3) تشغيل التجارب الثقيلة حصرياً عبر stage4-heavy-experiments.yml.',
    measurementRuleAr:
      'PASS: نجاح 100% للاختبارات + قفل المرحلة 3 من المؤسس | مجمّد (unstarted) قبل تحقق الشرطين.',
    verificationEvidenceAr: '.github/workflows/stage4-heavy-experiments.yml + docs/ARCHITECTURE_DESIGN.md',
  },
  'ACT-04A': {
    kpisAr: 'نسبة السجلات غير المقدّرة = 100%؛ تغطية النوافذ التاريخية لـ SOM-BAY >= 80%',
    executionMethodAr:
      '1) تجميد أرشيف CHIRPS وFEWS NET الخام مع raw_sha256. 2) فصل النسخ الأولية والنهائية وdecision_time. 3) تمرير السجلات عبر validateAsOfRecord.',
    measurementRuleAr:
      'HARD: 0 تسرب زمني و0 قيم مستكملة | RELATIVE: تغطية >= 80% من نوافذ SOM-BAY التاريخية.',
    verificationEvidenceAr: 'docs/EXECUTION_AND_STAFFING_PLAN.md + .github/workflows/stage4-heavy-experiments.yml',
  },
  'ACT-04B': {
    kpisAr: 'عزل Shared Data Trap = 100%؛ توثيق Blind Spots وABSTAIN = 100%',
    executionMethodAr:
      '1) قياس الاحتياطيات عبر SYS-L2 قبل الاقتران. 2) تسجيل نسب CHIRPS وFEWS NET في EvidenceDependencyGraph. 3) عزل العدم عن غياب الدليل.',
    measurementRuleAr:
      'HARD: 0 دمج مزيف للمصادر المشتركة و0 تقدير للاحتياطي | RELATIVE: توثيق كامل لنقاط العمى.',
    verificationEvidenceAr: 'docs/EXECUTION_AND_STAFFING_PLAN.md + .github/workflows/stage4-heavy-experiments.yml',
  },
  'ACT-04C': {
    kpisAr: 'خفض الإنذارات الخاطئة نسبياً؛ مطابقة CanonicalOutput = 100%',
    executionMethodAr:
      '1) فلترة الصدمات فوق noise_floor. 2) التحقق من Consequential Assimilation Lag. 3) إصدار Convergence / Divergence / Blind Spots.',
    measurementRuleAr:
      'RELATIVE: تفوّق في تنقية الضجيج مقارنة بالتقاطعات الساذجة دون إخفاء التعارضات.',
    verificationEvidenceAr: 'docs/EXECUTION_AND_STAFFING_PLAN.md + .github/workflows/stage4-heavy-experiments.yml',
  },
  'ACT-04D': {
    kpisAr: 'التحولات الفعلية >= 5؛ mean_bss أمام Persistence/ML1 > 0',
    executionMethodAr:
      '1) تشغيل طيّات Rolling-Origin في GitHub Actions. 2) تمرير النتيجة عبر evaluateAdrSeparationAndKillGate. 3) حسم التوسع أو KILL_PERMANENTLY.',
    measurementRuleAr:
      'RELATIVE W/ KILL FLOOR: mean_bss <= 0 أو < 5 تحولات => KILL_PERMANENTLY | 0..0.05 إشارة حذرة | > 0.10 نجاح للتوسع.',
    verificationEvidenceAr: '.github/workflows/stage4-heavy-experiments.yml + docs/EXECUTION_AND_STAFFING_PLAN.md',
  },
};

export function resolveActivityKpis(act: WorkActivity): ActivityKpiItem[] {
  if (act.kpiItems && act.kpiItems.length > 0) {
    return act.kpiItems;
  }
  const raw = (act.kpisAr ?? SOP_DETAILS_BY_CODE[act.code]?.kpisAr ?? '').trim();
  if (!raw) {
    return [
      {
        id: `${act.id}-kpi-1`,
        nameAr: 'مؤشر الالتزام ببوابة القبول',
        measurementScopeAr: '100% اجتياز',
      },
    ];
  }
  const parts = raw
    .split(/[؛\n]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.map((part, idx) => {
    const eqIndex = part.indexOf('=');
    if (eqIndex > 0) {
      return {
        id: `${act.id}-kpi-${idx + 1}`,
        nameAr: part.slice(0, eqIndex).trim(),
        measurementScopeAr: part.slice(eqIndex + 1).trim(),
      };
    }
    return {
      id: `${act.id}-kpi-${idx + 1}`,
      nameAr: part,
      measurementScopeAr: 'وفق المعيار المحدد',
    };
  });
}

export function formatKpisSummary(items: ActivityKpiItem[]): string {
  return items
    .map((k) =>
      k.measurementScopeAr.trim()
        ? `${k.nameAr.trim()} (${k.measurementScopeAr.trim()})`
        : k.nameAr.trim(),
    )
    .filter(Boolean)
    .join('؛ ');
}

export function resolveExecutionStatus(
  act: WorkActivity,
): 'completed' | 'partial' | 'unavailable' {
  if (
    act.executionStatus === 'completed' ||
    act.executionStatus === 'partial' ||
    act.executionStatus === 'unavailable'
  ) {
    return act.executionStatus;
  }
  if (act.realizationStatus === 'complete' || act.status === 'locked') {
    return 'completed';
  }
  if (act.realizationStatus === 'partial' || act.status === 'in_review') {
    return 'partial';
  }
  return 'unavailable';
}

export function resolveWorkflowStatus(act: WorkActivity): WorkflowRunStatus {
  if (
    act.workflowStatus === 'success' ||
    act.workflowStatus === 'failed' ||
    act.workflowStatus === 'pending' ||
    act.workflowStatus === 'not_run'
  ) {
    return act.workflowStatus;
  }
  if (act.stageOrder <= 3 && resolveExecutionStatus(act) === 'completed') {
    return 'success';
  }
  return 'not_run';
}

export function resolveWorkspaceGoals(state: WorkspaceState): ProjectGoal[] {
  return state.goals && state.goals.length > 0 ? state.goals : DEFAULT_GOALS;
}

export function resolveActivityGoal(
  act: WorkActivity,
  goals: ProjectGoal[],
): ProjectGoal | undefined {
  if (act.goalId) {
    const exact = goals.find((g) => g.id === act.goalId || g.code === act.goalId);
    if (exact) return exact;
  }
  if (act.stageOrder <= 2) return goals.find((g) => g.code === 'GOAL-001');
  if (act.code === 'ACT-03F') return goals.find((g) => g.code === 'GOAL-003');
  if (act.stageOrder === 3) return goals.find((g) => g.code === 'GOAL-002');
  return goals.find((g) => g.code === 'GOAL-004');
}

export function resolveD1D2ReadinessPercent(act: WorkActivity): number | null {
  const wf = resolveWorkflowStatus(act);
  if (wf !== 'success') return null;
  const exec = resolveExecutionStatus(act);
  if (exec === 'completed') return 100;
  if (exec === 'partial') return 50;
  return 0;
}

export function resolveD3AttainmentPercent(
  act: WorkActivity,
  stage4Open: boolean,
): number | null {
  if (!stage4Open && act.stageOrder >= 3) {
    return null;
  }
  return resolveCompletionPercent(act);
}

export function resolveCompletionPercent(act: WorkActivity): number | null {
  if (resolveWorkflowStatus(act) !== 'success') {
    return null;
  }
  if (typeof act.completionPercent === 'number' && Number.isFinite(act.completionPercent)) {
    return Math.max(0, Math.min(100, Math.round(act.completionPercent)));
  }
  return null;
}

function escapeCsvCell(value: string): string {
  const normalized = value.replace(/\r?\n/g, ' | ');
  if (/[",]/.test(normalized)) {
    return `"${normalized.replace(/"/g, '""')}"`;
  }
  return normalized;
}

const EXECUTION_STATUS_LABELS: Record<'completed' | 'partial' | 'unavailable', string> = {
  completed: 'مكتمل',
  partial: 'جزئي',
  unavailable: 'غير متاح',
};

const WORKFLOW_STATUS_LABELS: Record<WorkflowRunStatus, string> = {
  success: 'نجح',
  pending: 'قيد التشغيل',
  failed: 'فشل',
  not_run: 'لم يُشغّل بعد',
};

const REALIZATION_LABELS: Record<string, string> = {
  none: '0%',
  partial: 'جزئي',
  complete: 'مكتمل (100%)',
};

export function buildActivitiesCsv(state: WorkspaceState): string {
  const charterMap = new Map(state.charterSections.map((c) => [c.id, c]));
  const goals = resolveWorkspaceGoals(state);
  const stage4Open =
    state.project.bridgeStatus === 'locked' &&
    state.activities.some(
      (a) => a.code === 'ACT-04' && resolveExecutionStatus(a) === 'completed',
    );
  const headers = [
    'رمز النشاط',
    'المرحلة',
    'الهدف المربوط (GOAL)',
    'النشاط / الهدف',
    'المرجع في الميثاق',
    'حالة التنفيذ (مكتمل/جزئي/غير متاح)',
    'حالة Workflow',
    'نسبة الإنجاز الفعلي (%)',
    'جاهزية البوابة (D1+D2 %)',
    'الغرض الميداني (D3)',
    'بوابة الاعتماد',
    'المنفّذ (Executor)',
    'تاريخ/موعد التنفيذ',
    'بيئة الاختبارات والتجارب الكبيرة',
    'حالة التجسيد المادي',
    'الوسم المعرفي',
    'المدخلات',
    'المخرجات المادية',
    'المؤشرات القابلة للقياس (KPIs)',
    'نطاق القياس لكل مؤشر',
    'طريقة التنفيذ (الخطوات)',
    'طريقة القياس ومعيار القبول (Pass/Fail)',
    'دليل التحقق المادي',
  ];

  const rows = state.activities.map((act) => {
    const refCode = charterMap.get(act.charterRefId)?.code ?? act.charterRefId;
    const goal = resolveActivityGoal(act, goals);
    const goalCode = goal?.code ?? 'ORPHAN_GOAL';
    const sop = SOP_DETAILS_BY_CODE[act.code];
    const kpiItems = resolveActivityKpis(act);
    const kpisSummary = kpiItems.map((k) => k.nameAr).join('؛ ') || act.kpisAr || sop?.kpisAr || '—';
    const scopesSummary = kpiItems
      .map((k) => `${k.nameAr}: ${k.measurementScopeAr}`)
      .join('؛ ');
    const execStatus = resolveExecutionStatus(act);
    const wfStatus = resolveWorkflowStatus(act);
    const completionPct = resolveCompletionPercent(act);
    const readinessPct = resolveD1D2ReadinessPercent(act);
    const completionCell =
      wfStatus !== 'success'
        ? 'غير معبأ (بانتظار نجاح Workflow)'
        : completionPct === null
          ? 'غير معبأ (الـ Workflow ناجح — بانتظار التقييم الرقمي)'
          : `${completionPct}%`;
    const readinessCell =
      readinessPct === null ? 'مقفل (بانتظار نجاح Workflow)' : `${readinessPct}%`;
    const d3Cell =
      stage4Open
        ? completionPct !== null
          ? `${completionPct}% (مقيس في Stage 4)`
          : 'قيد القياس (Stage 4)'
        : '[Deferred — Stage 4]';
    const execEnv =
      act.workflowPath ||
      (act.executionRunner === 'governance_review'
        ? '.github/workflows/validate-activities.yml'
        : 'GitHub Actions (.github/workflows)');
    const realization =
      REALIZATION_LABELS[act.realizationStatus ?? (act.stageOrder <= 3 ? 'complete' : 'none')] ??
      '0%';
    const epistemic = act.epistemicStatus ?? (act.stageOrder <= 3 ? 'verified' : 'deferred');

    return [
      act.code,
      `0${act.stageOrder}`,
      goalCode,
      act.titleAr,
      refCode,
      EXECUTION_STATUS_LABELS[execStatus],
      WORKFLOW_STATUS_LABELS[wfStatus],
      completionCell,
      readinessCell,
      d3Cell,
      act.status,
      act.executorAr ?? 'غير محدد',
      act.executedAt ?? 'غير محدد',
      execEnv,
      realization,
      epistemic,
      act.inputsAr,
      act.outputsAr,
      kpisSummary,
      scopesSummary,
      act.executionMethodAr ?? sop?.executionMethodAr ?? act.outputsAr,
      act.acceptanceGateAr ?? sop?.measurementRuleAr ?? '—',
      act.verificationEvidenceAr ?? sop?.verificationEvidenceAr ?? '—',
    ];
  });

  const csvBody = [headers, ...rows]
    .map((row) => row.map((cell) => escapeCsvCell(String(cell))).join(','))
    .join('\r\n');

  // UTF-8 BOM ensures Microsoft Excel opens Arabic characters cleanly without encoding garbling.
  return `\uFEFF${csvBody}\r\n`;
}

