import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Columns3,
  Crosshair,
  GripVertical,
  LayoutList,
  ListTree,
  Pencil,
  Plus,
  Repeat,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { authedFetch } from '../../lib/apiClient';
import {
  createTaskRecord,
  deleteTaskRecord,
  logAgentRun,
  updateTaskRecord,
} from '../../lib/firestoreService';
import { playStarkCue } from '../../lib/starkSound';
import {
  appendPlannedSubtasks,
  computeNextDueDate,
  deleteSubtaskBranch,
  findBestSubtaskMatch,
  findBestTaskMatch,
  getSubtaskStats,
  resetSubtasksForRecurrence,
  sanitizeSubtasks,
  toggleSubtaskItem,
} from '../../lib/taskTree';
import {
  clampVoicePitch,
  clampVoiceSpeed,
  createVoiceAudioController,
  type VoiceAudioController,
} from '../../lib/voiceAudio';
import { AGENT_CATALOG } from '../../server/agents';
import { useJarvisStore } from '../../store/useJarvisStore';
import type {
  AgentId,
  PendingConfirmationAction,
  TaskRecurrence,
  TaskRecord,
  TaskSubtask,
  TaskVoiceCommandResult,
  TaskVoicePlannedSubtask,
} from '../../types/jarvis';
import { TaskAnalyticsChartWidget } from '../TaskAnalyticsChartWidget';
import { TaskChecklistTree } from '../TaskChecklistTree';
import { TaskVoiceBar } from '../TaskVoiceBar';

interface TasksViewProps {
  tasks: TaskRecord[];
  preferredVoice?: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
  voicePitch?: number;
  voiceSpeed?: number;
}

type TaskFilter = 'all' | 'open' | 'in_progress' | 'completed';
type TasksLayoutMode = 'list' | 'kanban';

const VIEW_MODE_STORAGE_KEY = 'jarvis_tasks_layout_mode';

const STATUS_LABELS: Record<TaskRecord['status'], string> = {
  todo: 'To Do',
  in_progress: 'In Progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

const KANBAN_COLUMNS: Array<{
  status: TaskRecord['status'];
  label: string;
  accentClass: string;
}> = [
  { status: 'todo', label: 'To Do', accentClass: 'text-cyan-300 border-cyan-500/25' },
  {
    status: 'in_progress',
    label: 'In Progress',
    accentClass: 'text-amber-300 border-amber-500/25',
  },
  {
    status: 'completed',
    label: 'Completed',
    accentClass: 'text-emerald-300 border-emerald-500/25',
  },
  {
    status: 'cancelled',
    label: 'Cancelled',
    accentClass: 'text-slate-400 border-slate-700/70',
  },
];

const RECURRENCE_LABELS: Record<TaskRecurrence, string> = {
  none: 'One-time',
  daily: 'Daily',
  weekdays: 'Weekdays',
  weekly: 'Weekly',
  monthly: 'Monthly',
};

const PRIORITY_TEXT_COLORS: Record<TaskRecord['priority'], string> = {
  low: 'text-slate-400',
  medium: 'text-cyan-300',
  high: 'text-amber-300',
  critical: 'text-red-400',
};

export function TasksView({
  tasks,
  preferredVoice = 'Kore',
  voicePitch = 0,
  voiceSpeed = 1.0,
}: TasksViewProps) {
  const emergencyStop = useJarvisStore((s) => s.emergencyStop);
  const pushNotification = useJarvisStore((s) => s.pushNotification);
  const setPendingAction = useJarvisStore((s) => s.setPendingAction);

  // Queue filter & layout mode
  const [layoutMode, setLayoutMode] = useState<TasksLayoutMode>(() => {
    try {
      const stored = localStorage.getItem(VIEW_MODE_STORAGE_KEY);
      if (stored === 'list') return 'list';
      return 'kanban';
    } catch {
      return 'kanban';
    }
  });
  const [kanbanComposerOpen, setKanbanComposerOpen] = useState(false);
  const [addingInColumn, setAddingInColumn] = useState<TaskRecord['status'] | null>(null);
  const [columnQuickTitle, setColumnQuickTitle] = useState('');
  const [filter, setFilter] = useState<TaskFilter>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | TaskRecord['priority']>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedTaskIds, setExpandedTaskIds] = useState<Record<string, boolean>>({});
  const [focusedTaskId, setFocusedTaskId] = useState<string | null>(null);
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [breakingDownId, setBreakingDownId] = useState<string | null>(null);
  const [runningSubtaskId, setRunningSubtaskId] = useState<string | null>(null);

  // Drag-and-drop & optimistic state for tasks & Kanban columns
  const [draggingTaskId, setDraggingTaskId] = useState<string | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<{
    taskId: string;
    position: 'before' | 'after';
  } | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<TaskRecord['status'] | null>(null);
  const [optimisticOverrides, setOptimisticOverrides] = useState<
    Record<string, { status?: TaskRecord['status']; order?: number }>
  >({});

  // Inline task editing
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    title: string;
    description: string;
    dueAt: string;
    agentId: string;
    recurrence: TaskRecurrence;
  }>({
    title: '',
    description: '',
    dueAt: '',
    agentId: 'personal_assistant',
    recurrence: 'none',
  });

  // New task form + pre-create nested checklist builder
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<'low' | 'medium' | 'high' | 'critical'>('medium');
  const [dueAt, setDueAt] = useState('');
  const [recurrence, setRecurrence] = useState<TaskRecurrence>('none');
  const [agentId, setAgentId] = useState('personal_assistant');
  const [draftSubtasks, setDraftSubtasks] = useState<TaskSubtask[]>([]);
  const [outliningDraft, setOutliningDraft] = useState(false);
  const [creating, setCreating] = useState(false);

  // Voice commands state
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [voiceFeedback, setVoiceFeedback] = useState(true);
  const [lastTranscript, setLastTranscript] = useState('');
  const [lastResultText, setLastResultText] = useState('');
  const [lastVoiceError, setLastVoiceError] = useState('');
  const replyAudioRef = useRef<VoiceAudioController | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_MODE_STORAGE_KEY, layoutMode);
    } catch {
      // ignore
    }
  }, [layoutMode]);

  useEffect(() => {
    return () => {
      replyAudioRef.current?.stop();
      replyAudioRef.current = null;
    };
  }, []);

  const orderedTasks = useMemo(() => {
    return tasks
      .map((t) => {
        const ov = optimisticOverrides[t.id];
        return ov ? { ...t, ...ov } : t;
      })
      .sort((a, b) => {
        const aOrd = typeof a.order === 'number' ? a.order : Number.MAX_SAFE_INTEGER;
        const bOrd = typeof b.order === 'number' ? b.order : Number.MAX_SAFE_INTEGER;
        if (aOrd !== bOrd) return aOrd - bOrd;
        return 0;
      });
  }, [tasks, optimisticOverrides]);

  const queueStats = useMemo(() => {
    let open = 0;
    let inProgress = 0;
    let completed = 0;
    let subTotal = 0;
    let subDone = 0;
    for (const t of orderedTasks) {
      if (t.status === 'todo' || t.status === 'in_progress') open += 1;
      if (t.status === 'in_progress') inProgress += 1;
      if (t.status === 'completed') completed += 1;
      const st = getSubtaskStats(t.subtasks);
      subTotal += st.total;
      subDone += st.completed;
    }
    return { open, inProgress, completed, subTotal, subDone };
  }, [orderedTasks]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orderedTasks.filter((t) => {
      if (layoutMode === 'list') {
        if (filter === 'open' && t.status !== 'todo' && t.status !== 'in_progress') return false;
        if (filter === 'in_progress' && t.status !== 'in_progress') return false;
        if (filter === 'completed' && t.status !== 'completed') return false;
      }
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (q) {
        const subText = (t.subtasks ?? []).map((s) => s.title).join(' ');
        const hay = `${t.title} ${t.description} ${t.agentId} ${subText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [orderedTasks, layoutMode, filter, priorityFilter, searchQuery]);

  const speakSummary = useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (!clean || emergencyStop) return;
      try {
        const res = await authedFetch<{ audioBase64: string }>('/api/voice/tts', {
          method: 'POST',
          body: JSON.stringify({
            text: clean,
            voiceName: preferredVoice,
            voicePitch: clampVoicePitch(voicePitch),
            voiceSpeed: clampVoiceSpeed(voiceSpeed),
          }),
        });
        replyAudioRef.current?.stop();
        const ctrl = createVoiceAudioController(
          res.audioBase64,
          clampVoiceSpeed(voiceSpeed),
          {
            onEnded: () => {
              replyAudioRef.current = null;
            },
            onError: () => {
              replyAudioRef.current = null;
            },
          },
        );
        replyAudioRef.current = ctrl;
        await ctrl.play();
      } catch {
        // Non-fatal if TTS quota is temporarily busy
      }
    },
    [emergencyStop, preferredVoice, voicePitch, voiceSpeed],
  );

  // When a recurring task finishes, spawn its next cycle automatically in 'todo'
  const maybeSpawnNextRecurrence = useCallback(
    async (task: TaskRecord) => {
      if (!task.recurrence || task.recurrence === 'none') return;
      const nextDue = computeNextDueDate(task.dueAt, task.recurrence);
      const resetSubs = resetSubtasksForRecurrence(task.subtasks);
      await createTaskRecord({
        title: task.title,
        description: task.description,
        priority: task.priority,
        dueAt: nextDue,
        agentId: task.agentId,
        subtasks: resetSubs,
        recurrence: task.recurrence,
        order: task.order,
      });
      pushNotification({
        title: 'Next recurring cycle scheduled',
        message: `"${task.title}" queued for ${nextDue} (${RECURRENCE_LABELS[task.recurrence]}).`,
        level: 'info',
      });
    },
    [pushNotification],
  );

  // Automatic subtask completion roll-up + reopen handling
  const saveTaskSubtasks = useCallback(
    async (task: TaskRecord, nextSubtasks: TaskSubtask[]) => {
      const clean = sanitizeSubtasks(nextSubtasks);
      const stats = getSubtaskStats(clean);
      const allDone = stats.total > 0 && stats.completed === stats.total;
      const reopenRequired =
        (task.status === 'completed' || task.status === 'cancelled') && !allDone;
      const autoComplete =
        allDone && task.status !== 'completed' && task.status !== 'cancelled';

      setBusyTaskId(task.id);
      try {
        await updateTaskRecord(task.id, {
          ...(reopenRequired ? { status: 'todo' as const } : {}),
          ...(autoComplete ? { status: 'completed' as const } : {}),
          subtasks: clean,
        });

        if (autoComplete) {
          pushNotification({
            title: 'Task rolled up to Completed',
            message: `All ${stats.total} sub-tasks on "${task.title}" finished.`,
            level: 'success',
          });
          await maybeSpawnNextRecurrence(task);
        }
      } catch (err) {
        pushNotification({
          title: 'Checklist update failed',
          message: err instanceof Error ? err.message : 'Unable to save sub-tasks',
          level: 'error',
        });
      } finally {
        setBusyTaskId(null);
      }
    },
    [maybeSpawnNextRecurrence, pushNotification],
  );

  const handleExecuteSubtaskAgent = useCallback(
    async (task: TaskRecord, subtask: TaskSubtask, chosenAgentId: AgentId) => {
      if (emergencyStop || runningSubtaskId) return;
      setRunningSubtaskId(subtask.id);
      try {
        const prompt = [
          `Execute this specific sub-task for project milestone "${task.title}":`,
          `Sub-task: ${subtask.title}`,
          task.description ? `Milestone notes: ${task.description}` : '',
          'Deliver a crisp, practical execution output or action plan that completes this step.',
        ]
          .filter(Boolean)
          .join('\n');

        const res = await authedFetch<{
          reply: string;
          agentId: AgentId;
          agentName: string;
          intent: string;
          durationMs: number;
          pendingAction: PendingConfirmationAction | null;
        }>('/api/agents/execute', {
          method: 'POST',
          body: JSON.stringify({
            agentId: chosenAgentId,
            prompt,
            memories: [],
          }),
        });

        await logAgentRun({
          agentId: res.agentId,
          agentName: res.agentName,
          intent: `Sub-task: ${subtask.title}`,
          status: res.pendingAction ? 'awaiting_confirmation' : 'completed',
          inputSummary: subtask.title,
          outputSummary: res.reply,
          durationMs: res.durationMs,
        });

        if (res.pendingAction) {
          setPendingAction(res.pendingAction);
        }

        const updatedSubs = (task.subtasks ?? []).map((s) =>
          s.id === subtask.id
            ? {
                ...s,
                agentId: chosenAgentId,
                lastOutput: res.reply.slice(0, 1000),
                completed: true,
              }
            : s,
        );

        await saveTaskSubtasks(task, updatedSubs);
        playStarkCue('confirm');
        pushNotification({
          title: `${res.agentName} completed sub-task`,
          message: subtask.title,
          level: 'success',
        });
      } catch (err) {
        pushNotification({
          title: 'Sub-task execution failed',
          message: err instanceof Error ? err.message : 'Agent execution failed',
          level: 'error',
        });
      } finally {
        setRunningSubtaskId(null);
      }
    },
    [emergencyStop, pushNotification, runningSubtaskId, saveTaskSubtasks, setPendingAction],
  );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || creating) return;
    playStarkCue('confirm');
    setCreating(true);
    try {
      const nextOrder =
        orderedTasks.reduce((max, t) => Math.max(max, t.order ?? 0), 0) + 10;
      const newId = await createTaskRecord({
        title: title.trim(),
        description: description.trim(),
        priority,
        dueAt: dueAt.trim(),
        agentId,
        subtasks: draftSubtasks,
        recurrence,
        order: nextOrder,
      });
      setTitle('');
      setDescription('');
      setDueAt('');
      setRecurrence('none');
      setDraftSubtasks([]);
      if (layoutMode === 'kanban') {
        setKanbanComposerOpen(false);
      }
      if (newId) {
        setExpandedTaskIds((prev) => ({ ...prev, [newId]: true }));
        setFocusedTaskId(newId);
      }
    } catch (err) {
      pushNotification({
        title: 'Task creation failed',
        message: err instanceof Error ? err.message : 'Unable to create task',
        level: 'error',
      });
    } finally {
      setCreating(false);
    }
  };

  const handleOutlineDraftSubtasks = async () => {
    if (!title.trim() || outliningDraft || emergencyStop) return;
    playStarkCue('activate');
    setOutliningDraft(true);
    try {
      const res = await authedFetch<{ items: TaskVoicePlannedSubtask[] }>('/api/tasks/breakdown', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
        }),
      });
      setDraftSubtasks((prev) => appendPlannedSubtasks(prev, res.items || []));
    } catch (err) {
      pushNotification({
        title: 'Auto-outline unavailable',
        message: err instanceof Error ? err.message : 'Unable to generate sub-tasks',
        level: 'error',
      });
    } finally {
      setOutliningDraft(false);
    }
  };

  const handleBreakdownExistingTask = async (task: TaskRecord) => {
    if (breakingDownId || emergencyStop) return;
    playStarkCue('activate');
    setBreakingDownId(task.id);
    try {
      const res = await authedFetch<{ items: TaskVoicePlannedSubtask[] }>('/api/tasks/breakdown', {
        method: 'POST',
        body: JSON.stringify({
          title: task.title,
          description: task.description,
        }),
      });
      const updated = appendPlannedSubtasks(task.subtasks ?? [], res.items || []);
      await saveTaskSubtasks(task, updated);
      setExpandedTaskIds((prev) => ({ ...prev, [task.id]: true }));
      setFocusedTaskId(task.id);
      pushNotification({
        title: 'Project breakdown ready',
        message: `Added ${res.items?.length ?? 0} sub-tasks to "${task.title}"`,
        level: 'success',
      });
    } catch (err) {
      pushNotification({
        title: 'Breakdown failed',
        message: err instanceof Error ? err.message : 'Unable to break down task',
        level: 'error',
      });
    } finally {
      setBreakingDownId(null);
    }
  };

  const handleStatusChange = async (task: TaskRecord, nextStatus: TaskRecord['status']) => {
    if (task.status === nextStatus) return;
    playStarkCue('nav');
    setBusyTaskId(task.id);
    try {
      if (
        (task.status === 'completed' || task.status === 'cancelled') &&
        nextStatus !== 'todo'
      ) {
        await updateTaskRecord(task.id, { status: 'todo' });
      }
      await updateTaskRecord(task.id, { status: nextStatus });

      if (nextStatus === 'completed' && task.status !== 'completed') {
        await maybeSpawnNextRecurrence(task);
      }
    } catch (err) {
      pushNotification({
        title: 'Status update failed',
        message: err instanceof Error ? err.message : 'Unable to update task status',
        level: 'error',
      });
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleQuickAddToColumn = async (colStatus: TaskRecord['status']) => {
    const clean = columnQuickTitle.trim();
    if (!clean || creating) return;
    playStarkCue('confirm');
    setCreating(true);
    try {
      const nextOrder =
        orderedTasks.reduce((max, t) => Math.max(max, t.order ?? 0), 0) + 10;
      const newId = await createTaskRecord({
        title: clean,
        description: '',
        priority: priorityFilter !== 'all' ? priorityFilter : 'medium',
        dueAt: '',
        agentId: 'personal_assistant',
        order: nextOrder,
      });
      if (newId && colStatus !== 'todo') {
        await updateTaskRecord(newId, { status: colStatus });
      }
      setColumnQuickTitle('');
      setAddingInColumn(null);
      if (newId) {
        setFocusedTaskId(newId);
      }
    } catch (err) {
      pushNotification({
        title: 'Task creation failed',
        message: err instanceof Error ? err.message : 'Unable to create task',
        level: 'error',
      });
    } finally {
      setCreating(false);
    }
  };

  const handleReorderDrop = async (
    sourceTaskId: string,
    targetTaskId: string | null,
    targetStatus?: TaskRecord['status'],
    position: 'before' | 'after' = 'before',
  ) => {
    const sourceTask = orderedTasks.find((t) => t.id === sourceTaskId);
    if (!sourceTask) return;
    if (targetTaskId === sourceTaskId && (!targetStatus || targetStatus === sourceTask.status)) {
      return;
    }

    playStarkCue('nav');
    const destinationStatus = targetStatus ?? sourceTask.status;

    // Compute fresh contiguous order values for the destination list
    const withoutSource = orderedTasks.filter((t) => t.id !== sourceTaskId);
    let insertIdx = withoutSource.length;
    if (targetTaskId) {
      const foundIdx = withoutSource.findIndex((t) => t.id === targetTaskId);
      if (foundIdx !== -1) {
        insertIdx = position === 'after' ? foundIdx + 1 : foundIdx;
      }
    }

    const reordered = [...withoutSource];
    reordered.splice(insertIdx, 0, sourceTask);

    // Apply optimistic override immediately for snappy 60fps feedback
    const nextOptimistic: Record<string, { status?: TaskRecord['status']; order?: number }> = {};
    reordered.forEach((item, idx) => {
      nextOptimistic[item.id] = {
        ...(item.id === sourceTask.id ? { status: destinationStatus } : {}),
        order: (idx + 1) * 10,
      };
    });
    setOptimisticOverrides(nextOptimistic);
    setBusyTaskId(sourceTask.id);

    try {
      // Handle Firestore completed/cancelled reopen rule if status changed
      if (
        (sourceTask.status === 'completed' || sourceTask.status === 'cancelled') &&
        destinationStatus !== sourceTask.status
      ) {
        await updateTaskRecord(sourceTask.id, { status: 'todo' });
      }

      const assignedOrder = (insertIdx + 1) * 10;
      const updatesToApply: Promise<void>[] = [
        updateTaskRecord(sourceTask.id, {
          ...(destinationStatus !== sourceTask.status ? { status: destinationStatus } : {}),
          order: assignedOrder,
        }),
      ];

      reordered.forEach((item, idx) => {
        if (item.id === sourceTask.id) return;
        const desiredOrder = (idx + 1) * 10;
        if (item.order !== desiredOrder) {
          updatesToApply.push(updateTaskRecord(item.id, { order: desiredOrder }));
        }
      });

      await Promise.all(updatesToApply);

      if (destinationStatus !== sourceTask.status) {
        pushNotification({
          title: 'Task status updated',
          message: `Moved "${sourceTask.title}" to ${STATUS_LABELS[destinationStatus]}.`,
          level: 'info',
        });
      }

      if (destinationStatus === 'completed' && sourceTask.status !== 'completed') {
        await maybeSpawnNextRecurrence(sourceTask);
      }
    } catch (err) {
      pushNotification({
        title: 'Task reorder failed',
        message: err instanceof Error ? err.message : 'Unable to move task',
        level: 'error',
      });
    } finally {
      setOptimisticOverrides({});
      setBusyTaskId(null);
    }
  };

  const handlePriorityChange = async (task: TaskRecord, nextPriority: TaskRecord['priority']) => {
    if (task.priority === nextPriority) return;
    playStarkCue('nav');
    setBusyTaskId(task.id);
    try {
      if (task.status === 'completed' || task.status === 'cancelled') {
        await updateTaskRecord(task.id, { status: 'todo' });
      }
      await updateTaskRecord(task.id, { priority: nextPriority });
    } catch (err) {
      pushNotification({
        title: 'Priority update failed',
        message: err instanceof Error ? err.message : 'Unable to update priority',
        level: 'error',
      });
    } finally {
      setBusyTaskId(null);
    }
  };

  const startEditingTask = (task: TaskRecord) => {
    setEditingTaskId(task.id);
    setEditDraft({
      title: task.title,
      description: task.description || '',
      dueAt: task.dueAt || '',
      agentId: task.agentId || 'personal_assistant',
      recurrence: task.recurrence || 'none',
    });
  };

  const saveTaskEdit = async (task: TaskRecord) => {
    const cleanTitle = editDraft.title.trim();
    if (!cleanTitle) return;
    playStarkCue('confirm');
    setBusyTaskId(task.id);
    try {
      if (task.status === 'completed' || task.status === 'cancelled') {
        await updateTaskRecord(task.id, { status: 'todo' });
      }
      await updateTaskRecord(task.id, {
        title: cleanTitle,
        description: editDraft.description.trim(),
        dueAt: editDraft.dueAt.trim(),
        agentId: editDraft.agentId,
        recurrence: editDraft.recurrence,
      });
      setEditingTaskId(null);
    } catch (err) {
      pushNotification({
        title: 'Failed to save changes',
        message: err instanceof Error ? err.message : 'Unable to update task',
        level: 'error',
      });
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleExpandAll = (expand: boolean) => {
    playStarkCue('nav');
    const next: Record<string, boolean> = {};
    for (const t of tasks) {
      next[t.id] = expand;
    }
    setExpandedTaskIds(next);
  };

  const executeVoiceCommand = useCallback(
    async (transcript: string) => {
      const clean = transcript.trim();
      if (!clean || emergencyStop) return;

      setLastTranscript(clean);
      setLastVoiceError('');
      setVoiceBusy(true);

      try {
        const compactTasks = orderedTasks.slice(0, 35).map((t) => ({
          id: t.id,
          title: t.title,
          description: t.description,
          status: t.status,
          priority: t.priority,
          dueAt: t.dueAt,
          subtasks: t.subtasks ?? [],
        }));

        const cmd = await authedFetch<TaskVoiceCommandResult>('/api/tasks/voice-command', {
          method: 'POST',
          body: JSON.stringify({
            transcript: clean,
            tasks: compactTasks,
            selectedTaskId: focusedTaskId,
          }),
        });

        const resolveTargetTask = (): TaskRecord | null => {
          if (cmd.taskId) {
            const exact = orderedTasks.find((t) => t.id === cmd.taskId);
            if (exact) return exact;
            const byName = findBestTaskMatch(orderedTasks, cmd.taskId);
            if (byName) return byName;
          }
          if (focusedTaskId) {
            const focused = orderedTasks.find((t) => t.id === focusedTaskId);
            if (focused) return focused;
          }
          return findBestTaskMatch(orderedTasks, clean) ?? orderedTasks[0] ?? null;
        };

        let finalMessage = cmd.spokenSummary || 'Command executed.';

        switch (cmd.action) {
          case 'create_task': {
            const taskTitle = (cmd.title || clean).trim().slice(0, 200);
            const initialSubs = cmd.items?.length
              ? appendPlannedSubtasks([], cmd.items)
              : [];
            const newId = await createTaskRecord({
              title: taskTitle,
              description: (cmd.description || '').slice(0, 2000),
              priority: cmd.priority || 'medium',
              dueAt: cmd.dueAt || '',
              agentId: cmd.agentId || 'personal_assistant',
              subtasks: initialSubs,
            });
            if (newId) {
              setFocusedTaskId(newId);
              setExpandedTaskIds((prev) => ({ ...prev, [newId]: true }));
            }
            playStarkCue('confirm');
            break;
          }

          case 'add_subtask': {
            const target = resolveTargetTask();
            if (!target) {
              throw new Error('No task found to add sub-tasks to.');
            }
            const itemsToAdd =
              cmd.items && cmd.items.length > 0
                ? cmd.items
                : [{ title: cmd.title || clean }];
            let parentSubId = cmd.parentSubtaskId || null;
            if (parentSubId && !(target.subtasks ?? []).some((s) => s.id === parentSubId)) {
              const matchedParent = findBestSubtaskMatch(target.subtasks ?? [], parentSubId);
              parentSubId = matchedParent?.id ?? null;
            }
            const nextSubs = appendPlannedSubtasks(
              target.subtasks ?? [],
              itemsToAdd,
              parentSubId,
            );
            await saveTaskSubtasks(target, nextSubs);
            setExpandedTaskIds((prev) => ({ ...prev, [target.id]: true }));
            setFocusedTaskId(target.id);
            playStarkCue('confirm');
            break;
          }

          case 'breakdown_task': {
            const target = resolveTargetTask();
            if (!target) {
              throw new Error('No task found to break down.');
            }
            let items = cmd.items ?? [];
            if (items.length === 0) {
              const res = await authedFetch<{ items: TaskVoicePlannedSubtask[] }>(
                '/api/tasks/breakdown',
                {
                  method: 'POST',
                  body: JSON.stringify({
                    title: target.title,
                    description: target.description,
                  }),
                },
              );
              items = res.items ?? [];
            }
            const nextSubs = appendPlannedSubtasks(target.subtasks ?? [], items);
            await saveTaskSubtasks(target, nextSubs);
            setExpandedTaskIds((prev) => ({ ...prev, [target.id]: true }));
            setFocusedTaskId(target.id);
            finalMessage = `Added ${items.length} breakdown sub-tasks to "${target.title}".`;
            playStarkCue('confirm');
            break;
          }

          case 'toggle_subtask': {
            const target = resolveTargetTask();
            if (!target || !(target.subtasks ?? []).length) {
              throw new Error('No matching sub-task found.');
            }
            const existingSubs = target.subtasks ?? [];
            let matchedSub =
              (cmd.subtaskId && existingSubs.find((s) => s.id === cmd.subtaskId)) || null;
            if (!matchedSub) {
              matchedSub = findBestSubtaskMatch(
                existingSubs,
                cmd.subtaskId || cmd.title || clean,
              );
            }
            if (!matchedSub) {
              throw new Error(`Could not locate that sub-task inside "${target.title}".`);
            }
            const nextSubs = toggleSubtaskItem(existingSubs, matchedSub.id, cmd.completed);
            await saveTaskSubtasks(target, nextSubs);
            setExpandedTaskIds((prev) => ({ ...prev, [target.id]: true }));
            setFocusedTaskId(target.id);
            playStarkCue('nav');
            break;
          }

          case 'delete_subtask': {
            const target = resolveTargetTask();
            if (!target || !(target.subtasks ?? []).length) {
              throw new Error('No matching sub-task found to remove.');
            }
            const existingSubs = target.subtasks ?? [];
            const matchedSub =
              (cmd.subtaskId && existingSubs.find((s) => s.id === cmd.subtaskId)) ||
              findBestSubtaskMatch(existingSubs, cmd.subtaskId || cmd.title || clean);
            if (!matchedSub) {
              throw new Error(`Could not find sub-task to delete in "${target.title}".`);
            }
            const nextSubs = deleteSubtaskBranch(existingSubs, matchedSub.id);
            await saveTaskSubtasks(target, nextSubs);
            setFocusedTaskId(target.id);
            playStarkCue('nav');
            break;
          }

          case 'update_task': {
            const target = resolveTargetTask();
            if (!target) {
              throw new Error('No matching task found to update.');
            }
            if (target.status === 'completed' || target.status === 'cancelled') {
              await updateTaskRecord(target.id, { status: 'todo' });
            }
            await updateTaskRecord(target.id, {
              ...(cmd.status ? { status: cmd.status } : {}),
              ...(cmd.priority ? { priority: cmd.priority } : {}),
              ...(cmd.dueAt !== undefined && cmd.dueAt !== '' ? { dueAt: cmd.dueAt } : {}),
              ...(cmd.title ? { title: cmd.title } : {}),
              ...(cmd.description ? { description: cmd.description } : {}),
              ...(cmd.agentId ? { agentId: cmd.agentId } : {}),
            });
            if (cmd.status === 'completed' && target.status !== 'completed') {
              await maybeSpawnNextRecurrence(target);
            }
            setFocusedTaskId(target.id);
            playStarkCue('confirm');
            break;
          }

          case 'delete_task': {
            const target = resolveTargetTask();
            if (!target) {
              throw new Error('No matching task found to delete.');
            }
            await deleteTaskRecord(target.id);
            if (focusedTaskId === target.id) {
              setFocusedTaskId(null);
            }
            playStarkCue('nav');
            break;
          }

          case 'filter_tasks': {
            if (cmd.filter) setFilter(cmd.filter);
            if (cmd.searchQuery !== undefined) setSearchQuery(cmd.searchQuery);
            playStarkCue('nav');
            break;
          }

          case 'expand_all': {
            handleExpandAll(Boolean(cmd.expanded));
            break;
          }

          case 'read_summary': {
            const openList = orderedTasks.filter(
              (t) => t.status === 'todo' || t.status === 'in_progress',
            );
            const highList = openList.filter(
              (t) => t.priority === 'critical' || t.priority === 'high',
            );
            finalMessage =
              openList.length === 0
                ? `All ${orderedTasks.length} tasks are completed. Your active queue is clear.`
                : `You have ${openList.length} open task${openList.length === 1 ? '' : 's'}, ${highList.length} high or critical priority, and ${queueStats.subDone} of ${queueStats.subTotal} checklist steps completed. Top item: ${openList[0].title}.`;
            playStarkCue('nav');
            if (!voiceFeedback) {
              void speakSummary(finalMessage);
            }
            break;
          }

          default: {
            setLastVoiceError(cmd.spokenSummary || `Unrecognized command: "${clean}"`);
            return;
          }
        }

        setLastResultText(finalMessage);
        if (voiceFeedback) {
          void speakSummary(finalMessage);
        }
      } catch (err) {
        setLastVoiceError(
          err instanceof Error ? err.message : 'Unable to process task voice command.',
        );
      } finally {
        setVoiceBusy(false);
      }
    },
    [
      emergencyStop,
      focusedTaskId,
      maybeSpawnNextRecurrence,
      orderedTasks,
      queueStats.subDone,
      queueStats.subTotal,
      saveTaskSubtasks,
      speakSummary,
      voiceFeedback,
    ],
  );

  const allExpanded = useMemo(
    () => filtered.length > 0 && filtered.every((t) => Boolean(expandedTaskIds[t.id])),
    [expandedTaskIds, filtered],
  );

  const taskComposerForm = (
    <form
      onSubmit={handleCreate}
      className="hud-panel rounded-xl p-5 space-y-4 h-fit"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-display font-semibold tracking-wider uppercase text-cyan-200 flex items-center gap-2">
          <Plus className="w-4 h-4 text-cyan-400" />
          New Task &amp; Breakdown
        </h2>
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-mono tabular-nums text-slate-400">
            {draftSubtasks.length} steps
          </span>
          {layoutMode === 'kanban' && (
            <button
              type="button"
              onClick={() => setKanbanComposerOpen(false)}
              className="p-1 text-slate-400 hover:text-slate-100"
              aria-label="Close new task drawer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <input
        type="text"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Task or project milestone title"
        className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
      />

      <textarea
        rows={2}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="Notes or acceptance criteria..."
        className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg p-3 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
      />

      <div className="grid grid-cols-2 gap-2.5">
        <select
          aria-label="Task priority"
          value={priority}
          onChange={(e) =>
            setPriority(e.target.value as 'low' | 'medium' | 'high' | 'critical')
          }
          className="bg-[#02060D] border border-cyan-500/25 rounded-lg px-2.5 py-2 text-xs text-slate-200 focus:outline-none focus:border-cyan-400"
        >
          <option value="low">Low Priority</option>
          <option value="medium">Medium Priority</option>
          <option value="high">High Priority</option>
          <option value="critical">Critical</option>
        </select>

        <input
          type="date"
          aria-label="Due date"
          value={dueAt}
          onChange={(e) => setDueAt(e.target.value)}
          className="bg-[#02060D] border border-cyan-500/25 rounded-lg px-2.5 py-2 text-xs text-slate-200 focus:outline-none focus:border-cyan-400"
        />

        <select
          aria-label="Recurrence schedule"
          value={recurrence}
          onChange={(e) => setRecurrence(e.target.value as TaskRecurrence)}
          className="bg-[#02060D] border border-cyan-500/25 rounded-lg px-2.5 py-2 text-xs text-slate-200 focus:outline-none focus:border-cyan-400"
        >
          {(Object.keys(RECURRENCE_LABELS) as TaskRecurrence[]).map((r) => (
            <option key={r} value={r}>
              Repeat: {RECURRENCE_LABELS[r]}
            </option>
          ))}
        </select>

        <select
          aria-label="Assign agent"
          value={agentId}
          onChange={(e) => setAgentId(e.target.value)}
          className="bg-[#02060D] border border-cyan-500/25 rounded-lg px-2.5 py-2 text-xs text-slate-200 focus:outline-none focus:border-cyan-400"
        >
          {AGENT_CATALOG.map((a) => (
            <option key={a.id} value={a.id}>
              Agent: {a.name.replace(' Agent', '')}
            </option>
          ))}
        </select>
      </div>

      {/* Draft Sub-tasks & Nested Checklists before Creation */}
      <div className="rounded-lg border border-cyan-500/20 bg-[#02060D]/70 p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-200 flex items-center gap-1.5">
            <ListTree className="w-3.5 h-3.5 text-cyan-400" />
            Sub-tasks &amp; Checklists
          </span>
          <button
            type="button"
            disabled={!title.trim() || outliningDraft || emergencyStop}
            onClick={() => void handleOutlineDraftSubtasks()}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-cyan-500/30 text-cyan-200 hover:bg-cyan-500/15 disabled:opacity-45 whitespace-nowrap"
          >
            <Sparkles className="w-3 h-3 text-amber-300" />
            {outliningDraft ? 'Outlining...' : 'AI Outline'}
          </button>
        </div>

        <TaskChecklistTree
          subtasks={draftSubtasks}
          defaultAgentId={agentId}
          onChange={(next) => setDraftSubtasks(next)}
        />
      </div>

      <button
        type="submit"
        disabled={creating || !title.trim()}
        className="w-full py-2.5 text-sm font-semibold bg-cyan-500 text-slate-950 rounded-lg hover:bg-cyan-400 disabled:opacity-50 transition-colors"
      >
        {creating ? 'Creating...' : 'Create Task'}
      </button>
    </form>
  );

  const renderTaskCard = (task: TaskRecord, compactKanban = false) => {
    const done = task.status === 'completed';
    const subtasks = task.subtasks ?? [];
    const stats = getSubtaskStats(subtasks);
    const isExpanded =
      expandedTaskIds[task.id] !== undefined
        ? expandedTaskIds[task.id]
        : !compactKanban && subtasks.length > 0;
    const isFocused = focusedTaskId === task.id;
    const isEditing = editingTaskId === task.id;
    const isBusy = busyTaskId === task.id || breakingDownId === task.id;
    const dropMatch = dragOverTarget?.taskId === task.id && draggingTaskId !== task.id
      ? dragOverTarget.position
      : null;
    const recurrenceLabel =
      task.recurrence && task.recurrence !== 'none'
        ? RECURRENCE_LABELS[task.recurrence]
        : null;
    const colIndex = KANBAN_COLUMNS.findIndex((c) => c.status === task.status);
    const prevCol = colIndex > 0 ? KANBAN_COLUMNS[colIndex - 1] : null;
    const nextCol = colIndex >= 0 && colIndex < KANBAN_COLUMNS.length - 1 ? KANBAN_COLUMNS[colIndex + 1] : null;

    return (
      <article
        key={task.id}
        draggable={!isEditing && !isBusy}
        onDragStart={(e) => {
          setDraggingTaskId(task.id);
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/jarvis-task', task.id);
        }}
        onDragOver={(e) => {
          if (!draggingTaskId || draggingTaskId === task.id) return;
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect();
          const position: 'before' | 'after' =
            e.clientY > rect.top + rect.height / 2 ? 'after' : 'before';
          setDragOverTarget({ taskId: task.id, position });
          if (compactKanban) {
            setDragOverColumn(task.status);
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            if (dragOverTarget?.taskId === task.id) setDragOverTarget(null);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const sourceId =
            draggingTaskId || e.dataTransfer.getData('text/jarvis-task');
          const dropPos = dragOverTarget?.taskId === task.id ? dragOverTarget.position : 'before';
          setDraggingTaskId(null);
          setDragOverTarget(null);
          setDragOverColumn(null);
          if (!sourceId || sourceId === task.id) return;
          void handleReorderDrop(
            sourceId,
            task.id,
            compactKanban ? task.status : undefined,
            dropPos,
          );
        }}
        onDragEnd={() => {
          setDraggingTaskId(null);
          setDragOverTarget(null);
          setDragOverColumn(null);
        }}
        className={`hud-panel rounded-xl ${compactKanban ? 'p-3' : 'p-4'} space-y-2.5 transition-all ${
          dropMatch === 'before' ? 'border-t-2 border-t-cyan-400 bg-cyan-500/10' : ''
        } ${
          dropMatch === 'after' ? 'border-b-2 border-b-cyan-400 bg-cyan-500/10' : ''
        } ${isFocused ? 'border-cyan-400/60 bg-cyan-500/[0.04]' : ''} ${
          draggingTaskId === task.id ? 'opacity-45 scale-[0.99]' : ''
        }`}
      >
        {isEditing ? (
          <div className="space-y-2.5">
            <input
              type="text"
              value={editDraft.title}
              onChange={(e) =>
                setEditDraft((prev) => ({ ...prev, title: e.target.value }))
              }
              className="w-full bg-[#02060D] border border-cyan-500/30 rounded-lg px-3 py-1.5 text-sm text-slate-100 focus:outline-none focus:border-cyan-400"
            />
            <textarea
              rows={2}
              value={editDraft.description}
              onChange={(e) =>
                setEditDraft((prev) => ({ ...prev, description: e.target.value }))
              }
              placeholder="Notes or acceptance criteria..."
              className="w-full bg-[#02060D] border border-cyan-500/30 rounded-lg p-2.5 text-xs text-slate-200 focus:outline-none focus:border-cyan-400"
            />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="date"
                value={editDraft.dueAt}
                onChange={(e) =>
                  setEditDraft((prev) => ({ ...prev, dueAt: e.target.value }))
                }
                className="bg-[#02060D] border border-cyan-500/30 rounded-lg px-2.5 py-1.5 text-xs text-slate-200"
              />
              <select
                value={editDraft.recurrence}
                onChange={(e) =>
                  setEditDraft((prev) => ({
                    ...prev,
                    recurrence: e.target.value as TaskRecurrence,
                  }))
                }
                className="bg-[#02060D] border border-cyan-500/30 rounded-lg px-2.5 py-1.5 text-xs text-slate-200"
              >
                {(Object.keys(RECURRENCE_LABELS) as TaskRecurrence[]).map((r) => (
                  <option key={r} value={r}>
                    {RECURRENCE_LABELS[r]}
                  </option>
                ))}
              </select>
              <select
                value={editDraft.agentId}
                onChange={(e) =>
                  setEditDraft((prev) => ({ ...prev, agentId: e.target.value }))
                }
                className="bg-[#02060D] border border-cyan-500/30 rounded-lg px-2.5 py-1.5 text-xs text-slate-200"
              >
                {AGENT_CATALOG.map((agent) => (
                  <option key={agent.id} value={agent.id}>
                    {agent.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingTaskId(null)}
                className="inline-flex items-center gap-1 px-3 py-1 text-xs text-slate-400 hover:text-slate-200"
              >
                <X className="w-3.5 h-3.5" />
                Cancel
              </button>
              <button
                type="button"
                disabled={isBusy || !editDraft.title.trim()}
                onClick={() => void saveTaskEdit(task)}
                className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold bg-cyan-500 text-slate-950 rounded-md hover:bg-cyan-400 disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
                Save
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-start justify-between gap-2.5">
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <span
                  className="mt-1 text-slate-600 hover:text-cyan-300 cursor-grab active:cursor-grabbing shrink-0"
                  title="Drag task to reorder or move Kanban column"
                  aria-hidden="true"
                >
                  <GripVertical className="w-3.5 h-3.5" />
                </span>

                <button
                  type="button"
                  onClick={() =>
                    setExpandedTaskIds((prev) => ({
                      ...prev,
                      [task.id]: !isExpanded,
                    }))
                  }
                  aria-label={isExpanded ? `Collapse ${task.title}` : `Expand ${task.title}`}
                  className="mt-0.5 text-slate-500 hover:text-cyan-300 shrink-0"
                >
                  {isExpanded ? (
                    <ChevronDown className="w-4 h-4" />
                  ) : (
                    <ChevronRight className="w-4 h-4" />
                  )}
                </button>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() =>
                    void handleStatusChange(task, done ? 'todo' : 'completed')
                  }
                  aria-label={`Toggle ${task.title}`}
                  className="mt-0.5 text-slate-400 hover:text-cyan-300 shrink-0 disabled:opacity-50"
                >
                  {done ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <Circle className="w-4 h-4" />
                  )}
                </button>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`text-sm font-medium ${
                        done ? 'line-through text-slate-500' : 'text-slate-100'
                      }`}
                    >
                      {task.title}
                    </span>
                    {isFocused && (
                      <span className="text-[10px] font-mono uppercase tracking-wider text-cyan-300">
                        Voice Target
                      </span>
                    )}
                  </div>

                  {task.description && (
                    <p className="text-xs text-slate-400 line-clamp-2">{task.description}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums text-slate-400">
                    <span className={PRIORITY_TEXT_COLORS[task.priority]}>
                      {task.priority}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{task.agentId.replace(/_/g, ' ')}</span>
                    {recurrenceLabel && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-cyan-300">
                          <Repeat className="w-3 h-3" />
                          {recurrenceLabel}
                        </span>
                      </>
                    )}
                    {task.dueAt && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Due {task.dueAt}</span>
                      </>
                    )}
                    {stats.total > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-cyan-300">
                          {stats.completed}/{stats.total} ({stats.percent}%)
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Compact action controls */}
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    playStarkCue('nav');
                    setFocusedTaskId(isFocused ? null : task.id);
                  }}
                  title="Set as target task for voice commands"
                  aria-label={`Focus voice commands on ${task.title}`}
                  className={`p-1 rounded-md transition-colors ${
                    isFocused
                      ? 'text-cyan-300 bg-cyan-500/15'
                      : 'text-slate-500 hover:text-cyan-300'
                  }`}
                >
                  <Crosshair className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => startEditingTask(task)}
                  aria-label={`Edit ${task.title}`}
                  className="p-1 text-slate-400 hover:text-cyan-300"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => void deleteTaskRecord(task.id)}
                  className="p-1 text-slate-500 hover:text-red-400"
                  aria-label={`Delete ${task.title}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {compactKanban ? (
              <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-cyan-500/10">
                <div className="flex items-center gap-1">
                  {prevCol && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleStatusChange(task, prevCol.status)}
                      title={`Move back to ${prevCol.label}`}
                      aria-label={`Move ${task.title} to ${prevCol.label}`}
                      className="p-1 rounded border border-cyan-500/20 bg-[#02060D] text-slate-400 hover:text-cyan-200 disabled:opacity-45"
                    >
                      <ArrowLeft className="w-3 h-3" />
                    </button>
                  )}
                  {nextCol && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleStatusChange(task, nextCol.status)}
                      title={`Move forward to ${nextCol.label}`}
                      aria-label={`Move ${task.title} to ${nextCol.label}`}
                      className="p-1 rounded border border-cyan-500/20 bg-[#02060D] text-slate-400 hover:text-cyan-200 disabled:opacity-45"
                    >
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={breakingDownId !== null || emergencyStop}
                    onClick={() => void handleBreakdownExistingTask(task)}
                    title="Auto-plan sub-tasks"
                    aria-label={`AI breakdown for ${task.title}`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium rounded border border-cyan-500/25 bg-[#02060D] text-cyan-200 hover:bg-cyan-500/15 disabled:opacity-45 whitespace-nowrap"
                  >
                    <Sparkles className="w-2.5 h-2.5 text-amber-300" />
                    {breakingDownId === task.id ? '...' : 'Plan'}
                  </button>

                  <select
                    aria-label={`Priority for ${task.title}`}
                    disabled={isBusy}
                    value={task.priority}
                    onChange={(e) =>
                      void handlePriorityChange(
                        task,
                        e.target.value as TaskRecord['priority'],
                      )
                    }
                    className="bg-[#02060D] border border-cyan-500/20 rounded px-1.5 py-0.5 text-[10px] text-slate-300 focus:outline-none focus:border-cyan-400"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Med</option>
                    <option value="high">High</option>
                    <option value="critical">Crit</option>
                  </select>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-end gap-1.5 pt-0.5">
                <button
                  type="button"
                  disabled={breakingDownId !== null || emergencyStop}
                  onClick={() => void handleBreakdownExistingTask(task)}
                  title="Generate sub-tasks and nested checklist items"
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-cyan-500/25 bg-[#02060D] text-cyan-200 hover:bg-cyan-500/15 disabled:opacity-45 whitespace-nowrap"
                >
                  <Sparkles className="w-3 h-3 text-amber-300" />
                  {breakingDownId === task.id ? 'Planning...' : 'AI Breakdown'}
                </button>

                <select
                  aria-label={`Status for ${task.title}`}
                  disabled={isBusy}
                  value={task.status}
                  onChange={(e) =>
                    void handleStatusChange(
                      task,
                      e.target.value as TaskRecord['status'],
                    )
                  }
                  className="bg-[#02060D] border border-cyan-500/20 rounded-md px-2 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-cyan-400"
                >
                  {(Object.keys(STATUS_LABELS) as TaskRecord['status'][]).map((st) => (
                    <option key={st} value={st}>
                      {STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>

                <select
                  aria-label={`Priority for ${task.title}`}
                  disabled={isBusy}
                  value={task.priority}
                  onChange={(e) =>
                    void handlePriorityChange(
                      task,
                      e.target.value as TaskRecord['priority'],
                    )
                  }
                  className="bg-[#02060D] border border-cyan-500/20 rounded-md px-2 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-cyan-400"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
            )}

            {stats.total > 0 && (
              <div className="h-1 w-full rounded-full bg-slate-800/90 overflow-hidden">
                <div
                  className={`h-full transition-[width] duration-300 ${
                    stats.percent === 100 ? 'bg-emerald-400' : 'bg-cyan-400'
                  }`}
                  style={{ width: `${stats.percent}%` }}
                />
              </div>
            )}

            {isExpanded && (
              <div className={compactKanban ? '' : 'pl-5'}>
                <TaskChecklistTree
                  subtasks={subtasks}
                  disabled={isBusy}
                  defaultAgentId={task.agentId}
                  runningSubtaskId={runningSubtaskId}
                  onChange={(next) => saveTaskSubtasks(task, next)}
                  onExecuteSubtask={(subtask, chosenAgent) =>
                    handleExecuteSubtaskAgent(task, subtask, chosenAgent)
                  }
                />
              </div>
            )}
          </>
        )}
      </article>
    );
  };

  return (
    <div className="space-y-4">
      <TaskVoiceBar
        busy={voiceBusy}
        emergencyStop={emergencyStop}
        voiceFeedback={voiceFeedback}
        onToggleVoiceFeedback={() => setVoiceFeedback((v) => !v)}
        lastTranscript={lastTranscript}
        lastResultText={lastResultText}
        lastError={lastVoiceError}
        onCommandTranscript={executeVoiceCommand}
      />

      <TaskAnalyticsChartWidget tasks={orderedTasks} />

      {/* Top Queue Toolbar (shared for List and Kanban views) */}
      <div className="hud-panel rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-sm font-display font-semibold tracking-wider uppercase text-cyan-200">
              Project Breakdown &amp; Board
            </h2>
            <div className="text-xs font-mono tabular-nums text-slate-400">
              <span>{filtered.length} shown</span>
              <span aria-hidden="true"> · </span>
              <span>{queueStats.open} open</span>
              <span aria-hidden="true"> · </span>
              <span>{queueStats.completed} done</span>
              {queueStats.subTotal > 0 && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="text-cyan-300">
                    {queueStats.subDone}/{queueStats.subTotal} steps
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Kanban Board vs List Toggle */}
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#02060D] border border-cyan-500/20">
              <button
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setLayoutMode('kanban');
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  layoutMode === 'kanban'
                    ? 'bg-cyan-500/20 text-cyan-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Columns3 className="w-3.5 h-3.5" />
                Kanban Board
              </button>
              <button
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setLayoutMode('list');
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  layoutMode === 'list'
                    ? 'bg-cyan-500/20 text-cyan-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <LayoutList className="w-3.5 h-3.5" />
                List
              </button>
            </div>

            {layoutMode === 'kanban' && (
              <button
                type="button"
                onClick={() => setKanbanComposerOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-cyan-500 text-slate-950 hover:bg-cyan-400 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                New Task
              </button>
            )}

            {filtered.length > 0 && (
              <button
                type="button"
                onClick={() => handleExpandAll(!allExpanded)}
                className="px-2.5 py-1 text-xs font-medium rounded-md border border-cyan-500/20 bg-[#02060D] text-slate-300 hover:text-cyan-200 whitespace-nowrap"
              >
                {allExpanded ? 'Collapse All' : 'Expand All'}
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          {layoutMode === 'list' && (
            <div className="flex flex-wrap items-center gap-1 p-1 bg-[#02060D] border border-cyan-500/20 rounded-lg">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'open', label: 'Open' },
                  { id: 'in_progress', label: 'In Progress' },
                  { id: 'completed', label: 'Completed' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    playStarkCue('nav');
                    setFilter(f.id);
                  }}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    filter === f.id
                      ? 'bg-cyan-500/20 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}

          <select
            aria-label="Filter by priority"
            value={priorityFilter}
            onChange={(e) =>
              setPriorityFilter(e.target.value as 'all' | TaskRecord['priority'])
            }
            className="bg-[#02060D] border border-cyan-500/20 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-cyan-400"
          >
            <option value="all">All Priorities</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>

          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search tasks, assigned agents, or nested sub-tasks..."
              className="w-full bg-[#02060D] border border-cyan-500/20 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
          </div>
        </div>
      </div>

      {layoutMode === 'kanban' ? (
        <div className="space-y-4">
          {kanbanComposerOpen && <div className="max-w-2xl">{taskComposerForm}</div>}

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
            {KANBAN_COLUMNS.map((col) => {
              const colTasks = filtered.filter((t) => t.status === col.status);
              const isDropActive = dragOverColumn === col.status;
              const isQuickAdding = addingInColumn === col.status;

              return (
                <section
                  key={col.status}
                  aria-label={`${col.label} Kanban column`}
                  onDragOver={(e) => {
                    if (!draggingTaskId) return;
                    e.preventDefault();
                    setDragOverColumn(col.status);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                      if (dragOverColumn === col.status) setDragOverColumn(null);
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const sourceId =
                      draggingTaskId || e.dataTransfer.getData('text/jarvis-task');
                    setDraggingTaskId(null);
                    setDragOverTarget(null);
                    setDragOverColumn(null);
                    if (!sourceId) return;
                    void handleReorderDrop(sourceId, null, col.status, 'after');
                  }}
                  className={`rounded-xl border bg-[#030812]/80 p-3 space-y-3 min-h-[320px] flex flex-col transition-colors ${
                    isDropActive ? 'border-cyan-400 bg-cyan-500/10' : col.accentClass
                  }`}
                >
                  <div className="flex items-center justify-between pb-2 border-b border-cyan-500/15">
                    <div className="flex items-center gap-2">
                      <h3 className={`text-xs font-display font-semibold uppercase tracking-wider ${col.accentClass.split(' ')[0]}`}>
                        {col.label}
                      </h3>
                      <span className="text-[11px] font-mono tabular-nums text-slate-400">
                        {colTasks.length}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setAddingInColumn(isQuickAdding ? null : col.status);
                        setColumnQuickTitle('');
                      }}
                      title={`Add task directly to ${col.label}`}
                      aria-label={`Add task to ${col.label}`}
                      className="p-1 rounded text-slate-400 hover:text-cyan-200 hover:bg-cyan-500/10"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {isQuickAdding && (
                    <div className="flex items-center gap-1.5 pb-1">
                      <input
                        type="text"
                        autoFocus
                        value={columnQuickTitle}
                        onChange={(e) => setColumnQuickTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleQuickAddToColumn(col.status);
                          } else if (e.key === 'Escape') {
                            setAddingInColumn(null);
                          }
                        }}
                        placeholder={`New task in ${col.label}...`}
                        className="flex-1 min-w-0 bg-[#02060D] border border-cyan-400/50 rounded-md px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={!columnQuickTitle.trim() || creating}
                        onClick={() => void handleQuickAddToColumn(col.status)}
                        className="px-2.5 py-1.5 text-[11px] font-semibold bg-cyan-500 text-slate-950 rounded-md hover:bg-cyan-400 disabled:opacity-45 whitespace-nowrap shrink-0"
                      >
                        Add
                      </button>
                    </div>
                  )}

                  {colTasks.length === 0 ? (
                    <div className="flex-1 flex items-center justify-center rounded-lg border border-dashed border-cyan-500/15 py-10 text-center text-xs text-slate-500">
                      {isDropActive ? `Drop to move to ${col.label}` : 'Drag tasks here'}
                    </div>
                  ) : (
                    <div className="space-y-2.5 flex-1">
                      {colTasks.map((task) => renderTaskCard(task, true))}
                      {isDropActive && (
                        <div className="rounded-lg border border-dashed border-cyan-400/60 bg-cyan-500/5 py-2.5 text-center text-[11px] font-mono text-cyan-300">
                          Drop here to move to {col.label}
                        </div>
                      )}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-4">{taskComposerForm}</div>

          <div className="lg:col-span-8 space-y-3">
            {filtered.length === 0 ? (
              <div className="hud-panel rounded-xl p-8 text-center text-sm text-slate-400">
                {tasks.length === 0
                  ? 'No tasks yet. Create one manually or say "Create task ..." using voice commands above.'
                  : 'No tasks match the selected filter or search query.'}
              </div>
            ) : (
              filtered.map((task) => renderTaskCard(task, false))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
