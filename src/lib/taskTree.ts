import type { TaskRecurrence, TaskRecord, TaskSubtask, TaskVoicePlannedSubtask } from '../types/jarvis';

export const MAX_SUBTASKS_PER_TASK = 40;
export const MAX_NESTING_DEPTH = 3; // 0 = Sub-task, 1 = Checklist item, 2 = Nested item, 3 = Deep step

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

export function generateSubtaskId(): string {
  const rand = Math.random().toString(36).slice(2, 7);
  return `st_${Date.now().toString(36)}_${rand}`;
}

export function sanitizeSubtaskId(raw: unknown): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 64);
  if (cleaned && VALID_ID_RE.test(cleaned)) {
    return cleaned;
  }
  return generateSubtaskId();
}

export function sanitizeSubtasks(rawList: TaskSubtask[] | undefined | null): TaskSubtask[] {
  if (!Array.isArray(rawList) || rawList.length === 0) return [];

  const sliced = rawList.slice(0, MAX_SUBTASKS_PER_TASK);
  const seenIds = new Set<string>();
  const intermediate: TaskSubtask[] = [];

  for (const item of sliced) {
    if (!item || typeof item !== 'object') continue;
    const title = String(item.title || '').trim().slice(0, 200);
    if (!title) continue;

    let id = sanitizeSubtaskId(item.id);
    while (seenIds.has(id)) {
      id = generateSubtaskId();
    }
    seenIds.add(id);

    const rawParent =
      item.parentId === null || item.parentId === undefined || item.parentId === ''
        ? null
        : sanitizeSubtaskId(item.parentId);

    const nextItem: TaskSubtask = {
      id,
      parentId: rawParent === id ? null : rawParent,
      title,
      completed: Boolean(item.completed),
    };
    if (typeof item.agentId === 'string' && item.agentId.trim()) {
      nextItem.agentId = item.agentId.trim().slice(0, 64);
    }
    if (typeof item.lastOutput === 'string' && item.lastOutput.trim()) {
      nextItem.lastOutput = item.lastOutput.trim().slice(0, 1000);
    }
    intermediate.push(nextItem);
  }

  // Ensure every parentId points to an existing item in the list without cycles
  const byId = new Map(intermediate.map((item) => [item.id, item]));
  return intermediate.map((item) => {
    if (!item.parentId || !byId.has(item.parentId)) {
      return { ...item, parentId: null };
    }
    // Break cycles or clamp depth to MAX_NESTING_DEPTH
    const visited = new Set<string>([item.id]);
    let currId: string | null = item.parentId;
    let depth = 0;
    while (currId) {
      if (visited.has(currId)) {
        return { ...item, parentId: null };
      }
      visited.add(currId);
      depth += 1;
      if (depth > MAX_NESTING_DEPTH) {
        // Reattach to top-level or shallower ancestor
        return { ...item, parentId: null };
      }
      const parent = byId.get(currId);
      currId = parent ? parent.parentId : null;
    }
    return item;
  });
}

export interface SubtaskTreeNode {
  item: TaskSubtask;
  depth: number;
  children: SubtaskTreeNode[];
  descendantTotal: number;
  descendantCompleted: number;
}

export function buildSubtaskTree(subtasks: TaskSubtask[] | undefined): SubtaskTreeNode[] {
  const clean = sanitizeSubtasks(subtasks);
  const childrenMap = new Map<string | null, TaskSubtask[]>();

  for (const st of clean) {
    const key = st.parentId ?? null;
    const list = childrenMap.get(key) ?? [];
    list.push(st);
    childrenMap.set(key, list);
  }

  const buildBranch = (parentId: string | null, depth: number): SubtaskTreeNode[] => {
    const items = childrenMap.get(parentId) ?? [];
    return items.map((item) => {
      const children =
        depth < MAX_NESTING_DEPTH ? buildBranch(item.id, depth + 1) : [];
      let descendantTotal = 0;
      let descendantCompleted = 0;
      for (const child of children) {
        descendantTotal += 1 + child.descendantTotal;
        descendantCompleted += (child.item.completed ? 1 : 0) + child.descendantCompleted;
      }
      return {
        item,
        depth,
        children,
        descendantTotal,
        descendantCompleted,
      };
    });
  };

  return buildBranch(null, 0);
}

export function getSubtaskDepth(subtasks: TaskSubtask[], targetId: string): number {
  const byId = new Map(subtasks.map((s) => [s.id, s]));
  let depth = 0;
  let curr = byId.get(targetId)?.parentId ?? null;
  const seen = new Set<string>([targetId]);
  while (curr && !seen.has(curr)) {
    seen.add(curr);
    depth += 1;
    curr = byId.get(curr)?.parentId ?? null;
  }
  return depth;
}

export function getSubtaskStats(subtasks?: TaskSubtask[]): {
  total: number;
  completed: number;
  percent: number;
} {
  if (!Array.isArray(subtasks) || subtasks.length === 0) {
    return { total: 0, completed: 0, percent: 0 };
  }
  const total = subtasks.length;
  const completed = subtasks.filter((s) => s.completed).length;
  const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
  return { total, completed, percent };
}

export function toggleSubtaskItem(
  subtasks: TaskSubtask[],
  targetId: string,
  forceCompleted?: boolean,
): TaskSubtask[] {
  return sanitizeSubtasks(
    subtasks.map((s) =>
      s.id === targetId
        ? {
            ...s,
            completed: typeof forceCompleted === 'boolean' ? forceCompleted : !s.completed,
          }
        : s,
    ),
  );
}

export function updateSubtaskTitle(
  subtasks: TaskSubtask[],
  targetId: string,
  nextTitle: string,
): TaskSubtask[] {
  const clean = nextTitle.trim().slice(0, 200);
  if (!clean) return subtasks;
  return sanitizeSubtasks(
    subtasks.map((s) => (s.id === targetId ? { ...s, title: clean } : s)),
  );
}

export function deleteSubtaskBranch(subtasks: TaskSubtask[], targetId: string): TaskSubtask[] {
  const toDelete = new Set<string>([targetId]);
  let added = true;
  while (added) {
    added = false;
    for (const s of subtasks) {
      if (s.parentId && toDelete.has(s.parentId) && !toDelete.has(s.id)) {
        toDelete.add(s.id);
        added = true;
      }
    }
  }
  return sanitizeSubtasks(subtasks.filter((s) => !toDelete.has(s.id)));
}

export function indentSubtask(subtasks: TaskSubtask[], targetId: string): TaskSubtask[] {
  const target = subtasks.find((s) => s.id === targetId);
  if (!target) return subtasks;
  const currentDepth = getSubtaskDepth(subtasks, targetId);
  if (currentDepth >= MAX_NESTING_DEPTH) return subtasks;

  const siblings = subtasks.filter((s) => (s.parentId ?? null) === (target.parentId ?? null));
  const idx = siblings.findIndex((s) => s.id === targetId);
  if (idx <= 0) return subtasks;

  const newParent = siblings[idx - 1];
  return sanitizeSubtasks(
    subtasks.map((s) => (s.id === targetId ? { ...s, parentId: newParent.id } : s)),
  );
}

export function outdentSubtask(subtasks: TaskSubtask[], targetId: string): TaskSubtask[] {
  const target = subtasks.find((s) => s.id === targetId);
  if (!target || !target.parentId) return subtasks;
  const parent = subtasks.find((s) => s.id === target.parentId);
  const nextParentId = parent ? parent.parentId : null;
  return sanitizeSubtasks(
    subtasks.map((s) => (s.id === targetId ? { ...s, parentId: nextParentId } : s)),
  );
}

export function reorderSubtaskItem(
  subtasks: TaskSubtask[],
  sourceId: string,
  targetId: string,
): TaskSubtask[] {
  if (sourceId === targetId) return subtasks;
  const sourceIdx = subtasks.findIndex((s) => s.id === sourceId);
  const targetIdx = subtasks.findIndex((s) => s.id === targetId);
  if (sourceIdx === -1 || targetIdx === -1) return subtasks;
  const copy = [...subtasks];
  const [moved] = copy.splice(sourceIdx, 1);
  // Align parentId to target's parent so sibling ordering feels consistent
  const updatedMoved: TaskSubtask = {
    ...moved,
    parentId: subtasks[targetIdx].parentId,
  };
  copy.splice(targetIdx, 0, updatedMoved);
  return sanitizeSubtasks(copy);
}

export function resetSubtasksForRecurrence(subtasks?: TaskSubtask[]): TaskSubtask[] {
  if (!Array.isArray(subtasks) || subtasks.length === 0) return [];
  return sanitizeSubtasks(
    subtasks.map((s) => ({
      ...s,
      completed: false,
    })),
  );
}

export function computeNextDueDate(
  currentDueAt: string | undefined,
  recurrence: TaskRecurrence,
): string {
  const base =
    currentDueAt && /^\d{4}-\d{2}-\d{2}$/.test(currentDueAt.trim())
      ? new Date(`${currentDueAt.trim()}T12:00:00Z`)
      : new Date();
  if (Number.isNaN(base.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  const d = new Date(base.getTime());
  if (recurrence === 'daily') {
    d.setUTCDate(d.getUTCDate() + 1);
  } else if (recurrence === 'weekdays') {
    d.setUTCDate(d.getUTCDate() + 1);
    while (d.getUTCDay() === 0 || d.getUTCDay() === 6) {
      d.setUTCDate(d.getUTCDate() + 1);
    }
  } else if (recurrence === 'weekly') {
    d.setUTCDate(d.getUTCDate() + 7);
  } else if (recurrence === 'monthly') {
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return d.toISOString().slice(0, 10);
}

export function appendPlannedSubtasks(
  existing: TaskSubtask[],
  plannedItems: TaskVoicePlannedSubtask[],
  targetParentId: string | null = null,
): TaskSubtask[] {
  const next = [...existing];
  const baseDepth = targetParentId ? getSubtaskDepth(existing, targetParentId) + 1 : 0;

  for (const planned of plannedItems) {
    if (next.length >= MAX_SUBTASKS_PER_TASK) break;
    const parentTitle = String(planned.title || '').trim().slice(0, 200);
    if (!parentTitle) continue;

    const parentSubId = generateSubtaskId();
    next.push({
      id: parentSubId,
      parentId: baseDepth <= MAX_NESTING_DEPTH ? targetParentId : null,
      title: parentTitle,
      completed: false,
    });

    if (Array.isArray(planned.children) && baseDepth + 1 <= MAX_NESTING_DEPTH) {
      for (const childTitleRaw of planned.children) {
        if (next.length >= MAX_SUBTASKS_PER_TASK) break;
        const childTitle = String(childTitleRaw || '').trim().slice(0, 200);
        if (!childTitle) continue;
        next.push({
          id: generateSubtaskId(),
          parentId: parentSubId,
          title: childTitle,
          completed: false,
        });
      }
    }
  }

  return sanitizeSubtasks(next);
}

const ORDINAL_MAP: Record<string, number> = {
  first: 1,
  '1st': 1,
  one: 1,
  second: 2,
  '2nd': 2,
  two: 2,
  third: 3,
  '3rd': 3,
  three: 3,
  fourth: 4,
  '4th': 4,
  four: 4,
  fifth: 5,
  '5th': 5,
  five: 5,
  sixth: 6,
  '6th': 6,
  six: 6,
  last: -1,
};

export function findBestTaskMatch(tasks: TaskRecord[], queryRaw: string): TaskRecord | null {
  if (tasks.length === 0) return null;
  const q = queryRaw.trim().toLowerCase();
  if (!q) return null;

  const ordMatch = q.match(/\b(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|sixth|6th|last|task\s+#?(\d+))\b/);
  if (ordMatch) {
    const num = ordMatch[2] ? Number(ordMatch[2]) : ORDINAL_MAP[ordMatch[1]];
    if (num === -1) return tasks[tasks.length - 1] ?? null;
    if (num && num >= 1 && num <= tasks.length) return tasks[num - 1];
  }

  let best: TaskRecord | null = null;
  let bestScore = 0;
  const queryTerms = q.split(/\W+/).filter((t) => t.length > 1);

  for (const task of tasks) {
    const titleLower = task.title.toLowerCase();
    if (titleLower === q) return task;
    let score = 0;
    if (titleLower.includes(q)) score += 6;
    if (q.includes(titleLower) && titleLower.length > 3) score += 4;
    for (const term of queryTerms) {
      if (titleLower.includes(term)) score += 1.5;
      else if (task.description.toLowerCase().includes(term)) score += 0.5;
    }
    if (score > bestScore) {
      bestScore = score;
      best = task;
    }
  }

  return bestScore >= 1 ? best : null;
}

export function findBestSubtaskMatch(
  subtasks: TaskSubtask[],
  queryRaw: string,
): TaskSubtask | null {
  if (subtasks.length === 0) return null;
  const q = queryRaw.trim().toLowerCase();
  if (!q) return null;

  const ordMatch = q.match(
    /\b(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|sixth|6th|last|(?:subtask|step|item|checklist)\s+#?(\d+))\b/,
  );
  if (ordMatch) {
    const num = ordMatch[2] ? Number(ordMatch[2]) : ORDINAL_MAP[ordMatch[1]];
    if (num === -1) return subtasks[subtasks.length - 1] ?? null;
    if (num && num >= 1 && num <= subtasks.length) return subtasks[num - 1];
  }

  let best: TaskSubtask | null = null;
  let bestScore = 0;
  const queryTerms = q.split(/\W+/).filter((t) => t.length > 1);

  for (const st of subtasks) {
    const titleLower = st.title.toLowerCase();
    if (titleLower === q) return st;
    let score = 0;
    if (titleLower.includes(q)) score += 6;
    if (q.includes(titleLower) && titleLower.length > 3) score += 4;
    for (const term of queryTerms) {
      if (titleLower.includes(term)) score += 1.5;
    }
    if (score > bestScore) {
      bestScore = score;
      best = st;
    }
  }

  return bestScore >= 1 ? best : null;
}
