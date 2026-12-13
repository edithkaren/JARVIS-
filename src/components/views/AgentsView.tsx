import { useState } from 'react';
import { Bot, Play, ShieldCheck } from 'lucide-react';
import { authedFetch } from '../../lib/apiClient';
import { logAgentRun } from '../../lib/firestoreService';
import { playStarkCue } from '../../lib/starkSound';
import { AGENT_CATALOG } from '../../server/agents';
import { useJarvisStore } from '../../store/useJarvisStore';
import type { AgentId, AgentRunRecord, MemoryRecord } from '../../types/jarvis';

interface AgentsViewProps {
  agentRuns: AgentRunRecord[];
  memories: MemoryRecord[];
}

export function AgentsView({ agentRuns, memories }: AgentsViewProps) {
  const emergencyStop = useJarvisStore((s) => s.emergencyStop);
  const selectedAgentId = useJarvisStore((s) => s.selectedAgentId);
  const setCoreState = useJarvisStore((s) => s.setCoreState);
  const setPendingAction = useJarvisStore((s) => s.setPendingAction);
  const pushNotification = useJarvisStore((s) => s.pushNotification);

  const [selectedId, setSelectedId] = useState<AgentId>(
    selectedAgentId !== 'auto' ? selectedAgentId : 'personal_assistant',
  );
  const [prompt, setPrompt] = useState('');
  const [running, setRunning] = useState(false);
  const [lastResult, setLastResult] = useState<string>('');

  const selectedAgent = AGENT_CATALOG.find((a) => a.id === selectedId) || AGENT_CATALOG[0];

  const handleExecute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || running || emergencyStop) return;
    playStarkCue('activate');
    setRunning(true);
    setCoreState('thinking');
    setLastResult('');

    try {
      const response = await authedFetch<{
        reply: string;
        agentId: string;
        agentName: string;
        intent: string;
        durationMs: number;
        pendingAction?: Parameters<typeof setPendingAction>[0];
      }>('/api/agents/execute', {
        method: 'POST',
        body: JSON.stringify({
          agentId: selectedAgent.id,
          prompt: prompt.trim(),
          memories: memories.slice(0, 6).map((m) => ({
            id: m.id,
            layer: m.layer,
            title: m.title,
            content: m.content,
            sourceType: m.sourceType,
          })),
        }),
      });

      setLastResult(response.reply);
      await logAgentRun({
        agentId: response.agentId,
        agentName: response.agentName,
        intent: response.intent,
        status: response.pendingAction ? 'awaiting_confirmation' : 'completed',
        inputSummary: prompt.trim(),
        outputSummary: response.reply,
        durationMs: response.durationMs,
      });

      if (response.pendingAction) {
        setPendingAction(response.pendingAction);
      }
      setCoreState('idle');
    } catch (err) {
      setCoreState('idle');
      pushNotification({
        title: 'Agent execution failed',
        message: err instanceof Error ? err.message : 'Unable to execute agent',
        level: 'error',
      });
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* 10 Specialized Agents Directory */}
        <div className="lg:col-span-5 space-y-2.5">
          <h2 className="text-base font-semibold text-slate-100">
            Specialized Agent Directory (10 Agents)
          </h2>
          <div className="space-y-2 max-h-[620px] overflow-y-auto pr-1">
            {AGENT_CATALOG.map((agent) => {
              const active = agent.id === selectedAgent.id;
              return (
                <button
                  key={agent.id}
                  type="button"
                  onClick={() => {
                    playStarkCue('nav');
                    setSelectedId(agent.id);
                  }}
                  className={`w-full text-left p-3.5 rounded-xl border transition-colors ${
                    active
                      ? 'hud-panel border-cyan-400/45'
                      : 'bg-[#040A16]/90 border-cyan-500/15 hover:border-cyan-400/35'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-100">{agent.name}</span>
                    <span className="text-xs text-cyan-400 shrink-0">{agent.domain}</span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1 line-clamp-2">{agent.description}</p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Agent Inspector & Execution */}
        <div className="lg:col-span-7 space-y-6">
          <div className="hud-panel rounded-xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-lg font-semibold text-slate-100 flex items-center gap-2">
                  <Bot className="w-5 h-5 text-cyan-400" />
                  {selectedAgent.name}
                </h3>
                <p className="text-xs text-slate-400 mt-1">{selectedAgent.description}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-800/80 text-xs">
              <div>
                <div className="font-semibold text-slate-300 mb-1.5">Capabilities</div>
                <ul className="space-y-1 text-slate-400">
                  {selectedAgent.capabilities.map((c) => (
                    <li key={c}>· {c}</li>
                  ))}
                </ul>
              </div>
              <div>
                <div className="font-semibold text-slate-300 mb-1.5 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" />
                  Permissions & Security Boundary
                </div>
                <p className="text-slate-400 leading-relaxed">{selectedAgent.securityBoundary}</p>
                <div className="mt-2 font-mono text-[11px] text-slate-500">
                  Scopes: {selectedAgent.permissions.join(', ')}
                </div>
              </div>
            </div>

            <form onSubmit={handleExecute} className="space-y-3 pt-3 border-t border-cyan-500/15">
              <textarea
                rows={3}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                disabled={emergencyStop || running}
                placeholder={`Assign a direct task to ${selectedAgent.name}...`}
                className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg p-3 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={emergencyStop || running || !prompt.trim()}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-cyan-500 text-slate-950 rounded-lg hover:bg-cyan-400 disabled:opacity-50 transition-colors"
                >
                  <Play className="w-4 h-4" />
                  {running ? 'Executing Agent...' : 'Execute Agent'}
                </button>
              </div>
            </form>

            {lastResult && (
              <div className="rounded-lg border border-cyan-500/20 bg-[#02060D] p-4 space-y-1.5">
                <div className="text-xs font-medium text-cyan-400">Execution Output</div>
                <div className="text-sm text-slate-200 whitespace-pre-wrap">{lastResult}</div>
              </div>
            )}
          </div>

          {/* Agent Execution Logs */}
          <div className="hud-panel rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-200">Recent Agent Execution Logs</h3>
            {agentRuns.length === 0 ? (
              <p className="text-xs text-slate-500">No executions logged yet.</p>
            ) : (
              <div className="divide-y divide-slate-800/70 max-h-60 overflow-y-auto">
                {agentRuns.map((run) => (
                  <div key={run.id} className="py-2.5 text-xs space-y-1">
                    <div className="flex items-center justify-between text-slate-300">
                      <span className="font-semibold">{run.agentName}</span>
                      <span className="font-mono tabular-nums text-slate-400">
                        {run.status} · {run.durationMs}ms
                      </span>
                    </div>
                    <p className="text-slate-400">{run.inputSummary}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
