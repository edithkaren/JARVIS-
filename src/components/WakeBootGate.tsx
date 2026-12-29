import {
  CheckCircle2,
  KeyRound,
  LogOut,
  Mic,
  MicOff,
  Play,
  Volume2,
} from 'lucide-react';
import { playStarkCue } from '../lib/starkSound';
import { useJarvisStore } from '../store/useJarvisStore';
import { JarvisCore3D } from './JarvisCore3D';
import { StarkHudOverlay } from './StarkHudOverlay';
import { WakeCalibrationSliders } from './WakeCalibrationSliders';

interface WakeBootGateProps {
  userName: string;
  awakening: boolean;
  onManualUnlock: () => void;
  onSignOut: () => void;
  onResumeEmergencyStop: () => void;
}

export function WakeBootGate({
  userName,
  awakening,
  onManualUnlock,
  onSignOut,
  onResumeEmergencyStop,
}: WakeBootGateProps) {
  const hudViewMode = useJarvisStore((s) => s.hudViewMode);
  const hudNeonPulse = useJarvisStore((s) => s.hudNeonPulse);
  const coreState = useJarvisStore((s) => s.coreState);
  const audioLevel = useJarvisStore((s) => s.audioLevel);
  const emergencyStop = useJarvisStore((s) => s.emergencyStop);
  const wakeEnabled = useJarvisStore((s) => s.wakeEnabled);
  const wakeStage = useJarvisStore((s) => s.wakeStage);
  const wakeTranscript = useJarvisStore((s) => s.wakeTranscript);
  const wakeStatusText = useJarvisStore((s) => s.wakeStatusText);
  const customWakePhrases = useJarvisStore((s) => s.customWakePhrases);
  const setWakeEnabled = useJarvisStore((s) => s.setWakeEnabled);

  const primaryPhrase = customWakePhrases[0] || 'Wake up JARVIS';
  const voiceActive = wakeStage === 'awaiting_phrase' || wakeStage === 'verifying';
  const voiceDone = awakening || wakeStage === 'woken';

  const statusHeadline = awakening || wakeStage === 'woken'
    ? 'Voice Wake Verified · Opening Command Center'
    : emergencyStop
      ? 'System Halted · Resume to Arm Voice Wake'
      : wakeStage === 'verifying'
        ? 'Verifying Voice Wake Command...'
        : wakeEnabled
          ? `Listening · Say "${primaryPhrase}"`
          : 'Microphone Standby · Arm Listener to Begin';

  const visualCoreState = awakening || wakeStage === 'woken'
    ? 'speaking'
    : emergencyStop
      ? 'halted'
      : voiceActive || wakeEnabled
        ? 'listening'
        : coreState;

  const handleToggleMic = () => {
    playStarkCue(wakeEnabled ? 'nav' : 'activate');
    if (emergencyStop) {
      onResumeEmergencyStop();
    }
    setWakeEnabled(!wakeEnabled);
  };

  return (
    <div
      data-hud-mode={hudViewMode}
      data-hud-neon={hudNeonPulse ? 'high' : 'standard'}
      className={`relative min-h-screen jarvis-hud-backdrop text-slate-100 flex flex-col items-center justify-center p-5 sm:p-8 overflow-hidden transition-all duration-700 ${
        awakening ? 'scale-[1.015] opacity-90' : 'scale-100 opacity-100'
      }`}
    >
      <StarkHudOverlay />

      <div className="relative z-10 w-full max-w-2xl flex flex-col items-center gap-6">
        {/* Minimal Identity Header */}
        <div className="text-center space-y-1.5">
          <div className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.28em] text-cyan-300/90">
            <span
              className={`w-2 h-2 rounded-full ${
                awakening || voiceDone
                  ? 'bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.9)]'
                  : emergencyStop
                    ? 'bg-red-400'
                    : wakeEnabled
                      ? 'bg-cyan-400 animate-pulse shadow-[0_0_10px_rgba(34,211,238,0.85)]'
                      : 'bg-amber-400/80'
              }`}
            />
            <span>
              {awakening ? 'Initializing OS Modules' : 'Voice Wake-Up Required'}
            </span>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-[0.18em] text-slate-100">
            J.A.R.V.I.S
          </h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Welcome, <span className="text-cyan-200 font-medium">{userName}</span>. Say{' '}
            <span className="text-cyan-200 font-medium">&ldquo;{primaryPhrase}&rdquo;</span> to
            launch the Command Center.
          </p>
        </div>

        {/* Sole Centerpiece: JARVIS Neural Core */}
        <div
          className={`w-full max-w-md transition-all duration-500 ${
            awakening ? 'drop-shadow-[0_0_45px_rgba(34,211,238,0.55)]' : ''
          }`}
        >
          <JarvisCore3D
            state={visualCoreState}
            audioLevel={audioLevel}
            heroCenterpiece
          />
        </div>

        {/* Voice Wake Console */}
        <div
          className={`w-full hud-panel rounded-xl p-5 sm:p-6 space-y-5 transition-colors duration-500 ${
            awakening || voiceDone
              ? 'border-emerald-400/60 shadow-[0_0_32px_-8px_rgba(16,185,129,0.5)]'
              : voiceActive
                ? 'border-amber-400/55 shadow-[0_0_28px_-8px_rgba(245,158,11,0.45)]'
                : ''
          }`}
        >
          {/* Live Status Banner */}
          <div className="text-center space-y-1">
            <div
              className={`font-display text-sm sm:text-base font-semibold tracking-wide ${
                awakening || voiceDone
                  ? 'text-emerald-300'
                  : emergencyStop
                    ? 'text-red-300'
                    : voiceActive
                      ? 'text-amber-300'
                      : 'text-cyan-200'
              }`}
            >
              {statusHeadline}
            </div>
            <div className="text-xs font-mono text-slate-400 min-h-[16px]">
              {awakening
                ? 'Authorizing memory matrix, agents, and live telemetry...'
                : wakeTranscript
                  ? `Heard: "${wakeTranscript}"`
                  : wakeStatusText}
            </div>
          </div>

          {/* Single-Step Voice Wake Indicator */}
          <div
            className={`rounded-lg border px-4 py-3 flex items-center justify-center gap-2.5 text-center transition-all ${
              voiceDone
                ? 'border-emerald-400/55 bg-emerald-500/12 text-emerald-200'
                : voiceActive
                  ? 'border-amber-400/65 bg-amber-500/14 text-amber-200'
                  : wakeEnabled
                    ? 'border-cyan-400/45 bg-cyan-500/10 text-cyan-100'
                    : 'border-slate-700/70 bg-[#02060D] text-slate-400'
            }`}
          >
            {voiceDone ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <Volume2
                className={`w-4 h-4 shrink-0 ${
                  voiceActive ? 'text-amber-300' : wakeEnabled ? 'text-cyan-300' : 'text-slate-500'
                }`}
              />
            )}
            <span className="text-xs font-mono uppercase tracking-wider truncate" title={primaryPhrase}>
              Voice Wake Phrase: &ldquo;{primaryPhrase}&rdquo;
            </span>
          </div>

          {/* Primary Microphone Control + Progress Bar During Unlock */}
          {awakening ? (
            <div className="space-y-2 pt-1">
              <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                <div className="h-full w-full bg-gradient-to-r from-cyan-400 via-emerald-400 to-cyan-300 animate-pulse" />
              </div>
              <div className="text-center text-[11px] font-mono uppercase tracking-[0.22em] text-emerald-300">
                Access Granted · Launching All Systems
              </div>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 pt-1">
              {emergencyStop ? (
                <button
                  type="button"
                  onClick={() => {
                    playStarkCue('activate');
                    onResumeEmergencyStop();
                    setWakeEnabled(true);
                  }}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm transition-colors whitespace-nowrap shrink-0"
                >
                  <Play className="w-4 h-4" />
                  <span>Resume & Arm Voice Wake</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleToggleMic}
                  className={`inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg font-semibold text-sm transition-all whitespace-nowrap shrink-0 ${
                    wakeEnabled
                      ? 'border border-cyan-400/55 bg-cyan-500/20 text-cyan-100 hover:bg-cyan-500/30 shadow-[0_0_20px_-6px_rgba(34,211,238,0.55)]'
                      : 'bg-cyan-400 hover:bg-cyan-300 text-slate-950'
                  }`}
                >
                  {wakeEnabled ? (
                    <>
                      <Mic className="w-4 h-4 animate-pulse" />
                      <span>Listening for Voice Wake · Pause Mic</span>
                    </>
                  ) : (
                    <>
                      <MicOff className="w-4 h-4" />
                      <span>Arm Microphone & Listen</span>
                    </>
                  )}
                </button>
              )}
            </div>
          )}

          {/* Voice Wake Sensitivity & Noise Gate Sliders */}
          {!awakening && <WakeCalibrationSliders compact />}
        </div>

        {/* Quiet Footer Utility Actions */}
        {!awakening && (
          <div className="w-full flex items-center justify-between gap-4 px-1 text-xs text-slate-400">
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 hover:text-slate-200 transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>

            <button
              type="button"
              onClick={onManualUnlock}
              className="inline-flex items-center gap-1.5 text-slate-500 hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0"
              title="Unlock Command Center directly if no microphone is available"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Manual Unlock</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
