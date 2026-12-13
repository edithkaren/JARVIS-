import { useJarvisStore } from '../store/useJarvisStore';
import type { StarkAudioPreset } from '../types/jarvis';

export type StarkCueType =
  | 'click'
  | 'nav'
  | 'activate'
  | 'pulse'
  | 'mode_wireframe'
  | 'mode_holographic'
  | 'confirm'
  | 'alert';

interface PresetStyle {
  oscPrimary: OscillatorType;
  oscSecondary: OscillatorType;
  freqMul: number;
  mechGain: number;
  toneGain: number;
  mechFreq: number;
}

const PRESET_STYLES: Record<StarkAudioPreset, PresetStyle> = {
  stark_harmonic: {
    oscPrimary: 'sine',
    oscSecondary: 'triangle',
    freqMul: 1.0,
    mechGain: 0.72,
    toneGain: 1.0,
    mechFreq: 2150,
  },
  mechanical_tactile: {
    oscPrimary: 'triangle',
    oscSecondary: 'square',
    freqMul: 0.88,
    mechGain: 1.35,
    toneGain: 0.75,
    mechFreq: 1650,
  },
  quantum_chime: {
    oscPrimary: 'sine',
    oscSecondary: 'sine',
    freqMul: 1.24,
    mechGain: 0.45,
    toneGain: 1.12,
    mechFreq: 2800,
  },
  subdued_stealth: {
    oscPrimary: 'sine',
    oscSecondary: 'sine',
    freqMul: 0.76,
    mechGain: 0.38,
    toneGain: 0.52,
    mechFreq: 1150,
  },
};

let sharedCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;
let lastExplicitCueAt = 0;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedCtx || sharedCtx.state === 'closed') {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    sharedCtx = new AudioCtx();
    noiseBuffer = null;
  }
  if (sharedCtx.state === 'suspended') {
    void sharedCtx.resume().catch(() => undefined);
  }
  return sharedCtx;
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }
  const length = Math.max(128, Math.floor(ctx.sampleRate * 0.06));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.35));
  }
  noiseBuffer = buffer;
  return buffer;
}

function scheduleTone(
  ctx: AudioContext,
  freqStart: number,
  freqEnd: number,
  delaySec: number,
  durationSec: number,
  gainPeak: number,
  type: OscillatorType = 'sine',
): void {
  const start = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(Math.max(45, freqStart), start);
  if (freqEnd !== freqStart) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(45, freqEnd), start + durationSec);
  }
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(
    Math.max(0.0002, gainPeak),
    start + Math.min(0.012, durationSec * 0.25),
  );
  gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + durationSec + 0.015);
}

function scheduleMechanicalClick(
  ctx: AudioContext,
  centerHz: number,
  delaySec: number,
  durationSec: number,
  gainPeak: number,
  q = 4.2,
): void {
  if (gainPeak <= 0.0005) return;
  const start = ctx.currentTime + delaySec;
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(Math.max(220, centerHz), start);
  filter.Q.setValueAtTime(q, start);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(gainPeak, start + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.start(start);
  src.stop(start + durationSec + 0.01);
}

function renderCue(type: StarkCueType): void {
  const { audioCuesEnabled, hudAudioProfile } = useJarvisStore.getState();
  if (!audioCuesEnabled) return;

  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const style = PRESET_STYLES[hudAudioProfile.preset] ?? PRESET_STYLES.stark_harmonic;
    const pitchRatio = Math.pow(2, hudAudioProfile.pitchShift / 12) * style.freqMul;
    const masterGain = hudAudioProfile.volume;
    const tGain = masterGain * style.toneGain;
    const mGain = hudAudioProfile.mechanicalLayer ? masterGain * style.mechGain : 0;

    const f = (hz: number) => hz * pitchRatio;
    const mf = (hz: number) => hz * Math.pow(2, hudAudioProfile.pitchShift / 24);

    switch (type) {
      case 'click': {
        scheduleMechanicalClick(ctx, mf(style.mechFreq), 0, 0.018, 0.036 * mGain, 4.8);
        scheduleTone(ctx, f(760), f(620), 0.002, 0.028, 0.018 * tGain, style.oscPrimary);
        break;
      }
      case 'nav': {
        scheduleMechanicalClick(ctx, mf(style.mechFreq * 1.1), 0, 0.02, 0.042 * mGain, 4.5);
        scheduleTone(ctx, f(880), f(1240), 0.004, 0.055, 0.032 * tGain, style.oscPrimary);
        break;
      }
      case 'activate': {
        scheduleMechanicalClick(ctx, mf(style.mechFreq * 0.95), 0, 0.024, 0.052 * mGain, 3.8);
        scheduleTone(ctx, f(520), f(960), 0.004, 0.08, 0.042 * tGain, style.oscSecondary);
        scheduleTone(ctx, f(1040), f(1480), 0.055, 0.09, 0.036 * tGain, style.oscPrimary);
        break;
      }
      case 'pulse': {
        scheduleMechanicalClick(ctx, mf(style.mechFreq * 0.8), 0, 0.03, 0.052 * mGain, 3.2);
        scheduleTone(ctx, f(220), f(620), 0.005, 0.14, 0.048 * tGain, style.oscPrimary);
        scheduleTone(ctx, f(1180), f(760), 0.04, 0.16, 0.032 * tGain, style.oscSecondary);
        break;
      }
      case 'mode_wireframe': {
        // Mechanical optical shutter + downward calibrated vector lock sweep
        scheduleMechanicalClick(ctx, mf(style.mechFreq * 0.85), 0, 0.028, 0.062 * mGain, 3.4);
        scheduleTone(ctx, f(1240), f(440), 0.006, 0.13, 0.044 * tGain, style.oscSecondary);
        scheduleMechanicalClick(ctx, mf(style.mechFreq * 1.35), 0.095, 0.02, 0.048 * mGain, 5.5);
        scheduleTone(ctx, f(680), f(920), 0.105, 0.075, 0.032 * tGain, style.oscPrimary);
        break;
      }
      case 'mode_holographic': {
        // Servo latch + shimmering upward holographic sweep
        scheduleMechanicalClick(ctx, mf(style.mechFreq), 0, 0.026, 0.056 * mGain, 3.6);
        scheduleTone(ctx, f(360), f(980), 0.008, 0.15, 0.045 * tGain, style.oscPrimary);
        scheduleTone(ctx, f(720), f(1460), 0.045, 0.14, 0.032 * tGain, style.oscSecondary);
        scheduleMechanicalClick(ctx, mf(style.mechFreq * 1.4), 0.13, 0.018, 0.038 * mGain, 5.2);
        break;
      }
      case 'confirm': {
        scheduleMechanicalClick(ctx, mf(style.mechFreq * 1.15), 0, 0.022, 0.048 * mGain, 4.6);
        scheduleTone(ctx, f(660), f(880), 0.005, 0.07, 0.042 * tGain, style.oscPrimary);
        scheduleTone(ctx, f(990), f(1320), 0.06, 0.1, 0.044 * tGain, style.oscPrimary);
        break;
      }
      case 'alert': {
        scheduleMechanicalClick(ctx, mf(style.mechFreq * 0.72), 0, 0.028, 0.06 * mGain, 3.0);
        scheduleTone(ctx, f(440), f(320), 0.005, 0.12, 0.052 * tGain, style.oscSecondary);
        scheduleTone(ctx, f(320), f(240), 0.11, 0.14, 0.046 * tGain, style.oscSecondary);
        break;
      }
    }
  } catch {
    // Ignore autoplay restrictions before user interaction
  }
}

/**
 * Plays crisp procedural StarkNet HUD audio cues without external audio assets.
 * Respects user preference and custom audio profile in `useJarvisStore`.
 */
export function playStarkCue(type: StarkCueType): void {
  if (type !== 'click') {
    lastExplicitCueAt = performance.now();
  }
  renderCue(type);
}

/**
 * Subtle sci-fi mechanical feedback for any HUD button click unless a specialized
 * cue already fired synchronously inside the button handler.
 */
export function playAutoHudClick(): void {
  if (performance.now() - lastExplicitCueAt < 85) return;
  renderCue('click');
}
