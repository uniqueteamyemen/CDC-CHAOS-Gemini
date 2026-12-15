import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  GitBranch,
  Layers,
  Maximize2,
  ShieldAlert,
  Target,
  X,
} from 'lucide-react';
import {useMemo, useState} from 'react';
import infographicImg from '../assets/images/cdc_chaos_infographic_1796159551315.jpg';
import expectedDesignImg from '../assets/images/expected_system_design_1796159552390.jpg';
import type {ActiveTab, WorkspaceState} from '../types/workspace';
import {
  resolveD1D2ReadinessPercent,
  resolveD3AttainmentPercent,
  resolveExecutionStatus,
  resolveWorkspaceGoals,
} from '../utils/activitiesCsv';
import {
  SYSTEM_ARCHITECTURE_LAYERS,
  V0_SOM_BAY_PIPELINE,
  buildArchitectureDesignMd,
} from '../utils/architectureDesignDoc';

interface DesignStudioProps {
  workspace: WorkspaceState;
  onSelectTab: (tab: ActiveTab) => void;
  onNotify: (msg: string) => void;
}

const REJECTION_BOUNDARIES = [
  {
    code: 'NO-WHISPERS',
    titleAr: 'إسقاط "الهمسات الضعيفة"',
    ruleAr: 'أي إشارة دون عتبة الضجيج في نظام معافى تُرمى فوراً ولا تُجمع إحصائياً عبر المصادر.',
  },
  {
    code: 'NO-INSTANT-MKTS',
    titleAr: 'استبعاد الأسواق فورية الامتصاص',
    ruleAr: 'يُقصى آلياً أي نظام يمتص المعلومات فورياً (كالأسواق عالية السيولة) لغياب فجوة الاستيعاب.',
  },
  {
    code: 'NO-IMPUTATION',
    titleAr: 'رفض الاستكمال التقديري (is_imputed: false)',
    ruleAr: 'تُرفض أي سلسلة تاريخية أو احتياطي مخترع إحصائياً كحقيقة أرضية في أي طبقة.',
  },
  {
    code: 'NO-FAKE-SCORE',
    titleAr: 'لا لدرجة الخطر الرقمية الموحّدة',
    ruleAr: 'المخرج القانوني الوحيد هو خريطة Convergence / Divergence / Blind Spots أو الامتناع الصريح (ABSTAIN).',
  },
  {
    code: 'NO-RECYCLING',
    titleAr: 'لا لتدوير الفرضيات الفاشلة (Kill Gate)',
    ruleAr: 'العجز عن تجاوز خط الأساس (mean_bss <= 0) أو نقص التحولات يغلق المسار نهائياً (KILL_PERMANENTLY).',
  },
];

export function DesignStudio({workspace, onSelectTab, onNotify}: DesignStudioProps) {
  const [selectedLayerId, setSelectedLayerId] = useState<string>(
    SYSTEM_ARCHITECTURE_LAYERS[0]?.id ?? '',
  );
  const [showFullMarkdown, setShowFullMarkdown] = useState(false);
  const [copied, setCopied] = useState(false);
  const [zoomedDiagram, setZoomedDiagram] = useState<{
    title: string;
    src: string;
  } | null>(null);

  const goals = useMemo(() => resolveWorkspaceGoals(workspace), [workspace]);
  const charterMap = useMemo(
    () => new Map(workspace.charterSections.map((c) => [c.id, c])),
    [workspace.charterSections],
  );
  const ideaSections = useMemo(
    () => workspace.charterSections.filter((s) => s.category === 'idea'),
    [workspace.charterSections],
  );

  const stage4Open = useMemo(
    () =>
      workspace.project.bridgeStatus === 'locked' &&
      workspace.activities.some(
        (a) => a.code === 'ACT-04' && resolveExecutionStatus(a) === 'completed',
      ),
    [workspace.activities, workspace.project.bridgeStatus],
  );

  const selectedLayer = useMemo(
    () =>
      SYSTEM_ARCHITECTURE_LAYERS.find((l) => l.id === selectedLayerId) ??
      SYSTEM_ARCHITECTURE_LAYERS[0],
    [selectedLayerId],
  );

  const designMarkdown = useMemo(() => buildArchitectureDesignMd(workspace), [workspace]);

  const handleCopyDoc = async () => {
    try {
      await navigator.clipboard.writeText(designMarkdown);
      setCopied(true);
      onNotify('تم نسخ وثيقة التصميم الشامل (docs/ARCHITECTURE_DESIGN.md).');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      onNotify('تعذّر نسخ الوثيقة إلى الحافظة.');
    }
  };

  const handleDownloadDoc = () => {
    const blob = new Blob([designMarkdown], {type: 'text/markdown;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ARCHITECTURE_DESIGN.md';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onNotify('تم تنزيل وثيقة التصميم الشامل (ARCHITECTURE_DESIGN.md).');
  };

  return (
    <div className="space-y-8">
      {/* Header & Document Actions */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-mono font-semibold text-blue-900" dir="ltr">
                docs/ARCHITECTURE_DESIGN.md
              </span>
              <span aria-hidden="true">·</span>
              <span>مربوطة بـ ACT-03F</span>
              <span aria-hidden="true">·</span>
              <span>مبنية على الفكرة (IDEA-01..04) والأهداف (GOAL-001..{String(goals.length).padStart(3, '0')})</span>
            </div>
            <h2 className="text-xl font-bold text-slate-900 sm:text-2xl [text-wrap:balance]">
              وثيقة التصميم الشامل لمنظومة CDC-CHAOS
            </h2>
            <p className="max-w-4xl text-sm leading-relaxed text-slate-600">
              توثّق هذه البنية كيف تتحول الفكرة المتكاملة (الاستشعار، الاستدلال البنيوي وتقليص الضجيج، وتقييم
              التحول) والأهداف المشتقة منها إلى طبقات معمارية حتمية من الأرشيف الخام حتى بوابة التكذيب خارج
              العينة — مع إبقاء المستودع وGitHub Actions طبقة حوكمة تحرس التنفيذ ولا تحل محله.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyDoc}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'تم النسخ' : 'نسخ الوثيقة'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadDoc}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>تنزيل ARCHITECTURE_DESIGN.md</span>
            </button>
          </div>
        </div>
      </section>

      {/* Two Requested Visual Diagrams: 1) Infographic  2) Expected System Design */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <article className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
            <div>
              <span className="font-mono text-[11px] font-semibold text-blue-900" dir="ltr">
                DIAGRAM 01 · CONCEPTUAL INFOGRAPHIC
              </span>
              <h3 className="mt-0.5 text-base font-bold text-slate-900">
                الرسم الأول: الإنفوجرافيك المنهجي لمنظومة CDC-CHAOS
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setZoomedDiagram({
                    title: 'الإنفوجرافيك المنهجي لمنظومة CDC-CHAOS',
                    src: infographicImg,
                  })
                }
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Maximize2 className="h-3 w-3" />
                <span>تكبير</span>
              </button>
              <a
                href={infographicImg}
                download="cdc-chaos-infographic.jpg"
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-blue-900 hover:bg-slate-50"
              >
                <Download className="h-3 w-3" />
                <span>تنزيل</span>
              </a>
            </div>
          </div>
          <div className="bg-slate-50 p-3">
            <img
              src={infographicImg}
              alt="إنفوجرافيك CDC-CHAOS: القدرات الثلاث وحدود الرفض ومساري الاقتران والمخرج الثلاثي"
              referrerPolicy="no-referrer"
              onClick={() =>
                setZoomedDiagram({
                  title: 'الإنفوجرافيك المنهجي لمنظومة CDC-CHAOS',
                  src: infographicImg,
                })
              }
              className="aspect-video w-full rounded-lg border border-slate-200 bg-white object-contain cursor-zoom-in"
            />
          </div>
          <p className="border-t border-slate-100 px-5 py-3 text-xs leading-relaxed text-slate-600">
            يلخّص جوهر الفكرة: القدرات الثلاث (الاستشعار، الاستدلال والتقليص، تقييم التحول) ← حدود الرفض الصريحة
            (لا للهمسات الضعيفة، لا للأسواق الفورية، لا للتقديرات، لا لدرجة الخطر الموحدة) ← مسارا الاقتران وفجوة
            الاستيعاب ← المخرج المعرفي الثلاثي (Convergence / Divergence / Blind Spots).
          </p>
        </article>

        <article className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
            <div>
              <span className="font-mono text-[11px] font-semibold text-blue-900" dir="ltr">
                DIAGRAM 02 · EXPECTED SYSTEM DESIGN (L1–L7 + V0)
              </span>
              <h3 className="mt-0.5 text-base font-bold text-slate-900">
                الرسم الثاني: التصميم المعماري المتوقع / المفترض (L1–L7 + V0)
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setZoomedDiagram({
                    title: 'التصميم المعماري المتوقع لمنظومة CDC-CHAOS (L1–L7 + V0 SOM-BAY)',
                    src: expectedDesignImg,
                  })
                }
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Maximize2 className="h-3 w-3" />
                <span>تكبير</span>
              </button>
              <a
                href={expectedDesignImg}
                download="cdc-chaos-expected-design.jpg"
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-blue-900 hover:bg-slate-50"
              >
                <Download className="h-3 w-3" />
                <span>تنزيل</span>
              </a>
            </div>
          </div>
          <div className="bg-slate-50 p-3">
            <img
              src={expectedDesignImg}
              alt="مخطط التصميم المعماري المتوقع لمنظومة CDC-CHAOS عبر الطبقات السبع حتى V0 SOM-BAY"
              referrerPolicy="no-referrer"
              onClick={() =>
                setZoomedDiagram({
                  title: 'التصميم المعماري المتوقع لمنظومة CDC-CHAOS (L1–L7 + V0 SOM-BAY)',
                  src: expectedDesignImg,
                })
              }
              className="aspect-video w-full rounded-lg border border-slate-200 bg-white object-contain cursor-zoom-in"
            />
          </div>
          <p className="border-t border-slate-100 px-5 py-3 text-xs leading-relaxed text-slate-600">
            يوضح خط التنفيذ المفترض للنظام الكامل: L1 (خزينة As-Of ومنع التقدير) ← L2 (استشعار الاحتياطيات) ←
            L3 (استقلال الأدلة وكشف Shared Data Trap) ← L4 (فجوة الاستيعاب والاقتران) ← L5 (الخريطة الثلاثية) ← L6
            (التكذيب التاريخي وKill Gate) ← إسقاط V0 على SOM-BAY، مع L7 كطبقة حوكمة تحرسها أسفل الخط.
          </p>
        </article>
      </section>

      {zoomedDiagram && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={zoomedDiagram.title}
          onClick={() => setZoomedDiagram(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-6xl overflow-hidden rounded-xl border border-slate-700 bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <span className="text-sm font-bold text-slate-900">{zoomedDiagram.title}</span>
              <button
                type="button"
                onClick={() => setZoomedDiagram(null)}
                aria-label="إغلاق المعاينة"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="bg-slate-100 p-4">
              <img
                src={zoomedDiagram.src}
                alt={zoomedDiagram.title}
                referrerPolicy="no-referrer"
                className="max-h-[78vh] w-full rounded-lg object-contain bg-white"
              />
            </div>
          </div>
        </div>
      )}

      {/* 1. Idea Foundation & Explicit Rejection Boundaries */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <h3 className="text-base font-bold text-slate-900">
              أولاً: الجذور الفكرية (من IDEA-01..04 إلى المعمارية)
            </h3>
            <button
              type="button"
              onClick={() => onSelectTab('charter')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-900 hover:underline cursor-pointer"
            >
              <span>تعديل الفكرة والميثاق</span>
              <ArrowLeft className="h-3 w-3" />
            </button>
          </div>
          <div className="mt-4 space-y-4">
            {ideaSections.map((idea) => (
              <div
                key={idea.id}
                className="rounded-lg border border-slate-200 bg-slate-50/50 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-blue-900" dir="ltr">
                    {idea.code}
                  </span>
                  <span className="text-[11px] font-medium text-slate-500">
                    {idea.ratification === 'ratified' ? 'معتمد' : 'مسودة'}
                  </span>
                </div>
                <h4 className="mt-1 text-sm font-bold text-slate-900">{idea.titleAr}</h4>
                <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-slate-700">
                  {idea.bodyAr}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <ShieldAlert className="h-4 w-4 text-amber-800" />
            <h3 className="text-base font-bold text-slate-900">
              حدود الرفض الصريحة (ما لا يبنيه النظام)
            </h3>
          </div>
          <div className="mt-4 divide-y divide-slate-100">
            {REJECTION_BOUNDARIES.map((item) => (
              <div key={item.code} className="py-3 first:pt-0 last:pb-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900">{item.titleAr}</span>
                  <span className="font-mono text-[11px] text-slate-500" dir="ltr">
                    {item.code}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">{item.ruleAr}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 2. Goal-Driven Architecture Map */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Target className="h-4 w-4 text-blue-900" />
            <h3 className="text-base font-bold text-slate-900">
              ثانياً: الهندسة الموجهة بالأهداف (ربط GOAL-* بالطبقات والأنشطة)
            </h3>
          </div>
          <button
            type="button"
            onClick={() => onSelectTab('activities')}
            className="inline-flex items-center gap-1 text-xs font-medium text-blue-900 hover:underline cursor-pointer"
          >
            <span>إدارة الأهداف والأنشطة</span>
            <ArrowLeft className="h-3 w-3" />
          </button>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="py-2.5 px-3 font-semibold">الهدف</th>
                <th className="py-2.5 px-3 font-semibold">المنطلق (IDEA / ART)</th>
                <th className="py-2.5 px-3 font-semibold">معيار النجاح القطعي</th>
                <th className="py-2.5 px-3 font-semibold">الطبقات المعمارية الخادمة</th>
                <th className="py-2.5 px-3 font-semibold">الأنشطة والجاهزية (D1+D2)</th>
                <th className="py-2.5 px-3 font-semibold">الأثر التجريبي (D3)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {goals.map((goal) => {
                const refSec = charterMap.get(goal.charterRefId);
                const linkedActs = workspace.activities.filter((a) => a.goalId === goal.id);
                const d1d2Ready = linkedActs.filter(
                  (a) => resolveD1D2ReadinessPercent(a) === 100,
                ).length;
                const servingLayers = SYSTEM_ARCHITECTURE_LAYERS.filter((l) =>
                  l.goalCodes.includes(goal.code),
                );
                const allD3Deferred = linkedActs.every(
                  (a) => resolveD3AttainmentPercent(a, stage4Open) === null,
                );

                return (
                  <tr key={goal.id} className="align-top hover:bg-slate-50/50">
                    <td className="py-3 px-3">
                      <span className="font-mono font-bold text-blue-900" dir="ltr">
                        {goal.code}
                      </span>
                      <p className="mt-1 font-semibold text-slate-900">{goal.titleAr}</p>
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-700" dir="ltr">
                      {refSec?.code ?? goal.charterRefId}
                    </td>
                    <td className="py-3 px-3 leading-relaxed text-slate-700">
                      {goal.successCriteriaAr}
                    </td>
                    <td className="py-3 px-3 font-mono text-[11px] text-slate-700" dir="ltr">
                      {servingLayers.map((l) => l.code).join(' · ') || '—'}
                    </td>
                    <td className="py-3 px-3 tabular-nums">
                      <div className="font-mono font-semibold text-slate-800" dir="ltr">
                        {linkedActs.map((a) => a.code).join(', ') || '—'}
                      </div>
                      <div className="mt-1 text-[11px] text-slate-500">
                        جاهزية D1+D2: {d1d2Ready}/{linkedActs.length}
                      </div>
                    </td>
                    <td className="py-3 px-3 font-mono text-[11px]" dir="ltr">
                      <span
                        className={
                          goal.d3Status === 'achieved'
                            ? 'font-semibold text-emerald-800'
                            : 'font-semibold text-amber-800'
                        }
                      >
                        {allD3Deferred && goal.d3Status !== 'achieved'
                          ? '[Deferred — Stage 4]'
                          : goal.d3Status}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* 3. Interactive 7-Layer System Architecture Blueprint */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <Layers className="h-4 w-4 text-blue-900" />
          <h3 className="text-base font-bold text-slate-900">
            ثالثاً: الطبقات المعمارية السبع لمنظومة CDC-CHAOS (من الأرشيف الخام حتى Kill Gate)
          </h3>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Layer Selector List */}
          <div className="space-y-2 lg:col-span-4">
            {SYSTEM_ARCHITECTURE_LAYERS.map((layer) => {
              const active = layer.id === selectedLayer.id;
              return (
                <button
                  key={layer.id}
                  type="button"
                  onClick={() => setSelectedLayerId(layer.id)}
                  className={`w-full rounded-lg border px-4 py-3 text-right transition-colors cursor-pointer ${
                    active
                      ? 'border-blue-900 bg-blue-50/40'
                      : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span
                      dir="ltr"
                      className={`font-mono font-bold ${active ? 'text-blue-900' : 'text-slate-500'}`}
                    >
                      {layer.code}
                    </span>
                    <span className="font-mono text-slate-500" dir="ltr">
                      {layer.goalCodes.join(', ')}
                    </span>
                  </div>
                  <div className="mt-1 text-xs font-bold text-slate-900">{layer.titleAr}</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">{layer.capabilityPillarAr}</div>
                </button>
              );
            })}
          </div>

          {/* Layer Specification Detail */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-6 lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span className="font-mono font-bold text-blue-900" dir="ltr">
                    {selectedLayer.code}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span dir="ltr" className="font-mono">
                    {selectedLayer.subtitleEn}
                  </span>
                </div>
                <h4 className="mt-1 text-lg font-bold text-slate-900">{selectedLayer.titleAr}</h4>
              </div>
              <div className="text-left text-[11px] font-mono text-slate-600" dir="ltr">
                <div>Origins: {selectedLayer.ideaOriginCodes.join(' + ')}</div>
                <div>Activities: {selectedLayer.activityCodes.join(' + ')}</div>
              </div>
            </div>

            <div className="mt-4 space-y-5 text-xs leading-relaxed">
              <div>
                <span className="block font-bold text-slate-900">
                  لماذا فرضتها الفكرة والأهداف؟
                </span>
                <p className="mt-1 text-slate-700">{selectedLayer.purposeFromIdeaAr}</p>
              </div>

              <div>
                <span className="block font-bold text-slate-900">المدخلات المعيارية</span>
                <p className="mt-1 text-slate-700">{selectedLayer.inputsAr}</p>
              </div>

              <div>
                <span className="block font-bold text-slate-900">
                  المنطق التشغيلي والمعادلات والقيود الحتمية
                </span>
                <ul className="mt-1.5 list-disc space-y-1.5 pr-5 text-slate-800">
                  {selectedLayer.coreMechanicsAr.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                  <span className="block font-bold text-emerald-900">المخرجات وحالات القبول</span>
                  <ul className="mt-1.5 list-disc space-y-1 pr-4 text-slate-700">
                    {selectedLayer.outputsAndDecisionsAr.map((o) => (
                      <li key={o}>{o}</li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                  <span className="block font-bold text-amber-900">
                    مسارات الرفض والامتناع الصريح
                  </span>
                  <ul className="mt-1.5 list-disc space-y-1 pr-4 text-slate-700">
                    {selectedLayer.failureAndAbstainModesAr.map((f) => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="border-t border-slate-200 pt-3 text-[11px] text-slate-500">
                العقد التنفيذي في الكود:{' '}
                <span className="font-mono font-semibold text-slate-800" dir="ltr">
                  {selectedLayer.contractRef}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 4. V0 Concrete Instantiation (SOM-BAY) & Full Markdown Preview */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-blue-900" />
            <h3 className="text-base font-bold text-slate-900">
              رابعاً: إسقاط المعمارية على النسخة الأولى V0 (SOM-BAY) والوثيقة الكاملة
            </h3>
          </div>
          <span className="text-xs font-medium text-amber-800">
            {stage4Open
              ? 'المرحلة 4 مفتوحة'
              : 'مجمّد التنفيذ في Stage 4 لحين إغلاق ACT-03A..F وإصدار ADR-0001'}
          </span>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="py-2.5 px-3 font-semibold">الخطوة</th>
                <th className="py-2.5 px-3 font-semibold">الطبقة</th>
                <th className="py-2.5 px-3 font-semibold">المرحلة على جسر SOM-BAY</th>
                <th className="py-2.5 px-3 font-semibold">التطبيق الفعلي على الأرشيف</th>
                <th className="py-2.5 px-3 font-semibold">شرط الرفض / Kill Gate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {V0_SOM_BAY_PIPELINE.map((item) => (
                <tr key={item.step} className="align-top hover:bg-slate-50/50">
                  <td className="py-3 px-3 font-mono font-bold text-slate-700 tabular-nums">
                    0{item.step}
                  </td>
                  <td className="py-3 px-3 font-mono font-semibold text-blue-900" dir="ltr">
                    {item.layerCode}
                  </td>
                  <td className="py-3 px-3 font-bold text-slate-900">{item.stageNameAr}</td>
                  <td className="py-3 px-3 leading-relaxed text-slate-700">
                    {item.concreteMappingAr}
                  </td>
                  <td className="py-3 px-3 leading-relaxed font-medium text-amber-900">
                    {item.rejectionOrKillRuleAr}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-5 border-t border-slate-200 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700">
              النص الكامل المصدّر إلى المستودع (docs/ARCHITECTURE_DESIGN.md)
            </span>
            <button
              type="button"
              onClick={() => setShowFullMarkdown((v) => !v)}
              className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {showFullMarkdown ? 'إخفاء نص Markdown الكامل' : 'عرض نص Markdown الكامل'}
            </button>
          </div>
          {showFullMarkdown && (
            <pre
              dir="rtl"
              className="mt-3 max-h-[540px] overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-5 text-xs leading-relaxed text-slate-100 font-sans whitespace-pre-wrap"
            >
              {designMarkdown}
            </pre>
          )}
        </div>
      </section>
    </div>
  );
}
