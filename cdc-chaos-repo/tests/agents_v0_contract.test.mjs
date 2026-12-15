/**
 * Contract & Skill Verification Suite for ROLE-01 & ROLE-02
 * NOTE: Uses synthetic boundary test cases formatted for CHIRPS / FEWS NET / SOM-BAY
 * to verify agent code mechanics and contract invariants — NOT an empirical D3 proof.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {runRole01IntakePipeline} from '../src/agents/role01_data_intake.mjs';
import {validateHandoverBundle} from '../src/agents/handover_contract.mjs';
import {runRole02AnalysisPipeline} from '../src/agents/role02_structural_analyst.mjs';

function buildFixtureRecords() {
  const decisionTime = '2026-10-15T00:00:00Z';
  return {
    decisionTime,
    datasets: [
      {
        dataset_id: 'DS-CHIRPS-2026-09',
        source_id: 'CHIRPS',
        series_id: 'PRECIP-DEKAD',
        vintage_id: 'CHIRPS-2.0-FINAL-2026-09',
        source_uri: 'https://data.chc.ucsb.edu/products/CHIRPS-2.0/',
        decision_time: decisionTime,
        temporal_coverage: '2026-09',
        spatial_bounds: {lat_min: 0.5, lat_max: 4.5, lon_min: 41.5, lon_max: 45.5},
        upstream_root_ids: ['CHIRPS-RAW-SAT-GAUGE'],
        raw_payload: {dekad1_mm: 4.2, dekad2_mm: 3.1, dekad3_mm: 5.0},
      },
      {
        dataset_id: 'DS-FEWS-2026-10',
        source_id: 'FEWS-NET',
        series_id: 'IPC-PHASE',
        vintage_id: 'FEWS-SOM-2026-10',
        source_uri: 'https://fews.net/east-africa/somalia',
        decision_time: decisionTime,
        temporal_coverage: '2026-09',
        spatial_bounds: {lat_min: 0.5, lat_max: 4.5, lon_min: 41.5, lon_max: 45.5},
        upstream_root_ids: ['CHIRPS-RAW-SAT-GAUGE', 'FSNAU-FIELD-SURVEY'],
        raw_payload: {geo: 'SOM-BAY', current_phase: 2, ml1_phase: 3},
      },
    ],
    spatial_grids: [
      {
        dataset_id: 'DS-CHIRPS-2026-09',
        format: 'GeoTIFF',
        crs: 'EPSG:4326',
        unit: 'mm_per_dekad',
        cadence: 'dekad',
        bbox: {lat_min: -5, lat_max: 12, lon_min: 38, lon_max: 52},
        missing_cell_ratio: 0.05,
      },
      {
        dataset_id: 'DS-FEWS-2026-10',
        format: 'IPC_Polygon',
        crs: 'EPSG:4326',
        unit: 'ipc_phase',
        cadence: 'quarterly',
        bbox: {lat_min: 0, lat_max: 6, lon_min: 40, lon_max: 47},
        missing_cell_ratio: 0,
      },
    ],
    raw_records: [
      {
        record_id: 'rec-chirps-ok',
        source_id: 'CHIRPS',
        series_id: 'PRECIP-DEKAD',
        geo_id: 'SOM-BAY',
        reference_period: '2026-09',
        value: 12.3,
        unit: 'mm_per_dekad',
        is_imputed: false,
        vintage_id: 'CHIRPS-2.0-FINAL-2026-09',
        source_uri: 'https://data.chc.ucsb.edu/products/CHIRPS-2.0/',
        ingest_run_id: 'RUN-V0-CONTRACT-001',
        epistemic_status: 'verified',
        time: {
          event_time: '2026-09-01T00:00:00Z',
          reference_period: '2026-09',
          published_at: '2026-10-03T00:00:00Z',
          first_seen_at: '2026-10-03T01:00:00Z',
          ingested_at: '2026-10-03T02:00:00Z',
          revised_at: null,
          decision_time: decisionTime,
        },
      },
      {
        record_id: 'rec-fews-ok',
        source_id: 'FEWS-NET',
        series_id: 'IPC-PHASE',
        geo_id: 'SOM-BAY',
        reference_period: '2026-09',
        value: 2,
        unit: 'ipc_phase',
        is_imputed: false,
        vintage_id: 'FEWS-SOM-2026-10',
        source_uri: 'https://fews.net/east-africa/somalia',
        ingest_run_id: 'RUN-V0-CONTRACT-001',
        epistemic_status: 'verified',
        time: {
          event_time: '2026-09-01T00:00:00Z',
          reference_period: '2026-09',
          published_at: '2026-10-08T00:00:00Z',
          first_seen_at: '2026-10-08T01:00:00Z',
          ingested_at: '2026-10-08T02:00:00Z',
          revised_at: null,
          decision_time: decisionTime,
        },
      },
      {
        record_id: 'rec-imputed-trap',
        source_id: 'CHIRPS',
        series_id: 'PRECIP-DEKAD',
        geo_id: 'SOM-BAY',
        reference_period: '2026-08',
        value: 19.5,
        unit: 'mm_per_dekad',
        is_imputed: true,
        vintage_id: 'CHIRPS-2.0-FINAL-2026-09',
        source_uri: 'https://data.chc.ucsb.edu/products/CHIRPS-2.0/',
        ingest_run_id: 'RUN-V0-CONTRACT-001',
        epistemic_status: 'hypothesis',
        time: {
          event_time: '2026-08-01T00:00:00Z',
          reference_period: '2026-08',
          published_at: '2026-09-03T00:00:00Z',
          first_seen_at: '2026-09-03T01:00:00Z',
          ingested_at: '2026-09-03T02:00:00Z',
          revised_at: null,
          decision_time: decisionTime,
        },
      },
      {
        record_id: 'rec-lookahead-trap',
        source_id: 'FEWS-NET',
        series_id: 'IPC-PHASE',
        geo_id: 'SOM-BAY',
        reference_period: '2026-10',
        value: 3,
        unit: 'ipc_phase',
        is_imputed: false,
        vintage_id: 'FEWS-SOM-2026-10',
        source_uri: 'https://fews.net/east-africa/somalia',
        ingest_run_id: 'RUN-V0-CONTRACT-001',
        epistemic_status: 'verified',
        time: {
          event_time: '2026-10-01T00:00:00Z',
          reference_period: '2026-10',
          published_at: '2026-11-05T00:00:00Z',
          first_seen_at: '2026-11-05T01:00:00Z',
          ingested_at: '2026-11-05T02:00:00Z',
          revised_at: null,
          decision_time: decisionTime,
        },
      },
    ],
    raw_reserves: [
      {
        reserve_id: 'res-som-bay-now',
        system_id: 'SOM-BAY',
        measured_capacity: 1000,
        current_level: 320,
        unit: 'MT',
        measurement_method: 'audited_stock',
        is_imputed: false,
        as_of_record: {
          record_id: 'r-res-now',
          source_id: 'FEWS-NET',
          series_id: 'HOUSEHOLD-GRAIN-BUFFER',
          geo_id: 'SOM-BAY',
          reference_period: '2026-09',
          value: 320,
          unit: 'MT',
          is_imputed: false,
          vintage_id: 'FEWS-SOM-2026-10',
          source_uri: 'https://fews.net/east-africa/somalia',
          raw_sha256: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          ingest_run_id: 'RUN-V0-CONTRACT-001',
          epistemic_status: 'verified',
          time: {
            event_time: '2026-09-15T00:00:00Z',
            reference_period: '2026-09',
            published_at: '2026-10-08T00:00:00Z',
            first_seen_at: '2026-10-08T01:00:00Z',
            ingested_at: '2026-10-08T02:00:00Z',
            revised_at: null,
            decision_time: decisionTime,
          },
        },
      },
    ],
  };
}

test('ROLE-01: ingests raw records, quarantines imputations/lookahead, audits revision drift & seals handover', () => {
  const fx = buildFixtureRecords();
  const out = runRole01IntakePipeline({
    bundle_id: 'BND-SOM-BAY-001',
    adr_id: 'ADR-0001',
    run_id: 'RUN-V0-CONTRACT-001',
    created_at: '2026-10-15T00:00:00Z',
    target_bbox: {lat_min: 0.5, lat_max: 4.5, lon_min: 41.5, lon_max: 45.5},
    dataset_inputs: fx.datasets,
    raw_records: fx.raw_records,
    raw_reserves: fx.raw_reserves,
    spatial_grids: fx.spatial_grids,
    prelim_records: [
      {series_id: 'PRECIP-DEKAD', geo_id: 'SOM-BAY', reference_period: '2026-09', value: 14.0, vintage_id: 'CHIRPS-PRELIM'},
    ],
    final_records: [
      {series_id: 'PRECIP-DEKAD', geo_id: 'SOM-BAY', reference_period: '2026-09', value: 12.3, vintage_id: 'CHIRPS-FINAL'},
    ],
  });

  assert.equal(out.summary.records_accepted, 2);
  assert.equal(out.summary.records_quarantined_imputed, 1);
  assert.equal(out.summary.records_rejected_temporal, 1);
  assert.equal(out.summary.revision_drift_detected, 1);
  assert.equal(out.summary.spatial_checks_passed, 2);
  assert.ok(out.bundle.blind_spots.some((b) => b.includes('BLIND_SPOT_IMPUTED_DROPPED')));
  assert.ok(out.bundle.blind_spots.some((b) => b.includes('LOOKAHEAD_BLOCKED')));
  assert.equal(validateHandoverBundle(out.bundle).passed, true);
});

test('Handover Contract: rejects tampered SHA-256 bundles before ROLE-02 touches data', () => {
  const fx = buildFixtureRecords();
  const intake = runRole01IntakePipeline({
    bundle_id: 'BND-SOM-BAY-002',
    adr_id: 'ADR-0001',
    run_id: 'RUN-V0-CONTRACT-002',
    created_at: '2026-10-15T00:00:00Z',
    dataset_inputs: fx.datasets,
    raw_records: fx.raw_records,
    raw_reserves: fx.raw_reserves,
    spatial_grids: fx.spatial_grids,
  });

  const tampered = {
    ...intake.bundle,
    records: [
      {...intake.bundle.records[0], value: 999.9},
      intake.bundle.records[1],
    ],
  };

  const res = runRole02AnalysisPipeline(tampered, {});
  assert.equal(res.passed, false);
  assert.equal(res.status, 'REJECTED_AT_HANDOVER');
  assert.ok(res.errors.includes('HANDOVER_TAMPER_DETECTED_SHA256_MISMATCH'));
});

test('ROLE-02: collapses CHIRPS+FEWS-NET Shared Data Trap, prunes impossible supply via Q_max, & guarantees replay determinism', () => {
  const fx = buildFixtureRecords();
  const intake = runRole01IntakePipeline({
    bundle_id: 'BND-SOM-BAY-003',
    adr_id: 'ADR-0001',
    run_id: 'RUN-V0-CONTRACT-003',
    created_at: '2026-10-15T00:00:00Z',
    dataset_inputs: fx.datasets,
    raw_records: fx.raw_records,
    raw_reserves: fx.raw_reserves,
    spatial_grids: fx.spatial_grids,
  });

  const res = runRole02AnalysisPipeline(intake.bundle, {
    fragility_threshold: 0.5,
    physical_bound_spec: {
      S_0: 320,
      H: 150,
      I_max: 200,
      E: 0,
      L: 70,
      demand_floor: 750,
      is_imputed: false,
    },
    claims: [
      {source_id: 'CHIRPS', polarity: 'support'},
      {source_id: 'FEWS-NET', polarity: 'support'},
    ],
    falsification_spec: {
      adr_status: 'proposed',
      baseline_model: 'Persistence + ML1',
      min_folds: 2,
      min_transitions: 5,
      kill_gate_min_bss: 0,
      folds_observations: [
        {
          fold_id: 'F1',
          train_end: '2020-01-01T00:00:00Z',
          eval_start: '2020-04-01T00:00:00Z',
          eval_end: '2020-07-01T00:00:00Z',
          predictions: [
            {p_candidate: 0.8, p_baseline: 0.4, actual: 1},
            {p_candidate: 0.75, p_baseline: 0.45, actual: 1},
            {p_candidate: 0.2, p_baseline: 0.4, actual: 0},
          ],
        },
        {
          fold_id: 'F2',
          train_end: '2021-01-01T00:00:00Z',
          eval_start: '2021-04-01T00:00:00Z',
          eval_end: '2021-07-01T00:00:00Z',
          predictions: [
            {p_candidate: 0.85, p_baseline: 0.5, actual: 1},
            {p_candidate: 0.78, p_baseline: 0.5, actual: 1},
            {p_candidate: 0.82, p_baseline: 0.45, actual: 1},
          ],
        },
      ],
    },
  });

  assert.equal(res.passed, true);
  assert.equal(res.deterministic_reproducible, true);
  assert.equal(res.analysis.structuralErosion.q_max, 600);
  assert.equal(res.analysis.structuralErosion.status, 'DEFICIT_CERTAIN_SUPPLY_PRUNED');
  // Shared Data Trap: CHIRPS + FEWS-NET share CHIRPS-RAW-SAT-GAUGE => collapsed to 1 cluster, convergence MUST be empty!
  assert.equal(res.analysis.epistemicMap.status, 'ABSTAIN');
  assert.equal(res.analysis.epistemicMap.output.independent_cluster_count, 1);
  assert.equal(res.analysis.epistemicMap.output.convergence.length, 0);
  assert.ok(
    res.analysis.epistemicMap.output.blind_spots.includes(
      'SHARED_DATA_TRAP_COLLAPSED_MULTIPLE_SOURCES_INTO_ONE_CLUSTER',
    ),
  );
  assert.equal(res.analysis.falsification.decision, 'PASS');
  assert.equal(res.analysis.falsification.actual_transitions, 5);
});

test('ROLE-02: triggers KILL_PERMANENTLY when BSS <= 0 and abstains when Q_max variables are missing', () => {
  const fx = buildFixtureRecords();
  const intake = runRole01IntakePipeline({
    bundle_id: 'BND-SOM-BAY-004',
    adr_id: 'ADR-0001',
    run_id: 'RUN-V0-CONTRACT-004',
    created_at: '2026-10-15T00:00:00Z',
    dataset_inputs: fx.datasets,
    raw_records: fx.raw_records,
    raw_reserves: fx.raw_reserves,
    spatial_grids: fx.spatial_grids,
  });

  const res = runRole02AnalysisPipeline(intake.bundle, {
    fragility_threshold: 0.5,
    physical_bound_spec: {
      S_0: 320,
      H: 150,
      I_max: undefined,
      E: 0,
      L: 70,
      is_imputed: false,
    },
    claims: [],
    absence_classification: 'NO_EVIDENCE',
    falsification_spec: {
      adr_status: 'proposed',
      baseline_model: 'Persistence + ML1',
      min_folds: 2,
      min_transitions: 5,
      kill_gate_min_bss: 0,
      folds_observations: [
        {
          fold_id: 'F1',
          train_end: '2020-01-01T00:00:00Z',
          eval_start: '2020-04-01T00:00:00Z',
          eval_end: '2020-07-01T00:00:00Z',
          predictions: [
            {p_candidate: 0.4, p_baseline: 0.8, actual: 1},
            {p_candidate: 0.5, p_baseline: 0.8, actual: 1},
          ],
        },
        {
          fold_id: 'F2',
          train_end: '2021-01-01T00:00:00Z',
          eval_start: '2021-04-01T00:00:00Z',
          eval_end: '2021-07-01T00:00:00Z',
          predictions: [
            {p_candidate: 0.5, p_baseline: 0.85, actual: 1},
            {p_candidate: 0.45, p_baseline: 0.8, actual: 1},
            {p_candidate: 0.4, p_baseline: 0.75, actual: 1},
          ],
        },
      ],
    },
  });

  assert.equal(res.passed, true);
  assert.equal(res.analysis.structuralErosion.status, 'UNKNOWN_ABSTAIN');
  assert.equal(res.analysis.epistemicMap.output.epistemic_absence_class, 'NO_EVIDENCE');
  assert.equal(res.analysis.falsification.decision, 'KILL_PERMANENTLY');
});
