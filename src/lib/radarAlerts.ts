import type { AgentId } from '../types/jarvis';

export type RadarRuleMetric =
  | 'aqi'
  | 'wind_kmh'
  | 'gust_kmh'
  | 'precip_mm'
  | 'pressure_low_hpa'
  | 'storm_count'
  | 'lightning_rate';

export type RadarRuleSeverity = 'advisory' | 'watch' | 'warning' | 'critical';

export interface RadarAlertRule {
  id: string;
  name: string;
  region: string; // 'Global' or city/sector name
  metric: RadarRuleMetric;
  operator: 'gte' | 'lte';
  threshold: number;
  severity: RadarRuleSeverity;
  enabled: boolean;
  autoRunAgent: boolean;
  targetAgent: AgentId;
  actionPrompt: string;
  cooldownMinutes: number;
  lastTriggeredAt?: number;
  triggerCount: number;
  createdAt: number;
}

export interface RadarAlertHistoryItem {
  id: string;
  ruleId: string;
  ruleName: string;
  region: string;
  metric: RadarRuleMetric;
  observedValue: number;
  threshold: number;
  operator: 'gte' | 'lte';
  severity: RadarRuleSeverity;
  summary: string;
  triggeredAt: number;
  acknowledged: boolean;
  agentId?: AgentId;
  agentStatus?: 'idle' | 'running' | 'succeeded' | 'failed';
  agentOutput?: string;
  isTest?: boolean;
}

export interface RadarTelemetrySnapshot {
  locationLabel: string;
  tempC?: number;
  condition?: string;
  windKmh?: number;
  gustKmh?: number;
  precipMm?: number;
  pressureHpa?: number;
  usAqi?: number;
  stormCount?: number;
  maxGustGlobalKmh?: number;
  minPressureGlobalHpa?: number;
  worstCityAqi?: { name: string; usAqi: number };
  lightningRatePerMin?: number;
  activeStormLabels?: string[];
  updatedAt: number;
}

export const RADAR_RULES_STORAGE_KEY = 'jarvis_radar_alert_rules_v1';
export const RADAR_HISTORY_STORAGE_KEY = 'jarvis_radar_alert_history_v1';

export const RADAR_METRIC_META: Record<
  RadarRuleMetric,
  { label: string; unit: string; defaultOp: 'gte' | 'lte'; defaultThreshold: number; step: number }
> = {
  aqi: { label: 'Air Quality (US AQI)', unit: 'AQI', defaultOp: 'gte', defaultThreshold: 150, step: 5 },
  wind_kmh: { label: 'Sustained Wind', unit: 'km/h', defaultOp: 'gte', defaultThreshold: 50, step: 5 },
  gust_kmh: { label: 'Wind Gusts', unit: 'km/h', defaultOp: 'gte', defaultThreshold: 65, step: 5 },
  precip_mm: { label: 'Precipitation Rate', unit: 'mm', defaultOp: 'gte', defaultThreshold: 4, step: 0.5 },
  pressure_low_hpa: {
    label: 'Barometric Drop',
    unit: 'hPa',
    defaultOp: 'lte',
    defaultThreshold: 995,
    step: 1,
  },
  storm_count: {
    label: 'Active Severe Storms',
    unit: 'cells',
    defaultOp: 'gte',
    defaultThreshold: 1,
    step: 1,
  },
  lightning_rate: {
    label: 'Lightning Rate (SIM)',
    unit: 'strikes/m',
    defaultOp: 'gte',
    defaultThreshold: 60,
    step: 5,
  },
};

export const RADAR_RULE_PRESETS: Array<
  Omit<RadarAlertRule, 'id' | 'triggerCount' | 'createdAt' | 'lastTriggeredAt'>
> = [
  {
    name: 'Global Severe Storm Watch',
    region: 'Global',
    metric: 'storm_count',
    operator: 'gte',
    threshold: 1,
    severity: 'warning',
    enabled: true,
    autoRunAgent: true,
    targetAgent: 'research',
    actionPrompt:
      'Analyze the active severe weather alerts and storm tracks reported on Earth Radar. Provide a concise 3-bullet operational impact and safety brief.',
    cooldownMinutes: 30,
  },
  {
    name: 'Hazardous AQI Spike Alert',
    region: 'Global',
    metric: 'aqi',
    operator: 'gte',
    threshold: 150,
    severity: 'watch',
    enabled: true,
    autoRunAgent: true,
    targetAgent: 'personal_assistant',
    actionPrompt:
      'A city exceeded our US AQI 150 threshold. Summarize the air quality hazard and give practical health and outdoor scheduling advice.',
    cooldownMinutes: 45,
  },
  {
    name: 'High Wind Gust Protocol',
    region: 'Target Sector',
    metric: 'gust_kmh',
    operator: 'gte',
    threshold: 65,
    severity: 'warning',
    enabled: true,
    autoRunAgent: false,
    targetAgent: 'personal_assistant',
    actionPrompt:
      'High wind gusts detected in the monitored sector. Outline immediate precautions and logistics adjustments.',
    cooldownMinutes: 30,
  },
  {
    name: 'Cyclonic Pressure Drop',
    region: 'Global',
    metric: 'pressure_low_hpa',
    operator: 'lte',
    threshold: 992,
    severity: 'critical',
    enabled: true,
    autoRunAgent: true,
    targetAgent: 'research',
    actionPrompt:
      'Deep low-pressure center detected below 992 hPa. Assess potential cyclogenesis or severe squall development in plain tactical terms.',
    cooldownMinutes: 60,
  },
];

export function loadStoredRadarRules(): RadarAlertRule[] {
  try {
    if (typeof window === 'undefined') return [];
    const raw = window.localStorage.getItem(RADAR_RULES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveStoredRadarRules(rules: RadarAlertRule[]): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(RADAR_RULES_STORAGE_KEY, JSON.stringify(rules.slice(0, 40)));
    }
  } catch {
    // Ignore quota/storage errors
  }
}

export function loadStoredRadarHistory(): RadarAlertHistoryItem[] {
  try {
    if (typeof window === 'undefined') return [];
    const raw = window.localStorage.getItem(RADAR_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveStoredRadarHistory(items: RadarAlertHistoryItem[]): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(RADAR_HISTORY_STORAGE_KEY, JSON.stringify(items.slice(0, 60)));
    }
  } catch {
    // Ignore quota/storage errors
  }
}

export function readMetricValue(
  rule: RadarAlertRule,
  snap: RadarTelemetrySnapshot,
): { value: number; observedRegion: string } | null {
  const isGlobal = rule.region.trim().toLowerCase() === 'global';

  switch (rule.metric) {
    case 'aqi': {
      if (isGlobal && snap.worstCityAqi) {
        return { value: snap.worstCityAqi.usAqi, observedRegion: snap.worstCityAqi.name };
      }
      if (typeof snap.usAqi === 'number') {
        return { value: snap.usAqi, observedRegion: snap.locationLabel };
      }
      return null;
    }
    case 'wind_kmh':
      return typeof snap.windKmh === 'number'
        ? { value: snap.windKmh, observedRegion: snap.locationLabel }
        : null;
    case 'gust_kmh':
      if (isGlobal && typeof snap.maxGustGlobalKmh === 'number') {
        return { value: snap.maxGustGlobalKmh, observedRegion: 'Global Peak' };
      }
      return typeof snap.gustKmh === 'number'
        ? { value: snap.gustKmh, observedRegion: snap.locationLabel }
        : null;
    case 'precip_mm':
      return typeof snap.precipMm === 'number'
        ? { value: snap.precipMm, observedRegion: snap.locationLabel }
        : null;
    case 'pressure_low_hpa':
      if (isGlobal && typeof snap.minPressureGlobalHpa === 'number') {
        return { value: snap.minPressureGlobalHpa, observedRegion: 'Global Low' };
      }
      return typeof snap.pressureHpa === 'number'
        ? { value: snap.pressureHpa, observedRegion: snap.locationLabel }
        : null;
    case 'storm_count':
      return typeof snap.stormCount === 'number'
        ? {
            value: snap.stormCount,
            observedRegion: snap.activeStormLabels?.[0] || 'Global Radar',
          }
        : null;
    case 'lightning_rate':
      return typeof snap.lightningRatePerMin === 'number'
        ? { value: snap.lightningRatePerMin, observedRegion: 'Global Convective Cells (SIM)' }
        : null;
    default:
      return null;
  }
}

export function isRuleTriggered(
  rule: RadarAlertRule,
  observedValue: number,
  nowMs: number,
): boolean {
  if (!rule.enabled) return false;
  const cooldownMs = Math.max(1, rule.cooldownMinutes) * 60_000;
  if (rule.lastTriggeredAt && nowMs - rule.lastTriggeredAt < cooldownMs) return false;
  return rule.operator === 'gte' ? observedValue >= rule.threshold : observedValue <= rule.threshold;
}

export function formatRuleCondition(rule: Pick<RadarAlertRule, 'metric' | 'operator' | 'threshold'>): string {
  const meta = RADAR_METRIC_META[rule.metric];
  const op = rule.operator === 'gte' ? '≥' : '≤';
  return `${meta.label} ${op} ${rule.threshold} ${meta.unit}`;
}
