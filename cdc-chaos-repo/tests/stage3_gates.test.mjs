import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  validateAsOfRecord,
  evaluateReserveAndReadiness,
  evaluateEvidenceIndependenceAndOutput,
  evaluateCouplingAndAssimilationLag,
  evaluateAdrSeparationAndKillGate,
} from '../src/stage3/stage3_gate_engine.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const VALID_SHA = 'a'.repeat(64);

function makeAsOfRecord(overrides = {}) {
  return {
    record_id: 'REC-001',
    source_id: 'SRC-A',
    series_id: 'SER-1',
    geo_id: 'GEO-1',
    reference_period: '2026-10',
    value: 40,
    unit: 'units',
    is_imputed: false,
    time: {
      event_time: '2026-10-01T00:00:00Z',
      reference_period: '2026-10',
      published_at: '2026-10-05T00:00:00Z',
      first_seen_at: '2026-10-05T01:00:00Z',
      ingested_at: '2026-10-05T02:00:00Z',
      revised_at: null,
      decision_time: '2026-10-10T00:00:00Z',
    },
    vintage_id: 'V-20261005',
    source_uri: 'https://example.org/archive/v1',
    raw_sha256: VALID_SHA,
    ingest_run_id: 'ING-001',
    epistemic_status: 'verified',
    ...overrides,
  };
}

function makeReserve(level, publishedAt = '2026-10-05T00:00:00Z') {
  return {
    reserve_id: 'RES-01',
    system_id: 'SYS-01',
    measured_capacity: 100,
    current_level: level,
    unit: 'units',
    measurement_method: 'direct_gauge',
    is_imputed: false,
    as_of_record: makeAsOfRecord({
      value: level,
      time: {
        event_time: '2026-10-01T00:00:00Z',
        reference_period: '2026-10',
        published_at: publishedAt,
        first_seen_at: publishedAt,
        ingested_at: publishedAt,
        revised_at: null,
        decision_time: '2026-10-20T00:00:00Z',
      },
    }),
  };
}

test('Registry JSON schemas parse cleanly and enforce is_imputed=false', () => {
  const asOfSchema = JSON.parse(
    fs.readFileSync(
      path.resolve(__dirname, '../data/registry/as_of_record.schema.json'),
      'utf8',
    ),
  );
  assert.equal(asOfSchema.properties.is_imputed.const, false);
  assert.ok(asOfSchema.required.includes('is_imputed'));
  assert.ok(
    asOfSchema['x-temporal-invariants'].includes('published_at <= decision_time'),
  );

  const contractsSchema = JSON.parse(
    fs.readFileSync(
      path.resolve(__dirname, '../data/registry/stage3_contracts.schema.json'),
      'utf8',
    ),
  );
  assert.ok(contractsSchema.$defs.ReserveObservation);
  assert.ok(contractsSchema.$defs.EvidenceDependencyGraph);
  assert.ok(contractsSchema.$defs.CanonicalOutput);
  assert.ok(contractsSchema.$defs.CouplingEvaluationInput);
  assert.ok(contractsSchema.$defs.AdrAndRunRecord);
});

test('ACT-03A: accepts valid non-imputed 7-timestamp As-Of record', () => {
  const res = validateAsOfRecord(makeAsOfRecord());
  assert.equal(res.passed, true);
  assert.equal(res.status, 'PASS');
});

test('ACT-03A: rejects imputed records and published_at > decision_time lookahead', () => {
  const imputed = validateAsOfRecord(makeAsOfRecord({is_imputed: true}));
  assert.equal(imputed.passed, false);
  assert.ok(imputed.errors.includes('DISQUALIFIED_IMPUTED_OR_UNFLAGGED'));

  const lookahead = validateAsOfRecord(
    makeAsOfRecord({
      time: {
        event_time: '2026-10-01T00:00:00Z',
        reference_period: '2026-10',
        published_at: '2026-10-15T00:00:00Z',
        first_seen_at: '2026-10-15T01:00:00Z',
        ingested_at: '2026-10-15T02:00:00Z',
        revised_at: null,
        decision_time: '2026-10-10T00:00:00Z',
      },
    }),
  );
  assert.equal(lookahead.passed, false);
  assert.ok(lookahead.errors.includes('LOOKAHEAD_VIOLATION_PUBLISHED_AFTER_DECISION'));
});

test('ACT-03A (live default): rejects ingested_at > decision_time even when published_at <= decision_time', () => {
  const rec = makeAsOfRecord({
    time: {
      event_time: '2026-10-01T00:00:00Z',
      reference_period: '2026-10',
      published_at: '2026-10-05T00:00:00Z',
      first_seen_at: '2026-10-05T01:00:00Z',
      ingested_at: '2026-10-12T00:00:00Z',
      revised_at: null,
      decision_time: '2026-10-10T00:00:00Z',
    },
  });
  const liveDefaultRes = validateAsOfRecord(rec);
  assert.equal(liveDefaultRes.passed, false);
  assert.ok(liveDefaultRes.errors.includes('LOOKAHEAD_VIOLATION_INGESTED_AFTER_DECISION'));

  const explicitLiveRes = validateAsOfRecord(rec, {mode: 'live'});
  assert.equal(explicitLiveRes.passed, false);
  assert.ok(explicitLiveRes.errors.includes('LOOKAHEAD_VIOLATION_INGESTED_AFTER_DECISION'));
});

test('ACT-03A (historical_replay): accepts ingested_at > decision_time when published_at <= decision_time', () => {
  const replayRes = validateAsOfRecord(
    makeAsOfRecord({
      time: {
        event_time: '2026-10-01T00:00:00Z',
        reference_period: '2026-10',
        published_at: '2026-10-05T00:00:00Z',
        first_seen_at: '2026-10-05T01:00:00Z',
        ingested_at: '2026-12-15T00:00:00Z',
        revised_at: null,
        decision_time: '2026-10-10T00:00:00Z',
      },
    }),
    {mode: 'historical_replay'},
  );
  assert.equal(replayRes.passed, true);
  assert.equal(replayRes.status, 'PASS');
});

test('ACT-03E: classifies measured reserve readiness and rejects estimated/imputed reserves', () => {
  const fragile = evaluateReserveAndReadiness(makeReserve(30), 0.5);
  assert.equal(fragile.passed, true);
  assert.equal(fragile.readiness, 'FRAGILE');
  assert.equal(fragile.erosion_ratio, 0.7);

  const stable = evaluateReserveAndReadiness(makeReserve(80), 0.5);
  assert.equal(stable.passed, true);
  assert.equal(stable.readiness, 'STABLE');

  const estimated = evaluateReserveAndReadiness({
    ...makeReserve(30),
    measurement_method: 'estimated_proxy',
  });
  assert.equal(estimated.passed, false);
  assert.equal(estimated.readiness, 'ABSTAIN_NO_EVIDENCE');
});

test('ACT-03B: collapses shared-upstream sources (Shared Data Trap) and preserves No Evidence vs Absence', () => {
  const depGraph = {
    sources: [
      {source_id: 'SRC-1', upstream_root_ids: ['ROOT-X']},
      {source_id: 'SRC-2', upstream_root_ids: ['ROOT-X']},
      {source_id: 'SRC-3', upstream_root_ids: ['ROOT-Y']},
    ],
  };

  const sharedTrap = evaluateEvidenceIndependenceAndOutput(
    [
      {source_id: 'SRC-1', polarity: 'support'},
      {source_id: 'SRC-2', polarity: 'support'},
    ],
    depGraph,
  );
  assert.equal(sharedTrap.status, 'ABSTAIN');
  assert.equal(sharedTrap.output.independent_cluster_count, 1);
  assert.equal(sharedTrap.output.convergence.length, 0);
  assert.ok(
    sharedTrap.output.blind_spots.includes(
      'SHARED_DATA_TRAP_COLLAPSED_MULTIPLE_SOURCES_INTO_ONE_CLUSTER',
    ),
  );

  const trueConvergence = evaluateEvidenceIndependenceAndOutput(
    [
      {source_id: 'SRC-1', polarity: 'support'},
      {source_id: 'SRC-3', polarity: 'support'},
    ],
    depGraph,
  );
  assert.equal(trueConvergence.status, 'PASS');
  assert.equal(trueConvergence.output.independent_cluster_count, 2);
  assert.equal(trueConvergence.output.convergence.length, 2);

  const noEvidence = evaluateEvidenceIndependenceAndOutput([], depGraph, 'NO_EVIDENCE');
  assert.equal(noEvidence.status, 'ABSTAIN');
  assert.equal(noEvidence.output.epistemic_absence_class, 'NO_EVIDENCE');
});

test('ACT-03C: excludes instant-absorption systems, requires consequential lag, and allows valid Compound Shock', () => {
  const baseInput = {
    system_id: 'SYS-01',
    absorption_class: 'DELAYED_ABSORPTION',
    fragility_threshold: 0.5,
    reserve_observation: makeReserve(60, '2026-10-12T00:00:00Z'),
    reserve_at_published_at: makeReserve(80, '2026-10-05T00:00:00Z'),
    operational_degradation_post_published: false,
    shocks: [
      {
        shock_id: 'SHK-1',
        source_id: 'SRC-1',
        upstream_root_ids: ['ROOT-A'],
        load: 35,
        noise_floor: 10,
        published_at: '2026-10-10T00:00:00Z',
        decision_time: '2026-10-20T00:00:00Z',
      },
      {
        shock_id: 'SHK-2',
        source_id: 'SRC-2',
        upstream_root_ids: ['ROOT-B'],
        load: 35,
        noise_floor: 10,
        published_at: '2026-10-11T00:00:00Z',
        decision_time: '2026-10-20T00:00:00Z',
      },
    ],
  };

  const instantExcluded = evaluateCouplingAndAssimilationLag({
    ...baseInput,
    absorption_class: 'INSTANT_ABSORPTION',
  });
  assert.equal(instantExcluded.passed, false);
  assert.equal(instantExcluded.decision, 'EXCLUDED_INSTANT_ABSORPTION');

  const noLag = evaluateCouplingAndAssimilationLag({
    ...baseInput,
    reserve_observation: makeReserve(80, '2026-10-12T00:00:00Z'),
    reserve_at_published_at: makeReserve(80, '2026-10-05T00:00:00Z'),
    operational_degradation_post_published: false,
  });
  assert.equal(noLag.passed, false);
  assert.equal(noLag.decision, 'NO_CONSEQUENTIAL_ASSIMILATION_LAG');

  const compoundOk = evaluateCouplingAndAssimilationLag(baseInput);
  assert.equal(compoundOk.passed, true);
  assert.equal(compoundOk.activation_path, 'COMPOUND_SHOCK_OVERRIDE');
});

test('ACT-03D: enforces ADR/Run separation and triggers Kill Gate when failing to beat baseline', () => {
  const baseRun = {
    adr_id: 'ADR-0001',
    adr_status: 'proposed',
    run_id: 'RUN-20261020-01',
    replay_hash: VALID_SHA,
    baseline_model: 'persistence_v1',
    min_folds: 2,
    min_transitions: 5,
    actual_transitions: 7,
    kill_gate_min_bss: 0,
    rolling_origin_folds: [
      {
        fold_id: 'F1',
        train_end: '2026-06-01T00:00:00Z',
        eval_start: '2026-06-01T00:00:00Z',
        eval_end: '2026-07-01T00:00:00Z',
        bs_candidate: 0.25,
        bs_baseline: 0.20,
      },
      {
        fold_id: 'F2',
        train_end: '2026-07-01T00:00:00Z',
        eval_start: '2026-07-01T00:00:00Z',
        eval_end: '2026-08-01T00:00:00Z',
        bs_candidate: 0.22,
        bs_baseline: 0.20,
      },
    ],
  };

  const killed = evaluateAdrSeparationAndKillGate(baseRun);
  assert.equal(killed.passed, false);
  assert.equal(killed.decision, 'KILL_PERMANENTLY');

  const passed = evaluateAdrSeparationAndKillGate({
    ...baseRun,
    rolling_origin_folds: [
      {...baseRun.rolling_origin_folds[0], bs_candidate: 0.14},
      {...baseRun.rolling_origin_folds[1], bs_candidate: 0.15},
    ],
  });
  assert.equal(passed.passed, true);
  assert.equal(passed.decision, 'PASS');
  assert.ok(passed.mean_bss > 0);
});
