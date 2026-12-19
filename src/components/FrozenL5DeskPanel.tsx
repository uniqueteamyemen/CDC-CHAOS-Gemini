export interface FrozenPredictionRow {
  record_id: string;
  asset_id: string;
  horizon: string;
  as_of_date: string;
  target_date: string;
  model_layer: string;
  lag_mode: string;
  spot_price: number;
  projected_price: number;
  predicted_pct: number;
  band_low_price: number;
  band_high_price: number;
  expected_abs_move_pct: number;
  ret_chosen_core?: string;
  ret_selected_features?: string[];
  vol_selected_features?: string[];
  payload_sha256: string;
  frozen_at: string;
}

export interface FrozenVerificationRow {
  record_id: string;
  status: string;
  actual_price: number | null;
  actual_pct: number | null;
  abs_err_pct: number | null;
  in_band: boolean | null;
  dir_correct: boolean | null;
}

interface PerfBlock {
  weeks: number;
  cagr_pct: number;
  ann_vol_pct: number;
  sharpe: number;
  sortino: number;
  max_drawdown_pct: number;
  calmar: number;
  avg_exposure: number;
  total_cost_bps: number;
}

export interface FrozenL5DeskReport {
  schema_version?: string;
  generated_at?: string;
  production_policy?: {
    active_model_layer: string;
    lag_policy: string;
    excluded_layers: string[];
    transaction_cost_bps: number;
  };
  immutable_live_ledger?: {
    path: string;
    new_rows_appended_this_run: number;
    counts: {
      prediction_ledger: number;
      verification_ledger: number;
      matured_verified: number;
      awaiting_maturation: number;
    };
    parity_ok: boolean;
    predictions: FrozenPredictionRow[];
    verifications: FrozenVerificationRow[];
  };
  risk_sizing_backtest_oos?: {
    label: string;
    transaction_cost_bps: number;
    assets: Array<{
      asset_id: string;
      label_ar: string;
      iv_proxy: string;
      target_ann_vol_pct: number;
      buy_and_hold: PerfBlock;
      rv12_vol_targeted: PerfBlock;
      l2_iv_vol_targeted: PerfBlock;
      sharpe_delta_iv_vs_bh: number;
      drawdown_reduction_pct_pts: number;
      l5_last52_2w_paper: {
        band_coverage_pct: number;
        dir_accuracy_pct: number;
        mae_pct: number;
      };
    }>;
  };
  event_window_regimes?: Array<{
    event_id: string;
    label_ar: string;
    asset_impacts: Array<{
      asset_id: string;
      n_shock_weeks: number;
      n_calm_weeks: number;
      avg_abs_1w_shock_pct: number;
      avg_abs_1w_calm_pct: number;
      shock_to_calm_ratio: number;
    }>;
  }>;
  paid_data_gate?: {
    overall_recommendation: string;
    overall_recommendation_ar: string;
    subscription_hurdles: Array<{
      vendor: string;
      configured: boolean;
      fabricated_data: boolean;
      required_hurdle_ar: string;
      decision_now: string;
    }>;
  };
}

interface Props {
  report?: FrozenL5DeskReport | null;
}

const ASSET_LABEL: Record<string, string> = {
  sp500: 'S&P 500',
  brent_fred: 'برنت فوري',
  brent_bzf: 'برنت آجل',
  gold: 'الذهب',
  wheat: 'القمح',
  hh_gas: 'الغاز',
};

function fmtSigned(v: number | null | undefined, digits = 2, suffix = ''): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  return `${v > 0 ? '+' : ''}${v.toFixed(digits)}${suffix}`;
}

function daysUntilIso(targetIso: string): number {
  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const parts = targetIso.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return 0;
  const targetUtc = Date.UTC(parts[0], parts[1] - 1, parts[2]);
  return Math.round((targetUtc - todayUtc) / 86_400_000);
}

export function FrozenL5DeskPanel({report}: Props) {
  if (!report?.immutable_live_ledger) return null;

  const ledger = report.immutable_live_ledger;
  const verMap = new Map(ledger.verifications.map((v) => [v.record_id, v]));
  const riskAssets = report.risk_sizing_backtest_oos?.assets ?? [];
  const events = report.event_window_regimes ?? [];
  const gate = report.paid_data_gate;

  const totalFrozen = ledger.counts.prediction_ledger;
  const maturedCount = ledger.counts.matured_verified;
  const maturedPct = totalFrozen > 0 ? Math.round((maturedCount / totalFrozen) * 100) : 0;

  const cohorts = Array.from(
    ledger.predictions.reduce((acc, rec) => {
      const key = `${rec.target_date}__${rec.horizon}`;
      const existing = acc.get(key) ?? {
        key,
        targetDate: rec.target_date,
        horizon: rec.horizon,
        items: [] as Array<{rec: FrozenPredictionRow; ver?: FrozenVerificationRow}>,
      };
      existing.items.push({rec, ver: verMap.get(rec.record_id)});
      acc.set(key, existing);
      return acc;
    }, new Map<string, {key: string; targetDate: string; horizon: string; items: Array<{rec: FrozenPredictionRow; ver?: FrozenVerificationRow}>}>()).values(),
  ).sort((a, b) => a.targetDate.localeCompare(b.targetDate) || a.horizon.localeCompare(b.horizon));

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-2 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            مكتب التشغيل المجمّد (L5_SELECTIVE · تأخر L0 فقط)، إدارة المخاطر، وبوابة الاشتراك المدفوع
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            سجل تنبؤات غير قابل للتعديل ببصمة SHA-256 مع استبعاد L6 (التخصيص الزائد)، وتقييم حجم المركز
            بالتقلب المستهدف (تكلفة 10bps)، وشروط حاسمة قبل أي اشتراك مدفوع.
          </p>
        </div>
        <div dir="ltr" className="font-mono text-[11px] text-slate-500 text-right">
          {report.production_policy?.lag_policy} · parity={String(ledger.parity_ok)}
        </div>
      </div>

      {/* Ledger Counters */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs">
          <div className="text-slate-500">إجمالي التنبؤات المجمّدة</div>
          <div dir="ltr" className="mt-1 font-mono text-lg font-bold text-slate-900 text-right tabular-nums">
            {ledger.counts.prediction_ledger}
          </div>
        </div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 text-xs">
          <div className="text-slate-600">مستحقة ومتحقق منها</div>
          <div dir="ltr" className="mt-1 font-mono text-lg font-bold text-emerald-700 text-right tabular-nums">
            {ledger.counts.matured_verified}
          </div>
        </div>
        <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3 text-xs">
          <div className="text-slate-600">بانتظار الاستحقاق الحي</div>
          <div dir="ltr" className="mt-1 font-mono text-lg font-bold text-amber-800 text-right tabular-nums">
            {ledger.counts.awaiting_maturation}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs">
          <div className="text-slate-500">تطابق الدفترين (1:1)</div>
          <div dir="ltr" className={`mt-1 font-mono text-lg font-bold text-right ${ledger.parity_ok ? 'text-emerald-700' : 'text-rose-700'}`}>
            {ledger.parity_ok ? 'OK' : 'FAIL'}
          </div>
        </div>
      </div>

      {/* Visual Maturation Countdown */}
      {cohorts.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 space-y-3">
          <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-xs font-bold text-slate-900">
              العدّ التنازلي لاستحقاق التنبؤات المجمّدة ({maturedCount}/{totalFrozen})
            </div>
            <div dir="ltr" className="font-mono text-[11px] font-semibold text-slate-600 tabular-nums">
              {maturedPct}% MATURED
            </div>
          </div>
          <div
            role="progressbar"
            aria-valuenow={maturedPct}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-2 w-full overflow-hidden rounded-full bg-slate-200"
          >
            <div
              className="h-full rounded-full bg-emerald-600 transition-all duration-300"
              style={{width: `${maturedPct}%`}}
            />
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {cohorts.map((cohort) => {
              const done = cohort.items.filter((i) => i.ver?.status === 'MATURED_VERIFIED').length;
              const total = cohort.items.length;
              const daysLeft = daysUntilIso(cohort.targetDate);
              const allDone = done === total;
              const cohortPct = total > 0 ? Math.round((done / total) * 100) : 0;

              let countdownText = '';
              let statusTone = 'text-slate-600';
              if (allDone) {
                countdownText = 'مكتمل التحقق';
                statusTone = 'text-emerald-700';
              } else if (daysLeft <= 0) {
                countdownText = 'استحق التاريخ · بانتظار الإغلاق';
                statusTone = 'text-amber-800';
              } else if (daysLeft === 1) {
                countdownText = 'متبقٍ يوم واحد';
                statusTone = 'text-blue-900';
              } else if (daysLeft === 2) {
                countdownText = 'متبقٍ يومان';
                statusTone = 'text-blue-900';
              } else {
                countdownText = `متبقٍ ${daysLeft} يوماً`;
                statusTone = 'text-slate-700';
              }

              return (
                <div
                  key={cohort.key}
                  className="rounded-lg border border-slate-200 bg-white p-3 text-xs space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span dir="ltr" className="font-mono font-bold text-slate-900">
                        {cohort.targetDate}
                      </span>
                      <span dir="ltr" className="font-mono text-[10px] font-semibold text-slate-500">
                        ({cohort.horizon})
                      </span>
                    </div>
                    <span dir="ltr" className="font-mono text-[11px] font-bold tabular-nums text-slate-900">
                      {done}/{total}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full rounded-full ${allDone ? 'bg-emerald-600' : daysLeft <= 0 ? 'bg-amber-500' : 'bg-blue-700'}`}
                      style={{width: `${allDone ? 100 : cohortPct}%`}}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-[11px] font-medium ${statusTone}`}>{countdownText}</span>
                    <div className="flex items-center gap-1" aria-label="حالة الأصول">
                      {cohort.items.map(({rec, ver}) => {
                        const verified = ver?.status === 'MATURED_VERIFIED';
                        const label = `${ASSET_LABEL[rec.asset_id] ?? rec.asset_id}: ${verified ? 'متحقق' : daysLeft <= 0 ? 'بانتظار الإغلاق' : 'مجدول'}`;
                        return (
                          <span
                            key={rec.record_id}
                            title={label}
                            className={`h-2.5 w-2.5 rounded-full ${
                              verified
                                ? 'bg-emerald-500'
                                : daysLeft <= 0
                                  ? 'bg-amber-400'
                                  : 'bg-slate-300'
                            }`}
                          />
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Frozen Live Predictions Table */}
      <div className="space-y-2">
        <h3 className="text-xs font-bold text-slate-900">
          1. السجل المستقبلي المجمّد (append-only · SHA-256 · LAG0_ONLY)
        </h3>
        <div className="overflow-x-auto max-h-[300px]">
          <table className="w-full min-w-[820px] border-collapse text-right text-xs">
            <thead className="sticky top-0 bg-white">
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-1.5 pl-2 font-semibold">الأصل / الأفق</th>
                <th className="py-1.5 px-2 font-semibold">التاريخ ← الاستحقاق</th>
                <th className="py-1.5 px-2 font-semibold">الفوري</th>
                <th className="py-1.5 px-2 font-semibold">الهدف المجمّد</th>
                <th className="py-1.5 px-2 font-semibold">النطاق</th>
                <th className="py-1.5 px-2 font-semibold">الميزات المختارة</th>
                <th className="py-1.5 px-2 font-semibold">البصمة</th>
                <th className="py-1.5 pr-2 font-semibold">الحالة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ledger.predictions.map((rec) => {
                const ver = verMap.get(rec.record_id);
                const isMatured = ver?.status === 'MATURED_VERIFIED';
                return (
                  <tr key={rec.record_id} className="hover:bg-slate-50/70">
                    <td className="py-1.5 pl-2 font-semibold text-slate-900">
                      {ASSET_LABEL[rec.asset_id] ?? rec.asset_id}{' '}
                      <span dir="ltr" className="font-mono text-slate-500">{rec.horizon}</span>
                    </td>
                    <td dir="ltr" className="py-1.5 px-2 font-mono text-[11px] text-slate-600 text-right">
                      {rec.as_of_date} → {rec.target_date}
                    </td>
                    <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right">
                      {rec.spot_price}
                    </td>
                    <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums font-semibold text-slate-900 text-right">
                      {rec.projected_price} ({fmtSigned(rec.predicted_pct, 2, '%')})
                    </td>
                    <td dir="ltr" className="py-1.5 px-2 font-mono text-[11px] tabular-nums text-slate-600 text-right">
                      {rec.band_low_price} – {rec.band_high_price}
                    </td>
                    <td dir="ltr" className="py-1.5 px-2 font-mono text-[11px] text-slate-600 text-right">
                      {(rec.ret_selected_features?.length ?? 0) > 0
                        ? rec.ret_selected_features?.join(', ')
                        : 'Core'}
                    </td>
                    <td dir="ltr" className="py-1.5 px-2 font-mono text-[10px] text-slate-500 text-right">
                      {rec.payload_sha256.slice(0, 8)}
                    </td>
                    <td className="py-1.5 pr-2 text-[11px]">
                      {isMatured ? (
                        <span className="font-semibold text-emerald-700">
                          متحقق ({ver?.actual_price})
                        </span>
                      ) : (
                        <span className="text-amber-700">بانتظار الاستحقاق</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Risk Sizing Backtest */}
      {riskAssets.length > 0 && (
        <div className="space-y-2 border-t border-slate-200 pt-4">
          <h3 className="text-xs font-bold text-slate-900">
            2. إدارة المخاطر وحجم المركز بالتقلب المستهدف (L2-VT مقابل الشراء والاحتفاظ · 2012–2026 · تكلفة 10bps)
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] border-collapse text-right text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-1.5 pl-2 font-semibold">الأصل</th>
                  <th className="py-1.5 px-2 font-semibold">BH Sharpe</th>
                  <th className="py-1.5 px-2 font-semibold">L2-VT Sharpe</th>
                  <th className="py-1.5 px-2 font-semibold">BH MaxDD</th>
                  <th className="py-1.5 px-2 font-semibold">L2-VT MaxDD</th>
                  <th className="py-1.5 px-2 font-semibold">خفض التراجع</th>
                  <th className="py-1.5 pr-2 font-semibold">CAGR (BH ← VT)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {riskAssets.map((r) => (
                  <tr key={r.asset_id} className="hover:bg-slate-50/70">
                    <td className="py-1.5 pl-2 font-medium text-slate-900">
                      {r.label_ar} <span dir="ltr" className="font-mono text-[11px] text-slate-500">({r.iv_proxy})</span>
                    </td>
                    <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right text-slate-700">
                      {fmtSigned(r.buy_and_hold.sharpe, 2)}
                    </td>
                    <td
                      dir="ltr"
                      className={`py-1.5 px-2 font-mono tabular-nums font-semibold text-right ${
                        r.sharpe_delta_iv_vs_bh >= 0 ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {fmtSigned(r.l2_iv_vol_targeted.sharpe, 2)} ({fmtSigned(r.sharpe_delta_iv_vs_bh, 2)})
                    </td>
                    <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right text-rose-700">
                      {r.buy_and_hold.max_drawdown_pct.toFixed(1)}%
                    </td>
                    <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right text-slate-900">
                      {r.l2_iv_vol_targeted.max_drawdown_pct.toFixed(1)}%
                    </td>
                    <td
                      dir="ltr"
                      className={`py-1.5 px-2 font-mono tabular-nums font-semibold text-right ${
                        r.drawdown_reduction_pct_pts > 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {fmtSigned(r.drawdown_reduction_pct_pts, 1, 'pt')}
                    </td>
                    <td dir="ltr" className="py-1.5 pr-2 font-mono tabular-nums text-right text-slate-700">
                      {fmtSigned(r.buy_and_hold.cagr_pct, 1, '%')} → {fmtSigned(r.l2_iv_vol_targeted.cagr_pct, 1, '%')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Event-Window Volatility Ratios */}
      {events.length > 0 && (
        <div className="space-y-2 border-t border-slate-200 pt-4">
          <h3 className="text-xs font-bold text-slate-900">
            3. نسبة تذبذب أسابيع الأحداث والصدمات مقارنة بالهدوء (USMPD / EPU / GPR / TPU)
          </h3>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {events.map((ev) => (
              <div key={ev.event_id} className="rounded-lg border border-slate-200 p-3 text-xs space-y-1.5">
                <div className="font-bold text-slate-900">{ev.label_ar}</div>
                <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-[11px] text-slate-700" dir="ltr">
                  {ev.asset_impacts.map((imp) => (
                    <span
                      key={imp.asset_id}
                      className={imp.shock_to_calm_ratio >= 1.2 ? 'font-bold text-rose-700' : 'text-slate-600'}
                    >
                      {imp.asset_id}:{imp.shock_to_calm_ratio.toFixed(2)}x(n={imp.n_shock_weeks})
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Paid-Data Go / No-Go Scorecard */}
      {gate && (
        <div className="space-y-2.5 border-t border-slate-200 pt-4">
          <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-xs text-slate-800">
            <strong className="text-amber-900">قرار الاشتراك في المصادر المدفوعة:</strong>{' '}
            {gate.overall_recommendation_ar}
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {gate.subscription_hurdles.map((h) => (
              <div key={h.vendor} className="rounded-lg border border-slate-200 p-3 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span dir="ltr" className="font-bold text-slate-900">{h.vendor}</span>
                  <span dir="ltr" className="font-mono text-[10px] font-semibold text-amber-800">
                    {h.decision_now}
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed text-slate-600">
                  {h.required_hurdle_ar}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
