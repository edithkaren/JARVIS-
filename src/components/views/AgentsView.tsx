import { useMemo, useState } from 'react';
import {
  Bookmark,
  BookmarkPlus,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  History,
  Play,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { authedFetch } from '../../lib/apiClient';
import { copyTextToClipboard, downloadTextFile, slugifyFilename } from '../../lib/exportUtils';
import { logAgentRun } from '../../lib/firestoreService';
import { playStarkCue } from '../../lib/starkSound';
import { AGENT_CATALOG } from '../../server/agents';
import { useJarvisStore } from '../../store/useJarvisStore';
import type { AgentId, AgentPromptPreset, AgentRunRecord, MemoryRecord } from '../../types/jarvis';
import { SafeMarkdown } from '../SafeMarkdown';

interface AgentsViewProps {
  agentRuns: AgentRunRecord[];
  memories: MemoryRecord[];
  onSyncPresets?: (presets: AgentPromptPreset[]) => Promise<void> | void;
}

const BUILTIN_STARTER_PROMPTS: Record<string, string[]> = {
  personal_assistant: [
    'Build a focused top-3 priority plan for today based on my stored preferences.',
  ],
  research: [
    'Compare the latest trends in edge AI hardware with key trade-offs and sources.',
  ],
  coding: [
    'Review a TypeScript React hook architecture for stale closure bugs and memoization.',
  ],
  data_analyst: [
    'Outline key anomaly-detection checks for daily atmospheric and AQI sensor series.',
  ],
};

function statusBadgeClass(status: AgentRunRecord['status']): string {
  switch (status) {
    case 'completed':
      return 'border-emerald-400/40 bg-emerald-500/12 text-emerald-200';
    case 'failed':
    case 'halted':
      return 'border-rose-400/40 bg-rose-500/12 text-rose-200';
    case 'awaiting_confirmation':
      return 'border-amber-400/45 bg-amber-500/15 text-amber-200';
    default:
      return 'border-cyan-400/40 bg-cyan-500/12 text-cyan-200';
  }
}

export function AgentsView({ agentRuns, memories, onSyncPresets }: AgentsViewProps) {
  const emergencyStop = useJarvisStore((s) => s.emergencyStop);
  const selectedAgentId = useJarvisStore((s) => s.selectedAgentId);
  const agentPromptPresets = useJarvisStore((s) => s.agentPromptPresets);
  const addAgentPromptPreset = useJarvisStore((s) => s.addAgentPromptPreset);
  const deleteAgentPromptPreset = useJarvisStore((s) => s.deleteAgentPromptPreset);
  const setCoreState = useJarvisStore((s) => s.setCoreState);
  const setPendingAction = useJarvisStore((s) => s.setPendingAction);
  const pushNotification = useJarvisStore((s) => s.pushNotification);

  const [selectedId, setSelectedId] = useState<AgentId>(
    selectedAgentId !== 'auto' ? selectedAgentId : 'personal_assistant',
  );
  const [prompt, setPrompt] = useState('');
  const [presetName, setPresetName] = useState('');
  const [showSavePreset, setShowSavePreset] = useState(false);
  const [running, setRunning] = useState(false);
  const [lastResult, setLastResult] = useState<string>('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Run history filter state
  const [runSearch, setRunSearch] = useState('');
  const [runAgentFilter, setRunAgentFilter] = useState<string>('all');
  const [runStatusFilter, setRunStatusFilter] = useState<string>('all');
  const [expandedRunId, setExpandedRunId] = useState<string | null>(null);

  const selectedAgent = AGENT_CATALOG.find((a) => a.id === selectedId) || AGENT_CATALOG[0];

  const agentPresets = useMemo(
    () => agentPromptPresets.filter((p) => p.agentId === selectedAgent.id),
    [agentPromptPresets, selectedAgent.id],
  );

  const filteredRuns = useMemo(() => {
    const q = runSearch.trim().toLowerCase();
    return agentRuns.filter((run) => {
      if (runAgentFilter !== 'all' && run.agentId !== runAgentFilter) return false;
      if (runStatusFilter !== 'all' && run.status !== runStatusFilter) return false;
      if (!q) return true;
      return (
        run.agentName.toLowerCase().includes(q) ||
        run.inputSummary.toLowerCase().includes(q) ||
        run.outputSummary.toLowerCase().includes(q)
      );
    });
  }, [agentRuns, runSearch, runAgentFilter, runStatusFilter]);

  const executePrompt = async (agentIdToRun: AgentId, promptToRun: string) => {
    const cleanPrompt = promptToRun.trim();
    if (!cleanPrompt || running || emergencyStop) return;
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
          agentId: agentIdToRun,
          prompt: cleanPrompt,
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
        inputSummary: cleanPrompt,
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

  const handleExecute = async (e: React.FormEvent) => {
    e.preventDefault();
    await executePrompt(selectedAgent.id, prompt);
  };

  const handleSavePreset = () => {
    if (!prompt.trim()) return;
    const label = presetName.trim() || `${selectedAgent.name} Prompt`;
    playStarkCue('confirm');
    addAgentPromptPreset({
      name: label,
      agentId: selectedAgent.id,
      prompt: prompt.trim(),
    });
    const updated = useJarvisStore.getState().agentPromptPresets;
    void onSyncPresets?.(updated);
    setPresetName('');
    setShowSavePreset(false);
    pushNotification({
      title: 'Prompt preset saved',
      message: `"${label}" synced for quick reuse.`,
      level: 'success',
    });
  };

  const handleDeletePreset = (id: string) => {
    deleteAgentPromptPreset(id);
    const updated = useJarvisStore.getState().agentPromptPresets;
    void onSyncPresets?.(updated);
  };

  const handleCopy = async (id: string, text: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    }
  };

  const handleRerun = (run: AgentRunRecord) => {
    const matched = AGENT_CATALOG.find((a) => a.id === run.agentId);
    if (matched) setSelectedId(matched.id);
    setPrompt(run.inputSummary);
    playStarkCue('nav');
    pushNotification({
      title: 'Loaded prompt from history',
      message: `${run.agentName} ready to re-run.`,
      level: 'info',
    });
  };

  const starters = BUILTIN_STARTER_PROMPTS[selectedAgent.id] || [];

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
              const presetCount = agentPromptPresets.filter((p) => p.agentId === agent.id).length;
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
                    <div className="flex items-center gap-1.5 shrink-0">
                      {presetCount > 0 && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/35 text-amber-200">
                          {presetCount} saved
                        </span>
                      )}
                      <span className="text-xs text-cyan-400">{agent.domain}</span>
                    </div>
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

            {/* Saved Custom Prompt Presets for this Agent */}
            <div className="pt-3 border-t border-cyan-500/15 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                  <Bookmark className="w-3.5 h-3.5 text-amber-300" />
                  Saved Prompts ({agentPresets.length})
                </div>
                {prompt.trim() && (
                  <button
                    type="button"
                    onClick={() => setShowSavePreset((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] text-amber-200 hover:text-amber-100"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" />
                    Save current prompt
                  </button>
                )}
              </div>

              {showSavePreset && (
                <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-lg border border-amber-400/35 bg-[#02060D]">
                  <input
                    type="text"
                    value={presetName}
                    onChange={(e) => setPresetName(e.target.value)}
                    placeholder="Preset name (e.g., Weekly Market Brief)"
                    className="flex-1 min-w-[160px] bg-transparent border border-cyan-500/25 rounded-md px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-amber-400"
                  />
                  <button
                    type="button"
                    onClick={handleSavePreset}
                    className="px-3 py-1.5 rounded-md bg-amber-400 text-slate-950 text-xs font-semibold hover:bg-amber-300"
                  >
                    Save
                  </button>
                </div>
              )}

              {agentPresets.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {agentPresets.map((preset) => (
                    <div
                      key={preset.id}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-400/30 bg-amber-500/10 pl-2.5 pr-1 py-1 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => setPrompt(preset.prompt)}
                        className="text-amber-100 hover:text-white font-medium"
                        title={preset.prompt}
                      >
                        {preset.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPrompt(preset.prompt);
                          void executePrompt(selectedAgent.id, preset.prompt);
                        }}
                        disabled={running || emergencyStop}
                        className="p-1 text-cyan-300 hover:text-cyan-100 disabled:opacity-40"
                        title="Run preset immediately"
                        aria-label={`Run ${preset.name}`}
                      >
                        <Play className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeletePreset(preset.id)}
                        className="p-1 text-slate-400 hover:text-rose-400"
                        title="Delete preset"
                        aria-label={`Delete ${preset.name}`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                starters.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {starters.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setPrompt(s)}
                        className="text-left px-2.5 py-1 rounded-lg border border-cyan-500/20 bg-[#02060D] text-[11px] text-slate-300 hover:border-cyan-400/40 hover:text-cyan-100"
                      >
                        + {s.slice(0, 68)}...
                      </button>
                    ))}
                  </div>
                )
              )}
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
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-mono text-slate-500">
                  {memories.length} memory record{memories.length === 1 ? '' : 's'} attached
                </span>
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
              <div className="rounded-lg border border-cyan-500/25 bg-[#02060D] p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2 border-b border-cyan-500/15 pb-2">
                  <div className="text-xs font-medium text-cyan-300">Execution Output</div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleCopy('latest', lastResult)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-cyan-500/25 text-slate-200 hover:bg-cyan-500/10"
                    >
                      {copiedId === 'latest' ? (
                        <Check className="w-3 h-3 text-emerald-300" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      Copy
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          `${slugifyFilename(selectedAgent.name, 'agent')}-output.md`,
                          lastResult,
                        )
                      }
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-amber-400/35 text-amber-200 hover:bg-amber-500/10"
                    >
                      <Download className="w-3 h-3" />
                      .md
                    </button>
                  </div>
                </div>
                <div className="text-slate-200">
                  <SafeMarkdown content={lastResult} />
                </div>
              </div>
            )}
          </div>

          {/* Searchable, Expandable Agent Run History */}
          <div className="hud-panel rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
                <History className="w-4 h-4 text-cyan-400" />
                Run History ({filteredRuns.length}
                {filteredRuns.length !== agentRuns.length ? ` / ${agentRuns.length}` : ''})
              </h3>
              <div className="flex flex-wrap items-center gap-1.5">
                {(['all', 'completed', 'awaiting_confirmation', 'failed'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setRunStatusFilter(st)}
                    className={`px-2 py-0.5 text-[11px] rounded-md border transition-colors ${
                      runStatusFilter === st
                        ? 'border-cyan-400/50 bg-cyan-500/18 text-cyan-200'
                        : 'border-cyan-500/15 bg-[#02060D] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {st === 'all' ? 'All' : st.replace('_', ' ')}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={runSearch}
                  onChange={(e) => setRunSearch(e.target.value)}
                  placeholder="Filter prompts or outputs..."
                  className="w-full bg-[#02060D] border border-cyan-500/20 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
                />
              </div>
              <select
                value={runAgentFilter}
                onChange={(e) => setRunAgentFilter(e.target.value)}
                className="bg-[#02060D] border border-cyan-500/20 rounded-lg px-2.5 py-1.5 text-xs text-slate-200"
              >
                <option value="all">All Agents</option>
                {AGENT_CATALOG.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>

            {filteredRuns.length === 0 ? (
              <p className="text-xs text-slate-500 py-2">No matching executions logged yet.</p>
            ) : (
              <div className="divide-y divide-slate-800/70 max-h-[380px] overflow-y-auto pr-1">
                {filteredRuns.map((run) => {
                  const expanded = expandedRunId === run.id;
                  return (
                    <div key={run.id} className="py-2.5 text-xs space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setExpandedRunId(expanded ? null : run.id)}
                          className="text-left min-w-0 flex-1 space-y-1"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-slate-200">{run.agentName}</span>
                            <span
                              className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded border ${statusBadgeClass(run.status)}`}
                            >
                              {run.status.replace('_', ' ')}
                            </span>
                            <span className="font-mono tabular-nums text-slate-500">
                              {run.durationMs}ms
                            </span>
                          </div>
                          <p className="text-slate-400 line-clamp-2">{run.inputSummary}</p>
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleRerun(run)}
                            className="p-1 text-slate-400 hover:text-cyan-300"
                            title="Load prompt to re-run"
                            aria-label="Re-run prompt"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setExpandedRunId(expanded ? null : run.id)}
                            className="p-1 text-slate-400 hover:text-slate-200"
                            aria-label={expanded ? 'Collapse output' : 'Expand output'}
                          >
                            {expanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      {expanded && run.outputSummary && (
                        <div className="rounded-lg border border-cyan-500/20 bg-[#02060D] p-3 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-mono uppercase text-cyan-300">
                              Output Preview
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleCopy(run.id, run.outputSummary)}
                                className="inline-flex items-center gap-1 text-[10px] text-slate-300 hover:text-cyan-200"
                              >
                                {copiedId === run.id ? (
                                  <Check className="w-3 h-3 text-emerald-300" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                                Copy
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  downloadTextFile(
                                    `${slugifyFilename(run.agentName, 'agent-run')}-${run.id.slice(0, 6)}.md`,
                                    run.outputSummary,
                                  )
                                }
                                className="inline-flex items-center gap-1 text-[10px] text-amber-200 hover:text-amber-100"
                              >
                                <Download className="w-3 h-3" />
                                .md
                              </button>
                            </div>
                          </div>
                          <div className="text-slate-200 max-h-60 overflow-y-auto pr-1">
                            <SafeMarkdown content={run.outputSummary} />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
