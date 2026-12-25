import { useCallback, useEffect, useRef, useState } from 'react';
import { Compass, Mic, MicOff, Radar, Radio, ShieldAlert, Square, Volume2, VolumeX } from 'lucide-react';
import { authedFetch } from '../../lib/apiClient';
import { playStarkCue } from '../../lib/starkSound';
import {
  createTtsPlaybackController,
  formatPitchLabel,
  formatSpeedLabel,
  type TtsApiResponse,
  type VoiceAudioController,
} from '../../lib/voiceAudio';
import { useJarvisStore } from '../../store/useJarvisStore';
import { VoiceSpectrum3D } from '../VoiceSpectrum3D';
import { VoiceVisualizerCanvas, type VisualizerMode } from '../VoiceVisualizerCanvas';
import { WakeCalibrationSliders } from '../WakeCalibrationSliders';

interface VoiceTurn {
  id: string;
  speaker: 'You' | 'JARVIS';
  text: string;
  agent?: string;
}

interface VoiceViewProps {
  preferredVoice: string;
  voicePitch: number;
  voiceSpeed: number;
  onQuickVoiceTurn: (transcript: string) => Promise<{ reply: string; agentName: string }>;
}

const SAMPLE_VOICE_COMMANDS = [
  'Hey JARVIS, good morning.',
  'Summarize my important emails.',
  "What's on my calendar today?",
  'Research the latest AI developments.',
  'Create a project plan.',
];

export function VoiceView({
  preferredVoice,
  voicePitch,
  voiceSpeed,
  onQuickVoiceTurn,
}: VoiceViewProps) {
  const coreState = useJarvisStore((s) => s.coreState);
  const setCoreState = useJarvisStore((s) => s.setCoreState);
  const setActiveScreen = useJarvisStore((s) => s.setActiveScreen);
  const emergencyStop = useJarvisStore((s) => s.emergencyStop);
  const pushNotification = useJarvisStore((s) => s.pushNotification);
  const wakeEnabled = useJarvisStore((s) => s.wakeEnabled);
  const wakeStage = useJarvisStore((s) => s.wakeStage);
  const wakeClapCount = useJarvisStore((s) => s.wakeClapCount);
  const wakeTranscript = useJarvisStore((s) => s.wakeTranscript);
  const wakeStatusText = useJarvisStore((s) => s.wakeStatusText);
  const customWakePhrases = useJarvisStore((s) => s.customWakePhrases);
  const setWakeEnabled = useJarvisStore((s) => s.setWakeEnabled);
  const latestRadarSnapshot = useJarvisStore((s) => s.latestRadarSnapshot);
  const radarRules = useJarvisStore((s) => s.radarRules);
  const radarAlertHistory = useJarvisStore((s) => s.radarAlertHistory);
  const unreadRadarAlerts = radarAlertHistory.filter((h) => !h.acknowledged).length;

  const [micPermissionState, setMicPermissionState] = useState<'idle' | 'granted' | 'denied'>('idle');
  const [isRecording, setIsRecording] = useState(false);
  const [continuousMode, setContinuousMode] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [visualizerKind, setVisualizerKind] = useState<'2d' | '3d' | 'dual'>('2d');
  const [audioLevel, setAudioLevel] = useState(0);
  const [activeAnalyser, setActiveAnalyser] = useState<AnalyserNode | null>(null);
  const [lastSpokenText, setLastSpokenText] = useState('');
  const [turns, setTurns] = useState<VoiceTurn[]>([]);
  const [processing, setProcessing] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const micAudioCtxRef = useRef<AudioContext | null>(null);
  const playbackAudioCtxRef = useRef<AudioContext | null>(null);
  const activeAudioRef = useRef<VoiceAudioController | null>(null);
  const continuousRef = useRef<boolean>(false);
  const lastWakeLoggedRef = useRef<boolean>(false);

  useEffect(() => {
    continuousRef.current = continuousMode;
  }, [continuousMode]);

  useEffect(() => {
    if (wakeStage === 'woken' && !lastWakeLoggedRef.current) {
      lastWakeLoggedRef.current = true;
      const matchedPhrase = wakeTranscript || customWakePhrases[0] || 'Wake up JARVIS';
      setTurns((prev) => [
        ...prev,
        {
          id: `wake_${Date.now()}`,
          speaker: 'JARVIS',
          text: `JARVIS online and at your service. Double-clap + "${matchedPhrase}" verified.`,
          agent: 'Voice Wake Protocol',
        },
      ]);
    } else if (wakeStage !== 'woken') {
      lastWakeLoggedRef.current = false;
    }
  }, [wakeStage, wakeTranscript, customWakePhrases]);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      micAudioCtxRef.current?.close().catch(() => undefined);
      playbackAudioCtxRef.current?.close().catch(() => undefined);
      activeAudioRef.current?.stop();
    };
  }, []);

  const ensurePlaybackAudioContext = useCallback((): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    if (!playbackAudioCtxRef.current || playbackAudioCtxRef.current.state === 'closed') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      playbackAudioCtxRef.current = new AudioCtx();
    }
    if (playbackAudioCtxRef.current.state === 'suspended') {
      void playbackAudioCtxRef.current.resume().catch(() => undefined);
    }
    return playbackAudioCtxRef.current;
  }, []);

  const interruptSpeech = () => {
    if (activeAudioRef.current) {
      activeAudioRef.current.stop();
      activeAudioRef.current = null;
    }
    setActiveAnalyser(null);
    setAudioLevel(0);
    if (!isRecording && !processing) {
      setCoreState(emergencyStop ? 'halted' : 'idle');
    }
  };

  const playTts = async (text: string, forceSpeak = false): Promise<void> => {
    if (!autoSpeak && !forceSpeak) return;
    interruptSpeech();
    setLastSpokenText(text);
    setCoreState('speaking');
    const audioContext = ensurePlaybackAudioContext();
    try {
      const speakText = text.slice(0, 1600);
      const ttsRes = await authedFetch<TtsApiResponse>('/api/voice/tts', {
        method: 'POST',
        body: JSON.stringify({
          text: speakText,
          voiceName: preferredVoice,
          voicePitch,
          voiceSpeed,
        }),
      });
      await new Promise<void>((resolve) => {
        const controller = createTtsPlaybackController(
          ttsRes,
          speakText,
          voiceSpeed,
          voicePitch,
          {
            audioContext,
            onAnalyserReady: (analyser) => {
              setActiveAnalyser(analyser);
            },
            onProgress: (snap) => {
              if (snap.active) {
                setCoreState(snap.isPlaying ? 'speaking' : emergencyStop ? 'halted' : 'idle');
              }
            },
            onEnded: () => {
              activeAudioRef.current = null;
              setActiveAnalyser(null);
              setAudioLevel(0);
              setCoreState(emergencyStop ? 'halted' : 'idle');
              resolve();
            },
            onError: () => {
              activeAudioRef.current = null;
              setActiveAnalyser(null);
              setAudioLevel(0);
              setCoreState(emergencyStop ? 'halted' : 'idle');
              resolve();
            },
          },
        );
        activeAudioRef.current = controller;
        controller.play().catch(() => {
          activeAudioRef.current = null;
          setActiveAnalyser(null);
          setAudioLevel(0);
          setCoreState(emergencyStop ? 'halted' : 'idle');
          resolve();
        });
      });
    } catch (err) {
      setCoreState(emergencyStop ? 'halted' : 'idle');
      pushNotification({
        title: 'Speech synthesis failed',
        message: err instanceof Error ? err.message : 'Unable to synthesize speech',
        level: 'error',
      });
    }
  };

  const processTranscript = async (transcript: string) => {
    if (!transcript.trim()) return;
    ensurePlaybackAudioContext();
    setTurns((prev) => [
      ...prev,
      { id: `u_${Date.now()}`, speaker: 'You', text: transcript },
    ]);
    setProcessing(true);
    setCoreState('thinking');
    try {
      const result = await onQuickVoiceTurn(transcript);
      setTurns((prev) => [
        ...prev,
        {
          id: `j_${Date.now()}`,
          speaker: 'JARVIS',
          text: result.reply,
          agent: result.agentName,
        },
      ]);
      await playTts(result.reply);
    } catch (err) {
      setCoreState(emergencyStop ? 'halted' : 'idle');
      pushNotification({
        title: 'Voice turn failed',
        message: err instanceof Error ? err.message : 'Unable to process voice turn',
        level: 'error',
      });
    } finally {
      setProcessing(false);
    }
  };

  const startCapture = async () => {
    if (emergencyStop || isRecording || processing) return;
    playStarkCue('activate');
    if (wakeEnabled) {
      setWakeEnabled(false);
    }
    interruptSpeech();
    ensurePlaybackAudioContext();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      setMicPermissionState('granted');

      const audioCtx = new AudioContext();
      micAudioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.78;
      source.connect(analyser);
      setActiveAnalyser(analyser);

      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        setActiveAnalyser(null);
        setAudioLevel(0);
        stream.getTracks().forEach((t) => t.stop());
        audioCtx.close().catch(() => undefined);

        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 400) return;

        const buf = await blob.arrayBuffer();
        let binary = '';
        const bytes = new Uint8Array(buf);
        for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
        const base64Audio = btoa(binary);

        setProcessing(true);
        setCoreState('thinking');
        try {
          const stt = await authedFetch<{ transcript: string }>('/api/voice/transcribe', {
            method: 'POST',
            body: JSON.stringify({
              audioBase64: base64Audio,
              mimeType: recorder.mimeType || 'audio/webm',
            }),
          });
          if (stt.transcript) {
            await processTranscript(stt.transcript);
          } else {
            setCoreState('idle');
          }
        } catch (err) {
          setCoreState('idle');
          pushNotification({
            title: 'Speech transcription error',
            message: err instanceof Error ? err.message : 'Unable to transcribe audio',
            level: 'error',
          });
        } finally {
          setProcessing(false);
          if (continuousRef.current && !emergencyStop) {
            void startCapture();
          }
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setCoreState('listening');
    } catch {
      setMicPermissionState('denied');
      pushNotification({
        title: 'Microphone access required',
        message: 'Grant browser microphone permission to use push-to-talk voice capture.',
        level: 'warning',
      });
    }
  };

  const stopCapture = () => {
    setContinuousMode(false);
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const visualizerMode: VisualizerMode = coreState === 'alert' ? 'idle' : coreState;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div className="lg:col-span-5 space-y-5">
        <div className="hud-panel rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Acoustic Channel Matrix</h2>
              <p className="text-[11px] text-slate-400">
                Voice synthesis &amp; microphone spectrum telemetry
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                playStarkCue('nav');
                setActiveScreen('dashboard');
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-md border border-cyan-500/25 bg-[#02060D] text-cyan-300 hover:border-cyan-400/60 hover:bg-cyan-500/10 transition-colors whitespace-nowrap shrink-0"
            >
              <Compass className="w-3.5 h-3.5" />
              Open Center Core
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="hud-tile rounded-lg p-2.5">
              <div className="text-[10px] text-slate-500">Persona</div>
              <div className="font-mono font-semibold text-cyan-200 truncate">{preferredVoice}</div>
            </div>
            <div className="hud-tile rounded-lg p-2.5">
              <div className="text-[10px] text-slate-500">Pitch / Speed</div>
              <div className="font-mono font-semibold text-slate-200 tabular-nums">
                {formatPitchLabel(voicePitch)} · {formatSpeedLabel(voiceSpeed)}
              </div>
            </div>
            <div className="hud-tile rounded-lg p-2.5">
              <div className="text-[10px] text-slate-500">Core State</div>
              <div className="font-mono font-semibold uppercase text-emerald-300">{coreState}</div>
            </div>
            <div className="hud-tile rounded-lg p-2.5">
              <div className="text-[10px] text-slate-500">Audio Peak</div>
              <div className="font-mono font-semibold text-amber-300 tabular-nums">
                {Math.round(audioLevel * 100)}%
              </div>
            </div>
          </div>
        </div>

        <div className="hud-panel rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-400">Microphone Status</span>
            <span className="font-mono text-slate-200">
              {isRecording
                ? 'Capturing Audio'
                : micPermissionState === 'denied'
                  ? 'Permission Denied'
                  : micPermissionState === 'granted'
                    ? 'Ready'
                    : 'Awaiting Click'}
            </span>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-slate-400">Frequency Visualizer</span>
              <div className="inline-flex items-center gap-0.5 rounded-md bg-[#02060D] p-0.5 border border-cyan-500/20">
                <button
                  type="button"
                  onClick={() => setVisualizerKind('2d')}
                  className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    visualizerKind === '2d'
                      ? 'bg-cyan-500/20 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Canvas Waveform
                </button>
                <button
                  type="button"
                  onClick={() => setVisualizerKind('3d')}
                  className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    visualizerKind === '3d'
                      ? 'bg-cyan-500/20 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  3D Spectrum
                </button>
                <button
                  type="button"
                  onClick={() => setVisualizerKind('dual')}
                  className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    visualizerKind === 'dual'
                      ? 'bg-cyan-500/20 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Dual
                </button>
              </div>
            </div>

            {(visualizerKind === '2d' || visualizerKind === 'dual') && (
              <VoiceVisualizerCanvas
                analyser={activeAnalyser}
                mode={visualizerMode}
                onAudioLevel={setAudioLevel}
                canReplay={Boolean(lastSpokenText)}
                onRequestReplay={() => {
                  if (lastSpokenText) {
                    void playTts(lastSpokenText, true);
                  }
                }}
              />
            )}

            {(visualizerKind === '3d' || visualizerKind === 'dual') && (
              <VoiceSpectrum3D
                analyser={activeAnalyser}
                mode={visualizerMode}
                onAudioLevel={setAudioLevel}
              />
            )}
          </div>

          <div className="flex flex-wrap gap-2.5">
            {!isRecording ? (
              <button
                type="button"
                disabled={emergencyStop || processing}
                onClick={startCapture}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold bg-cyan-500 text-slate-950 rounded-lg hover:bg-cyan-400 disabled:opacity-50 transition-colors"
              >
                <Mic className="w-4 h-4" />
                {processing ? 'Processing...' : 'Start Voice Capture'}
              </button>
            ) : (
              <button
                type="button"
                onClick={stopCapture}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold bg-red-500 text-white rounded-lg hover:bg-red-400 transition-colors"
              >
                <Square className="w-4 h-4" />
                Stop & Send
              </button>
            )}

            <button
              type="button"
              onClick={interruptSpeech}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium border border-slate-700 text-slate-200 rounded-lg hover:bg-slate-800 transition-colors"
            >
              <MicOff className="w-3.5 h-3.5" />
              Interrupt
            </button>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-800/80 text-xs">
            <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={continuousMode}
                onChange={(e) => setContinuousMode(e.target.checked)}
                className="accent-cyan-500"
              />
              <Radio className="w-3.5 h-3.5 text-cyan-400" />
              Continuous Conversation
            </label>
            <button
              type="button"
              onClick={() => setAutoSpeak((v) => !v)}
              className="inline-flex items-center gap-1.5 text-slate-300 hover:text-cyan-300"
            >
              {autoSpeak ? (
                <>
                  <Volume2 className="w-3.5 h-3.5 text-cyan-400" /> Voice Output On
                </>
              ) : (
                <>
                  <VolumeX className="w-3.5 h-3.5 text-slate-500" /> Voice Muted
                </>
              )}
            </button>
          </div>

          {/* Double-Clap + "Wake up JARVIS" Voice Protocol */}
          <div className="pt-3 border-t border-cyan-500/15 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-medium text-slate-200">
                Two-Clap + Voice Wake-Up
              </div>
              <button
                type="button"
                disabled={emergencyStop || isRecording}
                onClick={() => {
                  playStarkCue(wakeEnabled ? 'nav' : 'activate');
                  setWakeEnabled(!wakeEnabled);
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  wakeEnabled
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/50 hover:bg-cyan-500/30'
                    : 'border border-cyan-500/30 text-slate-300 hover:bg-cyan-500/10'
                } disabled:opacity-45`}
              >
                {wakeEnabled ? 'Disarm Wake Listener' : 'Arm 2-Clap Wake'}
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2 text-[11px] font-mono">
              <div
                className={`rounded-md border px-2.5 py-1.5 text-center transition-colors ${
                  wakeClapCount >= 1
                    ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-200'
                    : 'border-cyan-500/15 bg-[#02060D] text-slate-500'
                }`}
              >
                1. Clap 1
              </div>
              <div
                className={`rounded-md border px-2.5 py-1.5 text-center transition-colors ${
                  wakeClapCount >= 2
                    ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-200'
                    : 'border-cyan-500/15 bg-[#02060D] text-slate-500'
                }`}
              >
                2. Clap 2
              </div>
              <div
                className={`rounded-md border px-2.5 py-1.5 text-center truncate transition-colors ${
                  wakeStage === 'woken'
                    ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-200'
                    : wakeStage === 'awaiting_phrase' || wakeStage === 'verifying'
                      ? 'border-amber-400/60 bg-amber-500/15 text-amber-200'
                      : 'border-cyan-500/15 bg-[#02060D] text-slate-500'
                }`}
                title={customWakePhrases.join(', ')}
              >
                3. &ldquo;{customWakePhrases[0] || 'Wake up JARVIS'}&rdquo;
              </div>
            </div>

            <div className="text-[11px] font-mono text-slate-400">
              {wakeEnabled
                ? wakeStatusText
                : `Arm listener, clap twice cleanly, then say "${customWakePhrases[0] || 'Wake up JARVIS'}"${
                    customWakePhrases.length > 1
                      ? ` (+${customWakePhrases.length - 1} custom)`
                      : ''
                  }.`}
            </div>

            <WakeCalibrationSliders compact />
          </div>
        </div>
      </div>

      {/* Transcript & Quick Voice Triggers */}
      <div className="lg:col-span-7 hud-panel rounded-xl p-5 flex flex-col gap-4 min-h-[480px]">
        <div className="space-y-2 border-b border-slate-800/80 pb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-100">
              Voice Command Console
            </h2>
            <span className="text-xs font-mono tabular-nums text-slate-400">
              {preferredVoice} · {formatPitchLabel(voicePitch)} · {formatSpeedLabel(voiceSpeed)}
            </span>
          </div>
          <p className="text-xs text-slate-400">
            Microphone access is only requested when you press Start Voice Capture. You can also test
            voice commands directly below.
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              disabled={processing || emergencyStop}
              onClick={() => {
                playStarkCue('activate');
                void playTts(
                  'JARVIS speech synthesis controller online. Acoustic waveform and harmonic frequency channels calibrated.',
                  true,
                );
              }}
              className="text-xs px-3 py-1.5 rounded-md border border-cyan-400/40 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Volume2 className="w-3.5 h-3.5" />
              Test Speech Synth
            </button>
            {SAMPLE_VOICE_COMMANDS.map((cmd) => (
              <button
                key={cmd}
                type="button"
                disabled={processing || emergencyStop}
                onClick={() => {
                  playStarkCue('activate');
                  void processTranscript(cmd);
                }}
                className="text-xs px-3 py-1.5 rounded-md border border-cyan-500/20 bg-[#02060D] text-slate-300 hover:border-cyan-400/50 hover:text-cyan-300 transition-colors"
              >
                “{cmd}”
              </button>
            ))}
          </div>

          {/* Live Radar & Workspace Voice Briefing Mode */}
          <div className="rounded-lg border border-amber-400/25 bg-[#030A18] p-3 mt-2 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
              <span className="inline-flex items-center gap-1.5 text-amber-200 font-semibold uppercase tracking-wide">
                <Radar className="w-3.5 h-3.5" />
                Live Briefing Mode
              </span>
              <span className="text-slate-400">
                {radarRules.filter((r) => r.enabled).length} rules armed · {unreadRadarAlerts} new alerts
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={processing || emergencyStop}
                onClick={() => {
                  playStarkCue('pulse');
                  const snap = latestRadarSnapshot;
                  const summary = snap
                    ? `Live radar telemetry for ${snap.locationLabel}: ${snap.tempC ?? 'unknown'}°C, ${snap.condition ?? 'conditions active'}, wind ${snap.windKmh ?? 0} km/h, gusts ${snap.gustKmh ?? 0} km/h, AQI ${snap.usAqi ?? 'unavailable'}, ${snap.stormCount ?? 0} active severe storms globally, ${snap.lightningRatePerMin ?? 0} simulated lightning strikes per minute.`
                    : 'No live radar snapshot cached yet. Give a general preparedness checklist and advise opening World Radar to sync live telemetry.';
                  void processTranscript(
                    `Give me a crisp spoken Earth Radar & weather briefing based on this live snapshot: ${summary}`,
                  );
                }}
                className="text-xs px-3 py-1.5 rounded-md border border-cyan-400/40 bg-cyan-500/15 text-cyan-100 hover:bg-cyan-500/25 disabled:opacity-45 inline-flex items-center gap-1.5"
              >
                <Radar className="w-3.5 h-3.5" />
                Speak Live Radar Brief
              </button>
              <button
                type="button"
                disabled={processing || emergencyStop}
                onClick={() => {
                  playStarkCue('activate');
                  void processTranscript(
                    'Give me a concise morning Workspace briefing covering my open tasks, upcoming calendar events, and any urgent emails needing replies.',
                  );
                }}
                className="text-xs px-3 py-1.5 rounded-md border border-emerald-400/40 bg-emerald-500/15 text-emerald-100 hover:bg-emerald-500/25 disabled:opacity-45 inline-flex items-center gap-1.5"
              >
                <Volume2 className="w-3.5 h-3.5" />
                Speak Workspace Brief
              </button>
              {radarAlertHistory.length > 0 && (
                <button
                  type="button"
                  disabled={processing || emergencyStop}
                  onClick={() => {
                    playStarkCue('pulse');
                    const latest = radarAlertHistory
                      .slice(0, 3)
                      .map((a) => `${a.ruleName} (${a.severity}): ${a.summary}`)
                      .join(' | ');
                    void processTranscript(
                      `Read out and summarize these recent radar threshold alerts in 3 short spoken sentences: ${latest}`,
                    );
                  }}
                  className="text-xs px-3 py-1.5 rounded-md border border-amber-400/40 bg-amber-500/15 text-amber-100 hover:bg-amber-500/25 disabled:opacity-45 inline-flex items-center gap-1.5"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  Read Active Alerts ({radarAlertHistory.slice(0, 3).length})
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto space-y-4">
          {turns.length === 0 ? (
            <p className="text-sm text-slate-500 py-10 text-center">
              Voice transcript and spoken responses will appear here.
            </p>
          ) : (
            turns.map((t) => (
              <div
                key={t.id}
                className="rounded-lg border border-cyan-500/20 bg-[#02060D] p-3.5 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs text-slate-400">
                    {t.speaker}
                    {t.agent ? ` · ${t.agent}` : ''}
                  </div>
                  {t.speaker === 'JARVIS' && (
                    <button
                      type="button"
                      disabled={emergencyStop}
                      onClick={() => void playTts(t.text, true)}
                      className="inline-flex items-center gap-1 text-[11px] text-cyan-300 hover:text-cyan-200 transition-colors"
                    >
                      <Volume2 className="w-3 h-3" />
                      Speak
                    </button>
                  )}
                </div>
                <div className="text-sm text-slate-200 whitespace-pre-wrap">{t.text}</div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
