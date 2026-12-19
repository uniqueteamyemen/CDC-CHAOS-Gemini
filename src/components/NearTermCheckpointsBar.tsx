import type {FrozenL5DeskReport} from './FrozenL5DeskPanel.tsx';
import type {
  PredictiveValidityLedgersPayload,
  Rolling24mReplayPayload,
} from './SpecialistsAndValidityPanel.tsx';

interface NearTermCheckpointsBarProps {
  frozenL5?: FrozenL5DeskReport | null;
  validityLedgers?: PredictiveValidityLedgersPayload | null;
  rolling24m?: Rolling24mReplayPayload | null;
  d3Matured?: number;
  d3Total?: number;
  d3NextMonth?: string | null;
}

function pctStr(hits: number, total: number): string {
  if (total <= 0) return '—';
  return `${((hits / total) * 100).toFixed(1)}%`;
}

export function NearTermCheckpointsBar({
  frozenL5,
  validityLedgers,
  rolling24m,
  d3Matured = 0,
  d3Total = 0,
  d3NextMonth,
}: NearTermCheckpointsBarProps) {
  // 1) Frozen L5_SELECTIVE live matured rows
  const ledger = frozenL5?.immutable_live_ledger;
  const maturedL5 = (ledger?.verifications ?? []).filter(
    (v) => v.status === 'MATURED_VERIFIED',
  );
  const l5MaturedCount = maturedL5.length;
  const l5Total = ledger?.counts.prediction_ledger ?? 0;

  const l5InBandHits = maturedL5.filter((v) => v.in_band === true).length;
  const l5InBandTotal = maturedL5.filter((v) => typeof v.in_band === 'boolean').length;
  const l5DirHits = maturedL5.filter((v) => v.dir_correct === true).length;
  const l5DirTotal = maturedL5.filter((v) => typeof v.dir_correct === 'boolean').length;
  const l5Errs = maturedL5
    .map((v) => v.abs_err_pct)
    .filter((x): x is number => typeof x === 'number' && !Number.isNaN(x));
  const l5MeanErr =
    l5Errs.length > 0 ? l5Errs.reduce((a, b) => a + b, 0) / l5Errs.length : null;

  // 2) Short-horizon tactical 3-ledger matured rows (status === 'MATURED')
  const tacRows = validityLedgers?.verification_ledger ?? [];
  const tacMaturedRows = tacRows.filter((r) => r.status === 'MATURED');
  const tacMatured = tacMaturedRows.length || (validityLedgers?.counts?.matured_verified ?? 0);
  const tacTotal = tacRows.length || (validityLedgers?.counts?.prediction_ledger ?? 0);
  const tacAwaiting = Math.max(0, tacTotal - tacMatured);

  const tacDirHits = tacMaturedRows.filter((r) => r.direction_correct === true).length;
  const tacDirTotal = tacMaturedRows.filter((r) => typeof r.direction_correct === 'boolean').length;
  const tacBandHits = tacMaturedRows.filter((r) => r.in_p10_p90 === true).length;
  const tacBandTotal = tacMaturedRows.filter((r) => typeof r.in_p10_p90 === 'boolean').length;
  const tacBeatHits = tacMaturedRows.filter((r) => r.beat_baseline === true).length;
  const tacBeatTotal = tacMaturedRows.filter((r) => typeof r.beat_baseline === 'boolean').length;

  // Auto-computed combined live success rate (L5_SELECTIVE + Tactical 1w-12w)
  const combinedDirHits = l5DirHits + tacDirHits;
  const combinedDirTotal = l5DirTotal + tacDirTotal;
  const combinedBandHits = l5InBandHits + tacBandHits;
  const combinedBandTotal = l5InBandTotal + tacBandTotal;

  // 3) Monthly Rolling 24m Replay
  const r24 = rolling24m?.summary?.approved_horizons;
  const r24Total = r24?.total_evaluations ?? 0;
  const r24Dir = r24?.directional_accuracy_pct;
  const r24Cov = r24?.d1_p10_p90_coverage_pct;

  return (
    <section
      aria-label="نسبة نجاح التوقعات التلقائية وموازين التحكّم القريبة"
      className="rounded-xl border border-slate-200 bg-white px-5 py-4 space-y-3.5"
    >
      {/* Header + Auto-updating overall success rate strip */}
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-sm font-bold text-slate-900">
            نسبة نجاح التوقعات (محسوبة تلقائياً) وموازين التحكّم قبل{' '}
            <span dir="ltr" className="font-mono">
              {d3NextMonth ?? '2027-06'}
            </span>
          </h2>
          <p className="mt-0.5 text-[11px] text-slate-500">
            تُحدَّث تلقائياً مع كل توقع ينضج فعلياً عبر السجلات الحية غير المستكملة (دون أي تدخّل يدوي).
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2 shrink-0 text-center">
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5">
            <div className="text-[10px] text-slate-500">الاتجاه الكلي الحي</div>
            <div dir="ltr" className="font-mono text-sm font-bold text-slate-900 tabular-nums">
              {pctStr(combinedDirHits, combinedDirTotal)}
            </div>
            <div dir="ltr" className="font-mono text-[10px] text-slate-500 tabular-nums">
              {combinedDirHits}/{combinedDirTotal}
            </div>
          </div>
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 px-3 py-1.5">
            <div className="text-[10px] text-slate-600">إصابة النطاق</div>
            <div dir="ltr" className="font-mono text-sm font-bold text-emerald-700 tabular-nums">
              {pctStr(combinedBandHits, combinedBandTotal)}
            </div>
            <div dir="ltr" className="font-mono text-[10px] text-emerald-700/80 tabular-nums">
              {combinedBandHits}/{combinedBandTotal}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5">
            <div className="text-[10px] text-slate-500">تفوّق على الأساس</div>
            <div dir="ltr" className="font-mono text-sm font-bold text-slate-900 tabular-nums">
              {pctStr(tacBeatHits, tacBeatTotal)}
            </div>
            <div dir="ltr" className="font-mono text-[10px] text-slate-500 tabular-nums">
              {tacBeatHits}/{tacBeatTotal}
            </div>
          </div>
        </div>
      </div>

      {/* 4 Horizon Checkpoints */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {/* 1. Weekly L5 Live */}
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3 text-xs space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-slate-900">1. أسبوعي حي (L5)</span>
            <span dir="ltr" className="font-mono text-[11px] font-bold text-emerald-700 tabular-nums">
              {l5MaturedCount}/{l5Total}
            </span>
          </div>
          {l5MaturedCount > 0 ? (
            <div className="text-[11px] text-slate-700 space-y-0.5">
              <div>
                النطاق:{' '}
                <strong dir="ltr" className="font-mono text-slate-900 tabular-nums">
                  {pctStr(l5InBandHits, l5InBandTotal)} ({l5InBandHits}/{l5InBandTotal})
                </strong>
              </div>
              <div>
                الاتجاه:{' '}
                <strong dir="ltr" className="font-mono text-slate-900 tabular-nums">
                  {pctStr(l5DirHits, l5DirTotal)} ({l5DirHits}/{l5DirTotal})
                </strong>
                {l5MeanErr !== null && (
                  <>
                    {' '}· MAE{' '}
                    <strong dir="ltr" className="font-mono text-slate-900 tabular-nums">
                      {l5MeanErr.toFixed(2)}%
                    </strong>
                  </>
                )}
              </div>
            </div>
          ) : (
            <p className="text-[11px] text-slate-500">بانتظار إغلاق أول أسبوع مجمّد.</p>
          )}
        </div>

        {/* 2. Short-horizon Tactical 3-ledger */}
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-slate-900">2. تكتيكي (1w–12w)</span>
            <span dir="ltr" className="font-mono text-[11px] font-bold text-slate-900 tabular-nums">
              {tacMatured}/{tacTotal}
            </span>
          </div>
          <div className="text-[11px] text-slate-700 space-y-0.5">
            <div>
              اتجاه:{' '}
              <strong dir="ltr" className="font-mono text-slate-900 tabular-nums">
                {pctStr(tacDirHits, tacDirTotal)}
              </strong>{' '}
              · نطاق:{' '}
              <strong dir="ltr" className="font-mono text-slate-900 tabular-nums">
                {pctStr(tacBandHits, tacBandTotal)}
              </strong>
            </div>
            <div className="text-[10px] text-slate-500">
              تفوّق على الأساس:{' '}
              <strong dir="ltr" className="font-mono text-slate-700">
                {pctStr(tacBeatHits, tacBeatTotal)}
              </strong>{' '}
              · قيد الانتظار:{' '}
              <span dir="ltr" className="font-mono text-amber-800">{tacAwaiting}</span>
            </div>
          </div>
        </div>

        {/* 3. Monthly Rolling 24m Replay */}
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-slate-900">3. شهري متدحرج (24م)</span>
            <span dir="ltr" className="font-mono text-[11px] font-bold text-slate-900 tabular-nums">
              {r24Total}/{r24Total}
            </span>
          </div>
          <div className="text-[11px] text-slate-700 space-y-0.5">
            <div>
              اتجاه:{' '}
              <strong dir="ltr" className="font-mono text-slate-900 tabular-nums">
                {typeof r24Dir === 'number' ? `${r24Dir.toFixed(1)}%` : '—'}
              </strong>{' '}
              · تغطية D1:{' '}
              <strong dir="ltr" className="font-mono text-slate-900 tabular-nums">
                {typeof r24Cov === 'number' ? `${r24Cov.toFixed(1)}%` : '—'}
              </strong>
            </div>
            <div className="text-[10px] text-slate-500">
              النطاق:{' '}
              <span dir="ltr" className="font-mono">
                {typeof rolling24m?.target_month_range === 'string'
                  ? rolling24m.target_month_range
                  : rolling24m?.target_month_range
                    ? `${rolling24m.target_month_range.start ?? '—'}..${rolling24m.target_month_range.end ?? '—'}`
                    : '—'}
              </span>
            </div>
          </div>
        </div>

        {/* 4. Medium-Horizon D3 Forward */}
        <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-3 text-xs space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-slate-900">4. طويل الأجل (D3)</span>
            <span dir="ltr" className="font-mono text-[11px] font-bold text-amber-800 tabular-nums">
              {d3Matured}/{d3Total}
            </span>
          </div>
          <div className="text-[11px] text-slate-700 space-y-0.5">
            <div>
              جسور السلع المعتمدة (L6/L9) — النضج الأول:{' '}
              <strong dir="ltr" className="font-mono text-slate-900">
                {d3NextMonth ?? '2027-06'}
              </strong>
            </div>
            <div className="text-[10px] text-slate-500">الحكم النهائي على المهارة الأمامية</div>
          </div>
        </div>
      </div>
    </section>
  );
}
