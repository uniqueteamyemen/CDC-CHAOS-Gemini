import {
  Archive,
  Check,
  Copy,
  Download,
  ExternalLink,
  Link2,
  LogOut,
  ShieldAlert,
  UploadCloud,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import type {BridgeDecisionStatus, WorkspaceState} from '../types/workspace';
import {buildRepoExportFiles} from '../utils/repoExporter';

interface GithubStatusResponse {
  configured?: boolean;
  tokenReady?: boolean;
  popupOAuthReady?: boolean;
  deviceFlowReady?: boolean;
  connected?: boolean;
  userLogin?: string | null;
  repo?: string;
}

interface DeviceChallengeState {
  challengeId: string;
  userCode: string;
  verificationUri: string;
  interval: number;
  expiresAt: number;
}

interface EnginesAndExportProps {
  workspace: WorkspaceState;
  onUpdateWorkspace: (next: WorkspaceState) => void;
  onNotify: (msg: string) => void;
}

export function EnginesAndExport({
  workspace,
  onUpdateWorkspace,
  onNotify,
}: EnginesAndExportProps) {
  const exportFiles = useMemo(() => buildRepoExportFiles(workspace), [workspace]);
  const [selectedFilePath, setSelectedFilePath] = useState(
    exportFiles[0]?.path ?? 'AGENTS.md',
  );
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const [githubSessionId, setGithubSessionId] = useState<string | null>(null);
  const [githubStatus, setGithubStatus] = useState<GithubStatusResponse | null>(null);
  const [connectingGithub, setConnectingGithub] = useState(false);
  const [deviceChallenge, setDeviceChallenge] =
    useState<DeviceChallengeState | null>(null);
  const [syncingGithub, setSyncingGithub] = useState(false);
  const [lastCommitUrl, setLastCommitUrl] = useState<string | null>(null);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteBuffer, setNoteBuffer] = useState('');

  const refreshGithubStatus = useCallback(async (sessionOverride?: string | null) => {
    const activeSession =
      sessionOverride !== undefined ? sessionOverride : githubSessionId;
    try {
      const res = await fetch('/api/github/status', {
        headers: activeSession
          ? {Authorization: `Bearer ${activeSession}`}
          : undefined,
      });
      const data = (await res.json()) as GithubStatusResponse;
      setGithubStatus(data);
    } catch {
      setGithubStatus({connected: false, configured: false});
    }
  }, [githubSessionId]);

  useEffect(() => {
    void refreshGithubStatus();
  }, [refreshGithubStatus]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const origin = event.origin;
      if (
        origin !== window.location.origin &&
        !origin.endsWith('.run.app') &&
        !origin.includes('localhost')
      ) {
        return;
      }
      const data = event.data as
        | {type?: string; sessionId?: string; userLogin?: string}
        | undefined;
      if (data?.type === 'OAUTH_AUTH_SUCCESS' && typeof data.sessionId === 'string') {
        setGithubSessionId(data.sessionId);
        setConnectingGithub(false);
        setDeviceChallenge(null);
        void refreshGithubStatus(data.sessionId);
        onNotify(
          data.userLogin
            ? `تم ربط حساب GitHub (@${data.userLogin}) بنجاح.`
            : 'تم ربط حساب GitHub بنجاح.',
        );
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [onNotify, refreshGithubStatus]);

  useEffect(() => {
    if (!deviceChallenge) return;
    let cancelled = false;
    let timerId: number | undefined;
    let currentInterval = Math.max(deviceChallenge.interval, 5);

    const scheduleNext = () => {
      timerId = window.setTimeout(() => {
        void pollOnce();
      }, currentInterval * 1000);
    };

    const pollOnce = async () => {
      if (cancelled) return;
      if (Date.now() > deviceChallenge.expiresAt) {
        setDeviceChallenge(null);
        setConnectingGithub(false);
        onNotify('انتهت صلاحية رمز التحقق. يرجى بدء الربط مجدداً.');
        return;
      }

      try {
        const res = await fetch('/api/auth/github/device/poll', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({challengeId: deviceChallenge.challengeId}),
        });
        const data = (await res.json()) as {
          status?: string;
          sessionId?: string;
          userLogin?: string;
          interval?: number;
          error?: string;
        };
        if (cancelled) return;

        if (data.status === 'authorized' && typeof data.sessionId === 'string') {
          setGithubSessionId(data.sessionId);
          setDeviceChallenge(null);
          setConnectingGithub(false);
          void refreshGithubStatus(data.sessionId);
          onNotify(
            data.userLogin
              ? `تم ربط حساب GitHub (@${data.userLogin}) بنجاح.`
              : 'تم ربط حساب GitHub بنجاح.',
          );
          return;
        }

        if (data.status === 'slow_down' && typeof data.interval === 'number') {
          currentInterval = data.interval;
          scheduleNext();
          return;
        }

        if (data.status === 'pending') {
          scheduleNext();
          return;
        }

        setDeviceChallenge(null);
        setConnectingGithub(false);
        onNotify(data.error || 'تعذر إكمال تأكيد GitHub.');
      } catch {
        if (!cancelled) {
          scheduleNext();
        }
      }
    };

    scheduleNext();
    return () => {
      cancelled = true;
      if (timerId !== undefined) {
        window.clearTimeout(timerId);
      }
    };
  }, [deviceChallenge, onNotify, refreshGithubStatus]);

  const activeFile = useMemo(
    () => exportFiles.find((f) => f.path === selectedFilePath) ?? exportFiles[0],
    [exportFiles, selectedFilePath],
  );

  const hasCouncilEntries = workspace.councilEntries.length > 0;

  const handleBridgeStatusChange = (nextStatus: BridgeDecisionStatus) => {
    if (nextStatus !== 'awaiting_council' && !hasCouncilEntries) {
      onNotify(
        'بوابة الحوكمة تمنع الانتقال: يجب تسجيل مداخلة واحدة على الأقل من المجلس قبل ترشيح أو قفل أي جسر.',
      );
      return;
    }
    onUpdateWorkspace({
      ...workspace,
      project: {
        ...workspace.project,
        bridgeStatus: nextStatus,
      },
    });
    onNotify('تم تحديث حالة بوابة الجسر الأول.');
  };

  const handleSaveEngineNote = (id: string) => {
    const nextCandidates = workspace.engineCandidates.map((eng) =>
      eng.id === id ? {...eng, deliberationNoteAr: noteBuffer.trim() || eng.deliberationNoteAr} : eng,
    );
    onUpdateWorkspace({...workspace, engineCandidates: nextCandidates});
    setEditingNoteId(null);
    onNotify('تم حفظ ملاحظة المراجعة للمحرك المرجعي.');
  };

  const handleCopyFile = async () => {
    if (!activeFile) return;
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopiedPath(activeFile.path);
      onNotify(`تم نسخ محتوى ${activeFile.path} إلى الحافظة.`);
      setTimeout(() => setCopiedPath(null), 1800);
    } catch {
      onNotify('تعذّر النسخ إلى الحافظة.');
    }
  };

  const handleDownloadFile = () => {
    if (!activeFile) return;
    const blob = new Blob([activeFile.content], {
      type:
        activeFile.language === 'json'
          ? 'application/json;charset=utf-8'
          : activeFile.language === 'javascript'
            ? 'text/javascript;charset=utf-8'
            : activeFile.language === 'csv'
              ? 'text/csv;charset=utf-8'
              : activeFile.language === 'yaml'
                ? 'text/yaml;charset=utf-8'
                : 'text/markdown;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFile.path.split('/').pop() || 'export.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onNotify(`تم تنزيل ${a.download}.`);
  };

  const handleConnectGithub = async () => {
    setConnectingGithub(true);
    try {
      if (githubStatus?.popupOAuthReady) {
        const res = await fetch('/api/auth/github/url');
        const data = (await res.json()) as {url?: string; error?: string};
        if (!res.ok || !data.url) {
          onNotify(data.error || 'تعذر تجهيز رابط تفويض GitHub.');
          setConnectingGithub(false);
          return;
        }
        const popup = window.open(data.url, 'oauth_popup', 'width=600,height=700');
        if (!popup) {
          onNotify('يرجى السماح بالنوافذ المنبثقة لإتمام ربط حساب GitHub.');
          setConnectingGithub(false);
        }
        return;
      }

      const res = await fetch('/api/auth/github/device', {method: 'POST'});
      const data = (await res.json()) as {
        challengeId?: string;
        userCode?: string;
        verificationUri?: string;
        interval?: number;
        expiresIn?: number;
        error?: string;
      };
      if (!res.ok || !data.challengeId || !data.userCode || !data.verificationUri) {
        onNotify(data.error || 'تعذر بدء ربط GitHub.');
        setConnectingGithub(false);
        return;
      }
      setDeviceChallenge({
        challengeId: data.challengeId,
        userCode: data.userCode,
        verificationUri: data.verificationUri,
        interval: data.interval ?? 5,
        expiresAt: Date.now() + (data.expiresIn ?? 900) * 1000,
      });
      onNotify('تم إنشاء رمز تحقق GitHub. افتح صفحة التأكيد وأدخل الرمز.');
    } catch {
      onNotify('تعذر الاتصال بخادم المصادقة.');
      setConnectingGithub(false);
    }
  };

  const handleDisconnectGithub = async () => {
    if (githubSessionId) {
      await fetch('/api/auth/github/logout', {
        method: 'POST',
        headers: {Authorization: `Bearer ${githubSessionId}`},
      }).catch(() => undefined);
    }
    setGithubSessionId(null);
    setDeviceChallenge(null);
    setConnectingGithub(false);
    void refreshGithubStatus(null);
    onNotify('تم فصل جلسة GitHub.');
  };

  const handleSyncToGithub = async () => {
    setSyncingGithub(true);
    try {
      const res = await fetch('/api/github/sync', {
        method: 'POST',
        headers: githubSessionId
          ? {Authorization: `Bearer ${githubSessionId}`}
          : undefined,
      });
      const data = (await res.json()) as {
        ok?: boolean;
        commitSha?: string;
        commitUrl?: string;
        filesCount?: number;
        workflowFilesPendingScope?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        onNotify(data.error || 'تعذر الرفع إلى GitHub.');
        return;
      }
      setLastCommitUrl(data.commitUrl ?? null);
      onNotify(
        data.workflowFilesPendingScope
          ? `تم رفع ${data.filesCount ?? 0} ملفاً (ملفات .github/workflows تتطلب صلاحية workflow على GitHub أو رفعها عبر الحزمة).`
          : `تم رفع ${data.filesCount ?? 0} ملفاً (بما فيها ملفات واجهة الويب وسير العمل) إلى CDC-CHAOS-Gemini بنجاح (${data.commitSha?.slice(0, 7) ?? ''}).`,
      );
    } catch {
      onNotify('تعذر الاتصال بخادم المزامنة.');
    } finally {
      setSyncingGithub(false);
    }
  };

  const gitPushCommand =
    'unzip -o cdc-chaos-bundle.zip && git add . && git commit -m "Founding CDC-CHAOS Stage 1-3 charter and gates" && git push';

  return (
    <div className="space-y-8">
      {/* Bridge Governance Guard */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="max-w-2xl space-y-2">
            <div className="flex items-center gap-2 text-xs text-amber-800 font-semibold">
              <ShieldAlert className="h-4 w-4" />
              <span>بوابة الجسر الأول (First Bridge Governance Gate)</span>
            </div>
            <h2 className="text-lg font-bold text-slate-900">
              {workspace.project.bridgeStatus === 'awaiting_council'
                ? 'المرحلة الرابعة (مجمّدة): بانتظار إتمام الفكرة والأدبيات والأنشطة أولاً'
                : workspace.project.bridgeStatus === 'candidate_shortlist'
                  ? 'المرحلة الرابعة (رف الأفكار المؤجلة): مرشحات المجلس محفوظة لحين إغلاق المراحل 1–3'
                  : 'قرار الجسر الأول: معتمد ومقفل للتنفيذ'}
            </h2>
            <p className="text-sm leading-relaxed text-slate-600">
              {workspace.project.bridgeRationaleAr}
            </p>
            <p className="text-xs text-slate-500">
              عدد مداخلات المجلس المسجلة حالياً:{' '}
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {workspace.councilEntries.length}
              </span>
            </p>
          </div>

          <div className="flex flex-col gap-2 shrink-0">
            <label className="text-xs font-medium text-slate-600">حالة البوابة الحالية</label>
            <select
              value={workspace.project.bridgeStatus}
              onChange={(e) =>
                handleBridgeStatusChange(e.target.value as BridgeDecisionStatus)
              }
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-blue-900 focus:outline-none"
            >
              <option value="awaiting_council">بانتظار مخرجات المجلس (مفتوح)</option>
              <option value="candidate_shortlist">
                ترشيح أولي (يتطلب سجل مجلس)
              </option>
              <option value="locked">مقفل ومعتمد للتنفيذ (يتطلب سجل مجلس)</option>
            </select>
          </div>
        </div>
      </section>

      {/* Public Archive Candidate Engines Reference Catalog */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="border-b border-slate-100 pb-4">
          <h3 className="text-base font-bold text-slate-900">
            كتالوج الأرشيفات العامة المرشحة (للمراجعة الزمنية فقط)
          </h3>
          <p className="mt-1 text-xs text-slate-600">
            سجل وصفي لخصائص النشر والتنقيح والقيود الزمنية (`As-Of`) للمحركات المرجعية المذكورة في التأسيس، دون اختيار مسبق لأي ربط.
          </p>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-3 pl-4 font-semibold">المحرك / المصدر</th>
                <th className="py-3 px-4 font-semibold">المجال</th>
                <th className="py-3 px-4 font-semibold">وتيرة النشر</th>
                <th className="py-3 px-4 font-semibold">سلوك المراجعة (Revisions)</th>
                <th className="py-3 px-4 font-semibold">شرط As-Of الإلزامي</th>
                <th className="py-3 pr-4 font-semibold">ملاحظة المداولة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {workspace.engineCandidates.map((eng) => (
                <tr key={eng.id} className="align-top hover:bg-slate-50/50">
                  <td className="py-3.5 pl-4">
                    <div dir="ltr" className="text-right font-mono font-semibold text-slate-900">
                      {eng.name}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">{eng.provider}</div>
                  </td>
                  <td className="py-3.5 px-4 text-slate-700 leading-relaxed">{eng.domainAr}</td>
                  <td className="py-3.5 px-4 text-slate-700">{eng.publicationCadence}</td>
                  <td className="py-3.5 px-4 text-slate-700 leading-relaxed">
                    {eng.revisionBehaviorAr}
                  </td>
                  <td className="py-3.5 px-4 text-slate-800 leading-relaxed">
                    {eng.asOfConstraintAr}
                  </td>
                  <td className="py-3.5 pr-4 min-w-[200px]">
                    {editingNoteId === eng.id ? (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={noteBuffer}
                          onChange={(e) => setNoteBuffer(e.target.value)}
                          className="w-full rounded-md border border-slate-200 px-2 py-1 text-xs focus:border-blue-900 focus:outline-none"
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => handleSaveEngineNote(eng.id)}
                            className="text-blue-900 font-semibold cursor-pointer"
                          >
                            حفظ
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingNoteId(null)}
                            className="text-slate-500 cursor-pointer"
                          >
                            إلغاء
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div>
                        <p className="text-slate-600 leading-relaxed">{eng.deliberationNoteAr}</p>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingNoteId(eng.id);
                            setNoteBuffer(eng.deliberationNoteAr);
                          }}
                          className="mt-1 text-[11px] font-medium text-blue-900 hover:underline cursor-pointer"
                        >
                          تحديث الملاحظة
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* GitHub Repository Export Center */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              مُصدّر ومزامنة مستودع CDC-CHAOS-Gemini
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              معاينة وثائق الحوكمة وعقود As-Of ودفع ملفات المستودع الفعلي من القرص إلى{' '}
              <span dir="ltr" className="font-mono text-slate-800">
                uniqueteamyemen/CDC-CHAOS-Gemini
              </span>
              {githubStatus?.connected ? (
                <span className="mr-2 font-medium text-emerald-700">
                  · متصل{githubStatus.userLogin ? ` (@${githubStatus.userLogin})` : ''}
                </span>
              ) : (
                <span className="mr-2 text-slate-500">· غير مربوط بـ GitHub بعد</span>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyFile}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedPath === activeFile?.path ? (
                <Check className="h-3.5 w-3.5 text-emerald-700" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>نسخ الملف</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadFile}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>تنزيل الملف</span>
            </button>
            <a
              href="/api/export/analyst-dossier.zip"
              download="chaos_full_analyst_dossier_v2.zip"
              target="_blank"
              rel="noopener noreferrer"
              onClick={() =>
                onNotify('بدأ تنزيل الحزمة الكاملة لمحلل البيانات (chaos_full_analyst_dossier_v2.zip).')
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Archive className="h-3.5 w-3.5" />
              <span>حزمة محلل البيانات الكاملة (.zip)</span>
            </a>
            <a
              href="/api/export/bundle.zip"
              download="cdc-chaos-bundle.zip"
              target="_blank"
              rel="noopener noreferrer"
              onClick={() =>
                onNotify('بدأ تنزيل حزمة المستودع الكاملة (cdc-chaos-bundle.zip).')
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Archive className="h-3.5 w-3.5" />
              <span>تنزيل المستودع فقط (.zip)</span>
            </a>
            {!githubStatus?.connected ? (
              <button
                type="button"
                disabled={connectingGithub}
                onClick={() => void handleConnectGithub()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-900 bg-white px-3.5 py-2 text-xs font-semibold text-blue-900 hover:bg-blue-50 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>{connectingGithub ? 'بانتظار التأكيد...' : 'ربط حساب GitHub'}</span>
              </button>
            ) : (
              githubSessionId && (
                <button
                  type="button"
                  onClick={() => void handleDisconnectGithub()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>فصل الحساب</span>
                </button>
              )
            )}
            <button
              type="button"
              disabled={syncingGithub || !githubStatus?.connected}
              onClick={() => void handleSyncToGithub()}
              title={
                !githubStatus?.connected
                  ? 'اربط حساب GitHub أولاً لتفعيل الرفع المباشر'
                  : 'رفع مباشر إلى الفرع main في uniqueteamyemen/CDC-CHAOS-Gemini'
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <UploadCloud className="h-3.5 w-3.5" />
              <span>
                {syncingGithub ? 'جارٍ الرفع...' : 'رفع مباشر إلى GitHub'}
              </span>
            </button>
          </div>
        </div>

        {deviceChallenge && (
          <div className="mt-4 flex flex-col gap-3 rounded-lg border border-blue-200 bg-blue-50/60 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-slate-900">
                أكمل التفويض على GitHub بإدخال الرمز التالي في صفحة التحقق الرسمية:
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <code
                  dir="ltr"
                  className="rounded-md border border-blue-200 bg-white px-3 py-1.5 font-mono text-base font-bold tracking-widest text-blue-950"
                >
                  {deviceChallenge.userCode}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(deviceChallenge.userCode).then(() => {
                      setCopiedPath('device-code');
                      onNotify('تم نسخ رمز التحقق إلى الحافظة.');
                      setTimeout(() => setCopiedPath(null), 1800);
                    });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedPath === 'device-code' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-700" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>نسخ الرمز</span>
                </button>
                <span className="text-xs text-slate-600">
                  بانتظار موافقتك على GitHub...
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href={deviceChallenge.verificationUri}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>فتح صفحة تأكيد GitHub</span>
              </a>
              <button
                type="button"
                onClick={() => {
                  setDeviceChallenge(null);
                  setConnectingGithub(false);
                }}
                className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>إلغاء</span>
              </button>
            </div>
          </div>
        )}

        {lastCommitUrl && (
          <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900">
            تم تثبيت الالتزام على GitHub بنجاح:{' '}
            <a
              href={lastCommitUrl}
              target="_blank"
              rel="noreferrer"
              dir="ltr"
              className="font-mono font-semibold underline"
            >
              {lastCommitUrl}
            </a>
          </div>
        )}

        {/* One-line local push instruction */}
        <div className="mt-4 flex flex-col gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <span className="block text-[11px] font-medium text-slate-500">
              أمر الرفع السريع من مجلد المستودع على جهازك بعد فك الضغط:
            </span>
            <code
              dir="ltr"
              className="mt-1 block truncate font-mono text-xs text-slate-800"
            >
              {gitPushCommand}
            </code>
          </div>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(gitPushCommand).then(() => {
                setCopiedPath('git-cmd');
                onNotify('تم نسخ أمر الرفع إلى الحافظة.');
                setTimeout(() => setCopiedPath(null), 1800);
              });
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copiedPath === 'git-cmd' ? (
              <Check className="h-3.5 w-3.5 text-emerald-700" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span>نسخ الأمر</span>
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
          {exportFiles.map((file) => {
            const isSelected = activeFile?.path === file.path;
            return (
              <button
                key={file.path}
                type="button"
                dir="ltr"
                onClick={() => setSelectedFilePath(file.path)}
                className={`rounded-md px-3 py-1.5 font-mono text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  isSelected
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {file.path}
              </button>
            );
          })}
        </div>

        {activeFile && (
          <div className="mt-4">
            <div className="mb-2 flex items-center justify-between text-xs text-slate-500">
              <span>{activeFile.titleAr}</span>
              <span dir="ltr" className="font-mono tabular-nums">
                {activeFile.content.split('\n').length} lines
              </span>
            </div>
            <pre
              dir="ltr"
              className="max-h-[460px] overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-5 font-mono text-xs leading-relaxed text-slate-100"
            >
              <code>{activeFile.content}</code>
            </pre>
          </div>
        )}
      </section>
    </div>
  );
}
