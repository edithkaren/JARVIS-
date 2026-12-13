import { AudioLines } from 'lucide-react';
import { useJarvisStore } from '../store/useJarvisStore';

const BAR_WEIGHTS = [0.7, 0.82, 0.94, 1, 0.96, 0.9, 0.84, 0.78];

export function HudAudioIndicator() {
  const coreState = useJarvisStore((s) => s.coreState);
  const audioBands = useJarvisStore((s) => s.audioBands);
  const audioLevel = useJarvisStore((s) => s.audioLevel);
  const audioPeakHz = useJarvisStore((s) => s.audioPeakHz);
  const hudViewMode = useJarvisStore((s) => s.hudViewMode);

  const isSpeaking = coreState === 'speaking';
  const isListening = coreState === 'listening';
  const isThinking = coreState === 'thinking';
  const isHalted = coreState === 'halted';
  const isActive = isSpeaking || isListening || audioLevel > 0.015;

  // Map 16 store bands down to 8 crisp 3D-tilted spectrum columns
  const columns = BAR_WEIGHTS.map((weight, idx) => {
    const b0 = audioBands[idx * 2] ?? 0;
    const b1 = audioBands[idx * 2 + 1] ?? 0;
    const raw = Math.max(b0, b1);
    const heightPct = isActive
      ? Math.max(16, Math.min(100, Math.round(raw * 100 * weight)))
      : isThinking
        ? 26 + ((idx % 3) * 14)
        : 14;
    return { idx, heightPct, high: raw > 0.64 };
  });

  const label = isHalted
    ? 'Audio Halted'
    : isSpeaking
      ? 'Voice Output'
      : isListening
        ? 'Mic Active'
        : isThinking
          ? 'Synthesizing'
          : 'Audio Ready';

  return (
    <div
      className={`relative overflow-hidden pointer-events-auto hud-panel rounded-xl px-3 py-1.5 inline-flex items-center gap-2.5 shadow-lg shadow-cyan-950/30 transition-all ${
        isSpeaking ? 'stark-toolbar-synth-active' : ''
      }`}
      style={
        isSpeaking
          ? {
              filter: `drop-shadow(0 0 ${Math.round(12 + audioLevel * 20)}px rgba(34,211,238,0.92))`,
            }
          : undefined
      }
      aria-label="HUD audio spectrum indicator"
    >
      {isSpeaking && (
        <>
          <span aria-hidden="true" className="stark-toolbar-synth-aura pointer-events-none absolute inset-0" />
          <span
            aria-hidden="true"
            className="stark-toolbar-synth-sweep pointer-events-none absolute inset-x-0 top-0 h-[2px]"
          />
        </>
      )}
      <AudioLines
        className={`relative z-10 w-3.5 h-3.5 shrink-0 ${
          isHalted
            ? 'text-red-400'
            : isSpeaking
              ? 'text-amber-300'
              : isListening
                ? 'text-amber-300'
                : 'text-slate-400'
        }`}
      />

      {/* Responsive 3D-tilted Spectrum Columns */}
      <div
        className="relative z-10 flex items-end gap-0.5 h-5 px-0.5"
        style={{ transform: 'perspective(140px) rotateX(14deg)' }}
        aria-hidden="true"
      >
        {columns.map((col) => (
          <span
            key={col.idx}
            className={`w-1 rounded-xs transition-[height,background-color] duration-75 ${
              isHalted
                ? 'bg-red-500/70'
                : col.high && isActive
                  ? 'bg-amber-400'
                  : isActive
                    ? hudViewMode === 'wireframe'
                      ? 'bg-cyan-300'
                      : 'bg-cyan-400'
                    : isThinking
                      ? 'bg-amber-400/70'
                      : 'bg-cyan-500/35'
            }`}
            style={{ height: `${col.heightPct}%` }}
          />
        ))}
      </div>

      <div className="hidden sm:flex items-center gap-2 text-[11px] font-mono tabular-nums whitespace-nowrap">
        <span
          className={
            isHalted
              ? 'text-red-300'
              : isSpeaking
                ? 'text-cyan-200'
                : isListening
                  ? 'text-amber-200'
                  : 'text-slate-400'
          }
        >
          {label}
        </span>
        {isActive && (
          <span className="text-cyan-300/90 border-l border-cyan-500/25 pl-2">
            {audioPeakHz !== null ? `${audioPeakHz} Hz` : `${Math.round(audioLevel * 100)}%`}
          </span>
        )}
      </div>
    </div>
  );
}
