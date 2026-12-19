import { useMemo, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, CheckCircle2, ChevronDown, ChevronUp, TrendingUp } from 'lucide-react';
import { playStarkCue } from '../lib/starkSound';
import { getSubtaskStats } from '../lib/taskTree';
import { AGENT_CATALOG } from '../server/agents';
import { useJarvisStore } from '../store/useJarvisStore';
import type { TaskRecord } from '../types/jarvis';

interface TaskAnalyticsChartWidgetProps {
  tasks: TaskRecord[];
}

type TaskChartMode = 'velocity' | 'priority' | 'agents';
type VelocityWindowDays = 7 | 14;

const COLLAPSE_STORAGE_KEY = 'jarvis_tasks_analytics_collapsed';

interface VelocityBucket {
  dateKey: string;
  label: string;
  fullDate: string;
  createdCount: number;
  completedCount: number;
  cumulativeCompleted: number;
}

interface PriorityBucket {
  priority: TaskRecord['priority'];
  label: string;
  todo: number;
  in_progress: number;
  completed: number;
  cancelled: number;
  total: number;
  completionRate: number | null;
}

interface AgentWorkloadBucket {
  agentId: string;
  shortName: string;
  fullName: string;
  openTasks: number;
  completedTasks: number;
  totalTasks: number;
  subtasksDone: number;
  subtasksTotal: number;
  subtaskRate: number | null;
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

interface CustomTooltipPayloadItem {
  payload?: VelocityBucket | PriorityBucket | AgentWorkloadBucket;
}

function TaskChartTooltip({
  active,
  payload,
  mode,
}: {
  active?: boolean;
  payload?: ReadonlyArray<CustomTooltipPayloadItem>;
  mode: TaskChartMode;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  if (mode === 'velocity' && 'fullDate' in row) {
    const d = row as VelocityBucket;
    return (
      <div className="rounded-lg border border-cyan-500/35 bg-[#02060D]/95 px-3 py-2.5 shadow-xl text-xs space-y-1.5 min-w-[185px]">
        <div className="font-medium text-slate-100 border-b border-cyan-500/15 pb-1">
          {d.fullDate}
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-cyan-300">Created</span>
          <span className="font-mono tabular-nums text-cyan-100">{d.createdCount}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-emerald-300">Completed</span>
          <span className="font-mono tabular-nums text-emerald-200">{d.completedCount}</span>
        </div>
        <div className="flex items-center justify-between gap-4 pt-0.5 border-t border-cyan-500/10">
          <span className="text-amber-300">Cumulative Done</span>
          <span className="font-mono tabular-nums text-amber-200">{d.cumulativeCompleted}</span>
        </div>
      </div>
    );
  }

  if (mode === 'priority' && 'todo' in row) {
    const p = row as PriorityBucket;
    return (
      <div className="rounded-lg border border-cyan-500/35 bg-[#02060D]/95 px-3 py-2.5 shadow-xl text-xs space-y-1.5 min-w-[185px]">
        <div className="font-medium text-slate-100 border-b border-cyan-500/15 pb-1">
          {p.label} Priority ({p.total})
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-cyan-300">To Do</span>
          <span className="font-mono tabular-nums text-slate-100">{p.todo}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-amber-300">In Progress</span>
          <span className="font-mono tabular-nums text-slate-100">{p.in_progress}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-emerald-300">Completed</span>
          <span className="font-mono tabular-nums text-emerald-200">{p.completed}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-400">Cancelled</span>
          <span className="font-mono tabular-nums text-slate-300">{p.cancelled}</span>
        </div>
        <div className="flex items-center justify-between gap-4 pt-0.5 border-t border-cyan-500/10">
          <span className="text-emerald-300">Completion Rate</span>
          <span className="font-mono tabular-nums text-emerald-200">
            {p.completionRate !== null ? `${p.completionRate}%` : 'N/A'}
          </span>
        </div>
      </div>
    );
  }

  if (mode === 'agents' && 'fullName' in row) {
    const a = row as AgentWorkloadBucket;
    return (
      <div className="rounded-lg border border-cyan-500/35 bg-[#02060D]/95 px-3 py-2.5 shadow-xl text-xs space-y-1.5 min-w-[195px]">
        <div className="font-medium text-slate-100 border-b border-cyan-500/15 pb-1">
          {a.fullName}
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-cyan-300">Open Tasks</span>
          <span className="font-mono tabular-nums text-slate-100">{a.openTasks}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-emerald-300">Completed Tasks</span>
          <span className="font-mono tabular-nums text-emerald-200">{a.completedTasks}</span>
        </div>
        <div className="flex items-center justify-between gap-4 pt-0.5 border-t border-cyan-500/10">
          <span className="text-amber-300">Checklist Steps</span>
          <span className="font-mono tabular-nums text-amber-200">
            {a.subtasksTotal > 0 ? `${a.subtasksDone}/${a.subtasksTotal} (${a.subtaskRate}%)` : 'No steps'}
          </span>
        </div>
      </div>
    );
  }

  return null;
}

export function TaskAnalyticsChartWidget({ tasks }: TaskAnalyticsChartWidgetProps) {
  const hudViewMode = useJarvisStore((s) => s.hudViewMode);
  const isWireframe = hudViewMode === 'wireframe';

  const [mode, setMode] = useState<TaskChartMode>('velocity');
  const [windowDays, setWindowDays] = useState<VelocityWindowDays>(7);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(COLLAPSE_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const toggleCollapse = () => {
    playStarkCue('nav');
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(COLLAPSE_STORAGE_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const {
    velocityBuckets,
    priorityBuckets,
    agentBuckets,
    completionRate,
    completedInWindow,
    velocityPerDay,
    subtaskDoneTotal,
    subtaskAllTotal,
    subtaskPercent,
    overdueCount,
    recurringCount,
  } = useMemo(() => {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const todayIso = toLocalDateKey(todayStart);
    const windowStartMs = todayStart.getTime() - (windowDays - 1) * 24 * 60 * 60 * 1000;

    // 1. Velocity Calendar Buckets
    const dayMap = new Map<string, VelocityBucket>();
    const orderedKeys: string[] = [];

    for (let offset = windowDays - 1; offset >= 0; offset -= 1) {
      const d = new Date(todayStart.getTime() - offset * 24 * 60 * 60 * 1000);
      const key = toLocalDateKey(d);
      orderedKeys.push(key);
      dayMap.set(key, {
        dateKey: key,
        label: d.toLocaleDateString(undefined, {
          month: 'numeric',
          day: 'numeric',
        }),
        fullDate: d.toLocaleDateString(undefined, {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        }),
        createdCount: 0,
        completedCount: 0,
        cumulativeCompleted: 0,
      });
    }

    // 2. Priority x Status Matrix
    const priorityOrder: Array<{ id: TaskRecord['priority']; label: string }> = [
      { id: 'critical', label: 'Critical' },
      { id: 'high', label: 'High' },
      { id: 'medium', label: 'Medium' },
      { id: 'low', label: 'Low' },
    ];
    const priorityMap = new Map<TaskRecord['priority'], PriorityBucket>();
    for (const p of priorityOrder) {
      priorityMap.set(p.id, {
        priority: p.id,
        label: p.label,
        todo: 0,
        in_progress: 0,
        completed: 0,
        cancelled: 0,
        total: 0,
        completionRate: null,
      });
    }

    // 3. Agent Workload Aggregation
    const agentMap = new Map<string, AgentWorkloadBucket>();
    let activeTotal = 0;
    let totalCompleted = 0;
    let completedBeforeWindow = 0;
    let completedInsideWindow = 0;
    let subDone = 0;
    let subTotal = 0;
    let overdue = 0;
    let recurring = 0;

    for (const task of tasks) {
      const createdMs = parseTimestampMs(task.createdAt) || parseTimestampMs(task.updatedAt);
      const updatedMs = parseTimestampMs(task.updatedAt) || createdMs;

      if (createdMs >= windowStartMs) {
        const cKey = toLocalDateKey(new Date(createdMs));
        const b = dayMap.get(cKey);
        if (b) b.createdCount += 1;
      }

      if (task.status === 'completed') {
        totalCompleted += 1;
        const completedMs = updatedMs || Date.now();
        if (completedMs < windowStartMs) {
          completedBeforeWindow += 1;
        } else {
          const uKey = toLocalDateKey(new Date(completedMs));
          const b = dayMap.get(uKey);
          if (b) {
            b.completedCount += 1;
            completedInsideWindow += 1;
          }
        }
      }

      if (task.status !== 'cancelled') {
        activeTotal += 1;
      }

      if (
        (task.status === 'todo' || task.status === 'in_progress') &&
        task.dueAt &&
        /^\d{4}-\d{2}-\d{2}$/.test(task.dueAt.trim()) &&
        task.dueAt.trim() < todayIso
      ) {
        overdue += 1;
      }

      if (task.recurrence && task.recurrence !== 'none') {
        recurring += 1;
      }

      const st = getSubtaskStats(task.subtasks);
      subDone += st.completed;
      subTotal += st.total;

      const pBucket = priorityMap.get(task.priority);
      if (pBucket) {
        pBucket[task.status] += 1;
        pBucket.total += 1;
      }

      const agId = task.agentId || 'personal_assistant';
      const agCatalog = AGENT_CATALOG.find((a) => a.id === agId);
      const fullName = agCatalog ? agCatalog.name : agId.replace(/_/g, ' ');
      const shortName = fullName.replace(/\s+Agent$/i, '').slice(0, 13);

      const agBucket = agentMap.get(agId) || {
        agentId: agId,
        shortName,
        fullName,
        openTasks: 0,
        completedTasks: 0,
        totalTasks: 0,
        subtasksDone: 0,
        subtasksTotal: 0,
        subtaskRate: null,
      };
      if (task.status === 'todo' || task.status === 'in_progress') {
        agBucket.openTasks += 1;
      } else if (task.status === 'completed') {
        agBucket.completedTasks += 1;
      }
      agBucket.totalTasks += 1;
      agBucket.subtasksDone += st.completed;
      agBucket.subtasksTotal += st.total;
      agentMap.set(agId, agBucket);
    }

    let runningCumulative = completedBeforeWindow;
    const computedVelocity: VelocityBucket[] = orderedKeys.map((key) => {
      const b = dayMap.get(key)!;
      runningCumulative += b.completedCount;
      return {
        ...b,
        cumulativeCompleted: runningCumulative,
      };
    });

    const computedPriority: PriorityBucket[] = priorityOrder.map((p) => {
      const b = priorityMap.get(p.id)!;
      const settled = b.todo + b.in_progress + b.completed;
      return {
        ...b,
        completionRate: settled > 0 ? Math.round((b.completed / settled) * 100) : null,
      };
    });

    const computedAgents: AgentWorkloadBucket[] = Array.from(agentMap.values())
      .map((a) => ({
        ...a,
        subtaskRate:
          a.subtasksTotal > 0 ? Math.round((a.subtasksDone / a.subtasksTotal) * 100) : null,
      }))
      .sort((a, b) => b.totalTasks - a.totalTasks)
      .slice(0, 8);

    return {
      velocityBuckets: computedVelocity,
      priorityBuckets: computedPriority,
      agentBuckets: computedAgents,
      completionRate: activeTotal > 0 ? Math.round((totalCompleted / activeTotal) * 100) : null,
      completedInWindow: completedInsideWindow,
      velocityPerDay: Number((completedInsideWindow / windowDays).toFixed(1)),
      subtaskDoneTotal: subDone,
      subtaskAllTotal: subTotal,
      subtaskPercent: subTotal > 0 ? Math.round((subDone / subTotal) * 100) : null,
      overdueCount: overdue,
      recurringCount: recurring,
    };
  }, [tasks, windowDays]);

  return (
    <section className="hud-panel rounded-xl p-4 md:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h2 className="text-sm font-display font-semibold tracking-wider uppercase text-cyan-200 flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-cyan-400" />
            Task Analytics &amp; Completion Velocity
          </h2>
          <p className="text-xs text-slate-400">
            Throughput trajectory, priority completion ratio, and per-agent workload distribution.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {!collapsed && mode === 'velocity' && (
            <div
              role="group"
              aria-label="Velocity timeframe"
              className="flex items-center gap-1 p-0.5 bg-[#02060D] border border-cyan-500/20 rounded-lg"
            >
              {([7, 14] as const).map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => {
                    playStarkCue('nav');
                    setWindowDays(days);
                  }}
                  className={`px-2 py-1 text-[11px] font-mono rounded-md transition-colors whitespace-nowrap ${
                    windowDays === days
                      ? 'bg-cyan-500/20 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {days}D
                </button>
              ))}
            </div>
          )}

          {!collapsed && (
            <div
              role="group"
              aria-label="Task analytics breakdown mode"
              className="flex items-center gap-1 p-1 bg-[#02060D] border border-cyan-500/20 rounded-lg"
            >
              {(
                [
                  { id: 'velocity', label: 'Velocity' },
                  { id: 'priority', label: 'By Priority' },
                  { id: 'agents', label: 'By Agent' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    playStarkCue('nav');
                    setMode(opt.id);
                  }}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    mode === opt.id
                      ? 'bg-cyan-500/20 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={toggleCollapse}
            aria-expanded={!collapsed}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-cyan-500/20 bg-[#02060D] text-slate-300 hover:text-cyan-200 whitespace-nowrap"
          >
            {collapsed ? (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                Show Chart
              </>
            ) : (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                Hide
              </>
            )}
          </button>
        </div>
      </div>

      {!collapsed && (
        <>
          {/* Compact Inline Legend */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
            {mode === 'velocity' && (
              <div className="flex flex-wrap items-center gap-4">
                <span className="inline-flex items-center gap-1.5 text-cyan-300">
                  <span className="w-2.5 h-2.5 rounded-xs bg-cyan-400/80 inline-block" />
                  Created
                </span>
                <span className="inline-flex items-center gap-1.5 text-emerald-300">
                  <span className="w-2.5 h-2.5 rounded-xs bg-emerald-400/80 inline-block" />
                  Completed
                </span>
                <span className="inline-flex items-center gap-1.5 text-amber-300">
                  <span className="w-3 h-0.5 bg-amber-400 inline-block" />
                  Cumulative Done
                </span>
              </div>
            )}
            {mode === 'priority' && (
              <div className="flex flex-wrap items-center gap-4">
                <span className="inline-flex items-center gap-1.5 text-cyan-300">
                  <span className="w-2.5 h-2.5 rounded-xs bg-cyan-400/80 inline-block" />
                  To Do
                </span>
                <span className="inline-flex items-center gap-1.5 text-amber-300">
                  <span className="w-2.5 h-2.5 rounded-xs bg-amber-400/80 inline-block" />
                  In Progress
                </span>
                <span className="inline-flex items-center gap-1.5 text-emerald-300">
                  <span className="w-2.5 h-2.5 rounded-xs bg-emerald-400/80 inline-block" />
                  Completed
                </span>
                <span className="inline-flex items-center gap-1.5 text-emerald-200">
                  <span className="w-3 h-0.5 bg-emerald-300 inline-block" />
                  Completion %
                </span>
              </div>
            )}
            {mode === 'agents' && (
              <div className="flex flex-wrap items-center gap-4">
                <span className="inline-flex items-center gap-1.5 text-cyan-300">
                  <span className="w-2.5 h-2.5 rounded-xs bg-cyan-400/80 inline-block" />
                  Open
                </span>
                <span className="inline-flex items-center gap-1.5 text-emerald-300">
                  <span className="w-2.5 h-2.5 rounded-xs bg-emerald-400/80 inline-block" />
                  Completed
                </span>
                <span className="inline-flex items-center gap-1.5 text-amber-300">
                  <span className="w-3 h-0.5 bg-amber-400 inline-block" />
                  Sub-task %
                </span>
              </div>
            )}
          </div>

          {/* Recharts Visualization */}
          <div className="relative w-full h-[220px] rounded-lg border border-cyan-500/20 bg-[#02060D] p-2.5">
            {tasks.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4 gap-1.5">
                <Activity className="w-5 h-5 text-cyan-400/70" />
                <p className="text-xs font-medium text-slate-200">
                  No tasks logged yet
                </p>
                <p className="text-[11px] text-slate-500 max-w-md">
                  Create tasks or move cards into Completed on the Kanban Board to visualize velocity and breakdown trends.
                </p>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                {mode === 'velocity' ? (
                  <ComposedChart
                    data={velocityBuckets}
                    margin={{ top: 10, right: 12, left: -10, bottom: 2 }}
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
                      yAxisId="daily"
                      allowDecimals={false}
                      tick={{ fill: '#67e8f9', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                      axisLine={{ stroke: 'rgba(56, 189, 248, 0.22)' }}
                      tickLine={false}
                      width={34}
                    />
                    <YAxis
                      yAxisId="cumulative"
                      orientation="right"
                      allowDecimals={false}
                      tick={{ fill: '#fcd34d', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                      axisLine={{ stroke: 'rgba(251, 191, 36, 0.22)' }}
                      tickLine={false}
                      width={34}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(34, 211, 238, 0.06)' }}
                      content={(props) => (
                        <TaskChartTooltip
                          active={props.active}
                          payload={props.payload as ReadonlyArray<CustomTooltipPayloadItem>}
                          mode="velocity"
                        />
                      )}
                    />
                    <Bar
                      yAxisId="daily"
                      dataKey="createdCount"
                      name="Created"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={20}
                      fill={isWireframe ? 'rgba(34, 211, 238, 0.35)' : 'rgba(34, 211, 238, 0.72)'}
                      stroke="#22d3ee"
                      strokeWidth={isWireframe ? 1.2 : 0}
                    />
                    <Bar
                      yAxisId="daily"
                      dataKey="completedCount"
                      name="Completed"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={20}
                      fill={isWireframe ? 'rgba(52, 211, 153, 0.4)' : 'rgba(52, 211, 153, 0.8)'}
                      stroke="#34d399"
                      strokeWidth={isWireframe ? 1.2 : 0}
                    />
                    <Line
                      yAxisId="cumulative"
                      type="monotone"
                      dataKey="cumulativeCompleted"
                      name="Cumulative Done"
                      stroke="#fbbf24"
                      strokeWidth={2.2}
                      dot={{ r: 3, fill: '#02060D', stroke: '#fbbf24', strokeWidth: 2 }}
                      activeDot={{ r: 5, fill: '#fbbf24', stroke: '#02060D', strokeWidth: 2 }}
                    />
                  </ComposedChart>
                ) : mode === 'priority' ? (
                  <ComposedChart
                    data={priorityBuckets}
                    margin={{ top: 10, right: 12, left: -10, bottom: 2 }}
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
                      yAxisId="count"
                      allowDecimals={false}
                      tick={{ fill: '#67e8f9', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                      axisLine={{ stroke: 'rgba(56, 189, 248, 0.22)' }}
                      tickLine={false}
                      width={34}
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
                    <Tooltip
                      cursor={{ fill: 'rgba(34, 211, 238, 0.06)' }}
                      content={(props) => (
                        <TaskChartTooltip
                          active={props.active}
                          payload={props.payload as ReadonlyArray<CustomTooltipPayloadItem>}
                          mode="priority"
                        />
                      )}
                    />
                    <Bar
                      yAxisId="count"
                      dataKey="todo"
                      stackId="status"
                      maxBarSize={38}
                      fill="rgba(34, 211, 238, 0.72)"
                    />
                    <Bar
                      yAxisId="count"
                      dataKey="in_progress"
                      stackId="status"
                      maxBarSize={38}
                      fill="rgba(251, 191, 36, 0.78)"
                    />
                    <Bar
                      yAxisId="count"
                      dataKey="completed"
                      stackId="status"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={38}
                      fill="rgba(52, 211, 153, 0.8)"
                    />
                    <Line
                      yAxisId="rate"
                      type="monotone"
                      dataKey="completionRate"
                      stroke="#6ee7b7"
                      strokeWidth={2.2}
                      connectNulls
                      dot={{ r: 3.5, fill: '#02060D', stroke: '#6ee7b7', strokeWidth: 2 }}
                      activeDot={{ r: 5, fill: '#6ee7b7', stroke: '#02060D', strokeWidth: 2 }}
                    />
                  </ComposedChart>
                ) : (
                  <ComposedChart
                    data={agentBuckets}
                    margin={{ top: 10, right: 12, left: -10, bottom: 2 }}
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
                      yAxisId="count"
                      allowDecimals={false}
                      tick={{ fill: '#67e8f9', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                      axisLine={{ stroke: 'rgba(56, 189, 248, 0.22)' }}
                      tickLine={false}
                      width={34}
                    />
                    <YAxis
                      yAxisId="rate"
                      orientation="right"
                      domain={[0, 100]}
                      ticks={[0, 25, 50, 75, 100]}
                      tick={{ fill: '#fcd34d', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                      axisLine={{ stroke: 'rgba(251, 191, 36, 0.22)' }}
                      tickLine={false}
                      tickFormatter={(v: number) => `${v}%`}
                      width={40}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(34, 211, 238, 0.06)' }}
                      content={(props) => (
                        <TaskChartTooltip
                          active={props.active}
                          payload={props.payload as ReadonlyArray<CustomTooltipPayloadItem>}
                          mode="agents"
                        />
                      )}
                    />
                    <Bar
                      yAxisId="count"
                      dataKey="openTasks"
                      stackId="workload"
                      maxBarSize={36}
                      fill="rgba(34, 211, 238, 0.72)"
                    />
                    <Bar
                      yAxisId="count"
                      dataKey="completedTasks"
                      stackId="workload"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={36}
                      fill="rgba(52, 211, 153, 0.8)"
                    />
                    <Line
                      yAxisId="rate"
                      type="monotone"
                      dataKey="subtaskRate"
                      stroke="#fbbf24"
                      strokeWidth={2.2}
                      connectNulls
                      dot={{ r: 3.5, fill: '#02060D', stroke: '#fbbf24', strokeWidth: 2 }}
                      activeDot={{ r: 5, fill: '#fbbf24', stroke: '#02060D', strokeWidth: 2 }}
                    />
                  </ComposedChart>
                )}
              </ResponsiveContainer>
            )}
          </div>
        </>
      )}

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-1 text-xs border-t border-cyan-500/15">
        <div>
          <div className="text-slate-400 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            Completion Rate
          </div>
          <div className="font-mono tabular-nums text-sm text-emerald-300 mt-0.5">
            {completionRate !== null ? `${completionRate}%` : '--'}
          </div>
        </div>
        <div>
          <div className="text-slate-400">{windowDays}-Day Velocity</div>
          <div className="font-mono tabular-nums text-sm text-cyan-300 mt-0.5">
            {completedInWindow} done ({velocityPerDay}/day)
          </div>
        </div>
        <div>
          <div className="text-slate-400">Checklist Steps</div>
          <div className="font-mono tabular-nums text-sm text-slate-100 mt-0.5">
            {subtaskAllTotal > 0
              ? `${subtaskDoneTotal}/${subtaskAllTotal} (${subtaskPercent}%)`
              : '0 steps'}
          </div>
        </div>
        <div>
          <div className="text-slate-400">Schedule Health</div>
          <div className="font-mono tabular-nums text-sm mt-0.5">
            <span className={overdueCount > 0 ? 'text-amber-300' : 'text-emerald-300'}>
              {overdueCount} overdue
            </span>
            <span className="text-slate-500" aria-hidden="true"> · </span>
            <span className="text-slate-300">{recurringCount} recurring</span>
          </div>
        </div>
      </div>
    </section>
  );
}
