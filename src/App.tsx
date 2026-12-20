import {lazy, Suspense, useCallback, useEffect, useState} from 'react';
import {
  ChangeProposalsDrawer,
  type ShadowChangeProposals,
} from './components/ChangeProposalsDrawer';
import {ForecastVerificationDesk} from './components/ForecastVerificationDesk';
import {OverviewStrip} from './components/OverviewStrip';
import {TopBar} from './components/TopBar';
import {INITIAL_WORKSPACE} from './data/initialWorkspace';
import type {ActiveTab, WorkspaceState} from './types/workspace';

const UnifiedObservatory = lazy(() =>
  import('./components/UnifiedObservatory').then((m) => ({default: m.UnifiedObservatory})),
);
const CouncilDesk = lazy(() =>
  import('./components/CouncilDesk').then((m) => ({default: m.CouncilDesk})),
);
const CharterStudio = lazy(() =>
  import('./components/CharterStudio').then((m) => ({default: m.CharterStudio})),
);
const DesignStudio = lazy(() =>
  import('./components/DesignStudio').then((m) => ({default: m.DesignStudio})),
);
const ActivitiesMatrix = lazy(() =>
  import('./components/ActivitiesMatrix').then((m) => ({default: m.ActivitiesMatrix})),
);
const EnginesAndExport = lazy(() =>
  import('./components/EnginesAndExport').then((m) => ({default: m.EnginesAndExport})),
);

export default function App() {
  const [workspace, setWorkspace] = useState<WorkspaceState | null>(null);
  const [activeTab, setActiveTabState] = useState<ActiveTab>(() => {
    const param = new URLSearchParams(window.location.search).get('tab');
    if (
      param === 'forecasts' ||
      param === 'observatory' ||
      param === 'council' ||
      param === 'charter' ||
      param === 'design' ||
      param === 'activities' ||
      param === 'engines'
    ) {
      return param;
    }
    return 'forecasts';
  });

  const setActiveTab = useCallback((tab: ActiveTab) => {
    setActiveTabState(tab);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', tab);
    window.history.replaceState({}, '', url.toString());
  }, []);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [proposals, setProposals] = useState<ShadowChangeProposals | null>(null);
  const [proposalsOpen, setProposalsOpen] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 2800);
  }, []);

  const loadProposals = useCallback(async () => {
    try {
      const res = await fetch('/api/proposals', {cache: 'no-store'});
      if (!res.ok) return;
      const data = (await res.json()) as {ok?: boolean; proposals?: ShadowChangeProposals | null};
      if (data.ok && data.proposals) {
        setProposals(data.proposals);
      }
    } catch {
      // Non-fatal; header falls back cleanly
    }
  }, []);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/workspace');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as WorkspaceState;
      setWorkspace(data);
    } catch {
      setErrorMsg('تعذر تحميل حالة مساحة العمل من الخادم. يمكنك إعادة المحاولة.');
      setWorkspace(INITIAL_WORKSPACE);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspace();
    void loadProposals();
  }, [loadWorkspace, loadProposals]);

  const persistWorkspace = useCallback(
    async (next: WorkspaceState) => {
      setWorkspace(next);
      setSaving(true);
      setErrorMsg(null);
      try {
        const res = await fetch('/api/workspace', {
          method: 'PUT',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(next),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const saved = (await res.json()) as WorkspaceState;
        setWorkspace(saved);
      } catch {
        setErrorMsg('تعذر حفظ التغييرات على الخادم.');
        showToast('تعذر الحفظ على الخادم — تحقق من الاتصال.');
      } finally {
        setSaving(false);
      }
    },
    [showToast],
  );

  const handleResetWorkspace = useCallback(async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/workspace/reset', {method: 'POST'});
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const fresh = (await res.json()) as WorkspaceState;
      setWorkspace(fresh);
      showToast('تمت استعادة القالب التأسيسي الأصلي.');
    } catch {
      showToast('تعذر إعادة ضبط مساحة العمل.');
    } finally {
      setSaving(false);
    }
  }, [showToast]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onExportAction={() =>
          showToast('بدأ تنزيل الحزمة الكاملة لمحلل البيانات (chaos_full_analyst_dossier_v2.zip).')
        }
        alertLevel={proposals?.overall_alert_level ?? null}
        alertCount={
          proposals?.overall_alert_level === 'CRITICAL'
            ? proposals.counts.critical
            : proposals?.counts.warning ?? 0
        }
        onOpenAlerts={() => setProposalsOpen(true)}
      />

      {loading || !workspace ? (
        <main className="mx-auto max-w-[1360px] px-6 py-10">
          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-8">
            <div className="h-5 w-48 animate-pulse rounded bg-slate-200" />
            <div className="h-8 w-96 animate-pulse rounded bg-slate-200" />
            <div className="h-4 w-full max-w-2xl animate-pulse rounded bg-slate-100" />
            <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-4">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-20 animate-pulse rounded-lg bg-slate-100" />
              ))}
            </div>
          </div>
        </main>
      ) : (
        <>
          {activeTab !== 'observatory' && activeTab !== 'forecasts' && (
            <OverviewStrip
              workspace={workspace}
              activeTab={activeTab}
              onSelectTab={setActiveTab}
              saving={saving}
              onResetWorkspace={() => void handleResetWorkspace()}
            />
          )}

          <main className="mx-auto max-w-[1360px] px-6 py-8">
            {errorMsg && (
              <div className="mb-6 flex items-center justify-between rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
                <span>{errorMsg}</span>
                <button
                  type="button"
                  onClick={() => void loadWorkspace()}
                  className="font-semibold underline cursor-pointer"
                >
                  إعادة المحاولة
                </button>
              </div>
            )}

            <Suspense
              fallback={
                <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-8">
                  <div className="h-5 w-44 animate-pulse rounded bg-slate-200" />
                  <div className="h-32 w-full animate-pulse rounded-lg bg-slate-100" />
                </div>
              }
            >
              {activeTab === 'forecasts' && (
                <ForecastVerificationDesk
                  onNotify={showToast}
                  onOpenObservatory={() => setActiveTab('observatory')}
                />
              )}

              {activeTab === 'observatory' && (
                <UnifiedObservatory
                  onNotify={showToast}
                  onOpenForecasts={() => setActiveTab('forecasts')}
                />
              )}

              {activeTab === 'council' && (
                <CouncilDesk
                  workspace={workspace}
                  onUpdateWorkspace={(next) => void persistWorkspace(next)}
                  onNotify={showToast}
                />
              )}

              {activeTab === 'charter' && (
                <CharterStudio
                  workspace={workspace}
                  onUpdateWorkspace={(next) => void persistWorkspace(next)}
                  onNotify={showToast}
                />
              )}

              {activeTab === 'design' && (
                <DesignStudio
                  workspace={workspace}
                  onSelectTab={setActiveTab}
                  onNotify={showToast}
                />
              )}

              {activeTab === 'activities' && (
                <ActivitiesMatrix
                  workspace={workspace}
                  onUpdateWorkspace={(next) => void persistWorkspace(next)}
                  onNotify={showToast}
                />
              )}

              {activeTab === 'engines' && (
                <EnginesAndExport
                  workspace={workspace}
                  onUpdateWorkspace={(next) => void persistWorkspace(next)}
                  onNotify={showToast}
                />
              )}
            </Suspense>
          </main>

          <footer className="mx-auto max-w-[1360px] border-t border-slate-200 px-6 py-6 text-xs text-slate-500">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <span>CDC-CHAOS — حوكمة معمارية وتتبع زمني صارم (As-Of)</span>
              <span dir="ltr" className="font-mono">
                uniqueteamyemen/CDC-CHAOS-Gemini
              </span>
            </div>
          </footer>
        </>
      )}

      <ChangeProposalsDrawer
        open={proposalsOpen}
        proposals={proposals}
        onClose={() => setProposalsOpen(false)}
      />

      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-5 z-50 rounded-lg border border-slate-200 bg-slate-900 px-4 py-2.5 text-xs font-medium text-white shadow-sm"
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
}
