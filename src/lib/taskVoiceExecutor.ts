import { authedFetch } from './apiClient';
import {
  createTaskRecord,
  deleteTaskRecord,
  updateTaskRecord,
} from './firestoreService';
import { playStarkCue } from './starkSound';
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
} from './taskTree';
import type {
  NavScreen,
  TaskRecurrence,
  TaskRecord,
  TaskSubtask,
  TaskVoiceCommandResult,
  TaskVoicePlannedSubtask,
} from '../types/jarvis';

export const RECURRENCE_LABELS: Record<TaskRecurrence, string> = {
  none: 'One-time',
  daily: 'Daily',
  weekdays: 'Weekdays',
  weekly: 'Weekly',
  monthly: 'Monthly',
};

export interface TaskVoiceExecutionResult {
  ok: boolean;
  action?: TaskVoiceCommandResult['action'];
  spokenSummary: string;
  error?: string;
  forceSpeak?: boolean;
  focusTaskId?: string | null;
  expandTaskId?: string | null;
  celebratedTaskId?: string | null;
  recurrenceScheduled?: { title: string; nextDue: string; label: string } | null;
  uiFilter?: {
    filter?: 'all' | 'open' | 'in_progress' | 'completed';
    searchQuery?: string;
    expandAll?: boolean;
  };
}

/**
 * Determines whether a spoken transcript heard while the user is anywhere in JARVIS OS
 * should be dispatched directly to `/api/tasks/voice-command`.
 */
export function shouldRouteToTaskVoiceCommand(
  transcript: string,
  activeScreen: NavScreen,
): boolean {
  const lower = transcript.trim().toLowerCase().replace(/[?!.]+$/, '').trim();
  if (!lower) return false;

  // Explicit screen navigation always stays global (except task-queue filters like "show open tasks")
  const navMatch = lower.match(/^(?:open|go to|switch to|navigate to|view)\s+(.+)$/);
  if (navMatch) {
    const dest = navMatch[1].trim();
    if (
      /\b(dashboard|command center|home|world monitor|radar|globe|map|live feed|news|voice|ai voice|agents?|automations?|workflows?|research|memory|chat|conversations?|knowledge|docs|integrations?|workspace|gmail|calendar|drive|settings?|tasks?|kanban|todo)\b/.test(
        dest,
      )
    ) {
      return false;
    }
  }

  // Explicit global actions (HUD toggle, research, run workflow)
  if (/\b(wireframe|holographic|hud mode|toggle mode|switch mode)\b/.test(lower)) {
    return false;
  }
  if (/^(?:research|search web for|look up|investigate)\s+/.test(lower)) {
    return false;
  }
  if (/^(?:run|trigger|execute|start)\s+(?:workflow|automation)\s+/.test(lower)) {
    return false;
  }

  // Single short screen names always navigate
  if (
    lower.split(/\s+/).length <= 2 &&
    /\b(dashboard|radar|voice|agents?|automations?|workflows?|research|memory|chat|knowledge|workspace|settings?)\b/.test(
      lower,
    )
  ) {
    return false;
  }

  // When already on the Tasks view, every remaining spoken phrase targets tasks
  if (activeScreen === 'tasks') {
    return true;
  }

  // Globally, route any task, subtask, checklist, priority, queue, or completion command directly
  return (
    /\b(tasks?|todos?|to-do|checklists?|sub-?tasks?|subtasks?|kanban|queue summary|task summary|open tasks?|completed tasks?|in progress tasks?|high priority|critical priority|low priority|medium priority)\b/.test(
      lower,
    ) ||
    /\b(mark|check|uncheck|complete|finish|close|reopen|delete|remove|drop|rename|reschedule|move|break\s*down|outline|plan|expand|collapse)\b/.test(
      lower,
    ) &&
      /\b(task|todo|item|step|checklist|sub-?task|done|completed|progress|priority|due|tomorrow|today|all|board)\b/.test(
        lower,
      ) ||
    /^(?:remind me to|i need to|add|create|new)\s+(?:a\s+)?(?:task|todo|reminder|checklist|sub-?task)\b/.test(
      lower,
    ) ||
    /\bread\s+(?:my\s+)?(?:task|todo|queue)\b/.test(lower) ||
    /\b(?:what(?:'s| are)\s+my\s+(?:open\s+)?tasks?|how many tasks?)\b/.test(lower)
  );
}

async function spawnNextRecurrence(
  task: TaskRecord,
): Promise<{ title: string; nextDue: string; label: string } | null> {
  if (!task.recurrence || task.recurrence === 'none') return null;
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
  return {
    title: task.title,
    nextDue,
    label: RECURRENCE_LABELS[task.recurrence],
  };
}

async function saveSubtasksWithRollup(
  task: TaskRecord,
  nextSubtasks: TaskSubtask[],
): Promise<{
  autoCompleted: boolean;
  recurrenceScheduled: { title: string; nextDue: string; label: string } | null;
}> {
  const clean = sanitizeSubtasks(nextSubtasks);
  const stats = getSubtaskStats(clean);
  const allDone = stats.total > 0 && stats.completed === stats.total;
  const reopenRequired =
    (task.status === 'completed' || task.status === 'cancelled') && !allDone;
  const autoComplete =
    allDone && task.status !== 'completed' && task.status !== 'cancelled';

  await updateTaskRecord(task.id, {
    ...(reopenRequired ? { status: 'todo' as const } : {}),
    ...(autoComplete ? { status: 'completed' as const } : {}),
    subtasks: clean,
  });

  let recurrenceScheduled: { title: string; nextDue: string; label: string } | null = null;
  if (autoComplete) {
    recurrenceScheduled = await spawnNextRecurrence(task);
  }
  return { autoCompleted: autoComplete, recurrenceScheduled };
}

export async function executeTaskVoiceCommand(opts: {
  transcript: string;
  tasks: TaskRecord[];
  selectedTaskId?: string | null;
}): Promise<TaskVoiceExecutionResult> {
  const clean = opts.transcript.trim();
  if (!clean) {
    return { ok: false, spokenSummary: '', error: 'Empty command.' };
  }

  const orderedTasks = [...opts.tasks].sort((a, b) => {
    const aOrd = typeof a.order === 'number' ? a.order : Number.MAX_SAFE_INTEGER;
    const bOrd = typeof b.order === 'number' ? b.order : Number.MAX_SAFE_INTEGER;
    return aOrd - bOrd;
  });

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
      selectedTaskId: opts.selectedTaskId ?? null,
    }),
  });

  const resolveTargetTask = (): TaskRecord | null => {
    if (cmd.taskId) {
      const exact = orderedTasks.find((t) => t.id === cmd.taskId);
      if (exact) return exact;
      const byName = findBestTaskMatch(orderedTasks, cmd.taskId);
      if (byName) return byName;
    }
    if (opts.selectedTaskId) {
      const focused = orderedTasks.find((t) => t.id === opts.selectedTaskId);
      if (focused) return focused;
    }
    return findBestTaskMatch(orderedTasks, clean) ?? orderedTasks[0] ?? null;
  };

  let finalMessage = cmd.spokenSummary || 'Command executed.';
  let focusTaskId: string | null | undefined;
  let expandTaskId: string | null | undefined;
  let celebratedTaskId: string | null = null;
  let recurrenceScheduled: { title: string; nextDue: string; label: string } | null = null;
  let forceSpeak = false;
  let uiFilter: TaskVoiceExecutionResult['uiFilter'];

  switch (cmd.action) {
    case 'create_task': {
      const taskTitle = (cmd.title || clean).trim().slice(0, 200);
      const initialSubs = cmd.items?.length ? appendPlannedSubtasks([], cmd.items) : [];
      const nextOrder =
        orderedTasks.reduce((max, t) => Math.max(max, t.order ?? 0), 0) + 10;
      const newId = await createTaskRecord({
        title: taskTitle,
        description: (cmd.description || '').slice(0, 2000),
        priority: cmd.priority || 'medium',
        dueAt: cmd.dueAt || '',
        agentId: cmd.agentId || 'personal_assistant',
        subtasks: initialSubs,
        order: nextOrder,
      });
      if (newId) {
        focusTaskId = newId;
        expandTaskId = newId;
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
        cmd.items && cmd.items.length > 0 ? cmd.items : [{ title: cmd.title || clean }];
      let parentSubId = cmd.parentSubtaskId || null;
      if (parentSubId && !(target.subtasks ?? []).some((s) => s.id === parentSubId)) {
        const matchedParent = findBestSubtaskMatch(target.subtasks ?? [], parentSubId);
        parentSubId = matchedParent?.id ?? null;
      }
      const nextSubs = appendPlannedSubtasks(target.subtasks ?? [], itemsToAdd, parentSubId);
      const rollup = await saveSubtasksWithRollup(target, nextSubs);
      recurrenceScheduled = rollup.recurrenceScheduled;
      if (rollup.autoCompleted) celebratedTaskId = target.id;
      expandTaskId = target.id;
      focusTaskId = target.id;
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
      const rollup = await saveSubtasksWithRollup(target, nextSubs);
      recurrenceScheduled = rollup.recurrenceScheduled;
      if (rollup.autoCompleted) celebratedTaskId = target.id;
      expandTaskId = target.id;
      focusTaskId = target.id;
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
      const matchedSub =
        (cmd.subtaskId && existingSubs.find((s) => s.id === cmd.subtaskId)) ||
        findBestSubtaskMatch(existingSubs, cmd.subtaskId || cmd.title || clean);
      if (!matchedSub) {
        throw new Error(`Could not locate that sub-task inside "${target.title}".`);
      }
      const nextSubs = toggleSubtaskItem(existingSubs, matchedSub.id, cmd.completed);
      const rollup = await saveSubtasksWithRollup(target, nextSubs);
      recurrenceScheduled = rollup.recurrenceScheduled;
      if (rollup.autoCompleted) celebratedTaskId = target.id;
      expandTaskId = target.id;
      focusTaskId = target.id;
      playStarkCue(rollup.autoCompleted ? 'confirm' : 'nav');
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
      await saveSubtasksWithRollup(target, nextSubs);
      focusTaskId = target.id;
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
        celebratedTaskId = target.id;
        recurrenceScheduled = await spawnNextRecurrence(target);
      }
      focusTaskId = target.id;
      playStarkCue('confirm');
      break;
    }

    case 'delete_task': {
      const target = resolveTargetTask();
      if (!target) {
        throw new Error('No matching task found to delete.');
      }
      await deleteTaskRecord(target.id);
      if (opts.selectedTaskId === target.id) {
        focusTaskId = null;
      }
      playStarkCue('nav');
      break;
    }

    case 'filter_tasks': {
      uiFilter = {
        ...(cmd.filter ? { filter: cmd.filter } : {}),
        ...(cmd.searchQuery !== undefined ? { searchQuery: cmd.searchQuery } : {}),
      };
      playStarkCue('nav');
      break;
    }

    case 'expand_all': {
      uiFilter = { expandAll: Boolean(cmd.expanded) };
      playStarkCue('nav');
      break;
    }

    case 'read_summary': {
      const openList = orderedTasks.filter(
        (t) => t.status === 'todo' || t.status === 'in_progress',
      );
      const highList = openList.filter(
        (t) => t.priority === 'critical' || t.priority === 'high',
      );
      let subTotal = 0;
      let subDone = 0;
      for (const t of orderedTasks) {
        const st = getSubtaskStats(t.subtasks);
        subTotal += st.total;
        subDone += st.completed;
      }
      finalMessage =
        openList.length === 0
          ? `All ${orderedTasks.length} tasks are completed. Your active queue is clear.`
          : `You have ${openList.length} open task${openList.length === 1 ? '' : 's'}, ${highList.length} high or critical priority, and ${subDone} of ${subTotal} checklist steps completed. Top item: ${openList[0].title}.`;
      forceSpeak = true;
      playStarkCue('nav');
      break;
    }

    default: {
      return {
        ok: false,
        action: cmd.action,
        spokenSummary: '',
        error: cmd.spokenSummary || `Unrecognized command: "${clean}"`,
      };
    }
  }

  return {
    ok: true,
    action: cmd.action,
    spokenSummary: finalMessage,
    forceSpeak,
    focusTaskId,
    expandTaskId,
    celebratedTaskId,
    recurrenceScheduled,
    uiFilter,
  };
}
