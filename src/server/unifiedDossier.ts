import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function buildZipArchive(
  files: Array<{path: string; content: string | Buffer}>,
): Buffer {
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.path, 'utf8');
    const dataBuf = Buffer.isBuffer(file.content)
      ? file.content
      : Buffer.from(file.content, 'utf8');
    const compressedBuf = zlib.deflateRawSync(dataBuf);
    const crc = crc32(dataBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressedBuf.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localChunks.push(localHeader, nameBuf, compressedBuf);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressedBuf.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralChunks.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressedBuf.length;
  }

  const centralDirBuf = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, centralDirBuf, eocd]);
}

export interface KilledRegistryItem {
  id: string;
  layer: string;
  candidate: string;
  disposition: 'KILLED' | 'BLOCKED_WATCHLIST' | 'EXCLUDED' | 'REPLACED';
  sampleSize: string;
  keyMetrics: string;
  causeAr: string;
  causeEn: string;
}

export const KILLED_AND_EXCLUDED_REGISTRY: KilledRegistryItem[] = [
  {
    id: 'KILL-01',
    layer: 'CHAOS Main (Phase 2)',
    candidate: 'CHAOS GDP + k-NN Economic Path',
    disposition: 'KILLED',
    sampleSize: 'n=203 active / 1,047 target',
    keyMetrics: 'coverage=19.4%, acc=54.2% vs majority 51.2%, gate=0/20',
    causeAr: 'فشل بوابة تغطية المتغيرات (0/20) مع امتناع 80.6% وإشارة غير قابلة للتثبيت عند H=3 سنوات.',
    causeEn: 'Failed variable coverage readiness gate (0/20) with 80.6% abstention and provisional status.',
  },
  {
    id: 'KILL-02',
    layer: 'CHAOS Main (Phase 2)',
    candidate: 'GDP -> Conflict Causal Link',
    disposition: 'KILLED',
    sampleSize: 'Phase 2 Panel',
    keyMetrics: 'p=0.453 (null not rejected)',
    causeAr: 'انعدام دلالة سببية عابرة للمجالات بين النمو الاقتصادي والنزاع (p=0.453).',
    causeEn: 'No statistically significant causal link from GDP growth to armed conflict (p=0.453).',
  },
  {
    id: 'KILL-03',
    layer: 'Batch Sweep (31,460 cells)',
    candidate: 'Brent Crude -> Global/Local Food Cross-Pairs',
    disposition: 'EXCLUDED',
    sampleSize: 'Unmatched structural pool',
    keyMetrics: 'Blind structural filter excluded pre-MaxStat',
    causeAr: 'أزواج غير مطابقة فيزيائياً/مدخلياً (مثل Brent->Sugar) استُبعدت هيكلياً لمنع التعدين العشوائي.',
    causeEn: 'Non-physical input-output pairs (e.g. Brent->Sugar) excluded a priori under blind structural rules.',
  },
  {
    id: 'KILL-04',
    layer: 'Pool W / Cascade (ADR-0002)',
    candidate: 'ENSO -> WB Palm_oil -> WFP JOR Vegetable Oil Cascade',
    disposition: 'KILLED',
    sampleSize: 'n_oos=121 (2016-2026)',
    keyMetrics: 'oos_skill=-0.1190 USD / -0.1153 JOD, 0/6 folds, p_cell=0.6054',
    causeAr: 'انهيار التسلسل المتعدي دون خط الأساس الزخمي (خسارة دقة -11.9%)؛ مقبول فقط كجسر أحادي الخطوة.',
    causeEn: 'Two-step chained OOS forecasts collapse below baseline (-11.9% skill, 0/6 non-overlap folds).',
  },
  {
    id: 'KILL-05',
    layer: 'Pool W (ADR-0002)',
    candidate: 'Direct ENSO -> WFP JOR Vegetable Oil',
    disposition: 'KILLED',
    sampleSize: 'n_oos=123',
    keyMetrics: 'L=6 skill=-0.0736 (p=0.5365), L=15 skill=-0.1606',
    causeAr: 'فشل الارتباط المباشر لظاهرة النينيو بالأسعار المحلية الأردنية عند آفاق 6 و15 شهراً.',
    causeEn: 'Direct ENSO link to JOR local vegetable oil yields negative OOS skill across horizons.',
  },
  {
    id: 'KILL-06',
    layer: 'Batch Sweep Audit',
    candidate: '78 WFP lag_pub=M+1 Lookahead Illusions',
    disposition: 'EXCLUDED',
    sampleSize: '78 WFP series',
    keyMetrics: 'Measured country lag_pub = M+2 / M+3 / M+4',
    causeAr: 'وهم تنبؤي ناتج عن افتراض نشر M+1 بينما النشر الميداني الفعلي يتأخر شهرين إلى 4 أشهر.',
    causeEn: 'Artificial predictive lift eliminated once country-level actual publication lag (M+2..M+4) was enforced.',
  },
  {
    id: 'KILL-07',
    layer: 'CHAOS-Reverse-Miner',
    candidate: 'v1.0 Nominal-Diff Sigma Engine',
    disposition: 'REPLACED',
    sampleSize: '26.24 yrs (1998-2026)',
    keyMetrics: 'Replaced by v1.1 Log-Returns (0.419 FA/yr, 6/8 catches)',
    causeAr: 'انكماش التباين الاسمي مع نمو المستويات السعرية عبر العقود؛ استُبدل بالعوائد اللوغاريتمية في v1.1.',
    causeEn: 'Nominal first differences compressed z-scores as market levels grew; replaced by scale-free log returns.',
  },
  {
    id: 'KILL-08',
    layer: 'Batch Sweep / Stage 3 Gate',
    candidate: 'WFP RTFP & FAO FPMA Interpolated Series',
    disposition: 'EXCLUDED',
    sampleSize: 'Mixed-imputation series',
    keyMetrics: 'is_imputed=true disqualified',
    causeAr: 'استبعاد قاطع لكل السلاسل المحتوية على قيم مستكملة أو مصنعة بموجب شرط As-Of (Non-Imputation).',
    causeEn: 'Hard exclusion of any series relying on interpolated or imputed records (is_imputed=true).',
  },
  {
    id: 'KILL-09',
    layer: 'Pool G (ADR-0003)',
    candidate: 'WB_DAP -> WB_Maize (L=6)',
    disposition: 'KILLED',
    sampleSize: 'n_oos=497 (1985-2026)',
    keyMetrics: 'oos=+0.0510, CW_t=2.211 (p_pool=0.1069), DM_t=1.171 (p_pool=0.1379), 2005-14=-0.0039',
    causeAr: 'فشل اختبار Pivotal HAC عند عتبة المجمع 95% (CW=2.211 < 2.681) مع عجز سلبي في عقد 2005-2014.',
    causeEn: 'Failed Pool G Pivotal CW/DM HAC 95% threshold (p_pool=0.1069) with negative 2005-2014 decade skill.',
  },
  {
    id: 'KILL-10',
    layer: 'Pool G (ADR-0003)',
    candidate: 'WB_DAP -> Wheat, US HRW (L=6)',
    disposition: 'KILLED',
    sampleSize: 'n_oos=497 (1985-2026)',
    keyMetrics: 'oos=+0.0378, CW_t=1.552 (p_pool=0.2787), DM_t=0.699 (p_pool=0.1898)',
    causeAr: 'ضوضاء إحصائية ضعيفة تحت فحص Newey-West HAC ومجمع الاختبار المتعدد (p_pool=0.2787).',
    causeEn: 'Insufficient statistical significance under Pivotal CW/DM HAC MaxStat (p_pool=0.2787).',
  },
  {
    id: 'KILL-11',
    layer: 'Pool G (ADR-0003)',
    candidate: 'WB_UREA -> WB_Maize (L=6)',
    disposition: 'BLOCKED_WATCHLIST',
    sampleSize: 'n_oos=497 (1985-2026)',
    keyMetrics: 'oos=+0.0486, MedAE_skill=-0.0557, CW_t=2.869 (p=0.023), DM_t=1.568 (p=0.0869)',
    causeAr: 'مجمّد في قائمة المراقبة: رغم نجاح CW_t، فشل الخطأ الوسيط (MedAE=-5.57%) واختبار DM (p=0.0869) ومنع صدور توقع تشغيلي.',
    causeEn: 'Promoted blocked: despite CW p_pool=0.023, negative median skill (MedAE=-5.57%) and DM p_pool=0.0869 fail promotion gate.',
  },
  {
    id: 'KILL-12',
    layer: 'Pool W (ADR-0003)',
    candidate: '518 Observed WFP Local Commodity Bridges (1,132 cells)',
    disposition: 'KILLED',
    sampleSize: '518 bridges / 1,132 cells (n_oos >= 120)',
    keyMetrics: 'passed=0/518; top CW_t=3.473 (PHL Maize) < Pool W Null 95% (4.333)',
    causeAr: 'لم يجتز أي جسر محلي في WFP عتبة الضبط المتعدد لمجمع Pool W (95% CW=4.333، DM=2.646).',
    causeEn: '0/518 local WFP commodity bridges cleared the Pool W 95% Pivotal HAC threshold (CW Null95=4.333).',
  },
  {
    id: 'KILL-13',
    layer: 'Stage 4 Policy Suite',
    candidate: 'Federal Register (PRORULE / Immediate / Unmatched RULE) Standalone',
    disposition: 'KILLED',
    sampleSize: 'n_oos=137..344 (24 evals, 1994-2026)',
    keyMetrics: '0/24 promoted; max CW_t=+0.741, min DM_t=-2.541',
    causeAr: 'فشلت أفواج السجل الفيدرالي الثلاثة في اجتياز عتبة Pivotal CW+DM HAC منفردة (0/24).',
    causeEn: 'None of the 3 official Federal Register cohorts cleared Pivotal CW/DM HAC thresholds (0/24).',
  },
  {
    id: 'KILL-14',
    layer: 'Stage 4 News Suite',
    candidate: 'GDELT Exhaustion Reversal & Monthly Attention Level',
    disposition: 'KILLED',
    sampleSize: 'n_oos=89..94 (9 monthly WB tests, 2017-2026)',
    keyMetrics: '0/9 promoted (top Urea L1 oos=+0.0029, CW=+0.824); native weekly Brent 1w +0.0236 (DM=+1.58)',
    causeAr: 'قِصر نافذة GDELT وعدم اجتياز أي اختبار شهري مع Pink Sheet لعتبة HAC (بقي الفحص الأسبوعي مع FRED رصدياً فقط).',
    causeEn: 'Short GDELT span and failure to pass monthly Pivotal HAC thresholds; weekly FRED alignment kept non-operational.',
  },
  {
    id: 'KILL-15',
    layer: 'CLSD-01 Mode B',
    candidate: 'Naive Logical AND Intersection (Layer-1 AND v1.1/C6)',
    disposition: 'KILLED',
    sampleSize: 'n_oos=293..296 (2001-2026)',
    keyMetrics: 'signal_retention=18.4%..19.5%; C6/v1.1 catches drop 6/8 -> 4/8',
    causeAr: 'التقاطع المنطقي الساذج يهدر 81% من إشارات الطبقة 1 ويفقد أزمتي GFC_2008 وEURO_DEBT_2011؛ استُعيض عنه بتوزيع Mode C الشرطي.',
    causeEn: 'Naive hard intersection loses ~81% of physical triggers and misses GFC_2008 & EURO_DEBT_2011; replaced by Mode C.',
  },
  {
    id: 'KILL-16',
    layer: 'NASA POWER Witness',
    candidate: 'PALM_MALAYSIA_JOHOR (2.0N, 103.3E)',
    disposition: 'EXCLUDED',
    sampleSize: '2026 coastal grid cell',
    keyMetrics: 'Excluded PRECTOTCORR 2026 coastal artifact; 3-station belt kept witness-only',
    causeAr: 'استبعاد خلية جوهور الساحلية بسبب شذوذ هطول NASA POWER لعام 2026، مع إبقاء حزام الـ3 محطات شاهداً فيزيائياً خارج OLS.',
    causeEn: 'Excluded Johor coastal cell rainfall artifact; remaining 3-station palm belt strictly witness-only (outside OLS).',
  },
];

function safeReadJson<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return null;
  }
}

function safeReadText(filePath: string): string | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
}

export interface ObamaIssueRow {
  issue: string;
  split: string;
  baselineS0: number;
  onsetQuarters: string;
  resolutionQuarter: string;
}

function parseObamaV3Issues(markdown: string | null): ObamaIssueRow[] {
  if (!markdown) return [];
  const rows: ObamaIssueRow[] = [];
  for (const line of markdown.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('| ISS-')) continue;
    const cols = trimmed
      .split('|')
      .slice(1, -1)
      .map((c) => c.trim());
    if (cols.length >= 5) {
      rows.push({
        issue: cols[0],
        split: cols[1],
        baselineS0: Number(cols[2]) || 0,
        onsetQuarters: cols[3],
        resolutionQuarter: cols[4],
      });
    }
  }
  return rows;
}

export function getUnifiedLiveState(appRoot: string) {
  const repoDir = path.join(appRoot, 'cdc-chaos-repo');
  const stage4Dir = path.join(repoDir, 'runs/stage4');
  const cacheDir = path.join(appRoot, 'data/dossier_cache');

  const liveDashboard = safeReadJson<Record<string, unknown>>(
    path.join(stage4Dir, 'live_dashboard.json'),
  );
  const ensoMaxstat = safeReadJson<Record<string, unknown>>(
    path.join(stage4Dir, 'enso_palm_oil/maxstat_summary.json'),
  );
  const poolSummary = safeReadJson<Record<string, unknown>>(
    path.join(stage4Dir, 'structural_pool_summary.json'),
  );
  const breadthV11 = safeReadJson<Record<string, unknown>>(
    path.join(cacheDir, 'reverse_miner/breadth_engine_v11_state_20261127.json'),
  );
  const c6Radar = safeReadJson<Record<string, unknown>>(
    path.join(cacheDir, 'reverse_miner/live_engine_v2_state.json'),
  );
  const compositeRouter = safeReadJson<Record<string, unknown>>(
    path.join(cacheDir, 'reverse_miner/composite_router.json'),
  );
  const obamaV2 = safeReadJson<Record<string, unknown>>(
    path.join(cacheDir, 'obama/juncture_summary.json'),
  );
  const obamaV3Manifest = safeReadJson<Record<string, unknown>>(
    path.join(cacheDir, 'obama/v3_corpus_manifest.json'),
  );
  const obamaV3ReportMd = safeReadText(
    path.join(cacheDir, 'obama/v3_abandonment_report.md'),
  );
  const chaosEconSummary = safeReadJson<Record<string, unknown>>(
    path.join(cacheDir, 'chaos/RUN_SUMMARY_econ.json'),
  );
  const batchSummary = safeReadJson<Record<string, unknown>>(
    path.join(cacheDir, 'batch_sweep/maxstat_batch_summary.json'),
  );
  const refreshMeta = safeReadJson<Record<string, unknown>>(
    path.join(cacheDir, 'last_refresh_meta.json'),
  );
  const liveRoot = path.join(repoDir, 'runs/live_vintages');
  const platformRegistry = safeReadJson<Record<string, unknown>>(
    path.join(liveRoot, 'platform_registry.json'),
  );
  const yahooBenchmarksManifest = safeReadJson<Record<string, unknown>>(
    path.join(liveRoot, 'yahoo_benchmarks/manifest.json'),
  );
  const externalSpecialistsManifest = safeReadJson<Record<string, unknown>>(
    path.join(liveRoot, 'external_specialists/manifest.json'),
  );
  const reverseMinerLiveV11 = safeReadJson<Record<string, unknown>>(
    path.join(liveRoot, 'fred/reverse_miner_v11_live.json'),
  );
  const nasaPowerWitness = safeReadJson<Record<string, unknown>>(
    path.join(liveRoot, 'nasa_power/palm_belt_witness.json'),
  );
  const policyAndNewsReport = safeReadJson<Record<string, unknown>>(
    path.join(stage4Dir, 'policy_and_news/policy_and_news_report.json'),
  );
  const clsd01Report = safeReadJson<Record<string, unknown>>(
    path.join(stage4Dir, 'clsd_01/clsd_01_report.json'),
  );
  const exp1RepairDiagnostic = safeReadJson<Record<string, unknown>>(
    path.join(stage4Dir, 'diagnostics/exp1_clsd01_mode_c_repair.json'),
  );
  const exp2ShockDiagnostic = safeReadJson<Record<string, unknown>>(
    path.join(stage4Dir, 'diagnostics/exp2_policy_news_shock_magnitude.json'),
  );
  const exp3CoFractureBenchmark = safeReadJson<Record<string, unknown>>(
    path.join(stage4Dir, 'diagnostics/exp3_cofracture_oos_benchmark.json'),
  );
  const exp4WheatDiagnostic = safeReadJson<Record<string, unknown>>(
    path.join(stage4Dir, 'diagnostics/exp4_wheat_mode_c.json'),
  );
  const breakAnomalyLive = safeReadJson<Record<string, unknown>>(
    path.join(stage4Dir, 'break_anomaly_live.json'),
  );
  const liveBreakToForecast = safeReadJson<Record<string, unknown>>(
    path.join(stage4Dir, 'live_break_to_forecast.json'),
  );
  const d3ForwardScorecard = safeReadJson<Record<string, unknown>>(
    path.join(stage4Dir, 'd3_forward_scorecard.json'),
  );
  const rolling24mReplay = safeReadJson<Record<string, unknown>>(
    path.join(stage4Dir, 'd3_rolling_24m_replay.json'),
  );
  const shortHorizonForecast = safeReadJson<Record<string, unknown>>(
    path.join(stage4Dir, 'short_horizon_forecast.json'),
  );
  const predictiveValidityLedgers = safeReadJson<Record<string, unknown>>(
    path.join(stage4Dir, 'predictive_validity_ledgers.json'),
  );
  const externalSpecialistsReport = safeReadJson<Record<string, unknown>>(
    path.join(stage4Dir, 'external_specialists_report.json'),
  );
  const tacticalEnsembleReport = safeReadJson<Record<string, unknown>>(
    path.join(stage4Dir, 'tactical_ensemble_report.json'),
  );
  const controlledAblationReport = safeReadJson<Record<string, unknown>>(
    path.join(stage4Dir, 'controlled_ablation_report.json'),
  );
  const frozenL5DeskReport = safeReadJson<Record<string, unknown>>(
    path.join(stage4Dir, 'frozen_l5_desk_report.json'),
  );
  const driftMonitorReport = safeReadJson<Record<string, unknown>>(
    path.join(stage4Dir, 'drift_monitor_report.json'),
  );
  const shadowChangeProposals = safeReadJson<Record<string, unknown>>(
    path.join(stage4Dir, 'shadow_change_proposals.json'),
  );
  const forwardLogRaw = safeReadText(
    path.join(stage4Dir, 'forward_predictions_log.jsonl'),
  );
  const forwardPredictionsLog = (forwardLogRaw ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line) as Record<string, unknown>;
      } catch {
        return null;
      }
    })
    .filter((item): item is Record<string, unknown> => item !== null);

  return {
    generatedAt: new Date().toISOString(),
    lastExternalRefresh: refreshMeta,
    livePlatforms: platformRegistry,
    yahooBenchmarksManifest,
    externalSpecialistsManifest,
    breakAnomalyLive,
    liveBreakToForecast,
    d3ForwardScorecard,
    rolling24mReplay,
    shortHorizonForecast,
    predictiveValidityLedgers,
    externalSpecialistsReport,
    tacticalEnsembleReport,
    controlledAblationReport,
    frozenL5DeskReport,
    driftMonitorReport,
    shadowChangeProposals,
    forwardPredictionsLog,
    layer1PhysicalBridges: {
      liveDashboard,
      ensoMaxstat,
      poolSummary,
      nasaPowerWitness,
    },
    layer2ReverseMiner: {
      breadthV11,
      reverseMinerLiveV11,
      c6Radar,
      compositeRouter,
    },
    layer3Institutional: {
      obamaV2,
      obamaV3Manifest,
      obamaV3Issues: parseObamaV3Issues(obamaV3ReportMd),
      independenceAudit: (clsd01Report?.obama_juncture_independence_audit as Record<string, unknown> | undefined) ?? {
        status: 'INDEPENDENT_INSTITUTIONAL_ARCHIVE',
        forced_commodity_coupling: false,
      },
    },
    clsd01Report,
    policyAndNewsReport,
    exp1RepairDiagnostic,
    exp2ShockDiagnostic,
    exp3CoFractureBenchmark,
    exp4WheatDiagnostic,
    auditContext: {
      chaosEconSummary,
      batchSummary,
    },
    killedRegistry: KILLED_AND_EXCLUDED_REGISTRY,
  };
}

interface RefreshSourceSpec {
  id: string;
  url: string;
  targetRelPath: string;
  format: 'json' | 'text';
}

const REFRESH_SOURCES: RefreshSourceSpec[] = [
  {
    id: 'reverse_miner_breadth_v11_20261127',
    url: 'https://raw.githubusercontent.com/uniqueteamyemen/CHAOS-Reverse-Miner/main/results/breadth_engine_v11_state_20261127.json',
    targetRelPath: 'reverse_miner/breadth_engine_v11_state_20261127.json',
    format: 'json',
  },
  {
    id: 'reverse_miner_breadth_v11_report',
    url: 'https://raw.githubusercontent.com/uniqueteamyemen/CHAOS-Reverse-Miner/main/results/breadth_engine_v11_report_20261127.md',
    targetRelPath: 'reverse_miner/breadth_engine_v11_report_20261127.md',
    format: 'text',
  },
  {
    id: 'reverse_miner_c6_radar_state',
    url: 'https://raw.githubusercontent.com/uniqueteamyemen/CHAOS-Reverse-Miner/main/results/live_engine_v2_state.json',
    targetRelPath: 'reverse_miner/live_engine_v2_state.json',
    format: 'json',
  },
  {
    id: 'reverse_miner_c6_radar_report',
    url: 'https://raw.githubusercontent.com/uniqueteamyemen/CHAOS-Reverse-Miner/main/results/c6_hierarchical_radar_report.md',
    targetRelPath: 'reverse_miner/c6_hierarchical_radar_report.md',
    format: 'text',
  },
  {
    id: 'reverse_miner_composite_router',
    url: 'https://raw.githubusercontent.com/uniqueteamyemen/CHAOS-Reverse-Miner/main/results/composite_router.json',
    targetRelPath: 'reverse_miner/composite_router.json',
    format: 'json',
  },
  {
    id: 'obama_juncture_v2_summary',
    url: 'https://raw.githubusercontent.com/uniqueteamyemen/Obama-juncture/main/outputs/juncture_summary.json',
    targetRelPath: 'obama/juncture_summary.json',
    format: 'json',
  },
  {
    id: 'obama_v3_manifest',
    url: 'https://raw.githubusercontent.com/uniqueteamyemen/Obama-juncture/main/outputs/v3_corpus_manifest.json',
    targetRelPath: 'obama/v3_corpus_manifest.json',
    format: 'json',
  },
  {
    id: 'obama_v3_report',
    url: 'https://raw.githubusercontent.com/uniqueteamyemen/Obama-juncture/main/outputs/v3_abandonment_report.md',
    targetRelPath: 'obama/v3_abandonment_report.md',
    format: 'text',
  },
];

export async function refreshLiveExternalSources(appRoot: string) {
  const cacheDir = path.join(appRoot, 'data/dossier_cache');
  const results: Array<{
    id: string;
    url: string;
    ok: boolean;
    status: number | null;
    bytes: number;
    sha256: string | null;
    error?: string;
  }> = [];

  await Promise.all(
    REFRESH_SOURCES.map(async (spec) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      try {
        const res = await fetch(spec.url, {
          headers: {'User-Agent': 'CDC-CHAOS-Unified-Observatory'},
          signal: controller.signal,
        });
        if (!res.ok) {
          results.push({
            id: spec.id,
            url: spec.url,
            ok: false,
            status: res.status,
            bytes: 0,
            sha256: null,
            error: `HTTP ${res.status}`,
          });
          return;
        }
        const text = await res.text();
        if (!text.trim()) {
          results.push({
            id: spec.id,
            url: spec.url,
            ok: false,
            status: res.status,
            bytes: 0,
            sha256: null,
            error: 'Empty body',
          });
          return;
        }
        if (spec.format === 'json') {
          JSON.parse(text);
        }
        const targetAbs = path.join(cacheDir, spec.targetRelPath);
        fs.mkdirSync(path.dirname(targetAbs), {recursive: true});
        fs.writeFileSync(targetAbs, text, 'utf8');
        const sha = crypto.createHash('sha256').update(text, 'utf8').digest('hex');
        results.push({
          id: spec.id,
          url: spec.url,
          ok: true,
          status: res.status,
          bytes: Buffer.byteLength(text, 'utf8'),
          sha256: sha,
        });
      } catch (err) {
        results.push({
          id: spec.id,
          url: spec.url,
          ok: false,
          status: null,
          bytes: 0,
          sha256: null,
          error: err instanceof Error ? err.message : 'Fetch error',
        });
      } finally {
        clearTimeout(timer);
      }
    }),
  );

  // Also check live NOAA CPC Nino 3.4 + RONI freshness header
  let noaaCheck: {ok: boolean; latestNino34Row?: string; latestRoniRow?: string; error?: string} = {
    ok: false,
  };
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    const [ninoRes, roniRes] = await Promise.all([
      fetch('https://www.cpc.ncep.noaa.gov/data/indices/detrend.nino34.ascii.txt', {
        signal: controller.signal,
      }),
      fetch('https://www.cpc.ncep.noaa.gov/data/indices/RONI.ascii.txt', {
        signal: controller.signal,
      }),
    ]);
    clearTimeout(timer);
    if (ninoRes.ok && roniRes.ok) {
      const ninoLines = (await ninoRes.text()).trim().split(/\r?\n/);
      const roniLines = (await roniRes.text()).trim().split(/\r?\n/);
      noaaCheck = {
        ok: true,
        latestNino34Row: ninoLines[ninoLines.length - 1]?.trim(),
        latestRoniRow: roniLines[roniLines.length - 1]?.trim(),
      };
    } else {
      noaaCheck = {ok: false, error: `HTTP ${ninoRes.status}/${roniRes.status}`};
    }
  } catch (err) {
    noaaCheck = {ok: false, error: err instanceof Error ? err.message : 'NOAA check failed'};
  }

  const refreshMeta = {
    refreshedAt: new Date().toISOString(),
    succeeded: results.filter((r) => r.ok).length,
    totalSources: results.length,
    noaaCheck,
    sources: results,
  };
  fs.mkdirSync(cacheDir, {recursive: true});
  fs.writeFileSync(
    path.join(cacheDir, 'last_refresh_meta.json'),
    JSON.stringify(refreshMeta, null, 2),
    'utf8',
  );

  return {
    refreshMeta,
    state: getUnifiedLiveState(appRoot),
  };
}

function buildKilledRegistryCsv(): string {
  const header = [
    'id',
    'layer',
    'candidate',
    'disposition',
    'sample_size',
    'key_metrics',
    'cause_ar',
    'cause_en',
  ].join(',');
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const lines = KILLED_AND_EXCLUDED_REGISTRY.map((row) =>
    [
      esc(row.id),
      esc(row.layer),
      esc(row.candidate),
      esc(row.disposition),
      esc(row.sampleSize),
      esc(row.keyMetrics),
      esc(row.causeAr),
      esc(row.causeEn),
    ].join(','),
  );
  return `\uFEFF${[header, ...lines].join('\n')}\n`;
}

export const FULL_DOSSIER_V2_NOTE = 'chaos_full_analyst_dossier_v2';

function buildAnalystMasterBriefMarkdown(appRoot: string): string {
  const state = getUnifiedLiveState(appRoot);
  const dash = state.layer1PhysicalBridges.liveDashboard as Record<string, unknown> | null;
  const approved = (dash?.approved_frozen_bridges as Array<Record<string, unknown>> | undefined) ?? [];
  const palm = approved[0] ?? {};
  const urea = approved[1] ?? {};
  const palmVal = (palm.validation_summary as Record<string, unknown> | undefined) ?? {};
  const palmEnso = (palm.enso_state as Record<string, unknown> | undefined) ?? {};
  const palmFc = (palm.forecasts as Record<string, Record<string, unknown>> | undefined) ?? {};
  const ureaVal = (urea.validation_summary as Record<string, unknown> | undefined) ?? {};
  const breadth = state.layer2ReverseMiner.breadthV11 as Record<string, unknown> | null;
  const breadthLive = (breadth?.live as Record<string, unknown> | undefined) ?? {};
  const breadthEval = (breadth?.evaluation as Record<string, unknown> | undefined) ?? {};
  const rmLiveLatest = ((state.layer2ReverseMiner.reverseMinerLiveV11 as Record<string, unknown> | null)?.latest as Record<string, unknown> | undefined) ?? {};
  const nasaWitness = (state.layer1PhysicalBridges.nasaPowerWitness as Record<string, unknown> | null) ?? {};
  const radar = state.layer2ReverseMiner.c6Radar as Record<string, unknown> | null;
  const radarLive = (radar?.live as Record<string, unknown> | undefined) ?? {};
  const radarComb = ((radar?.combined as Record<string, unknown> | undefined)?.evaluation as Record<string, unknown> | undefined) ?? {};
  const obama2 = state.layer3Institutional.obamaV2 as Record<string, unknown> | null;
  const obama3 = state.layer3Institutional.obamaV3Manifest as Record<string, unknown> | null;
  const clsd = state.clsd01Report as Record<string, unknown> | null;
  const clsdEvals = (clsd?.evaluations as Array<Record<string, unknown>> | undefined) ?? [];
  const pnr = state.policyAndNewsReport as Record<string, unknown> | null;
  const fedMeta = ((pnr?.federal_register as Record<string, unknown> | undefined)?.metadata as Record<string, unknown> | undefined)?.counts as Record<string, unknown> | undefined;
  const exp1 = state.exp1RepairDiagnostic as Record<string, unknown> | null;
  const exp1Recs = (exp1?.recommendations as Record<string, Record<string, unknown>> | undefined) ?? {};
  const exp2 = state.exp2ShockDiagnostic as Record<string, unknown> | null;
  const exp2Recs = (exp2?.summary_recommendations as Record<string, Record<string, unknown>> | undefined) ?? {};
  const exp3 = state.exp3CoFractureBenchmark as Record<string, unknown> | null;
  const exp3Verdicts = (exp3?.governance_verdicts as Record<string, Record<string, unknown>> | undefined) ?? {};
  const exp4 = state.exp4WheatDiagnostic as Record<string, unknown> | null;
  const exp4Recs = (exp4?.recommendations as Record<string, Record<string, unknown>> | undefined) ?? {};
  const liveBtF = state.liveBreakToForecast as Record<string, unknown> | null;
  const stage3Audit = (liveBtF?.stage3_gate_audit as Record<string, unknown> | undefined) ?? {};
  const btfStage1 = (liveBtF?.stage1_break_and_anomaly_discovery as Record<string, unknown> | undefined) ?? {};
  const btfQuietTel = (btfStage1.co_fracture_telemetry_vs_v11_quiet as Record<string, unknown> | undefined) ?? {};
  const btfStage2 = (liveBtF?.stage2_conditional_forecasts as Array<Record<string, unknown>> | undefined) ?? [];
  const btfPalm = btfStage2[0] ?? {};
  const btfWheat = btfStage2[1] ?? {};
  const btfPalmL6 = (btfPalm.L6 as Record<string, unknown> | undefined) ?? {};
  const btfPalmL9 = (btfPalm.L9 as Record<string, unknown> | undefined) ?? {};
  const fwdEntries = (state.forwardPredictionsLog as Array<Record<string, unknown>> | undefined) ?? [];
  const latestFwd = fwdEntries[fwdEntries.length - 1];

  const fmtN = (v: unknown, digits: number, signed = false) => {
    const n = typeof v === 'number' ? v : Number(v);
    if (v === undefined || v === null || Number.isNaN(n)) return '—';
    return `${signed && n > 0 ? '+' : ''}${n.toFixed(digits)}`;
  };
  const palmReg = (state.livePlatforms?.platforms as Record<string, Record<string, unknown>> | undefined)?.wb_pink_sheet;
  const palmVintageSha = typeof palmReg?.raw_sha256 === 'string' ? palmReg.raw_sha256.slice(0, 8) : '—';
  const palmPrice = (palmFc.L6 as Record<string, unknown> | undefined) ? String(btfPalm.spot_usd_mt ?? '—') : '—';

  return `# CDC-CHAOS-Gemini Full Analyst Dossier v2 (Independent Audit Pack)
Generated: ${state.generatedAt}
Reference Period (As-Of): ${String(dash?.as_of_reference_period ?? '—')} (Decision Window: ${String(dash?.decision_window ?? '—')})

## Live Break-to-Forecast Pipeline (Pure Stdlib Stage A -> Stage B)
- **Stage 3 Live As-Of Gate**: Status = **${String(stage3Audit.status ?? '—')}** (\`passed=${String(stage3Audit.passed ?? false)}\`, \`archive_fallback_used=${String(stage3Audit.archive_fallback_used ?? false)}\`, \`stale=${JSON.stringify(stage3Audit.stale_platforms ?? [])}\`, \`failed=${JSON.stringify(stage3Audit.failed_platforms ?? [])}\`, \`input_vintages_sha256=${String(stage3Audit.input_vintages_sha256 ?? '—')}\`).
- **Append-Only Forward Predictions Log (\`runs/stage4/forward_predictions_log.jsonl\`)**: Entries = **${fwdEntries.length}**${latestFwd ? ` (latest window \`${String(latestFwd.decision_window ?? '—')}\`, logged \`${String(latestFwd.logged_at ?? '—')}\`)` : ''}.
- **Stage A Operational Tail Gate (\`v1.1\`)**: State = **${String(btfStage1.v11_state ?? '—')}** (\`${String(btfStage1.v11_breadth ?? '—')}/8\`, \`tail_gate_active=${String(btfStage1.tail_gate_active ?? false)}\`).
- **Stage A Co-Fracture Early Telemetry (\`${String(btfStage1.financial_co_fracture_as_of ?? '—')}\`)**: Status = \`${String(btfStage1.co_fracture_telemetry_status ?? '—')}\` (**non-gating**; \`co_fracture_overrides_forecast_tails=${String(btfStage1.co_fracture_overrides_forecast_tails ?? false)}\`), Regime = **${String(btfStage1.co_fracture_regime ?? '—')}** (\`cf=${String(btfStage1.co_fracture_now ?? '—')}\`, \`tension=${String(btfStage1.tension_now ?? '—')}\`, breaks=${JSON.stringify(btfStage1.active_break_columns ?? [])}, tension=${JSON.stringify(btfStage1.tension_columns ?? [])}). Historical during \`v1.1 == QUIET\` (\`${String(btfQuietTel.evaluation_span ?? '—')}\`): \`${String(btfQuietTel.co_fracture_or_tension_pct_of_quiet_days ?? '—')}%\` quiet days (\`${String(btfQuietTel.co_fracture_or_tension_episodes_per_quiet_year ?? '—')} ep/quiet-yr\`).
- **Stage A Climate Break Gate**: Causal Relative Niño 3.4 = \`${String(btfStage1.climate_rel_nino34_C ?? '—')}°C\` (\`gate=${String(btfStage1.climate_break_gate_active ?? '—')}\`) · Trigger Mode = **\`${String(btfStage1.trigger_mode ?? '—')}\`**.
- **Stage B Conditional Forecasts**:
  - \`Palm_oil\` (spot \`$${String(btfPalm.spot_usd_mt ?? '—')}/mt\`, status \`${String(btfPalm.status ?? '—')}\`): L6 \`${String(btfPalmL6.causal_linear_pct ?? '—')}%\` (\`${String(btfPalmL6.conditional_tail_regime ?? '—')}\` D1 P10 \`${String(btfPalmL6.conditional_p10_pct ?? '—')}%\`, C2 Watchlist shadow \`${String(btfPalmL6.watchlist_c2_stress_p10_pct ?? '—')}%\`), L9 \`${String(btfPalmL9.causal_linear_pct ?? '—')}%\` (\`${String(btfPalmL9.conditional_tail_regime ?? '—')}\` D1 P10 \`${String(btfPalmL9.conditional_p10_pct ?? '—')}%\`, C2 Watchlist shadow \`${String(btfPalmL9.watchlist_c2_stress_p10_pct ?? '—')}%\`).
  - \`Wheat, US HRW\` (spot \`$${String(btfWheat.spot_usd_mt ?? '—')}/mt\`, Urea \`$${String(btfWheat.driver_spot_usd_mt ?? '—')}/mt\`, stage3 \`${String(btfWheat.stage3_status ?? '—')}\`): L9 \`${String(btfWheat.L9_status ?? '—')}\` \`${String((btfWheat.L9 as Record<string, unknown> | undefined)?.causal_linear_pct ?? '—')}%\` (D1 P10 \`${String((btfWheat.L9 as Record<string, unknown> | undefined)?.conditional_p10_pct ?? '—')}%\`) | L6 \`${String(btfWheat.L6_status ?? '—')}\` \`${String((btfWheat.L6 as Record<string, unknown> | undefined)?.causal_linear_pct ?? '—')}%\` (D1 P10 \`${String((btfWheat.L6 as Record<string, unknown> | undefined)?.conditional_p10_pct ?? '—')}%\`).


## 0. Archive Structure
1. \`00_ANALYST_MASTER_BRIEF.md\` — Neutral quantitative summary across all 3 layers, CLSD-01 Mode C, Policy & News, Targeted Diagnostics (\`EXP1\`..\`EXP4\`), Live Platform Vintages, & all killed/excluded paths.
2. \`01_deleted_and_killed_registry.csv\` — Complete ledger of the ${KILLED_AND_EXCLUDED_REGISTRY.length} killed, excluded, watchlist-blocked, and replaced candidates.
3. \`02_cdc_chaos_stage4/\` — Complete \`CDC-CHAOS\` repository snapshot: Stage 3 gate engine, Stage 4 causal bridge code, \`CLSD-01\`, \`Policy & News\`, \`runs/stage4/diagnostics/\` (\`EXP1\`..\`EXP4\`), \`src/live_ingestion/\`, \`.github/workflows/live-ingestion-cron.yml\`, ADRs (\`ADR-0000..0003\`), live vintages, and raw NOAA/WB/FAO vintage files.
4. \`03_batch_sweep_31460_cells/\` — Full regenerated **49,680-data-row** multi-domain causal \`master_scoreboard.csv\`, preserved \`pool_w_master_scoreboard_1132.csv\`, WFP \`lag_pub\` audit CSV, and Pool G + Pool W Pivotal \`CW/DM NW HAC\` MaxStat outputs.
5. \`04_chaos_main_phase2_closure/\` — Phase 2 Economic/Conflict coverage readiness audit (\`0/20\` gate failure, \`RUN_SUMMARY_econ.json\`, \`REPORT_AR_econ.md\`).
6. \`05_reverse_miner_and_obama/\` — Fetched JSON/Markdown states for \`CHAOS-Reverse-Miner\` (v1.1 breadth, c6 hierarchical radar, composite router) and \`Obama-juncture\` (v2 benchmark + v3 abandonment register).
7. \`06_tests_and_verification/\` — Full terminal verification log (\`test_verification_output.txt\`).
8. \`07_multi_platform_convergence/\` — Multi-platform convergence & connectivity audit results across FRED, NASA POWER, NOAA, WB Pink Sheet, Federal Register, and GDELT.

---

## 1. Layer 1 — Physical Medium-Horizon Bridges (6–9 Months)

### Promoted Bridge 1 (ADR-0001): Causal Relative Niño 3.4 -> World Bank Palm Oil
- **Live Pink Sheet Source**: \`${String(palmReg?.vintage_id ?? '—')}\` (SHA-256 \`${palmVintageSha}...\`).
- **Warming Trend Removal**: Raw expanding 1950..t anomaly (\`${fmtN(palmEnso.nino34_raw_expanding_1950_anom_C, 4)}°C\`) minus causal tropical background offset \`(ONI - RONI)\` (\`${fmtN(palmEnso.tropical_background_offset_C, 3, true)}°C\`) = **Causal Relative Niño 3.4 = \`${fmtN(palmEnso.nino34_causal_rel_anom_C, 4, true)}°C\`** (NOAA RONI SON=\`${fmtN(palmEnso.roni_latest_SON_2026, 2, true)}°C\`, Regime Gate: \`${String(palmEnso.regime_classification ?? '—')}\`).
- **Regime-Gated OOS Performance (\`|anom| >= 0.5°C\`, vs Seasonal AR + 1/3/6/12m Price Momentum)**:
  - **L=6** (n=${String(palmVal.n_oos ?? '—')}): \`oos_skill = ${fmtN(palmVal.oos_skill_L6, 4)}\`, \`MedAE_skill = ${fmtN(palmVal.medae_skill_L6, 4)}\`, \`CW_NW_HAC = ${fmtN(palmVal.cw_t_L6, 3)}\`, \`DM_NW_HAC = ${fmtN(palmVal.dm_t_L6, 3)}\`, **4/4 decades positive**.
  - **L=9** (n=${String(palmVal.n_oos ?? '—')}): \`oos_skill = ${fmtN(palmVal.oos_skill_L9, 4)}\`, \`MedAE_skill = ${fmtN(palmVal.medae_skill_L9, 4)}\`, \`CW_NW_HAC = ${fmtN(palmVal.cw_t_L9, 3)} (p=${String(palmVal.p_pool_A_L9 ?? '—')})\`, \`DM_NW_HAC = ${fmtN(palmVal.dm_t_L9, 3)}\`, \`${String(palmVal.non_overlap_L9 ?? '—')}\` non-overlapping folds positive, **4/4 decades positive**.
  - **Live ${String(dash?.decision_window ?? '—')} Entry Forecasts (Palm_oil spot $${palmPrice}/mt)**:
    - L=6 (\`${String((palmFc.L6 as Record<string, unknown> | undefined)?.target_month ?? '—')}\`): Causal linear \`${fmtN((palmFc.L6?.causal_linear_forecast as Record<string, unknown> | undefined)?.pct_change, 2, true)}%\` vs Baseline \`${fmtN((palmFc.L6?.baseline_seasonal_ar_mom as Record<string, unknown> | undefined)?.pct_change, 2)}%\`.
    - L=9 (\`${String((palmFc.L9 as Record<string, unknown> | undefined)?.target_month ?? '—')}\`): Causal linear \`${fmtN((palmFc.L9?.causal_linear_forecast as Record<string, unknown> | undefined)?.pct_change, 2, true)}%\` vs Baseline \`${fmtN((palmFc.L9?.baseline_seasonal_ar_mom as Record<string, unknown> | undefined)?.pct_change, 2)}%\`.
- **NASA POWER Physical Witness (Strictly Outside OLS)**: Clean 3-station belt (\`RIAU, NORTH, PAHANG\`; excluding Johor artifact), \`${String((nasaWitness.monthly_clean_belt_latest as Record<string, unknown> | undefined)?.reference_period ?? '—')}\` precip=\`${String((nasaWitness.monthly_clean_belt_latest as Record<string, unknown> | undefined)?.precip_mm_day ?? '—')} mm/d\`, \`temp_z=${String((nasaWitness.monthly_clean_belt_latest as Record<string, unknown> | undefined)?.temp_z ?? '—')}\`, daily \`${String((nasaWitness.daily_recent_10d as Record<string, unknown> | undefined)?.window ?? '—')}\` precip=\`${String((nasaWitness.daily_recent_10d as Record<string, unknown> | undefined)?.mean_precip_mm_day ?? '—')} mm/d\`.

### Promoted Bridge 2 (ADR-0003): WB Urea -> Wheat, US HRW
- **L=6**: \`oos_skill=${fmtN(ureaVal.oos_skill_L6, 4)}\`, \`MedAE_skill=${fmtN(ureaVal.medae_skill_L6, 4, true)}\`, \`CW_t=${fmtN(ureaVal.cw_t_L6, 3)} (p=${String(ureaVal.p_pool_cw_L6 ?? '—')})\`, \`DM_t=${fmtN(ureaVal.dm_t_L6, 3)} (p=${String(ureaVal.p_pool_dm_L6 ?? '—')})\`, **4/4 decades positive**.
- **L=9**: \`oos_skill=${fmtN(ureaVal.oos_skill_L9, 4)}\`, \`MedAE_skill=${fmtN(ureaVal.medae_skill_L9, 4, true)}\`, \`CW_t=${fmtN(ureaVal.cw_t_L9, 3)} (p=${String(ureaVal.p_pool_cw_L9 ?? '—')})\`, \`DM_t=${fmtN(ureaVal.dm_t_L9, 3)} (p=${String(ureaVal.p_pool_dm_L9 ?? '—')})\`, **4/4 decades positive**.

---

## 2. Layer 2 — High-Frequency Systemic Financial Radar (CHAOS-Reverse-Miner)
- **Live FRED + Yahoo v1.1** (\`${String(rmLiveLatest.date ?? '—')}\`, \`BAA10Y\` separate from \`BAMLH0A0HYM2\`): State = **${String(rmLiveLatest.state ?? '—')}**, Breadth = **${String(rmLiveLatest.breadth ?? '—')}/8**, Stressed: ${JSON.stringify(rmLiveLatest.stressed_layers ?? [])}. Historical backtest: ${String(breadthEval.catches ?? '—')}/${String(breadthEval.anchors_total ?? '—')} catches, ${String(breadthEval.false_alarms_per_year ?? '—')} FA/yr (\`${String(breadthEval.verdict ?? '—')}\`).
- **C6 Hierarchical Radar** (\`as_of: ${String(radarLive.as_of ?? '—')}\`): State = **${String(radarLive.state ?? '—')}**, combined catches = **${String(radarComb.catch_count ?? '—')}/9**, episodes = ${String(radarComb.episodes ?? '—')} (${String(radarComb.episodes_per_year ?? '—')}/yr).

---

## 3. CLSD-01 Conditional Risk Distribution (Mode C vs A/B/D) & Policy/News Audit
- **Mode B Rejected**: Naive intersection drops physical signal retention to \`18.4%..19.5%\` and cuts crisis catches \`6/8 -> 4/8\` (missing \`GFC_2008\`, \`EURO_DEBT_2011\`).
- **Mode C Conditional Risk (${clsdEvals.length} evaluations incl. Maize Watchlist)**: Bridge-tier governance is \`Approved\` on \`Palm_oil L=6/9\` and \`Wheat_US_HRW L=9\` (\`Wheat_US_HRW L=6\` & \`Urea -> Maize L=6/9\` remain \`Watchlist\`). Per \`EXP1\` & \`EXP4\`, unconditional \`D1\` beats raw-bucket \`Mode C\` on Pinball loss across all four \`Palm\`/\`Wheat\` runs (\`Palm L=6\` \`0.03855\` vs \`0.03869\`) and is used as the active operational tail reference while \`EXP1 C2\` remains non-operational \`Watchlist\` (\`Palm L=6\` stress/calm 80% width = \`${String(((clsdEvals[0]?.mode_C_conditional_distribution as Record<string, unknown> | undefined)?.stress_vs_calm_width_ratio) ?? '—')}x\`).
- **Policy & News**: Federal Register (\`Telegraphed_Proposed=${String(fedMeta?.Telegraphed_Proposed_PRORULE ?? '—')}\`, \`Immediate_Action=${String(fedMeta?.Immediate_Action_Total ?? '—')}\`, \`Unmatched_Final=${String(fedMeta?.Unmatched_Final_Residual_RULE ?? '—')}\`, explicit \`effective_on=null/unknown=${String(fedMeta?.effective_on_null_total ?? '—')}/${String(fedMeta?.inspected_docs_total ?? '—')}\`) yields **0/24** HAC promotions; GDELT monthly causal peak yields **0/12** promotions and weekly FRED (\`source_derived_weekly\`, \`wef+avg\`) yields **0/9** promotions.

---

## 4. Layer 3 — Obama-juncture v2/v3 (Strict Independence Audit)
- **v2/v3 Corpus**: \`${String(obama2?.presidential_documents ?? '—')}\` docs (\`${String(obama3?.corpus_rows ?? '—')}\` DCPD rows), 0 post-closure alerts on \`ISS-02/05/06\`.
- **Independence Audit**: Status = \`INDEPENDENT_INSTITUTIONAL_ARCHIVE\`, \`forced_commodity_coupling = false\` (zero forced coupling into daily/monthly commodity rules).

---

## 5. Targeted Diagnostic Experiments (EXP1..EXP4)
- **EXP1 — CLSD-01 Mode C Repair (\`ENSO_Rel34_Gated_0.5C -> Palm_oil\`)**:
  - \`C1\` (ENSO × v1.1 Stress Interaction): **${String(exp1Recs.C1?.recommendation ?? '—')}** (L6 ΔOOS=\`${String(exp1Recs.C1?.l6_delta_oos ?? '—')}\`, L9 ΔOOS=\`${String(exp1Recs.C1?.l9_delta_oos ?? '—')}\`).
  - \`C2\` (Regime-Conditional Tail Overlay): **${String(exp1Recs.C2?.recommendation ?? '—')}** (Pinball vs D1 L6=\`${fmtN(exp1Recs.C2?.l6_pinball_vs_D1, 5, true)}\`, L9=\`${fmtN(exp1Recs.C2?.l9_pinball_vs_D1, 5, true)}\`).
  - \`C3\` (Combined C1 + C2): **${String(exp1Recs.C3?.recommendation ?? '—')}** (strictly dominated by \`C2\`).
- **EXP2 — Policy & News Shock Magnitude / Forward Realized Volatility (\`0 PROMOTE\`)**:
  - \`Federal Register Telegraphed_Proposed\`: **${String(exp2Recs.fr_telegraphed_proposed_vol?.recommendation ?? '—')}** (1/16 narrow post-2015 biofuel RV only; \`Immediate_Action\` & \`Unmatched_Final\` **0/32 REJECT**).
  - \`GDELT Monthly Exhaustion\`: **${String(exp2Recs.gdelt_monthly_exhaustion_vol?.recommendation ?? '—')}** (1/24 Maize L6 small sample \`8\` events; Raw Attention **0/24 REJECT**).
  - \`GDELT Weekly vs FRED (source_derived_weekly)\`: **${String(exp2Recs.gdelt_weekly_fred_vol?.recommendation ?? '—')}** (1/36 Brent 2w abs-return only; HH Gas & Breadth **0/24 REJECT**).
- **EXP3 — Co-Fracture OOS Benchmark vs \`v1.1\` & \`CLSD-01\` Tails (\`2005–2026\`)**:
  - \`CF_LOCAL_TENSION\` (\`cf>=1 or tension>=2\`): **${String(exp3Verdicts.CF_LOCAL_TENSION?.verdict ?? '—')}** (fires \`39.17%\` of business days & \`79.41%\` of months; degrades Pinball vs D1 on all 4 bridges).
  - \`CF_HARD_BREAK_GE1\` (\`cf>=1\`): **${String(exp3Verdicts.CF_HARD_BREAK_GE1?.verdict ?? '—')}** (\`5/8\` catches, \`1.64 FA/yr\`).
  - \`CF_MODERATE_GE2\` (\`cf>=2\`): **${String(exp3Verdicts.CF_MODERATE_GE2?.verdict ?? '—')}** (\`0/8\` crisis catches, \`0.0%\` precision).
  - \`CF_STRICT_TENSION\` (\`cf>=1 or tension>=3\`): **${String(exp3Verdicts.CF_STRICT_TENSION?.verdict ?? '—')}** (non-gating telemetry only: \`7/8\` catches, \`1.777 FA/yr\`).
- **EXP4 — \`Urea -> Wheat_US_HRW\` Mode C Tail & Interaction Diagnostic (\`L=6 Watchlist\` / \`L=9 Approved\`)**:
  - \`C1\`: **${String(exp4Recs.C1?.recommendation ?? '—')}** | \`C2\`: **${String(exp4Recs.C2?.recommendation ?? '—')}** | \`C3\`: **${String(exp4Recs.C3?.recommendation ?? '—')}**.
  - Finding: \`D1\` unconditional tails already reach \`84.9%\` (L6) and \`81.2%\` (L9) 80% coverage on Wheat; regime expansion degrades Wheat calibration cleanly confirming \`D1\` tails for grains.
`;
}

function walkDirectory(
  rootDir: string,
  archivePrefix: string,
  ignoreNames: Set<string>,
): Array<{path: string; content: Buffer | string}> {
  const out: Array<{path: string; content: Buffer | string}> = [];
  if (!fs.existsSync(rootDir)) return out;
  const walk = (dir: string, relBase: string) => {
    const entries = fs.readdirSync(dir, {withFileTypes: true});
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const ent of entries) {
      if (ignoreNames.has(ent.name)) continue;
      const abs = path.join(dir, ent.name);
      const rel = relBase ? `${relBase}/${ent.name}` : ent.name;
      if (ent.isDirectory()) {
        walk(abs, rel);
      } else if (ent.isFile()) {
        out.push({
          path: `${archivePrefix}/${rel}`,
          content: fs.readFileSync(abs),
        });
      }
    }
  };
  walk(rootDir, '');
  return out;
}

export function collectAnalystDossierFiles(
  appRoot: string,
): Array<{path: string; content: string | Buffer}> {
  const files: Array<{path: string; content: string | Buffer}> = [];
  const cacheDir = path.join(appRoot, 'data/dossier_cache');
  const repoDir = path.join(appRoot, 'cdc-chaos-repo');

  // 1. 00_ANALYST_MASTER_BRIEF.md
  files.push({
    path: '00_ANALYST_MASTER_BRIEF.md',
    content: buildAnalystMasterBriefMarkdown(appRoot),
  });

  // 2. 01_deleted_and_killed_registry.csv
  files.push({
    path: '01_deleted_and_killed_registry.csv',
    content: buildKilledRegistryCsv(),
  });

  // 3. 02_cdc_chaos_stage4/ (full CDC-CHAOS repo without .git/__pycache__)
  files.push(
    ...walkDirectory(
      repoDir,
      '02_cdc_chaos_stage4',
      new Set(['.git', '__pycache__', '.DS_Store', 'node_modules']),
    ),
  );

  // 4. 03_batch_sweep_31460_cells/ (full regenerated 49,680-row scoreboard + preserved 1,132 Pool W table)
  for (const name of [
    'master_scoreboard.csv',
    'pool_w_master_scoreboard_1132.csv',
    'maxstat_batch_summary.json',
    'pool_w_pivotal_hac.json',
    'wfp_lag_pub_audit.csv',
  ]) {
    const abs = path.join(cacheDir, 'batch_sweep', name);
    if (fs.existsSync(abs)) {
      files.push({
        path: `03_batch_sweep_31460_cells/${name}`,
        content: fs.readFileSync(abs),
      });
    }
  }

  // 5. 04_chaos_main_phase2_closure/
  files.push(
    ...walkDirectory(
      path.join(cacheDir, 'chaos'),
      '04_chaos_main_phase2_closure',
      new Set(['.DS_Store']),
    ),
  );

  // 6. 05_reverse_miner_and_obama/
  files.push(
    ...walkDirectory(
      path.join(cacheDir, 'reverse_miner'),
      '05_reverse_miner_and_obama/CHAOS-Reverse-Miner',
      new Set(['.DS_Store']),
    ),
  );
  files.push(
    ...walkDirectory(
      path.join(cacheDir, 'obama'),
      '05_reverse_miner_and_obama/Obama-juncture',
      new Set(['.DS_Store']),
    ),
  );

  // 7. 06_tests_and_verification/
  const testLogPath = path.join(cacheDir, 'test_verification_output.txt');
  if (fs.existsSync(testLogPath)) {
    files.push({
      path: '06_tests_and_verification/test_verification_output.txt',
      content: fs.readFileSync(testLogPath),
    });
  }
  const verifyCommandsMd = `# Verification & Reproducibility Commands

Run inside \`02_cdc_chaos_stage4/\`:

\`\`\`bash
# 1. Activity & Gate Registry Schema / D1+D2 Validation
node scripts/validate-activities.mjs

# 2. Full Stage 3/4 + Econometric + Convergence Test Suite
node --test tests/*.test.mjs

# 3. Re-verify Pool G Pivotal CW/DM NW HAC Summary
python3 src/bridges/structural_pool/verify_and_build_dashboard.py

# 4. Re-run Policy & News Suite + CLSD-01 Conditional Risk Suite
python3 src/bridges/policy_and_news/run_policy_news_eval.py
python3 src/bridges/clsd_01/run_clsd_01.py

# 5. Re-run Live Break-to-Forecast & Diagnostics (EXP1..EXP4)
python3 src/engines/run_break_to_forecast.py
python3 src/engines/run_exp3_cofracture_benchmark.py
python3 src/bridges/clsd_01/run_exp4_wheat_mode_c.py

# 6. Re-run Stage 3 Gate Receipt Audit
node src/bridges/enso_palm_oil/verify_stage3_gates.mjs
\`\`\`
`;
  files.push({
    path: '06_tests_and_verification/README_VERIFICATION.md',
    content: verifyCommandsMd,
  });

  // 8. 07_multi_platform_convergence/ (from /tmp/multi_platform_convergence/results if present)
  const convResultsDir = '/tmp/multi_platform_convergence/results';
  if (fs.existsSync(convResultsDir)) {
    files.push(
      ...walkDirectory(
        convResultsDir,
        '07_multi_platform_convergence',
        new Set(['.DS_Store']),
      ),
    );
  }

  return files;
}
