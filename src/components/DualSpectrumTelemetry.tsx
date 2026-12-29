import { useEffect, useMemo, useRef } from 'react';
import { useJarvisStore } from '../store/useJarvisStore';
import type { AgentRunRecord } from '../types/jarvis';

interface DualSpectrumTelemetryProps {
  agentRuns: AgentRunRecord[];
  conversationsCount?: number;
  notificationsCount?: number;
  onOpenVoice?: () => void;
  onOpenAgents?: () => void;
}

const BAR_COUNT = 56;

// Periodic amber accent bar pattern mirroring the reference dual telemetry aesthetic
function isAccentBar(index: number, seed: number): boolean {
  const pattern = [0, 3, 6, 9, 13, 19, 23, 27, 32, 37, 42, 46, 51, 55];
  return pattern.includes((index + seed) % BAR_COUNT);
}

export function DualSpectrumTelemetry({
  agentRuns,
  conversationsCount = 0,
  notificationsCount = 0,
  onOpenVoice,
  onOpenAgents,
}: DualSpectrumTelemetryProps) {
  const coreState = useJarvisStore((s) => s.coreState);
  const wakeEnabled = useJarvisStore((s) => s.wakeEnabled);
  const audioLevel = useJarvisStore((s) => s.audioLevel);
  const audioBands = useJarvisStore((s) => s.audioBands);
  const emergencyStop = useJarvisStore((s) => s.emergencyStop);

  const leftBarsRef = useRef<Array<HTMLSpanElement | null>>([]);
  const rightBarsRef = useRef<Array<HTMLSpanElement | null>>([]);
  const stateRef = useRef({
    coreState,
    wakeEnabled,
    audioLevel,
    audioBands,
    emergencyStop,
    runningCount: 0,
    totalEvents: 0,
  });

  const runningCount = useMemo(
    () => agentRuns.filter((r) => r.status === 'running').length,
    [agentRuns],
  );

  const totalTurns = Math.max(conversationsCount, agentRuns.length > 0 ? 1 : 0);
  const totalEvents = agentRuns.length + notificationsCount;

  useEffect(() => {
    stateRef.current = {
      coreState,
      wakeEnabled,
      audioLevel,
      audioBands,
      emergencyStop,
      runningCount,
      totalEvents,
    };
  }, [coreState, wakeEnabled, audioLevel, audioBands, emergencyStop, runningCount, totalEvents]);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let phase = 0;

    const renderFrame = (reducedStatic = false) => {
      const snap = stateRef.current;
      const voiceLive =
        !snap.emergencyStop &&
        (snap.coreState === 'speaking' ||
          snap.coreState === 'listening' ||
          snap.audioLevel > 0.02);
      const agentLive =
        !snap.emergencyStop &&
        (snap.runningCount > 0 || snap.coreState === 'thinking');

      const speed = snap.emergencyStop ? 0.008 : voiceLive || agentLive ? 0.11 : 0.045;
      if (!reducedStatic) {
        phase += speed;
      }

      // Left spectrum: Acoustic Telemetry
      for (let i = 0; i < BAR_COUNT; i += 1) {
        const el = leftBarsRef.current[i];
        if (!el) continue;

        let amp = 0.14;
        if (snap.emergencyStop) {
          amp = 0.1 + 0.04 * Math.abs(Math.sin(i * 0.45));
        } else if (voiceLive && snap.audioBands.length > 0) {
          const bandIdx = Math.floor((i / BAR_COUNT) * snap.audioBands.length);
          const band = snap.audioBands[bandIdx] ?? snap.audioLevel;
          const shimmer = 0.55 + 0.45 * Math.sin(phase * 1.9 + i * 0.72);
          amp = Math.min(1, Math.max(0.12, band * 1.15 * shimmer + 0.16));
        } else {
          // Layered harmonic wave matching the reference console idle spectrum
          const w1 = 0.5 + 0.5 * Math.sin(phase + i * 0.48);
          const w2 = 0.5 + 0.5 * Math.cos(phase * 0.7 - i * 0.92);
          const envelope = 0.48 + 0.52 * Math.abs(Math.sin(i * 0.34 + phase * 0.3));
          const boost = snap.wakeEnabled ? 0.18 : 0;
          amp = Math.min(0.96, 0.12 + (w1 * 0.44 + w2 * 0.36) * envelope + boost * w1);
        }

        el.style.transform = `scaleY(${amp.toFixed(3)})`;
      }

      // Right spectrum: Agent Signal Spectrum
      for (let i = 0; i < BAR_COUNT; i += 1) {
        const el = rightBarsRef.current[i];
        if (!el) continue;

        let amp = 0.18;
        if (snap.emergencyStop) {
          amp = 0.09 + 0.03 * Math.abs(Math.cos(i * 0.5));
        } else {
          const activityBoost = agentLive ? 0.28 : Math.min(0.18, snap.totalEvents * 0.02);
          const w1 = 0.5 + 0.5 * Math.sin(phase * 1.15 + i * 0.58 + 1.7);
          const w2 = 0.5 + 0.5 * Math.sin(phase * 0.62 - i * 0.85 + 0.4);
          const spike = isAccentBar(i, 4) ? 0.22 : 0;
          amp = Math.min(
            0.98,
            0.14 + (w1 * 0.42 + w2 * 0.32) * (0.65 + activityBoost) + spike * (0.55 + 0.45 * w1),
          );
        }

        el.style.transform = `scaleY(${amp.toFixed(3)})`;
      }

      if (!reducedStatic) {
        rafId = window.requestAnimationFrame(() => renderFrame(false));
      }
    };

    renderFrame(prefersReduced);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  const acousticStatusLabel = emergencyStop
    ? 'HALTED'
    : coreState === 'speaking'
      ? 'SPEAKING'
      : coreState === 'listening'
        ? 'LISTENING'
        : wakeEnabled
          ? 'ARMED'
          : 'STANDBY';

  const acousticStatusClass = emergencyStop
    ? 'text-red-400'
    : coreState === 'speaking' || coreState === 'listening'
      ? 'text-emerald-400'
      : wakeEnabled
        ? 'text-cyan-300'
        : 'text-amber-400';

  const leftIndices = useMemo(() => Array.from({ length: BAR_COUNT }, (_, i) => i), []);

  return (
    <section
      aria-label="Dual signal spectrum telemetry"
      className="grid grid-cols-1 md:grid-cols-2 gap-3"
    >
      {/* Left: Acoustic Telemetry */}
      <button
        type="button"
        onClick={onOpenVoice}
        className="text-left rounded-lg border border-teal-500/35 bg-[#020A0E]/95 hover:border-cyan-400/55 transition-colors px-3.5 py-2.5 space-y-2 shadow-[inset_0_0_20px_-10px_rgba(20,184,166,0.22)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400"
      >
        <div className="flex items-center justify-between gap-2 text-[11px] font-mono tracking-[0.14em] uppercase">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-slate-400 shrink-0">-V-146 ::</span>
            <span className="text-teal-300 font-semibold truncate">Acoustic Telemetry</span>
          </div>
          <span className={`font-semibold tabular-nums shrink-0 ${acousticStatusClass}`}>
            {acousticStatusLabel}
          </span>
        </div>

        <div
          className="relative h-12 rounded-xs bg-[#010508] border border-teal-950/80 px-1.5 flex items-end justify-between gap-[2px] overflow-hidden"
          aria-hidden="true"
        >
          {/* Midline baseline rule */}
          <span className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-teal-500/20" />
          {leftIndices.map((idx) => {
            const accent = isAccentBar(idx, 0);
            return (
              <span
                key={`ac-${idx}`}
                ref={(el) => {
                  leftBarsRef.current[idx] = el;
                }}
                className={`relative z-10 flex-1 max-w-[4px] h-full origin-bottom rounded-[0.5px] will-change-transform ${
                  accent ? 'bg-amber-600/95' : 'bg-teal-500/85'
                }`}
                style={{ transform: 'scaleY(0.32)' }}
              />
            );
          })}
        </div>
      </button>

      {/* Right: Agent Signal Spectrum */}
      <button
        type="button"
        onClick={onOpenAgents}
        className="text-left rounded-lg border border-teal-500/35 bg-[#020A0E]/95 hover:border-amber-400/55 transition-colors px-3.5 py-2.5 space-y-2 shadow-[inset_0_0_20px_-10px_rgba(20,184,166,0.22)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-amber-400"
      >
        <div className="flex items-center justify-between gap-2 text-[11px] font-mono tracking-[0.14em] uppercase">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-slate-400 shrink-0">-V-385 ::</span>
            <span className="text-amber-400 font-semibold truncate">Agent Signal Spectrum</span>
          </div>
          <span className="text-teal-300 font-semibold tabular-nums shrink-0 whitespace-nowrap">
            {totalTurns} TURNS · {totalEvents} EVENTS
          </span>
        </div>

        <div
          className="relative h-12 rounded-xs bg-[#010508] border border-teal-950/80 px-1.5 flex items-end justify-between gap-[2px] overflow-hidden"
          aria-hidden="true"
        >
          {/* Midline baseline rule */}
          <span className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-teal-500/20" />
          {leftIndices.map((idx) => {
            const accent = isAccentBar(idx, 4);
            return (
              <span
                key={`ag-${idx}`}
                ref={(el) => {
                  rightBarsRef.current[idx] = el;
                }}
                className={`relative z-10 flex-1 max-w-[4px] h-full origin-bottom rounded-[0.5px] will-change-transform ${
                  accent ? 'bg-amber-600/95' : 'bg-teal-500/85'
                }`}
                style={{ transform: 'scaleY(0.38)' }}
              />
            );
          })}
        </div>
      </button>
    </section>
  );
}
