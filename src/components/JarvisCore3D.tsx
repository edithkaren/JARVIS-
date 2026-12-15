import { useEffect, useRef, useState } from 'react';
import { playStarkCue } from '../lib/starkSound';
import { useJarvisStore } from '../store/useJarvisStore';
import type { CoreVisualState } from '../types/jarvis';

interface JarvisCore3DProps {
  state: CoreVisualState;
  audioLevel?: number;
  compact?: boolean;
  heroCenterpiece?: boolean;
  className?: string;
}

const STATE_CONFIG: Record<
  CoreVisualState,
  {
    label: string;
    badge: string;
    glowRgba: string;
    filter: string;
    baseScale: number;
    playbackRate: number;
  }
> = {
  idle: {
    label: 'Standby Ready',
    badge: 'ONLINE',
    glowRgba: '56, 189, 248',
    filter: 'brightness(1.04) saturate(1.1)',
    baseScale: 1.03,
    playbackRate: 0.9,
  },
  listening: {
    label: 'Listening',
    badge: 'LISTENING',
    glowRgba: '103, 232, 249',
    filter: 'brightness(1.14) saturate(1.22)',
    baseScale: 1.05,
    playbackRate: 1.15,
  },
  thinking: {
    label: 'Neural Synthesis',
    badge: 'THINKING',
    glowRgba: '56, 189, 248',
    filter: 'brightness(1.18) contrast(1.08) saturate(1.3)',
    baseScale: 1.06,
    playbackRate: 1.55,
  },
  speaking: {
    label: 'Voice Active',
    badge: 'SPEAKING',
    glowRgba: '34, 211, 238',
    filter: 'brightness(1.16) saturate(1.25)',
    baseScale: 1.05,
    playbackRate: 1.25,
  },
  alert: {
    label: 'Authorization Gate',
    badge: 'AUTH GATE',
    glowRgba: '245, 158, 11',
    filter: 'brightness(1.1) hue-rotate(150deg) saturate(1.35)',
    baseScale: 1.05,
    playbackRate: 1.35,
  },
  halted: {
    label: 'Emergency Halted',
    badge: 'HALTED',
    glowRgba: '239, 68, 68',
    filter: 'brightness(0.75) hue-rotate(140deg) saturate(1.2) grayscale(0.35)',
    baseScale: 1.0,
    playbackRate: 0.25,
  },
};

export function JarvisCore3D({
  state,
  audioLevel = 0,
  compact = false,
  heroCenterpiece = false,
  className = '',
}: JarvisCore3DProps) {
  const hudViewMode = useJarvisStore((s) => s.hudViewMode);
  const storeAudioLevel = useJarvisStore((s) => s.audioLevel);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [tilt, setTilt] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [pulseActive, setPulseActive] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const pulseTimeoutRef = useRef<number | null>(null);
  const [reducedMotion] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  );

  const activeConfig = STATE_CONFIG[state];
  const effectiveAudioLevel = Math.max(audioLevel, storeAudioLevel);
  const auraGlowIntensity = Math.min(1, effectiveAudioLevel * 1.25);
  const isWireframe = hudViewMode === 'wireframe';

  useEffect(() => {
    return () => {
      if (pulseTimeoutRef.current !== null) {
        window.clearTimeout(pulseTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || reducedMotion || videoFailed) return;

    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;

    if (state === 'halted') {
      video.pause();
      return;
    }

    const rateBoost =
      state === 'speaking' ? Math.min(0.55, effectiveAudioLevel * 0.65) : 0;
    video.playbackRate = activeConfig.playbackRate + rateBoost;

    if (video.paused) {
      void video.play().catch(() => {
        // Ignore autoplay promise rejection if browser delays playback until interaction
      });
    }
  }, [state, activeConfig.playbackRate, effectiveAudioLevel, reducedMotion, videoFailed]);

  const triggerPulse = () => {
    setPulseActive(true);
    playStarkCue('pulse');
    const video = videoRef.current;
    if (video && video.paused && state !== 'halted' && !reducedMotion) {
      video.muted = true;
      void video.play().catch(() => undefined);
    }
    if (pulseTimeoutRef.current !== null) {
      window.clearTimeout(pulseTimeoutRef.current);
    }
    pulseTimeoutRef.current = window.setTimeout(() => {
      setPulseActive(false);
    }, 360);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reducedMotion) return;
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    setTilt({
      x: Math.max(-1, Math.min(1, nx)),
      y: Math.max(-1, Math.min(1, ny)),
    });
  };

  const handlePointerLeave = () => {
    setTilt({ x: 0, y: 0 });
  };

  const handleDoubleClick = () => {
    setTilt({ x: 0, y: 0 });
    playStarkCue('nav');
  };

  const dynamicScale =
    activeConfig.baseScale +
    (reducedMotion ? 0 : auraGlowIntensity * 0.06 + (pulseActive ? 0.045 : 0));

  const translateX = reducedMotion ? 0 : -tilt.x * 7;
  const translateY = reducedMotion ? 0 : -tilt.y * 5;
  const rotateY = reducedMotion ? 0 : tilt.x * 4;
  const rotateX = reducedMotion ? 0 : -tilt.y * 3;
  const computedFilter = isWireframe
    ? `${activeConfig.filter} contrast(1.18)`
    : activeConfig.filter;

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onClick={triggerPulse}
      onDoubleClick={handleDoubleClick}
      role="img"
      aria-label={`J.A.R.V.I.S Neural Core — ${activeConfig.label}`}
      title="Move cursor to tilt · Click to pulse · Double-click to center"
      className={`hud-panel relative w-full overflow-hidden rounded-xl bg-[#02060D] cursor-pointer select-none transition-shadow duration-150 ${
        compact
          ? 'h-48'
          : heroCenterpiece
            ? 'h-[320px] min-h-[320px] xl:h-[340px] xl:min-h-[340px]'
            : 'h-72 md:h-80'
      } ${className}`}
      style={{
        perspective: '900px',
        boxShadow:
          effectiveAudioLevel > 0.015 || pulseActive
            ? `0 0 ${Math.round(24 + auraGlowIntensity * 34 + (pulseActive ? 18 : 0))}px rgba(${
                activeConfig.glowRgba
              }, ${(0.18 + auraGlowIntensity * 0.3 + (pulseActive ? 0.16 : 0)).toFixed(
                2,
              )}), inset 0 0 ${Math.round(18 + auraGlowIntensity * 26)}px rgba(${
                activeConfig.glowRgba
              }, ${(0.1 + auraGlowIntensity * 0.18).toFixed(2)})`
            : undefined,
      }}
    >
      {/* JARVIS Live Video Core (with instant poster & reduced-motion image fallback) */}
      <div
        className="absolute inset-0 transition-transform duration-200 ease-out will-change-transform"
        style={{
          transform: `translate3d(${translateX.toFixed(2)}px, ${translateY.toFixed(
            2,
          )}px, 0) rotateX(${rotateX.toFixed(2)}deg) rotateY(${rotateY.toFixed(
            2,
          )}deg) scale(${dynamicScale.toFixed(3)})`,
        }}
      >
        {reducedMotion || videoFailed ? (
          <img
            src="/assets/aistudio/image_762c365c.png"
            alt="J.A.R.V.I.S Neural Core"
            draggable={false}
            className="w-full h-full object-cover object-center transition-[filter] duration-300"
            style={{ filter: computedFilter }}
          />
        ) : (
          <video
            ref={videoRef}
            src="/assets/jarvis-core.mp4"
            poster="/assets/aistudio/image_762c365c.png"
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
            onCanPlay={(e) => {
              const v = e.currentTarget;
              v.muted = true;
              v.defaultMuted = true;
              if (state !== 'halted' && v.paused) {
                void v.play().catch(() => undefined);
              }
            }}
            onError={() => setVideoFailed(true)}
            className="w-full h-full object-cover object-center transition-[filter] duration-300"
            style={{ filter: computedFilter }}
          />
        )}
      </div>

      {/* Subtle Radial Vignette blending the video core seamlessly into the dark HUD panel */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 48%, transparent 48%, rgba(2, 6, 13, 0.45) 82%, rgba(2, 6, 13, 0.92) 100%)',
        }}
      />

      {/* Optional Wireframe Mode Tactical Scanline Tint */}
      {isWireframe && (
        <div
          className="pointer-events-none absolute inset-0 opacity-25"
          style={{
            backgroundImage:
              'linear-gradient(to bottom, rgba(34, 211, 238, 0.18) 1px, transparent 1px)',
            backgroundSize: '100% 4px',
          }}
        />
      )}

      {/* Reactive Center Energy Pulse Ring on Voice / Click */}
      {(pulseActive || effectiveAudioLevel > 0.05) && !reducedMotion && (
        <div
          className="pointer-events-none absolute inset-0 transition-opacity duration-150"
          style={{
            background: `radial-gradient(circle at 50% 50%, rgba(${activeConfig.glowRgba}, ${(
              0.08 +
              auraGlowIntensity * 0.16 +
              (pulseActive ? 0.14 : 0)
            ).toFixed(2)}) 0%, transparent 58%)`,
          }}
        />
      )}

      {/* Top-Left Spaced Identity & Top-Right Telemetry Readout */}
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute top-3 left-3.5 space-y-1">
          <div className="font-display text-xs sm:text-sm font-semibold tracking-[0.34em] text-cyan-200 drop-shadow-[0_0_10px_rgba(34,211,238,0.65)]">
            J.A.R.V.I.S
          </div>
          <div className="text-[10px] font-mono tracking-[0.18em] text-cyan-300/85 drop-shadow-[0_1px_4px_rgba(2,6,13,0.9)]">
            Personal AI System ·{' '}
            <span
              className={
                state === 'halted'
                  ? 'text-red-300'
                  : state === 'thinking' || state === 'alert'
                    ? 'text-amber-300'
                    : 'text-cyan-200'
              }
            >
              {activeConfig.badge}
            </span>
          </div>
        </div>

        <div className="absolute top-3 right-3.5 text-right text-[11px] font-mono tabular-nums text-cyan-200/90 drop-shadow-[0_1px_4px_rgba(2,6,13,0.9)]">
          {state === 'speaking' || state === 'listening' || effectiveAudioLevel > 0.015
            ? `Aura ${(effectiveAudioLevel * 100).toFixed(0)}%`
            : 'Neural Core'}
        </div>
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between px-4 py-2 bg-[#02060D]/90 border-t border-cyan-500/20">
        <span className="text-[11px] font-medium text-slate-300">
          Neural Core · <span className="text-slate-500">Click to pulse</span>
        </span>
        <span
          className={`text-[11px] font-mono tabular-nums ${
            state === 'halted'
              ? 'text-red-400'
              : state === 'thinking' || state === 'alert'
                ? 'text-amber-300'
                : 'text-cyan-300'
          }`}
        >
          {activeConfig.label}
        </span>
      </div>
    </div>
  );
}
