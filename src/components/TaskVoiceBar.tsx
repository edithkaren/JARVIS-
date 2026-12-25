import { useCallback, useEffect, useRef, useState } from 'react';
import {
  HelpCircle,
  Mic,
  MicOff,
  Radio,
  Send,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { authedFetch } from '../lib/apiClient';
import { playStarkCue } from '../lib/starkSound';
import { useJarvisStore } from '../store/useJarvisStore';

interface TaskVoiceBarProps {
  busy: boolean;
  emergencyStop: boolean;
  voiceFeedback: boolean;
  onToggleVoiceFeedback: () => void;
  lastTranscript: string;
  lastResultText: string;
  lastError: string;
  onCommandTranscript: (transcript: string) => Promise<void>;
}

const EXAMPLE_COMMANDS = [
  'Create task Launch Readiness high priority due tomorrow with subtasks Security Audit, DNS Setup',
  'Break down Launch Readiness into subtasks',
  'Add checklist item Verify TLS certs under Security Audit',
  'Check subtask DNS Setup done',
  'Show open tasks',
  'Read task queue summary',
];

function supportsWebSpeech(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(
    (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition,
  );
}

export function TaskVoiceBar({
  busy,
  emergencyStop,
  voiceFeedback,
  onToggleVoiceFeedback,
  lastTranscript,
  lastResultText,
  lastError,
  onCommandTranscript,
}: TaskVoiceBarProps) {
  const voiceCommandsEnabled = useJarvisStore((s) => s.voiceCommandsEnabled);
  const voiceCommandsListening = useJarvisStore((s) => s.voiceCommandsListening);
  const voiceCommandsPausedReason = useJarvisStore((s) => s.voiceCommandsPausedReason);
  const voiceCommandsInterim = useJarvisStore((s) => s.voiceCommandsInterim);
  const setVoiceCommandsEnabled = useJarvisStore((s) => s.setVoiceCommandsEnabled);

  const [recordingClip, setRecordingClip] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [typedCommand, setTypedCommand] = useState('');
  const [captureError, setCaptureError] = useState('');
  const [micLevel, setMicLevel] = useState(0);
  const [showGuide, setShowGuide] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const meterTimerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const onCommandRef = useRef(onCommandTranscript);

  useEffect(() => {
    onCommandRef.current = onCommandTranscript;
  }, [onCommandTranscript]);

  const stopMeter = useCallback(() => {
    if (meterTimerRef.current !== null) {
      window.clearInterval(meterTimerRef.current);
      meterTimerRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    setMicLevel(0);
  }, []);

  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      mediaRecorderRef.current = null;
      stopMeter();
    };
  }, [stopMeter]);

  const startRecorderFallback = useCallback(async () => {
    setCaptureError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      mediaStreamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        if (ctx.state === 'suspended') await ctx.resume();
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        audioCtxRef.current = ctx;

        const buf = new Uint8Array(analyser.frequencyBinCount);
        meterTimerRef.current = window.setInterval(() => {
          analyser.getByteFrequencyData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) sum += buf[i];
          setMicLevel(Math.min(1, sum / (buf.length * 140)));
        }, 60);
      }

      const recorder = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = async () => {
        stopMeter();
        setRecordingClip(false);
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 450) return;

        setTranscribing(true);
        try {
          const buffer = await blob.arrayBuffer();
          const bytes = new Uint8Array(buffer);
          let binary = '';
          for (let i = 0; i < bytes.byteLength; i++) {
            binary += String.fromCharCode(bytes[i]);
          }
          const res = await authedFetch<{ transcript: string }>('/api/voice/transcribe', {
            method: 'POST',
            body: JSON.stringify({
              audioBase64: btoa(binary),
              mimeType: recorder.mimeType || 'audio/webm',
            }),
          });
          const transcript = res.transcript.trim();
          if (transcript) {
            await onCommandRef.current(transcript);
          } else {
            setCaptureError('No speech detected in audio clip.');
          }
        } catch (err) {
          setCaptureError(
            err instanceof Error ? err.message : 'Unable to transcribe recorded voice command.',
          );
        } finally {
          setTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordingClip(true);
    } catch (err) {
      stopMeter();
      setCaptureError(
        err instanceof Error ? err.message : 'Microphone permission required for voice commands.',
      );
    }
  }, [stopMeter]);

  const hasWebSpeech = supportsWebSpeech();
  const isHandsFreeActive = hasWebSpeech && voiceCommandsEnabled;
  const isActivelyListening = (hasWebSpeech && voiceCommandsListening) || recordingClip;

  const handleToggleMic = () => {
    setCaptureError('');
    if (hasWebSpeech) {
      playStarkCue(voiceCommandsEnabled ? 'nav' : 'activate');
      setVoiceCommandsEnabled(!voiceCommandsEnabled);
      return;
    }

    if (recordingClip) {
      playStarkCue('nav');
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    } else {
      playStarkCue('activate');
      void startRecorderFallback();
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = typedCommand.trim();
    if (!clean || busy || emergencyStop) return;
    playStarkCue('activate');
    setTypedCommand('');
    await onCommandTranscript(clean);
  };

  const statusText = recordingClip
    ? 'Recording voice clip — tap Stop Voice when finished'
    : transcribing
      ? 'Transcribing speech...'
      : busy
        ? 'Executing task command...'
        : isHandsFreeActive
          ? voiceCommandsPausedReason === 'speaking'
            ? 'Paused briefly while JARVIS speaks reply...'
            : voiceCommandsListening
              ? 'Hands-free voice commands active — speak any task command'
              : 'Arming hands-free microphone...'
          : 'Speak or type commands for tasks, sub-tasks & nested checklists';

  return (
    <section
      aria-label="Task Voice Command Center"
      className={`hud-panel rounded-xl p-4 space-y-3 transition-colors ${
        isActivelyListening ? 'border-emerald-400/40' : ''
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-2">
            <Radio
              className={`w-4 h-4 shrink-0 ${
                isActivelyListening
                  ? 'text-emerald-400 animate-pulse'
                  : transcribing || busy || voiceCommandsPausedReason === 'speaking'
                    ? 'text-amber-300'
                    : 'text-cyan-400'
              }`}
            />
            <h2 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-200 whitespace-nowrap">
              Voice Command Control
            </h2>
          </div>
          <span className="text-[11px] font-mono text-slate-400 truncate">{statusText}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={emergencyStop || transcribing}
            onClick={handleToggleMic}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              isHandsFreeActive || recordingClip
                ? 'bg-emerald-500/20 border border-emerald-400/55 text-emerald-200 hover:bg-emerald-500/30'
                : 'bg-cyan-500 text-slate-950 hover:bg-cyan-400'
            } disabled:opacity-45`}
          >
            {isHandsFreeActive || recordingClip ? (
              <MicOff className="w-3.5 h-3.5" />
            ) : (
              <Mic className="w-3.5 h-3.5" />
            )}
            {recordingClip
              ? 'Stop Voice'
              : isHandsFreeActive
                ? 'Voice Active · Pause'
                : 'Enable Voice'}
          </button>

          {hasWebSpeech && (
            <span
              className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap shrink-0 ${
                isHandsFreeActive
                  ? 'border-emerald-400/45 bg-emerald-500/12 text-emerald-200'
                  : 'border-cyan-500/20 bg-[#02060D] text-slate-400'
              }`}
              title="Automatically enabled across all screens once JARVIS wakes up"
            >
              {isHandsFreeActive ? 'Hands-Free: Auto On' : 'Hands-Free: Paused'}
            </span>
          )}

          <button
            type="button"
            onClick={() => {
              playStarkCue('nav');
              onToggleVoiceFeedback();
            }}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              voiceFeedback
                ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200'
                : 'border-cyan-500/20 bg-[#02060D] text-slate-400 hover:text-slate-200'
            }`}
            title="Speak confirmation summaries aloud"
          >
            {voiceFeedback ? (
              <Volume2 className="w-3.5 h-3.5" />
            ) : (
              <VolumeX className="w-3.5 h-3.5" />
            )}
            Voice Reply
          </button>

          <button
            type="button"
            onClick={() => setShowGuide((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-cyan-500/20 bg-[#02060D] text-slate-300 hover:text-cyan-200 whitespace-nowrap shrink-0"
          >
            <HelpCircle className="w-3.5 h-3.5 text-cyan-400" />
            Commands
          </button>
        </div>
      </div>

      {/* Live level bar when recording fallback audio */}
      {recordingClip && (
        <div className="h-1.5 w-full rounded-full bg-[#02060D] border border-cyan-500/20 overflow-hidden">
          <div
            className="h-full bg-cyan-400 transition-[width] duration-75"
            style={{ width: `${Math.max(8, Math.round(micLevel * 100))}%` }}
          />
        </div>
      )}

      {/* Command input / live interim dictation preview */}
      <form onSubmit={handleManualSubmit} className="flex flex-col sm:flex-row gap-2">
        <input
          type="text"
          value={voiceCommandsInterim || typedCommand}
          readOnly={Boolean(voiceCommandsInterim)}
          disabled={emergencyStop || busy || transcribing}
          onChange={(e) => setTypedCommand(e.target.value)}
          placeholder='Try: "Create task Q4 Audit high priority with subtasks Scope, Security" or "Check subtask DNS done"'
          className="flex-1 min-w-0 bg-[#02060D] border border-cyan-500/25 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
        />
        <button
          type="submit"
          disabled={emergencyStop || busy || transcribing || !typedCommand.trim()}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-cyan-500/35 bg-[#020813] text-cyan-200 hover:bg-cyan-500/15 disabled:opacity-45 whitespace-nowrap shrink-0"
        >
          <Send className="w-3.5 h-3.5" />
          Run Command
        </button>
      </form>

      {(lastTranscript || lastResultText || lastError || captureError) && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono border-t border-cyan-500/15 pt-2">
          <div className="min-w-0 space-y-0.5">
            {lastTranscript && (
              <div className="text-slate-400 truncate">
                Heard: <span className="text-slate-200">"{lastTranscript}"</span>
              </div>
            )}
            {lastResultText && !captureError && !lastError && (
              <div className="text-emerald-300">{lastResultText}</div>
            )}
            {(captureError || lastError) && (
              <div className="text-red-300">{captureError || lastError}</div>
            )}
          </div>
        </div>
      )}

      {showGuide && (
        <div className="border-t border-cyan-500/15 pt-2.5 grid grid-cols-1 md:grid-cols-2 gap-1.5">
          {EXAMPLE_COMMANDS.map((cmd) => (
            <button
              key={cmd}
              type="button"
              disabled={busy || emergencyStop}
              onClick={() => void onCommandTranscript(cmd)}
              className="text-left px-2.5 py-1.5 rounded-md border border-cyan-500/15 bg-[#02060D]/80 text-[11px] text-slate-300 hover:border-cyan-400/40 hover:text-cyan-200 transition-colors truncate"
              title={`Run: ${cmd}`}
            >
              "{cmd}"
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
