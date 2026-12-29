import { create } from 'zustand';
import type {
  AgentId,
  AgentPromptPreset,
  CoreVisualState,
  CryptoPortfolioHolding,
  HudAudioProfile,
  HudViewMode,
  NavScreen,
  PendingConfirmationAction,
  SavedWatchlistCity,
  StarkAudioPreset,
  SystemNotification,
  WakeStage,
} from '../types/jarvis';
import {
  loadStoredRadarHistory,
  loadStoredRadarRules,
  saveStoredRadarHistory,
  saveStoredRadarRules,
  type RadarAlertHistoryItem,
  type RadarAlertRule,
  type RadarTelemetrySnapshot,
} from '../lib/radarAlerts';

const HUD_MODE_STORAGE_KEY = 'jarvis_hud_view_mode';
const HUD_NEON_STORAGE_KEY = 'jarvis_hud_neon_pulse';
const HUD_AUDIO_ENABLED_KEY = 'jarvis_hud_audio_enabled';
const HUD_AUDIO_PROFILE_KEY = 'jarvis_hud_audio_profile';
const WAKE_CALIBRATION_STORAGE_KEY = 'jarvis_wake_calibration';
const WATCHLIST_STORAGE_KEY = 'jarvis_saved_watchlist_v1';
const AGENT_PRESETS_STORAGE_KEY = 'jarvis_agent_prompt_presets_v1';
const CRYPTO_PORTFOLIO_STORAGE_KEY = 'jarvis_crypto_portfolio_v1';
const ZERO_AUDIO_BANDS = Array.from({ length: 16 }, () => 0);

function readStoredJsonArray<T>(key: string): T[] {
  try {
    if (typeof window === 'undefined') return [];
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function saveStoredJsonArray<T>(key: string, items: T[]): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(key, JSON.stringify(items));
    }
  } catch {
    // Ignore storage errors
  }
}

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
  wakeTranscript: string;
  wakeStatusText: string;
  customWakePhrases: string[];
  wakeSensitivity: number;
  wakeNoiseThreshold: number;
  wakeMicTelemetry: { peak: number; rms: number; noiseFloor: number };
  osAwakened: boolean;
  voiceCommandsEnabled: boolean;
  voiceCommandsListening: boolean;
  voiceCommandsBusy: boolean;
  voiceCommandsPausedReason: '' | 'speaking' | 'voice_studio' | 'halted';
  voiceCommandsInterim: string;
  voiceCommandsLastTranscript: string;
  voiceCommandsLastResult: string;
  voiceCommandsError: string;
  voiceCommandsReplyEnabled: boolean;
  voiceCommandsLastCelebration: { taskId: string; token: number } | null;
  voiceCommandsUiEvent: {
    token: number;
    filter?: 'all' | 'open' | 'in_progress' | 'completed';
    searchQuery?: string;
    expandAll?: boolean;
    focusTaskId?: string | null;
    expandTaskId?: string | null;
  } | null;
  audioLevel: number;
  audioBands: number[];
  audioPeakHz: number | null;
  radarRules: RadarAlertRule[];
  radarAlertHistory: RadarAlertHistoryItem[];
  latestRadarSnapshot: RadarTelemetrySnapshot | null;
  savedWatchlist: SavedWatchlistCity[];
  agentPromptPresets: AgentPromptPreset[];
  cryptoPortfolio: CryptoPortfolioHolding[];
  radarRulesSyncVersion: number;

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
    wakeTranscript?: string;
    wakeStatusText?: string;
  }) => void;
  setCustomWakePhrases: (phrases: string[]) => void;
  setWakeSensitivity: (value: number) => void;
  setWakeNoiseThreshold: (value: number) => void;
  resetWakeCalibration: () => void;
  setWakeMicTelemetry: (telemetry: { peak: number; rms: number; noiseFloor: number }) => void;
  resetWakeMicTelemetry: () => void;
  setOsAwakened: (awakened: boolean) => void;
  setVoiceCommandsEnabled: (enabled: boolean) => void;
  setVoiceCommandsState: (patch: {
    voiceCommandsListening?: boolean;
    voiceCommandsBusy?: boolean;
    voiceCommandsPausedReason?: '' | 'speaking' | 'voice_studio' | 'halted';
    voiceCommandsInterim?: string;
    voiceCommandsLastTranscript?: string;
    voiceCommandsLastResult?: string;
    voiceCommandsError?: string;
    voiceCommandsReplyEnabled?: boolean;
  }) => void;
  toggleVoiceCommandsReply: () => void;
  resetVoiceCommandsSession: () => void;
  triggerVoiceTaskCelebration: (taskId: string) => void;
  pushVoiceCommandsUiEvent: (evt: {
    filter?: 'all' | 'open' | 'in_progress' | 'completed';
    searchQuery?: string;
    expandAll?: boolean;
    focusTaskId?: string | null;
    expandTaskId?: string | null;
  }) => void;
  setAudioTelemetry: (bands: number[], level: number, peakHz: number | null) => void;
  resetAudioTelemetry: () => void;
  setLatestRadarSnapshot: (snapshot: RadarTelemetrySnapshot | null) => void;
  setRadarRulesHydrated: (rules: RadarAlertRule[]) => void;
  addRadarRule: (
    rule: Omit<RadarAlertRule, 'id' | 'triggerCount' | 'createdAt' | 'lastTriggeredAt'>,
  ) => RadarAlertRule;
  toggleRadarRule: (id: string) => void;
  deleteRadarRule: (id: string) => void;
  markRadarRuleTriggered: (id: string, atMs: number) => void;
  recordRadarAlertHistory: (item: RadarAlertHistoryItem) => void;
  updateRadarAlertHistory: (id: string, patch: Partial<RadarAlertHistoryItem>) => void;
  ackAllRadarAlerts: () => void;
  clearRadarHistory: () => void;
  setSavedWatchlistHydrated: (cities: SavedWatchlistCity[]) => void;
  toggleWatchlistCity: (city: { label: string; lat: number; lon: number }) => boolean;
  removeWatchlistCity: (id: string) => void;
  setAgentPromptPresetsHydrated: (presets: AgentPromptPreset[]) => void;
  addAgentPromptPreset: (preset: Omit<AgentPromptPreset, 'id' | 'createdAt'>) => AgentPromptPreset;
  deleteAgentPromptPreset: (id: string) => void;
  setCryptoPortfolioHydrated: (holdings: CryptoPortfolioHolding[]) => void;
  upsertCryptoHolding: (
    holding: Omit<CryptoPortfolioHolding, 'id' | 'updatedAt'> & { id?: string },
  ) => CryptoPortfolioHolding[];
  removeCryptoHolding: (id: string) => CryptoPortfolioHolding[];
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
  wakeTranscript: '',
  wakeStatusText: 'Wake listener idle',
  customWakePhrases: ['Wake up JARVIS'],
  wakeSensitivity: initialWakeCalibration.wakeSensitivity,
  wakeNoiseThreshold: initialWakeCalibration.wakeNoiseThreshold,
  wakeMicTelemetry: { peak: 0, rms: 0, noiseFloor: 0 },
  osAwakened: false,
  voiceCommandsEnabled: false,
  voiceCommandsListening: false,
  voiceCommandsBusy: false,
  voiceCommandsPausedReason: '',
  voiceCommandsInterim: '',
  voiceCommandsLastTranscript: '',
  voiceCommandsLastResult: '',
  voiceCommandsError: '',
  voiceCommandsReplyEnabled: true,
  voiceCommandsLastCelebration: null,
  voiceCommandsUiEvent: null,
  audioLevel: 0,
  audioBands: ZERO_AUDIO_BANDS,
  audioPeakHz: null,
  radarRules: loadStoredRadarRules(),
  radarAlertHistory: loadStoredRadarHistory(),
  latestRadarSnapshot: null,
  savedWatchlist: readStoredJsonArray<SavedWatchlistCity>(WATCHLIST_STORAGE_KEY),
  agentPromptPresets: readStoredJsonArray<AgentPromptPreset>(AGENT_PRESETS_STORAGE_KEY),
  cryptoPortfolio: readStoredJsonArray<CryptoPortfolioHolding>(CRYPTO_PORTFOLIO_STORAGE_KEY),
  radarRulesSyncVersion: 0,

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
  setWakeMicTelemetry: (wakeMicTelemetry) => set({ wakeMicTelemetry }),
  resetWakeMicTelemetry: () =>
    set({ wakeMicTelemetry: { peak: 0, rms: 0, noiseFloor: 0 } }),
  setOsAwakened: (osAwakened) => set({ osAwakened }),
  setVoiceCommandsEnabled: (voiceCommandsEnabled) =>
    set(
      voiceCommandsEnabled
        ? {
            voiceCommandsEnabled: true,
            voiceCommandsError: '',
          }
        : {
            voiceCommandsEnabled: false,
            voiceCommandsListening: false,
            voiceCommandsPausedReason: '',
            voiceCommandsInterim: '',
          },
    ),
  setVoiceCommandsState: (patch) => set((state) => ({ ...state, ...patch })),
  toggleVoiceCommandsReply: () =>
    set((state) => ({ voiceCommandsReplyEnabled: !state.voiceCommandsReplyEnabled })),
  resetVoiceCommandsSession: () =>
    set({
      voiceCommandsEnabled: false,
      voiceCommandsListening: false,
      voiceCommandsBusy: false,
      voiceCommandsPausedReason: '',
      voiceCommandsInterim: '',
      voiceCommandsLastTranscript: '',
      voiceCommandsLastResult: '',
      voiceCommandsError: '',
      voiceCommandsLastCelebration: null,
      voiceCommandsUiEvent: null,
    }),
  triggerVoiceTaskCelebration: (taskId) =>
    set({ voiceCommandsLastCelebration: { taskId, token: Date.now() } }),
  pushVoiceCommandsUiEvent: (evt) =>
    set({ voiceCommandsUiEvent: { ...evt, token: Date.now() } }),
  setAudioTelemetry: (audioBands, audioLevel, audioPeakHz) =>
    set({ audioBands, audioLevel, audioPeakHz }),
  resetAudioTelemetry: () =>
    set({ audioBands: ZERO_AUDIO_BANDS, audioLevel: 0, audioPeakHz: null }),
  setLatestRadarSnapshot: (latestRadarSnapshot) => set({ latestRadarSnapshot }),
  setRadarRulesHydrated: (rules) => {
    const clean = rules.slice(0, 25);
    saveStoredRadarRules(clean);
    set({ radarRules: clean });
  },
  addRadarRule: (input) => {
    const created: RadarAlertRule = {
      ...input,
      id: `rr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      triggerCount: 0,
      createdAt: Date.now(),
    };
    set((state) => {
      const next = [created, ...state.radarRules].slice(0, 25);
      saveStoredRadarRules(next);
      return { radarRules: next, radarRulesSyncVersion: state.radarRulesSyncVersion + 1 };
    });
    return created;
  },
  toggleRadarRule: (id) =>
    set((state) => {
      const next = state.radarRules.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r));
      saveStoredRadarRules(next);
      return { radarRules: next, radarRulesSyncVersion: state.radarRulesSyncVersion + 1 };
    }),
  deleteRadarRule: (id) =>
    set((state) => {
      const next = state.radarRules.filter((r) => r.id !== id);
      saveStoredRadarRules(next);
      return { radarRules: next, radarRulesSyncVersion: state.radarRulesSyncVersion + 1 };
    }),
  markRadarRuleTriggered: (id, atMs) =>
    set((state) => {
      const next = state.radarRules.map((r) =>
        r.id === id
          ? { ...r, lastTriggeredAt: atMs, triggerCount: (r.triggerCount || 0) + 1 }
          : r,
      );
      saveStoredRadarRules(next);
      return { radarRules: next };
    }),
  recordRadarAlertHistory: (item) =>
    set((state) => {
      const next = [item, ...state.radarAlertHistory].slice(0, 60);
      saveStoredRadarHistory(next);
      return { radarAlertHistory: next };
    }),
  updateRadarAlertHistory: (id, patch) =>
    set((state) => {
      const next = state.radarAlertHistory.map((h) => (h.id === id ? { ...h, ...patch } : h));
      saveStoredRadarHistory(next);
      return { radarAlertHistory: next };
    }),
  ackAllRadarAlerts: () =>
    set((state) => {
      const next = state.radarAlertHistory.map((h) => ({ ...h, acknowledged: true }));
      saveStoredRadarHistory(next);
      return { radarAlertHistory: next };
    }),
  clearRadarHistory: () => {
    saveStoredRadarHistory([]);
    set({ radarAlertHistory: [] });
  },
  setSavedWatchlistHydrated: (cities) => {
    const clean = cities.slice(0, 20);
    saveStoredJsonArray(WATCHLIST_STORAGE_KEY, clean);
    set({ savedWatchlist: clean });
  },
  toggleWatchlistCity: (city) => {
    const normalizedLabel = city.label.trim().toLowerCase();
    let added = false;
    set((state) => {
      const existingIdx = state.savedWatchlist.findIndex(
        (c) =>
          c.label.trim().toLowerCase() === normalizedLabel ||
          (Math.abs(c.lat - city.lat) < 0.08 && Math.abs(c.lon - city.lon) < 0.08),
      );
      let next: SavedWatchlistCity[];
      if (existingIdx >= 0) {
        next = state.savedWatchlist.filter((_, idx) => idx !== existingIdx);
        added = false;
      } else {
        const entry: SavedWatchlistCity = {
          id: `city_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          label: city.label.trim().slice(0, 100) || 'Sector',
          lat: Number(city.lat.toFixed(3)),
          lon: Number(city.lon.toFixed(3)),
          addedAt: Date.now(),
        };
        next = [entry, ...state.savedWatchlist].slice(0, 20);
        added = true;
      }
      saveStoredJsonArray(WATCHLIST_STORAGE_KEY, next);
      return { savedWatchlist: next };
    });
    return added;
  },
  removeWatchlistCity: (id) =>
    set((state) => {
      const next = state.savedWatchlist.filter((c) => c.id !== id);
      saveStoredJsonArray(WATCHLIST_STORAGE_KEY, next);
      return { savedWatchlist: next };
    }),
  setAgentPromptPresetsHydrated: (presets) => {
    const clean = presets.slice(0, 25);
    saveStoredJsonArray(AGENT_PRESETS_STORAGE_KEY, clean);
    set({ agentPromptPresets: clean });
  },
  addAgentPromptPreset: (input) => {
    const created: AgentPromptPreset = {
      id: `ap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: input.name.trim().slice(0, 100) || 'Custom Preset',
      agentId: input.agentId,
      prompt: input.prompt.trim().slice(0, 4000),
      createdAt: Date.now(),
    };
    set((state) => {
      const next = [created, ...state.agentPromptPresets].slice(0, 25);
      saveStoredJsonArray(AGENT_PRESETS_STORAGE_KEY, next);
      return { agentPromptPresets: next };
    });
    return created;
  },
  deleteAgentPromptPreset: (id) =>
    set((state) => {
      const next = state.agentPromptPresets.filter((p) => p.id !== id);
      saveStoredJsonArray(AGENT_PRESETS_STORAGE_KEY, next);
      return { agentPromptPresets: next };
    }),
  setCryptoPortfolioHydrated: (holdings) => {
    const clean = holdings.slice(0, 30);
    saveStoredJsonArray(CRYPTO_PORTFOLIO_STORAGE_KEY, clean);
    set({ cryptoPortfolio: clean });
  },
  upsertCryptoHolding: (input) => {
    const now = Date.now();
    let nextResult: CryptoPortfolioHolding[] = [];
    set((state) => {
      const cleanSymbol = input.symbol.trim().toUpperCase().slice(0, 16) || 'ASSET';
      const cleanName = input.name.trim().slice(0, 80) || cleanSymbol;
      const cleanQty = Math.max(0, Math.min(1_000_000_000_000, Number(input.quantity) || 0));
      const cleanAvg = Math.max(0, Math.min(1_000_000_000, Number(input.avgBuyPriceUsd) || 0));
      const entry: CryptoPortfolioHolding = {
        id: input.id && input.id.trim().length > 0
          ? input.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64)
          : `cp_${now}_${Math.random().toString(36).slice(2, 6)}`,
        symbol: cleanSymbol,
        name: cleanName,
        quantity: cleanQty,
        avgBuyPriceUsd: cleanAvg,
        ...(input.assetId?.trim() ? { assetId: input.assetId.trim().slice(0, 64) } : {}),
        ...(input.note?.trim() ? { note: input.note.trim().slice(0, 160) } : {}),
        updatedAt: now,
      };
      const existingIdx = state.cryptoPortfolio.findIndex((h) => h.id === entry.id);
      const next =
        existingIdx >= 0
          ? state.cryptoPortfolio.map((h, idx) => (idx === existingIdx ? entry : h))
          : [entry, ...state.cryptoPortfolio].slice(0, 30);
      nextResult = next;
      saveStoredJsonArray(CRYPTO_PORTFOLIO_STORAGE_KEY, next);
      return { cryptoPortfolio: next };
    });
    return nextResult;
  },
  removeCryptoHolding: (id) => {
    let nextResult: CryptoPortfolioHolding[] = [];
    set((state) => {
      const next = state.cryptoPortfolio.filter((h) => h.id !== id);
      nextResult = next;
      saveStoredJsonArray(CRYPTO_PORTFOLIO_STORAGE_KEY, next);
      return { cryptoPortfolio: next };
    });
    return nextResult;
  },
}));
