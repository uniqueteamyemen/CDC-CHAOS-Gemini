import {AlertTriangle, CheckCircle2, FlaskConical, ShieldAlert, X} from 'lucide-react';
import {useEffect, useState} from 'react';

interface CandidateStats {
  n: number;
  cov_pct: number | null;
  low_miss: number;
  high_miss: number;
  low_miss_pct: number | null;
  high_miss_pct: number | null;
  skew_gap_pts: number | null;
  winkler: number | null;
  mean_width_pct: number | null;
}

interface RankedCandidate {
  rank: number;
  candidate_id: string;
  title_ar: string;
  mechanism_ar: string;
  full_oos: CandidateStats;
  recent_26w: CandidateStats;
  live_band?: {
    p10_pct: number | null;
    p90_pct: number | null;
    p10_price: number | null;
    p90_price: number | null;
  };
  delta_winkler_26w: number;
  delta_winkler_full_oos: number;
  delta_skew_26w_pts: number;
  composite_penalty: number;
  gate_verdict: 'RECOMMEND_ADOPT' | 'SHADOW_WATCH' | 'BASELINE_CURRENT' | 'REJECT_NO_GAIN';
  rationale_ar: string;
}

interface IssueExperiment {
  horizon: string;
  lead_weeks: number;
  active_band_mode: string;
  best_candidate_id: string;
  best_gate_verdict: string;
  ranked_candidates: RankedCandidate[];
}

export interface ShadowChangeIssue {
  issue_id: string;
  severity: 'CRITICAL' | 'WARNING' | 'INFO';
  category: string;
  series_label_ar: string;
  asset_id: string | null;
  horizon: string | null;
  title_ar: string;
  metric_summary_ar: string;
  data_completeness_pct: number | null;
  current_cov_pct: number | null;
  legacy_cov_pct: number | null;
  action_recommended: boolean;
  top_solution_title_ar: string;
  top_solution_verdict: string;
  experiment: IssueExperiment | null;
}

export interface ShadowChangeProposals {
  schema_version?: string;
  generated_at?: string;
  is_imputed?: boolean;
  auto_mutates_production?: boolean;
  overall_alert_level: 'CRITICAL' | 'WARNING' | 'OK';
  counts: {
    critical: number;
    warning: number;
    total_issues: number;
    recommended_fixes: number;
  };
  l5_live_readiness?: {
    n_matured: number;
    n_total: number;
    required_min_n: number;
    drift_status: string;
  };
  issues: ShadowChangeIssue[];
  experiments_summary?: Array<{
    asset_id: string;
    label_ar: string;
    horizon: string;
    active_band_mode: string;
    best_candidate_id: string;
    best_gate_verdict: string;
    current_26w_cov_pct: number | null;
    best_26w_cov_pct: number | null;
    current_26w_winkler: number | null;
    best_26w_winkler: number | null;
  }>;
}

interface ChangeProposalsDrawerProps {
  open: boolean;
  proposals: ShadowChangeProposals | null;
  onClose: () => void;
}

function verdictMeta(v: string): {label: string; cls: string} {
  switch (v) {
    case 'RECOMMEND_ADOPT':
      return {label: 'مُوصى باعتماده', cls: 'text-emerald-700 font-bold'};
    case 'SHADOW_WATCH':
      return {label: 'مراقبة في الظل', cls: 'text-amber-700 font-bold'};
    case 'BASELINE_CURRENT':
      return {label: 'الإعداد الحالي', cls: 'text-blue-900 font-semibold'};
    default:
      return {label: 'مرفوض (لا تحسّن)', cls: 'text-slate-500'};
  }
}

function fmtSigned(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  return `${v > 0 ? '+' : ''}${v.toFixed(digits)}`;
}

export function ChangeProposalsDrawer({
  open,
  proposals,
  onClose,
}: ChangeProposalsDrawerProps) {
  const [selectedIssueId, setSelectedIssueId] = useState<string | null>(null);
  const [showAllMatrix, setShowAllMatrix] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (proposals?.issues?.length && !proposals.issues.some((i) => i.issue_id === selectedIssueId)) {
      setSelectedIssueId(proposals.issues[0].issue_id);
    }
  }, [proposals, selectedIssueId]);

  if (!open) return null;

  const issues = proposals?.issues ?? [];
  const counts = proposals?.counts ?? {critical: 0, warning: 0, total_issues: 0, recommended_fixes: 0};
  const l5 = proposals?.l5_live_readiness;
  const activeIssue = issues.find((i) => i.issue_id === selectedIssueId) ?? issues[0] ?? null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-start bg-slate-900/45 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="تقرير الإنذارات واقتراحات الإصلاح"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-4xl flex-col bg-white shadow-2xl border-l border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4 bg-slate-50">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              {proposals?.overall_alert_level === 'CRITICAL' ? (
                <span className="inline-flex items-center gap-1.5 font-bold text-red-700">
                  <span className="relative flex h-2.5 w-2.5">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-75" />
                    <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-600" />
                  </span>
                  تنبيه يحتاج مراجعة
                </span>
              ) : proposals?.overall_alert_level === 'WARNING' ? (
                <span className="inline-flex items-center gap-1.5 font-bold text-amber-700">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  ملاحظات قيد المراقبة
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 font-bold text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  النظام مستقر
                </span>
              )}
              <span aria-hidden="true">·</span>
              <span dir="ltr" className="font-mono text-[11px] text-slate-500">
                auto_mutates_production=false
              </span>
              {proposals?.generated_at && (
                <>
                  <span aria-hidden="true">·</span>
                  <span dir="ltr" className="font-mono text-[11px] text-slate-500">
                    {proposals.generated_at.replace('T', ' ').replace('Z', ' UTC')}
                  </span>
                </>
              )}
            </div>
            <h2 className="text-lg font-bold text-slate-900">
              تقرير المشكلات والتجارب الصامتة المقترحة للحل
            </h2>
            <p className="text-xs text-slate-600">
              يعمل الفحص والتجارب في الظل تلقائياً بالكامل عند كل تحديث يومي دون أي تشغيل يدوي؛ هذا التقرير يعرض النتيجة النهائية وترتيب الحلول الجاهزة بالأفضلية دون تعديل النماذج المجمّدة بصمت.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق التقرير"
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Summary strip */}
        <div className="grid grid-cols-2 divide-x divide-x-reverse divide-slate-200 border-b border-slate-200 bg-white sm:grid-cols-4 text-xs">
          <div className="px-5 py-3">
            <div className="text-slate-500">تنبيهات حرجة</div>
            <div dir="ltr" className="mt-0.5 font-mono text-base font-bold text-red-700 text-right tabular-nums">
              {counts.critical}
            </div>
          </div>
          <div className="px-5 py-3">
            <div className="text-slate-500">ملاحظات مراقبة</div>
            <div dir="ltr" className="mt-0.5 font-mono text-base font-bold text-amber-700 text-right tabular-nums">
              {counts.warning}
            </div>
          </div>
          <div className="px-5 py-3">
            <div className="text-slate-500">حلول اجتازت بوابة الاعتماد</div>
            <div dir="ltr" className="mt-0.5 font-mono text-base font-bold text-emerald-700 text-right tabular-nums">
              {counts.recommended_fixes}
            </div>
          </div>
          <div className="px-5 py-3">
            <div className="text-slate-500">جاهزية دفتر L5 الحي</div>
            <div dir="ltr" className="mt-0.5 font-mono text-base font-bold text-slate-900 text-right tabular-nums">
              {l5 ? `${l5.n_matured}/${l5.n_total}` : '—'}
            </div>
            <div className="text-[10px] text-slate-500">
              العتبة: n≥{l5?.required_min_n ?? 10}
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {!proposals ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-600">
              سيظهر التقرير التلقائي هنا فور اكتمال أول دورة فحص يومية.
            </div>
          ) : issues.length === 0 ? (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-6 text-center text-sm text-emerald-900">
              جميع السلاسل مستقرة حالياً ولا توجد أي مشكلة تتجاوز عتبات الإنذار.
            </div>
          ) : (
            <>
              {/* Issue selector list */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-700">
                  المشكلات المرصودة مرتبة حسب الأولوية ({issues.length})
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {issues.map((iss) => {
                    const isSelected = activeIssue?.issue_id === iss.issue_id;
                    const isCrit = iss.severity === 'CRITICAL';
                    const topMeta = verdictMeta(iss.top_solution_verdict);
                    return (
                      <button
                        key={iss.issue_id}
                        type="button"
                        onClick={() => setSelectedIssueId(iss.issue_id)}
                        className={`rounded-lg border p-3 text-right transition-colors cursor-pointer space-y-1 ${
                          isSelected
                            ? isCrit
                              ? 'border-red-600 bg-red-50/70'
                              : 'border-amber-600 bg-amber-50/70'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span
                            className={`inline-flex items-center gap-1 font-mono font-bold ${
                              isCrit ? 'text-red-700' : 'text-amber-700'
                            }`}
                          >
                            {isCrit ? (
                              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                            ) : (
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            )}
                            <span dir="ltr">{iss.severity}</span>
                          </span>
                          <span className={topMeta.cls}>{topMeta.label}</span>
                        </div>
                        <div className="text-xs font-bold text-slate-900 leading-snug">
                          {iss.title_ar}
                        </div>
                        <div className="text-[11px] text-slate-600 truncate">
                          الأفضل تجربةً: {iss.top_solution_title_ar}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Focused Issue Detail & Ranked Solutions */}
              {activeIssue && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        dir="ltr"
                        className={`font-mono font-bold ${
                          activeIssue.severity === 'CRITICAL' ? 'text-red-700' : 'text-amber-700'
                        }`}
                      >
                        {activeIssue.severity}
                      </span>
                      {activeIssue.horizon && (
                        <span dir="ltr" className="font-mono text-slate-600">
                          horizon={activeIssue.horizon}
                        </span>
                      )}
                      {activeIssue.data_completeness_pct !== null && (
                        <span dir="ltr" className="font-mono text-emerald-700">
                          data_completeness={activeIssue.data_completeness_pct.toFixed(0)}%
                        </span>
                      )}
                    </div>
                    <h3 className="text-base font-bold text-slate-900">{activeIssue.title_ar}</h3>
                    <p className="text-xs text-slate-700 leading-relaxed">
                      {activeIssue.metric_summary_ar}
                    </p>
                  </div>

                  {activeIssue.experiment ? (
                    <div className="space-y-3">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                        <FlaskConical className="h-3.5 w-3.5 text-blue-900" />
                        <span>
                          ترتيب الحلول المُجرَّبة صمتاً خارج العينة ({activeIssue.experiment.horizon}) — الأقل في Winkler هو الأفضل
                        </span>
                      </div>

                      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                        <table className="w-full min-w-[700px] border-collapse text-right text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                              <th className="py-2 pr-3 pl-2 font-semibold">#</th>
                              <th className="py-2 px-2 font-semibold">الحل المقترح</th>
                              <th className="py-2 px-2 font-semibold">تغطية 21 سنة</th>
                              <th className="py-2 px-2 font-semibold">Winkler 21س</th>
                              <th className="py-2 px-2 font-semibold">تغطية 26w</th>
                              <th className="py-2 px-2 font-semibold">Winkler 26w</th>
                              <th className="py-2 px-2 font-semibold">اختراق تحت/فوق</th>
                              <th className="py-2 pl-3 pr-2 font-semibold">الحكم</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {activeIssue.experiment.ranked_candidates.map((c) => {
                              const vm = verdictMeta(c.gate_verdict);
                              const isBest = c.rank === 1;
                              return (
                                <tr
                                  key={c.candidate_id}
                                  className={isBest ? 'bg-blue-50/40' : 'hover:bg-slate-50/70'}
                                >
                                  <td dir="ltr" className="py-2.5 pr-3 pl-2 font-mono font-bold text-slate-900 text-right">
                                    #{c.rank}
                                  </td>
                                  <td className="py-2.5 px-2">
                                    <div className="font-semibold text-slate-900">{c.title_ar}</div>
                                    <div className="mt-0.5 text-[11px] text-slate-600">{c.rationale_ar}</div>
                                  </td>
                                  <td dir="ltr" className="py-2.5 px-2 font-mono tabular-nums text-right text-slate-700">
                                    {c.full_oos.cov_pct?.toFixed(1) ?? '—'}%
                                  </td>
                                  <td dir="ltr" className="py-2.5 px-2 font-mono tabular-nums text-right text-slate-700">
                                    <div>{c.full_oos.winkler?.toFixed(2) ?? '—'}</div>
                                    {c.candidate_id !== 'CURRENT_ACTIVE' && (
                                      <div
                                        className={`text-[10px] ${
                                          c.delta_winkler_full_oos <= 0 ? 'text-emerald-700' : 'text-red-700'
                                        }`}
                                      >
                                        ({fmtSigned(c.delta_winkler_full_oos)})
                                      </div>
                                    )}
                                  </td>
                                  <td dir="ltr" className="py-2.5 px-2 font-mono font-semibold tabular-nums text-right text-slate-900">
                                    {c.recent_26w.cov_pct?.toFixed(1) ?? '—'}%
                                  </td>
                                  <td dir="ltr" className="py-2.5 px-2 font-mono tabular-nums text-right text-slate-900">
                                    <div className="font-semibold">{c.recent_26w.winkler?.toFixed(2) ?? '—'}</div>
                                    {c.candidate_id !== 'CURRENT_ACTIVE' && (
                                      <div
                                        className={`text-[10px] ${
                                          c.delta_winkler_26w < 0 ? 'text-emerald-700' : 'text-red-700'
                                        }`}
                                      >
                                        ({fmtSigned(c.delta_winkler_26w)})
                                      </div>
                                    )}
                                  </td>
                                  <td dir="ltr" className="py-2.5 px-2 font-mono tabular-nums text-right text-slate-700">
                                    {c.recent_26w.low_miss} / {c.recent_26w.high_miss}
                                  </td>
                                  <td className="py-2.5 pl-3 pr-2 whitespace-nowrap">
                                    <span className={vm.cls}>{vm.label}</span>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      <p className="text-[11px] text-slate-500">
                        ملاحظة أمان: الحل المُوسوم «مُوصى باعتماده» يجتاز بوابة التحسّن في آخر 26 أسبوعاً دون الإضرار بمعايرة 21 سنة. لا يُطبَّق أي تغيير إلا بقرارك.
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-700">
                      التوصية الحالية: <strong>{activeIssue.top_solution_title_ar}</strong> (هذه السلسلة شهرية أو قيد جمع العينة الحية ولا تُعدَّل بتجارب النطاق الأسبوعي).
                    </div>
                  )}
                </div>
              )}

              {/* Optional full 16 asset-horizon summary */}
              {proposals.experiments_summary && proposals.experiments_summary.length > 0 && (
                <div className="border-t border-slate-200 pt-4">
                  <button
                    type="button"
                    onClick={() => setShowAllMatrix((v) => !v)}
                    className="text-xs font-semibold text-blue-900 hover:underline cursor-pointer"
                  >
                    {showAllMatrix
                      ? 'إخفاء ملخص جميع التجارب (16 أصل-أفق)'
                      : 'عرض ملخص جميع التجارب الصامتة (16 أصل-أفق)'}
                  </button>
                  {showAllMatrix && (
                    <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200">
                      <table className="w-full min-w-[600px] border-collapse text-right text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                            <th className="py-2 pr-3 pl-2 font-semibold">الأصل</th>
                            <th className="py-2 px-2 font-semibold">الأفق</th>
                            <th className="py-2 px-2 font-semibold">الوضع الحالي</th>
                            <th className="py-2 px-2 font-semibold">أفضل مرشح</th>
                            <th className="py-2 px-2 font-semibold">تغطية 26w (حالي←أفضل)</th>
                            <th className="py-2 px-2 font-semibold">Winkler 26w (حالي←أفضل)</th>
                            <th className="py-2 pl-3 pr-2 font-semibold">الحكم</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {proposals.experiments_summary.map((row) => {
                            const vm = verdictMeta(row.best_gate_verdict);
                            return (
                              <tr key={`${row.asset_id}-${row.horizon}`} className="hover:bg-slate-50">
                                <td className="py-2 pr-3 pl-2 font-medium text-slate-900">{row.label_ar}</td>
                                <td dir="ltr" className="py-2 px-2 font-mono text-right text-slate-700">
                                  {row.horizon}
                                </td>
                                <td dir="ltr" className="py-2 px-2 font-mono text-[11px] text-right text-slate-500">
                                  {row.active_band_mode === 'CONFORMAL_ADAPTIVE' ? 'CONFORMAL_104W' : 'LEGACY_260W'}
                                </td>
                                <td dir="ltr" className="py-2 px-2 font-mono text-[11px] text-right text-slate-900">
                                  {row.best_candidate_id}
                                </td>
                                <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-right text-slate-800">
                                  {row.current_26w_cov_pct?.toFixed(1) ?? '—'}% →{' '}
                                  {row.best_26w_cov_pct?.toFixed(1) ?? '—'}%
                                </td>
                                <td dir="ltr" className="py-2 px-2 font-mono tabular-nums text-right text-slate-800">
                                  {row.current_26w_winkler?.toFixed(2) ?? '—'} →{' '}
                                  {row.best_26w_winkler?.toFixed(2) ?? '—'}
                                </td>
                                <td className="py-2 pl-3 pr-2 whitespace-nowrap">
                                  <span className={vm.cls}>{vm.label}</span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
