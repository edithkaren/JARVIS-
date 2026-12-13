import { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Layers,
  Play,
  Plus,
  Square,
  Trash2,
  XCircle,
  Zap,
} from 'lucide-react';
import { authedFetch } from '../lib/apiClient';
import {
  createAgentSequence,
  deleteAgentSequence,
  logAgentRun,
  updateAgentSequence,
} from '../lib/firestoreService';
import { playStarkCue } from '../lib/starkSound';
import { AGENT_CATALOG } from '../server/agents';
import { useJarvisStore } from '../store/useJarvisStore';
import type {
  AgentId,
  AgentSequenceRecord,
  AgentSequenceStep,
  MemoryRecord,
  PendingConfirmationAction,
} from '../types/jarvis';

interface AgentSequenceQuickLaunchProps {
  sequences: AgentSequenceRecord[];
  memories: MemoryRecord[];
}

interface StarterSequence {
  id: string;
  name: string;
  description: string;
  steps: AgentSequenceStep[];
  isStarter: true;
}

type SequenceCandidate =
  | StarterSequence
  | (AgentSequenceRecord & { isStarter?: false });

interface StepRunState {
  agentId: AgentId;
  agentName: string;
  prompt: string;
  status: 'queued' | 'running' | 'completed' | 'awaiting_confirmation' | 'failed' | 'aborted';
  output: string;
  durationMs: number;
}

interface ActiveRunState {
  sequenceId: string;
  sequenceName: string;
  running: boolean;
  currentStepIndex: number;
  steps: StepRunState[];
}

const STARTER_SEQUENCES: StarterSequence[] = [
  {
    id: 'starter_morning_brief',
    name: 'Executive Morning Brief',
    description: 'Triages high-priority directives and converts them into a scheduled action checklist.',
    isStarter: true,
    steps: [
      {
        agentId: 'email',
        prompt:
          'Summarize urgent communication priorities, pending executive follow-ups, and key decisions requiring attention today.',
      },
      {
        agentId: 'personal_assistant',
        prompt:
          'Using the summary above, organize a focused time-blocked schedule and top 3 priority tasks for today.',
      },
    ],
  },
  {
    id: 'starter_intel_strategy',
    name: 'Market Intel & Strategy',
    description: 'Gathers live web developments and synthesizes an executive strategic brief.',
    isStarter: true,
    steps: [
      {
        agentId: 'research',
        prompt:
          'Research the latest high-impact developments in enterprise AI agents and multimodal automation this week.',
      },
      {
        agentId: 'business',
        prompt:
          'Turn those research findings into a concise strategic opportunity memo with risks, ROI levers, and next milestones.',
      },
    ],
  },
  {
    id: 'starter_code_hardening',
    name: 'Code Audit & Safety Plan',
    description: 'Reviews engineering architecture and prepares a gated security verification checklist.',
    isStarter: true,
    steps: [
      {
        agentId: 'coding',
        prompt:
          'Outline a TypeScript API reliability and input-validation audit checklist covering auth boundaries, timeouts, and error handling.',
      },
      {
        agentId: 'computer_control',
        prompt:
          'Based on that engineering checklist, generate a ranked verification and sandbox test plan with risk levels.',
      },
    ],
  },
];

function getAgentShortName(agentId: AgentId): string {
  const match = AGENT_CATALOG.find((a) => a.id === agentId);
  return match ? match.name.replace(/ Agent$/, '') : agentId;
}

function getAgentFullName(agentId: AgentId): string {
  return AGENT_CATALOG.find((a) => a.id === agentId)?.name || agentId;
}

export function AgentSequenceQuickLaunch({ sequences, memories }: AgentSequenceQuickLaunchProps) {
  const emergencyStop = useJarvisStore((s) => s.emergencyStop);
  const setCoreState = useJarvisStore((s) => s.setCoreState);
  const setPendingAction = useJarvisStore((s) => s.setPendingAction);
  const pushNotification = useJarvisStore((s) => s.pushNotification);

  const [expanded, setExpanded] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftDesc, setDraftDesc] = useState('');
  const [draftSteps, setDraftSteps] = useState<AgentSequenceStep[]>([
    {
      agentId: 'research',
      prompt: 'Gather key factual intelligence and structured takeaways on the current objective.',
    },
    {
      agentId: 'business',
      prompt: 'Synthesize the previous findings into an executive decision brief with action items.',
    },
  ]);
  const [saving, setSaving] = useState(false);
  const [activeRun, setActiveRun] = useState<ActiveRunState | null>(null);
  const abortRunRef = useRef(false);

  const allSequences: SequenceCandidate[] = [
    ...sequences.map((seq) => ({ ...seq, isStarter: false as const })),
    ...STARTER_SEQUENCES,
  ];

  const resetBuilder = () => {
    setEditingId(null);
    setDraftName('');
    setDraftDesc('');
    setDraftSteps([
      {
        agentId: 'research',
        prompt: '',
      },
      {
        agentId: 'personal_assistant',
        prompt: '',
      },
    ]);
  };

  const loadIntoBuilder = (seq: SequenceCandidate, asClone: boolean) => {
    playStarkCue('nav');
    setExpanded(true);
    setEditingId(asClone || seq.isStarter ? null : seq.id);
    setDraftName(asClone || seq.isStarter ? `${seq.name} (Custom)` : seq.name);
    setDraftDesc(seq.description);
    setDraftSteps(seq.steps.map((s) => ({ ...s })));
  };

  const handleAddStep = () => {
    if (draftSteps.length >= 6) return;
    playStarkCue('nav');
    const nextAgent = AGENT_CATALOG[draftSteps.length % AGENT_CATALOG.length].id;
    setDraftSteps((prev) => [...prev, { agentId: nextAgent, prompt: '' }]);
  };

  const handleRemoveStep = (idx: number) => {
    if (draftSteps.length <= 1) return;
    playStarkCue('nav');
    setDraftSteps((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleMoveStep = (idx: number, direction: -1 | 1) => {
    const target = idx + direction;
    if (target < 0 || target >= draftSteps.length) return;
    playStarkCue('nav');
    setDraftSteps((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const saveDraftSequence = async (): Promise<AgentSequenceRecord | null> => {
    const cleanName = draftName.trim();
    const validSteps = draftSteps
      .map((s) => ({ agentId: s.agentId, prompt: s.prompt.trim() }))
      .filter((s) => s.prompt.length > 0);

    if (!cleanName || validSteps.length === 0) {
      pushNotification({
        title: 'Incomplete sequence',
        message: 'Provide a sequence name and at least one step directive.',
        level: 'warning',
      });
      return null;
    }

    setSaving(true);
    try {
      if (editingId) {
        await updateAgentSequence(editingId, {
          name: cleanName,
          description: draftDesc.trim(),
          steps: validSteps,
        });
        playStarkCue('confirm');
        pushNotification({
          title: 'Sequence updated',
          message: `"${cleanName}" saved with ${validSteps.length} steps.`,
          level: 'success',
        });
        const existing = sequences.find((s) => s.id === editingId);
        return existing
          ? {
              ...existing,
              name: cleanName,
              description: draftDesc.trim(),
              steps: validSteps,
            }
          : null;
      }

      const newId = await createAgentSequence({
        name: cleanName,
        description: draftDesc.trim(),
        steps: validSteps,
      });
      playStarkCue('confirm');
      pushNotification({
        title: 'Sequence saved',
        message: `"${cleanName}" added to Stark Quick-Launch.`,
        level: 'success',
      });
      setEditingId(newId);
      return {
        id: newId,
        ownerId: '',
        name: cleanName,
        description: draftDesc.trim(),
        steps: validSteps,
        lastRunStatus: 'idle',
        lastRunSummary: '',
        runCount: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
    } catch (err) {
      playStarkCue('alert');
      pushNotification({
        title: 'Save failed',
        message: err instanceof Error ? err.message : 'Unable to save sequence.',
        level: 'error',
      });
      return null;
    } finally {
      setSaving(false);
    }
  };

  const launchSequence = async (seq: SequenceCandidate) => {
    if (emergencyStop || activeRun?.running || seq.steps.length === 0) return;

    abortRunRef.current = false;
    playStarkCue('activate');
    setCoreState('thinking');

    const initialSteps: StepRunState[] = seq.steps.map((s) => ({
      agentId: s.agentId,
      agentName: getAgentFullName(s.agentId),
      prompt: s.prompt,
      status: 'queued',
      output: '',
      durationMs: 0,
    }));

    setActiveRun({
      sequenceId: seq.id,
      sequenceName: seq.name,
      running: true,
      currentStepIndex: 0,
      steps: initialSteps,
    });

    if (!seq.isStarter) {
      void updateAgentSequence(seq.id, { lastRunStatus: 'running' }).catch(() => undefined);
    }

    let previousOutput = '';
    let previousAgentName = '';
    let failed = false;
    let finalSummary = '';

    for (let i = 0; i < seq.steps.length; i++) {
      if (abortRunRef.current || useJarvisStore.getState().emergencyStop) {
        setActiveRun((prev) =>
          prev
            ? {
                ...prev,
                running: false,
                steps: prev.steps.map((st, idx) =>
                  idx >= i ? { ...st, status: 'aborted' } : st,
                ),
              }
            : null,
        );
        failed = true;
        break;
      }

      const step = seq.steps[i];
      const agentName = getAgentFullName(step.agentId);

      setActiveRun((prev) =>
        prev
          ? {
              ...prev,
              currentStepIndex: i,
              steps: prev.steps.map((st, idx) =>
                idx === i ? { ...st, status: 'running' } : st,
              ),
            }
          : null,
      );

      const composedPrompt =
        i === 0 || !previousOutput
          ? step.prompt
          : `[Sequence Context from Step ${i} (${previousAgentName})]:\n${previousOutput.slice(
              0,
              4500,
            )}\n\n[Directive for ${agentName}]:\n${step.prompt}`;

      try {
        const res = await authedFetch<{
          reply: string;
          agentId: string;
          agentName: string;
          intent: string;
          durationMs: number;
          pendingAction?: PendingConfirmationAction | null;
        }>('/api/agents/execute', {
          method: 'POST',
          body: JSON.stringify({
            agentId: step.agentId,
            prompt: composedPrompt,
            memories: memories.slice(0, 6).map((m) => ({
              id: m.id,
              layer: m.layer,
              title: m.title,
              content: m.content,
              sourceType: m.sourceType,
            })),
          }),
        });

        previousOutput = res.reply;
        previousAgentName = res.agentName;
        finalSummary = res.reply;

        const stepStatus = res.pendingAction ? 'awaiting_confirmation' : 'completed';

        setActiveRun((prev) =>
          prev
            ? {
                ...prev,
                steps: prev.steps.map((st, idx) =>
                  idx === i
                    ? {
                        ...st,
                        status: stepStatus,
                        output: res.reply,
                        durationMs: res.durationMs,
                      }
                    : st,
                ),
              }
            : null,
        );

        await logAgentRun({
          agentId: res.agentId,
          agentName: res.agentName,
          intent: `Sequence "${seq.name}" · Step ${i + 1}/${seq.steps.length}`,
          status: res.pendingAction ? 'awaiting_confirmation' : 'completed',
          inputSummary: step.prompt,
          outputSummary: res.reply,
          durationMs: res.durationMs,
        }).catch(() => undefined);

        if (res.pendingAction) {
          setPendingAction(res.pendingAction);
        }
      } catch (err) {
        failed = true;
        const msg = err instanceof Error ? err.message : 'Agent step failed.';
        finalSummary = msg;
        setActiveRun((prev) =>
          prev
            ? {
                ...prev,
                running: false,
                steps: prev.steps.map((st, idx) =>
                  idx === i ? { ...st, status: 'failed', output: msg } : st,
                ),
              }
            : null,
        );
        playStarkCue('alert');
        pushNotification({
          title: `Sequence halted at Step ${i + 1}`,
          message: msg,
          level: 'error',
        });
        break;
      }
    }

    setActiveRun((prev) => (prev ? { ...prev, running: false } : null));
    setCoreState(useJarvisStore.getState().emergencyStop ? 'halted' : 'idle');

    if (!seq.isStarter) {
      void updateAgentSequence(seq.id, {
        lastRunStatus: failed ? 'failed' : 'completed',
        lastRunSummary: finalSummary.slice(0, 3800),
        runCount: (seq.runCount || 0) + (failed ? 0 : 1),
      }).catch(() => undefined);
    }

    if (!failed) {
      playStarkCue('confirm');
      pushNotification({
        title: 'Agent sequence complete',
        message: `"${seq.name}" finished ${seq.steps.length} step${seq.steps.length > 1 ? 's' : ''}.`,
        level: 'success',
      });
    }
  };

  const handleSaveAndLaunch = async (e: React.FormEvent) => {
    e.preventDefault();
    const saved = await saveDraftSequence();
    if (saved) {
      await launchSequence(saved);
    }
  };

  const handleAbortRun = () => {
    abortRunRef.current = true;
    playStarkCue('alert');
    setCoreState(emergencyStop ? 'halted' : 'idle');
  };

  const handleDeleteSequence = async (seq: AgentSequenceRecord) => {
    playStarkCue('nav');
    try {
      await deleteAgentSequence(seq.id);
      if (editingId === seq.id) {
        resetBuilder();
      }
      pushNotification({
        title: 'Sequence deleted',
        message: `"${seq.name}" removed from quick-launch.`,
        level: 'info',
      });
    } catch (err) {
      pushNotification({
        title: 'Delete failed',
        message: err instanceof Error ? err.message : 'Unable to delete sequence.',
        level: 'error',
      });
    }
  };

  return (
    <section
      aria-label="Stark Industries Agent Sequence Quick-Launch"
      className="hud-panel rounded-xl p-5 space-y-4"
    >
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
            <Zap className="w-4 h-4 text-amber-300 shrink-0" />
            <span>Stark Industries Agent Sequence Quick-Launch</span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            {activeRun?.running
              ? `Executing "${activeRun.sequenceName}" · Step ${activeRun.currentStepIndex + 1}/${
                  activeRun.steps.length
                } (${activeRun.steps[activeRun.currentStepIndex]?.agentName})`
              : `${allSequences.length} multi-agent sequences ready · Instant chained execution`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {activeRun?.running && (
            <button
              type="button"
              onClick={handleAbortRun}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-red-500/45 bg-red-500/15 text-red-200 hover:bg-red-500/25 transition-colors whitespace-nowrap shrink-0"
            >
              <Square className="w-3.5 h-3.5" />
              Stop Sequence
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              playStarkCue('nav');
              resetBuilder();
              setExpanded(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-cyan-500/35 text-cyan-200 hover:bg-cyan-500/10 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            New Sequence
          </button>

          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => {
              playStarkCue('nav');
              setExpanded((prev) => !prev);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-cyan-500/25 bg-[#02060D] text-slate-200 hover:border-cyan-400/50 transition-colors whitespace-nowrap shrink-0"
          >
            {expanded ? (
              <>
                <ChevronUp className="w-3.5 h-3.5 text-cyan-300" />
                Collapse
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5 text-cyan-300" />
                Expand Studio
              </>
            )}
          </button>
        </div>
      </div>

      {/* Collapsed Quick-Launch Strip (Always Accessible for Instant Execution) */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {allSequences.slice(0, expanded ? 0 : 6).map((seq) => {
          const isThisRunning = activeRun?.running && activeRun.sequenceId === seq.id;
          const chainText = seq.steps.map((s) => getAgentShortName(s.agentId)).join(' → ');
          return (
            <div
              key={seq.id}
              className="flex items-center justify-between gap-3 rounded-lg border border-cyan-500/20 bg-[#02060D] px-3.5 py-2.5 hover:border-cyan-400/45 transition-colors"
            >
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-slate-100 truncate">{seq.name}</div>
                <div className="text-[11px] font-mono tabular-nums text-slate-400 truncate mt-0.5">
                  {seq.steps.length} {seq.steps.length === 1 ? 'step' : 'steps'} · {chainText}
                </div>
              </div>

              <button
                type="button"
                disabled={emergencyStop || Boolean(activeRun?.running)}
                onClick={() => void launchSequence(seq)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-cyan-500 text-slate-950 rounded-md hover:bg-cyan-400 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
              >
                <Play className="w-3 h-3" />
                {isThisRunning ? 'Running...' : 'Launch'}
              </button>
            </div>
          );
        })}
      </div>

      {/* Compact Live Pipeline Indicator when collapsed and a run exists */}
      {!expanded && activeRun && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-cyan-500/25 bg-[#02060D] px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <Layers className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <span className="font-semibold text-slate-200 truncate">{activeRun.sequenceName}</span>
            <span className="text-slate-500">·</span>
            <span className="font-mono tabular-nums text-cyan-300">
              {activeRun.running
                ? `Step ${activeRun.currentStepIndex + 1}/${activeRun.steps.length} active`
                : `${activeRun.steps.filter((s) => s.status === 'completed' || s.status === 'awaiting_confirmation').length}/${activeRun.steps.length} steps finished`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              playStarkCue('nav');
              setExpanded(true);
            }}
            className="text-xs font-medium text-cyan-300 hover:text-cyan-200 whitespace-nowrap shrink-0"
          >
            Inspect Pipeline Output
          </button>
        </div>
      )}

      {/* Expanded Studio: Saved & Preset Sequences + Custom Sequence Builder + Live Pipeline Output */}
      {expanded && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 pt-2 border-t border-cyan-500/15">
          {/* Left Column: Sequence Library & Live Execution Output */}
          <div className="xl:col-span-6 space-y-4">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-300">
                  Available Sequences ({allSequences.length})
                </h3>
                <span className="text-[11px] font-mono tabular-nums text-slate-400">
                  {sequences.length} custom saved
                </span>
              </div>

              <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                {allSequences.map((seq) => {
                  const isThisRunning = activeRun?.running && activeRun.sequenceId === seq.id;
                  const chainText = seq.steps.map((s) => getAgentShortName(s.agentId)).join(' → ');
                  return (
                    <div
                      key={seq.id}
                      className="rounded-lg border border-cyan-500/20 bg-[#02060D] p-3.5 space-y-2"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-semibold text-slate-100 truncate">
                            {seq.name}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {seq.isStarter ? 'Stark Preset' : `Custom · ${seq.runCount} runs`} ·{' '}
                            <span className="font-mono text-cyan-300">{chainText}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={emergencyStop || Boolean(activeRun?.running)}
                            onClick={() => void launchSequence(seq)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-cyan-500 text-slate-950 rounded-md hover:bg-cyan-400 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
                          >
                            <Play className="w-3 h-3" />
                            {isThisRunning ? 'Running...' : 'Launch'}
                          </button>

                          <button
                            type="button"
                            onClick={() => loadIntoBuilder(seq, Boolean(seq.isStarter))}
                            title={seq.isStarter ? 'Clone into custom builder' : 'Edit sequence'}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-cyan-500/25 text-slate-300 rounded-md hover:border-cyan-400/50 hover:text-cyan-200 transition-colors whitespace-nowrap shrink-0"
                          >
                            <Copy className="w-3 h-3" />
                            {seq.isStarter ? 'Customize' : 'Edit'}
                          </button>

                          {!seq.isStarter && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteSequence(seq)}
                              aria-label={`Delete ${seq.name}`}
                              className="p-1.5 text-slate-400 hover:text-red-400 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {seq.description && (
                        <p className="text-xs text-slate-400 leading-relaxed">{seq.description}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Live Pipeline Execution Output */}
            {activeRun && (
              <div className="rounded-lg border border-cyan-500/25 bg-[#02060D] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-cyan-300">
                    Pipeline Execution · {activeRun.sequenceName}
                  </h3>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400">
                    {activeRun.running ? 'Executing Chain...' : 'Run Finished'}
                  </span>
                </div>

                <div className="space-y-2.5 max-h-[320px] overflow-y-auto pr-1">
                  {activeRun.steps.map((step, idx) => (
                    <div
                      key={`${step.agentId}_${idx}`}
                      className="rounded-md border border-slate-800/90 bg-[#040A16] p-3 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                          {step.status === 'completed' || step.status === 'awaiting_confirmation' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          ) : step.status === 'failed' || step.status === 'aborted' ? (
                            <XCircle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                          ) : null}
                          <span>
                            0{idx + 1}. {step.agentName}
                          </span>
                        </span>

                        <span
                          className={`font-mono tabular-nums text-[11px] shrink-0 ${
                            step.status === 'running'
                              ? 'text-amber-300'
                              : step.status === 'completed'
                                ? 'text-emerald-400'
                                : step.status === 'failed' || step.status === 'aborted'
                                  ? 'text-red-400'
                                  : 'text-slate-500'
                          }`}
                        >
                          {step.status}
                          {step.durationMs > 0 ? ` · ${step.durationMs}ms` : ''}
                        </span>
                      </div>

                      {step.output && (
                        <div className="text-xs text-slate-300 whitespace-pre-wrap leading-relaxed border-t border-slate-800/80 pt-2">
                          {step.output}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Custom Sequence Builder */}
          <form
            onSubmit={(e) => void handleSaveAndLaunch(e)}
            className="xl:col-span-6 rounded-lg border border-cyan-500/20 bg-[#02060D] p-4 space-y-4 h-fit"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100">
                {editingId ? 'Edit Custom Sequence' : 'Build Custom Agent Sequence'}
              </h3>
              <span className="text-[11px] font-mono tabular-nums text-slate-400">
                {draftSteps.length} / 6 steps · Chained context
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="seq-name" className="text-xs text-slate-400">
                  Sequence Name
                </label>
                <input
                  id="seq-name"
                  type="text"
                  maxLength={100}
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  placeholder="Weekly Intelligence Pipeline"
                  className="w-full bg-[#040A16] border border-cyan-500/25 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="seq-desc" className="text-xs text-slate-400">
                  Description (Optional)
                </label>
                <input
                  id="seq-desc"
                  type="text"
                  maxLength={240}
                  value={draftDesc}
                  onChange={(e) => setDraftDesc(e.target.value)}
                  placeholder="Research trends, analyze metrics, plan tasks"
                  className="w-full bg-[#040A16] border border-cyan-500/25 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                />
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-400">
                  Ordered Agent Steps (output passes automatically to the next step)
                </span>
                <button
                  type="button"
                  disabled={draftSteps.length >= 6}
                  onClick={handleAddStep}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-cyan-500/30 text-cyan-300 rounded-md hover:bg-cyan-500/10 disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3 h-3" />
                  Add Step
                </button>
              </div>

              <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
                {draftSteps.map((step, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-slate-800 bg-[#040A16] p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <span className="text-xs font-mono tabular-nums text-amber-300 shrink-0">
                          Step 0{idx + 1}
                        </span>
                        <select
                          aria-label={`Agent for step ${idx + 1}`}
                          value={step.agentId}
                          onChange={(e) => {
                            const nextAgent = e.target.value as AgentId;
                            setDraftSteps((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, agentId: nextAgent } : item,
                              ),
                            );
                          }}
                          className="flex-1 min-w-0 bg-[#02060D] border border-cyan-500/25 rounded-md px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
                        >
                          {AGENT_CATALOG.map((agent) => (
                            <option key={agent.id} value={agent.id}>
                              {agent.name} ({agent.domain})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveStep(idx, -1)}
                          aria-label={`Move step ${idx + 1} up`}
                          className="p-1 text-slate-400 hover:text-cyan-300 disabled:opacity-30"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === draftSteps.length - 1}
                          onClick={() => handleMoveStep(idx, 1)}
                          aria-label={`Move step ${idx + 1} down`}
                          className="p-1 text-slate-400 hover:text-cyan-300 disabled:opacity-30"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        {draftSteps.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveStep(idx)}
                            aria-label={`Remove step ${idx + 1}`}
                            className="p-1 text-slate-400 hover:text-red-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <textarea
                      rows={2}
                      maxLength={2000}
                      value={step.prompt}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDraftSteps((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, prompt: val } : item)),
                        );
                      }}
                      placeholder={
                        idx === 0
                          ? 'Initial task directive for this agent...'
                          : 'How should this agent process the previous step output?'
                      }
                      className="w-full bg-[#02060D] border border-cyan-500/20 rounded-md px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void saveDraftSequence()}
                  className="px-3.5 py-2 text-xs font-semibold border border-cyan-500/40 text-cyan-200 rounded-lg hover:bg-cyan-500/10 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                >
                  {saving ? 'Saving...' : editingId ? 'Update Sequence' : 'Save Sequence'}
                </button>

                <button
                  type="submit"
                  disabled={saving || emergencyStop || Boolean(activeRun?.running)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-cyan-500 text-slate-950 rounded-lg hover:bg-cyan-400 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Play className="w-3.5 h-3.5" />
                  Save & Launch
                </button>
              </div>

              {editingId && (
                <button
                  type="button"
                  onClick={resetBuilder}
                  className="text-xs text-slate-400 hover:text-slate-200 whitespace-nowrap shrink-0"
                >
                  Cancel Edit
                </button>
              )}
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
