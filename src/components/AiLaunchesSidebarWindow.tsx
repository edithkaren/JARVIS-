import { useCallback, useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  RefreshCw,
  Rocket,
  Sparkles,
} from 'lucide-react';
import { authedFetch } from '../lib/apiClient';
import { playStarkCue } from '../lib/starkSound';
import type { AiLaunchesResponse, AiProductLaunchItem } from '../types/jarvis';

interface AiLaunchesSidebarWindowProps {
  /** 'embedded' renders inside a vertical sidebar; 'panel' fills a docked tab container; 'docked' renders standalone right-edge rail */
  variant?: 'embedded' | 'panel' | 'docked';
  onAnalyzeLaunch?: (prompt: string) => void;
}

type LaunchFilter = 'all' | 'product' | 'model';

const SIDEBAR_OPEN_KEY = 'jarvis_ai_launches_sidebar_open_v1';

export function AiLaunchesSidebarWindow({
  variant = 'docked',
  onAnalyzeLaunch,
}: AiLaunchesSidebarWindowProps) {
  const [data, setData] = useState<AiLaunchesResponse | null>(null);
  const [filter, setFilter] = useState<LaunchFilter>('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<boolean>(() => {
    if (variant === 'embedded' || variant === 'panel') return true;
    try {
      const saved = localStorage.getItem(SIDEBAR_OPEN_KEY);
      if (saved === '0') return false;
    } catch {
      // ignore
    }
    return true;
  });

  useEffect(() => {
    if (variant !== 'docked') return;
    try {
      localStorage.setItem(SIDEBAR_OPEN_KEY, open ? '1' : '0');
    } catch {
      // ignore
    }
  }, [open, variant]);

  const loadLaunches = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const res = await authedFetch<AiLaunchesResponse>(
        `/api/ai-launches${forceRefresh ? '?refresh=1' : ''}`,
      );
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load live AI launches.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadLaunches(false);
    const id = window.setInterval(() => {
      void loadLaunches(false);
    }, 5 * 60_000);
    return () => window.clearInterval(id);
  }, [loadLaunches]);

  const filteredItems: AiProductLaunchItem[] = (data?.items ?? []).filter((item) =>
    filter === 'all' ? true : item.kind === filter,
  );

  const panelBody = (
    <div className="flex flex-col h-full min-h-0">
      {/* Header */}
      <div className="px-3.5 py-2.5 border-b border-cyan-500/20 flex items-center justify-between gap-2 bg-[#020813]/95 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Rocket className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-[11px] font-display font-semibold tracking-wider uppercase text-cyan-100 truncate">
              AI Product Launches
            </div>
            <div className="text-[10px] font-mono text-slate-400 truncate">
              {data ? `${data.counts.product} tools · ${data.counts.model} models` : 'Syncing feeds...'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={refreshing}
            onClick={() => {
              playStarkCue('pulse');
              void loadLaunches(true);
            }}
            title="Refresh AI Launches"
            aria-label="Refresh AI product launches"
            className="p-1.5 rounded-md border border-cyan-500/20 bg-[#030A17] text-slate-300 hover:text-cyan-200 hover:border-cyan-400/45 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${refreshing ? 'animate-spin text-cyan-300' : ''}`} />
          </button>

          {variant === 'docked' && (
            <button
              type="button"
              onClick={() => {
                playStarkCue('nav');
                setOpen(false);
              }}
              title="Collapse AI Launches sidebar"
              aria-label="Collapse AI Launches sidebar"
              className="p-1.5 rounded-md border border-cyan-500/20 bg-[#030A17] text-slate-300 hover:text-cyan-200 hover:border-cyan-400/45 transition-colors"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Filter Segmented Control */}
      <div className="px-3 py-2 border-b border-cyan-500/15 bg-[#02060D]/80 shrink-0">
        <div
          role="group"
          aria-label="Filter AI launches"
          className="grid grid-cols-3 gap-1 p-0.5 rounded-md bg-[#030A17] border border-cyan-500/20"
        >
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'product', label: 'Products' },
              { id: 'model', label: 'Models' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                playStarkCue('nav');
                setFilter(tab.id);
              }}
              className={`px-2 py-1 text-[10px] font-medium rounded transition-colors whitespace-nowrap ${
                filter === tab.id
                  ? 'bg-cyan-500/20 text-cyan-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Feed List */}
      <div className="flex-1 overflow-y-auto px-3 py-2.5 space-y-2 min-h-0">
        {loading && !data ? (
          <div className="space-y-2" aria-busy="true">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-16 rounded-lg border border-cyan-500/10 bg-[#030A17]/80 animate-pulse"
              />
            ))}
          </div>
        ) : error && !data ? (
          <div className="py-6 text-center space-y-2">
            <p className="text-[11px] text-amber-300/90 leading-relaxed">{error}</p>
            <button
              type="button"
              onClick={() => void loadLaunches(true)}
              className="px-3 py-1.5 rounded-md border border-cyan-500/35 bg-cyan-500/10 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/20"
            >
              Retry
            </button>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="py-6 text-center text-[11px] text-slate-400">
            No live launches found for this filter.
          </div>
        ) : (
          filteredItems.slice(0, variant === 'embedded' ? 6 : 18).map((item) => (
            <article
              key={item.id}
              className="rounded-lg border border-cyan-500/15 bg-[#030A17]/85 hover:border-cyan-400/40 transition-colors p-2.5 space-y-1.5"
            >
              <div className="flex items-start justify-between gap-2">
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[12px] font-medium text-slate-100 hover:text-cyan-200 transition-colors leading-snug line-clamp-2 min-w-0"
                >
                  {item.title}
                </a>
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Open ${item.title}`}
                  className="text-slate-500 hover:text-cyan-300 shrink-0 mt-0.5"
                >
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>

              <p className="text-[10px] text-slate-400 line-clamp-2 leading-snug">
                {item.summary}
              </p>

              <div className="flex items-center justify-between gap-2 pt-1 border-t border-cyan-500/10 text-[10px] font-mono text-slate-400">
                <span className="truncate min-w-0">
                  <span className={item.kind === 'model' ? 'text-amber-300' : 'text-teal-300'}>
                    {item.sourceName}
                  </span>
                  <span aria-hidden="true"> · </span>
                  <span>{item.publishedLabel}</span>
                </span>

                {onAnalyzeLaunch && (
                  <button
                    type="button"
                    onClick={() => {
                      playStarkCue('activate');
                      onAnalyzeLaunch(
                        `Analyze this newly launched AI ${item.kind}: "${item.title}" (${item.sourceName}, ${item.url}). Summarize what it does, why it matters, and practical use cases.`,
                      );
                    }}
                    className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-100 whitespace-nowrap shrink-0"
                  >
                    <Sparkles className="w-2.5 h-2.5" />
                    Brief
                  </button>
                )}
              </div>

              {item.metricLabel && (
                <div className="text-[10px] font-mono tabular-nums text-slate-500">
                  {item.metricLabel}
                </div>
              )}
            </article>
          ))
        )}
      </div>

      {/* Footer Timestamp */}
      <div className="px-3.5 py-2 border-t border-cyan-500/15 bg-[#02060D]/90 flex items-center justify-between text-[10px] font-mono text-slate-500 shrink-0">
        <span>Live Feeds</span>
        <span>
          {data
            ? new Date(data.fetchedAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })
            : '--:--'}
        </span>
      </div>
    </div>
  );

  if (variant === 'embedded') {
    return (
      <section
        aria-label="AI Product Launches"
        className="hud-panel rounded-xl overflow-hidden flex flex-col max-h-72"
      >
        {panelBody}
      </section>
    );
  }

  if (variant === 'panel') {
    return (
      <section
        aria-label="AI Product Launches"
        className="flex-1 min-h-0 flex flex-col overflow-hidden"
      >
        {panelBody}
      </section>
    );
  }

  // Docked right-edge collapsible sidebar window (visible on xl+ desktops)
  return (
    <aside
      aria-label="AI Product Launches Sidebar"
      className={`hidden xl:flex shrink-0 flex-col border-l border-cyan-500/20 bg-[#020813]/92 backdrop-blur-md transition-[width] duration-200 h-[calc(100vh-53px)] sticky top-[53px] z-20 ${
        open ? 'w-72' : 'w-10'
      }`}
    >
      {open ? (
        panelBody
      ) : (
        <button
          type="button"
          onClick={() => {
            playStarkCue('nav');
            setOpen(true);
          }}
          title="Expand AI Product Launches sidebar"
          aria-label="Expand AI Product Launches sidebar"
          className="h-full w-full flex flex-col items-center justify-start pt-4 gap-3 text-cyan-300 hover:bg-cyan-500/10 transition-colors"
        >
          <ChevronLeft className="w-4 h-4 shrink-0" />
          <Rocket className="w-4 h-4 text-amber-400 shrink-0" />
          <span
            className="text-[10px] font-display font-semibold tracking-[0.2em] uppercase text-slate-300 whitespace-nowrap"
            style={{ writingMode: 'vertical-rl' }}
          >
            AI Launches
          </span>
        </button>
      )}
    </aside>
  );
}
