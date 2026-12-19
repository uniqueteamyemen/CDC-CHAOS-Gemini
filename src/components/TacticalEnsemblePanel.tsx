import {useMemo} from 'react';

export interface TacticalEnsembleReport {
  schema_version?: string;
  generated_at?: string;
  transaction_cost_bps?: number;
  benchmarks_added?: string[];
  headline_summary?: {
    volatility_range_edges?: number;
    high_vol_regime_edges?: number;
    crash_risk_edges?: number;
    conviction_direction_edges?: number;
    top_volatility_range?: Array<{
      asset: string;
      horizon: string;
      oos_r2_vs_trailing_vol_pct: number;
      dm_nw_hac_t: number;
      band_1_65x_coverage_pct: number;
      verdict: string;
    }>;
    top_crash_risk?: Array<{
      asset: string;
      horizon: string;
      threshold_pct: number;
      top15pct_precision_pct: number;
      lift_vs_base_rate: number;
      roc_auc: number;
      verdict: string;
    }>;
  };
  assets?: Record<
    string,
    {
      asset_id: string;
      label_ar: string;
      horizons?: Record<
        string,
        {
          horizon: string;
          n_oos_weeks: number;
          always_long_base_hit_pct: number;
          expected_move_vol: {
            oos_r2_vs_trailing_vol_pct: number;
            dm_nw_hac_t: number;
            band_1_65x_coverage_pct: number;
            verdict: string;
          };
          high_vol_regime_classifier: {
            accuracy_pct: number;
            roc_auc: number;
            brier_skill_pct: number;
          };
          crash_risk_classifier: {
            threshold_pct: number;
            top15pct_precision_pct: number;
            lift_vs_base_rate: number;
            roc_auc: number;
            verdict: string;
          };
          direction_conviction_tiers?: Array<{
            bucket: string;
            n_signals: number;
            coverage_pct: number;
            hit_rate_pct?: number;
            annualized_sharpe_after_10bps?: number;
            profit_factor?: number;
            recent_2024_2026_hit_pct?: number | null;
          }>;
          live_latest?: {
            as_of_date?: string;
            target_date?: string;
            spot_price?: number;
            expected_move_pct?: number;
            band_low_price?: number;
            band_high_price?: number;
            high_vol_regime_prob_pct?: number;
            crash_risk_prob_pct?: number;
            direction_ensemble_prob_up_pct?: number;
            model_votes_up?: string;
            direction_signal?: string;
          };
        }
      >;
    }
  >;
}

interface Props {
  report?: TacticalEnsembleReport | null;
}

export function TacticalEnsemblePanel({report}: Props) {
  const rows = useMemo(() => {
    const out: Array<{
      assetId: string;
      labelAr: string;
      horizon: string;
      volOos: number;
      volDm: number;
      hvAcc: number;
      crashLift: number;
      crashAuc: number;
      unimHit?: number;
      baseLong: number;
      unimSharpe?: number;
      unimPf?: number;
      recentHit?: number | null;
      live?: {
        spot_price?: number;
        expected_move_pct?: number;
        band_low_price?: number;
        band_high_price?: number;
        crash_risk_prob_pct?: number;
        model_votes_up?: string;
        direction_signal?: string;
        target_date?: string;
      };
    }> = [];
    for (const [assetId, asset] of Object.entries(report?.assets ?? {})) {
      for (const [hk, h] of Object.entries(asset.horizons ?? {})) {
        const unim = (h.direction_conviction_tiers ?? []).find(
          (b) => b.bucket === 'UNANIMOUS_3OF3',
        );
        out.push({
          assetId,
          labelAr: asset.label_ar,
          horizon: hk,
          volOos: h.expected_move_vol.oos_r2_vs_trailing_vol_pct,
          volDm: h.expected_move_vol.dm_nw_hac_t,
          hvAcc: h.high_vol_regime_classifier.accuracy_pct,
          crashLift: h.crash_risk_classifier.lift_vs_base_rate,
          crashAuc: h.crash_risk_classifier.roc_auc,
          unimHit: unim?.hit_rate_pct,
          baseLong: h.always_long_base_hit_pct,
          unimSharpe: unim?.annualized_sharpe_after_10bps,
          unimPf: unim?.profit_factor,
          recentHit: unim?.recent_2024_2026_hit_pct,
          live: h.live_latest,
        });
      }
    }
    return out;
  }, [report]);

  if (!report || rows.length === 0) return null;

  const hs = report.headline_summary;

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
      <div className="flex flex-col gap-2 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            المختبر التكتيكي متعدد النماذج (Ridge + Logistic + Analog k-NN)
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            نتائج Walk-Forward فعلية (خارج العينة، تكلفة 10 نقاط أساس، دون استباق) بعد إضافة التقلب الضمني
            والائتمان والعملات (^OVX / ^GVZ / DXY / ^TNX / HYG / TLT / XLE) ومؤشرات المتخصصين (USMPD / EPU / GPR / TPU).
          </p>
        </div>
        <span dir="ltr" className="font-mono text-[11px] text-slate-500">
          {report.generated_at ?? ''}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-200 p-3.5">
          <div className="text-[11px] font-semibold text-slate-500">
            حافة توقع المدى والتقلب
          </div>
          <div dir="ltr" className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-700 text-right">
            {hs?.volatility_range_edges ?? 0} / 15
          </div>
          <div className="mt-1 text-[11px] text-slate-600">
            أعلى: غاز 4w (+29.4%) · برنت 1w (+17.8%)
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 p-3.5">
          <div className="text-[11px] font-semibold text-slate-500">
            إنذار الهبوط الحاد (Crash Risk)
          </div>
          <div dir="ltr" className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-700 text-right">
            {hs?.crash_risk_edges ?? 0} / 15
          </div>
          <div className="mt-1 text-[11px] text-slate-600">
            أعلى: S&P 500 1w (Lift 3.08x · AUC 0.734)
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 p-3.5">
          <div className="text-[11px] font-semibold text-slate-500">
            تصنيف نظام التقلب المرتفع
          </div>
          <div dir="ltr" className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900 text-right">
            {hs?.high_vol_regime_edges ?? 0} / 15
          </div>
          <div className="mt-1 text-[11px] text-slate-600">
            أعلى: برنت 1w (61.9%) · S&P 2w (60.9%)
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 p-3.5">
          <div className="text-[11px] font-semibold text-slate-500">
            اتجاه انتقائي (إجماع 3/3)
          </div>
          <div dir="ltr" className="mt-1 font-mono text-2xl font-bold tabular-nums text-amber-700 text-right">
            {hs?.conviction_direction_edges ?? 0}
          </div>
          <div className="mt-1 text-[11px] text-slate-600">
            قوي على S&P (64.8%–68.2%) · ضعيف على برنت/الذهب
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[920px] border-collapse text-right text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500">
              <th className="py-2 pl-2 font-semibold">الأصل / الأفق</th>
              <th className="py-2 px-2 font-semibold">تقلب OOS R² (DM t)</th>
              <th className="py-2 px-2 font-semibold">دقة نظام التقلب</th>
              <th className="py-2 px-2 font-semibold">إنذار هبوط (Lift / AUC)</th>
              <th className="py-2 px-2 font-semibold">اتجاه 3/3 مقابل شراء دائم</th>
              <th className="py-2 px-2 font-semibold">Sharpe / PF</th>
              <th className="py-2 px-2 font-semibold">الإشارة الحية الآن</th>
              <th className="py-2 pr-2 font-semibold">النطاق المتوقع</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => (
              <tr key={`${r.assetId}-${r.horizon}`} className="hover:bg-slate-50/70">
                <td className="py-2 pl-2 font-medium text-slate-900">
                  {r.labelAr} <span dir="ltr" className="font-mono text-slate-500">{r.horizon}</span>
                </td>
                <td
                  dir="ltr"
                  className={`py-2 px-2 font-mono tabular-nums text-right ${
                    r.volOos >= 8 && r.volDm >= 2
                      ? 'text-emerald-700 font-semibold'
                      : r.volOos > 0
                        ? 'text-slate-800'
                        : 'text-rose-700'
                  }`}
                >
                  {r.volOos > 0 ? '+' : ''}{r.volOos.toFixed(1)}% ({r.volDm > 0 ? '+' : ''}{r.volDm.toFixed(2)})
                </td>
                <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-slate-700 text-right">
                  {r.hvAcc.toFixed(1)}%
                </td>
                <td
                  dir="ltr"
                  className={`py-2 px-2 font-mono tabular-nums text-right ${
                    r.crashLift >= 1.8
                      ? 'text-emerald-700 font-semibold'
                      : r.crashLift >= 1.4
                        ? 'text-amber-700'
                        : 'text-slate-500'
                  }`}
                >
                  {r.crashLift.toFixed(2)}x / {r.crashAuc.toFixed(3)}
                </td>
                <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-right">
                  <span
                    className={
                      (r.unimHit ?? 0) > r.baseLong + 1.5
                        ? 'text-emerald-700 font-semibold'
                        : 'text-slate-700'
                    }
                  >
                    {r.unimHit?.toFixed(1) ?? '—'}%
                  </span>{' '}
                  <span className="text-slate-400">vs {r.baseLong.toFixed(1)}%</span>
                </td>
                <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-slate-700 text-right">
                  {r.unimSharpe?.toFixed(2) ?? '—'} / {r.unimPf?.toFixed(2) ?? '—'}
                </td>
                <td
                  className={`py-2 px-2 font-semibold ${
                    r.live?.direction_signal === 'UP_CONVICTION'
                      ? 'text-emerald-700'
                      : r.live?.direction_signal === 'DOWN_CONVICTION'
                        ? 'text-rose-700'
                        : 'text-slate-500'
                  }`}
                >
                  {r.live?.direction_signal === 'UP_CONVICTION'
                    ? `صعود (${r.live.model_votes_up})`
                    : r.live?.direction_signal === 'DOWN_CONVICTION'
                      ? `هبوط (${r.live.model_votes_up})`
                      : `امتناع (${r.live?.model_votes_up ?? '—'})`}
                </td>
                <td dir="ltr" className="py-2 pr-2 font-mono text-[11px] tabular-nums text-slate-600 text-right">
                  {r.live?.band_low_price} – {r.live?.band_high_price} (±{r.live?.expected_move_pct}%)
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
