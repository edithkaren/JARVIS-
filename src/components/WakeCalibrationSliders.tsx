import { useId } from 'react';
import { Mic, MicOff, RotateCcw, Sliders } from 'lucide-react';
import { playStarkCue } from '../lib/starkSound';
import { computeWakeThresholds } from '../lib/wakeDetector';
import {
  DEFAULT_WAKE_NOISE_THRESHOLD,
  DEFAULT_WAKE_SENSITIVITY,
  useJarvisStore,
} from '../store/useJarvisStore';

interface WakeCalibrationSlidersProps {
  compact?: boolean;
  showMicToggle?: boolean;
}

const CALIBRATION_PRESETS = [
  { id: 'quiet', label: 'Quiet Room', sensitivity: 0.85, noiseThreshold: 0.15 },
  { id: 'balanced', label: 'Balanced', sensitivity: 0.65, noiseThreshold: 0.35 },
  { id: 'noisy', label: 'Noisy Env', sensitivity: 0.35, noiseThreshold: 0.7 },
] as const;

const METER_MAX_AMPLITUDE = 0.55;

function toMeterPct(value: number): number {
  return Math.max(0, Math.min(100, (value / METER_MAX_AMPLITUDE) * 100));
}

function getSensitivityLabel(value: number): string {
  const pct = Math.round(value * 100);
  if (pct >= 80) return `${pct}% · High`;
  if (pct <= 40) return `${pct}% · Strict`;
  return `${pct}% · Balanced`;
}

function getNoiseGateLabel(value: number, cutoffHz: number): string {
  const pct = Math.round(value * 100);
  return `${pct}% · ${cutoffHz} Hz`;
}

export function WakeCalibrationSliders({
  compact = false,
  showMicToggle = false,
}: WakeCalibrationSlidersProps) {
  const sensitivityId = useId();
  const noiseId = useId();

  const wakeEnabled = useJarvisStore((s) => s.wakeEnabled);
  const emergencyStop = useJarvisStore((s) => s.emergencyStop);
  const wakeSensitivity = useJarvisStore((s) => s.wakeSensitivity);
  const wakeNoiseThreshold = useJarvisStore((s) => s.wakeNoiseThreshold);
  const wakeMicTelemetry = useJarvisStore((s) => s.wakeMicTelemetry);
  const setWakeEnabled = useJarvisStore((s) => s.setWakeEnabled);
  const setWakeSensitivity = useJarvisStore((s) => s.setWakeSensitivity);
  const setWakeNoiseThreshold = useJarvisStore((s) => s.setWakeNoiseThreshold);
  const resetWakeCalibration = useJarvisStore((s) => s.resetWakeCalibration);

  const thresholds = computeWakeThresholds(
    wakeSensitivity,
    wakeNoiseThreshold,
    wakeMicTelemetry.noiseFloor > 0 ? wakeMicTelemetry.noiseFloor : undefined,
  );

  const isDefault =
    Math.abs(wakeSensitivity - DEFAULT_WAKE_SENSITIVITY) < 0.001 &&
    Math.abs(wakeNoiseThreshold - DEFAULT_WAKE_NOISE_THRESHOLD) < 0.001;

  const peakPct = toMeterPct(wakeMicTelemetry.peak);
  const floorPct = toMeterPct(thresholds.effectiveFloor);
  const clapThresholdPct = toMeterPct(thresholds.clapThreshold);
  const speechGatePct = toMeterPct(thresholds.speechGate);
  const peakTriggered = wakeEnabled && wakeMicTelemetry.peak >= thresholds.clapThreshold;

  return (
    <div
      className={
        compact
          ? 'space-y-2.5 pt-3 border-t border-cyan-500/15'
          : 'space-y-3.5 pt-3.5 border-t border-cyan-500/15'
      }
    >
      {/* Header + Environment Presets + Reset */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-200">
          <Sliders className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span>{compact ? 'Trigger Sensitivity' : 'Clap & Voice Trigger Sensitivity'}</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {CALIBRATION_PRESETS.map((preset) => {
            const active =
              Math.abs(wakeSensitivity - preset.sensitivity) < 0.001 &&
              Math.abs(wakeNoiseThreshold - preset.noiseThreshold) < 0.001;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setWakeSensitivity(preset.sensitivity);
                  setWakeNoiseThreshold(preset.noiseThreshold);
                }}
                className={`px-2 py-0.5 rounded border text-[10px] font-mono transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-cyan-400/70 bg-cyan-500/20 text-cyan-100'
                    : 'border-cyan-500/20 bg-[#02060D] text-slate-400 hover:text-cyan-200 hover:border-cyan-400/40'
                }`}
              >
                {preset.label}
              </button>
            );
          })}

          {showMicToggle && (
            <button
              type="button"
              disabled={emergencyStop}
              onClick={() => {
                playStarkCue(wakeEnabled ? 'nav' : 'activate');
                setWakeEnabled(!wakeEnabled);
              }}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 ${
                wakeEnabled
                  ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                  : 'border-cyan-400/40 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20'
              }`}
            >
              {wakeEnabled ? (
                <>
                  <Mic className="w-2.5 h-2.5 animate-pulse" />
                  Live Test On
                </>
              ) : (
                <>
                  <MicOff className="w-2.5 h-2.5" />
                  Test Mic
                </>
              )}
            </button>
          )}

          <button
            type="button"
            disabled={isDefault}
            onClick={() => {
              playStarkCue('nav');
              resetWakeCalibration();
            }}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium text-slate-400 hover:text-cyan-300 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-2.5 h-2.5" />
            Reset
          </button>
        </div>
      </div>

      {/* Live Signal vs Trigger Threshold Bar */}
      <div className="rounded-lg border border-cyan-500/15 bg-[#02060D] px-3 py-2 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono tabular-nums">
          <span className={peakTriggered ? 'text-emerald-300' : 'text-slate-400'}>
            {wakeEnabled
              ? `Live Peak ${(wakeMicTelemetry.peak * 100).toFixed(0)}% · RMS ${(wakeMicTelemetry.rms * 100).toFixed(0)}%`
              : 'Mic idle — arm listener to watch live signal'}
          </span>
          <span className="text-amber-300/90">
            Clap Trigger ≥ {thresholds.clapThreshold.toFixed(2)} · Voice Gate ≥ {thresholds.speechGate.toFixed(3)}
          </span>
        </div>

        <div
          className="relative h-2 w-full rounded-full bg-slate-900 overflow-hidden"
          aria-label="Live microphone amplitude versus clap and voice trigger thresholds"
        >
          {/* Ambient noise floor */}
          <div
            className="absolute inset-y-0 left-0 bg-slate-600/35 transition-[width] duration-75"
            style={{ width: `${floorPct.toFixed(1)}%` }}
          />
          {/* Live peak level */}
          <div
            className={`absolute inset-y-0 left-0 transition-[width] duration-75 ${
              peakTriggered
                ? 'bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.9)]'
                : 'bg-cyan-400/85'
            }`}
            style={{ width: `${peakPct.toFixed(1)}%` }}
          />
          {/* Voice gate marker */}
          <span
            aria-hidden="true"
            title={`Voice gate threshold: ${thresholds.speechGate.toFixed(3)}`}
            className="absolute inset-y-0 w-[1.5px] bg-cyan-200/80 transition-[left] duration-100"
            style={{ left: `${speechGatePct.toFixed(1)}%` }}
          />
          {/* Clap trigger marker */}
          <span
            aria-hidden="true"
            title={`Clap trigger threshold: ${thresholds.clapThreshold.toFixed(2)}`}
            className="absolute inset-y-0 w-[2px] bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.9)] transition-[left] duration-100"
            style={{ left: `${clapThresholdPct.toFixed(1)}%` }}
          />
        </div>
      </div>

      {/* Dual Adjustment Sliders */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {/* Clap Sensitivity Slider */}
        <div
          className={`rounded-lg border border-cyan-500/20 bg-[#02060D] space-y-1.5 ${
            compact ? 'p-2.5' : 'p-3'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <label htmlFor={sensitivityId} className="text-slate-300 font-medium whitespace-nowrap">
              Clap Sensitivity
            </label>
            <span className="font-mono tabular-nums text-cyan-300 text-[11px] whitespace-nowrap">
              {getSensitivityLabel(wakeSensitivity)}
            </span>
          </div>
          <input
            id={sensitivityId}
            type="range"
            min={10}
            max={100}
            step={5}
            value={Math.round(wakeSensitivity * 100)}
            onChange={(e) => setWakeSensitivity(Number(e.target.value) / 100)}
            className="w-full accent-cyan-400 cursor-pointer"
          />
          <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
            <span>Loud Only</span>
            <span>Peak ≥ {thresholds.clapThreshold.toFixed(2)}</span>
            <span>Soft Claps</span>
          </div>
        </div>

        {/* Voice & Noise-Suppression Gate Slider */}
        <div
          className={`rounded-lg border border-cyan-500/20 bg-[#02060D] space-y-1.5 ${
            compact ? 'p-2.5' : 'p-3'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <label htmlFor={noiseId} className="text-slate-300 font-medium whitespace-nowrap">
              Voice & Noise Gate
            </label>
            <span className="font-mono tabular-nums text-cyan-300 text-[11px] whitespace-nowrap">
              {getNoiseGateLabel(wakeNoiseThreshold, thresholds.highPassCutoffHz)}
            </span>
          </div>
          <input
            id={noiseId}
            type="range"
            min={0}
            max={100}
            step={5}
            value={Math.round(wakeNoiseThreshold * 100)}
            onChange={(e) => setWakeNoiseThreshold(Number(e.target.value) / 100)}
            className="w-full accent-cyan-400 cursor-pointer"
          />
          <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
            <span>Open Mic</span>
            <span>Gate ≥ {thresholds.speechGate.toFixed(3)}</span>
            <span>Strict Filter</span>
          </div>
        </div>
      </div>
    </div>
  );
}
