import { useEffect, useRef, useState } from 'react';
import { useJarvisStore } from '../store/useJarvisStore';
import type { HudViewMode } from '../types/jarvis';

interface ScanTransitionState {
  key: number;
  targetMode: HudViewMode;
}

export function StarkHudOverlay() {
  const hudViewMode = useJarvisStore((s) => s.hudViewMode);
  const hudNeonPulse = useJarvisStore((s) => s.hudNeonPulse);
  const isWireframe = hudViewMode === 'wireframe';

  const prevModeRef = useRef<HudViewMode>(hudViewMode);
  const [scanTransition, setScanTransition] = useState<ScanTransitionState | null>(null);

  useEffect(() => {
    if (prevModeRef.current === hudViewMode) return;
    prevModeRef.current = hudViewMode;

    setScanTransition({
      key: Date.now(),
      targetMode: hudViewMode,
    });

    const timer = window.setTimeout(() => {
      setScanTransition(null);
    }, 760);

    return () => window.clearTimeout(timer);
  }, [hudViewMode]);

  return (
    <>
      <div
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
        aria-hidden="true"
      >
        {/* High-contrast Stark neon grid pulse layer */}
        {hudNeonPulse && <div className="stark-neon-grid-pulse absolute inset-0" />}

        {/* Subtle optical scanline overlay (smoothly cross-faded between modes) */}
        <div
          className={`jarvis-scanlines absolute inset-0 transition-opacity duration-500 ${
            isWireframe ? 'opacity-0' : hudNeonPulse ? 'opacity-65' : 'opacity-45'
          }`}
        />

        {/* Center holographic orbital arc or tactical wireframe schematic geometry */}
        <svg
          className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[1120px] h-[1120px] transition-opacity duration-500 ${
            hudNeonPulse ? 'opacity-75' : isWireframe ? 'opacity-45' : 'opacity-35'
          }`}
          viewBox="0 0 1000 1000"
          fill="none"
        >
          <defs>
            <radialGradient id="starkGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="rgba(34, 211, 238, 0.08)" />
              <stop offset="62%" stopColor="rgba(14, 165, 233, 0.03)" />
              <stop offset="100%" stopColor="rgba(2, 6, 13, 0)" />
            </radialGradient>
          </defs>

          <circle
            cx="500"
            cy="500"
            r="460"
            fill="url(#starkGlow)"
            className={`transition-opacity duration-500 ${isWireframe ? 'opacity-0' : 'opacity-100'}`}
          />

          <g
            stroke="rgba(34, 211, 238, 0.16)"
            strokeWidth="1"
            strokeDasharray="3 7"
            className={`transition-opacity duration-500 ${isWireframe ? 'opacity-100' : 'opacity-0'}`}
          >
            <line x1="120" y1="120" x2="880" y2="880" />
            <line x1="880" y1="120" x2="120" y2="880" />
            <rect x="190" y="190" width="620" height="620" />
          </g>

          {/* Crosshair vector axis ticks */}
          <line x1="500" y1="36" x2="500" y2="76" stroke="rgba(34, 211, 238, 0.3)" strokeWidth="1" />
          <line x1="500" y1="924" x2="500" y2="964" stroke="rgba(34, 211, 238, 0.3)" strokeWidth="1" />
          <line x1="36" y1="500" x2="76" y2="500" stroke="rgba(34, 211, 238, 0.3)" strokeWidth="1" />
          <line x1="924" y1="500" x2="964" y2="500" stroke="rgba(34, 211, 238, 0.3)" strokeWidth="1" />
        </svg>

        {/* Four neon cyan viewport corner reticles */}
        <svg
          className={`absolute top-3 left-3 w-10 h-10 transition-opacity duration-300 ${
            hudNeonPulse ? 'opacity-100 drop-shadow-[0_0_8px_rgba(34,211,238,0.85)]' : 'opacity-70'
          }`}
          viewBox="0 0 40 40"
          fill="none"
        >
          <path d="M 2 22 L 2 6 L 6 2 L 22 2" stroke={hudNeonPulse ? '#67e8f9' : '#22d3ee'} strokeWidth={hudNeonPulse ? '1.75' : '1.25'} />
          <circle cx="8" cy="8" r="1.5" fill="#fbbf24" />
        </svg>
        <svg
          className={`absolute top-3 right-3 w-10 h-10 transition-opacity duration-300 ${
            hudNeonPulse ? 'opacity-100 drop-shadow-[0_0_8px_rgba(34,211,238,0.85)]' : 'opacity-70'
          }`}
          viewBox="0 0 40 40"
          fill="none"
        >
          <path d="M 38 22 L 38 6 L 34 2 L 18 2" stroke={hudNeonPulse ? '#67e8f9' : '#22d3ee'} strokeWidth={hudNeonPulse ? '1.75' : '1.25'} />
          <circle cx="32" cy="8" r="1.5" fill="#fbbf24" />
        </svg>
        <svg
          className={`absolute bottom-3 left-3 w-10 h-10 transition-opacity duration-300 ${
            hudNeonPulse ? 'opacity-100 drop-shadow-[0_0_8px_rgba(34,211,238,0.85)]' : 'opacity-70'
          }`}
          viewBox="0 0 40 40"
          fill="none"
        >
          <path d="M 2 18 L 2 34 L 6 38 L 22 38" stroke={hudNeonPulse ? '#67e8f9' : '#22d3ee'} strokeWidth={hudNeonPulse ? '1.75' : '1.25'} />
          <circle cx="8" cy="32" r="1.5" fill="#22d3ee" />
        </svg>
        <svg
          className={`absolute bottom-3 right-3 w-10 h-10 transition-opacity duration-300 ${
            hudNeonPulse ? 'opacity-100 drop-shadow-[0_0_8px_rgba(34,211,238,0.85)]' : 'opacity-70'
          }`}
          viewBox="0 0 40 40"
          fill="none"
        >
          <path d="M 38 18 L 38 34 L 34 38 L 18 38" stroke={hudNeonPulse ? '#67e8f9' : '#22d3ee'} strokeWidth={hudNeonPulse ? '1.75' : '1.25'} />
          <circle cx="32" cy="32" r="1.5" fill="#22d3ee" />
        </svg>
      </div>

      {/* Viewport Scanning Transition Beam when switching Wireframe Grid <-> Holographic Scanlines */}
      {scanTransition && (
        <div
          key={scanTransition.key}
          className="pointer-events-none fixed inset-0 z-[45] overflow-hidden select-none"
          aria-hidden="true"
        >
          <div className="hud-mode-flash absolute inset-0 bg-cyan-500/[0.03]" />
          <div
            className={`absolute inset-x-0 h-28 ${
              scanTransition.targetMode === 'wireframe'
                ? 'hud-mode-scan-down'
                : 'hud-mode-scan-up'
            }`}
          >
            <div
              className={`h-full w-full ${
                scanTransition.targetMode === 'wireframe'
                  ? 'bg-gradient-to-b from-transparent via-cyan-400/15 to-cyan-300/35 border-b-2 border-cyan-300 shadow-[0_0_24px_rgba(34,211,238,0.85)]'
                  : 'bg-gradient-to-t from-transparent via-cyan-400/15 to-amber-300/30 border-t-2 border-cyan-300 shadow-[0_0_24px_rgba(34,211,238,0.85)]'
              }`}
            />
          </div>
        </div>
      )}
    </>
  );
}
