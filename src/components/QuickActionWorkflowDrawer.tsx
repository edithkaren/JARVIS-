import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  Copy,
  Layers,
  Play,
  Square,
  Star,
  Workflow,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { authedFetch } from '../lib/apiClient';
import {
  logAgentRun,
  updateAgentSequence,
  updateAutomationRecord,
} from '../lib/firestoreService';
import { playStarkCue } from '../lib/starkSound';
import { AGENT_CATALOG } from '../server/agents';
import { useJarvisStore } from '../store/useJarvisStore';
import type {
  AgentId,
  AgentSequenceRecord,
  AgentSequenceStep,
  AutomationRecord,
  MemoryRecord,
  PendingConfirmationAction,
} from '../types/jarvis';

interface QuickActionWorkflowDrawerProps {
  sequences: AgentSequenceRecord[];
  automations: AutomationRecord[];
  memories: MemoryRecord[];
  onOpenAutomationStudio: () => void;
}

type DrawerFilter = 'all' | 'multi' | 'saved';

interface DrawerWorkflowItem {
  id: string;
  kind: 'sequence' | 'starter' | 'automation';
  name: string;
  description: string;
  steps: AgentSequenceStep[];
  runCount: number;
  lastStatus?: string;
  sourceSequence?: AgentSequenceRecord;
  sourceAutomation?: AutomationRecord;
}

interface DrawerStepRun {
  agentId: AgentId;
  agentName: string;
  prompt: string;
  status: 'queued' | 'running' | 'completed' | 'awaiting_confirmation' | 'failed' | 'aborted';
  output: string;
  durationMs: number;
}

interface DrawerRunState {
  workflowId: string;
  workflowName: string;
  running: boolean;
  currentStepIndex: number;
  steps: DrawerStepRun[];
}

const PINNED_STORAGE_KEY = 'jarvis_pinned_workflows_v1';

const BUILTIN_FREQUENT_WORKFLOWS: Array<{
  id: string;
  name: string;
  description: string;
  steps: AgentSequenceStep[];
}> = [
  {
    id: 'drawer_morning_brief',
    name: 'Executive Morning Brief',
    description: 'Triages inbox priorities and turns them into a focused daily action plan.',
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
    id: 'drawer_intel_strategy',
    name: 'Market Intel & Strategy',
    description: 'Researches live industry shifts and produces an executive strategy memo.',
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
    id: 'drawer_code_hardening',
    name: 'Code Audit & Safety Plan',
    description: 'Audits API architecture and creates a ranked verification checklist.',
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
  {
    id: 'drawer_research_action',
    name: 'Deep Research to Execution',
    description: 'Synthesizes technical findings and translates them into scheduled tasks.',
    steps: [
      {
        agentId: 'research',
        prompt:
          'Compile key factual trends, benchmarks, and practical implementation patterns for autonomous workflow orchestration.',
      },
      {
        agentId: 'coding',
        prompt:
          'Extract concrete architecture recommendations and reliability safeguards from the research above.',
      },
      {
        agentId: 'personal_assistant',
        prompt:
          'Convert those recommendations into a sequenced 3-step execution checklist.',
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

export function QuickActionWorkflowDrawer({
  sequences,
  automations,
  memories,
  onOpenAutomationStudio,
}: QuickActionWorkflowDrawerProps) {
  const emergencyStop = useJarvisStore((s) => s.emergencyStop);
  const setCoreState = useJarvisStore((s) => s.setCoreState);
  const setPendingAction = useJarvisStore((s) => s.setPendingAction);
  const pushNotification = useJarvisStore((s) => s.pushNotification);

  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<DrawerFilter>('all');
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(PINNED_STORAGE_KEY);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });
  const [activeRun, setActiveRun] = useState<DrawerRunState | null>(null);
  const abortRef = useRef(false);

  useEffect(() => {
    try {
      localStorage.setItem(PINNED_STORAGE_KEY, JSON.stringify(pinnedIds));
    } catch {
      // ignore storage errors
    }
  }, [pinnedIds]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const togglePin = (id: string) => {
    playStarkCue('nav');
    setPinnedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const workflows = useMemo<DrawerWorkflowItem[]>(() => {
    const items: DrawerWorkflowItem[] = [
      ...sequences.map((seq) => ({
        id: `seq_${seq.id}`,
        kind: 'sequence' as const,
        name: seq.name,
        description: seq.description || 'Custom multi-agent automation sequence.',
        steps: seq.steps,
        runCount: seq.runCount || 0,
        lastStatus: seq.lastRunStatus,
        sourceSequence: seq,
      })),
      ...automations.map((wf) => ({
        id: `auto_${wf.id}`,
        kind: 'automation' as const,
        name: wf.name,
        description: wf.actionPrompt,
        steps: [{ agentId: wf.targetAgent as AgentId, prompt: wf.actionPrompt }],
        runCount: wf.status === 'succeeded' ? 1 : 0,
        lastStatus: wf.status,
        sourceAutomation: wf,
      })),
      ...BUILTIN_FREQUENT_WORKFLOWS.map((preset) => ({
        id: preset.id,
        kind: 'starter' as const,
        name: preset.name,
        description: preset.description,
        steps: preset.steps,
        runCount: 0,
      })),
    ];

    const filtered = items.filter((item) => {
      if (filter === 'multi') return item.steps.length > 1;
      if (filter === 'saved') return item.kind === 'sequence' || item.kind === 'automation';
      return true;
    });

    return filtered.sort((a, b) => {
      const aPinned = pinnedIds.includes(a.id) ? 1 : 0;
      const bPinned = pinnedIds.includes(b.id) ? 1 : 0;
      if (aPinned !== bPinned) return bPinned - aPinned;
      if (a.runCount !== b.runCount) return b.runCount - a.runCount;
      const rank = (k: DrawerWorkflowItem['kind']) => (k === 'sequence' ? 2 : k === 'automation' ? 1 : 0);
      return rank(b.kind) - rank(a.kind);
    });
  }, [sequences, automations, filter, pinnedIds]);

  const executeWorkflow = async (item: DrawerWorkflowItem) => {
    if (emergencyStop || activeRun?.running || item.steps.length === 0) return;

    abortRef.current = false;
    playStarkCue('activate');
    setCoreState('thinking');
    setOpen(true);

    const initialSteps: DrawerStepRun[] = item.steps.map((s) => ({
      agentId: s.agentId,
      agentName: getAgentFullName(s.agentId),
      prompt: s.prompt,
      status: 'queued',
      output: '',
      durationMs: 0,
    }));

    setActiveRun({
      workflowId: item.id,
      workflowName: item.name,
      running: true,
      currentStepIndex: 0,
      steps: initialSteps,
    });

    if (item.sourceSequence) {
      void updateAgentSequence(item.sourceSequence.id, { lastRunStatus: 'running' }).catch(
        () => undefined,
      );
    } else if (item.sourceAutomation) {
      void updateAutomationRecord(item.sourceAutomation.id, { status: 'running' }).catch(
        () => undefined,
      );
    }

    let previousOutput = '';
    let previousAgentName = '';
    let failed = false;
    let finalSummary = '';

    for (let i = 0; i < item.steps.length; i++) {
      if (abortRef.current || useJarvisStore.getState().emergencyStop) {
        failed = true;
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
        break;
      }

      const step = item.steps[i];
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
          : `[Workflow Context from Step ${i} (${previousAgentName})]:\n${previousOutput.slice(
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
          intent: `Quick Drawer "${item.name}" · Step ${i + 1}/${item.steps.length}`,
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
        const msg = err instanceof Error ? err.message : 'Workflow step failed.';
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
          title: `Workflow halted at Step ${i + 1}`,
          message: msg,
          level: 'error',
        });
        break;
      }
    }

    setActiveRun((prev) => (prev ? { ...prev, running: false } : null));
    setCoreState(useJarvisStore.getState().emergencyStop ? 'halted' : 'idle');

    if (item.sourceSequence) {
      void updateAgentSequence(item.sourceSequence.id, {
        lastRunStatus: failed ? 'failed' : 'completed',
        lastRunSummary: finalSummary.slice(0, 3800),
        runCount: (item.sourceSequence.runCount || 0) + (failed ? 0 : 1),
      }).catch(() => undefined);
    } else if (item.sourceAutomation) {
      void updateAutomationRecord(item.sourceAutomation.id, {
        status: failed ? 'failed' : 'succeeded',
        lastOutput: finalSummary.slice(0, 7500),
      }).catch(() => undefined);
    }

    if (!failed) {
      playStarkCue('confirm');
      pushNotification({
        title: 'Workflow complete',
        message: `"${item.name}" finished ${item.steps.length} step${item.steps.length > 1 ? 's' : ''}.`,
        level: 'success',
      });
    }
  };

  const handleAbort = () => {
    abortRef.current = true;
    playStarkCue('alert');
  };

  const copyFinalOutput = async () => {
    if (!activeRun) return;
    const completed = activeRun.steps.filter((s) => s.output.trim().length > 0);
    const last = completed[completed.length - 1];
    if (!last) return;
    await navigator.clipboard.writeText(last.output);
    playStarkCue('confirm');
    pushNotification({
      title: 'Output copied',
      message: 'Latest workflow step result copied to clipboard.',
      level: 'info',
    });
  };

  const completedStepsCount =
    activeRun?.steps.filter((s) => s.status === 'completed' || s.status === 'awaiting_confirmation')
      .length ?? 0;

  return (
    <>
      {/* Floating Slide-Over Quick-Access Action Drawer */}
      {open && (
        <aside
          id="quick-workflow-drawer"
          aria-label="Quick-access multi-agent automation workflows"
          className="fixed bottom-24 lg:bottom-36 right-4 sm:right-6 z-40 w-[min(92vw,420px)] max-h-[66vh] hud-panel rounded-xl flex flex-col overflow-hidden shadow-[0_20px_60px_rgba(2,6,13,0.92)] backdrop-blur-md"
        >
          {/* Drawer Header */}
          <div className="px-4 py-3 border-b border-cyan-500/20 flex items-center justify-between gap-3 bg-[#020814]/95">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg border border-cyan-400/35 bg-cyan-500/10 flex items-center justify-center shrink-0">
                <Workflow className="w-4 h-4 text-cyan-300" />
              </div>
              <div className="min-w-0">
                <h3 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-100 truncate">
                  Quick Workflow Drawer
                </h3>
                <p className="text-[11px] text-slate-400 truncate">
                  One-click multi-agent execution
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setOpen(false);
                  onOpenAutomationStudio();
                }}
                className="px-2.5 py-1 text-[11px] font-medium text-cyan-300 hover:text-cyan-100 hover:bg-cyan-500/10 rounded-md transition-colors whitespace-nowrap"
              >
                Studio
              </button>
              <button
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setOpen(false);
                }}
                aria-label="Close quick workflow drawer"
                className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Filter Tabs */}
          <div className="px-4 py-2.5 border-b border-cyan-500/15 flex items-center justify-between gap-2 bg-[#02060D]/80">
            <div
              role="group"
              aria-label="Workflow filter"
              className="flex items-center gap-1 p-0.5 rounded-lg bg-[#030A17] border border-cyan-500/20"
            >
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'multi', label: 'Multi-Agent' },
                  { id: 'saved', label: 'Saved' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    playStarkCue('nav');
                    setFilter(tab.id);
                  }}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                    filter === tab.id
                      ? 'bg-cyan-500/20 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <span className="text-[11px] font-mono tabular-nums text-slate-400">
              {workflows.length} ready
            </span>
          </div>

          {/* Live Step Execution Banner */}
          {activeRun && (
            <div className="px-4 py-3 border-b border-cyan-500/20 bg-[#041022]/90 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-cyan-100 truncate">
                    {activeRun.workflowName}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400">
                    {activeRun.running
                      ? `Running step ${activeRun.currentStepIndex + 1} of ${activeRun.steps.length}`
                      : `Completed ${completedStepsCount}/${activeRun.steps.length} steps`}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {activeRun.running ? (
                    <button
                      type="button"
                      onClick={handleAbort}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-red-500/40 bg-red-500/15 text-[11px] font-medium text-red-200 hover:bg-red-500/25"
                    >
                      <Square className="w-3 h-3" />
                      Abort
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => void copyFinalOutput()}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-cyan-500/25 text-[11px] text-cyan-200 hover:bg-cyan-500/10"
                      >
                        <Copy className="w-3 h-3" />
                        Copy
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveRun(null)}
                        aria-label="Clear execution summary"
                        className="p-1 text-slate-400 hover:text-slate-100"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                {activeRun.steps.map((st, idx) => (
                  <div
                    key={`${st.agentId}-${idx}`}
                    className="rounded-lg border border-cyan-500/15 bg-[#02060D]/80 px-2.5 py-1.5 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-medium text-slate-200 truncate">
                        {idx + 1}. {st.agentName}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono shrink-0">
                        {st.status === 'running' && (
                          <span className="text-cyan-300 animate-pulse">Running</span>
                        )}
                        {st.status === 'completed' && (
                          <span className="text-emerald-400 inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" />
                            {st.durationMs}ms
                          </span>
                        )}
                        {st.status === 'awaiting_confirmation' && (
                          <span className="text-amber-300">Approval Req</span>
                        )}
                        {st.status === 'failed' && (
                          <span className="text-red-400 inline-flex items-center gap-1">
                            <XCircle className="w-3 h-3" />
                            Failed
                          </span>
                        )}
                        {(st.status === 'queued' || st.status === 'aborted') && (
                          <span className="text-slate-500 capitalize">{st.status}</span>
                        )}
                      </span>
                    </div>
                    {st.output && (
                      <p className="text-[11px] text-slate-300 line-clamp-2 leading-relaxed">
                        {st.output}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Workflow Action List */}
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {workflows.length === 0 ? (
              <div className="py-8 text-center space-y-2">
                <Layers className="w-5 h-5 text-cyan-400/70 mx-auto" />
                <p className="text-xs text-slate-400">
                  No workflows match this filter yet.
                </p>
              </div>
            ) : (
              workflows.map((item) => {
                const isPinned = pinnedIds.includes(item.id);
                const isThisRunning = activeRun?.running && activeRun.workflowId === item.id;
                const chainSummary = item.steps.map((s) => getAgentShortName(s.agentId)).join(' → ');

                return (
                  <div
                    key={item.id}
                    className="hud-tile rounded-lg p-3 space-y-2 flex flex-col justify-between"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-xs font-semibold text-slate-100 truncate">
                          {item.name}
                        </div>
                        <div className="text-[11px] text-slate-400 line-clamp-2 leading-snug">
                          {item.description}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => togglePin(item.id)}
                        aria-label={isPinned ? `Unpin ${item.name}` : `Pin ${item.name}`}
                        title={isPinned ? 'Unpin workflow' : 'Pin to top'}
                        className={`p-1 rounded transition-colors shrink-0 ${
                          isPinned
                            ? 'text-amber-300 hover:text-amber-200'
                            : 'text-slate-500 hover:text-slate-300'
                        }`}
                      >
                        <Star className={`w-3.5 h-3.5 ${isPinned ? 'fill-amber-300' : ''}`} />
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-cyan-500/10">
                      <div className="text-[10px] font-mono text-cyan-300/85 truncate min-w-0">
                        {item.steps.length} {item.steps.length === 1 ? 'step' : 'steps'} ·{' '}
                        {chainSummary}
                      </div>

                      <button
                        type="button"
                        disabled={emergencyStop || Boolean(activeRun?.running)}
                        onClick={() => void executeWorkflow(item)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-cyan-500 text-slate-950 text-[11px] font-semibold hover:bg-cyan-400 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        {isThisRunning ? 'Running...' : 'Run'}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </aside>
      )}

      {/* Floating Quick-Access Trigger Dock */}
      <button
        type="button"
        aria-expanded={open}
        aria-controls="quick-workflow-drawer"
        onClick={() => {
          playStarkCue(open ? 'nav' : 'activate');
          setOpen((prev) => !prev);
        }}
        className={`fixed bottom-12 lg:bottom-28 right-4 sm:right-6 z-40 inline-flex items-center gap-2.5 px-4 py-2 rounded-full border text-xs font-semibold transition-all shadow-[0_10px_30px_rgba(2,6,13,0.85)] backdrop-blur-md whitespace-nowrap ${
          open || activeRun?.running
            ? 'bg-cyan-500/20 border-cyan-300/75 text-cyan-100 shadow-[0_0_28px_rgba(34,211,238,0.45)]'
            : 'bg-[#041022]/95 border-cyan-500/45 text-cyan-200 hover:border-cyan-300/80 hover:bg-[#061830]'
        }`}
      >
        <Zap
          className={`w-4 h-4 shrink-0 ${
            activeRun?.running ? 'text-amber-300 animate-pulse' : 'text-cyan-300'
          }`}
        />
        <span>
          {activeRun?.running
            ? `Running (${activeRun.currentStepIndex + 1}/${activeRun.steps.length})`
            : 'Quick Workflows'}
        </span>
        <ChevronRight
          className={`w-3.5 h-3.5 transition-transform duration-200 ${
            open ? 'rotate-90 text-cyan-200' : 'text-cyan-400'
          }`}
        />
      </button>
    </>
  );
}
