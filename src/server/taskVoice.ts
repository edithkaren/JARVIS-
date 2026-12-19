import { Type } from '@google/genai';
import type {
  AgentId,
  TaskSubtask,
  TaskVoiceCommandResult,
  TaskVoicePlannedSubtask,
} from '../types/jarvis.ts';
import { AGENT_CATALOG } from './agents.ts';
import { generateContentResilient, MODELS } from './gemini.ts';

export interface CompactTaskSnapshot {
  id: string;
  title: string;
  description?: string;
  status: 'todo' | 'in_progress' | 'completed' | 'cancelled';
  priority: 'low' | 'medium' | 'high' | 'critical';
  dueAt?: string;
  subtasks?: TaskSubtask[];
}

const VALID_AGENTS = new Set<AgentId>(AGENT_CATALOG.map((a) => a.id));

function resolveRelativeDate(text: string): string | undefined {
  const lower = text.toLowerCase();
  const isoMatch = lower.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch) return isoMatch[1];

  const now = new Date();
  if (/\btoday\b/.test(lower)) {
    return now.toISOString().slice(0, 10);
  }
  if (/\btomorrow\b/.test(lower)) {
    const d = new Date(now.getTime() + 86_400_000);
    return d.toISOString().slice(0, 10);
  }
  if (/\bnext week\b/.test(lower)) {
    const d = new Date(now.getTime() + 7 * 86_400_000);
    return d.toISOString().slice(0, 10);
  }
  return undefined;
}

function detectPriority(text: string): TaskVoiceCommandResult['priority'] | undefined {
  const lower = text.toLowerCase();
  if (/\b(critical|urgent|asap|p0)\b/.test(lower)) return 'critical';
  if (/\b(high priority|priority high|important|p1)\b/.test(lower)) return 'high';
  if (/\b(medium priority|priority medium|normal priority|p2)\b/.test(lower)) return 'medium';
  if (/\b(low priority|priority low|p3)\b/.test(lower)) return 'low';
  return undefined;
}

function scoreTitleMatch(haystack: string, needle: string): number {
  const h = haystack.toLowerCase().trim();
  const n = needle.toLowerCase().trim();
  if (!h || !n) return 0;
  if (h === n) return 10;
  let score = 0;
  if (h.includes(n)) score += 6;
  if (n.includes(h) && h.length > 3) score += 4;
  const terms = n.split(/\W+/).filter((t) => t.length > 1);
  for (const term of terms) {
    if (h.includes(term)) score += 1.5;
  }
  return score;
}

function findMatchingTask(
  tasks: CompactTaskSnapshot[],
  query: string,
): CompactTaskSnapshot | null {
  if (!query.trim() || tasks.length === 0) return null;
  let best: CompactTaskSnapshot | null = null;
  let bestScore = 0;
  for (const t of tasks) {
    const s = scoreTitleMatch(t.title, query);
    if (s > bestScore) {
      bestScore = s;
      best = t;
    }
  }
  return bestScore >= 1.5 ? best : null;
}

function findMatchingSubtask(
  tasks: CompactTaskSnapshot[],
  subQuery: string,
  preferredTaskId?: string | null,
): { task: CompactTaskSnapshot; subtask: TaskSubtask } | null {
  const pool = preferredTaskId
    ? tasks.filter((t) => t.id === preferredTaskId)
    : tasks;
  let best: { task: CompactTaskSnapshot; subtask: TaskSubtask } | null = null;
  let bestScore = 0;

  for (const task of pool) {
    for (const st of task.subtasks ?? []) {
      const s = scoreTitleMatch(st.title, subQuery);
      if (s > bestScore) {
        bestScore = s;
        best = { task, subtask: st };
      }
    }
  }
  return bestScore >= 1.5 ? best : null;
}

export function tryDeterministicTaskVoiceCommand(
  transcript: string,
  tasks: CompactTaskSnapshot[],
  selectedTaskId?: string | null,
): TaskVoiceCommandResult | null {
  const clean = transcript.trim();
  const lower = clean.toLowerCase().replace(/[?!.]+$/, '').trim();
  if (!lower) return null;

  // View & Expand/Collapse controls
  if (/^(expand|open)\s+(all|every)\s*(tasks?|subtasks?|checklists?)?$/.test(lower)) {
    return {
      action: 'expand_all',
      confidence: 0.96,
      expanded: true,
      spokenSummary: 'Expanded all task checklists.',
    };
  }
  if (/^(collapse|close|hide)\s+(all|every)\s*(tasks?|subtasks?|checklists?)?$/.test(lower)) {
    return {
      action: 'expand_all',
      confidence: 0.96,
      expanded: false,
      spokenSummary: 'Collapsed all task checklists.',
    };
  }

  // Filter commands
  if (/^(show|filter|view|display)\s+(all|every)\s*(tasks?)?$/.test(lower)) {
    return {
      action: 'filter_tasks',
      confidence: 0.96,
      filter: 'all',
      searchQuery: '',
      spokenSummary: 'Showing all tasks.',
    };
  }
  if (/^(show|filter|view|display)\s+(open|active|pending|todo|to do)\s*(tasks?)?$/.test(lower)) {
    return {
      action: 'filter_tasks',
      confidence: 0.96,
      filter: 'open',
      spokenSummary: 'Showing open tasks.',
    };
  }
  if (/^(show|filter|view|display)\s+(in progress|active work|working)\s*(tasks?)?$/.test(lower)) {
    return {
      action: 'filter_tasks',
      confidence: 0.96,
      filter: 'in_progress',
      spokenSummary: 'Showing in-progress tasks.',
    };
  }
  if (/^(show|filter|view|display)\s+(completed|done|finished)\s*(tasks?)?$/.test(lower)) {
    return {
      action: 'filter_tasks',
      confidence: 0.96,
      filter: 'completed',
      spokenSummary: 'Showing completed tasks.',
    };
  }
  const searchMatch = lower.match(/^(?:search|find|filter)\s+(?:tasks?\s+)?(?:for\s+|matching\s+)?(.+)$/);
  if (searchMatch && !/\b(clear|reset)\b/.test(searchMatch[1])) {
    const q = searchMatch[1].trim();
    return {
      action: 'filter_tasks',
      confidence: 0.9,
      filter: 'all',
      searchQuery: q,
      spokenSummary: `Filtering tasks matching ${q}.`,
    };
  }
  if (/^(clear|reset)\s+(search|filter|filters)$/.test(lower)) {
    return {
      action: 'filter_tasks',
      confidence: 0.95,
      filter: 'all',
      searchQuery: '',
      spokenSummary: 'Cleared task filters.',
    };
  }

  // Read / Summarize command
  if (
    /^(read|summarize|summary|brief|status|what are)\b.*\b(tasks?|queue|list|progress|subtasks?)\b/.test(
      lower,
    ) ||
    lower === 'read summary'
  ) {
    return {
      action: 'read_summary',
      confidence: 0.94,
      scope: 'open',
      spokenSummary: 'Summarizing your current task queue.',
    } as TaskVoiceCommandResult;
  }

  // Create task with optional "with subtasks ..."
  const createMatch = clean.match(
    /^(?:please\s+)?(?:create|add|new|make)\s+(?:a\s+)?(?:new\s+)?(?:task|reminder|todo|project)\s*(?:called|named|titled|:)?\s+(.+)$/i,
  );
  if (createMatch) {
    let body = createMatch[1].trim();
    let plannedItems: TaskVoicePlannedSubtask[] | undefined;
    const withSubMatch = body.match(/\bwith\s+(?:subtasks?|steps?|checklist)\s+(.+)$/i);
    if (withSubMatch) {
      body = body.slice(0, withSubMatch.index).trim();
      plannedItems = withSubMatch[1]
        .split(/,|;|\band\b/i)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 10)
        .map((title) => ({ title }));
    }

    const priority = detectPriority(body) ?? 'medium';
    const dueAt = resolveRelativeDate(body);
    const cleanedTitle = body
      .replace(/\b(with\s+)?(critical|high|medium|low)\s+priority\b/gi, '')
      .replace(/\bpriority\s+(critical|high|medium|low)\b/gi, '')
      .replace(/\bdue\s+(today|tomorrow|next week|\d{4}-\d{2}-\d{2})\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (cleanedTitle) {
      return {
        action: 'create_task',
        confidence: 0.92,
        title: cleanedTitle.slice(0, 200),
        priority,
        dueAt: dueAt ?? '',
        items: plannedItems,
        spokenSummary: plannedItems?.length
          ? `Created task "${cleanedTitle}" with ${plannedItems.length} subtasks.`
          : `Created task "${cleanedTitle}".`,
      };
    }
  }

  // Quick subtask toggle (check / uncheck / complete / finish)
  const toggleSubMatch = clean.match(
    /^(?:please\s+)?(check|uncheck|complete|finish|mark|toggle)\s+(?:the\s+)?(?:subtask|checklist item|step|item)\s+(.+?)(?:\s+(?:done|complete|completed|incomplete|as\s+done|as\s+complete))?(?:\s+(?:on|in|for|under)\s+(.+))?$/i,
  );
  if (toggleSubMatch) {
    const verb = toggleSubMatch[1].toLowerCase();
    const subQuery = toggleSubMatch[2].trim();
    const taskQuery = toggleSubMatch[3]?.trim() || '';
    const explicitTask = taskQuery ? findMatchingTask(tasks, taskQuery) : null;
    const hit = findMatchingSubtask(
      tasks,
      subQuery,
      explicitTask?.id ?? selectedTaskId ?? undefined,
    ) ?? findMatchingSubtask(tasks, subQuery);
    if (hit) {
      const completed =
        verb === 'uncheck'
          ? false
          : verb === 'toggle'
            ? !hit.subtask.completed
            : !/\b(incomplete|todo|open|uncheck)\b/i.test(clean);
      return {
        action: 'toggle_subtask',
        confidence: 0.9,
        taskId: hit.task.id,
        subtaskId: hit.subtask.id,
        completed,
        spokenSummary: `${completed ? 'Checked' : 'Unchecked'} "${hit.subtask.title}" in ${hit.task.title}.`,
      };
    }
  }

  // Quick task completion / reopen / in-progress
  const completeTaskMatch = clean.match(
    /^(?:please\s+)?(?:complete|finish|done with|close)\s+(?:task\s+)?(.+)$/i,
  );
  if (completeTaskMatch) {
    const matched = findMatchingTask(tasks, completeTaskMatch[1]);
    if (matched) {
      return {
        action: 'update_task',
        confidence: 0.9,
        taskId: matched.id,
        status: 'completed',
        spokenSummary: `Marked task "${matched.title}" as completed.`,
      };
    }
  }

  const deleteTaskMatch = clean.match(
    /^(?:please\s+)?(?:delete|remove)\s+task\s+(.+)$/i,
  );
  if (deleteTaskMatch) {
    const matched = findMatchingTask(tasks, deleteTaskMatch[1]);
    if (matched) {
      return {
        action: 'delete_task',
        confidence: 0.9,
        taskId: matched.id,
        spokenSummary: `Deleted task "${matched.title}".`,
      };
    }
  }

  return null;
}

export async function generateTaskBreakdown(input: {
  title: string;
  description?: string;
}): Promise<TaskVoicePlannedSubtask[]> {
  const cleanTitle = input.title.trim().slice(0, 200);
  const cleanDesc = (input.description || '').trim().slice(0, 600);

  try {
    const response = await generateContentResilient(
      {
        model: MODELS.LITE,
        contents: `Break down this project task into 3 to 5 clear sub-tasks, each with 2 actionable nested checklist sub-items.\nTask title: ${cleanTitle}\nNotes: ${cleanDesc || 'None'}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              items: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    children: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                  },
                  required: ['title', 'children'],
                },
              },
            },
            required: ['items'],
          },
        },
      },
      { allowLiteFallback: false, maxRetries: 1 },
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      items?: Array<{ title?: string; children?: string[] }>;
    };
    const cleaned = (parsed.items ?? [])
      .slice(0, 6)
      .map((item) => ({
        title: String(item.title || '').trim().slice(0, 180),
        children: Array.isArray(item.children)
          ? item.children.map((c) => String(c || '').trim().slice(0, 180)).filter(Boolean).slice(0, 4)
          : [],
      }))
      .filter((item) => item.title.length > 0);

    if (cleaned.length > 0) return cleaned;
  } catch {
    // Graceful domain-structured fallback when AI quota is saturated
  }

  return [
    {
      title: `Scope & requirements for ${cleanTitle.slice(0, 80)}`,
      children: ['Define success criteria and deliverables', 'Confirm constraints and dependencies'],
    },
    {
      title: 'Core execution & implementation',
      children: ['Complete primary milestone draft', 'Integrate supporting resources or agents'],
    },
    {
      title: 'Verification & sign-off',
      children: ['Review against acceptance criteria', 'Finalize and mark task complete'],
    },
  ];
}

export async function parseTaskVoiceCommand(input: {
  transcript: string;
  tasks: CompactTaskSnapshot[];
  selectedTaskId?: string | null;
  currentTimeIso?: string;
}): Promise<TaskVoiceCommandResult> {
  const transcript = input.transcript.trim().slice(0, 1200);
  if (!transcript) {
    return {
      action: 'unknown',
      confidence: 0,
      spokenSummary: 'No speech was detected.',
    };
  }

  const deterministic = tryDeterministicTaskVoiceCommand(
    transcript,
    input.tasks,
    input.selectedTaskId,
  );
  if (deterministic) {
    return deterministic;
  }

  const compactContext = input.tasks.slice(0, 35).map((t, idx) => ({
    index: idx + 1,
    id: t.id,
    title: t.title,
    status: t.status,
    priority: t.priority,
    dueAt: t.dueAt || '',
    subtasks: (t.subtasks ?? []).slice(0, 25).map((st, sIdx) => ({
      index: sIdx + 1,
      id: st.id,
      parentId: st.parentId,
      title: st.title,
      completed: st.completed,
    })),
  }));

  const agentIds = AGENT_CATALOG.map((a) => a.id).join(', ');
  const nowIso = input.currentTimeIso || new Date().toISOString();

  try {
    const response = await generateContentResilient(
      {
        model: MODELS.LITE,
        contents: `You are the JARVIS Task Voice Command Interpreter. Convert the user's spoken voice command into one precise task operation using the active task list below.

Current ISO timestamp: ${nowIso}
Selected/focused task ID: ${input.selectedTaskId || 'none'}
Available agentIds: ${agentIds}

Active tasks and nested subtasks:
${JSON.stringify(compactContext)}

Spoken voice command:
"${transcript}"

Rules:
- For "create_task": set title, optional priority (low|medium|high|critical), optional dueAt (YYYY-MM-DD), optional agentId, and optional items (subtasks with optional nested children).
- For "add_subtask": match taskId from the list (or selectedTaskId if omitted/ambiguous), optionally match parentSubtaskId if adding a nested checklist item under an existing subtask, and provide items array.
- For "toggle_subtask": match both taskId and subtaskId from the list, and set completed (true to check/complete, false to uncheck/reopen; omit if purely toggling).
- For "delete_subtask": match taskId and subtaskId.
- For "update_task": match taskId and include only fields being changed (status, priority, dueAt, title, description, agentId).
- For "breakdown_task": match taskId and generate 3 to 5 logical subtasks (with 2 nested children each) in items.
- For "delete_task": match taskId.
- For "filter_tasks": set filter (all|open|in_progress|completed) and optional searchQuery.
- For "expand_all": set expanded boolean.
- For "read_summary": set spokenSummary summarizing open/in-progress/subtask status concisely.
- Keep spokenSummary crisp (under 20 words).`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              action: {
                type: Type.STRING,
                description:
                  'One of: create_task, add_subtask, toggle_subtask, delete_subtask, update_task, breakdown_task, delete_task, filter_tasks, expand_all, read_summary, unknown',
              },
              confidence: { type: Type.NUMBER },
              spokenSummary: { type: Type.STRING },
              taskId: { type: Type.STRING },
              subtaskId: { type: Type.STRING },
              parentSubtaskId: { type: Type.STRING },
              title: { type: Type.STRING },
              description: { type: Type.STRING },
              priority: { type: Type.STRING },
              status: { type: Type.STRING },
              dueAt: { type: Type.STRING },
              agentId: { type: Type.STRING },
              completed: { type: Type.BOOLEAN },
              items: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    children: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                  },
                  required: ['title'],
                },
              },
              filter: { type: Type.STRING },
              searchQuery: { type: Type.STRING },
              expanded: { type: Type.BOOLEAN },
            },
            required: ['action', 'confidence', 'spokenSummary'],
          },
        },
      },
      { allowLiteFallback: false, maxRetries: 1 },
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as TaskVoiceCommandResult;

    // Validate agentId, priority, status against known enums
    const safeAgent =
      parsed.agentId && VALID_AGENTS.has(parsed.agentId) ? parsed.agentId : undefined;

    const validPriorities = new Set(['low', 'medium', 'high', 'critical']);
    const safePriority =
      parsed.priority && validPriorities.has(parsed.priority) ? parsed.priority : undefined;

    const validStatuses = new Set(['todo', 'in_progress', 'completed', 'cancelled']);
    const safeStatus =
      parsed.status && validStatuses.has(parsed.status) ? parsed.status : undefined;

    const validFilters = new Set(['all', 'open', 'in_progress', 'completed']);
    const safeFilter =
      parsed.filter && validFilters.has(parsed.filter) ? parsed.filter : undefined;

    // Verify taskId exists if provided
    const validTaskIds = new Set(input.tasks.map((t) => t.id));
    const safeTaskId =
      parsed.taskId && validTaskIds.has(parsed.taskId)
        ? parsed.taskId
        : parsed.taskId
          ? findMatchingTask(input.tasks, parsed.taskId)?.id ?? null
          : null;

    if (parsed.action === 'breakdown_task' && (!parsed.items || parsed.items.length === 0)) {
      const target = input.tasks.find((t) => t.id === safeTaskId);
      if (target) {
        parsed.items = await generateTaskBreakdown({
          title: target.title,
          description: target.description,
        });
      }
    }

    return {
      ...parsed,
      taskId: safeTaskId,
      agentId: safeAgent,
      priority: safePriority,
      status: safeStatus,
      filter: safeFilter,
    };
  } catch (err) {
    // Fallback: if the user asked for breakdown or add without strict pattern match, fail gracefully
    return {
      action: 'unknown',
      confidence: 0,
      spokenSummary:
        err instanceof Error && /rate|quota|429/i.test(err.message)
          ? 'Voice parser is temporarily throttled. Try a direct command like "Add task ..." or "Show open tasks".'
          : `Could not match "${transcript}" to a task command.`,
    };
  }
}
