import type {ActiveTab} from '../types/workspace';

interface TopBarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  onExportAction: () => void;
}

const NAV_ITEMS: Array<{id: ActiveTab; label: string}> = [
  {id: 'forecasts', label: 'نتائج التنبؤ والتحقق'},
  {id: 'observatory', label: 'الشاشة الموحدة'},
  {id: 'council', label: 'المجلس'},
  {id: 'design', label: 'التصميم الشامل'},
  {id: 'activities', label: 'الأنشطة والبوابات'},
  {id: 'engines', label: 'المحركات والتصدير'},
];

export function TopBar({activeTab, onSelectTab, onExportAction}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1360px] items-center justify-between gap-6 px-6 py-4">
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

        {/* Zone 3: Single primary direct ZIP download CTA */}
        <div className="flex items-center shrink-0">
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
