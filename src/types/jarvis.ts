export type NavScreen =
  | 'dashboard'
  | 'world_monitor'
  | 'live_feed'
  | 'chat'
  | 'voice'
  | 'agents'
  | 'automation'
  | 'research'
  | 'knowledge'
  | 'integrations'
  | 'tasks'
  | 'memory'
  | 'markets'
  | 'suit_lab'
  | 'settings';

export type HudViewMode = 'holographic' | 'wireframe';

export type StarkAudioPreset =
  | 'stark_harmonic'
  | 'mechanical_tactile'
  | 'quantum_chime'
  | 'subdued_stealth';

export interface HudAudioProfile {
  preset: StarkAudioPreset;
  volume: number;
  pitchShift: number;
  mechanicalLayer: boolean;
}

export type WakeStage =
  | 'off'
  | 'armed'
  | 'awaiting_phrase'
  | 'verifying'
  | 'woken'
  | 'error';

export type CoreVisualState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'alert'
  | 'halted';

export type AgentId =
  | 'personal_assistant'
  | 'research'
  | 'coding'
  | 'design'
  | 'email'
  | 'business'
  | 'marketing'
  | 'automation'
  | 'data_analyst'
  | 'computer_control';

export interface AgentDefinition {
  id: AgentId;
  name: string;
  domain: string;
  description: string;
  capabilities: string[];
  permissions: string[];
  securityBoundary: string;
  requiresConfirmationFor: string[];
  defaultModel: string;
}

export type EpistemicLabel = 'verified' | 'retrieved' | 'inferred' | 'mixed';

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface PendingConfirmationAction {
  id: string;
  actionType:
    | 'send_email'
    | 'create_calendar_event'
    | 'create_task'
    | 'run_sandbox_script'
    | 'save_knowledge_doc';
  title: string;
  description: string;
  riskLevel: 'low' | 'medium' | 'high';
  payload: Record<string, unknown>;
}

export interface ChatAttachment {
  name: string;
  mimeType: string;
  base64Data: string;
}

export interface ChatMessageRecord {
  id: string;
  ownerId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  agentId: AgentId | 'orchestrator';
  epistemicLabel: EpistemicLabel;
  createdAt: unknown;
  sources?: GroundingSource[];
  pendingAction?: PendingConfirmationAction | null;
}

export interface ConversationRecord {
  id: string;
  ownerId: string;
  title: string;
  activeAgentId: string;
  lastMessagePreview: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export type MemoryLayer = 'short_term' | 'long_term' | 'knowledge';

export interface MemoryRecord {
  id: string;
  ownerId: string;
  layer: MemoryLayer;
  title: string;
  content: string;
  sourceType: 'verified' | 'retrieved' | 'inferred';
  tags: string[];
  embedding: number[];
  pinned?: boolean;
  createdAt: unknown;
  updatedAt: unknown;
  similarity?: number;
}

export interface TaskSubtask {
  id: string;
  parentId: string | null;
  title: string;
  completed: boolean;
  agentId?: string;
  lastOutput?: string;
}

export type TaskRecurrence = 'none' | 'daily' | 'weekly' | 'weekdays' | 'monthly';

export interface TaskRecord {
  id: string;
  ownerId: string;
  title: string;
  description: string;
  status: 'todo' | 'in_progress' | 'completed' | 'cancelled';
  priority: 'low' | 'medium' | 'high' | 'critical';
  dueAt: string;
  agentId: string;
  subtasks?: TaskSubtask[];
  recurrence?: TaskRecurrence;
  order?: number;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface GlobalCommandResult {
  action:
    | 'navigate'
    | 'create_task'
    | 'run_workflow'
    | 'run_agent'
    | 'research'
    | 'toggle_theme'
    | 'toggle_wake'
    | 'unknown';
  summary: string;
  screen?: NavScreen;
  agentId?: AgentId;
  prompt?: string;
  workflowId?: string;
  taskTitle?: string;
  taskPriority?: TaskRecord['priority'];
}

export type TaskVoiceActionType =
  | 'create_task'
  | 'add_subtask'
  | 'toggle_subtask'
  | 'delete_subtask'
  | 'update_task'
  | 'breakdown_task'
  | 'delete_task'
  | 'filter_tasks'
  | 'expand_all'
  | 'read_summary'
  | 'unknown';

export interface TaskVoicePlannedSubtask {
  title: string;
  children?: string[];
}

export interface TaskVoiceCommandResult {
  action: TaskVoiceActionType;
  confidence: number;
  spokenSummary: string;
  taskId?: string | null;
  subtaskId?: string | null;
  parentSubtaskId?: string | null;
  title?: string;
  description?: string;
  priority?: 'low' | 'medium' | 'high' | 'critical';
  status?: 'todo' | 'in_progress' | 'completed' | 'cancelled';
  dueAt?: string;
  agentId?: AgentId;
  completed?: boolean;
  items?: TaskVoicePlannedSubtask[];
  filter?: 'all' | 'open' | 'in_progress' | 'completed';
  searchQuery?: string;
  expanded?: boolean;
}

export interface AutomationRecord {
  id: string;
  ownerId: string;
  name: string;
  triggerType: 'schedule' | 'webhook' | 'manual';
  scheduleExpr: string;
  targetAgent: string;
  actionPrompt: string;
  enabled: boolean;
  lastOutput: string;
  status: 'idle' | 'running' | 'succeeded' | 'failed';
  webhookSecret?: string;
  lastRunAt?: string;
  runCount?: number;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface AgentRunRecord {
  id: string;
  ownerId: string;
  agentId: string;
  agentName: string;
  intent: string;
  status: 'running' | 'awaiting_confirmation' | 'completed' | 'failed' | 'halted';
  inputSummary: string;
  outputSummary: string;
  durationMs: number;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface AgentSequenceStep {
  agentId: AgentId;
  prompt: string;
}

export interface AgentSequenceRecord {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  steps: AgentSequenceStep[];
  lastRunStatus: 'idle' | 'running' | 'completed' | 'failed';
  lastRunSummary: string;
  runCount: number;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface KnowledgeDocRecord {
  id: string;
  ownerId: string;
  title: string;
  docType: 'document' | 'research_report' | 'dataset' | 'note';
  content: string;
  summary: string;
  mimeType: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface AuditLogRecord {
  id: string;
  ownerId: string;
  action: string;
  resource: string;
  riskLevel: 'low' | 'medium' | 'high';
  approved: boolean;
  details: string;
  createdAt: unknown;
}

export interface SavedWatchlistCity {
  id: string;
  label: string;
  lat: number;
  lon: number;
  addedAt: number;
}

export interface AgentPromptPreset {
  id: string;
  name: string;
  agentId: AgentId;
  prompt: string;
  createdAt: number;
}

export interface SyncedRadarAlertRule {
  id: string;
  name: string;
  region: string;
  metric:
    | 'aqi'
    | 'wind_kmh'
    | 'gust_kmh'
    | 'precip_mm'
    | 'pressure_low_hpa'
    | 'storm_count'
    | 'lightning_rate';
  operator: 'gte' | 'lte';
  threshold: number;
  severity: 'advisory' | 'watch' | 'warning' | 'critical';
  enabled: boolean;
  autoRunAgent: boolean;
  targetAgent: AgentId;
  actionPrompt: string;
  cooldownMinutes: number;
  lastTriggeredAt?: number;
  triggerCount: number;
  createdAt: number;
}

export interface CryptoPortfolioHolding {
  id: string;
  symbol: string;
  name: string;
  quantity: number;
  avgBuyPriceUsd: number;
  assetId?: string;
  note?: string;
  updatedAt: number;
}

export interface UserProfileRecord {
  uid: string;
  email: string;
  displayName: string;
  voiceEnabled: boolean;
  preferredVoice: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
  voicePitch?: number;
  voiceSpeed?: number;
  wakePhrases?: string[];
  savedWatchlist?: SavedWatchlistCity[];
  radarRules?: SyncedRadarAlertRule[];
  agentPromptPresets?: AgentPromptPreset[];
  cryptoPortfolio?: CryptoPortfolioHolding[];
  emergencyStop: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface SystemNotification {
  id: string;
  title: string;
  message: string;
  level: 'info' | 'warning' | 'error' | 'success';
  timestamp: number;
}

export interface TelemetrySample {
  timestamp: number;
  cpuPercent: number;
  neuralPercent: number;
  memoryPercent: number;
  heapUsedMb: number;
  heapTotalMb?: number;
  rssMb?: number;
  externalMb?: number;
  totalMemMb?: number;
  usedMemMb?: number;
  activeExecutions: number;
  wsConnections: number;
  loadAvg1m: number;
  uptimeSec: number;
  halted: boolean;
}

export type LiveFeedCategory =
  | 'all'
  | 'world_tech'
  | 'business'
  | 'startups'
  | 'ai_tools';

export interface LiveNewsItem {
  id: string;
  title: string;
  summary: string;
  category: Exclude<LiveFeedCategory, 'all'>;
  sourceName: string;
  publishedLabel: string;
  url: string;
  topicTag: string;
}

export interface LiveFeedNewsResponse {
  category: LiveFeedCategory;
  items: LiveNewsItem[];
  sources: GroundingSource[];
  fetchedAt: number;
  cached: boolean;
  durationMs: number;
}

export type WorldTrendCategory =
  | 'all'
  | 'trending_tech'
  | 'business_summit'
  | 'competition'
  | 'startup'
  | 'tech_fest';

export type WorldTrendRegion = 'global' | 'americas' | 'emea' | 'apac';

export interface WorldTrendEvent {
  id: string;
  title: string;
  summary: string;
  category: Exclude<WorldTrendCategory, 'all'>;
  locationName: string;
  country: string;
  region: Exclude<WorldTrendRegion, 'global'>;
  lat: number;
  lon: number;
  sourceName: string;
  publishedLabel: string;
  publishedAtMs?: number;
  url: string;
  tag: string;
  exactGeo: boolean;
}

export interface WorldTrendsResponse {
  category: WorldTrendCategory;
  region: WorldTrendRegion;
  events: WorldTrendEvent[];
  counts: Record<Exclude<WorldTrendCategory, 'all'>, number>;
  fetchedAt: number;
  cached: boolean;
  durationMs: number;
}

export type IndiaZone =
  | 'all'
  | 'north'
  | 'south'
  | 'west'
  | 'east'
  | 'central'
  | 'northeast';

export type IndiaTrendCategory =
  | 'all'
  | 'trending'
  | 'tech_startup'
  | 'business'
  | 'events'
  | 'civic';

export interface IndiaCityWeather {
  tempC: number;
  humidityPercent: number;
  windKmh: number;
  weatherCode: number;
  condition: string;
}

export interface IndiaCityTrendItem {
  id: string;
  cityId: string;
  cityName: string;
  state: string;
  title: string;
  summary: string;
  category: Exclude<IndiaTrendCategory, 'all'>;
  sourceName: string;
  publishedLabel: string;
  publishedAtMs: number;
  url: string;
  tag: string;
}

export interface IndiaCityLiveSummary {
  id: string;
  code: string;
  name: string;
  state: string;
  zone: Exclude<IndiaZone, 'all'>;
  lat: number;
  lon: number;
  specialty: string;
  trendCount: number;
  topHeadline: string;
  topCategory: Exclude<IndiaTrendCategory, 'all'>;
  topSource: string;
  topPublishedLabel: string;
  topTag: string;
  heatScore: number;
  weather: IndiaCityWeather | null;
  trends: IndiaCityTrendItem[];
}

export interface IndiaTrendsResponse {
  cities: IndiaCityLiveSummary[];
  zone: IndiaZone;
  totalTrends: number;
  categoryCounts: Record<Exclude<IndiaTrendCategory, 'all'>, number>;
  fetchedAt: number;
  cached: boolean;
  durationMs: number;
  focusedCityId?: string;
}

export type WeatherRiskLevel = 'nominal' | 'advisory' | 'watch' | 'warning';

export interface WeatherCurrentSnapshot {
  tempC: number;
  feelsLikeC: number;
  humidityPercent: number;
  windKmh: number;
  gustKmh: number;
  windDirDeg: number;
  pressureHpa: number;
  cloudCoverPercent: number;
  precipMm: number;
  uvIndex: number;
  weatherCode: number;
  condition: string;
  isDay: boolean;
}

export interface WeatherHourlyPoint {
  time: string;
  hourLabel: string;
  tempC: number;
  feelsLikeC: number;
  precipProb: number;
  precipMm: number;
  windKmh: number;
  gustKmh: number;
  cloudCover: number;
  humidity: number;
  pressureHpa: number;
  weatherCode: number;
  condition: string;
}

export interface WeatherDailyPoint {
  date: string;
  dayLabel: string;
  tempMaxC: number;
  tempMinC: number;
  precipProbMax: number;
  precipSumMm: number;
  uvIndexMax: number;
  windMaxKmh: number;
  sunrise: string;
  sunset: string;
  weatherCode: number;
  condition: string;
}

export interface WeatherAirQuality {
  usAqi: number;
  europeanAqi: number;
  pm25: number;
  pm10: number;
  co: number;
  no2: number;
  so2: number;
  o3: number;
  dust: number;
  dominantPollutant: string;
  label: string;
}

export interface WeatherPastHourlyPoint extends WeatherHourlyPoint {
  usAqi?: number;
  pm25?: number;
  pm10?: number;
}

export interface GlobalCityAqiRecord {
  id: string;
  code: string;
  name: string;
  country: string;
  lat: number;
  lon: number;
  airQuality: WeatherAirQuality;
}

export interface GlobalAqiResponse {
  cities: GlobalCityAqiRecord[];
  fetchedAt: number;
  cached: boolean;
}

export interface WeatherPredictorInsight {
  riskLevel: WeatherRiskLevel;
  headline: string;
  summary: string;
  pressureTrend: 'rising' | 'steady' | 'falling';
  pressureDeltaHpa: number;
  nextRainWindow: string | null;
  peakWindKmh: number;
  peakTempC: number;
  advisories: string[];
}

export interface WeatherForecastResponse {
  locationLabel: string;
  lat: number;
  lon: number;
  timezone: string;
  current: WeatherCurrentSnapshot;
  airQuality: WeatherAirQuality | null;
  hourly: WeatherHourlyPoint[];
  pastHourly24h: WeatherPastHourlyPoint[];
  daily: WeatherDailyPoint[];
  predictor: WeatherPredictorInsight;
  fetchedAt: number;
  cached: boolean;
}

export interface RainViewerFrame {
  time: number;
  path: string;
  label: string;
  isNowcast: boolean;
}

export interface SatelliteRadarManifest {
  host: string;
  radarFrames: RainViewerFrame[];
  satelliteFrames: RainViewerFrame[];
  fetchedAt: number;
  cached: boolean;
}

export type WeatherSeverityLevel = 'advisory' | 'watch' | 'warning' | 'extreme';

export interface StormTrackPoint {
  hourOffset: number;
  label: string;
  lat: number;
  lon: number;
  pressureHpa: number;
  maxWindKmh: number;
  coneRadiusKm: number;
}

export interface MeteorologicalSeverityAlert {
  id: string;
  title: string;
  region: string;
  lat: number;
  lon: number;
  severity: WeatherSeverityLevel;
  category: 'storm_cyclone' | 'gale_wind' | 'thunderstorm' | 'heavy_rain' | 'pressure_drop';
  summary: string;
  pressureHpa: number;
  pressureDelta12h: number;
  windKmh: number;
  gustKmh: number;
  precipMm: number;
  weatherCode: number;
  trackProjection: StormTrackPoint[];
}

export interface SynopticGridPoint {
  lat: number;
  lon: number;
  pressureMslHpa: number;
  pressureDelta12h: number;
  windKmh: number;
  windDirDeg: number;
  gustKmh: number;
  precipMm: number;
  weatherCode: number;
}

export interface GlobalSynopticResponse {
  gridLats: number[];
  gridLons: number[];
  points: SynopticGridPoint[];
  alerts: MeteorologicalSeverityAlert[];
  highPressureCenters: Array<{ lat: number; lon: number; pressureHpa: number }>;
  lowPressureCenters: Array<{ lat: number; lon: number; pressureHpa: number }>;
  minPressureHpa: number;
  maxPressureHpa: number;
  maxGustKmh: number;
  fetchedAt: number;
  cached: boolean;
}

export type AerosolMetricMode = 'aod' | 'pm25' | 'dust' | 'pm10';

export interface AerosolGridPoint {
  id: string;
  lat: number;
  lon: number;
  region: string;
  aod: number;
  pm25: number;
  pm10: number;
  dust: number;
  co: number;
  usAqi: number;
}

export interface GlobalAerosolResponse {
  points: AerosolGridPoint[];
  hotspots: AerosolGridPoint[];
  maxAod: number;
  avgAod: number;
  maxPm25: number;
  maxPm10: number;
  maxDust: number;
  fetchedAt: number;
  cached: boolean;
}

export interface SimulatedLightningFlash {
  id: string;
  lat: number;
  lon: number;
  createdAt: number;
  peakKa: number;
  intensity: number;
  region?: string;
}

export type MarketAssetKind = 'stock' | 'crypto';
export type MarketTrendSignal = 'bullish' | 'neutral' | 'bearish';

export interface MarketHistoryPoint {
  label: string;
  timestamp: number;
  price: number;
  volume?: number;
}

export interface MarketAssetQuote {
  id: string;
  symbol: string;
  name: string;
  kind: MarketAssetKind;
  currency: string;
  price: number;
  change24hPct: number;
  change7dPct: number;
  high24h: number;
  low24h: number;
  marketCap: number | null;
  volume24h: number | null;
  rsi14: number | null;
  smaShort: number | null;
  volatilityPct: number;
  signal: MarketTrendSignal;
  exchange?: string;
  imageUrl?: string;
  sparkline: MarketHistoryPoint[];
  updatedAt: number;
}

export interface TrendingCryptoItem {
  id: string;
  symbol: string;
  name: string;
  marketCapRank: number | null;
  priceUsd: number | null;
  change24hPct: number | null;
  thumb?: string;
  url: string;
}

export interface MarketsOverviewResponse {
  stocks: MarketAssetQuote[];
  crypto: MarketAssetQuote[];
  trendingCrypto: TrendingCryptoItem[];
  fetchedAt: number;
  cached: boolean;
  warnings: string[];
}

export interface MarketAnalysisResponse {
  symbol: string;
  kind: MarketAssetKind;
  analysis: string;
  generatedAt: number;
}

export type AiLaunchKind = 'product' | 'model';

export interface AiProductLaunchItem {
  id: string;
  title: string;
  summary: string;
  kind: AiLaunchKind;
  sourceName: string;
  url: string;
  publishedAtMs: number;
  publishedLabel: string;
  metricLabel?: string;
  tag: string;
}

export interface AiLaunchesResponse {
  items: AiProductLaunchItem[];
  fetchedAt: number;
  cached: boolean;
  counts: {
    all: number;
    product: number;
    model: number;
  };
}

