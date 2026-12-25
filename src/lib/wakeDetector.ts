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
  clapThreshold: number;
  speechGate: number;
  minHighEnergy: number;
  sharpAttackRatio: number;
}

interface WakeDetectorCallbacks {
  customPhrases?: string[];
  sensitivity?: number;
  noiseThreshold?: number;
  onStateChange: (state: {
    stage: WakeStage;
    clapCount: number;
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
  const minClapPeak = lerp(0.34, 0.08, s);
  const noiseMultiplier = lerp(5.6, 2.4, s);
  const clapThreshold = Math.max(minClapPeak, effectiveFloor * noiseMultiplier);
  const speechGate = Math.max(
    0.022 + n * 0.045,
    effectiveFloor * lerp(2.6, 1.65, s),
  );
  const minHighEnergy = lerp(34, 12, s) + n * 14;
  const sharpAttackRatio = lerp(1.95, 1.28, s);

  return {
    highPassCutoffHz,
    minNoiseFloor,
    effectiveFloor,
    clapThreshold,
    speechGate,
    minHighEnergy,
    sharpAttackRatio,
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

export class DoubleClapWakeDetector {
  private callbacks: WakeDetectorCallbacks;
  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private highPassFilter: BiquadFilterNode | null = null;
  private analyser: AnalyserNode | null = null;
  private sampleTimer: number | null = null;
  private clapResetTimer: number | null = null;
  private phraseDeadlineTimer: number | null = null;
  private phraseClipTimer: number | null = null;
  private rearmsTimer: number | null = null;
  private speechRecognition: SpeechRecognitionInstanceLike | null = null;
  private phraseRecorder: MediaRecorder | null = null;

  private running = false;
  private stage: WakeStage = 'off';
  private customPhrases: string[] = [];
  private sensitivity = 0.65;
  private noiseThreshold = 0.35;
  private noiseFloor = 0.015;
  private prevPeak = 0;
  private lastClapAt = 0;
  private lastTelemetryAt = 0;
  private phraseWindowActive = false;
  private phraseResolved = false;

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
      this.prevPeak = 0;
      this.lastClapAt = 0;

      this.setStage('armed', 0, 'Listening for 2 claps...');

      const timeBuf = new Float32Array(analyser.fftSize);
      const freqBuf = new Uint8Array(analyser.frequencyBinCount);
      const sampleRate = audioCtx.sampleRate || 48000;
      const binHz = sampleRate / analyser.fftSize;
      const highStartBin = Math.max(1, Math.floor(1100 / binHz));

      let speechSawEnergy = false;
      let speechQuietSince = 0;

      this.sampleTimer = window.setInterval(() => {
        if (!this.running || !this.analyser) return;

        this.analyser.getFloatTimeDomainData(timeBuf);
        this.analyser.getByteFrequencyData(freqBuf);

        let peak = 0;
        let sumSq = 0;
        for (let i = 0; i < timeBuf.length; i++) {
          const v = Math.abs(timeBuf[i]);
          if (v > peak) peak = v;
          sumSq += v * v;
        }
        const rms = Math.sqrt(sumSq / timeBuf.length);

        let highSum = 0;
        let highCount = 0;
        for (let i = highStartBin; i < Math.min(freqBuf.length, highStartBin + 120); i++) {
          highSum += freqBuf[i];
          highCount++;
        }
        const highEnergyAvg = highCount > 0 ? highSum / highCount : 0;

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

        if (this.stage === 'awaiting_phrase' && this.phraseWindowActive && !this.phraseResolved) {
          if (rms > thresholds.speechGate) {
            speechSawEnergy = true;
            speechQuietSince = 0;
          } else if (speechSawEnergy) {
            if (speechQuietSince === 0) {
              speechQuietSince = now;
            } else if (now - speechQuietSince > 950) {
              speechSawEnergy = false;
              speechQuietSince = 0;
              this.finishPhraseClipForStt();
            }
          }
          this.prevPeak = peak;
          return;
        }

        if (this.stage === 'armed' || this.stage === 'clap_1') {
          if (rms < effectiveFloor * 2.1) {
            this.noiseFloor = Math.max(minNoiseFloor, this.noiseFloor * 0.94 + rms * 0.06);
          }

          const sharpAttack = peak >= Math.max(0.02, this.prevPeak) * thresholds.sharpAttackRatio;
          const rmsAboveNoise = rms >= minNoiseFloor * 0.85;
          const debounceOk = now - this.lastClapAt >= 180;

          if (
            peak >= thresholds.clapThreshold &&
            sharpAttack &&
            highEnergyAvg >= thresholds.minHighEnergy &&
            rmsAboveNoise &&
            debounceOk
          ) {
            this.lastClapAt = now;
            this.handleClapImpulse();
          }
        }

        this.prevPeak = peak;
      }, 28);
    } catch (err) {
      this.stop();
      const message =
        err instanceof Error
          ? err.message
          : 'Microphone access required for double-clap wake-up.';
      this.callbacks.onStateChange({
        stage: 'error',
        clapCount: 0,
        statusText: message,
      });
      this.callbacks.onError(message);
    }
  }

  public stop(): void {
    this.running = false;
    this.clearTimers();
    this.cleanupPhraseListeners();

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

  private setStage(
    stage: WakeStage,
    clapCount: number,
    statusText: string,
    transcript?: string,
  ): void {
    this.stage = stage;
    this.callbacks.onStateChange({ stage, clapCount, statusText, transcript });
  }

  private clearTimers(): void {
    if (this.clapResetTimer !== null) {
      window.clearTimeout(this.clapResetTimer);
      this.clapResetTimer = null;
    }
    if (this.phraseDeadlineTimer !== null) {
      window.clearTimeout(this.phraseDeadlineTimer);
      this.phraseDeadlineTimer = null;
    }
    if (this.phraseClipTimer !== null) {
      window.clearTimeout(this.phraseClipTimer);
      this.phraseClipTimer = null;
    }
    if (this.rearmsTimer !== null) {
      window.clearTimeout(this.rearmsTimer);
      this.rearmsTimer = null;
    }
  }

  private handleClapImpulse(): void {
    if (this.stage === 'armed') {
      playStarkCue('nav');
      this.setStage('clap_1', 1, 'Clap 1/2 detected — clap once more');
      if (this.clapResetTimer !== null) {
        window.clearTimeout(this.clapResetTimer);
      }
      this.clapResetTimer = window.setTimeout(() => {
        if (this.running && this.stage === 'clap_1') {
          this.setStage('armed', 0, 'Listening for 2 claps...');
        }
      }, 1600);
      return;
    }

    if (this.stage === 'clap_1') {
      if (this.clapResetTimer !== null) {
        window.clearTimeout(this.clapResetTimer);
        this.clapResetTimer = null;
      }
      playStarkCue('pulse');
      this.enterPhraseWindow();
    }
  }

  private enterPhraseWindow(): void {
    if (!this.running || !this.stream) return;
    this.phraseWindowActive = true;
    this.phraseResolved = false;
    const promptPhrase = this.customPhrases[0] || 'Wake up JARVIS';
    this.setStage(
      'awaiting_phrase',
      2,
      `2/2 Claps confirmed — say "${promptPhrase}"`,
    );

    // Engine A: Low-latency Web Speech API recognition (Chrome/Edge/Safari)
    const SpeechCtor =
      (window as unknown as { SpeechRecognition?: SpeechRecognitionCtor }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: SpeechRecognitionCtor })
        .webkitSpeechRecognition;

    if (SpeechCtor) {
      try {
        const rec = new SpeechCtor();
        rec.lang = 'en-US';
        rec.continuous = true;
        rec.interimResults = true;
        rec.onresult = (event) => {
          if (this.phraseResolved || !this.running) return;
          let fullText = '';
          for (let i = 0; i < event.results.length; i++) {
            fullText += ` ${event.results[i][0]?.transcript || ''}`;
          }
          if (matchesWakePhrase(fullText, this.customPhrases)) {
            this.confirmWake(fullText.trim());
          }
        };
        rec.onerror = () => undefined;
        rec.start();
        this.speechRecognition = rec;
      } catch {
        this.speechRecognition = null;
      }
    }

    // Engine B: Parallel MediaRecorder clip -> Gemini /api/voice/transcribe fallback
    try {
      const recorder = new MediaRecorder(this.stream);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = async () => {
        if (this.phraseResolved || !this.running) return;
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 500) {
          this.failPhraseWindow('No speech detected — listening for 2 claps...');
          return;
        }
        this.setStage('verifying', 2, `Verifying "${promptPhrase}" command...`);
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
          if (this.phraseResolved || !this.running) return;
          if (matchesWakePhrase(stt.transcript, this.customPhrases)) {
            this.confirmWake(stt.transcript);
          } else {
            this.failPhraseWindow(
              stt.transcript
                ? `Heard "${stt.transcript}" — listening for 2 claps...`
                : 'Phrase not recognized — listening for 2 claps...',
              stt.transcript,
            );
          }
        } catch {
          if (!this.phraseResolved && this.running) {
            this.failPhraseWindow('Could not verify phrase — listening for 2 claps...');
          }
        }
      };
      this.phraseRecorder = recorder;
      recorder.start();
    } catch {
      this.phraseRecorder = null;
    }

    // Auto-stop fallback clip after 4.2s if Web Speech hasn't resolved yet
    this.phraseClipTimer = window.setTimeout(() => {
      if (!this.phraseResolved && this.running) {
        this.finishPhraseClipForStt();
      }
    }, 4200);

    // Hard timeout at 7.0s
    this.phraseDeadlineTimer = window.setTimeout(() => {
      if (!this.phraseResolved && this.running) {
        this.failPhraseWindow('Wake phrase timed out — listening for 2 claps...');
      }
    }, 7000);
  }

  private finishPhraseClipForStt(): void {
    if (this.phraseRecorder && this.phraseRecorder.state !== 'inactive') {
      try {
        this.phraseRecorder.stop();
      } catch {
        // Ignore stop error
      }
    }
  }

  private cleanupPhraseListeners(): void {
    this.phraseWindowActive = false;
    if (this.speechRecognition) {
      try {
        this.speechRecognition.abort();
      } catch {
        // Ignore abort error
      }
      this.speechRecognition = null;
    }
    if (this.phraseRecorder && this.phraseRecorder.state !== 'inactive') {
      try {
        this.phraseRecorder.stop();
      } catch {
        // Ignore stop error
      }
    }
    this.phraseRecorder = null;
  }

  private failPhraseWindow(statusText: string, transcript?: string): void {
    this.phraseResolved = true;
    if (this.phraseDeadlineTimer !== null) {
      window.clearTimeout(this.phraseDeadlineTimer);
      this.phraseDeadlineTimer = null;
    }
    if (this.phraseClipTimer !== null) {
      window.clearTimeout(this.phraseClipTimer);
      this.phraseClipTimer = null;
    }
    this.cleanupPhraseListeners();
    this.setStage('armed', 0, statusText, transcript);
  }

  private confirmWake(transcript: string): void {
    if (this.phraseResolved) return;
    this.phraseResolved = true;
    if (this.phraseDeadlineTimer !== null) {
      window.clearTimeout(this.phraseDeadlineTimer);
      this.phraseDeadlineTimer = null;
    }
    if (this.phraseClipTimer !== null) {
      window.clearTimeout(this.phraseClipTimer);
      this.phraseClipTimer = null;
    }
    this.cleanupPhraseListeners();

    playStarkCue('confirm');
    this.setStage('woken', 2, 'JARVIS awakened — ready for command', transcript);
    this.callbacks.onWoken(transcript);

    this.rearmsTimer = window.setTimeout(() => {
      if (this.running && this.stage === 'woken') {
        this.setStage('armed', 0, 'Listening for 2 claps...');
      }
    }, 3500);
  }
}
