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
  const wakeClapCount = useJarvisStore((s) => s.wakeClapCount);
  const wakeTranscript = useJarvisStore((s) => s.wakeTranscript);
  const wakeStatusText = useJarvisStore((s) => s.wakeStatusText);
  const customWakePhrases = useJarvisStore((s) => s.customWakePhrases);
  const setWakeEnabled = useJarvisStore((s) => s.setWakeEnabled);

  const primaryPhrase = customWakePhrases[0] || 'Wake up JARVIS';
  const clapOneDone = awakening || wakeClapCount >= 1 || wakeStage === 'woken';
  const clapTwoDone =
    awakening ||
    wakeClapCount >= 2 ||
    wakeStage === 'awaiting_phrase' ||
    wakeStage === 'verifying' ||
    wakeStage === 'woken';
  const voiceActive = wakeStage === 'awaiting_phrase' || wakeStage === 'verifying';
  const voiceDone = awakening || wakeStage === 'woken';

  const statusHeadline = awakening || wakeStage === 'woken'
    ? 'Wake Protocol Verified · Opening Command Center'
    : emergencyStop
      ? 'System Halted · Resume to Arm Wake Listener'
      : wakeStage === 'awaiting_phrase'
        ? `Double Clap Confirmed · Say "${primaryPhrase}"`
        : wakeStage === 'verifying'
          ? 'Verifying Voice Wake Command...'
          : wakeStage === 'clap_1'
            ? 'First Clap Detected · Clap Once More'
            : wakeEnabled
              ? 'Clap Twice & Speak Wake Command'
              : 'Microphone Standby · Arm Listener to Begin';

  const visualCoreState = awakening || wakeStage === 'woken'
    ? 'speaking'
    : emergencyStop
      ? 'halted'
      : voiceActive
        ? 'listening'
        : wakeStage === 'clap_1'
          ? 'alert'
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
              {awakening ? 'Initializing OS Modules' : 'Wake-Up Protocol Required'}
            </span>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-[0.18em] text-slate-100">
            J.A.R.V.I.S
          </h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Welcome, <span className="text-cyan-200 font-medium">{userName}</span>. Complete the
            double-clap and voice wake command to launch the Command Center.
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

        {/* Wake Protocol Console */}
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

          {/* 3-Step Visual Wake Tracker */}
          <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
            <div
              className={`rounded-lg border px-3 py-2.5 flex flex-col items-center gap-1.5 text-center transition-all ${
                clapOneDone
                  ? 'border-emerald-400/55 bg-emerald-500/12 text-emerald-200'
                  : wakeEnabled
                    ? 'border-cyan-500/35 bg-cyan-500/5 text-slate-200'
                    : 'border-slate-700/70 bg-[#02060D] text-slate-400'
              }`}
            >
              {clapOneDone ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              ) : (
                <span className="font-mono text-xs font-semibold text-cyan-300">01</span>
              )}
              <span className="text-xs font-medium whitespace-nowrap">Clap 1</span>
            </div>

            <div
              className={`rounded-lg border px-3 py-2.5 flex flex-col items-center gap-1.5 text-center transition-all ${
                clapTwoDone
                  ? 'border-emerald-400/55 bg-emerald-500/12 text-emerald-200'
                  : clapOneDone
                    ? 'border-amber-400/55 bg-amber-500/10 text-amber-200 animate-pulse'
                    : 'border-slate-700/70 bg-[#02060D] text-slate-400'
              }`}
            >
              {clapTwoDone ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              ) : (
                <span className="font-mono text-xs font-semibold text-cyan-300">02</span>
              )}
              <span className="text-xs font-medium whitespace-nowrap">Clap 2</span>
            </div>

            <div
              className={`rounded-lg border px-3 py-2.5 flex flex-col items-center gap-1.5 text-center transition-all ${
                voiceDone
                  ? 'border-emerald-400/55 bg-emerald-500/12 text-emerald-200'
                  : voiceActive
                    ? 'border-amber-400/65 bg-amber-500/14 text-amber-200 animate-pulse'
                    : 'border-slate-700/70 bg-[#02060D] text-slate-400'
              }`}
            >
              {voiceDone ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              ) : (
                <Volume2
                  className={`w-4 h-4 ${voiceActive ? 'text-amber-300' : 'text-cyan-300'}`}
                />
              )}
              <span className="text-xs font-medium truncate max-w-full" title={primaryPhrase}>
                "{primaryPhrase}"
              </span>
            </div>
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
                  <span>Resume & Arm Wake Mic</span>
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
                      <span>Listening for 2 Claps · Pause Mic</span>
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

          {/* Always-accessible Clap & Voice Trigger Sensitivity Sliders */}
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
