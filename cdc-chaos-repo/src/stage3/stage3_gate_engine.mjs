/**
 * CDC-CHAOS Stage 3 Deterministic Gate Engine
 * Implements executable Pass/Fail/Abstain rules for ACT-03A, ACT-03B, ACT-03C, ACT-03D, ACT-03E.
 * Domain-agnostic: zero Stage 4 engine logic or dataset assumptions.
 */

const SHA256_RE = /^[a-fA-F0-9]{64}$/;
const ALLOWED_RESERVE_METHODS = new Set([
  'direct_gauge',
  'audited_stock',
  'instrumented_inventory',
]);
const ALLOWED_EPISTEMIC = new Set(['verified', 'hypothesis', 'deferred', 'rejected']);
const ALLOWED_ABSENCE_CLASSES = new Set([
  'PRESENT',
  'NO_EVIDENCE',
  'EVIDENCE_OF_ABSENCE',
  'EVIDENCE_OF_SUPPRESSION',
]);

function parseIsoMs(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * ACT-03A: Validate 7-timestamp As-Of record, provenance, non-imputation, and no-lookahead order.
 * @param {object} record
 * @param {{ mode?: 'live' | 'historical_replay' }} [options]
 */
export function validateAsOfRecord(record, options = {}) {
  const mode = options?.mode ?? 'live';
  const errors = [];
  if (mode !== 'live' && mode !== 'historical_replay') {
    errors.push('INVALID_VALIDATION_MODE');
  }
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    return {passed: false, status: 'FAIL', errors: ['RECORD_NOT_OBJECT']};
  }

  const requiredStrings = [
    'record_id',
    'source_id',
    'series_id',
    'geo_id',
    'reference_period',
    'unit',
    'vintage_id',
    'source_uri',
    'ingest_run_id',
  ];
  for (const key of requiredStrings) {
    if (typeof record[key] !== 'string' || record[key].trim().length === 0) {
      errors.push(`MISSING_OR_EMPTY_${key.toUpperCase()}`);
    }
  }

  if (
    typeof record.value !== 'number' &&
    typeof record.value !== 'string'
  ) {
    errors.push('INVALID_VALUE_TYPE');
  }
  if (typeof record.value === 'number' && !Number.isFinite(record.value)) {
    errors.push('NON_FINITE_VALUE');
  }

  // ART-01 / ACT-03A: Strictly reject imputed series
  if (record.is_imputed !== false) {
    errors.push('DISQUALIFIED_IMPUTED_OR_UNFLAGGED');
  }

  if (typeof record.raw_sha256 !== 'string' || !SHA256_RE.test(record.raw_sha256)) {
    errors.push('INVALID_RAW_SHA256');
  }

  if (!ALLOWED_EPISTEMIC.has(record.epistemic_status)) {
    errors.push('INVALID_EPISTEMIC_STATUS');
  }

  const time = record.time;
  if (!time || typeof time !== 'object' || Array.isArray(time)) {
    errors.push('MISSING_TIME_OBJECT');
    return {passed: false, status: 'FAIL', errors};
  }

  if (
    typeof time.reference_period !== 'string' ||
    time.reference_period.trim().length === 0
  ) {
    errors.push('MISSING_TIME_REFERENCE_PERIOD');
  }

  const eventMs = parseIsoMs(time.event_time);
  const publishedMs = parseIsoMs(time.published_at);
  const firstSeenMs = parseIsoMs(time.first_seen_at);
  const ingestedMs = parseIsoMs(time.ingested_at);
  const decisionMs = parseIsoMs(time.decision_time);

  if (eventMs === null) errors.push('INVALID_EVENT_TIME');
  if (publishedMs === null) errors.push('INVALID_PUBLISHED_AT');
  if (firstSeenMs === null) errors.push('INVALID_FIRST_SEEN_AT');
  if (ingestedMs === null) errors.push('INVALID_INGESTED_AT');
  if (decisionMs === null) errors.push('INVALID_DECISION_TIME');

  let revisedMs = null;
  if (time.revised_at !== null) {
    revisedMs = parseIsoMs(time.revised_at);
    if (revisedMs === null) {
      errors.push('INVALID_REVISED_AT');
    }
  }

  if (
    eventMs !== null &&
    publishedMs !== null &&
    firstSeenMs !== null &&
    ingestedMs !== null &&
    decisionMs !== null
  ) {
    if (eventMs > publishedMs) errors.push('TEMPORAL_VIOLATION_EVENT_AFTER_PUBLISHED');
    if (publishedMs > firstSeenMs) errors.push('TEMPORAL_VIOLATION_PUBLISHED_AFTER_FIRST_SEEN');
    if (firstSeenMs > ingestedMs) errors.push('TEMPORAL_VIOLATION_FIRST_SEEN_AFTER_INGESTED');
    if (publishedMs > decisionMs) errors.push('LOOKAHEAD_VIOLATION_PUBLISHED_AFTER_DECISION');
    if (mode === 'live' && ingestedMs > decisionMs) {
      errors.push('LOOKAHEAD_VIOLATION_INGESTED_AFTER_DECISION');
    }
    if (revisedMs !== null) {
      if (revisedMs < publishedMs) errors.push('TEMPORAL_VIOLATION_REVISED_BEFORE_PUBLISHED');
      if (revisedMs > decisionMs) errors.push('LOOKAHEAD_VIOLATION_REVISED_AFTER_DECISION');
    }
  }

  return {
    passed: errors.length === 0,
    status: errors.length === 0 ? 'PASS' : 'FAIL',
    errors,
  };
}

/**
 * ACT-03E / IDEA-01: Measure buffer erosion and Regime Readiness strictly from non-imputed observations.
 */
export function evaluateReserveAndReadiness(reserveObs, fragilityThreshold = 0.5) {
  if (!reserveObs) {
    return {
      passed: false,
      readiness: 'ABSTAIN_NO_EVIDENCE',
      erosion_ratio: null,
      errors: ['MISSING_RESERVE_OBSERVATION'],
    };
  }

  if (
    typeof fragilityThreshold !== 'number' ||
    !Number.isFinite(fragilityThreshold) ||
    fragilityThreshold <= 0 ||
    fragilityThreshold > 1
  ) {
    return {
      passed: false,
      readiness: 'ABSTAIN_NO_EVIDENCE',
      erosion_ratio: null,
      errors: ['INVALID_FRAGILITY_THRESHOLD'],
    };
  }

  const errors = [];
  if (reserveObs.is_imputed !== false) {
    errors.push('RESERVE_IS_IMPUTED_DISQUALIFIED');
  }
  if (!ALLOWED_RESERVE_METHODS.has(reserveObs.measurement_method)) {
    errors.push('UNVERIFIED_OR_ESTIMATED_MEASUREMENT_METHOD');
  }
  if (
    typeof reserveObs.measured_capacity !== 'number' ||
    !Number.isFinite(reserveObs.measured_capacity) ||
    reserveObs.measured_capacity <= 0
  ) {
    errors.push('INVALID_MEASURED_CAPACITY');
  }
  if (
    typeof reserveObs.current_level !== 'number' ||
    !Number.isFinite(reserveObs.current_level) ||
    reserveObs.current_level < 0
  ) {
    errors.push('INVALID_CURRENT_LEVEL');
  }
  if (
    typeof reserveObs.measured_capacity === 'number' &&
    typeof reserveObs.current_level === 'number' &&
    reserveObs.current_level > reserveObs.measured_capacity
  ) {
    errors.push('CURRENT_LEVEL_EXCEEDS_CAPACITY');
  }

  const asOfCheck = validateAsOfRecord(reserveObs.as_of_record);
  if (!asOfCheck.passed) {
    errors.push(...asOfCheck.errors.map((e) => `RESERVE_ASOF_${e}`));
  }

  if (errors.length > 0) {
    return {
      passed: false,
      readiness: 'ABSTAIN_NO_EVIDENCE',
      erosion_ratio: null,
      errors,
    };
  }

  const erosionRatio = Number(
    (1 - reserveObs.current_level / reserveObs.measured_capacity).toFixed(6),
  );
  const readiness = erosionRatio >= fragilityThreshold ? 'FRAGILE' : 'STABLE';

  return {
    passed: true,
    readiness,
    erosion_ratio: erosionRatio,
    current_level: reserveObs.current_level,
    measured_capacity: reserveObs.measured_capacity,
    errors: [],
  };
}

/**
 * ACT-03B / IDEA-04 + ART-03: Collapse shared-upstream sources and enforce CanonicalOutput.
 */
export function evaluateEvidenceIndependenceAndOutput(
  claims,
  depGraph,
  absenceClassification = null,
) {
  const sourceRootsMap = new Map();
  for (const s of depGraph?.sources ?? []) {
    if (typeof s.source_id === 'string' && Array.isArray(s.upstream_root_ids)) {
      sourceRootsMap.set(s.source_id, new Set(s.upstream_root_ids));
    }
  }

  if (!Array.isArray(claims) || claims.length === 0) {
    const resolvedAbsence = ALLOWED_ABSENCE_CLASSES.has(absenceClassification)
      ? absenceClassification
      : 'NO_EVIDENCE';
    if (resolvedAbsence === 'PRESENT') {
      return {
        passed: false,
        status: 'FAIL',
        errors: ['CANNOT_CLAIM_PRESENT_WITHOUT_CLAIMS'],
      };
    }
    return {
      passed: true,
      status: 'ABSTAIN',
      output: {
        independent_cluster_count: 0,
        convergence: [],
        divergence: [],
        blind_spots: ['NO_QUALIFYING_CLAIMS_AT_DECISION_TIME'],
        epistemic_absence_class: resolvedAbsence,
        abstain_reason:
          resolvedAbsence === 'NO_EVIDENCE'
            ? 'Abstaining: insufficient evidence; not treated as Evidence of Absence.'
            : `Abstaining with documented ${resolvedAbsence}.`,
      },
      errors: [],
    };
  }

  // Group claims into connected components whenever they share any upstream_root_id
  const annotated = [];
  for (const claim of claims) {
    const roots = sourceRootsMap.get(claim.source_id);
    if (!roots || roots.size === 0) {
      return {
        passed: false,
        status: 'FAIL',
        errors: [`UNREGISTERED_SOURCE_LINEAGE_${claim.source_id}`],
      };
    }
    annotated.push({claim, roots});
  }

  const clusters = [];
  const visited = new Array(annotated.length).fill(false);

  for (let i = 0; i < annotated.length; i++) {
    if (visited[i]) continue;
    const queue = [i];
    visited[i] = true;
    const clusterItems = [];

    while (queue.length > 0) {
      const idx = queue.shift();
      clusterItems.push(annotated[idx]);
      for (let j = 0; j < annotated.length; j++) {
        if (visited[j]) continue;
        const sharesRoot = [...annotated[idx].roots].some((r) =>
          annotated[j].roots.has(r),
        );
        if (sharesRoot) {
          visited[j] = true;
          queue.push(j);
        }
      }
    }
    clusters.push(clusterItems);
  }

  const supportingClusters = clusters.filter((c) =>
    c.some((item) => item.claim.polarity === 'support'),
  );
  const opposingClusters = clusters.filter((c) =>
    c.some((item) => item.claim.polarity === 'oppose'),
  );

  const convergence =
    supportingClusters.length >= 2
      ? supportingClusters.map(
          (c) =>
            `cluster[${[...new Set(c.flatMap((x) => [...x.roots]))].join(',')}]: ${c.map((x) => x.claim.source_id).join('+')}`,
        )
      : [];

  const divergence =
    supportingClusters.length >= 1 && opposingClusters.length >= 1
      ? [
          `Conflict between ${supportingClusters.length} supporting cluster(s) and ${opposingClusters.length} opposing cluster(s).`,
        ]
      : [];

  const blindSpots = [];
  if (clusters.length < 2) {
    blindSpots.push('SINGLE_INDEPENDENT_CLUSTER_ONLY_NO_INDEPENDENT_CONVERGENCE');
  }
  if (supportingClusters.length === 1 && claims.filter((c) => c.polarity === 'support').length > 1) {
    blindSpots.push('SHARED_DATA_TRAP_COLLAPSED_MULTIPLE_SOURCES_INTO_ONE_CLUSTER');
  }

  const abstainReason =
    convergence.length === 0 && divergence.length === 0
      ? 'Insufficient independent clusters for convergence; emitting Blind Spots only.'
      : null;

  return {
    passed: true,
    status: abstainReason ? 'ABSTAIN' : 'PASS',
    output: {
      independent_cluster_count: clusters.length,
      convergence,
      divergence,
      blind_spots: blindSpots,
      epistemic_absence_class: 'PRESENT',
      abstain_reason: abstainReason,
    },
    errors: [],
  };
}

/**
 * ACT-03C / IDEA-02 + IDEA-03: Enforce absorption exclusion, Consequential Assimilation Lag,
 * Regime-Conditioned Coupling, and Compound Shock Override (consuming ACT-03E reserve output).
 */
export function evaluateCouplingAndAssimilationLag(input) {
  if (!input || typeof input !== 'object') {
    return {passed: false, decision: 'FAIL', errors: ['INVALID_INPUT']};
  }

  // Rule 1: Immediate exclusion of instant-absorption systems (e.g. liquid financial markets)
  if (input.absorption_class === 'INSTANT_ABSORPTION') {
    return {
      passed: false,
      decision: 'EXCLUDED_INSTANT_ABSORPTION',
      activation_path: 'NONE',
      errors: ['INSTANT_ABSORPTION_SYSTEM_OUT_OF_SCOPE'],
    };
  }

  // Rule 2: Consume ACT-03E reserve measurements (both current & at published_at)
  const reserveNow = evaluateReserveAndReadiness(
    input.reserve_observation,
    input.fragility_threshold,
  );
  if (!reserveNow.passed) {
    return {
      passed: false,
      decision: 'ABSTAIN_UNMEASURED_RESERVE',
      activation_path: 'NONE',
      errors: reserveNow.errors,
    };
  }

  const reservePublished = evaluateReserveAndReadiness(
    input.reserve_at_published_at,
    input.fragility_threshold,
  );
  if (!reservePublished.passed) {
    return {
      passed: false,
      decision: 'ABSTAIN_UNMEASURED_BASELINE_RESERVE',
      activation_path: 'NONE',
      errors: reservePublished.errors,
    };
  }

  // Rule 3: Consequential Assimilation Lag (cannot treat reporting delay alone as lag evidence)
  const reserveDepletedPostPublished =
    reserveNow.current_level < reservePublished.current_level;
  const hasConsequentialLag =
    reserveDepletedPostPublished || input.operational_degradation_post_published === true;

  if (!hasConsequentialLag) {
    return {
      passed: false,
      decision: 'NO_CONSEQUENTIAL_ASSIMILATION_LAG',
      activation_path: 'NONE',
      errors: ['NO_OBSERVED_RESERVE_EROSION_OR_OPERATIONAL_DEGRADATION_AFTER_PUBLISHED_AT'],
    };
  }

  // Filter shocks that pass noise floor and As-Of decision_time boundary
  const validShocks = [];
  for (const shock of input.shocks ?? []) {
    const pubMs = parseIsoMs(shock.published_at);
    const decMs = parseIsoMs(shock.decision_time);
    if (pubMs === null || decMs === null || pubMs > decMs) {
      return {
        passed: false,
        decision: 'FAIL',
        activation_path: 'NONE',
        errors: [`SHOCK_LOOKAHEAD_OR_INVALID_TIME_${shock.shock_id}`],
      };
    }
    if (typeof shock.load === 'number' && shock.load > (shock.noise_floor ?? 0)) {
      validShocks.push(shock);
    }
  }

  // Path 1: Regime-Conditioned Coupling (already FRAGILE + at least 1 valid shock)
  if (reserveNow.readiness === 'FRAGILE' && validShocks.length >= 1) {
    return {
      passed: true,
      decision: 'ACTIVATED',
      activation_path: 'REGIME_CONDITIONED_COUPLING',
      erosion_ratio: reserveNow.erosion_ratio,
      errors: [],
    };
  }

  // Path 2: Compound Shock Override (requires >= 2 informationally disjoint shocks whose combined load > current_level)
  if (validShocks.length >= 2) {
    for (let i = 0; i < validShocks.length; i++) {
      for (let j = i + 1; j < validShocks.length; j++) {
        const rootsA = new Set(validShocks[i].upstream_root_ids ?? []);
        const rootsB = new Set(validShocks[j].upstream_root_ids ?? []);
        const independent =
          rootsA.size > 0 &&
          rootsB.size > 0 &&
          ![...rootsA].some((r) => rootsB.has(r));
        const combinedLoad = validShocks[i].load + validShocks[j].load;
        if (independent && combinedLoad > reserveNow.current_level) {
          return {
            passed: true,
            decision: 'ACTIVATED',
            activation_path: 'COMPOUND_SHOCK_OVERRIDE',
            combined_load: combinedLoad,
            measured_current_level: reserveNow.current_level,
            errors: [],
          };
        }
      }
    }
  }

  return {
    passed: false,
    decision: 'NOISE_OR_SUBTHRESHOLD_PRUNED',
    activation_path: 'NONE',
    errors: ['SIGNAL_BELOW_COUPLING_THRESHOLDS'],
  };
}

/**
 * ACT-03D / ART-04: Enforce ADR vs Run separation, Rolling-Origin Holdout integrity, and Kill Gate.
 */
export function evaluateAdrSeparationAndKillGate(record) {
  const errors = [];
  if (!record || typeof record !== 'object') {
    return {passed: false, decision: 'FAIL', errors: ['INVALID_RECORD']};
  }
  if (!/^ADR-[0-9]{4}$/.test(record.adr_id ?? '')) {
    errors.push('INVALID_ADR_ID');
  }
  if (!/^RUN-[A-Za-z0-9_-]+$/.test(record.run_id ?? '')) {
    errors.push('INVALID_RUN_ID');
  }
  if (record.adr_id === record.run_id) {
    errors.push('ADR_AND_RUN_NOT_SEPARATED');
  }
  if (!SHA256_RE.test(record.replay_hash ?? '')) {
    errors.push('INVALID_REPLAY_HASH');
  }
  if (typeof record.baseline_model !== 'string' || !record.baseline_model.trim()) {
    errors.push('MISSING_BASELINE_MODEL');
  }

  const folds = Array.isArray(record.rolling_origin_folds)
    ? record.rolling_origin_folds
    : [];
  if (folds.length < (record.min_folds ?? 1)) {
    errors.push('INSUFFICIENT_ROLLING_ORIGIN_FOLDS');
  }

  let bssSum = 0;
  let prevTrainEnd = -Infinity;
  for (const fold of folds) {
    const trainEnd = parseIsoMs(fold.train_end);
    const evalStart = parseIsoMs(fold.eval_start);
    const evalEnd = parseIsoMs(fold.eval_end);
    if (trainEnd === null || evalStart === null || evalEnd === null) {
      errors.push(`INVALID_FOLD_TIMESTAMPS_${fold.fold_id}`);
      continue;
    }
    if (!(trainEnd <= evalStart && evalStart < evalEnd)) {
      errors.push(`FOLD_LEAKAGE_ORDER_${fold.fold_id}`);
    }
    if (trainEnd < prevTrainEnd) {
      errors.push(`NON_MONOTONIC_ROLLING_ORIGIN_${fold.fold_id}`);
    }
    prevTrainEnd = trainEnd;
    bssSum += 1 - fold.bs_candidate / fold.bs_baseline;
  }

  if (errors.length > 0) {
    return {passed: false, decision: 'FAIL', errors};
  }

  const meanBss = Number((bssSum / folds.length).toFixed(6));
  const minBss = record.kill_gate_min_bss ?? 0;

  if (record.actual_transitions < record.min_transitions) {
    return {
      passed: false,
      decision: 'KILL_PERMANENTLY',
      mean_bss: meanBss,
      errors: ['INSUFFICIENT_ACTUAL_TRANSITIONS_FOR_KILL_GATE'],
    };
  }

  if (meanBss <= minBss) {
    return {
      passed: false,
      decision: 'KILL_PERMANENTLY',
      mean_bss: meanBss,
      errors: ['FAILED_TO_BEAT_BASELINE_KILL_GATE_TRIGGERED'],
    };
  }

  return {
    passed: true,
    decision: 'PASS',
    mean_bss: meanBss,
    errors: [],
  };
}
