/**
 * CDC-CHAOS ROLE-02 — Causal, Structural & Falsification Analyst Agent
 * Operates strictly read-only on verified HandoverBundles from ROLE-01.
 * Enforces physical boundary pruning (Q_max), Shared Data Trap collapse,
 * Consequential Assimilation Lag, Tri-Partite CanonicalOutput (Convergence/Divergence/Blind Spots + ABSTAIN),
 * Rolling-Origin calibration vs Persistence/ML1, Kill Gate, and bit-identical reproducibility.
 */

import {
  evaluateAdrSeparationAndKillGate,
  evaluateCouplingAndAssimilationLag,
  evaluateEvidenceIndependenceAndOutput,
  evaluateReserveAndReadiness,
} from '../stage3/stage3_gate_engine.mjs';
import {
  deepFreeze,
  sha256Hex,
  validateHandoverBundle,
} from './handover_contract.mjs';

export const ROLE02_VERSION = '1.0.0';

export const ROLE02_SKILLS = [
  {
    id: 'skillAuditHandoverReadOnly',
    nameAr: 'التحقق الصارم من عقد التسليم ومنع التعديل',
    nameEn: 'Immutable Handover & Lineage Verifier',
    purposeAr:
      'فحص bundle_sha256 وصحة السجلات وتجميد البيانات في الذاكرة كي يستحيل على ROLE-02 تعديل مخرجات ROLE-01.',
  },
  {
    id: 'skillComputeStructuralErosion',
    nameAr: 'تقييم الهشاشة وتقليص الحالات المستحيلة (Q_max)',
    nameEn: 'Structural Reserve Erosion & Physical Bound Pruner',
    purposeAr:
      'قياس تآكل الاحتياطي وتطبيق حد Q_max = S_0 + H + I_max - E - L فقط عند توفر قياسات خام دون أي تقدير للناقص.',
  },
  {
    id: 'skillEvaluateAssimilationAndCoupling',
    nameAr: 'محلل فجوة الاستيعاب المؤثرة ومساري الاقتران',
    nameEn: 'Consequential Assimilation Lag & Dual-Path Evaluator',
    purposeAr:
      'إقصاء الأنظمة فورية الامتصاص وفرض إثبات تآكل الاحتياطي بعد النشر قبل تفعيل الهشاشة أو الصدمة المركبة.',
  },
  {
    id: 'skillSynthesizeEpistemicMap',
    nameAr: 'كاشف الجذور المشتركة والمخرج المعرفي الثلاثي',
    nameEn: 'Shared-Root Collapse & Tri-Partite Map Synthesizer',
    purposeAr:
      'دمج المصادر المشتركة في الجذر (مثل CHIRPS وFEWS NET) وإنتاج Convergence / Divergence / Blind Spots مع ABSTAIN صريح.',
  },
  {
    id: 'skillRunRollingOriginFalsification',
    nameAr: 'اختبار التكذيب خارج العينة وبوابة Kill Gate',
    nameEn: 'Leakage-Free Rolling-Origin & Kill Gate Evaluator',
    purposeAr:
      'حساب Brier Skill Score أمام Persistence وML1 وتطبيق القبول النسبي أو الإغلاق النهائي KILL_PERMANENTLY.',
  },
  {
    id: 'skillVerifyReproducibilityAndAudit',
    nameAr: 'مدقق حتمية إعادة التشغيل (Replay Hash)',
    nameEn: 'Deterministic Replay & Reproducibility Auditor',
    purposeAr:
      'إعادة تشغيل التحليل مرتين على نفس الحزمة لإثبات تطابق البصمة الرقمية للنتائج 100% دون عشوائية.',
  },
];

/**
 * Skill 1: Audit handover & enforce deep read-only immutability
 */
export function skillAuditHandoverReadOnly(bundle) {
  const verdict = validateHandoverBundle(bundle);
  if (!verdict.passed) {
    return {
      passed: false,
      frozenBundle: null,
      errors: verdict.errors,
    };
  }
  return {
    passed: true,
    frozenBundle: deepFreeze(bundle),
    errors: [],
  };
}

/**
 * Skill 2: Reserve readiness (ACT-03E) & Q_max physical state pruning
 */
export function skillComputeStructuralErosion(
  reserveObs,
  fragilityThreshold = 0.5,
  physicalBoundSpec = null,
) {
  const readiness = evaluateReserveAndReadiness(reserveObs, fragilityThreshold);
  if (!readiness.passed) {
    return {
      status: 'UNKNOWN_ABSTAIN',
      readiness,
      q_max: null,
      pruned_states: [],
      errors: readiness.errors,
    };
  }

  let q_max = null;
  const pruned_states = [];
  let state_classification =
    readiness.readiness === 'FRAGILE' ? 'CONDITIONAL_FRAGILE' : 'CONDITIONAL_STABLE';

  if (physicalBoundSpec) {
    const terms = ['S_0', 'H', 'I_max', 'E', 'L'];
    const allMeasured = terms.every(
      (k) =>
        typeof physicalBoundSpec[k] === 'number' &&
        Number.isFinite(physicalBoundSpec[k]) &&
        physicalBoundSpec.is_imputed === false,
    );
    if (!allMeasured) {
      return {
        status: 'UNKNOWN_ABSTAIN',
        readiness,
        q_max: null,
        pruned_states: [],
        errors: ['MISSING_OR_IMPUTED_PHYSICAL_BOUND_TERM_ABSTAIN'],
      };
    }
    q_max = Number(
      (
        physicalBoundSpec.S_0 +
        physicalBoundSpec.H +
        physicalBoundSpec.I_max -
        physicalBoundSpec.E -
        physicalBoundSpec.L
      ).toFixed(6),
    );
    if (
      typeof physicalBoundSpec.demand_floor === 'number' &&
      physicalBoundSpec.demand_floor > q_max
    ) {
      pruned_states.push('ADEQUATE_SUPPLY_STABILITY_IMPOSSIBLE');
      state_classification = 'DEFICIT_CERTAIN_SUPPLY_PRUNED';
    }
  }

  return {
    status: state_classification,
    readiness,
    q_max,
    pruned_states,
    errors: [],
  };
}

/**
 * Skill 3: Consequential Assimilation Lag & Dual-Path Coupling (ACT-03C)
 */
export function skillEvaluateAssimilationAndCoupling(couplingInput) {
  return evaluateCouplingAndAssimilationLag(couplingInput);
}

/**
 * Skill 4: Shared-root collapse & Tri-Partite Knowledge Map (ACT-03B)
 */
export function skillSynthesizeEpistemicMap(
  claims,
  dependencyGraph,
  absenceClassification = null,
  bundleBlindSpots = [],
) {
  const res = evaluateEvidenceIndependenceAndOutput(
    claims,
    dependencyGraph,
    absenceClassification,
  );
  if (!res.passed) return res;

  const mergedBlindSpots = [...new Set([...(res.output?.blind_spots ?? []), ...(bundleBlindSpots ?? [])])];
  return {
    ...res,
    output: {
      ...res.output,
      blind_spots: mergedBlindSpots,
    },
  };
}

/**
 * Skill 5: Leakage-Free Rolling-Origin & Relative Baseline Falsification (ACT-03D)
 */
export function skillRunRollingOriginFalsification({
  adr_id,
  adr_status,
  run_id,
  baseline_model = 'Persistence + ML1',
  min_folds = 3,
  min_transitions = 5,
  kill_gate_min_bss = 0,
  folds_observations,
  replay_hash_seed,
}) {
  const computedFolds = (folds_observations ?? []).map((fold) => {
    const preds = fold.predictions ?? [];
    if (preds.length === 0) {
      return {
        fold_id: fold.fold_id,
        train_end: fold.train_end,
        eval_start: fold.eval_start,
        eval_end: fold.eval_end,
        bs_candidate: 1,
        bs_baseline: 1,
        transitions_in_fold: 0,
      };
    }
    let sumSqCand = 0;
    let sumSqBase = 0;
    let transitions = 0;
    for (const p of preds) {
      const y = p.actual === 1 ? 1 : 0;
      if (y === 1) transitions++;
      sumSqCand += (p.p_candidate - y) ** 2;
      sumSqBase += (p.p_baseline - y) ** 2;
    }
    return {
      fold_id: fold.fold_id,
      train_end: fold.train_end,
      eval_start: fold.eval_start,
      eval_end: fold.eval_end,
      bs_candidate: Number((sumSqCand / preds.length).toFixed(6)),
      bs_baseline: Number(Math.max(1e-6, sumSqBase / preds.length).toFixed(6)),
      transitions_in_fold: transitions,
    };
  });

  const actual_transitions = computedFolds.reduce(
    (acc, f) => acc + f.transitions_in_fold,
    0,
  );
  const replay_hash = sha256Hex({adr_id, run_id, replay_hash_seed, computedFolds});

  const gateRes = evaluateAdrSeparationAndKillGate({
    adr_id,
    adr_status,
    run_id,
    replay_hash,
    baseline_model,
    min_folds,
    min_transitions,
    actual_transitions,
    kill_gate_min_bss,
    rolling_origin_folds: computedFolds.map(({transitions_in_fold: _t, ...rest}) => rest),
  });

  let calibration_tier = 'REJECTED_KILL_GATE';
  if (gateRes.passed && gateRes.decision === 'PASS') {
    if (gateRes.mean_bss > 0.1) {
      calibration_tier = 'PRACTICAL_SIGNAL_EXPAND_BRIDGE';
    } else {
      calibration_tier = 'CAUTIOUS_SIGNAL_REQUIRES_THIRD_ROOT';
    }
  }

  return {
    ...gateRes,
    calibration_tier,
    actual_transitions,
    folds_detail: computedFolds,
    replay_hash,
  };
}

/**
 * Internal deterministic core analysis step
 */
function executeCoreAnalysis(frozenBundle, analysisSpec) {
  const structuralErosion = skillComputeStructuralErosion(
    frozenBundle.reserves?.[0],
    analysisSpec.fragility_threshold ?? 0.5,
    analysisSpec.physical_bound_spec ?? null,
  );

  const coupling = analysisSpec.coupling_input
    ? skillEvaluateAssimilationAndCoupling(analysisSpec.coupling_input)
    : null;

  const epistemicMap = skillSynthesizeEpistemicMap(
    analysisSpec.claims ?? [],
    frozenBundle.dependency_graph,
    analysisSpec.absence_classification ?? null,
    frozenBundle.blind_spots,
  );

  const falsification = analysisSpec.falsification_spec
    ? skillRunRollingOriginFalsification({
        ...analysisSpec.falsification_spec,
        adr_id: frozenBundle.adr_id,
        run_id: frozenBundle.run_id,
        replay_hash_seed: frozenBundle.bundle_sha256,
      })
    : null;

  const outputPayload = {
    agent: 'ROLE-02',
    version: ROLE02_VERSION,
    bundle_id: frozenBundle.bundle_id,
    bundle_sha256: frozenBundle.bundle_sha256,
    structuralErosion,
    coupling,
    epistemicMap,
    falsification,
  };

  return {
    ...outputPayload,
    result_sha256: sha256Hex(outputPayload),
  };
}

/**
 * Skill 6 + Full End-to-End ROLE-02 Pipeline with Double-Run Reproducibility Proof
 */
export function runRole02AnalysisPipeline(bundle, analysisSpec) {
  const audit = skillAuditHandoverReadOnly(bundle);
  if (!audit.passed || !audit.frozenBundle) {
    return {
      agent: 'ROLE-02',
      version: ROLE02_VERSION,
      passed: false,
      status: 'REJECTED_AT_HANDOVER',
      errors: audit.errors,
    };
  }

  const run1 = executeCoreAnalysis(audit.frozenBundle, analysisSpec);
  const run2 = executeCoreAnalysis(audit.frozenBundle, analysisSpec);
  const deterministic_reproducible = run1.result_sha256 === run2.result_sha256;

  return {
    agent: 'ROLE-02',
    version: ROLE02_VERSION,
    passed: deterministic_reproducible,
    status: deterministic_reproducible ? 'COMPLETED_VERIFIED' : 'NON_DETERMINISTIC_FAILURE',
    skills_executed: ROLE02_SKILLS.map((s) => s.id),
    handover_verified: true,
    deterministic_reproducible,
    result_sha256: run1.result_sha256,
    analysis: run1,
  };
}
