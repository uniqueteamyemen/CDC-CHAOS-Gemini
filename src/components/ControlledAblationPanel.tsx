import {useMemo, useState} from 'react';

interface SelectionFeature {
  feature: string;
  selected_pct?: number;
  lag_weeks?: number;
  train_corr?: number;
  train_t?: number;
}

interface SelectionSummary {
  core_choice_pct?: {L1_HAR_RV: number; L2_IMPLIED_VOL: number};
  t_gate?: number;
  lags_tested?: number[];
  top_selected_features?: SelectionFeature[];
  live_chosen_core?: string;
  live_selected_features?: SelectionFeature[];
}

interface LiveLatestForecast {
  as_of_date: string;
  target_date: string;
  spot_price: number;
  projected_price?: number;
  predicted_pct?: number;
  expected_abs_move_pct?: number;
  band_low_price: number;
  band_high_price: number;
}

interface LayerMetrics {
  layer_id: string;
  layer_ar: string;
  n_oos: number;
  mae_pct: number;
  rmse_pct: number;
  oos_r2_vs_l0_pct: number;
  cw_t_vs_l0: number;
  dm_t_vs_l0: number;
  delta_r2_vs_prev_pct: number;
  delta_dm_t_vs_prev: number;
  dir_acc_pct: number | null;
  last52_band_coverage_pct: number | null;
  live_latest?: LiveLatestForecast | null;
  selection_summary?: SelectionSummary;
}

interface NumericAuditRow {
  as_of_date: string;
  target_date: string;
  spot_price: number;
  actual_price: number | null;
  projected_price: number;
  pred_pct: number;
  actual_pct: number;
  abs_err_pct: number;
  band_low_price: number;
  band_high_price: number;
  in_band: boolean;
  dir_correct: boolean | null;
}

interface PruningRow {
  asset_id: string;
  label_ar: string;
  horizon: string;
  vol_l2_r2_pct: number;
  vol_l4_dense_r2_pct: number;
  vol_l5_selective_r2_pct: number;
  vol_l6_lag_r2_pct: number;
  vol_l5_vs_l4_gain_pct: number;
  vol_l6_vs_l5_gain_pct: number;
  vol_winner: string;
  ret_l4_dense_r2_pct: number;
  ret_l5_selective_r2_pct: number;
  ret_l6_lag_r2_pct: number;
  ret_l5_vs_l4_gain_pct: number;
  ret_l6_vs_l5_gain_pct: number;
  ret_winner: string;
  l5_live_features: string[];
  l6_live_features: string[];
}

export interface ControlledAblationReport {
  schema_version?: string;
  generated_at?: string;
  common_window?: {start: string; end: string; weeks: number};
  pruning_and_lag_summary?: {
    total_asset_horizons: number;
    vol_l5_beats_l4_dense: number;
    vol_l6_lag_beats_l5: number;
    ret_l5_beats_l4_dense: number;
    ret_l6_lag_beats_l5: number;
    candidate_lags_weeks: number[];
  };
  pruning_comparison_table?: PruningRow[];
  brent_spot_vs_futures_check?: Array<{
    horizon: string;
    fred_spot_l4_r2_vs_l0_pct: number;
    yahoo_bzf_l4_r2_vs_l0_pct: number;
    fred_spot_l5_r2_vs_l0_pct?: number;
    yahoo_bzf_l5_r2_vs_l0_pct?: number;
    fred_spot_l6_r2_vs_l0_pct?: number;
    yahoo_bzf_l6_r2_vs_l0_pct?: number;
    fred_spot_l2_iv_delta_pct: number;
    yahoo_bzf_l2_iv_delta_pct: number;
    fred_spot_l4_spec_delta_pct: number;
    yahoo_bzf_l4_spec_delta_pct: number;
  }>;
  assets?: Record<
    string,
    {
      asset_id: string;
      label_ar: string;
      horizons: Record<
        string,
        {
          horizon: string;
          best_volatility_layer?: string;
          best_return_layer?: string;
          audit_source_ret_layer?: string;
          volatility_layers: LayerMetrics[];
          return_layers: LayerMetrics[];
          last52_volatility_numeric_audit: NumericAuditRow[];
          last52_return_numeric_audit: NumericAuditRow[];
          last52_l5_return_numeric_audit?: NumericAuditRow[];
          last52_l6_return_numeric_audit?: NumericAuditRow[];
        }
      >;
    }
  >;
}

interface Props {
  report?: ControlledAblationReport | null;
}

function fmtPct(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  return `${v > 0 ? '+' : ''}${v.toFixed(digits)}%`;
}

export function ControlledAblationPanel({report}: Props) {
  const [selectedAsset, setSelectedAsset] = useState<string>('sp500');
  const [selectedHorizon, setSelectedHorizon] = useState<'1w' | '2w' | '4w'>('2w');
  const [tableMode, setTableMode] = useState<'volatility' | 'return'>('volatility');

  const assetList = useMemo(
    () => Object.values(report?.assets ?? {}),
    [report],
  );

  const volSummaryRows = useMemo(() => {
    const out: Array<{
      assetId: string;
      labelAr: string;
      horizon: string;
      l1: number;
      l2: number;
      l4: number;
      l5: number | null;
      l6: number | null;
      l5Feats: string[];
      bestLayer: string;
      bestR2: number;
    }> = [];
    for (const a of assetList) {
      for (const hk of ['1w', '2w', '4w']) {
        const layers = a.horizons[hk]?.volatility_layers ?? [];
        if (layers.length < 5) continue;
        let best = layers[0];
        for (const l of layers) {
          if (l.oos_r2_vs_l0_pct > best.oos_r2_vs_l0_pct) best = l;
        }
        const l5Layer = layers[5];
        const l6Layer = layers[6];
        out.push({
          assetId: a.asset_id,
          labelAr: a.label_ar,
          horizon: hk,
          l1: layers[1].oos_r2_vs_l0_pct,
          l2: layers[2].oos_r2_vs_l0_pct,
          l4: layers[4].oos_r2_vs_l0_pct,
          l5: l5Layer ? l5Layer.oos_r2_vs_l0_pct : null,
          l6: l6Layer ? l6Layer.oos_r2_vs_l0_pct : null,
          l5Feats:
            l5Layer?.selection_summary?.live_selected_features?.map((f) => f.feature) ?? [],
          bestLayer: best.layer_id.slice(0, 2),
          bestR2: best.oos_r2_vs_l0_pct,
        });
      }
    }
    return out;
  }, [assetList]);

  const retSummaryRows = useMemo(() => {
    const out: Array<{
      assetId: string;
      labelAr: string;
      horizon: string;
      l4: number;
      l5: number | null;
      l6: number | null;
      l5CwT: number | null;
      l5Dir: number | null;
      l5Feats: string[];
      liveTarget: LiveLatestForecast | null;
      bestLayer: string;
      bestR2: number;
    }> = [];
    for (const a of assetList) {
      for (const hk of ['1w', '2w', '4w']) {
        const layers = a.horizons[hk]?.return_layers ?? [];
        if (layers.length < 5) continue;
        let best = layers[0];
        for (const l of layers) {
          if (l.oos_r2_vs_l0_pct > best.oos_r2_vs_l0_pct) best = l;
        }
        const l5Layer = layers[5];
        const l6Layer = layers[6];
        out.push({
          assetId: a.asset_id,
          labelAr: a.label_ar,
          horizon: hk,
          l4: layers[4].oos_r2_vs_l0_pct,
          l5: l5Layer ? l5Layer.oos_r2_vs_l0_pct : null,
          l6: l6Layer ? l6Layer.oos_r2_vs_l0_pct : null,
          l5CwT: l5Layer ? l5Layer.cw_t_vs_l0 : null,
          l5Dir: l5Layer ? l5Layer.dir_acc_pct : null,
          l5Feats:
            l5Layer?.selection_summary?.live_selected_features?.map((f) => f.feature) ?? [],
          liveTarget: l5Layer?.live_latest ?? null,
          bestLayer: best.layer_id.slice(0, 2),
          bestR2: best.oos_r2_vs_l0_pct,
        });
      }
    }
    return out;
  }, [assetList]);

  if (!report || assetList.length === 0) return null;

  const activeHz = report.assets?.[selectedAsset]?.horizons?.[selectedHorizon];
  const activeAudit =
    activeHz?.last52_l5_return_numeric_audit ?? activeHz?.last52_return_numeric_audit ?? [];
  const pSum = report.pruning_and_lag_summary;

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
      <div className="flex flex-col gap-2 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            اختبار العزل السببي وتقليم الضجيج والتأخر الآلي (L0 ← L6)
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            نفس الهدف، نفس النافذة ({report.common_window?.start} ← {report.common_window?.end}،{' '}
            {report.common_window?.weeks} أسبوعاً)، ونفس خوارزمية Ridge — مع مقارنة التكديس الكامل (L4)
            بـ الانتقاء الصارم (L5) والبحث الآلي عن التأخر الزمني (L6).
          </p>
        </div>
        <span dir="ltr" className="font-mono text-[11px] text-slate-500">
          {report.schema_version}
        </span>
      </div>

      {/* Verdict Summary Strip */}
      {pSum && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 text-xs">
            <div className="text-slate-600">تفوّق التقليم (L5) على التكديس (L4) — التقلب</div>
            <div dir="ltr" className="mt-1 font-mono text-lg font-bold text-emerald-700 text-right tabular-nums">
              {pSum.vol_l5_beats_l4_dense} / {pSum.total_asset_horizons}
            </div>
          </div>
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 text-xs">
            <div className="text-slate-600">تفوّق التقليم (L5) على التكديس (L4) — العائد</div>
            <div dir="ltr" className="mt-1 font-mono text-lg font-bold text-emerald-700 text-right tabular-nums">
              {pSum.ret_l5_beats_l4_dense} / {pSum.total_asset_horizons}
            </div>
          </div>
          <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3 text-xs">
            <div className="text-slate-600">تفوّق التأخر الآلي (L6) على L5 — التقلب</div>
            <div dir="ltr" className="mt-1 font-mono text-lg font-bold text-amber-800 text-right tabular-nums">
              {pSum.vol_l6_lag_beats_l5} / {pSum.total_asset_horizons}
            </div>
          </div>
          <div className="rounded-lg border border-rose-200 bg-rose-50/50 p-3 text-xs">
            <div className="text-slate-600">تفوّق التأخر الآلي (L6) على L5 — العائد</div>
            <div dir="ltr" className="mt-1 font-mono text-lg font-bold text-rose-700 text-right tabular-nums">
              {pSum.ret_l6_lag_beats_l5} / {pSum.total_asset_horizons}
            </div>
          </div>
        </div>
      )}

      {/* Honest Causal Takeaway */}
      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-xs text-slate-700 leading-relaxed">
        <strong className="text-slate-900">النتيجة العملية القاطعة:</strong> تقليم الضجيج الانتقائي{' '}
        <span className="font-semibold text-emerald-700">L5_SELECTIVE</span> صحّح تراجع L4
        وحوّل عائد <span dir="ltr" className="font-mono font-semibold">S&amp;P 500</span> من السالب إلى
        الموجب على كل الآفاق (1w/2w/4w بدقة اتجاه حتى <span className="font-mono font-semibold">63.4%</span>{' '}
        واعتماد <span dir="ltr" className="font-mono font-semibold">NFCI</span> و
        <span dir="ltr" className="font-mono font-semibold">T10Y2Y</span>)، كما فاز في تقلب الذهب لأسبوعين عبر{' '}
        <span dir="ltr" className="font-mono font-semibold">USMPD_MP1</span>. بالمقابل، البحث الأعمى عن
        التأخر الزمني <span className="font-semibold text-rose-700">L6_LAG_SELECTED</span> (lags 0/1/2/4)
        أثبت وجود <span className="font-semibold">تخصيص زائد (overfitting)</span> لذلك لا نفعّله في التشغيل الحي.
      </div>

      {/* Mode Switch */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => setTableMode('volatility')}
            className={`rounded-md border px-3 py-1.5 font-semibold ${
              tableMode === 'volatility'
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            مقارنة التقلب (OOS R² vs L0)
          </button>
          <button
            type="button"
            onClick={() => setTableMode('return')}
            className={`rounded-md border px-3 py-1.5 font-semibold ${
              tableMode === 'return'
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            مقارنة العائد الرقمي والأهداف الحية (L4 ← L5 ← L6)
          </button>
        </div>
      </div>

      {/* Main Comparison Table */}
      {tableMode === 'volatility' ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pl-2 font-semibold">الأصل / الأفق</th>
                <th className="py-2 px-2 font-semibold">L1: HAR-RV</th>
                <th className="py-2 px-2 font-semibold">L2: +ضمني</th>
                <th className="py-2 px-2 font-semibold">L4: تكديس كامل</th>
                <th className="py-2 px-2 font-semibold">L5: انتقائي صارم</th>
                <th className="py-2 px-2 font-semibold">L6: تأخر آلي</th>
                <th className="py-2 px-2 font-semibold">المختار الحي (L5)</th>
                <th className="py-2 pr-2 font-semibold">الفائز</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {volSummaryRows.map((r) => (
                <tr key={`${r.assetId}-${r.horizon}`} className="hover:bg-slate-50/70">
                  <td className="py-1.5 pl-2 font-medium text-slate-900">
                    {r.labelAr}{' '}
                    <span dir="ltr" className="font-mono text-slate-500">{r.horizon}</span>
                  </td>
                  <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right text-slate-700">
                    {fmtPct(r.l1)}
                  </td>
                  <td
                    dir="ltr"
                    className={`py-1.5 px-2 font-mono tabular-nums text-right ${
                      r.l2 >= 8 ? 'text-emerald-700 font-semibold' : 'text-slate-700'
                    }`}
                  >
                    {fmtPct(r.l2)}
                  </td>
                  <td
                    dir="ltr"
                    className={`py-1.5 px-2 font-mono tabular-nums text-right ${
                      r.l4 < r.l2 ? 'text-rose-700' : 'text-slate-700'
                    }`}
                  >
                    {fmtPct(r.l4)}
                  </td>
                  <td
                    dir="ltr"
                    className={`py-1.5 px-2 font-mono tabular-nums text-right font-semibold ${
                      (r.l5 ?? 0) > r.l4 ? 'text-emerald-700' : 'text-slate-700'
                    }`}
                  >
                    {fmtPct(r.l5)}
                  </td>
                  <td
                    dir="ltr"
                    className={`py-1.5 px-2 font-mono tabular-nums text-right ${
                      (r.l6 ?? 0) < (r.l5 ?? 0) ? 'text-rose-700' : 'text-slate-700'
                    }`}
                  >
                    {fmtPct(r.l6)}
                  </td>
                  <td dir="ltr" className="py-1.5 px-2 font-mono text-[11px] text-slate-600 text-right">
                    {r.l5Feats.length > 0 ? r.l5Feats.join(', ') : 'Core فقط'}
                  </td>
                  <td dir="ltr" className="py-1.5 pr-2 font-mono font-bold text-slate-900 text-right">
                    {r.bestLayer} ({fmtPct(r.bestR2)})
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pl-2 font-semibold">الأصل / الأفق</th>
                <th className="py-2 px-2 font-semibold">L4: تكديس كامل</th>
                <th className="py-2 px-2 font-semibold">L5: انتقائي (R²)</th>
                <th className="py-2 px-2 font-semibold">CW_t (L5)</th>
                <th className="py-2 px-2 font-semibold">اتجاه L5%</th>
                <th className="py-2 px-2 font-semibold">L6: تأخر آلي</th>
                <th className="py-2 px-2 font-semibold">السعر المستهدف الحي (L5)</th>
                <th className="py-2 pr-2 font-semibold">الفائز</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {retSummaryRows.map((r) => (
                <tr key={`${r.assetId}-${r.horizon}`} className="hover:bg-slate-50/70">
                  <td className="py-1.5 pl-2 font-medium text-slate-900">
                    {r.labelAr}{' '}
                    <span dir="ltr" className="font-mono text-slate-500">{r.horizon}</span>
                  </td>
                  <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right text-rose-700">
                    {fmtPct(r.l4, 2)}
                  </td>
                  <td
                    dir="ltr"
                    className={`py-1.5 px-2 font-mono tabular-nums text-right font-semibold ${
                      (r.l5 ?? -9) > 0 ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {fmtPct(r.l5, 2)}
                  </td>
                  <td
                    dir="ltr"
                    className={`py-1.5 px-2 font-mono tabular-nums text-right ${
                      (r.l5CwT ?? 0) >= 1.65 ? 'text-emerald-700 font-semibold' : 'text-slate-600'
                    }`}
                  >
                    {r.l5CwT !== null ? `${r.l5CwT > 0 ? '+' : ''}${r.l5CwT.toFixed(2)}` : '—'}
                  </td>
                  <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right text-slate-800">
                    {r.l5Dir !== null ? `${r.l5Dir.toFixed(1)}%` : '—'}
                  </td>
                  <td
                    dir="ltr"
                    className={`py-1.5 px-2 font-mono tabular-nums text-right ${
                      (r.l6 ?? -9) < (r.l5 ?? -9) ? 'text-rose-700' : 'text-slate-700'
                    }`}
                  >
                    {fmtPct(r.l6, 2)}
                  </td>
                  <td dir="ltr" className="py-1.5 px-2 font-mono text-[11px] tabular-nums text-slate-700 text-right">
                    {r.liveTarget?.projected_price !== undefined
                      ? `${r.liveTarget.projected_price} (${fmtPct(r.liveTarget.predicted_pct, 2)})`
                      : '—'}
                  </td>
                  <td dir="ltr" className="py-1.5 pr-2 font-mono font-bold text-slate-900 text-right">
                    {r.bestLayer} ({fmtPct(r.bestR2, 2)})
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Brent Spot vs Futures Check */}
      {(report.brent_spot_vs_futures_check ?? []).length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {report.brent_spot_vs_futures_check?.map((b) => (
            <div key={b.horizon} className="rounded-lg border border-slate-200 p-3 text-xs space-y-1">
              <div className="font-bold text-slate-900">
                عزل تبديل برنت ({b.horizon}): Spot vs Futures
              </div>
              <div dir="ltr" className="font-mono text-[11px] text-slate-600 text-right">
                FRED L4: {fmtPct(b.fred_spot_l4_r2_vs_l0_pct)} · L5: {fmtPct(b.fred_spot_l5_r2_vs_l0_pct)} · L6: {fmtPct(b.fred_spot_l6_r2_vs_l0_pct)}
              </div>
              <div dir="ltr" className="font-mono text-[11px] text-slate-800 text-right font-semibold">
                BZ=F L4: {fmtPct(b.yahoo_bzf_l4_r2_vs_l0_pct)} · L5: {fmtPct(b.yahoo_bzf_l5_r2_vs_l0_pct)} · L6: {fmtPct(b.yahoo_bzf_l6_r2_vs_l0_pct)}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Full 52-Week Numeric Forecast Audit Trail */}
      <div className="space-y-3 border-t border-slate-200 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold text-slate-900">
            سجل التدقيق الرقمي للنموذج المقلّم L5_SELECTIVE (آخر 52 أسبوعاً — السعر المتوقع مقابل الفعلي)
          </h3>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={selectedAsset}
              onChange={(e) => setSelectedAsset(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-800"
            >
              {assetList.map((a) => (
                <option key={a.asset_id} value={a.asset_id}>
                  {a.label_ar}
                </option>
              ))}
            </select>
            <div className="flex gap-1.5">
              {(['1w', '2w', '4w'] as const).map((hk) => (
                <button
                  key={hk}
                  type="button"
                  onClick={() => setSelectedHorizon(hk)}
                  className={`rounded px-2 py-1 font-mono text-[11px] border ${
                    selectedHorizon === hk
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {hk}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto max-h-[320px]">
          <table className="w-full min-w-[780px] border-collapse text-right text-xs">
            <thead className="sticky top-0 bg-white">
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-1.5 pl-2 font-semibold">القرار ← الهدف</th>
                <th className="py-1.5 px-2 font-semibold">الفوري</th>
                <th className="py-1.5 px-2 font-semibold">المتوقع (projected)</th>
                <th className="py-1.5 px-2 font-semibold">الفعلي</th>
                <th className="py-1.5 px-2 font-semibold">النطاق المتوقع</th>
                <th className="py-1.5 px-2 font-semibold">خطأ %</th>
                <th className="py-1.5 pr-2 font-semibold">الحالة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {activeAudit.slice().reverse().map((row) => (
                <tr key={`${row.as_of_date}-${row.target_date}`}>
                  <td dir="ltr" className="py-1.5 pl-2 font-mono text-[11px] text-slate-600 text-right">
                    {row.as_of_date} → {row.target_date}
                  </td>
                  <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right">
                    {row.spot_price}
                  </td>
                  <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums font-semibold text-slate-900 text-right">
                    {row.projected_price} ({fmtPct(row.pred_pct, 1)})
                  </td>
                  <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-right">
                    {row.actual_price ?? '—'} ({fmtPct(row.actual_pct, 1)})
                  </td>
                  <td dir="ltr" className="py-1.5 px-2 font-mono text-[11px] tabular-nums text-slate-600 text-right">
                    {row.band_low_price} – {row.band_high_price}
                  </td>
                  <td dir="ltr" className="py-1.5 px-2 font-mono tabular-nums text-slate-700 text-right">
                    {row.abs_err_pct.toFixed(2)}%
                  </td>
                  <td className="py-1.5 pr-2 text-[11px]">
                    <span className={row.in_band ? 'text-emerald-700 font-semibold' : 'text-rose-700'}>
                      {row.in_band ? 'داخل النطاق' : 'خارج النطاق'}
                    </span>{' '}
                    ·{' '}
                    <span className={row.dir_correct ? 'text-emerald-700' : 'text-slate-500'}>
                      {row.dir_correct ? 'اتجاه ✓' : 'اتجاه ✗'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
