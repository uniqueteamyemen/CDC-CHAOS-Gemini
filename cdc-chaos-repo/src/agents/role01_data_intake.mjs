/**
 * CDC-CHAOS ROLE-01 — Data & Temporal Provenance Agent
 * Deterministic raw ingestion, 7-timestamp As-Of enforcement, zero-imputation quarantine,
 * GeoTIFF/NetCDF spatial-temporal grid checking, revision drift auditing, and handover sealing.
 */

import {validateAsOfRecord} from '../stage3/stage3_gate_engine.mjs';
import {
  computeBundleSha256,
  deepFreeze,
  sha256Hex,
} from './handover_contract.mjs';

export const ROLE01_VERSION = '1.0.0';

export const ROLE01_SKILLS = [
  {
    id: 'skillIngestRawArchive',
    nameAr: 'سحب الأرشيف الخام وختم SHA-256',
    nameEn: 'Raw Archive Ingestion & SHA-256 Sealer',
    purposeAr:
      'استلام ملفات المصادر الأصلية (CHIRPS / FEWS NET / Reserves) دون تعديل وختمها ببصمة SHA-256 وهوية vintage_id.',
  },
  {
    id: 'skillEnforceAsOfSevenTimestamps',
    nameAr: 'حارس الطوابع السبعة ومنع تسرب المستقبل',
    nameEn: '7-Timestamp As-Of & Anti-Lookahead Enforcer',
    purposeAr:
      'فرض ترتيب event_time <= published_at <= decision_time وعزل أي سجل متسرب زمنياً في الحجر الصحي.',
  },
  {
    id: 'skillQuarantineImputations',
    nameAr: 'عزل القيم المقدّرة ومنع الاستكمال الصامت',
    nameEn: 'Zero-Imputation Quarantine & Blind-Spot Logger',
    purposeAr:
      'رفض أي سجل يحمل is_imputed !== false أو missing value غير موثق وتسجيل الفجوة صراحة في blind_spots.',
  },
  {
    id: 'skillVerifySpatialTemporalGrid',
    nameAr: 'فاحص الشبكات المكانية والوحدات (GeoTIFF/NetCDF)',
    nameEn: 'Spatial-Temporal Grid, CRS & Unit Verifier',
    purposeAr:
      'التحقق من نظام الإحداثيات EPSG:4326 وحدود المنطقة (مثل SOM-BAY) والوحدة والرتم الزمني دون أي استيفاء مكاني.',
  },
  {
    id: 'skillDetectRevisionDrift',
    nameAr: 'راصد انجراف التنقيحات بين اللقطات',
    nameEn: 'Vintage Revision Drift Auditor',
    purposeAr:
      'مقارنة نسخة أولية بنسخة نهائية (مثل CHIRPS prelim vs final) لمنع حقن التنقيحات اللاحقة في إعادة التشغيل التاريخية.',
  },
  {
    id: 'skillPackageHandoverBundle',
    nameAr: 'تغليف حزمة التسليم المختومة لـ ROLE-02',
    nameEn: 'Immutable Handover Bundle Sealer',
    purposeAr:
      'بناء EvidenceDependencyGraph وختم الحزمة ببصمة bundle_sha256 وتسليمها للقراءة فقط.',
  },
];

/**
 * Skill 1: Raw archive ingestion & SHA-256 sealing
 */
export function skillIngestRawArchive({
  dataset_id,
  source_id,
  series_id,
  vintage_id,
  source_uri,
  decision_time,
  temporal_coverage,
  spatial_bounds,
  upstream_root_ids,
  raw_payload,
  ingest_run_id,
}) {
  const raw_sha256 = sha256Hex(raw_payload);
  return {
    manifest: {
      dataset_id,
      source_id,
      series_id,
      vintage_id,
      source_uri,
      raw_sha256,
      ingest_run_id,
      decision_time,
      temporal_coverage,
      spatial_bounds,
      upstream_root_ids,
      provenance_constraints: {
        no_imputation: true,
        raw_only: true,
        immutable_archive: true,
      },
    },
    raw_sha256,
  };
}

/**
 * Skill 2 + Skill 3: Zero-imputation quarantine + 7-timestamp As-Of validation
 */
export function skillQuarantineImputations(records) {
  const clean = [];
  const quarantined = [];
  const blindSpots = [];

  for (const rec of records ?? []) {
    if (rec?.is_imputed !== false) {
      quarantined.push({
        record_id: rec?.record_id ?? 'UNKNOWN',
        source_id: rec?.source_id ?? 'UNKNOWN',
        reason: 'DISQUALIFIED_IMPUTED_OR_ESTIMATED',
        record: rec,
      });
      blindSpots.push(
        `BLIND_SPOT_IMPUTED_DROPPED:${rec?.source_id ?? 'UNKNOWN'}:${rec?.reference_period ?? 'UNKNOWN'}`,
      );
      continue;
    }
    if (rec?.value === null || rec?.value === undefined || rec?.value === '') {
      quarantined.push({
        record_id: rec?.record_id ?? 'UNKNOWN',
        source_id: rec?.source_id ?? 'UNKNOWN',
        reason: 'MISSING_RAW_VALUE_NOT_FILLED',
        record: rec,
      });
      blindSpots.push(
        `BLIND_SPOT_RAW_GAP:${rec?.source_id ?? 'UNKNOWN'}:${rec?.reference_period ?? 'UNKNOWN'}`,
      );
      continue;
    }
    clean.push(rec);
  }

  return {clean, quarantined, blindSpots};
}

export function skillEnforceAsOfSevenTimestamps(records, rawShaByDatasetKey = new Map()) {
  const accepted = [];
  const rejected = [];
  const blindSpots = [];

  for (const rec of records ?? []) {
    const hydrated = {
      ...rec,
      raw_sha256:
        rec.raw_sha256 ||
        rawShaByDatasetKey.get(`${rec.source_id}::${rec.vintage_id}`) ||
        sha256Hex(rec),
    };
    const res = validateAsOfRecord(hydrated);
    if (!res.passed) {
      rejected.push({
        record_id: rec?.record_id ?? 'UNKNOWN',
        source_id: rec?.source_id ?? 'UNKNOWN',
        errors: res.errors,
        record: hydrated,
      });
      if (res.errors.some((e) => e.startsWith('LOOKAHEAD_VIOLATION'))) {
        blindSpots.push(
          `LOOKAHEAD_BLOCKED:${rec?.source_id ?? 'UNKNOWN'}:${rec?.reference_period ?? 'UNKNOWN'}`,
        );
      }
      continue;
    }
    accepted.push(hydrated);
  }

  return {accepted, rejected, blindSpots};
}

/**
 * Skill 4: Spatial-Temporal grid, CRS, bounding-box & unit validator (no interpolation)
 */
export function skillVerifySpatialTemporalGrid(spatialGrids, targetBbox) {
  const checked = [];
  const failed = [];
  const blindSpots = [];

  for (const grid of spatialGrids ?? []) {
    const errors = [];
    if (grid.crs !== 'EPSG:4326') {
      errors.push(`UNSUPPORTED_CRS_${grid.crs ?? 'MISSING'}`);
    }
    if (!['GeoTIFF', 'NetCDF', 'IPC_Polygon', 'Tabular_Station'].includes(grid.format)) {
      errors.push(`UNSUPPORTED_FORMAT_${grid.format ?? 'MISSING'}`);
    }
    if (!grid.unit || typeof grid.unit !== 'string') {
      errors.push('MISSING_PHYSICAL_UNIT');
    }
    if (
      targetBbox &&
      grid.bbox &&
      (grid.bbox.lat_min > targetBbox.lat_min ||
        grid.bbox.lat_max < targetBbox.lat_max ||
        grid.bbox.lon_min > targetBbox.lon_min ||
        grid.bbox.lon_max < targetBbox.lon_max)
    ) {
      errors.push('BBOX_DOES_NOT_COVER_TARGET_POLYGON');
    }
    if (typeof grid.missing_cell_ratio === 'number' && grid.missing_cell_ratio > 0) {
      blindSpots.push(
        `SPATIAL_MISSING_CELLS:${grid.dataset_id}:${(grid.missing_cell_ratio * 100).toFixed(1)}%`,
      );
    }

    const entry = {
      dataset_id: grid.dataset_id,
      format: grid.format,
      crs: grid.crs,
      unit: grid.unit,
      cadence: grid.cadence,
      passed: errors.length === 0,
      errors,
    };
    if (errors.length === 0) {
      checked.push(entry);
    } else {
      failed.push(entry);
    }
  }

  return {checked, failed, blindSpots, passed: failed.length === 0};
}

/**
 * Skill 5: Vintage revision drift auditor (preliminary vs final snapshots)
 */
export function skillDetectRevisionDrift(prelimRecords, finalRecords) {
  const finalByKey = new Map();
  for (const r of finalRecords ?? []) {
    finalByKey.set(`${r.series_id}::${r.geo_id}::${r.reference_period}`, r);
  }

  const diffs = [];
  for (const p of prelimRecords ?? []) {
    const key = `${p.series_id}::${p.geo_id}::${p.reference_period}`;
    const f = finalByKey.get(key);
    if (!f) continue;
    const numericDelta =
      typeof p.value === 'number' && typeof f.value === 'number'
        ? Number((f.value - p.value).toFixed(6))
        : null;
    const changed = p.value !== f.value;
    if (changed) {
      diffs.push({
        key,
        prelim_vintage: p.vintage_id,
        final_vintage: f.vintage_id,
        prelim_value: p.value,
        final_value: f.value,
        delta: numericDelta,
        prelim_published_at: p.time?.published_at,
        final_published_at: f.time?.published_at,
      });
    }
  }

  return {
    inspected_pairs: (prelimRecords ?? []).length,
    drift_count: diffs.length,
    diffs,
  };
}

/**
 * Skill 6: Package & seal tamper-proof HandoverBundle for ROLE-02
 */
export function skillPackageHandoverBundle({
  bundle_id,
  adr_id,
  run_id,
  created_at,
  datasets,
  records,
  reserves,
  spatial_checks,
  revision_drift_checks,
  blind_spots,
}) {
  const sourceRoots = new Map();
  for (const ds of datasets) {
    if (!sourceRoots.has(ds.source_id)) {
      sourceRoots.set(ds.source_id, new Set());
    }
    for (const root of ds.upstream_root_ids ?? []) {
      sourceRoots.get(ds.source_id).add(root);
    }
  }

  const dependency_graph = {
    sources: [...sourceRoots.entries()].map(([source_id, rootsSet]) => ({
      source_id,
      upstream_root_ids: [...rootsSet].sort(),
    })),
  };

  const bundleDraft = {
    contract_version: '1.0.0',
    bundle_id,
    adr_id,
    run_id,
    role_01_version: ROLE01_VERSION,
    created_at,
    datasets,
    records,
    reserves: reserves ?? [],
    dependency_graph,
    spatial_checks: spatial_checks ?? [],
    revision_drift_checks: revision_drift_checks ?? {inspected_pairs: 0, drift_count: 0, diffs: []},
    blind_spots: [...new Set(blind_spots ?? [])],
  };

  const bundle_sha256 = computeBundleSha256(bundleDraft);
  return deepFreeze({
    ...bundleDraft,
    bundle_sha256,
  });
}

/**
 * End-to-end ROLE-01 execution pipeline
 */
export function runRole01IntakePipeline({
  bundle_id,
  adr_id,
  run_id,
  created_at = new Date().toISOString(),
  target_bbox,
  dataset_inputs,
  raw_records,
  raw_reserves = [],
  spatial_grids = [],
  prelim_records = [],
  final_records = [],
}) {
  const ingestedDatasets = [];
  const rawShaMap = new Map();

  for (const ds of dataset_inputs ?? []) {
    const res = skillIngestRawArchive({
      ...ds,
      ingest_run_id: run_id,
    });
    ingestedDatasets.push(res.manifest);
    rawShaMap.set(`${ds.source_id}::${ds.vintage_id}`, res.raw_sha256);
  }

  const impCheck = skillQuarantineImputations(raw_records);
  const asOfCheck = skillEnforceAsOfSevenTimestamps(impCheck.clean, rawShaMap);
  const spatialCheck = skillVerifySpatialTemporalGrid(spatial_grids, target_bbox);
  const driftAudit = skillDetectRevisionDrift(prelim_records, final_records);

  const allBlindSpots = [
    ...impCheck.blindSpots,
    ...asOfCheck.blindSpots,
    ...spatialCheck.blindSpots,
  ];

  const bundle = skillPackageHandoverBundle({
    bundle_id,
    adr_id,
    run_id,
    created_at,
    datasets: ingestedDatasets,
    records: asOfCheck.accepted,
    reserves: raw_reserves,
    spatial_checks: spatialCheck.checked,
    revision_drift_checks: driftAudit,
    blind_spots: allBlindSpots,
  });

  return {
    agent: 'ROLE-01',
    version: ROLE01_VERSION,
    skills_executed: ROLE01_SKILLS.map((s) => s.id),
    summary: {
      datasets_ingested: ingestedDatasets.length,
      records_accepted: asOfCheck.accepted.length,
      records_quarantined_imputed: impCheck.quarantined.length,
      records_rejected_temporal: asOfCheck.rejected.length,
      spatial_checks_passed: spatialCheck.checked.length,
      spatial_checks_failed: spatialCheck.failed.length,
      revision_drift_detected: driftAudit.drift_count,
      blind_spots_logged: bundle.blind_spots.length,
      bundle_sha256: bundle.bundle_sha256,
    },
    quarantine: {
      imputed_or_missing: impCheck.quarantined,
      temporal_or_schema_rejected: asOfCheck.rejected,
      spatial_failed: spatialCheck.failed,
    },
    bundle,
  };
}
