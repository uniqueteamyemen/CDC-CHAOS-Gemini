import type {ActiveTab} from '../types/workspace';

interface TopBarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  onExportAction: () => void;
  alertLevel?: 'CRITICAL' | 'WARNING' | 'OK' | null;
  alertCount?: number;
  onOpenAlerts?: () => void;
}

const NAV_ITEMS: Array<{id: ActiveTab; label: string}> = [
  {id: 'forecasts', label: 'نتائج التنبؤ والتحقق'},
  {id: 'observatory', label: 'الشاشة الموحدة'},
  {id: 'council', label: 'المجلس'},
  {id: 'design', label: 'التصميم الشامل'},
  {id: 'activities', label: 'الأنشطة والبوابات'},
  {id: 'engines', label: 'المحركات والتصدير'},
];

export function TopBar({
  activeTab,
  onSelectTab,
  onExportAction,
  alertLevel,
  alertCount = 0,
  onOpenAlerts,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1360px] items-center justify-between gap-4 px-6 py-4">
        {/* Zone 1: Single-element brand wordmark */}
        <button
          type="button"
          onClick={() => onSelectTab('forecasts')}
          dir="ltr"
          className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-900 cursor-pointer"
        >
          CDC-CHAOS
        </button>

        {/* Zone 2: Concise single-line navigation links */}
        <nav
          aria-label="التنقل الرئيسي"
          className="hidden md:flex items-center gap-5 lg:gap-6 text-sm font-medium"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative py-1 whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-900 ${
                  isActive
                    ? 'text-blue-900 font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-[17px] h-0.5 bg-blue-900"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Blinking drift/proposal alert beacon + primary ZIP download CTA */}
        <div className="flex items-center gap-2.5 shrink-0">
          {onOpenAlerts && (
            <button
              type="button"
              onClick={onOpenAlerts}
              aria-label={
                alertLevel === 'CRITICAL'
                  ? `تنبيه حرج: ${alertCount} مشكلات وتقارير حلول مقترحة`
                  : alertLevel === 'WARNING'
                    ? `ملاحظات مراقبة: ${alertCount}`
                    : 'تقرير صحة النظام والتجارب الصامتة'
              }
              className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                alertLevel === 'CRITICAL'
                  ? 'border-red-500 bg-red-50 text-red-800 hover:bg-red-100'
                  : alertLevel === 'WARNING'
                    ? 'border-amber-400 bg-amber-50 text-amber-800 hover:bg-amber-100'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
                {alertLevel === 'CRITICAL' && (
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-90" />
                )}
                <span
                  className={`relative inline-flex h-2.5 w-2.5 rounded-full ${
                    alertLevel === 'CRITICAL'
                      ? 'bg-red-600 animate-pulse'
                      : alertLevel === 'WARNING'
                        ? 'bg-amber-500'
                        : 'bg-emerald-500'
                  }`}
                />
              </span>
              <span>
                {alertLevel === 'CRITICAL'
                  ? `تنبيه (${alertCount})`
                  : alertLevel === 'WARNING'
                    ? `مراقبة (${alertCount})`
                    : 'مستقر'}
              </span>
            </button>
          )}
          <a
            href="/api/export/analyst-dossier.zip"
            download="chaos_full_analyst_dossier_v2.zip"
            target="_blank"
            rel="noopener noreferrer"
            onClick={onExportAction}
            className="rounded-lg bg-blue-900 px-4 py-2 text-xs font-semibold text-white transition-colors duration-150 hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-900"
          >
            تنزيل الحزمة الكاملة (.zip)
          </a>
        </div>
      </div>

      {/* Compact mobile nav bar */}
      <nav
        aria-label="التنقل على الجوال"
        className="flex md:hidden items-center gap-4 overflow-x-auto border-t border-slate-100 px-6 py-2.5 text-xs font-medium"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`whitespace-nowrap shrink-0 py-1 cursor-pointer ${
                isActive ? 'text-blue-900 font-semibold' : 'text-slate-600'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
