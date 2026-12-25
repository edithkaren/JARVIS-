import { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { playStarkCue } from '../lib/starkSound';
import { useJarvisStore } from '../store/useJarvisStore';
import type { AgentRunRecord } from '../types/jarvis';

interface AgentExecutionMetricsChartProps {
  agentRuns: AgentRunRecord[];
  onOpenAgents?: () => void;
}

type TimeframeDays = 7 | 14 | 30;
type MetricViewMode = 'outcomes' | 'latency';

const COLLAPSE_STORAGE_KEY = 'jarvis_agent_exec_metrics_collapsed_v1';

interface ExecutionDayBucket {
  dateKey: string;
  label: string;
  fullDate: string;
  totalRuns: number;
  completedRuns: number;
  failedRuns: number;
  pendingRuns: number;
  avgDurationMs: number;
  maxDurationMs: number;
  successRate: number | null;
}

function parseTimestampMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof val === 'object') {
    const maybe = val as { toMillis?: () => number; seconds?: number };
    if (typeof maybe.toMillis === 'function') {
      const ms = maybe.toMillis();
      return Number.isFinite(ms) ? ms : 0;
    }
    if (typeof maybe.seconds === 'number' && Number.isFinite(maybe.seconds)) {
      return maybe.seconds * 1000;
    }
  }
  return 0;
}

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0 ms';
  if (ms >= 1000) {
    return `${(ms / 1000).toFixed(ms >= 10000 ? 1 : 2)} s`;
  }
  return `${Math.round(ms)} ms`;
}

function formatAxisDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0ms';
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.round(ms)}ms`;
}

function readInitialCollapsed(): boolean {
  try {
    return window.localStorage.getItem(COLLAPSE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

interface CustomTooltipPayloadItem {
  payload?: ExecutionDayBucket;
}

interface ExecutionTooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<CustomTooltipPayloadItem>;
  metricMode: MetricViewMode;
}

function ExecutionMetricsTooltip({ active, payload, metricMode }: ExecutionTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  return (
    <div className="rounded-lg border border-cyan-500/35 bg-[#02060D]/95 px-3 py-2.5 shadow-xl text-xs space-y-1.5 min-w-[200px]">
      <div className="font-medium text-slate-100 border-b border-cyan-500/15 pb-1 flex items-center justify-between gap-3">
        <span>{row.fullDate}</span>
        <span className="font-mono tabular-nums text-[10px] text-cyan-300">
          {row.totalRuns} {row.totalRuns === 1 ? 'run' : 'runs'}
        </span>
      </div>

      <div className="flex items-center justify-between gap-4">
        <span className="inline-flex items-center gap-1.5 text-emerald-300">
          <span className="w-2 h-2 rounded-xs bg-emerald-400 inline-block" />
          Completed
        </span>
        <span className="font-mono tabular-nums text-emerald-200">{row.completedRuns}</span>
      </div>

      <div className="flex items-center justify-between gap-4">
        <span className="inline-flex items-center gap-1.5 text-rose-300">
          <span className="w-2 h-2 rounded-xs bg-rose-400 inline-block" />
          Failed / Halted
        </span>
        <span
          className={`font-mono tabular-nums ${
            row.failedRuns > 0 ? 'text-rose-200' : 'text-slate-400'
          }`}
        >
          {row.failedRuns}
        </span>
      </div>

      {row.pendingRuns > 0 && (
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-amber-300">
            <span className="w-2 h-2 rounded-xs bg-amber-400 inline-block" />
            Active / Awaiting
          </span>
          <span className="font-mono tabular-nums text-amber-200">{row.pendingRuns}</span>
        </div>
      )}

      <div className="flex items-center justify-between gap-4 pt-1 border-t border-cyan-500/10">
        <span className={metricMode === 'outcomes' ? 'text-cyan-300' : 'text-emerald-300'}>
          Success Rate
        </span>
        <span className="font-mono tabular-nums text-slate-100">
          {row.successRate !== null ? `${row.successRate}%` : 'N/A'}
        </span>
      </div>

      <div className="flex items-center justify-between gap-4">
        <span className="text-slate-400">Avg Duration</span>
        <span className="font-mono tabular-nums text-cyan-200">
          {row.totalRuns > 0 ? formatDurationMs(row.avgDurationMs) : '--'}
        </span>
      </div>

      {row.maxDurationMs > 0 && (
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-500">Peak Latency</span>
          <span className="font-mono tabular-nums text-amber-200">
            {formatDurationMs(row.maxDurationMs)}
          </span>
        </div>
      )}
    </div>
  );
}

export function AgentExecutionMetricsChart({
  agentRuns,
  onOpenAgents,
}: AgentExecutionMetricsChartProps) {
  const hudViewMode = useJarvisStore((s) => s.hudViewMode);
  const [timeframeDays, setTimeframeDays] = useState<TimeframeDays>(14);
  const [metricMode, setMetricMode] = useState<MetricViewMode>('outcomes');
  const [selectedAgentId, setSelectedAgentId] = useState<string>('all');
  const [collapsed, setCollapsed] = useState<boolean>(readInitialCollapsed);

  const isWireframe = hudViewMode === 'wireframe';

  const toggleCollapsed = () => {
    playStarkCue('nav');
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(COLLAPSE_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage errors inside restricted iframes.
      }
      return next;
    });
  };

  const availableAgents = useMemo(() => {
    const map = new Map<string, string>();
    for (const run of agentRuns) {
      if (!run.agentId) continue;
      if (!map.has(run.agentId)) {
        map.set(run.agentId, run.agentName || run.agentId);
      }
    }
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [agentRuns]);

  const {
    buckets,
    totalRuns,
    completedCount,
    failedCount,
    pendingCount,
    successRate,
    successRateDelta,
    avgDurationMs,
    peakDurationMs,
    activeTotalRunsAllTime,
  } = useMemo(() => {
    const dayMs = 24 * 60 * 60 * 1000;
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const windowStartMs = todayStart.getTime() - (timeframeDays - 1) * dayMs;
    const prevWindowStartMs = windowStartMs - timeframeDays * dayMs;

    const dayMap = new Map<
      string,
      ExecutionDayBucket & { _durationSum: number; _durationCount: number }
    >();
    const orderedKeys: string[] = [];

    for (let offset = timeframeDays - 1; offset >= 0; offset -= 1) {
      const d = new Date(todayStart.getTime() - offset * dayMs);
      const key = toLocalDateKey(d);
      orderedKeys.push(key);
      const label =
        timeframeDays === 7
          ? d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })
          : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      dayMap.set(key, {
        dateKey: key,
        label,
        fullDate: d.toLocaleDateString(undefined, {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        }),
        totalRuns: 0,
        completedRuns: 0,
        failedRuns: 0,
        pendingRuns: 0,
        avgDurationMs: 0,
        maxDurationMs: 0,
        successRate: null,
        _durationSum: 0,
        _durationCount: 0,
      });
    }

    const filteredAll =
      selectedAgentId === 'all'
        ? agentRuns
        : agentRuns.filter((run) => run.agentId === selectedAgentId);

    let windowRuns = 0;
    let windowCompleted = 0;
    let windowFailed = 0;
    let windowPending = 0;
    let durationSum = 0;
    let durationCount = 0;
    let peakDuration = 0;

    let prevCompleted = 0;
    let prevFailed = 0;

    for (const run of filteredAll) {
      const ts = parseTimestampMs(run.createdAt);
      if (ts <= 0) continue;

      if (ts >= prevWindowStartMs && ts < windowStartMs) {
        if (run.status === 'completed') prevCompleted += 1;
        else if (run.status === 'failed' || run.status === 'halted') prevFailed += 1;
        continue;
      }

      if (ts < windowStartMs) continue;

      const dateKey = toLocalDateKey(new Date(ts));
      const bucket = dayMap.get(dateKey);
      if (!bucket) continue;

      bucket.totalRuns += 1;
      windowRuns += 1;

      if (run.status === 'completed') {
        bucket.completedRuns += 1;
        windowCompleted += 1;
      } else if (run.status === 'failed' || run.status === 'halted') {
        bucket.failedRuns += 1;
        windowFailed += 1;
      } else {
        bucket.pendingRuns += 1;
        windowPending += 1;
      }

      if (
        typeof run.durationMs === 'number' &&
        Number.isFinite(run.durationMs) &&
        run.durationMs >= 0
      ) {
        bucket._durationSum += run.durationMs;
        bucket._durationCount += 1;
        if (run.durationMs > bucket.maxDurationMs) bucket.maxDurationMs = run.durationMs;

        durationSum += run.durationMs;
        durationCount += 1;
        if (run.durationMs > peakDuration) peakDuration = run.durationMs;
      }
    }

    const computedBuckets: ExecutionDayBucket[] = orderedKeys.map((key) => {
      const b = dayMap.get(key)!;
      const settled = b.completedRuns + b.failedRuns;
      return {
        dateKey: b.dateKey,
        label: b.label,
        fullDate: b.fullDate,
        totalRuns: b.totalRuns,
        completedRuns: b.completedRuns,
        failedRuns: b.failedRuns,
        pendingRuns: b.pendingRuns,
        avgDurationMs: b._durationCount > 0 ? Math.round(b._durationSum / b._durationCount) : 0,
        maxDurationMs: Math.round(b.maxDurationMs),
        successRate: settled > 0 ? Math.round((b.completedRuns / settled) * 100) : null,
      };
    });

    const settledTotal = windowCompleted + windowFailed;
    const currentRate = settledTotal > 0 ? Math.round((windowCompleted / settledTotal) * 100) : null;
    const prevSettled = prevCompleted + prevFailed;
    const prevRate = prevSettled > 0 ? Math.round((prevCompleted / prevSettled) * 100) : null;
    const rateDelta = currentRate !== null && prevRate !== null ? currentRate - prevRate : null;

    return {
      buckets: computedBuckets,
      totalRuns: windowRuns,
      completedCount: windowCompleted,
      failedCount: windowFailed,
      pendingCount: windowPending,
      successRate: currentRate,
      successRateDelta: rateDelta,
      avgDurationMs: durationCount > 0 ? Math.round(durationSum / durationCount) : null,
      peakDurationMs: durationCount > 0 ? Math.round(peakDuration) : null,
      activeTotalRunsAllTime: filteredAll.length,
    };
  }, [agentRuns, timeframeDays, selectedAgentId]);

  const xAxisTickInterval = timeframeDays === 30 ? 4 : timeframeDays === 14 ? 1 : 0;

  return (
    <section className="hud-panel rounded-xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-cyan-400 shrink-0" />
            <h2 className="text-xs sm:text-sm font-display font-semibold tracking-wider uppercase text-cyan-100 truncate">
              Agent Execution & Success Metrics
            </h2>
            {successRate !== null && (
              <span
                className={`text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded border whitespace-nowrap ${
                  successRate >= 90
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                    : successRate >= 70
                      ? 'border-amber-500/35 bg-amber-500/10 text-amber-300'
                      : 'border-rose-500/35 bg-rose-500/10 text-rose-300'
                }`}
              >
                {successRate}% OK
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-400">
            Execution outcomes, reliability rate, and latency over the past {timeframeDays} days.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!collapsed && (
            <>
              {availableAgents.length > 0 && (
                <select
                  aria-label="Filter execution metrics by agent"
                  value={selectedAgentId}
                  onChange={(e) => {
                    playStarkCue('nav');
                    setSelectedAgentId(e.target.value);
                  }}
                  className="bg-[#02060D] border border-cyan-500/25 rounded-lg px-2 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-cyan-400"
                >
                  <option value="all">All Agents</option>
                  {availableAgents.map((agent) => (
                    <option key={agent.id} value={agent.id}>
                      {agent.name}
                    </option>
                  ))}
                </select>
              )}

              <div
                role="group"
                aria-label="Execution metrics timeframe"
                className="flex items-center gap-0.5 p-0.5 bg-[#02060D] border border-cyan-500/20 rounded-lg"
              >
                {([7, 14, 30] as const).map((days) => (
                  <button
                    key={days}
                    type="button"
                    onClick={() => {
                      playStarkCue('nav');
                      setTimeframeDays(days);
                    }}
                    className={`px-2 py-1 text-[11px] font-mono tabular-nums rounded-md transition-colors whitespace-nowrap ${
                      timeframeDays === days
                        ? 'bg-cyan-500/20 text-cyan-200'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {days}D
                  </button>
                ))}
              </div>

              <div
                role="group"
                aria-label="Execution metrics view mode"
                className="flex items-center gap-0.5 p-0.5 bg-[#02060D] border border-cyan-500/20 rounded-lg"
              >
                {(
                  [
                    { id: 'outcomes', label: 'Outcomes' },
                    { id: 'latency', label: 'Latency' },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => {
                      playStarkCue('nav');
                      setMetricMode(mode.id);
                    }}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                      metricMode === mode.id
                        ? 'bg-cyan-500/20 text-cyan-200'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </>
          )}

          <button
            type="button"
            onClick={toggleCollapsed}
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Expand agent execution metrics' : 'Collapse agent execution metrics'}
            className="p-1.5 rounded-lg border border-cyan-500/20 bg-[#02060D] text-slate-400 hover:text-cyan-200 hover:border-cyan-400/40 transition-colors"
          >
            {collapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {!collapsed && (
        <>
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="hud-tile rounded-lg px-3 py-2.5">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                Runs ({timeframeDays}D)
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="text-lg font-mono font-semibold tabular-nums text-slate-100">
                  {totalRuns}
                </span>
                <span className="text-[10px] font-mono tabular-nums text-emerald-300/90">
                  {completedCount} ok
                </span>
              </div>
            </div>

            <div className="hud-tile rounded-lg px-3 py-2.5">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400 flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                Success Rate
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="text-lg font-mono font-semibold tabular-nums text-emerald-300">
                  {successRate !== null ? `${successRate}%` : '--'}
                </span>
                {successRateDelta !== null && (
                  <span
                    className={`inline-flex items-center gap-0.5 text-[10px] font-mono tabular-nums ${
                      successRateDelta > 0
                        ? 'text-emerald-300'
                        : successRateDelta < 0
                          ? 'text-rose-300'
                          : 'text-slate-400'
                    }`}
                  >
                    {successRateDelta > 0 ? (
                      <TrendingUp className="w-3 h-3" />
                    ) : successRateDelta < 0 ? (
                      <TrendingDown className="w-3 h-3" />
                    ) : null}
                    {successRateDelta > 0 ? `+${successRateDelta}%` : `${successRateDelta}%`}
                  </span>
                )}
              </div>
            </div>

            <div className="hud-tile rounded-lg px-3 py-2.5">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400 flex items-center gap-1">
                <Clock className="w-3 h-3 text-cyan-400 shrink-0" />
                Avg Latency
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="text-lg font-mono font-semibold tabular-nums text-cyan-200">
                  {avgDurationMs !== null ? formatDurationMs(avgDurationMs) : '--'}
                </span>
                <span className="text-[10px] font-mono tabular-nums text-slate-400">
                  pk {peakDurationMs !== null ? formatAxisDuration(peakDurationMs) : '--'}
                </span>
              </div>
            </div>

            <div className="hud-tile rounded-lg px-3 py-2.5">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400 flex items-center gap-1">
                <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" />
                Failed / Active
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span
                  className={`text-lg font-mono font-semibold tabular-nums ${
                    failedCount > 0 ? 'text-rose-300' : 'text-slate-200'
                  }`}
                >
                  {failedCount}
                </span>
                <span className="text-[10px] font-mono tabular-nums text-amber-300">
                  {pendingCount} active
                </span>
              </div>
            </div>
          </div>

          {/* Inline Legend */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400 px-0.5">
            {metricMode === 'outcomes' ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="inline-flex items-center gap-1.5 text-emerald-300">
                  <span className="w-2.5 h-2.5 rounded-xs bg-emerald-400/80 inline-block" />
                  Completed
                </span>
                <span className="inline-flex items-center gap-1.5 text-rose-300">
                  <span className="w-2.5 h-2.5 rounded-xs bg-rose-400/80 inline-block" />
                  Failed / Halted
                </span>
                <span className="inline-flex items-center gap-1.5 text-amber-300">
                  <span className="w-2.5 h-2.5 rounded-xs bg-amber-400/80 inline-block" />
                  Active / Awaiting
                </span>
                <span className="inline-flex items-center gap-1.5 text-cyan-300">
                  <span className="w-3 h-0.5 bg-cyan-400 inline-block" />
                  Success Rate %
                </span>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="inline-flex items-center gap-1.5 text-cyan-300">
                  <span className="w-2.5 h-2.5 rounded-xs bg-cyan-400/60 border border-cyan-400 inline-block" />
                  Avg Duration
                </span>
                <span className="inline-flex items-center gap-1.5 text-emerald-300">
                  <span className="w-3 h-0.5 bg-emerald-400 inline-block" />
                  Success Rate %
                </span>
              </div>
            )}
            <span className="text-[10px] text-amber-300/80">90% SLA Target</span>
          </div>

          {/* Recharts Visualization */}
          <div className="relative w-full h-[250px] rounded-lg border border-cyan-500/20 bg-[#02060D] p-2.5">
            {totalRuns === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4 gap-2">
                <Clock className="w-5 h-5 text-cyan-400/70" />
                <p className="text-xs font-medium text-slate-200">
                  No agent executions in the past {timeframeDays} days
                </p>
                <p className="text-[11px] text-slate-500 max-w-md">
                  {activeTotalRunsAllTime > 0
                    ? `Try expanding the timeframe — ${activeTotalRunsAllTime} earlier run${
                        activeTotalRunsAllTime === 1 ? '' : 's'
                      } exist outside this window.`
                    : 'Run a command or agent workflow to track execution volume, latency, and success rates over time.'}
                </p>
                {onOpenAgents && (
                  <button
                    type="button"
                    onClick={() => {
                      playStarkCue('nav');
                      onOpenAgents();
                    }}
                    className="mt-1 px-3 py-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/20 transition-colors"
                  >
                    Open Agent Hub
                  </button>
                )}
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                {metricMode === 'outcomes' ? (
                  <ComposedChart
                    data={buckets}
                    margin={{ top: 12, right: 12, left: -8, bottom: 2 }}
                  >
                    <CartesianGrid
                      stroke={isWireframe ? 'rgba(34, 211, 238, 0.22)' : 'rgba(56, 189, 248, 0.11)'}
                      strokeDasharray={isWireframe ? '3 5' : undefined}
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      interval={xAxisTickInterval}
                      tick={{ fill: '#94a3b8', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                      axisLine={{ stroke: 'rgba(56, 189, 248, 0.22)' }}
                      tickLine={{ stroke: 'rgba(56, 189, 248, 0.22)' }}
                    />
                    <YAxis
                      yAxisId="runs"
                      allowDecimals={false}
                      tick={{ fill: '#cbd5e1', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                      axisLine={{ stroke: 'rgba(56, 189, 248, 0.22)' }}
                      tickLine={false}
                      width={34}
                    />
                    <YAxis
                      yAxisId="rate"
                      orientation="right"
                      domain={[0, 100]}
                      ticks={[0, 25, 50, 75, 100]}
                      tick={{ fill: '#67e8f9', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                      axisLine={{ stroke: 'rgba(34, 211, 238, 0.22)' }}
                      tickLine={false}
                      tickFormatter={(v: number) => `${v}%`}
                      width={40}
                    />
                    <ReferenceLine
                      yAxisId="rate"
                      y={90}
                      stroke="rgba(251, 191, 36, 0.45)"
                      strokeDasharray="4 4"
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(34, 211, 238, 0.06)' }}
                      content={(props) => (
                        <ExecutionMetricsTooltip
                          active={props.active}
                          payload={props.payload as ReadonlyArray<CustomTooltipPayloadItem>}
                          metricMode="outcomes"
                        />
                      )}
                    />
                    <Bar
                      yAxisId="runs"
                      dataKey="completedRuns"
                      stackId="exec"
                      name="Completed"
                      maxBarSize={30}
                      fill={isWireframe ? 'rgba(52, 211, 153, 0.32)' : 'rgba(52, 211, 153, 0.78)'}
                      stroke="#34d399"
                      strokeWidth={isWireframe ? 1.2 : 0}
                    />
                    <Bar
                      yAxisId="runs"
                      dataKey="failedRuns"
                      stackId="exec"
                      name="Failed / Halted"
                      maxBarSize={30}
                      fill={isWireframe ? 'rgba(248, 113, 113, 0.35)' : 'rgba(248, 113, 113, 0.85)'}
                      stroke="#f87171"
                      strokeWidth={isWireframe ? 1.2 : 0}
                    />
                    <Bar
                      yAxisId="runs"
                      dataKey="pendingRuns"
                      stackId="exec"
                      name="Active / Awaiting"
                      maxBarSize={30}
                      radius={[3, 3, 0, 0]}
                      fill={isWireframe ? 'rgba(251, 191, 36, 0.35)' : 'rgba(251, 191, 36, 0.8)'}
                      stroke="#fbbf24"
                      strokeWidth={isWireframe ? 1.2 : 0}
                    />
                    <Line
                      yAxisId="rate"
                      type="monotone"
                      dataKey="successRate"
                      name="Success Rate"
                      stroke="#22d3ee"
                      strokeWidth={2.2}
                      strokeDasharray={isWireframe ? '5 3' : undefined}
                      connectNulls
                      dot={{ r: 3.2, fill: '#02060D', stroke: '#22d3ee', strokeWidth: 2 }}
                      activeDot={{ r: 5, fill: '#22d3ee', stroke: '#02060D', strokeWidth: 2 }}
                    />
                  </ComposedChart>
                ) : (
                  <ComposedChart
                    data={buckets}
                    margin={{ top: 12, right: 12, left: -2, bottom: 2 }}
                  >
                    <defs>
                      <linearGradient id="jarvisAvgLatencyFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#22d3ee" stopOpacity={isWireframe ? 0.18 : 0.42} />
                        <stop offset="95%" stopColor="#22d3ee" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      stroke={isWireframe ? 'rgba(34, 211, 238, 0.22)' : 'rgba(56, 189, 248, 0.11)'}
                      strokeDasharray={isWireframe ? '3 5' : undefined}
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      interval={xAxisTickInterval}
                      tick={{ fill: '#94a3b8', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                      axisLine={{ stroke: 'rgba(56, 189, 248, 0.22)' }}
                      tickLine={{ stroke: 'rgba(56, 189, 248, 0.22)' }}
                    />
                    <YAxis
                      yAxisId="duration"
                      tick={{ fill: '#67e8f9', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                      axisLine={{ stroke: 'rgba(56, 189, 248, 0.22)' }}
                      tickLine={false}
                      tickFormatter={(v: number) => formatAxisDuration(v)}
                      width={52}
                    />
                    <YAxis
                      yAxisId="rate"
                      orientation="right"
                      domain={[0, 100]}
                      ticks={[0, 25, 50, 75, 100]}
                      tick={{ fill: '#6ee7b7', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                      axisLine={{ stroke: 'rgba(52, 211, 153, 0.22)' }}
                      tickLine={false}
                      tickFormatter={(v: number) => `${v}%`}
                      width={40}
                    />
                    <ReferenceLine
                      yAxisId="rate"
                      y={90}
                      stroke="rgba(251, 191, 36, 0.45)"
                      strokeDasharray="4 4"
                    />
                    <Tooltip
                      cursor={{ stroke: 'rgba(34, 211, 238, 0.3)', strokeDasharray: '3 3' }}
                      content={(props) => (
                        <ExecutionMetricsTooltip
                          active={props.active}
                          payload={props.payload as ReadonlyArray<CustomTooltipPayloadItem>}
                          metricMode="latency"
                        />
                      )}
                    />
                    <Area
                      yAxisId="duration"
                      type="monotone"
                      dataKey="avgDurationMs"
                      name="Avg Duration"
                      stroke="#22d3ee"
                      strokeWidth={2}
                      fill="url(#jarvisAvgLatencyFill)"
                      activeDot={{ r: 4.5, fill: '#22d3ee', stroke: '#02060D', strokeWidth: 2 }}
                    />
                    <Line
                      yAxisId="rate"
                      type="monotone"
                      dataKey="successRate"
                      name="Success Rate"
                      stroke="#34d399"
                      strokeWidth={2.2}
                      strokeDasharray={isWireframe ? '5 3' : undefined}
                      connectNulls
                      dot={{ r: 3.2, fill: '#02060D', stroke: '#34d399', strokeWidth: 2 }}
                      activeDot={{ r: 5, fill: '#34d399', stroke: '#02060D', strokeWidth: 2 }}
                    />
                  </ComposedChart>
                )}
              </ResponsiveContainer>
            )}
          </div>
        </>
      )}
    </section>
  );
}
