import { useEffect, useRef, useState } from 'react';

export type VisualizerMode = 'idle' | 'listening' | 'thinking' | 'speaking' | 'halted';
export type VisualizerDisplay = 'hybrid' | 'spectrum' | 'waveform';

interface VoiceVisualizerCanvasProps {
  analyser: AnalyserNode | null;
  mode: VisualizerMode;
  onAudioLevel?: (level: number) => void;
}

const DISPLAY_OPTIONS: Array<{ id: VisualizerDisplay; label: string }> = [
  { id: 'hybrid', label: 'Hybrid' },
  { id: 'spectrum', label: 'Spectrum' },
  { id: 'waveform', label: 'Waveform' },
];

export function VoiceVisualizerCanvas({
  analyser,
  mode,
  onAudioLevel,
}: VoiceVisualizerCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onAudioLevelRef = useRef(onAudioLevel);
  const [displayMode, setDisplayMode] = useState<VisualizerDisplay>('hybrid');
  const [telemetry, setTelemetry] = useState<{ peakHz: number | null; levelPct: number }>({
    peakHz: null,
    levelPct: 0,
  });

  useEffect(() => {
    onAudioLevelRef.current = onAudioLevel;
  }, [onAudioLevel]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let width = container.clientWidth || 360;
    let height = container.clientHeight || 136;
    const applySize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(200, container.clientWidth || 360);
      height = Math.max(96, container.clientHeight || 136);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    applySize();

    const observer = new ResizeObserver(applySize);
    observer.observe(container);

    const binCount = analyser ? analyser.frequencyBinCount : 128;
    const freqData = new Uint8Array(binCount);
    const timeData = new Uint8Array(analyser ? analyser.fftSize : 256);
    const barCount = 56;
    const peakCaps = new Float32Array(barCount);
    const smoothedBars = new Float32Array(barCount);

    let rafId = 0;
    let frameCount = 0;
    let phase = 0;

    const drawGrid = (w: number, h: number, midY: number) => {
      ctx.save();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 1;

      const horizontalLines = [0.25, 0.75];
      for (const ratio of horizontalLines) {
        const y = Math.round(h * ratio) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.beginPath();
      ctx.moveTo(0, Math.round(midY) + 0.5);
      ctx.lineTo(w, Math.round(midY) + 0.5);
      ctx.stroke();
      ctx.restore();
    };

    const drawFrame = () => {
      ctx.clearRect(0, 0, width, height);
      const midY = height / 2;
      drawGrid(width, height, midY);

      const isSpeaking = mode === 'speaking';
      const isListening = mode === 'listening';
      const isThinking = mode === 'thinking';
      const isHalted = mode === 'halted';

      const primaryColor = isHalted
        ? '#ef4444'
        : isListening
          ? '#38bdf8'
          : isThinking
            ? '#818cf8'
            : '#22d3ee';
      const secondaryColor = isHalted
        ? '#991b1b'
        : isListening
          ? '#0284c7'
          : isThinking
            ? '#4f46e5'
            : '#0891b2';
      const highlightColor = isHalted
        ? '#fca5a5'
        : isListening
          ? '#bae6fd'
          : isThinking
            ? '#c7d2fe'
            : '#a5f3fc';

      let level = 0;
      let peakBin = 0;
      let peakMagnitude = 0;

      if (analyser && (isSpeaking || isListening)) {
        analyser.getByteFrequencyData(freqData);
        analyser.getByteTimeDomainData(timeData);

        let sum = 0;
        const activeLimit = Math.max(1, Math.floor(freqData.length * 0.78));
        for (let i = 0; i < activeLimit; i++) {
          const val = freqData[i];
          sum += val;
          if (val > peakMagnitude) {
            peakMagnitude = val;
            peakBin = i;
          }
        }
        level = Math.min(1, (sum / activeLimit / 255) * 1.45);
      } else {
        phase += isThinking ? 0.08 : 0.025;
      }

      onAudioLevelRef.current?.(level);

      frameCount += 1;
      if (frameCount % 6 === 0) {
        if (analyser && (isSpeaking || isListening) && peakMagnitude > 14) {
          const sampleRate = analyser.context.sampleRate || 48000;
          const hzPerBin = sampleRate / analyser.fftSize;
          const peakHz = Math.round(peakBin * hzPerBin);
          setTelemetry({ peakHz, levelPct: Math.round(level * 100) });
        } else {
          setTelemetry({ peakHz: null, levelPct: 0 });
        }
      }

      // 1. Mirrored Harmonic Frequency Bars with Peak-Hold Caps
      if (displayMode === 'hybrid' || displayMode === 'spectrum') {
        const usableBins = Math.max(barCount, Math.floor(freqData.length * 0.72));
        const slotWidth = width / barCount;
        const barWidth = Math.max(2, slotWidth - 2.5);
        const maxHalfHeight = height * 0.42;

        const barGrad = ctx.createLinearGradient(0, midY - maxHalfHeight, 0, midY + maxHalfHeight);
        barGrad.addColorStop(0, primaryColor);
        barGrad.addColorStop(0.5, secondaryColor);
        barGrad.addColorStop(1, primaryColor);

        ctx.fillStyle = barGrad;

        for (let i = 0; i < barCount; i++) {
          let targetNorm = 0;
          if (analyser && (isSpeaking || isListening)) {
            const binStart = Math.floor((i / barCount) * usableBins);
            const binEnd = Math.max(binStart + 1, Math.floor(((i + 1) / barCount) * usableBins));
            let binSum = 0;
            for (let b = binStart; b < binEnd; b++) {
              binSum += freqData[b] || 0;
            }
            targetNorm = Math.min(1, (binSum / (binEnd - binStart) / 255) * 1.15);
          } else if (isThinking && !reducedMotion) {
            targetNorm = 0.08 + 0.08 * Math.sin(phase * 1.6 + i * 0.25);
          } else {
            targetNorm = 0.02;
          }

          smoothedBars[i] += (targetNorm - smoothedBars[i]) * 0.34;
          const norm = smoothedBars[i];

          if (norm > peakCaps[i]) {
            peakCaps[i] = norm;
          } else {
            peakCaps[i] = Math.max(0, peakCaps[i] - 0.012);
          }

          const halfH = Math.max(2, norm * maxHalfHeight);
          const x = i * slotWidth + (slotWidth - barWidth) / 2;

          ctx.globalAlpha = displayMode === 'hybrid' ? 0.52 : 0.88;
          ctx.beginPath();
          ctx.roundRect(x, midY - halfH, barWidth, halfH * 2, 1.5);
          ctx.fill();

          if (peakCaps[i] > 0.06) {
            const capOffset = peakCaps[i] * maxHalfHeight + 2;
            ctx.globalAlpha = 0.9;
            ctx.fillStyle = highlightColor;
            ctx.fillRect(x, midY - capOffset, barWidth, 1.5);
            ctx.fillRect(x, midY + capOffset - 1.5, barWidth, 1.5);
            ctx.fillStyle = barGrad;
          }
        }
        ctx.globalAlpha = 1;
      }

      // 2. Real-Time Time-Domain Oscilloscope Curve
      if (displayMode === 'hybrid' || displayMode === 'waveform') {
        const samples = 72;
        const stepX = width / (samples - 1);
        const ampScale = height * 0.38;

        const points: Array<{ x: number; y: number }> = [];
        for (let i = 0; i < samples; i++) {
          let yNorm = 0;
          if (analyser && (isSpeaking || isListening)) {
            const idx = Math.min(
              timeData.length - 1,
              Math.floor((i / (samples - 1)) * (timeData.length - 1)),
            );
            yNorm = (timeData[idx] - 128) / 128;
          } else if (isThinking && !reducedMotion) {
            const env = Math.sin((i / (samples - 1)) * Math.PI);
            yNorm = Math.sin(phase * 2.2 + i * 0.24) * 0.14 * env;
          } else if (!isHalted && !reducedMotion) {
            const env = Math.sin((i / (samples - 1)) * Math.PI);
            yNorm = Math.sin(phase + i * 0.15) * 0.03 * env;
          }
          points.push({
            x: i * stepX,
            y: midY + yNorm * ampScale,
          });
        }

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].y);
        for (let i = 1; i < points.length - 1; i++) {
          const xc = (points[i].x + points[i + 1].x) / 2;
          const yc = (points[i].y + points[i + 1].y) / 2;
          ctx.quadraticCurveTo(points[i].x, points[i].y, xc, yc);
        }
        ctx.lineTo(points[points.length - 1].x, points[points.length - 1].y);

        ctx.strokeStyle = highlightColor;
        ctx.lineWidth = displayMode === 'waveform' ? 2.2 : 1.75;
        ctx.shadowColor = primaryColor;
        ctx.shadowBlur = isSpeaking || isListening ? 10 : 0;
        ctx.stroke();

        if (displayMode === 'waveform') {
          ctx.shadowBlur = 0;
          ctx.lineTo(width, midY);
          ctx.lineTo(0, midY);
          ctx.closePath();
          const areaGrad = ctx.createLinearGradient(0, midY - ampScale, 0, midY + ampScale);
          areaGrad.addColorStop(0, 'rgba(34, 211, 238, 0.22)');
          areaGrad.addColorStop(0.5, 'rgba(34, 211, 238, 0.03)');
          areaGrad.addColorStop(1, 'rgba(34, 211, 238, 0.22)');
          ctx.fillStyle = areaGrad;
          ctx.fill();
        }
        ctx.restore();
      }

      if (!reducedMotion) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    drawFrame();

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [analyser, mode, displayMode]);

  const statusLabel =
    mode === 'speaking'
      ? 'Synthesizing Speech'
      : mode === 'listening'
        ? 'Capturing Microphone'
        : mode === 'thinking'
          ? 'Reasoning'
          : mode === 'halted'
            ? 'Halted'
            : 'Standby';

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-slate-400">
          Acoustic Frequency & Waveform
          <span className="mx-1.5 text-slate-600" aria-hidden="true">
            ·
          </span>
          <span
            className={
              mode === 'speaking'
                ? 'text-cyan-300 font-medium'
                : mode === 'listening'
                  ? 'text-sky-300 font-medium'
                  : 'text-slate-300'
            }
          >
            {statusLabel}
          </span>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-[11px] font-mono tabular-nums text-slate-400">
            {telemetry.peakHz !== null ? `${telemetry.peakHz} Hz` : '-- Hz'} · {telemetry.levelPct}%
          </span>

          <div className="inline-flex items-center gap-0.5 rounded-md bg-[#050914] p-0.5 border border-slate-800">
            {DISPLAY_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDisplayMode(opt.id)}
                className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  displayMode === opt.id
                    ? 'bg-cyan-500/20 text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div
        ref={containerRef}
        className="w-full h-36 rounded-lg bg-[#050914] border border-slate-800/80 overflow-hidden"
      >
        <canvas ref={canvasRef} className="w-full h-full block" />
      </div>
    </div>
  );
}
