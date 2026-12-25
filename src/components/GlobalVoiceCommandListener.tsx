import { useEffect, useRef, useState } from 'react';
import { Mic, Sparkles } from 'lucide-react';
import { authedFetch } from '../lib/apiClient';
import { playStarkCue } from '../lib/starkSound';
import { shouldRouteToTaskVoiceCommand } from '../lib/taskVoiceExecutor';
import { matchesWakePhrase } from '../lib/wakeDetector';
import { useJarvisStore } from '../store/useJarvisStore';
import type {
  AutomationRecord,
  GlobalCommandResult,
  NavScreen,
  TaskRecord,
} from '../types/jarvis';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex?: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstanceLike;

function getSpeechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  return (
    (window as unknown as { SpeechRecognition?: SpeechRecognitionCtor }).SpeechRecognition ||
    (window as unknown as { webkitSpeechRecognition?: SpeechRecognitionCtor })
      .webkitSpeechRecognition ||
    null
  );
}

interface GlobalVoiceCommandListenerProps {
  automations: AutomationRecord[];
  onExecuteTaskCommand: (transcript: string, source: 'voice' | 'manual') => Promise<void>;
  onCreateQuickTask: (title: string, priority: TaskRecord['priority']) => Promise<void>;
  onRunWorkflow: (workflow: AutomationRecord) => Promise<void>;
  onQuickPrompt: (prompt: string) => Promise<void>;
}

export function GlobalVoiceCommandListener({
  automations,
  onExecuteTaskCommand,
  onCreateQuickTask,
  onRunWorkflow,
  onQuickPrompt,
}: GlobalVoiceCommandListenerProps) {
  const activeScreen = useJarvisStore((s) => s.activeScreen);
  const setActiveScreen = useJarvisStore((s) => s.setActiveScreen);
  const coreState = useJarvisStore((s) => s.coreState);
  const emergencyStop = useJarvisStore((s) => s.emergencyStop);
  const customWakePhrases = useJarvisStore((s) => s.customWakePhrases);
  const hudViewMode = useJarvisStore((s) => s.hudViewMode);
  const setHudViewMode = useJarvisStore((s) => s.setHudViewMode);
  const pushNotification = useJarvisStore((s) => s.pushNotification);
  const voiceCommandsEnabled = useJarvisStore((s) => s.voiceCommandsEnabled);
  const voiceCommandsBusy = useJarvisStore((s) => s.voiceCommandsBusy);
  const voiceCommandsInterim = useJarvisStore((s) => s.voiceCommandsInterim);
  const voiceCommandsLastResult = useJarvisStore((s) => s.voiceCommandsLastResult);
  const voiceCommandsError = useJarvisStore((s) => s.voiceCommandsError);
  const setVoiceCommandsEnabled = useJarvisStore((s) => s.setVoiceCommandsEnabled);
  const setVoiceCommandsState = useJarvisStore((s) => s.setVoiceCommandsState);

  const [resumeReady, setResumeReady] = useState(true);
  const [hudFlashVisible, setHudFlashVisible] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const processedIdxRef = useRef(0);
  const restartTimerRef = useRef<number | null>(null);
  const resumeTimerRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const armedAtRef = useRef(0);
  const lastTranscriptRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const unmountedRef = useRef(false);

  const propsRef = useRef({
    automations,
    activeScreen,
    customWakePhrases,
    hudViewMode,
    onExecuteTaskCommand,
    onCreateQuickTask,
    onRunWorkflow,
    onQuickPrompt,
    setActiveScreen,
    setHudViewMode,
    pushNotification,
    setVoiceCommandsState,
  });

  useEffect(() => {
    propsRef.current = {
      automations,
      activeScreen,
      customWakePhrases,
      hudViewMode,
      onExecuteTaskCommand,
      onCreateQuickTask,
      onRunWorkflow,
      onQuickPrompt,
      setActiveScreen,
      setHudViewMode,
      pushNotification,
      setVoiceCommandsState,
    };
  });

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      if (restartTimerRef.current !== null) window.clearTimeout(restartTimerRef.current);
      if (resumeTimerRef.current !== null) window.clearTimeout(resumeTimerRef.current);
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    };
  }, []);

  // Track when voiceCommandsEnabled turns on for wake-echo suppression
  useEffect(() => {
    if (voiceCommandsEnabled) {
      armedAtRef.current = Date.now();
    }
  }, [voiceCommandsEnabled]);

  // Brief cooldown after JARVIS finishes speaking so it doesn't transcribe its own echo
  useEffect(() => {
    if (coreState === 'speaking') {
      setResumeReady(false);
      if (resumeTimerRef.current !== null) {
        window.clearTimeout(resumeTimerRef.current);
        resumeTimerRef.current = null;
      }
      return;
    }
    if (!resumeReady) {
      resumeTimerRef.current = window.setTimeout(() => {
        resumeTimerRef.current = null;
        setResumeReady(true);
      }, 450);
    }
  }, [coreState, resumeReady]);

  // Briefly surface floating feedback pill on non-Tasks screens after a spoken command executes
  useEffect(() => {
    if (!voiceCommandsLastResult && !voiceCommandsError) return;
    setHudFlashVisible(true);
    if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => {
      flashTimerRef.current = null;
      setHudFlashVisible(false);
    }, 4500);
  }, [voiceCommandsLastResult, voiceCommandsError]);

  const pausedReason: '' | 'speaking' | 'voice_studio' | 'halted' = emergencyStop
    ? 'halted'
    : coreState === 'speaking' || !resumeReady
      ? 'speaking'
      : activeScreen === 'voice'
        ? 'voice_studio'
        : '';

  useEffect(() => {
    if (!voiceCommandsEnabled) {
      setVoiceCommandsState({ voiceCommandsPausedReason: '' });
      return;
    }
    setVoiceCommandsState({ voiceCommandsPausedReason: pausedReason });
  }, [voiceCommandsEnabled, pausedReason, setVoiceCommandsState]);

  const dispatchTranscript = async (raw: string) => {
    const clean = raw.trim();
    if (clean.length < 2) return;

    const now = Date.now();
    const {
      activeScreen: screen,
      customWakePhrases: phrases,
      automations: wfList,
      hudViewMode: hudMode,
      onExecuteTaskCommand: execTask,
      onCreateQuickTask: createTask,
      onRunWorkflow: runWf,
      onQuickPrompt: quickPrompt,
      setActiveScreen: goScreen,
      setHudViewMode: setHudMode,
      pushNotification: notify,
      setVoiceCommandsState: setState,
    } = propsRef.current;

    // Ignore residual wake phrase echo right after booting into the OS
    if (now - armedAtRef.current < 4500 && matchesWakePhrase(clean, phrases)) {
      return;
    }

    // Deduplicate identical rapid final transcripts
    if (
      lastTranscriptRef.current.text.toLowerCase() === clean.toLowerCase() &&
      now - lastTranscriptRef.current.at < 1800
    ) {
      return;
    }
    lastTranscriptRef.current = { text: clean, at: now };

    if (useJarvisStore.getState().voiceCommandsBusy) {
      return;
    }

    if (shouldRouteToTaskVoiceCommand(clean, screen)) {
      await execTask(clean, 'voice');
      return;
    }

    setState({
      voiceCommandsBusy: true,
      voiceCommandsLastTranscript: clean,
      voiceCommandsError: '',
    });

    try {
      const result = await authedFetch<GlobalCommandResult>('/api/command/route', {
        method: 'POST',
        body: JSON.stringify({
          command: clean,
          workflows: wfList.map((w) => ({ id: w.id, name: w.name })),
        }),
      });

      switch (result.action) {
        case 'navigate': {
          if (result.screen) {
            playStarkCue('nav');
            goScreen(result.screen as NavScreen);
            setState({ voiceCommandsLastResult: result.summary || `Opened ${result.screen}.` });
          }
          break;
        }
        case 'create_task': {
          const title = result.taskTitle || clean;
          const priority = result.taskPriority || 'medium';
          await createTask(title, priority);
          playStarkCue('confirm');
          setState({ voiceCommandsLastResult: result.summary || `Created task "${title}".` });
          notify({
            title: 'Task created via voice',
            message: `${title} (${priority})`,
            level: 'success',
          });
          break;
        }
        case 'run_workflow': {
          const wf = wfList.find((w) => w.id === result.workflowId);
          if (wf) {
            playStarkCue('confirm');
            await runWf(wf);
            setState({ voiceCommandsLastResult: result.summary || `Running "${wf.name}".` });
          } else {
            await execTask(clean, 'voice');
          }
          break;
        }
        case 'toggle_theme': {
          const next = hudMode === 'holographic' ? 'wireframe' : 'holographic';
          playStarkCue('activate');
          setHudMode(next);
          setState({ voiceCommandsLastResult: `Switched HUD mode to ${next}.` });
          break;
        }
        case 'research': {
          playStarkCue('activate');
          goScreen('research');
          setState({ voiceCommandsLastResult: result.summary || 'Opening Research View.' });
          break;
        }
        case 'run_agent': {
          playStarkCue('activate');
          setState({ voiceCommandsLastResult: result.summary || 'Routing to agent...' });
          await quickPrompt(result.prompt || clean);
          break;
        }
        default: {
          // Unrecognized global phrase — attempt task voice command cleanly as fallback
          await execTask(clean, 'voice');
          break;
        }
      }
    } catch (err) {
      setState({
        voiceCommandsError:
          err instanceof Error ? err.message : 'Unable to route voice command.',
      });
    } finally {
      setState({ voiceCommandsBusy: false });
    }
  };

  useEffect(() => {
    const shouldListen = voiceCommandsEnabled && !pausedReason;

    if (!shouldListen) {
      if (restartTimerRef.current !== null) {
        window.clearTimeout(restartTimerRef.current);
        restartTimerRef.current = null;
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.onerror = null;
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
      setVoiceCommandsState({ voiceCommandsListening: false, voiceCommandsInterim: '' });
      return;
    }

    const SpeechCtor = getSpeechCtor();
    if (!SpeechCtor) {
      setVoiceCommandsState({
        voiceCommandsListening: false,
        voiceCommandsError:
          'Hands-free Web Speech is unavailable in this browser. Use the Tasks Voice Bar to record or type commands.',
      });
      setVoiceCommandsEnabled(false);
      return;
    }

    let cancelled = false;

    const startInstance = () => {
      if (cancelled || unmountedRef.current) return;
      try {
        const rec = new SpeechCtor();
        rec.lang = 'en-US';
        rec.continuous = true;
        rec.interimResults = true;
        processedIdxRef.current = 0;

        rec.onresult = (event) => {
          if (cancelled || unmountedRef.current) return;
          let interim = '';
          for (let i = processedIdxRef.current; i < event.results.length; i++) {
            const result = event.results[i];
            const text = result[0]?.transcript?.trim() || '';
            if (!text) continue;
            if (result.isFinal) {
              processedIdxRef.current = i + 1;
              setVoiceCommandsState({ voiceCommandsInterim: '' });
              void dispatchTranscript(text);
            } else {
              interim += `${interim ? ' ' : ''}${text}`;
            }
          }
          setVoiceCommandsState({ voiceCommandsInterim: interim });
        };

        rec.onerror = (evt) => {
          if (cancelled || unmountedRef.current) return;
          const code = evt?.error || '';
          if (code === 'not-allowed' || code === 'service-not-allowed') {
            setVoiceCommandsState({
              voiceCommandsListening: false,
              voiceCommandsInterim: '',
              voiceCommandsError:
                'Microphone blocked — click "Voice Cmd" in the top bar to enable hands-free task commands.',
            });
            setVoiceCommandsEnabled(false);
            return;
          }
          if (code === 'audio-capture') {
            setVoiceCommandsState({
              voiceCommandsListening: false,
              voiceCommandsInterim: '',
              voiceCommandsError: 'No microphone detected for voice commands.',
            });
            setVoiceCommandsEnabled(false);
            return;
          }
          if (code === 'no-speech' || code === 'aborted') {
            setVoiceCommandsState({ voiceCommandsInterim: '' });
          }
        };

        rec.onend = () => {
          if (cancelled || unmountedRef.current) return;
          const st = useJarvisStore.getState();
          if (!st.voiceCommandsEnabled || st.emergencyStop) {
            setVoiceCommandsState({ voiceCommandsListening: false, voiceCommandsInterim: '' });
            return;
          }
          restartTimerRef.current = window.setTimeout(() => {
            restartTimerRef.current = null;
            if (!cancelled && !unmountedRef.current) {
              startInstance();
            }
          }, 220);
        };

        recognitionRef.current = rec;
        rec.start();
        setVoiceCommandsState({
          voiceCommandsListening: true,
          voiceCommandsError: '',
        });
      } catch {
        setVoiceCommandsState({
          voiceCommandsListening: false,
          voiceCommandsError:
            'Click "Voice Cmd" in the top bar to activate hands-free task voice commands.',
        });
      }
    };

    startInstance();

    return () => {
      cancelled = true;
      if (restartTimerRef.current !== null) {
        window.clearTimeout(restartTimerRef.current);
        restartTimerRef.current = null;
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.onerror = null;
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
      setVoiceCommandsState({ voiceCommandsListening: false, voiceCommandsInterim: '' });
    };
  }, [voiceCommandsEnabled, pausedReason, setVoiceCommandsEnabled, setVoiceCommandsState]);

  // Subtle floating feedback chip only when NOT on TasksView (TasksView displays TaskVoiceBar inline)
  const showOverlayChip =
    activeScreen !== 'tasks' &&
    (Boolean(voiceCommandsInterim) ||
      voiceCommandsBusy ||
      (hudFlashVisible && (Boolean(voiceCommandsLastResult) || Boolean(voiceCommandsError))));

  if (!showOverlayChip) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 right-4 md:right-6 z-40 max-w-sm pointer-events-none"
    >
      <div
        className={`hud-panel rounded-lg px-3.5 py-2 flex items-center gap-2.5 text-xs shadow-2xl border ${
          voiceCommandsError
            ? 'border-red-400/50 bg-[#12060A]/92 text-red-200'
            : voiceCommandsBusy
              ? 'border-amber-400/50 bg-[#120D05]/92 text-amber-200'
              : 'border-cyan-400/50 bg-[#031020]/92 text-cyan-100'
        }`}
      >
        {voiceCommandsBusy ? (
          <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0 animate-pulse" />
        ) : (
          <Mic className="w-3.5 h-3.5 text-emerald-400 shrink-0 animate-pulse" />
        )}
        <span className="truncate font-mono">
          {voiceCommandsInterim
            ? `"${voiceCommandsInterim}"`
            : voiceCommandsBusy
              ? 'Executing voice command...'
              : voiceCommandsError || voiceCommandsLastResult}
        </span>
      </div>
    </div>
  );
}
