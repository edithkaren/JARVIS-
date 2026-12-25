import { useJarvisStore } from '../store/useJarvisStore';

export interface VoiceSynthesisProfile {
  voiceName: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
  voicePitch: number;
  voiceSpeed: number;
}

export const DEFAULT_VOICE_PITCH = 0;
export const DEFAULT_VOICE_SPEED = 1.0;

let sharedPlaybackCtx: AudioContext | null = null;

function getSharedPlaybackContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedPlaybackCtx || sharedPlaybackCtx.state === 'closed') {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    sharedPlaybackCtx = new AudioCtx();
  }
  return sharedPlaybackCtx;
}

export function clampVoicePitch(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_VOICE_PITCH;
  return Math.max(-6, Math.min(6, Math.round(num)));
}

export function clampVoiceSpeed(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_VOICE_SPEED;
  return Math.max(0.75, Math.min(1.5, Number(num.toFixed(2))));
}

export function formatPitchLabel(pitch: number): string {
  const p = clampVoicePitch(pitch);
  const signed = p > 0 ? `+${p}` : `${p}`;
  const descriptor =
    p <= -4
      ? 'Deep'
      : p <= -1
        ? 'Warm'
        : p === 0
          ? 'Neutral'
          : p <= 3
            ? 'Crisp'
            : 'Bright';
  return `${signed} st · ${descriptor}`;
}

export function formatSpeedLabel(speed: number): string {
  const s = clampVoiceSpeed(speed);
  const descriptor =
    s <= 0.85
      ? 'Deliberate'
      : s < 0.95
        ? 'Measured'
        : s <= 1.05
          ? 'Natural'
          : s <= 1.25
            ? 'Brisk'
            : 'Fast';
  return `${s.toFixed(2)}x · ${descriptor}`;
}

export interface SpeechSynthesisPlaybackState {
  active: boolean;
  isPlaying: boolean;
  isPaused: boolean;
  currentTime: number;
  duration: number;
  progress: number;
  playbackRate: number;
}

export interface VoiceAudioController {
  play: () => Promise<void>;
  pause: () => void;
  resume: () => Promise<void>;
  togglePlayPause: () => Promise<void>;
  seek: (seconds: number) => void;
  setPlaybackRate: (rate: number) => void;
  stop: () => void;
  getAnalyser: () => AnalyserNode | null;
  getSnapshot: () => SpeechSynthesisPlaybackState;
}

export interface VoiceAudioCallbacks {
  onEnded?: () => void;
  onError?: () => void;
  onAnalyserReady?: (analyser: AnalyserNode) => void;
  onProgress?: (state: SpeechSynthesisPlaybackState) => void;
  audioContext?: AudioContext | null;
}

const IDLE_PLAYBACK_STATE: SpeechSynthesisPlaybackState = {
  active: false,
  isPlaying: false,
  isPaused: false,
  currentTime: 0,
  duration: 0,
  progress: 0,
  playbackRate: DEFAULT_VOICE_SPEED,
};

let activeController: VoiceAudioController | null = null;
let activeAnalyserRef: AnalyserNode | null = null;
let latestPlaybackState: SpeechSynthesisPlaybackState = { ...IDLE_PLAYBACK_STATE };

type PlaybackListener = (
  state: SpeechSynthesisPlaybackState,
  controller: VoiceAudioController | null,
  analyser: AnalyserNode | null,
) => void;

const playbackListeners = new Set<PlaybackListener>();

function notifyPlaybackListeners() {
  for (const listener of playbackListeners) {
    listener(latestPlaybackState, activeController, activeAnalyserRef);
  }
}

export function getActiveSpeechController(): VoiceAudioController | null {
  return activeController;
}

export function getActiveSpeechAnalyser(): AnalyserNode | null {
  return activeAnalyserRef;
}

export function getActiveSpeechPlaybackState(): SpeechSynthesisPlaybackState {
  return latestPlaybackState;
}

export function subscribeSpeechPlayback(listener: PlaybackListener): () => void {
  playbackListeners.add(listener);
  listener(latestPlaybackState, activeController, activeAnalyserRef);
  return () => {
    playbackListeners.delete(listener);
  };
}

export function createVoiceAudioController(
  audioBase64: string,
  voiceSpeed: number,
  callbacks?: VoiceAudioCallbacks,
): VoiceAudioController {
  const audio = new Audio(`data:audio/wav;base64,${audioBase64}`);
  let currentSpeed = clampVoiceSpeed(voiceSpeed);

  audio.preservesPitch = true;
  const vendorAudio = audio as HTMLAudioElement & {
    mozPreservesPitch?: boolean;
    webkitPreservesPitch?: boolean;
  };
  vendorAudio.mozPreservesPitch = true;
  vendorAudio.webkitPreservesPitch = true;
  audio.playbackRate = currentSpeed;

  let stopped = false;
  let sourceNode: MediaElementAudioSourceNode | null = null;
  let analyserNode: AnalyserNode | null = null;
  let telemetryTimer: number | null = null;

  const buildSnapshot = (): SpeechSynthesisPlaybackState => {
    const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
    const currentTime = Number.isFinite(audio.currentTime) ? Math.max(0, audio.currentTime) : 0;
    const isPlaying = !stopped && !audio.paused && !audio.ended;
    const isPaused = !stopped && audio.paused && !audio.ended && currentTime > 0;
    const active = !stopped && !audio.ended && (isPlaying || isPaused || duration > 0);
    const progress = duration > 0 ? Math.max(0, Math.min(1, currentTime / duration)) : 0;

    return {
      active,
      isPlaying,
      isPaused,
      currentTime,
      duration,
      progress,
      playbackRate: currentSpeed,
    };
  };

  const emitProgress = () => {
    const snap = buildSnapshot();
    if (activeController === controller) {
      latestPlaybackState = snap;
      notifyPlaybackListeners();
    }
    callbacks?.onProgress?.(snap);
  };

  const stopTelemetryLoop = () => {
    if (telemetryTimer !== null) {
      window.clearInterval(telemetryTimer);
      telemetryTimer = null;
    }
    useJarvisStore.getState().resetAudioTelemetry();
  };

  const startTelemetryLoop = (analyser: AnalyserNode) => {
    stopTelemetryLoop();
    const freqData = new Uint8Array(analyser.frequencyBinCount);
    const bandCount = 16;
    const usableBins = Math.max(bandCount, Math.floor(freqData.length * 0.72));

    telemetryTimer = window.setInterval(() => {
      if (stopped || !analyserNode) return;
      if (audio.paused) {
        emitProgress();
        return;
      }

      analyser.getByteFrequencyData(freqData);
      const bands: number[] = [];
      let total = 0;
      let peakBin = 0;
      let peakMag = 0;

      for (let b = 0; b < bandCount; b++) {
        const start = Math.floor((b / bandCount) * usableBins);
        const end = Math.max(start + 1, Math.floor(((b + 1) / bandCount) * usableBins));
        let sum = 0;
        for (let i = start; i < end; i++) {
          const val = freqData[i] || 0;
          sum += val;
          if (val > peakMag) {
            peakMag = val;
            peakBin = i;
          }
        }
        const norm = Math.min(1, (sum / (end - start) / 255) * 1.25);
        bands.push(norm);
        total += norm;
      }

      const level = Math.min(1, total / bandCount);
      const sampleRate = analyser.context.sampleRate || 48000;
      const peakHz = peakMag > 14 ? Math.round((peakBin * sampleRate) / analyser.fftSize) : null;
      useJarvisStore.getState().setAudioTelemetry(bands, level, peakHz);
      emitProgress();
    }, 50);
  };

  const disconnectGraph = () => {
    stopTelemetryLoop();
    try {
      sourceNode?.disconnect();
    } catch {
      // ignore disconnect errors on already-released nodes
    }
    try {
      analyserNode?.disconnect();
    } catch {
      // ignore disconnect errors
    }
    if (activeAnalyserRef === analyserNode) {
      activeAnalyserRef = null;
    }
    if (activeController === controller) {
      activeController = null;
      latestPlaybackState = { ...IDLE_PLAYBACK_STATE };
      notifyPlaybackListeners();
    }
    sourceNode = null;
    analyserNode = null;
  };

  const attachAnalyser = async () => {
    const ctx = callbacks?.audioContext ?? getSharedPlaybackContext();
    if (!ctx || sourceNode) return;
    try {
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const source = ctx.createMediaElementSource(audio);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.76;
      source.connect(analyser);
      analyser.connect(ctx.destination);
      sourceNode = source;
      analyserNode = analyser;
      activeAnalyserRef = analyser;
      callbacks?.onAnalyserReady?.(analyser);
      startTelemetryLoop(analyser);
      notifyPlaybackListeners();
    } catch {
      // Fallback cleanly to standard element output if Web Audio graph cannot attach
      disconnectGraph();
    }
  };

  audio.onloadedmetadata = () => {
    emitProgress();
  };

  audio.onplay = () => {
    emitProgress();
  };

  audio.onpause = () => {
    if (!stopped) {
      useJarvisStore.getState().resetAudioTelemetry();
      emitProgress();
    }
  };

  audio.onended = () => {
    disconnectGraph();
    if (!stopped) {
      callbacks?.onEnded?.();
    }
  };

  audio.onerror = () => {
    disconnectGraph();
    if (!stopped) {
      callbacks?.onError?.();
    }
  };

  const controller: VoiceAudioController = {
    play: async () => {
      if (stopped) return;
      activeController = controller;
      await attachAnalyser();
      await audio.play();
      emitProgress();
    },
    pause: () => {
      if (stopped) return;
      audio.pause();
      emitProgress();
    },
    resume: async () => {
      if (stopped) return;
      const ctx = callbacks?.audioContext ?? getSharedPlaybackContext();
      if (ctx && ctx.state === 'suspended') {
        await ctx.resume().catch(() => undefined);
      }
      await audio.play();
      emitProgress();
    },
    togglePlayPause: async () => {
      if (stopped) return;
      if (audio.paused) {
        await controller.resume();
      } else {
        controller.pause();
      }
    },
    seek: (seconds: number) => {
      if (stopped) return;
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
      if (dur <= 0) return;
      audio.currentTime = Math.max(0, Math.min(dur - 0.02, seconds));
      emitProgress();
    },
    setPlaybackRate: (rate: number) => {
      currentSpeed = clampVoiceSpeed(rate);
      audio.playbackRate = currentSpeed;
      emitProgress();
    },
    stop: () => {
      stopped = true;
      disconnectGraph();
      audio.pause();
      audio.currentTime = 0;
    },
    getAnalyser: () => analyserNode,
    getSnapshot: buildSnapshot,
  };

  return controller;
}

export interface TtsApiResponse {
  audioBase64?: string;
  fallback?: 'browser_tts';
  reason?: string;
  cached?: boolean;
}

/**
 * Fallback VoiceAudioController backed by browser Web Speech API (`speechSynthesis`)
 * used seamlessly whenever Gemini TTS quota/rate limits trigger cooldown.
 */
export function createBrowserSpeechController(
  text: string,
  voiceSpeed: number,
  voicePitch: number,
  callbacks?: VoiceAudioCallbacks,
): VoiceAudioController {
  let stopped = false;
  let paused = false;
  let speaking = false;
  let currentSpeed = clampVoiceSpeed(voiceSpeed);
  let utterance: SpeechSynthesisUtterance | null = null;
  let telemetryTimer: number | null = null;
  let startedAt = 0;
  const estDuration = Math.max(1.5, text.trim().split(/\s+/).length / (2.5 * currentSpeed));

  const buildSnapshot = (): SpeechSynthesisPlaybackState => {
    const elapsed = speaking && startedAt > 0 ? (Date.now() - startedAt) / 1000 : 0;
    const currentTime = Math.min(estDuration, Math.max(0, elapsed));
    return {
      active: !stopped && (speaking || paused),
      isPlaying: !stopped && speaking && !paused,
      isPaused: !stopped && paused,
      currentTime,
      duration: estDuration,
      progress: estDuration > 0 ? Math.min(1, currentTime / estDuration) : 0,
      playbackRate: currentSpeed,
    };
  };

  const stopTelemetry = () => {
    if (telemetryTimer !== null) {
      window.clearInterval(telemetryTimer);
      telemetryTimer = null;
    }
    useJarvisStore.getState().resetAudioTelemetry();
  };

  const emitProgress = () => {
    const snap = buildSnapshot();
    if (activeController === controller) {
      latestPlaybackState = snap;
      notifyPlaybackListeners();
    }
    callbacks?.onProgress?.(snap);
  };

  const startTelemetry = () => {
    stopTelemetry();
    telemetryTimer = window.setInterval(() => {
      if (stopped || paused || !speaking) return;
      const t = Date.now() / 180;
      const bands = Array.from({ length: 16 }, (_, idx) => {
        const wave = 0.28 + 0.34 * Math.abs(Math.sin(t + idx * 0.45));
        return Math.min(1, wave);
      });
      const avg = bands.reduce((sum, v) => sum + v, 0) / bands.length;
      useJarvisStore.getState().setAudioTelemetry(bands, avg, 420);
      emitProgress();
    }, 80);
  };

  const cleanup = () => {
    speaking = false;
    paused = false;
    stopTelemetry();
    if (activeController === controller) {
      activeController = null;
      latestPlaybackState = { ...IDLE_PLAYBACK_STATE };
      notifyPlaybackListeners();
    }
  };

  const controller: VoiceAudioController = {
    play: async () => {
      if (stopped) return;
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        cleanup();
        callbacks?.onEnded?.();
        return;
      }

      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore cancel errors
      }

      const u = new SpeechSynthesisUtterance(text);
      const normalizedPitch = 1 + (clampVoicePitch(voicePitch) / 6) * 0.35;
      u.rate = currentSpeed;
      u.pitch = Math.max(0.5, Math.min(1.6, normalizedPitch));
      u.lang = 'en-US';

      const voices = window.speechSynthesis.getVoices();
      const preferred = voices.find((v) => /en[-_](GB|US)/i.test(v.lang)) || voices[0];
      if (preferred) {
        u.voice = preferred;
      }

      utterance = u;
      activeController = controller;
      speaking = true;
      paused = false;
      startedAt = Date.now();
      startTelemetry();
      emitProgress();

      u.onend = () => {
        cleanup();
        if (!stopped) callbacks?.onEnded?.();
      };
      u.onerror = () => {
        cleanup();
        if (!stopped) callbacks?.onEnded?.();
      };

      window.speechSynthesis.speak(u);
    },
    pause: () => {
      if (stopped || !speaking) return;
      paused = true;
      try {
        window.speechSynthesis.pause();
      } catch {
        // ignore
      }
      useJarvisStore.getState().resetAudioTelemetry();
      emitProgress();
    },
    resume: async () => {
      if (stopped || !paused) return;
      paused = false;
      try {
        window.speechSynthesis.resume();
      } catch {
        // ignore
      }
      emitProgress();
    },
    togglePlayPause: async () => {
      if (paused) {
        await controller.resume();
      } else {
        controller.pause();
      }
    },
    seek: () => {
      // Browser speechSynthesis does not support seeking
    },
    setPlaybackRate: (rate: number) => {
      currentSpeed = clampVoiceSpeed(rate);
      if (utterance) utterance.rate = currentSpeed;
      emitProgress();
    },
    stop: () => {
      stopped = true;
      try {
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          window.speechSynthesis.cancel();
        }
      } catch {
        // ignore
      }
      cleanup();
    },
    getAnalyser: () => null,
    getSnapshot: buildSnapshot,
  };

  return controller;
}

export function createTtsPlaybackController(
  res: TtsApiResponse,
  text: string,
  voiceSpeed: number,
  voicePitch: number,
  callbacks?: VoiceAudioCallbacks,
): VoiceAudioController {
  if (res.audioBase64 && res.audioBase64.length > 0) {
    return createVoiceAudioController(res.audioBase64, voiceSpeed, callbacks);
  }
  return createBrowserSpeechController(text, voiceSpeed, voicePitch, callbacks);
}

