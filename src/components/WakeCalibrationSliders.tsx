import { RotateCcw, Sliders } from 'lucide-react';
import { playStarkCue } from '../lib/starkSound';
import {
  DEFAULT_WAKE_NOISE_THRESHOLD,
  DEFAULT_WAKE_SENSITIVITY,
  useJarvisStore,
} from '../store/useJarvisStore';

interface WakeCalibrationSlidersProps {
  compact?: boolean;
}

function getSensitivityLabel(value: number): string {
  const pct = Math.round(value * 100);
  if (pct >= 80) return `${pct}% · High`;
  if (pct <= 35) return `${pct}% · Low`;
  return `${pct}% · Balanced`;
}

function getNoiseGateLabel(value: number): string {
  const pct = Math.round(value * 100);
  const cutoffHz = Math.round(60 + value * 360);
  return `${pct}% · ${cutoffHz} Hz Gate`;
}

export function WakeCalibrationSliders({ compact = false }: WakeCalibrationSlidersProps) {
  const wakeSensitivity = useJarvisStore((s) => s.wakeSensitivity);
  const wakeNoiseThreshold = useJarvisStore((s) => s.wakeNoiseThreshold);
  const setWakeSensitivity = useJarvisStore((s) => s.setWakeSensitivity);
  const setWakeNoiseThreshold = useJarvisStore((s) => s.setWakeNoiseThreshold);
  const resetWakeCalibration = useJarvisStore((s) => s.resetWakeCalibration);

  const isDefault =
    Math.abs(wakeSensitivity - DEFAULT_WAKE_SENSITIVITY) < 0.001 &&
    Math.abs(wakeNoiseThreshold - DEFAULT_WAKE_NOISE_THRESHOLD) < 0.001;

  return (
    <div className={compact ? 'space-y-2.5 pt-2 border-t border-cyan-500/15' : 'space-y-3 pt-2 border-t border-cyan-500/15'}>
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-200">
          <Sliders className="w-3.5 h-3.5 text-cyan-400" />
          <span>Wake Microphone Calibration</span>
        </div>
        <button
          type="button"
          disabled={isDefault}
          onClick={() => {
            playStarkCue('nav');
            resetWakeCalibration();
          }}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-cyan-300 disabled:opacity-40 transition-colors whitespace-nowrap"
        >
          <RotateCcw className="w-3 h-3" />
          Reset
        </button>
      </div>

      <div className={compact ? 'grid grid-cols-1 gap-2.5' : 'grid grid-cols-1 md:grid-cols-2 gap-3'}>
        {/* Wake-Word Microphone Sensitivity */}
        <div className="rounded-lg border border-cyan-500/20 bg-[#02060D] p-3 space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <label htmlFor="wake-sensitivity-slider" className="text-slate-300 font-medium">
              Microphone Sensitivity
            </label>
            <span className="font-mono tabular-nums text-cyan-300 text-[11px]">
              {getSensitivityLabel(wakeSensitivity)}
            </span>
          </div>
          <input
            id="wake-sensitivity-slider"
            type="range"
            min={10}
            max={100}
            step={5}
            value={Math.round(wakeSensitivity * 100)}
            onChange={(e) => setWakeSensitivity(Number(e.target.value) / 100)}
            className="w-full accent-cyan-400 cursor-pointer"
          />
          <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
            <span>10% (Loud Claps)</span>
            <span>65%</span>
            <span>100% (Soft Pick-Up)</span>
          </div>
        </div>

        {/* Noise-Suppression Threshold */}
        <div className="rounded-lg border border-cyan-500/20 bg-[#02060D] p-3 space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <label htmlFor="wake-noise-slider" className="text-slate-300 font-medium">
              Noise-Suppression Threshold
            </label>
            <span className="font-mono tabular-nums text-cyan-300 text-[11px]">
              {getNoiseGateLabel(wakeNoiseThreshold)}
            </span>
          </div>
          <input
            id="wake-noise-slider"
            type="range"
            min={0}
            max={100}
            step={5}
            value={Math.round(wakeNoiseThreshold * 100)}
            onChange={(e) => setWakeNoiseThreshold(Number(e.target.value) / 100)}
            className="w-full accent-cyan-400 cursor-pointer"
          />
          <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
            <span>0% (Open Mic)</span>
            <span>35%</span>
            <span>100% (Strict Gate)</span>
          </div>
        </div>
      </div>
    </div>
  );
}
