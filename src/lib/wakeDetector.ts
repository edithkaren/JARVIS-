import { authedFetch } from './apiClient';
import { playStarkCue } from './starkSound';
import type { WakeStage } from '../types/jarvis';

export interface WakeMicTelemetry {
  peak: number;
  rms: number;
  noiseFloor: number;
}

export interface ComputedWakeThresholds {
  highPassCutoffHz: number;
  minNoiseFloor: number;
  effectiveFloor: number;
  speechGate: number;
}

interface WakeDetectorCallbacks {
  customPhrases?: string[];
  sensitivity?: number;
  noiseThreshold?: number;
  onStateChange: (state: {
    stage: WakeStage;
    statusText: string;
    transcript?: string;
  }) => void;
  onAudioLevel?: (telemetry: WakeMicTelemetry) => void;
  onWoken: (transcript: string) => void;
  onError: (message: string) => void;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clampUnit(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function computeWakeThresholds(
  sensitivity: number,
  noiseThreshold: number,
  measuredNoiseFloor = 0.015,
): ComputedWakeThresholds {
  const s = clampUnit(sensitivity, 0.1, 1.0);
  const n = clampUnit(noiseThreshold, 0.0, 1.0);
  const highPassCutoffHz = Math.round(60 + n * 360);
  const minNoiseFloor = 0.006 + n * 0.054;
  const effectiveFloor = Math.max(minNoiseFloor, measuredNoiseFloor);
  const speechGate = Math.max(
    0.018 + n * 0.045,
    effectiveFloor * lerp(2.8, 1.5, s),
  );

  return {
    highPassCutoffHz,
    minNoiseFloor,
    effectiveFloor,
    speechGate,
  };
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex?: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstanceLike;

function normalizeSpeechText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchesWakePhrase(raw: string, customPhrases: string[] = []): boolean {
  const normalized = normalizeSpeechText(raw);
  if (!normalized) return false;

  const builtInMatch =
    /\b(wake\s*up|wakeup)\s+(please\s+)?(jarvis|jervis|jarvish|jarves)\b/.test(normalized) ||
    /\b(jarvis|jervis|jarvish|jarves)\s+(please\s+)?(wake\s*up|wakeup)\b/.test(normalized);
  if (builtInMatch) return true;

  for (const phrase of customPhrases) {
    const cleanPhrase = normalizeSpeechText(phrase);
    if (cleanPhrase.length < 2) continue;
    const escaped = cleanPhrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(?:^|\\s)${escaped}(?:\\s|$)`, 'i');
    if (regex.test(normalized)) {
      return true;
    }
  }
  return false;
}

export class VoiceWakeDetector {
  private callbacks: WakeDetectorCallbacks;
  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private highPassFilter: BiquadFilterNode | null = null;
  private analyser: AnalyserNode | null = null;
  private sampleTimer: number | null = null;
  private speechRestartTimer: number | null = null;
  private rearmsTimer: number | null = null;
  private clipTimer: number | null = null;
  private speechRecognition: SpeechRecognitionInstanceLike | null = null;
  private fallbackRecorder: MediaRecorder | null = null;

  private running = false;
  private stage: WakeStage = 'off';
  private customPhrases: string[] = [];
  private sensitivity = 0.65;
  private noiseThreshold = 0.35;
  private noiseFloor = 0.015;
  private lastTelemetryAt = 0;
  private speechApiActive = false;
  private wakeCooldownUntil = 0;
  private fallbackCapturing = false;
  private fallbackVerifying = false;

  constructor(callbacks: WakeDetectorCallbacks) {
    this.callbacks = callbacks;
    this.customPhrases = callbacks.customPhrases ?? ['Wake up JARVIS'];
    if (typeof callbacks.sensitivity === 'number') {
      this.sensitivity = clampUnit(callbacks.sensitivity, 0.1, 1.0);
    }
    if (typeof callbacks.noiseThreshold === 'number') {
      this.noiseThreshold = clampUnit(callbacks.noiseThreshold, 0.0, 1.0);
    }
  }

  public setCustomPhrases(phrases: string[]): void {
    this.customPhrases = phrases.length > 0 ? phrases : ['Wake up JARVIS'];
  }

  public setAudioThresholds(thresholds: {
    sensitivity?: number;
    noiseThreshold?: number;
  }): void {
    if (typeof thresholds.sensitivity === 'number') {
      this.sensitivity = clampUnit(thresholds.sensitivity, 0.1, 1.0);
    }
    if (typeof thresholds.noiseThreshold === 'number') {
      this.noiseThreshold = clampUnit(thresholds.noiseThreshold, 0.0, 1.0);
      if (this.highPassFilter && this.audioCtx) {
        this.highPassFilter.frequency.setTargetAtTime(
          this.getHighPassCutoffHz(),
          this.audioCtx.currentTime,
          0.03,
        );
      }
    }
  }

  private getHighPassCutoffHz(): number {
    return computeWakeThresholds(this.sensitivity, this.noiseThreshold).highPassCutoffHz;
  }

  public isRunning(): boolean {
    return this.running;
  }

  private getPromptPhrase(): string {
    return this.customPhrases[0] || 'Wake up JARVIS';
  }

  public async start(): Promise<void> {
    if (this.running) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: this.noiseThreshold >= 0.5,
          autoGainControl: true,
        },
      });
      this.stream = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        throw new Error('Web Audio API is unavailable in this browser.');
      }

      const audioCtx = new AudioCtx();
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
      }
      const source = audioCtx.createMediaStreamSource(stream);
      const highPass = audioCtx.createBiquadFilter();
      highPass.type = 'highpass';
      highPass.frequency.value = this.getHighPassCutoffHz();
      highPass.Q.value = 0.707;

      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.25;
      source.connect(highPass);
      highPass.connect(analyser);

      this.audioCtx = audioCtx;
      this.highPassFilter = highPass;
      this.analyser = analyser;
      this.running = true;
      this.noiseFloor = Math.max(0.015, 0.006 + this.noiseThreshold * 0.054);
      this.wakeCooldownUntil = 0;

      const promptPhrase = this.getPromptPhrase();
      this.setStage('armed', `Listening for "${promptPhrase}"...`);

      // Start continuous low-latency Web Speech API recognition
      this.startSpeechRecognition();

      const timeBuf = new Float32Array(analyser.fftSize);
      let speechQuietSince = 0;

      this.sampleTimer = window.setInterval(() => {
        if (!this.running || !this.analyser) return;

        this.analyser.getFloatTimeDomainData(timeBuf);

        let peak = 0;
        let sumSq = 0;
        for (let i = 0; i < timeBuf.length; i++) {
          const v = Math.abs(timeBuf[i]);
          if (v > peak) peak = v;
          sumSq += v * v;
        }
        const rms = Math.sqrt(sumSq / timeBuf.length);

        const now = performance.now();
        const thresholds = computeWakeThresholds(
          this.sensitivity,
          this.noiseThreshold,
          this.noiseFloor,
        );
        const { minNoiseFloor, effectiveFloor } = thresholds;

        if (this.callbacks.onAudioLevel && now - this.lastTelemetryAt >= 68) {
          this.lastTelemetryAt = now;
          this.callbacks.onAudioLevel({
            peak,
            rms,
            noiseFloor: effectiveFloor,
          });
        }

        if (rms < effectiveFloor * 2.0) {
          this.noiseFloor = Math.max(minNoiseFloor, this.noiseFloor * 0.95 + rms * 0.05);
        }

        // If Web Speech API is unavailable, fall back to VAD-triggered clip transcription
        if (
          !this.speechApiActive &&
          now >= this.wakeCooldownUntil &&
          !this.fallbackVerifying &&
          this.stage !== 'woken'
        ) {
          if (rms >= thresholds.speechGate) {
            speechQuietSince = 0;
            if (!this.fallbackCapturing) {
              this.startFallbackClip();
            }
          } else if (this.fallbackCapturing) {
            if (speechQuietSince === 0) {
              speechQuietSince = now;
            } else if (now - speechQuietSince > 850) {
              speechQuietSince = 0;
              this.stopFallbackClip();
            }
          }
        }
      }, 40);
    } catch (err) {
      this.stop();
      const message =
        err instanceof Error
          ? err.message
          : 'Microphone access required for voice wake-up.';
      this.callbacks.onStateChange({
        stage: 'error',
        statusText: message,
      });
      this.callbacks.onError(message);
    }
  }

  public stop(): void {
    this.running = false;
    this.clearTimers();
    this.stopSpeechRecognition();
    this.abortFallbackRecorder();

    if (this.sampleTimer !== null) {
      window.clearInterval(this.sampleTimer);
      this.sampleTimer = null;
    }
    if (this.highPassFilter) {
      try {
        this.highPassFilter.disconnect();
      } catch {
        // Ignore disconnect error
      }
      this.highPassFilter = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => undefined);
      this.audioCtx = null;
    }
    this.analyser = null;
    this.stage = 'off';
    this.callbacks.onAudioLevel?.({ peak: 0, rms: 0, noiseFloor: 0 });
  }

  private setStage(stage: WakeStage, statusText: string, transcript?: string): void {
    this.stage = stage;
    this.callbacks.onStateChange({ stage, statusText, transcript });
  }

  private clearTimers(): void {
    if (this.speechRestartTimer !== null) {
      window.clearTimeout(this.speechRestartTimer);
      this.speechRestartTimer = null;
    }
    if (this.rearmsTimer !== null) {
      window.clearTimeout(this.rearmsTimer);
      this.rearmsTimer = null;
    }
    if (this.clipTimer !== null) {
      window.clearTimeout(this.clipTimer);
      this.clipTimer = null;
    }
  }

  private startSpeechRecognition(): void {
    const SpeechCtor =
      (window as unknown as { SpeechRecognition?: SpeechRecognitionCtor }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: SpeechRecognitionCtor })
        .webkitSpeechRecognition;

    if (!SpeechCtor || !this.running) {
      this.speechApiActive = false;
      return;
    }

    try {
      const rec = new SpeechCtor();
      rec.lang = 'en-US';
      rec.continuous = true;
      rec.interimResults = true;
      this.speechApiActive = true;

      rec.onresult = (event) => {
        if (!this.running || performance.now() < this.wakeCooldownUntil) return;
        const startIdx = typeof event.resultIndex === 'number' ? Math.max(0, event.resultIndex - 1) : 0;
        let combined = '';
        for (let i = startIdx; i < event.results.length; i++) {
          combined += ` ${event.results[i][0]?.transcript || ''}`;
        }
        const trimmed = combined.trim();
        if (!trimmed) return;

        if (matchesWakePhrase(trimmed, this.customPhrases)) {
          this.confirmWake(trimmed);
        } else if (this.stage === 'armed') {
          this.setStage('awaiting_phrase', `Listening for "${this.getPromptPhrase()}"...`, trimmed);
        }
      };

      rec.onerror = () => {
        this.speechApiActive = false;
      };

      rec.onend = () => {
        this.speechRecognition = null;
        if (this.running && this.speechApiActive) {
          if (this.speechRestartTimer !== null) {
            window.clearTimeout(this.speechRestartTimer);
          }
          this.speechRestartTimer = window.setTimeout(() => {
            if (this.running) {
              this.startSpeechRecognition();
            }
          }, 350);
        }
      };

      rec.start();
      this.speechRecognition = rec;
    } catch {
      this.speechApiActive = false;
      this.speechRecognition = null;
    }
  }

  private stopSpeechRecognition(): void {
    this.speechApiActive = false;
    if (this.speechRecognition) {
      try {
        this.speechRecognition.onend = null;
        this.speechRecognition.abort();
      } catch {
        // Ignore abort error
      }
      this.speechRecognition = null;
    }
  }

  private startFallbackClip(): void {
    if (!this.running || !this.stream || this.fallbackCapturing || this.fallbackVerifying) return;
    try {
      const recorder = new MediaRecorder(this.stream);
      const chunks: BlobPart[] = [];
      this.fallbackCapturing = true;
      this.setStage('awaiting_phrase', `Voice detected — checking for "${this.getPromptPhrase()}"...`);

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = async () => {
        this.fallbackCapturing = false;
        this.fallbackRecorder = null;
        if (this.clipTimer !== null) {
          window.clearTimeout(this.clipTimer);
          this.clipTimer = null;
        }
        if (!this.running || performance.now() < this.wakeCooldownUntil) return;

        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 600) {
          this.setStage('armed', `Listening for "${this.getPromptPhrase()}"...`);
          return;
        }

        this.fallbackVerifying = true;
        this.setStage('verifying', `Verifying "${this.getPromptPhrase()}"...`);
        try {
          const buf = await blob.arrayBuffer();
          let binary = '';
          const bytes = new Uint8Array(buf);
          for (let i = 0; i < bytes.byteLength; i++) {
            binary += String.fromCharCode(bytes[i]);
          }
          const stt = await authedFetch<{ transcript: string }>('/api/voice/transcribe', {
            method: 'POST',
            body: JSON.stringify({
              audioBase64: btoa(binary),
              mimeType: recorder.mimeType || 'audio/webm',
            }),
          });
          if (!this.running) return;
          if (matchesWakePhrase(stt.transcript, this.customPhrases)) {
            this.confirmWake(stt.transcript);
          } else {
            this.setStage(
              'armed',
              stt.transcript
                ? `Heard "${stt.transcript}" — say "${this.getPromptPhrase()}"`
                : `Listening for "${this.getPromptPhrase()}"...`,
              stt.transcript,
            );
          }
        } catch {
          if (this.running) {
            this.setStage('armed', `Listening for "${this.getPromptPhrase()}"...`);
          }
        } finally {
          this.fallbackVerifying = false;
        }
      };

      this.fallbackRecorder = recorder;
      recorder.start();
      this.clipTimer = window.setTimeout(() => {
        this.stopFallbackClip();
      }, 3600);
    } catch {
      this.fallbackCapturing = false;
      this.fallbackRecorder = null;
    }
  }

  private stopFallbackClip(): void {
    if (this.fallbackRecorder && this.fallbackRecorder.state !== 'inactive') {
      try {
        this.fallbackRecorder.stop();
      } catch {
        // Ignore stop error
      }
    }
  }

  private abortFallbackRecorder(): void {
    this.fallbackCapturing = false;
    this.fallbackVerifying = false;
    if (this.fallbackRecorder && this.fallbackRecorder.state !== 'inactive') {
      try {
        this.fallbackRecorder.onstop = null;
        this.fallbackRecorder.stop();
      } catch {
        // Ignore stop error
      }
    }
    this.fallbackRecorder = null;
  }

  private confirmWake(transcript: string): void {
    if (performance.now() < this.wakeCooldownUntil) return;
    this.wakeCooldownUntil = performance.now() + 4000;
    this.abortFallbackRecorder();

    playStarkCue('confirm');
    this.setStage('woken', 'JARVIS awakened — ready for command', transcript);
    this.callbacks.onWoken(transcript);

    if (this.rearmsTimer !== null) {
      window.clearTimeout(this.rearmsTimer);
    }
    this.rearmsTimer = window.setTimeout(() => {
      if (this.running && this.stage === 'woken') {
        this.setStage('armed', `Listening for "${this.getPromptPhrase()}"...`);
      }
    }, 3500);
  }
}
