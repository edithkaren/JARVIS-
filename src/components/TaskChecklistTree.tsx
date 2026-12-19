import { useMemo, useState } from 'react';
import {
  Bot,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  CornerDownRight,
  GripVertical,
  IndentDecrease,
  IndentIncrease,
  Loader2,
  Pencil,
  Play,
  Plus,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildSubtaskTree,
  deleteSubtaskBranch,
  generateSubtaskId,
  indentSubtask,
  MAX_NESTING_DEPTH,
  MAX_SUBTASKS_PER_TASK,
  outdentSubtask,
  reorderSubtaskItem,
  sanitizeSubtasks,
  toggleSubtaskItem,
  updateSubtaskTitle,
  type SubtaskTreeNode,
} from '../lib/taskTree';
import { playStarkCue } from '../lib/starkSound';
import { AGENT_CATALOG } from '../server/agents';
import type { AgentId, TaskSubtask } from '../types/jarvis';

interface TaskChecklistTreeProps {
  subtasks: TaskSubtask[];
  disabled?: boolean;
  defaultAgentId?: string;
  runningSubtaskId?: string | null;
  onChange: (nextSubtasks: TaskSubtask[]) => Promise<void> | void;
  onExecuteSubtask?: (subtask: TaskSubtask, agentId: AgentId) => Promise<void> | void;
}

export function TaskChecklistTree({
  subtasks,
  disabled = false,
  defaultAgentId = 'personal_assistant',
  runningSubtaskId = null,
  onChange,
  onExecuteSubtask,
}: TaskChecklistTreeProps) {
  const tree = useMemo(() => buildSubtaskTree(subtasks), [subtasks]);

  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});
  const [outputOpenIds, setOutputOpenIds] = useState<Record<string, boolean>>({});
  const [addingUnderId, setAddingUnderId] = useState<string | null>(null);
  const [childDraft, setChildDraft] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [rootDraft, setRootDraft] = useState('');
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  const atLimit = subtasks.length >= MAX_SUBTASKS_PER_TASK;

  const toggleCollapse = (id: string) => {
    setCollapsedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleAddRoot = async () => {
    const clean = rootDraft.trim().slice(0, 200);
    if (!clean || disabled || atLimit) return;
    playStarkCue('confirm');
    const next = sanitizeSubtasks([
      ...subtasks,
      {
        id: generateSubtaskId(),
        parentId: null,
        title: clean,
        completed: false,
      },
    ]);
    setRootDraft('');
    await onChange(next);
  };

  const handleAddChild = async (parentId: string) => {
    const clean = childDraft.trim().slice(0, 200);
    if (!clean || disabled || atLimit) return;
    playStarkCue('confirm');
    const next = sanitizeSubtasks([
      ...subtasks,
      {
        id: generateSubtaskId(),
        parentId,
        title: clean,
        completed: false,
      },
    ]);
    setChildDraft('');
    setAddingUnderId(null);
    setCollapsedIds((prev) => ({ ...prev, [parentId]: false }));
    await onChange(next);
  };

  const handleSaveEdit = async (id: string) => {
    const clean = editDraft.trim().slice(0, 200);
    if (!clean || disabled) {
      setEditingId(null);
      return;
    }
    playStarkCue('nav');
    const next = updateSubtaskTitle(subtasks, id, clean);
    setEditingId(null);
    await onChange(next);
  };

  const handleAssignAgent = async (subtaskId: string, nextAgentId: string) => {
    if (disabled) return;
    playStarkCue('nav');
    const next = sanitizeSubtasks(
      subtasks.map((s) =>
        s.id === subtaskId
          ? { ...s, agentId: nextAgentId || undefined }
          : s,
      ),
    );
    await onChange(next);
  };

  const renderNode = (node: SubtaskTreeNode, siblingIndex: number) => {
    const { item, depth, children, descendantTotal, descendantCompleted } = node;
    const isCollapsed = Boolean(collapsedIds[item.id]);
    const hasChildren = children.length > 0;
    const isAddingChild = addingUnderId === item.id;
    const isEditing = editingId === item.id;
    const canNestDeeper = depth < MAX_NESTING_DEPTH && !atLimit;
    const canIndent = siblingIndex > 0 && depth < MAX_NESTING_DEPTH;
    const canOutdent = item.parentId !== null;
    const isRunning = runningSubtaskId === item.id;
    const assignedAgentId = (item.agentId || defaultAgentId || 'personal_assistant') as AgentId;
    const assignedAgentMeta = AGENT_CATALOG.find((a) => a.id === assignedAgentId);
    const hasOutput = Boolean(item.lastOutput && item.lastOutput.trim().length > 0);
    const showOutput = outputOpenIds[item.id] ?? isRunning;
    const isDragOver = dragOverId === item.id && draggingId !== item.id;

    return (
      <div key={item.id} className="space-y-1">
        <div
          draggable={!disabled && !isEditing}
          onDragStart={(e) => {
            e.stopPropagation();
            setDraggingId(item.id);
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/jarvis-subtask', item.id);
          }}
          onDragOver={(e) => {
            if (!draggingId || draggingId === item.id) return;
            e.preventDefault();
            e.stopPropagation();
            setDragOverId(item.id);
          }}
          onDragLeave={() => {
            if (dragOverId === item.id) setDragOverId(null);
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const sourceId =
              draggingId || e.dataTransfer.getData('text/jarvis-subtask');
            setDraggingId(null);
            setDragOverId(null);
            if (!sourceId || sourceId === item.id || disabled) return;
            playStarkCue('nav');
            void onChange(reorderSubtaskItem(subtasks, sourceId, item.id));
          }}
          onDragEnd={() => {
            setDraggingId(null);
            setDragOverId(null);
          }}
          className={`group flex flex-wrap items-center justify-between gap-2 py-1 px-1.5 rounded-md transition-colors ${
            isDragOver
              ? 'border border-cyan-400/70 bg-cyan-500/15'
              : 'hover:bg-cyan-500/5 border border-transparent'
          } ${draggingId === item.id ? 'opacity-50' : ''}`}
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            {!disabled && !isEditing && (
              <span
                className="text-slate-600 hover:text-cyan-300 cursor-grab active:cursor-grabbing shrink-0"
                title="Drag to reorder sub-task"
                aria-hidden="true"
              >
                <GripVertical className="w-3 h-3" />
              </span>
            )}

            {hasChildren ? (
              <button
                type="button"
                onClick={() => toggleCollapse(item.id)}
                aria-label={isCollapsed ? `Expand ${item.title}` : `Collapse ${item.title}`}
                className="p-0.5 text-slate-500 hover:text-cyan-300 shrink-0"
              >
                {isCollapsed ? (
                  <ChevronRight className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            ) : (
              <span className="w-3.5 shrink-0" aria-hidden="true" />
            )}

            <button
              type="button"
              disabled={disabled || isRunning}
              onClick={() => {
                playStarkCue('nav');
                void onChange(toggleSubtaskItem(subtasks, item.id));
              }}
              aria-label={`Toggle checklist item ${item.title}`}
              className="text-slate-400 hover:text-cyan-300 shrink-0 disabled:opacity-50"
            >
              {item.completed ? (
                <CheckSquare className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Square className="w-3.5 h-3.5" />
              )}
            </button>

            {isEditing ? (
              <div className="flex items-center gap-1 flex-1 min-w-0">
                <input
                  type="text"
                  autoFocus
                  value={editDraft}
                  onChange={(e) => setEditDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSaveEdit(item.id);
                    } else if (e.key === 'Escape') {
                      setEditingId(null);
                    }
                  }}
                  className="flex-1 min-w-0 bg-[#02060D] border border-cyan-400/50 rounded px-2 py-0.5 text-xs text-slate-100 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleSaveEdit(item.id)}
                  aria-label="Save checklist item"
                  className="p-0.5 text-emerald-400 hover:text-emerald-300"
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setEditingId(null)}
                  aria-label="Cancel edit"
                  className="p-0.5 text-slate-400 hover:text-slate-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <span
                  onDoubleClick={() => {
                    if (disabled) return;
                    setEditingId(item.id);
                    setEditDraft(item.title);
                  }}
                  className={`text-xs truncate ${
                    item.completed ? 'line-through text-slate-500' : 'text-slate-200'
                  }`}
                  title={item.title}
                >
                  {item.title}
                </span>
                {descendantTotal > 0 && (
                  <span className="text-[10px] font-mono tabular-nums text-cyan-300/80 shrink-0">
                    {descendantCompleted}/{descendantTotal}
                  </span>
                )}
                {item.agentId && (
                  <span className="text-[10px] font-mono text-violet-300/90 inline-flex items-center gap-0.5 shrink-0">
                    <Bot className="w-2.5 h-2.5" />
                    {assignedAgentMeta?.name.replace(' Agent', '') || item.agentId}
                  </span>
                )}
                {hasOutput && (
                  <button
                    type="button"
                    onClick={() =>
                      setOutputOpenIds((prev) => ({ ...prev, [item.id]: !showOutput }))
                    }
                    className="text-[10px] font-mono text-emerald-300 hover:text-emerald-200 whitespace-nowrap shrink-0"
                  >
                    {showOutput ? 'Hide Result' : 'View Result'}
                  </button>
                )}
              </div>
            )}
          </div>

          {!isEditing && (
            <div className="flex items-center gap-1 opacity-90 sm:opacity-75 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
              {onExecuteSubtask && (
                <div className="inline-flex items-center gap-1">
                  <select
                    aria-label={`Assign agent to ${item.title}`}
                    disabled={disabled || isRunning}
                    value={assignedAgentId}
                    onChange={(e) => void handleAssignAgent(item.id, e.target.value)}
                    className="bg-[#02060D] border border-cyan-500/20 rounded px-1.5 py-0.5 text-[10px] text-slate-300 focus:outline-none focus:border-cyan-400 max-w-[92px]"
                  >
                    {AGENT_CATALOG.map((ag) => (
                      <option key={ag.id} value={ag.id}>
                        {ag.name.replace(' Agent', '')}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={disabled || isRunning}
                    onClick={() => {
                      playStarkCue('activate');
                      setOutputOpenIds((prev) => ({ ...prev, [item.id]: true }));
                      void onExecuteSubtask(item, assignedAgentId);
                    }}
                    title={`Auto-execute "${item.title}" with ${assignedAgentMeta?.name || assignedAgentId}`}
                    aria-label={`Run AI agent for ${item.title}`}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold rounded border border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-45 whitespace-nowrap"
                  >
                    {isRunning ? (
                      <Loader2 className="w-2.5 h-2.5 animate-spin" />
                    ) : (
                      <Play className="w-2.5 h-2.5" />
                    )}
                    {isRunning ? 'Running' : 'Run'}
                  </button>
                </div>
              )}

              {canNestDeeper && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    setAddingUnderId(isAddingChild ? null : item.id);
                    setChildDraft('');
                  }}
                  title="Add nested checklist item"
                  aria-label={`Add nested item under ${item.title}`}
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] text-cyan-300 hover:text-cyan-200 hover:bg-cyan-500/10 rounded whitespace-nowrap"
                >
                  <CornerDownRight className="w-3 h-3" />
                  Step
                </button>
              )}
              {canIndent && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    playStarkCue('nav');
                    void onChange(indentSubtask(subtasks, item.id));
                  }}
                  title="Nest under previous item"
                  aria-label={`Indent ${item.title}`}
                  className="p-1 text-slate-400 hover:text-cyan-300 rounded"
                >
                  <IndentIncrease className="w-3 h-3" />
                </button>
              )}
              {canOutdent && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    playStarkCue('nav');
                    void onChange(outdentSubtask(subtasks, item.id));
                  }}
                  title="Move up one level"
                  aria-label={`Outdent ${item.title}`}
                  className="p-1 text-slate-400 hover:text-cyan-300 rounded"
                >
                  <IndentDecrease className="w-3 h-3" />
                </button>
              )}
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  setEditingId(item.id);
                  setEditDraft(item.title);
                }}
                title="Rename item"
                aria-label={`Rename ${item.title}`}
                className="p-1 text-slate-400 hover:text-cyan-300 rounded"
              >
                <Pencil className="w-3 h-3" />
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  playStarkCue('nav');
                  void onChange(deleteSubtaskBranch(subtasks, item.id));
                }}
                title="Delete item and nested children"
                aria-label={`Delete ${item.title}`}
                className="p-1 text-slate-500 hover:text-red-400 rounded"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>

        {hasOutput && showOutput && (
          <div className="ml-6 rounded-md border border-emerald-500/25 bg-[#020B12] px-3 py-2 text-[11px] text-slate-300 whitespace-pre-wrap leading-relaxed">
            <div className="text-[10px] font-mono uppercase tracking-wider text-emerald-300 mb-1">
              Agent Execution Output
            </div>
            {item.lastOutput}
          </div>
        )}

        {(isAddingChild || (hasChildren && !isCollapsed)) && (
          <div className="ml-4 pl-3 border-l border-cyan-500/20 space-y-1">
            {hasChildren &&
              !isCollapsed &&
              children.map((child, idx) => renderNode(child, idx))}

            {isAddingChild && (
              <div className="flex items-center gap-1.5 py-1">
                <input
                  type="text"
                  autoFocus
                  value={childDraft}
                  onChange={(e) => setChildDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleAddChild(item.id);
                    } else if (e.key === 'Escape') {
                      setAddingUnderId(null);
                    }
                  }}
                  placeholder={`Add nested checklist item under "${item.title.slice(0, 28)}"...`}
                  className="flex-1 min-w-0 bg-[#02060D] border border-cyan-500/30 rounded px-2.5 py-1 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                />
                <button
                  type="button"
                  disabled={!childDraft.trim() || disabled}
                  onClick={() => void handleAddChild(item.id)}
                  className="px-2.5 py-1 text-[11px] font-semibold bg-cyan-500 text-slate-950 rounded hover:bg-cyan-400 disabled:opacity-45 whitespace-nowrap shrink-0"
                >
                  Add
                </button>
                <button
                  type="button"
                  onClick={() => setAddingUnderId(null)}
                  className="p-1 text-slate-400 hover:text-slate-200"
                  aria-label="Close nested input"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-2 pt-2 border-t border-cyan-500/15">
      {tree.length > 0 && (
        <div className="space-y-0.5">
          {tree.map((node, idx) => renderNode(node, idx))}
        </div>
      )}

      <div className="flex items-center gap-2 pt-1">
        <input
          type="text"
          value={rootDraft}
          disabled={disabled || atLimit}
          onChange={(e) => setRootDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void handleAddRoot();
            }
          }}
          placeholder={
            atLimit
              ? `Sub-task limit reached (${MAX_SUBTASKS_PER_TASK} max)`
              : 'Add sub-task or checklist step...'
          }
          className="flex-1 min-w-0 bg-[#02060D] border border-cyan-500/20 rounded-md px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400 disabled:opacity-50"
        />
        <button
          type="button"
          disabled={disabled || atLimit || !rootDraft.trim()}
          onClick={() => void handleAddRoot()}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-cyan-500/30 bg-[#020813] text-cyan-200 rounded-md hover:bg-cyan-500/15 disabled:opacity-45 whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          Sub-task
        </button>
      </div>
    </div>
  );
}
