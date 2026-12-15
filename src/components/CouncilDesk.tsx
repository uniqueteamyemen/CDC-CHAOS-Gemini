import {Check, Copy, Plus, Search, Trash2} from 'lucide-react';
import {useMemo, useState} from 'react';
import type {
  AdvisorSeatId,
  CouncilEntry,
  CouncilQuestionPacket,
  EpistemicStatus,
  QuestionStatus,
  WorkspaceState,
} from '../types/workspace';

interface CouncilDeskProps {
  workspace: WorkspaceState;
  onUpdateWorkspace: (next: WorkspaceState) => void;
  onNotify: (msg: string) => void;
}

const EPISTEMIC_LABELS: Record<EpistemicStatus, {label: string; colorClass: string}> = {
  verified: {label: 'موثّق [Verified]', colorClass: 'text-emerald-800'},
  hypothesis: {label: 'فرضية [Hypothesis]', colorClass: 'text-amber-800'},
  deferred: {label: 'مؤجّل [Deferred]', colorClass: 'text-slate-700'},
  rejected: {label: 'مرفوض [Rejected]', colorClass: 'text-red-700'},
};

const QUESTION_STATUS_LABELS: Record<QuestionStatus, string> = {
  ready: 'جاهز للطرح',
  asked: 'تم الطرح على المجلس',
  answered: 'تم توثيق الرد',
};

export function CouncilDesk({
  workspace,
  onUpdateWorkspace,
  onNotify,
}: CouncilDeskProps) {
  const [selectedSeat, setSelectedSeat] = useState<AdvisorSeatId | 'all'>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Add question state
  const [showQuestionForm, setShowQuestionForm] = useState(false);
  const [newQSeat, setNewQSeat] = useState<AdvisorSeatId>('philosophy');
  const [newQText, setNewQText] = useState('');
  const [newQPurpose, setNewQPurpose] = useState('');

  // Council entry form state
  const [showEntryForm, setShowEntryForm] = useState(false);
  const [entrySearch, setEntrySearch] = useState('');
  const [entryEpistemicFilter, setEntryEpistemicFilter] = useState<EpistemicStatus | 'all'>('all');

  const [formSeat, setFormSeat] = useState<AdvisorSeatId>('philosophy');
  const [formGuestRole, setFormGuestRole] = useState('');
  const [formDate, setFormDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [formPrompt, setFormPrompt] = useState('');
  const [formResponse, setFormResponse] = useState('');
  const [formCritique, setFormCritique] = useState('');
  const [formEpistemic, setFormEpistemic] = useState<EpistemicStatus>('hypothesis');
  const [formDecision, setFormDecision] = useState('');
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);

  const seatMap = useMemo(
    () => new Map(workspace.seats.map((s) => [s.id, s])),
    [workspace.seats],
  );

  const filteredQuestions = useMemo(() => {
    if (selectedSeat === 'all') return workspace.questions;
    return workspace.questions.filter((q) => q.seatId === selectedSeat);
  }, [workspace.questions, selectedSeat]);

  const filteredEntries = useMemo(() => {
    return workspace.councilEntries.filter((entry) => {
      if (selectedSeat !== 'all' && entry.seatId !== selectedSeat) return false;
      if (entryEpistemicFilter !== 'all' && entry.epistemicStatus !== entryEpistemicFilter) {
        return false;
      }
      if (entrySearch.trim()) {
        const needle = entrySearch.trim().toLowerCase();
        const hay = `${entry.promptAsked} ${entry.verbatimResponse} ${entry.engineeringCritique} ${entry.decisionSummary}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [workspace.councilEntries, selectedSeat, entryEpistemicFilter, entrySearch]);

  const copyText = async (text: string, id: string, message: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      onNotify(message);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      onNotify('تعذّر النسخ التلقائي إلى الحافظة.');
    }
  };

  const handleCopyFullPacket = () => {
    const packet = filteredQuestions
      .map((q, idx) => {
        const seat = seatMap.get(q.seatId);
        return `${idx + 1}. [${seat?.titleEn ?? q.seatId} — ${seat?.titleAr ?? ''}]\nالسؤال: ${q.questionAr}\nالغرض الهندسي: ${q.purposeAr}`;
      })
      .join('\n\n');

    const fullPrompt = `نحن الآن في المرحلة التأسيسية لمشروع CDC-CHAOS (الالتزام الصارم بعدم الاختلاق وتتبع As-Of).\nالمطلوب من كل مقعد الإجابة بتركيز وتجرد تام دون مجاملة أو استعجال لاختيار المحركات:\n\n${packet}`;
    void copyText(fullPrompt, 'full-packet', 'تم نسخ حزمة أسئلة المجلس كاملةً.');
  };

  const handleToggleQuestionStatus = (id: string, status: QuestionStatus) => {
    const nextQuestions = workspace.questions.map((q) =>
      q.id === id ? {...q, status} : q,
    );
    onUpdateWorkspace({...workspace, questions: nextQuestions});
  };

  const handleAddQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newQText.trim() || !newQPurpose.trim()) return;
    const item: CouncilQuestionPacket = {
      id: `q-${Date.now()}`,
      seatId: newQSeat,
      questionAr: newQText.trim(),
      purposeAr: newQPurpose.trim(),
      status: 'ready',
      createdAt: new Date().toISOString(),
    };
    onUpdateWorkspace({
      ...workspace,
      questions: [item, ...workspace.questions],
    });
    setNewQText('');
    setNewQPurpose('');
    setShowQuestionForm(false);
    onNotify('تمت إضافة سؤال جديد إلى حزمة المجلس.');
  };

  const resetEntryForm = () => {
    setFormSeat('philosophy');
    setFormGuestRole('');
    setFormDate(new Date().toISOString().slice(0, 10));
    setFormPrompt('');
    setFormResponse('');
    setFormCritique('');
    setFormEpistemic('hypothesis');
    setFormDecision('');
    setEditingEntryId(null);
    setShowEntryForm(false);
  };

  const handleEditEntry = (entry: CouncilEntry) => {
    setEditingEntryId(entry.id);
    setFormSeat(entry.seatId);
    setFormGuestRole(entry.guestRoleLabel ?? '');
    setFormDate(entry.sessionDate);
    setFormPrompt(entry.promptAsked);
    setFormResponse(entry.verbatimResponse);
    setFormCritique(entry.engineeringCritique);
    setFormEpistemic(entry.epistemicStatus);
    setFormDecision(entry.decisionSummary);
    setShowEntryForm(true);
  };

  const handleSaveEntry = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formResponse.trim() || !formCritique.trim()) return;

    if (editingEntryId) {
      const updated = workspace.councilEntries.map((item) =>
        item.id === editingEntryId
          ? {
              ...item,
              seatId: formSeat,
              guestRoleLabel: formSeat === 'guest' ? formGuestRole.trim() : undefined,
              sessionDate: formDate,
              promptAsked: formPrompt.trim() || 'مداخلة مباشرة من جلسة المجلس',
              verbatimResponse: formResponse.trim(),
              engineeringCritique: formCritique.trim(),
              epistemicStatus: formEpistemic,
              decisionSummary: formDecision.trim() || 'قيد المراجعة التأسيسية',
            }
          : item,
      );
      onUpdateWorkspace({...workspace, councilEntries: updated});
      onNotify('تم تحديث مداخلة المجلس ونقدها الهندسي.');
    } else {
      const newItem: CouncilEntry = {
        id: `ce-${Date.now()}`,
        seatId: formSeat,
        guestRoleLabel: formSeat === 'guest' ? formGuestRole.trim() : undefined,
        sessionDate: formDate,
        promptAsked: formPrompt.trim() || 'مداخلة مباشرة من جلسة المجلس',
        verbatimResponse: formResponse.trim(),
        engineeringCritique: formCritique.trim(),
        epistemicStatus: formEpistemic,
        decisionSummary: formDecision.trim() || 'قيد المراجعة التأسيسية',
        createdAt: new Date().toISOString(),
      };
      onUpdateWorkspace({
        ...workspace,
        councilEntries: [newItem, ...workspace.councilEntries],
      });
      onNotify('تم توثيق مداخلة المجلس بنجاح.');
    }
    resetEntryForm();
  };

  const handleDeleteEntry = (id: string) => {
    onUpdateWorkspace({
      ...workspace,
      councilEntries: workspace.councilEntries.filter((e) => e.id !== id),
    });
    onNotify('تم حذف المداخلة من السجل.');
  };

  return (
    <div className="space-y-8">
      {/* Seat Filter Bar */}
      <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            مقاعد المجلس الأربعة والمقعد الزائر
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            نسمع منهم أولاً: صِغ الأسئلة، انسخها إلى جلسة المجلس، ثم سجّل النصوص الحرفية ونقدنا الهندسي الصارم لها.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setSelectedSeat('all')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              selectedSeat === 'all'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            جميع المقاعد
          </button>
          {workspace.seats.map((seat) => (
            <button
              key={seat.id}
              type="button"
              onClick={() => setSelectedSeat(seat.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                selectedSeat === seat.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {seat.titleAr}
            </button>
          ))}
        </div>
      </div>

      {/* Seat Mandate Strip */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-5">
        {workspace.seats.map((seat) => {
          const count = workspace.councilEntries.filter((e) => e.seatId === seat.id).length;
          const isFocused = selectedSeat === seat.id;
          return (
            <div
              key={seat.id}
              className={`rounded-xl border p-4 transition-colors ${
                isFocused
                  ? 'border-blue-900 bg-white'
                  : 'border-slate-200 bg-white'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                <span dir="ltr" className="font-mono">
                  {seat.titleEn}
                </span>
                <span className="tabular-nums">{count} مداخلات</span>
              </div>
              <h3 className="mt-1.5 text-sm font-bold text-slate-900">{seat.titleAr}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                {seat.mandateAr}
              </p>
            </div>
          );
        })}
      </div>

      {/* Two-column workspace: Questions vs Verbatim Council Ledger */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Left Column: Question Packets (5 cols) */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">حزمة أسئلة الاستماع</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                أسئلة مفتوحة تُطرح قبل اختيار أي جسر أو محرك
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyFullPacket}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedId === 'full-packet' ? (
                  <Check className="h-3.5 w-3.5 text-emerald-700" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>نسخ الحزمة</span>
              </button>
              <button
                type="button"
                onClick={() => setShowQuestionForm((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>سؤال جديد</span>
              </button>
            </div>
          </div>

          {showQuestionForm && (
            <form
              onSubmit={handleAddQuestion}
              className="mt-4 space-y-3 border-b border-slate-200 pb-5"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700">المقعد المستهدف</label>
                <select
                  value={newQSeat}
                  onChange={(e) => setNewQSeat(e.target.value as AdvisorSeatId)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                >
                  {workspace.seats.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.titleAr} ({s.titleEn})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">نص السؤال</label>
                <textarea
                  rows={3}
                  required
                  value={newQText}
                  onChange={(e) => setNewQText(e.target.value)}
                  placeholder="اكتب سؤالاً تأسيسياً غير إيحائي..."
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs leading-relaxed text-slate-900 focus:border-blue-900 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">الغرض الهندسي من السؤال</label>
                <input
                  type="text"
                  required
                  value={newQPurpose}
                  onChange={(e) => setNewQPurpose(e.target.value)}
                  placeholder="ما القرار أو الشرط الذي سيكشفه هذا السؤال؟"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowQuestionForm(false)}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-blue-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
                >
                  حفظ السؤال
                </button>
              </div>
            </form>
          )}

          <div className="divide-y divide-slate-100">
            {filteredQuestions.map((q) => {
              const seat = seatMap.get(q.seatId);
              return (
                <article key={q.id} className="py-4 first:pt-4 last:pb-0">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-700">{seat?.titleAr}</span>
                      <span aria-hidden="true">·</span>
                      <span>{QUESTION_STATUS_LABELS[q.status]}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void copyText(
                          `[${seat?.titleEn}]\n${q.questionAr}`,
                          q.id,
                          'تم نسخ السؤال.',
                        )
                      }
                      className="inline-flex items-center gap-1 text-slate-500 hover:text-blue-900 cursor-pointer"
                    >
                      {copiedId === q.id ? (
                        <Check className="h-3.5 w-3.5 text-emerald-700" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>نسخ</span>
                    </button>
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-slate-900">{q.questionAr}</p>
                  <p className="mt-1.5 text-xs text-slate-500">الغرض: {q.purposeAr}</p>
                  <div className="mt-3 flex items-center gap-2">
                    <select
                      aria-label="تغيير حالة السؤال"
                      value={q.status}
                      onChange={(e) =>
                        handleToggleQuestionStatus(q.id, e.target.value as QuestionStatus)
                      }
                      className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-700 focus:border-blue-900 focus:outline-none"
                    >
                      <option value="ready">جاهز للطرح</option>
                      <option value="asked">تم الطرح على المجلس</option>
                      <option value="answered">تم توثيق الرد</option>
                    </select>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* Right Column: Council Verbatim Transcripts & Engineering Critique (7 cols) */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                سجل مداخلات المجلس والنقد الهندسي
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                يُحفظ هنا النص الحرفي لرد المستشار منفصلاً عن نقدنا الهندسي وتصنيفه المعرفي
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                resetEntryForm();
                setShowEntryForm(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>تسجيل مداخلة مجلس</span>
            </button>
          </div>

          {/* Search & Epistemic Filter */}
          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute right-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="search"
                value={entrySearch}
                onChange={(e) => setEntrySearch(e.target.value)}
                placeholder="بحث في النصوص أو النقد الهندسي..."
                className="w-full rounded-lg border border-slate-200 py-2 pr-9 pl-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-900 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(
                [
                  ['all', 'الكل'],
                  ['verified', 'موثّق'],
                  ['hypothesis', 'فرضية'],
                  ['deferred', 'مؤجّل'],
                  ['rejected', 'مرفوض'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setEntryEpistemicFilter(key)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                    entryEpistemicFilter === key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Add / Edit Entry Form */}
          {showEntryForm && (
            <form
              onSubmit={handleSaveEntry}
              className="mt-5 space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-5"
            >
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <h4 className="text-sm font-bold text-slate-900">
                  {editingEntryId ? 'تعديل مداخلة مسجلة' : 'توثيق مداخلة جديدة من المجلس'}
                </h4>
                <button
                  type="button"
                  onClick={resetEntryForm}
                  className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  إغلاق
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">المقعد</label>
                  <select
                    value={formSeat}
                    onChange={(e) => setFormSeat(e.target.value as AdvisorSeatId)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                  >
                    {workspace.seats.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.titleAr}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700">تاريخ الجلسة</label>
                  <input
                    type="date"
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    dir="ltr"
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700">التصنيف المعرفي</label>
                  <select
                    value={formEpistemic}
                    onChange={(e) => setFormEpistemic(e.target.value as EpistemicStatus)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                  >
                    <option value="verified">موثّق [Verified]</option>
                    <option value="hypothesis">فرضية [Hypothesis]</option>
                    <option value="deferred">مؤجّل [Deferred]</option>
                    <option value="rejected">مرفوض [Rejected]</option>
                  </select>
                </div>
              </div>

              {formSeat === 'guest' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700">تخصص المقعد الزائر</label>
                  <input
                    type="text"
                    value={formGuestRole}
                    onChange={(e) => setFormGuestRole(e.target.value)}
                    placeholder="مثال: خبير بيانات مناخية / اقتصاد قياسي"
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700">السؤال المطروح</label>
                <input
                  type="text"
                  value={formPrompt}
                  onChange={(e) => setFormPrompt(e.target.value)}
                  placeholder="نص السؤال أو المحور الذي رد عليه المستشار"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">
                  النص الحرفي لرد المستشار (بدون تلخيص أو تحريف)
                </label>
                <textarea
                  rows={4}
                  required
                  value={formResponse}
                  onChange={(e) => setFormResponse(e.target.value)}
                  placeholder="ألصق هنا مخرجات المستشار من جلسة ChatGPT كما وردت..."
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs leading-relaxed text-slate-900 focus:border-blue-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">
                  النقد الهندسي والمعماري الصارم (الفجوات الزمنية، الافتراضات غير المثبتة، التناقضات)
                </label>
                <textarea
                  rows={3}
                  required
                  value={formCritique}
                  onChange={(e) => setFormCritique(e.target.value)}
                  placeholder="سجل مراجعتنا النقدية: أين تصح الفكرة؟ وأين تحتاج إلى شرط حسم أو رفض؟"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs leading-relaxed text-slate-900 focus:border-blue-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">القرار المترتب</label>
                <input
                  type="text"
                  value={formDecision}
                  onChange={(e) => setFormDecision(e.target.value)}
                  placeholder="مثال: يُرحّل كبند في الميثاق / يُطلب إيضاح إضافي من مقعد النظم"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={resetEntryForm}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-blue-900 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
                >
                  {editingEntryId ? 'حفظ التعديلات' : 'تثبيت في السجل'}
                </button>
              </div>
            </form>
          )}

          {/* Entries List or Honest Empty State */}
          {workspace.councilEntries.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-slate-300 bg-slate-50/50 px-6 py-12 text-center">
              <h4 className="text-sm font-bold text-slate-900">
                لا توجد مداخلات مسجلة من المجلس حتى الآن
              </h4>
              <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-slate-600">
                وفق قاعدة النزاهة الصارمة، لا يُملأ هذا السجل بأي ردود افتراضية. انسخ حزمة الأسئلة من العمود
                المجاور، اطرحها على مجلس المستشارين الأربعة، ثم سجّل ردودهم الحرفية هنا لنبدأ النقد الهندسي.
              </p>
              <button
                type="button"
                onClick={() => {
                  resetEntryForm();
                  setShowEntryForm(true);
                }}
                className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-blue-900 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>تسجيل أول مداخلة مجلس</span>
              </button>
            </div>
          ) : filteredEntries.length === 0 ? (
            <div className="mt-6 py-10 text-center text-xs text-slate-500">
              لا توجد نتائج مطابقة لمعايير التصفية الحالية.
            </div>
          ) : (
            <div className="mt-4 divide-y divide-slate-200">
              {filteredEntries.map((entry) => {
                const seat = seatMap.get(entry.seatId);
                const epistemic = EPISTEMIC_LABELS[entry.epistemicStatus];
                return (
                  <article key={entry.id} className="py-5 first:pt-2 last:pb-0">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2 text-slate-500">
                        <span className="font-bold text-slate-900">
                          {seat?.titleAr}
                          {entry.guestRoleLabel ? ` (${entry.guestRoleLabel})` : ''}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span dir="ltr" className="font-mono tabular-nums">
                          {entry.sessionDate}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className={`font-semibold ${epistemic.colorClass}`}>
                          {epistemic.label}
                        </span>
                      </div>

                      <div className="flex items-center gap-3 text-xs">
                        <button
                          type="button"
                          onClick={() => handleEditEntry(entry)}
                          className="text-slate-600 hover:text-blue-900 cursor-pointer"
                        >
                          تعديل
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteEntry(entry.id)}
                          aria-label="حذف المداخلة"
                          className="text-slate-400 hover:text-red-700 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <p className="mt-2 text-xs font-medium text-slate-500">
                      السؤال: {entry.promptAsked}
                    </p>

                    <div className="mt-3 space-y-3 text-sm leading-relaxed">
                      <div>
                        <span className="block text-xs font-semibold text-slate-500">
                          النص الحرفي للمستشار
                        </span>
                        <p className="mt-1 whitespace-pre-line text-slate-800">
                          {entry.verbatimResponse}
                        </p>
                      </div>

                      <div className="border-t border-slate-100 pt-3">
                        <span className="block text-xs font-semibold text-slate-500">
                          النقد الهندسي الصارم
                        </span>
                        <p className="mt-1 whitespace-pre-line text-slate-900">
                          {entry.engineeringCritique}
                        </p>
                      </div>

                      <div className="border-t border-slate-100 pt-2 text-xs text-slate-700">
                        <span className="font-semibold text-slate-500">القرار المترتب: </span>
                        <span>{entry.decisionSummary}</span>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
