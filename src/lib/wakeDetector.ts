import { authedFetch } from './apiClient';
import { playStarkCue } from './starkSound';
import type { WakeStage } from '../types/jarvis';

interface WakeDetectorCallbacks {
  customPhrases?: string[];
  onStateChange: (state: {
    stage: WakeStage;
    clapCount: number;
    statusText: string;
    transcript?: string;
  }) => void;
  onWoken: (transcript: string) => void;
  onError: (message: string) => void;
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
  private noiseFloor = 0.015;
  private prevPeak = 0;
  private lastClapAt = 0;
  private phraseWindowActive = false;
  private phraseResolved = false;

  constructor(callbacks: WakeDetectorCallbacks) {
    this.callbacks = callbacks;
    this.customPhrases = callbacks.customPhrases ?? ['Wake up JARVIS'];
  }

  public setCustomPhrases(phrases: string[]): void {
    this.customPhrases = phrases.length > 0 ? phrases : ['Wake up JARVIS'];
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
          noiseSuppression: false,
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
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.25;
      source.connect(analyser);

      this.audioCtx = audioCtx;
      this.analyser = analyser;
      this.running = true;
      this.noiseFloor = 0.015;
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

        if (this.stage === 'awaiting_phrase' && this.phraseWindowActive && !this.phraseResolved) {
          if (rms > Math.max(0.035, this.noiseFloor * 2.2)) {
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
          if (rms < this.noiseFloor * 2.1) {
            this.noiseFloor = this.noiseFloor * 0.94 + rms * 0.06;
          }

          const threshold = Math.max(0.19, this.noiseFloor * 4.2);
          const sharpAttack = peak >= this.prevPeak * 1.65;
          const debounceOk = now - this.lastClapAt >= 180;

          if (peak >= threshold && sharpAttack && highEnergyAvg >= 24 && debounceOk) {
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
