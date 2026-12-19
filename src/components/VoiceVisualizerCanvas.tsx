import { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { playStarkCue } from '../lib/starkSound';
import {
  getActiveSpeechPlaybackState,
  subscribeSpeechPlayback,
  type SpeechSynthesisPlaybackState,
  type VoiceAudioController,
} from '../lib/voiceAudio';
import { useJarvisStore } from '../store/useJarvisStore';

export type VisualizerMode = 'idle' | 'listening' | 'thinking' | 'speaking' | 'halted';
export type VisualizerDisplay = 'hybrid' | 'spectrum' | 'waveform' | 'radial';

interface VoiceVisualizerCanvasProps {
  analyser: AnalyserNode | null;
  mode: VisualizerMode;
  onAudioLevel?: (level: number) => void;
  onRequestReplay?: () => void;
  canReplay?: boolean;
}

const DISPLAY_OPTIONS: Array<{ id: VisualizerDisplay; label: string }> = [
  { id: 'hybrid', label: 'Hybrid' },
  { id: 'spectrum', label: 'Spectrum' },
  { id: 'waveform', label: 'Waveform' },
  { id: 'radial', label: 'Radial' },
];

const GAIN_OPTIONS = [1, 1.5, 2] as const;

function formatClockSeconds(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function VoiceVisualizerCanvas({
  analyser,
  mode,
  onAudioLevel,
  onRequestReplay,
  canReplay = false,
}: VoiceVisualizerCanvasProps) {
  const hudViewMode = useJarvisStore((s) => s.hudViewMode);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onAudioLevelRef = useRef(onAudioLevel);

  const [displayMode, setDisplayMode] = useState<VisualizerDisplay>('hybrid');
  const [gainScale, setGainScale] = useState<number>(1.5);
  const [smoothMode, setSmoothMode] = useState<'crisp' | 'smooth'>('crisp');
  const [playbackState, setPlaybackState] = useState<SpeechSynthesisPlaybackState>(() =>
    getActiveSpeechPlaybackState(),
  );
  const [sharedController, setSharedController] = useState<VoiceAudioController | null>(null);
  const [sharedAnalyser, setSharedAnalyser] = useState<AnalyserNode | null>(null);
  const [telemetry, setTelemetry] = useState<{
    peakHz: number | null;
    levelPct: number;
    rmsDb: number | null;
  }>({
    peakHz: null,
    levelPct: 0,
    rmsDb: null,
  });

  const hoverRef = useRef<{ active: boolean; xRatio: number; yRatio: number }>({
    active: false,
    xRatio: 0.5,
    yRatio: 0.5,
  });
  const isScrubbingRef = useRef(false);
  const rippleRef = useRef<{ active: boolean; xRatio: number; radius: number; alpha: number }>({
    active: false,
    xRatio: 0.5,
    radius: 0,
    alpha: 0,
  });

  const playbackRef = useRef(playbackState);
  const gainRef = useRef(gainScale);
  const hudModeRef = useRef(hudViewMode);

  useEffect(() => {
    onAudioLevelRef.current = onAudioLevel;
  }, [onAudioLevel]);

  useEffect(() => {
    gainRef.current = gainScale;
  }, [gainScale]);

  useEffect(() => {
    hudModeRef.current = hudViewMode;
  }, [hudViewMode]);

  useEffect(() => {
    return subscribeSpeechPlayback((nextState, controller, activeAnalyser) => {
      playbackRef.current = nextState;
      setPlaybackState(nextState);
      setSharedController(controller);
      setSharedAnalyser(activeAnalyser);
    });
  }, []);

  const effectiveAnalyser = analyser ?? sharedAnalyser;
  const effectiveMode: VisualizerMode =
    playbackState.active && playbackState.isPlaying
      ? 'speaking'
      : playbackState.active && playbackState.isPaused
        ? 'idle'
        : mode;

  useEffect(() => {
    if (effectiveAnalyser) {
      effectiveAnalyser.smoothingTimeConstant = smoothMode === 'crisp' ? 0.68 : 0.86;
    }
  }, [effectiveAnalyser, smoothMode]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let width = container.clientWidth || 380;
    let height = container.clientHeight || 192;
    const applySize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(220, container.clientWidth || 380);
      height = Math.max(140, container.clientHeight || 192);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    applySize();

    const observer = new ResizeObserver(applySize);
    observer.observe(container);

    const binCount = effectiveAnalyser ? effectiveAnalyser.frequencyBinCount : 256;
    const freqData = new Uint8Array(binCount);
    const timeData = new Uint8Array(effectiveAnalyser ? effectiveAnalyser.fftSize : 512);
    const barCount = 64;
    const peakCaps = new Float32Array(barCount);
    const smoothedBars = new Float32Array(barCount);

    let rafId = 0;
    let frameCount = 0;
    let phase = 0;

    const drawGrid = (w: number, h: number, midY: number, isWireframe: boolean) => {
      ctx.save();
      ctx.strokeStyle = isWireframe ? 'rgba(34, 211, 238, 0.14)' : 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 1;

      for (const ratio of [0.2, 0.4, 0.6, 0.8]) {
        const y = Math.round(h * ratio) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      if (isWireframe) {
        for (const ratio of [0.25, 0.5, 0.75]) {
          const x = Math.round(w * ratio) + 0.5;
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, h);
          ctx.stroke();
        }
      }

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.2)';
      ctx.beginPath();
      ctx.moveTo(0, Math.round(midY) + 0.5);
      ctx.lineTo(w, Math.round(midY) + 0.5);
      ctx.stroke();
      ctx.restore();
    };

    const drawFrame = () => {
      ctx.clearRect(0, 0, width, height);
      const midY = height / 2;
      const isWireframe = hudModeRef.current === 'wireframe';
      drawGrid(width, height, midY, isWireframe);

      const currentPlayback = playbackRef.current;
      const storeState = useJarvisStore.getState();
      const storeBands = storeState.audioBands;

      const isSpeaking =
        effectiveMode === 'speaking' || (currentPlayback.active && currentPlayback.isPlaying);
      const isListening = effectiveMode === 'listening';
      const isThinking = effectiveMode === 'thinking';
      const isHalted = effectiveMode === 'halted';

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
      const capColor = isHalted ? '#f87171' : '#fbbf24';

      const gain = gainRef.current;
      let level = 0;
      let peakBin = 0;
      let peakMagnitude = 0;
      let hasLiveAnalyser = false;

      if (effectiveAnalyser && (isSpeaking || isListening)) {
        hasLiveAnalyser = true;
        effectiveAnalyser.getByteFrequencyData(freqData);
        effectiveAnalyser.getByteTimeDomainData(timeData);

        let sum = 0;
        const activeLimit = Math.max(1, Math.floor(freqData.length * 0.72));
        for (let i = 0; i < activeLimit; i++) {
          const val = freqData[i];
          sum += val;
          if (val > peakMagnitude) {
            peakMagnitude = val;
            peakBin = i;
          }
        }
        level = Math.min(1, (sum / activeLimit / 255) * 1.15 * gain);
      } else if (storeState.audioLevel > 0.01 && (isSpeaking || isListening)) {
        level = Math.min(1, storeState.audioLevel * gain);
      } else {
        phase += isThinking ? 0.085 : 0.025;
      }

      onAudioLevelRef.current?.(level);

      frameCount += 1;
      if (frameCount % 5 === 0) {
        const rmsDb =
          level > 0.005 ? Math.max(-54, Math.round(20 * Math.log10(level))) : null;
        if (hasLiveAnalyser && effectiveAnalyser && peakMagnitude > 12) {
          const sampleRate = effectiveAnalyser.context.sampleRate || 48000;
          const hzPerBin = sampleRate / effectiveAnalyser.fftSize;
          const peakHz = Math.round(peakBin * hzPerBin);
          setTelemetry({ peakHz, levelPct: Math.round(level * 100), rmsDb });
        } else {
          setTelemetry({
            peakHz: storeState.audioPeakHz,
            levelPct: Math.round(level * 100),
            rmsDb,
          });
        }
      }

      // Compute frequency bar energies (logarithmically warped across vocal range)
      const usableBins = Math.max(barCount, Math.floor(freqData.length * 0.72));
      for (let i = 0; i < barCount; i++) {
        let targetNorm = 0.02;
        if (hasLiveAnalyser) {
          const t0 = Math.pow(i / barCount, 1.35);
          const t1 = Math.pow((i + 1) / barCount, 1.35);
          const binStart = Math.floor(t0 * usableBins);
          const binEnd = Math.max(binStart + 1, Math.floor(t1 * usableBins));
          let binSum = 0;
          for (let b = binStart; b < binEnd; b++) {
            binSum += freqData[b] || 0;
          }
          targetNorm = Math.min(1, (binSum / (binEnd - binStart) / 255) * 0.92 * gain);
        } else if (storeState.audioLevel > 0.01 && (isSpeaking || isListening)) {
          const bIdx = Math.min(
            storeBands.length - 1,
            Math.floor((i / barCount) * storeBands.length),
          );
          targetNorm = Math.min(1, (storeBands[bIdx] ?? 0.04) * gain);
        } else if (isThinking && !reducedMotion) {
          targetNorm = 0.1 + 0.1 * Math.sin(phase * 1.7 + i * 0.28);
        } else if (!isHalted && !reducedMotion) {
          targetNorm = 0.025 + 0.018 * Math.sin(phase + i * 0.22);
        }

        const lerpFactor = smoothMode === 'crisp' ? 0.42 : 0.22;
        smoothedBars[i] += (targetNorm - smoothedBars[i]) * lerpFactor;
        const norm = smoothedBars[i];

        if (norm > peakCaps[i]) {
          peakCaps[i] = norm;
        } else {
          peakCaps[i] = Math.max(0, peakCaps[i] - 0.011);
        }
      }

      // Mode A: Radial Orbital Voice Print
      if (displayMode === 'radial') {
        const cx = width / 2;
        const cy = height / 2;
        const baseR = Math.min(width, height) * 0.24;
        const maxSpoke = Math.min(width, height) * 0.22;

        // Concentric calibration ring
        ctx.save();
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(cx, cy, baseR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, cy, baseR + maxSpoke * 0.55, 0, Math.PI * 2);
        ctx.stroke();

        // Radial spectrum spokes
        for (let i = 0; i < barCount; i++) {
          const angle = (i / barCount) * Math.PI * 2 - Math.PI / 2;
          const norm = smoothedBars[i];
          const r0 = baseR;
          const r1 = baseR + Math.max(3, norm * maxSpoke);
          const x0 = cx + Math.cos(angle) * r0;
          const y0 = cy + Math.sin(angle) * r0;
          const x1 = cx + Math.cos(angle) * r1;
          const y1 = cy + Math.sin(angle) * r1;

          ctx.strokeStyle = norm > 0.62 ? capColor : primaryColor;
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();
        }

        // Inner circular time-domain waveform loop
        ctx.beginPath();
        const ringPts = 72;
        for (let i = 0; i <= ringPts; i++) {
          const idx = i % ringPts;
          const angle = (idx / ringPts) * Math.PI * 2 - Math.PI / 2;
          let waveAmp = 0;
          if (hasLiveAnalyser) {
            const tIdx = Math.min(
              timeData.length - 1,
              Math.floor((idx / ringPts) * (timeData.length - 1)),
            );
            waveAmp = ((timeData[tIdx] - 128) / 128) * (baseR * 0.36) * gain;
          } else if (storeState.audioLevel > 0.01 && (isSpeaking || isListening)) {
            waveAmp = Math.sin(phase * 3 + idx * 0.5) * storeState.audioLevel * baseR * 0.26;
          } else if (!isHalted && !reducedMotion) {
            waveAmp = Math.sin(phase * 1.4 + idx * 0.35) * 2.5;
          }
          const r = Math.max(8, baseR * 0.72 + waveAmp);
          const px = cx + Math.cos(angle) * r;
          const py = cy + Math.sin(angle) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = highlightColor;
        ctx.lineWidth = 1.8;
        ctx.shadowColor = primaryColor;
        ctx.shadowBlur = isSpeaking || isListening ? 10 : 0;
        ctx.stroke();
        ctx.restore();
      } else {
        // 1. Harmonic Frequency Bars (Hybrid mirrored or Full Spectrum bottom-up)
        if (displayMode === 'hybrid' || displayMode === 'spectrum') {
          const slotWidth = width / barCount;
          const barWidth = Math.max(2, slotWidth - 2.2);
          const isFullSpectrum = displayMode === 'spectrum';
          const bottomPad = isFullSpectrum ? 18 : 0;
          const maxSpan = isFullSpectrum ? height - bottomPad - 12 : height * 0.42;

          const barGrad = isFullSpectrum
            ? ctx.createLinearGradient(0, height - bottomPad - maxSpan, 0, height - bottomPad)
            : ctx.createLinearGradient(0, midY - maxSpan, 0, midY + maxSpan);

          if (isFullSpectrum) {
            barGrad.addColorStop(0, capColor);
            barGrad.addColorStop(0.32, highlightColor);
            barGrad.addColorStop(0.68, primaryColor);
            barGrad.addColorStop(1, secondaryColor);
          } else {
            barGrad.addColorStop(0, primaryColor);
            barGrad.addColorStop(0.5, secondaryColor);
            barGrad.addColorStop(1, primaryColor);
          }

          ctx.fillStyle = barGrad;

          for (let i = 0; i < barCount; i++) {
            const norm = smoothedBars[i];
            const x = i * slotWidth + (slotWidth - barWidth) / 2;

            if (isFullSpectrum) {
              const barH = Math.max(3, norm * maxSpan);
              const yTop = height - bottomPad - barH;
              ctx.globalAlpha = 0.88;
              ctx.beginPath();
              ctx.roundRect(x, yTop, barWidth, barH, [2, 2, 0, 0]);
              ctx.fill();

              if (peakCaps[i] > 0.05) {
                const capY = height - bottomPad - peakCaps[i] * maxSpan - 3;
                ctx.globalAlpha = 0.95;
                ctx.fillStyle = capColor;
                ctx.fillRect(x, capY, barWidth, 2);
                ctx.fillStyle = barGrad;
              }
            } else {
              const halfH = Math.max(2, norm * maxSpan);
              ctx.globalAlpha = 0.52;
              ctx.beginPath();
              ctx.roundRect(x, midY - halfH, barWidth, halfH * 2, 1.5);
              ctx.fill();

              if (peakCaps[i] > 0.06) {
                const capOffset = peakCaps[i] * maxSpan + 2;
                ctx.globalAlpha = 0.9;
                ctx.fillStyle = highlightColor;
                ctx.fillRect(x, midY - capOffset, barWidth, 1.5);
                ctx.fillRect(x, midY + capOffset - 1.5, barWidth, 1.5);
                ctx.fillStyle = barGrad;
              }
            }
          }
          ctx.globalAlpha = 1;

          if (isFullSpectrum) {
            ctx.save();
            ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
            ctx.font = '10px var(--font-mono)';
            ctx.textAlign = 'center';
            const markers = [
              { x: width * 0.08, label: '120Hz' },
              { x: width * 0.34, label: '500Hz' },
              { x: width * 0.62, label: '2kHz' },
              { x: width * 0.88, label: '6kHz' },
            ];
            for (const m of markers) {
              ctx.fillText(m.label, m.x, height - 4);
            }
            ctx.restore();
          }
        }

        // 2. Real-Time Time-Domain Oscilloscope Curve
        if (displayMode === 'hybrid' || displayMode === 'waveform') {
          const samples = 96;
          const stepX = width / (samples - 1);
          const ampScale = height * 0.4;

          const points: Array<{ x: number; y: number }> = [];
          for (let i = 0; i < samples; i++) {
            let yNorm = 0;
            if (hasLiveAnalyser) {
              const idx = Math.min(
                timeData.length - 1,
                Math.floor((i / (samples - 1)) * (timeData.length - 1)),
              );
              yNorm = Math.max(-1, Math.min(1, ((timeData[idx] - 128) / 128) * gain));
            } else if (storeState.audioLevel > 0.01 && (isSpeaking || isListening)) {
              const env = Math.sin((i / (samples - 1)) * Math.PI);
              yNorm =
                Math.sin(phase * 3.1 + i * 0.32) *
                Math.min(0.85, storeState.audioLevel * gain) *
                env;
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
          ctx.lineWidth = displayMode === 'waveform' ? 2.25 : 1.75;
          ctx.shadowColor = primaryColor;
          ctx.shadowBlur = isSpeaking || isListening ? 11 : 0;
          ctx.stroke();

          if (displayMode === 'waveform') {
            ctx.shadowBlur = 0;
            ctx.lineTo(width, midY);
            ctx.lineTo(0, midY);
            ctx.closePath();
            const areaGrad = ctx.createLinearGradient(0, midY - ampScale, 0, midY + ampScale);
            areaGrad.addColorStop(0, 'rgba(34, 211, 238, 0.25)');
            areaGrad.addColorStop(0.5, 'rgba(34, 211, 238, 0.03)');
            areaGrad.addColorStop(1, 'rgba(34, 211, 238, 0.25)');
            ctx.fillStyle = areaGrad;
            ctx.fill();
          }
          ctx.restore();
        }
      }

      // 3. Speech Synthesis Controller Synced Playhead (when active audio has duration)
      if (currentPlayback.active && currentPlayback.duration > 0) {
        const playX = Math.max(1, Math.min(width - 1, currentPlayback.progress * width));
        ctx.save();
        ctx.fillStyle = 'rgba(34, 211, 238, 0.06)';
        ctx.fillRect(0, 0, playX, height);

        ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(playX, 0);
        ctx.lineTo(playX, height);
        ctx.stroke();
        ctx.restore();
      }

      // 4. Interactive Ripple on Canvas Click
      if (rippleRef.current.active) {
        const rp = rippleRef.current;
        ctx.save();
        ctx.strokeStyle = `rgba(103, 232, 249, ${rp.alpha.toFixed(2)})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(rp.xRatio * width, midY, rp.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        rp.radius += 5.5;
        rp.alpha *= 0.91;
        if (rp.alpha < 0.03) {
          rp.active = false;
        }
      }

      // 5. Interactive Hover Crosshair & Frequency/Time Inspection Readout
      if (hoverRef.current.active) {
        const hx = Math.max(0, Math.min(width, hoverRef.current.xRatio * width));
        ctx.save();
        ctx.strokeStyle = 'rgba(103, 232, 249, 0.45)';
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(hx, 0);
        ctx.lineTo(hx, height);
        ctx.stroke();
        ctx.setLineDash([]);

        let label = '';
        if (currentPlayback.active && currentPlayback.duration > 0) {
          const seekSec = hoverRef.current.xRatio * currentPlayback.duration;
          label = `Seek ${formatClockSeconds(seekSec)}`;
        } else {
          const barIdx = Math.min(
            barCount - 1,
            Math.max(0, Math.floor(hoverRef.current.xRatio * barCount)),
          );
          const sampleRate = effectiveAnalyser?.context.sampleRate || 48000;
          const fftSize = effectiveAnalyser?.fftSize || 512;
          const maxHz = (sampleRate / 2) * 0.72;
          const approxHz = Math.round(Math.pow(barIdx / barCount, 1.35) * maxHz);
          const bandPct = Math.round((smoothedBars[barIdx] || 0) * 100);
          label = `${approxHz} Hz · ${bandPct}%${fftSize ? '' : ''}`;
        }

        ctx.font = '10px var(--font-mono)';
        const textW = ctx.measureText(label).width + 12;
        const boxX = Math.min(width - textW - 6, Math.max(6, hx - textW / 2));
        ctx.fillStyle = 'rgba(2, 6, 13, 0.9)';
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.4)';
        ctx.beginPath();
        ctx.roundRect(boxX, 6, textW, 18, 4);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#a5f3fc';
        ctx.textAlign = 'left';
        ctx.fillText(label, boxX + 6, 18.5);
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
  }, [effectiveAnalyser, effectiveMode, displayMode, smoothMode]);

  const seekFromPointer = (clientX: number) => {
    const container = containerRef.current;
    if (!container || !sharedController || playbackState.duration <= 0) return;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    sharedController.seek(ratio * playbackState.duration);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const xRatio = rect.width > 0 ? Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) : 0.5;
    rippleRef.current = { active: true, xRatio, radius: 4, alpha: 0.75 };

    if (sharedController && playbackState.active && playbackState.duration > 0) {
      isScrubbingRef.current = true;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      seekFromPointer(e.clientX);
    } else {
      playStarkCue('pulse');
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    hoverRef.current = {
      active: true,
      xRatio: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      yRatio: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
    if (isScrubbingRef.current) {
      seekFromPointer(e.clientX);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isScrubbingRef.current) {
      isScrubbingRef.current = false;
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    }
  };

  const handlePointerLeave = () => {
    hoverRef.current.active = false;
    isScrubbingRef.current = false;
  };

  const statusLabel =
    effectiveMode === 'speaking'
      ? 'Synthesizing Speech'
      : playbackState.active && playbackState.isPaused
        ? 'Speech Paused'
        : effectiveMode === 'listening'
          ? 'Capturing Microphone'
          : effectiveMode === 'thinking'
            ? 'Reasoning'
            : effectiveMode === 'halted'
              ? 'Halted'
              : 'Standby';

  return (
    <div className="space-y-2.5">
      {/* Top Status & Mode Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-slate-400">
          Real-Time Acoustic Visualizer
          <span className="mx-1.5 text-slate-600" aria-hidden="true">
            ·
          </span>
          <span
            className={
              effectiveMode === 'speaking'
                ? 'text-cyan-300 font-medium'
                : effectiveMode === 'listening'
                  ? 'text-sky-300 font-medium'
                  : 'text-slate-300'
            }
          >
            {statusLabel}
          </span>
        </div>

        <div className="text-[11px] font-mono tabular-nums text-slate-400">
          {telemetry.peakHz !== null ? `${telemetry.peakHz} Hz` : '-- Hz'} · {telemetry.levelPct}%
          {telemetry.rmsDb !== null ? ` · ${telemetry.rmsDb} dB` : ''}
        </div>
      </div>

      {/* Interactive Display & Sensitivity Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label="Waveform display mode"
          className="inline-flex items-center gap-0.5 rounded-md bg-[#02060D] p-0.5 border border-cyan-500/20"
        >
          {DISPLAY_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                playStarkCue('nav');
                setDisplayMode(opt.id);
              }}
              className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                displayMode === opt.id
                  ? 'bg-cyan-500/20 text-cyan-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <div
            role="group"
            aria-label="Visualizer gain scale"
            className="inline-flex items-center gap-0.5 rounded-md bg-[#02060D] p-0.5 border border-cyan-500/20"
          >
            {GAIN_OPTIONS.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGainScale(g)}
                className={`px-1.5 py-0.5 text-[10px] font-mono tabular-nums rounded transition-colors ${
                  gainScale === g
                    ? 'bg-cyan-500/20 text-cyan-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {g}x
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setSmoothMode((prev) => (prev === 'crisp' ? 'smooth' : 'crisp'))}
            className="px-2 py-1 text-[10px] font-mono rounded-md bg-[#02060D] border border-cyan-500/20 text-slate-300 hover:text-cyan-200 transition-colors whitespace-nowrap shrink-0"
            title="Toggle FFT smoothing response"
          >
            {smoothMode === 'crisp' ? 'Fast FFT' : 'Smooth FFT'}
          </button>
        </div>
      </div>

      {/* Interactive High-DPI Canvas */}
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerLeave}
        onPointerLeave={handlePointerLeave}
        title={
          playbackState.active && playbackState.duration > 0
            ? 'Click or drag to seek synthesized speech · Hover to inspect'
            : 'Hover to inspect frequency bands · Click for harmonic pulse'
        }
        className="w-full h-48 rounded-lg bg-[#02060D] border border-cyan-500/20 overflow-hidden cursor-crosshair select-none"
      >
        <canvas ref={canvasRef} className="w-full h-full block" />
      </div>

      {/* Synced Speech Synthesis Controller Transport Bar */}
      {(playbackState.active || canReplay) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-cyan-500/20 bg-[#02060D] px-2.5 py-1.5 text-xs">
          <div className="flex items-center gap-1.5">
            {playbackState.active && sharedController ? (
              <>
                <button
                  type="button"
                  onClick={() => void sharedController.togglePlayPause()}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-cyan-500/20 text-cyan-200 hover:bg-cyan-500/30 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  {playbackState.isPlaying ? (
                    <>
                      <Pause className="w-3 h-3" /> Pause
                    </>
                  ) : (
                    <>
                      <Play className="w-3 h-3" /> Resume
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    sharedController.seek(0);
                    void sharedController.resume();
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-cyan-500/20 text-slate-300 hover:text-cyan-200 text-[11px] transition-colors whitespace-nowrap shrink-0"
                  title="Restart speech playback"
                >
                  <RotateCcw className="w-3 h-3" /> Replay
                </button>
              </>
            ) : (
              onRequestReplay && (
                <button
                  type="button"
                  onClick={onRequestReplay}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-cyan-500/15 border border-cyan-500/30 text-cyan-200 hover:bg-cyan-500/25 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  <Play className="w-3 h-3" /> Replay Last Speech
                </button>
              )
            )}
          </div>

          {playbackState.active ? (
            <div className="flex items-center gap-2.5 flex-1 min-w-[140px] max-w-[240px]">
              <input
                type="range"
                aria-label="Speech synthesis playback position"
                min={0}
                max={Math.max(0.1, playbackState.duration || 1)}
                step={0.05}
                value={playbackState.currentTime}
                disabled={!sharedController || playbackState.duration <= 0}
                onChange={(e) => sharedController?.seek(Number(e.target.value))}
                className="flex-1 h-1 accent-cyan-400 cursor-pointer"
              />
              <span className="text-[11px] font-mono tabular-nums text-slate-300 shrink-0">
                {formatClockSeconds(playbackState.currentTime)} /{' '}
                {formatClockSeconds(playbackState.duration)}
              </span>
            </div>
          ) : (
            <span className="text-[11px] font-mono text-slate-500">
              Speech synth ready for playback
            </span>
          )}
        </div>
      )}
    </div>
  );
}
