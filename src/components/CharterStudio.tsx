import {Edit3, Lock, Plus, Trash2} from 'lucide-react';
import {useMemo, useState} from 'react';
import type {
  CharterCategory,
  CharterRatification,
  CharterSection,
  EpistemicStatus,
  WorkspaceState,
} from '../types/workspace';

interface CharterStudioProps {
  workspace: WorkspaceState;
  onUpdateWorkspace: (next: WorkspaceState) => void;
  onNotify: (msg: string) => void;
}

const CATEGORY_LABELS: Record<CharterCategory, string> = {
  idea: 'الفكرة المتكاملة (المرحلة 1)',
  integrity: 'ميثاق النزاهة',
  philosophy: 'الفلسفة والتركيب',
  determinism: 'الحتمية البنيوية',
  archive: 'أرشيف مرجعي مغلق',
};

const RATIFICATION_LABELS: Record<CharterRatification, {label: string; cls: string}> = {
  ratified: {label: 'معتمد وملزم', cls: 'text-emerald-800'},
  draft: {label: 'مسودة قيد المراجعة', cls: 'text-amber-800'},
  archived_readonly: {label: 'أرشيف تاريخي للقراءة فقط', cls: 'text-slate-600'},
};

const EPISTEMIC_LABELS: Record<EpistemicStatus, string> = {
  verified: 'موثّق [Verified]',
  hypothesis: 'فرضية [Hypothesis]',
  deferred: 'مؤجّل [Deferred]',
  rejected: 'مرفوض [Rejected]',
};

export function CharterStudio({
  workspace,
  onUpdateWorkspace,
  onNotify,
}: CharterStudioProps) {
  const [selectedId, setSelectedId] = useState<string>(
    workspace.charterSections[0]?.id ?? '',
  );
  const [editing, setEditing] = useState(false);
  const [creating, setCreating] = useState(false);

  // Edit buffers
  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] = useState<CharterCategory>('philosophy');
  const [editRatification, setEditRatification] = useState<CharterRatification>('draft');
  const [editEpistemic, setEditEpistemic] = useState<EpistemicStatus>('hypothesis');
  const [editBody, setEditBody] = useState('');

  // Create buffers
  const [newCode, setNewCode] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<CharterCategory>('philosophy');
  const [newEpistemic, setNewEpistemic] = useState<EpistemicStatus>('hypothesis');
  const [newBody, setNewBody] = useState('');

  const activeSection = useMemo(
    () =>
      workspace.charterSections.find((s) => s.id === selectedId) ??
      workspace.charterSections[0],
    [workspace.charterSections, selectedId],
  );

  const startEditing = (sec: CharterSection) => {
    if (sec.readonly) return;
    setEditTitle(sec.titleAr);
    setEditCategory(sec.category);
    setEditRatification(sec.ratification);
    setEditEpistemic(sec.epistemicStatus);
    setEditBody(sec.bodyAr);
    setEditing(true);
    setCreating(false);
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSection || activeSection.readonly) return;
    if (!editTitle.trim() || !editBody.trim()) return;

    const updated = workspace.charterSections.map((sec) =>
      sec.id === activeSection.id
        ? {
            ...sec,
            titleAr: editTitle.trim(),
            category: editCategory,
            ratification: editRatification,
            epistemicStatus: editEpistemic,
            bodyAr: editBody.trim(),
            updatedAt: new Date().toISOString(),
          }
        : sec,
    );
    onUpdateWorkspace({...workspace, charterSections: updated});
    setEditing(false);
    onNotify(`تم تحديث البند ${activeSection.code}.`);
  };

  const handleCreateSection = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCode.trim() || !newTitle.trim() || !newBody.trim()) return;

    const item: CharterSection = {
      id: `ch-${Date.now()}`,
      code: newCode.trim().toUpperCase(),
      titleAr: newTitle.trim(),
      category: newCategory,
      ratification: 'draft',
      epistemicStatus: newEpistemic,
      bodyAr: newBody.trim(),
      updatedAt: new Date().toISOString(),
    };
    onUpdateWorkspace({
      ...workspace,
      charterSections: [...workspace.charterSections, item],
    });
    setSelectedId(item.id);
    setNewCode('');
    setNewTitle('');
    setNewBody('');
    setCreating(false);
    onNotify(`تمت إضافة البند ${item.code} إلى الأدبيات التأسيسية.`);
  };

  const handleDeleteSection = (sec: CharterSection) => {
    if (sec.readonly) return;
    const remaining = workspace.charterSections.filter((s) => s.id !== sec.id);
    onUpdateWorkspace({...workspace, charterSections: remaining});
    setSelectedId(remaining[0]?.id ?? '');
    setEditing(false);
    onNotify(`تم حذف البند ${sec.code}.`);
  };

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
      {/* Margin Index Rail (4 cols) */}
      <aside className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">فهرس الأدبيات والميثاق</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              المرجع النصي الملزم لمستودع CDC-CHAOS
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setCreating(true);
              setEditing(false);
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>بند جديد</span>
          </button>
        </div>

        <div className="mt-3 divide-y divide-slate-100">
          {workspace.charterSections.map((sec) => {
            const isSelected = activeSection?.id === sec.id && !creating;
            const rat = RATIFICATION_LABELS[sec.ratification];
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => {
                  setSelectedId(sec.id);
                  setEditing(false);
                  setCreating(false);
                }}
                className={`block w-full py-3.5 text-right transition-colors cursor-pointer ${
                  isSelected ? 'bg-slate-50 px-3 -mx-3 rounded-lg' : 'hover:bg-slate-50/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                  <span dir="ltr" className="font-mono font-semibold text-slate-700">
                    {sec.code}
                  </span>
                  <span className={rat.cls}>{rat.label}</span>
                </div>
                <p
                  className={`mt-1 text-sm font-semibold ${
                    isSelected ? 'text-blue-900' : 'text-slate-900'
                  }`}
                >
                  {sec.titleAr}
                </p>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Editorial Reading & Editing Canvas (8 cols) */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-8 lg:p-8">
        {creating ? (
          <form onSubmit={handleCreateSection} className="space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <h3 className="text-lg font-bold text-slate-900">صياغة بند أدبي جديد</h3>
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                إلغاء
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">الرمز المرجعي</label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value)}
                  placeholder="ART-05"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">التصنيف</label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as CharterCategory)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                >
                  <option value="idea">الفكرة المتكاملة (المرحلة 1)</option>
                  <option value="integrity">ميثاق النزاهة</option>
                  <option value="philosophy">الفلسفة والتركيب</option>
                  <option value="determinism">الحتمية البنيوية</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">الحالة المعرفية</label>
                <select
                  value={newEpistemic}
                  onChange={(e) => setNewEpistemic(e.target.value as EpistemicStatus)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                >
                  <option value="verified">موثّق [Verified]</option>
                  <option value="hypothesis">فرضية [Hypothesis]</option>
                  <option value="deferred">مؤجّل [Deferred]</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">عنوان البند</label>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="مثال: قاعدة محاذاة الترددات الزمنية بين المحركات"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-900 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">النص التأسيسي</label>
              <textarea
                rows={7}
                required
                value={newBody}
                onChange={(e) => setNewBody(e.target.value)}
                placeholder="اكتب الصياغة المنهجية الصارمة غير القابلة للتأويل..."
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm leading-relaxed text-slate-900 focus:border-blue-900 focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="rounded-lg bg-blue-900 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
              >
                حفظ البند في الميثاق
              </button>
            </div>
          </form>
        ) : activeSection ? (
          editing ? (
            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200 pb-4">
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span dir="ltr" className="font-mono font-bold text-slate-900">
                    {activeSection.code}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>تحرير البند التأسيسي</span>
                </div>
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  إلغاء
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">التصنيف</label>
                  <select
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value as CharterCategory)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                  >
                    <option value="idea">الفكرة المتكاملة (المرحلة 1)</option>
                    <option value="integrity">ميثاق النزاهة</option>
                    <option value="philosophy">الفلسفة والتركيب</option>
                    <option value="determinism">الحتمية البنيوية</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">حالة الاعتماد</label>
                  <select
                    value={editRatification}
                    onChange={(e) =>
                      setEditRatification(e.target.value as CharterRatification)
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                  >
                    <option value="draft">مسودة قيد المراجعة</option>
                    <option value="ratified">معتمد وملزم</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">التصنيف المعرفي</label>
                  <select
                    value={editEpistemic}
                    onChange={(e) => setEditEpistemic(e.target.value as EpistemicStatus)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-900 focus:outline-none"
                  >
                    <option value="verified">موثّق [Verified]</option>
                    <option value="hypothesis">فرضية [Hypothesis]</option>
                    <option value="deferred">مؤجّل [Deferred]</option>
                    <option value="rejected">مرفوض [Rejected]</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">عنوان البند</label>
                <input
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-900 focus:border-blue-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">النص</label>
                <textarea
                  rows={8}
                  required
                  value={editBody}
                  onChange={(e) => setEditBody(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm leading-relaxed text-slate-900 focus:border-blue-900 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-blue-900 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
                >
                  حفظ التعديلات
                </button>
              </div>
            </form>
          ) : (
            <article className="max-w-prose">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span dir="ltr" className="font-mono font-semibold text-slate-900">
                    {activeSection.code}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{CATEGORY_LABELS[activeSection.category]}</span>
                  <span aria-hidden="true">·</span>
                  <span className={RATIFICATION_LABELS[activeSection.ratification].cls}>
                    {RATIFICATION_LABELS[activeSection.ratification].label}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{EPISTEMIC_LABELS[activeSection.epistemicStatus]}</span>
                </div>

                {activeSection.readonly ? (
                  <div className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                    <Lock className="h-3.5 w-3.5" />
                    <span>سجل أرشيفي مقفول</span>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => startEditing(activeSection)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>تحرير</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSection(activeSection)}
                      aria-label="حذف البند"
                      className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>

              <h3 className="mt-6 text-2xl font-bold leading-snug text-slate-900 [text-wrap:balance]">
                {activeSection.titleAr}
              </h3>

              <div className="mt-5 whitespace-pre-line text-base leading-loose text-slate-800">
                {activeSection.bodyAr}
              </div>

              <div className="mt-8 border-t border-slate-100 pt-4 text-xs text-slate-500 tabular-nums">
                آخر تحديث مسجل: {new Date(activeSection.updatedAt).toLocaleString('en-GB')}
              </div>
            </article>
          )
        ) : null}
      </section>
    </div>
  );
}
