import { useState } from 'react';
import { CheckCircle2, Circle, Plus, Trash2 } from 'lucide-react';
import {
  createTaskRecord,
  deleteTaskRecord,
  updateTaskRecord,
} from '../../lib/firestoreService';
import { AGENT_CATALOG } from '../../server/agents';
import { playStarkCue } from '../../lib/starkSound';
import type { TaskRecord } from '../../types/jarvis';

interface TasksViewProps {
  tasks: TaskRecord[];
}

export function TasksView({ tasks }: TasksViewProps) {
  const [filter, setFilter] = useState<'all' | 'open' | 'completed'>('all');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<'low' | 'medium' | 'high' | 'critical'>('medium');
  const [dueAt, setDueAt] = useState('');
  const [agentId, setAgentId] = useState('personal_assistant');
  const [creating, setCreating] = useState(false);

  const filtered = tasks.filter((t) => {
    if (filter === 'open') return t.status === 'todo' || t.status === 'in_progress';
    if (filter === 'completed') return t.status === 'completed';
    return true;
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || creating) return;
    playStarkCue('confirm');
    setCreating(true);
    try {
      await createTaskRecord({
        title: title.trim(),
        description: description.trim(),
        priority,
        dueAt: dueAt.trim(),
        agentId,
      });
      setTitle('');
      setDescription('');
      setDueAt('');
    } finally {
      setCreating(false);
    }
  };

  const toggleStatus = async (task: TaskRecord) => {
    playStarkCue('nav');
    const nextStatus = task.status === 'completed' ? 'todo' : 'completed';
    await updateTaskRecord(task.id, { status: nextStatus });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <form
        onSubmit={handleCreate}
        className="lg:col-span-4 hud-panel rounded-xl p-5 space-y-4 h-fit"
      >
        <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
          <Plus className="w-4 h-4 text-cyan-400" />
          New Task or Reminder
        </h2>
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Task title"
          className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-cyan-400"
        />
        <textarea
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Notes or acceptance criteria..."
          className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg p-3 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
        />
        <div className="grid grid-cols-2 gap-3">
          <select
            value={priority}
            onChange={(e) =>
              setPriority(e.target.value as 'low' | 'medium' | 'high' | 'critical')
            }
            className="bg-[#02060D] border border-cyan-500/25 rounded-lg px-2.5 py-2 text-xs text-slate-200"
          >
            <option value="low">Low Priority</option>
            <option value="medium">Medium Priority</option>
            <option value="high">High Priority</option>
            <option value="critical">Critical</option>
          </select>
          <input
            type="date"
            value={dueAt}
            onChange={(e) => setDueAt(e.target.value)}
            className="bg-[#02060D] border border-cyan-500/25 rounded-lg px-2.5 py-2 text-xs text-slate-200"
          />
        </div>
        <select
          value={agentId}
          onChange={(e) => setAgentId(e.target.value)}
          className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg px-3 py-2 text-xs text-slate-200"
        >
          {AGENT_CATALOG.map((a) => (
            <option key={a.id} value={a.id}>
              Assign: {a.name}
            </option>
          ))}
        </select>
        <button
          type="submit"
          disabled={creating || !title.trim()}
          className="w-full py-2.5 text-sm font-semibold bg-cyan-500 text-slate-950 rounded-lg hover:bg-cyan-400 disabled:opacity-50"
        >
          {creating ? 'Creating...' : 'Add Task'}
        </button>
      </form>

      <div className="lg:col-span-8 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-100">
            Task Queue ({filtered.length})
          </h2>
          <div className="flex items-center gap-1 p-1 bg-[#040A16] border border-cyan-500/20 rounded-lg">
            {(['all', 'open', 'completed'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`px-3 py-1 text-xs font-medium rounded-md capitalize ${
                  filter === f ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="hud-panel rounded-xl p-8 text-center text-sm text-slate-400">
            No tasks match the selected filter.
          </div>
        ) : (
          <div className="hud-panel rounded-xl divide-y divide-slate-800/80">
            {filtered.map((task) => {
              const done = task.status === 'completed';
              return (
                <div key={task.id} className="p-4 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => toggleStatus(task)}
                      className="mt-0.5 text-slate-400 hover:text-cyan-400 shrink-0"
                    >
                      {done ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <Circle className="w-4 h-4" />
                      )}
                    </button>
                    <div className="min-w-0">
                      <div
                        className={`text-sm font-medium ${
                          done ? 'line-through text-slate-500' : 'text-slate-100'
                        }`}
                      >
                        {task.title}
                      </div>
                      {task.description && (
                        <p className="text-xs text-slate-400 mt-1">{task.description}</p>
                      )}
                      <div className="text-xs text-slate-500 mt-1">
                        {task.priority} priority · {task.agentId.replace('_', ' ')}
                        {task.dueAt ? ` · Due ${task.dueAt}` : ''}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteTaskRecord(task.id)}
                    className="p-1.5 text-slate-500 hover:text-red-400 shrink-0"
                    aria-label={`Delete ${task.title}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
