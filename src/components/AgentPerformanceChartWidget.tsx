import { useMemo, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, CheckCircle2, Clock } from 'lucide-react';
import { playStarkCue } from '../lib/starkSound';
import { useJarvisStore } from '../store/useJarvisStore';
import type { AgentRunRecord } from '../types/jarvis';

interface AgentPerformanceChartWidgetProps {
  agentRuns: AgentRunRecord[];
}

type ChartViewMode = 'trend' | 'agents';

interface DailyBucket {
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

interface AgentBucket {
  agentId: string;
  agentName: string;
  shortName: string;
  totalRuns: number;
  completedRuns: number;
  failedRuns: number;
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

function shortenAgentName(name: string): string {
  return name.replace(/\s+Agent$/i, '').slice(0, 14);
}

interface CustomTooltipPayloadItem {
  payload?: DailyBucket | AgentBucket;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<CustomTooltipPayloadItem>;
  viewMode: ChartViewMode;
}

function AgentChartTooltip({ active, payload, viewMode }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  const isDaily = viewMode === 'trend' && 'fullDate' in row;
  const title = isDaily ? (row as DailyBucket).fullDate : (row as AgentBucket).agentName;

  return (
    <div className="rounded-lg border border-cyan-500/35 bg-[#02060D]/95 px-3 py-2.5 shadow-xl text-xs space-y-1.5 min-w-[190px]">
      <div className="font-medium text-slate-100 border-b border-cyan-500/15 pb-1">
        {title}
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-slate-400">Executions</span>
        <span className="font-mono tabular-nums text-slate-100">{row.totalRuns}</span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-slate-400">Completed / Failed</span>
        <span className="font-mono tabular-nums text-slate-200">
          <span className="text-emerald-300">{row.completedRuns}</span>
          {' / '}
          <span className={row.failedRuns > 0 ? 'text-rose-300' : 'text-slate-400'}>
            {row.failedRuns}
          </span>
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-cyan-300">Avg Duration</span>
        <span className="font-mono tabular-nums text-cyan-200">
          {row.totalRuns > 0 ? formatDurationMs(row.avgDurationMs) : '--'}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-emerald-300">Success Rate</span>
        <span className="font-mono tabular-nums text-emerald-200">
          {row.successRate !== null ? `${row.successRate}%` : 'N/A'}
        </span>
      </div>
      {row.maxDurationMs > 0 && (
        <div className="flex items-center justify-between gap-4 pt-0.5 border-t border-cyan-500/10">
          <span className="text-slate-500">Peak Latency</span>
          <span className="font-mono tabular-nums text-slate-300">
            {formatDurationMs(row.maxDurationMs)}
          </span>
        </div>
      )}
    </div>
  );
}

export function AgentPerformanceChartWidget({ agentRuns }: AgentPerformanceChartWidgetProps) {
  const hudViewMode = useJarvisStore((s) => s.hudViewMode);
  const [viewMode, setViewMode] = useState<ChartViewMode>('trend');
  const [selectedAgentId, setSelectedAgentId] = useState<string>('all');

  const isWireframe = hudViewMode === 'wireframe';

  const {
    dailyBuckets,
    agentBuckets,
    availableAgents,
    totalRuns7d,
    overallSuccessRate,
    avgDuration7d,
    peakDuration7d,
  } = useMemo(() => {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const windowStartMs = todayStart.getTime() - 6 * 24 * 60 * 60 * 1000;

    // Build ordered 7-day calendar buckets ending today
    const dayMap = new Map<string, DailyBucket & { _durationSum: number; _durationCount: number }>();
    const orderedKeys: string[] = [];

    for (let offset = 6; offset >= 0; offset -= 1) {
      const d = new Date(todayStart.getTime() - offset * 24 * 60 * 60 * 1000);
      const key = toLocalDateKey(d);
      orderedKeys.push(key);
      dayMap.set(key, {
        dateKey: key,
        label: d.toLocaleDateString(undefined, { weekday: 'short', month: 'numeric', day: 'numeric' }),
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

    // Collect runs in the past 7 days + list of distinct agents
    const agentNamesMap = new Map<string, string>();
    const runsInWindow: Array<{ run: AgentRunRecord; ts: number; dateKey: string }> = [];

    for (const run of agentRuns) {
      const ts = parseTimestampMs(run.createdAt);
      if (ts < windowStartMs) continue;
      const dateKey = toLocalDateKey(new Date(ts));
      if (!dayMap.has(dateKey)) continue;
      runsInWindow.push({ run, ts, dateKey });
      agentNamesMap.set(run.agentId, run.agentName || run.agentId);
    }

    const filteredRuns =
      selectedAgentId === 'all'
        ? runsInWindow
        : runsInWindow.filter((entry) => entry.run.agentId === selectedAgentId);

    // Aggregate per-day stats (respecting selected agent filter)
    let totalCompleted = 0;
    let totalFailed = 0;
    let totalDurationSum = 0;
    let totalDurationCount = 0;
    let peakDuration = 0;

    for (const { run, dateKey } of filteredRuns) {
      const bucket = dayMap.get(dateKey);
      if (!bucket) continue;

      bucket.totalRuns += 1;
      if (run.status === 'completed') {
        bucket.completedRuns += 1;
        totalCompleted += 1;
      } else if (run.status === 'failed' || run.status === 'halted') {
        bucket.failedRuns += 1;
        totalFailed += 1;
      } else {
        bucket.pendingRuns += 1;
      }

      if (typeof run.durationMs === 'number' && Number.isFinite(run.durationMs) && run.durationMs >= 0) {
        bucket._durationSum += run.durationMs;
        bucket._durationCount += 1;
        if (run.durationMs > bucket.maxDurationMs) bucket.maxDurationMs = run.durationMs;

        totalDurationSum += run.durationMs;
        totalDurationCount += 1;
        if (run.durationMs > peakDuration) peakDuration = run.durationMs;
      }
    }

    const computedDaily: DailyBucket[] = orderedKeys.map((key) => {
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

    // Aggregate per-agent breakdown across all 7-day runs
    const agentAggMap = new Map<
      string,
      AgentBucket & { _durationSum: number; _durationCount: number }
    >();

    for (const { run } of runsInWindow) {
      const existing = agentAggMap.get(run.agentId) || {
        agentId: run.agentId,
        agentName: run.agentName || run.agentId,
        shortName: shortenAgentName(run.agentName || run.agentId),
        totalRuns: 0,
        completedRuns: 0,
        failedRuns: 0,
        avgDurationMs: 0,
        maxDurationMs: 0,
        successRate: null,
        _durationSum: 0,
        _durationCount: 0,
      };

      existing.totalRuns += 1;
      if (run.status === 'completed') {
        existing.completedRuns += 1;
      } else if (run.status === 'failed' || run.status === 'halted') {
        existing.failedRuns += 1;
      }

      if (typeof run.durationMs === 'number' && Number.isFinite(run.durationMs) && run.durationMs >= 0) {
        existing._durationSum += run.durationMs;
        existing._durationCount += 1;
        if (run.durationMs > existing.maxDurationMs) existing.maxDurationMs = run.durationMs;
      }

      agentAggMap.set(run.agentId, existing);
    }

    const computedAgents: AgentBucket[] = Array.from(agentAggMap.values())
      .map((a) => {
        const settled = a.completedRuns + a.failedRuns;
        return {
          agentId: a.agentId,
          agentName: a.agentName,
          shortName: a.shortName,
          totalRuns: a.totalRuns,
          completedRuns: a.completedRuns,
          failedRuns: a.failedRuns,
          avgDurationMs: a._durationCount > 0 ? Math.round(a._durationSum / a._durationCount) : 0,
          maxDurationMs: Math.round(a.maxDurationMs),
          successRate: settled > 0 ? Math.round((a.completedRuns / settled) * 100) : null,
        };
      })
      .sort((a, b) => b.totalRuns - a.totalRuns);

    const overallSettled = totalCompleted + totalFailed;

    return {
      dailyBuckets: computedDaily,
      agentBuckets: computedAgents,
      availableAgents: Array.from(agentNamesMap.entries()).map(([id, name]) => ({ id, name })),
      totalRuns7d: filteredRuns.length,
      overallSuccessRate:
        overallSettled > 0 ? Math.round((totalCompleted / overallSettled) * 100) : null,
      avgDuration7d:
        totalDurationCount > 0 ? Math.round(totalDurationSum / totalDurationCount) : null,
      peakDuration7d: totalDurationCount > 0 ? Math.round(peakDuration) : null,
    };
  }, [agentRuns, selectedAgentId]);

  const hasChartData = viewMode === 'trend' ? totalRuns7d > 0 : agentBuckets.length > 0;

  return (
    <section className="hud-panel rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-0.5">
          <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-cyan-400" />
            Agent Execution & Success Analytics (7 Days)
          </h2>
          <p className="text-xs text-slate-400">
            Daily execution latency and completion reliability across orchestrated agent runs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-4 text-xs">
            <span className="inline-flex items-center gap-1.5 text-cyan-300 font-mono tabular-nums">
              <span className="w-2.5 h-2.5 rounded-xs bg-cyan-400/80 inline-block" />
              Avg Time
            </span>
            <span className="inline-flex items-center gap-1.5 text-emerald-300 font-mono tabular-nums">
              <span className="w-2.5 h-0.5 bg-emerald-400 inline-block" />
              Success %
            </span>
          </div>

          {viewMode === 'trend' && availableAgents.length > 0 && (
            <select
              aria-label="Filter analytics by agent"
              value={selectedAgentId}
              onChange={(e) => {
                playStarkCue('nav');
                setSelectedAgentId(e.target.value);
              }}
              className="bg-[#02060D] border border-cyan-500/25 rounded-lg px-2.5 py-1 text-xs text-slate-200 focus:outline-none focus:border-cyan-400"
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
            aria-label="Agent analytics chart mode"
            className="flex items-center gap-1 p-1 bg-[#02060D] border border-cyan-500/20 rounded-lg"
          >
            {(
              [
                { id: 'trend', label: '7-Day Trend' },
                { id: 'agents', label: 'By Agent' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setViewMode(opt.id);
                }}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === opt.id
                    ? 'bg-cyan-500/20 text-cyan-200'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Recharts Container */}
      <div className="relative w-full h-[240px] rounded-lg border border-cyan-500/20 bg-[#02060D] p-2.5">
        {!hasChartData ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 gap-1.5">
            <Clock className="w-5 h-5 text-cyan-400/70" />
            <p className="text-xs font-medium text-slate-200">
              No agent executions recorded in the past 7 days
            </p>
            <p className="text-[11px] text-slate-500 max-w-md">
              Dispatch a command or multi-agent sequence to populate daily latency and success rate
              metrics.
            </p>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            {viewMode === 'trend' ? (
              <ComposedChart
                data={dailyBuckets}
                margin={{ top: 10, right: 12, left: -4, bottom: 2 }}
              >
                <CartesianGrid
                  stroke={isWireframe ? 'rgba(34, 211, 238, 0.2)' : 'rgba(56, 189, 248, 0.12)'}
                  strokeDasharray={isWireframe ? '3 5' : undefined}
                  vertical={false}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#94a3b8', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                  axisLine={{ stroke: 'rgba(56, 189, 248, 0.22)' }}
                  tickLine={{ stroke: 'rgba(56, 189, 248, 0.22)' }}
                />
                <YAxis
                  yAxisId="duration"
                  tick={{ fill: '#67e8f9', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                  axisLine={{ stroke: 'rgba(56, 189, 248, 0.22)' }}
                  tickLine={false}
                  tickFormatter={(v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${v}ms`)}
                  width={54}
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
                  width={42}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(34, 211, 238, 0.06)' }}
                  content={(props) => (
                    <AgentChartTooltip
                      active={props.active}
                      payload={props.payload as ReadonlyArray<CustomTooltipPayloadItem>}
                      viewMode="trend"
                    />
                  )}
                />
                <Bar
                  yAxisId="duration"
                  dataKey="avgDurationMs"
                  name="Avg Duration"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={36}
                  fill={isWireframe ? 'rgba(34, 211, 238, 0.35)' : 'rgba(34, 211, 238, 0.72)'}
                  stroke="#22d3ee"
                  strokeWidth={isWireframe ? 1.5 : 0}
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
                  dot={{ r: 3.5, fill: '#02060D', stroke: '#34d399', strokeWidth: 2 }}
                  activeDot={{ r: 5, fill: '#34d399', stroke: '#02060D', strokeWidth: 2 }}
                />
              </ComposedChart>
            ) : (
              <ComposedChart
                data={agentBuckets}
                margin={{ top: 10, right: 12, left: -4, bottom: 2 }}
              >
                <CartesianGrid
                  stroke={isWireframe ? 'rgba(34, 211, 238, 0.2)' : 'rgba(56, 189, 248, 0.12)'}
                  strokeDasharray={isWireframe ? '3 5' : undefined}
                  vertical={false}
                />
                <XAxis
                  dataKey="shortName"
                  tick={{ fill: '#94a3b8', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                  axisLine={{ stroke: 'rgba(56, 189, 248, 0.22)' }}
                  tickLine={{ stroke: 'rgba(56, 189, 248, 0.22)' }}
                />
                <YAxis
                  yAxisId="duration"
                  tick={{ fill: '#67e8f9', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                  axisLine={{ stroke: 'rgba(56, 189, 248, 0.22)' }}
                  tickLine={false}
                  tickFormatter={(v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${v}ms`)}
                  width={54}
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
                  width={42}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(34, 211, 238, 0.06)' }}
                  content={(props) => (
                    <AgentChartTooltip
                      active={props.active}
                      payload={props.payload as ReadonlyArray<CustomTooltipPayloadItem>}
                      viewMode="agents"
                    />
                  )}
                />
                <Bar
                  yAxisId="duration"
                  dataKey="avgDurationMs"
                  name="Avg Duration"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={40}
                >
                  {agentBuckets.map((entry) => (
                    <Cell
                      key={entry.agentId}
                      fill={
                        entry.failedRuns > 0 && entry.successRate !== null && entry.successRate < 70
                          ? 'rgba(251, 191, 36, 0.72)'
                          : isWireframe
                            ? 'rgba(34, 211, 238, 0.35)'
                            : 'rgba(34, 211, 238, 0.75)'
                      }
                      stroke="#22d3ee"
                      strokeWidth={isWireframe ? 1.5 : 0}
                    />
                  ))}
                </Bar>
                <Line
                  yAxisId="rate"
                  type="monotone"
                  dataKey="successRate"
                  name="Success Rate"
                  stroke="#34d399"
                  strokeWidth={2.2}
                  connectNulls
                  dot={{ r: 4, fill: '#02060D', stroke: '#34d399', strokeWidth: 2 }}
                  activeDot={{ r: 5.5, fill: '#34d399', stroke: '#02060D', strokeWidth: 2 }}
                />
              </ComposedChart>
            )}
          </ResponsiveContainer>
        )}
      </div>

      {/* Summary Metrics Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-1 text-xs border-t border-cyan-500/15">
        <div>
          <div className="text-slate-400">7-Day Executions</div>
          <div className="font-mono tabular-nums text-sm text-slate-100 mt-0.5">
            {totalRuns7d} {totalRuns7d === 1 ? 'run' : 'runs'}
          </div>
        </div>
        <div>
          <div className="text-slate-400 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            Success Rate
          </div>
          <div className="font-mono tabular-nums text-sm text-emerald-300 mt-0.5">
            {overallSuccessRate !== null ? `${overallSuccessRate}%` : '--'}
          </div>
        </div>
        <div>
          <div className="text-slate-400">Avg Execution Time</div>
          <div className="font-mono tabular-nums text-sm text-cyan-300 mt-0.5">
            {avgDuration7d !== null ? formatDurationMs(avgDuration7d) : '--'}
          </div>
        </div>
        <div>
          <div className="text-slate-400">Peak Latency</div>
          <div className="font-mono tabular-nums text-sm text-slate-200 mt-0.5">
            {peakDuration7d !== null ? formatDurationMs(peakDuration7d) : '--'}
          </div>
        </div>
      </div>
    </section>
  );
}
