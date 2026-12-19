import {Activity, AlertTriangle, CheckCircle2, Eye, ShieldAlert} from 'lucide-react';
import {useState} from 'react';

interface PageHinkleyBlock {
  n: number;
  ph_stat: number;
  ph_delta: number;
  ph_lambda: number;
  ph_alert: boolean;
  note: string;
}

interface PsiBlock {
  psi: number | null;
  severity?: string;
  status: string;
  reliable_sample?: boolean;
  bins: number;
}

interface TacticalSeriesDrift {
  series: string;
  n_matured: number;
  data_completeness_pct?: number | null;
  missing_actual_count?: number;
  mean_abs_err_pct: number | null;
  mae_prior_half_pct: number | null;
  mae_recent_half_pct: number | null;
  mae_trend_pct: number | null;
  psi_direction?: string;
  dir_hit_pct: number | null;
  active_band_mode?: string;
  band_cov_pct: number | null;
  legacy_band_cov_pct?: number | null;
  band_cov_gap_vs_80_pct: number | null;
  brier_band_cov: number | null;
  beat_baseline_pct: number | null;
  page_hinkley: PageHinkleyBlock;
  psi: PsiBlock;
  drift_diagnosis?: string;
  rolling_26w_oos?: {
    horizon: string;
    oos_skill: number | null;
    dir_acc_pct: number | null;
    p10_p90_coverage_pct: number | null;
    cw_nw_hac_t: number | null;
    dm_nw_hac_t: number | null;
  } | null;
  status: 'STABLE' | 'WATCH' | 'DRIFT_ALERT' | 'COLLECTING_SAMPLE';
}

interface L5AuditRow {
  asset_id: string;
  label_ar: string;
  horizon: string;
  ret_r2_vs_l0_pct: number;
  vol_r2_vs_l0_pct: number;
  delta_ret_r2_vs_l4_pct: number;
  delta_vol_r2_vs_l4_pct: number;
  ret_cw_t_vs_l0: number;
  vol_cw_t_vs_l0: number;
  dir_acc_pct: number | null;
  last52_band_cov_pct: number | null;
  ret_top_features: string[];
  vol_top_features: string[];
  advisory_status: 'STRONG_EDGE' | 'STABLE' | 'THIN_WATCH';
}

interface CpuLpRow {
  signal_id: string;
  signal_label: string;
  signal_group: string;
  asset_id: string;
  asset_label_ar: string;
  target: string;
  horizon_months: number;
  span: string;
  n_obs: number;
  lp_irf_1sd_pct: number;
  lp_hac_se: number;
  lp_hac_t: number;
  lp_p_two_sided: number;
  oos_n: number;
  oos_r2_lift_pct: number | null;
  oos_cw_hac_t: number | null;
  oos_dm_hac_t: number | null;
  verdict: 'PROVEN_LIFT' | 'WATCHLIST' | 'REJECTED';
}

interface ConformalRow {
  asset_id: string;
  label_ar: string;
  horizon: string;
  spot_price: number | null;
  full_oos_raw_cov_pct: number | null;
  full_oos_conformal_cov_pct: number | null;
  full_oos_raw_winkler_pct: number | null;
  full_oos_conformal_winkler_pct: number | null;
  recent_26w_raw_cov_pct: number | null;
  recent_26w_conformal_cov_pct: number | null;
  recent_26w_raw_winkler_pct: number | null;
  recent_26w_conformal_winkler_pct: number | null;
  winkler_improved_full_oos: boolean;
  winkler_improved_recent_26w: boolean;
  live_legacy_p10_pct: number | null;
  live_legacy_p90_pct: number | null;
  live_conformal_p10_pct: number | null;
  live_conformal_p90_pct: number | null;
  live_conformal_p10_price: number | null;
  live_conformal_p90_price: number | null;
  recommended_band_mode: string;
  promoted_to_active?: boolean;
}

export interface DriftMonitorReport {
  schema_version?: string;
  generated_at?: string;
  is_imputed?: boolean;
  advisory_only_on_frozen_weights?: boolean;
  l5_live_monitor?: {
    n_total: number;
    n_matured: number;
    n_awaiting: number;
    next_maturation_date: string | null;
    in_band_pct: number | null;
    dir_acc_pct: number | null;
    mean_abs_err_pct: number | null;
    required_min_n_for_drift: number;
    drift_status: string;
    page_hinkley: PageHinkleyBlock;
  };
  tactical_drift_monitor?: {
    total_matured_rows: number;
    total_awaiting_rows: number;
    overall_data_completeness_pct?: number | null;
    overall_dir_hit_pct: number | null;
    overall_band_cov_pct: number | null;
    overall_legacy_band_cov_pct?: number | null;
    overall_band_cov_gap_vs_80_pct: number | null;
    overall_beat_baseline_pct: number | null;
    psi_thresholds?: {
      stable: string;
      moderate: string;
      high: string;
      severe: string;
      min_reliable_n: number;
    };
    status_counts: Record<string, number>;
    series: TacticalSeriesDrift[];
  };
  conformal_calibration_summary?: {
    method: string;
    target_coverage_pct: number;
    total_asset_horizons: number;
    conformal_recommended_count: number;
    conformal_promoted_count?: number;
    rows: ConformalRow[];
  };
  l5_feature_advantage_audit?: {
    advisory_only: boolean;
    auto_mutates_frozen_weights: boolean;
    pruning_summary: {
      total_asset_horizons: number;
      vol_l5_beats_l4_dense: number | null;
      ret_l5_beats_l4_dense: number | null;
    };
    status_counts: Record<string, number>;
    rows: L5AuditRow[];
  };
  cpu_and_local_projections?: {
    status: string;
    frequency: string;
    disaggregated_to_weekly: boolean;
    cpu_meta?: {
      first_month?: string | null;
      last_month?: string | null;
      rows?: number;
      source_cutoff_note?: string;
      signal_spans?: Record<string, {count: number; first: string | null; last: string | null}>;
    };
    verdict_counts?: {
      CPU?: {PROVEN_LIFT: number; WATCHLIST: number; REJECTED: number};
      GPR?: {PROVEN_LIFT: number; WATCHLIST: number; REJECTED: number};
    };
    cpu_headline_ar?: string;
    cpu_highlights?: CpuLpRow[];
    gpr_comparison_highlights?: CpuLpRow[];
    all_tests_count?: number;
  };
}

interface Props {
  report?: DriftMonitorReport | null;
}

const ASSET_AR: Record<string, string> = {
  sp500: 'S&P 500',
  brent_fred: 'برنت فوري',
  brent_bzf: 'برنت آجل',
  gold: 'الذهب',
  wheat: 'القمح',
  hh_gas: 'هنري هب',
};

function fmtSigned(v: number | null | undefined, digits = 2, suffix = ''): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  return `${v > 0 ? '+' : ''}${v.toFixed(digits)}${suffix}`;
}

function statusMeta(st: string): {label: string; cls: string; icon: typeof CheckCircle2} {
  switch (st) {
    case 'STABLE':
    case 'STRONG_EDGE':
    case 'PROVEN_LIFT':
      return {label: st, cls: 'text-emerald-700', icon: CheckCircle2};
    case 'WATCH':
    case 'WATCHLIST':
    case 'THIN_WATCH':
      return {label: st, cls: 'text-amber-700', icon: Eye};
    case 'DRIFT_ALERT':
      return {label: st, cls: 'text-red-700', icon: ShieldAlert};
    default:
      return {label: st, cls: 'text-slate-600', icon: AlertTriangle};
  }
}

export function DriftMonitorPanel({report}: Props) {
  const [activeTab, setActiveTab] = useState<'drift' | 'conformal' | 'l5_audit' | 'cpu_lp'>('drift');

  if (!report) return null;

  const l5 = report.l5_live_monitor;
  const tac = report.tactical_drift_monitor;
  const conf = report.conformal_calibration_summary;
  const audit = report.l5_feature_advantage_audit;
  const cpu = report.cpu_and_local_projections;

  const tacCounts = tac?.status_counts ?? {};
  const auditCounts = audit?.status_counts ?? {};
  const cpuVc = cpu?.verdict_counts?.CPU ?? {PROVEN_LIFT: 0, WATCHLIST: 0, REJECTED: 0};
  const gprVc = cpu?.verdict_counts?.GPR ?? {PROVEN_LIFT: 0, WATCHLIST: 0, REJECTED: 0};

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <Activity className="h-3.5 w-3.5 text-slate-700" />
            <span>مراقبة انحراف الدقة وإعادة المعايرة الاستشارية (Drift Monitor)</span>
            <span aria-hidden="true">·</span>
            <span dir="ltr" className="font-mono text-slate-600">
              is_imputed={String(report.is_imputed ?? false)} · advisory_only=true
            </span>
          </div>
          <h2 className="text-lg font-bold text-slate-900">
            رصد الانحراف الأسبوعي وتقييم ميزات L5 واختبار مؤشر CPU الشهري (Jordà LP)
          </h2>
          <p className="text-xs leading-relaxed text-slate-600">
            يكتشف تلقائياً متى يضيق نطاق الثقة أو يتدهور الخطأ باستخدام{' '}
            <span dir="ltr" className="font-mono">Page-Hinkley</span> و{' '}
            <span dir="ltr" className="font-mono">PSI</span> بدون تعديل أوزان{' '}
            <span dir="ltr" className="font-mono">L5_SELECTIVE</span> المجمدة بصمت؛ ويفحص مؤشر{' '}
            <span dir="ltr" className="font-mono">CPU</span> الرسمي بتردده الشهري الأصلي فقط دون تفكيك أسبوعي مصطنع.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('drift')}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'drift'
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            انحراف السلاسل ({tac?.series?.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('conformal')}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'conformal'
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            معايرة Conformal المُفعَّلة ({conf?.conformal_promoted_count ?? conf?.conformal_recommended_count ?? 0}/{conf?.total_asset_horizons ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('l5_audit')}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'l5_audit'
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            ميزة L5 الاستشارية ({audit?.rows?.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('cpu_lp')}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'cpu_lp'
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            اختبار CPU و Jordà LP
          </button>
        </div>
      </div>

      {/* 4-column summary strip */}
      <div className="grid grid-cols-1 divide-y divide-slate-200 rounded-lg border border-slate-200 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x lg:divide-x-reverse text-xs">
        <div className="p-3.5">
          <div className="text-slate-500">جاهزية مراقبة L5 المجمدة حياً</div>
          <div dir="ltr" className="mt-1 font-mono text-sm font-bold text-slate-900 tabular-nums text-right">
            {l5?.n_matured ?? 0}/{l5?.n_total ?? 18} matured
          </div>
          <div className="mt-0.5 text-[11px] text-amber-700">
            {l5?.drift_status === 'INSUFFICIENT_LIVE_N'
              ? `بانتظار بلوغ n≥${l5.required_min_n_for_drift} لتفعيل Page-Hinkley الحي`
              : l5?.drift_status ?? '—'}
          </div>
        </div>

        <div className="p-3.5">
          <div className="text-slate-500">حالة السلاسل التكتيكية ({tac?.total_matured_rows ?? 0} صف ناضج)</div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-sm font-bold tabular-nums">
            <span className="text-emerald-700">{tacCounts.STABLE ?? 0} STABLE</span>
            <span className="text-amber-700">{tacCounts.WATCH ?? 0} WATCH</span>
            <span className="text-red-700">{tacCounts.DRIFT_ALERT ?? 0} ALERT</span>
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            اكتمال البيانات: {tac?.overall_data_completeness_pct ?? 100}% · تغطية نطاق{' '}
            <span dir="ltr" className="font-mono">P10–P90</span>: {tac?.overall_band_cov_pct ?? '—'}% (
            <span dir="ltr" className="font-mono">
              {fmtSigned(tac?.overall_band_cov_gap_vs_80_pct, 1, ' pts')}
            </span>
            )
          </div>
        </div>

        <div className="p-3.5">
          <div className="text-slate-500">تدقيق أفضلية L5 مقابل L4 (استشاري)</div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-sm font-bold tabular-nums">
            <span className="text-emerald-700">{auditCounts.STRONG_EDGE ?? 0} STRONG</span>
            <span className="text-slate-700">{auditCounts.STABLE ?? 0} STABLE</span>
            <span className="text-amber-700">{auditCounts.THIN_WATCH ?? 0} WATCH</span>
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            تفوق على L4: تقلب {audit?.pruning_summary?.vol_l5_beats_l4_dense ?? '—'}/18 · عائد{' '}
            {audit?.pruning_summary?.ret_l5_beats_l4_dense ?? '—'}/18
          </div>
        </div>

        <div className="p-3.5">
          <div className="text-slate-500">حكم مؤشر CPU الشهري مقابل GPR</div>
          <div dir="ltr" className="mt-1 font-mono text-sm font-bold text-slate-900 tabular-nums text-right">
            CPU: {cpuVc.PROVEN_LIFT}/{cpuVc.WATCHLIST}/{cpuVc.REJECTED}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            (إثبات/مراقبة/رفض) · مقارنة GPR:{' '}
            <span dir="ltr" className="font-mono font-semibold text-emerald-700">
              {gprVc.PROVEN_LIFT} PROVEN_LIFT
            </span>
          </div>
        </div>
      </div>

      {/* Tab 1: Per-Series Tactical Drift Table */}
      {activeTab === 'drift' && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2.5 pl-3 font-semibold">السلسلة</th>
                <th className="py-2.5 px-2 font-semibold">n</th>
                <th className="py-2.5 px-2 font-semibold">اكتمال البيانات</th>
                <th className="py-2.5 px-2 font-semibold">متوسط الخطأ MAE</th>
                <th className="py-2.5 px-2 font-semibold">الاتجاه%</th>
                <th className="py-2.5 px-2 font-semibold">تغطية النطاق P10–P90</th>
                <th className="py-2.5 px-2 font-semibold">فارق عن 80%</th>
                <th className="py-2.5 px-2 font-semibold">تفوق الأساس%</th>
                <th className="py-2.5 px-2 font-semibold">PSI (واتجاه الخطأ)</th>
                <th className="py-2.5 pr-2 font-semibold">الحالة والتشخيص</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(tac?.series ?? []).map((row) => {
                const st = statusMeta(row.status);
                const Icon = st.icon;
                const gapLow = (row.band_cov_gap_vs_80_pct ?? 0) < -15;
                const isImproving = row.psi_direction === 'IMPROVING_ERR_LOWER';
                const isWorsening = row.psi_direction === 'WORSENING_ERR_HIGHER';
                const diagLabel =
                  row.drift_diagnosis === 'DATA_COMPLETENESS_ISSUE'
                    ? 'نقص بيانات بالمصدر'
                    : row.drift_diagnosis === 'MODEL_INTERVAL_TOO_NARROW'
                      ? 'نطاق P10–P90 أضيق من التقلب'
                      : row.drift_diagnosis === 'ERROR_DRIFT_WORSENING'
                        ? 'تدهور الخطأ'
                        : row.drift_diagnosis === 'MODEL_CALIBRATION_WATCH'
                          ? 'مراقبة معايرة النموذج'
                          : isImproving
                            ? 'تحسّن وانخفاض الخطأ'
                            : 'مستقر';
                return (
                  <tr key={row.series} className="hover:bg-slate-50/70">
                    <td className="py-2.5 pl-3 font-semibold text-slate-900">{row.series}</td>
                    <td dir="ltr" className="py-2.5 px-2 font-mono tabular-nums text-right text-slate-700">
                      {row.n_matured}
                    </td>
                    <td dir="ltr" className="py-2.5 px-2 font-mono tabular-nums text-right text-emerald-700">
                      {row.data_completeness_pct !== null && row.data_completeness_pct !== undefined
                        ? `${row.data_completeness_pct.toFixed(0)}%`
                        : '100%'}
                    </td>
                    <td dir="ltr" className="py-2.5 px-2 font-mono tabular-nums text-right text-slate-800">
                      <div>{row.mean_abs_err_pct !== null ? `${row.mean_abs_err_pct.toFixed(2)}%` : '—'}</div>
                      {row.mae_prior_half_pct !== null && row.mae_recent_half_pct !== null && (
                        <div className="text-[10px] text-slate-400">
                          {row.mae_prior_half_pct.toFixed(1)}→{row.mae_recent_half_pct.toFixed(1)}%
                        </div>
                      )}
                    </td>
                    <td dir="ltr" className="py-2.5 px-2 font-mono tabular-nums text-right text-slate-800">
                      {row.dir_hit_pct !== null ? `${row.dir_hit_pct.toFixed(1)}%` : '—'}
                    </td>
                    <td dir="ltr" className="py-2.5 px-2 font-mono tabular-nums text-right text-slate-800">
                      <div>{row.band_cov_pct !== null ? `${row.band_cov_pct.toFixed(1)}%` : '—'}</div>
                      {row.legacy_band_cov_pct !== null &&
                        row.legacy_band_cov_pct !== undefined &&
                        row.band_cov_pct !== null &&
                        Math.abs(row.legacy_band_cov_pct - row.band_cov_pct) >= 0.1 && (
                          <div className="text-[10px] text-slate-400">
                            قديم {row.legacy_band_cov_pct.toFixed(1)}%
                          </div>
                        )}
                      {row.active_band_mode === 'CONFORMAL_ADAPTIVE' && (
                        <div className="text-[10px] text-emerald-700">Conformal</div>
                      )}
                      {row.active_band_mode === 'MIXED' && (
                        <div className="text-[10px] text-slate-500">Mixed</div>
                      )}
                    </td>
                    <td
                      dir="ltr"
                      className={`py-2.5 px-2 font-mono font-semibold tabular-nums text-right ${
                        gapLow ? 'text-red-700' : 'text-slate-700'
                      }`}
                    >
                      {fmtSigned(row.band_cov_gap_vs_80_pct, 1, ' pts')}
                    </td>
                    <td dir="ltr" className="py-2.5 px-2 font-mono tabular-nums text-right text-slate-800">
                      {row.beat_baseline_pct !== null ? `${row.beat_baseline_pct.toFixed(1)}%` : '—'}
                    </td>
                    <td className="py-2.5 px-2 text-right">
                      <div
                        dir="ltr"
                        className={`font-mono tabular-nums ${
                          row.psi.reliable_sample && isWorsening
                            ? 'font-bold text-red-700'
                            : 'text-slate-600'
                        }`}
                      >
                        {row.psi.psi !== null ? row.psi.psi.toFixed(2) : 'n<12'}
                        {row.psi.psi !== null && !row.psi.reliable_sample && (
                          <span className="text-[10px] text-slate-400"> (n&lt;24)</span>
                        )}
                      </div>
                      {row.psi.psi !== null && (
                        <div
                          className={`text-[10px] ${
                            isImproving ? 'text-emerald-700' : isWorsening ? 'text-red-700' : 'text-slate-400'
                          }`}
                        >
                          {isImproving ? '↓ تحسّن الخطأ' : isWorsening ? '↑ تفاقم الخطأ' : 'ثابت'}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 pr-2 whitespace-nowrap">
                      <span className={`inline-flex items-center gap-1 font-mono font-semibold ${st.cls}`}>
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                        <span dir="ltr">{st.label}</span>
                      </span>
                      <div className="text-[10px] text-slate-500">{diagLabel}</div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
            تمييز منهجي: <strong>اكتمال البيانات</strong> يقيس توفر الأسعار الفعلية من المصدر (صفر قيم مفقودة)، بينما{' '}
            <strong>تغطية نطاق P10–P90</strong> تقيس دقة اتساع هامش عدم اليقين للنموذج مقارنةً بـ{' '}
            <span dir="ltr" className="font-mono">80%</span>. عتبات <span dir="ltr" className="font-mono">PSI</span> القياسية:{' '}
            <span dir="ltr" className="font-mono">&lt;0.10</span> مستقر،{' '}
            <span dir="ltr" className="font-mono">0.10–0.25</span> متوسط،{' '}
            <span dir="ltr" className="font-mono">0.25–0.50</span> مرتفع،{' '}
            <span dir="ltr" className="font-mono">≥0.50</span> شديد (ومؤشر استرشادي فقط عندما{' '}
            <span dir="ltr" className="font-mono">n&lt;24</span> أو عند انخفاض الخطأ).
          </p>
        </div>
      )}

      {/* Tab 1b: Strictly Causal Conformal Prediction P10-P90 Calibration */}
      {activeTab === 'conformal' && (
        <div className="space-y-3">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] border-collapse text-right text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pl-2 font-semibold">الأصل</th>
                  <th className="py-2 px-2 font-semibold">الأفق</th>
                  <th className="py-2 px-2 font-semibold">تغطية 21 سنة (قديم←مُعايَر)</th>
                  <th className="py-2 px-2 font-semibold">تغطية آخر 26 أسبوعاً</th>
                  <th className="py-2 px-2 font-semibold">درجة Winkler 26w (الأقل أفضل)</th>
                  <th className="py-2 px-2 font-semibold">النطاق الحي القديم</th>
                  <th className="py-2 px-2 font-semibold">النطاق الحي Conformal</th>
                  <th className="py-2 pr-2 font-semibold">التوصية</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(conf?.rows ?? []).map((r) => {
                  const useConf = r.recommended_band_mode === 'CONFORMAL_ADAPTIVE';
                  return (
                    <tr key={`${r.asset_id}-${r.horizon}`} className="hover:bg-slate-50/70">
                      <td className="py-2 pl-2 font-semibold text-slate-900">{r.label_ar}</td>
                      <td dir="ltr" className="py-2 px-2 font-mono text-slate-700 text-right">
                        {r.horizon}
                      </td>
                      <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-right text-slate-700">
                        {r.full_oos_raw_cov_pct?.toFixed(1) ?? '—'}% →{' '}
                        <span className="font-semibold text-slate-900">
                          {r.full_oos_conformal_cov_pct?.toFixed(1) ?? '—'}%
                        </span>
                      </td>
                      <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-right text-slate-700">
                        {r.recent_26w_raw_cov_pct?.toFixed(1) ?? '—'}% →{' '}
                        <span className={useConf ? 'font-bold text-emerald-700' : 'font-semibold text-slate-900'}>
                          {r.recent_26w_conformal_cov_pct?.toFixed(1) ?? '—'}%
                        </span>
                      </td>
                      <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-right text-slate-700">
                        {r.recent_26w_raw_winkler_pct?.toFixed(2) ?? '—'} →{' '}
                        <span
                          className={
                            r.winkler_improved_recent_26w ? 'font-bold text-emerald-700' : 'text-red-700'
                          }
                        >
                          {r.recent_26w_conformal_winkler_pct?.toFixed(2) ?? '—'}
                        </span>
                      </td>
                      <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-right text-slate-500">
                        [{fmtSigned(r.live_legacy_p10_pct, 1)} .. {fmtSigned(r.live_legacy_p90_pct, 1)}%]
                      </td>
                      <td dir="ltr" className="py-2 px-2 font-mono font-semibold tabular-nums text-right text-slate-900">
                        [{fmtSigned(r.live_conformal_p10_pct, 1)} .. {fmtSigned(r.live_conformal_p90_pct, 1)}%]
                      </td>
                      <td className="py-2 pr-2 whitespace-nowrap">
                        <span
                          dir="ltr"
                          className={`font-mono text-[11px] font-bold ${
                            useConf ? 'text-emerald-700' : 'text-slate-500'
                          }`}
                        >
                          {useConf && r.promoted_to_active ? 'ACTIVE · CONFORMAL' : r.recommended_band_mode}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] leading-relaxed text-slate-500">
            تم تفعيل معايرة <span dir="ltr" className="font-mono">Volatility-Scaled Split-Conformal</span> رسمياً
            كنطاق أساسي في الحالات الـ{' '}
            <span dir="ltr" className="font-mono">
              {conf?.conformal_promoted_count ?? conf?.conformal_recommended_count ?? 0}/
              {conf?.total_asset_horizons ?? 0}
            </span>{' '}
            المثبتة (تحسن <span dir="ltr" className="font-mono">Winkler Score</span> في آخر 26 أسبوعاً واقتراب التغطية
            من <span dir="ltr" className="font-mono">80%</span>)، مع الاحتفاظ بعمود النطاق التقليدي للمقارنة والتدقيق؛
            بينما يُبقى الأفق <span dir="ltr" className="font-mono">12w</span> والحالات غير المتفوقة على{' '}
            <span dir="ltr" className="font-mono">LEGACY_STATIC_260W</span>.
          </p>
        </div>
      )}

      {/* Tab 2: L5 Feature Advantage Advisory Grid */}
      {activeTab === 'l5_audit' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 text-xs">
            {(audit?.rows ?? []).map((row) => {
              const st = statusMeta(row.advisory_status);
              return (
                <div
                  key={`${row.asset_id}-${row.horizon}`}
                  className="rounded-lg border border-slate-200 bg-slate-50/50 p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">
                      {ASSET_AR[row.asset_id] ?? row.label_ar}{' '}
                      <span dir="ltr" className="font-mono text-slate-500">
                        ({row.horizon})
                      </span>
                    </span>
                    <span dir="ltr" className={`font-mono text-[11px] font-bold ${st.cls}`}>
                      {row.advisory_status}
                    </span>
                  </div>
                  <div dir="ltr" className="grid grid-cols-2 gap-1.5 font-mono text-[11px] text-slate-700 text-right">
                    <div>
                      <span className="text-slate-500">Ret R²: </span>
                      <span className={row.ret_r2_vs_l0_pct > 0 ? 'font-semibold text-emerald-700' : 'text-red-700'}>
                        {fmtSigned(row.ret_r2_vs_l0_pct, 2, '%')}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">Vol R²: </span>
                      <span className={row.vol_r2_vs_l0_pct > 0 ? 'font-semibold text-emerald-700' : 'text-red-700'}>
                        {fmtSigned(row.vol_r2_vs_l0_pct, 2, '%')}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">ΔRet vs L4: </span>
                      <span>{fmtSigned(row.delta_ret_r2_vs_l4_pct, 2)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">ΔVol vs L4: </span>
                      <span>{fmtSigned(row.delta_vol_r2_vs_l4_pct, 2)}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <p className="text-[11px] text-slate-500">
            هذه اللوحة استشارية فقط (<span dir="ltr" className="font-mono">auto_mutates_frozen_weights=false</span>): لا
            تعدّل الأوزان المجمّدة تلقائياً، بل تحدد المرشحين للمراجعة أثناء إعادة التشغيل الأسبوعي يوم الجمعة.
          </p>
        </div>
      )}

      {/* Tab 3: Official CPU Monthly & Jordà (2005) Local Projections */}
      {activeTab === 'cpu_lp' && (
        <div className="space-y-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-xs space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-slate-900">
                النتيجة الإمبيريقية لمؤشر عدم يقين السياسات المناخية (CPU — شهري أصلي)
              </span>
              <span dir="ltr" className="font-mono text-[11px] text-slate-600">
                {cpu?.cpu_meta?.first_month ?? '1985-01'} .. {cpu?.cpu_meta?.last_month ?? '2026-04'} ·{' '}
                {cpu?.cpu_meta?.rows ?? 0} mo · MONTHLY_NATIVE
              </span>
            </div>
            <p className="text-slate-700">{cpu?.cpu_headline_ar}</p>
            <p className="text-[11px] text-slate-500">
              المصدر الرسمي (<span dir="ltr" className="font-mono">Gavriilidis, Känzig, Raghavan &amp; Stock 2026</span>):
              في ملف <span dir="ltr" className="font-mono">cpu_2026-05.xlsx</span> الأصلي، تمتد مؤشرات الأخبار{' '}
              <span dir="ltr" className="font-mono">cpu_index_narrow / broad</span> حتى{' '}
              <span dir="ltr" className="font-mono">2026-04</span>، بينما يتوقف عمودا{' '}
              <span dir="ltr" className="font-mono">cpu_instrument / cpu_shock</span> عند{' '}
              <span dir="ltr" className="font-mono">2019-12</span> من تصميم المؤلفين أنفسهم (ليست مشكلة اقتطاع لدينا).
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] border-collapse text-right text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pl-2 font-semibold">الإشارة</th>
                  <th className="py-2 px-2 font-semibold">الأصل</th>
                  <th className="py-2 px-2 font-semibold">الهدف</th>
                  <th className="py-2 px-2 font-semibold">الأفق</th>
                  <th className="py-2 px-2 font-semibold">n</th>
                  <th className="py-2 px-2 font-semibold">Jordà IRF (1SD)</th>
                  <th className="py-2 px-2 font-semibold">HAC t</th>
                  <th className="py-2 px-2 font-semibold">OOS Lift%</th>
                  <th className="py-2 px-2 font-semibold">CW / DM t</th>
                  <th className="py-2 pr-2 font-semibold">الحكم</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[
                  ...(cpu?.gpr_comparison_highlights ?? []).slice(0, 2),
                  ...(cpu?.cpu_highlights ?? []).slice(0, 8),
                ].map((r) => {
                  const st = statusMeta(r.verdict);
                  return (
                    <tr key={`${r.signal_id}-${r.asset_id}-${r.target}-${r.horizon_months}`} className="hover:bg-slate-50/70">
                      <td className="py-2 pl-2 font-medium text-slate-900">
                        <span dir="ltr" className="font-mono text-[11px]">{r.signal_id}</span>
                      </td>
                      <td className="py-2 px-2 text-slate-800">{r.asset_label_ar}</td>
                      <td dir="ltr" className="py-2 px-2 font-mono text-[11px] text-slate-600 text-right">
                        {r.target}
                      </td>
                      <td dir="ltr" className="py-2 px-2 font-mono text-slate-800 text-right">
                        {r.horizon_months}m
                      </td>
                      <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-slate-600 text-right">
                        {r.n_obs}
                      </td>
                      <td dir="ltr" className="py-2 px-2 font-mono font-semibold tabular-nums text-right text-slate-900">
                        {fmtSigned(r.lp_irf_1sd_pct, 2, '%')}
                      </td>
                      <td
                        dir="ltr"
                        className={`py-2 px-2 font-mono tabular-nums text-right ${
                          Math.abs(r.lp_hac_t) >= 1.96 ? 'font-bold text-slate-900' : 'text-slate-600'
                        }`}
                      >
                        {fmtSigned(r.lp_hac_t, 2)}
                      </td>
                      <td
                        dir="ltr"
                        className={`py-2 px-2 font-mono tabular-nums text-right ${
                          (r.oos_r2_lift_pct ?? 0) > 0 ? 'font-semibold text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {fmtSigned(r.oos_r2_lift_pct, 2, '%')}
                      </td>
                      <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-right text-slate-700">
                        {fmtSigned(r.oos_cw_hac_t, 2)} / {fmtSigned(r.oos_dm_hac_t, 2)}
                      </td>
                      <td className="py-2 pr-2 whitespace-nowrap">
                        <span dir="ltr" className={`font-mono text-[11px] font-bold ${st.cls}`}>
                          {st.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
