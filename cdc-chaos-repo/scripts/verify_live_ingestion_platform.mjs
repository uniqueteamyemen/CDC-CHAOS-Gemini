#!/usr/bin/env node
/**
 * Strict live-ingestion platform verifier for CI and local audits.
 * Replaces the former permissive Python snippet that passed on empty `{}` entries
 * and omitted Stage 3 live As-Of (`ingested_at <= decision_time`) enforcement.
 */

import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {validateAsOfRecord} from '../src/stage3/stage3_gate_engine.mjs';

const SHA256_RE = /^[a-fA-F0-9]{64}$/;

const PLATFORM_FALLBACK_URIS = {
  noaa_cpc: 'https://www.cpc.ncep.noaa.gov/data/indices/detrend.nino34.ascii.txt',
  wb_pink_sheet: 'https://thedocs.worldbank.org/en/doc/74e8be41ceb20fa0da750cda2f6b9e4e-0050012026/related/CMO-Historical-Data-Monthly.xlsx',
  fred: 'https://fred.stlouisfed.org/',
  federal_register: 'https://www.federalregister.gov/api/v1/documents.json',
  gdelt: 'https://api.gdeltproject.org/api/v2/doc/doc',
  nasa_power: 'https://power.larc.nasa.gov/api/temporal/monthly/point',
};

function toEventIso(rawPeriod) {
  if (typeof rawPeriod !== 'string' || !rawPeriod.trim()) return null;
  const s = rawPeriod.trim();
  let m = /^(\d{4})-(\d{2})$/.exec(s);
  if (m) return `${m[1]}-${m[2]}-01T00:00:00Z`;
  m = /^(\d{4})M(\d{2})$/.exec(s);
  if (m) return `${m[1]}-${m[2]}-01T00:00:00Z`;
  m = /^(\d{4}-\d{2}-\d{2})$/.exec(s);
  if (m) return `${m[1]}T00:00:00Z`;
  m = /^(\d{4})(\d{2})(\d{2})T\d{6}Z$/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}T00:00:00Z`;
  return null;
}

function extractPlatformTelemetry(platform, entry) {
  const reading = entry?.reading && typeof entry.reading === 'object' ? entry.reading : {};
  if (platform === 'noaa_cpc') {
    const ref = reading.latest_nino34_ym;
    return {
      series_id: 'NOAA_NINO34_TOTAL',
      geo_id: 'NINO34',
      reference_period: ref,
      unit: 'degC',
      value: reading.nino34_total_C,
      source_uri:
        entry.resolved_url ||
        entry.source_urls?.['detrend.nino34.ascii.txt'] ||
        PLATFORM_FALLBACK_URIS.noaa_cpc,
    };
  }
  if (platform === 'wb_pink_sheet') {
    const ref = reading.latest_reference_period;
    const prices = reading.prices_usd_mt && typeof reading.prices_usd_mt === 'object' ? reading.prices_usd_mt : {};
    return {
      series_id: 'WB_PALM_OIL',
      geo_id: 'GLOBAL',
      reference_period: ref,
      unit: 'USD/mt',
      value: prices['Palm oil'],
      source_uri: entry.resolved_url || PLATFORM_FALLBACK_URIS.wb_pink_sheet,
    };
  }
  if (platform === 'fred') {
    const latest = reading.reverse_miner_v11_latest && typeof reading.reverse_miner_v11_latest === 'object'
      ? reading.reverse_miner_v11_latest
      : {};
    return {
      series_id: 'REVERSE_MINER_V11_BREADTH',
      geo_id: 'US_GLOBAL_FIN',
      reference_period: latest.date,
      unit: 'layers_count',
      value: latest.breadth,
      source_uri: entry.resolved_url || PLATFORM_FALLBACK_URIS.fred,
    };
  }
  if (platform === 'federal_register') {
    return {
      series_id: 'FEDREG_RECENT_DOCS',
      geo_id: 'US',
      reference_period: reading.latest_publication_date,
      unit: 'docs_count',
      value: reading.recent_docs_count,
      source_uri: entry.resolved_url || PLATFORM_FALLBACK_URIS.federal_register,
    };
  }
  if (platform === 'gdelt') {
    const fw = reading.fertwheat_latest && typeof reading.fertwheat_latest === 'object'
      ? reading.fertwheat_latest
      : {};
    return {
      series_id: 'GDELT_FERTWHEAT',
      geo_id: 'GLOBAL',
      reference_period: fw.latest_date,
      unit: 'articles_index',
      value: fw.latest_value,
      source_uri: entry.resolved_url || PLATFORM_FALLBACK_URIS.gdelt,
    };
  }
  if (platform === 'nasa_power') {
    const belt = reading.monthly_clean_belt_latest && typeof reading.monthly_clean_belt_latest === 'object'
      ? reading.monthly_clean_belt_latest
      : {};
    return {
      series_id: 'NASA_POWER_PALM_BELT_PRECIP',
      geo_id: 'IDN_MYS_PALM_BELT',
      reference_period: belt.reference_period,
      unit: 'mm/day',
      value: belt.precip_mm_day,
      source_uri: entry.resolved_url || PLATFORM_FALLBACK_URIS.nasa_power,
    };
  }
  return null;
}

/**
 * Verifies a single live platform entry strictly.
 * Fails immediately on missing/empty entries, non-LAST_GOOD status, imputed data,
 * missing snapshot artifacts, or Stage 3 As-Of (`mode: 'live'`) temporal violations.
 */
export function verifyLivePlatformEntry({
  platform,
  registry,
  repoDir,
  decisionTime = new Date().toISOString(),
}) {
  const errors = [];
  if (!registry || typeof registry !== 'object' || !registry.platforms || typeof registry.platforms !== 'object') {
    return {passed: false, status: 'FAIL', errors: ['MISSING_PLATFORM_REGISTRY'], record: null};
  }

  const entry = registry.platforms[platform];
  if (!entry || typeof entry !== 'object' || Array.isArray(entry) || Object.keys(entry).length === 0) {
    return {passed: false, status: 'FAIL', errors: ['MISSING_OR_EMPTY_PLATFORM_ENTRY'], record: null};
  }

  if (entry.status !== 'LAST_GOOD') {
    errors.push(`PLATFORM_STATUS_NOT_LAST_GOOD:${String(entry.status ?? 'UNKNOWN')}`);
  }
  if (entry.is_imputed !== false) {
    errors.push('DISQUALIFIED_IMPUTED_OR_UNFLAGGED');
  }
  if (typeof entry.vintage_id !== 'string' || !entry.vintage_id.trim()) {
    errors.push('MISSING_VINTAGE_ID');
  }
  if (typeof entry.raw_sha256 !== 'string' || !SHA256_RE.test(entry.raw_sha256)) {
    errors.push('INVALID_RAW_SHA256');
  }

  const snapRel = entry.snapshot_dir;
  if (typeof snapRel !== 'string' || !snapRel.trim()) {
    errors.push('MISSING_SNAPSHOT_DIR');
  } else if (repoDir) {
    const snapDirAbs = path.resolve(repoDir, snapRel);
    const snapJsonAbs = path.join(snapDirAbs, 'snapshot.json');
    if (!fs.existsSync(snapDirAbs) || !fs.existsSync(snapJsonAbs)) {
      errors.push('MISSING_SNAPSHOT_MANIFEST');
    }
  }

  const telemetry = extractPlatformTelemetry(platform, entry);
  if (!telemetry) {
    errors.push(`UNSUPPORTED_PLATFORM:${platform}`);
    return {passed: false, status: 'FAIL', errors, record: null};
  }

  const eventIso = toEventIso(telemetry.reference_period);
  const firstSeenAt = entry.fetched_at || entry.ingested_at;
  const record = {
    record_id: `live-ingest:${platform}:${String(telemetry.reference_period ?? 'unknown')}:${String(entry.raw_sha256 ?? '').slice(0, 10)}`,
    source_id: platform,
    series_id: telemetry.series_id,
    geo_id: telemetry.geo_id,
    reference_period: telemetry.reference_period,
    unit: telemetry.unit,
    value: telemetry.value,
    vintage_id: entry.vintage_id,
    raw_sha256: entry.raw_sha256,
    is_imputed: entry.is_imputed,
    epistemic_status: entry.status === 'LAST_GOOD' ? 'verified' : 'hypothesis',
    source_uri: telemetry.source_uri,
    ingest_run_id: entry.vintage_id,
    time: {
      reference_period: telemetry.reference_period,
      event_time: eventIso,
      published_at: entry.published_at,
      first_seen_at: firstSeenAt,
      ingested_at: entry.ingested_at,
      decision_time: decisionTime,
      revised_at: entry.reconstructed_at ?? null,
    },
  };

  const gate = validateAsOfRecord(record, {mode: 'live'});
  if (!gate.passed) {
    for (const err of gate.errors) {
      if (!errors.includes(err)) errors.push(err);
    }
  }

  return {
    passed: errors.length === 0,
    status: errors.length === 0 ? 'PASS' : 'FAIL',
    errors,
    record,
    summary: {
      platform,
      status: entry.status,
      vintage_id: entry.vintage_id,
      raw_sha256: entry.raw_sha256,
      published_at: entry.published_at,
      ingested_at: entry.ingested_at,
      decision_time: decisionTime,
      stage3_mode: 'live',
      stage3_passed: gate.passed,
    },
  };
}

function main() {
  const args = process.argv.slice(2);
  let platform = 'all';
  let registryRel = 'runs/live_vintages/platform_registry.json';
  let decisionTime = new Date().toISOString();

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--platform' && args[i + 1]) {
      platform = args[++i];
    } else if (args[i] === '--registry' && args[i + 1]) {
      registryRel = args[++i];
    } else if (args[i] === '--decision-time' && args[i + 1]) {
      decisionTime = args[++i];
    }
  }

  const repoDir = path.resolve(import.meta.dirname, '..');
  const regPath = path.resolve(repoDir, registryRel);
  if (!fs.existsSync(regPath)) {
    console.error(`FAIL: registry missing at ${regPath}`);
    process.exit(1);
  }
  const registry = JSON.parse(fs.readFileSync(regPath, 'utf-8'));

  const targets = platform === 'all'
    ? ['noaa_cpc', 'wb_pink_sheet', 'fred', 'federal_register', 'gdelt', 'nasa_power']
    : [platform];

  const results = targets.map((p) =>
    verifyLivePlatformEntry({platform: p, registry, repoDir, decisionTime}),
  );
  const failed = results.filter((r) => !r.passed);

  console.log(
    JSON.stringify(
      {
        stage3_mode: 'live',
        decision_time: decisionTime,
        checked: results.length,
        passed_count: results.length - failed.length,
        failed_count: failed.length,
        results: results.map((r) => ({
          ...r.summary,
          passed: r.passed,
          errors: r.errors,
        })),
      },
      null,
      2,
    ),
  );

  if (failed.length > 0) {
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
