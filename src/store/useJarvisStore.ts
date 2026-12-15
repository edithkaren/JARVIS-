import { create } from 'zustand';
import type {
  AgentId,
  CoreVisualState,
  HudAudioProfile,
  HudViewMode,
  NavScreen,
  PendingConfirmationAction,
  StarkAudioPreset,
  SystemNotification,
  WakeStage,
} from '../types/jarvis';

const HUD_MODE_STORAGE_KEY = 'jarvis_hud_view_mode';
const HUD_NEON_STORAGE_KEY = 'jarvis_hud_neon_pulse';
const HUD_AUDIO_ENABLED_KEY = 'jarvis_hud_audio_enabled';
const HUD_AUDIO_PROFILE_KEY = 'jarvis_hud_audio_profile';
const WAKE_CALIBRATION_STORAGE_KEY = 'jarvis_wake_calibration';
const ZERO_AUDIO_BANDS = Array.from({ length: 16 }, () => 0);

export const DEFAULT_WAKE_SENSITIVITY = 0.65;
export const DEFAULT_WAKE_NOISE_THRESHOLD = 0.35;

export const DEFAULT_HUD_AUDIO_PROFILE: HudAudioProfile = {
  preset: 'stark_harmonic',
  volume: 0.55,
  pitchShift: 0,
  mechanicalLayer: true,
};

export function normalizeWakePhrases(input?: unknown): string[] {
  if (!Array.isArray(input)) return ['Wake up JARVIS'];
  const cleaned = input
    .map((item) => String(item || '').trim().slice(0, 64))
    .filter((item) => item.length >= 2);
  const unique = Array.from(new Set(cleaned));
  return unique.length > 0 ? unique.slice(0, 8) : ['Wake up JARVIS'];
}

function readInitialHudMode(): HudViewMode {
  try {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem(HUD_MODE_STORAGE_KEY);
      if (saved === 'wireframe' || saved === 'holographic') {
        return saved;
      }
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
  return 'holographic';
}

function readInitialHudNeonPulse(): boolean {
  try {
    if (typeof window !== 'undefined') {
      return window.localStorage.getItem(HUD_NEON_STORAGE_KEY) === 'true';
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
  return false;
}

function readInitialAudioEnabled(): boolean {
  try {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem(HUD_AUDIO_ENABLED_KEY);
      if (saved === 'false') return false;
    }
  } catch {
    // Ignore storage errors
  }
  return true;
}

const VALID_PRESETS: StarkAudioPreset[] = [
  'stark_harmonic',
  'mechanical_tactile',
  'quantum_chime',
  'subdued_stealth',
];

function clampAudioProfile(input: Partial<HudAudioProfile>): HudAudioProfile {
  const preset =
    input.preset && VALID_PRESETS.includes(input.preset)
      ? input.preset
      : DEFAULT_HUD_AUDIO_PROFILE.preset;
  const rawVol = Number(input.volume);
  const volume = Number.isFinite(rawVol)
    ? Math.max(0.1, Math.min(1, Number(rawVol.toFixed(2))))
    : DEFAULT_HUD_AUDIO_PROFILE.volume;
  const rawPitch = Number(input.pitchShift);
  const pitchShift = Number.isFinite(rawPitch)
    ? Math.max(-6, Math.min(6, Math.round(rawPitch)))
    : DEFAULT_HUD_AUDIO_PROFILE.pitchShift;
  const mechanicalLayer =
    typeof input.mechanicalLayer === 'boolean'
      ? input.mechanicalLayer
      : DEFAULT_HUD_AUDIO_PROFILE.mechanicalLayer;
  return { preset, volume, pitchShift, mechanicalLayer };
}

function readInitialAudioProfile(): HudAudioProfile {
  try {
    if (typeof window !== 'undefined') {
      const raw = window.localStorage.getItem(HUD_AUDIO_PROFILE_KEY);
      if (raw) {
        return clampAudioProfile(JSON.parse(raw) as Partial<HudAudioProfile>);
      }
    }
  } catch {
    // Ignore storage errors
  }
  return { ...DEFAULT_HUD_AUDIO_PROFILE };
}

function clampWakeUnit(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Number(num.toFixed(2))));
}

function readInitialWakeCalibration(): { wakeSensitivity: number; wakeNoiseThreshold: number } {
  try {
    if (typeof window !== 'undefined') {
      const raw = window.localStorage.getItem(WAKE_CALIBRATION_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          wakeSensitivity?: unknown;
          wakeNoiseThreshold?: unknown;
        };
        return {
          wakeSensitivity: clampWakeUnit(
            parsed.wakeSensitivity,
            0.1,
            1.0,
            DEFAULT_WAKE_SENSITIVITY,
          ),
          wakeNoiseThreshold: clampWakeUnit(
            parsed.wakeNoiseThreshold,
            0.0,
            1.0,
            DEFAULT_WAKE_NOISE_THRESHOLD,
          ),
        };
      }
    }
  } catch {
    // Ignore storage errors
  }
  return {
    wakeSensitivity: DEFAULT_WAKE_SENSITIVITY,
    wakeNoiseThreshold: DEFAULT_WAKE_NOISE_THRESHOLD,
  };
}

function persistWakeCalibration(wakeSensitivity: number, wakeNoiseThreshold: number): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(
        WAKE_CALIBRATION_STORAGE_KEY,
        JSON.stringify({ wakeSensitivity, wakeNoiseThreshold }),
      );
    }
  } catch {
    // Ignore storage errors
  }
}

const initialWakeCalibration = readInitialWakeCalibration();

interface JarvisState {
  activeScreen: NavScreen;
  coreState: CoreVisualState;
  emergencyStop: boolean;
  selectedAgentId: AgentId | 'auto';
  activeConversationId: string | null;
  pendingAction: PendingConfirmationAction | null;
  notifications: SystemNotification[];
  wsConnected: boolean;
  workspaceAuthorized: boolean;
  audioCuesEnabled: boolean;
  hudAudioProfile: HudAudioProfile;
  hudViewMode: HudViewMode;
  hudNeonPulse: boolean;
  wakeEnabled: boolean;
  wakeStage: WakeStage;
  wakeClapCount: number;
  wakeTranscript: string;
  wakeStatusText: string;
  customWakePhrases: string[];
  wakeSensitivity: number;
  wakeNoiseThreshold: number;
  audioLevel: number;
  audioBands: number[];
  audioPeakHz: number | null;

  setActiveScreen: (screen: NavScreen) => void;
  setCoreState: (state: CoreVisualState) => void;
  setEmergencyStop: (halted: boolean) => void;
  setSelectedAgentId: (agentId: AgentId | 'auto') => void;
  setActiveConversationId: (id: string | null) => void;
  setPendingAction: (action: PendingConfirmationAction | null) => void;
  pushNotification: (n: Omit<SystemNotification, 'id' | 'timestamp'>) => void;
  dismissNotification: (id: string) => void;
  setWsConnected: (connected: boolean) => void;
  setWorkspaceAuthorized: (authorized: boolean) => void;
  toggleAudioCues: () => void;
  setAudioCuesEnabled: (enabled: boolean) => void;
  setHudAudioProfile: (patch: Partial<HudAudioProfile>) => void;
  resetHudAudioProfile: () => void;
  setHudViewMode: (mode: HudViewMode) => void;
  toggleHudNeonPulse: () => void;
  setHudNeonPulse: (enabled: boolean) => void;
  setWakeEnabled: (enabled: boolean) => void;
  setWakeState: (patch: {
    wakeStage?: WakeStage;
    wakeClapCount?: number;
    wakeTranscript?: string;
    wakeStatusText?: string;
  }) => void;
  setCustomWakePhrases: (phrases: string[]) => void;
  setWakeSensitivity: (value: number) => void;
  setWakeNoiseThreshold: (value: number) => void;
  resetWakeCalibration: () => void;
  setAudioTelemetry: (bands: number[], level: number, peakHz: number | null) => void;
  resetAudioTelemetry: () => void;
}

export const useJarvisStore = create<JarvisState>((set) => ({
  activeScreen: 'dashboard',
  coreState: 'idle',
  emergencyStop: false,
  selectedAgentId: 'auto',
  activeConversationId: null,
  pendingAction: null,
  notifications: [],
  wsConnected: false,
  workspaceAuthorized: false,
  audioCuesEnabled: readInitialAudioEnabled(),
  hudAudioProfile: readInitialAudioProfile(),
  hudViewMode: readInitialHudMode(),
  hudNeonPulse: readInitialHudNeonPulse(),
  wakeEnabled: false,
  wakeStage: 'off',
  wakeClapCount: 0,
  wakeTranscript: '',
  wakeStatusText: 'Wake listener idle',
  customWakePhrases: ['Wake up JARVIS'],
  wakeSensitivity: initialWakeCalibration.wakeSensitivity,
  wakeNoiseThreshold: initialWakeCalibration.wakeNoiseThreshold,
  audioLevel: 0,
  audioBands: ZERO_AUDIO_BANDS,
  audioPeakHz: null,

  setActiveScreen: (activeScreen) => set({ activeScreen }),
  setCoreState: (coreState) => set({ coreState }),
  setEmergencyStop: (emergencyStop) =>
    set({ emergencyStop, coreState: emergencyStop ? 'halted' : 'idle' }),
  setSelectedAgentId: (selectedAgentId) => set({ selectedAgentId }),
  setActiveConversationId: (activeConversationId) => set({ activeConversationId }),
  setPendingAction: (pendingAction) => set({ pendingAction }),
  pushNotification: (n) =>
    set((state) => ({
      notifications: [
        {
          ...n,
          id: `notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          timestamp: Date.now(),
        },
        ...state.notifications,
      ].slice(0, 12),
    })),
  dismissNotification: (id) =>
    set((state) => ({
      notifications: state.notifications.filter((n) => n.id !== id),
    })),
  setWsConnected: (wsConnected) => set({ wsConnected }),
  setWorkspaceAuthorized: (workspaceAuthorized) => set({ workspaceAuthorized }),
  toggleAudioCues: () =>
    set((state) => {
      const next = !state.audioCuesEnabled;
      try {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(HUD_AUDIO_ENABLED_KEY, String(next));
        }
      } catch {
        // Ignore storage errors
      }
      return { audioCuesEnabled: next };
    }),
  setAudioCuesEnabled: (audioCuesEnabled) => {
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(HUD_AUDIO_ENABLED_KEY, String(audioCuesEnabled));
      }
    } catch {
      // Ignore storage errors
    }
    set({ audioCuesEnabled });
  },
  setHudAudioProfile: (patch) =>
    set((state) => {
      const next = clampAudioProfile({ ...state.hudAudioProfile, ...patch });
      try {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(HUD_AUDIO_PROFILE_KEY, JSON.stringify(next));
        }
      } catch {
        // Ignore storage errors
      }
      return { hudAudioProfile: next };
    }),
  resetHudAudioProfile: () => {
    const next = { ...DEFAULT_HUD_AUDIO_PROFILE };
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(HUD_AUDIO_PROFILE_KEY, JSON.stringify(next));
      }
    } catch {
      // Ignore storage errors
    }
    set({ hudAudioProfile: next });
  },
  setHudViewMode: (hudViewMode) => {
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(HUD_MODE_STORAGE_KEY, hudViewMode);
      }
    } catch {
      // Ignore storage errors
    }
    set({ hudViewMode });
  },
  toggleHudNeonPulse: () =>
    set((state) => {
      const next = !state.hudNeonPulse;
      try {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(HUD_NEON_STORAGE_KEY, String(next));
        }
      } catch {
        // Ignore storage errors
      }
      return { hudNeonPulse: next };
    }),
  setHudNeonPulse: (hudNeonPulse) => {
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(HUD_NEON_STORAGE_KEY, String(hudNeonPulse));
      }
    } catch {
      // Ignore storage errors
    }
    set({ hudNeonPulse });
  },
  setWakeEnabled: (wakeEnabled) =>
    set(
      wakeEnabled
        ? { wakeEnabled: true }
        : {
            wakeEnabled: false,
            wakeStage: 'off',
            wakeClapCount: 0,
            wakeTranscript: '',
            wakeStatusText: 'Wake listener idle',
          },
    ),
  setWakeState: (patch) => set((state) => ({ ...state, ...patch })),
  setCustomWakePhrases: (phrases) =>
    set({ customWakePhrases: normalizeWakePhrases(phrases) }),
  setWakeSensitivity: (value) =>
    set((state) => {
      const wakeSensitivity = clampWakeUnit(value, 0.1, 1.0, DEFAULT_WAKE_SENSITIVITY);
      persistWakeCalibration(wakeSensitivity, state.wakeNoiseThreshold);
      return { wakeSensitivity };
    }),
  setWakeNoiseThreshold: (value) =>
    set((state) => {
      const wakeNoiseThreshold = clampWakeUnit(value, 0.0, 1.0, DEFAULT_WAKE_NOISE_THRESHOLD);
      persistWakeCalibration(state.wakeSensitivity, wakeNoiseThreshold);
      return { wakeNoiseThreshold };
    }),
  resetWakeCalibration: () => {
    persistWakeCalibration(DEFAULT_WAKE_SENSITIVITY, DEFAULT_WAKE_NOISE_THRESHOLD);
    set({
      wakeSensitivity: DEFAULT_WAKE_SENSITIVITY,
      wakeNoiseThreshold: DEFAULT_WAKE_NOISE_THRESHOLD,
    });
  },
  setAudioTelemetry: (audioBands, audioLevel, audioPeakHz) =>
    set({ audioBands, audioLevel, audioPeakHz }),
  resetAudioTelemetry: () =>
    set({ audioBands: ZERO_AUDIO_BANDS, audioLevel: 0, audioPeakHz: null }),
}));
