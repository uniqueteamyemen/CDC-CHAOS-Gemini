import {
  CheckCircle2,
  Clock,
  Download,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  type ExternalSpecialistsReport,
  type PredictiveValidityLedgersPayload,
  type Rolling24mReplayPayload,
  type ShortHorizonForecastPayload,
  SpecialistsAndValidityPanel,
} from './SpecialistsAndValidityPanel.tsx';
import {
  type TacticalEnsembleReport,
  TacticalEnsemblePanel,
} from './TacticalEnsemblePanel.tsx';
import {
  type ControlledAblationReport,
  ControlledAblationPanel,
} from './ControlledAblationPanel.tsx';
import {
  type FrozenL5DeskReport,
  FrozenL5DeskPanel,
} from './FrozenL5DeskPanel.tsx';
import {
  DriftMonitorPanel,
  type DriftMonitorReport,
} from './DriftMonitorPanel.tsx';
import {
  type ExternalSpecialistsManifest,
  LiveDataHealthBar,
  type LivePlatformsPayload,
  type YahooBenchmarksManifest,
} from './LiveDataHealthBar.tsx';
import {NearTermCheckpointsBar} from './NearTermCheckpointsBar.tsx';

interface HorizonForecastDetail {
  target_month?: string;
  governance_note?: string;
  baseline_pct?: number;
  causal_linear_pct?: number;
  prob_up?: number;
  analog_median_pct?: number;
  analog_iqr_p25_pct?: number;
  analog_iqr_p75_pct?: number;
  conditional_tail_regime?: string;
  tail_basis?: string;
  conditional_p10_pct?: number;
  conditional_p90_pct?: number;
  watchlist_c2_stress_p10_pct?: number;
  watchlist_c2_stress_p90_pct?: number;
  watchlist_c2_status?: string;
  c2_tail_status?: string;
  d1_baseline_p10_pct?: number;
  d1_baseline_p90_pct?: number;
}

interface Stage2BridgeForecast {
  bridge_id?: string;
  target?: string;
  driver_spot_usd_mt?: number;
  spot_usd_mt?: number;
  status?: string;
  stage3_status?: string;
  gate_trigger?: string;
  L9_status?: string;
  L6_status?: string;
  L6?: HorizonForecastDetail;
  L9?: HorizonForecastDetail;
}

interface ScorecardBucketSummary {
  total_evaluations?: number;
  matured_count?: number;
  pending_count?: number;
  next_maturation_month?: string | null;
  mean_causal_abs_err_pct?: number | null;
  mean_baseline_abs_err_pct?: number | null;
  mae_skill_vs_baseline_pct?: number | null;
  directional_accuracy_pct?: number | null;
  mean_brier_prob_up?: number | null;
  d1_p10_p90_coverage_pct?: number | null;
}

interface D3EvaluationRow {
  decision_window?: string;
  as_of_reference_period?: string;
  logged_at?: string;
  input_vintages_sha256?: string;
  bridge_id?: string;
  commodity?: string;
  horizon?: string;
  governance_tier?: string;
  bridge_status?: string;
  target_month?: string;
  spot_usd_mt?: number;
  projected_price_usd_mt?: number;
  baseline_pct?: number;
  causal_linear_pct?: number;
  prob_up?: number;
  conditional_p10_pct?: number | null;
  conditional_p90_pct?: number | null;
  maturation_status?: string;
  months_remaining?: number | null;
  actual_price_usd_mt?: number | null;
  actual_pct?: number | null;
  causal_abs_err_pct?: number | null;
  baseline_abs_err_pct?: number | null;
  beat_baseline_mae?: boolean | null;
  direction_correct?: boolean | null;
  brier_prob_up?: number | null;
  in_d1_p10_p90?: boolean | null;
}

interface D3ForwardScorecard {
  schema_version?: string;
  generated_at?: string;
  governance_adr?: string;
  is_imputed?: boolean;
  d3_status?: string;
  clean_log_records_count?: number;
  quarantined_records_count?: number;
  observed_actuals_source?: {
    source_kind?: string;
    vintage_id?: string;
    raw_sha256?: string;
    published_at?: string;
    ingested_at?: string;
    latest_observed_ym?: string;
  };
  summary?: {
    approved_horizons?: ScorecardBucketSummary;
    watchlist_horizons?: ScorecardBucketSummary;
    by_bridge_horizon?: Record<string, ScorecardBucketSummary>;
  };
  evaluations?: D3EvaluationRow[];
}

interface ForwardLogEntry {
  logged_at?: string;
  as_of_reference_period?: string;
  decision_window?: string;
  input_vintages_sha256?: string;
  stage3_gate_passed?: boolean;
  archive_fallback_used?: boolean;
  trigger_mode?: string;
  v11_state?: string;
  v11_breadth?: number;
  climate_rel_nino34_C?: number;
  live_sources_used?: Record<
    string,
    {
      vintage_id?: string;
      raw_sha256?: string;
      published_at?: string;
      ingested_at?: string;
    }
  >;
  palm_oil?: {
    spot_usd_mt?: number;
    L6?: {target_month?: string; causal_linear_pct?: number; baseline_pct?: number};
    L9?: {target_month?: string; causal_linear_pct?: number; baseline_pct?: number};
  };
  wheat_us_hrw?: {
    spot_usd_mt?: number;
    driver_spot_usd_mt?: number;
    L6_status?: string;
    L9_status?: string;
    L6?: {target_month?: string; causal_linear_pct?: number; baseline_pct?: number};
    L9?: {target_month?: string; causal_linear_pct?: number; baseline_pct?: number};
  };
}

interface ApprovedValidationSummary {
  n_oos?: number;
  oos_range?: string;
  oos_skill_L6?: number;
  medae_skill_L6?: number;
  cw_t_L6?: number;
  dm_t_L6?: number;
  oos_skill_L9?: number;
  medae_skill_L9?: number;
  cw_t_L9?: number;
  dm_t_L9?: number;
  non_overlap_L6?: string;
  non_overlap_L9?: string;
  decades_L6?: Record<string, number>;
  decades_L9?: Record<string, number>;
}

interface LiveDashboardBridge {
  adr_id?: string;
  bridge_id?: string;
  title_ar?: string;
  status?: string;
  validation_summary?: ApprovedValidationSummary;
  tail_extrapolation_safeguard?: string;
}

interface ForecastsApiPayload {
  generatedAt?: string;
  livePlatforms?: LivePlatformsPayload | null;
  yahooBenchmarksManifest?: YahooBenchmarksManifest | null;
  externalSpecialistsManifest?: ExternalSpecialistsManifest | null;
  lastExternalRefresh?: {
    refreshedAt?: string;
    succeeded?: number;
    totalSources?: number;
  } | null;
  liveBreakToForecast?: {
    generated_at?: string;
    as_of_reference_period?: string;
    decision_window?: string;
    is_imputed?: boolean;
    stage3_gate_audit?: {
      passed?: boolean;
      status?: string;
      decision_time?: string;
      archive_fallback_used?: boolean;
      stale_platforms?: string[];
      failed_platforms?: string[];
      input_vintages_sha256?: string;
      per_source?: Record<
        string,
        {
          passed?: boolean;
          status?: string;
          vintage_id?: string;
          raw_sha256?: string;
          published_at?: string;
          ingested_at?: string;
        }
      >;
    };
    stage1_break_and_anomaly_discovery?: {
      v11_as_of?: string;
      v11_state?: string;
      v11_breadth?: number;
      tail_gate_active?: boolean;
      climate_rel_nino34_C?: number;
      climate_raw_exp_anom_C?: number;
      climate_nino34_total_C?: number;
      climate_break_gate_active?: boolean;
      trigger_mode?: string;
      co_fracture_now?: number;
      tension_now?: number;
      co_fracture_regime?: string;
      co_fracture_telemetry_status?: string;
      financial_co_fracture_as_of?: string;
    };
    stage2_conditional_forecasts?: Stage2BridgeForecast[];
    forward_prediction_log?: {
      appended?: boolean;
      reason?: string;
      entry_count?: number;
    };
  } | null;
  d3ForwardScorecard?: D3ForwardScorecard | null;
  forwardPredictionsLog?: ForwardLogEntry[];
  rolling24mReplay?: Rolling24mReplayPayload | null;
  shortHorizonForecast?: ShortHorizonForecastPayload | null;
  predictiveValidityLedgers?: PredictiveValidityLedgersPayload | null;
  externalSpecialistsReport?: ExternalSpecialistsReport | null;
  tacticalEnsembleReport?: TacticalEnsembleReport | null;
  controlledAblationReport?: ControlledAblationReport | null;
  frozenL5DeskReport?: FrozenL5DeskReport | null;
  driftMonitorReport?: DriftMonitorReport | null;
  liveDashboard?: {
    approved_frozen_bridges?: LiveDashboardBridge[];
  } | null;
  refreshJob?: {
    status?: string;
    error?: string | null;
  } | null;
}

interface ForecastVerificationDeskProps {
  onNotify: (msg: string) => void;
  onOpenObservatory: () => void;
}

function fmtPctSigned(val: number | null | undefined, digits = 2): string {
  if (val === undefined || val === null || Number.isNaN(val)) return '—';
  return `${val > 0 ? '+' : ''}${val.toFixed(digits)}%`;
}

function fmtUsd(val: number | null | undefined, digits = 2): string {
  if (val === undefined || val === null || Number.isNaN(val)) return '—';
  return `$${val.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

function fmtProb(val: number | null | undefined): string {
  if (val === undefined || val === null || Number.isNaN(val)) return '—';
  return `${(val * 100).toFixed(1)}%`;
}

function fmtSignedMetric(val: number | null | undefined, digits = 4): string {
  if (val === undefined || val === null || Number.isNaN(val)) return '—';
  return `${val > 0 ? '+' : ''}${val.toFixed(digits)}`;
}

function calcProjectedPrice(
  spot: number | undefined,
  pctChange: number | undefined,
): number | undefined {
  if (
    spot === undefined ||
    pctChange === undefined ||
    Number.isNaN(spot) ||
    Number.isNaN(pctChange)
  ) {
    return undefined;
  }
  return spot * (1 + pctChange / 100);
}

function buildD3Csv(rows: D3EvaluationRow[]): string {
  const headers = [
    'decision_window',
    'as_of_reference_period',
    'logged_at',
    'bridge_id',
    'commodity',
    'horizon',
    'governance_tier',
    'target_month',
    'spot_usd_mt',
    'projected_price_usd_mt',
    'causal_linear_pct',
    'baseline_pct',
    'prob_up',
    'conditional_p10_pct',
    'conditional_p90_pct',
    'maturation_status',
    'months_remaining',
    'actual_price_usd_mt',
    'actual_pct',
    'beat_baseline_mae',
    'direction_correct',
    'in_d1_p10_p90',
    'input_vintages_sha256',
  ];
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v);
    return `"${s.replace(/"/g, '""')}"`;
  };
  const body = rows.map((r) =>
    [
      r.decision_window,
      r.as_of_reference_period,
      r.logged_at,
      r.bridge_id,
      r.commodity,
      r.horizon,
      r.governance_tier,
      r.target_month,
      r.spot_usd_mt,
      r.projected_price_usd_mt,
      r.causal_linear_pct,
      r.baseline_pct,
      r.prob_up,
      r.conditional_p10_pct,
      r.conditional_p90_pct,
      r.maturation_status,
      r.months_remaining,
      r.actual_price_usd_mt,
      r.actual_pct,
      r.beat_baseline_mae,
      r.direction_correct,
      r.in_d1_p10_p90,
      r.input_vintages_sha256,
    ]
      .map(esc)
      .join(','),
  );
  return `\uFEFF${[headers.join(','), ...body].join('\n')}\n`;
}

export function ForecastVerificationDesk({
  onNotify,
  onOpenObservatory,
}: ForecastVerificationDeskProps) {
  const [data, setData] = useState<ForecastsApiPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [scoring, setScoring] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [autoPoll, setAutoPoll] = useState(true);
  const [polling, setPolling] = useState(false);
  const [lastPolledAt, setLastPolledAt] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [tierFilter, setTierFilter] = useState<'ALL' | 'Approved' | 'Watchlist'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'MATURED' | 'AWAITING'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [showHistoricalProof, setShowHistoricalProof] = useState(false);

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadForecasts = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/forecasts', {cache: 'no-store'});
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as ForecastsApiPayload;
      if (isMountedRef.current) {
        setData(json);
        setLastPolledAt(json.generatedAt ?? new Date().toISOString());
      }
    } catch {
      if (isMountedRef.current) {
        setErrorMsg('تعذر تحميل بيانات التنبؤات وسجل التحقق D3 من الخادم.');
      }
    } finally {
      if (isMountedRef.current) setLoading(false);
    }
  }, []);

  const pollHealth = useCallback(async () => {
    if (!isMountedRef.current) return;
    setPolling(true);
    try {
      const res = await fetch('/api/forecasts', {cache: 'no-store'});
      if (!res.ok) return;
      const json = (await res.json()) as ForecastsApiPayload;
      if (isMountedRef.current) {
        setData(json);
        setLastPolledAt(json.generatedAt ?? new Date().toISOString());
      }
    } catch {
      // Preserve last valid snapshot during transient background poll failure
    } finally {
      if (isMountedRef.current) setPolling(false);
    }
  }, []);

  useEffect(() => {
    void loadForecasts();
  }, [loadForecasts]);

  useEffect(() => {
    if (!autoPoll) return undefined;
    const timer = window.setInterval(() => {
      void pollHealth();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [autoPoll, pollHealth]);

  const handleRescoreD3 = async () => {
    setScoring(true);
    try {
      const res = await fetch('/api/forecasts/score', {method: 'POST'});
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        data?: ForecastsApiPayload;
      };
      if (!res.ok || !json.ok) {
        onNotify(json.error || 'تعذر إعادة احتساب مطابقة D3 الآن.');
        return;
      }
      if (json.data && isMountedRef.current) {
        setData(json.data);
      } else {
        await loadForecasts();
      }
      onNotify('تمت إعادة تشغيل محرك التنبؤ ومطابقة D3 مع أحدث لقطة أسعار سليمة.');
    } catch {
      onNotify('تعذر الاتصال بالخادم لإعادة احتساب D3.');
    } finally {
      if (isMountedRef.current) setScoring(false);
    }
  };

  const handleFullLiveRefresh = async () => {
    setRefreshing(true);
    try {
      const res = await fetch('/api/live/refresh', {method: 'POST'});
      const json = (await res.json()) as {ok?: boolean; status?: string; error?: string};
      if (!res.ok || !json.ok) {
        onNotify(json.error || 'تعذر بدء التحديث الحي للمنصات.');
        return;
      }
      onNotify('بدأ جلب أحدث البيانات من NOAA والبنك الدولي وFRED ثم إعادة تقييم التنبؤات...');
      let finalStatus = 'running';
      let jobError: string | null = null;
      for (let i = 0; i < 60 && isMountedRef.current; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        if (!isMountedRef.current) return;
        const stRes = await fetch('/api/live/refresh/status', {cache: 'no-store'});
        if (!stRes.ok) continue;
        const stJson = (await stRes.json()) as {
          job?: {status?: string; error?: string | null};
        };
        const st = stJson.job?.status ?? 'running';
        if (st !== 'running') {
          finalStatus = st;
          jobError = stJson.job?.error ?? null;
          break;
        }
      }
      await loadForecasts();
      if (finalStatus === 'succeeded') {
        onNotify('تم تحديث المصادر الحية وإعادة توليد التوقعات ومطابقة D3 بنجاح.');
      } else if (finalStatus === 'partial_success') {
        onNotify(jobError || 'اكتمل التحديث جزئياً مع الاحتفاظ بآخر قراءة سليمة LAST_GOOD.');
      } else if (finalStatus === 'failed') {
        onNotify(jobError || 'فشل التحديث الحي في أحد المصادر.');
      }
    } catch {
      onNotify('تعذر الاتصال بخادم التحديث الحي.');
    } finally {
      if (isMountedRef.current) setRefreshing(false);
    }
  };

  const filteredEvaluations = useMemo(() => {
    const rows = [...(data?.d3ForwardScorecard?.evaluations ?? [])].reverse();
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((row) => {
      if (tierFilter !== 'ALL' && row.governance_tier !== tierFilter) return false;
      const isMatured = row.maturation_status === 'MATURED';
      if (statusFilter === 'MATURED' && !isMatured) return false;
      if (statusFilter === 'AWAITING' && isMatured) return false;
      if (q) {
        const hay = `${row.commodity ?? ''} ${row.bridge_id ?? ''} ${row.horizon ?? ''} ${
          row.target_month ?? ''
        } ${row.decision_window ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data?.d3ForwardScorecard?.evaluations, searchQuery, statusFilter, tierFilter]);

  const handleDownloadCsv = () => {
    const csv = buildD3Csv(filteredEvaluations);
    const blob = new Blob([csv], {type: 'text/csv;charset=utf-8;'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'cdc_chaos_d3_forecast_verification.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onNotify('تم تنزيل جدول التحقق الإمبيريقي بصيغة CSV.');
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="h-5 w-56 animate-pulse rounded bg-slate-200" />
          <div className="mt-3 h-8 w-80 animate-pulse rounded bg-slate-200" />
          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-4">
            {[1, 2, 3, 4].map((idx) => (
              <div key={idx} className="h-20 animate-pulse rounded bg-slate-100" />
            ))}
          </div>
        </div>
        <div className="h-72 animate-pulse rounded-xl border border-slate-200 bg-white" />
      </div>
    );
  }

  if (errorMsg || !data) {
    return (
      <div className="rounded-xl border border-red-200 bg-white p-6 text-sm text-red-800">
        <p>{errorMsg || 'تعذر تحميل بيانات التنبؤ.'}</p>
        <button
          type="button"
          onClick={() => void loadForecasts()}
          className="mt-3 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
        >
          إعادة المحاولة
        </button>
      </div>
    );
  }

  const btf = data.liveBreakToForecast;
  const stage1 = btf?.stage1_break_and_anomaly_discovery;
  const gate = btf?.stage3_gate_audit;
  const bridges = btf?.stage2_conditional_forecasts ?? [];
  const palmBridge = bridges.find((b) => b.bridge_id === 'ENSO_NINO34_TO_WB_PALM_OIL') ?? bridges[0];
  const wheatBridge = bridges.find((b) => b.bridge_id === 'WB_UREA_TO_WB_WHEAT_US_HRW') ?? bridges[1];

  const scorecard = data.d3ForwardScorecard;
  const approvedSummary = scorecard?.summary?.approved_horizons;
  const watchlistSummary = scorecard?.summary?.watchlist_horizons;
  const logEntries = [...(data.forwardPredictionsLog ?? [])].reverse();
  const dashApproved = data.liveDashboard?.approved_frozen_bridges ?? [];
  const palmValidation = dashApproved.find((b) => b.bridge_id === 'ENSO_NINO34_TO_WB_PALM_OIL');
  const wheatValidation = dashApproved.find((b) => b.bridge_id === 'WB_UREA_TO_WB_WHEAT_US_HRW');

  const forecastMatrixRows = [
    {
      id: 'palm-l6',
      commodityAr: 'زيت النخيل العالمي',
      commodityEn: 'Palm oil (WB Pink Sheet)',
      driverAr: 'النينيو النسبية السببية (Rel Niño 3.4)',
      horizon: 'L6',
      horizonMonths: 6,
      targetMonth: palmBridge?.L6?.target_month ?? '—',
      tier: 'Approved' as const,
      spotUsd: palmBridge?.spot_usd_mt,
      detail: palmBridge?.L6,
      gateNote: 'معتمد تشغيلياً (ADR-0001) · عتبة |النينيو| >= 0.5°C مفعّلة',
    },
    {
      id: 'palm-l9',
      commodityAr: 'زيت النخيل العالمي',
      commodityEn: 'Palm oil (WB Pink Sheet)',
      driverAr: 'النينيو النسبية السببية (Rel Niño 3.4)',
      horizon: 'L9',
      horizonMonths: 9,
      targetMonth: palmBridge?.L9?.target_month ?? '—',
      tier: 'Approved' as const,
      spotUsd: palmBridge?.spot_usd_mt,
      detail: palmBridge?.L9,
      gateNote: 'معتمد تشغيلياً (ADR-0001) · أقوى أفق سببي تاريخياً (9/9 طيات)',
    },
    {
      id: 'wheat-l9',
      commodityAr: 'القمح الأمريكي الصلب',
      commodityEn: 'Wheat, US HRW (WB Pink Sheet)',
      driverAr: `أسعار اليوريا العالمية ($${wheatBridge?.driver_spot_usd_mt ?? '—'}/mt)`,
      horizon: 'L9',
      horizonMonths: 9,
      targetMonth: wheatBridge?.L9?.target_month ?? '—',
      tier: (wheatBridge?.L9_status === 'Approved' ? 'Approved' : 'Watchlist') as
        | 'Approved'
        | 'Watchlist',
      spotUsd: wheatBridge?.spot_usd_mt,
      detail: wheatBridge?.L9,
      gateNote:
        wheatBridge?.L9?.governance_note ??
        'معتمد تشغيلياً تحت ADR-0003 وذيل D1 غير المشروط (EXP4)',
    },
    {
      id: 'wheat-l6',
      commodityAr: 'القمح الأمريكي الصلب',
      commodityEn: 'Wheat, US HRW (WB Pink Sheet)',
      driverAr: `أسعار اليوريا العالمية ($${wheatBridge?.driver_spot_usd_mt ?? '—'}/mt)`,
      horizon: 'L6',
      horizonMonths: 6,
      targetMonth: wheatBridge?.L6?.target_month ?? '—',
      tier: (wheatBridge?.L6_status === 'Approved' ? 'Approved' : 'Watchlist') as
        | 'Approved'
        | 'Watchlist',
      spotUsd: wheatBridge?.spot_usd_mt,
      detail: wheatBridge?.L6,
      gateNote:
        wheatBridge?.L6?.governance_note ??
        'قيد المراقبة على النافذة المشتركة بعد 2001 (Watchlist — غير تشغيلي)',
    },
  ];

  const gatePassed = gate?.passed === true;

  return (
    <div className="space-y-6">
      {/* 1. Header & Active Trigger Context */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="max-w-3xl space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>CDC-CHAOS / نتائج التنبؤ والتحقق الإمبيريقي (D3)</span>
              <span aria-hidden="true">·</span>
              <span dir="ltr" className="font-mono font-medium text-slate-700 tabular-nums">
                As-Of: {btf?.as_of_reference_period ?? '—'} → Entry: {btf?.decision_window ?? '—'}
              </span>
              <span aria-hidden="true">·</span>
              <span dir="ltr" className="font-mono text-slate-600">
                {scorecard?.governance_adr ?? 'ADR-0004'} · is_imputed={String(btf?.is_imputed ?? false)}
              </span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl [text-wrap:balance]">
              لوحة نتائج التنبؤ الحية والتحقق الإمبيريقي (D3)
            </h1>
            <p className="text-sm leading-relaxed text-slate-600">
              عرض مباشر للأسعار المتوقعة للسلع المعتمدة (6 و9 أشهر) مقارنةً بخط الأساس الزخمي ونطاقات
              المخاطر <span dir="ltr" className="font-mono">D1 (P10..P90)</span>، مع مطابقة آلية غير مستكملة
              أمام سجل التنبؤات غير القابل للتعديل{' '}
              <span dir="ltr" className="font-mono text-slate-800">
                forward_predictions_log.jsonl
              </span>
              .
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={scoring || refreshing}
              onClick={() => void handleRescoreD3()}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShieldCheck className={`h-3.5 w-3.5 ${scoring ? 'animate-pulse' : ''}`} />
              <span>{scoring ? 'جارٍ المطابقة...' : 'إعادة مطابقة D3 الآن'}</span>
            </button>

            <button
              type="button"
              disabled={refreshing || scoring}
              onClick={() => void handleFullLiveRefresh()}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-900 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{refreshing ? 'جارٍ الجلب الحي...' : 'تحديث المصادر وإعادة التنبؤ'}</span>
            </button>

            <button
              type="button"
              onClick={onOpenObservatory}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>الشاشة التشخيصية الكاملة</span>
            </button>
          </div>
        </div>

        {/* 4-column high-clarity executive summary strip */}
        <div className="mt-6 grid grid-cols-1 divide-y divide-slate-200 border-t border-slate-200 pt-5 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x lg:divide-x-reverse">
          <div className="py-2 sm:px-4 first:pr-0">
            <div className="text-xs text-slate-500">بوابة النزاهة الزمنية (Stage 3 As-Of)</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span
                dir="ltr"
                className={`font-mono text-base font-bold ${
                  gatePassed ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {gate?.status ?? (gatePassed ? 'PASS' : 'BLOCKED')}
              </span>
              <span className="text-xs text-slate-600">
                {gatePassed ? 'مصادر أصلية موثقة بالبصمة' : 'تعثّر التحقق'}
              </span>
            </div>
            <div dir="ltr" className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
              SHA: {gate?.input_vintages_sha256 ? gate.input_vintages_sha256.slice(0, 12) : '—'}
            </div>
          </div>

          <div className="py-2 sm:px-4">
            <div className="text-xs text-slate-500">إشارة التشغيل الحالية (Stage A)</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span
                dir="ltr"
                className="font-mono text-base font-bold text-red-700 tabular-nums"
              >
                Rel Niño {fmtSignedMetric(stage1?.climate_rel_nino34_C, 2)}°C
              </span>
            </div>
            <div dir="ltr" className="mt-1 font-mono text-[11px] text-slate-600">
              v1.1 Tail: {stage1?.v11_state ?? '—'} ({stage1?.v11_breadth ?? '—'}/8) · Co-Fracture cf=
              {stage1?.co_fracture_now ?? '—'}
            </div>
          </div>

          <div className="py-2 sm:px-4">
            <div className="text-xs text-slate-500">تنبؤ زيت النخيل (L6 ← L9)</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span
                dir="ltr"
                className="font-mono text-base font-bold text-emerald-700 tabular-nums"
              >
                {fmtPctSigned(palmBridge?.L6?.causal_linear_pct, 2)} /{' '}
                {fmtPctSigned(palmBridge?.L9?.causal_linear_pct, 2)}
              </span>
              <span className="text-xs text-slate-500">من {fmtUsd(palmBridge?.spot_usd_mt, 0)}</span>
            </div>
            <div className="mt-1 text-xs text-slate-600 tabular-nums">
              الهدف: {fmtUsd(calcProjectedPrice(palmBridge?.spot_usd_mt, palmBridge?.L6?.causal_linear_pct))} ←{' '}
              {fmtUsd(calcProjectedPrice(palmBridge?.spot_usd_mt, palmBridge?.L9?.causal_linear_pct))}
            </div>
          </div>

          <div className="py-2 sm:px-4 last:pl-0">
            <div className="text-xs text-slate-500">بوابة التحقق الإمبيريقي (D3 Maturation)</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span
                dir="ltr"
                className={`font-mono text-sm font-bold ${
                  (approvedSummary?.matured_count ?? 0) > 0
                    ? 'text-emerald-700'
                    : 'text-amber-700'
                }`}
              >
                {scorecard?.d3_status ?? 'AWAITING_FORWARD_MATURATION'}
              </span>
            </div>
            <div className="mt-1 text-xs text-slate-600 tabular-nums">
              ناضج: {approvedSummary?.matured_count ?? 0}/{approvedSummary?.total_evaluations ?? 0} معتمد ·
              أول استحقاق: {approvedSummary?.next_maturation_month ?? '2027-06'}
            </div>
          </div>
        </div>
      </section>

      {/* Compact Live Data Health & Maturation Bar */}
      <LiveDataHealthBar
        livePlatforms={data.livePlatforms}
        yahooManifest={data.yahooBenchmarksManifest}
        specialistsManifest={data.externalSpecialistsManifest}
        l5Matured={data.frozenL5DeskReport?.immutable_live_ledger?.counts?.matured_verified ?? 0}
        l5Total={data.frozenL5DeskReport?.immutable_live_ledger?.counts?.prediction_ledger ?? 0}
        l5NextDate={(() => {
          const l = data.frozenL5DeskReport?.immutable_live_ledger;
          if (!l) return null;
          const vMap = new Map(l.verifications.map((v) => [v.record_id, v.status]));
          const pendingDates = l.predictions
            .filter((p) => vMap.get(p.record_id) !== 'MATURED_VERIFIED')
            .map((p) => p.target_date)
            .sort();
          return pendingDates[0] ?? null;
        })()}
        d3Matured={approvedSummary?.matured_count ?? 0}
        d3Total={approvedSummary?.total_evaluations ?? 0}
        d3NextMonth={approvedSummary?.next_maturation_month ?? null}
        autoPoll={autoPoll}
        onToggleAutoPoll={() => setAutoPoll((v) => !v)}
        onPollNow={() => void pollHealth()}
        polling={polling}
        lastPolledAt={lastPolledAt}
      />

      {/* Multi-Horizon Near-Term Evaluation Checkpoints */}
      <NearTermCheckpointsBar
        frozenL5={data?.frozenL5DeskReport}
        validityLedgers={data?.predictiveValidityLedgers}
        rolling24m={data?.rolling24mReplay}
        d3Matured={approvedSummary?.matured_count ?? 0}
        d3Total={approvedSummary?.total_evaluations ?? 0}
        d3NextMonth={approvedSummary?.next_maturation_month ?? null}
      />

      <FrozenL5DeskPanel report={data?.frozenL5DeskReport} />

      <DriftMonitorPanel report={data?.driftMonitorReport} />

      <TacticalEnsemblePanel report={data?.tacticalEnsembleReport} />

      <ControlledAblationPanel report={data?.controlledAblationReport} />

      <SpecialistsAndValidityPanel
        externalSpecialists={data?.externalSpecialistsReport}
        shortHorizon={data?.shortHorizonForecast}
        rolling24m={data?.rolling24mReplay}
        ledgers={data?.predictiveValidityLedgers}
      />

      {/* 2. Forecast Comparison Matrix (Clear Price + Probability + Tail Ranges) */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              1. جدول نتائج التنبؤ الفعال ومقارنة خط الأساس والنطاق الاحتمالي
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              كل رقم هنا محسوب مباشرة من محرك المرحلة 4 بدون استكمال؛ يوضح السعر الفوري، السعر المستهدف
              بالدولار، الاحتمال الصاعد، ومتوسط النظائر التاريخية المشابهة.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowHistoricalProof((v) => !v)}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {showHistoricalProof ? 'إخفاء إثباتات الاختبار التاريخي (OOS)' : 'عرض إثباتات الاختبار التاريخي (1985–2026)'}
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2.5 pl-3 font-semibold">السلعة والجسر</th>
                <th className="py-2.5 px-3 font-semibold">الأفق / الاستحقاق</th>
                <th className="py-2.5 px-3 font-semibold">الحوكمة</th>
                <th className="py-2.5 px-3 font-semibold">السعر الحالي</th>
                <th className="py-2.5 px-3 font-semibold">توقع النموذج السببي</th>
                <th className="py-2.5 px-3 font-semibold">السعر المتوقع</th>
                <th className="py-2.5 px-3 font-semibold">خط الأساس (AR+Mom)</th>
                <th className="py-2.5 px-3 font-semibold">احتمال الصعود</th>
                <th className="py-2.5 px-3 font-semibold">وسيط النظائر (IQR)</th>
                <th className="py-2.5 pr-3 font-semibold">نطاق المخاطر التشغيلي D1 (P10..P90)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {forecastMatrixRows.map((row) => {
                const d = row.detail;
                const projected = calcProjectedPrice(row.spotUsd, d?.causal_linear_pct);
                const isUp = (d?.causal_linear_pct ?? 0) >= 0;
                const isApproved = row.tier === 'Approved';
                return (
                  <tr key={row.id} className="align-top hover:bg-slate-50/70">
                    <td className="py-3.5 pl-3">
                      <div className="font-bold text-slate-900">{row.commodityAr}</div>
                      <div dir="ltr" className="text-[11px] font-mono text-slate-500 text-right">
                        {row.commodityEn}
                      </div>
                      <div className="mt-1 text-[11px] text-slate-600">{row.driverAr}</div>
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      <span dir="ltr" className="font-mono font-bold text-slate-900">
                        {row.horizon} ({row.horizonMonths}m)
                      </span>
                      <div dir="ltr" className="mt-0.5 font-mono text-[11px] text-slate-600 tabular-nums text-right">
                        {row.targetMonth}
                      </div>
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 font-mono font-semibold ${
                          isApproved ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {isApproved ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <Clock className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span dir="ltr">{row.tier}</span>
                      </span>
                      <div className="mt-1 max-w-[170px] text-[11px] leading-snug text-slate-500">
                        {row.gateNote}
                      </div>
                    </td>
                    <td dir="ltr" className="py-3.5 px-3 font-mono font-semibold text-slate-800 tabular-nums text-right">
                      {fmtUsd(row.spotUsd)}
                    </td>
                    <td
                      dir="ltr"
                      className={`py-3.5 px-3 font-mono text-sm font-bold tabular-nums text-right ${
                        isUp ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {fmtPctSigned(d?.causal_linear_pct, 2)}
                    </td>
                    <td dir="ltr" className="py-3.5 px-3 font-mono font-bold text-slate-900 tabular-nums text-right">
                      {fmtUsd(projected)}
                    </td>
                    <td dir="ltr" className="py-3.5 px-3 font-mono text-slate-600 tabular-nums text-right">
                      {fmtPctSigned(d?.baseline_pct, 2)}
                    </td>
                    <td dir="ltr" className="py-3.5 px-3 font-mono font-semibold text-slate-800 tabular-nums text-right">
                      {fmtProb(d?.prob_up)}
                    </td>
                    <td dir="ltr" className="py-3.5 px-3 font-mono text-slate-700 tabular-nums text-right">
                      <div>{fmtPctSigned(d?.analog_median_pct, 2)}</div>
                      {d?.analog_iqr_p25_pct !== undefined && d?.analog_iqr_p75_pct !== undefined && (
                        <div className="text-[11px] text-slate-500">
                          [{fmtPctSigned(d.analog_iqr_p25_pct, 1)} .. {fmtPctSigned(d.analog_iqr_p75_pct, 1)}]
                        </div>
                      )}
                    </td>
                    <td dir="ltr" className="py-3.5 pr-3 font-mono text-slate-700 tabular-nums text-right">
                      <div>
                        {fmtPctSigned(d?.conditional_p10_pct, 2)} ..{' '}
                        {fmtPctSigned(d?.conditional_p90_pct, 2)}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {d?.conditional_tail_regime ?? '—'}
                      </div>
                      {d?.watchlist_c2_stress_p10_pct !== undefined && (
                        <div className="text-[11px] text-amber-700">
                          C2 shadow: {fmtPctSigned(d.watchlist_c2_stress_p10_pct, 2)} ..{' '}
                          {fmtPctSigned(d.watchlist_c2_stress_p90_pct, 2)}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {showHistoricalProof && (palmValidation || wheatValidation) && (
          <div className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 lg:grid-cols-2 text-xs">
            {[palmValidation, wheatValidation].map(
              (bridge) =>
                bridge && (
                  <div
                    key={bridge.bridge_id}
                    className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900">{bridge.title_ar}</span>
                      <span dir="ltr" className="font-mono font-semibold text-emerald-700">
                        {bridge.adr_id} · n_oos={bridge.validation_summary?.n_oos ?? '—'}
                      </span>
                    </div>
                    <div dir="ltr" className="grid grid-cols-2 gap-2 font-mono text-[11px] text-slate-700 text-right">
                      <div className="rounded border border-slate-200 bg-white p-2.5">
                        <div className="font-semibold text-slate-900">L6 Validation</div>
                        <div>OOS skill: {fmtSignedMetric(bridge.validation_summary?.oos_skill_L6, 4)}</div>
                        <div>MedAE skill: {fmtSignedMetric(bridge.validation_summary?.medae_skill_L6, 4)}</div>
                        <div>
                          CW_t={bridge.validation_summary?.cw_t_L6?.toFixed(2) ?? '—'} · DM_t=
                          {bridge.validation_summary?.dm_t_L6?.toFixed(2) ?? '—'}
                        </div>
                      </div>
                      <div className="rounded border border-slate-200 bg-white p-2.5">
                        <div className="font-semibold text-slate-900">L9 Validation</div>
                        <div>OOS skill: {fmtSignedMetric(bridge.validation_summary?.oos_skill_L9, 4)}</div>
                        <div>MedAE skill: {fmtSignedMetric(bridge.validation_summary?.medae_skill_L9, 4)}</div>
                        <div>
                          CW_t={bridge.validation_summary?.cw_t_L9?.toFixed(2) ?? '—'} · DM_t=
                          {bridge.validation_summary?.dm_t_L9?.toFixed(2) ?? '—'} (non-overlap{' '}
                          {bridge.validation_summary?.non_overlap_L9 ?? '—'})
                        </div>
                      </div>
                    </div>
                    {bridge.tail_extrapolation_safeguard && (
                      <p className="text-[11px] text-slate-600 leading-relaxed" dir="ltr">
                        {bridge.tail_extrapolation_safeguard}
                      </p>
                    )}
                  </div>
                ),
            )}
          </div>
        )}
      </section>

      {/* 3. D3 Empirical Maturation Scorecard (Actuals vs Predictions Verification Ledger) */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              2. سجل التحقق الإمبيريقي بعد النضج (D3 Forward Scorecard)
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              يقارن آلياً كل توقع مسجل بالسعر الفعلي للبنك الدولي ({scorecard?.observed_actuals_source?.vintage_id ?? 'WB Pink Sheet'} — آخر
              شهر مرصود غير مستكمل{' '}
              <span dir="ltr" className="font-mono font-semibold text-slate-800">
                {scorecard?.observed_actuals_source?.latest_observed_ym ?? '—'}
              </span>
              ). التوقعات المستقبلية تبقى <span dir="ltr" className="font-mono">AWAITING_MATURATION</span> بصدق
              دون استكمال حتى يحين شهر استحقاقها (<span dir="ltr" className="font-mono">2027-06</span> و
              <span dir="ltr" className="font-mono">2027-09</span>).
            </p>
          </div>
          <button
            type="button"
            onClick={handleDownloadCsv}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>تصدير جدول التحقق (CSV)</span>
          </button>
        </div>

        {/* Summary metrics for Approved vs Watchlist D3 maturation */}
        <div className="grid grid-cols-2 divide-y divide-slate-200 rounded-lg border border-slate-200 sm:grid-cols-4 sm:divide-y-0 sm:divide-x sm:divide-x-reverse text-xs">
          <div className="p-3.5">
            <div className="text-slate-500">تقييمات الأفق المعتمد (Approved)</div>
            <div dir="ltr" className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums text-right">
              {approvedSummary?.matured_count ?? 0} matured / {approvedSummary?.pending_count ?? 0} pending
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              إجمالي الصفوف: {approvedSummary?.total_evaluations ?? 0} · المراقبة:{' '}
              {watchlistSummary?.total_evaluations ?? 0}
            </div>
          </div>

          <div className="p-3.5">
            <div className="text-slate-500">كفاءة الخطأ مقابل خط الأساس (MAE Skill)</div>
            <div dir="ltr" className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums text-right">
              {approvedSummary?.mae_skill_vs_baseline_pct !== null &&
              approvedSummary?.mae_skill_vs_baseline_pct !== undefined
                ? fmtPctSigned(approvedSummary.mae_skill_vs_baseline_pct, 2)
                : 'بانتظار النضج'}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              السببي: {approvedSummary?.mean_causal_abs_err_pct ?? '—'} vs الأساس:{' '}
              {approvedSummary?.mean_baseline_abs_err_pct ?? '—'}
            </div>
          </div>

          <div className="p-3.5">
            <div className="text-slate-500">دقة الاتجاه ومعايرة Brier</div>
            <div dir="ltr" className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums text-right">
              {approvedSummary?.directional_accuracy_pct !== null &&
              approvedSummary?.directional_accuracy_pct !== undefined
                ? `${approvedSummary.directional_accuracy_pct}%`
                : 'بانتظار النضج'}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              Mean Brier: {approvedSummary?.mean_brier_prob_up ?? '—'}
            </div>
          </div>

          <div className="p-3.5">
            <div className="text-slate-500">تغطية ذيل المخاطر D1 (P10..P90)</div>
            <div dir="ltr" className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums text-right">
              {approvedSummary?.d1_p10_p90_coverage_pct !== null &&
              approvedSummary?.d1_p10_p90_coverage_pct !== undefined
                ? `${approvedSummary.d1_p10_p90_coverage_pct}%`
                : 'بانتظار النضج'}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              السجل النظيف: {scorecard?.clean_log_records_count ?? 0} · الحجر:{' '}
              {scorecard?.quarantined_records_count ?? 0}
            </div>
          </div>
        </div>

        {/* Search & Filter Toolbar */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute right-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث بالسلعة أو الأفق أو شهر الاستحقاق..."
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-9 pl-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-900 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              {(['ALL', 'Approved', 'Watchlist'] as const).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setTierFilter(tier)}
                  className={`rounded-md px-2.5 py-1 font-medium cursor-pointer ${
                    tierFilter === tier
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tier === 'ALL' ? 'كل الطبقات' : tier}
                </button>
              ))}
            </div>

            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              {(
                [
                  {id: 'ALL', label: 'كل الحالات'},
                  {id: 'AWAITING', label: 'بانتظار النضج'},
                  {id: 'MATURED', label: 'ناضج (محقق)'},
                ] as const
              ).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setStatusFilter(st.id)}
                  className={`rounded-md px-2.5 py-1 font-medium cursor-pointer ${
                    statusFilter === st.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Evaluations Table */}
        {filteredEvaluations.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/50 p-8 text-center text-xs text-slate-600">
            <p className="font-semibold text-slate-800">
              لا توجد صفوف تطابق معايير التصفية الحالية.
            </p>
            <button
              type="button"
              onClick={() => {
                setTierFilter('ALL');
                setStatusFilter('ALL');
                setSearchQuery('');
              }}
              className="mt-3 rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
            >
              إعادة ضبط الفلاتر
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] border-collapse text-right text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pl-3 font-semibold">تاريخ التسجيل / نافذة الدخول</th>
                  <th className="py-2 px-3 font-semibold">السلعة @ الأفق</th>
                  <th className="py-2 px-3 font-semibold">الحوكمة</th>
                  <th className="py-2 px-3 font-semibold">الاستحقاق (المتبقي)</th>
                  <th className="py-2 px-3 font-semibold">السعر المبدئي ← المستهدف</th>
                  <th className="py-2 px-3 font-semibold">المتوقع % (الأساس %)</th>
                  <th className="py-2 px-3 font-semibold">D1 P10..P90</th>
                  <th className="py-2 px-3 font-semibold">الفعلي المرصود</th>
                  <th className="py-2 pr-3 font-semibold">نتيجة التحقق D3</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredEvaluations.map((row, idx) => {
                  const matured = row.maturation_status === 'MATURED';
                  return (
                    <tr
                      key={`${row.logged_at ?? idx}-${row.bridge_id}-${row.horizon}-${idx}`}
                      className="hover:bg-slate-50/70"
                    >
                      <td dir="ltr" className="py-2.5 pl-3 font-mono text-[11px] text-slate-700 tabular-nums text-right">
                        <div className="font-semibold text-slate-900">
                          {row.decision_window ?? '—'} (As-Of {row.as_of_reference_period ?? '—'})
                        </div>
                        <div className="text-slate-500">{row.logged_at ?? '—'}</div>
                      </td>
                      <td dir="ltr" className="py-2.5 px-3 font-mono text-slate-900 text-right">
                        <span className="font-semibold">{row.commodity ?? '—'}</span>{' '}
                        <span className="text-slate-500">@{row.horizon}</span>
                      </td>
                      <td dir="ltr" className="py-2.5 px-3 font-mono text-right">
                        <span
                          className={
                            row.governance_tier === 'Approved'
                              ? 'font-semibold text-emerald-700'
                              : 'font-semibold text-amber-700'
                          }
                        >
                          {row.governance_tier ?? '—'}
                        </span>
                      </td>
                      <td dir="ltr" className="py-2.5 px-3 font-mono tabular-nums text-slate-700 text-right">
                        {row.target_month ?? '—'}{' '}
                        {!matured && row.months_remaining !== null && row.months_remaining !== undefined ? (
                          <span className="text-slate-500">({row.months_remaining}m)</span>
                        ) : null}
                      </td>
                      <td dir="ltr" className="py-2.5 px-3 font-mono tabular-nums text-slate-800 text-right">
                        {fmtUsd(row.spot_usd_mt)} →{' '}
                        <span className="font-semibold">{fmtUsd(row.projected_price_usd_mt)}</span>
                      </td>
                      <td dir="ltr" className="py-2.5 px-3 font-mono tabular-nums text-right">
                        <span
                          className={
                            (row.causal_linear_pct ?? 0) >= 0
                              ? 'font-semibold text-emerald-700'
                              : 'font-semibold text-red-700'
                          }
                        >
                          {fmtPctSigned(row.causal_linear_pct, 2)}
                        </span>{' '}
                        <span className="text-slate-500">({fmtPctSigned(row.baseline_pct, 2)})</span>
                      </td>
                      <td dir="ltr" className="py-2.5 px-3 font-mono text-[11px] tabular-nums text-slate-600 text-right">
                        {row.conditional_p10_pct !== null && row.conditional_p10_pct !== undefined
                          ? `${fmtPctSigned(row.conditional_p10_pct, 1)} .. ${fmtPctSigned(
                              row.conditional_p90_pct,
                              1,
                            )}`
                          : '—'}
                      </td>
                      <td dir="ltr" className="py-2.5 px-3 font-mono tabular-nums text-right">
                        {matured ? (
                          <span className="font-semibold text-slate-900">
                            {fmtUsd(row.actual_price_usd_mt)} ({fmtPctSigned(row.actual_pct, 2)})
                          </span>
                        ) : (
                          <span className="text-amber-700">AWAITING</span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-xs">
                        {matured ? (
                          <div dir="ltr" className="font-mono text-[11px] text-right">
                            <span
                              className={
                                row.beat_baseline_mae ? 'font-semibold text-emerald-700' : 'text-red-700'
                              }
                            >
                              {row.beat_baseline_mae ? 'Beat Base' : 'Missed Base'}
                            </span>{' '}
                            ·{' '}
                            <span className={row.in_d1_p10_p90 ? 'text-emerald-700' : 'text-amber-700'}>
                              {row.in_d1_p10_p90 === null
                                ? '—'
                                : row.in_d1_p10_p90
                                  ? 'In P10..P90'
                                  : 'Out Tail'}
                            </span>
                          </div>
                        ) : (
                          <span className="text-slate-500">بانتظار شهر الاستحقاق</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 4. Append-Only Forward Prediction Audit Log & Source SHA Provenance */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex flex-col gap-2 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              3. سجل التدقيق غير القابل للتعديل (forward_predictions_log.jsonl)
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              كل تشغيل حي يجتاز بوابة Stage 3 يُختم ببصمة SHA-256 لجميع المدخلات الخام ويُحفظ زمنياً قبل وقوع
              النتيجة الفعلية لضمان عدم التعديل بأثر رجعي.
            </p>
          </div>
          <span dir="ltr" className="font-mono text-xs font-semibold text-slate-700">
            Entries logged: {logEntries.length}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pl-3 font-semibold">وقت القفل (logged_at)</th>
                <th className="py-2 px-3 font-semibold">النافذة</th>
                <th className="py-2 px-3 font-semibold">حالة المرحلة A</th>
                <th className="py-2 px-3 font-semibold">نخيل L6 / L9</th>
                <th className="py-2 px-3 font-semibold">قمح L9 / L6</th>
                <th className="py-2 pr-3 font-semibold">بصمة المدخلات (input_vintages_sha256)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logEntries.map((entry, idx) => (
                <tr key={`${entry.logged_at ?? idx}-${idx}`} className="hover:bg-slate-50/70">
                  <td dir="ltr" className="py-2.5 pl-3 font-mono text-[11px] tabular-nums text-slate-800 text-right">
                    {entry.logged_at ?? '—'}
                  </td>
                  <td dir="ltr" className="py-2.5 px-3 font-mono tabular-nums text-slate-700 text-right">
                    {entry.decision_window ?? '—'} (As-Of {entry.as_of_reference_period ?? '—'})
                  </td>
                  <td dir="ltr" className="py-2.5 px-3 font-mono text-[11px] text-slate-700 text-right">
                    Rel Niño {fmtSignedMetric(entry.climate_rel_nino34_C, 2)}°C · v1.1{' '}
                    {entry.v11_state ?? '—'} ({entry.v11_breadth ?? '—'}/8)
                  </td>
                  <td dir="ltr" className="py-2.5 px-3 font-mono tabular-nums text-emerald-700 font-semibold text-right">
                    {fmtPctSigned(entry.palm_oil?.L6?.causal_linear_pct, 2)} /{' '}
                    {fmtPctSigned(entry.palm_oil?.L9?.causal_linear_pct, 2)}
                  </td>
                  <td dir="ltr" className="py-2.5 px-3 font-mono tabular-nums text-slate-700 text-right">
                    {fmtPctSigned(entry.wheat_us_hrw?.L9?.causal_linear_pct, 2)} /{' '}
                    {fmtPctSigned(entry.wheat_us_hrw?.L6?.causal_linear_pct, 2)}
                  </td>
                  <td dir="ltr" className="py-2.5 pr-3 font-mono text-[11px] text-slate-500 text-right">
                    {entry.input_vintages_sha256 ? `${entry.input_vintages_sha256.slice(0, 16)}…` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
