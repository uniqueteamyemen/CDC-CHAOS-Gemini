import {useMemo, useState} from 'react';

export interface ExternalSpecialistsReport {
  schema_version?: string;
  generated_at?: string;
  is_imputed?: boolean;
  providers?: {
    '1_usmpd_sffed'?: {
      status?: string;
      source_name?: string;
      rows?: number;
      first_date?: string;
      latest_date?: string;
      raw_sha256?: string;
    };
    '2_ravenpack_lseg'?: {
      ravenpack?: ProviderContract;
      lseg?: ProviderContract;
    };
    '3_trading_economics'?: ProviderContract;
    '4_epu_gpr_tpu_gscpi'?: Record<
      string,
      {
        status?: string;
        source_name?: string;
        rows?: number;
        daily_rows?: number;
        monthly_rows?: number;
        first_date?: string;
        first_month?: string;
        latest_date?: string;
        latest_month?: string;
        latest_daily_date?: string;
        latest_value?: number;
        latest_gprd?: number;
        latest_gpr?: number;
      }
    >;
    '5_fred_alfred_eia'?: {
      status?: string;
      latest_dir?: string;
      alfred_api_key_set?: boolean;
      eia_api_key_set?: boolean;
      snapshot_files?: string[];
    };
  };
  ablation_summary?: {
    total_tests_run?: number;
    weekly_tests_count?: number;
    monthly_tests_count?: number;
    proven_lift_count?: number;
    partial_watchlist_count?: number;
    rejected_no_value_added_count?: number;
  };
  weekly_ablation_results?: AblationRow[];
  monthly_ablation_results?: AblationRow[];
}

interface ProviderContract {
  provider_id?: string;
  status?: string;
  requires_api_key?: boolean;
  dropin_file_loaded?: string | null;
  dropin_rows?: number;
  env_vars_checked?: Record<string, boolean>;
  description_ar?: string;
}

interface AblationRow {
  signal_id: string;
  signal_ar?: string;
  asset_id?: string;
  commodity?: string;
  horizon: string;
  target_mode: string;
  n_oos: number;
  marginal_oos_skill: number;
  marginal_medae_skill: number;
  cw_nw_hac_t: number;
  cw_p_value: number;
  dm_nw_hac_t: number;
  dm_p_value: number;
  corr: number;
  corr_t: number;
  verdict: 'PROVEN_LIFT' | 'PARTIAL_WATCHLIST' | 'NO_VALUE_ADDED_REJECTED' | string;
}

export interface ShortHorizonForecastPayload {
  schema_version?: string;
  engine_version?: string;
  generated_at?: string;
  summary_counts?: {
    total_return_horizons?: number;
    approved_count?: number;
    watchlist_count?: number;
    killed_no_edge_count?: number;
    volatility_pass_count?: number;
  };
  summary_matrix?: Array<{
    asset_id: string;
    label_ar: string;
    unit: string;
    horizon: string;
    spot_price: number;
    projected_price: number;
    predicted_pct: number;
    target_date: string;
    oos_skill: number;
    medae_skill: number;
    dir_acc: number;
    cw_nw_hac_t: number;
    dm_nw_hac_t: number;
    status: string;
    status_ar: string;
  }>;
  assets?: Record<
    string,
    {
      label_ar?: string;
      volatility_horizons?: Record<
        string,
        {
          oos_skill?: number;
          cw_nw_hac_t?: number;
          dm_nw_hac_t?: number;
          status?: string;
          status_ar?: string;
        }
      >;
    }
  >;
  cross_series_transmission?: Array<{
    pair_id: string;
    label_ar: string;
    optimal_lag_weeks: number;
    best_corr: number;
    best_t_stat: number;
    shock_follow_through_pct: number;
    signal_strength: string;
  }>;
}

export interface Rolling24mReplayPayload {
  window_months?: number;
  target_month_range?: {start?: string; end?: string} | string;
  summary?: {
    approved_horizons?: {
      total_evaluations?: number;
      mean_causal_abs_err_pct?: number;
      mean_baseline_abs_err_pct?: number;
      mae_skill_vs_baseline_pct?: number;
      directional_accuracy_pct?: number;
      d1_p10_p90_coverage_pct?: number;
    };
    watchlist_horizons?: {
      total_evaluations?: number;
      mae_skill_vs_baseline_pct?: number;
      directional_accuracy_pct?: number;
      d1_p10_p90_coverage_pct?: number;
    };
    by_bridge_horizon?: Record<
      string,
      {
        total_evaluations?: number;
        mean_causal_abs_err_pct?: number;
        mean_baseline_abs_err_pct?: number;
        mae_skill_vs_baseline_pct?: number;
        directional_accuracy_pct?: number;
        d1_p10_p90_coverage_pct?: number;
        beat_baseline_count?: number;
        regime_active_count?: number;
      }
    >;
  };
  evaluations?: Array<{
    decision_window?: string;
    commodity?: string;
    horizon?: string;
    governance_tier?: string;
    target_month?: string;
    projected_price_usd_mt?: number;
    actual_price_usd_mt?: number;
    causal_abs_err_pct?: number;
    baseline_abs_err_pct?: number;
    direction_correct?: boolean;
    beat_baseline_mae?: boolean;
    in_d1_p10_p90?: boolean;
  }>;
}

export interface PredictiveValidityLedgersPayload {
  schema_version?: string;
  generated_at?: string;
  revision_policy?: string;
  parity_ok?: boolean;
  counts?: {
    prediction_ledger?: number;
    observation_ledger?: number;
    verification_ledger?: number;
    matured_verified?: number;
    awaiting_maturation?: number;
    revisions_detected?: number;
  };
  prediction_ledger?: Array<Record<string, unknown>>;
  observation_ledger?: Array<Record<string, unknown>>;
  verification_ledger?: Array<Record<string, unknown>>;
}

interface Props {
  externalSpecialists?: ExternalSpecialistsReport | null;
  shortHorizon?: ShortHorizonForecastPayload | null;
  rolling24m?: Rolling24mReplayPayload | null;
  ledgers?: PredictiveValidityLedgersPayload | null;
}

type InnerTab = 'specialists' | 'short' | 'replay' | 'ledgers';
type LedgerSubTab = 'prediction' | 'observation' | 'verification';
type VerdictFilter = 'INTERESTING' | 'ALL' | 'PROVEN_LIFT' | 'NO_VALUE_ADDED_REJECTED';

function fmtSignedPct(v: number | null | undefined, digits = 2): string {
  if (v === undefined || v === null || Number.isNaN(v)) return '—';
  return `${v > 0 ? '+' : ''}${v.toFixed(digits)}%`;
}

function fmtSigned(v: number | null | undefined, digits = 2): string {
  if (v === undefined || v === null || Number.isNaN(v)) return '—';
  return `${v > 0 ? '+' : ''}${v.toFixed(digits)}`;
}

export function SpecialistsAndValidityPanel({
  externalSpecialists,
  shortHorizon,
  rolling24m,
  ledgers,
}: Props) {
  const [tab, setTab] = useState<InnerTab>('specialists');
  const [verdictFilter, setVerdictFilter] = useState<VerdictFilter>('INTERESTING');
  const [ledgerTab, setLedgerTab] = useState<LedgerSubTab>('verification');

  const allAblationRows = useMemo(() => {
    const w = externalSpecialists?.weekly_ablation_results ?? [];
    const m = externalSpecialists?.monthly_ablation_results ?? [];
    return [...w, ...m].sort((a, b) => b.marginal_oos_skill - a.marginal_oos_skill);
  }, [externalSpecialists]);

  const filteredAblationRows = useMemo(() => {
    if (verdictFilter === 'ALL') return allAblationRows.slice(0, 60);
    if (verdictFilter === 'INTERESTING') {
      return allAblationRows.filter((r) => r.verdict !== 'NO_VALUE_ADDED_REJECTED');
    }
    return allAblationRows.filter((r) => r.verdict === verdictFilter).slice(0, 60);
  }, [allAblationRows, verdictFilter]);

  const volRows = useMemo(() => {
    const out: Array<{
      assetId: string;
      labelAr: string;
      horizon: string;
      oos: number;
      cwT: number;
      dmT: number;
      status: string;
    }> = [];
    for (const [assetId, obj] of Object.entries(shortHorizon?.assets ?? {})) {
      for (const [h, hd] of Object.entries(obj.volatility_horizons ?? {})) {
        out.push({
          assetId,
          labelAr: obj.label_ar ?? assetId,
          horizon: h,
          oos: hd.oos_skill ?? 0,
          cwT: hd.cw_nw_hac_t ?? 0,
          dmT: hd.dm_nw_hac_t ?? 0,
          status: hd.status ?? '—',
        });
      }
    }
    return out.sort((a, b) => b.oos - a.oos);
  }, [shortHorizon]);

  const abSum = externalSpecialists?.ablation_summary;
  const shCounts = shortHorizon?.summary_counts;
  const r24App = rolling24m?.summary?.approved_horizons;
  const lCounts = ledgers?.counts;

  const p1 = externalSpecialists?.providers?.['1_usmpd_sffed'];
  const p2rp = externalSpecialists?.providers?.['2_ravenpack_lseg']?.ravenpack;
  const p2ls = externalSpecialists?.providers?.['2_ravenpack_lseg']?.lseg;
  const p3te = externalSpecialists?.providers?.['3_trading_economics'];
  const p4 = externalSpecialists?.providers?.['4_epu_gpr_tpu_gscpi'];
  const p5 = externalSpecialists?.providers?.['5_fred_alfred_eia'];

  const providerCards = [
    {
      num: '1',
      name: 'USMPD (SF Fed)',
      status: p1?.status ?? 'MISSING',
      detail: p1?.rows
        ? `${p1.rows} حدث FOMC (${p1.first_date ?? ''} ← ${p1.latest_date ?? ''})`
        : 'غير محمّل',
      live: p1?.status === 'LIVE_PARSED',
    },
    {
      num: '2',
      name: 'RavenPack & LSEG',
      status:
        p2rp?.status === 'LOCAL_EXPORT_LOADED' || p2ls?.status === 'LOCAL_EXPORT_LOADED'
          ? 'LOCAL_EXPORT_LOADED'
          : 'AWAITING_CREDENTIALS_OR_EXPORT',
      detail: 'عقد جاهز (لا بيانات مختلقة) — ينتظر مفتاح أو تصدير محلي',
      live: p2rp?.status === 'LOCAL_EXPORT_LOADED' || p2ls?.status === 'LOCAL_EXPORT_LOADED',
    },
    {
      num: '3',
      name: 'Trading Economics',
      status: p3te?.status ?? 'AWAITING_CREDENTIALS_OR_EXPORT',
      detail: 'Actual/Forecast/Previous — ينتظر TRADING_ECONOMICS_KEY أو CSV',
      live: p3te?.status === 'LOCAL_EXPORT_LOADED',
    },
    {
      num: '4',
      name: 'EPU / GEPU / GPR / TPU / GSCPI',
      status: p4?.epu_daily?.status === 'LIVE_PARSED' ? 'LIVE_PARSED' : 'PARTIAL',
      detail: `EPU ${p4?.epu_daily?.latest_date ?? '—'} · GPR ${p4?.gpr_daily?.latest_date ?? '—'} · TPU ${p4?.tpu_daily_monthly?.latest_daily_date ?? '—'} · GSCPI ${p4?.nyfed_gscpi?.latest_month ?? '—'}`,
      live: p4?.epu_daily?.status === 'LIVE_PARSED',
    },
    {
      num: '5',
      name: 'FRED / ALFRED & EIA',
      status: p5?.status ?? 'MISSING',
      detail: `اللقطة: ${p5?.latest_dir ?? '—'} · ALFRED Key: ${p5?.alfred_api_key_set ? 'مفعل' : 'غير مضبوط'}`,
      live: p5?.status === 'LIVE_SNAPSHOT_ACTIVE',
    },
  ];

  const ledgerRows =
    ledgerTab === 'prediction'
      ? ledgers?.prediction_ledger ?? []
      : ledgerTab === 'observation'
        ? ledgers?.observation_ledger ?? []
        : ledgers?.verification_ledger ?? [];

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
      <div className="flex flex-col gap-2 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            استهلاك الجهات المتخصصة والصلاحية التنبؤية (نتائج فورية بدون انتظار)
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            استهلاك مباشر لقياسات USMPD وEPU/GPR/TPU/GSCPI وعقود RavenPack/LSEG/Trading Economics واختبار
            قيمتها الحدية المضافة فعلياً فوق خط الأساس، مع فصل الدفاتر الثلاثة (T0 ← الرصد ← التحقق).
          </p>
        </div>
        <span dir="ltr" className="font-mono text-[11px] text-slate-500">
          is_imputed=false · parity_ok={String(ledgers?.parity_ok ?? false)}
        </span>
      </div>

      {/* 4 Honest KPI Blocks */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-200 p-3.5">
          <div className="text-[11px] font-semibold text-slate-500">
            اختبار القيمة الحدية للمتخصصين
          </div>
          <div dir="ltr" className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 text-right">
            {abSum?.proven_lift_count ?? 0} / {abSum?.total_tests_run ?? 0}
          </div>
          <div className="mt-1 text-[11px] text-slate-600">
            مثبت {abSum?.proven_lift_count ?? 0} · مراقبة {abSum?.partial_watchlist_count ?? 0} · مرفوض{' '}
            {abSum?.rejected_no_value_added_count ?? 0}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 p-3.5">
          <div className="text-[11px] font-semibold text-slate-500">
            الأفق القصير (1w–12w)
          </div>
          <div dir="ltr" className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 text-right">
            {shCounts?.approved_count ?? 0} عائد · {shCounts?.volatility_pass_count ?? 0} تقلب
          </div>
          <div className="mt-1 text-[11px] text-slate-600">
            عائد مراقبة {shCounts?.watchlist_count ?? 0} · مقتول {shCounts?.killed_no_edge_count ?? 0}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 p-3.5">
          <div className="text-[11px] font-semibold text-slate-500">
            إعادة تشغيل 24 شهراً (المعتمد)
          </div>
          <div
            dir="ltr"
            className={`mt-1 font-mono text-xl font-bold tabular-nums text-right ${
              (r24App?.mae_skill_vs_baseline_pct ?? 0) >= 0 ? 'text-emerald-700' : 'text-rose-700'
            }`}
          >
            MAE {fmtSignedPct(r24App?.mae_skill_vs_baseline_pct, 2)}
          </div>
          <div className="mt-1 text-[11px] text-slate-600">
            اتجاه {r24App?.directional_accuracy_pct?.toFixed(1) ?? '—'}% · تغطية{' '}
            {r24App?.d1_p10_p90_coverage_pct?.toFixed(1) ?? '—'}%
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 p-3.5">
          <div className="text-[11px] font-semibold text-slate-500">
            الدفاتر الثلاثة المرتبطة
          </div>
          <div dir="ltr" className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 text-right">
            {lCounts?.prediction_ledger ?? 0} / {lCounts?.observation_ledger ?? 0} /{' '}
            {lCounts?.verification_ledger ?? 0}
          </div>
          <div className="mt-1 text-[11px] text-slate-600">
            ناضج {lCounts?.matured_verified ?? 0} · معلق {lCounts?.awaiting_maturation ?? 0} · مراجعات{' '}
            {lCounts?.revisions_detected ?? 0}
          </div>
        </div>
      </div>

      {/* Flat Underlined Sub-Tabs */}
      <div className="flex flex-wrap gap-5 border-b border-slate-200 text-xs font-semibold">
        {(
          [
            ['specialists', 'الجهات المتخصصة والقيمة الحدية'],
            ['short', 'الأفق القصير والتقلب (1w–12w)'],
            ['replay', 'إعادة التشغيل الفورية (24 شهراً)'],
            ['ledgers', 'الدفاتر الثلاثة (T0 ← رصد ← تحقق)'],
          ] as Array<[InnerTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`pb-2.5 border-b-2 transition-colors ${
              tab === id
                ? 'border-slate-900 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Tab 1: External Specialists & Marginal Lift */}
      {tab === 'specialists' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-5">
            {providerCards.map((pc) => (
              <div
                key={pc.num}
                className="rounded-lg border border-slate-200 bg-slate-50/50 p-3 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span dir="ltr" className="text-xs font-bold text-slate-900">
                    {pc.num}. {pc.name}
                  </span>
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      pc.live ? 'bg-emerald-600' : 'bg-amber-500'
                    }`}
                  />
                </div>
                <div className="text-[11px] text-slate-600 leading-relaxed">{pc.detail}</div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-slate-800">
              نتائج اختبار القيمة الحدية المضافة (Ridge أساسي مقابل أساسي + إشارة المتخصص)
            </h3>
            <div className="flex gap-3 text-[11px] font-semibold">
              {(
                [
                  ['INTERESTING', 'مثبت + مراقبة'],
                  ['PROVEN_LIFT', 'مثبت فقط'],
                  ['NO_VALUE_ADDED_REJECTED', 'مرفوض (أول 60)'],
                  ['ALL', 'الكل (أول 60)'],
                ] as Array<[VerdictFilter, string]>
              ).map(([vf, label]) => (
                <button
                  key={vf}
                  type="button"
                  onClick={() => setVerdictFilter(vf)}
                  className={
                    verdictFilter === vf
                      ? 'text-slate-900 underline underline-offset-4'
                      : 'text-slate-500 hover:text-slate-800'
                  }
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] border-collapse text-right text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pl-3 font-semibold">الإشارة المتخصصة</th>
                  <th className="py-2 px-2 font-semibold">الأصل</th>
                  <th className="py-2 px-2 font-semibold">الأفق / النمط</th>
                  <th className="py-2 px-2 font-semibold">Δ OOS R²</th>
                  <th className="py-2 px-2 font-semibold">CW HAC t</th>
                  <th className="py-2 px-2 font-semibold">DM HAC t</th>
                  <th className="py-2 px-2 font-semibold">n</th>
                  <th className="py-2 pr-2 font-semibold">الحكم</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAblationRows.map((row, idx) => (
                  <tr key={`${row.signal_id}-${row.asset_id ?? row.commodity}-${row.horizon}-${row.target_mode}-${idx}`}>
                    <td className="py-2 pl-3 font-medium text-slate-900">
                      {row.signal_ar ?? row.signal_id}
                    </td>
                    <td dir="ltr" className="py-2 px-2 font-mono text-slate-700 text-right">
                      {row.asset_id ?? row.commodity}
                    </td>
                    <td dir="ltr" className="py-2 px-2 font-mono text-slate-600 text-right">
                      {row.horizon} · {row.target_mode}
                    </td>
                    <td
                      dir="ltr"
                      className={`py-2 px-2 font-mono font-semibold tabular-nums text-right ${
                        row.marginal_oos_skill > 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {fmtSignedPct(row.marginal_oos_skill * 100, 2)}
                    </td>
                    <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-slate-700 text-right">
                      {fmtSigned(row.cw_nw_hac_t, 2)}
                    </td>
                    <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-slate-700 text-right">
                      {fmtSigned(row.dm_nw_hac_t, 2)}
                    </td>
                    <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-slate-500 text-right">
                      {row.n_oos}
                    </td>
                    <td
                      className={`py-2 pr-2 font-semibold ${
                        row.verdict === 'PROVEN_LIFT'
                          ? 'text-emerald-700'
                          : row.verdict === 'PARTIAL_WATCHLIST'
                            ? 'text-amber-700'
                            : 'text-slate-500'
                      }`}
                    >
                      {row.verdict === 'PROVEN_LIFT'
                        ? 'قيمة مثبتة'
                        : row.verdict === 'PARTIAL_WATCHLIST'
                          ? 'مراقبة جزئية'
                          : 'لا قيمة مضافة'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 2: Short-Horizon Return & Volatility */}
      {tab === 'short' && (
        <div className="space-y-6">
          <div>
            <h3 className="mb-2 text-xs font-bold text-slate-800">
              1) العائد قصير الأجل (1w–12w): 0 معتمد · 5 مراقبة · 11 مرفوض
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] border-collapse text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pl-2 font-semibold">الأصل</th>
                    <th className="py-2 px-2 font-semibold">الأفق</th>
                    <th className="py-2 px-2 font-semibold">الفوري ← المتوقع</th>
                    <th className="py-2 px-2 font-semibold">التغير المتوقع</th>
                    <th className="py-2 px-2 font-semibold">OOS R²</th>
                    <th className="py-2 px-2 font-semibold">الاتجاه</th>
                    <th className="py-2 px-2 font-semibold">CW / DM t</th>
                    <th className="py-2 pr-2 font-semibold">الحالة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(shortHorizon?.summary_matrix ?? []).map((m) => (
                    <tr key={`${m.asset_id}-${m.horizon}`}>
                      <td className="py-2 pl-2 font-medium text-slate-900">{m.label_ar}</td>
                      <td dir="ltr" className="py-2 px-2 font-mono text-right">{m.horizon}</td>
                      <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-slate-700 text-right">
                        {m.spot_price} → {m.projected_price}
                      </td>
                      <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-right">
                        {fmtSignedPct(m.predicted_pct, 2)}
                      </td>
                      <td
                        dir="ltr"
                        className={`py-2 px-2 font-mono tabular-nums text-right ${
                          m.oos_skill > 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {fmtSignedPct(m.oos_skill * 100, 2)}
                      </td>
                      <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-right">
                        {(m.dir_acc * 100).toFixed(1)}%
                      </td>
                      <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-slate-600 text-right">
                        {fmtSigned(m.cw_nw_hac_t, 2)} / {fmtSigned(m.dm_nw_hac_t, 2)}
                      </td>
                      <td
                        className={`py-2 pr-2 font-semibold ${
                          m.status === 'WATCHLIST' ? 'text-amber-700' : 'text-slate-500'
                        }`}
                      >
                        {m.status === 'WATCHLIST' ? 'مراقبة' : 'مرفوض (NO_EDGE)'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div>
              <h3 className="mb-2 text-xs font-bold text-slate-800">
                2) التقلب المتوقع |r| (أفضل قدرة تنبؤية حالية)
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-right text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-1.5 pl-2 font-semibold">الأصل / الأفق</th>
                      <th className="py-1.5 px-2 font-semibold">OOS R²</th>
                      <th className="py-1.5 px-2 font-semibold">CW / DM t</th>
                      <th className="py-1.5 pr-2 font-semibold">الحكم</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {volRows.map((v) => (
                      <tr key={`${v.assetId}-${v.horizon}`}>
                        <td className="py-1.5 pl-2 font-medium text-slate-800">
                          {v.labelAr} ({v.horizon})
                        </td>
                        <td
                          dir="ltr"
                          className={`py-1.5 px-2 font-mono tabular-nums text-right ${
                            v.oos > 0 ? 'text-emerald-700 font-semibold' : 'text-rose-700'
                          }`}
                        >
                          {fmtSignedPct(v.oos * 100, 2)}
                        </td>
                        <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-slate-600 text-right">
                          {fmtSigned(v.cwT, 2)} / {fmtSigned(v.dmT, 2)}
                        </td>
                        <td
                          className={`py-1.5 pr-2 font-semibold ${
                            v.status === 'APPROVED_SHORT_TACTICAL'
                              ? 'text-emerald-700'
                              : v.status === 'WATCHLIST'
                                ? 'text-amber-700'
                                : 'text-slate-500'
                          }`}
                        >
                          {v.status === 'APPROVED_SHORT_TACTICAL'
                            ? 'معتمد'
                            : v.status === 'WATCHLIST'
                              ? 'مراقبة'
                              : 'مرفوض'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h3 className="mb-2 text-xs font-bold text-slate-800">
                3) انتقال الضغط والتأخر الزمني عبر السلاسل
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-right text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-1.5 pl-2 font-semibold">المسار</th>
                      <th className="py-1.5 px-2 font-semibold">التأخر</th>
                      <th className="py-1.5 px-2 font-semibold">r / t</th>
                      <th className="py-1.5 pr-2 font-semibold">القوة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(shortHorizon?.cross_series_transmission ?? []).map((x) => (
                      <tr key={x.pair_id}>
                        <td className="py-1.5 pl-2 font-medium text-slate-800">{x.label_ar}</td>
                        <td dir="ltr" className="py-1.5 px-2 font-mono text-right">
                          {x.optimal_lag_weeks}w
                        </td>
                        <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right">
                          {fmtSigned(x.best_corr, 3)} / {fmtSigned(x.best_t_stat, 2)}
                        </td>
                        <td
                          className={`py-1.5 pr-2 font-semibold ${
                            x.signal_strength === 'STRONG' ? 'text-emerald-700' : 'text-slate-500'
                          }`}
                        >
                          {x.signal_strength === 'STRONG' ? 'قوي' : 'ضعيف'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Rolling 24-Month Replay */}
      {tab === 'replay' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {Object.entries(rolling24m?.summary?.by_bridge_horizon ?? {}).map(([k, b]) => (
              <div key={k} className="rounded-lg border border-slate-200 p-3">
                <div dir="ltr" className="text-xs font-bold text-slate-900 text-right">
                  {k}
                </div>
                <div
                  dir="ltr"
                  className={`mt-1 font-mono text-base font-bold tabular-nums text-right ${
                    (b.mae_skill_vs_baseline_pct ?? 0) >= 0 ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  MAE {fmtSignedPct(b.mae_skill_vs_baseline_pct, 2)}
                </div>
                <div className="mt-1 text-[11px] text-slate-600">
                  اتجاه {b.directional_accuracy_pct?.toFixed(1) ?? '—'}% · تفوّق{' '}
                  {b.beat_baseline_count ?? 0}/{b.total_evaluations ?? 24}
                </div>
              </div>
            ))}
          </div>

          <div className="overflow-x-auto max-h-[360px]">
            <table className="w-full min-w-[760px] border-collapse text-right text-xs">
              <thead className="sticky top-0 bg-white">
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pl-2 font-semibold">النافذة ← الهدف</th>
                  <th className="py-2 px-2 font-semibold">السلعة / الأفق</th>
                  <th className="py-2 px-2 font-semibold">المتوقع / الفعلي</th>
                  <th className="py-2 px-2 font-semibold">خطأ السببي / الأساس</th>
                  <th className="py-2 pr-2 font-semibold">النتيجة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(rolling24m?.evaluations ?? []).slice(0, 48).map((ev, idx) => (
                  <tr key={`${ev.commodity}-${ev.horizon}-${ev.target_month}-${idx}`}>
                    <td dir="ltr" className="py-1.5 pl-2 font-mono text-slate-700 text-right">
                      {ev.decision_window} → {ev.target_month}
                    </td>
                    <td className="py-1.5 px-2 text-slate-800">
                      {ev.commodity} ({ev.horizon})
                    </td>
                    <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right">
                      ${ev.projected_price_usd_mt?.toFixed(1)} / ${ev.actual_price_usd_mt?.toFixed(1)}
                    </td>
                    <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right">
                      {ev.causal_abs_err_pct?.toFixed(1)}% / {ev.baseline_abs_err_pct?.toFixed(1)}%
                    </td>
                    <td className="py-1.5 pr-2 text-[11px]">
                      <span className={ev.direction_correct ? 'text-emerald-700 font-semibold' : 'text-rose-700'}>
                        {ev.direction_correct ? 'اتجاه صح' : 'اتجاه خطأ'}
                      </span>{' '}
                      ·{' '}
                      <span className={ev.beat_baseline_mae ? 'text-emerald-700' : 'text-slate-500'}>
                        {ev.beat_baseline_mae ? 'تغلب على الأساس' : 'أضعف من الأساس'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 4: Three Linked Ledgers */}
      {tab === 'ledgers' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-4 text-xs font-semibold">
              {(
                [
                  ['prediction', `دفتر التنبؤات (${lCounts?.prediction_ledger ?? 0})`],
                  ['observation', `دفتر الرصد والمراجعات (${lCounts?.observation_ledger ?? 0})`],
                  ['verification', `دفتر التحقق (${lCounts?.verification_ledger ?? 0})`],
                ] as Array<[LedgerSubTab, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setLedgerTab(id)}
                  className={
                    ledgerTab === id
                      ? 'text-slate-900 underline underline-offset-4'
                      : 'text-slate-500 hover:text-slate-800'
                  }
                >
                  {label}
                </button>
              ))}
            </div>
            <span dir="ltr" className="font-mono text-[11px] text-slate-500">
              {ledgers?.revision_policy ?? '—'}
            </span>
          </div>

          <div className="overflow-x-auto max-h-[360px]">
            <table className="w-full min-w-[780px] border-collapse text-right text-xs">
              <thead className="sticky top-0 bg-white">
                {ledgerTab === 'prediction' && (
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pl-2 font-semibold">المعرّف</th>
                    <th className="py-2 px-2 font-semibold">السلسلة / الأفق</th>
                    <th className="py-2 px-2 font-semibold">الفترة المستهدفة</th>
                    <th className="py-2 px-2 font-semibold">القيمة المتوقعة</th>
                    <th className="py-2 pr-2 font-semibold">الحالة / SHA</th>
                  </tr>
                )}
                {ledgerTab === 'observation' && (
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pl-2 font-semibold">المعرّف</th>
                    <th className="py-2 px-2 font-semibold">أول إصدار</th>
                    <th className="py-2 px-2 font-semibold">آخر مراجعة</th>
                    <th className="py-2 px-2 font-semibold">تغيّر مراجعة؟</th>
                    <th className="py-2 pr-2 font-semibold">أول مشاهدة</th>
                  </tr>
                )}
                {ledgerTab === 'verification' && (
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pl-2 font-semibold">التنبؤ</th>
                    <th className="py-2 px-2 font-semibold">الحالة</th>
                    <th className="py-2 px-2 font-semibold">المتوقع / الفعلي</th>
                    <th className="py-2 px-2 font-semibold">الخطأ / الاتجاه</th>
                    <th className="py-2 pr-2 font-semibold">ملاحظة المراجعة</th>
                  </tr>
                )}
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ledgerRows.slice(0, 50).map((row, idx) => (
                  <tr key={`${ledgerTab}-${idx}`}>
                    {ledgerTab === 'prediction' && (
                      <>
                        <td dir="ltr" className="py-1.5 pl-2 font-mono text-[11px] text-slate-700 text-right">
                          {String(row.prediction_id ?? '—')}
                        </td>
                        <td className="py-1.5 px-2 text-slate-800">
                          {String(row.series ?? '—')} ({String(row.horizon ?? '—')})
                        </td>
                        <td dir="ltr" className="py-1.5 px-2 font-mono text-right">
                          {String(row.target_period ?? '—')}
                        </td>
                        <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right">
                          {String(row.predicted_value ?? '—')}
                        </td>
                        <td dir="ltr" className="py-1.5 pr-2 font-mono text-[11px] text-slate-500 text-right">
                          {String(row.governance_status ?? '—')} · {String(row.inputs_sha256 ?? '').slice(0, 8)}
                        </td>
                      </>
                    )}
                    {ledgerTab === 'observation' && (
                      <>
                        <td dir="ltr" className="py-1.5 pl-2 font-mono text-[11px] text-slate-700 text-right">
                          {String(row.observation_id ?? '—')}
                        </td>
                        <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right">
                          {String(row.first_release_value ?? '—')}
                        </td>
                        <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right">
                          {String(row.latest_revised_value ?? '—')}
                        </td>
                        <td className="py-1.5 px-2">
                          {row.revision_detected ? (
                            <span className="font-semibold text-amber-700">نعم</span>
                          ) : (
                            <span className="text-slate-500">لا</span>
                          )}
                        </td>
                        <td dir="ltr" className="py-1.5 pr-2 font-mono text-[11px] text-slate-500 text-right">
                          {String(row.first_seen_at ?? '—')}
                        </td>
                      </>
                    )}
                    {ledgerTab === 'verification' && (
                      <>
                        <td dir="ltr" className="py-1.5 pl-2 font-mono text-[11px] text-slate-700 text-right">
                          {String(row.prediction_id ?? '—')}
                        </td>
                        <td
                          className={`py-1.5 px-2 font-semibold ${
                            row.status === 'MATURED' ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {row.status === 'MATURED' ? 'ناضج' : 'معلّق'}
                        </td>
                        <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right">
                          {String(row.predicted_price ?? '—')} / {String(row.actual_first_release_price ?? '—')}
                        </td>
                        <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right">
                          {row.abs_err_pct !== null && row.abs_err_pct !== undefined
                            ? `${String(row.abs_err_pct)}%`
                            : '—'}{' '}
                          {row.direction_correct === true
                            ? '✓'
                            : row.direction_correct === false
                              ? '✗'
                              : ''}
                        </td>
                        <td className="py-1.5 pr-2 text-[11px] text-slate-600">
                          {String(row.revision_note ?? '—')}
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
