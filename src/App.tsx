import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { ConfirmationModal } from './components/ConfirmationModal';
import { RightSidebarDock } from './components/RightSidebarDock';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GlobalCommandPalette } from './components/GlobalCommandPalette';
import { GlobalVoiceCommandListener } from './components/GlobalVoiceCommandListener';
import { JarvisCore3D } from './components/JarvisCore3D';
import { KeyboardShortcutsModal } from './components/KeyboardShortcutsModal';
import { LiveFeedWindow } from './components/LiveFeedWindow';
import { LiveTelemetryTickerBar } from './components/LiveTelemetryTickerBar';
import { QuickActionWorkflowDrawer } from './components/QuickActionWorkflowDrawer';
import { SpatialDock } from './components/SpatialDock';
import { StarkHudOverlay } from './components/StarkHudOverlay';
import { TopBar } from './components/TopBar';
import { WakeBootGate } from './components/WakeBootGate';
const AgentsView = lazy(() =>
  import('./components/views/AgentsView').then((m) => ({ default: m.AgentsView })),
);
const AutomationView = lazy(() =>
  import('./components/views/AutomationView').then((m) => ({ default: m.AutomationView })),
);
const ChatView = lazy(() =>
  import('./components/views/ChatView').then((m) => ({ default: m.ChatView })),
);
const DashboardView = lazy(() =>
  import('./components/views/DashboardView').then((m) => ({ default: m.DashboardView })),
);
const IntegrationsView = lazy(() =>
  import('./components/views/IntegrationsView').then((m) => ({ default: m.IntegrationsView })),
);
const KnowledgeView = lazy(() =>
  import('./components/views/KnowledgeView').then((m) => ({ default: m.KnowledgeView })),
);
const MemoryView = lazy(() =>
  import('./components/views/MemoryView').then((m) => ({ default: m.MemoryView })),
);
const ResearchView = lazy(() =>
  import('./components/views/ResearchView').then((m) => ({ default: m.ResearchView })),
);
const SettingsView = lazy(() =>
  import('./components/views/SettingsView').then((m) => ({ default: m.SettingsView })),
);
const TasksView = lazy(() =>
  import('./components/views/TasksView').then((m) => ({ default: m.TasksView })),
);
const VoiceView = lazy(() =>
  import('./components/views/VoiceView').then((m) => ({ default: m.VoiceView })),
);
const MarketsView = lazy(() =>
  import('./components/views/MarketsView').then((m) => ({ default: m.MarketsView })),
);
const SuitLabView = lazy(() =>
  import('./components/views/SuitLabView').then((m) => ({ default: m.SuitLabView })),
);
const WorldMonitorView = lazy(() =>
  import('./components/views/WorldMonitorView').then((m) => ({ default: m.WorldMonitorView })),
);
import { authedFetch, connectJarvisWebSocket } from './lib/apiClient';
import {
  authorizeWorkspaceScopes,
  getWorkspaceAccessToken,
  logout,
  resetGoogleSignIn,
  signInWithGoogle,
  subscribeAuth,
} from './lib/firebase';
import {
  addConversationMessage,
  createAuditLog,
  createConversation,
  createKnowledgeDoc,
  createMemoryRecord,
  createTaskRecord,
  ensureUserProfile,
  logAgentRun,
  subscribeAgentRuns,
  subscribeAgentSequences,
  subscribeAutomations,
  subscribeConversations,
  subscribeKnowledgeDocs,
  subscribeMemories,
  subscribeMessages,
  subscribeTasks,
  updateAutomationRecord,
  updateConversationMeta,
  updateTaskRecord,
  updateUserPreferences,
} from './lib/firestoreService';
import { playAutoHudClick, playStarkCue } from './lib/starkSound';
import { executeTaskVoiceCommand } from './lib/taskVoiceExecutor';
import {
  clampVoicePitch,
  clampVoiceSpeed,
  createTtsPlaybackController,
  type TtsApiResponse,
  type VoiceAudioController,
} from './lib/voiceAudio';
import { VoiceWakeDetector } from './lib/wakeDetector';
import { useJarvisStore } from './store/useJarvisStore';
import type {
  AgentId,
  AgentPromptPreset,
  AgentRunRecord,
  AgentSequenceRecord,
  AutomationRecord,
  ChatAttachment,
  ChatMessageRecord,
  ConversationRecord,
  CryptoPortfolioHolding,
  GroundingSource,
  KnowledgeDocRecord,
  MemoryRecord,
  NavScreen,
  PendingConfirmationAction,
  SavedWatchlistCity,
  TaskRecord,
  UserProfileRecord,
} from './types/jarvis';

function ViewLoadingFallback() {
  return (
    <div className="hud-panel rounded-xl p-10 flex flex-col items-center justify-center gap-3 min-h-[280px]">
      <div className="w-8 h-8 rounded-full border-2 border-cyan-500/30 border-t-cyan-300 animate-spin" />
      <span className="text-xs font-mono text-cyan-300/85 tracking-wider uppercase">
        Loading module...
      </span>
    </div>
  );
}

const ALT_SHORTCUT_SCREENS: Record<string, NavScreen> = {
  '1': 'dashboard',
  '2': 'world_monitor',
  '3': 'voice',
  '4': 'tasks',
  '5': 'agents',
  '6': 'automation',
  '7': 'research',
  '8': 'memory',
  '9': 'chat',
  '0': 'live_feed',
};

interface AutomationRunSyncItem {
  runId: string;
  automationId: string;
  automationName: string;
  agentId: string;
  agentName: string;
  triggerSource: 'cron' | 'webhook' | 'manual';
  status: 'succeeded' | 'failed';
  output: string;
  durationMs: number;
  executedAt: string;
  syncedToFirestore?: boolean;
}

function JarvisShell() {
  const activeScreen = useJarvisStore((s) => s.activeScreen);
  const setActiveScreen = useJarvisStore((s) => s.setActiveScreen);
  const activeConversationId = useJarvisStore((s) => s.activeConversationId);
  const setActiveConversationId = useJarvisStore((s) => s.setActiveConversationId);
  const pendingAction = useJarvisStore((s) => s.pendingAction);
  const setPendingAction = useJarvisStore((s) => s.setPendingAction);
  const setCoreState = useJarvisStore((s) => s.setCoreState);
  const emergencyStop = useJarvisStore((s) => s.emergencyStop);
  const setEmergencyStop = useJarvisStore((s) => s.setEmergencyStop);
  const setWsConnected = useJarvisStore((s) => s.setWsConnected);
  const setWorkspaceAuthorized = useJarvisStore((s) => s.setWorkspaceAuthorized);
  const pushNotification = useJarvisStore((s) => s.pushNotification);
  const hudViewMode = useJarvisStore((s) => s.hudViewMode);
  const hudNeonPulse = useJarvisStore((s) => s.hudNeonPulse);
  const wakeEnabled = useJarvisStore((s) => s.wakeEnabled);
  const setWakeEnabled = useJarvisStore((s) => s.setWakeEnabled);
  const setWakeState = useJarvisStore((s) => s.setWakeState);
  const customWakePhrases = useJarvisStore((s) => s.customWakePhrases);
  const setCustomWakePhrases = useJarvisStore((s) => s.setCustomWakePhrases);
  const wakeSensitivity = useJarvisStore((s) => s.wakeSensitivity);
  const wakeNoiseThreshold = useJarvisStore((s) => s.wakeNoiseThreshold);
  const setWakeMicTelemetry = useJarvisStore((s) => s.setWakeMicTelemetry);
  const resetWakeMicTelemetry = useJarvisStore((s) => s.resetWakeMicTelemetry);
  const osAwakened = useJarvisStore((s) => s.osAwakened);
  const setOsAwakened = useJarvisStore((s) => s.setOsAwakened);
  const setVoiceCommandsEnabled = useJarvisStore((s) => s.setVoiceCommandsEnabled);
  const setVoiceCommandsState = useJarvisStore((s) => s.setVoiceCommandsState);
  const resetVoiceCommandsSession = useJarvisStore((s) => s.resetVoiceCommandsSession);
  const triggerVoiceTaskCelebration = useJarvisStore((s) => s.triggerVoiceTaskCelebration);
  const pushVoiceCommandsUiEvent = useJarvisStore((s) => s.pushVoiceCommandsUiEvent);
  const radarRulesSyncVersion = useJarvisStore((s) => s.radarRulesSyncVersion);
  const setRadarRulesHydrated = useJarvisStore((s) => s.setRadarRulesHydrated);
  const setSavedWatchlistHydrated = useJarvisStore((s) => s.setSavedWatchlistHydrated);
  const setAgentPromptPresetsHydrated = useJarvisStore((s) => s.setAgentPromptPresetsHydrated);
  const setCryptoPortfolioHydrated = useJarvisStore((s) => s.setCryptoPortfolioHydrated);

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [profile, setProfile] = useState<UserProfileRecord | null>(null);

  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [memories, setMemories] = useState<MemoryRecord[]>([]);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [automations, setAutomations] = useState<AutomationRecord[]>([]);
  const [agentRuns, setAgentRuns] = useState<AgentRunRecord[]>([]);
  const [agentSequences, setAgentSequences] = useState<AgentSequenceRecord[]>([]);
  const [knowledgeDocs, setKnowledgeDocs] = useState<KnowledgeDocRecord[]>([]);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [bootAwakening, setBootAwakening] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const wakeDetectorRef = useRef<VoiceWakeDetector | null>(null);
  const wakeGreetingAudioRef = useRef<VoiceAudioController | null>(null);
  const voiceReplyAudioRef = useRef<VoiceAudioController | null>(null);
  const bootUnlockTimerRef = useRef<number | null>(null);
  const autoArmedBootRef = useRef(false);
  const tasksRef = useRef<TaskRecord[]>([]);
  const automationsRef = useRef<AutomationRecord[]>([]);
  const syncedRunIdsRef = useRef<Set<string>>(new Set());

  const reconcileAutomationRuns = useCallback(
    async (runs: AutomationRunSyncItem[]) => {
      const pending = runs.filter(
        (r) =>
          r.runId &&
          !r.syncedToFirestore &&
          !syncedRunIdsRef.current.has(r.runId),
      );
      if (pending.length === 0) return;

      const ackIds: string[] = [];
      for (const run of pending) {
        syncedRunIdsRef.current.add(run.runId);
        ackIds.push(run.runId);
        const matched = automationsRef.current.find((a) => a.id === run.automationId);
        try {
          if (matched) {
            await updateAutomationRecord(matched.id, {
              status: run.status === 'succeeded' ? 'succeeded' : 'failed',
              lastOutput: run.output,
              lastRunAt: run.executedAt,
              runCount: (matched.runCount ?? 0) + 1,
            });
          }
          await logAgentRun({
            agentId: run.agentId || matched?.targetAgent || 'automation',
            agentName: run.agentName || 'Automation Agent',
            intent: `${run.triggerSource.toUpperCase()}: ${run.automationName}`,
            status: run.status === 'succeeded' ? 'completed' : 'failed',
            inputSummary: matched?.actionPrompt || run.automationName,
            outputSummary: run.output,
            durationMs: run.durationMs || 0,
          });
        } catch {
          // Non-fatal Firestore sync failure
        }
      }

      if (ackIds.length > 0) {
        await authedFetch('/api/automations/runs/ack', {
          method: 'POST',
          body: JSON.stringify({ runIds: ackIds }),
        }).catch(() => undefined);
      }
    },
    [],
  );

  useEffect(() => {
    const unsub = subscribeAuth((u, hasToken) => {
      setUser(u);
      setWorkspaceAuthorized(hasToken);
      setAuthReady(true);
    });
    return unsub;
  }, [setWorkspaceAuthorized]);

  // Bootstrap user profile, Firestore listeners, and WebSocket
  useEffect(() => {
    if (!user) {
      setProfile(null);
      setConversations([]);
      setMessages([]);
      setMemories([]);
      setTasks([]);
      setAutomations([]);
      setAgentRuns([]);
      setAgentSequences([]);
      setKnowledgeDocs([]);
      wsRef.current?.close();
      wsRef.current = null;
      setWsConnected(false);
      setOsAwakened(false);
      setBootAwakening(false);
      resetVoiceCommandsSession();
      autoArmedBootRef.current = false;
      if (bootUnlockTimerRef.current !== null) {
        window.clearTimeout(bootUnlockTimerRef.current);
        bootUnlockTimerRef.current = null;
      }
      return;
    }

    let cancelled = false;
    void ensureUserProfile(user)
      .then((prof) => {
        if (!cancelled) {
          setProfile(prof);
          setCustomWakePhrases(prof.wakePhrases || ['Wake up JARVIS']);
          if (Array.isArray(prof.savedWatchlist) && prof.savedWatchlist.length > 0) {
            setSavedWatchlistHydrated(prof.savedWatchlist);
          }
          if (Array.isArray(prof.radarRules) && prof.radarRules.length > 0) {
            setRadarRulesHydrated(prof.radarRules);
          }
          if (Array.isArray(prof.agentPromptPresets) && prof.agentPromptPresets.length > 0) {
            setAgentPromptPresetsHydrated(prof.agentPromptPresets);
          }
          if (Array.isArray(prof.cryptoPortfolio) && prof.cryptoPortfolio.length > 0) {
            setCryptoPortfolioHydrated(prof.cryptoPortfolio);
          }
          if (prof.emergencyStop) {
            setEmergencyStop(true);
          }
        }
      })
      .catch((err) => {
        console.error('Failed to ensure profile:', err);
      });

    const unsubConvs = subscribeConversations(user.uid, (items) => {
      setConversations(items);
      if (items.length > 0 && !useJarvisStore.getState().activeConversationId) {
        setActiveConversationId(items[0].id);
      }
    });
    const unsubMems = subscribeMemories(user.uid, setMemories);
    const unsubTasks = subscribeTasks(user.uid, setTasks);
    const unsubAutos = subscribeAutomations(user.uid, setAutomations);
    const unsubRuns = subscribeAgentRuns(user.uid, setAgentRuns);
    const unsubSequences = subscribeAgentSequences(user.uid, setAgentSequences);
    const unsubDocs = subscribeKnowledgeDocs(user.uid, setKnowledgeDocs);

    void connectJarvisWebSocket((evt) => {
      if (evt.type === 'CONNECTED') {
        setWsConnected(true);
      } else if (evt.type === 'EMERGENCY_STOP') {
        setEmergencyStop(Boolean(evt.halted));
      } else if (evt.type === 'AGENT_STARTED') {
        pushNotification({
          title: `${String(evt.agentName || 'Agent')} started`,
          message: String(evt.intent || ''),
          level: 'info',
        });
      } else if (evt.type === 'AUTOMATION_EXECUTED') {
        const runEvt = evt as unknown as AutomationRunSyncItem;
        pushNotification({
          title: `${runEvt.automationName} (${runEvt.triggerSource})`,
          message:
            runEvt.status === 'succeeded'
              ? runEvt.output.slice(0, 140)
              : `Failed: ${runEvt.output.slice(0, 120)}`,
          level: runEvt.status === 'succeeded' ? 'success' : 'error',
        });
        void reconcileAutomationRuns([runEvt]);
      }
    }).then((ws) => {
      if (cancelled) {
        ws?.close();
        return;
      }
      if (ws) {
        wsRef.current = ws;
        ws.onopen = () => setWsConnected(true);
        ws.onclose = () => setWsConnected(false);
      }
    });

    return () => {
      cancelled = true;
      unsubConvs();
      unsubMems();
      unsubTasks();
      unsubAutos();
      unsubRuns();
      unsubSequences();
      unsubDocs();
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [
    user,
    pushNotification,
    reconcileAutomationRuns,
    setActiveConversationId,
    setCustomWakePhrases,
    setEmergencyStop,
    setOsAwakened,
    setWsConnected,
    resetVoiceCommandsSession,
    setRadarRulesHydrated,
    setSavedWatchlistHydrated,
    setAgentPromptPresetsHydrated,
    setCryptoPortfolioHydrated,
  ]);

  // Persist radar alert rule definitions (add/toggle/delete) to user's cloud profile
  useEffect(() => {
    if (!user || radarRulesSyncVersion === 0) return;
    const latestRules = useJarvisStore.getState().radarRules;
    void updateUserPreferences(user.uid, { radarRules: latestRules }).catch((err) => {
      console.error('Failed to sync radar rules:', err);
    });
  }, [user, radarRulesSyncVersion]);

  const handleSyncWatchlist = useCallback(
    async (cities: SavedWatchlistCity[]) => {
      if (!user) return;
      try {
        await updateUserPreferences(user.uid, { savedWatchlist: cities });
      } catch (err) {
        console.error('Failed to sync watchlist:', err);
      }
    },
    [user],
  );

  const handleSyncPresets = useCallback(
    async (presets: AgentPromptPreset[]) => {
      if (!user) return;
      try {
        await updateUserPreferences(user.uid, { agentPromptPresets: presets });
      } catch (err) {
        console.error('Failed to sync agent prompt presets:', err);
      }
    },
    [user],
  );

  const handleSyncPortfolio = useCallback(
    async (holdings: CryptoPortfolioHolding[]) => {
      if (!user) return;
      try {
        await updateUserPreferences(user.uid, { cryptoPortfolio: holdings });
      } catch (err) {
        console.error('Failed to sync crypto portfolio:', err);
      }
    },
    [user],
  );

  useEffect(() => {
    tasksRef.current = tasks;
  }, [tasks]);

  // Keep server cron & webhook scheduler synchronized with user automations
  useEffect(() => {
    automationsRef.current = automations;
    if (!user) return;
    void authedFetch('/api/automations/sync', {
      method: 'POST',
      body: JSON.stringify({
        automations: automations.map((a) => ({
          id: a.id,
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
    }).catch(() => undefined);
  }, [user, automations]);

  // Reconcile any unsynced background cron/webhook executions when user connects
  useEffect(() => {
    if (!user) return;
    void authedFetch<{ runs: AutomationRunSyncItem[] }>('/api/automations/runs')
      .then((res) => reconcileAutomationRuns(res.runs || []))
      .catch(() => undefined);
  }, [user, reconcileAutomationRuns]);

  // Global keyboard shortcuts (Cmd/Ctrl+K, ?, Alt+1..9) — active only after wake-up
  useEffect(() => {
    if (!user || !osAwakened) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        playStarkCue('activate');
        setShortcutsOpen(false);
        setCommandPaletteOpen((prev) => !prev);
        return;
      }

      if (e.key === 'Escape') {
        if (commandPaletteOpen || shortcutsOpen) {
          setCommandPaletteOpen(false);
          setShortcutsOpen(false);
        }
        return;
      }

      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.altKey && !e.ctrlKey && !e.metaKey && ALT_SHORTCUT_SCREENS[e.key]) {
        e.preventDefault();
        playStarkCue('nav');
        setCommandPaletteOpen(false);
        setShortcutsOpen(false);
        setActiveScreen(ALT_SHORTCUT_SCREENS[e.key]);
        return;
      }

      if (!isEditable && !e.metaKey && !e.ctrlKey && !e.altKey && e.key === '?') {
        e.preventDefault();
        playStarkCue('nav');
        setCommandPaletteOpen(false);
        setShortcutsOpen((prev) => !prev);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user, osAwakened, commandPaletteOpen, shortcutsOpen, setActiveScreen]);

  // Clean up boot unlock timer and speech controllers on unmount
  useEffect(() => {
    return () => {
      if (bootUnlockTimerRef.current !== null) {
        window.clearTimeout(bootUnlockTimerRef.current);
      }
      wakeGreetingAudioRef.current?.stop();
      wakeGreetingAudioRef.current = null;
      voiceReplyAudioRef.current?.stop();
      voiceReplyAudioRef.current = null;
    };
  }, []);

  // Automatically attempt to arm the "Wake up JARVIS" voice wake listener on the boot screen
  useEffect(() => {
    if (!user || osAwakened || emergencyStop) {
      return;
    }
    if (!autoArmedBootRef.current) {
      autoArmedBootRef.current = true;
      setWakeEnabled(true);
    }
  }, [user, osAwakened, emergencyStop, setWakeEnabled]);

  // Subscribe to messages of active conversation
  useEffect(() => {
    if (!user || !activeConversationId) {
      setMessages([]);
      return;
    }
    return subscribeMessages(activeConversationId, setMessages);
  }, [user, activeConversationId]);

  // Global "Wake up JARVIS" Voice Wake Listener
  useEffect(() => {
    if (!user || !wakeEnabled || emergencyStop) {
      wakeDetectorRef.current?.stop();
      wakeDetectorRef.current = null;
      return;
    }

    const detector = new VoiceWakeDetector({
      customPhrases: useJarvisStore.getState().customWakePhrases,
      sensitivity: useJarvisStore.getState().wakeSensitivity,
      noiseThreshold: useJarvisStore.getState().wakeNoiseThreshold,
      onStateChange: ({ stage, statusText, transcript }) => {
        setWakeState({
          wakeStage: stage,
          wakeStatusText: statusText,
          ...(transcript !== undefined ? { wakeTranscript: transcript } : {}),
        });
        if (stage === 'awaiting_phrase' || stage === 'verifying') {
          setCoreState('listening');
        } else if (stage === 'armed' && useJarvisStore.getState().coreState === 'listening') {
          setCoreState(useJarvisStore.getState().emergencyStop ? 'halted' : 'idle');
        }
      },
      onAudioLevel: (telemetry) => {
        setWakeMicTelemetry(telemetry);
      },
      onWoken: (transcript) => {
        const wasLocked = !useJarvisStore.getState().osAwakened;
        if (wasLocked) {
          playStarkCue('confirm');
          setActiveScreen('dashboard');
          setBootAwakening(true);
          if (bootUnlockTimerRef.current !== null) {
            window.clearTimeout(bootUnlockTimerRef.current);
          }
          bootUnlockTimerRef.current = window.setTimeout(() => {
            bootUnlockTimerRef.current = null;
            setWakeEnabled(false);
            setOsAwakened(true);
            setBootAwakening(false);
            setVoiceCommandsEnabled(true);
          }, 1150);
        } else {
          setActiveScreen('voice');
        }

        setCoreState('speaking');
        pushNotification({
          title: 'JARVIS Awakened',
          message: wasLocked
            ? `Voice wake "${transcript || 'Wake up JARVIS'}" verified. Hands-free task voice commands are now active.`
            : `Voice wake "${transcript || 'Wake up JARVIS'}" verified.`,
          level: 'success',
        });

        const voiceName = profile?.preferredVoice || 'Kore';
        const voicePitch = clampVoicePitch(profile?.voicePitch);
        const voiceSpeed = clampVoiceSpeed(profile?.voiceSpeed);

        const greetingText = wasLocked
          ? 'JARVIS online. All Command Center systems and hands-free task voice commands are now live.'
          : 'JARVIS online and at your service. How may I assist you?';

        void authedFetch<TtsApiResponse>('/api/voice/tts', {
          method: 'POST',
          body: JSON.stringify({
            text: greetingText,
            voiceName,
            voicePitch,
            voiceSpeed,
          }),
        })
          .then((res) => {
            wakeGreetingAudioRef.current?.stop();
            const controller = createTtsPlaybackController(
              res,
              greetingText,
              voiceSpeed,
              voicePitch,
              {
                onEnded: () => {
                  wakeGreetingAudioRef.current = null;
                  setCoreState(useJarvisStore.getState().emergencyStop ? 'halted' : 'idle');
                },
                onError: () => {
                  wakeGreetingAudioRef.current = null;
                  setCoreState(useJarvisStore.getState().emergencyStop ? 'halted' : 'idle');
                },
              },
            );
            wakeGreetingAudioRef.current = controller;
            return controller.play();
          })
          .catch(() => {
            setCoreState(useJarvisStore.getState().emergencyStop ? 'halted' : 'idle');
          });
      },
      onError: (msg) => {
        const isLocked = !useJarvisStore.getState().osAwakened;
        setWakeEnabled(false);
        if (isLocked) {
          setWakeState({
            wakeStage: 'error',
            wakeStatusText: msg || 'Click "Arm Microphone & Listen" to enable voice wake detection.',
          });
        } else {
          pushNotification({
            title: 'Wake listener unavailable',
            message: msg,
            level: 'warning',
          });
        }
      },
    });

    wakeDetectorRef.current = detector;
    void detector.start();

    return () => {
      detector.stop();
      if (wakeDetectorRef.current === detector) {
        wakeDetectorRef.current = null;
      }
      resetWakeMicTelemetry();
    };
  }, [
    user,
    wakeEnabled,
    emergencyStop,
    profile?.preferredVoice,
    profile?.voicePitch,
    profile?.voiceSpeed,
    pushNotification,
    setActiveScreen,
    setCoreState,
    setOsAwakened,
    setVoiceCommandsEnabled,
    setWakeEnabled,
    setWakeMicTelemetry,
    resetWakeMicTelemetry,
    setWakeState,
  ]);

  useEffect(() => {
    wakeDetectorRef.current?.setCustomPhrases(customWakePhrases);
  }, [customWakePhrases]);

  useEffect(() => {
    wakeDetectorRef.current?.setAudioThresholds({
      sensitivity: wakeSensitivity,
      noiseThreshold: wakeNoiseThreshold,
    });
  }, [wakeSensitivity, wakeNoiseThreshold]);

  useEffect(() => {
    const handleHudClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      const interactive = target.closest(
        'button, [role="button"], [role="tab"], input[type="checkbox"]',
      ) as HTMLElement | null;
      if (!interactive) return;
      if (interactive.dataset.noHudSound === 'true') return;
      if (interactive.getAttribute('aria-disabled') === 'true') return;
      if (
        (interactive instanceof HTMLButtonElement || interactive instanceof HTMLInputElement) &&
        interactive.disabled
      ) {
        return;
      }
      playAutoHudClick();
    };

    document.addEventListener('click', handleHudClick);
    return () => {
      document.removeEventListener('click', handleHudClick);
    };
  }, []);

  const handleSignIn = async (includeWorkspaceScopes = true) => {
    setAuthBusy(true);
    setAuthError('');
    try {
      const res = await signInWithGoogle(includeWorkspaceScopes);
      setUser(res.user);
      setWorkspaceAuthorized(Boolean(res.workspaceToken));
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleResetGoogleSignIn = async (reauthenticate = true) => {
    setAuthBusy(true);
    setAuthError('');
    playStarkCue('activate');
    try {
      setWakeEnabled(false);
      resetVoiceCommandsSession();
      setOsAwakened(false);
      setBootAwakening(false);
      autoArmedBootRef.current = false;
      setActiveConversationId(null);
      setPendingAction(null);
      const res = await resetGoogleSignIn({
        reauthenticate,
        includeWorkspaceScopes: true,
      });
      setUser(res.user);
      setWorkspaceAuthorized(Boolean(res.workspaceToken));
      if (!reauthenticate) {
        pushNotification({
          title: 'Google sign-in reset',
          message: 'Session cleared. Select a Google account to sign back in.',
          level: 'info',
        });
      } else if (res.user) {
        pushNotification({
          title: 'Google sign-in refreshed',
          message: `Signed in as ${res.user.email || res.user.displayName || 'Google Operator'}.`,
          level: 'success',
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reset Google sign-in.';
      setAuthError(msg);
      pushNotification({
        title: 'Google sign-in reset failed',
        message: msg,
        level: 'error',
      });
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    playStarkCue('nav');
    setWakeEnabled(false);
    resetVoiceCommandsSession();
    wakeGreetingAudioRef.current?.stop();
    wakeGreetingAudioRef.current = null;
    voiceReplyAudioRef.current?.stop();
    voiceReplyAudioRef.current = null;
    setOsAwakened(false);
    setBootAwakening(false);
    autoArmedBootRef.current = false;
    if (bootUnlockTimerRef.current !== null) {
      window.clearTimeout(bootUnlockTimerRef.current);
      bootUnlockTimerRef.current = null;
    }
    setActiveConversationId(null);
    setPendingAction(null);
    setWorkspaceAuthorized(false);
    await logout();
  };

  const handleLockJarvis = () => {
    if (bootUnlockTimerRef.current !== null) {
      window.clearTimeout(bootUnlockTimerRef.current);
      bootUnlockTimerRef.current = null;
    }
    wakeGreetingAudioRef.current?.stop();
    wakeGreetingAudioRef.current = null;
    voiceReplyAudioRef.current?.stop();
    voiceReplyAudioRef.current = null;
    resetVoiceCommandsSession();
    setCommandPaletteOpen(false);
    setShortcutsOpen(false);
    setBootAwakening(false);
    setOsAwakened(false);
    setActiveScreen('dashboard');
    setCoreState(emergencyStop ? 'halted' : 'idle');
    autoArmedBootRef.current = false;
  };

  const handleConnectWorkspace = async () => {
    try {
      await authorizeWorkspaceScopes(true);
      setWorkspaceAuthorized(true);
      pushNotification({
        title: 'Google Workspace connected',
        message: 'Gmail, Calendar, Drive, Docs, and Sheets access is active for this session.',
        level: 'success',
      });
    } catch (err) {
      pushNotification({
        title: 'Workspace authorization failed',
        message: err instanceof Error ? err.message : 'Unable to obtain Google Workspace token.',
        level: 'error',
      });
    }
  };

  const handleToggleEmergencyStop = async () => {
    const nextHalted = !emergencyStop;
    playStarkCue(nextHalted ? 'alert' : 'confirm');
    try {
      await authedFetch('/api/system/emergency-stop', {
        method: 'POST',
        body: JSON.stringify({ halted: nextHalted }),
      });
      setEmergencyStop(nextHalted);
      if (user) {
        await updateUserPreferences(user.uid, { emergencyStop: nextHalted });
        await createAuditLog({
          action: nextHalted ? 'EMERGENCY_STOP_ACTIVATED' : 'EMERGENCY_STOP_RESUMED',
          resource: 'system/orchestrator',
          riskLevel: 'high',
          approved: true,
          details: nextHalted
            ? 'User triggered global emergency halt across active agents.'
            : 'User resumed JARVIS operations.',
        });
      }
    } catch (err) {
      pushNotification({
        title: 'Emergency stop update failed',
        message: err instanceof Error ? err.message : 'Could not update halt state',
        level: 'error',
      });
    }
  };

  const handleCreateConversation = useCallback(async () => {
    const id = await createConversation(`Session ${new Date().toLocaleTimeString()}`, 'auto');
    setActiveConversationId(id);
    return id;
  }, [setActiveConversationId]);

  const gatherWorkspaceSnapshot = async (queryText: string) => {
    if (!getWorkspaceAccessToken()) return undefined;
    const lower = queryText.toLowerCase();
    const snapshot: {
      gmailSummary?: string;
      calendarSummary?: string;
      driveSummary?: string;
    } = {};

    try {
      if (/\b(email|gmail|inbox|mail|message|reply)\b/.test(lower)) {
        const res = await authedFetch<{
          messages: Array<{ subject: string; from: string; date: string; snippet: string }>;
        }>('/api/workspace/gmail/messages');
        snapshot.gmailSummary = res.messages
          .slice(0, 6)
          .map((m) => `- From: ${m.from} | Subject: ${m.subject} | Snippet: ${m.snippet}`)
          .join('\n');
      }
      if (/\b(calendar|meeting|schedule|today|agenda|event)\b/.test(lower)) {
        const res = await authedFetch<{
          events: Array<{ summary?: string; start?: { dateTime?: string; date?: string } }>;
        }>('/api/workspace/calendar/events');
        snapshot.calendarSummary = res.events
          .slice(0, 8)
          .map(
            (e) =>
              `- ${e.summary || 'Untitled'} at ${e.start?.dateTime || e.start?.date || 'Unknown'}`,
          )
          .join('\n');
      }
      if (/\b(drive|file|doc|sheet|folder)\b/.test(lower)) {
        const res = await authedFetch<{
          files: Array<{ name: string; mimeType: string }>;
        }>('/api/workspace/drive/files');
        snapshot.driveSummary = res.files
          .slice(0, 8)
          .map((f) => `- ${f.name} (${f.mimeType})`)
          .join('\n');
      }
    } catch {
      // Non-blocking: let intelligence engine inform user if token expired
    }

    return Object.keys(snapshot).length > 0 ? snapshot : undefined;
  };

  const handleSendMessage = useCallback(
    async (
      text: string,
      attachments: ChatAttachment[],
      preferredAgentId: AgentId | 'auto',
    ): Promise<{
      sources: GroundingSource[];
      pendingAction: PendingConfirmationAction | null;
    }> => {
      let convId = useJarvisStore.getState().activeConversationId;
      if (!convId) {
        convId = await createConversation(text.slice(0, 80) || 'JARVIS Session', preferredAgentId);
        setActiveConversationId(convId);
      }

      const displayPrompt =
        text || `Uploaded ${attachments.map((a) => a.name).join(', ')}`;

      await addConversationMessage(convId, {
        role: 'user',
        content: displayPrompt,
        agentId: 'user',
        epistemicLabel: 'verified',
      });

      setCoreState('thinking');

      try {
        // Retrieve top semantic memories only when embeddings exist to avoid unnecessary API calls
        let relevantMemories = memories.slice(0, 6);
        const hasEmbeddings = memories.some(
          (m) => Array.isArray(m.embedding) && m.embedding.length > 0,
        );
        if (hasEmbeddings && text) {
          try {
            const sem = await authedFetch<{ results: MemoryRecord[] }>('/api/memory/search', {
              method: 'POST',
              body: JSON.stringify({
                query: text,
                memories: memories.map((m) => ({
                  id: m.id,
                  layer: m.layer,
                  title: m.title,
                  content: m.content,
                  sourceType: m.sourceType,
                  embedding: m.embedding,
                })),
              }),
            });
            relevantMemories = sem.results.slice(0, 6);
          } catch {
            // fallback to recent memories
          }
        }

        const workspaceContext = await gatherWorkspaceSnapshot(displayPrompt);

        const result = await authedFetch<{
          reply: string;
          agentId: AgentId;
          agentName: string;
          intent: string;
          epistemicLabel: 'verified' | 'retrieved' | 'inferred' | 'mixed';
          sources: GroundingSource[];
          pendingAction: PendingConfirmationAction | null;
          memoryCandidate: {
            shouldSave: boolean;
            layer: 'short_term' | 'long_term' | 'knowledge';
            title: string;
            content: string;
            tags: string[];
          } | null;
          durationMs: number;
        }>('/api/chat', {
          method: 'POST',
          body: JSON.stringify({
            message: displayPrompt,
            preferredAgentId,
            history: messages.slice(-8).map((m) => ({
              role: m.role,
              content: m.content,
            })),
            memories: relevantMemories.map((m) => ({
              id: m.id,
              layer: m.layer,
              title: m.title,
              content: m.content,
              sourceType: m.sourceType,
            })),
            workspaceContext,
            attachments,
          }),
        });

        await addConversationMessage(convId, {
          role: 'assistant',
          content: result.reply,
          agentId: result.agentId,
          epistemicLabel: result.epistemicLabel,
        });

        await updateConversationMeta(convId, {
          activeAgentId: result.agentId,
          lastMessagePreview: result.reply.slice(0, 200),
          ...(messages.length === 0 && displayPrompt.trim()
            ? { title: displayPrompt.trim().slice(0, 80) }
            : {}),
        });

        await logAgentRun({
          agentId: result.agentId,
          agentName: result.agentName,
          intent: result.intent,
          status: result.pendingAction ? 'awaiting_confirmation' : 'completed',
          inputSummary: displayPrompt,
          outputSummary: result.reply,
          durationMs: result.durationMs,
        });

        if (result.memoryCandidate?.shouldSave) {
          try {
            const emb = await authedFetch<{ embedding: number[] }>('/api/memory/embed', {
              method: 'POST',
              body: JSON.stringify({ text: result.memoryCandidate.content }),
            });
            await createMemoryRecord({
              layer: result.memoryCandidate.layer,
              title: result.memoryCandidate.title,
              content: result.memoryCandidate.content,
              sourceType: 'verified',
              tags: result.memoryCandidate.tags,
              embedding: emb.embedding,
            });
          } catch {
            // non-fatal memory persistence
          }
        }

        if (result.pendingAction) {
          setCoreState('alert');
          setPendingAction(result.pendingAction);
        } else {
          setCoreState(emergencyStop ? 'halted' : 'idle');
        }

        return {
          sources: result.sources,
          pendingAction: result.pendingAction,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to process request';
        setCoreState(emergencyStop ? 'halted' : 'idle');
        pushNotification({
          title: 'Intelligence engine error',
          message: msg,
          level: 'error',
        });
        try {
          await addConversationMessage(convId, {
            role: 'assistant',
            content: `Unable to complete that turn: ${msg}`,
            agentId: 'orchestrator',
            epistemicLabel: 'verified',
          });
        } catch {
          // non-fatal message logging
        }
        return { sources: [], pendingAction: null };
      }
    },
    [
      emergencyStop,
      memories,
      messages,
      pushNotification,
      setActiveConversationId,
      setCoreState,
      setPendingAction,
    ],
  );

  const handleQuickDashboardCommand = async (prompt: string) => {
    setActiveScreen('chat');
    await handleSendMessage(prompt, [], 'auto');
  };

  const speakVoiceCommandReply = useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (!clean || useJarvisStore.getState().emergencyStop) return;
      const vName = profile?.preferredVoice || 'Kore';
      const vPitch = clampVoicePitch(profile?.voicePitch);
      const vSpeed = clampVoiceSpeed(profile?.voiceSpeed);
      try {
        const res = await authedFetch<TtsApiResponse>('/api/voice/tts', {
          method: 'POST',
          body: JSON.stringify({
            text: clean,
            voiceName: vName,
            voicePitch: vPitch,
            voiceSpeed: vSpeed,
          }),
        });
        voiceReplyAudioRef.current?.stop();
        setCoreState('speaking');
        const ctrl = createTtsPlaybackController(res, clean, vSpeed, vPitch, {
          onEnded: () => {
            voiceReplyAudioRef.current = null;
            setCoreState(useJarvisStore.getState().emergencyStop ? 'halted' : 'idle');
          },
          onError: () => {
            voiceReplyAudioRef.current = null;
            setCoreState(useJarvisStore.getState().emergencyStop ? 'halted' : 'idle');
          },
        });
        voiceReplyAudioRef.current = ctrl;
        await ctrl.play();
      } catch {
        setCoreState(useJarvisStore.getState().emergencyStop ? 'halted' : 'idle');
      }
    },
    [profile?.preferredVoice, profile?.voicePitch, profile?.voiceSpeed, setCoreState],
  );

  const handleExecuteTaskCommand = useCallback(
    async (transcript: string, source: 'voice' | 'manual' = 'voice') => {
      const clean = transcript.trim();
      if (!clean || useJarvisStore.getState().emergencyStop) return;

      setVoiceCommandsState({
        voiceCommandsBusy: true,
        voiceCommandsLastTranscript: clean,
        voiceCommandsError: '',
      });

      try {
        const currentFocus = useJarvisStore.getState().voiceCommandsUiEvent?.focusTaskId ?? null;
        const result = await executeTaskVoiceCommand({
          transcript: clean,
          tasks: tasksRef.current,
          selectedTaskId: currentFocus,
        });

        if (!result.ok) {
          setVoiceCommandsState({
            voiceCommandsError: result.error || `Unrecognized command: "${clean}"`,
          });
          return;
        }

        setVoiceCommandsState({
          voiceCommandsLastResult: result.spokenSummary,
          voiceCommandsError: '',
        });

        if (result.celebratedTaskId) {
          triggerVoiceTaskCelebration(result.celebratedTaskId);
        }

        if (result.recurrenceScheduled) {
          pushNotification({
            title: 'Next recurring cycle scheduled',
            message: `"${result.recurrenceScheduled.title}" queued for ${result.recurrenceScheduled.nextDue} (${result.recurrenceScheduled.label}).`,
            level: 'info',
          });
        }

        if (
          result.focusTaskId !== undefined ||
          result.expandTaskId !== undefined ||
          result.uiFilter
        ) {
          pushVoiceCommandsUiEvent({
            ...(result.focusTaskId !== undefined ? { focusTaskId: result.focusTaskId } : {}),
            ...(result.expandTaskId !== undefined ? { expandTaskId: result.expandTaskId } : {}),
            ...(result.uiFilter ?? {}),
          });
        }

        if (source === 'voice' && useJarvisStore.getState().activeScreen !== 'tasks') {
          pushNotification({
            title: 'Voice task command completed',
            message: result.spokenSummary,
            level: 'success',
          });
        }

        if (useJarvisStore.getState().voiceCommandsReplyEnabled || result.forceSpeak) {
          void speakVoiceCommandReply(result.spokenSummary);
        }
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to process task voice command.';
        setVoiceCommandsState({ voiceCommandsError: msg });
      } finally {
        setVoiceCommandsState({ voiceCommandsBusy: false });
      }
    },
    [
      pushNotification,
      pushVoiceCommandsUiEvent,
      setVoiceCommandsState,
      speakVoiceCommandReply,
      triggerVoiceTaskCelebration,
    ],
  );

  const handleQuickVoiceTurn = async (transcript: string) => {
    let convId = useJarvisStore.getState().activeConversationId;
    if (!convId) {
      convId = await createConversation('Voice Session', 'auto');
      setActiveConversationId(convId);
    }

    await addConversationMessage(convId, {
      role: 'user',
      content: transcript,
      agentId: 'user',
      epistemicLabel: 'verified',
    });

    const workspaceContext = await gatherWorkspaceSnapshot(transcript);
    const result = await authedFetch<{
      reply: string;
      agentId: AgentId;
      agentName: string;
      intent: string;
      epistemicLabel: 'verified' | 'retrieved' | 'inferred' | 'mixed';
      pendingAction: PendingConfirmationAction | null;
      durationMs: number;
    }>('/api/chat', {
      method: 'POST',
      body: JSON.stringify({
        message: transcript,
        preferredAgentId: 'auto',
        history: messages.slice(-6).map((m) => ({ role: m.role, content: m.content })),
        memories: memories.slice(0, 6).map((m) => ({
          id: m.id,
          layer: m.layer,
          title: m.title,
          content: m.content,
          sourceType: m.sourceType,
        })),
        workspaceContext,
      }),
    });

    await addConversationMessage(convId, {
      role: 'assistant',
      content: result.reply,
      agentId: result.agentId,
      epistemicLabel: result.epistemicLabel,
    });

    await logAgentRun({
      agentId: result.agentId,
      agentName: result.agentName,
      intent: result.intent,
      status: result.pendingAction ? 'awaiting_confirmation' : 'completed',
      inputSummary: transcript,
      outputSummary: result.reply,
      durationMs: result.durationMs,
    });

    if (result.pendingAction) {
      setPendingAction(result.pendingAction);
    }

    return { reply: result.reply, agentName: result.agentName };
  };

  const handleConfirmAction = async (action: PendingConfirmationAction) => {
    setConfirmBusy(true);
    try {
      if (action.actionType === 'send_email') {
        await authedFetch('/api/workspace/gmail/send', {
          method: 'POST',
          body: JSON.stringify({
            ...action.payload,
            confirmed: true,
          }),
        });
        pushNotification({
          title: 'Email dispatched',
          message: `Sent to ${String(action.payload.to)}`,
          level: 'success',
        });
      } else if (action.actionType === 'create_calendar_event') {
        await authedFetch('/api/workspace/calendar/events', {
          method: 'POST',
          body: JSON.stringify({
            ...action.payload,
            confirmed: true,
          }),
        });
        pushNotification({
          title: 'Calendar event created',
          message: String(action.payload.summary),
          level: 'success',
        });
      } else if (action.actionType === 'create_task') {
        await createTaskRecord({
          title: String(action.payload.title || 'Task'),
          description: String(action.payload.description || ''),
          priority: (action.payload.priority as TaskRecord['priority']) || 'medium',
          dueAt: String(action.payload.dueAt || ''),
          agentId: 'personal_assistant',
        });
        pushNotification({
          title: 'Task added',
          message: String(action.payload.title),
          level: 'success',
        });
      } else if (action.actionType === 'run_sandbox_script') {
        const res = await authedFetch<{
          success: boolean;
          result: string;
          error?: string;
          durationMs: number;
        }>('/api/sandbox/execute', {
          method: 'POST',
          body: JSON.stringify({
            code: action.payload.code,
            inputData: action.payload.inputData,
            confirmed: true,
          }),
        });
        pushNotification({
          title: res.success ? 'Sandbox execution succeeded' : 'Sandbox execution failed',
          message: res.success ? res.result : res.error || 'Error',
          level: res.success ? 'success' : 'error',
        });
      } else if (action.actionType === 'save_knowledge_doc') {
        await createKnowledgeDoc({
          title: String(action.payload.title || 'JARVIS Document'),
          docType: 'research_report',
          content: String(action.payload.content || ''),
          summary: String(action.payload.content || '').slice(0, 300),
          mimeType: 'text/markdown',
        });
        pushNotification({
          title: 'Document saved',
          message: 'Persisted to Knowledge Base.',
          level: 'success',
        });
      }

      await createAuditLog({
        action: action.actionType.toUpperCase(),
        resource: action.title,
        riskLevel: action.riskLevel,
        approved: true,
        details: JSON.stringify(action.payload).slice(0, 1800),
      });

      playStarkCue('confirm');
      setPendingAction(null);
      setCoreState(emergencyStop ? 'halted' : 'idle');
    } catch (err) {
      pushNotification({
        title: 'Action execution failed',
        message: err instanceof Error ? err.message : 'Unable to execute confirmed action',
        level: 'error',
      });
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleCancelAction = async (action: PendingConfirmationAction) => {
    playStarkCue('nav');
    setPendingAction(null);
    setCoreState(emergencyStop ? 'halted' : 'idle');
    if (user) {
      await createAuditLog({
        action: `${action.actionType.toUpperCase()}_CANCELLED`,
        resource: action.title,
        riskLevel: action.riskLevel,
        approved: false,
        details: 'User declined action execution in confirmation dialog.',
      }).catch(() => undefined);
    }
  };

  if (!authReady) {
    return (
      <div
        data-hud-mode={hudViewMode}
        data-hud-neon={hudNeonPulse ? 'high' : 'standard'}
        className="relative min-h-screen jarvis-hud-backdrop text-slate-200 flex items-center justify-center"
      >
        <StarkHudOverlay />
        <div className="relative z-10 text-sm font-mono text-cyan-300">
          Initializing J.A.R.V.I.S. Matrix...
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div
        data-hud-mode={hudViewMode}
        data-hud-neon={hudNeonPulse ? 'high' : 'standard'}
        className="relative min-h-screen jarvis-hud-backdrop text-slate-100 flex items-center justify-center p-6"
      >
        <StarkHudOverlay />
        <div className="relative z-10 max-w-xl w-full flex flex-col items-center gap-6">
          <div className="w-full max-w-sm">
            <JarvisCore3D state="idle" compact />
          </div>

          <div className="w-full hud-panel rounded-xl p-7 space-y-6">
            <div className="space-y-2 text-center">
              <div className="text-xs font-medium text-amber-300/90">
                Autonomous Personal Intelligence Operating System
              </div>
              <h1 className="font-display text-3xl font-bold text-slate-100">JARVIS AI</h1>
              <p className="text-sm text-slate-400 leading-relaxed">
                Sign in with your Google account to activate persistent three-layer memory,
                10 specialized agents, real-time voice synthesis, and authorized Google Workspace
                integrations.
              </p>
            </div>

            {authError && (
              <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
                {authError}
              </div>
            )}

            <div className="space-y-3">
              <button
                type="button"
                disabled={authBusy}
                onClick={() => void handleSignIn(true)}
                className="w-full inline-flex items-center justify-center gap-3 px-5 py-3 bg-white text-slate-900 font-medium text-sm rounded-lg hover:bg-slate-100 disabled:opacity-60 transition-colors"
              >
                <svg className="w-5 h-5" viewBox="0 0 48 48" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                </svg>
                <span>{authBusy ? 'Authenticating...' : 'Sign in with Google'}</span>
              </button>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void handleResetGoogleSignIn(true)}
                  className="text-cyan-300 hover:text-cyan-200 underline-offset-4 hover:underline disabled:opacity-50"
                >
                  Reset Google Sign-In & Choose Account
                </button>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void handleSignIn(false)}
                  className="text-slate-400 hover:text-slate-200 disabled:opacity-50"
                >
                  Basic Sign-In (Skip Workspace)
                </button>
              </div>
            </div>

            <div className="text-xs text-slate-500">
              Permissions for Gmail, Calendar, Drive, Docs, and Sheets are requested with your
              consent and kept strictly in memory.
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!osAwakened) {
    return (
      <WakeBootGate
        userName={profile?.displayName || user.displayName || 'Operator'}
        awakening={bootAwakening}
        onManualUnlock={() => {
          playStarkCue('confirm');
          setActiveScreen('dashboard');
          setBootAwakening(true);
          if (bootUnlockTimerRef.current !== null) {
            window.clearTimeout(bootUnlockTimerRef.current);
          }
          bootUnlockTimerRef.current = window.setTimeout(() => {
            bootUnlockTimerRef.current = null;
            setWakeEnabled(false);
            setOsAwakened(true);
            setBootAwakening(false);
            setVoiceCommandsEnabled(true);
            pushNotification({
              title: 'Task Voice Commands Active',
              message: 'Hands-free voice control is enabled across all screens.',
              level: 'success',
            });
          }, 700);
        }}
        onSignOut={() => void handleSignOut()}
        onResumeEmergencyStop={() => {
          if (emergencyStop) {
            void handleToggleEmergencyStop();
          }
        }}
      />
    );
  }

  const preferredVoice = profile?.preferredVoice || 'Kore';
  const voicePitch = clampVoicePitch(profile?.voicePitch);
  const voiceSpeed = clampVoiceSpeed(profile?.voiceSpeed);

  const openTasksCount = tasks.filter(
    (t) => t.status === 'todo' || t.status === 'in_progress',
  ).length;

  return (
    <div
      data-hud-mode={hudViewMode}
      data-hud-neon={hudNeonPulse ? 'high' : 'standard'}
      className="relative min-h-screen jarvis-hud-backdrop text-slate-100 flex flex-col"
    >
      <StarkHudOverlay />

      <div className="relative z-10 flex-1 flex flex-col min-w-0">
        <TopBar
          user={user}
          onToggleEmergencyStop={handleToggleEmergencyStop}
          onSignOut={() => void handleSignOut()}
          onQuickCommand={handleQuickDashboardCommand}
          onOpenCommandPalette={() => setCommandPaletteOpen(true)}
          onOpenShortcuts={() => setShortcutsOpen(true)}
          onLockJarvis={handleLockJarvis}
        />

        <div className="flex-1 flex min-w-0">
          <main className="flex-1 px-3 pb-24 sm:px-4 md:px-6 lg:pb-6 pt-3 max-w-[1640px] w-full mx-auto min-w-0">
          <div key={activeScreen} className="hud-screen-enter">
          <Suspense fallback={<ViewLoadingFallback />}>
          {activeScreen === 'dashboard' && (
            <DashboardView
              userName={profile?.displayName || user.displayName || 'Operator'}
              tasks={tasks}
              memories={memories}
              agentRuns={agentRuns}
              agentSequences={agentSequences}
              onQuickCommand={handleQuickDashboardCommand}
              onToggleTask={(t) =>
                updateTaskRecord(t.id, {
                  status: t.status === 'completed' ? 'todo' : 'completed',
                })
              }
              onConnectWorkspace={handleConnectWorkspace}
            />
          )}

          {activeScreen === 'world_monitor' && (
            <WorldMonitorView
              onMinimizeWindow={() => setActiveScreen('dashboard')}
              onScanRegionIntel={handleQuickDashboardCommand}
              onSyncWatchlist={handleSyncWatchlist}
            />
          )}

          {activeScreen === 'live_feed' && (
            <LiveFeedWindow
              tasks={tasks}
              mode="full"
              onAnalyzeNews={handleQuickDashboardCommand}
            />
          )}

          {activeScreen === 'markets' && (
            <MarketsView onSyncPortfolio={handleSyncPortfolio} />
          )}

          {activeScreen === 'suit_lab' && (
            <SuitLabView
              onAskJarvis={(prompt) => {
                void handleQuickDashboardCommand(prompt);
              }}
              onCreateBuildTask={async (title, description) => {
                await createTaskRecord({
                  title,
                  description,
                  priority: 'medium',
                  dueAt: '',
                  agentId: 'coding',
                });
                pushNotification({
                  title: 'Suit build task queued',
                  message: title,
                  level: 'success',
                });
              }}
            />
          )}

          {activeScreen === 'chat' && (
            <ChatView
              conversations={conversations}
              messages={messages}
              onCreateConversation={handleCreateConversation}
              onSendMessage={handleSendMessage}
              preferredVoice={preferredVoice}
              voicePitch={voicePitch}
              voiceSpeed={voiceSpeed}
            />
          )}

          {activeScreen === 'voice' && (
            <VoiceView
              preferredVoice={preferredVoice}
              voicePitch={voicePitch}
              voiceSpeed={voiceSpeed}
              onQuickVoiceTurn={handleQuickVoiceTurn}
            />
          )}

          {activeScreen === 'agents' && (
            <AgentsView
              agentRuns={agentRuns}
              memories={memories}
              onSyncPresets={handleSyncPresets}
            />
          )}

          {activeScreen === 'automation' && (
            <AutomationView automations={automations} />
          )}

          {activeScreen === 'research' && <ResearchView />}

          {activeScreen === 'knowledge' && <KnowledgeView docs={knowledgeDocs} />}

          {activeScreen === 'integrations' && (
            <IntegrationsView
              onConnectWorkspace={handleConnectWorkspace}
              onResetGoogleSignIn={() => handleResetGoogleSignIn(true)}
              onSendToChat={(prompt) => {
                void handleQuickDashboardCommand(prompt);
              }}
              onCreateTask={async (title, description) => {
                await createTaskRecord({
                  title,
                  description,
                  priority: 'medium',
                  dueAt: '',
                  agentId: 'personal_assistant',
                });
                pushNotification({
                  title: 'Task created from Workspace',
                  message: title,
                  level: 'success',
                });
              }}
            />
          )}

          {activeScreen === 'tasks' && (
            <TasksView
              tasks={tasks}
              preferredVoice={preferredVoice}
              voicePitch={voicePitch}
              voiceSpeed={voiceSpeed}
              onExecuteTaskCommand={handleExecuteTaskCommand}
            />
          )}

          {activeScreen === 'memory' && <MemoryView memories={memories} />}

          {activeScreen === 'settings' && (
            <SettingsView
              uid={user.uid}
              userEmail={user.email || ''}
              profile={profile}
              onProfileUpdated={setProfile}
              onResetGoogleSignIn={() => handleResetGoogleSignIn(true)}
              onSignOut={handleSignOut}
            />
          )}
          </Suspense>
          </div>
          </main>

          <RightSidebarDock
            onOpenSuitLabWindow={() => setActiveScreen('suit_lab')}
            onAnalyzeLaunch={(prompt) => {
              void handleQuickDashboardCommand(prompt);
            }}
            onCreateBuildTask={async (title, description) => {
              await createTaskRecord({
                title,
                description,
                priority: 'medium',
                dueAt: '',
                agentId: 'coding',
              });
              pushNotification({
                title: 'Suit build task queued',
                message: title,
                level: 'success',
              });
            }}
          />
        </div>

        <SpatialDock
          openTasksCount={openTasksCount}
          conversationsCount={conversations.length}
          knowledgeCount={knowledgeDocs.length}
          memoriesCount={memories.length}
        />

        <LiveTelemetryTickerBar
          memoriesCount={memories.length}
          onInspectScreen={setActiveScreen}
        />
      </div>

      <ConfirmationModal
        action={pendingAction}
        busy={confirmBusy}
        onConfirm={handleConfirmAction}
        onCancel={handleCancelAction}
      />

      {activeScreen === 'dashboard' && (
        <QuickActionWorkflowDrawer
          sequences={agentSequences}
          automations={automations}
          memories={memories}
          onOpenAutomationStudio={() => setActiveScreen('automation')}
        />
      )}

      <GlobalCommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        automations={automations}
        onCreateTask={async (taskTitle, taskPriority) => {
          await createTaskRecord({
            title: taskTitle,
            description: 'Created via Global Command Bar',
            priority: taskPriority,
            dueAt: '',
            agentId: 'personal_assistant',
          });
        }}
        onRunWorkflow={async (wf) => {
          if (emergencyStop) return;
          try {
            await authedFetch(`/api/automations/${wf.id}/trigger`, {
              method: 'POST',
            });
            setActiveScreen('automation');
          } catch (err) {
            pushNotification({
              title: 'Workflow execution failed',
              message: err instanceof Error ? err.message : 'Unable to trigger workflow',
              level: 'error',
            });
          }
        }}
        onQuickPrompt={handleQuickDashboardCommand}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      <KeyboardShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
      />

      <GlobalVoiceCommandListener
        automations={automations}
        onExecuteTaskCommand={handleExecuteTaskCommand}
        onCreateQuickTask={async (taskTitle, taskPriority) => {
          await createTaskRecord({
            title: taskTitle,
            description: 'Created via hands-free voice command',
            priority: taskPriority,
            dueAt: '',
            agentId: 'personal_assistant',
          });
        }}
        onRunWorkflow={async (wf) => {
          if (emergencyStop) return;
          try {
            await authedFetch(`/api/automations/${wf.id}/trigger`, {
              method: 'POST',
            });
            setActiveScreen('automation');
          } catch (err) {
            pushNotification({
              title: 'Workflow execution failed',
              message: err instanceof Error ? err.message : 'Unable to trigger workflow',
              level: 'error',
            });
          }
        }}
        onQuickPrompt={handleQuickDashboardCommand}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <JarvisShell />
    </ErrorBoundary>
  );
}
