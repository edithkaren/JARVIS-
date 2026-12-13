import { useState } from 'react';
import { Play, Plus, Trash2, Workflow } from 'lucide-react';
import { authedFetch } from '../../lib/apiClient';
import {
  createAutomationRecord,
  deleteAutomationRecord,
  logAgentRun,
  updateAutomationRecord,
} from '../../lib/firestoreService';
import { AGENT_CATALOG } from '../../server/agents';
import { playStarkCue } from '../../lib/starkSound';
import { useJarvisStore } from '../../store/useJarvisStore';
import type { AgentId, AutomationRecord } from '../../types/jarvis';

interface AutomationViewProps {
  automations: AutomationRecord[];
}

export function AutomationView({ automations }: AutomationViewProps) {
  const emergencyStop = useJarvisStore((s) => s.emergencyStop);
  const pushNotification = useJarvisStore((s) => s.pushNotification);

  const [name, setName] = useState('');
  const [triggerType, setTriggerType] = useState<'schedule' | 'webhook' | 'manual'>('schedule');
  const [scheduleExpr, setScheduleExpr] = useState('0 8 * * 1-5');
  const [targetAgent, setTargetAgent] = useState<AgentId>('personal_assistant');
  const [actionPrompt, setActionPrompt] = useState('');
  const [creating, setCreating] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !actionPrompt.trim() || creating) return;
    playStarkCue('confirm');
    setCreating(true);
    try {
      await createAutomationRecord({
        name: name.trim(),
        triggerType,
        scheduleExpr: scheduleExpr.trim() || 'manual',
        targetAgent,
        actionPrompt: actionPrompt.trim(),
      });
      setName('');
      setActionPrompt('');
      pushNotification({
        title: 'Workflow saved',
        message: 'New automation workflow added to your studio.',
        level: 'success',
      });
    } finally {
      setCreating(false);
    }
  };

  const handleRunWorkflow = async (wf: AutomationRecord) => {
    if (emergencyStop || runningId) return;
    playStarkCue('activate');
    setRunningId(wf.id);
    await updateAutomationRecord(wf.id, { status: 'running' });
    try {
      const res = await authedFetch<{
        reply: string;
        agentId: string;
        agentName: string;
        durationMs: number;
      }>('/api/agents/execute', {
        method: 'POST',
        body: JSON.stringify({
          agentId: wf.targetAgent,
          prompt: wf.actionPrompt,
        }),
      });
      await updateAutomationRecord(wf.id, {
        status: 'succeeded',
        lastOutput: res.reply.slice(0, 7500),
      });
      await logAgentRun({
        agentId: res.agentId,
        agentName: res.agentName,
        intent: `Automation: ${wf.name}`,
        status: 'completed',
        inputSummary: wf.actionPrompt,
        outputSummary: res.reply,
        durationMs: res.durationMs,
      });
    } catch (err) {
      await updateAutomationRecord(wf.id, {
        status: 'failed',
        lastOutput: err instanceof Error ? err.message : 'Execution failed',
      });
    } finally {
      setRunningId(null);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <form
        onSubmit={handleCreate}
        className="lg:col-span-4 hud-panel rounded-xl p-5 space-y-4 h-fit"
      >
        <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
          <Plus className="w-4 h-4 text-cyan-400" />
          New Automation Workflow
        </h2>

        <div className="space-y-1.5">
          <label className="text-xs text-slate-400">Workflow Name</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Morning Executive Brief"
            className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-cyan-400"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="text-xs text-slate-400">Trigger</label>
            <select
              value={triggerType}
              onChange={(e) => setTriggerType(e.target.value as 'schedule' | 'webhook' | 'manual')}
              className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg px-2.5 py-2 text-xs text-slate-100"
            >
              <option value="schedule">Schedule (Cron)</option>
              <option value="manual">Manual Trigger</option>
              <option value="webhook">Webhook Event</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs text-slate-400">Schedule / Interval</label>
            <input
              type="text"
              value={scheduleExpr}
              onChange={(e) => setScheduleExpr(e.target.value)}
              className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg px-3 py-2 text-xs font-mono text-slate-100"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs text-slate-400">Target Agent</label>
          <select
            value={targetAgent}
            onChange={(e) => setTargetAgent(e.target.value as AgentId)}
            className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg px-3 py-2 text-xs text-slate-100"
          >
            {AGENT_CATALOG.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs text-slate-400">Execution Directive</label>
          <textarea
            rows={4}
            value={actionPrompt}
            onChange={(e) => setActionPrompt(e.target.value)}
            placeholder="Describe the exact steps the agent should execute..."
            className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg p-3 text-sm text-slate-100 focus:outline-none focus:border-cyan-400"
          />
        </div>

        <button
          type="submit"
          disabled={creating || !name.trim() || !actionPrompt.trim()}
          className="w-full py-2.5 text-sm font-semibold bg-cyan-500 text-slate-950 rounded-lg hover:bg-cyan-400 disabled:opacity-50 transition-colors"
        >
          {creating ? 'Saving...' : 'Create Workflow'}
        </button>
      </form>

      <div className="lg:col-span-8 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
            <Workflow className="w-4 h-4 text-cyan-400" />
            Configured Workflows ({automations.length})
          </h2>
        </div>

        {automations.length === 0 ? (
          <div className="hud-panel rounded-xl p-8 text-center text-sm text-slate-400">
            No automation workflows created yet. Build a scheduled or on-demand agent pipeline on
            the left.
          </div>
        ) : (
          <div className="space-y-3">
            {automations.map((wf) => (
              <div
                key={wf.id}
                className="hud-panel rounded-xl p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">{wf.name}</h3>
                    <div className="text-xs text-slate-400 mt-0.5">
                      {wf.targetAgent.replace('_', ' ')} · {wf.triggerType} ({wf.scheduleExpr}) ·{' '}
                      <span className="font-mono text-cyan-300">{wf.status}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={emergencyStop || runningId === wf.id}
                      onClick={() => handleRunWorkflow(wf)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-cyan-500 text-slate-950 rounded-lg hover:bg-cyan-400 disabled:opacity-50"
                    >
                      <Play className="w-3.5 h-3.5" />
                      {runningId === wf.id ? 'Running...' : 'Run Now'}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteAutomationRecord(wf.id)}
                      className="p-1.5 text-slate-400 hover:text-red-400"
                      aria-label={`Delete ${wf.name}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <p className="text-xs text-slate-300">{wf.actionPrompt}</p>
                {wf.lastOutput && (
                  <div className="rounded-lg border border-cyan-500/20 bg-[#02060D] p-3 text-xs text-slate-300 whitespace-pre-wrap max-h-48 overflow-y-auto">
                    {wf.lastOutput}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
