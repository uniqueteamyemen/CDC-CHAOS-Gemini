import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Database,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import {useMemo, useState} from 'react';

export interface PlatformRegistryEntry {
  status?: string;
  vintage_id?: string;
  raw_sha256?: string;
  published_at?: string;
  ingested_at?: string;
  last_error?: string | null;
}

export interface LivePlatformsPayload {
  updated_at?: string;
  overall_status?: string;
  platforms?: Record<string, PlatformRegistryEntry>;
}

export interface SourceManifestItem {
  symbol?: string;
  url?: string;
  kind?: string;
  status?: string;
  points?: number;
  bytes?: number;
  sha256?: string;
  last_error?: string;
}

export interface YahooBenchmarksManifest {
  fetched_at?: string;
  refreshed_live?: number;
  preserved_last_good?: number;
  failed_no_archive?: string[];
  series?: Record<string, SourceManifestItem>;
}

export interface ExternalSpecialistsManifest {
  fetched_at?: string;
  refreshed_live?: number;
  preserved_last_good?: number;
  failed_no_archive?: string[];
  files?: Record<string, SourceManifestItem>;
}

interface LiveDataHealthBarProps {
  livePlatforms?: LivePlatformsPayload | null;
  yahooManifest?: YahooBenchmarksManifest | null;
  specialistsManifest?: ExternalSpecialistsManifest | null;
  l5Matured?: number;
  l5Total?: number;
  l5NextDate?: string | null;
  d3Matured?: number;
  d3Total?: number;
  d3NextMonth?: string | null;
  autoPoll?: boolean;
  onToggleAutoPoll?: () => void;
  onPollNow?: () => void;
  polling?: boolean;
  lastPolledAt?: string | null;
}

type DetailKey = 'platforms' | 'yahoo' | 'specialists' | null;

const PLATFORM_LABELS: Record<string, string> = {
  fred: 'FRED',
  noaa_cpc: 'NOAA CPC',
  wb_pink_sheet: 'WB Pink Sheet',
  federal_register: 'Federal Register',
  gdelt: 'GDELT',
  nasa_power: 'NASA POWER',
};

function shortUtc(ts?: string | null): string {
  if (!ts) return '—';
  const match = ts.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
  return match ? `${match[1]} ${match[2]}Z` : ts;
}

export function LiveDataHealthBar({
  livePlatforms,
  yahooManifest,
  specialistsManifest,
  l5Matured = 0,
  l5Total = 0,
  l5NextDate,
  d3Matured = 0,
  d3Total = 0,
  d3NextMonth,
  autoPoll = true,
  onToggleAutoPoll,
  onPollNow,
  polling = false,
  lastPolledAt,
}: LiveDataHealthBarProps) {
  const [expanded, setExpanded] = useState<DetailKey>(null);

  const platformEntries = useMemo(() => {
    const map = livePlatforms?.platforms ?? {};
    return Object.entries(map);
  }, [livePlatforms]);

  const platformsOk = platformEntries.filter(([, p]) => p.status === 'LAST_GOOD').length;
  const platformsTotal = platformEntries.length;
  const platformsHealthy = platformsTotal > 0 && platformsOk === platformsTotal;

  const yahooItems = useMemo(() => Object.entries(yahooManifest?.series ?? {}), [yahooManifest]);
  const yahooTotal = yahooItems.length || ((yahooManifest?.refreshed_live ?? 0) + (yahooManifest?.preserved_last_good ?? 0) + (yahooManifest?.failed_no_archive?.length ?? 0));
  const yahooLive = yahooManifest?.refreshed_live ?? 0;
  const yahooPreserved = yahooManifest?.preserved_last_good ?? 0;
  const yahooFailed = yahooManifest?.failed_no_archive?.length ?? 0;

  const specItems = useMemo(() => Object.entries(specialistsManifest?.files ?? {}), [specialistsManifest]);
  const specTotal = specItems.length || ((specialistsManifest?.refreshed_live ?? 0) + (specialistsManifest?.preserved_last_good ?? 0) + (specialistsManifest?.failed_no_archive?.length ?? 0));
  const specLive = specialistsManifest?.refreshed_live ?? 0;
  const specPreserved = specialistsManifest?.preserved_last_good ?? 0;
  const specFailed = specialistsManifest?.failed_no_archive?.length ?? 0;

  const latestPlatformIngest = useMemo(() => {
    const times = platformEntries
      .map(([, p]) => p.ingested_at)
      .filter((x): x is string => Boolean(x))
      .sort();
    return times[times.length - 1] ?? null;
  }, [platformEntries]);

  const toggle = (key: Exclude<DetailKey, null>) => {
    setExpanded((prev) => (prev === key ? null : key));
  };

  return (
    <section
      aria-label="شريط صحة مصادر البيانات الحية والاستحقاق"
      className="rounded-xl border border-slate-200 bg-white overflow-hidden"
    >
      {/* Compact real-time status & polling header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-4 py-2 text-[11px]">
        <div className="flex items-center gap-2">
          <span
            className={`h-2 w-2 rounded-full ${
              yahooFailed > 0 || specFailed > 0 || !platformsHealthy
                ? 'bg-amber-500'
                : 'bg-emerald-500'
            }`}
            aria-hidden="true"
          />
          <span className="font-semibold text-slate-800">
            حالة المصادر الحية (Yahoo · FRED · Specialists)
          </span>
          {lastPolledAt && (
            <span dir="ltr" className="font-mono text-[10px] text-slate-500">
              آخر فحص: {shortUtc(lastPolledAt)}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          {onToggleAutoPoll && (
            <label className="inline-flex items-center gap-1.5 text-slate-600 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoPoll}
                onChange={onToggleAutoPoll}
                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-900 focus:ring-blue-900 cursor-pointer"
              />
              <span>تحديث تلقائي (60ث)</span>
            </label>
          )}
          {onPollNow && (
            <button
              type="button"
              disabled={polling}
              onClick={onPollNow}
              className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`h-3 w-3 ${polling ? 'animate-spin' : ''}`} />
              <span>{polling ? 'جارٍ الفحص...' : 'فحص الآن'}</span>
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 divide-y divide-slate-200 sm:grid-cols-2 sm:divide-y-0 sm:divide-x sm:divide-x-reverse lg:grid-cols-4">
        {/* Core 6 Platforms */}
        <button
          type="button"
          onClick={() => toggle('platforms')}
          aria-expanded={expanded === 'platforms'}
          className="flex items-start justify-between gap-3 px-4 py-3 text-right transition-colors hover:bg-slate-50/80 cursor-pointer"
        >
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
              <Database className="h-3.5 w-3.5 text-slate-400" />
              <span>المنصات الأساسية (FRED و5 أخرى)</span>
            </div>
            <div className="flex items-baseline gap-2">
              <span
                dir="ltr"
                className={`font-mono text-base font-bold tabular-nums ${
                  platformsHealthy ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {platformsOk}/{platformsTotal}
              </span>
              <span className="text-[11px] text-slate-600">
                {platformsHealthy ? 'LAST_GOOD' : 'تحقق من الحالة'}
              </span>
            </div>
            <div dir="ltr" className="truncate font-mono text-[10px] text-slate-400 text-right">
              {shortUtc(latestPlatformIngest)}
            </div>
          </div>
          <div className="mt-1 flex items-center gap-1 shrink-0">
            {platformsHealthy ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            ) : (
              <AlertTriangle className="h-4 w-4 text-amber-600" />
            )}
            {expanded === 'platforms' ? (
              <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
            )}
          </div>
        </button>

        {/* Yahoo 9 Benchmarks */}
        <button
          type="button"
          onClick={() => toggle('yahoo')}
          aria-expanded={expanded === 'yahoo'}
          className="flex items-start justify-between gap-3 px-4 py-3 text-right transition-colors hover:bg-slate-50/80 cursor-pointer"
        >
          <div className="min-w-0 space-y-0.5">
            <div className="text-[11px] font-medium text-slate-500">مؤشرات Yahoo الحية</div>
            <div className="flex items-baseline gap-2">
              <span
                dir="ltr"
                className={`font-mono text-base font-bold tabular-nums ${
                  yahooFailed > 0
                    ? 'text-rose-700'
                    : yahooLive === yahooTotal && yahooTotal > 0
                      ? 'text-emerald-700'
                      : 'text-amber-700'
                }`}
              >
                {yahooLive}/{yahooTotal}
              </span>
              <span className="text-[11px] text-slate-600">
                {yahooFailed > 0
                  ? `${yahooFailed} مفقود`
                  : yahooPreserved > 0
                    ? `${yahooPreserved} محفوظ صالح`
                    : 'محدّث حي'}
              </span>
            </div>
            <div dir="ltr" className="truncate font-mono text-[10px] text-slate-400 text-right">
              {shortUtc(yahooManifest?.fetched_at)}
            </div>
          </div>
          <div className="mt-1 flex items-center gap-1 shrink-0">
            {yahooFailed > 0 ? (
              <XCircle className="h-4 w-4 text-rose-600" />
            ) : yahooLive === yahooTotal && yahooTotal > 0 ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            ) : (
              <AlertTriangle className="h-4 w-4 text-amber-600" />
            )}
            {expanded === 'yahoo' ? (
              <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
            )}
          </div>
        </button>

        {/* External Specialists 8 Files */}
        <button
          type="button"
          onClick={() => toggle('specialists')}
          aria-expanded={expanded === 'specialists'}
          className="flex items-start justify-between gap-3 px-4 py-3 text-right transition-colors hover:bg-slate-50/80 cursor-pointer"
        >
          <div className="min-w-0 space-y-0.5">
            <div className="text-[11px] font-medium text-slate-500">المصادر المتخصصة المجانية</div>
            <div className="flex items-baseline gap-2">
              <span
                dir="ltr"
                className={`font-mono text-base font-bold tabular-nums ${
                  specFailed > 0
                    ? 'text-rose-700'
                    : specLive === specTotal && specTotal > 0
                      ? 'text-emerald-700'
                      : 'text-amber-700'
                }`}
              >
                {specLive}/{specTotal}
              </span>
              <span className="text-[11px] text-slate-600">
                {specFailed > 0
                  ? `${specFailed} مفقود`
                  : specPreserved > 0
                    ? `${specPreserved} من الأرشيف الصالح`
                    : 'محدّث حي'}
              </span>
            </div>
            <div dir="ltr" className="truncate font-mono text-[10px] text-slate-400 text-right">
              {shortUtc(specialistsManifest?.fetched_at)}
            </div>
          </div>
          <div className="mt-1 flex items-center gap-1 shrink-0">
            {specFailed > 0 ? (
              <XCircle className="h-4 w-4 text-rose-600" />
            ) : specLive === specTotal && specTotal > 0 ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            ) : (
              <AlertTriangle className="h-4 w-4 text-amber-600" />
            )}
            {expanded === 'specialists' ? (
              <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
            )}
          </div>
        </button>

        {/* Maturation Snapshot */}
        <div className="flex items-start justify-between gap-3 px-4 py-3 text-right">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
              <Clock className="h-3.5 w-3.5 text-slate-400" />
              <span>استحقاق التوقعات الحي</span>
            </div>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <span className="text-xs text-slate-700">
                L5:{' '}
                <strong dir="ltr" className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                  {l5Matured}/{l5Total}
                </strong>
              </span>
              <span className="text-xs text-slate-700">
                D3:{' '}
                <strong dir="ltr" className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                  {d3Matured}/{d3Total}
                </strong>
              </span>
            </div>
            <div className="text-[10px] text-slate-500">
              القادم:{' '}
              <span dir="ltr" className="font-mono text-slate-700">
                {l5NextDate ?? '—'}
              </span>
              {d3NextMonth ? (
                <>
                  {' '}· D3:{' '}
                  <span dir="ltr" className="font-mono text-slate-700">
                    {d3NextMonth}
                  </span>
                </>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {/* Expandable detail drawer */}
      {expanded === 'platforms' && (
        <div className="border-t border-slate-200 bg-slate-50/70 px-4 py-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {platformEntries.map(([key, entry]) => {
              const ok = entry.status === 'LAST_GOOD';
              return (
                <div
                  key={key}
                  className="flex items-start justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div dir="ltr" className="font-semibold text-slate-900 text-right">
                      {PLATFORM_LABELS[key] ?? key}
                    </div>
                    <div dir="ltr" className="truncate font-mono text-[10px] text-slate-500 text-right">
                      {entry.vintage_id ?? '—'}
                    </div>
                    <div dir="ltr" className="font-mono text-[10px] text-slate-400 text-right">
                      {shortUtc(entry.ingested_at)}
                    </div>
                  </div>
                  <span
                    dir="ltr"
                    className={`font-mono text-[10px] font-semibold shrink-0 ${
                      ok ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {entry.status ?? 'UNKNOWN'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {expanded === 'yahoo' && (
        <div className="border-t border-slate-200 bg-slate-50/70 px-4 py-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {yahooItems.map(([key, item]) => {
              const live = item.status === 'REFRESHED_LIVE';
              return (
                <div
                  key={key}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span dir="ltr" className="font-mono font-bold text-slate-900">
                      {item.symbol ?? key}
                    </span>
                    <span
                      dir="ltr"
                      className={`font-mono text-[10px] font-semibold ${
                        live ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {live ? 'LIVE' : item.status === 'PRESERVED_LAST_GOOD' ? 'SAVED' : 'ERR'}
                    </span>
                  </div>
                  <div dir="ltr" className="mt-0.5 font-mono text-[10px] text-slate-500 text-right">
                    {item.points ? `${item.points} pts` : `${Math.round((item.bytes ?? 0) / 1024)} KB`}
                  </div>
                  {item.last_error && (
                    <div dir="ltr" className="mt-0.5 truncate font-mono text-[10px] text-amber-700 text-right">
                      {item.last_error}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {expanded === 'specialists' && (
        <div className="border-t border-slate-200 bg-slate-50/70 px-4 py-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {specItems.map(([fname, item]) => {
              const live = item.status === 'REFRESHED_LIVE';
              return (
                <div
                  key={fname}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span dir="ltr" className="truncate font-mono text-[11px] font-semibold text-slate-900">
                      {fname}
                    </span>
                    <span
                      dir="ltr"
                      className={`font-mono text-[10px] font-semibold shrink-0 ${
                        live ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {live ? 'LIVE' : item.status === 'PRESERVED_LAST_GOOD' ? 'SAVED' : 'ERR'}
                    </span>
                  </div>
                  <div dir="ltr" className="mt-0.5 font-mono text-[10px] text-slate-500 text-right">
                    {Math.round((item.bytes ?? 0) / 1024)} KB
                    {item.last_error ? ` · ${item.last_error}` : ''}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
