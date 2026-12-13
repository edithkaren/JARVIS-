import { Grid3x3, ScanLine, Zap } from 'lucide-react';
import { playStarkCue } from '../lib/starkSound';
import { useJarvisStore } from '../store/useJarvisStore';
import type { HudViewMode } from '../types/jarvis';
import { HudAudioIndicator } from './HudAudioIndicator';

interface HudModeToolbarProps {
  className?: string;
}

export function HudModeToolbar({ className = '' }: HudModeToolbarProps) {
  const hudViewMode = useJarvisStore((s) => s.hudViewMode);
  const setHudViewMode = useJarvisStore((s) => s.setHudViewMode);
  const hudNeonPulse = useJarvisStore((s) => s.hudNeonPulse);
  const toggleHudNeonPulse = useJarvisStore((s) => s.toggleHudNeonPulse);
  const coreState = useJarvisStore((s) => s.coreState);
  const audioLevel = useJarvisStore((s) => s.audioLevel);

  const isSynthActive = coreState === 'speaking';
  const synthIntensity = isSynthActive ? Math.min(1, 0.45 + audioLevel * 0.9) : 0;

  const handleSelectMode = (mode: HudViewMode) => {
    if (mode === hudViewMode) return;
    setHudViewMode(mode);
    playStarkCue(mode === 'wireframe' ? 'mode_wireframe' : 'mode_holographic');
  };

  const handleToggleNeon = () => {
    const next = !hudNeonPulse;
    toggleHudNeonPulse();
    playStarkCue(next ? 'activate' : 'nav');
  };

  return (
    <div
      className={`pointer-events-none flex flex-wrap items-center justify-end gap-2 px-5 md:px-6 pt-3 md:sticky md:top-[64px] z-20 ${className}`}
    >
      <HudAudioIndicator />

      <button
        type="button"
        aria-pressed={hudNeonPulse}
        onClick={handleToggleNeon}
        title="Toggle high-contrast Stark neon grid pulse for dark environments"
        className={`relative overflow-hidden pointer-events-auto hud-panel rounded-xl px-3 py-2 inline-flex items-center gap-1.5 text-xs font-medium transition-all whitespace-nowrap shrink-0 shadow-lg shadow-cyan-950/30 ${
          isSynthActive ? 'stark-toolbar-synth-active text-cyan-50' : ''
        } ${
          hudNeonPulse
            ? 'text-cyan-100 border-cyan-300/70 bg-cyan-500/20 shadow-[0_0_16px_rgba(34,211,238,0.35)]'
            : 'text-slate-300 hover:text-slate-100'
        }`}
        style={
          isSynthActive
            ? {
                filter: `drop-shadow(0 0 ${Math.round(10 + synthIntensity * 16)}px rgba(34,211,238,0.85))`,
              }
            : undefined
        }
      >
        {isSynthActive && (
          <>
            <span aria-hidden="true" className="stark-toolbar-synth-aura pointer-events-none absolute inset-0" />
            <span
              aria-hidden="true"
              className="stark-toolbar-synth-sweep pointer-events-none absolute inset-x-0 top-0 h-[2px]"
            />
          </>
        )}
        <Zap
          className={`relative z-10 w-3.5 h-3.5 ${
            isSynthActive || hudNeonPulse ? 'text-amber-300' : 'text-cyan-400'
          }`}
        />
        <span className="relative z-10">Neon Pulse</span>
      </button>

      <div
        role="group"
        aria-label="HUD display mode"
        className={`relative overflow-hidden pointer-events-auto hud-panel rounded-xl p-1 inline-flex items-center gap-1 shadow-lg shadow-cyan-950/30 ${
          isSynthActive ? 'stark-toolbar-synth-active' : ''
        }`}
        style={
          isSynthActive
            ? {
                filter: `drop-shadow(0 0 ${Math.round(12 + synthIntensity * 18)}px rgba(34,211,238,0.85))`,
              }
            : undefined
        }
      >
        {isSynthActive && (
          <>
            <span aria-hidden="true" className="stark-toolbar-synth-aura pointer-events-none absolute inset-0" />
            <span
              aria-hidden="true"
              className="stark-toolbar-synth-sweep pointer-events-none absolute inset-x-0 bottom-0 h-[2px]"
            />
          </>
        )}
        <button
          type="button"
          aria-pressed={hudViewMode === 'wireframe'}
          onClick={() => handleSelectMode('wireframe')}
          className={`relative z-10 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
            hudViewMode === 'wireframe'
              ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/45'
              : 'text-slate-400 hover:text-slate-100 border border-transparent'
          }`}
        >
          <Grid3x3 className="w-3.5 h-3.5 text-cyan-300" />
          Wireframe Grid
        </button>

        <button
          type="button"
          aria-pressed={hudViewMode === 'holographic'}
          onClick={() => handleSelectMode('holographic')}
          className={`relative z-10 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
            hudViewMode === 'holographic'
              ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/45'
              : 'text-slate-400 hover:text-slate-100 border border-transparent'
          }`}
        >
          <ScanLine className="w-3.5 h-3.5 text-cyan-300" />
          Holographic Scanlines
        </button>
      </div>
    </div>
  );
}
