import type {WorkspaceState} from '../types/workspace';
import {
  resolveActivityGoal,
  resolveExecutionStatus,
  resolveWorkspaceGoals,
} from './activitiesCsv';

export interface AgentExecutableSkill {
  id: string;
  nameAr: string;
  nameEn: string;
  purposeAr: string;
}

export interface StaffingRoleSpec {
  id: string;
  code: string;
  titleAr: string;
  titleEn: string;
  headcount: number;
  engagementStageAr: string;
  modulePath: string;
  ownedActivityCodes: string[];
  missionAr: string;
  requiredSkillsAr: string[];
  executableSkills: AgentExecutableSkill[];
  nonNegotiableRedLinesAr: string[];
  deliverablesAr: string[];
  acceptanceCriteriaAr: {
    hardBinary: string;
    relativeCalibrated: string;
  };
}

export interface ActivityFlowNodeMeta {
  code: string;
  lane: 'governance' | 'data_reserve' | 'reasoning_lag' | 'v0_execution';
  dependsOn: string[];
  feedsInto: string[];
  ownerRoleCode: string;
  relativeRuleAr: string;
}

export const STAFFING_ROLES: StaffingRoleSpec[] = [
  {
    id: 'role-data-provenance',
    code: 'ROLE-01',
    titleAr: 'مهندس بيانات وأرشيف زمني',
    titleEn: 'Data & Temporal Provenance Engineer',
    headcount: 1,
    engagementStageAr: 'المرحلة 4 فور قفل ACT-03A..F وتوقيع ADR-0001',
    modulePath: 'src/agents/role01_data_intake.mjs',
    ownedActivityCodes: ['ACT-04A', 'ACT-04B'],
    missionAr:
      'سحب أرشيفات المصادر الخام دون تعديل، فرض الطوابع الزمنية السبعة (As-Of)، تجميد اللقطات ببصمة SHA-256، وبناء حزمة التسليم المختومة لـ V0 (CHIRPS + FEWS NET).',
    requiredSkillsAr: [
      'إتقان Python وNode.js (ESM) ومعالجة السلاسل الزمنية والمكانية (GeoTIFF / NetCDF / JSON).',
      'خبرة عملية في تصميم مسارات Ingestion قابلة لإعادة الإنتاج (Idempotent Pipelines + SHA-256).',
      'فهم دقيق للفصل بين event_time وpublished_at وrevised_at وdecision_time لمنع تسرب المستقبل.',
    ],
    executableSkills: [
      {
        id: 'skillIngestRawArchive',
        nameAr: 'سحب الأرشيف الخام وختم SHA-256',
        nameEn: 'Raw Archive Ingestion & SHA-256 Sealer',
        purposeAr: 'توليد raw_sha256 وهوية vintage_id وingest_run_id دون أي تعديل على الخام.',
      },
      {
        id: 'skillEnforceAsOfSevenTimestamps',
        nameAr: 'حارس الطوابع السبعة ومنع تسرب المستقبل',
        nameEn: '7-Timestamp As-Of & Anti-Lookahead Enforcer',
        purposeAr: 'رفض وعزل كل سجل يخالف published_at <= decision_time أو revised_at <= decision_time.',
      },
      {
        id: 'skillQuarantineImputations',
        nameAr: 'عزل القيم المقدّرة ومنع الاستكمال الصامت',
        nameEn: 'Zero-Imputation Quarantine & Blind-Spot Logger',
        purposeAr: 'عزل أي سجل بـ is_imputed !== false أو قيمة ناقصة وتوثيقه في blind_spots.',
      },
      {
        id: 'skillVerifySpatialTemporalGrid',
        nameAr: 'فاحص الشبكات المكانية والوحدات (GeoTIFF/NetCDF)',
        nameEn: 'Spatial-Temporal Grid, CRS & Unit Verifier',
        purposeAr: 'فحص EPSG:4326 والحدود الجغرافية لـ SOM-BAY والوحدات والرتم الزمني دون استيفاء.',
      },
      {
        id: 'skillDetectRevisionDrift',
        nameAr: 'راصد انجراف التنقيحات بين اللقطات',
        nameEn: 'Vintage Revision Drift Auditor',
        purposeAr: 'رصد الفارق بين النسخة الأولية والنهائية (prelim vs final) لمنع التلويث الرجعي.',
      },
      {
        id: 'skillPackageHandoverBundle',
        nameAr: 'تغليف حزمة التسليم المختومة لـ ROLE-02',
        nameEn: 'Immutable Handover Bundle Sealer',
        purposeAr: 'توليد EvidenceDependencyGraph وختم bundle_sha256 غير القابل للتعديل.',
      },
    ],
    nonNegotiableRedLinesAr: [
      'ممنوع تماماً تعبئة القيم الناقصة بمتوسطات أو استكمال إحصائي (is_imputed يجب أن يظل false).',
      'ممنوع استخدام بيانات مُنقّحة بعد decision_time في إعادة التشغيل التاريخية.',
    ],
    deliverablesAr: [
      'لقطة مجمّدة data/archives/<vintage_id>/ مع بصمات SHA-256 ومخطط النسب.',
      'حزمة تسليم مختومة عبر handover_contract.mjs تمرر 100% من السجلات عبر validateAsOfRecord.',
      'ملف قياس الاحتياطيات الموثقة (ACT-03E) ومخطط نسب المصادر (EvidenceDependencyGraph).',
    ],
    acceptanceCriteriaAr: {
      hardBinary:
        '0 سجلات بـ is_imputed=true، و0 خروقات زمنية في validateAsOfRecord، واجتياز جميع السجلات لبوابات Ajv2020.',
      relativeCalibrated:
        'تغطية >= 80% من النوافذ الزمنية التاريخية الخام لـ SOM-BAY مع توثيق صريح للفجوات (Blind Spots) دون اختلاق.',
    },
  },
  {
    id: 'role-temporal-analyst',
    code: 'ROLE-02',
    titleAr: 'باحث تقييم سببي وإحصائي',
    titleEn: 'Temporal Validation & Domain Analyst',
    headcount: 1,
    engagementStageAr: 'بالتوازي مع ROLE-01 عند فتح المرحلة 4 عبر ADR-0001',
    modulePath: 'src/agents/role02_structural_analyst.mjs',
    ownedActivityCodes: ['ACT-04B', 'ACT-04C', 'ACT-04D'],
    missionAr:
      'ضبط عتبات الهشاشة وفجوة الاستيعاب المؤثرة، تقليص الحالات المستحيلة بـ Q_max، تمثيل الخريطة المعرفية الثلاثية (Convergence / Divergence / Blind Spots)، وتنفيذ التكذيب التاريخي خارج العينة أمام Persistence وML1.',
    requiredSkillsAr: [
      'خبرة متقدمة في Rolling-Origin / Walk-Forward Validation ومنع تسرب البيانات (Leakage-Free Splits).',
      'إتقان مقاييس الاحتمالات والمعايرة (Brier Score, Brier Skill Score) ونماذج خط الأساس البسيطة.',
      'القدرة على تحليل سلاسل الأمن الغذائي والمناخ (CHIRPS / FEWS NET IPC) أو الأنظمة ذات تأخر الاستيعاب.',
    ],
    executableSkills: [
      {
        id: 'skillAuditHandoverReadOnly',
        nameAr: 'التحقق الصارم من عقد التسليم ومنع التعديل',
        nameEn: 'Immutable Handover & Lineage Verifier',
        purposeAr: 'إعادة فحص bundle_sha256 وتجميد بيانات ROLE-01 للقراءة فقط قبل أي تحليل.',
      },
      {
        id: 'skillComputeStructuralErosion',
        nameAr: 'تقييم الهشاشة وتقليص الحالات المستحيلة (Q_max)',
        nameEn: 'Structural Reserve Erosion & Physical Bound Pruner',
        purposeAr: 'حساب تآكل الاحتياطي وحد Q_max وتقليص الحالات المستحيلة أو الامتناع عند نقص القياس.',
      },
      {
        id: 'skillEvaluateAssimilationAndCoupling',
        nameAr: 'محلل فجوة الاستيعاب المؤثرة ومساري الاقتران',
        nameEn: 'Consequential Assimilation Lag & Dual-Path Evaluator',
        purposeAr: 'إقصاء الأسواق الفورية والتحقق من التآكل بعد النشر عبر مساري الهشاشة والصدمة المركبة.',
      },
      {
        id: 'skillSynthesizeEpistemicMap',
        nameAr: 'كاشف الجذور المشتركة والمخرج المعرفي الثلاثي',
        nameEn: 'Shared-Root Collapse & Tri-Partite Map Synthesizer',
        purposeAr: 'دمج الجذور المشتركة (CHIRPS + FEWS NET) ومنع التقارب الزائف وإصدار ABSTAIN صريح.',
      },
      {
        id: 'skillRunRollingOriginFalsification',
        nameAr: 'اختبار التكذيب خارج العينة وبوابة Kill Gate',
        nameEn: 'Leakage-Free Rolling-Origin & Kill Gate Evaluator',
        purposeAr: 'حساب mean_bss أمام Persistence وML1 وتطبيق Kill Gate آلياً عند الفشل.',
      },
      {
        id: 'skillVerifyReproducibilityAndAudit',
        nameAr: 'مدقق حتمية إعادة التشغيل (Replay Hash)',
        nameEn: 'Deterministic Replay & Reproducibility Auditor',
        purposeAr: 'تشغيل مزدوج على الحزمة نفسها لإثبات تطابق result_sha256 بنسبة 100%.',
      },
    ],
    nonNegotiableRedLinesAr: [
      'ممنوع ضبط العتبات أو تغيير المعاملات بعد رؤية نتائج Holdout (No Post-hoc Tuning).',
      'ممنوع إخفاء التعارضات أو دمجها في درجة خطر موحدة أو الالتفاف على قرار Kill Gate.',
    ],
    deliverablesAr: [
      'توصيف عتبات الهشاشة ومقاييس Consequential Assimilation Lag للنسخة V0.',
      'مخرجات CanonicalOutput التاريخية موثقة التغطية والامتناع (ABSTAIN).',
      'تقرير Rolling-Origin Holdout (ADR vs RUN) محسوباً داخل stage4-heavy-experiments.yml.',
    ],
    acceptanceCriteriaAr: {
      hardBinary:
        'فصل adr_id !== run_id، تسلسل طيّات نظيف (train_end <= eval_start < eval_end)، وتطبيق Kill Gate آلياً عند mean_bss <= 0.',
      relativeCalibrated:
        'تحقيق >= 5 تحولات فعلية، وتفوّق نسبي على خط الأساس (0 < BSS <= 0.05 = إشارة أولية تتطلب مصدراً ثالثاً؛ BSS > 0.10 = نجاح عملي يبرر التوسع).',
    },
  },
  {
    id: 'role-gatekeeper-founder',
    code: 'ROLE-03',
    titleAr: 'حوكمة البوابات والمراجعة المعمارية (المؤسس + حارس CI)',
    titleEn: 'Founder Governance & Automated Gatekeeper',
    headcount: 1,
    engagementStageAr: 'مستمر عبر جميع المراحل (Stage 1 حتى Stage 4)',
    modulePath: 'scripts/validate-activities.mjs',
    ownedActivityCodes: ['ACT-01', 'ACT-02', 'ACT-03A', 'ACT-03B', 'ACT-03C', 'ACT-03D', 'ACT-03E', 'ACT-03F', 'ACT-04'],
    missionAr:
      'إقرار الوثائق والـ ADRs، ضبط الميزانية والتوظيف، رفض أي Pull Request يلتف على بوابات Node.js أو يدّعي إنجاز D3 قبل الاختبار في GitHub Actions.',
    requiredSkillsAr: [
      'فهم قواعد AGENTS.md والتمييز الصارم بين نجاح الـ Workflow (D1+D2) ونجاح الأرقام الميدانية (D3).',
      'إدارة قرارات الإغلاق (Kill Gate Authority) دون تحيّز للفرضيات المفضّلة.',
    ],
    executableSkills: [
      {
        id: 'validateActivitiesGate',
        nameAr: 'مدقق مصفوفة الأنشطة والأهداف (D1+D2+D3)',
        nameEn: '3D Activity & Goal Traceability Gate',
        purposeAr: 'كشف الأنشطة اليتيمة والأهداف غير المخدومة ومنع ادعاء D3 قبل Stage 4.',
      },
      {
        id: 'stage3GatesCi',
        nameAr: 'حارس بوابات المرحلة الثالثة واختبارات العقد',
        nameEn: 'Deterministic Stage 3 & Agent Contract Suite',
        purposeAr: 'تشغيل اختبارات Node TAP وAjv2020 في GitHub Actions عند كل Push.',
      },
    ],
    nonNegotiableRedLinesAr: [
      'ممنوع فتح stage4-heavy-experiments.yml قبل قفل ACT-03A..F (6/6) وإصدار ADR-0001.',
      'ممنوع إعادة تدوير فرضية أُغلقت بـ KILL_PERMANENTLY دون سبب مادي جديد موثق.',
    ],
    deliverablesAr: [
      'قفل أنشطة المرحلة 3 وتوقيع ADR-0001 المسبق التسجيل.',
      'مراجعة تقارير GitHub Actions واعتماد الانتقال أو الإغلاق النهائي.',
    ],
    acceptanceCriteriaAr: {
      hardBinary:
        '0 ORPHAN، 0 UNSERVED_GOALS، 7/7 اختبارات Stage 3، وتوثيق كل تشغيل تحت RUN-GHA-*.',
      relativeCalibrated:
        'اتخاذ قرار التوسع أو التوقف بناءً على القيمة الفعلية المضافة فوق خط الأساس وكلفة جمع الجذور المستقلة.',
    },
  },
];

export const ACTIVITY_FLOW_TOPOLOGY: ActivityFlowNodeMeta[] = [
  {
    code: 'ACT-01',
    lane: 'governance',
    dependsOn: [],
    feedsInto: ['ACT-02', 'ACT-03E', 'ACT-03B', 'ACT-03C'],
    ownerRoleCode: 'ROLE-03',
    relativeRuleAr: 'اكتمال الجوهر المفهومي دون تناقض (4/4 بنود)',
  },
  {
    code: 'ACT-02',
    lane: 'governance',
    dependsOn: ['ACT-01'],
    feedsInto: ['ACT-03A', 'ACT-03B', 'ACT-03D'],
    ownerRoleCode: 'ROLE-03',
    relativeRuleAr: 'تثبيت الميثاق ومنع الاختلاق (4/4 بنود + 7 جلسات)',
  },
  {
    code: 'ACT-03A',
    lane: 'data_reserve',
    dependsOn: ['ACT-02'],
    feedsInto: ['ACT-03E', 'ACT-03F'],
    ownerRoleCode: 'ROLE-03',
    relativeRuleAr: '100% رفض للمقدر والمتسرب زمنياً (6/6 fixtures)',
  },
  {
    code: 'ACT-03E',
    lane: 'data_reserve',
    dependsOn: ['ACT-01', 'ACT-03A'],
    feedsInto: ['ACT-03C', 'ACT-03F'],
    ownerRoleCode: 'ROLE-03',
    relativeRuleAr: 'قياس الاحتياطي قبل الاقتران ومنع التقدير',
  },
  {
    code: 'ACT-03B',
    lane: 'reasoning_lag',
    dependsOn: ['ACT-01', 'ACT-02'],
    feedsInto: ['ACT-03C', 'ACT-03F'],
    ownerRoleCode: 'ROLE-03',
    relativeRuleAr: 'دمج الجذور المشتركة وفصل حالات الغياب الثلاث',
  },
  {
    code: 'ACT-03C',
    lane: 'reasoning_lag',
    dependsOn: ['ACT-03E', 'ACT-03B'],
    feedsInto: ['ACT-03F'],
    ownerRoleCode: 'ROLE-03',
    relativeRuleAr: 'إقصاء الأسواق الفورية وإثبات فجوة الاستيعاب',
  },
  {
    code: 'ACT-03D',
    lane: 'reasoning_lag',
    dependsOn: ['ACT-02'],
    feedsInto: ['ACT-03F'],
    ownerRoleCode: 'ROLE-03',
    relativeRuleAr: 'فصل ADR عن Run + جاهزية اختبار Kill Gate',
  },
  {
    code: 'ACT-03F',
    lane: 'governance',
    dependsOn: ['ACT-03A', 'ACT-03E', 'ACT-03B', 'ACT-03C', 'ACT-03D'],
    feedsInto: ['ACT-04'],
    ownerRoleCode: 'ROLE-03',
    relativeRuleAr: 'اعتماد التصميم الشامل و0 أهداف غير مخدومة',
  },
  {
    code: 'ACT-04',
    lane: 'governance',
    dependsOn: ['ACT-03F'],
    feedsInto: ['ACT-04A'],
    ownerRoleCode: 'ROLE-03',
    relativeRuleAr: 'قفل المرحلة 3 (6/6) + توقيع ADR-0001 المسبق',
  },
  {
    code: 'ACT-04A',
    lane: 'v0_execution',
    dependsOn: ['ACT-04'],
    feedsInto: ['ACT-04B'],
    ownerRoleCode: 'ROLE-01',
    relativeRuleAr: 'تغطية >= 80% من نوافذ SOM-BAY دون أي Imputation',
  },
  {
    code: 'ACT-04B',
    lane: 'v0_execution',
    dependsOn: ['ACT-04A'],
    feedsInto: ['ACT-04C'],
    ownerRoleCode: 'ROLE-01 / ROLE-02',
    relativeRuleAr: 'كشف تقاطع CHIRPS∈FEWS_NET + توثيق نقاط العمى',
  },
  {
    code: 'ACT-04C',
    lane: 'v0_execution',
    dependsOn: ['ACT-04B'],
    feedsInto: ['ACT-04D'],
    ownerRoleCode: 'ROLE-02',
    relativeRuleAr: 'خفض الإنذارات الخاطئة وإصدار خريطة ثلاثية منضبطة',
  },
  {
    code: 'ACT-04D',
    lane: 'v0_execution',
    dependsOn: ['ACT-04C'],
    feedsInto: [],
    ownerRoleCode: 'ROLE-02 / ROLE-01',
    relativeRuleAr: 'تحولات >= 5 وmean_bss > 0 (وإلا KILL_PERMANENTLY)',
  },
];

export function buildExecutionAndStaffingPlanMd(state: WorkspaceState): string {
  const goals = resolveWorkspaceGoals(state);
  const roleRows = STAFFING_ROLES.map(
    (r) => `### ${r.code} — ${r.titleAr} (\`${r.titleEn}\`)
- **العدد المطلوب:** \`${r.headcount}\` | **مرحلة الانضمام:** ${r.engagementStageAr} | **الوحدة البرمجية:** \`${r.modulePath}\`
- **الأنشطة المسندة:** ${r.ownedActivityCodes.map((c) => `\`${c}\``).join(' · ')}
- **المهمة الأساسية:** ${r.missionAr}
- **المهارات المطلوبة:**
${r.requiredSkillsAr.map((s) => `  - ${s}`).join('\n')}
- **المهارات البرمجية التنفيذية المضافة (\`${r.executableSkills.length}\` مهارات):**
${r.executableSkills.map((sk) => `  - \`${sk.id}\` — **${sk.nameAr}**: ${sk.purposeAr}`).join('\n')}
- **الخطوط الحمراء الممنوعة:**
${r.nonNegotiableRedLinesAr.map((s) => `  - ${s}`).join('\n')}
- **المخرجات المطلوبة:**
${r.deliverablesAr.map((s) => `  - ${s}`).join('\n')}
- **معيار القبول القطعي (Hard Gate):** ${r.acceptanceCriteriaAr.hardBinary}
- **معيار القبول النسبي (Relative Attainment):** ${r.acceptanceCriteriaAr.relativeCalibrated}
`,
  ).join('\n---\n\n');

  const flowMapByCode = new Map(ACTIVITY_FLOW_TOPOLOGY.map((n) => [n.code, n]));
  const activityRows = state.activities
    .map((act) => {
      const goal = resolveActivityGoal(act, goals);
      const flow = flowMapByCode.get(act.code);
      const exec = resolveExecutionStatus(act);
      const execLabel = exec === 'completed' ? 'مكتمل' : exec === 'partial' ? 'جزئي' : 'غير متاح';
      const deps = flow?.dependsOn.length ? flow.dependsOn.join(', ') : 'بداية المسار';
      const owner = flow?.ownerRoleCode ?? act.executorAr ?? 'ROLE-03';
      return `| \`${act.code}\` | 0${act.stageOrder} | \`${goal?.code ?? '—'}\` | ${act.titleAr} | \`${deps}\` | \`${owner}\` | ${execLabel} | ${flow?.relativeRuleAr ?? act.acceptanceGateAr} |`;
    })
    .join('\n');

  return `# ${state.project.name} — خطة التنفيذ، تفاصيل الموظفين، وخريطة تدفق الأنشطة الكاملة

> **الحالة:** يحافظ هذا الدليل على جميع الأنشطة المعتمدة (\`ACT-01\` حتى \`ACT-03F\`) وبوابة المرحلة الرابعة (\`ACT-04\`) دون حذف أي نشاط، ويُضيف حزمة تنفيذ \`V0\` المؤجّلة (\`ACT-04A..ACT-04D\`) المربوطة مباشرةً بـ \`GOAL-004\`.
> **القاعدة الحاكمة:** لا يُعيَّن فريق التنفيذ الهندسي قبل قفل \`ACT-03A..F\` (6/6) وإصدار \`ADR-0001\`، والقبول التجريبي في المرحلة الرابعة **نسبي** أمام خط الأساس لا مطلق.

---

## 1. خريطة تدفق الأنشطة الكاملة (\`ACT-01\` حتى \`ACT-04D\`)

\`\`\`mermaid
flowchart TD
  A1["ACT-01 (Stage 1): الفكرة المتكاملة IDEA-01..04"] --> A2["ACT-02 (Stage 2): الميثاق AGENTS & CHARTER"]
  A2 --> A3A["ACT-03A (SYS-L1): بوابة As-Of ومنع التقدير"]
  A1 --> A3E["ACT-03E (SYS-L2): قياس الاحتياطي والهشاشة"]
  A3A --> A3E
  A1 --> A3B["ACT-03B (SYS-L3/L5): استقلال الأدلة والمخرج الثلاثي"]
  A2 --> A3B
  A2 --> A3D["ACT-03D (SYS-L6): فصل ADR/Run وبوابة Kill Gate"]
  A3E --> A3C["ACT-03C (SYS-L4): الاستيعاب ومساري الاقتران"]
  A3B --> A3C
  A3A --> A3F["ACT-03F: التصميم الشامل وكيان الأهداف GOAL-*"]
  A3E --> A3F
  A3B --> A3F
  A3C --> A3F
  A3D --> A3F
  A3F -->|"قفل المؤسس 6/6 + ADR-0001"| A4["ACT-04 (Gate): فتح المرحلة 4 وتوظيف V0"]
  A4 --> A4A["ACT-04A (ROLE-01): تجميد CHIRPS/FEWS NET وSYS-L1"]
  A4A --> A4B["ACT-04B (ROLE-01/02): الهشاشة وكشف Shared Data Trap"]
  A4B --> A4C["ACT-04C (ROLE-02): فجوة الاستيعاب والخريطة الثلاثية"]
  A4C --> A4D["ACT-04D (GitHub Actions): Rolling-Origin vs Persistence/ML1"]
  A4D -->|"mean_bss > 0 & transitions >= 5"| PASS["قبول نسبي موثّق -> ترشيح جسر ثانٍ"]
  A4D -->|"mean_bss <= 0 أو تحولات < 5"| KILL["KILL_PERMANENTLY -> إغلاق وأرشفة"]
\`\`\`

---

## 2. تفاصيل الموظفين والأدوار المطلوبة للتنفيذ (3 أدوار مركّزة — بدون تضخيم)

${roleRows}

---

## 3. المصفوفة المتسلسلة للأنشطة المعتمدة والمضافة (\`${state.activities.length}\` أنشطة — لا حذف)

| الرمز | المرحلة | الهدف | النشاط | يعتمد على | الدور المنفذ | الحالة الحالية | معيار القبول (الحتمي/النسبي) |
| --- | --- | --- | --- | --- | --- | --- | --- |
${activityRows}
`;
}
