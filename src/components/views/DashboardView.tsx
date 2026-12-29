import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bot,
  Briefcase,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Circle,
  Code2,
  Columns3,
  Cpu,
  Database,
  Globe,
  Globe2,
  LayoutGrid,
  Mail,
  Mic,
  PanelTop,
  Play,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Workflow,
} from 'lucide-react';
import { authedFetch } from '../../lib/apiClient';
import { playStarkCue } from '../../lib/starkSound';
import { getSubtaskStats } from '../../lib/taskTree';
import { AGENT_CATALOG } from '../../server/agents';
import { useJarvisStore } from '../../store/useJarvisStore';
import type {
  AgentId,
  AgentRunRecord,
  AgentSequenceRecord,
  MemoryRecord,
  TaskRecord,
  TelemetrySample,
} from '../../types/jarvis';
import { AgentExecutionMetricsChart } from '../AgentExecutionMetricsChart';
import { AgentPerformanceChartWidget } from '../AgentPerformanceChartWidget';
import { AgentSequenceQuickLaunch } from '../AgentSequenceQuickLaunch';
import { DualSpectrumTelemetry } from '../DualSpectrumTelemetry';
import { JarvisCore3D } from '../JarvisCore3D';
import { LiveFeedWindow } from '../LiveFeedWindow';
import { MiniRadarPreview } from '../MiniRadarPreview';
import { ResourceHealthWidget } from '../ResourceHealthWidget';
import { TelemetryGraphWidget } from '../TelemetryGraphWidget';

interface DashboardViewProps {
  userName: string;
  tasks: TaskRecord[];
  memories: MemoryRecord[];
  agentRuns: AgentRunRecord[];
  agentSequences: AgentSequenceRecord[];
  onQuickCommand: (prompt: string) => Promise<void>;
  onToggleTask: (task: TaskRecord) => Promise<void>;
  onConnectWorkspace: () => Promise<void>;
}

const FEATURED_AGENTS: Array<{
  id: AgentId;
  shortName: string;
  accent: 'emerald' | 'cyan' | 'violet' | 'amber' | 'sky';
  icon: typeof Code2;
}> = [
  { id: 'coding', shortName: 'Coding Agent', accent: 'emerald', icon: Code2 },
  { id: 'research', shortName: 'Research Agent', accent: 'cyan', icon: Search },
  { id: 'personal_assistant', shortName: 'Assistant Agent', accent: 'violet', icon: Sparkles },
  { id: 'email', shortName: 'Email Agent', accent: 'amber', icon: Mail },
  { id: 'business', shortName: 'Business Agent', accent: 'sky', icon: Briefcase },
  { id: 'automation', shortName: 'System Agent', accent: 'emerald', icon: Workflow },
];

const ACCENT_WAVE_COLORS: Record<string, string> = {
  emerald: '#34d399',
  cyan: '#22d3ee',
  violet: '#a78bfa',
  amber: '#fbbf24',
  sky: '#38bdf8',
};

const WAVE_BAR_HEIGHTS = [4, 7, 11, 6, 14, 9, 16, 10, 5, 13, 8, 15, 7, 11, 6, 12, 8, 4];

function createdAtToMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val === 'object') {
    const obj = val as { toMillis?: () => number; seconds?: number };
    if (typeof obj.toMillis === 'function') return obj.toMillis();
    if (typeof obj.seconds === 'number') return obj.seconds * 1000;
  }
  return 0;
}

function RadialGauge({
  label,
  value,
  strokeColor,
}: {
  label: string;
  value: number | null;
  strokeColor: string;
}) {
  const clamped = value === null ? 0 : Math.max(0, Math.min(100, value));
  const r = 30;
  const circumference = 2 * Math.PI * r;
  const dashOffset = circumference - (clamped / 100) * circumference;

  return (
    <div className="flex flex-col items-center justify-center">
      <div className="relative w-20 h-20 flex items-center justify-center">
        <svg className="w-20 h-20 -rotate-90" viewBox="0 0 76 76" aria-hidden="true">
          <circle
            cx="38"
            cy="38"
            r={r}
            fill="none"
            stroke="rgba(34, 211, 238, 0.14)"
            strokeWidth="6"
          />
          <circle
            cx="38"
            cy="38"
            r={r}
            fill="none"
            stroke={strokeColor}
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            style={{ transition: 'stroke-dashoffset 450ms ease' }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-[10px] uppercase tracking-wider text-slate-400">{label}</span>
          <span className="text-sm font-mono font-semibold tabular-nums text-slate-100">
            {value === null ? '--' : `${Math.round(clamped)}%`}
          </span>
        </div>
      </div>
    </div>
  );
}

export function DashboardView({
  userName,
  tasks,
  memories,
  agentRuns,
  agentSequences,
  onQuickCommand,
  onToggleTask,
  onConnectWorkspace,
}: DashboardViewProps) {
  const coreState = useJarvisStore((s) => s.coreState);
  const emergencyStop = useJarvisStore((s) => s.emergencyStop);
  const notifications = useJarvisStore((s) => s.notifications);
  const dismissNotification = useJarvisStore((s) => s.dismissNotification);
  const workspaceAuthorized = useJarvisStore((s) => s.workspaceAuthorized);
  const wsConnected = useJarvisStore((s) => s.wsConnected);
  const setActiveScreen = useJarvisStore((s) => s.setActiveScreen);
  const setSelectedAgentId = useJarvisStore((s) => s.setSelectedAgentId);
  const wakeEnabled = useJarvisStore((s) => s.wakeEnabled);
  const wakeStatusText = useJarvisStore((s) => s.wakeStatusText);
  const setWakeEnabled = useJarvisStore((s) => s.setWakeEnabled);
  const audioLevel = useJarvisStore((s) => s.audioLevel);

type DashboardTab = 'telemetry' | 'analytics' | 'feed';
type DashboardLayout = 'console' | 'bento' | 'classic';
const DASHBOARD_TAB_KEY = 'jarvis_dashboard_workspace_tab';
const DASHBOARD_LAYOUT_KEY = 'jarvis_dashboard_layout_v1';

  const [commandInput, setCommandInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [timelineFilter, setTimelineFilter] = useState<'open' | 'all'>('open');
  const [telemetry, setTelemetry] = useState<TelemetrySample | null>(null);
  const [layoutMode, setLayoutMode] = useState<DashboardLayout>(() => {
    try {
      const saved = localStorage.getItem(DASHBOARD_LAYOUT_KEY);
      if (saved === 'console' || saved === 'bento' || saved === 'classic') return saved;
    } catch {
      // ignore
    }
    return 'console';
  });
  const [activeTab, setActiveTab] = useState<DashboardTab>(() => {
    try {
      const saved = localStorage.getItem(DASHBOARD_TAB_KEY);
      if (saved === 'analytics' || saved === 'feed') return saved;
    } catch {
      // ignore
    }
    return 'telemetry';
  });
  const telemetrySectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(DASHBOARD_TAB_KEY, activeTab);
    } catch {
      // ignore
    }
  }, [activeTab]);

  useEffect(() => {
    try {
      localStorage.setItem(DASHBOARD_LAYOUT_KEY, layoutMode);
    } catch {
      // ignore
    }
  }, [layoutMode]);

  useEffect(() => {
    let cancelled = false;
    const pull = async () => {
      try {
        const sample = await authedFetch<TelemetrySample>('/api/system/telemetry');
        if (
          !cancelled &&
          sample &&
          typeof sample.cpuPercent === 'number' &&
          Number.isFinite(sample.cpuPercent) &&
          typeof sample.neuralPercent === 'number' &&
          Number.isFinite(sample.neuralPercent) &&
          typeof sample.loadAvg1m === 'number' &&
          Number.isFinite(sample.loadAvg1m)
        ) {
          setTelemetry(sample);
        }
      } catch {
        // Keep last sample if transient failure
      }
    };
    void pull();
    const id = window.setInterval(() => {
      void pull();
    }, 2500);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [agentRuns.length, emergencyStop]);

  const openTasks = tasks.filter((t) => t.status === 'todo' || t.status === 'in_progress');
  const displayedTasks = (timelineFilter === 'open' ? openTasks : tasks).slice(0, 4);
  const shortTermCount = memories.filter((m) => m.layer === 'short_term').length;
  const longTermCount = memories.filter((m) => m.layer === 'long_term').length;
  const knowledgeCount = memories.filter((m) => m.layer === 'knowledge').length;
  const runningAgentCount = agentRuns.filter((r) => r.status === 'running').length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = commandInput.trim();
    if (!trimmed || submitting || emergencyStop) return;
    playStarkCue('activate');
    setSubmitting(true);
    try {
      setCommandInput('');
      await onQuickCommand(trimmed);
    } finally {
      setSubmitting(false);
    }
  };

  const runDirectPrompt = async (prompt: string) => {
    if (submitting || emergencyStop) return;
    playStarkCue('activate');
    setSubmitting(true);
    try {
      await onQuickCommand(prompt);
    } finally {
      setSubmitting(false);
    }
  };

  // Build real Live Intelligence Feed items from notifications, open tasks, and recent agent runs
  const feedItems: Array<{
    id: string;
    tag: 'INFO' | 'WARN' | 'TASK' | 'RUN';
    title: string;
    subtitle: string;
    actionLabel?: string;
    onAction?: () => void;
  }> = [];

  for (const n of notifications.slice(0, 2)) {
    feedItems.push({
      id: n.id,
      tag: n.level === 'warning' || n.level === 'error' ? 'WARN' : 'INFO',
      title: n.title,
      subtitle: n.message,
      actionLabel: 'Dismiss',
      onAction: () => dismissNotification(n.id),
    });
  }

  const highPriorityTasks = openTasks.filter((t) => t.priority === 'high');
  if (highPriorityTasks.length > 0) {
    feedItems.push({
      id: 'feed-high-tasks',
      tag: 'WARN',
      title: `${highPriorityTasks.length} high-priority task${highPriorityTasks.length > 1 ? 's' : ''} open`,
      subtitle: highPriorityTasks[0].title,
      actionLabel: 'View Tasks',
      onAction: () => {
        playStarkCue('nav');
        setActiveScreen('tasks');
      },
    });
  }

  for (const run of agentRuns.slice(0, 3)) {
    feedItems.push({
      id: `feed-run-${run.id}`,
      tag: 'RUN',
      title: `${run.agentName} · ${run.status}`,
      subtitle: run.intent,
      actionLabel: `${run.durationMs}ms`,
      onAction: () => {
        playStarkCue('nav');
        setActiveScreen('agents');
      },
    });
  }

  const commandForm = (compact = false) => (
    <form
      onSubmit={handleSubmit}
      className={compact ? 'space-y-2' : 'hud-panel rounded-xl p-3 space-y-2'}
    >
      <div className="flex flex-col sm:flex-row gap-2">
        <input
          type="text"
          value={commandInput}
          onChange={(e) => setCommandInput(e.target.value)}
          disabled={emergencyStop || submitting}
          placeholder="Ask or command J.A.R.V.I.S..."
          className="flex-1 bg-[#02060D] border border-cyan-500/25 rounded-lg px-3.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
        />
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="submit"
            disabled={emergencyStop || submitting || !commandInput.trim()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold bg-cyan-500 text-slate-950 rounded-lg hover:bg-cyan-400 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            {submitting ? 'Routing...' : 'Run'}
          </button>
          <button
            type="button"
            disabled={emergencyStop}
            onClick={() => {
              playStarkCue(wakeEnabled ? 'nav' : 'activate');
              setWakeEnabled(!wakeEnabled);
            }}
            className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              wakeEnabled
                ? 'bg-cyan-500/20 border-cyan-400/55 text-cyan-200 hover:bg-cyan-500/30'
                : 'border-cyan-500/25 bg-[#02060D] text-slate-300 hover:bg-cyan-500/10'
            } disabled:opacity-45`}
          >
            {wakeEnabled ? 'Wake Armed' : 'Voice Wake'}
          </button>
        </div>
      </div>
      {wakeEnabled && (
        <div className="text-[11px] font-mono text-cyan-300/90">
          Voice Wake · {wakeStatusText}
        </div>
      )}
    </form>
  );

  const missionTimelineCard = (
    <section className="hud-panel rounded-xl p-4 space-y-3 flex-1 flex flex-col justify-between">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-200">
          Mission Timeline
        </h2>
        <div className="flex items-center gap-1 p-0.5 rounded-md bg-[#02060D] border border-cyan-500/20">
          <button
            type="button"
            onClick={() => {
              playStarkCue('nav');
              setTimelineFilter('open');
            }}
            className={`px-2 py-0.5 text-[11px] rounded transition-colors ${
              timelineFilter === 'open'
                ? 'bg-cyan-500/20 text-cyan-200'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Open
          </button>
          <button
            type="button"
            onClick={() => {
              playStarkCue('nav');
              setTimelineFilter('all');
            }}
            className={`px-2 py-0.5 text-[11px] rounded transition-colors ${
              timelineFilter === 'all'
                ? 'bg-cyan-500/20 text-cyan-200'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            All
          </button>
        </div>
      </div>

      {displayedTasks.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center py-4 space-y-1.5">
          <CheckCircle2 className="w-5 h-5 text-emerald-400/75" />
          <p className="text-xs text-slate-400">
            No open tasks. Open Kanban Board to add missions.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5 flex-1">
          {displayedTasks.map((task) => {
            const done = task.status === 'completed';
            const subStats = getSubtaskStats(task.subtasks);
            const barWidth = done
              ? '100%'
              : subStats.total > 0
                ? `${Math.max(8, subStats.percent)}%`
                : task.priority === 'high' || task.priority === 'critical'
                  ? '78%'
                  : '52%';
            const barColor = done
              ? 'bg-emerald-400'
              : task.priority === 'high' || task.priority === 'critical'
                ? 'bg-amber-400'
                : 'bg-cyan-400';

            return (
              <div key={task.id} className="flex items-center gap-2.5 text-xs">
                <button
                  type="button"
                  onClick={() => void onToggleTask(task)}
                  aria-label={`Toggle ${task.title}`}
                  className="text-slate-400 hover:text-cyan-300 shrink-0"
                >
                  {done ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <Circle className="w-4 h-4" />
                  )}
                </button>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`truncate font-medium ${
                        done ? 'line-through text-slate-500' : 'text-slate-200'
                      }`}
                    >
                      {task.title}
                    </span>
                    <span className="text-[10px] font-mono tabular-nums text-slate-400 shrink-0">
                      {done
                        ? 'Done'
                        : subStats.total > 0
                          ? `${subStats.completed}/${subStats.total}`
                          : task.priority}
                    </span>
                  </div>
                  <div className="h-1 w-full rounded-full bg-slate-800/90 overflow-hidden">
                    <div className={`h-full ${barColor}`} style={{ width: barWidth }} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="pt-1 border-t border-cyan-500/15 flex items-center justify-between">
        <span className="text-[11px] font-mono tabular-nums text-slate-500">
          {openTasks.length} open
        </span>
        <button
          type="button"
          onClick={() => {
            playStarkCue('nav');
            setActiveScreen('tasks');
          }}
          className="text-xs text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1 whitespace-nowrap"
        >
          Kanban &amp; Analytics <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </section>
  );

  const agentsListCard = (variant: 'grid' | 'list' = 'grid') => (
    <section className="hud-panel rounded-xl p-4 space-y-2.5 flex-1 flex flex-col justify-between">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-200 flex items-center gap-1.5">
          <Bot className="w-3.5 h-3.5 text-cyan-400" />
          Agents ({runningAgentCount > 0 ? `${runningAgentCount} active` : AGENT_CATALOG.length})
        </h2>
        <button
          type="button"
          onClick={() => {
            playStarkCue('nav');
            setActiveScreen('agents');
          }}
          className="text-xs text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-0.5 whitespace-nowrap"
        >
          Directory <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {variant === 'list' ? (
        <div className="divide-y divide-cyan-500/15 flex-1">
          {FEATURED_AGENTS.map((agent) => {
            const Icon = agent.icon;
            const latestRun = agentRuns.find((r) => r.agentId === agent.id);
            const isRunning = latestRun?.status === 'running';
            const isRecent =
              Boolean(latestRun) &&
              Date.now() - createdAtToMs(latestRun?.createdAt) < 15 * 60_000;
            const statusLabel = isRunning ? 'Active' : isRecent ? 'Ready' : 'Standby';
            const strokeColor = ACCENT_WAVE_COLORS[agent.accent];

            return (
              <button
                key={agent.id}
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setSelectedAgentId(agent.id);
                  setActiveScreen('agents');
                }}
                className="w-full py-2.5 px-1.5 flex items-center justify-between gap-3 text-left hover:bg-cyan-500/5 transition-colors group"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 text-cyan-300 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-100 truncate group-hover:text-cyan-200">
                      {agent.shortName}
                    </div>
                    <div
                      className={`text-[10px] font-mono ${
                        isRunning || isRecent ? 'text-emerald-400' : 'text-amber-300/85'
                      }`}
                    >
                      {statusLabel}
                      {latestRun ? ` · ${latestRun.durationMs}ms` : ''}
                    </div>
                  </div>
                </div>
                <div className="flex items-end gap-[1.5px] h-3 shrink-0" aria-hidden="true">
                  {WAVE_BAR_HEIGHTS.slice(0, 7).map((h, i) => (
                    <span
                      key={i}
                      className="w-[2px] rounded-xs"
                      style={{
                        height: `${Math.max(25, Math.round((h / 16) * 100))}%`,
                        backgroundColor: strokeColor,
                        opacity: isRunning || isRecent ? 0.9 : 0.4,
                      }}
                    />
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2 flex-1">
          {FEATURED_AGENTS.map((agent) => {
            const Icon = agent.icon;
            const latestRun = agentRuns.find((r) => r.agentId === agent.id);
            const isRunning = latestRun?.status === 'running';
            const isRecent =
              Boolean(latestRun) &&
              Date.now() - createdAtToMs(latestRun?.createdAt) < 15 * 60_000;
            const statusLabel = isRunning ? 'Active' : isRecent ? 'Ready' : 'Standby';
            const strokeColor = ACCENT_WAVE_COLORS[agent.accent];

            return (
              <button
                key={agent.id}
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setSelectedAgentId(agent.id);
                  setActiveScreen('agents');
                }}
                className={`hud-tile rounded-lg p-2.5 text-left flex flex-col justify-between gap-1.5 group ${
                  isRunning || isRecent ? 'hud-tile-active' : ''
                }`}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <Icon className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                  <span className="text-[11px] font-medium text-slate-100 truncate group-hover:text-cyan-200">
                    {agent.shortName.replace(' Agent', '')}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-[10px] font-mono ${
                      isRunning || isRecent ? 'text-emerald-400' : 'text-amber-300/85'
                    }`}
                  >
                    {statusLabel}
                  </span>
                  <div className="flex items-end gap-[1.5px] h-3" aria-hidden="true">
                    {WAVE_BAR_HEIGHTS.slice(0, 7).map((h, i) => (
                      <span
                        key={i}
                        className="w-[2px] rounded-xs"
                        style={{
                          height: `${Math.max(25, Math.round((h / 16) * 100))}%`,
                          backgroundColor: strokeColor,
                          opacity: isRunning || isRecent ? 0.9 : 0.4,
                        }}
                      />
                    ))}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );

  return (
    <div className={emergencyStop ? 'space-y-4' : 'space-y-4 hud-dashboard-active'}>
      {/* Command Center Layout Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 min-w-0">
          <span className="font-display font-semibold text-sm text-slate-100 tracking-wide">
            Command Center
          </span>
          <span aria-hidden="true">·</span>
          <span className="truncate">{userName}</span>
          <span aria-hidden="true">·</span>
          <span
            className={`font-mono tabular-nums ${
              emergencyStop ? 'text-rose-300' : 'text-emerald-300'
            }`}
          >
            {emergencyStop ? 'Halted' : coreState === 'idle' ? 'Optimal' : coreState}
          </span>
        </div>

        <div
          role="group"
          aria-label="Command Center layout"
          className="flex items-center gap-1 p-1 rounded-lg bg-[#02060D] border border-cyan-500/20"
        >
          {(
            [
              { id: 'console', label: 'Console', icon: PanelTop },
              { id: 'bento', label: 'Bento', icon: LayoutGrid },
              { id: 'classic', label: 'Classic', icon: Columns3 },
            ] as const
          ).map((opt) => {
            const Icon = opt.icon;
            const active = layoutMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setLayoutMode(opt.id);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-cyan-500/20 text-cyan-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Dual Animated Signal Spectrum Bar Charts */}
      <DualSpectrumTelemetry
        agentRuns={agentRuns}
        notificationsCount={notifications.length}
        onOpenVoice={() => {
          playStarkCue('nav');
          setActiveScreen('voice');
        }}
        onOpenAgents={() => {
          playStarkCue('nav');
          setActiveScreen('agents');
        }}
      />

      {/* LAYOUT 1: Console (Default — Top Command Strip + 8/4 Asymmetric Split) */}
      {layoutMode === 'console' && (
        <div className="space-y-4">
          <section className="hud-panel rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-slate-300">
                <span>
                  Core{' '}
                  <strong className="text-cyan-300">
                    {telemetry && Number.isFinite(telemetry.neuralPercent)
                      ? `${telemetry.neuralPercent.toFixed(0)}%`
                      : '--'}
                  </strong>
                </span>
                <span aria-hidden="true" className="text-slate-600">
                  ·
                </span>
                <button
                  type="button"
                  onClick={() => setActiveScreen('memory')}
                  className="hover:text-cyan-200 transition-colors"
                >
                  Memory <strong className="text-cyan-300">{memories.length}</strong>
                </button>
                <span aria-hidden="true" className="text-slate-600">
                  ·
                </span>
                <button
                  type="button"
                  onClick={() => setActiveScreen('tasks')}
                  className="hover:text-cyan-200 transition-colors"
                >
                  Open Tasks <strong className="text-amber-300">{openTasks.length}</strong>
                </button>
                <span aria-hidden="true" className="text-slate-600">
                  ·
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (workspaceAuthorized) setActiveScreen('integrations');
                    else void onConnectWorkspace();
                  }}
                  className="hover:text-cyan-200 transition-colors"
                >
                  Suite{' '}
                  <strong className={workspaceAuthorized ? 'text-emerald-300' : 'text-amber-300'}>
                    {workspaceAuthorized ? 'Connected' : 'Connect'}
                  </strong>
                </button>
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                Voice: {wakeEnabled ? 'Wake Armed' : 'Standby'}
              </span>
            </div>
            {commandForm(true)}
          </section>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
            {/* Main Left Column (8 cols): Core + Radar pair above Mission Timeline */}
            <div className="xl:col-span-8 flex flex-col gap-4">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-stretch">
                <div className="md:col-span-7 flex flex-col">
                  <JarvisCore3D
                    state={coreState}
                    audioLevel={audioLevel}
                    heroCenterpiece
                    className="flex-1 min-h-[290px]"
                  />
                </div>
                <div className="md:col-span-5 flex flex-col [&>*]:flex-1">
                  <MiniRadarPreview onOpenWindow={() => setActiveScreen('world_monitor')} />
                </div>
              </div>

              {missionTimelineCard}
            </div>

            {/* Right Rail (4 cols): Compact System Gauges + Clean Agents List */}
            <div className="xl:col-span-4 flex flex-col gap-4">
              <section className="hud-panel rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-200">
                    System Load
                  </h2>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400">
                    {telemetry ? `${telemetry.heapUsedMb ?? 0} MB heap` : '--'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <RadialGauge
                    label="CPU"
                    value={telemetry ? telemetry.cpuPercent : null}
                    strokeColor="#22d3ee"
                  />
                  <RadialGauge
                    label="RAM"
                    value={telemetry ? telemetry.memoryPercent : null}
                    strokeColor="#38bdf8"
                  />
                  <RadialGauge
                    label="Neural"
                    value={telemetry ? telemetry.neuralPercent : null}
                    strokeColor="#fbbf24"
                  />
                </div>
              </section>

              {agentsListCard('list')}
            </div>
          </div>
        </div>
      )}

      {/* LAYOUT 2: Bento Grid (Balanced 7/5 Top + 4/4/4 Bottom) */}
      {layoutMode === 'bento' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
            <section className="xl:col-span-7 flex flex-col gap-3">
              <JarvisCore3D
                state={coreState}
                audioLevel={audioLevel}
                heroCenterpiece
                className="flex-1 min-h-[320px]"
              />
              {commandForm(false)}
            </section>

            <div className="xl:col-span-5 flex flex-col gap-4">
              <section className="hud-panel rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-200">
                    Live Telemetry
                  </h2>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400">
                    Load {telemetry && Number.isFinite(telemetry.loadAvg1m) ? telemetry.loadAvg1m.toFixed(2) : '--'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <RadialGauge
                    label="CPU"
                    value={telemetry ? telemetry.cpuPercent : null}
                    strokeColor="#22d3ee"
                  />
                  <RadialGauge
                    label="RAM"
                    value={telemetry ? telemetry.memoryPercent : null}
                    strokeColor="#38bdf8"
                  />
                  <RadialGauge
                    label="Neural"
                    value={telemetry ? telemetry.neuralPercent : null}
                    strokeColor="#fbbf24"
                  />
                </div>
              </section>

              <section className="hud-panel rounded-xl p-4 flex-1 flex flex-col justify-between gap-3">
                <h2 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-200">
                  Quick Launch
                </h2>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveScreen('tasks')}
                    className="hud-tile rounded-lg px-3 py-2.5 text-left text-xs font-medium text-slate-200 hover:text-cyan-200 flex items-center gap-2"
                  >
                    <Plus className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    <span>Tasks ({openTasks.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveScreen('memory')}
                    className="hud-tile rounded-lg px-3 py-2.5 text-left text-xs font-medium text-slate-200 hover:text-cyan-200 flex items-center gap-2"
                  >
                    <Database className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span>Memory ({memories.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveScreen('voice')}
                    className="hud-tile rounded-lg px-3 py-2.5 text-left text-xs font-medium text-slate-200 hover:text-cyan-200 flex items-center gap-2"
                  >
                    <Mic className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>Voice Studio</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (workspaceAuthorized) setActiveScreen('integrations');
                      else void onConnectWorkspace();
                    }}
                    className="hud-tile rounded-lg px-3 py-2.5 text-left text-xs font-medium text-slate-200 hover:text-cyan-200 flex items-center gap-2"
                  >
                    <Globe className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>{workspaceAuthorized ? 'Workspace' : 'Connect Suite'}</span>
                  </button>
                </div>
              </section>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
            <div className="flex flex-col [&>*]:flex-1">
              <MiniRadarPreview onOpenWindow={() => setActiveScreen('world_monitor')} />
            </div>
            <div className="flex flex-col">{missionTimelineCard}</div>
            <div className="flex flex-col">{agentsListCard('grid')}</div>
          </div>
        </div>
      )}

      {/* LAYOUT 3: Classic Spatial (3-Wing Symmetric Cockpit) */}
      {layoutMode === 'classic' && (
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* Left Wing: System Telemetry Overview + Active Agents */}
        <div className="xl:col-span-3 flex flex-col gap-4">
          <section className="hud-panel rounded-xl p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-200">
                Core Overview
              </h2>
              <span className="text-[11px] font-mono text-slate-400 truncate max-w-[110px]">
                {userName}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="hud-tile hud-tile-active rounded-lg px-2.5 py-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400 flex items-center gap-1">
                    <Cpu className="w-3 h-3 text-cyan-400" />
                    Core
                  </span>
                  <span className="font-mono tabular-nums text-cyan-300">
                    {telemetry && Number.isFinite(telemetry.neuralPercent)
                      ? `${telemetry.neuralPercent.toFixed(0)}%`
                      : '--'}
                  </span>
                </div>
                <div className="text-[11px] font-mono text-emerald-400 capitalize truncate mt-0.5">
                  {emergencyStop ? 'Halted' : coreState === 'idle' ? 'Optimal' : coreState}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setActiveScreen('memory');
                }}
                className="hud-tile rounded-lg px-2.5 py-2 text-left"
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400 flex items-center gap-1">
                    <Database className="w-3 h-3 text-sky-400" />
                    Memory
                  </span>
                  <ChevronRight className="w-3 h-3 text-slate-500" />
                </div>
                <div className="text-[11px] font-mono tabular-nums text-cyan-300 truncate mt-0.5">
                  {memories.length} Stored
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setActiveScreen('voice');
                }}
                className="hud-tile rounded-lg px-2.5 py-2 text-left"
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400 flex items-center gap-1">
                    <Mic className="w-3 h-3 text-emerald-400" />
                    Voice
                  </span>
                  <ChevronRight className="w-3 h-3 text-slate-500" />
                </div>
                <div className="text-[11px] font-mono text-emerald-300 truncate mt-0.5">
                  {wakeEnabled ? 'Wake Armed' : 'Standby'}
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  if (workspaceAuthorized) {
                    setActiveScreen('integrations');
                  } else {
                    void onConnectWorkspace();
                  }
                }}
                className="hud-tile rounded-lg px-2.5 py-2 text-left"
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400 flex items-center gap-1">
                    <Globe className="w-3 h-3 text-amber-400" />
                    Suite
                  </span>
                  <ChevronRight className="w-3 h-3 text-slate-500" />
                </div>
                <div
                  className={`text-[11px] font-mono truncate mt-0.5 ${
                    workspaceAuthorized ? 'text-amber-300' : 'text-cyan-300'
                  }`}
                >
                  {workspaceAuthorized ? 'Connected' : 'Authorize'}
                </div>
              </button>
            </div>
          </section>

          <section className="hud-panel rounded-xl p-4 space-y-2.5 flex-1 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-200 flex items-center gap-1.5">
                <Bot className="w-3.5 h-3.5 text-cyan-400" />
                Agents ({runningAgentCount > 0 ? `${runningAgentCount} active` : AGENT_CATALOG.length})
              </h2>
              <button
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setActiveScreen('agents');
                }}
                className="text-xs text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-0.5 whitespace-nowrap"
              >
                Directory <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 flex-1">
              {FEATURED_AGENTS.map((agent) => {
                const Icon = agent.icon;
                const latestRun = agentRuns.find((r) => r.agentId === agent.id);
                const isRunning = latestRun?.status === 'running';
                const isRecent =
                  Boolean(latestRun) &&
                  Date.now() - createdAtToMs(latestRun?.createdAt) < 15 * 60_000;
                const statusLabel = isRunning ? 'Active' : isRecent ? 'Ready' : 'Standby';
                const strokeColor = ACCENT_WAVE_COLORS[agent.accent];

                return (
                  <button
                    key={agent.id}
                    type="button"
                    onClick={() => {
                      playStarkCue('nav');
                      setSelectedAgentId(agent.id);
                      setActiveScreen('agents');
                    }}
                    className={`hud-tile rounded-lg p-2.5 text-left flex flex-col justify-between gap-1.5 group ${
                      isRunning || isRecent ? 'hud-tile-active' : ''
                    }`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Icon className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                      <span className="text-[11px] font-medium text-slate-100 truncate group-hover:text-cyan-200">
                        {agent.shortName.replace(' Agent', '')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-[10px] font-mono ${
                          isRunning || isRecent ? 'text-emerald-400' : 'text-amber-300/85'
                        }`}
                      >
                        {statusLabel}
                      </span>
                      <div className="flex items-end gap-[1.5px] h-3" aria-hidden="true">
                        {WAVE_BAR_HEIGHTS.slice(0, 7).map((h, i) => (
                          <span
                            key={i}
                            className="w-[2px] rounded-xs"
                            style={{
                              height: `${Math.max(25, Math.round((h / 16) * 100))}%`,
                              backgroundColor: strokeColor,
                              opacity: isRunning || isRecent ? 0.9 : 0.4,
                            }}
                          />
                        ))}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        {/* CENTER STAGE: J.A.R.V.I.S Core ONLY + Centered Directive Console */}
        <section className="xl:col-span-6 flex flex-col gap-3">
          <JarvisCore3D
            state={coreState}
            audioLevel={audioLevel}
            heroCenterpiece
            className="flex-1 min-h-[380px] xl:min-h-[430px]"
          />

          <form onSubmit={handleSubmit} className="hud-panel rounded-xl p-3 space-y-2">
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={commandInput}
                onChange={(e) => setCommandInput(e.target.value)}
                disabled={emergencyStop || submitting}
                placeholder="Command J.A.R.V.I.S directly from the center core..."
                className="flex-1 bg-[#02060D] border border-cyan-500/25 rounded-lg px-3.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
              />
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="submit"
                  disabled={emergencyStop || submitting || !commandInput.trim()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold bg-cyan-500 text-slate-950 rounded-lg hover:bg-cyan-400 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  {submitting ? 'Routing...' : 'Execute'}
                </button>
                <button
                  type="button"
                  disabled={emergencyStop}
                  onClick={() => {
                    playStarkCue(wakeEnabled ? 'nav' : 'activate');
                    setWakeEnabled(!wakeEnabled);
                  }}
                  className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    wakeEnabled
                      ? 'bg-cyan-500/20 border-cyan-400/55 text-cyan-200 hover:bg-cyan-500/30'
                      : 'border-cyan-500/25 bg-[#02060D] text-slate-300 hover:bg-cyan-500/10'
                  } disabled:opacity-45`}
                >
                  {wakeEnabled ? 'Wake Armed' : 'Voice Wake'}
                </button>
              </div>
            </div>
            {wakeEnabled && (
              <div className="text-[11px] font-mono text-cyan-300/90">
                Voice Wake · {wakeStatusText}
              </div>
            )}
          </form>
        </section>

        {/* Right Wing: World Monitor & Radar Window Launcher + Mission Timeline */}
        <div className="xl:col-span-3 flex flex-col gap-4">
          <MiniRadarPreview onOpenWindow={() => setActiveScreen('world_monitor')} />

          <section className="hud-panel rounded-xl p-4 space-y-3 flex-1 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-200">
                Mission Timeline
              </h2>
              <div className="flex items-center gap-1 p-0.5 rounded-md bg-[#02060D] border border-cyan-500/20">
                <button
                  type="button"
                  onClick={() => {
                    playStarkCue('nav');
                    setTimelineFilter('open');
                  }}
                  className={`px-2 py-0.5 text-[11px] rounded transition-colors ${
                    timelineFilter === 'open'
                      ? 'bg-cyan-500/20 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Open
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playStarkCue('nav');
                    setTimelineFilter('all');
                  }}
                  className={`px-2 py-0.5 text-[11px] rounded transition-colors ${
                    timelineFilter === 'all'
                      ? 'bg-cyan-500/20 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  All
                </button>
              </div>
            </div>

            {displayedTasks.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-4 space-y-1.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-400/75" />
                <p className="text-xs text-slate-400">
                  No open tasks. Open Kanban Board to add missions.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5 flex-1">
                {displayedTasks.map((task) => {
                  const done = task.status === 'completed';
                  const subStats = getSubtaskStats(task.subtasks);
                  const barWidth = done
                    ? '100%'
                    : subStats.total > 0
                      ? `${Math.max(8, subStats.percent)}%`
                      : task.priority === 'high' || task.priority === 'critical'
                        ? '78%'
                        : '52%';
                  const barColor = done
                    ? 'bg-emerald-400'
                    : task.priority === 'high' || task.priority === 'critical'
                      ? 'bg-amber-400'
                      : 'bg-cyan-400';

                  return (
                    <div key={task.id} className="flex items-center gap-2.5 text-xs">
                      <button
                        type="button"
                        onClick={() => void onToggleTask(task)}
                        aria-label={`Toggle ${task.title}`}
                        className="text-slate-400 hover:text-cyan-300 shrink-0"
                      >
                        {done ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        ) : (
                          <Circle className="w-4 h-4" />
                        )}
                      </button>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`truncate font-medium ${
                              done ? 'line-through text-slate-500' : 'text-slate-200'
                            }`}
                          >
                            {task.title}
                          </span>
                          <span className="text-[10px] font-mono tabular-nums text-slate-400 shrink-0">
                            {done
                              ? 'Done'
                              : subStats.total > 0
                                ? `${subStats.completed}/${subStats.total}`
                                : task.priority}
                          </span>
                        </div>
                        <div className="h-1 w-full rounded-full bg-slate-800/90 overflow-hidden">
                          <div className={`h-full ${barColor}`} style={{ width: barWidth }} />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="pt-1 border-t border-cyan-500/15 flex items-center justify-between">
              <span className="text-[11px] font-mono tabular-nums text-slate-500">
                {openTasks.length} open
              </span>
              <button
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setActiveScreen('tasks');
                }}
                className="text-xs text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1 whitespace-nowrap"
              >
                Kanban &amp; Analytics <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </section>
        </div>
      </div>
      )}

      {/* Consolidated Command Center Lower Workspace Tabs */}
      <div className="space-y-4 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-cyan-500/20 pb-2.5">
          <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-lg bg-[#02060D] border border-cyan-500/20">
            {(
              [
                { id: 'telemetry', label: 'System, Feed & Quick Actions' },
                { id: 'analytics', label: 'Sequences & 7-Day Analytics' },
                { id: 'feed', label: 'Live Feed & News Wire' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setActiveTab(tab.id);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  activeTab === tab.id
                    ? 'bg-cyan-500/20 text-cyan-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                playStarkCue('activate');
                setActiveScreen('markets');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-teal-500/35 bg-[#020A0E] text-xs font-medium text-teal-200 hover:border-teal-300/60 transition-colors whitespace-nowrap"
            >
              <TrendingUp className="w-3.5 h-3.5 text-teal-400" />
              Live Markets &amp; Crypto
            </button>
            <button
              type="button"
              onClick={() => {
                playStarkCue('activate');
                setActiveScreen('world_monitor');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-500/30 bg-[#02060D] text-xs font-medium text-cyan-200 hover:border-cyan-300/60 transition-colors whitespace-nowrap"
            >
              <Globe2 className="w-3.5 h-3.5 text-cyan-400" />
              Open World Radar Window
            </button>
            <div className="hidden md:flex items-center gap-2 text-[11px] font-mono text-slate-400">
              <span>⌘K: Voice Bar</span>
              <span aria-hidden="true">·</span>
              <span>?: Shortcuts</span>
            </div>
          </div>
        </div>

        {activeTab === 'telemetry' && (
          <div className="space-y-4">
            {/* System Monitor | Memory Insights | Engines & Workspace */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
              <section className="xl:col-span-4 hud-panel rounded-xl p-4 flex flex-col justify-between space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-200">
                    System Monitor
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      playStarkCue('nav');
                      telemetrySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }}
                    className="text-xs text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    Live D3 Graph <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2 py-2 flex-1 items-center">
                  <RadialGauge
                    label="CPU"
                    value={telemetry ? telemetry.cpuPercent : null}
                    strokeColor="#22d3ee"
                  />
                  <RadialGauge
                    label="RAM"
                    value={telemetry ? telemetry.memoryPercent : null}
                    strokeColor="#38bdf8"
                  />
                  <RadialGauge
                    label="Neural"
                    value={telemetry ? telemetry.neuralPercent : null}
                    strokeColor="#fbbf24"
                  />
                </div>

                <div className="pt-2 border-t border-cyan-500/15 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-400">
                  <span>Heap: {telemetry ? `${telemetry.heapUsedMb ?? 0} MB` : '--'}</span>
                  <span>
                    Load:{' '}
                    {telemetry && Number.isFinite(telemetry.loadAvg1m)
                      ? telemetry.loadAvg1m.toFixed(2)
                      : '--'}
                  </span>
                  <span>Runs: {agentRuns.length}</span>
                </div>
              </section>

              <section className="xl:col-span-4 hud-panel rounded-xl p-4 flex flex-col justify-between space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-200">
                    Memory Insights
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      playStarkCue('nav');
                      setActiveScreen('memory');
                    }}
                    className="text-xs text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    View Memory Map <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-12 gap-3 items-center flex-1">
                  <div className="col-span-7 h-28 rounded-lg border border-cyan-500/15 bg-[#02060D]/80 flex items-center justify-center p-2">
                    <svg className="w-full h-full" viewBox="0 0 200 100" aria-label="Semantic memory constellation">
                      <g stroke="rgba(56, 189, 248, 0.38)" strokeWidth="1">
                        <line x1="22" y1="68" x2="54" y2="38" />
                        <line x1="54" y1="38" x2="88" y2="56" />
                        <line x1="88" y1="56" x2="118" y2="24" />
                        <line x1="118" y1="24" x2="152" y2="48" />
                        <line x1="152" y1="48" x2="180" y2="30" />
                        <line x1="88" y1="56" x2="132" y2="76" />
                        <line x1="132" y1="76" x2="152" y2="48" />
                      </g>
                      {[
                        { x: 22, y: 68, r: 3, c: '#22d3ee' },
                        { x: 54, y: 38, r: 3.5, c: '#67e8f9' },
                        { x: 88, y: 56, r: 4, c: '#fbbf24' },
                        { x: 118, y: 24, r: 3, c: '#22d3ee' },
                        { x: 132, y: 76, r: 3, c: '#38bdf8' },
                        { x: 152, y: 48, r: 4, c: '#67e8f9' },
                        { x: 180, y: 30, r: 3, c: '#fbbf24' },
                      ].map((pt, idx) => (
                        <g key={idx}>
                          <circle cx={pt.x} cy={pt.y} r={pt.r + 3} fill={pt.c} opacity="0.18" />
                          <circle cx={pt.x} cy={pt.y} r={pt.r} fill={pt.c} />
                        </g>
                      ))}
                    </svg>
                  </div>

                  <div className="col-span-5 space-y-2 text-xs">
                    <div>
                      <div className="text-[11px] text-slate-400">Memories</div>
                      <div className="text-base font-mono font-semibold tabular-nums text-cyan-200">
                        {memories.length}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">Short / Long</div>
                      <div className="text-xs font-mono tabular-nums text-slate-200">
                        {shortTermCount} / {longTermCount}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">Knowledge</div>
                      <div className="text-xs font-mono tabular-nums text-amber-300">
                        {knowledgeCount}
                      </div>
                    </div>
                  </div>
                </div>
              </section>

              <section className="xl:col-span-4 hud-panel rounded-xl p-4 flex flex-col justify-between space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-200">
                    Engines &amp; Workspace
                  </h2>
                  <span className="text-[11px] font-mono text-emerald-400">
                    {workspaceAuthorized ? 'All Connected' : 'Core Active'}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 flex-1">
                  {[
                    { name: 'Gemini Core', status: 'Connected', ok: true, target: 'chat' as const },
                    { name: 'Live Search', status: 'Active', ok: true, target: 'research' as const },
                    { name: 'URL Context', status: 'Active', ok: true, target: 'research' as const },
                    { name: 'Node Sandbox', status: 'Armed', ok: true, target: 'agents' as const },
                    {
                      name: 'Gmail API',
                      status: workspaceAuthorized ? 'Connected' : 'Auth Req',
                      ok: workspaceAuthorized,
                      target: 'integrations' as const,
                    },
                    {
                      name: 'Calendar',
                      status: workspaceAuthorized ? 'Connected' : 'Auth Req',
                      ok: workspaceAuthorized,
                      target: 'integrations' as const,
                    },
                    {
                      name: 'Drive & Docs',
                      status: workspaceAuthorized ? 'Connected' : 'Auth Req',
                      ok: workspaceAuthorized,
                      target: 'integrations' as const,
                    },
                    {
                      name: 'Sheets',
                      status: workspaceAuthorized ? 'Connected' : 'Auth Req',
                      ok: workspaceAuthorized,
                      target: 'integrations' as const,
                    },
                    {
                      name: 'Voice Wake',
                      status: wakeEnabled ? 'Armed' : 'Standby',
                      ok: wakeEnabled,
                      target: 'settings' as const,
                    },
                  ].map((item) => (
                    <button
                      key={item.name}
                      type="button"
                      onClick={() => {
                        playStarkCue('nav');
                        if (!item.ok && item.target === 'integrations') {
                          void onConnectWorkspace();
                        } else {
                          setActiveScreen(item.target);
                        }
                      }}
                      className={`hud-tile rounded-lg px-2.5 py-2 text-left flex flex-col justify-between gap-0.5 ${
                        item.ok ? 'hud-tile-active' : ''
                      }`}
                    >
                      <span className="text-[11px] font-medium text-slate-200 truncate">{item.name}</span>
                      <span
                        className={`text-[10px] font-mono truncate ${
                          item.ok ? 'text-emerald-400' : 'text-amber-300/85'
                        }`}
                      >
                        {item.status}
                      </span>
                    </button>
                  ))}
                </div>

                <div className="pt-1 border-t border-cyan-500/15 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      playStarkCue('nav');
                      setActiveScreen('integrations');
                    }}
                    className="text-xs text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    Manage Integrations <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </section>
            </div>

            {/* Live Intelligence Feed + Quick Commands Row */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
              <section className="xl:col-span-6 hud-panel rounded-xl p-4 flex flex-col justify-between space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-200">
                    Live Intelligence Feed
                  </h2>
                  <span
                    className={`text-[10px] font-mono uppercase tracking-wider ${
                      wsConnected ? 'text-emerald-400' : 'text-amber-300'
                    }`}
                  >
                    {wsConnected ? 'Live' : 'Sync'}
                  </span>
                </div>

                {feedItems.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-center py-5 space-y-1.5">
                    <Activity className="w-5 h-5 text-cyan-400/70" />
                    <p className="text-xs text-slate-400 max-w-xs">
                      All intelligence channels are nominal. Run a directive or task to populate live events.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {feedItems.slice(0, 4).map((item) => (
                      <div
                        key={item.id}
                        className="hud-tile rounded-lg p-2.5 flex items-start justify-between gap-2"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="text-xs font-medium text-slate-100 truncate">
                            {item.title}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate">
                            {item.subtitle}
                          </div>
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <span
                            className={`text-[10px] font-mono font-semibold ${
                              item.tag === 'WARN'
                                ? 'text-amber-300'
                                : item.tag === 'RUN'
                                  ? 'text-emerald-300'
                                  : 'text-cyan-300'
                            }`}
                          >
                            {item.tag}
                          </span>
                          {item.actionLabel && item.onAction && (
                            <button
                              type="button"
                              onClick={item.onAction}
                              className="text-[10px] text-cyan-400 hover:text-cyan-200 whitespace-nowrap"
                            >
                              {item.actionLabel}
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="xl:col-span-6 hud-panel rounded-xl p-4 flex flex-col justify-between space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-200">
                    Quick Commands
                  </h2>
                  <button
                    type="button"
                    disabled={emergencyStop || submitting}
                    onClick={() =>
                      void runDirectPrompt(
                        'Deliver a concise executive briefing covering my current tasks, recent agent runs, and calendar priorities for today.',
                      )
                    }
                    className="text-xs text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-50"
                  >
                    Executive Briefing <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      playStarkCue('nav');
                      setActiveScreen('tasks');
                    }}
                    className="hud-tile rounded-lg px-3 py-2.5 text-left text-xs font-medium text-slate-200 hover:text-cyan-200 inline-flex items-center gap-2 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    <span className="truncate">New Task</span>
                  </button>

                  <button
                    type="button"
                    disabled={emergencyStop || submitting}
                    onClick={() =>
                      void runDirectPrompt(
                        'Check my calendar for today and summarize upcoming meetings and open slots.',
                      )
                    }
                    className="hud-tile rounded-lg px-3 py-2.5 text-left text-xs font-medium text-slate-200 hover:text-cyan-200 inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-50"
                  >
                    <Calendar className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span className="truncate">Calendar Today</span>
                  </button>

                  <button
                    type="button"
                    disabled={emergencyStop || submitting}
                    onClick={() =>
                      void runDirectPrompt(
                        'Summarize my recent important emails and highlight anything urgent.',
                      )
                    }
                    className="hud-tile rounded-lg px-3 py-2.5 text-left text-xs font-medium text-slate-200 hover:text-cyan-200 inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-50"
                  >
                    <Mail className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="truncate">Urgent Emails</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      playStarkCue('nav');
                      setActiveScreen('voice');
                    }}
                    className="hud-tile rounded-lg px-3 py-2.5 text-left text-xs font-medium text-slate-200 hover:text-cyan-200 inline-flex items-center gap-2 whitespace-nowrap"
                  >
                    <Mic className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span className="truncate">Voice Studio</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      playStarkCue('nav');
                      setActiveScreen('automation');
                    }}
                    className="hud-tile rounded-lg px-3 py-2.5 text-left text-xs font-medium text-slate-200 hover:text-cyan-200 inline-flex items-center gap-2 whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                    <span className="truncate">Run Workflow</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      playStarkCue('activate');
                      setActiveScreen('world_monitor');
                    }}
                    className="hud-tile rounded-lg px-3 py-2.5 text-left text-xs font-medium text-cyan-200 hover:text-cyan-100 inline-flex items-center gap-2 whitespace-nowrap"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span className="truncate">Sector Radar</span>
                  </button>
                </div>
              </section>
            </div>

            <div ref={telemetrySectionRef} className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
              <div className="xl:col-span-7 flex flex-col [&>section]:flex-1">
                <TelemetryGraphWidget agentRunCount={agentRuns.length} />
              </div>
              <div className="xl:col-span-5 flex flex-col [&>section]:flex-1">
                <ResourceHealthWidget agentRunCount={agentRuns.length} />
              </div>
            </div>

            <AgentExecutionMetricsChart
              agentRuns={agentRuns}
              onOpenAgents={() => setActiveScreen('agents')}
            />
          </div>
        )}

        {activeTab === 'analytics' && (
          <div className="space-y-4">
            <AgentSequenceQuickLaunch sequences={agentSequences} memories={memories} />
            <AgentPerformanceChartWidget agentRuns={agentRuns} />
          </div>
        )}

        {activeTab === 'feed' && (
          <LiveFeedWindow
            tasks={tasks}
            mode="embedded"
            onOpenFullWindow={() => setActiveScreen('live_feed')}
            onAnalyzeNews={onQuickCommand}
          />
        )}
      </div>
    </div>
  );
}
