import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Command,
  Globe,
  Mic,
  MicOff,
  Play,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { authedFetch } from '../lib/apiClient';
import { playStarkCue } from '../lib/starkSound';
import { useJarvisStore } from '../store/useJarvisStore';
import type {
  AutomationRecord,
  GlobalCommandResult,
  NavScreen,
  TaskRecord,
} from '../types/jarvis';

interface SpeechRecognitionInstanceLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { results: { length: number; [i: number]: { isFinal: boolean; [j: number]: { transcript: string } } } }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstanceLike;

interface GlobalCommandPaletteProps {
  open: boolean;
  onClose: () => void;
  automations: AutomationRecord[];
  onCreateTask: (title: string, priority: TaskRecord['priority']) => Promise<void>;
  onRunWorkflow: (wf: AutomationRecord) => Promise<void>;
  onQuickPrompt: (prompt: string) => Promise<void>;
  onOpenShortcuts: () => void;
}

const SCREEN_COMMANDS: Array<{ screen: NavScreen; label: string; hint: string }> = [
  { screen: 'dashboard', label: 'Command Center', hint: 'Alt+1' },
  { screen: 'world_monitor', label: 'World Monitor & Radar', hint: 'Alt+2' },
  { screen: 'voice', label: 'AI Voice Studio', hint: 'Alt+3' },
  { screen: 'tasks', label: 'Tasks & Kanban', hint: 'Alt+4' },
  { screen: 'agents', label: 'Agents Directory', hint: 'Alt+5' },
  { screen: 'automation', label: 'Workflows & Cron', hint: 'Alt+6' },
  { screen: 'research', label: 'Research Center', hint: 'Alt+7' },
  { screen: 'memory', label: 'Semantic Memory', hint: 'Alt+8' },
  { screen: 'chat', label: 'Conversations', hint: 'Alt+9' },
  { screen: 'live_feed', label: 'Live Feed & News', hint: 'Alt+0' },
  { screen: 'markets', label: 'Markets & Crypto Analysis', hint: 'Go' },
  { screen: 'suit_lab', label: 'Mark IV Suit Lab', hint: 'Go' },
  { screen: 'knowledge', label: 'Knowledge Base', hint: 'Go' },
  { screen: 'integrations', label: 'Tools & Workspace', hint: 'Go' },
  { screen: 'settings', label: 'Settings', hint: 'Go' },
];

export function GlobalCommandPalette({
  open,
  onClose,
  automations,
  onCreateTask,
  onRunWorkflow,
  onQuickPrompt,
  onOpenShortcuts,
}: GlobalCommandPaletteProps) {
  const emergencyStop = useJarvisStore((s) => s.emergencyStop);
  const hudViewMode = useJarvisStore((s) => s.hudViewMode);
  const setHudViewMode = useJarvisStore((s) => s.setHudViewMode);
  const wakeEnabled = useJarvisStore((s) => s.wakeEnabled);
  const setWakeEnabled = useJarvisStore((s) => s.setWakeEnabled);
  const setActiveScreen = useJarvisStore((s) => s.setActiveScreen);
  const setSelectedAgentId = useJarvisStore((s) => s.setSelectedAgentId);
  const pushNotification = useJarvisStore((s) => s.pushNotification);

  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

  const inputRef = useRef<HTMLInputElement | null>(null);
  const recRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopVoiceCapture = useCallback(() => {
    setListening(false);
    if (recRef.current) {
      try {
        recRef.current.onend = null;
        recRef.current.stop();
      } catch {
        // ignore
      }
      recRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    recorderRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIdx(0);
      setStatusMessage('');
      window.setTimeout(() => inputRef.current?.focus(), 30);
    } else {
      stopVoiceCapture();
    }
  }, [open, stopVoiceCapture]);

  useEffect(() => () => stopVoiceCapture(), [stopVoiceCapture]);

  const executeGlobalCommandText = useCallback(
    async (rawText: string) => {
      const clean = rawText.trim();
      if (!clean || busy) return;
      setBusy(true);
      setStatusMessage('Routing command...');
      try {
        const res = await authedFetch<GlobalCommandResult>('/api/command/route', {
          method: 'POST',
          body: JSON.stringify({
            command: clean,
            workflows: automations.map((a) => ({ id: a.id, name: a.name })),
          }),
        });

        playStarkCue('confirm');
        switch (res.action) {
          case 'navigate':
            if (res.screen) setActiveScreen(res.screen);
            onClose();
            break;
          case 'toggle_theme': {
            const next = hudViewMode === 'wireframe' ? 'holographic' : 'wireframe';
            setHudViewMode(next);
            onClose();
            break;
          }
          case 'toggle_wake':
            setWakeEnabled(!wakeEnabled);
            onClose();
            break;
          case 'create_task':
            await onCreateTask(res.taskTitle || clean, res.taskPriority || 'medium');
            setActiveScreen('tasks');
            pushNotification({
              title: 'Task created via Command Bar',
              message: res.taskTitle || clean,
              level: 'success',
            });
            onClose();
            break;
          case 'run_workflow': {
            const wf = automations.find((a) => a.id === res.workflowId);
            if (wf) {
              onClose();
              await onRunWorkflow(wf);
            } else {
              setStatusMessage('Workflow not found.');
            }
            break;
          }
          case 'research':
          case 'run_agent':
          default:
            if (emergencyStop) {
              setStatusMessage('Emergency stop is active. Resume system operations first.');
              return;
            }
            if (res.agentId) setSelectedAgentId(res.agentId);
            onClose();
            await onQuickPrompt(res.prompt || clean);
            break;
        }
      } catch (err) {
        setStatusMessage(
          err instanceof Error ? err.message : 'Unable to process global command.',
        );
      } finally {
        setBusy(false);
      }
    },
    [
      automations,
      busy,
      emergencyStop,
      hudViewMode,
      onClose,
      onCreateTask,
      onQuickPrompt,
      onRunWorkflow,
      pushNotification,
      setActiveScreen,
      setHudViewMode,
      setSelectedAgentId,
      setWakeEnabled,
      wakeEnabled,
    ],
  );

  const startVoiceInPalette = useCallback(async () => {
    if (listening || busy) return;
    playStarkCue('activate');
    setStatusMessage('');

    const SpeechCtor =
      (window as unknown as { SpeechRecognition?: SpeechRecognitionCtor }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: SpeechRecognitionCtor })
        .webkitSpeechRecognition;

    if (SpeechCtor) {
      try {
        const rec = new SpeechCtor();
        rec.lang = 'en-US';
        rec.continuous = false;
        rec.interimResults = true;
        rec.onresult = (event) => {
          let text = '';
          let isFinal = false;
          for (let i = 0; i < event.results.length; i++) {
            text += `${text ? ' ' : ''}${event.results[i][0]?.transcript || ''}`;
            if (event.results[i].isFinal) isFinal = true;
          }
          setQuery(text.trim());
          if (isFinal && text.trim()) {
            stopVoiceCapture();
            void executeGlobalCommandText(text.trim());
          }
        };
        rec.onerror = () => {
          stopVoiceCapture();
          setStatusMessage('Speech recognition failed or blocked. Try typing instead.');
        };
        rec.onend = () => {
          setListening(false);
        };
        recRef.current = rec;
        rec.start();
        setListening(true);
        return;
      } catch {
        // Fallback to MediaRecorder
      }
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = async () => {
        setListening(false);
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 450) return;
        setBusy(true);
        setStatusMessage('Transcribing voice command...');
        try {
          const buf = await blob.arrayBuffer();
          const bytes = new Uint8Array(buf);
          let binary = '';
          for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
          const res = await authedFetch<{ transcript: string }>('/api/voice/transcribe', {
            method: 'POST',
            body: JSON.stringify({
              audioBase64: btoa(binary),
              mimeType: recorder.mimeType || 'audio/webm',
            }),
          });
          if (res.transcript.trim()) {
            setQuery(res.transcript.trim());
            await executeGlobalCommandText(res.transcript.trim());
          }
        } catch (err) {
          setStatusMessage(
            err instanceof Error ? err.message : 'Unable to transcribe audio.',
          );
        } finally {
          setBusy(false);
        }
      };
      recorderRef.current = recorder;
      recorder.start();
      setListening(true);
    } catch {
      setStatusMessage('Microphone access denied.');
    }
  }, [busy, executeGlobalCommandText, listening, stopVoiceCapture]);

  type PaletteItem = {
    id: string;
    label: string;
    category: string;
    hint: string;
    icon: typeof ArrowRight;
    run: () => Promise<void> | void;
  };

  const quickItems = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    const list: PaletteItem[] = [];

    if (query.trim()) {
      list.push({
        id: 'ai-route',
        label: `Execute "${query.trim()}" with JARVIS Router`,
        category: 'Voice / AI Router',
        hint: 'Enter',
        icon: Sparkles,
        run: () => executeGlobalCommandText(query.trim()),
      });
    }

    for (const s of SCREEN_COMMANDS) {
      if (!q || s.label.toLowerCase().includes(q) || s.screen.includes(q)) {
        list.push({
          id: `nav-${s.screen}`,
          label: `Open ${s.label}`,
          category: 'Navigation',
          hint: s.hint,
          icon: ArrowRight,
          run: () => {
            playStarkCue('nav');
            setActiveScreen(s.screen);
            onClose();
          },
        });
      }
    }

    for (const wf of automations.slice(0, 6)) {
      if (!q || wf.name.toLowerCase().includes(q)) {
        list.push({
          id: `wf-${wf.id}`,
          label: `Run Workflow: ${wf.name}`,
          category: 'Automation',
          hint: wf.triggerType,
          icon: Play,
          run: async () => {
            onClose();
            await onRunWorkflow(wf);
          },
        });
      }
    }

    if (!q || 'wireframe holographic hud mode'.includes(q)) {
      list.push({
        id: 'toggle-hud',
        label: `Switch HUD to ${hudViewMode === 'wireframe' ? 'Holographic' : 'Wireframe'}`,
        category: 'System',
        hint: 'HUD',
        icon: Globe,
        run: () => {
          const next = hudViewMode === 'wireframe' ? 'holographic' : 'wireframe';
          setHudViewMode(next);
          playStarkCue(next === 'wireframe' ? 'mode_wireframe' : 'mode_holographic');
          onClose();
        },
      });
    }

    if (!q || 'shortcuts keyboard help'.includes(q)) {
      list.push({
        id: 'open-shortcuts',
        label: 'View Keyboard Shortcuts Reference',
        category: 'Help',
        hint: '?',
        icon: Command,
        run: () => {
          onClose();
          onOpenShortcuts();
        },
      });
    }

    return list.slice(0, 10);
  }, [
    automations,
    executeGlobalCommandText,
    hudViewMode,
    onClose,
    onOpenShortcuts,
    onRunWorkflow,
    query,
    setActiveScreen,
    setHudViewMode,
  ]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIdx((i) => (quickItems.length ? (i + 1) % quickItems.length : 0));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIdx((i) =>
        quickItems.length ? (i - 1 + quickItems.length) % quickItems.length : 0,
      );
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const active = quickItems[selectedIdx];
      if (active) {
        void active.run();
      } else if (query.trim()) {
        void executeGlobalCommandText(query.trim());
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-start justify-center pt-[12vh] px-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Global Command and Voice Palette"
    >
      <div
        className="w-full max-w-xl hud-panel rounded-2xl overflow-hidden shadow-2xl border border-cyan-400/40"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Command Input */}
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-cyan-500/20 bg-[#020813]">
          <Search className="w-4 h-4 text-cyan-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIdx(0);
            }}
            onKeyDown={handleKeyDown}
            disabled={busy}
            placeholder={
              listening
                ? 'Listening... speak any navigation, task, or workflow command'
                : 'Type or speak a command across all screens (e.g. "Open Tasks", "Run workflow...")'
            }
            className="flex-1 min-w-0 bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />

          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (listening) {
                if (recorderRef.current && recorderRef.current.state !== 'inactive') {
                  recorderRef.current.stop();
                } else {
                  stopVoiceCapture();
                }
              } else {
                void startVoiceInPalette();
              }
            }}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors shrink-0 ${
              listening
                ? 'bg-red-500/25 border border-red-400/60 text-red-200'
                : 'bg-cyan-500/15 border border-cyan-400/40 text-cyan-200 hover:bg-cyan-500/25'
            }`}
            aria-label={listening ? 'Stop voice capture' : 'Speak global command'}
          >
            {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
            {listening ? 'Stop' : 'Voice'}
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Command Palette"
            className="p-1 text-slate-400 hover:text-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {statusMessage && (
          <div className="px-4 py-2 text-xs font-mono text-cyan-300 bg-cyan-500/10 border-b border-cyan-500/15">
            {statusMessage}
          </div>
        )}

        {/* Quick Actions List */}
        <div className="max-h-80 overflow-y-auto divide-y divide-cyan-500/10 p-1.5">
          {quickItems.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-400">
              Press Enter to send this directive to JARVIS.
            </div>
          ) : (
            quickItems.map((item, idx) => {
              const Icon = item.icon;
              const selected = idx === selectedIdx;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={() => void item.run()}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-left transition-colors ${
                    selected ? 'bg-cyan-500/20 text-cyan-100' : 'text-slate-300 hover:bg-cyan-500/10'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    <span className="text-xs font-medium truncate">{item.label}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-[11px] font-mono text-slate-400">
                    <span>{item.category}</span>
                    <span className="px-1.5 py-0.5 rounded border border-cyan-500/20 bg-[#02060D] text-cyan-300">
                      {item.hint}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer Hints */}
        <div className="px-4 py-2 border-t border-cyan-500/15 bg-[#02060D] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
          <span>
            Try: "Open Tasks", "Create task Q4 Audit", "Run workflow ...", or speak freely
          </span>
          <span className="inline-flex items-center gap-2">
            <Plus className="w-3 h-3 text-cyan-400 hidden" />
            <span>↑↓ Navigate · Enter Execute · Esc Close</span>
          </span>
        </div>
      </div>
    </div>
  );
}
