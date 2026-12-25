import { useCallback, useEffect, useState } from 'react';
import {
  Clock,
  Copy,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Trash2,
  Webhook,
  Workflow,
} from 'lucide-react';
import { RadarAlertsPanel } from '../RadarAlertsPanel';
import { authedFetch } from '../../lib/apiClient';
import {
  createAutomationRecord,
  deleteAutomationRecord,
  generateWebhookSecret,
  logAgentRun,
  updateAutomationRecord,
} from '../../lib/firestoreService';
import { playStarkCue } from '../../lib/starkSound';
import { AGENT_CATALOG } from '../../server/agents';
import { useJarvisStore } from '../../store/useJarvisStore';
import type { AgentId, AutomationRecord } from '../../types/jarvis';

interface AutomationViewProps {
  automations: AutomationRecord[];
}

interface ServerRunItem {
  runId: string;
  automationId: string;
  automationName: string;
  agentName: string;
  triggerSource: 'cron' | 'webhook' | 'manual';
  status: 'succeeded' | 'failed';
  output: string;
  durationMs: number;
  executedAt: string;
}

const CRON_PRESETS = [
  { label: 'Every 15m', expr: 'every 15m' },
  { label: 'Hourly', expr: '0 * * * *' },
  { label: 'Weekdays 8 AM', expr: '0 8 * * 1-5' },
  { label: 'Daily 9 AM', expr: '0 9 * * *' },
  { label: 'Weekly Mon', expr: '0 9 * * 1' },
];

export function AutomationView({ automations }: AutomationViewProps) {
  const emergencyStop = useJarvisStore((s) => s.emergencyStop);
  const pushNotification = useJarvisStore((s) => s.pushNotification);
  const radarRules = useJarvisStore((s) => s.radarRules);
  const radarAlertHistory = useJarvisStore((s) => s.radarAlertHistory);
  const unreadRadarCount = radarAlertHistory.filter((h) => !h.acknowledged).length;

  const [automationTab, setAutomationTab] = useState<'workflows' | 'radar_alerts'>('workflows');
  const [name, setName] = useState('');
  const [triggerType, setTriggerType] = useState<'schedule' | 'webhook' | 'manual'>('schedule');
  const [scheduleExpr, setScheduleExpr] = useState('0 8 * * 1-5');
  const [targetAgent, setTargetAgent] = useState<AgentId>('personal_assistant');
  const [actionPrompt, setActionPrompt] = useState('');
  const [creating, setCreating] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [nextSchedules, setNextSchedules] = useState<Record<string, string | null>>({});
  const [serverRuns, setServerRuns] = useState<ServerRunItem[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const refreshSchedulerState = useCallback(async () => {
    try {
      const [syncRes, runsRes] = await Promise.all([
        authedFetch<{ nextSchedules: Record<string, string | null> }>('/api/automations/sync', {
          method: 'POST',
          body: JSON.stringify({
            automations: automations.map((a) => ({
              id: a.id,
              ownerId: a.ownerId,
              name: a.name,
              triggerType: a.triggerType,
              scheduleExpr: a.scheduleExpr,
              targetAgent: a.targetAgent,
              actionPrompt: a.actionPrompt,
              enabled: a.enabled,
              webhookSecret: a.webhookSecret,
              runCount: a.runCount ?? 0,
            })),
          }),
        }),
        authedFetch<{ runs: ServerRunItem[] }>('/api/automations/runs'),
      ]);
      setNextSchedules(syncRes.nextSchedules || {});
      setServerRuns(runsRes.runs || []);
    } catch {
      // Transient network errors ignored
    }
  }, [automations]);

  useEffect(() => {
    void refreshSchedulerState();
  }, [refreshSchedulerState]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !actionPrompt.trim() || creating) return;
    playStarkCue('confirm');
    setCreating(true);
    try {
      await createAutomationRecord({
        name: name.trim(),
        triggerType,
        scheduleExpr:
          triggerType === 'schedule' ? scheduleExpr.trim() || '0 * * * *' : triggerType,
        targetAgent,
        actionPrompt: actionPrompt.trim(),
        enabled: true,
      });
      setName('');
      setActionPrompt('');
      pushNotification({
        title: 'Workflow saved & armed',
        message: 'Added to server cron/webhook scheduler.',
        level: 'success',
      });
    } finally {
      setCreating(false);
    }
  };

  const handleRunWorkflow = async (
    wf: AutomationRecord,
    triggerSource: 'manual' | 'webhook' = 'manual',
  ) => {
    if (emergencyStop || runningId) return;
    playStarkCue('activate');
    setRunningId(wf.id);
    await updateAutomationRecord(wf.id, { status: 'running' });
    try {
      const event = await authedFetch<ServerRunItem>(`/api/automations/${wf.id}/trigger`, {
        method: 'POST',
        body: JSON.stringify({
          triggerSource,
          payload:
            triggerSource === 'webhook'
              ? { event: 'test_webhook', triggeredBy: 'JARVIS Studio', ts: new Date().toISOString() }
              : undefined,
        }),
      });
      await updateAutomationRecord(wf.id, {
        status: event.status,
        lastOutput: event.output.slice(0, 7500),
        lastRunAt: event.executedAt,
        runCount: (wf.runCount ?? 0) + 1,
      });
      await logAgentRun({
        agentId: wf.targetAgent,
        agentName: event.agentName,
        intent: `${triggerSource === 'webhook' ? 'Webhook' : 'Workflow'}: ${wf.name}`,
        status: event.status === 'succeeded' ? 'completed' : 'failed',
        inputSummary: wf.actionPrompt,
        outputSummary: event.output,
        durationMs: event.durationMs,
      });
      await authedFetch('/api/automations/runs/ack', {
        method: 'POST',
        body: JSON.stringify({ runIds: [event.runId] }),
      }).catch(() => undefined);
      void refreshSchedulerState();
    } catch (err) {
      await updateAutomationRecord(wf.id, {
        status: 'failed',
        lastOutput: err instanceof Error ? err.message : 'Execution failed',
      });
    } finally {
      setRunningId(null);
    }
  };

  const handleEnsureSecretAndCopy = async (wf: AutomationRecord) => {
    playStarkCue('nav');
    let secret = wf.webhookSecret;
    if (!secret) {
      secret = generateWebhookSecret();
      await updateAutomationRecord(wf.id, { webhookSecret: secret });
    }
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const url = `${origin}/api/webhooks/${wf.id}?token=${secret}`;
    await navigator.clipboard.writeText(url).catch(() => undefined);
    setCopiedId(wf.id);
    window.setTimeout(() => setCopiedId((prev) => (prev === wf.id ? null : prev)), 2500);
    pushNotification({
      title: 'Webhook URL copied',
      message: `POST ${url}`,
      level: 'info',
    });
  };

  const formatScheduleTime = (iso: string | null | undefined): string => {
    if (!iso) return 'Custom / Event-driven';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(undefined, {
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl border border-cyan-500/20 bg-[#02060D]">
          <button
            type="button"
            onClick={() => {
              playStarkCue('nav');
              setAutomationTab('workflows');
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              automationTab === 'workflows'
                ? 'bg-cyan-500/20 text-cyan-100 border border-cyan-400/40'
                : 'text-slate-400 hover:text-slate-100 border border-transparent'
            }`}
          >
            <Workflow className="w-3.5 h-3.5" />
            Cron &amp; Webhooks ({automations.length})
          </button>
          <button
            type="button"
            onClick={() => {
              playStarkCue('nav');
              setAutomationTab('radar_alerts');
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              automationTab === 'radar_alerts'
                ? 'bg-amber-500/20 text-amber-100 border border-amber-400/45'
                : 'text-slate-400 hover:text-slate-100 border border-transparent'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            Radar Alert Rules ({radarRules.filter((r) => r.enabled).length})
            {unreadRadarCount > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-rose-500/25 border border-rose-400/50 text-[10px] font-mono text-rose-200">
                {unreadRadarCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {automationTab === 'radar_alerts' ? (
        <RadarAlertsPanel />
      ) : (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <form
        onSubmit={handleCreate}
        className="lg:col-span-4 hud-panel rounded-xl p-5 space-y-4 h-fit"
      >
        <h2 className="text-sm font-display font-semibold tracking-wider uppercase text-cyan-200 flex items-center gap-2">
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
            <label className="text-xs text-slate-400">Trigger Mode</label>
            <select
              value={triggerType}
              onChange={(e) =>
                setTriggerType(e.target.value as 'schedule' | 'webhook' | 'manual')
              }
              className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg px-2.5 py-2 text-xs text-slate-100"
            >
              <option value="schedule">Cron Scheduler</option>
              <option value="webhook">Webhook Endpoint</option>
              <option value="manual">Manual Trigger</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs text-slate-400">
              {triggerType === 'schedule' ? 'Cron / Interval' : 'Trigger Mode'}
            </label>
            <input
              type="text"
              disabled={triggerType !== 'schedule'}
              value={triggerType === 'schedule' ? scheduleExpr : triggerType}
              onChange={(e) => setScheduleExpr(e.target.value)}
              placeholder="0 8 * * 1-5 or every 15m"
              className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg px-3 py-2 text-xs font-mono text-slate-100 disabled:opacity-50"
            />
          </div>
        </div>

        {triggerType === 'schedule' && (
          <div className="flex flex-wrap gap-1.5">
            {CRON_PRESETS.map((preset) => (
              <button
                key={preset.expr}
                type="button"
                onClick={() => setScheduleExpr(preset.expr)}
                className={`px-2 py-1 text-[11px] rounded border transition-colors ${
                  scheduleExpr === preset.expr
                    ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-200'
                    : 'border-cyan-500/20 bg-[#02060D] text-slate-400 hover:text-slate-200'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        )}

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
            placeholder="Describe the steps or analysis the agent should execute when triggered..."
            className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg p-3 text-sm text-slate-100 focus:outline-none focus:border-cyan-400"
          />
        </div>

        <button
          type="submit"
          disabled={creating || !name.trim() || !actionPrompt.trim()}
          className="w-full py-2.5 text-sm font-semibold bg-cyan-500 text-slate-950 rounded-lg hover:bg-cyan-400 disabled:opacity-50 transition-colors"
        >
          {creating ? 'Arming...' : 'Create & Arm Workflow'}
        </button>
      </form>

      <div className="lg:col-span-8 space-y-4">
        <div className="hud-panel rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Workflow className="w-4 h-4 text-cyan-400" />
            <h2 className="text-sm font-display font-semibold tracking-wider uppercase text-cyan-200">
              Configured Pipelines ({automations.length})
            </h2>
          </div>

          <button
            type="button"
            onClick={() => {
              playStarkCue('nav');
              void refreshSchedulerState();
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-cyan-500/25 bg-[#02060D] text-cyan-200 hover:bg-cyan-500/15"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Sync Scheduler
          </button>
        </div>

        {automations.length === 0 ? (
          <div className="hud-panel rounded-xl p-8 text-center text-sm text-slate-400">
            No automation workflows created yet. Build a cron-scheduled or webhook-triggered agent
            pipeline on the left.
          </div>
        ) : (
          <div className="space-y-3">
            {automations.map((wf) => {
              const nextIso = nextSchedules[wf.id];
              const origin = typeof window !== 'undefined' ? window.location.origin : '';
              const webhookUrl = wf.webhookSecret
                ? `${origin}/api/webhooks/${wf.id}?token=${wf.webhookSecret}`
                : `${origin}/api/webhooks/${wf.id}`;

              return (
                <div key={wf.id} className="hud-panel rounded-xl p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-slate-100">{wf.name}</h3>
                        <span
                          className={`text-[11px] font-mono ${
                            wf.enabled ? 'text-emerald-400' : 'text-slate-500'
                          }`}
                        >
                          {wf.enabled ? 'Armed' : 'Paused'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums text-slate-400">
                        <span>{wf.targetAgent.replace(/_/g, ' ')}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-cyan-300">
                          {wf.triggerType === 'schedule'
                            ? `Cron (${wf.scheduleExpr})`
                            : wf.triggerType}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{wf.runCount ?? 0} runs</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            wf.status === 'succeeded'
                              ? 'text-emerald-400'
                              : wf.status === 'failed'
                                ? 'text-red-400'
                                : 'text-cyan-300'
                          }
                        >
                          {wf.status}
                        </span>
                      </div>
                      {wf.triggerType === 'schedule' && wf.enabled && (
                        <div className="text-[11px] font-mono text-slate-400 flex items-center gap-1.5">
                          <Clock className="w-3 h-3 text-cyan-400" />
                          Next Cron Run: {formatScheduleTime(nextIso)}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          playStarkCue('nav');
                          void updateAutomationRecord(wf.id, { enabled: !wf.enabled });
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-cyan-500/25 bg-[#02060D] text-slate-200 hover:border-cyan-400/50 whitespace-nowrap"
                      >
                        {wf.enabled ? (
                          <>
                            <Pause className="w-3 h-3 text-amber-300" />
                            Pause
                          </>
                        ) : (
                          <>
                            <Play className="w-3 h-3 text-emerald-400" />
                            Arm
                          </>
                        )}
                      </button>

                      {wf.triggerType === 'webhook' && (
                        <button
                          type="button"
                          disabled={emergencyStop || runningId === wf.id}
                          onClick={() => void handleRunWorkflow(wf, 'webhook')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-cyan-500/30 bg-[#020813] text-cyan-200 hover:bg-cyan-500/15 disabled:opacity-45 whitespace-nowrap"
                        >
                          <Send className="w-3 h-3" />
                          Test Webhook
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={emergencyStop || runningId === wf.id}
                        onClick={() => void handleRunWorkflow(wf, 'manual')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-cyan-500 text-slate-950 rounded-lg hover:bg-cyan-400 disabled:opacity-50 whitespace-nowrap"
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

                  {wf.triggerType === 'webhook' && (
                    <div className="rounded-lg border border-cyan-500/20 bg-[#02060D] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                      <div className="flex items-center gap-2 min-w-0 flex-1 text-slate-300 truncate">
                        <Webhook className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                        <span className="truncate">POST {webhookUrl}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleEnsureSecretAndCopy(wf)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-cyan-500/25 text-cyan-200 hover:bg-cyan-500/15 shrink-0"
                      >
                        <Copy className="w-3 h-3" />
                        {copiedId === wf.id ? 'Copied!' : 'Copy URL'}
                      </button>
                    </div>
                  )}

                  {wf.lastOutput && (
                    <div className="rounded-lg border border-cyan-500/20 bg-[#02060D] p-3 text-xs text-slate-300 whitespace-pre-wrap max-h-44 overflow-y-auto">
                      {wf.lastOutput}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {serverRuns.length > 0 && (
          <div className="hud-panel rounded-xl p-4 space-y-2.5">
            <h3 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-200">
              Recent Server Scheduler &amp; Webhook Executions
            </h3>
            <div className="divide-y divide-cyan-500/15 max-h-52 overflow-y-auto">
              {serverRuns.slice(0, 10).map((run) => (
                <div key={run.runId} className="py-2 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-200 truncate">
                      {run.automationName} ·{' '}
                      <span className="font-mono uppercase text-[10px] text-cyan-300">
                        {run.triggerSource}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">{run.output}</div>
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0 text-right">
                    <div className={run.status === 'succeeded' ? 'text-emerald-400' : 'text-red-400'}>
                      {run.status}
                    </div>
                    <div>{run.durationMs}ms</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
      )}
    </div>
  );
}
