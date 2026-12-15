import type {ProjectGoal, WorkspaceState} from '../types/workspace';
import {
  resolveD1D2ReadinessPercent,
  resolveD3AttainmentPercent,
  resolveExecutionStatus,
} from './activitiesCsv';

export const DEFAULT_GOALS: ProjectGoal[] = [
  {
    id: 'goal-01',
    code: 'GOAL-001',
    titleAr: 'إرساء الفكرة المتكاملة وميثاق النزاهة والحوكمة التأسيسية (Stages 1–2)',
    charterRefId: 'idea-01',
    successCriteriaAr:
      'اعتماد القدرات الثلاث ومساري الاقتران وفجوة الاستيعاب والميثاق الصارم ومنع الاختلاق دون تناقضات.',
    d3Status: 'achieved',
  },
  {
    id: 'goal-02',
    code: 'GOAL-002',
    titleAr: 'ضبط بوابات التحقق الحتمية ومنع تسرب المستقبل والاعتماد الزائف (Stage 3 Engine)',
    charterRefId: 'ch-asof-02',
    successCriteriaAr:
      'رفض كل سجل مستكمل (is_imputed=true) أو متسرب زمنياً (published_at > decision_time) وتمرير 7/7 اختبارات و6/6 fixtures.',
    d3Status: 'deferred_stage4',
  },
  {
    id: 'goal-03',
    code: 'GOAL-003',
    titleAr: 'اعتماد التصميم المعماري الموحّد ونموذج الكيانات المرتبطة بالأهداف (GOAL-*)',
    charterRefId: 'ch-gov-04',
    successCriteriaAr:
      'وثيقة ARCHITECTURE_DESIGN.md معتمدة، 0 أنشطة بلا هدف، 0 أهداف غير مخدومة، وفصل D1+D2 عن D3 آلياً في CI.',
    d3Status: 'achieved',
  },
  {
    id: 'goal-04',
    code: 'GOAL-004',
    titleAr: 'إثبات الجدوى التجريبية خارج العينة (V0: SOM-BAY) أمام خط الأساس في GitHub Actions',
    charterRefId: 'ch-gov-04',
    successCriteriaAr:
      'تجميد Vintage Snapshot في ADR-0001، تحقيق >= 5 تحولات فعلية، وتجاوز خط الأساس (mean_bss > 0) وإلا Kill Gate نهائي.',
    d3Status: 'deferred_stage4',
  },
];

export interface ArchitectureSubsystemSpec {
  id: string;
  order: number;
  code: string;
  titleAr: string;
  subtitleEn: string;
  capabilityPillarAr: string;
  ideaOriginCodes: string[];
  goalCodes: string[];
  activityCodes: string[];
  purposeFromIdeaAr: string;
  inputsAr: string;
  coreMechanicsAr: string[];
  outputsAndDecisionsAr: string[];
  failureAndAbstainModesAr: string[];
  contractRef: string;
}

export const SYSTEM_ARCHITECTURE_LAYERS: ArchitectureSubsystemSpec[] = [
  {
    id: 'layer-1-asof-vault',
    order: 1,
    code: 'SYS-L1',
    titleAr: 'خزينة الأرشيف الزمني وميثاق عدم التقدير',
    subtitleEn: 'As-Of Archive & Anti-Imputation Vault',
    capabilityPillarAr: 'أساس النزاهة الزمنية والسببية (Foundation)',
    ideaOriginCodes: ['ART-01', 'ART-02'],
    goalCodes: ['GOAL-001', 'GOAL-002'],
    activityCodes: ['ACT-02', 'ACT-03A'],
    purposeFromIdeaAr:
      'منع تلوّث المنظومة باستكمالات إحصائية مخترعة (Imputations) أو مراجعات تاريخية متأخرة تتسرب إلى لحظة اتخاذ القرار (Lookahead Bias).',
    inputsAr: 'سجلات خام غير معدّلة من أرشيفات المصادر + بصمة محتوى SHA-256 + معرّف التشغيل.',
    coreMechanicsAr: [
      'إلزام كل سجل بالوسم is_imputed === false ورفض أي سلسلة تقديرية كحقيقة أرضية.',
      'فصل 7 طوابع زمنية: event_time <= published_at <= first_seen_at <= ingested_at وشرط published_at <= decision_time.',
      'عند وجود مراجعة (revised_at != null) يُفرض published_at <= revised_at <= decision_time.',
      'حفظ السجل مع vintage_id وraw_sha256 (64 hex) وingest_run_id داخل لقطات غير قابلة للتعديل.',
    ],
    outputsAndDecisionsAr: [
      'PASS: سجل موثق الصلاحية الزمنية متاح لطبقة الاستشعار والاستدلال.',
      'FAIL: استبعاد فوري مع رمز الخطأ المحدد (DISQUALIFIED_IMPUTED أو LOOKAHEAD_VIOLATION).',
    ],
    failureAndAbstainModesAr: [
      'نقص أي طابع زمني من السبعة أو كسر تسلسلها يؤدي لرفض السجل بالكامل قبل أي حساب.',
    ],
    contractRef: 'data/registry/as_of_record.schema.json · validateAsOfRecord()',
  },
  {
    id: 'layer-2-sensing',
    order: 2,
    code: 'SYS-L2',
    titleAr: 'محرك الاستشعار وقياس الهشاشة وتآكل الاحتياطيات',
    subtitleEn: 'Sensing, Buffer Erosion & Regime Readiness Engine',
    capabilityPillarAr: 'القدرة 1 — الاستشعار (Sensing) + القدرة 3 (Regime Readiness)',
    ideaOriginCodes: ['IDEA-01', 'ART-01'],
    goalCodes: ['GOAL-001', 'GOAL-002'],
    activityCodes: ['ACT-01', 'ACT-03E'],
    purposeFromIdeaAr:
      'تحديد ما إذا كان النظام المستهدف قد استنفد هوامش أمانه البنيوية أم لا يزال معافىً، اعتماداً على قياس مادي حقيقي فقط وبمعزل عن الضجيج التخميني.',
    inputsAr:
      'سجل احتياطي موثق (ReserveObservation) يمرّ مسبقاً عبر SYS-L1، بطريقة قياس فعلية (direct_gauge | audited_stock | instrumented_inventory).',
    coreMechanicsAr: [
      'التحقق الصارم من measured_capacity > 0 و0 <= current_level <= measured_capacity وعدم وجود تقدير (is_imputed === false).',
      'حساب نسبة تآكل الاحتياطي: erosion_ratio = 1 - (current_level / measured_capacity).',
      'مقارنة التآكل بعتبة الهشاشة الموثقة مسبقاً (fragility_threshold): تصنيف النظام إلى FRAGILE أو STABLE.',
      'يُنفّذ هذا المحرك إجبارياً قبل طبقة الاقتران (SYS-L4) لمنع الاعتماد الدائري.',
    ],
    outputsAndDecisionsAr: [
      'FRAGILE: النظام في منطقة هشاشة بنيوية (جاهز لمسار الاقتران المشروط).',
      'STABLE: النظام محتفظ بهامش أمان فوق العتبة.',
    ],
    failureAndAbstainModesAr: [
      'ABSTAIN_NO_EVIDENCE: عند غياب قياس مادي موثق أو الاعتماد على احتياطي مستكمل/تخميني.',
    ],
    contractRef: '$defs.ReserveObservation · evaluateReserveAndReadiness()',
  },
  {
    id: 'layer-3-reasoning-pruning',
    order: 3,
    code: 'SYS-L3',
    titleAr: 'محرك الاستدلال البنيوي وتقليص الضجيج واستقلال الأدلة',
    subtitleEn: 'Structural Reasoning, Pruning & Evidence Independence Graph',
    capabilityPillarAr: 'القدرة 2 — الاستدلال البنيوي والتقليص (Structural Reasoning & Pruning)',
    ideaOriginCodes: ['IDEA-01', 'IDEA-04', 'ART-03'],
    goalCodes: ['GOAL-001', 'GOAL-002'],
    activityCodes: ['ACT-01', 'ACT-02', 'ACT-03B'],
    purposeFromIdeaAr:
      'منع الخداع الإحصائي الناتج عن تكرار مصادر تشترك في بيانات أصلية واحدة (Shared Data Trap)، وتقليص المسارات المستحيلة فيزيائياً ومنطقياً مع التمييز الصارم بين عدم توفر الدليل وإثبات العدم.',
    inputsAr:
      'مجموعة ادعاءات الأدلة (claims) + مخطط نسب المصادر (EvidenceDependencyGraph: upstream_root_ids) + تصنيف الغياب عند خلوّها.',
    coreMechanicsAr: [
      'تجميع المصادر في مكونات متصلة (Connected Components): كل مصدرين يشتركان في upstream_root_id واحد يُدمجان في عنقود مستقل واحد.',
      'الحتمية ثلاثية المستويات: (1) قيود قطعية للاستحالة الفيزيائية/المنطقية، (2) قيود مشروطة بحدود As-Of، (3) غير محسوم/مجهول — غير الممكن ≠ غير المرجح ≠ غير المعروف.',
      'فصل حالات الغياب الثلاث عند عدم كفاية الادعاءات: NO_EVIDENCE vs EVIDENCE_OF_ABSENCE vs EVIDENCE_OF_SUPPRESSION.',
      'حظر إعلان أي تقارب (Convergence) ما لم يوجد عنقودان مستقلان على الأقل (independent_cluster_count >= 2).',
    ],
    outputsAndDecisionsAr: [
      'PASS: عنقودان مستقلان فأكثر أو رصد تعارض بنيوي موثق بين عنقودين.',
      'ABSTAIN: عنقود واحد أو خلو الأدلة — مع تصريح السبب وتوثيق نقاط العمى.',
    ],
    failureAndAbstainModesAr: [
      'FAIL: مصدر مجهول النسب في المخطط أو محاولة وسم غياب الأدلة كـ PRESENT.',
    ],
    contractRef: '$defs.EvidenceDependencyGraph · evaluateEvidenceIndependenceAndOutput()',
  },
  {
    id: 'layer-4-coupling-lag',
    order: 4,
    code: 'SYS-L4',
    titleAr: 'بوابة نافذة الامتصاص ومساري الاقتران المنضبط',
    subtitleEn: 'Consequential Assimilation Lag & Dual-Path Coupling Switch',
    capabilityPillarAr: 'القدرة 3 — تقييم التحول (Transition Assessment) وفلترة الصدمات',
    ideaOriginCodes: ['IDEA-02', 'IDEA-03', 'ART-03'],
    goalCodes: ['GOAL-001', 'GOAL-002'],
    activityCodes: ['ACT-01', 'ACT-03C'],
    purposeFromIdeaAr:
      'إسقاط "الهمسات الضعيفة" واستبعاد الأنظمة فورية الامتصاص (كالأسواق عالية السيولة)، ومنع اعتبار بطء النشر التقريري دليلاً على هشاشة ما لم يُرصد استهلاك فعلي للاحتياطي بعد وصول الإشارة.',
    inputsAr:
      'تصنيف سرعة الامتصاص + مخرجات SYS-L2 عند published_at وعند decision_time + سجل التدهور التشغيلي + صدمات مرشحة.',
    coreMechanicsAr: [
      'إقصاء آلي لأي نظام مصنف INSTANT_ABSORPTION (خارج نطاق CDC-CHAOS بالكامل).',
      'التحقق من Consequential Assimilation Lag: إثبات انخفاض current_level بعد published_at أو رصد تدهور تشغيلي موثق.',
      'إسقاط أي صدمة لا تتجاوز noise_floor أو تخالف published_at <= decision_time.',
      'مسار الاقتران 1 (REGIME_CONDITIONED_COUPLING): النظام FRAGILE + صدمة واحدة فوق الضجيج.',
      'مسار الاقتران 2 (COMPOUND_SHOCK_OVERRIDE): نظام STABLE، ولكن تضربه صدمتان بجذور معلوماتية منفصلة تماماً (rootsA ∩ rootsB = ∅) يتجاوز مجموع حملهما current_level المقيس.',
    ],
    outputsAndDecisionsAr: [
      'ACTIVATED (عبر المسار 1 أو المسار 2): مسار انتقال سببي مؤهل للتقييم.',
      'PRUNED: صدمات دون العتبة أو لا تفي بمساري الاقتران تُرمى كضجيج.',
    ],
    failureAndAbstainModesAr: [
      'EXCLUDED_INSTANT_ABSORPTION / NO_CONSEQUENTIAL_ASSIMILATION_LAG / ABSTAIN_UNMEASURED_RESERVE.',
    ],
    contractRef: '$defs.CouplingEvaluationInput · evaluateCouplingAndAssimilationLag()',
  },
  {
    id: 'layer-5-epistemic-output',
    order: 5,
    code: 'SYS-L5',
    titleAr: 'المخرج المعرفي ثلاثي المكونات (لا درجة خطر زائفة)',
    subtitleEn: 'Canonical Tri-Part Epistemic Map Output',
    capabilityPillarAr: 'القدرة 3 — المخرج التركيبي وحدود الادعاء المعرفي',
    ideaOriginCodes: ['IDEA-04', 'ART-01', 'ART-03'],
    goalCodes: ['GOAL-001', 'GOAL-002', 'GOAL-004'],
    activityCodes: ['ACT-01', 'ACT-03B'],
    purposeFromIdeaAr:
      'ترجمة التزام المشروع بعدم الادعاء الكاذب أو إصدار درجة خطر رقمية موحدة؛ مخرج النظام هو خريطة معرفية شفافة تفضح نقاط العمى قبل إعلان التقارب.',
    inputsAr: 'عناقيد الأدلة المستقلة من SYS-L3 + قرارات الاقتران من SYS-L4.',
    coreMechanicsAr: [
      'Convergence: يُسجّل فقط عندما تتقاطع عناقيد دعم مستقلة الجذور (>= 2 clusters).',
      'Divergence: يُبرز التعارض البنيوي الصريح بين عناقيد داعمة وأخرى معارضة دون تسويته بمتوسط حسابي.',
      'Blind Spots: يوثّق العنقود الوحيد، والمصادر المدمجة بسبب Shared Data Trap، والفجوات غير المقيسة.',
      'Abstention Protocol: الامتناع عن الحكم حق وواجب هندسي عند نقص الدليل مع إثبات abstain_reason.',
    ],
    outputsAndDecisionsAr: [
      'كائن CanonicalOutput قياسي يحوي: independent_cluster_count، convergence[]، divergence[]، blind_spots[]، epistemic_absence_class، abstain_reason.',
    ],
    failureAndAbstainModesAr: [
      'أي محاولة لتجاوز الامتناع أو دمج التقارب والتعارض في رقم واحد تُرفض بنيوياً.',
    ],
    contractRef: '$defs.CanonicalOutput · docs/IDEA_AND_VISION.md (IDEA-04)',
  },
  {
    id: 'layer-6-falsification-killgate',
    order: 6,
    code: 'SYS-L6',
    titleAr: 'محرك التكذيب التاريخي وفصل القرارات عن النتائج (Kill Gate)',
    subtitleEn: 'Rolling-Origin Holdout, ADR/Run Separation & Kill Gate Engine',
    capabilityPillarAr: 'بوابة الإثبات التجريبي ومنع الاحتيال البعدي (Empirical Falsification)',
    ideaOriginCodes: ['ART-04'],
    goalCodes: ['GOAL-002', 'GOAL-004'],
    activityCodes: ['ACT-03D', 'ACT-04'],
    purposeFromIdeaAr:
      'ضمان أن كل فرضية أو جسر بيانات يخضع لاختبار تاريخي صارم خارج العينة أمام خط أساس بسيط؛ فإن عجز يُغلق نهائياً دون إعادة ضبط عتباته بعد رؤية النتائج (No Post-hoc Tuning).',
    inputsAr:
      'قرار معماري مسبق التسجيل (ADR-XXXX + Frozen Vintage Snapshot) + سجل تشغيل مستقل (RUN-ID + replay_hash) + طيّات زمنية + خط أساس.',
    coreMechanicsAr: [
      'الفصل القطعي للهوية والتبعية: adr_id !== run_id مع توثيق replay_hash (SHA-256).',
      'التحقق من تسلسل Rolling-Origin Folds بدون تسرب: train_end <= eval_start < eval_end مع min_folds.',
      'حساب التفوق على خط الأساس: mean_bss = mean(1 - bs_candidate / bs_baseline).',
      'التحقق من توفر حد أدنى من التحولات الحقيقية (actual_transitions >= min_transitions).',
    ],
    outputsAndDecisionsAr: [
      'PASS: تفوّق فعلي على خط الأساس (mean_bss > kill_gate_min_bss) مع تحولات كافية.',
      'KILL_PERMANENTLY: إغلاق نهائي لا يُعاد تدويره عند العجز عن تجاوز خط الأساس أو نقص التحولات.',
    ],
    failureAndAbstainModesAr: [
      'FAIL: كسر تسلسل الطيّات أو تداخل هوية القرار والتشغيل أو غياب لقطة البيانات المجمّدة.',
    ],
    contractRef: '$defs.AdrAndRunRecord · evaluateAdrSeparationAndKillGate()',
  },
  {
    id: 'layer-7-governance-runtime',
    order: 7,
    code: 'SYS-L7',
    titleAr: 'طبقة الحوكمة والتشغيل المساندة (Workbench UI + GitHub Actions)',
    subtitleEn: 'Supporting Governance Workbench & Dual-Layer CI Runtime',
    capabilityPillarAr: 'الطبقة الحامية للتزامن والتنفيذ (Supporting Infrastructure)',
    ideaOriginCodes: ['ART-01', 'ART-04'],
    goalCodes: ['GOAL-003', 'GOAL-004'],
    activityCodes: ['ACT-03F', 'ACT-04'],
    purposeFromIdeaAr:
      'منع الانفصال بين الفكرة والكود والاختبار؛ هذه الطبقة ليست غاية المشروع بل الأداة الضامنة لأن كل طبقة علمية (L1–L6) مربوطة بهدف ونشاط وفحص لا يقبل الادعاء الكاذب.',
    inputsAr:
      'حالة مساحة العمل (WorkspaceState) + مستودع GitHub كمرجع وحيد + تشغيلات GitHub Actions.',
    coreMechanicsAr: [
      'تدفّق تعريف أحادي: UI Workbench -> repoExporter.ts -> GitHub، وتدفّق إيصالات قراءة فقط: GitHub Actions -> UI.',
      'فحص ترابط الأهداف والأنشطة آلياً على كل push (0 ORPHAN، 0 UNSERVED_GOALS).',
      'فصل D1+D2 Readiness عن D3 Attainment (نجاح الـ Workflow لا يعني نجاح الأرقام).',
      'معمارية Stage 4 ثنائية الطبقة: حوسبة ثقيلة في Python/Node تحرسها إجبارياً بوابات Node.js ESM + Ajv2020 في .github/workflows/stage4-heavy-experiments.yml.',
    ],
    outputsAndDecisionsAr: [
      'إيصالات موثقة في CI + قفل تقدم غير سليم عند غياب الموافقات أو الأهداف.',
    ],
    failureAndAbstainModesAr: [
      'تعليق التقدم وإيقاف الدمج إذا وُجد نشاط بلا هدف أو نسبة إنجاز معبأة لـ Workflow غير ناجح.',
    ],
    contractRef: 'scripts/validate-activities.mjs · .github/workflows/*',
  },
];

export interface V0InstantiationStep {
  step: number;
  layerCode: string;
  stageNameAr: string;
  concreteMappingAr: string;
  rejectionOrKillRuleAr: string;
}

export const V0_SOM_BAY_PIPELINE: V0InstantiationStep[] = [
  {
    step: 1,
    layerCode: 'SYS-L1',
    stageNameAr: 'تجميد اللقطة الزمنية للبيانات (Frozen Vintage Snapshot)',
    concreteMappingAr:
      'تجميد أرشيف CHIRPS 10-day (النسخة الأولية مقابل النهائية) وأرشيف FEWS NET (التصنيف الفعلي الحالي IPC مقابل توقعات ML1) تحت data/archives/<vintage_id>/ مع raw_sha256 والطوابع السبعة.',
    rejectionOrKillRuleAr: 'رفض أي قراءة مستكملة (is_imputed=true) أو غير مؤرخة بـ published_at <= decision_time.',
  },
  {
    step: 2,
    layerCode: 'SYS-L2',
    stageNameAr: 'استشعار الهشاشة وحدود القابلية (SOM-BAY Readiness)',
    concreteMappingAr:
      'قياس احتياطي الاستيعاب والوضع القاعدي لـ Bay, Somalia (IPC Phase 2) وفحص الحدود المادية فقط حيث تتوافر أرقام مخزون/تدفق موثقة غير مقدّرة.',
    rejectionOrKillRuleAr: 'ABSTAIN_NO_EVIDENCE لأي حد فيزيائي غير موثق بمصدر قياس مباشر.',
  },
  {
    step: 3,
    layerCode: 'SYS-L3',
    stageNameAr: 'كشف فخ البيانات المشتركة (Shared Data Trap Collapse)',
    concreteMappingAr:
      'تمثيل نسب المصادر في EvidenceDependencyGraph: بما أن FEWS NET تستهلك CHIRPS كمدخل أولي، يُدمج تقاطعهما في عنقود واحد ولا يُحتسبان شهادتين مستقلتين.',
    rejectionOrKillRuleAr: 'يُمنع إعلان Convergence ما لم يدخل مصدر ثالث مستقل جذرياً غير معتمد على CHIRPS.',
  },
  {
    step: 4,
    layerCode: 'SYS-L4 / L5',
    stageNameAr: 'تقييم فجوة الاستيعاب وإصدار الخريطة الثلاثية',
    concreteMappingAr:
      'قياس تأخر الاستيعاب الفعلي بين شذوذ الهطول وتآكل مؤشرات التشغيل خلال نافذة 3 أشهر (Phase 2 -> 3+)، وإصدار خريطة Convergence / Divergence / Blind Spots.',
    rejectionOrKillRuleAr: 'إسقاط الصدمات تحت حد الضجيج وعدم اختزال النتيجة في درجة خطر موحدة.',
  },
  {
    step: 5,
    layerCode: 'SYS-L6',
    stageNameAr: 'اختبار Rolling-Origin أمام Persistence & ML1 (Kill Gate)',
    concreteMappingAr:
      'تنفيذ طيّات زمنية خارج العينة عبر GitHub Actions (stage4-heavy-experiments.yml) بمسجل مسبق ADR-0001 مع شرط >= 5 تحولات فعلية.',
    rejectionOrKillRuleAr: 'mean_bss <= 0 أمام Persistence أو ML1 => KILL_PERMANENTLY وأرشفة المسار نهائياً.',
  },
];

export function buildArchitectureDesignMd(state: WorkspaceState): string {
  const goals = state.goals && state.goals.length > 0 ? state.goals : DEFAULT_GOALS;
  const charterMap = new Map(state.charterSections.map((c) => [c.id, c]));
  const ideaSections = state.charterSections.filter((s) => s.category === 'idea');
  const charterSections = state.charterSections.filter((s) => s.category !== 'idea');

  const stage4Open =
    state.project.bridgeStatus === 'locked' &&
    state.activities.some(
      (a) => a.code === 'ACT-04' && resolveExecutionStatus(a) === 'completed',
    );

  const goalRows = goals
    .map((g) => {
      const refCode = charterMap.get(g.charterRefId)?.code ?? g.charterRefId;
      const linkedActs = state.activities.filter((a) => a.goalId === g.id);
      const linkedCodes = linkedActs.map((a) => a.code).join(', ') || '—';
      const d1d2Done = linkedActs.filter((a) => resolveD1D2ReadinessPercent(a) === 100).length;
      const d3State = linkedActs.every((a) => resolveD3AttainmentPercent(a, stage4Open) === null)
        ? g.d3Status === 'achieved'
          ? 'achieved (Governance)'
          : '[Deferred — Stage 4]'
        : g.d3Status;
      return `| \`${g.code}\` | ${g.titleAr} | \`${refCode}\` | \`${linkedCodes}\` (${d1d2Done}/${linkedActs.length} \`D1+D2\`) | \`${d3State}\` |`;
    })
    .join('\n');

  const ideaSummary = ideaSections
    .map((s) => `- **\`${s.code}\` — ${s.titleAr}:** ${s.bodyAr.split('\n')[0]}`)
    .join('\n');

  const charterSummary = charterSections
    .map((s) => `- **\`${s.code}\` — ${s.titleAr}:** ${s.bodyAr.split('\n')[0]}`)
    .join('\n');

  const layersMd = SYSTEM_ARCHITECTURE_LAYERS.map(
    (layer) => `### ${layer.order}. \`${layer.code}\` — ${layer.titleAr} (\`${layer.subtitleEn}\`)
- **الركيزة المفاهيمية:** ${layer.capabilityPillarAr}
- **أصول الفكرة والميثاق:** ${layer.ideaOriginCodes.map((c) => `\`${c}\``).join(' · ')} | **الأهداف:** ${layer.goalCodes.map((c) => `\`${c}\``).join(' · ')} | **الأنشطة:** ${layer.activityCodes.map((c) => `\`${c}\``).join(' · ')}
- **لماذا وُجدت هذه الطبقة؟** ${layer.purposeFromIdeaAr}
- **المدخلات:** ${layer.inputsAr}
- **الآلية والمعادلات والمنطق التنفيذي:**
${layer.coreMechanicsAr.map((m) => `  - ${m}`).join('\n')}
- **المخرجات والقرارات:**
${layer.outputsAndDecisionsAr.map((o) => `  - ${o}`).join('\n')}
- **حدود الفشل والامتناع الصريح:**
${layer.failureAndAbstainModesAr.map((f) => `  - ${f}`).join('\n')}
- **العقد والمحرك في الكود:** \`${layer.contractRef}\`
`,
  ).join('\n---\n\n');

  const v0Rows = V0_SOM_BAY_PIPELINE.map(
    (s) => `| ${s.step} | \`${s.layerCode}\` | ${s.stageNameAr} | ${s.concreteMappingAr} | ${s.rejectionOrKillRuleAr} |`,
  ).join('\n');

  const backlogCatalog = state.engineCandidates
    .map(
      (eng) => `- **${eng.name}** (\`${eng.provider}\`): ${eng.domainAr} — _القيد:_ ${eng.asOfConstraintAr}`,
    )
    .join('\n');

  return `# ${state.project.name} — وثيقة التصميم الشامل القائمة على الفكرة والأهداف (\`ARCHITECTURE_DESIGN\`)

> **الحالة:** \`[Verified / Comprehensive System Design — Stages 1–3 Ratified]\`
> **المبدأ الناظم:** التصميم المعماري لـ \`${state.project.name}\` مُشتق بالكامل من **جوهر الفكرة (\`IDEA-01..04\`)، وميثاق النزاهة (\`ART-01..04\`)، والأهداف القابلة للقياس (\`GOAL-001..004\`)** — أما المستودع والواجهة و\`GitHub Actions\` فهي طبقة الحوكمة والتشغيل التي تحمي هذا التصميم وتمنع تزويره، وليست غاية التصميم بحد ذاتها.
> **القاعدة التسلسلية:** فكرة/ميثاق (\`IDEA/ART\`) ← هدف مُقاس (\`GOAL-*\`) ← طبقة نظام (\`SYS-L1..L7\`) ← نشاط مادي (\`ACT-*\`) ← أبعاد تحقق منفصلة (\`D1+D2\` مقابل \`D3\`).
> **ملاحظة حوكمة:** تحلّ هذه الوثيقة محل \`docs/DESIGN_DRAFT.md\` وتُقرّ ضمن \`ACT-03F\` دون تعديل \`AGENTS.md\`.

---

## 1. الأساس الفكري: ما هي المنظومة التي نصمّمها؟ (من \`IDEA-01..04\` و\`ART-01..04\`)

\`CDC-CHAOS\` منظومة **تركيب فوقي (\`Meta-Synthesis\`)** تعمل فوق أرشيفات محركات ومصادر متخصصة مثبتة؛ لا تعيد بناء نماذج العالم من الصفر ولا تصنع متوسطاً حسابياً للتوقعات، بل تنفذ ثلاث قدرات متسلسلة تحرسها أربع قواعد نزاهة:

### الأصول الفكرية (المرحلة 1)
${ideaSummary}

### ميثاق النزاهة والانضباط المعرفي (المرحلة 2)
${charterSummary}

### حدود الرفض الصريحة (ما يرفض \`CDC-CHAOS\` أن يكونه)
1. **لا للضجيج ("إسقاط الهمسات الضعيفة"):** الإشارة دون العتبة في نظام معافى تُرمى فوراً ولا تُجمع إحصائياً.
2. **لا للأسواق فورية الامتصاص:** يُستبعد أي نظام فوري الامتصاص للمعلومات (كالأسواق المالية عالية السيولة) آلياً من النطاق.
3. **لا للاستكمال التقديري (\`is_imputed: false\`):** تُرفض أي بيانات مستكملة أو احتياطيات مقدّرة تخمينياً كحقيقة أرضية.
4. **لا لدرجة الخطر الموحّدة الكاذبة:** لا يختزل النظام الواقع في رقم خطر أو تنبؤ نقطي \`100%\`، بل يُخرج خريطة ثلاثية (\`Convergence / Divergence / Blind Spots\`) أو يمتنع صراحةً (\`ABSTAIN\`).
5. **لا لتحوير الأهداف بعد رؤية النتائج:** العجز عن تجاوز خط أساس بسيط في اختبار زمني خارج العينة يفعّل الإغلاق النهائي (\`KILL_PERMANENTLY\`).

---

## 2. مصفوفة الأهداف المشتقة من الفكرة (\`GOAL-001..${String(goals.length).padStart(3, '0')}\`)

كل مكوّن معماري أو نشاط لا يخدم هدفاً صريحاً هنا يُعتبر فائضاً يُزال فوراً، وكل هدف بلا نشاط خادم وبوابة تحقق يُعد فجوة مرفوضة آلياً (\`0 ORPHAN_GOALS\`, \`0 UNSERVED_GOALS\`):

| المعرّف | الهدف وغايته | مرجع الفكرة/الميثاق | الأنشطة الخادمة (\`D1+D2\`) | حالة التحقق الميداني (\`D3\`) |
| --- | --- | --- | --- | --- |
${goalRows}

---

## 3. المعمارية الشاملة للمنظومة: الطبقات السبع (\`SYS-L1\` حتى \`SYS-L7\`)

> تترجم الطبقات الست الأولى (\`SYS-L1..L6\`) الفكرة العلمية والميثاق مباشرةً إلى تدفق معالجة حتمي وقابل للتكذيب، بينما توفّر الطبقة السابعة (\`SYS-L7\`) الحوكمة والتتبع والتنفيذ المؤتمت لحماية الطبقات الست الأولى.

${layersMd}

---

## 4. مخطط التدفق الشامل من الأرشيف الخام إلى قرار البقاء أو الإغلاق

\`\`\`text
[أرشيفات خارجية خام: CHIRPS, FEWS NET, FAO, NOAA, USGS, ...]
          │
          ▼  (SYS-L1 / ACT-03A — ART-01 + ART-02)
┌───────────────────────────────────────────────────────────────────┐
│ بوابة As-Of السباعية + منع التقدير (is_imputed === false)        │
│ تحقق: published_at <= decision_time + raw_sha256 + Frozen Vintage  │
└─────────┬─────────────────────────────────────────────────────────┘
          │ [FAIL => رفض السجل]   │ [PASS]
          ▼                       ▼
                          (SYS-L2 / ACT-03E — IDEA-01)
┌───────────────────────────────────────────────────────────────────┐
│ محرك الاستشعار وقياس الاحتياطي المادي (Measure Reserves BEFORE Coupling) │
│ erosion_ratio = 1 - (current_level / measured_capacity)          │
└─────────┬───────────────────────┬─────────────────────────────────┘
          │ [ABSTAIN_NO_EVIDENCE] │ [FRAGILE / STABLE]
          ▼                       ▼
                          (SYS-L3 / ACT-03B — IDEA-01, IDEA-04, ART-03)
┌───────────────────────────────────────────────────────────────────┐
│ محرك الاستدلال البنيوي وتجميع جذور الأدلة (Evidence Graph)        │
│ دمج المصادر المشتركة الجذور (Shared Data Trap Collapse)           │
│ + الحتمية ثلاثية المستويات + التمييز الثلاثي للغياب              │
└─────────┬─────────────────────────────────────────────────────────┘
          │
          ▼  (SYS-L4 / ACT-03C — IDEA-02 + IDEA-03)
┌───────────────────────────────────────────────────────────────────┐
│ بوابة الاستيعاب ومساري الاقتران                                   │
│ • إقصاء INSTANT_ABSORPTION فوراً                                  │
│ • إثبات Consequential Assimilation Lag بعد published_at          │
│ • المسار 1: FRAGILE + صدمة > noise_floor                         │
│ • المسار 2: STABLE + صدمتان مستقلتا الجذور بمجموع > current_level  │
└─────────┬─────────────────────────────────────────────────────────┘
          │
          ▼  (SYS-L5 / ACT-03B — IDEA-04)
┌───────────────────────────────────────────────────────────────────┐
│ المخرج المعرفي القانوني (Canonical Epistemic Map)                 │
│ 1. Convergence (>=2 عناقيد مستقلة)  2. Divergence  3. Blind Spots │
└─────────┬─────────────────────────────────────────────────────────┘
          │
          ▼  (SYS-L6 / ACT-03D & ACT-04 — ART-04 + Stage 4)
┌───────────────────────────────────────────────────────────────────┐
│ التكذيب التاريخي خارج العينة (Rolling-Origin + ADR-XXXX vs RUN)  │
│ مقارنة بـ Persistence / ML1 عبر mean_bss = mean(1 - BS_c / BS_b)  │
│ => mean_bss <= 0 أو تحولات غير كافية ══▶ [KILL_PERMANENTLY]       │
└───────────────────────────────────────────────────────────────────┘
          ▲
          │ تحرسها وتصدر إيصالاتها وتمنع تزويرها:
          │ (SYS-L7 / ACT-03F) — Workbench UI + validate-activities + GitHub Actions
\`\`\`

---

## 5. التصميم التطبيقي للنسخة الأولى \`V0\` ومسار التوسع (\`SOM-BAY\` أولاً)

بما أن المرحلة الرابعة مجمّدة (\`stage4_open: ${stage4Open ? 'true' : 'false'}\`) لحين قفل \`ACT-03A..F\` وإصدار \`ADR-0001\`, يثبت هذا القسم خطة إسقاط المعمارية أعلاه على أول جسر اختباري قابل للتكذيب (**\`SOM-BAY: CHIRPS 10-day → FEWS NET IPC Phase 2 → 3+\`**) دون أي تساهل معرفي:

| الخطوة | الطبقة | المرحلة التشغيلية على \`SOM-BAY\` | قاعدة الرفض أو الإغلاق الحتمي |
| --- | --- | --- | --- |
${v0Rows}

### شروط الحوكمة المسبقة لإطلاق \`V0\` (مشتقة من \`GOAL-003\` و\`GOAL-004\`)
1. **إقرار \`ACT-03F\` وقفل المرحلة 3 (\`ACT-03A..F = 6/6\`):** لا تبدأ أي حوسبة تاريخية قبل إغلاق المؤسس لجميع بوابات المرحلة الثالثة.
2. **التزام اللقطة المجمّدة (\`Frozen Vintage Snapshot\`):** توثيق \`data/archives/<vintage_id>/\` ببصمة \`raw_sha256\` وتثبيت \`Persistence/ML1\` وعتبة \`kill_gate_min_bss\` في \`ADR-0001\` قبل تشغيل أول طيّة Holdout لمنع \`Post-hoc Tuning\`.
3. **معمارية التنفيذ ثنائية الطبقة في \`GitHub Actions\`:** طبقة الحوسبة الثقيلة (\`Python/Node\`) داخل \`.github/workflows/stage4-heavy-experiments.yml\` تُخرج سجلات موثقة تمرّ إجبارياً عبر \`src/stage3/stage3_gate_engine.mjs\` + \`Ajv2020\` قبل احتساب أي رقم.
4. **فصل قياس البوابة عن الإنجاز الفعلي:** تظل \`D1_D2_readiness_percent\` معبّرة عن جاهزية البوابات، بينما تبقى \`D3_attainment_percent\` مقفولة (\`[Deferred — Stage 4]\`) حتى صدور إيصال \`RUN-GHA-*\` الناجح رقمياً.

### مسار التعميم والمرشحون المستقبليون المجمّدون (تحت نفس العقد المحايد للمجال)
${backlogCatalog}
`;
}
