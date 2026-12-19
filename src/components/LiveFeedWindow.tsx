import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Circle,
  ExternalLink,
  ListTodo,
  Maximize2,
  Newspaper,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { authedFetch } from '../lib/apiClient';
import {
  createTaskRecord,
  deleteTaskRecord,
  updateTaskRecord,
} from '../lib/firestoreService';
import { playStarkCue } from '../lib/starkSound';
import { getSubtaskStats } from '../lib/taskTree';
import { AGENT_CATALOG } from '../server/agents';
import { useJarvisStore } from '../store/useJarvisStore';
import type {
  LiveFeedCategory,
  LiveFeedNewsResponse,
  LiveNewsItem,
  TaskRecord,
} from '../types/jarvis';

interface LiveFeedWindowProps {
  tasks: TaskRecord[];
  mode?: 'embedded' | 'full';
  onOpenFullWindow?: () => void;
  onAnalyzeNews?: (prompt: string) => Promise<void>;
}

const NEWS_CATEGORIES: Array<{ id: LiveFeedCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'world_tech', label: 'World Tech' },
  { id: 'business', label: 'Business' },
  { id: 'startups', label: 'Startups' },
  { id: 'ai_tools', label: 'AI Tools' },
];

const CATEGORY_LABELS: Record<Exclude<LiveFeedCategory, 'all'>, string> = {
  world_tech: 'World Tech',
  business: 'Business',
  startups: 'Startups',
  ai_tools: 'AI Tools & Tech',
};

const CATEGORY_TEXT_COLORS: Record<Exclude<LiveFeedCategory, 'all'>, string> = {
  world_tech: 'text-cyan-300',
  business: 'text-sky-300',
  startups: 'text-amber-300',
  ai_tools: 'text-emerald-300',
};

const STATUS_LABELS: Record<TaskRecord['status'], string> = {
  todo: 'To Do',
  in_progress: 'In Progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

const PRIORITY_TEXT_COLORS: Record<TaskRecord['priority'], string> = {
  low: 'text-slate-400',
  medium: 'text-cyan-300',
  high: 'text-amber-300',
  critical: 'text-red-400',
};

function timestampToMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val === 'object') {
    const obj = val as { toMillis?: () => number; seconds?: number };
    if (typeof obj.toMillis === 'function') return obj.toMillis();
    if (typeof obj.seconds === 'number') return obj.seconds * 1000;
  }
  return 0;
}

function formatRelativeTime(ms: number, nowMs: number): string {
  if (!ms) return 'Just now';
  const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000));
  if (diffSec < 15) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

export function LiveFeedWindow({
  tasks,
  mode = 'embedded',
  onOpenFullWindow,
  onAnalyzeNews,
}: LiveFeedWindowProps) {
  const emergencyStop = useJarvisStore((s) => s.emergencyStop);
  const wsConnected = useJarvisStore((s) => s.wsConnected);
  const pushNotification = useJarvisStore((s) => s.pushNotification);

  // Task monitor state
  const [taskFilter, setTaskFilter] = useState<'all' | 'active' | 'in_progress' | 'completed'>(
    'all',
  );
  const [taskQuery, setTaskQuery] = useState('');
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskPriority, setNewTaskPriority] = useState<TaskRecord['priority']>('medium');
  const [creatingTask, setCreatingTask] = useState(false);
  const [updatingTaskId, setUpdatingTaskId] = useState<string | null>(null);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    title: string;
    description: string;
    dueAt: string;
    agentId: string;
  }>({ title: '', description: '', dueAt: '', agentId: 'personal_assistant' });

  // Trending news state
  const [newsCategory, setNewsCategory] = useState<LiveFeedCategory>('all');
  const [newsQuery, setNewsQuery] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [newsLoading, setNewsLoading] = useState(true);
  const [newsError, setNewsError] = useState('');
  const [newsData, setNewsData] = useState<LiveFeedNewsResponse | null>(null);
  const [creatingFromNewsId, setCreatingFromNewsId] = useState<string | null>(null);
  const [clockMs, setClockMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setClockMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const loadNews = useCallback(
    async (category: LiveFeedCategory, forceRefresh = false) => {
      if (emergencyStop) {
        setNewsLoading(false);
        return;
      }
      setNewsLoading(true);
      setNewsError('');
      try {
        const params = new URLSearchParams({ category });
        if (forceRefresh) params.set('refresh', 'true');
        const res = await authedFetch<LiveFeedNewsResponse>(
          `/api/live-feed/news?${params.toString()}`,
        );
        setNewsData(res);
      } catch (err) {
        setNewsError(
          err instanceof Error ? err.message : 'Unable to fetch trending technology and business news.',
        );
      } finally {
        setNewsLoading(false);
      }
    },
    [emergencyStop],
  );

  useEffect(() => {
    void loadNews(newsCategory, false);
  }, [newsCategory, loadNews]);

  useEffect(() => {
    if (!autoRefresh || emergencyStop) return;
    const id = window.setInterval(() => {
      void loadNews(newsCategory, true);
    }, 180_000);
    return () => window.clearInterval(id);
  }, [autoRefresh, emergencyStop, newsCategory, loadNews]);

  const taskStats = useMemo(() => {
    let todo = 0;
    let inProgress = 0;
    let completed = 0;
    let critical = 0;
    for (const t of tasks) {
      if (t.status === 'todo') todo += 1;
      else if (t.status === 'in_progress') inProgress += 1;
      else if (t.status === 'completed') completed += 1;
      if (t.priority === 'critical' && t.status !== 'completed' && t.status !== 'cancelled') {
        critical += 1;
      }
    }
    return { todo, inProgress, completed, critical, total: tasks.length };
  }, [tasks]);

  const filteredTasks = useMemo(() => {
    const q = taskQuery.trim().toLowerCase();
    return tasks.filter((t) => {
      if (taskFilter === 'active' && t.status !== 'todo' && t.status !== 'in_progress') return false;
      if (taskFilter === 'in_progress' && t.status !== 'in_progress') return false;
      if (taskFilter === 'completed' && t.status !== 'completed') return false;
      if (q) {
        const hay = `${t.title} ${t.description} ${t.agentId}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tasks, taskFilter, taskQuery]);

  const filteredNews = useMemo(() => {
    const items = newsData?.items ?? [];
    const q = newsQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) =>
      `${item.title} ${item.summary} ${item.sourceName} ${item.topicTag}`.toLowerCase().includes(q),
    );
  }, [newsData, newsQuery]);

  const handleQuickAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTaskTitle.trim();
    if (!trimmed || creatingTask) return;
    playStarkCue('confirm');
    setCreatingTask(true);
    try {
      await createTaskRecord({
        title: trimmed,
        description: 'Added from Live Feed task monitor',
        priority: newTaskPriority,
        dueAt: '',
        agentId: 'personal_assistant',
      });
      setNewTaskTitle('');
      pushNotification({
        title: 'Task added to Live Feed',
        message: trimmed,
        level: 'success',
      });
    } catch (err) {
      pushNotification({
        title: 'Failed to create task',
        message: err instanceof Error ? err.message : 'Unable to save task',
        level: 'error',
      });
    } finally {
      setCreatingTask(false);
    }
  };

  const handleStatusChange = async (task: TaskRecord, status: TaskRecord['status']) => {
    if (task.status === status) return;
    playStarkCue('nav');
    setUpdatingTaskId(task.id);
    try {
      await updateTaskRecord(task.id, { status });
    } catch (err) {
      pushNotification({
        title: 'Task update failed',
        message: err instanceof Error ? err.message : 'Unable to update task status',
        level: 'error',
      });
    } finally {
      setUpdatingTaskId(null);
    }
  };

  const handlePriorityChange = async (task: TaskRecord, priority: TaskRecord['priority']) => {
    if (task.priority === priority) return;
    playStarkCue('nav');
    setUpdatingTaskId(task.id);
    try {
      await updateTaskRecord(task.id, { priority });
    } catch (err) {
      pushNotification({
        title: 'Priority update failed',
        message: err instanceof Error ? err.message : 'Unable to update priority',
        level: 'error',
      });
    } finally {
      setUpdatingTaskId(null);
    }
  };

  const startEditingTask = (task: TaskRecord) => {
    setEditingTaskId(task.id);
    setEditDraft({
      title: task.title,
      description: task.description || '',
      dueAt: task.dueAt || '',
      agentId: task.agentId || 'personal_assistant',
    });
  };

  const saveTaskEdit = async (taskId: string) => {
    const cleanTitle = editDraft.title.trim();
    if (!cleanTitle) return;
    playStarkCue('confirm');
    setUpdatingTaskId(taskId);
    try {
      await updateTaskRecord(taskId, {
        title: cleanTitle,
        description: editDraft.description.trim(),
        dueAt: editDraft.dueAt.trim(),
        agentId: editDraft.agentId,
      });
      setEditingTaskId(null);
    } catch (err) {
      pushNotification({
        title: 'Failed to save task changes',
        message: err instanceof Error ? err.message : 'Unable to update task',
        level: 'error',
      });
    } finally {
      setUpdatingTaskId(null);
    }
  };

  const handleTrackNewsAsTask = async (item: LiveNewsItem) => {
    if (creatingFromNewsId) return;
    playStarkCue('confirm');
    setCreatingFromNewsId(item.id);
    try {
      await createTaskRecord({
        title: `Review: ${item.title}`.slice(0, 190),
        description: `${item.summary}${item.url ? `\nSource: ${item.url}` : ''}`,
        priority: item.category === 'ai_tools' || item.category === 'startups' ? 'high' : 'medium',
        dueAt: '',
        agentId: 'research',
      });
      pushNotification({
        title: 'Tracked in Live Tasks',
        message: item.title,
        level: 'success',
      });
    } catch (err) {
      pushNotification({
        title: 'Unable to track story',
        message: err instanceof Error ? err.message : 'Failed to create task from news item',
        level: 'error',
      });
    } finally {
      setCreatingFromNewsId(null);
    }
  };

  const paneScrollClass =
    mode === 'full'
      ? 'flex-1 min-h-0 overflow-y-auto pr-1'
      : 'h-[360px] overflow-y-auto pr-1';

  return (
    <section
      aria-label="Live Feed"
      className={`hud-panel rounded-xl overflow-hidden flex flex-col ${
        mode === 'full' ? 'lg:h-[calc(100vh-8.5rem)] min-h-[620px]' : ''
      }`}
    >
      {/* Window Frame Header */}
      <div className="px-4 py-3 border-b border-cyan-500/20 bg-[#020813]/90 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <h2 className="text-sm font-display font-semibold tracking-wider uppercase text-cyan-200 whitespace-nowrap">
            Live Feed
          </h2>
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums text-slate-400">
            <span className={wsConnected ? 'text-emerald-400' : 'text-amber-300'}>
              {wsConnected ? 'Task Stream Live' : 'Task Sync Active'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{taskStats.todo + taskStats.inProgress} Open Tasks</span>
            <span aria-hidden="true">·</span>
            <span>{filteredNews.length} Trending Briefs</span>
            {newsData?.fetchedAt && (
              <>
                <span aria-hidden="true">·</span>
                <span>Updated {formatRelativeTime(newsData.fetchedAt, clockMs)}</span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              playStarkCue('nav');
              setAutoRefresh((v) => !v);
            }}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              autoRefresh
                ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200'
                : 'border-cyan-500/20 bg-[#02060D] text-slate-400 hover:text-slate-200'
            }`}
          >
            {autoRefresh ? 'Auto-Sync On' : 'Auto-Sync Off'}
          </button>

          <button
            type="button"
            disabled={newsLoading || emergencyStop}
            onClick={() => {
              playStarkCue('activate');
              void loadNews(newsCategory, true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-cyan-500/35 bg-[#02060D] text-cyan-200 hover:bg-cyan-500/15 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${newsLoading ? 'animate-spin' : ''}`} />
            {newsLoading ? 'Refreshing...' : 'Refresh'}
          </button>

          {mode === 'embedded' && onOpenFullWindow && (
            <button
              type="button"
              onClick={() => {
                playStarkCue('nav');
                onOpenFullWindow();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-cyan-500 text-slate-950 hover:bg-cyan-400 transition-colors whitespace-nowrap shrink-0"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              Open Full Window
            </button>
          )}
        </div>
      </div>

      {/* Dual Scrolled Panes */}
      <div className="grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-cyan-500/15 flex-1 min-h-0">
        {/* Left Pane: Live Task Monitoring & Updating */}
        <div className="xl:col-span-5 p-4 flex flex-col gap-3 min-h-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ListTodo className="w-4 h-4 text-cyan-400 shrink-0" />
              <h3 className="text-xs font-display font-semibold tracking-wider uppercase text-slate-100">
                Live Task Monitor &amp; Updater
              </h3>
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-400">
              <span>{taskStats.inProgress} active</span>
              <span aria-hidden="true"> · </span>
              <span>{taskStats.completed} done</span>
              {taskStats.critical > 0 && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="text-red-400">{taskStats.critical} critical</span>
                </>
              )}
            </div>
          </div>

          {/* Quick Add Task Bar */}
          <form onSubmit={handleQuickAddTask} className="flex items-center gap-2">
            <input
              type="text"
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              placeholder="Add live task to monitor..."
              className="flex-1 min-w-0 bg-[#02060D] border border-cyan-500/25 rounded-lg px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
            <select
              aria-label="New task priority"
              value={newTaskPriority}
              onChange={(e) => setNewTaskPriority(e.target.value as TaskRecord['priority'])}
              className="bg-[#02060D] border border-cyan-500/25 rounded-lg px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-cyan-400 shrink-0"
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
            <button
              type="submit"
              disabled={creatingTask || !newTaskTitle.trim()}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-cyan-500 text-slate-950 rounded-lg hover:bg-cyan-400 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Task
            </button>
          </form>

          {/* Task Filter & Search */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 p-0.5 rounded-md bg-[#02060D] border border-cyan-500/20">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'active', label: 'Active' },
                  { id: 'in_progress', label: 'In Progress' },
                  { id: 'completed', label: 'Done' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    playStarkCue('nav');
                    setTaskFilter(tab.id);
                  }}
                  className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    taskFilter === tab.id
                      ? 'bg-cyan-500/20 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative flex-1 min-w-[140px]">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={taskQuery}
                onChange={(e) => setTaskQuery(e.target.value)}
                placeholder="Filter tasks..."
                className="w-full bg-[#02060D] border border-cyan-500/20 rounded-md pl-7 pr-2.5 py-1 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>

          {/* Scrolled Task Stream */}
          <div className={paneScrollClass}>
            {filteredTasks.length === 0 ? (
              <div className="h-full min-h-[200px] flex flex-col items-center justify-center text-center px-4 py-8 space-y-2">
                <CheckCircle2 className="w-5 h-5 text-cyan-400/70" />
                <p className="text-xs text-slate-400">
                  {tasks.length === 0
                    ? 'No live tasks yet. Add a task above to monitor status updates in real time.'
                    : 'No tasks match your current filter.'}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-cyan-500/15">
                {filteredTasks.map((task) => {
                  const isDone = task.status === 'completed';
                  const isEditing = editingTaskId === task.id;
                  const isSaving = updatingTaskId === task.id;
                  const updatedMs = timestampToMs(task.updatedAt) || timestampToMs(task.createdAt);

                  return (
                    <div key={task.id} className="py-3 first:pt-1 space-y-2">
                      {isEditing ? (
                        <div className="space-y-2 bg-[#02060D] border border-cyan-500/25 rounded-lg p-2.5">
                          <input
                            type="text"
                            value={editDraft.title}
                            onChange={(e) =>
                              setEditDraft((prev) => ({ ...prev, title: e.target.value }))
                            }
                            placeholder="Task title"
                            className="w-full bg-[#030A17] border border-cyan-500/25 rounded px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
                          />
                          <textarea
                            rows={2}
                            value={editDraft.description}
                            onChange={(e) =>
                              setEditDraft((prev) => ({ ...prev, description: e.target.value }))
                            }
                            placeholder="Task notes..."
                            className="w-full bg-[#030A17] border border-cyan-500/25 rounded p-2 text-xs text-slate-200 focus:outline-none focus:border-cyan-400"
                          />
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="date"
                              value={editDraft.dueAt}
                              onChange={(e) =>
                                setEditDraft((prev) => ({ ...prev, dueAt: e.target.value }))
                              }
                              className="bg-[#030A17] border border-cyan-500/25 rounded px-2 py-1 text-xs text-slate-200"
                            />
                            <select
                              value={editDraft.agentId}
                              onChange={(e) =>
                                setEditDraft((prev) => ({ ...prev, agentId: e.target.value }))
                              }
                              className="bg-[#030A17] border border-cyan-500/25 rounded px-2 py-1 text-xs text-slate-200"
                            >
                              {AGENT_CATALOG.map((agent) => (
                                <option key={agent.id} value={agent.id}>
                                  {agent.name}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingTaskId(null)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-slate-400 hover:text-slate-200"
                            >
                              <X className="w-3.5 h-3.5" />
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={isSaving || !editDraft.title.trim()}
                              onClick={() => void saveTaskEdit(task.id)}
                              className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold bg-cyan-500 text-slate-950 rounded hover:bg-cyan-400 disabled:opacity-50"
                            >
                              <Check className="w-3.5 h-3.5" />
                              {isSaving ? 'Saving...' : 'Save'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2.5 min-w-0">
                              <button
                                type="button"
                                disabled={isSaving}
                                onClick={() =>
                                  void handleStatusChange(
                                    task,
                                    isDone ? 'todo' : 'completed',
                                  )
                                }
                                aria-label={`Toggle ${task.title}`}
                                className="mt-0.5 text-slate-400 hover:text-cyan-300 shrink-0 disabled:opacity-50"
                              >
                                {isDone ? (
                                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                                ) : (
                                  <Circle className="w-4 h-4" />
                                )}
                              </button>
                              <div className="min-w-0">
                                <div
                                  className={`text-xs font-medium leading-snug ${
                                    isDone ? 'line-through text-slate-500' : 'text-slate-100'
                                  }`}
                                >
                                  {task.title}
                                </div>
                                {task.description && (
                                  <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-2">
                                    {task.description}
                                  </p>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => startEditingTask(task)}
                                aria-label={`Edit ${task.title}`}
                                className="p-1 text-slate-400 hover:text-cyan-300 transition-colors"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void deleteTaskRecord(task.id)}
                                aria-label={`Delete ${task.title}`}
                                className="p-1 text-slate-500 hover:text-red-400 transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pl-6">
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono tabular-nums text-slate-400">
                              <span className={PRIORITY_TEXT_COLORS[task.priority]}>
                                {task.priority}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{task.agentId.replace(/_/g, ' ')}</span>
                              {task.dueAt && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>Due {task.dueAt}</span>
                                </>
                              )}
                              {task.subtasks && task.subtasks.length > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-cyan-300">
                                    {getSubtaskStats(task.subtasks).completed}/
                                    {getSubtaskStats(task.subtasks).total} steps
                                  </span>
                                </>
                              )}
                              <span aria-hidden="true">·</span>
                              <span>{formatRelativeTime(updatedMs, clockMs)}</span>
                            </div>

                            <div className="flex items-center gap-1.5">
                              <select
                                aria-label={`Status for ${task.title}`}
                                disabled={isSaving}
                                value={task.status}
                                onChange={(e) =>
                                  void handleStatusChange(
                                    task,
                                    e.target.value as TaskRecord['status'],
                                  )
                                }
                                className="bg-[#02060D] border border-cyan-500/20 rounded px-1.5 py-0.5 text-[11px] text-slate-200 focus:outline-none focus:border-cyan-400"
                              >
                                {(Object.keys(STATUS_LABELS) as TaskRecord['status'][]).map((st) => (
                                  <option key={st} value={st}>
                                    {STATUS_LABELS[st]}
                                  </option>
                                ))}
                              </select>
                              <select
                                aria-label={`Priority for ${task.title}`}
                                disabled={isSaving}
                                value={task.priority}
                                onChange={(e) =>
                                  void handlePriorityChange(
                                    task,
                                    e.target.value as TaskRecord['priority'],
                                  )
                                }
                                className="bg-[#02060D] border border-cyan-500/20 rounded px-1.5 py-0.5 text-[11px] text-slate-200 focus:outline-none focus:border-cyan-400"
                              >
                                <option value="low">Low</option>
                                <option value="medium">Medium</option>
                                <option value="high">High</option>
                                <option value="critical">Critical</option>
                              </select>
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right Pane: Trending World Tech, Business, Startups & AI Tools News */}
        <div className="xl:col-span-7 p-4 flex flex-col gap-3 min-h-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Newspaper className="w-4 h-4 text-amber-300 shrink-0" />
              <h3 className="text-xs font-display font-semibold tracking-wider uppercase text-slate-100">
                Global Tech, Business, Startups &amp; AI Tools
              </h3>
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-400">
              {newsData ? `${newsData.sources.length} live publishers` : 'Live news wire'}
            </div>
          </div>

          {/* Category Filter Tabs & News Search */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1 p-0.5 rounded-md bg-[#02060D] border border-cyan-500/20">
              {NEWS_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    playStarkCue('nav');
                    setNewsCategory(cat.id);
                  }}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    newsCategory === cat.id
                      ? 'bg-cyan-500/20 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <div className="relative flex-1 min-w-[160px]">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={newsQuery}
                onChange={(e) => setNewsQuery(e.target.value)}
                placeholder="Filter news topics..."
                className="w-full bg-[#02060D] border border-cyan-500/20 rounded-md pl-7 pr-2.5 py-1 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>

          {/* Scrolled Trending News Stream */}
          <div className={paneScrollClass}>
            {newsLoading && !newsData ? (
              <div className="divide-y divide-cyan-500/15" aria-busy="true">
                {Array.from({ length: 4 }).map((_, idx) => (
                  <div key={idx} className="py-3 space-y-2 animate-pulse">
                    <div className="h-3 w-40 rounded bg-slate-800/80" />
                    <div className="h-4 w-5/6 rounded bg-slate-800/90" />
                    <div className="h-3 w-full rounded bg-slate-800/70" />
                  </div>
                ))}
              </div>
            ) : newsError && filteredNews.length === 0 ? (
              <div className="h-full min-h-[200px] flex flex-col items-center justify-center text-center px-4 py-8 space-y-3">
                <p className="text-xs text-red-300 max-w-md">{newsError}</p>
                <button
                  type="button"
                  onClick={() => void loadNews(newsCategory, true)}
                  className="px-3 py-1.5 text-xs font-medium rounded-md border border-cyan-500/35 text-cyan-200 hover:bg-cyan-500/10"
                >
                  Retry Live Feed
                </button>
              </div>
            ) : filteredNews.length === 0 ? (
              <div className="h-full min-h-[200px] flex flex-col items-center justify-center text-center px-4 py-8 space-y-2">
                <p className="text-xs text-slate-400">
                  No trending briefings match your filter. Try another category or refresh.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-cyan-500/15">
                {newsError && (
                  <div className="pb-2 text-xs text-amber-300">{newsError}</div>
                )}
                {filteredNews.map((item) => (
                  <article key={item.id} className="py-3 first:pt-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums text-slate-400">
                      <span className={CATEGORY_TEXT_COLORS[item.category]}>
                        {CATEGORY_LABELS[item.category]}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-300">{item.sourceName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.publishedLabel}</span>
                      {item.topicTag && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{item.topicTag}</span>
                        </>
                      )}
                    </div>

                    <h4 className="text-sm font-medium text-slate-100 leading-snug">
                      {item.title}
                    </h4>

                    <p className="text-xs text-slate-300/90 leading-relaxed">
                      {item.summary}
                    </p>

                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      {item.url && (
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-cyan-300 hover:text-cyan-200 whitespace-nowrap"
                        >
                          Read Source
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}

                      <button
                        type="button"
                        disabled={creatingFromNewsId === item.id}
                        onClick={() => void handleTrackNewsAsTask(item)}
                        className="inline-flex items-center gap-1 text-xs text-slate-300 hover:text-cyan-200 disabled:opacity-50 whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5 text-cyan-400" />
                        {creatingFromNewsId === item.id ? 'Adding...' : 'Track as Task'}
                      </button>

                      {onAnalyzeNews && (
                        <button
                          type="button"
                          disabled={emergencyStop}
                          onClick={() => {
                            playStarkCue('activate');
                            void onAnalyzeNews(
                              `Analyze the strategic, business, and technology impact of this news story and highlight key takeaways:\n\n${item.title}\n${item.summary}${item.url ? `\nSource: ${item.url}` : ''}`,
                            );
                          }}
                          className="inline-flex items-center gap-1 text-xs text-slate-300 hover:text-amber-300 disabled:opacity-50 whitespace-nowrap"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                          Analyze Impact
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
