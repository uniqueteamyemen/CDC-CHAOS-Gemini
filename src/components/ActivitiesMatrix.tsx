import {
  ArrowDown,
  ArrowLeft,
  Check,
  Copy,
  Cpu,
  Download,
  Edit3,
  ExternalLink,
  FileCode2,
  FileSpreadsheet,
  GitBranch,
  LayoutList,
  Lock,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Table2,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {Fragment, useMemo, useState} from 'react';
import type {
  ActivityKpiItem,
  ActivityStatus,
  EpistemicStatus,
  ExecutionStatusOption,
  RealizationStatus,
  WorkActivity,
  WorkflowRunStatus,
  WorkspaceState,
} from '../types/workspace';
import {
  buildActivitiesCsv,
  formatKpisSummary,
  resolveActivityGoal,
  resolveActivityKpis,
  resolveCompletionPercent,
  resolveD1D2ReadinessPercent,
  resolveExecutionStatus,
  resolveWorkflowStatus,
  resolveWorkspaceGoals,
} from '../utils/activitiesCsv';
import {
  ACTIVITY_FLOW_TOPOLOGY,
  STAFFING_ROLES,
  buildExecutionAndStaffingPlanMd,
} from '../utils/executionAndStaffingPlan';
import {ADR_0001_MD} from '../utils/stage4AgentsArtifacts';

interface ActivitiesMatrixProps {
  workspace: WorkspaceState;
  onUpdateWorkspace: (next: WorkspaceState) => void;
  onNotify: (msg: string) => void;
}

const EXECUTION_STATUS_META: Record<
  ExecutionStatusOption,
  {label: string; cls: string; realization: RealizationStatus}
> = {
  completed: {label: 'مكتمل', cls: 'text-emerald-800', realization: 'complete'},
  partial: {label: 'جزئي', cls: 'text-amber-800', realization: 'partial'},
  unavailable: {label: 'غير متاح', cls: 'text-slate-500', realization: 'none'},
};

const WORKFLOW_STATUS_META: Record<
  WorkflowRunStatus,
  {label: string; cls: string}
> = {
  success: {label: 'نجح Workflow', cls: 'text-emerald-800'},
  pending: {label: 'قيد التشغيل', cls: 'text-amber-800'},
  failed: {label: 'فشل Workflow', cls: 'text-red-700'},
  not_run: {label: 'لم يُشغّل بعد', cls: 'text-slate-500'},
};

const GATE_STATUS_META: Record<ActivityStatus, {label: string; cls: string}> = {
  unstarted: {label: 'غير مبدوء', cls: 'text-slate-600'},
  in_review: {label: 'قيد المراجعة', cls: 'text-amber-800'},
  locked: {label: 'معتمد ومقفول', cls: 'text-emerald-800'},
  deferred: {label: 'مؤجّل', cls: 'text-slate-500'},
};

const EPISTEMIC_LABELS: Record<EpistemicStatus, string> = {
  verified: 'موثّق [Verified]',
  hypothesis: 'فرضية [Hypothesis]',
  deferred: 'مؤجّل [Deferred]',
  rejected: 'مرفوض [Rejected]',
};

type ViewMode = 'table' | 'cards' | 'flow' | 'agents';

interface AgentsVerifyResponse {
  ok: boolean;
  epistemicNote?: string;
  verifiedAt?: string;
  role01SkillsCount?: number;
  role02SkillsCount?: number;
  intakeSummary?: {
    datasets_ingested: number;
    records_accepted: number;
    records_quarantined_imputed: number;
    records_rejected_temporal: number;
    spatial_checks_passed: number;
    spatial_checks_failed: number;
    revision_drift_detected: number;
    blind_spots_logged: number;
    bundle_sha256: string;
  };
  blindSpots?: string[];
  handoverCheck?: {
    passed: boolean;
    status: string;
    errors: string[];
  };
  role02Result?: {
    passed: boolean;
    status: string;
    deterministic_reproducible: boolean;
    result_sha256: string;
    analysis?: {
      structuralErosion?: {
        status: string;
        q_max: number | null;
        pruned_states: string[];
        readiness?: {readiness: string; erosion_ratio: number | null};
      };
      epistemicMap?: {
        status: string;
        output?: {
          independent_cluster_count: number;
          convergence: string[];
          divergence: string[];
          blind_spots: string[];
          epistemic_absence_class: string;
          abstain_reason: string | null;
        };
      };
      falsification?: {
        decision: string;
        calibration_tier: string;
        mean_bss: number;
        actual_transitions: number;
        replay_hash: string;
      };
    };
  };
  tapOutput?: string;
  error?: string;
}

export function ActivitiesMatrix({
  workspace,
  onUpdateWorkspace,
  onNotify,
}: ActivitiesMatrixProps) {
  const [viewMode, setViewMode] = useState<ViewMode>('table');
  const [selectedFlowCode, setSelectedFlowCode] = useState<string>('ACT-04');
  const [agentsVerifyRunning, setAgentsVerifyRunning] = useState(false);
  const [agentsVerifyResult, setAgentsVerifyResult] =
    useState<AgentsVerifyResponse | null>(null);
  const [agentsVerifyError, setAgentsVerifyError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [execFilter, setExecFilter] = useState<ExecutionStatusOption | 'all'>('all');
  const [stageFilter, setStageFilter] = useState<0 | 1 | 2 | 3 | 4>(0);
  const [showAddForm, setShowAddForm] = useState(false);
  const [hoveredActId, setHoveredActId] = useState<string | null>(null);

  // Direct inline drafts for KPI measurement scope inputs: key = `${actId}::${kpiId}`
  const [scopeDrafts, setScopeDrafts] = useState<Record<string, string>>({});
  // Direct inline drafts for executor, executedAt, and completionPercent: key = `${actId}`
  const [executorDrafts, setExecutorDrafts] = useState<Record<string, string>>({});
  const [executedAtDrafts, setExecutedAtDrafts] = useState<Record<string, string>>({});
  const [completionDrafts, setCompletionDrafts] = useState<Record<string, string>>({});
  const [syncingActions, setSyncingActions] = useState(false);

  // Quick add KPI inline state per activity
  const [quickAddActId, setQuickAddActId] = useState<string | null>(null);
  const [quickKpiName, setQuickKpiName] = useState('');
  const [quickKpiScope, setQuickKpiScope] = useState('');

  // Inline full-row editor state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    titleAr: string;
    charterRefId: string;
    goalId: string;
    executorAr: string;
    executedAt: string;
    inputsAr: string;
    outputsAr: string;
    kpiItems: ActivityKpiItem[];
    executionMethodAr: string;
    acceptanceGateAr: string;
    verificationEvidenceAr: string;
  } | null>(null);

  const goals = useMemo(() => resolveWorkspaceGoals(workspace), [workspace]);

  // Add Activity form state
  const [newCode, setNewCode] = useState('');
  const [newStage, setNewStage] = useState<1 | 2 | 3 | 4>(3);
  const [newTitle, setNewTitle] = useState('');
  const [newCharterRef, setNewCharterRef] = useState(
    workspace.charterSections[0]?.id ?? '',
  );
  const [newGoalId, setNewGoalId] = useState(goals[1]?.id ?? goals[0]?.id ?? 'goal-02');
  const [newExecStatus, setNewExecStatus] = useState<ExecutionStatusOption>('unavailable');
  const [newExecutor, setNewExecutor] = useState(
    'GitHub Actions CI (ubuntu-latest)',
  );
  const [newExecutedAt, setNewExecutedAt] = useState('');
  const [newInputs, setNewInputs] = useState('');
  const [newOutputs, setNewOutputs] = useState('');
  const [newKpiName, setNewKpiName] = useState('');
  const [newKpiScope, setNewKpiScope] = useState('');
  const [newMethod, setNewMethod] = useState('');
  const [newGate, setNewGate] = useState('');

  const charterMap = useMemo(
    () => new Map(workspace.charterSections.map((c) => [c.id, c])),
    [workspace.charterSections],
  );
  const goalMap = useMemo(() => new Map(goals.map((g) => [g.id, g])), [goals]);

  const matrixMetrics = useMemo(() => {
    const total = workspace.activities.length;
    const completed = workspace.activities.filter(
      (a) => resolveExecutionStatus(a) === 'completed',
    ).length;
    const partial = workspace.activities.filter(
      (a) => resolveExecutionStatus(a) === 'partial',
    ).length;
    const unavailable = workspace.activities.filter(
      (a) => resolveExecutionStatus(a) === 'unavailable',
    ).length;
    const wfSuccessCount = workspace.activities.filter(
      (a) => resolveWorkflowStatus(a) === 'success',
    ).length;
    const filledCompletions = workspace.activities
      .map((a) => resolveCompletionPercent(a))
      .filter((v): v is number => v !== null);
    const avgCompletion =
      filledCompletions.length > 0
        ? Math.round(
            filledCompletions.reduce((acc, n) => acc + n, 0) / filledCompletions.length,
          )
        : null;
    const totalKpis = workspace.activities.reduce(
      (acc, a) => acc + resolveActivityKpis(a).length,
      0,
    );
    const orphans = workspace.activities.filter(
      (a) => !charterMap.has(a.charterRefId),
    ).length;
    const orphanGoals = workspace.activities.filter(
      (a) => !resolveActivityGoal(a, goals),
    ).length;
    const servedGoalIds = new Set(
      workspace.activities
        .map((a) => resolveActivityGoal(a, goals)?.id)
        .filter((id): id is string => Boolean(id)),
    );
    const unservedGoals = goals.filter((g) => !servedGoalIds.has(g.id)).length;
    return {
      total,
      completed,
      partial,
      unavailable,
      wfSuccessCount,
      filledCount: filledCompletions.length,
      avgCompletion,
      totalKpis,
      orphans,
      orphanGoals,
      unservedGoals,
    };
  }, [workspace.activities, charterMap, goals]);

  const filteredActivities = useMemo(() => {
    return workspace.activities.filter((act) => {
      if (execFilter !== 'all' && resolveExecutionStatus(act) !== execFilter) {
        return false;
      }
      if (stageFilter !== 0 && act.stageOrder !== stageFilter) return false;
      if (search.trim()) {
        const needle = search.trim().toLowerCase();
        const refCode = charterMap.get(act.charterRefId)?.code ?? '';
        const kpiText = resolveActivityKpis(act)
          .map((k) => `${k.nameAr} ${k.measurementScopeAr}`)
          .join(' ');
        const hay = `${act.code} ${refCode} ${act.titleAr} ${act.executorAr ?? ''} ${act.executedAt ?? ''} ${act.inputsAr} ${act.outputsAr} ${kpiText} ${act.executionMethodAr ?? ''} ${act.acceptanceGateAr}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [workspace.activities, execFilter, stageFilter, search, charterMap]);

  const patchActivity = (
    id: string,
    patch: Partial<WorkActivity>,
    message: string,
  ) => {
    const next = workspace.activities.map((a) =>
      a.id === id ? {...a, ...patch, updatedAt: new Date().toISOString()} : a,
    );
    onUpdateWorkspace({...workspace, activities: next});
    onNotify(message);
  };

  const handleExecutionStatusChange = (
    act: WorkActivity,
    nextStatus: ExecutionStatusOption,
  ) => {
    const meta = EXECUTION_STATUS_META[nextStatus];
    const shouldStampTime =
      nextStatus !== 'unavailable' &&
      (!act.executedAt || act.executedAt.includes('غير متاح'));
    const nextExecutedAt =
      nextStatus === 'unavailable'
        ? act.executedAt || 'غير متاح بعد'
        : shouldStampTime
          ? new Date().toISOString()
          : act.executedAt;

    patchActivity(
      act.id,
      {
        executionStatus: nextStatus,
        realizationStatus: meta.realization,
        executedAt: nextExecutedAt,
      },
      `تم تحديث حالة تنفيذ ${act.code} إلى "${meta.label}".`,
    );
  };

  const commitExecutor = (act: WorkActivity) => {
    const draft = executorDrafts[act.id];
    if (draft === undefined) return;
    const trimmed = draft.trim();
    setExecutorDrafts((prev) => {
      const next = {...prev};
      delete next[act.id];
      return next;
    });
    if (trimmed === (act.executorAr ?? '')) return;
    patchActivity(
      act.id,
      {executorAr: trimmed || 'غير محدد'},
      `تم تحديث اسم المنفّذ للنشاط ${act.code}.`,
    );
  };

  const commitExecutedAt = (act: WorkActivity) => {
    const draft = executedAtDrafts[act.id];
    if (draft === undefined) return;
    const trimmed = draft.trim();
    setExecutedAtDrafts((prev) => {
      const next = {...prev};
      delete next[act.id];
      return next;
    });
    if (trimmed === (act.executedAt ?? '')) return;
    patchActivity(
      act.id,
      {executedAt: trimmed || 'غير محدد'},
      `تم تحديث وقت التنفيذ للنشاط ${act.code}.`,
    );
  };

  const handleWorkflowStatusChange = (
    act: WorkActivity,
    nextWf: WorkflowRunStatus,
  ) => {
    // Epistemic rule: completionPercent CANNOT be populated unless workflowStatus === 'success'.
    // Switching workflowStatus to 'success' unlocks the field (leaving it null if previously unset)
    // WITHOUT automatically treating workflow exit-0 as 100% KPI attainment.
    const nextCompletion = nextWf === 'success' ? resolveCompletionPercent(act) : null;
    if (nextWf !== 'success') {
      setCompletionDrafts((prev) => {
        const next = {...prev};
        delete next[act.id];
        return next;
      });
    }
    patchActivity(
      act.id,
      {
        workflowStatus: nextWf,
        completionPercent: nextCompletion,
      },
      nextWf === 'success'
        ? `تم تثبيت نجاح Workflow للنشاط ${act.code} — يمكنك الآن تعبئة نسبة الإنجاز الفعلية بناءً على الأرقام.`
        : `تم قفل ومسح نسبة الإنجاز للنشاط ${act.code} لأن الـ Workflow لم ينجح.`,
    );
  };

  const commitCompletionPercent = (act: WorkActivity) => {
    const draft = completionDrafts[act.id];
    if (draft === undefined) return;
    setCompletionDrafts((prev) => {
      const next = {...prev};
      delete next[act.id];
      return next;
    });
    if (resolveWorkflowStatus(act) !== 'success') {
      onNotify(
        `ممنوع: لا يمكن تعبئة نسبة الإنجاز للنشاط ${act.code} إلا بعد نجاح الـ Workflow.`,
      );
      return;
    }
    const trimmed = draft.trim().replace(/%$/, '');
    if (!trimmed) {
      if (act.completionPercent !== null && act.completionPercent !== undefined) {
        patchActivity(
          act.id,
          {completionPercent: null},
          `تم تفريغ نسبة الإنجاز للنشاط ${act.code} لحين التحقق الرقمي.`,
        );
      }
      return;
    }
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < 0 || num > 100) {
      onNotify('يرجى إدخال نسبة إنجاز صحيحة بين 0 و 100.');
      return;
    }
    const rounded = Math.round(num);
    if (rounded === act.completionPercent) return;
    patchActivity(
      act.id,
      {completionPercent: rounded},
      `تم تحديث نسبة الإنجاز الفعلية للنشاط ${act.code} إلى ${rounded}%.`,
    );
  };

  const handleSyncWorkflowsFromGithub = async () => {
    setSyncingActions(true);
    try {
      const res = await fetch('/api/github/actions');
      const data = (await res.json()) as {
        ok?: boolean;
        runs?: Array<{
          path?: string;
          status: string;
          conclusion: string | null;
          updatedAt: string;
        }>;
      };
      if (!res.ok || !data.ok) {
        onNotify('تعذرت قراءة تشغيلات GitHub Actions الحالية.');
        return;
      }
      const runs = data.runs ?? [];
      let updatedCount = 0;
      const nextActivities = workspace.activities.map((act) => {
        const expectedPath =
          act.workflowPath ||
          (act.stageOrder === 4
            ? '.github/workflows/stage4-heavy-experiments.yml'
            : act.stageOrder <= 2
              ? '.github/workflows/validate-activities.yml'
              : '.github/workflows/stage3-gates-ci.yml');

        const matchingRun =
          runs.find((r) => r.path === expectedPath) ||
          (act.stageOrder <= 2
            ? runs.find((r) => r.path === '.github/workflows/stage3-gates-ci.yml')
            : undefined);

        if (!matchingRun) return act;

        const mappedStatus: WorkflowRunStatus =
          matchingRun.status !== 'completed'
            ? 'pending'
            : matchingRun.conclusion === 'success'
              ? 'success'
              : 'failed';

        const prevStatus = resolveWorkflowStatus(act);
        if (mappedStatus === prevStatus) return act;
        updatedCount++;
        return {
          ...act,
          workflowStatus: mappedStatus,
          completionPercent: mappedStatus === 'success' ? act.completionPercent ?? null : null,
          updatedAt: new Date().toISOString(),
        };
      });

      if (updatedCount > 0) {
        onUpdateWorkspace({...workspace, activities: nextActivities});
        onNotify(
          `تم تحديث حالة Workflow لـ ${updatedCount} نشاط(اً) من GitHub Actions (تذكّر: نجاح الـ Workflow يفتح التعبئة ولا يعني نجاح الأرقام).`,
        );
      } else {
        onNotify('حالات GitHub Actions متطابقة بالفعل مع آخر التشغيلات.');
      }
    } catch {
      onNotify('تعذر الاتصال بخدمة GitHub Actions.');
    } finally {
      setSyncingActions(false);
    }
  };

  const commitKpiScope = (act: WorkActivity, kpiId: string) => {
    const draftKey = `${act.id}::${kpiId}`;
    const draftValue = scopeDrafts[draftKey];
    if (draftValue === undefined) return;

    const currentKpis = resolveActivityKpis(act);
    const target = currentKpis.find((k) => k.id === kpiId);
    const trimmed = draftValue.trim();

    if (!target || trimmed === target.measurementScopeAr) {
      setScopeDrafts((prev) => {
        const next = {...prev};
        delete next[draftKey];
        return next;
      });
      return;
    }

    const updatedItems = currentKpis.map((k) =>
      k.id === kpiId ? {...k, measurementScopeAr: trimmed || 'غير محدد'} : k,
    );
    setScopeDrafts((prev) => {
      const next = {...prev};
      delete next[draftKey];
      return next;
    });
    patchActivity(
      act.id,
      {
        kpiItems: updatedItems,
        kpisAr: formatKpisSummary(updatedItems),
      },
      `تم تحديث نطاق القياس للمؤشر في ${act.code}.`,
    );
  };

  const handleQuickAddKpi = (act: WorkActivity) => {
    if (!quickKpiName.trim()) return;
    const currentKpis = resolveActivityKpis(act);
    const newItem: ActivityKpiItem = {
      id: `${act.id}-kpi-${Date.now()}`,
      nameAr: quickKpiName.trim(),
      measurementScopeAr: quickKpiScope.trim() || '100% وفق المعيار',
    };
    const updatedItems = [...currentKpis, newItem];
    patchActivity(
      act.id,
      {
        kpiItems: updatedItems,
        kpisAr: formatKpisSummary(updatedItems),
      },
      `تمت إضافة مؤشر قياس جديد إلى ${act.code}.`,
    );
    setQuickAddActId(null);
    setQuickKpiName('');
    setQuickKpiScope('');
  };

  const beginRowEdit = (act: WorkActivity) => {
    const resolvedGoal = resolveActivityGoal(act, goals);
    setEditingId(act.id);
    setEditDraft({
      titleAr: act.titleAr,
      charterRefId: act.charterRefId,
      goalId: resolvedGoal?.id ?? goals[0]?.id ?? 'goal-02',
      executorAr: act.executorAr ?? '',
      executedAt: act.executedAt ?? '',
      inputsAr: act.inputsAr,
      outputsAr: act.outputsAr,
      kpiItems: resolveActivityKpis(act).map((k) => ({...k})),
      executionMethodAr: act.executionMethodAr ?? '',
      acceptanceGateAr: act.acceptanceGateAr,
      verificationEvidenceAr: act.verificationEvidenceAr ?? '',
    });
  };

  const handleSaveRowEdit = (id: string) => {
    if (!editDraft || !editDraft.titleAr.trim() || !editDraft.acceptanceGateAr.trim()) {
      return;
    }
    const cleanKpis = editDraft.kpiItems
      .filter((k) => k.nameAr.trim().length > 0)
      .map((k) => ({
        ...k,
        nameAr: k.nameAr.trim(),
        measurementScopeAr: k.measurementScopeAr.trim() || 'وفق المعيار المحدد',
      }));

    patchActivity(
      id,
      {
        titleAr: editDraft.titleAr.trim(),
        charterRefId: editDraft.charterRefId,
        goalId: editDraft.goalId,
        executorAr: editDraft.executorAr.trim() || 'غير محدد',
        executedAt: editDraft.executedAt.trim() || 'غير محدد',
        inputsAr: editDraft.inputsAr.trim(),
        outputsAr: editDraft.outputsAr.trim(),
        kpiItems: cleanKpis,
        kpisAr: formatKpisSummary(cleanKpis),
        executionMethodAr: editDraft.executionMethodAr.trim(),
        acceptanceGateAr: editDraft.acceptanceGateAr.trim(),
        verificationEvidenceAr: editDraft.verificationEvidenceAr.trim(),
      },
      'تم حفظ تعديلات النشاط والهدف والمؤشرات.',
    );
    setEditingId(null);
    setEditDraft(null);
  };

  const handleAddActivity = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCode.trim() || !newTitle.trim() || !newGate.trim()) return;

    const actId = `act-${Date.now()}`;
    const kpiItem: ActivityKpiItem = {
      id: `${actId}-kpi-1`,
      nameAr: newKpiName.trim() || 'نسبة اجتياز اختبارات القبول',
      measurementScopeAr: newKpiScope.trim() || '100% اجتياز قطعي',
    };
    const meta = EXECUTION_STATUS_META[newExecStatus];

    const item: WorkActivity = {
      id: actId,
      code: newCode.trim().toUpperCase(),
      stageOrder: newStage,
      titleAr: newTitle.trim(),
      charterRefId: newCharterRef,
      goalId: newGoalId,
      inputsAr: newInputs.trim() || 'مخرجات المرحلة السابقة المعتمدة',
      outputsAr: newOutputs.trim() || 'وثيقة مواصفة قابلة للمراجعة',
      kpiItems: [kpiItem],
      kpisAr: formatKpisSummary([kpiItem]),
      executionMethodAr: newMethod.trim() || '1) التحقق من المدخلات. 2) تشغيل الاختبار في GitHub Actions.',
      acceptanceGateAr: newGate.trim(),
      executionStatus: newExecStatus,
      workflowStatus: 'not_run',
      workflowPath:
        newStage === 4
          ? '.github/workflows/stage4-heavy-experiments.yml'
          : newStage === 3
            ? '.github/workflows/stage3-gates-ci.yml'
            : '.github/workflows/validate-activities.yml',
      completionPercent: null,
      executorAr: newExecutor.trim() || 'GitHub Actions CI',
      executedAt:
        newExecutedAt.trim() ||
        (newExecStatus === 'unavailable' ? 'غير متاح بعد' : new Date().toISOString()),
      executionRunner: newStage >= 3 ? 'github_actions' : 'governance_review',
      realizationStatus: meta.realization,
      epistemicStatus: 'hypothesis',
      verificationEvidenceAr: '.github/workflows/validate-activities.yml',
      status: 'unstarted',
      updatedAt: new Date().toISOString(),
    };
    onUpdateWorkspace({
      ...workspace,
      activities: [...workspace.activities, item],
    });
    setNewCode('');
    setNewTitle('');
    setNewExecutedAt('');
    setNewInputs('');
    setNewOutputs('');
    setNewKpiName('');
    setNewKpiScope('');
    setNewMethod('');
    setNewGate('');
    setShowAddForm(false);
    onNotify(`تمت إضافة النشاط ${item.code} إلى مصفوفة التتبع والأنشطة.`);
  };

  const handleDeleteActivity = (id: string) => {
    if (editingId === id) {
      setEditingId(null);
      setEditDraft(null);
    }
    onUpdateWorkspace({
      ...workspace,
      activities: workspace.activities.filter((a) => a.id !== id),
    });
    onNotify('تم حذف النشاط من المصفوفة.');
  };

  const handleDownloadCsv = () => {
    const csv = buildActivitiesCsv(workspace);
    const blob = new Blob([csv], {type: 'text/csv;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'cdc-chaos-activities-sop.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onNotify('تم تنزيل جدول الأنشطة والمؤشرات وبيانات التنفيذ بصيغة Excel (.csv).');
  };

  const executionPlanMd = useMemo(
    () => buildExecutionAndStaffingPlanMd(workspace),
    [workspace],
  );

  const handleCopyExecutionPlan = async () => {
    try {
      await navigator.clipboard.writeText(executionPlanMd);
      onNotify('تم نسخ خطة التنفيذ والتوظيف وخريطة التدفق (Markdown) إلى الحافظة.');
    } catch {
      onNotify('تعذر النسخ التلقائي — استخدم زر تنزيل الوثيقة.');
    }
  };

  const handleDownloadExecutionPlan = () => {
    const blob = new Blob([executionPlanMd], {type: 'text/markdown;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'EXECUTION_AND_STAFFING_PLAN.md';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onNotify('تم تنزيل وثيقة docs/EXECUTION_AND_STAFFING_PLAN.md.');
  };

  const handleRunAgentsVerify = async () => {
    setAgentsVerifyRunning(true);
    setAgentsVerifyError(null);
    try {
      const res = await fetch('/api/agents/verify', {method: 'POST'});
      const data = (await res.json()) as AgentsVerifyResponse;
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setAgentsVerifyResult(data);
      onNotify(
        'تم تنفيذ وفحص الوكلاء (ROLE-01 → Handover → ROLE-02) بنجاح واجتياز اختبارات العقد.',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر تشغيل فحص الوكلاء.';
      setAgentsVerifyError(msg);
      onNotify(`فشل فحص الوكلاء: ${msg}`);
    } finally {
      setAgentsVerifyRunning(false);
    }
  };

  const activityByCode = useMemo(
    () => new Map(workspace.activities.map((a) => [a.code.toUpperCase(), a])),
    [workspace.activities],
  );

  const flowMetaByCode = useMemo(
    () => new Map(ACTIVITY_FLOW_TOPOLOGY.map((n) => [n.code.toUpperCase(), n])),
    [],
  );

  const githubActionsUrl = `${workspace.project.repoUrl.replace(/\/+$/, '')}/actions`;

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              مصفوفة التتبع والأنشطة التفاعلية (التنفيذ + المنفّذ + نطاق القياس)
            </h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-600 tabular-nums">
              <span>الأنشطة: {matrixMetrics.total}</span>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-emerald-800">
                مكتمل: {matrixMetrics.completed}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-amber-800">
                جزئي: {matrixMetrics.partial}
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-slate-500">
                غير متاح: {matrixMetrics.unavailable}
              </span>
              <span aria-hidden="true">·</span>
              <span>المؤشرات: {matrixMetrics.totalKpis}</span>
              <span aria-hidden="true">·</span>
              <span>
                Workflows ناجحة: {matrixMetrics.wfSuccessCount}/{matrixMetrics.total}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                الإنجاز الفعلي المعبّأ:{' '}
                {matrixMetrics.avgCompletion !== null
                  ? `${matrixMetrics.avgCompletion}% (${matrixMetrics.filledCount}/${matrixMetrics.total})`
                  : `0/${matrixMetrics.total}`}
              </span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  matrixMetrics.orphans === 0
                    ? 'font-medium text-emerald-800'
                    : 'font-semibold text-red-700'
                }
              >
                أنشطة يتيمة (ORPHAN): {matrixMetrics.orphans}
              </span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  matrixMetrics.orphanGoals === 0 && matrixMetrics.unservedGoals === 0
                    ? 'font-medium text-emerald-800'
                    : 'font-semibold text-red-700'
                }
              >
                أهداف (GOAL): {goals.length} ({matrixMetrics.orphanGoals} يتيمة / {matrixMetrics.unservedGoals} غير مخدومة)
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === 'table'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Table2 className="h-3.5 w-3.5" />
                <span>جدول المصفوفة</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === 'cards'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <LayoutList className="h-3.5 w-3.5" />
                <span>البطاقات</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('flow')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === 'flow'
                    ? 'bg-white text-blue-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <GitBranch className="h-3.5 w-3.5" />
                <span>خريطة التدفق والتوظيف</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('agents')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === 'agents'
                    ? 'bg-white text-blue-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Cpu className="h-3.5 w-3.5" />
                <span>الوكلاء والمهارات (12)</span>
              </button>
            </div>

            <button
              type="button"
              disabled={syncingActions}
              onClick={() => void handleSyncWorkflowsFromGithub()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-blue-900 ${syncingActions ? 'animate-spin' : ''}`} />
              <span>{syncingActions ? 'جارٍ الفحص...' : 'مزامنة Workflows'}</span>
            </button>

            <a
              href={githubActionsUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <ExternalLink className="h-3.5 w-3.5 text-blue-900" />
              <span>GitHub Actions</span>
            </a>

            <button
              type="button"
              onClick={handleDownloadCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
              <span>تنزيل Excel (.csv)</span>
            </button>
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-900 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>إضافة نشاط</span>
            </button>
          </div>
        </div>

        {/* GitHub Actions Execution Policy & Epistemic Completion Gate Notice */}
        <div className="mt-4 flex flex-col gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-2.5 text-xs text-slate-700 sm:flex-row sm:items-center sm:justify-between">
          <span>
            <strong className="font-semibold text-slate-900">
              نجاح الـ Workflow ≠ نجاح الأرقام الناتجة:
            </strong>{' '}
            يتحقق{' '}
            <code dir="ltr" className="font-mono text-[11px]">validate-activities.yml</code>{' '}
            عند كل push من اكتمال أنشطة التجارب الكبرى، ولا تُفتح تعبئة{' '}
            <strong className="font-semibold text-slate-900">نسبة الإنجاز (%)</strong>{' '}
            إلا بعد نجاح الـ Workflow وتُقيّم بناءً على تحقق الأرقام والمؤشرات فعلياً.
          </span>
          <a
            href={githubActionsUrl}
            target="_blank"
            rel="noreferrer"
            dir="ltr"
            className="font-mono text-[11px] font-semibold text-blue-900 hover:underline shrink-0"
          >
            uniqueteamyemen/CDC-CHAOS-Gemini/actions
          </a>
        </div>

        {/* First-Class Goals Registry Strip (GOAL-001..004) */}
        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {goals.map((g) => {
            const linkedCount = workspace.activities.filter(
              (a) => resolveActivityGoal(a, goals)?.id === g.id,
            ).length;
            const charterCode = charterMap.get(g.charterRefId)?.code ?? g.charterRefId;
            return (
              <div
                key={g.id}
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span dir="ltr" className="font-mono font-bold text-blue-900">
                    {g.code}
                  </span>
                  <span
                    className={`text-[11px] font-medium ${
                      g.d3Status === 'achieved'
                        ? 'text-emerald-800'
                        : g.d3Status === 'deferred_stage4'
                          ? 'text-amber-800'
                          : 'text-slate-600'
                    }`}
                  >
                    {g.d3Status === 'achieved'
                      ? 'D3: محقّق (حوكمة)'
                      : g.d3Status === 'deferred_stage4'
                        ? 'D3: مؤجل للمرحلة 4'
                        : g.d3Status}
                  </span>
                </div>
                <p className="mt-1 font-medium text-slate-900 line-clamp-2 leading-relaxed">
                  {g.titleAr}
                </p>
                <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                  <span>
                    المرجع: <span dir="ltr" className="font-mono">{charterCode}</span>
                  </span>
                  <span>الأنشطة: {linkedCount}</span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Search & Filters */}
        <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="pointer-events-none absolute right-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث برمز النشاط أو المؤشر أو المنفّذ..."
                className="w-full rounded-lg border border-slate-200 py-2 pr-9 pl-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-900 focus:outline-none"
              />
            </div>

            <select
              aria-label="تصفية حسب المرحلة"
              value={stageFilter}
              onChange={(e) =>
                setStageFilter(Number(e.target.value) as 0 | 1 | 2 | 3 | 4)
              }
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 focus:border-blue-900 focus:outline-none"
            >
              <option value={0}>كل المراحل</option>
              <option value={1}>المرحلة 01</option>
              <option value={2}>المرحلة 02</option>
              <option value={3}>المرحلة 03</option>
              <option value={4}>المرحلة 04</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(
              [
                ['all', 'كل حالات التنفيذ'],
                ['completed', 'مكتمل'],
                ['partial', 'جزئي'],
                ['unavailable', 'غير متاح'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setExecFilter(key)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  execFilter === key
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Add Activity Form */}
        {showAddForm && (
          <form
            onSubmit={handleAddActivity}
            className="mt-6 space-y-4 border-t border-slate-200 pt-5"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <div>
                <label className="block text-xs font-medium text-slate-700">رمز النشاط</label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value)}
                  placeholder="ACT-03F"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">المرحلة</label>
                <select
                  value={newStage}
                  onChange={(e) =>
                    setNewStage(Number(e.target.value) as 1 | 2 | 3 | 4)
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                >
                  <option value={1}>01 — الفكرة المتكاملة</option>
                  <option value={2}>02 — الأدبيات والميثاق</option>
                  <option value={3}>03 — الأنشطة والبوابات</option>
                  <option value={4}>04 — التجارب في GitHub Actions</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">حالة التنفيذ</label>
                <select
                  value={newExecStatus}
                  onChange={(e) =>
                    setNewExecStatus(e.target.value as ExecutionStatusOption)
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                >
                  <option value="completed">مكتمل</option>
                  <option value="partial">جزئي</option>
                  <option value="unavailable">غير متاح</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  الهدف المرتبط (GOAL)
                </label>
                <select
                  value={newGoalId}
                  onChange={(e) => setNewGoalId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                >
                  {goals.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.code} — {g.titleAr}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  البند المرجعي (التتبع)
                </label>
                <select
                  value={newCharterRef}
                  onChange={(e) => setNewCharterRef(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                >
                  {workspace.charterSections.map((sec) => (
                    <option key={sec.id} value={sec.id}>
                      {sec.code} — {sec.titleAr}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">عنوان النشاط / الهدف</label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="صياغة هدف تنفيذي واضح ومباشر"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">من هو المنفّذ؟</label>
                <input
                  type="text"
                  value={newExecutor}
                  onChange={(e) => setNewExecutor(e.target.value)}
                  placeholder="GitHub Actions CI / المؤسس"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">متى نُفِّذ (التاريخ/الوقت)؟</label>
                <input
                  type="text"
                  dir="ltr"
                  value={newExecutedAt}
                  onChange={(e) => setNewExecutedAt(e.target.value)}
                  placeholder="2026-11-30T11:00:00Z"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  مؤشر قياس الأداء الأول (KPI)
                </label>
                <input
                  type="text"
                  value={newKpiName}
                  onChange={(e) => setNewKpiName(e.target.value)}
                  placeholder="مثال: نسبة اجتياز التحقق"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  نطاق القياس للمؤشر
                </label>
                <input
                  type="text"
                  value={newKpiScope}
                  onChange={(e) => setNewKpiScope(e.target.value)}
                  placeholder="مثال: 100% أو ضمن [0.0, 1.0]"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  طريقة التنفيذ (في GitHub Actions)
                </label>
                <input
                  type="text"
                  value={newMethod}
                  onChange={(e) => setNewMethod(e.target.value)}
                  placeholder="1) فحص المدخلات. 2) تشغيل GitHub Actions."
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">المدخلات المطلوبة</label>
                <input
                  type="text"
                  value={newInputs}
                  onChange={(e) => setNewInputs(e.target.value)}
                  placeholder="الوثائق أو السجلات المطلوبة للبدء"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">المخرج المادي</label>
                <input
                  type="text"
                  value={newOutputs}
                  onChange={(e) => setNewOutputs(e.target.value)}
                  placeholder="الملف أو العقد الناتج في المستودع"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                معيار القبول القطعي (Acceptance Gate — إلزامي)
              </label>
              <textarea
                rows={2}
                required
                value={newGate}
                onChange={(e) => setNewGate(e.target.value)}
                placeholder="ما الشرط القطعي (Pass/Fail) الذي يثبت نجاح هذا النشاط دون تأويل؟"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs leading-relaxed text-slate-900 focus:border-blue-900 focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="rounded-lg bg-blue-900 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
              >
                إدراج في المصفوفة
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Interactive Table, Cards, or Flowchart & Staffing View */}
      {viewMode === 'flow' ? (
        (() => {
          const renderFlowNode = (code: string) => {
            const act = activityByCode.get(code.toUpperCase());
            const meta = flowMetaByCode.get(code.toUpperCase());
            const exec = act ? resolveExecutionStatus(act) : 'unavailable';
            const execMeta = EXECUTION_STATUS_META[exec];
            const goal = act ? resolveActivityGoal(act, goals) : undefined;
            const isSelected =
              selectedFlowCode.toUpperCase() === code.toUpperCase();
            const isStage4Locked = act?.stageOrder === 4;

            const borderTone = isSelected
              ? 'border-blue-900 ring-2 ring-blue-900/15 bg-blue-50/40'
              : exec === 'completed'
                ? 'border-emerald-200 bg-white hover:border-emerald-400'
                : exec === 'partial'
                  ? 'border-amber-200 bg-amber-50/20 hover:border-amber-400'
                  : isStage4Locked
                    ? 'border-slate-200 border-dashed bg-slate-50/70 hover:border-slate-400'
                    : 'border-slate-200 bg-white hover:border-slate-400';

            return (
              <button
                key={code}
                type="button"
                onClick={() => setSelectedFlowCode(code)}
                className={`w-full rounded-xl border p-3.5 text-right transition-all cursor-pointer ${borderTone}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    dir="ltr"
                    className="font-mono text-xs font-bold text-slate-900"
                  >
                    {code}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {goal && (
                      <span
                        dir="ltr"
                        className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-blue-900"
                      >
                        {goal.code}
                      </span>
                    )}
                    <span className={`text-[11px] font-semibold ${execMeta.cls}`}>
                      {isStage4Locked && exec === 'unavailable' ? 'مجمّد' : execMeta.label}
                    </span>
                  </div>
                </div>
                <p className="mt-1.5 text-xs font-semibold leading-snug text-slate-900 line-clamp-2">
                  {act?.titleAr ?? code}
                </p>
                <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                  <span dir="ltr" className="font-mono font-medium text-slate-700">
                    {meta?.ownerRoleCode ?? act?.executorAr ?? 'ROLE-03'}
                  </span>
                  <span>
                    {act ? `المرحلة 0${act.stageOrder}` : '—'}
                  </span>
                </div>
              </button>
            );
          };

          const selectedAct = activityByCode.get(selectedFlowCode.toUpperCase());
          const selectedMeta = flowMetaByCode.get(selectedFlowCode.toUpperCase());
          const selectedGoal = selectedAct
            ? resolveActivityGoal(selectedAct, goals)
            : undefined;
          const selectedExec = selectedAct
            ? resolveExecutionStatus(selectedAct)
            : 'unavailable';
          const selectedWf = selectedAct
            ? resolveWorkflowStatus(selectedAct)
            : 'not_run';

          return (
            <div className="space-y-6">
              {/* Flowchart Header & Document Actions */}
              <div className="rounded-xl border border-slate-200 bg-white p-6">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <GitBranch className="h-4 w-4 text-blue-900" />
                      <h3 className="text-base font-bold text-slate-900">
                        خريطة تدفق الأنشطة الكاملة (ACT-01 حتى ACT-04D) وحسم المرحلة الرابعة
                      </h3>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                      حفظ كامل للأنشطة التسعة المعتمدة دون حذف، مع إضافة حزمة تنفيذ{' '}
                      <span dir="ltr" className="font-mono font-semibold text-slate-800">
                        V0: SOM-BAY (ACT-04A..ACT-04D)
                      </span>{' '}
                      بوضع مجمّد حتى قفل{' '}
                      <span dir="ltr" className="font-mono font-semibold text-slate-800">
                        ACT-03A..F (6/6)
                      </span>{' '}
                      وتوقيع{' '}
                      <span dir="ltr" className="font-mono font-semibold text-slate-800">
                        ADR-0001
                      </span>
                      . اضغط على أي نشاط لعرض تبعياته ومعيار قبوله النسبي/القطعي.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleCopyExecutionPlan()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5 text-blue-900" />
                      <span>نسخ الخطة (.md)</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadExecutionPlan}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>تنزيل EXECUTION_AND_STAFFING_PLAN.md</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Interactive DAG + Inspector Split */}
              <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.45fr_1fr]">
                {/* Left: Interactive Flowchart DAG */}
                <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                  {/* Stage 1 & Stage 2 Governance Spine */}
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div className="space-y-1.5">
                      <span className="block text-[11px] font-bold text-slate-500">
                        01 · الجوهر الفلسفي (Stage 1)
                      </span>
                      {renderFlowNode('ACT-01')}
                    </div>
                    <div className="space-y-1.5">
                      <span className="block text-[11px] font-bold text-slate-500">
                        02 · الميثاق والحوكمة (Stage 2)
                      </span>
                      {renderFlowNode('ACT-02')}
                    </div>
                  </div>

                  <div className="flex items-center justify-center text-slate-400">
                    <ArrowDown className="h-4 w-4" />
                  </div>

                  {/* Stage 3 Parallel Tracks */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900">
                        03 · المرحلة الثالثة — مساران متوازيان لعقود البيانات والاستدلال (6 أنشطة)
                      </span>
                      <span className="text-[11px] font-medium text-slate-500">
                        كلها تُجمع في ACT-03F
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                      {/* Parallel Track A */}
                      <div className="space-y-2 rounded-lg border border-slate-200 bg-white/80 p-3">
                        <span className="block text-[11px] font-semibold text-blue-900">
                          مسار أ: الزمن والاحتياطي (SYS-L1 → SYS-L2)
                        </span>
                        {renderFlowNode('ACT-03A')}
                        <div className="flex justify-center text-slate-400">
                          <ArrowDown className="h-3.5 w-3.5" />
                        </div>
                        {renderFlowNode('ACT-03E')}
                      </div>

                      {/* Parallel Track B */}
                      <div className="space-y-2 rounded-lg border border-slate-200 bg-white/80 p-3">
                        <span className="block text-[11px] font-semibold text-blue-900">
                          مسار ب: الأدلة، الاستيعاب، وحوكمة ADR/Kill
                        </span>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {renderFlowNode('ACT-03B')}
                          {renderFlowNode('ACT-03D')}
                        </div>
                        <div className="flex justify-center text-slate-400">
                          <ArrowDown className="h-3.5 w-3.5" />
                        </div>
                        {renderFlowNode('ACT-03C')}
                      </div>
                    </div>

                    <div className="flex justify-center text-slate-400">
                      <ArrowDown className="h-4 w-4" />
                    </div>

                    {/* Architectural Convergence */}
                    <div className="space-y-1.5">
                      <span className="block text-[11px] font-bold text-slate-500">
                        نقطة تجميع المرحلة الثالثة والتصميم الشامل (GOAL-*)
                      </span>
                      {renderFlowNode('ACT-03F')}
                    </div>
                  </div>

                  <div className="flex flex-col items-center gap-1 text-slate-500">
                    <ArrowDown className="h-4 w-4" />
                    <span className="text-[11px] font-medium text-amber-800">
                      شرط الفتح: قفل ACT-03A..F (6/6) + توقيع ADR-0001 المسبق
                    </span>
                  </div>

                  {/* Stage 4 Gate */}
                  <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs font-bold text-amber-900">
                      <span className="inline-flex items-center gap-1.5">
                        <Lock className="h-3.5 w-3.5" />
                        <span>بوابة الانتقال للمرحلة الرابعة والتوظيف الفعلي</span>
                      </span>
                      <span dir="ltr" className="font-mono text-[11px]">
                        STAGE 3 → STAGE 4 GATE
                      </span>
                    </div>
                    {renderFlowNode('ACT-04')}
                  </div>

                  <div className="flex justify-center text-slate-400">
                    <ArrowDown className="h-4 w-4" />
                  </div>

                  {/* Stage 4 V0 Execution Chain */}
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900">
                        04 · حزمة تنفيذ V0: SOM-BAY (مجمّدة حتى فتح البوابة أعلاه)
                      </span>
                      <span dir="ltr" className="font-mono text-[11px] text-slate-500">
                        stage4-heavy-experiments.yml · GOAL-004
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {renderFlowNode('ACT-04A')}
                      {renderFlowNode('ACT-04B')}
                      {renderFlowNode('ACT-04C')}
                      {renderFlowNode('ACT-04D')}
                    </div>

                    {/* Relative Empirical Outcome Decision */}
                    <div className="grid grid-cols-1 gap-3 border-t border-slate-200 pt-3 sm:grid-cols-2">
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 text-xs">
                        <span dir="ltr" className="font-mono font-bold text-emerald-900">
                          PASS (قبول نسبي موثّق)
                        </span>
                        <p className="mt-1 leading-relaxed text-emerald-950">
                          تحولات فعلية &gt;= 5 و{' '}
                          <span dir="ltr" className="font-mono font-semibold">
                            mean_bss &gt; 0
                          </span>{' '}
                          أمام Persistence وML1 (من 0.05 إشارة أولية إلى &gt; 0.10 توسع لجسر ثانٍ).
                        </p>
                      </div>
                      <div className="rounded-lg border border-red-200 bg-red-50/50 p-3 text-xs">
                        <span dir="ltr" className="font-mono font-bold text-red-900">
                          KILL_PERMANENTLY (إغلاق نهائي)
                        </span>
                        <p className="mt-1 leading-relaxed text-red-950">
                          عند{' '}
                          <span dir="ltr" className="font-mono font-semibold">
                            mean_bss &lt;= 0
                          </span>{' '}
                          أو تحولات &lt; 5 أو خرق تسرب المستقبل: أرشفة الفرضية دون إعادة تدوير.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Right: Selected Node Inspector */}
                <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 h-fit">
                  <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          dir="ltr"
                          className="rounded bg-blue-900 px-2 py-0.5 font-mono text-xs font-bold text-white"
                        >
                          {selectedAct?.code ?? selectedFlowCode}
                        </span>
                        {selectedGoal && (
                          <span
                            dir="ltr"
                            className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-blue-900"
                          >
                            {selectedGoal.code}
                          </span>
                        )}
                        <span
                          className={`text-xs font-semibold ${EXECUTION_STATUS_META[selectedExec].cls}`}
                        >
                          {EXECUTION_STATUS_META[selectedExec].label}
                        </span>
                      </div>
                      <h4 className="mt-2 text-sm font-bold text-slate-900 leading-snug">
                        {selectedAct?.titleAr ?? 'نشاط محدد في الخريطة'}
                      </h4>
                    </div>
                    {selectedAct && (
                      <button
                        type="button"
                        onClick={() => {
                          beginRowEdit(selectedAct);
                          setViewMode('table');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 shrink-0 cursor-pointer"
                      >
                        <Edit3 className="h-3.5 w-3.5 text-blue-900" />
                        <span>تعديل بالجدول</span>
                      </button>
                    )}
                  </div>

                  {/* Dependencies & Downstream */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                    <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                      <span className="block font-semibold text-slate-500">
                        يعتمد على (Upstream)
                      </span>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {selectedMeta?.dependsOn.length ? (
                          selectedMeta.dependsOn.map((dep) => (
                            <button
                              key={dep}
                              type="button"
                              onClick={() => setSelectedFlowCode(dep)}
                              dir="ltr"
                              className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] font-semibold text-slate-800 hover:border-blue-900 hover:text-blue-900 cursor-pointer"
                            >
                              {dep}
                            </button>
                          ))
                        ) : (
                          <span className="text-slate-500">نقطة بداية المسار</span>
                        )}
                      </div>
                    </div>

                    <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                      <span className="block font-semibold text-slate-500">
                        يغذّي لاحقاً (Downstream)
                      </span>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {selectedMeta?.feedsInto.length ? (
                          selectedMeta.feedsInto.map((nxt) => (
                            <button
                              key={nxt}
                              type="button"
                              onClick={() => setSelectedFlowCode(nxt)}
                              dir="ltr"
                              className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] font-semibold text-slate-800 hover:border-blue-900 hover:text-blue-900 cursor-pointer"
                            >
                              <ArrowLeft className="h-3 w-3" />
                              {nxt}
                            </button>
                          ))
                        ) : (
                          <span className="text-slate-600">
                            بوابة الحسم (PASS / KILL_PERMANENTLY)
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Role & Acceptance Details */}
                  <div className="space-y-3 text-xs leading-relaxed">
                    <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3">
                      <span className="block font-semibold text-slate-500">
                        الدور المسؤول والمنفّذ
                      </span>
                      <p className="mt-1 font-semibold text-slate-900">
                        <span dir="ltr" className="font-mono text-blue-900">
                          {selectedMeta?.ownerRoleCode ?? 'ROLE-03'}
                        </span>
                        {selectedAct?.executorAr ? ` — ${selectedAct.executorAr}` : ''}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-500">
                        حالة Workflow:{' '}
                        <span className={WORKFLOW_STATUS_META[selectedWf].cls}>
                          {WORKFLOW_STATUS_META[selectedWf].label}
                        </span>
                        {selectedAct?.workflowPath ? (
                          <>
                            {' · '}
                            <code dir="ltr" className="font-mono">
                              {selectedAct.workflowPath}
                            </code>
                          </>
                        ) : null}
                      </p>
                    </div>

                    {selectedMeta?.relativeRuleAr && (
                      <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3">
                        <span className="block font-semibold text-blue-900">
                          المعيار النسبي / التدريجي (Relative Attainment)
                        </span>
                        <p className="mt-1 font-medium text-slate-900">
                          {selectedMeta.relativeRuleAr}
                        </p>
                      </div>
                    )}

                    {selectedAct && (
                      <>
                        <div className="rounded-lg border border-slate-200 p-3">
                          <span className="block font-semibold text-slate-500">
                            المدخلات والمخرجات
                          </span>
                          <p className="mt-1 text-slate-800">
                            <strong className="font-semibold">المدخلات:</strong>{' '}
                            {selectedAct.inputsAr}
                          </p>
                          <p className="mt-1.5 text-slate-800">
                            <strong className="font-semibold">المخرجات:</strong>{' '}
                            {selectedAct.outputsAr}
                          </p>
                        </div>

                        <div className="rounded-lg border border-slate-200 p-3">
                          <span className="block font-semibold text-slate-900">
                            البوابة القطعية (Hard Gate)
                          </span>
                          <p className="mt-1 text-slate-800">
                            {selectedAct.acceptanceGateAr}
                          </p>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Staffing Plan: 3 Focused Roles */}
              <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 pb-4">
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-blue-900" />
                    <h3 className="text-base font-bold text-slate-900">
                      خطة التوظيف وتفاصيل الأدوار المطلوبة (3 أدوار مركّزة — دون تضخيم إداري)
                    </h3>
                  </div>
                  <span className="text-xs font-medium text-amber-800">
                    لا يُفتح التعاقد الهندسي (ROLE-01/02) قبل قفل ACT-03A..F وتوقيع ADR-0001
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
                  {STAFFING_ROLES.map((role) => (
                    <div
                      key={role.id}
                      className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/40 p-5 space-y-4"
                    >
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            dir="ltr"
                            className="rounded bg-blue-900 px-2 py-0.5 font-mono text-xs font-bold text-white"
                          >
                            {role.code}
                          </span>
                          <span className="text-[11px] font-semibold text-slate-600 tabular-nums">
                            العدد: {role.headcount}
                          </span>
                        </div>

                        <div>
                          <h4 className="text-sm font-bold text-slate-900">
                            {role.titleAr}
                          </h4>
                          <p
                            dir="ltr"
                            className="mt-0.5 font-mono text-[11px] text-slate-500"
                          >
                            {role.titleEn}
                          </p>
                          <p className="mt-1.5 text-[11px] font-medium text-amber-800">
                            توقيت الانضمام: {role.engagementStageAr}
                          </p>
                        </div>

                        <p className="text-xs leading-relaxed text-slate-700">
                          {role.missionAr}
                        </p>

                        {/* Owned Activities */}
                        <div>
                          <span className="block text-[11px] font-semibold text-slate-500">
                            الأنشطة المسندة
                          </span>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {role.ownedActivityCodes.map((code) => (
                              <button
                                key={code}
                                type="button"
                                onClick={() => setSelectedFlowCode(code)}
                                dir="ltr"
                                className={`rounded border px-2 py-0.5 font-mono text-[11px] font-semibold cursor-pointer ${
                                  selectedFlowCode.toUpperCase() === code.toUpperCase()
                                    ? 'border-blue-900 bg-blue-900 text-white'
                                    : 'border-slate-200 bg-white text-slate-800 hover:border-blue-900'
                                }`}
                              >
                                {code}
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* Required Skills */}
                        <div>
                          <span className="block text-[11px] font-semibold text-slate-700">
                            المهارات المطلوبة
                          </span>
                          <ul className="mt-1 list-disc pr-4 space-y-1 text-xs leading-relaxed text-slate-700">
                            {role.requiredSkillsAr.map((skill, idx) => (
                              <li key={idx}>{skill}</li>
                            ))}
                          </ul>
                        </div>

                        {/* Red Lines */}
                        <div className="rounded-lg border border-red-200 bg-red-50/50 p-3">
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-red-900">
                            <ShieldAlert className="h-3.5 w-3.5" />
                            <span>الخطوط الحمراء الممنوعة</span>
                          </span>
                          <ul className="mt-1 list-disc pr-4 space-y-1 text-[11px] leading-relaxed text-red-950">
                            {role.nonNegotiableRedLinesAr.map((line, idx) => (
                              <li key={idx}>{line}</li>
                            ))}
                          </ul>
                        </div>

                        {/* Deliverables */}
                        <div>
                          <span className="block text-[11px] font-semibold text-slate-700">
                            المخرجات المادية
                          </span>
                          <ul className="mt-1 list-disc pr-4 space-y-1 text-xs leading-relaxed text-slate-700">
                            {role.deliverablesAr.map((item, idx) => (
                              <li key={idx}>{item}</li>
                            ))}
                          </ul>
                        </div>

                        {/* Executable Skills Summary */}
                        <div className="rounded-lg border border-slate-200 bg-white p-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-slate-900">
                              المهارات البرمجية المفعّلة ({role.executableSkills.length})
                            </span>
                            <code dir="ltr" className="font-mono text-[10px] text-blue-900">
                              {role.modulePath}
                            </code>
                          </div>
                          <div className="mt-2 flex flex-wrap gap-1">
                            {role.executableSkills.map((sk) => (
                              <span
                                key={sk.id}
                                className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700"
                              >
                                {sk.nameAr}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>

                      {/* Acceptance Criteria (Hard vs Relative) */}
                      <div className="space-y-2 border-t border-slate-200 pt-3 text-[11px] leading-relaxed">
                        <div className="rounded-md border border-slate-200 bg-white p-2.5">
                          <span className="block font-bold text-slate-900">
                            معيار القبول القطعي (Hard Gate)
                          </span>
                          <p className="mt-0.5 text-slate-700">
                            {role.acceptanceCriteriaAr.hardBinary}
                          </p>
                        </div>
                        <div className="rounded-md border border-blue-200 bg-blue-50/50 p-2.5">
                          <span className="block font-bold text-blue-900">
                            معيار القبول النسبي (Relative Attainment)
                          </span>
                          <p className="mt-0.5 text-slate-800">
                            {role.acceptanceCriteriaAr.relativeCalibrated}
                          </p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex justify-end border-t border-slate-100 pt-4">
                  <button
                    type="button"
                    onClick={() => setViewMode('agents')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-900 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
                  >
                    <Cpu className="h-3.5 w-3.5" />
                    <span>فتح لوحة تشغيل الوكلاء والمهارات (ROLE-01 & ROLE-02)</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })()
      ) : viewMode === 'agents' ? (
        <div className="space-y-6">
          {/* Header & Live Verification Trigger */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <Cpu className="h-4 w-4 text-blue-900" />
                  <h3 className="text-base font-bold text-slate-900">
                    الوحدات التنفيذية الحتمية والمهارات (ROLE-01 &amp; ROLE-02) + عقد التسليم المختوم
                  </h3>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  تنفيذ عملي مباشر داخل المستودع دون أطر وكلاء متضخمة ودون نماذج توقّع عشوائية: وحدتان حتميتان بـ{' '}
                  <strong className="text-slate-900">12 مهارة برمجية</strong>، مربوطتان بعقد{' '}
                  <code dir="ltr" className="font-mono text-blue-900">
                    src/agents/handover_contract.mjs
                  </code>{' '}
                  المختوم ببصمة <code dir="ltr" className="font-mono">SHA-256</code>.
                </p>
              </div>

              <button
                type="button"
                disabled={agentsVerifyRunning}
                onClick={() => void handleRunAgentsVerify()}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60 shrink-0 cursor-pointer"
              >
                <Play className="h-3.5 w-3.5" />
                <span>
                  {agentsVerifyRunning
                    ? 'جارٍ تشغيل الفحص الحتمي...'
                    : 'تشغيل وفحص الوكلاء الآن (ROLE-01 → Handover → ROLE-02)'}
                </span>
              </button>
            </div>

            <div className="rounded-lg border border-amber-200 bg-amber-50/50 px-4 py-2.5 text-xs text-amber-950">
              <strong>تذكير منهجي:</strong> التشغيل هنا يفحص <strong>جاهزية الوحدات والمهارات وعقود المنع (`CHIRPS / FEWS NET` Synthetic Boundary Tests)</strong>، ولا يُسجّل نجاح <code dir="ltr" className="font-mono">D3</code> الميداني إلا بعد التشغيل على الأرشيف التاريخي الكامل داخل <code dir="ltr" className="font-mono">GitHub Actions</code> بعد توقيع <code dir="ltr" className="font-mono">ADR-0001</code>.
            </div>

            {agentsVerifyError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900">
                {agentsVerifyError}
              </div>
            )}
          </div>

          {/* Live Execution Verification Output */}
          {agentsVerifyResult && (
            <div className="rounded-xl border border-emerald-200 bg-white p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-emerald-700" />
                  <h4 className="text-sm font-bold text-slate-900">
                    تقرير التشغيل الفعلي: {agentsVerifyResult.epistemicNote}
                  </h4>
                </div>
                <span dir="ltr" className="font-mono text-[11px] text-slate-500">
                  {agentsVerifyResult.verifiedAt}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-3 text-xs">
                {/* ROLE-01 Live Trace */}
                <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span dir="ltr" className="font-mono font-bold text-blue-900">
                      ROLE-01 Intake ({agentsVerifyResult.role01SkillsCount} مهارات)
                    </span>
                    <span className="font-semibold text-emerald-800">تم الختم</span>
                  </div>
                  {agentsVerifyResult.intakeSummary && (
                    <ul className="space-y-1 text-slate-700 tabular-nums">
                      <li>
                        سجلات مقبولة خام:{' '}
                        <strong>{agentsVerifyResult.intakeSummary.records_accepted}</strong>
                      </li>
                      <li>
                        معزولة لوجود استكمال (Imputed):{' '}
                        <strong className="text-amber-800">
                          {agentsVerifyResult.intakeSummary.records_quarantined_imputed}
                        </strong>
                      </li>
                      <li>
                        مرفوضة لتسرب المستقبل (Lookahead):{' '}
                        <strong className="text-red-700">
                          {agentsVerifyResult.intakeSummary.records_rejected_temporal}
                        </strong>
                      </li>
                      <li>
                        انجراف تنقيحات (Prelim vs Final):{' '}
                        <strong>{agentsVerifyResult.intakeSummary.revision_drift_detected}</strong>
                      </li>
                      <li>
                        فحوصات مكانية (GeoTIFF/Polygon):{' '}
                        <strong>{agentsVerifyResult.intakeSummary.spatial_checks_passed}</strong>
                      </li>
                      <li className="pt-1 text-[11px] text-slate-500 break-all" dir="ltr">
                        bundle_sha256: {agentsVerifyResult.intakeSummary.bundle_sha256.slice(0, 24)}...
                      </li>
                    </ul>
                  )}
                </div>

                {/* Handover + ROLE-02 Trace */}
                <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span dir="ltr" className="font-mono font-bold text-blue-900">
                      ROLE-02 Analysis ({agentsVerifyResult.role02SkillsCount} مهارات)
                    </span>
                    <span className="font-semibold text-emerald-800">
                      {agentsVerifyResult.handoverCheck?.status ?? 'VERIFIED'}
                    </span>
                  </div>
                  <ul className="space-y-1 text-slate-700">
                    <li>
                      عقد التسليم (Read-Only):{' '}
                      <strong>
                        {agentsVerifyResult.handoverCheck?.passed ? 'سليم 100%' : 'مرفوض'}
                      </strong>
                    </li>
                    <li>
                      تقليص <code dir="ltr" className="font-mono">Q_max</code>:{' '}
                      <strong dir="ltr" className="font-mono">
                        {agentsVerifyResult.role02Result?.analysis?.structuralErosion?.q_max ?? '—'}{' '}
                        ({agentsVerifyResult.role02Result?.analysis?.structuralErosion?.status})
                      </strong>
                    </li>
                    <li>
                      عناقيد <code dir="ltr" className="font-mono">Shared Data Trap</code>:{' '}
                      <strong>
                        {agentsVerifyResult.role02Result?.analysis?.epistemicMap?.output
                          ?.independent_cluster_count ?? '—'}{' '}
                        (دمج CHIRPS+FEWS NET)
                      </strong>
                    </li>
                    <li>
                      قرار الامتناع المعرفي:{' '}
                      <strong dir="ltr" className="font-mono">
                        {agentsVerifyResult.role02Result?.analysis?.epistemicMap?.status}
                      </strong>
                    </li>
                    <li>
                      إعادة التشغيل المزدوجة:{' '}
                      <strong className="text-emerald-800">
                        {agentsVerifyResult.role02Result?.deterministic_reproducible
                          ? 'تطابق بصمة 100%'
                          : 'فشل التطابق'}
                      </strong>
                    </li>
                    <li className="pt-1 text-[11px] text-slate-500 break-all" dir="ltr">
                      result_sha256: {agentsVerifyResult.role02Result?.result_sha256.slice(0, 24)}...
                    </li>
                  </ul>
                </div>

                {/* TAP Output */}
                <div className="rounded-lg border border-slate-200 bg-slate-900 p-4 text-slate-100">
                  <span className="block text-[11px] font-semibold text-emerald-400">
                    نتائج اختبارات Node TAP (tests/agents_v0_contract.test.mjs)
                  </span>
                  <pre
                    dir="ltr"
                    className="mt-2 max-h-44 overflow-auto whitespace-pre-wrap font-mono text-[10px] leading-relaxed text-slate-200"
                  >
                    {agentsVerifyResult.tapOutput}
                  </pre>
                </div>
              </div>
            </div>
          )}

          {/* 12 Executable Skills Breakdown for ROLE-01 & ROLE-02 */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {STAFFING_ROLES.filter((r) => r.code === 'ROLE-01' || r.code === 'ROLE-02').map(
              (role) => (
                <div
                  key={role.id}
                  className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span
                          dir="ltr"
                          className="rounded bg-blue-900 px-2 py-0.5 font-mono text-xs font-bold text-white"
                        >
                          {role.code}
                        </span>
                        <h4 className="text-sm font-bold text-slate-900">{role.titleAr}</h4>
                      </div>
                      <code dir="ltr" className="mt-1 block font-mono text-[11px] text-slate-500">
                        {role.modulePath}
                      </code>
                    </div>
                    <span className="text-xs font-semibold text-blue-900 tabular-nums">
                      {role.executableSkills.length} مهارات مفعّلة
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {role.executableSkills.map((sk, i) => (
                      <div
                        key={sk.id}
                        className="rounded-lg border border-slate-200 bg-slate-50/50 p-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-slate-900">
                            {String(i + 1).padStart(2, '0')}. {sk.nameAr}
                          </span>
                          <code
                            dir="ltr"
                            className="rounded bg-white px-2 py-0.5 font-mono text-[10px] text-blue-900 border border-slate-200"
                          >
                            {sk.id}
                          </code>
                        </div>
                        <p className="mt-1 leading-relaxed text-slate-600">{sk.purposeAr}</p>
                      </div>
                    ))}
                  </div>
                </div>
              ),
            )}
          </div>

          {/* Pre-registered ADR-0001 Viewer */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileCode2 className="h-4 w-4 text-blue-900" />
                <h4 className="text-sm font-bold text-slate-900">
                  مسودة القرار المؤرشفة للنسخة V0 SOM-BAY (docs/decisions/ADR-0000-som-bay-draft.md)
                </h4>
              </div>
              <span className="rounded bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900 border border-amber-200">
                proposed_draft — اختبارات العقود الاصطناعية ناجحة فقط؛ التشغيل الفعلي لـ SOM-BAY لم ينفذ بعد
              </span>
            </div>
            <pre
              dir="auto"
              className="max-h-72 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-4 font-mono text-xs leading-relaxed text-slate-800 whitespace-pre-wrap"
            >
              {ADR_0001_MD}
            </pre>
          </div>
        </div>
      ) : filteredActivities.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center text-xs text-slate-500">
          لا توجد أنشطة مطابقة لمعايير التصفية الحالية.
        </div>
      ) : viewMode === 'table' ? (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1620px] border-collapse text-right text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-600">
                  <th className="py-3 pr-5 pl-3 font-semibold whitespace-nowrap">
                    الرمز / المرحلة
                  </th>
                  <th className="py-3 px-3 font-semibold min-w-[205px]">
                    النشاط والمرجع في الميثاق (التتبع)
                  </th>
                  <th className="py-3 px-3 font-semibold min-w-[195px]">
                    مؤشر قياس الأداء (KPI)
                  </th>
                  <th className="py-3 px-3 font-semibold min-w-[200px]">
                    نطاق القياس للمؤشر (تعديل مباشر)
                  </th>
                  <th className="py-3 px-3 font-semibold whitespace-nowrap">
                    حالة التنفيذ
                  </th>
                  <th className="py-3 px-3 font-semibold min-w-[195px]">
                    نسبة الإنجاز (%)
                    <span className="block text-[10px] font-normal text-slate-500">
                      مقيدة بنجاح Workflow ≠ نجاح الأرقام
                    </span>
                  </th>
                  <th className="py-3 px-3 font-semibold min-w-[220px]">
                    المنفّذ ومتى (وبيئة GitHub Actions)
                  </th>
                  <th className="py-3 px-3 font-semibold min-w-[205px]">
                    طريقة التنفيذ ومعيار القياس (Pass/Fail)
                  </th>
                  <th className="py-3 px-3 font-semibold whitespace-nowrap">
                    بوابة الاعتماد والوسم
                  </th>
                  <th className="py-3 pl-5 pr-3 font-semibold whitespace-nowrap text-left">
                    تعديل مباشر
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredActivities.map((act) => {
                  const refCharter = charterMap.get(act.charterRefId);
                  const resolvedGoal = resolveActivityGoal(act, goals);
                  const isEditing = editingId === act.id && editDraft !== null;
                  const execStatus = resolveExecutionStatus(act);
                  const wfStatus = resolveWorkflowStatus(act);
                  const completionPct = resolveCompletionPercent(act);
                  const readinessPct = resolveD1D2ReadinessPercent(act);
                  const epistemic: EpistemicStatus = act.epistemicStatus ?? 'hypothesis';
                  const isOrphan = !refCharter || !resolvedGoal || !goalMap.has(resolvedGoal.id);
                  const kpis = resolveActivityKpis(act);
                  const isHovered = hoveredActId === act.id;
                  const rowBgCls = isHovered ? 'bg-slate-50/70' : 'bg-white';

                  const currentExecutor = executorDrafts[act.id] ?? (act.executorAr ?? '');
                  const isExecutorDirty =
                    executorDrafts[act.id] !== undefined &&
                    executorDrafts[act.id].trim() !== (act.executorAr ?? '');

                  const currentExecutedAt =
                    executedAtDrafts[act.id] ?? (act.executedAt ?? '');
                  const isExecutedAtDirty =
                    executedAtDrafts[act.id] !== undefined &&
                    executedAtDrafts[act.id].trim() !== (act.executedAt ?? '');

                  const savedCompletionStr =
                    completionPct !== null ? String(completionPct) : '';
                  const currentCompletionStr =
                    completionDrafts[act.id] ?? savedCompletionStr;
                  const isCompletionDirty =
                    wfStatus === 'success' &&
                    completionDrafts[act.id] !== undefined &&
                    completionDrafts[act.id].trim() !== savedCompletionStr;

                  return (
                    <Fragment key={act.id}>
                      {kpis.map((kpi, kpiIdx) => {
                        const isFirst = kpiIdx === 0;
                        const isLast = kpiIdx === kpis.length - 1;
                        const draftKey = `${act.id}::${kpi.id}`;
                        const currentScope = scopeDrafts[draftKey] ?? kpi.measurementScopeAr;
                        const isScopeDirty =
                          scopeDrafts[draftKey] !== undefined &&
                          scopeDrafts[draftKey].trim() !== kpi.measurementScopeAr;
                        const rowBorderCls = isLast
                          ? 'border-b border-slate-200'
                          : 'border-b border-slate-100';

                        return (
                          <tr
                            key={kpi.id}
                            onMouseEnter={() => setHoveredActId(act.id)}
                            onMouseLeave={() =>
                              setHoveredActId((prev) => (prev === act.id ? null : prev))
                            }
                            className={`align-top transition-colors ${rowBgCls}`}
                          >
                            {isFirst && (
                              <>
                                {/* Code & Stage */}
                                <td
                                  rowSpan={kpis.length}
                                  className="border-b border-slate-200 py-3.5 pr-5 pl-3 whitespace-nowrap"
                                >
                                  <div
                                    dir="ltr"
                                    className="text-right font-mono font-bold text-slate-900"
                                  >
                                    {act.code}
                                  </div>
                                  <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                                    المرحلة 0{act.stageOrder}
                                  </div>
                                </td>

                                {/* Title + Direct Traceability Ref Selector */}
                                <td
                                  rowSpan={kpis.length}
                                  className="border-b border-slate-200 py-3.5 px-3"
                                >
                                  <p className="font-semibold text-slate-900 leading-relaxed">
                                    {act.titleAr}
                                  </p>
                                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                    <span className="text-[11px] text-slate-500 shrink-0">
                                      المرجع:
                                    </span>
                                    <select
                                      aria-label={`مرجع التتبع للنشاط ${act.code}`}
                                      value={act.charterRefId}
                                      onChange={(e) =>
                                        patchActivity(
                                          act.id,
                                          {charterRefId: e.target.value},
                                          `تم تحديث رابط التتبع للنشاط ${act.code}.`,
                                        )
                                      }
                                      className={`max-w-[155px] truncate rounded-md border px-2 py-1 text-[11px] font-medium focus:border-blue-900 focus:outline-none ${
                                        isOrphan
                                          ? 'border-red-300 bg-red-50 text-red-800'
                                          : 'border-slate-200 bg-white text-slate-700'
                                      }`}
                                    >
                                      {workspace.charterSections.map((sec) => (
                                        <option key={sec.id} value={sec.id}>
                                          {sec.code} — {sec.titleAr}
                                        </option>
                                      ))}
                                    </select>
                                    <select
                                      aria-label={`الهدف المرتبط للنشاط ${act.code}`}
                                      value={resolvedGoal?.id ?? ''}
                                      onChange={(e) =>
                                        patchActivity(
                                          act.id,
                                          {goalId: e.target.value},
                                          `تم ربط النشاط ${act.code} بالهدف المحدد.`,
                                        )
                                      }
                                      className="max-w-[140px] truncate rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] font-semibold text-blue-900 focus:border-blue-900 focus:outline-none"
                                    >
                                      {goals.map((g) => (
                                        <option key={g.id} value={g.id}>
                                          {g.code}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                </td>
                              </>
                            )}

                            {/* KPI Indicator Name */}
                            <td className={`${rowBorderCls} py-3 px-3 text-slate-800 leading-relaxed`}>
                              <div className="flex items-start gap-2">
                                <span className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                                  {String(kpiIdx + 1).padStart(2, '0')}.
                                </span>
                                <span className="font-medium text-slate-900">{kpi.nameAr}</span>
                              </div>
                              {isLast && (
                                <div className="mt-2">
                                  {quickAddActId === act.id ? (
                                    <div className="space-y-1.5 rounded-md border border-slate-200 bg-slate-50 p-2">
                                      <input
                                        type="text"
                                        value={quickKpiName}
                                        onChange={(e) => setQuickKpiName(e.target.value)}
                                        placeholder="اسم المؤشر الجديد"
                                        className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-900 focus:border-blue-900 focus:outline-none"
                                      />
                                      <input
                                        type="text"
                                        value={quickKpiScope}
                                        onChange={(e) => setQuickKpiScope(e.target.value)}
                                        placeholder="نطاق القياس (مثال: 100%)"
                                        className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-900 focus:border-blue-900 focus:outline-none"
                                      />
                                      <div className="flex items-center justify-end gap-1">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setQuickAddActId(null);
                                            setQuickKpiName('');
                                            setQuickKpiScope('');
                                          }}
                                          className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-600 hover:bg-slate-100 cursor-pointer"
                                        >
                                          إلغاء
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleQuickAddKpi(act)}
                                          className="rounded bg-blue-900 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-blue-800 cursor-pointer"
                                        >
                                          إضافة
                                        </button>
                                      </div>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setQuickAddActId(act.id);
                                        setQuickKpiName('');
                                        setQuickKpiScope('');
                                      }}
                                      className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-900 hover:underline cursor-pointer"
                                    >
                                      <Plus className="h-3 w-3" />
                                      <span>إضافة مؤشر</span>
                                    </button>
                                  )}
                                </div>
                              )}
                            </td>

                            {/* Directly Editable Measurement Scope Field per KPI */}
                            <td className={`${rowBorderCls} py-2.5 px-3`}>
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  aria-label={`نطاق القياس لمؤشر ${kpi.nameAr} في ${act.code}`}
                                  value={currentScope}
                                  onChange={(e) =>
                                    setScopeDrafts((prev) => ({
                                      ...prev,
                                      [draftKey]: e.target.value,
                                    }))
                                  }
                                  onBlur={() => commitKpiScope(act, kpi.id)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.currentTarget.blur();
                                    } else if (e.key === 'Escape') {
                                      setScopeDrafts((prev) => {
                                        const next = {...prev};
                                        delete next[draftKey];
                                        return next;
                                      });
                                    }
                                  }}
                                  placeholder="حدد نطاق القياس (مثال: 100% أو [0, 1])"
                                  className={`w-full rounded-md border px-2.5 py-1.5 text-xs tabular-nums transition-colors focus:border-blue-900 focus:outline-none ${
                                    isScopeDirty
                                      ? 'border-blue-900 bg-blue-50/40 text-slate-900'
                                      : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300'
                                  }`}
                                />
                                {isScopeDirty && (
                                  <button
                                    type="button"
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      commitKpiScope(act, kpi.id);
                                    }}
                                    aria-label="حفظ نطاق القياس"
                                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-blue-900 text-white hover:bg-blue-800 cursor-pointer"
                                  >
                                    <Check className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>

                            {isFirst && (
                              <>
                                {/* Direct Execution Status Dropdown (مكتمل / جزئي / غير متاح) bound to workspace */}
                                <td
                                  rowSpan={kpis.length}
                                  className="border-b border-slate-200 py-3.5 px-3 whitespace-nowrap"
                                >
                                  <select
                                    aria-label={`حالة التنفيذ ${act.code}`}
                                    value={execStatus}
                                    onChange={(e) =>
                                      handleExecutionStatusChange(
                                        act,
                                        e.target.value as ExecutionStatusOption,
                                      )
                                    }
                                    className={`rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold focus:border-blue-900 focus:outline-none ${
                                      EXECUTION_STATUS_META[execStatus].cls
                                    }`}
                                  >
                                    <option value="completed">مكتمل</option>
                                    <option value="partial">جزئي</option>
                                    <option value="unavailable">غير متاح</option>
                                  </select>
                                </td>

                                {/* Completion % Column — Strictly Unlocked ONLY when Workflow Succeeded */}
                                <td
                                  rowSpan={kpis.length}
                                  className="border-b border-slate-200 py-3 px-3"
                                >
                                  <div className="space-y-1.5">
                                    <select
                                      aria-label={`حالة Workflow ${act.code}`}
                                      value={wfStatus}
                                      onChange={(e) =>
                                        handleWorkflowStatusChange(
                                          act,
                                          e.target.value as WorkflowRunStatus,
                                        )
                                      }
                                      className={`w-full rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold focus:border-blue-900 focus:outline-none ${
                                        WORKFLOW_STATUS_META[wfStatus].cls
                                      }`}
                                    >
                                      <option value="success">نجح Workflow</option>
                                      <option value="pending">قيد التشغيل</option>
                                      <option value="failed">فشل Workflow</option>
                                      <option value="not_run">لم يُشغّل بعد</option>
                                    </select>

                                    {wfStatus === 'success' ? (
                                      <div className="space-y-1">
                                        <div className="flex items-center gap-1">
                                          <div className="relative flex-1">
                                            <input
                                              type="number"
                                              min={0}
                                              max={100}
                                              step={1}
                                              dir="ltr"
                                              aria-label={`نسبة الإنجاز الفعلي ${act.code}`}
                                              value={currentCompletionStr}
                                              onChange={(e) =>
                                                setCompletionDrafts((prev) => ({
                                                  ...prev,
                                                  [act.id]: e.target.value,
                                                }))
                                              }
                                              onBlur={() => commitCompletionPercent(act)}
                                              onKeyDown={(e) => {
                                                if (e.key === 'Enter') {
                                                  e.currentTarget.blur();
                                                }
                                              }}
                                              placeholder="0–100"
                                              className={`w-full rounded border px-2 py-1 pl-6 text-right font-mono text-xs font-semibold tabular-nums focus:border-blue-900 focus:outline-none ${
                                                isCompletionDirty
                                                  ? 'border-blue-900 bg-blue-50/40 text-slate-900'
                                                  : 'border-slate-200 bg-white text-slate-900'
                                              }`}
                                            />
                                            <span
                                              dir="ltr"
                                              className="pointer-events-none absolute left-2 top-1 font-mono text-[11px] text-slate-400"
                                            >
                                              %
                                            </span>
                                          </div>
                                          {isCompletionDirty && (
                                            <button
                                              type="button"
                                              onMouseDown={(e) => {
                                                e.preventDefault();
                                                commitCompletionPercent(act);
                                              }}
                                              aria-label="حفظ نسبة الإنجاز"
                                              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded bg-blue-900 text-white hover:bg-blue-800 cursor-pointer"
                                            >
                                              <Check className="h-3.5 w-3.5" />
                                            </button>
                                          )}
                                        </div>
                                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                                          <div
                                            className={`h-full transition-all ${
                                              (completionPct ?? 0) >= 80
                                                ? 'bg-emerald-600'
                                                : (completionPct ?? 0) > 0
                                                  ? 'bg-amber-600'
                                                  : 'bg-slate-300'
                                            }`}
                                            style={{width: `${completionPct ?? 0}%`}}
                                          />
                                        </div>
                                        <span className="block text-[10px] text-slate-500 tabular-nums">
                                          {readinessPct !== null
                                            ? `D1+D2: ${readinessPct}% · ${act.stageOrder >= 3 ? 'D3: مؤجل للمرحلة 4' : 'حوكمة مقفولة'}`
                                            : completionPct === null
                                              ? 'غير معبأ — قيّم الأرقام أولاً'
                                              : 'بناءً على المؤشرات الفعلية'}
                                        </span>
                                      </div>
                                    ) : (
                                      <div className="flex items-center gap-1.5 rounded border border-dashed border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] text-slate-500">
                                        <Lock className="h-3 w-3 shrink-0 text-slate-400" />
                                        <span>غير معبأ (يتطلب نجاح Workflow)</span>
                                      </div>
                                    )}
                                  </div>
                                </td>

                                {/* Executor (Who) & Execution Time (When) + GitHub Actions Environment */}
                                <td
                                  rowSpan={kpis.length}
                                  className="border-b border-slate-200 py-3 px-3"
                                >
                                  <div className="space-y-1.5">
                                    <div className="flex items-center gap-1">
                                      <input
                                        type="text"
                                        aria-label={`المنفّذ للنشاط ${act.code}`}
                                        value={currentExecutor}
                                        onChange={(e) =>
                                          setExecutorDrafts((prev) => ({
                                            ...prev,
                                            [act.id]: e.target.value,
                                          }))
                                        }
                                        onBlur={() => commitExecutor(act)}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter') e.currentTarget.blur();
                                        }}
                                        placeholder="اسم المنفّذ / GitHub Actions"
                                        className={`w-full rounded border px-2 py-1 text-[11px] font-medium focus:border-blue-900 focus:outline-none ${
                                          isExecutorDirty
                                            ? 'border-blue-900 bg-blue-50/40 text-slate-900'
                                            : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300'
                                        }`}
                                      />
                                      {isExecutorDirty && (
                                        <button
                                          type="button"
                                          onMouseDown={(e) => {
                                            e.preventDefault();
                                            commitExecutor(act);
                                          }}
                                          aria-label="حفظ المنفّذ"
                                          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded bg-blue-900 text-white hover:bg-blue-800 cursor-pointer"
                                        >
                                          <Check className="h-3 w-3" />
                                        </button>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-1">
                                      <input
                                        type="text"
                                        dir="ltr"
                                        aria-label={`وقت التنفيذ للنشاط ${act.code}`}
                                        value={currentExecutedAt}
                                        onChange={(e) =>
                                          setExecutedAtDrafts((prev) => ({
                                            ...prev,
                                            [act.id]: e.target.value,
                                          }))
                                        }
                                        onBlur={() => commitExecutedAt(act)}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter') e.currentTarget.blur();
                                        }}
                                        placeholder="YYYY-MM-DDTHH:MM:SSZ"
                                        className={`w-full rounded border px-2 py-1 font-mono text-[11px] tabular-nums focus:border-blue-900 focus:outline-none ${
                                          isExecutedAtDirty
                                            ? 'border-blue-900 bg-blue-50/40 text-slate-900'
                                            : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                                        }`}
                                      />
                                      {isExecutedAtDirty && (
                                        <button
                                          type="button"
                                          onMouseDown={(e) => {
                                            e.preventDefault();
                                            commitExecutedAt(act);
                                          }}
                                          aria-label="حفظ وقت التنفيذ"
                                          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded bg-blue-900 text-white hover:bg-blue-800 cursor-pointer"
                                        >
                                          <Check className="h-3 w-3" />
                                        </button>
                                      )}
                                    </div>
                                    {(act.executionRunner === 'github_actions' ||
                                      act.executionRunner === 'pending_github_actions') && (
                                      <a
                                        href={githubActionsUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-900 hover:underline"
                                      >
                                        <ExternalLink className="h-3 w-3" />
                                        <span>تشغيل الاختبارات والتجارب عبر GitHub Actions</span>
                                      </a>
                                    )}
                                  </div>
                                </td>

                                {/* Execution Method & Acceptance Gate */}
                                <td
                                  rowSpan={kpis.length}
                                  className="border-b border-slate-200 py-3.5 px-3 leading-relaxed"
                                >
                                  <p className="text-slate-700">
                                    {act.executionMethodAr || act.outputsAr}
                                  </p>
                                  <p className="mt-1.5 text-[11px] font-medium text-blue-900">
                                    القياس: {act.acceptanceGateAr}
                                  </p>
                                  {act.verificationEvidenceAr && (
                                    <p
                                      dir="ltr"
                                      className="mt-1 text-right font-mono text-[11px] text-slate-500"
                                    >
                                      {act.verificationEvidenceAr}
                                    </p>
                                  )}
                                </td>

                                {/* Gate Status + Epistemic Tag */}
                                <td
                                  rowSpan={kpis.length}
                                  className="border-b border-slate-200 py-3 px-3 whitespace-nowrap"
                                >
                                  <div className="space-y-1.5">
                                    <select
                                      aria-label={`بوابة الاعتماد ${act.code}`}
                                      value={act.status}
                                      onChange={(e) =>
                                        patchActivity(
                                          act.id,
                                          {status: e.target.value as ActivityStatus},
                                          `تم تحديث بوابة الاعتماد للنشاط ${act.code}.`,
                                        )
                                      }
                                      className={`w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold focus:border-blue-900 focus:outline-none ${
                                        GATE_STATUS_META[act.status].cls
                                      }`}
                                    >
                                      <option value="unstarted">غير مبدوء</option>
                                      <option value="in_review">قيد المراجعة</option>
                                      <option value="locked">معتمد ومقفول</option>
                                      <option value="deferred">مؤجّل</option>
                                    </select>
                                    <select
                                      aria-label={`الوسم المعرفي ${act.code}`}
                                      value={epistemic}
                                      onChange={(e) =>
                                        patchActivity(
                                          act.id,
                                          {epistemicStatus: e.target.value as EpistemicStatus},
                                          `تم تحديث الوسم المعرفي للنشاط ${act.code}.`,
                                        )
                                      }
                                      className="w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 focus:border-blue-900 focus:outline-none"
                                    >
                                      {Object.entries(EPISTEMIC_LABELS).map(([k, label]) => (
                                        <option key={k} value={k}>
                                          {label}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                </td>

                                {/* Row Actions */}
                                <td
                                  rowSpan={kpis.length}
                                  className="border-b border-slate-200 py-3.5 pl-5 pr-3 whitespace-nowrap"
                                >
                                  <div className="flex items-center justify-end gap-1.5">
                                    {isEditing ? (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingId(null);
                                          setEditDraft(null);
                                        }}
                                        aria-label="إغلاق التحرير"
                                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                                      >
                                        <X className="h-3 w-3" />
                                        <span>إغلاق</span>
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => beginRowEdit(act)}
                                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                                      >
                                        <Edit3 className="h-3 w-3" />
                                        <span>تحرير</span>
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteActivity(act.id)}
                                      aria-label="حذف النشاط"
                                      className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                </td>
                              </>
                            )}
                          </tr>
                        );
                      })}

                      {/* Expanded Inline Traceability & Structured KPI Editor Row */}
                      {isEditing && editDraft && (
                        <tr className="border-b border-slate-200 bg-slate-50/70">
                          <td colSpan={10} className="px-5 py-4">
                            <div className="space-y-4">
                              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                                <div>
                                  <label className="block text-[11px] font-semibold text-slate-700">
                                    عنوان النشاط / الهدف
                                  </label>
                                  <input
                                    type="text"
                                    value={editDraft.titleAr}
                                    onChange={(e) =>
                                      setEditDraft({...editDraft, titleAr: e.target.value})
                                    }
                                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-semibold text-slate-700">
                                    الهدف المربوط (GOAL)
                                  </label>
                                  <select
                                    value={editDraft.goalId}
                                    onChange={(e) =>
                                      setEditDraft({
                                        ...editDraft,
                                        goalId: e.target.value,
                                      })
                                    }
                                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                                  >
                                    {goals.map((g) => (
                                      <option key={g.id} value={g.id}>
                                        {g.code} — {g.titleAr}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                                <div>
                                  <label className="block text-[11px] font-semibold text-slate-700">
                                    من هو المنفّذ؟
                                  </label>
                                  <input
                                    type="text"
                                    value={editDraft.executorAr}
                                    onChange={(e) =>
                                      setEditDraft({
                                        ...editDraft,
                                        executorAr: e.target.value,
                                      })
                                    }
                                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-semibold text-slate-700">
                                    متى نُفِّذ (التاريخ والوقت)؟
                                  </label>
                                  <input
                                    type="text"
                                    dir="ltr"
                                    value={editDraft.executedAt}
                                    onChange={(e) =>
                                      setEditDraft({
                                        ...editDraft,
                                        executedAt: e.target.value,
                                      })
                                    }
                                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                                  />
                                </div>
                              </div>

                              <div>
                                <label className="block text-[11px] font-semibold text-slate-700">
                                  دليل التحقق المادي (مسار الملف / GitHub Actions Workflow)
                                </label>
                                <input
                                  type="text"
                                  dir="ltr"
                                  value={editDraft.verificationEvidenceAr}
                                  onChange={(e) =>
                                    setEditDraft({
                                      ...editDraft,
                                      verificationEvidenceAr: e.target.value,
                                    })
                                  }
                                  className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                                />
                              </div>

                              {/* Structured KPI & Measurement Scope Editor */}
                              <div className="space-y-2 border-t border-slate-200 pt-3">
                                <div className="flex items-center justify-between">
                                  <span className="text-[11px] font-semibold text-slate-700">
                                    إدارة مؤشرات قياس الأداء (KPIs) ونطاقات القياس
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditDraft({
                                        ...editDraft,
                                        kpiItems: [
                                          ...editDraft.kpiItems,
                                          {
                                            id: `${act.id}-kpi-${Date.now()}`,
                                            nameAr: '',
                                            measurementScopeAr: '',
                                          },
                                        ],
                                      })
                                    }
                                    className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-blue-900 hover:bg-slate-50 cursor-pointer"
                                  >
                                    <Plus className="h-3 w-3" />
                                    <span>إضافة مؤشر</span>
                                  </button>
                                </div>

                                <div className="space-y-2">
                                  {editDraft.kpiItems.map((item, idx) => (
                                    <div
                                      key={item.id}
                                      className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto]"
                                    >
                                      <input
                                        type="text"
                                        value={item.nameAr}
                                        onChange={(e) => {
                                          const next = editDraft.kpiItems.map((k, i) =>
                                            i === idx ? {...k, nameAr: e.target.value} : k,
                                          );
                                          setEditDraft({...editDraft, kpiItems: next});
                                        }}
                                        placeholder={`اسم المؤشر ${idx + 1}`}
                                        className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                                      />
                                      <input
                                        type="text"
                                        value={item.measurementScopeAr}
                                        onChange={(e) => {
                                          const next = editDraft.kpiItems.map((k, i) =>
                                            i === idx
                                              ? {...k, measurementScopeAr: e.target.value}
                                              : k,
                                          );
                                          setEditDraft({...editDraft, kpiItems: next});
                                        }}
                                        placeholder="نطاق القياس (مثال: 100% أو >= 2 عناقيد)"
                                        className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (editDraft.kpiItems.length <= 1) return;
                                          setEditDraft({
                                            ...editDraft,
                                            kpiItems: editDraft.kpiItems.filter(
                                              (_, i) => i !== idx,
                                            ),
                                          });
                                        }}
                                        disabled={editDraft.kpiItems.length <= 1}
                                        aria-label="حذف المؤشر"
                                        className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-slate-500 hover:text-red-700 disabled:opacity-40 cursor-pointer"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              </div>

                              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                                <div>
                                  <label className="block text-[11px] font-semibold text-slate-700">
                                    طريقة التنفيذ (الخطوات)
                                  </label>
                                  <textarea
                                    rows={2}
                                    value={editDraft.executionMethodAr}
                                    onChange={(e) =>
                                      setEditDraft({
                                        ...editDraft,
                                        executionMethodAr: e.target.value,
                                      })
                                    }
                                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-semibold text-blue-900">
                                    معيار القبول القطعي (Pass/Fail)
                                  </label>
                                  <textarea
                                    rows={2}
                                    value={editDraft.acceptanceGateAr}
                                    onChange={(e) =>
                                      setEditDraft({
                                        ...editDraft,
                                        acceptanceGateAr: e.target.value,
                                      })
                                    }
                                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                                  />
                                </div>
                              </div>

                              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                                <div>
                                  <label className="block text-[11px] font-semibold text-slate-700">
                                    المدخلات
                                  </label>
                                  <textarea
                                    rows={2}
                                    value={editDraft.inputsAr}
                                    onChange={(e) =>
                                      setEditDraft({...editDraft, inputsAr: e.target.value})
                                    }
                                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-semibold text-slate-700">
                                    المخرجات المادية
                                  </label>
                                  <textarea
                                    rows={2}
                                    value={editDraft.outputsAr}
                                    onChange={(e) =>
                                      setEditDraft({...editDraft, outputsAr: e.target.value})
                                    }
                                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                                  />
                                </div>
                              </div>

                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingId(null);
                                    setEditDraft(null);
                                  }}
                                  className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                                >
                                  إلغاء
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSaveRowEdit(act.id)}
                                  className="inline-flex items-center gap-1 rounded-md bg-blue-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                  <span>حفظ التعديلات</span>
                                </button>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Detailed Cards View */
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white divide-y divide-slate-200">
          {filteredActivities.map((act) => {
            const refCharter = charterMap.get(act.charterRefId);
            const linkedGoal = resolveActivityGoal(act, goals);
            const execStatus = resolveExecutionStatus(act);
            const execMeta = EXECUTION_STATUS_META[execStatus];
            const wfStatus = resolveWorkflowStatus(act);
            const wfMeta = WORKFLOW_STATUS_META[wfStatus];
            const completionPct = resolveCompletionPercent(act);
            const kpis = resolveActivityKpis(act);
            return (
              <div key={act.id} className="p-6 transition-colors hover:bg-slate-50/40">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span dir="ltr" className="font-mono font-bold text-slate-900">
                      {act.code}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">المرحلة 0{act.stageOrder}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      المرجع:{' '}
                      <strong className="font-mono font-medium text-slate-700" dir="ltr">
                        {refCharter?.code ?? act.charterRefId}
                      </strong>
                    </span>
                    {linkedGoal && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          الهدف:{' '}
                          <strong className="font-mono font-medium text-blue-900" dir="ltr">
                            {linkedGoal.code}
                          </strong>
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className={`font-semibold ${execMeta.cls}`}>{execMeta.label}</span>
                    <span aria-hidden="true">·</span>
                    <span className={`font-medium ${wfMeta.cls}`}>{wfMeta.label}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono font-semibold text-slate-800 tabular-nums">
                      {wfStatus !== 'success'
                        ? 'الإنجاز: غير معبأ (مقفول)'
                        : completionPct === null
                          ? 'الإنجاز: غير معبأ'
                          : `الإنجاز الفعلي: ${completionPct}%`}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <select
                      aria-label={`حالة التنفيذ ${act.code}`}
                      value={execStatus}
                      onChange={(e) =>
                        handleExecutionStatusChange(
                          act,
                          e.target.value as ExecutionStatusOption,
                        )
                      }
                      className={`rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold focus:border-blue-900 focus:outline-none ${execMeta.cls}`}
                    >
                      <option value="completed">مكتمل</option>
                      <option value="partial">جزئي</option>
                      <option value="unavailable">غير متاح</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => handleDeleteActivity(act.id)}
                      aria-label="حذف النشاط"
                      className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <h3 className="mt-2.5 text-base font-bold text-slate-900">{act.titleAr}</h3>

                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                  <span>
                    المنفّذ: <strong className="font-medium text-slate-800">{act.executorAr ?? 'غير محدد'}</strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    وقت التنفيذ:{' '}
                    <span dir="ltr" className="font-mono text-slate-700 tabular-nums">
                      {act.executedAt ?? 'غير محدد'}
                    </span>
                  </span>
                </div>

                {/* KPI & Directly Editable Scope Grid */}
                <div className="mt-4 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-slate-50/50">
                  {kpis.map((kpi, idx) => {
                    const draftKey = `${act.id}::${kpi.id}`;
                    const currentScope = scopeDrafts[draftKey] ?? kpi.measurementScopeAr;
                    return (
                      <div
                        key={kpi.id}
                        className="grid grid-cols-1 items-center gap-2 px-3 py-2.5 text-xs md:grid-cols-[1fr_1fr]"
                      >
                        <div className="flex items-center gap-2 font-medium text-slate-900">
                          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                            {String(idx + 1).padStart(2, '0')}.
                          </span>
                          <span>{kpi.nameAr}</span>
                        </div>
                        <input
                          type="text"
                          aria-label={`نطاق القياس ${kpi.nameAr}`}
                          value={currentScope}
                          onChange={(e) =>
                            setScopeDrafts((prev) => ({
                              ...prev,
                              [draftKey]: e.target.value,
                            }))
                          }
                          onBlur={() => commitKpiScope(act, kpi.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') e.currentTarget.blur();
                          }}
                          className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 tabular-nums focus:border-blue-900 focus:outline-none"
                        />
                      </div>
                    );
                  })}
                </div>

                <div className="mt-4 grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 text-xs leading-relaxed md:grid-cols-3">
                  <div>
                    <span className="block font-semibold text-slate-500">طريقة التنفيذ</span>
                    <p className="mt-1 text-slate-800">{act.executionMethodAr || act.outputsAr}</p>
                  </div>
                  <div>
                    <span className="block font-semibold text-slate-500">المدخلات والمخرجات</span>
                    <p className="mt-1 text-slate-800">{act.inputsAr}</p>
                  </div>
                  <div>
                    <span className="block font-semibold text-blue-900">
                      معيار القبول القطعي (Pass/Fail Gate)
                    </span>
                    <p className="mt-1 font-medium text-slate-900">{act.acceptanceGateAr}</p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
