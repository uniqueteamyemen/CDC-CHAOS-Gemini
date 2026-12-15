/**
 * CDC-CHAOS Shared Handover Contract (ROLE-01 -> ROLE-02)
 * Enforces tamper-proof SHA-256 sealing, As-Of discipline, zero imputation,
 * and source lineage registration before ROLE-02 can consume any bundle.
 */

import crypto from 'node:crypto';
import {
  validateAsOfRecord,
  evaluateReserveAndReadiness,
} from '../stage3/stage3_gate_engine.mjs';

const SHA256_RE = /^[a-fA-F0-9]{64}$/;
const ADR_ID_RE = /^ADR-[0-9]{4}$/;

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map((item) => canonicalJson(item)).join(',') + ']';
  }
  const keys = Object.keys(value).sort();
  return (
    '{' +
    keys
      .map((k) => JSON.stringify(k) + ':' + canonicalJson(value[k]))
      .join(',') +
    '}'
  );
}

export function sha256Hex(input) {
  const payload = typeof input === 'string' ? input : canonicalJson(input);
  return crypto.createHash('sha256').update(payload, 'utf8').digest('hex');
}

export function deepFreeze(obj) {
  if (obj === null || typeof obj !== 'object') return obj;
  Object.freeze(obj);
  for (const key of Object.keys(obj)) {
    deepFreeze(obj[key]);
  }
  return obj;
}

export function extractBundleSealPayload(bundle) {
  return {
    contract_version: bundle.contract_version,
    bundle_id: bundle.bundle_id,
    adr_id: bundle.adr_id,
    run_id: bundle.run_id,
    role_01_version: bundle.role_01_version,
    created_at: bundle.created_at,
    datasets: bundle.datasets,
    records: bundle.records,
    reserves: bundle.reserves,
    dependency_graph: bundle.dependency_graph,
    spatial_checks: bundle.spatial_checks,
    revision_drift_checks: bundle.revision_drift_checks,
    blind_spots: bundle.blind_spots,
  };
}

export function computeBundleSha256(bundle) {
  return sha256Hex(extractBundleSealPayload(bundle));
}

export function validateHandoverBundle(bundle) {
  const errors = [];
  if (!bundle || typeof bundle !== 'object' || Array.isArray(bundle)) {
    return {passed: false, status: 'FAIL', errors: ['BUNDLE_NOT_OBJECT']};
  }

  if (bundle.contract_version !== '1.0.0') {
    errors.push('UNSUPPORTED_HANDOVER_CONTRACT_VERSION');
  }
  if (typeof bundle.bundle_id !== 'string' || !bundle.bundle_id.trim()) {
    errors.push('MISSING_BUNDLE_ID');
  }
  if (typeof bundle.adr_id !== 'string' || !ADR_ID_RE.test(bundle.adr_id)) {
    errors.push('INVALID_ADR_ID');
  }
  if (typeof bundle.run_id !== 'string' || !bundle.run_id.trim()) {
    errors.push('MISSING_RUN_ID');
  }
  if (bundle.adr_id === bundle.run_id) {
    errors.push('ADR_AND_RUN_IDENTITY_COLLAPSE');
  }
  if (typeof bundle.role_01_version !== 'string' || !bundle.role_01_version.trim()) {
    errors.push('MISSING_ROLE_01_VERSION');
  }
  if (!Array.isArray(bundle.datasets) || bundle.datasets.length === 0) {
    errors.push('EMPTY_DATASETS_MANIFEST');
  } else {
    for (const ds of bundle.datasets) {
      if (!ds.dataset_id || !ds.source_id || !ds.vintage_id || !ds.source_uri) {
        errors.push(`DATASET_MISSING_PROVENANCE_${ds?.dataset_id ?? 'UNKNOWN'}`);
      }
      if (typeof ds.raw_sha256 !== 'string' || !SHA256_RE.test(ds.raw_sha256)) {
        errors.push(`DATASET_INVALID_SHA256_${ds?.dataset_id ?? 'UNKNOWN'}`);
      }
      if (!ds.provenance_constraints?.no_imputation || !ds.provenance_constraints?.raw_only) {
        errors.push(`DATASET_PROVENANCE_CONSTRAINT_VIOLATION_${ds?.dataset_id ?? 'UNKNOWN'}`);
      }
      if (!Array.isArray(ds.upstream_root_ids) || ds.upstream_root_ids.length === 0) {
        errors.push(`DATASET_MISSING_UPSTREAM_ROOTS_${ds?.dataset_id ?? 'UNKNOWN'}`);
      }
    }
  }

  if (!Array.isArray(bundle.records) || bundle.records.length === 0) {
    errors.push('EMPTY_RECORDS_IN_HANDOVER');
  } else {
    for (const rec of bundle.records) {
      const check = validateAsOfRecord(rec);
      if (!check.passed) {
        errors.push(
          `RECORD_ASOF_REJECTED_${rec?.record_id ?? 'UNKNOWN'}:${check.errors.join('|')}`,
        );
      }
    }
  }

  if (Array.isArray(bundle.reserves)) {
    for (const res of bundle.reserves) {
      const resCheck = evaluateReserveAndReadiness(res);
      if (!resCheck.passed) {
        errors.push(
          `RESERVE_REJECTED_${res?.reserve_id ?? 'UNKNOWN'}:${resCheck.errors.join('|')}`,
        );
      }
    }
  }

  const registeredSources = new Set(
    (bundle.dependency_graph?.sources ?? []).map((s) => s.source_id),
  );
  for (const rec of bundle.records ?? []) {
    if (!registeredSources.has(rec.source_id)) {
      errors.push(`RECORD_SOURCE_UNREGISTERED_IN_DEP_GRAPH_${rec.source_id}`);
    }
  }

  if (!Array.isArray(bundle.blind_spots)) {
    errors.push('MISSING_BLIND_SPOTS_ARRAY');
  }

  if (typeof bundle.bundle_sha256 !== 'string' || !SHA256_RE.test(bundle.bundle_sha256)) {
    errors.push('MISSING_OR_INVALID_BUNDLE_SHA256');
  } else {
    const expectedSha = computeBundleSha256(bundle);
    if (expectedSha !== bundle.bundle_sha256) {
      errors.push('HANDOVER_TAMPER_DETECTED_SHA256_MISMATCH');
    }
  }

  return {
    passed: errors.length === 0,
    status: errors.length === 0 ? 'VERIFIED' : 'REJECTED',
    errors,
  };
}
