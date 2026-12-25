import { useEffect, useRef, useState } from 'react';
import {
  KeyRound,
  LogOut,
  Mic,
  Play,
  Plus,
  RotateCcw,
  Shield,
  Sliders,
  Square,
  Terminal,
  Trash2,
  Volume2,
} from 'lucide-react';
import { authedFetch } from '../../lib/apiClient';
import { fetchAuditLogs, updateUserPreferences } from '../../lib/firestoreService';
import { playStarkCue, type StarkCueType } from '../../lib/starkSound';
import {
  clampVoicePitch,
  clampVoiceSpeed,
  createTtsPlaybackController,
  DEFAULT_VOICE_PITCH,
  DEFAULT_VOICE_SPEED,
  formatPitchLabel,
  formatSpeedLabel,
  type TtsApiResponse,
  type VoiceAudioController,
} from '../../lib/voiceAudio';
import {
  DEFAULT_HUD_AUDIO_PROFILE,
  normalizeWakePhrases,
  useJarvisStore,
} from '../../store/useJarvisStore';
import type { AuditLogRecord, StarkAudioPreset, UserProfileRecord } from '../../types/jarvis';
import { WakeCalibrationSliders } from '../WakeCalibrationSliders';

interface SettingsViewProps {
  uid: string;
  userEmail: string;
  profile: UserProfileRecord | null;
  onProfileUpdated: (next: UserProfileRecord) => void;
  onResetGoogleSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

const VOICES = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'] as const;

const AUDIO_PRESETS: Array<{ id: StarkAudioPreset; label: string; detail: string }> = [
  { id: 'stark_harmonic', label: 'Stark Harmonic', detail: 'Balanced crystal & relay click' },
  { id: 'mechanical_tactile', label: 'Mechanical Tactile', detail: 'Crisp micro-switch & servo snap' },
  { id: 'quantum_chime', label: 'Quantum Chime', detail: 'High-clarity harmonic resonance' },
  { id: 'subdued_stealth', label: 'Subdued Stealth', detail: 'Low-profile muted telemetry' },
];

const AUDITION_CUES: Array<{ cue: StarkCueType; label: string }> = [
  { cue: 'click', label: 'Button Click' },
  { cue: 'nav', label: 'Navigation' },
  { cue: 'activate', label: 'Activation' },
  { cue: 'mode_wireframe', label: 'Wireframe Mode' },
  { cue: 'mode_holographic', label: 'Holographic Mode' },
  { cue: 'confirm', label: 'Confirm Lock' },
  { cue: 'alert', label: 'Alert Tone' },
];

export function SettingsView({
  uid,
  userEmail,
  profile,
  onProfileUpdated,
  onResetGoogleSignIn,
  onSignOut,
}: SettingsViewProps) {
  const pushNotification = useJarvisStore((s) => s.pushNotification);
  const setPendingAction = useJarvisStore((s) => s.setPendingAction);
  const setCoreState = useJarvisStore((s) => s.setCoreState);
  const emergencyStop = useJarvisStore((s) => s.emergencyStop);
  const audioCuesEnabled = useJarvisStore((s) => s.audioCuesEnabled);
  const setAudioCuesEnabled = useJarvisStore((s) => s.setAudioCuesEnabled);
  const hudAudioProfile = useJarvisStore((s) => s.hudAudioProfile);
  const setHudAudioProfile = useJarvisStore((s) => s.setHudAudioProfile);
  const resetHudAudioProfile = useJarvisStore((s) => s.resetHudAudioProfile);
  const hudNeonPulse = useJarvisStore((s) => s.hudNeonPulse);
  const setHudNeonPulse = useJarvisStore((s) => s.setHudNeonPulse);
  const customWakePhrases = useJarvisStore((s) => s.customWakePhrases);
  const setCustomWakePhrases = useJarvisStore((s) => s.setCustomWakePhrases);

  const [preferredVoice, setPreferredVoice] = useState<UserProfileRecord['preferredVoice']>(
    profile?.preferredVoice || 'Kore',
  );
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(profile?.voiceEnabled ?? true);
  const [voicePitch, setVoicePitch] = useState<number>(clampVoicePitch(profile?.voicePitch));
  const [voiceSpeed, setVoiceSpeed] = useState<number>(clampVoiceSpeed(profile?.voiceSpeed));
  const [saving, setSaving] = useState(false);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [sandboxCode, setSandboxCode] = useState(
    'const nums = [12, 18, 24, 31, 45];\nconst avg = nums.reduce((a, b) => a + b, 0) / nums.length;\nreturn { count: nums.length, average: avg };',
  );
  const [highRiskTerminal, setHighRiskTerminal] = useState(false);

  // Custom Wake Word Editor state
  const [wakePhrasesDraft, setWakePhrasesDraft] = useState<string[]>(() =>
    normalizeWakePhrases(profile?.wakePhrases ?? customWakePhrases),
  );
  const [newWakePhrase, setNewWakePhrase] = useState('');
  const [wakeSaving, setWakeSaving] = useState(false);
  const [wakeRecording, setWakeRecording] = useState(false);
  const [wakeTranscribing, setWakeTranscribing] = useState(false);

  const previewControllerRef = useRef<VoiceAudioController | null>(null);
  const wakeRecorderRef = useRef<MediaRecorder | null>(null);
  const wakeStreamRef = useRef<MediaStream | null>(null);
  const wakeChunksRef = useRef<BlobPart[]>([]);

  useEffect(() => {
    if (!profile) return;
    setPreferredVoice(profile.preferredVoice || 'Kore');
    setVoiceEnabled(profile.voiceEnabled ?? true);
    setVoicePitch(clampVoicePitch(profile.voicePitch));
    setVoiceSpeed(clampVoiceSpeed(profile.voiceSpeed));
    if (profile.wakePhrases && profile.wakePhrases.length > 0) {
      setWakePhrasesDraft(normalizeWakePhrases(profile.wakePhrases));
    }
  }, [profile]);

  useEffect(() => {
    void fetchAuditLogs(uid)
      .then(setAuditLogs)
      .catch(() => undefined);
  }, [uid]);

  useEffect(() => {
    return () => {
      previewControllerRef.current?.stop();
      previewControllerRef.current = null;
      if (wakeRecorderRef.current && wakeRecorderRef.current.state !== 'inactive') {
        try {
          wakeRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      wakeStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const stopPreview = () => {
    previewControllerRef.current?.stop();
    previewControllerRef.current = null;
    setIsPreviewPlaying(false);
    setCoreState(emergencyStop ? 'halted' : 'idle');
  };

  const handlePreviewVoice = async () => {
    if (isPreviewPlaying) {
      stopPreview();
      return;
    }
    if (previewBusy) return;

    setPreviewBusy(true);
    try {
      const sampleText = `JARVIS real-time voice synthesis online. ${preferredVoice} profile calibrated at ${voiceSpeed.toFixed(2)} speed.`;
      const data = await authedFetch<TtsApiResponse>('/api/voice/tts', {
        method: 'POST',
        body: JSON.stringify({
          text: sampleText,
          voiceName: preferredVoice,
          voicePitch,
          voiceSpeed,
        }),
      });

      previewControllerRef.current?.stop();
      setIsPreviewPlaying(true);
      setCoreState('speaking');

      const controller = createTtsPlaybackController(
        data,
        sampleText,
        voiceSpeed,
        voicePitch,
        {
          onEnded: () => {
            previewControllerRef.current = null;
            setIsPreviewPlaying(false);
            setCoreState(emergencyStop ? 'halted' : 'idle');
          },
          onError: () => {
            previewControllerRef.current = null;
            setIsPreviewPlaying(false);
            setCoreState(emergencyStop ? 'halted' : 'idle');
          },
        },
      );
      previewControllerRef.current = controller;
      await controller.play();
    } catch (err) {
      setIsPreviewPlaying(false);
      setCoreState(emergencyStop ? 'halted' : 'idle');
      pushNotification({
        title: 'Voice preview failed',
        message: err instanceof Error ? err.message : 'Unable to synthesize preview audio.',
        level: 'error',
      });
    } finally {
      setPreviewBusy(false);
    }
  };

  const handleResetVoiceProfile = () => {
    stopPreview();
    setVoicePitch(DEFAULT_VOICE_PITCH);
    setVoiceSpeed(DEFAULT_VOICE_SPEED);
  };

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const nextPitch = clampVoicePitch(voicePitch);
    const nextSpeed = clampVoiceSpeed(voiceSpeed);
    try {
      await updateUserPreferences(uid, {
        preferredVoice,
        voiceEnabled,
        voicePitch: nextPitch,
        voiceSpeed: nextSpeed,
      });
      if (profile) {
        onProfileUpdated({
          ...profile,
          preferredVoice,
          voiceEnabled,
          voicePitch: nextPitch,
          voiceSpeed: nextSpeed,
        });
      }
      playStarkCue('confirm');
      pushNotification({
        title: 'Preferences updated',
        message: `Voice profile saved (${preferredVoice} · ${formatPitchLabel(nextPitch)} · ${nextSpeed.toFixed(2)}x).`,
        level: 'success',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRunSandbox = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sandboxCode.trim()) return;
    setPendingAction({
      id: `sbx_${Date.now()}`,
      actionType: 'run_sandbox_script',
      title: highRiskTerminal
        ? 'Execute High-Risk Terminal Command'
        : 'Execute Restricted Sandbox Script',
      description: highRiskTerminal
        ? 'Executes an elevated system terminal script inside an isolated 1000ms VM after Stark Industries biometric retinal clearance.'
        : 'Runs your JavaScript expression in an isolated 1000ms VM with zero filesystem or network access.',
      riskLevel: highRiskTerminal ? 'high' : 'medium',
      payload: {
        mode: highRiskTerminal ? 'high_risk_terminal' : 'restricted_vm',
        code: sandboxCode,
      },
    });
  };

  const handleAddWakePhrase = () => {
    const clean = newWakePhrase.trim().replace(/\s+/g, ' ').slice(0, 64);
    if (clean.length < 2) return;
    if (wakePhrasesDraft.some((p) => p.toLowerCase() === clean.toLowerCase())) {
      setNewWakePhrase('');
      return;
    }
    if (wakePhrasesDraft.length >= 8) {
      pushNotification({
        title: 'Phrase limit reached',
        message: 'Up to 8 custom wake phrases can be active at once.',
        level: 'warning',
      });
      return;
    }
    playStarkCue('activate');
    setWakePhrasesDraft((prev) => [...prev, clean]);
    setNewWakePhrase('');
  };

  const handleRemoveWakePhrase = (phrase: string) => {
    if (wakePhrasesDraft.length <= 1) return;
    playStarkCue('nav');
    setWakePhrasesDraft((prev) => prev.filter((p) => p !== phrase));
  };

  const handleResetWakePhrases = () => {
    playStarkCue('nav');
    setWakePhrasesDraft(['Wake up JARVIS']);
    setNewWakePhrase('');
  };

  const handleRecordWakePhrase = async () => {
    if (wakeRecording) {
      if (wakeRecorderRef.current && wakeRecorderRef.current.state !== 'inactive') {
        wakeRecorderRef.current.stop();
      }
      setWakeRecording(false);
      return;
    }
    if (wakeTranscribing || emergencyStop) return;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      wakeStreamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      wakeChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) wakeChunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        wakeStreamRef.current = null;
        const blob = new Blob(wakeChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 400) return;

        setWakeTranscribing(true);
        try {
          const buf = await blob.arrayBuffer();
          let binary = '';
          const bytes = new Uint8Array(buf);
          for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
          const res = await authedFetch<{ transcript: string }>('/api/voice/transcribe', {
            method: 'POST',
            body: JSON.stringify({
              audioBase64: btoa(binary),
              mimeType: recorder.mimeType || 'audio/webm',
            }),
          });
          const cleaned = res.transcript
            .replace(/[.!?,;:]+$/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 64);
          if (cleaned.length >= 2) {
            setNewWakePhrase(cleaned);
            playStarkCue('confirm');
            pushNotification({
              title: 'Wake phrase captured',
              message: `Transcribed "${cleaned}" — click Add Phrase and Save.`,
              level: 'info',
            });
          } else {
            pushNotification({
              title: 'No wake phrase detected',
              message: 'Speak a clear 2–5 word phrase and try again.',
              level: 'warning',
            });
          }
        } catch (err) {
          pushNotification({
            title: 'Wake transcription failed',
            message: err instanceof Error ? err.message : 'Unable to transcribe phrase.',
            level: 'error',
          });
        } finally {
          setWakeTranscribing(false);
        }
      };
      wakeRecorderRef.current = recorder;
      playStarkCue('activate');
      recorder.start();
      setWakeRecording(true);
    } catch {
      pushNotification({
        title: 'Microphone permission needed',
        message: 'Allow microphone access to record a custom wake phrase.',
        level: 'warning',
      });
    }
  };

  const handleSaveWakePhrases = async () => {
    const normalized = normalizeWakePhrases(wakePhrasesDraft);
    setWakeSaving(true);
    try {
      await updateUserPreferences(uid, { wakePhrases: normalized });
      setCustomWakePhrases(normalized);
      if (profile) {
        onProfileUpdated({
          ...profile,
          wakePhrases: normalized,
        });
      }
      playStarkCue('confirm');
      pushNotification({
        title: 'Wake phrases saved',
        message: `${normalized.length} activation phrase${normalized.length > 1 ? 's' : ''} active after double-clap.`,
        level: 'success',
      });
    } catch (err) {
      pushNotification({
        title: 'Failed to save wake phrases',
        message: err instanceof Error ? err.message : 'Could not update wake phrases.',
        level: 'error',
      });
    } finally {
      setWakeSaving(false);
    }
  };

  const isDefaultProfile =
    voicePitch === DEFAULT_VOICE_PITCH && Math.abs(voiceSpeed - DEFAULT_VOICE_SPEED) < 0.001;

  const isDefaultHudAudio =
    hudAudioProfile.preset === DEFAULT_HUD_AUDIO_PROFILE.preset &&
    Math.abs(hudAudioProfile.volume - DEFAULT_HUD_AUDIO_PROFILE.volume) < 0.001 &&
    hudAudioProfile.pitchShift === DEFAULT_HUD_AUDIO_PROFILE.pitchShift &&
    hudAudioProfile.mechanicalLayer === DEFAULT_HUD_AUDIO_PROFILE.mechanicalLayer;

  const activePresetLabel =
    AUDIO_PRESETS.find((p) => p.id === hudAudioProfile.preset)?.label ?? 'Stark Harmonic';

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleSavePrefs}
          className="hud-panel rounded-xl p-5 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-cyan-400" />
              Voice & OS Preferences
            </h2>
            <span className="text-xs font-mono tabular-nums text-slate-400">
              {preferredVoice} · {voicePitch > 0 ? `+${voicePitch}` : voicePitch} st · {voiceSpeed.toFixed(2)}x
            </span>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="voice-persona-select" className="text-xs text-slate-400">
              Synthesizer Voice Persona
            </label>
            <select
              id="voice-persona-select"
              value={preferredVoice}
              onChange={(e) =>
                setPreferredVoice(e.target.value as UserProfileRecord['preferredVoice'])
              }
              className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-cyan-400"
            >
              {VOICES.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          {/* Interactive Pitch Slider */}
          <div className="rounded-lg border border-cyan-500/20 bg-[#02060D] p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="voice-pitch-slider" className="text-xs font-medium text-slate-300">
                Voice Pitch Register
              </label>
              <span className="text-xs font-mono tabular-nums text-cyan-300">
                {formatPitchLabel(voicePitch)}
              </span>
            </div>
            <input
              id="voice-pitch-slider"
              type="range"
              min={-6}
              max={6}
              step={1}
              value={voicePitch}
              onChange={(e) => setVoicePitch(clampVoicePitch(e.target.value))}
              className="w-full accent-cyan-400 cursor-pointer"
            />
            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500">
              <span>-6 st Deep</span>
              <span>0 st Neutral</span>
              <span>+6 st Bright</span>
            </div>
          </div>

          {/* Interactive Speed Slider */}
          <div className="rounded-lg border border-cyan-500/20 bg-[#02060D] p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="voice-speed-slider" className="text-xs font-medium text-slate-300">
                Speaking Speed
              </label>
              <span className="text-xs font-mono tabular-nums text-cyan-300">
                {formatSpeedLabel(voiceSpeed)}
              </span>
            </div>
            <input
              id="voice-speed-slider"
              type="range"
              min={0.75}
              max={1.5}
              step={0.05}
              value={voiceSpeed}
              onChange={(e) => setVoiceSpeed(clampVoiceSpeed(e.target.value))}
              className="w-full accent-cyan-400 cursor-pointer"
            />
            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500">
              <span>0.75x Slow</span>
              <span>1.00x Natural</span>
              <span>1.50x Fast</span>
            </div>
          </div>

          <div className="space-y-2">
            <label className="flex items-center gap-2.5 text-sm text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={voiceEnabled}
                onChange={(e) => setVoiceEnabled(e.target.checked)}
                className="accent-cyan-500"
              />
              Enable automatic spoken voice synthesis
            </label>

            <label className="flex items-center gap-2.5 text-sm text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={audioCuesEnabled}
                onChange={(e) => {
                  const enabled = e.target.checked;
                  setAudioCuesEnabled(enabled);
                  if (enabled) playStarkCue('confirm');
                }}
                className="accent-cyan-500"
              />
              Enable StarkNet holographic audio-visual cues
            </label>

            <label className="flex items-center gap-2.5 text-sm text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={hudNeonPulse}
                onChange={(e) => {
                  const enabled = e.target.checked;
                  setHudNeonPulse(enabled);
                  playStarkCue(enabled ? 'activate' : 'nav');
                }}
                className="accent-cyan-500"
              />
              Enable high-contrast Stark neon pulse backdrop grid
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold bg-cyan-500 text-slate-950 rounded-lg hover:bg-cyan-400 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              {saving ? 'Saving...' : 'Save Preferences'}
            </button>

            <button
              type="button"
              disabled={previewBusy || emergencyStop}
              onClick={handlePreviewVoice}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-cyan-500/40 text-cyan-300 rounded-lg hover:bg-cyan-500/10 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              {isPreviewPlaying ? (
                <>
                  <Square className="w-3.5 h-3.5" />
                  Stop Preview
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  {previewBusy ? 'Synthesizing...' : 'Test Voice Profile'}
                </>
              )}
            </button>

            <button
              type="button"
              disabled={isDefaultProfile}
              onClick={handleResetVoiceProfile}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-400 hover:text-slate-200 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Defaults
            </button>
          </div>
        </form>

        <form
          onSubmit={handleRunSandbox}
          className="hud-panel rounded-xl p-5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
              <Terminal className="w-4 h-4 text-cyan-400" />
              Restricted Execution Sandbox (Biometric Gated)
            </h2>
            <span className="text-xs font-mono text-amber-300/90">
              {highRiskTerminal ? 'HIGH-RISK TERMINAL' : 'MEDIUM · RETINAL GATE'}
            </span>
          </div>
          <textarea
            rows={4}
            value={sandboxCode}
            onChange={(e) => setSandboxCode(e.target.value)}
            className="w-full bg-[#02060D] border border-cyan-500/25 rounded-lg p-3 text-xs font-mono text-slate-200 focus:outline-none focus:border-cyan-400"
          />
          <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={highRiskTerminal}
              onChange={(e) => setHighRiskTerminal(e.target.checked)}
              className="accent-amber-400"
            />
            Classify as high-risk terminal command (requires Stark Industries biometric retinal scan)
          </label>
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold border border-cyan-500/40 text-cyan-300 rounded-lg hover:bg-cyan-500/10"
            >
              Preview & Execute via Retinal Gate
            </button>
          </div>
        </form>
      </div>

      {/* HUD Sound & Mechanical Feedback Studio */}
      <section className="hud-panel rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
              <Sliders className="w-4 h-4 text-cyan-400" />
              HUD Audio Feedback & Mechanical Tones
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Customize tactile micro-switch transients and harmonic feedback cues across all HUD
              buttons and mode transitions.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-cyan-300">
            {audioCuesEnabled
              ? `${activePresetLabel} · ${Math.round(hudAudioProfile.volume * 100)}% · ${
                  hudAudioProfile.pitchShift > 0
                    ? `+${hudAudioProfile.pitchShift}`
                    : hudAudioProfile.pitchShift
                } st`
              : 'HUD Audio Muted'}
          </span>
        </div>

        {/* Preset Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {AUDIO_PRESETS.map((preset) => {
            const active = hudAudioProfile.preset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  if (!audioCuesEnabled) setAudioCuesEnabled(true);
                  setHudAudioProfile({ preset: preset.id });
                  playStarkCue('activate');
                }}
                className={`text-left rounded-lg border p-3 transition-colors ${
                  active
                    ? 'border-cyan-400 bg-cyan-500/15 text-cyan-100'
                    : 'border-cyan-500/20 bg-[#02060D] text-slate-300 hover:border-cyan-400/50 hover:text-slate-100'
                }`}
              >
                <div className="text-xs font-semibold">{preset.label}</div>
                <div className="text-[11px] text-slate-400 mt-1">{preset.detail}</div>
              </button>
            );
          })}
        </div>

        {/* Sliders */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-lg border border-cyan-500/20 bg-[#02060D] p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="hud-audio-volume" className="text-xs font-medium text-slate-300">
                Feedback Volume
              </label>
              <span className="text-xs font-mono tabular-nums text-cyan-300">
                {Math.round(hudAudioProfile.volume * 100)}%
              </span>
            </div>
            <input
              id="hud-audio-volume"
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={hudAudioProfile.volume}
              onChange={(e) => setHudAudioProfile({ volume: Number(e.target.value) })}
              className="w-full accent-cyan-400 cursor-pointer"
            />
            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500">
              <span>10% Subtle</span>
              <span>55% Standard</span>
              <span>100% Crisp</span>
            </div>
          </div>

          <div className="rounded-lg border border-cyan-500/20 bg-[#02060D] p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="hud-audio-pitch" className="text-xs font-medium text-slate-300">
                Tone Pitch Offset
              </label>
              <span className="text-xs font-mono tabular-nums text-cyan-300">
                {hudAudioProfile.pitchShift > 0
                  ? `+${hudAudioProfile.pitchShift} st`
                  : `${hudAudioProfile.pitchShift} st`}
              </span>
            </div>
            <input
              id="hud-audio-pitch"
              type="range"
              min={-6}
              max={6}
              step={1}
              value={hudAudioProfile.pitchShift}
              onChange={(e) => setHudAudioProfile({ pitchShift: Number(e.target.value) })}
              className="w-full accent-cyan-400 cursor-pointer"
            />
            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500">
              <span>-6 st Deep Relay</span>
              <span>0 st Calibrated</span>
              <span>+6 st High Crisp</span>
            </div>
          </div>
        </div>

        {/* Toggles */}
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <label className="flex items-center gap-2.5 text-sm text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={audioCuesEnabled}
              onChange={(e) => {
                const enabled = e.target.checked;
                setAudioCuesEnabled(enabled);
                if (enabled) playStarkCue('confirm');
              }}
              className="accent-cyan-500"
            />
            Enable HUD mechanical & audio feedback
          </label>

          <label className="flex items-center gap-2.5 text-sm text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={hudAudioProfile.mechanicalLayer}
              onChange={(e) => {
                setHudAudioProfile({ mechanicalLayer: e.target.checked });
              }}
              className="accent-cyan-500"
            />
            Layer subtle sci-fi mechanical micro-switch transient
          </label>
        </div>

        {/* Audition Strip & Reset */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-cyan-500/15">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-400 mr-1">Audition Cues:</span>
            {AUDITION_CUES.map((item) => (
              <button
                key={item.cue}
                type="button"
                data-no-hud-sound="true"
                onClick={() => {
                  if (!audioCuesEnabled) setAudioCuesEnabled(true);
                  playStarkCue(item.cue);
                }}
                className="px-2.5 py-1.5 text-xs font-medium border border-cyan-500/30 bg-[#02060D] text-cyan-200 rounded-md hover:bg-cyan-500/15 hover:border-cyan-400/60 transition-colors whitespace-nowrap shrink-0"
              >
                {item.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={isDefaultHudAudio}
            onClick={() => {
              resetHudAudioProfile();
              if (audioCuesEnabled) playStarkCue('confirm');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-400 hover:text-slate-200 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Tone Defaults
          </button>
        </div>
      </section>

      {/* Custom Wake Word Editor */}
      <section className="hud-panel rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
              <Mic className="w-4 h-4 text-cyan-400" />
              Custom Wake Word Editor
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Customize or record activation phrases recognized immediately after your double-clap
              signal (in addition to &ldquo;Wake up JARVIS&rdquo;).
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-cyan-300">
            {wakePhrasesDraft.length} / 8 phrases
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          {wakePhrasesDraft.map((phrase) => (
            <div
              key={phrase}
              className="inline-flex items-center gap-2 rounded-lg border border-cyan-500/30 bg-[#02060D] px-3 py-1.5 text-xs text-slate-100"
            >
              <span className="font-mono">&ldquo;{phrase}&rdquo;</span>
              {wakePhrasesDraft.length > 1 && (
                <button
                  type="button"
                  onClick={() => handleRemoveWakePhrase(phrase)}
                  aria-label={`Remove ${phrase}`}
                  className="text-slate-400 hover:text-red-400 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="text"
            value={newWakePhrase}
            maxLength={64}
            onChange={(e) => setNewWakePhrase(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddWakePhrase();
              }
            }}
            placeholder='Enter phrase, e.g. "Engage Stark Protocol"'
            className="flex-1 min-w-[220px] bg-[#02060D] border border-cyan-500/25 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
          />

          <button
            type="button"
            disabled={newWakePhrase.trim().length < 2 || wakePhrasesDraft.length >= 8}
            onClick={handleAddWakePhrase}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-cyan-500/40 text-cyan-300 rounded-lg hover:bg-cyan-500/10 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Phrase
          </button>

          <button
            type="button"
            disabled={wakeTranscribing || emergencyStop}
            onClick={() => void handleRecordWakePhrase()}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              wakeRecording
                ? 'bg-red-500 text-white hover:bg-red-400'
                : 'border border-amber-400/40 text-amber-300 hover:bg-amber-500/10'
            } disabled:opacity-45`}
          >
            {wakeRecording ? (
              <>
                <Square className="w-3.5 h-3.5" />
                Stop & Transcribe
              </>
            ) : (
              <>
                <Mic className="w-3.5 h-3.5" />
                {wakeTranscribing ? 'Transcribing...' : 'Record Wake Phrase'}
              </>
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-cyan-500/15">
          <button
            type="button"
            onClick={handleResetWakePhrases}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-400 hover:text-slate-200 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset to Default
          </button>

          <button
            type="button"
            disabled={wakeSaving}
            onClick={() => void handleSaveWakePhrases()}
            className="px-4 py-2 text-xs font-semibold bg-cyan-500 text-slate-950 rounded-lg hover:bg-cyan-400 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {wakeSaving ? 'Saving Phrases...' : 'Save Wake Phrases'}
          </button>
        </div>

        <WakeCalibrationSliders showMicToggle />
      </section>

      {/* Google Sign-In & Session Control */}
      <section className="hud-panel rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-cyan-400" />
            Google Account & Sign-In Session
          </h2>
          <p className="text-xs text-slate-400">
            Active operator:{' '}
            <span className="font-mono text-slate-200">{userEmail || 'Signed in'}</span>. Resetting
            clears cached tokens and opens a fresh Google account selector and consent prompt.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void onResetGoogleSignIn()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-cyan-500 text-slate-950 rounded-lg hover:bg-cyan-400 transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Google Sign-In
          </button>
          <button
            type="button"
            onClick={() => void onSignOut()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-cyan-500/30 text-slate-200 rounded-lg hover:bg-cyan-500/10 transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </section>

      {/* Immutable Security Audit Log */}
      <section className="hud-panel rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
            <Shield className="w-4 h-4 text-cyan-400" />
            Security & Action Audit Log (Immutable)
          </h2>
          <span className="text-xs font-mono text-slate-400">{auditLogs.length} entries</span>
        </div>

        {auditLogs.length === 0 ? (
          <p className="text-xs text-slate-400">
            No privileged actions or confirmation decisions recorded yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="py-2 pr-4 font-medium">Action</th>
                  <th className="py-2 pr-4 font-medium">Resource</th>
                  <th className="py-2 pr-4 font-medium">Risk</th>
                  <th className="py-2 pr-4 font-medium">Decision</th>
                  <th className="py-2 font-medium">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-slate-300">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 pr-4 font-medium">{log.action}</td>
                    <td className="py-2.5 pr-4 font-mono">{log.resource}</td>
                    <td className="py-2.5 pr-4">{log.riskLevel}</td>
                    <td className="py-2.5 pr-4">
                      {log.approved ? (
                        <span className="text-emerald-400">Approved</span>
                      ) : (
                        <span className="text-amber-400">Declined</span>
                      )}
                    </td>
                    <td className="py-2.5 text-slate-400 max-w-md truncate">{log.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
