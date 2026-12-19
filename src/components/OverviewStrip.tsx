import {ExternalLink, RotateCcw} from 'lucide-react';
import type {ActiveTab, WorkspaceState} from '../types/workspace';

interface OverviewStripProps {
  workspace: WorkspaceState;
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  saving: boolean;
  onResetWorkspace: () => void;
}

const STAGES: Array<{
  order: 1 | 2 | 3 | 4 | 5;
  tab: ActiveTab;
  title: string;
  subtitle: string;
}> = [
  {
    order: 1,
    tab: 'council',
    title: '01. الاستماع للمجلس',
    subtitle: 'طرح الأسئلة واستقبال النصوص ونقدها',
  },
  {
    order: 2,
    tab: 'charter',
    title: '02. الفكرة والميثاق',
    subtitle: 'IDEA-01..04 وAGENTS.md والحتمية',
  },
  {
    order: 3,
    tab: 'design',
    title: '03. التصميم الشامل',
    subtitle: 'الوثيقة، الإنفوجرافيك، والتصميم المتوقع',
  },
  {
    order: 4,
    tab: 'activities',
    title: '04. الأنشطة والأهداف',
    subtitle: 'تحويل التصميم إلى قياس وبوابات قطعية',
  },
  {
    order: 5,
    tab: 'engines',
    title: '05. المحركات والتصدير',
    subtitle: 'V0: SOM-BAY وتصدير المستودع',
  },
];

export function OverviewStrip({
  workspace,
  activeTab,
  onSelectTab,
  saving,
  onResetWorkspace,
}: OverviewStripProps) {
  const bridgeLabel =
    workspace.project.bridgeStatus === 'awaiting_council'
      ? 'بانتظار مخرجات المجلس (لا اختيار مسبق)'
      : workspace.project.bridgeStatus === 'candidate_shortlist'
        ? 'قائمة مرشحة قيد المراجعة'
        : 'معتمد ومقفول';

  return (
    <section className="border-b border-slate-200 bg-white">
      <div className="mx-auto max-w-[1360px] px-6 py-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>مساحة التأسيس الهندسي</span>
              <span aria-hidden="true">·</span>
              <a
                href={workspace.project.repoUrl}
                target="_blank"
                rel="noreferrer"
                dir="ltr"
                className="inline-flex items-center gap-1 font-mono text-slate-700 hover:text-blue-900 hover:underline"
              >
                <span>uniqueteamyemen/CDC-CHAOS-Gemini</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl [text-wrap:balance]">
              التأسيس المنهجي لمشروع CDC-CHAOS
            </h1>
            <p className="max-w-3xl text-sm leading-relaxed text-slate-600">
              مسار عمل متسلسل يبدأ بالسؤال والاستماع لمجلس المستشارين، ثم صياغة الأدبيات وميثاق النزاهة الزمنية،
              ثم تحويلها إلى أنشطة وأهداف لا تقبل التأويل قبل بناء أي محرك.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
            <div className="flex items-center gap-2">
              <span className="text-slate-500">حالة الجسر الأول:</span>
              <span className="font-semibold text-amber-800">{bridgeLabel}</span>
            </div>
            <span aria-hidden="true" className="text-slate-300">
              |
            </span>
            <span className="tabular-nums text-slate-500">
              {saving
                ? 'جارٍ الحفظ...'
                : `آخر حفظ: ${new Date(workspace.project.lastSavedAt).toLocaleString('en-GB', {
                    year: 'numeric',
                    month: '2-digit',
                    day: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}`}
            </span>
            <button
              type="button"
              onClick={onResetWorkspace}
              title="استعادة القالب التأسيسي الأصلي"
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>إعادة ضبط القالب</span>
            </button>
          </div>
        </div>

        {/* 5-step sequential navigation strip */}
        <div className="mt-6 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {STAGES.map((stage) => {
            const isCurrent = activeTab === stage.tab;
            return (
              <button
                key={stage.order}
                type="button"
                onClick={() => onSelectTab(stage.tab)}
                className={`flex flex-col items-start rounded-lg border px-4 py-3 text-right transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-900 ${
                  isCurrent
                    ? 'border-blue-900 bg-blue-50/40'
                    : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 hover:bg-white'
                }`}
              >
                <span
                  className={`text-sm font-semibold ${
                    isCurrent ? 'text-blue-900' : 'text-slate-900'
                  }`}
                >
                  {stage.title}
                </span>
                <span className="mt-1 text-xs text-slate-600">{stage.subtitle}</span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
