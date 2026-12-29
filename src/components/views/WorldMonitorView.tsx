import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BellPlus,
  Compass,
  Cpu,
  Crosshair,
  ExternalLink,
  Flame,
  Globe2,
  Landmark,
  Minimize2,
  Pause,
  Play,
  Radar,
  Radio,
  RefreshCw,
  Rocket,
  Satellite,
  Search,
  ShieldAlert,
  Sparkles,
  Star,
  Trophy,
  Waves,
  Wind,
  X,
  Zap,
} from 'lucide-react';
import { authedFetch } from '../../lib/apiClient';
import {
  computeNightHemisphereSvgPath,
  projectEquirectangular,
  projectOrthographicPoint,
  renderEarthRadarSphere,
  WORLD_BORDERS_SVG_PATH,
  WORLD_LAND_SVG_PATH,
  type EarthAerosolPlume,
  type EarthLightningFlash,
  type EarthRadarMarker,
  type EarthStormTrack,
} from '../../lib/earthGlobe';
import { SEVERITY_META } from '../../lib/meteoOverlay';
import { playStarkCue } from '../../lib/starkSound';
import { useJarvisStore } from '../../store/useJarvisStore';
import { EarthWeatherPredictorPanel } from '../EarthWeatherPredictorPanel';
import { IndiaLiveRadarPanel } from '../IndiaLiveRadarPanel';
import { RadarAlertsPanel } from '../RadarAlertsPanel';
import { evaluateRadarSnapshotAgainstRules } from '../../lib/radarAlertRunner';
import type {
  AerosolGridPoint,
  AerosolMetricMode,
  GlobalAerosolResponse,
  GlobalAqiResponse,
  GlobalCityAqiRecord,
  GlobalSynopticResponse,
  IndiaCityLiveSummary,
  IndiaTrendsResponse,
  MeteorologicalSeverityAlert,
  SatelliteRadarManifest,
  SavedWatchlistCity,
  SimulatedLightningFlash,
  WeatherForecastResponse,
  WeatherPastHourlyPoint,
  WorldTrendCategory,
  WorldTrendEvent,
  WorldTrendsResponse,
} from '../../types/jarvis';

interface WorldMonitorViewProps {
  onMinimizeWindow: () => void;
  onScanRegionIntel: (prompt: string) => Promise<void>;
  onSyncWatchlist?: (cities: SavedWatchlistCity[]) => Promise<void> | void;
}

type SignalLayer = 'all' | 'network' | 'orbital' | 'air_sea' | 'thermal';
type RegionPreset = 'global' | 'americas' | 'emea' | 'apac' | 'india';
type SweepSpeed = 'slow' | 'nominal' | 'fast' | 'hold';

interface WorldNode {
  id: string;
  code: string;
  name: string;
  region: Exclude<RegionPreset, 'global'>;
  category: Exclude<SignalLayer, 'all'>;
  lat: number;
  lon: number;
  timezone: string;
  status: 'nominal' | 'elevated' | 'alert';
  band: string;
  latencyMs: number;
  summary: string;
}

interface RadarContact {
  id: string;
  callsign: string;
  category: Exclude<SignalLayer, 'all'>;
  bearingDeg: number;
  distanceKm: number;
  altitude: string;
  speed: string;
  status: 'nominal' | 'elevated' | 'alert';
}

const WORLD_NODES: WorldNode[] = [
  {
    id: 'sf-core',
    code: 'US-SFO',
    name: 'San Francisco',
    region: 'americas',
    category: 'network',
    lat: 37.77,
    lon: -122.42,
    timezone: 'America/Los_Angeles',
    status: 'nominal',
    band: '10.4 GHz Ka',
    latencyMs: 14,
    summary: 'West Coast primary compute mesh and fiber gateway.',
  },
  {
    id: 'nyc-relay',
    code: 'US-NYC',
    name: 'New York',
    region: 'americas',
    category: 'network',
    lat: 40.71,
    lon: -74.01,
    timezone: 'America/New_York',
    status: 'nominal',
    band: '8.2 GHz X',
    latencyMs: 21,
    summary: 'Trans-Atlantic financial and data backbone relay.',
  },
  {
    id: 'gru-sensor',
    code: 'BR-GRU',
    name: 'São Paulo',
    region: 'americas',
    category: 'thermal',
    lat: -23.55,
    lon: -46.63,
    timezone: 'America/Sao_Paulo',
    status: 'elevated',
    band: '4.8 GHz C',
    latencyMs: 68,
    summary: 'South American atmospheric and grid telemetry station.',
  },
  {
    id: 'kef-polar',
    code: 'IS-KEF',
    name: 'Reykjavik',
    region: 'emea',
    category: 'orbital',
    lat: 64.15,
    lon: -21.94,
    timezone: 'Atlantic/Reykjavik',
    status: 'nominal',
    band: '26.5 GHz Ku',
    latencyMs: 39,
    summary: 'North Atlantic polar orbit ground tracking dish.',
  },
  {
    id: 'lon-hub',
    code: 'UK-LON',
    name: 'London',
    region: 'emea',
    category: 'air_sea',
    lat: 51.51,
    lon: -0.13,
    timezone: 'Europe/London',
    status: 'nominal',
    band: '5.6 GHz C',
    latencyMs: 28,
    summary: 'North Sea & Channel maritime/airspace corridor monitor.',
  },
  {
    id: 'zrh-vault',
    code: 'CH-ZRH',
    name: 'Zurich',
    region: 'emea',
    category: 'network',
    lat: 47.37,
    lon: 8.54,
    timezone: 'Europe/Zurich',
    status: 'nominal',
    band: '12.1 GHz Ku',
    latencyMs: 31,
    summary: 'Central European encrypted knowledge synchronization vault.',
  },
  {
    id: 'dxb-sector',
    code: 'AE-DXB',
    name: 'Dubai',
    region: 'emea',
    category: 'air_sea',
    lat: 25.2,
    lon: 55.27,
    timezone: 'Asia/Dubai',
    status: 'elevated',
    band: '9.4 GHz X',
    latencyMs: 52,
    summary: 'Middle East aviation and maritime transit telemetry relay.',
  },
  {
    id: 'del-india',
    code: 'IN-DEL',
    name: 'New Delhi, India',
    region: 'apac',
    category: 'network',
    lat: 28.61,
    lon: 77.21,
    timezone: 'Asia/Kolkata',
    status: 'nominal',
    band: '18.6 GHz Ka',
    latencyMs: 26,
    summary: 'South Asian core fiber gateway, orbital ground link & telemetry hub.',
  },
  {
    id: 'sin-link',
    code: 'SG-SIN',
    name: 'Singapore',
    region: 'apac',
    category: 'air_sea',
    lat: 1.35,
    lon: 103.82,
    timezone: 'Asia/Singapore',
    status: 'nominal',
    band: '6.2 GHz S',
    latencyMs: 44,
    summary: 'Malacca Strait shipping lane & subsea cable monitor.',
  },
  {
    id: 'tyo-node',
    code: 'JP-TYO',
    name: 'Tokyo',
    region: 'apac',
    category: 'thermal',
    lat: 35.68,
    lon: 139.69,
    timezone: 'Asia/Tokyo',
    status: 'alert',
    band: '14.2 GHz Ku',
    latencyMs: 37,
    summary: 'Pacific Ring seismic, weather front, and edge compute beacon.',
  },
  {
    id: 'syd-array',
    code: 'AU-SYD',
    name: 'Sydney',
    region: 'apac',
    category: 'orbital',
    lat: -33.87,
    lon: 151.21,
    timezone: 'Australia/Sydney',
    status: 'nominal',
    band: '22.0 GHz K',
    latencyMs: 58,
    summary: 'Southern Hemisphere deep-space & orbital telemetry array.',
  },
];

const SVG_W = 1000;
const SVG_H = 500;

function projectLonLat(lon: number, lat: number): { x: number; y: number } {
  return projectEquirectangular(lon, lat);
}

function buildRadarContacts(node: WorldNode): RadarContact[] {
  const seed = node.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  return [
    {
      id: `${node.id}-c1`,
      callsign: `${node.code}-SAT1`,
      category: 'orbital',
      bearingDeg: (seed * 37) % 360,
      distanceKm: 280 + (seed % 180),
      altitude: '540 km LEO',
      speed: '7.66 km/s',
      status: 'nominal',
    },
    {
      id: `${node.id}-c2`,
      callsign: `SKY-${104 + (seed % 80)}`,
      category: 'air_sea',
      bearingDeg: (seed * 73 + 65) % 360,
      distanceKm: 190 + ((seed * 3) % 320),
      altitude: '11.2 km',
      speed: '890 km/h',
      status: 'nominal',
    },
    {
      id: `${node.id}-c3`,
      callsign: `RELAY-${node.code.slice(-3)}`,
      category: 'network',
      bearingDeg: (seed * 19 + 150) % 360,
      distanceKm: 110 + ((seed * 7) % 210),
      altitude: 'Surface',
      speed: 'Fixed Link',
      status: node.status,
    },
    {
      id: `${node.id}-c4`,
      callsign: `ATMOS-${(seed % 9) + 1}`,
      category: 'thermal',
      bearingDeg: (seed * 53 + 235) % 360,
      distanceKm: 410 + ((seed * 11) % 520),
      altitude: '18.4 km',
      speed: '64 km/h',
      status: node.status === 'alert' ? 'alert' : 'elevated',
    },
    {
      id: `${node.id}-c5`,
      callsign: `MAR-${220 + (seed % 50)}`,
      category: 'air_sea',
      bearingDeg: (seed * 91 + 305) % 360,
      distanceKm: 340 + ((seed * 13) % 410),
      altitude: 'Sea Level',
      speed: '22 kt',
      status: 'nominal',
    },
  ];
}

function formatLocalTime(timezone: string, now: Date): string {
  try {
    return now.toLocaleTimeString('en-US', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  } catch {
    return '--:--:--';
  }
}

const VIEWBOX_BY_REGION: Record<RegionPreset, string> = {
  global: `0 0 ${SVG_W} ${SVG_H}`,
  americas: '75 45 410 380',
  emea: '410 30 330 320',
  apac: '645 75 340 335',
  india: '655 118 138 148',
};

const TREND_META: Record<
  Exclude<WorldTrendCategory, 'all'>,
  {
    label: string;
    shortLabel: string;
    color: string;
    badgeClass: string;
    dotClass: string;
    icon: typeof Cpu;
  }
> = {
  trending_tech: {
    label: 'Trending Tech',
    shortLabel: 'Tech',
    color: '#22d3ee',
    badgeClass: 'border-cyan-400/40 bg-cyan-500/12 text-cyan-200',
    dotClass: 'bg-cyan-400',
    icon: Cpu,
  },
  business_summit: {
    label: 'Business Summits',
    shortLabel: 'Summits',
    color: '#fbbf24',
    badgeClass: 'border-amber-400/40 bg-amber-500/12 text-amber-200',
    dotClass: 'bg-amber-400',
    icon: Landmark,
  },
  competition: {
    label: 'Competitions',
    shortLabel: 'Competitions',
    color: '#c084fc',
    badgeClass: 'border-purple-400/40 bg-purple-500/12 text-purple-200',
    dotClass: 'bg-purple-400',
    icon: Trophy,
  },
  startup: {
    label: 'Startups',
    shortLabel: 'Startups',
    color: '#34d399',
    badgeClass: 'border-emerald-400/40 bg-emerald-500/12 text-emerald-200',
    dotClass: 'bg-emerald-400',
    icon: Rocket,
  },
  tech_fest: {
    label: 'Live Tech Fests',
    shortLabel: 'Tech Fests',
    color: '#fb7185',
    badgeClass: 'border-rose-400/40 bg-rose-500/12 text-rose-200',
    dotClass: 'bg-rose-400',
    icon: Flame,
  },
};

export function WorldMonitorView({
  onMinimizeWindow,
  onScanRegionIntel,
  onSyncWatchlist,
}: WorldMonitorViewProps) {
  const emergencyStop = useJarvisStore((s) => s.emergencyStop);
  const hudViewMode = useJarvisStore((s) => s.hudViewMode);
  const radarRules = useJarvisStore((s) => s.radarRules);
  const radarAlertHistory = useJarvisStore((s) => s.radarAlertHistory);
  const savedWatchlist = useJarvisStore((s) => s.savedWatchlist);
  const toggleWatchlistCity = useJarvisStore((s) => s.toggleWatchlistCity);
  const removeWatchlistCity = useJarvisStore((s) => s.removeWatchlistCity);
  const addRadarRule = useJarvisStore((s) => s.addRadarRule);
  const setLatestRadarSnapshot = useJarvisStore((s) => s.setLatestRadarSnapshot);
  const pushNotification = useJarvisStore((s) => s.pushNotification);
  const isWireframe = hudViewMode === 'wireframe';
  const [radarTab, setRadarTab] = useState<'overview' | 'satellite' | 'alerts' | 'trends'>('overview');
  const unreadRadarAlertsCount = radarAlertHistory.filter((h) => !h.acknowledged).length;

  const [now, setNow] = useState(() => new Date());
  const [layer, setLayer] = useState<SignalLayer>('all');
  const [regionPreset, setRegionPreset] = useState<RegionPreset>('global');
  const [selectedNodeId, setSelectedNodeId] = useState<string>(WORLD_NODES[0].id);
  const [selectedContactId, setSelectedContactId] = useState<string | null>(null);
  const [sweepSpeed, setSweepSpeed] = useState<SweepSpeed>('nominal');
  const [rangeScaleKm, setRangeScaleKm] = useState<500 | 1500 | 3000>(1500);
  const [sectorSearch, setSectorSearch] = useState('');
  const [scanningIntel, setScanningIntel] = useState(false);
  const [globeAutoSpin, setGlobeAutoSpin] = useState(true);

  // Live Global Trends & Events state
  const [showTrendPins, setShowTrendPins] = useState(true);
  const [trendCategory, setTrendCategory] = useState<WorldTrendCategory>('all');
  const [trendSearch, setTrendSearch] = useState('');
  const [trendEvents, setTrendEvents] = useState<WorldTrendEvent[]>([]);
  const [trendCounts, setTrendCounts] = useState<Record<Exclude<WorldTrendCategory, 'all'>, number>>({
    trending_tech: 0,
    business_summit: 0,
    competition: 0,
    startup: 0,
    tech_fest: 0,
  });
  const [trendsLoading, setTrendsLoading] = useState(true);
  const [trendsRefreshing, setTrendsRefreshing] = useState(false);
  const [trendsError, setTrendsError] = useState('');
  const [trendsFetchedAt, setTrendsFetchedAt] = useState<number | null>(null);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [lockedTarget, setLockedTarget] = useState<{
    lat: number;
    lon: number;
    label: string;
  } | null>(null);

  // Live India City-by-City Trending state
  const [indiaCities, setIndiaCities] = useState<IndiaCityLiveSummary[]>([]);
  const [indiaLoading, setIndiaLoading] = useState(true);
  const [indiaRefreshing, setIndiaRefreshing] = useState(false);
  const [indiaError, setIndiaError] = useState('');
  const [indiaFetchedAt, setIndiaFetchedAt] = useState<number | null>(null);
  const [selectedIndiaCityId, setSelectedIndiaCityId] = useState<string>('delhi');
  const [indiaCityDeepLoading, setIndiaCityDeepLoading] = useState(false);

  // Live Satellite View & Weather Predictor state
  const [weatherForecast, setWeatherForecast] = useState<WeatherForecastResponse | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(true);
  const [weatherRefreshing, setWeatherRefreshing] = useState(false);
  const [weatherError, setWeatherError] = useState('');
  const [radarManifest, setRadarManifest] = useState<SatelliteRadarManifest | null>(null);
  const [globalAqiCities, setGlobalAqiCities] = useState<GlobalCityAqiRecord[]>([]);
  const [globalAqiLoading, setGlobalAqiLoading] = useState(true);
  const [synopticData, setSynopticData] = useState<GlobalSynopticResponse | null>(null);
  const [synopticLoading, setSynopticLoading] = useState(true);
  const [showStormTracks, setShowStormTracks] = useState(true);
  const [selectedAlertId, setSelectedAlertId] = useState<string | null>(null);
  const [aerosolData, setAerosolData] = useState<GlobalAerosolResponse | null>(null);
  const [showAerosolLayer, setShowAerosolLayer] = useState(true);
  const [aerosolMode, setAerosolMode] = useState<AerosolMetricMode>('aod');
  const [selectedAerosolId, setSelectedAerosolId] = useState<string | null>(null);
  const [showLightning, setShowLightning] = useState(true);
  const [lightningFlashes, setLightningFlashes] = useState<SimulatedLightningFlash[]>([]);
  const [lightningTotalCount, setLightningTotalCount] = useState(0);
  const [lightningStrikesPerMin, setLightningStrikesPerMin] = useState(0);
  const [lightningPeakKa, setLightningPeakKa] = useState(0);

  // 24-Hour Time-Lapse Playback state (-24 = 24h ago, 0 = LIVE)
  const [replayOffsetHours, setReplayOffsetHours] = useState<number>(0);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState<1 | 2 | 4>(1);

  const weatherSectionRef = useRef<HTMLDivElement | null>(null);
  const lightningFlashesRef = useRef<SimulatedLightningFlash[]>([]);
  const lightningTimestampsRef = useRef<number[]>([]);
  const lightningSeqRef = useRef(0);
  const showLightningRef = useRef(true);
  showLightningRef.current = showLightning;
  const radarCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pingWaveRef = useRef<number | null>(null);
  const sweepAngleRef = useRef<number>(0);
  const globeRotationRef = useRef<{ lon: number; lat: number }>({
    lon: 77.21,
    lat: 22,
  });
  const globeDragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    startLon: number;
    startLat: number;
  }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    startLon: 0,
    startLat: 0,
  });
  const suppressClickRef = useRef(false);

  const [reducedMotion] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  );

  // Live UTC + regional clock tick
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const visibleNodes = useMemo(() => {
    const q = sectorSearch.trim().toLowerCase();
    return WORLD_NODES.filter((node) => {
      if (layer !== 'all' && node.category !== layer) return false;
      if (regionPreset !== 'global' && node.region !== regionPreset) return false;
      if (!q) return true;
      return (
        node.name.toLowerCase().includes(q) ||
        node.code.toLowerCase().includes(q) ||
        node.summary.toLowerCase().includes(q)
      );
    });
  }, [layer, regionPreset, sectorSearch]);

  const selectedNode = useMemo(
    () => WORLD_NODES.find((n) => n.id === selectedNodeId) || WORLD_NODES[0],
    [selectedNodeId],
  );

  const radarContacts = useMemo(() => {
    const all = buildRadarContacts(selectedNode);
    return layer === 'all' ? all : all.filter((c) => c.category === layer || c.category === 'network');
  }, [selectedNode, layer]);

  // Fetch live global trending tech, summits, competitions, startups & tech fests
  const loadWorldTrends = async (forceRefresh = false) => {
    if (forceRefresh) {
      setTrendsRefreshing(true);
    } else {
      setTrendsLoading(true);
    }
    setTrendsError('');
    try {
      const qs = new URLSearchParams({
        category: 'all',
        region: 'global',
        ...(forceRefresh ? { refresh: 'true' } : {}),
      });
      const res = await authedFetch<WorldTrendsResponse>(`/api/world-radar/trends?${qs.toString()}`);
      setTrendEvents(res.events || []);
      if (res.counts) setTrendCounts(res.counts);
      setTrendsFetchedAt(res.fetchedAt || Date.now());
    } catch (err) {
      setTrendsError(
        err instanceof Error ? err.message : 'Unable to load live global trend feeds right now.',
      );
    } finally {
      setTrendsLoading(false);
      setTrendsRefreshing(false);
    }
  };

  const loadIndiaTrends = async (opts?: { forceRefresh?: boolean; cityId?: string }) => {
    const forceRefresh = Boolean(opts?.forceRefresh);
    const cityId = opts?.cityId;
    if (cityId && !forceRefresh) {
      setIndiaCityDeepLoading(true);
    } else if (forceRefresh) {
      setIndiaRefreshing(true);
    } else {
      setIndiaLoading(true);
    }
    setIndiaError('');
    try {
      const qs = new URLSearchParams({
        zone: 'all',
        ...(cityId ? { city: cityId } : {}),
        ...(forceRefresh ? { refresh: 'true' } : {}),
      });
      const res = await authedFetch<IndiaTrendsResponse>(
        `/api/world-radar/india-trends?${qs.toString()}`,
      );
      if (Array.isArray(res.cities)) {
        setIndiaCities(res.cities);
      }
      setIndiaFetchedAt(res.fetchedAt || Date.now());
    } catch (err) {
      setIndiaError(
        err instanceof Error ? err.message : 'Unable to load live India city trends right now.',
      );
    } finally {
      setIndiaLoading(false);
      setIndiaRefreshing(false);
      setIndiaCityDeepLoading(false);
    }
  };

  useEffect(() => {
    void loadWorldTrends(false);
    void loadIndiaTrends({ forceRefresh: false });
    const refreshId = window.setInterval(() => {
      void loadWorldTrends(false);
      void loadIndiaTrends({ forceRefresh: false });
    }, 5 * 60 * 1000);
    return () => window.clearInterval(refreshId);
  }, []);

  const handleSelectIndiaCity = (city: IndiaCityLiveSummary, deepFetch = false) => {
    setSelectedIndiaCityId(city.id);
    setSelectedEventId(null);
    setLockedTarget({
      lat: city.lat,
      lon: city.lon,
      label: `${city.name}, India`,
    });
    if (deepFetch) {
      void loadIndiaTrends({ cityId: city.id });
    }
  };

  const handleFocusIndiaCityOnEarth = (city: IndiaCityLiveSummary) => {
    setSelectedIndiaCityId(city.id);
    setSelectedEventId(null);
    setLockedTarget({
      lat: city.lat,
      lon: city.lon,
      label: `${city.name}, India`,
    });
    setGlobeAutoSpin(false);
    pingWaveRef.current = performance.now();
  };

  const regionEvents = useMemo(() => {
    if (regionPreset === 'global') return trendEvents;
    if (regionPreset === 'india') {
      return trendEvents.filter(
        (ev) => ev.country.toLowerCase().includes('india') || ev.locationName.toLowerCase().includes('india'),
      );
    }
    return trendEvents.filter((ev) => ev.region === regionPreset);
  }, [trendEvents, regionPreset]);

  const regionTrendCounts = useMemo(() => {
    const next: Record<Exclude<WorldTrendCategory, 'all'>, number> = {
      trending_tech: 0,
      business_summit: 0,
      competition: 0,
      startup: 0,
      tech_fest: 0,
    };
    for (const ev of regionEvents) next[ev.category] += 1;
    return next;
  }, [regionEvents]);

  const visibleTrendEvents = useMemo(() => {
    const q = trendSearch.trim().toLowerCase();
    return regionEvents.filter((ev) => {
      if (trendCategory !== 'all' && ev.category !== trendCategory) return false;
      if (!q) return true;
      return (
        ev.title.toLowerCase().includes(q) ||
        ev.locationName.toLowerCase().includes(q) ||
        ev.country.toLowerCase().includes(q) ||
        ev.tag.toLowerCase().includes(q) ||
        ev.sourceName.toLowerCase().includes(q)
      );
    });
  }, [regionEvents, trendCategory, trendSearch]);

  const selectedEvent = useMemo(
    () => trendEvents.find((ev) => ev.id === selectedEventId) || null,
    [trendEvents, selectedEventId],
  );

  const isReplaying24h = replayOffsetHours < -0.25;
  const effectiveTimeMs = now.getTime() + replayOffsetHours * 3_600_000;
  const effectiveTime = useMemo(() => new Date(effectiveTimeMs), [effectiveTimeMs]);
  const effectiveTimeRef = useRef<Date>(effectiveTime);
  effectiveTimeRef.current = effectiveTime;

  const replayedTrendEvents = useMemo(() => {
    if (!isReplaying24h) return visibleTrendEvents;
    const cutoff24hMs = now.getTime() - 24 * 3_600_000;
    return visibleTrendEvents.filter((ev) => {
      if (!ev.publishedAtMs || ev.publishedAtMs < cutoff24hMs) return true;
      return ev.publishedAtMs <= effectiveTimeMs;
    });
  }, [visibleTrendEvents, isReplaying24h, effectiveTimeMs, now]);

  const recent24hSummitStats = useMemo(() => {
    const cutoff24hMs = now.getTime() - 24 * 3_600_000;
    const within24h = visibleTrendEvents.filter(
      (ev) => typeof ev.publishedAtMs === 'number' && ev.publishedAtMs >= cutoff24hMs,
    );
    const revealed = within24h.filter((ev) => (ev.publishedAtMs || 0) <= effectiveTimeMs);
    return { total: within24h.length, revealed: revealed.length };
  }, [visibleTrendEvents, now, effectiveTimeMs]);

  const replayedMeteoSnapshot = useMemo<WeatherPastHourlyPoint | null>(() => {
    const past = weatherForecast?.pastHourly24h || [];
    if (past.length === 0) return null;
    const hoursAgo = Math.min(past.length - 1, Math.max(0, Math.round(-replayOffsetHours)));
    return past[past.length - 1 - hoursAgo] || null;
  }, [weatherForecast?.pastHourly24h, replayOffsetHours]);

  const globeMarkers = useMemo<EarthRadarMarker[]>(() => {
    if (!showTrendPins) return [];
    const baseMarkers: EarthRadarMarker[] = replayedTrendEvents.slice(0, 36).map((ev) => ({
      id: ev.id,
      lon: ev.lon,
      lat: ev.lat,
      color: TREND_META[ev.category].color,
      selected: ev.id === selectedEventId,
    }));
    if (regionPreset === 'india' || regionPreset === 'global') {
      const indiaMarkers: EarthRadarMarker[] = indiaCities.map((c) => ({
        id: `in_${c.id}`,
        lon: c.lon,
        lat: c.lat,
        color:
          c.topCategory === 'tech_startup'
            ? '#22d3ee'
            : c.topCategory === 'business'
              ? '#34d399'
              : c.topCategory === 'events'
                ? '#fb7185'
                : c.topCategory === 'civic'
                  ? '#c084fc'
                  : '#fbbf24',
        selected: c.id === selectedIndiaCityId && regionPreset === 'india',
      }));
      return regionPreset === 'india' ? indiaMarkers : [...baseMarkers, ...indiaMarkers];
    }
    return baseMarkers;
  }, [showTrendPins, visibleTrendEvents, selectedEventId, regionPreset, indiaCities, selectedIndiaCityId]);

  const activeContact = useMemo(
    () => radarContacts.find((c) => c.id === selectedContactId) || radarContacts[0] || null,
    [radarContacts, selectedContactId],
  );

  const targetCoords = lockedTarget || {
    lat: selectedNode.lat,
    lon: selectedNode.lon,
    label: selectedNode.name,
  };

  const loadWeatherForecast = async (
    lat: number,
    lon: number,
    label: string,
    forceRefresh = false,
  ) => {
    if (forceRefresh) {
      setWeatherRefreshing(true);
    } else {
      setWeatherLoading(true);
    }
    setWeatherError('');
    try {
      const qs = new URLSearchParams({
        lat: String(lat),
        lon: String(lon),
        label,
        ...(forceRefresh ? { refresh: 'true' } : {}),
      });
      const res = await authedFetch<WeatherForecastResponse>(
        `/api/world-radar/weather?${qs.toString()}`,
      );
      setWeatherForecast(res);
    } catch (err) {
      setWeatherError(
        err instanceof Error ? err.message : 'Unable to fetch live weather forecast right now.',
      );
    } finally {
      setWeatherLoading(false);
      setWeatherRefreshing(false);
    }
  };

  const loadRadarManifest = async (forceRefresh = false) => {
    try {
      const qs = forceRefresh ? '?refresh=true' : '';
      const res = await authedFetch<SatelliteRadarManifest>(`/api/world-radar/radar-frames${qs}`);
      setRadarManifest(res);
    } catch {
      // Non-fatal: satellite base map remains interactive without radar overlay frames.
    }
  };

  const loadGlobalAqi = async (forceRefresh = false) => {
    setGlobalAqiLoading(true);
    try {
      const qs = forceRefresh ? '?refresh=true' : '';
      const res = await authedFetch<GlobalAqiResponse>(`/api/world-radar/global-aqi${qs}`);
      setGlobalAqiCities(res.cities || []);
    } catch {
      // Non-fatal: individual city AQI still displays inside weather predictor.
    } finally {
      setGlobalAqiLoading(false);
    }
  };

  const loadSynopticData = async (forceRefresh = false) => {
    setSynopticLoading(true);
    try {
      const qs = forceRefresh ? '?refresh=true' : '';
      const res = await authedFetch<GlobalSynopticResponse>(`/api/world-radar/synoptic${qs}`);
      setSynopticData(res);
    } catch {
      // Non-fatal: satellite imagery and point forecast still operate.
    } finally {
      setSynopticLoading(false);
    }
  };

  const globeStormTracks = useMemo<EarthStormTrack[]>(() => {
    if (!showStormTracks || !synopticData) return [];
    return synopticData.alerts.map((alert) => ({
      id: alert.id,
      color: SEVERITY_META[alert.severity].color,
      selected: alert.id === selectedAlertId,
      points: alert.trackProjection.map((p) => ({ lon: p.lon, lat: p.lat })),
    }));
  }, [showStormTracks, synopticData, selectedAlertId]);

  // Real active storm/convective seed cells driving simulated lightning strike pulses
  const lightningSeedCells = useMemo(() => {
    const cells: Array<{ lat: number; lon: number; region: string; weight: number }> = [];
    if (synopticData) {
      for (const alert of synopticData.alerts) {
        cells.push({
          lat: alert.lat,
          lon: alert.lon,
          region: alert.region,
          weight:
            alert.severity === 'extreme'
              ? 3
              : alert.severity === 'warning'
                ? 2.2
                : alert.severity === 'watch'
                  ? 1.7
                  : 1.2,
        });
      }
      for (const pt of synopticData.points) {
        if (pt.weatherCode >= 61 || pt.precipMm >= 0.4 || pt.gustKmh >= 40) {
          cells.push({
            lat: pt.lat,
            lon: pt.lon,
            region: `${pt.lat.toFixed(0)}°, ${pt.lon.toFixed(0)}°`,
            weight: pt.weatherCode >= 95 ? 2.8 : pt.precipMm >= 2 ? 1.8 : 1,
          });
        }
      }
    }
    if (cells.length === 0) {
      // Fallback tropical convective belt cells when synoptic feed is momentarily calm
      cells.push(
        { lat: 14.5, lon: 121.0, region: 'Philippine Sea', weight: 1.2 },
        { lat: 19.0, lon: 72.8, region: 'Arabian Sea', weight: 1.2 },
        { lat: 25.8, lon: -80.2, region: 'Florida Straits', weight: 1.2 },
      );
    }
    return cells;
  }, [synopticData]);

  const handleResetLightning = () => {
    lightningFlashesRef.current = [];
    lightningTimestampsRef.current = [];
    setLightningFlashes([]);
    setLightningTotalCount(0);
    setLightningStrikesPerMin(0);
    setLightningPeakKa(0);
  };

  useEffect(() => {
    if (!showLightning || reducedMotion) {
      lightningFlashesRef.current = [];
      setLightningFlashes([]);
      return;
    }

    const totalWeight = lightningSeedCells.reduce((sum, c) => sum + c.weight, 0);
    const pickCell = () => {
      let r = Math.random() * totalWeight;
      for (const cell of lightningSeedCells) {
        r -= cell.weight;
        if (r <= 0) return cell;
      }
      return lightningSeedCells[0];
    };

    const spawnTick = () => {
      const now = Date.now();
      const burst = Math.random() < 0.35 ? 2 : 1;
      const fresh: SimulatedLightningFlash[] = [];
      let tickPeak = 0;

      for (let i = 0; i < burst; i += 1) {
        const cell = pickCell();
        const intensity = 0.32 + Math.random() * 0.68;
        const peakKa = Math.round(14 + intensity * 148);
        if (peakKa > tickPeak) tickPeak = peakKa;
        lightningSeqRef.current += 1;
        fresh.push({
          id: `ltg-${now}-${lightningSeqRef.current}`,
          lat: Math.max(-75, Math.min(75, cell.lat + (Math.random() - 0.5) * 6.5)),
          lon: ((((cell.lon + (Math.random() - 0.5) * 8.5) + 540) % 360) - 180),
          createdAt: now,
          peakKa,
          intensity,
          region: cell.region,
        });
        lightningTimestampsRef.current.push(now);
      }

      const active = [...lightningFlashesRef.current, ...fresh].filter(
        (f) => now - f.createdAt < 1550,
      );
      lightningFlashesRef.current = active;
      setLightningFlashes(active);

      lightningTimestampsRef.current = lightningTimestampsRef.current.filter(
        (t) => now - t <= 60_000,
      );
      setLightningStrikesPerMin(lightningTimestampsRef.current.length);
      setLightningTotalCount((prev) => prev + fresh.length);
      if (tickPeak > 0) {
        setLightningPeakKa((prev) => Math.max(prev, tickPeak));
      }
    };

    spawnTick();
    const id = window.setInterval(spawnTick, 880);
    return () => window.clearInterval(id);
  }, [showLightning, reducedMotion, lightningSeedCells]);

  const handleFocusSeverityAlert = (alert: MeteorologicalSeverityAlert) => {
    playStarkCue('pulse');
    setSelectedAlertId(alert.id);
    setSelectedEventId(null);
    setLockedTarget({
      lat: alert.lat,
      lon: alert.lon,
      label: `${alert.region} (${alert.pressureHpa} hPa)`,
    });
    setGlobeAutoSpin(false);
    pingWaveRef.current = performance.now();
  };

  const loadAerosolData = async (forceRefresh = false) => {
    try {
      const qs = forceRefresh ? '?refresh=true' : '';
      const res = await authedFetch<GlobalAerosolResponse>(`/api/world-radar/aerosols${qs}`);
      setAerosolData(res);
    } catch {
      // Non-fatal: globe and weather predictor continue working.
    }
  };

  const getAerosolVisual = (pt: AerosolGridPoint, mode: AerosolMetricMode): { intensity: number; color: string; label: string } => {
    if (mode === 'dust') {
      const intensity = Math.min(1, pt.dust / Math.max(40, aerosolData?.maxDust || 120));
      const color = intensity >= 0.7 ? '#f97316' : intensity >= 0.4 ? '#fbbf24' : '#fde68a';
      return { intensity, color, label: `${pt.dust} µg/m³` };
    }
    if (mode === 'pm25') {
      const intensity = Math.min(1, pt.pm25 / Math.max(25, aerosolData?.maxPm25 || 60));
      const color = intensity >= 0.72 ? '#fb7185' : intensity >= 0.45 ? '#fbbf24' : '#34d399';
      return { intensity, color, label: `${pt.pm25} µg/m³` };
    }
    if (mode === 'pm10') {
      const intensity = Math.min(1, pt.pm10 / Math.max(45, aerosolData?.maxPm10 || 120));
      const color = intensity >= 0.72 ? '#f43f5e' : intensity >= 0.45 ? '#fb923c' : '#38bdf8';
      return { intensity, color, label: `${pt.pm10} µg/m³` };
    }
    const intensity = Math.min(1, pt.aod / Math.max(0.35, aerosolData?.maxAod || 0.6));
    const color = intensity >= 0.75 ? '#c084fc' : intensity >= 0.48 ? '#fbbf24' : '#22d3ee';
    return { intensity, color, label: `AOD ${pt.aod}` };
  };

  const globeAerosolPlumes = useMemo<EarthAerosolPlume[]>(() => {
    if (!showAerosolLayer || !aerosolData) return [];
    return aerosolData.points
      .map((pt) => {
        const vis = getAerosolVisual(pt, aerosolMode);
        return {
          id: pt.id,
          lon: pt.lon,
          lat: pt.lat,
          intensity: vis.intensity,
          color: vis.color,
          selected: pt.id === selectedAerosolId,
        };
      })
      .filter((p) => p.intensity >= 0.14 || p.selected);
  }, [showAerosolLayer, aerosolData, aerosolMode, selectedAerosolId]);

  const aerosolLimbTint = useMemo(() => {
    if (!showAerosolLayer || !aerosolData) return undefined;
    if (aerosolMode === 'dust') return 'rgba(251, 191, 36, 0.24)';
    if (aerosolMode === 'pm25') return 'rgba(251, 113, 133, 0.22)';
    if (aerosolMode === 'pm10') return 'rgba(251, 146, 60, 0.22)';
    return 'rgba(192, 132, 252, 0.22)';
  }, [showAerosolLayer, aerosolData, aerosolMode]);

  const selectedAerosolPoint = useMemo(() => {
    if (!showAerosolLayer || !aerosolData) return null;
    if (selectedAerosolId) {
      const hit = aerosolData.points.find((p) => p.id === selectedAerosolId);
      if (hit) return hit;
    }
    return aerosolData.hotspots[0] || null;
  }, [showAerosolLayer, aerosolData, selectedAerosolId]);

  const handleFocusAerosolPlume = (pt: AerosolGridPoint) => {
    playStarkCue('pulse');
    setSelectedAerosolId(pt.id);
    setSelectedAlertId(null);
    setSelectedEventId(null);
    setLockedTarget({
      lat: pt.lat,
      lon: pt.lon,
      label: `${pt.region} (AOD ${pt.aod})`,
    });
    setGlobeAutoSpin(false);
    pingWaveRef.current = performance.now();
  };

  // Load RainViewer animated satellite/radar frames, Global AQI, Synoptic Storm Grid & 3D Aerosols on mount
  useEffect(() => {
    void loadRadarManifest(false);
    void loadGlobalAqi(false);
    void loadSynopticData(false);
    void loadAerosolData(false);
    const id = window.setInterval(() => {
      void loadRadarManifest(false);
      void loadGlobalAqi(false);
      void loadSynopticData(false);
      void loadAerosolData(false);
    }, 4 * 60 * 1000);
    return () => window.clearInterval(id);
  }, []);

  // 24-Hour Time-Lapse Playback Timer
  useEffect(() => {
    if (!replayPlaying) return;
    const stepHours = 0.25 * replaySpeed;
    const id = window.setInterval(() => {
      setReplayOffsetHours((prev) => {
        const next = prev + stepHours;
        if (next >= 0) {
          setReplayPlaying(false);
          return 0;
        }
        return Number(next.toFixed(2));
      });
    }, 180);
    return () => window.clearInterval(id);
  }, [replayPlaying, replaySpeed]);

  // Sync live weather forecast whenever locked Earth target coordinates change
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadWeatherForecast(targetCoords.lat, targetCoords.lon, targetCoords.label, false);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [targetCoords.lat, targetCoords.lon, targetCoords.label]);

  const handleSelectWeatherCoords = (lat: number, lon: number, label: string) => {
    setSelectedEventId(null);
    setLockedTarget({ lat, lon, label });
    setGlobeAutoSpin(false);
    pingWaveRef.current = performance.now();
  };

  const scrollToWeatherPredictor = () => {
    playStarkCue('nav');
    setRadarTab('satellite');
    window.setTimeout(() => {
      weatherSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  // Sync live Earth Radar telemetry into shared store & auto-evaluate armed alert rules
  useEffect(() => {
    if (!weatherForecast && !synopticData && globalAqiCities.length === 0) return;
    const worstCity =
      globalAqiCities.length > 0
        ? globalAqiCities.reduce((worst, cur) =>
            cur.airQuality.usAqi > worst.airQuality.usAqi ? cur : worst,
          )
        : undefined;
    const snapshot = {
      locationLabel: targetCoords.label,
      tempC: weatherForecast?.current.tempC,
      condition: weatherForecast?.current.condition,
      windKmh: weatherForecast?.current.windKmh,
      gustKmh: weatherForecast?.current.gustKmh,
      precipMm: weatherForecast?.current.precipMm,
      pressureHpa: weatherForecast?.current.pressureHpa,
      usAqi: weatherForecast?.airQuality?.usAqi,
      stormCount: synopticData?.alerts.length,
      maxGustGlobalKmh: synopticData?.maxGustKmh,
      minPressureGlobalHpa: synopticData?.minPressureHpa,
      worstCityAqi: worstCity
        ? { name: worstCity.name, usAqi: worstCity.airQuality.usAqi }
        : undefined,
      lightningRatePerMin: lightningStrikesPerMin,
      activeStormLabels: synopticData?.alerts.map((a) => a.region) || [],
      updatedAt: Date.now(),
    };
    setLatestRadarSnapshot(snapshot);
    evaluateRadarSnapshotAgainstRules(snapshot);
  }, [
    weatherForecast,
    synopticData,
    globalAqiCities,
    targetCoords.label,
    lightningStrikesPerMin,
    setLatestRadarSnapshot,
  ]);

  const handleQuickArmRuleForStorm = (alert: MeteorologicalSeverityAlert) => {
    playStarkCue('confirm');
    addRadarRule({
      name: `${alert.region} Storm Watch`,
      region: 'Global',
      metric: 'gust_kmh',
      operator: 'gte',
      threshold: Math.max(45, Math.round(alert.gustKmh * 0.9)),
      severity: alert.severity === 'extreme' ? 'critical' : 'warning',
      enabled: true,
      autoRunAgent: true,
      targetAgent: 'research',
      actionPrompt: `Analyze severe weather alert "${alert.title}" (${alert.region}, ${alert.pressureHpa} hPa, gusts ${alert.gustKmh} km/h). Provide a concise 3-bullet operational safety brief.`,
      cooldownMinutes: 30,
    });
    pushNotification({
      title: 'Alert rule created from radar',
      message: `Armed storm gust rule for ${alert.region}. View it under Alerts & Rules.`,
      level: 'success',
    });
  };

  const handleQuickArmRuleForTarget = () => {
    playStarkCue('confirm');
    const currentAqi = weatherForecast?.airQuality?.usAqi;
    addRadarRule({
      name: `${targetCoords.label} Watch`,
      region: targetCoords.label,
      metric: typeof currentAqi === 'number' ? 'aqi' : 'gust_kmh',
      operator: 'gte',
      threshold: typeof currentAqi === 'number' ? Math.max(100, Math.round(currentAqi + 15)) : 55,
      severity: 'watch',
      enabled: true,
      autoRunAgent: true,
      targetAgent: 'personal_assistant',
      actionPrompt: `Threshold exceeded in ${targetCoords.label}. Give a short actionable safety & schedule briefing.`,
      cooldownMinutes: 30,
    });
    pushNotification({
      title: 'Target alert rule armed',
      message: `Monitoring ${targetCoords.label}. Open Alerts & Rules to customize.`,
      level: 'success',
    });
    setRadarTab('alerts');
  };

  // Orbital satellite positions parameterized by live or time-lapse replay clock
  const orbitalTracks = useMemo(() => {
    const t = effectiveTime.getTime() / 1000;
    const sat1Lon = (((t * 1.4) % 360) + 540) % 360 - 180;
    const sat1Lat = Math.sin((sat1Lon * Math.PI) / 180) * 51.6;

    const sat2Lon = ((((t * 0.9 + 140) % 360) + 540) % 360 - 180);
    const sat2Lat = Math.cos((sat2Lon * Math.PI) / 180) * 38.0;

    const buildOrbitArc = (phaseDeg: number, incDeg: number) => {
      const segs: string[] = [];
      for (let lon = -180; lon <= 180; lon += 10) {
        const lat = Math.sin(((lon + phaseDeg) * Math.PI) / 180) * incDeg;
        const p = projectLonLat(lon, lat);
        segs.push(`${lon === -180 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`);
      }
      return segs.join(' ');
    };

    return {
      sat1: { lon: sat1Lon, lat: sat1Lat, pos: projectLonLat(sat1Lon, sat1Lat), arc: buildOrbitArc(0, 51.6) },
      sat2: { lon: sat2Lon, lat: sat2Lat, pos: projectLonLat(sat2Lon, sat2Lat), arc: buildOrbitArc(90, 38.0) },
    };
  }, [effectiveTime]);

  const nightShadowPath = useMemo(() => computeNightHemisphereSvgPath(effectiveTime), [effectiveTime]);

  // 60fps Orthographic Earth Globe Radar Renderer
  useEffect(() => {
    const canvas = radarCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTime = performance.now();

    const speedRadPerSec =
      sweepSpeed === 'hold' || reducedMotion
        ? 0
        : sweepSpeed === 'slow'
          ? 0.55
          : sweepSpeed === 'fast'
            ? 2.2
            : 1.15;

    const shortestLonDelta = (from: number, to: number) => {
      let diff = ((to - from + 540) % 360) - 180;
      if (diff < -180) diff += 360;
      return diff;
    };

    const renderFrame = (ts: number) => {
      const dt = Math.min(0.08, (ts - lastTime) / 1000);
      lastTime = ts;
      sweepAngleRef.current = (sweepAngleRef.current + dt * speedRadPerSec) % (Math.PI * 2);
      const sweep = sweepAngleRef.current;

      // Smoothly rotate Earth continuously or ease toward locked target node/event
      if (!globeDragRef.current.active) {
        if (globeAutoSpin && !reducedMotion) {
          globeRotationRef.current.lon = (globeRotationRef.current.lon + dt * 18) % 360;
          globeRotationRef.current.lat += (20 - globeRotationRef.current.lat) * Math.min(1, dt * 1.5);
        } else {
          const ease = reducedMotion ? 1 : Math.min(1, dt * 4.2);
          globeRotationRef.current.lon +=
            shortestLonDelta(globeRotationRef.current.lon, targetCoords.lon) * ease;
          globeRotationRef.current.lat +=
            (targetCoords.lat - globeRotationRef.current.lat) * ease;
        }
      }

      const size = 296;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== size * dpr) {
        canvas.width = size * dpr;
        canvas.height = size * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      const cx = size / 2;
      const cy = size / 2;
      const radius = size / 2 - 24;

      // Build frame-accurate lightning pulse ages for the 3D globe without re-mounting effects
      const nowEpoch = Date.now();
      const globeLightning: EarthLightningFlash[] = showLightningRef.current
        ? lightningFlashesRef.current
            .map((f) => ({
              id: f.id,
              lon: f.lon,
              lat: f.lat,
              ageRatio: (nowEpoch - f.createdAt) / 1550,
              intensity: f.intensity,
            }))
            .filter((f) => f.ageRatio >= 0 && f.ageRatio < 1)
        : [];

      // Render holographic Earth globe with real coastlines, oceans, terminator, live event markers & sweep
      renderEarthRadarSphere(ctx, {
        cx,
        cy,
        radius,
        centerLon: globeRotationRef.current.lon,
        centerLat: globeRotationRef.current.lat,
        sweepAngle: sweep,
        showSweep: sweepSpeed !== 'hold' && !reducedMotion,
        now: effectiveTimeRef.current,
        wireframe: isWireframe,
        markers: globeMarkers,
        stormTracks: globeStormTracks,
        aerosols: globeAerosolPlumes,
        aerosolTint: aerosolLimbTint,
        lightningFlashes: globeLightning,
      });

      // Outer tactical azimuth bezel ticks (every 15°)
      for (let deg = 0; deg < 360; deg += 15) {
        const rad = ((deg - 90) * Math.PI) / 180;
        const inner = deg % 45 === 0 ? radius + 1 : radius + 2.5;
        const outer = deg % 90 === 0 ? radius + 7 : deg % 45 === 0 ? radius + 5.5 : radius + 4.5;
        ctx.strokeStyle =
          deg % 90 === 0 ? 'rgba(103, 232, 249, 0.72)' : 'rgba(34, 211, 238, 0.34)';
        ctx.lineWidth = deg % 90 === 0 ? 1.2 : 0.8;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(rad) * inner, cy + Math.sin(rad) * inner);
        ctx.lineTo(cx + Math.cos(rad) * outer, cy + Math.sin(rad) * outer);
        ctx.stroke();
      }

      // Compass cardinal labels outside atmospheric limb
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(165, 243, 252, 0.9)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('N', cx, cy - radius - 14);
      ctx.fillText('S', cx, cy + radius + 14);
      ctx.fillText('E', cx + radius + 14, cy);
      ctx.fillText('W', cx - radius - 14, cy);

      // Gold sonar ping wave radiating across Earth
      if (pingWaveRef.current !== null) {
        const elapsed = (ts - pingWaveRef.current) / 1100;
        if (elapsed >= 1) {
          pingWaveRef.current = null;
        } else {
          ctx.strokeStyle = `rgba(251, 191, 36, ${(1 - elapsed).toFixed(2)})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(cx, cy, Math.max(4, radius * elapsed), 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Tactical radar contacts hovering around target center
      for (const contact of radarContacts) {
        const angleRad = ((contact.bearingDeg - 90) * Math.PI) / 180;
        const normDist = Math.max(0.14, Math.min(0.88, contact.distanceKm / rangeScaleKm));
        const px = cx + Math.cos(angleRad) * radius * normDist;
        const py = cy + Math.sin(angleRad) * radius * normDist;

        let diff = sweep - angleRad;
        while (diff < 0) diff += Math.PI * 2;
        const intensity =
          sweepSpeed === 'hold' || reducedMotion
            ? 0.95
            : Math.max(0.38, 1 - diff / (Math.PI * 1.3));

        const baseColor =
          contact.status === 'alert'
            ? '248, 113, 113'
            : contact.status === 'elevated'
              ? '251, 191, 36'
              : '52, 211, 153';

        ctx.fillStyle = `rgba(${baseColor}, ${(0.28 * intensity).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(px, py, 8.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = `rgba(${baseColor}, ${intensity.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(px, py, activeContact?.id === contact.id ? 4.4 : 3.3, 0, Math.PI * 2);
        ctx.fill();

        if (activeContact?.id === contact.id) {
          ctx.strokeStyle = '#67e8f9';
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.arc(px, py, 9, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Center locked-target crosshair over Earth
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.78)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(cx - 7, cy);
      ctx.lineTo(cx - 2.5, cy);
      ctx.moveTo(cx + 2.5, cy);
      ctx.lineTo(cx + 7, cy);
      ctx.moveTo(cx, cy - 7);
      ctx.lineTo(cx, cy - 2.5);
      ctx.moveTo(cx, cy + 2.5);
      ctx.lineTo(cx, cy + 7);
      ctx.stroke();

      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(cx, cy, 2.2, 0, Math.PI * 2);
      ctx.fill();

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [
    radarContacts,
    activeContact,
    rangeScaleKm,
    sweepSpeed,
    reducedMotion,
    targetCoords.lon,
    targetCoords.lat,
    globeAutoSpin,
    isWireframe,
    globeMarkers,
    globeStormTracks,
    globeAerosolPlumes,
    aerosolLimbTint,
  ]);

  const triggerSonarPing = () => {
    playStarkCue('pulse');
    pingWaveRef.current = performance.now();
  };

  const handleRadarPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    globeDragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      startLon: globeRotationRef.current.lon,
      startLat: globeRotationRef.current.lat,
    };
    suppressClickRef.current = false;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleRadarPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!globeDragRef.current.active) return;
    const dx = e.clientX - globeDragRef.current.startX;
    const dy = e.clientY - globeDragRef.current.startY;
    if (Math.hypot(dx, dy) > 4) {
      globeDragRef.current.moved = true;
      suppressClickRef.current = true;
    }
    globeRotationRef.current.lon = globeDragRef.current.startLon - dx * 0.48;
    globeRotationRef.current.lat = Math.max(
      -80,
      Math.min(80, globeDragRef.current.startLat + dy * 0.45),
    );
  };

  const handleRadarPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (globeDragRef.current.moved) {
      setGlobeAutoSpin(false);
    }
    globeDragRef.current.active = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleRadarClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    const canvas = radarCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 296;
    const y = ((e.clientY - rect.top) / rect.height) * 296;
    const cx = 148;
    const cy = 148;
    const radius = 124;

    let bestId: string | null = null;
    let bestDist = 18;
    for (const contact of radarContacts) {
      const angleRad = ((contact.bearingDeg - 90) * Math.PI) / 180;
      const normDist = Math.max(0.14, Math.min(0.88, contact.distanceKm / rangeScaleKm));
      const px = cx + Math.cos(angleRad) * radius * normDist;
      const py = cy + Math.sin(angleRad) * radius * normDist;
      const d = Math.hypot(x - px, y - py);
      if (d < bestDist) {
        bestDist = d;
        bestId = contact.id;
      }
    }

    if (bestId) {
      playStarkCue('nav');
      setSelectedContactId(bestId);
      return;
    }

    // Check if user clicked on an elevated 3D aerosol plume cap
    if (showAerosolLayer && aerosolData && globeAerosolPlumes.length > 0) {
      let bestPlumeId: string | null = null;
      let bestPlumeDist = 18;
      for (const plume of globeAerosolPlumes) {
        const altScale = 1 + 0.025 + Math.min(1, Math.max(0.05, plume.intensity)) * 0.145;
        const top = projectOrthographicPoint(
          plume.lon,
          plume.lat,
          globeRotationRef.current.lon,
          globeRotationRef.current.lat,
          cx,
          cy,
          radius,
          altScale,
        );
        if (top.cosDist <= -0.1) continue;
        const d = Math.hypot(x - top.x, y - top.y);
        if (d < bestPlumeDist) {
          bestPlumeDist = d;
          bestPlumeId = plume.id;
        }
      }
      if (bestPlumeId) {
        const pt = aerosolData.points.find((p) => p.id === bestPlumeId);
        if (pt) {
          handleFocusAerosolPlume(pt);
          return;
        }
      }
    }

    triggerSonarPing();
  };

  const handleRunRegionScan = async () => {
    if (emergencyStop || scanningIntel) return;
    playStarkCue('activate');
    setScanningIntel(true);
    try {
      await onScanRegionIntel(
        `Provide a concise live intelligence & infrastructure brief for ${selectedNode.name} (${selectedNode.code}), covering current top news, tech/market signals, and operational considerations.`,
      );
    } finally {
      setScanningIntel(false);
    }
  };

  const focusTrendEvent = (ev: WorldTrendEvent) => {
    playStarkCue('nav');
    setSelectedEventId(ev.id);
    setLockedTarget({
      lat: ev.lat,
      lon: ev.lon,
      label: `${ev.locationName}, ${ev.country}`,
    });
    setGlobeAutoSpin(false);
    pingWaveRef.current = performance.now();
  };

  const handleRunEventBrief = async (ev: WorldTrendEvent) => {
    if (emergencyStop || scanningIntel) return;
    playStarkCue('activate');
    setScanningIntel(true);
    try {
      await onScanRegionIntel(
        `Give a concise live intelligence brief on this global ${TREND_META[ev.category].label.toLowerCase()} signal: "${ev.title}" (${ev.locationName}, ${ev.country}; source: ${ev.sourceName}). Highlight why it matters, key opportunities, dates/context if known, and next actions.`,
      );
    } finally {
      setScanningIntel(false);
    }
  };

  const selectedProjected = projectLonLat(targetCoords.lon, targetCoords.lat);
  const utcClock = now.toISOString().slice(11, 19);
  const totalRegionTrends =
    regionTrendCounts.trending_tech +
    regionTrendCounts.business_summit +
    regionTrendCounts.competition +
    regionTrendCounts.startup +
    regionTrendCounts.tech_fest;

  return (
    <div className="space-y-4">
      {/* Window Chrome Bar */}
      <section className="hud-panel rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg border border-cyan-400/40 bg-[#031022] flex items-center justify-center shrink-0">
            <Globe2 className="w-5 h-5 text-cyan-300" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm font-display font-semibold tracking-wider uppercase text-cyan-100 truncate">
              World Monitor &amp; Tactical Radar
            </h1>
            <div className="text-[11px] font-mono tabular-nums text-slate-400 flex flex-wrap items-center gap-2">
              <span>UTC {utcClock}</span>
              <span aria-hidden="true">·</span>
              <span>Locked: {targetCoords.label}</span>
              <span aria-hidden="true">·</span>
              <span className="text-emerald-300">{totalRegionTrends} Live Global Events</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Region Preset Selector */}
          <div
            role="group"
            aria-label="Region projection focus"
            className="flex items-center gap-1 p-1 rounded-lg bg-[#02060D] border border-cyan-500/20"
          >
            {(
              [
                { id: 'global', label: 'Global' },
                { id: 'americas', label: 'Americas' },
                { id: 'emea', label: 'EMEA' },
                { id: 'apac', label: 'APAC' },
                { id: 'india', label: 'India Live' },
              ] as const
            ).map((reg) => (
              <button
                key={reg.id}
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setRegionPreset(reg.id);
                  if (reg.id === 'india') {
                    setLockedTarget({
                      lat: 22.5,
                      lon: 78.96,
                      label: 'India Pan-Sector',
                    });
                    setGlobeAutoSpin(false);
                    pingWaveRef.current = performance.now();
                  }
                }}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  regionPreset === reg.id
                    ? reg.id === 'india'
                      ? 'bg-amber-500/25 text-amber-200 border border-amber-400/40'
                      : 'bg-cyan-500/20 text-cyan-200'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {reg.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={triggerSonarPing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-400/40 bg-amber-500/15 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 transition-colors whitespace-nowrap shrink-0"
          >
            <Radio className="w-3.5 h-3.5" />
            Pulse Ping
          </button>

          <button
            type="button"
            onClick={() => {
              playStarkCue('nav');
              onMinimizeWindow();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-500/25 bg-[#02060D] text-xs font-medium text-slate-300 hover:text-cyan-200 transition-colors whitespace-nowrap shrink-0"
          >
            <Minimize2 className="w-3.5 h-3.5 text-cyan-400" />
            Command Center
          </button>
        </div>
      </section>

      {/* Clean Sub-Tab Navigation to Keep World Monitor Focused & Fast */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {(
          [
            {
              id: 'overview',
              label: 'Overview & Globe',
              icon: Globe2,
              badge: null,
            },
            {
              id: 'satellite',
              label: 'Satellite & Doppler',
              icon: Satellite,
              badge: weatherForecast ? `${weatherForecast.current.tempC}°C` : null,
            },
            {
              id: 'alerts',
              label: 'Alerts & Rules',
              icon: ShieldAlert,
              badge:
                unreadRadarAlertsCount > 0
                  ? `${unreadRadarAlertsCount} new`
                  : `${radarRules.filter((r) => r.enabled).length} armed`,
            },
            {
              id: 'trends',
              label: 'Live Trends',
              icon: Flame,
              badge: `${visibleTrendEvents.length + indiaCities.length}`,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = radarTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                playStarkCue('nav');
                setRadarTab(tab.id);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? tab.id === 'alerts'
                    ? 'border-amber-400/55 bg-amber-500/20 text-amber-100'
                    : 'border-cyan-400/55 bg-cyan-500/20 text-cyan-100'
                  : 'border-cyan-500/20 bg-[#02060D] text-slate-400 hover:text-slate-100 hover:border-cyan-500/35'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
              {tab.badge && (
                <span
                  className={`text-[10px] font-mono px-1.5 py-0.2 rounded ${
                    tab.id === 'alerts' && unreadRadarAlertsCount > 0
                      ? 'bg-rose-500/25 text-rose-200'
                      : 'bg-cyan-500/12 text-cyan-200/90'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Synced Saved Watchlist Bar (Quick Jump & Star Current Sector) */}
      {(radarTab === 'overview' || radarTab === 'satellite') && (() => {
        const isCurrentStarred = savedWatchlist.some(
          (c) =>
            c.label.trim().toLowerCase() === targetCoords.label.trim().toLowerCase() ||
            (Math.abs(c.lat - targetCoords.lat) < 0.08 && Math.abs(c.lon - targetCoords.lon) < 0.08),
        );
        return (
          <section className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-xl border border-cyan-500/20 bg-[#030914]/90">
            <button
              type="button"
              onClick={() => {
                playStarkCue('confirm');
                const added = toggleWatchlistCity({
                  label: targetCoords.label,
                  lat: targetCoords.lat,
                  lon: targetCoords.lon,
                });
                void onSyncWatchlist?.(useJarvisStore.getState().savedWatchlist);
                pushNotification({
                  title: added ? 'Saved to Watchlist' : 'Removed from Watchlist',
                  message: `${targetCoords.label} synced to your account.`,
                  level: added ? 'success' : 'info',
                });
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors shrink-0 ${
                isCurrentStarred
                  ? 'border-amber-400/55 bg-amber-500/18 text-amber-200'
                  : 'border-cyan-500/25 bg-[#02060D] text-slate-300 hover:border-amber-400/40 hover:text-amber-200'
              }`}
            >
              <Star className={`w-3.5 h-3.5 ${isCurrentStarred ? 'fill-amber-300 text-amber-300' : ''}`} />
              {isCurrentStarred ? 'Saved' : `Save ${targetCoords.label}`}
            </button>

            <div className="h-4 w-px bg-cyan-500/20 hidden sm:block" aria-hidden="true" />

            {savedWatchlist.length === 0 ? (
              <span className="text-[11px] font-mono text-slate-500">
                Star any city to pin it to your account-synced watchlist.
              </span>
            ) : (
              <div className="flex items-center gap-1.5 overflow-x-auto max-w-full">
                {savedWatchlist.map((city) => {
                  const active =
                    city.label.trim().toLowerCase() === targetCoords.label.trim().toLowerCase();
                  return (
                    <div
                      key={city.id}
                      className={`inline-flex items-center gap-1 rounded-lg border pl-2.5 pr-1 py-1 text-[11px] shrink-0 transition-colors ${
                        active
                          ? 'border-cyan-400/55 bg-cyan-500/18 text-cyan-100'
                          : 'border-cyan-500/20 bg-[#02060D] text-slate-300 hover:border-cyan-400/40'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          playStarkCue('nav');
                          setLockedTarget({ lat: city.lat, lon: city.lon, label: city.label });
                          setGlobeAutoSpin(false);
                          pingWaveRef.current = performance.now();
                        }}
                        className="font-medium whitespace-nowrap"
                      >
                        {city.label}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          removeWatchlistCity(city.id);
                          void onSyncWatchlist?.(useJarvisStore.getState().savedWatchlist);
                        }}
                        className="p-0.5 text-slate-500 hover:text-rose-400"
                        aria-label={`Remove ${city.label} from watchlist`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })()}

      {/* 24-Hour Time-Lapse Replay Slider (Overview & Satellite) */}
      {(radarTab === 'overview' || radarTab === 'satellite') && (
      <section className="hud-panel rounded-xl px-4 py-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => {
                playStarkCue('nav');
                if (replayPlaying) {
                  setReplayPlaying(false);
                } else {
                  if (replayOffsetHours >= -0.25) setReplayOffsetHours(-24);
                  setReplayPlaying(true);
                }
              }}
              aria-label={replayPlaying ? 'Pause 24-hour time-lapse' : 'Play 24-hour time-lapse'}
              className="w-7 h-7 rounded-md border border-cyan-400/45 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25 flex items-center justify-center shrink-0"
            >
              {replayPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-display font-semibold tracking-wider uppercase text-cyan-100">
                <span>24-Hour Time-Lapse Replay</span>
                <span
                  className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                    isReplaying24h
                      ? 'border-amber-400/45 bg-amber-500/15 text-amber-200'
                      : 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                  }`}
                >
                  {isReplaying24h
                    ? `-${Math.abs(replayOffsetHours).toFixed(1)}h`
                    : 'LIVE'}
                </span>
              </div>
              <div className="text-[10px] font-mono tabular-nums text-slate-400 truncate">
                UTC {effectiveTime.toISOString().slice(11, 16)} ·{' '}
                {replayedMeteoSnapshot
                  ? `Meteo: ${replayedMeteoSnapshot.tempC}°C · ${replayedMeteoSnapshot.precipMm}mm · ${replayedMeteoSnapshot.windKmh}km/h · ${replayedMeteoSnapshot.pressureHpa} hPa${
                      typeof replayedMeteoSnapshot.usAqi === 'number'
                        ? ` · AQI ${replayedMeteoSnapshot.usAqi}`
                        : ''
                    }`
                  : 'Replaying solar terminator & satellites'}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono">
            <span className="text-slate-300">
              Events (24h):{' '}
              <span className="text-cyan-300 font-semibold">
                {recent24hSummitStats.revealed}/{recent24hSummitStats.total}
              </span>
            </span>

            <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-[#02060D] border border-cyan-500/20">
              {([1, 2, 4] as const).map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => {
                    playStarkCue('nav');
                    setReplaySpeed(spd);
                  }}
                  className={`px-1.5 py-0.5 rounded transition-colors ${
                    replaySpeed === spd
                      ? 'bg-cyan-500/20 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>

            {isReplaying24h && (
              <button
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setReplayPlaying(false);
                  setReplayOffsetHours(0);
                }}
                className="px-2 py-1 rounded-md border border-emerald-400/45 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25 whitespace-nowrap"
              >
                Jump to LIVE
              </button>
            )}
          </div>
        </div>

        <div className="space-y-1">
          <input
            type="range"
            min={-24}
            max={0}
            step={0.25}
            value={replayOffsetHours}
            onChange={(e) => {
              setReplayPlaying(false);
              setReplayOffsetHours(Number(e.target.value));
            }}
            aria-label="Replay past 24 hours of meteorological and tech summit events"
            className="w-full accent-amber-400 cursor-pointer"
          />
          <div className="flex items-center justify-between text-[9px] font-mono text-slate-500 px-0.5">
            <span>-24h</span>
            <span>-18h</span>
            <span>-12h</span>
            <span>-6h</span>
            <span className={isReplaying24h ? 'text-slate-400' : 'text-emerald-300 font-semibold'}>
              NOW
            </span>
          </div>
        </div>
      </section>
      )}

      {/* Automated Meteorological Severity Warning Badges Strip */}
      {(radarTab === 'overview' || radarTab === 'alerts') && synopticData && synopticData.alerts.length > 0 && (
        <section className="hud-panel rounded-xl px-4 py-2.5 flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-display font-semibold uppercase tracking-wider text-amber-200 shrink-0 mr-1">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
            <span>Met Alerts ({synopticData.alerts.length})</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
            {synopticData.alerts.slice(0, 6).map((alert) => {
              const meta = SEVERITY_META[alert.severity];
              const isSel = selectedAlertId === alert.id;
              return (
                <button
                  key={alert.id}
                  type="button"
                  onClick={() => handleFocusSeverityAlert(alert)}
                  title={`${alert.title} — ${alert.summary}`}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[10px] font-mono transition-colors whitespace-nowrap ${
                    isSel
                      ? 'border-amber-300 bg-amber-500/25 text-amber-100'
                      : `${meta.badge} hover:brightness-125`
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      alert.severity === 'extreme' || alert.severity === 'warning'
                        ? 'animate-pulse'
                        : ''
                    }`}
                    style={{ backgroundColor: meta.color }}
                  />
                  <span className="font-semibold">{meta.label}</span>
                  <span className="text-slate-100">{alert.region}</span>
                  <span className="opacity-80">
                    {alert.pressureHpa}hPa · {alert.gustKmh}km/h
                  </span>
                </button>
              );
            })}
          </div>
          <span className="hidden lg:inline text-[10px] font-mono text-slate-400 whitespace-nowrap">
            MSL {synopticData.minPressureHpa}–{synopticData.maxPressureHpa} hPa · Max Gust{' '}
            {synopticData.maxGustKmh} km/h
          </span>
        </section>
      )}

      {/* Tab: Alerts & Rules — One-Click Storm Rules + Threshold Engine + Trigger History */}
      {radarTab === 'alerts' && (
        <div className="space-y-4">
          {synopticData && synopticData.alerts.length > 0 && (
            <section className="hud-panel rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-display font-semibold tracking-wider uppercase text-amber-200 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                  Active Severe Weather Alerts — One-Click Rule Creation
                </h2>
                <button
                  type="button"
                  onClick={handleQuickArmRuleForTarget}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-cyan-400/40 bg-cyan-500/15 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/25 whitespace-nowrap"
                >
                  <BellPlus className="w-3.5 h-3.5" />
                  Arm Rule: {targetCoords.label}
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {synopticData.alerts.map((alert) => {
                  const meta = SEVERITY_META[alert.severity];
                  return (
                    <div
                      key={`rule-card-${alert.id}`}
                      className="rounded-lg border border-cyan-500/20 bg-[#02060D] p-3 flex flex-col justify-between gap-2"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-100 truncate">
                            {alert.region}
                          </span>
                          <span
                            className={`text-[9px] font-mono uppercase px-1.5 py-0.5 rounded border ${meta.badge}`}
                          >
                            {meta.label}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-slate-400">
                          {alert.pressureHpa} hPa · Gusts {alert.gustKmh} km/h
                        </div>
                        <p className="text-[11px] text-slate-300 line-clamp-2">{alert.summary}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleQuickArmRuleForStorm(alert)}
                          className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-md bg-amber-400 text-slate-950 text-[11px] font-semibold hover:bg-amber-300 transition-colors"
                        >
                          <BellPlus className="w-3 h-3" />
                          Create Alert Rule
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            handleFocusSeverityAlert(alert);
                            setRadarTab('overview');
                          }}
                          className="px-2.5 py-1.5 rounded-md border border-cyan-500/25 text-[11px] text-cyan-200 hover:bg-cyan-500/10"
                        >
                          Track
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
          <RadarAlertsPanel defaultRegion={targetCoords.label} compact />
        </div>
      )}

      {/* Main Split: World Monitor Map (8 cols) + Polar Radar Scope (4 cols) */}
      {radarTab === 'overview' && (
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* Global World Monitor Canvas */}
        <section className="xl:col-span-8 hud-panel rounded-xl p-4 flex flex-col justify-between space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label="Signal layer filter"
              className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#02060D] border border-cyan-500/20"
            >
              {(
                [
                  { id: 'all', label: 'All Signals', icon: Globe2 },
                  { id: 'network', label: 'Network', icon: Radio },
                  { id: 'orbital', label: 'Orbital', icon: Satellite },
                  { id: 'air_sea', label: 'Air & Sea', icon: Wind },
                  { id: 'thermal', label: 'Thermal', icon: Waves },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      playStarkCue('nav');
                      setLayer(item.id);
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      layer === item.id
                        ? 'bg-cyan-500/20 text-cyan-200'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    {item.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setShowStormTracks((prev) => !prev);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                  showStormTracks
                    ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                    : 'border-cyan-500/20 bg-[#02060D] text-slate-400 hover:text-slate-100'
                }`}
              >
                <AlertTriangle className="w-3 h-3" />
                Storm Tracks ({synopticData?.alerts.length ?? 0})
              </button>
              <button
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setShowAerosolLayer((prev) => !prev);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                  showAerosolLayer
                    ? 'border-purple-400/50 bg-purple-500/18 text-purple-200'
                    : 'border-cyan-500/20 bg-[#02060D] text-slate-400 hover:text-slate-100'
                }`}
              >
                <Waves className="w-3 h-3" />
                3D Aerosols
              </button>
              <button
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setShowLightning((prev) => !prev);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                  showLightning
                    ? 'border-yellow-400/55 bg-yellow-500/16 text-yellow-200'
                    : 'border-cyan-500/20 bg-[#02060D] text-slate-400 hover:text-slate-100'
                }`}
                title="Toggle simulated lightning strike pulse animations around active storm cells"
              >
                <Zap className="w-3 h-3" />
                Lightning ({lightningStrikesPerMin}/m)
              </button>
              <button
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setShowTrendPins((prev) => !prev);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                  showTrendPins
                    ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200'
                    : 'border-cyan-500/20 bg-[#02060D] text-slate-400 hover:text-slate-100'
                }`}
              >
                <Flame className="w-3 h-3" />
                Live Event Pins ({visibleTrendEvents.length})
              </button>
              <span className="hidden sm:inline text-[11px] font-mono tabular-nums text-slate-400">
                Solar Terminator · LEO Live
              </span>
            </div>
          </div>

          <div className="relative flex-1 min-h-[340px] rounded-lg border border-cyan-500/25 bg-[#02060D] overflow-hidden">
            <svg
              viewBox={VIEWBOX_BY_REGION[regionPreset]}
              className="w-full h-full min-h-[340px]"
              preserveAspectRatio="xMidYMid meet"
              role="img"
              aria-label="Global telemetry monitor map"
            >
              <defs>
                <radialGradient id="worldBgGlow" cx="50%" cy="48%" r="62%">
                  <stop offset="0%" stopColor={isWireframe ? 'rgba(14, 165, 233, 0.08)' : 'rgba(15, 76, 117, 0.38)'} />
                  <stop offset="65%" stopColor={isWireframe ? 'rgba(2, 6, 13, 0)' : 'rgba(4, 24, 46, 0.25)'} />
                  <stop offset="100%" stopColor="rgba(2, 6, 13, 0.9)" />
                </radialGradient>
                <linearGradient id="earthLandGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="rgba(52, 211, 153, 0.36)" />
                  <stop offset="50%" stopColor="rgba(20, 184, 166, 0.28)" />
                  <stop offset="100%" stopColor="rgba(14, 116, 144, 0.3)" />
                </linearGradient>
              </defs>

              <rect x="0" y="0" width={SVG_W} height={SVG_H} fill="url(#worldBgGlow)" />

              {/* Graticule grid every 30° */}
              <g stroke="rgba(34, 211, 238, 0.1)" strokeWidth="0.7">
                {[-150, -120, -90, -60, -30, 0, 30, 60, 90, 120, 150].map((lon) => {
                  const { x } = projectLonLat(lon, 0);
                  return <line key={`lon-${lon}`} x1={x} y1={0} x2={x} y2={SVG_H} />;
                })}
                {[-60, -30, 0, 30, 60].map((lat) => {
                  const { y } = projectLonLat(0, lat);
                  return (
                    <line
                      key={`lat-${lat}`}
                      x1={0}
                      y1={y}
                      x2={SVG_W}
                      y2={y}
                      strokeDasharray={lat === 0 ? undefined : '4 4'}
                      stroke={lat === 0 ? 'rgba(34, 211, 238, 0.22)' : 'rgba(34, 211, 238, 0.1)'}
                    />
                  );
                })}
              </g>

              {/* Real Earth Continental Landmasses (Natural Earth TopoJSON) */}
              <path
                d={WORLD_LAND_SVG_PATH}
                fill={isWireframe ? 'rgba(34, 211, 238, 0.05)' : 'url(#earthLandGrad)'}
                stroke={isWireframe ? 'rgba(103, 232, 249, 0.8)' : 'rgba(125, 211, 252, 0.62)'}
                strokeWidth={isWireframe ? '0.95' : '0.8'}
              />
              <path
                d={WORLD_BORDERS_SVG_PATH}
                fill="none"
                stroke={isWireframe ? 'rgba(34, 211, 238, 0.24)' : 'rgba(186, 230, 253, 0.2)'}
                strokeWidth="0.45"
              />

              {/* Real UTC Solar Night Hemisphere Shadow Overlay */}
              <path
                d={nightShadowPath}
                fill="rgba(1, 4, 12, 0.44)"
                stroke="rgba(251, 191, 36, 0.26)"
                strokeWidth="1"
                strokeDasharray="5 4"
              />

              {/* Orbital Satellite Ground Tracks */}
              {(layer === 'all' || layer === 'orbital') && (
                <g>
                  <path
                    d={orbitalTracks.sat1.arc}
                    fill="none"
                    stroke="rgba(103, 232, 249, 0.35)"
                    strokeWidth="1"
                    strokeDasharray="4 4"
                  />
                  <path
                    d={orbitalTracks.sat2.arc}
                    fill="none"
                    stroke="rgba(251, 191, 36, 0.28)"
                    strokeWidth="1"
                    strokeDasharray="3 5"
                  />
                  <g transform={`translate(${orbitalTracks.sat1.pos.x}, ${orbitalTracks.sat1.pos.y})`}>
                    <circle r="7" fill="rgba(34, 211, 238, 0.2)" />
                    <rect x="-3" y="-3" width="6" height="6" fill="#67e8f9" transform="rotate(45)" />
                    <text
                      x="9"
                      y="3"
                      fill="#67e8f9"
                      fontSize="9"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      LEO-01
                    </text>
                  </g>
                  <g transform={`translate(${orbitalTracks.sat2.pos.x}, ${orbitalTracks.sat2.pos.y})`}>
                    <circle r="7" fill="rgba(251, 191, 36, 0.18)" />
                    <rect x="-3" y="-3" width="6" height="6" fill="#fbbf24" transform="rotate(45)" />
                    <text
                      x="9"
                      y="3"
                      fill="#fcd34d"
                      fontSize="9"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      GEO-SYNC
                    </text>
                  </g>
                </g>
              )}

              {/* Backbone Mesh Links from Selected Node */}
              <g stroke="rgba(34, 211, 238, 0.22)" strokeWidth="0.9" strokeDasharray="3 4">
                {visibleNodes
                  .filter((n) => n.id !== selectedNode.id)
                  .slice(0, 5)
                  .map((target) => {
                    const p = projectLonLat(target.lon, target.lat);
                    return (
                      <line
                        key={`link-${target.id}`}
                        x1={selectedProjected.x}
                        y1={selectedProjected.y}
                        x2={p.x}
                        y2={p.y}
                      />
                    );
                  })}
              </g>

              {/* Active Target Lock Reticle */}
              <g transform={`translate(${selectedProjected.x}, ${selectedProjected.y})`}>
                <circle
                  r="17"
                  fill="none"
                  stroke="rgba(34, 211, 238, 0.65)"
                  strokeWidth="1.2"
                  strokeDasharray="4 3"
                />
                <line x1="-23" y1="0" x2="-10" y2="0" stroke="#67e8f9" strokeWidth="1.2" />
                <line x1="10" y1="0" x2="23" y2="0" stroke="#67e8f9" strokeWidth="1.2" />
                <line x1="0" y1="-23" x2="0" y2="-10" stroke="#67e8f9" strokeWidth="1.2" />
                <line x1="0" y1="10" x2="0" y2="23" stroke="#67e8f9" strokeWidth="1.2" />
              </g>

              {/* Clickable World Telemetry Nodes */}
              {visibleNodes.map((node) => {
                const pos = projectLonLat(node.lon, node.lat);
                const isSelected = node.id === selectedNode.id;
                const color =
                  node.status === 'alert'
                    ? '#f87171'
                    : node.status === 'elevated'
                      ? '#fbbf24'
                      : '#34d399';
                return (
                  <g
                    key={node.id}
                    transform={`translate(${pos.x}, ${pos.y})`}
                    onClick={() => {
                      playStarkCue('nav');
                      setSelectedNodeId(node.id);
                      setSelectedEventId(null);
                      setLockedTarget(null);
                      setSelectedContactId(null);
                    }}
                    className="cursor-pointer"
                  >
                    <circle r="11" fill={color} opacity={isSelected ? '0.26' : '0.14'} />
                    <circle
                      r={isSelected ? '4.8' : '3.8'}
                      fill={color}
                      stroke="#02060D"
                      strokeWidth="1.2"
                    />
                    <text
                      x="8"
                      y="-5"
                      fill={isSelected ? '#e0f2fe' : '#94a3b8'}
                      fontSize="9.5"
                      fontWeight={isSelected ? '700' : '500'}
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {node.code}
                    </text>
                  </g>
                );
              })}

              {/* Interactive Global Atmospheric Aerosol & Particulate Plume Overlay */}
              {showAerosolLayer && aerosolData && (
                <g>
                  {aerosolData.points.map((pt) => {
                    const vis = getAerosolVisual(pt, aerosolMode);
                    if (vis.intensity < 0.2) return null;
                    const p = projectLonLat(pt.lon, pt.lat);
                    const isSel = selectedAerosolPoint?.id === pt.id;
                    const r = 10 + vis.intensity * 26;
                    return (
                      <g
                        key={`svg-aer-${pt.id}`}
                        transform={`translate(${p.x}, ${p.y})`}
                        onClick={() => handleFocusAerosolPlume(pt)}
                        className="cursor-pointer"
                      >
                        <title>{`${pt.region}: AOD ${pt.aod} · PM2.5 ${pt.pm25} µg/m³ · Dust ${pt.dust} µg/m³ · PM10 ${pt.pm10} µg/m³`}</title>
                        <circle
                          r={r}
                          fill={vis.color}
                          fillOpacity={isSel ? '0.28' : (0.1 + vis.intensity * 0.14).toFixed(2)}
                          stroke={vis.color}
                          strokeOpacity={isSel ? '0.85' : '0.32'}
                          strokeWidth={isSel ? '1.3' : '0.6'}
                          strokeDasharray={isSel ? '3 2' : undefined}
                        />
                        <circle r={isSel ? '3.4' : '2.2'} fill={vis.color} />
                      </g>
                    );
                  })}
                </g>
              )}

              {/* Barometric High/Low Pressure Centers & Projected Severe Storm Tracks */}
              {showStormTracks && synopticData && (
                <g>
                  {/* High (H) & Low (L) Barometric Centers */}
                  {synopticData.highPressureCenters.map((hc, idx) => {
                    const p = projectLonLat(hc.lon, hc.lat);
                    return (
                      <g key={`h-ctr-${idx}`} transform={`translate(${p.x}, ${p.y})`}>
                        <text
                          textAnchor="middle"
                          y="3"
                          fill="rgba(52, 211, 153, 0.78)"
                          fontSize="11"
                          fontWeight="700"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          H
                        </text>
                        <text
                          textAnchor="middle"
                          y="11"
                          fill="rgba(167, 243, 208, 0.65)"
                          fontSize="7"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {hc.pressureHpa}
                        </text>
                      </g>
                    );
                  })}
                  {synopticData.lowPressureCenters.map((lc, idx) => {
                    const p = projectLonLat(lc.lon, lc.lat);
                    return (
                      <g key={`l-ctr-${idx}`} transform={`translate(${p.x}, ${p.y})`}>
                        <text
                          textAnchor="middle"
                          y="3"
                          fill="rgba(251, 113, 133, 0.85)"
                          fontSize="11"
                          fontWeight="700"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          L
                        </text>
                        <text
                          textAnchor="middle"
                          y="11"
                          fill="rgba(254, 205, 211, 0.7)"
                          fontSize="7"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {lc.pressureHpa}
                        </text>
                      </g>
                    );
                  })}

                  {/* Projected Storm Track Corridors & Uncertainty Cones */}
                  {synopticData.alerts.map((alert) => {
                    const meta = SEVERITY_META[alert.severity];
                    const isSel = selectedAlertId === alert.id;
                    const projectedPts = alert.trackProjection.map((tp) => ({
                      ...tp,
                      ...projectLonLat(tp.lon, tp.lat),
                    }));
                    const origin = projectedPts[0];
                    if (!origin) return null;

                    // Split path segments at antimeridian jumps to prevent horizontal wrap lines
                    const segPaths: string[] = [];
                    let curSeg = `M ${projectedPts[0].x.toFixed(1)} ${projectedPts[0].y.toFixed(1)}`;
                    for (let i = 1; i < projectedPts.length; i += 1) {
                      const prev = projectedPts[i - 1];
                      const next = projectedPts[i];
                      if (Math.abs(next.x - prev.x) > SVG_W * 0.45) {
                        segPaths.push(curSeg);
                        curSeg = `M ${next.x.toFixed(1)} ${next.y.toFixed(1)}`;
                      } else {
                        curSeg += ` L ${next.x.toFixed(1)} ${next.y.toFixed(1)}`;
                      }
                    }
                    segPaths.push(curSeg);

                    return (
                      <g
                        key={alert.id}
                        onClick={() => handleFocusSeverityAlert(alert)}
                        className="cursor-pointer"
                      >
                        <title>{`${meta.label}: ${alert.title} — ${alert.summary}`}</title>
                        {/* Expanding uncertainty cone circles along +0h..+24h track */}
                        {projectedPts.map((tp, idx) =>
                          idx === 0 ? null : (
                            <circle
                              key={`${alert.id}-cone-${tp.hourOffset}`}
                              cx={tp.x}
                              cy={tp.y}
                              r={Math.min(20, Math.max(4, tp.coneRadiusKm / 26))}
                              fill={meta.color}
                              fillOpacity={isSel ? '0.16' : '0.09'}
                              stroke={meta.color}
                              strokeOpacity={isSel ? '0.55' : '0.32'}
                              strokeWidth="0.7"
                              strokeDasharray="2 2"
                            />
                          ),
                        )}
                        {/* Projected storm centerline */}
                        {segPaths.map((d, idx) => (
                          <path
                            key={`${alert.id}-seg-${idx}`}
                            d={d}
                            fill="none"
                            stroke={meta.color}
                            strokeWidth={isSel ? '2.1' : '1.4'}
                            strokeDasharray="4 3"
                          />
                        ))}
                        {/* Waypoint dots */}
                        {projectedPts.map((tp, idx) =>
                          idx === 0 ? null : (
                            <circle
                              key={`${alert.id}-wp-${tp.hourOffset}`}
                              cx={tp.x}
                              cy={tp.y}
                              r={idx === projectedPts.length - 1 ? 2.6 : 1.9}
                              fill={meta.color}
                              stroke="#02060D"
                              strokeWidth="0.6"
                            />
                          ),
                        )}
                        {/* Active Storm Core Beacon */}
                        <circle
                          cx={origin.x}
                          cy={origin.y}
                          r={isSel ? 13 : 9.5}
                          fill={meta.color}
                          fillOpacity={isSel ? '0.28' : '0.18'}
                          stroke={meta.color}
                          strokeWidth={isSel ? '1.6' : '1'}
                        />
                        <circle
                          cx={origin.x}
                          cy={origin.y}
                          r={isSel ? 4.4 : 3.4}
                          fill={meta.color}
                          stroke="#02060D"
                          strokeWidth="1"
                        />
                        <text
                          x={origin.x + 8}
                          y={origin.y + 3}
                          fill={meta.color}
                          fontSize="7.5"
                          fontWeight="700"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {alert.pressureHpa}hPa
                        </text>
                      </g>
                    );
                  })}
                </g>
              )}

              {/* Real-time simulated lightning strike pulses on 2D World Monitor map */}
              {showLightning && lightningFlashes.length > 0 && (
                <g className="pointer-events-none">
                  {lightningFlashes.map((flash) => {
                    const p = projectLonLat(flash.lon, flash.lat);
                    const age = Math.min(1, Math.max(0, (Date.now() - flash.createdAt) / 1550));
                    const alpha = Math.pow(1 - age, 1.45);
                    const r = 4 + age * (16 + flash.intensity * 10);
                    return (
                      <g key={`svg-${flash.id}`} transform={`translate(${p.x}, ${p.y})`}>
                        <circle
                          r={r}
                          fill="none"
                          stroke={flash.intensity >= 0.7 ? '#fef08a' : '#7dd3fc'}
                          strokeWidth={Math.max(0.6, 1.8 * (1 - age))}
                          strokeOpacity={(0.82 * alpha).toFixed(2)}
                        />
                        <circle
                          r={age < 0.25 ? 4.2 : 2.1}
                          fill="#fef9c3"
                          fillOpacity={(0.92 * alpha).toFixed(2)}
                        />
                      </g>
                    );
                  })}
                </g>
              )}

              {/* Live Global Trend, Summit, Competition, Startup & Tech Fest Beacons */}
              {showTrendPins &&
                replayedTrendEvents.slice(0, 36).map((ev) => {
                  const pos = projectLonLat(ev.lon, ev.lat);
                  const meta = TREND_META[ev.category];
                  const isSel = ev.id === selectedEventId;
                  return (
                    <g
                      key={ev.id}
                      transform={`translate(${pos.x}, ${pos.y})`}
                      onClick={() => focusTrendEvent(ev)}
                      className="cursor-pointer"
                    >
                      <title>{`${meta.label}: ${ev.title} (${ev.locationName}, ${ev.country})`}</title>
                      {isSel && (
                        <circle
                          r="12"
                          fill="none"
                          stroke={meta.color}
                          strokeWidth="1.5"
                          strokeDasharray="3 2"
                        />
                      )}
                      <circle r={isSel ? '7.5' : '5.5'} fill={meta.color} opacity="0.28" />
                      <polygon
                        points={isSel ? '0,-5 5,0 0,5 -5,0' : '0,-3.6 3.6,0 0,3.6 -3.6,0'}
                        fill={meta.color}
                        stroke="#02060D"
                        strokeWidth="0.9"
                      />
                    </g>
                  );
                })}

              {/* India Individual City Live Markers on Global Map when focused on India */}
              {regionPreset === 'india' &&
                indiaCities.map((city) => {
                  const pos = projectLonLat(city.lon, city.lat);
                  const isSel = city.id === selectedIndiaCityId;
                  const pinColor =
                    city.topCategory === 'tech_startup'
                      ? '#22d3ee'
                      : city.topCategory === 'business'
                        ? '#34d399'
                        : city.topCategory === 'events'
                          ? '#fb7185'
                          : city.topCategory === 'civic'
                            ? '#c084fc'
                            : '#fbbf24';
                  return (
                    <g
                      key={`gmap-in-${city.id}`}
                      transform={`translate(${pos.x}, ${pos.y})`}
                      onClick={() => handleSelectIndiaCity(city, true)}
                      className="cursor-pointer"
                    >
                      <title>{`${city.name}, ${city.state}: ${city.topHeadline}`}</title>
                      <circle r={isSel ? '4.8' : '3.2'} fill={pinColor} opacity="0.28" />
                      <circle
                        r={isSel ? '2.2' : '1.4'}
                        fill={pinColor}
                        stroke="#02060D"
                        strokeWidth="0.4"
                      />
                      <text
                        x="2.8"
                        y="1"
                        fill={isSel ? '#fef08a' : '#e2e8f0'}
                        fontSize={isSel ? '3.3' : '2.5'}
                        fontWeight={isSel ? '700' : '500'}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {city.code}
                      </text>
                    </g>
                  );
                })}
            </svg>

            {/* Bottom Map Status Bar + Legend */}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 bg-[#02060D]/88 border-t border-cyan-500/15 text-[11px] font-mono tabular-nums text-slate-300">
              <span>
                Target: {targetCoords.label} ({targetCoords.lat.toFixed(2)}°,{' '}
                {targetCoords.lon.toFixed(2)}°)
              </span>
              {showTrendPins && (
                <div className="hidden md:flex items-center gap-3 text-[10px] text-slate-300">
                  {(Object.keys(TREND_META) as Array<Exclude<WorldTrendCategory, 'all'>>).map((k) => (
                    <span key={k} className="inline-flex items-center gap-1">
                      <span className={`w-1.5 h-1.5 rounded-full ${TREND_META[k].dotClass}`} />
                      {TREND_META[k].shortLabel}
                    </span>
                  ))}
                </div>
              )}
              <span className="text-cyan-300">
                Local Time: {formatLocalTime(selectedNode.timezone, now)}
              </span>
            </div>
          </div>

          {/* Selected Live Event Spotlight inside Map Panel */}
          {selectedEvent && (
            <div className="rounded-lg border border-cyan-400/35 bg-[#030D1B] p-3 flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                  <span
                    className={`px-2 py-0.5 rounded border text-[10px] uppercase ${TREND_META[selectedEvent.category].badgeClass}`}
                  >
                    {TREND_META[selectedEvent.category].label}
                  </span>
                  <span className="text-cyan-300">
                    {selectedEvent.locationName}, {selectedEvent.country}
                  </span>
                  <span className="text-slate-500">·</span>
                  <span className="text-slate-400">
                    {selectedEvent.sourceName} · {selectedEvent.publishedLabel}
                  </span>
                </div>
                <div className="text-sm font-medium text-slate-100 leading-snug">
                  {selectedEvent.title}
                </div>
                <p className="text-xs text-slate-400 line-clamp-2">{selectedEvent.summary}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={selectedEvent.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-cyan-500/30 bg-[#02060D] text-xs font-medium text-cyan-200 hover:bg-cyan-500/15 whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Source
                </a>
                <button
                  type="button"
                  disabled={emergencyStop || scanningIntel}
                  onClick={() => void handleRunEventBrief(selectedEvent)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-45 whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Intel Brief
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Tactical 360° Polar Radar Scope */}
        <section className="xl:col-span-4 hud-panel rounded-xl p-4 flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-200 flex items-center gap-2">
              <Radar className="w-4 h-4 text-cyan-400" />
              360° Earth Radar
            </h2>
            <div className="flex items-center gap-1 p-0.5 rounded-md bg-[#02060D] border border-cyan-500/20">
              {([500, 1500, 3000] as const).map((km) => (
                <button
                  key={km}
                  type="button"
                  onClick={() => {
                    playStarkCue('nav');
                    setRangeScaleKm(km);
                  }}
                  className={`px-1.5 py-0.5 text-[10px] font-mono rounded transition-colors ${
                    rangeScaleKm === km
                      ? 'bg-cyan-500/20 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {km}km
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col items-center justify-center py-1 gap-1.5">
            <canvas
              ref={radarCanvasRef}
              onPointerDown={handleRadarPointerDown}
              onPointerMove={handleRadarPointerMove}
              onPointerUp={handleRadarPointerUp}
              onPointerCancel={handleRadarPointerUp}
              onClick={handleRadarClick}
              title="Drag to rotate Earth · Click a blip to lock contact · Click globe to sonar ping"
              className="w-[276px] h-[276px] cursor-grab active:cursor-grabbing rounded-full touch-none"
            />
            <div className="flex items-center justify-between w-full max-w-[276px] text-[10px] font-mono text-slate-400">
              <span>Drag globe to orbit</span>
              <button
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setGlobeAutoSpin((prev) => !prev);
                }}
                className={`px-2 py-0.5 rounded border transition-colors ${
                  globeAutoSpin
                    ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200'
                    : 'border-cyan-500/20 bg-[#02060D] text-slate-400 hover:text-cyan-200'
                }`}
              >
                {globeAutoSpin ? 'Auto-Spin On' : 'Locked to Target'}
              </button>
            </div>
          </div>

          {/* Sweep Speed Controls */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-mono text-slate-400">Sweep Rate</span>
            <div className="flex items-center gap-1 p-0.5 rounded-md bg-[#02060D] border border-cyan-500/20">
              {(
                [
                  { id: 'slow', label: 'Slow' },
                  { id: 'nominal', label: '1x' },
                  { id: 'fast', label: '2x' },
                  { id: 'hold', label: 'Hold' },
                ] as const
              ).map((spd) => (
                <button
                  key={spd.id}
                  type="button"
                  onClick={() => {
                    playStarkCue('nav');
                    setSweepSpeed(spd.id);
                  }}
                  className={`px-2 py-0.5 text-[10px] font-mono rounded transition-colors inline-flex items-center gap-1 ${
                    sweepSpeed === spd.id
                      ? 'bg-cyan-500/20 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {spd.id === 'hold' ? (
                    <Pause className="w-2.5 h-2.5" />
                  ) : (
                    <Play className="w-2.5 h-2.5" />
                  )}
                  {spd.label}
                </button>
              ))}
            </div>
          </div>

          {/* Interactive 3D Aerosol & Particulate Tracking Control Strip */}
          {showAerosolLayer && aerosolData && (
            <div className="rounded-lg border border-purple-400/35 bg-[#030A18] p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                <span className="text-purple-200 font-semibold uppercase tracking-wide">
                  3D Aerosol Shell
                </span>
                <div className="flex items-center gap-0.5 p-0.5 rounded bg-[#02060D] border border-purple-500/20">
                  {(
                    [
                      { id: 'aod', label: 'AOD' },
                      { id: 'pm25', label: 'PM2.5' },
                      { id: 'dust', label: 'Dust' },
                      { id: 'pm10', label: 'PM10' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        playStarkCue('nav');
                        setAerosolMode(m.id);
                      }}
                      className={`px-1.5 py-0.5 rounded transition-colors ${
                        aerosolMode === m.id
                          ? 'bg-purple-500/30 text-purple-100'
                          : 'text-slate-400 hover:text-slate-100'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {selectedAerosolPoint && (
                <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono tabular-nums">
                  <div className="rounded bg-[#02060D] border border-cyan-500/15 px-2 py-1">
                    <div className="text-[9px] text-slate-400 truncate">
                      {selectedAerosolPoint.region}
                    </div>
                    <div className="text-purple-200 font-semibold">
                      AOD {selectedAerosolPoint.aod}
                    </div>
                  </div>
                  <div className="rounded bg-[#02060D] border border-cyan-500/15 px-2 py-1">
                    <div className="text-[9px] text-slate-400">PM2.5 / PM10</div>
                    <div className="text-slate-100 font-semibold">
                      {selectedAerosolPoint.pm25}/{selectedAerosolPoint.pm10}
                    </div>
                  </div>
                  <div className="rounded bg-[#02060D] border border-cyan-500/15 px-2 py-1">
                    <div className="text-[9px] text-slate-400">Dust / AQI</div>
                    <div className="text-amber-300 font-semibold">
                      {selectedAerosolPoint.dust} · {selectedAerosolPoint.usAqi}
                    </div>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-1">
                {aerosolData.hotspots.slice(0, 4).map((hs) => {
                  const vis = getAerosolVisual(hs, aerosolMode);
                  const active = selectedAerosolPoint?.id === hs.id;
                  return (
                    <button
                      key={hs.id}
                      type="button"
                      onClick={() => handleFocusAerosolPlume(hs)}
                      className={`text-[9px] font-mono px-1.5 py-0.5 rounded border transition-colors truncate max-w-[130px] ${
                        active
                          ? 'border-amber-300/70 bg-amber-500/15 text-amber-100'
                          : 'border-cyan-500/20 bg-[#02060D] text-slate-300 hover:border-purple-400/50'
                      }`}
                    >
                      {hs.region.split('/')[0].trim()} · {vis.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Simulated Lightning Strike Counter Telemetry Panel */}
          {showLightning && (
            <div className="rounded-lg border border-yellow-400/35 bg-[#030A18] p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                <span className="inline-flex items-center gap-1.5 text-yellow-200 font-semibold uppercase tracking-wide">
                  <Zap className="w-3 h-3 text-yellow-300" />
                  Lightning Strikes
                  <span className="px-1 py-0.2 rounded border border-yellow-400/40 bg-yellow-500/15 text-[8px] text-yellow-100">
                    SIM
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    playStarkCue('nav');
                    handleResetLightning();
                  }}
                  className="text-[9px] text-slate-400 hover:text-cyan-200 transition-colors"
                >
                  Reset
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1.5 text-[10px] font-mono tabular-nums">
                <div className="rounded bg-[#02060D] border border-cyan-500/15 px-1.5 py-1">
                  <div className="text-[8px] text-slate-400">Rate/m</div>
                  <div className="text-yellow-200 font-semibold">{lightningStrikesPerMin}</div>
                </div>
                <div className="rounded bg-[#02060D] border border-cyan-500/15 px-1.5 py-1">
                  <div className="text-[8px] text-slate-400">Total</div>
                  <div className="text-slate-100 font-semibold">{lightningTotalCount}</div>
                </div>
                <div className="rounded bg-[#02060D] border border-cyan-500/15 px-1.5 py-1">
                  <div className="text-[8px] text-slate-400">Cells</div>
                  <div className="text-cyan-200 font-semibold">{lightningSeedCells.length}</div>
                </div>
                <div className="rounded bg-[#02060D] border border-cyan-500/15 px-1.5 py-1">
                  <div className="text-[8px] text-slate-400">Peak kA</div>
                  <div className="text-amber-300 font-semibold">{lightningPeakKa || '--'}</div>
                </div>
              </div>
            </div>
          )}

          {/* Locked Contact Telemetry Readout */}
          {activeContact && (
            <div className="rounded-lg border border-cyan-500/20 bg-[#02060D] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-200">
                  <Crosshair className="w-3.5 h-3.5 text-cyan-400" />
                  {activeContact.callsign}
                </div>
                <span
                  className={`text-[10px] font-mono uppercase ${
                    activeContact.status === 'alert'
                      ? 'text-red-400'
                      : activeContact.status === 'elevated'
                        ? 'text-amber-300'
                        : 'text-emerald-400'
                  }`}
                >
                  {activeContact.status}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums">
                <div>
                  <div className="text-[10px] text-slate-500">Bearing</div>
                  <div className="text-slate-200">{activeContact.bearingDeg}°</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">Range</div>
                  <div className="text-slate-200">{activeContact.distanceKm} km</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">Altitude</div>
                  <div className="text-slate-200 truncate">{activeContact.altitude}</div>
                </div>
              </div>
            </div>
          )}

          {/* Live Target Weather Snapshot inside 360° Earth Radar */}
          {weatherForecast && (
            <button
              type="button"
              onClick={scrollToWeatherPredictor}
              className="w-full rounded-lg border border-cyan-500/25 bg-[#031020] hover:border-cyan-400/50 px-3 py-2 flex items-center justify-between gap-2 text-left transition-colors"
            >
              <div className="min-w-0">
                <div className="text-[10px] font-mono uppercase text-slate-400 flex items-center gap-1.5">
                  <Satellite className="w-3 h-3 text-cyan-400" />
                  Live Weather · {weatherForecast.current.condition}
                </div>
                <div className="text-xs font-mono tabular-nums text-slate-100 truncate">
                  {weatherForecast.current.tempC}°C · Wind {weatherForecast.current.windKmh} km/h
                  {weatherForecast.airQuality ? ` · AQI ${weatherForecast.airQuality.usAqi}` : ''}
                </div>
              </div>
              <span
                className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded border shrink-0 ${
                  weatherForecast.predictor.riskLevel === 'warning'
                    ? 'border-rose-400/50 bg-rose-500/15 text-rose-200'
                    : weatherForecast.predictor.riskLevel === 'watch'
                      ? 'border-amber-400/45 bg-amber-500/15 text-amber-200'
                      : weatherForecast.predictor.riskLevel === 'advisory'
                        ? 'border-cyan-400/45 bg-cyan-500/15 text-cyan-200'
                        : 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                }`}
              >
                {weatherForecast.predictor.riskLevel}
              </span>
            </button>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              disabled={emergencyStop || scanningIntel}
              onClick={() => void handleRunRegionScan()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {scanningIntel ? 'Scanning...' : 'Live Brief'}
            </button>
            <button
              type="button"
              onClick={handleQuickArmRuleForTarget}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-amber-400/45 bg-amber-500/15 text-amber-200 text-xs font-semibold hover:bg-amber-500/25 transition-colors whitespace-nowrap"
            >
              <BellPlus className="w-3.5 h-3.5" />
              Arm Alert Rule
            </button>
          </div>
        </section>
      </div>
      )}

      {/* Live Satellite View, Precipitation Radar & Real-Time Weather Predictor */}
      {radarTab === 'satellite' && (
      <div ref={weatherSectionRef}>
        <EarthWeatherPredictorPanel
          lat={targetCoords.lat}
          lon={targetCoords.lon}
          locationLabel={targetCoords.label}
          forecast={weatherForecast}
          loading={weatherLoading}
          refreshing={weatherRefreshing}
          error={weatherError}
          radarManifest={radarManifest}
          globalAqiCities={globalAqiCities}
          globalAqiLoading={globalAqiLoading}
          synopticData={synopticData}
          synopticLoading={synopticLoading}
          showLightning={showLightning}
          onToggleLightning={() => setShowLightning((prev) => !prev)}
          lightningFlashes={lightningFlashes}
          lightningStats={{
            strikesPerMin: lightningStrikesPerMin,
            totalStrikes: lightningTotalCount,
            peakKa: lightningPeakKa,
            activeCells: lightningSeedCells.length,
          }}
          onResetLightning={handleResetLightning}
          replayOffsetHours={replayOffsetHours}
          emergencyStop={emergencyStop}
          scanningIntel={scanningIntel}
          onRefresh={() => {
            void loadWeatherForecast(targetCoords.lat, targetCoords.lon, targetCoords.label, true);
            void loadRadarManifest(true);
            void loadGlobalAqi(true);
            void loadSynopticData(true);
            void loadAerosolData(true);
          }}
          onSelectCoords={handleSelectWeatherCoords}
          onRunWeatherBrief={onScanRegionIntel}
        />
      </div>
      )}

      {/* Live Trends Tab: Global Tech/Summit Trends + India City-by-City Map */}
      {radarTab === 'trends' && (
      <>
      {/* Live Global Trends & Events Board (Tech, Business Summits, Competitions, Startups, Tech Fests) */}
      <section className="hud-panel rounded-xl p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Flame className="w-4 h-4 text-amber-300 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-200 truncate">
                Live Global Trends, Summits, Competitions, Startups &amp; Tech Fests
              </h2>
              <div className="text-[11px] font-mono text-slate-400">
                {trendsFetchedAt
                  ? `Updated ${new Date(trendsFetchedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · ${visibleTrendEvents.length} live signals in ${regionPreset === 'global' ? 'World' : regionPreset.toUpperCase()}`
                  : 'Scanning worldwide technology, business & live event wires...'}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-56">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={trendSearch}
                onChange={(e) => setTrendSearch(e.target.value)}
                placeholder="Search city, India, AI, summit..."
                className="w-full bg-[#02060D] border border-cyan-500/20 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
              />
            </div>

            <button
              type="button"
              disabled={trendsRefreshing || trendsLoading}
              onClick={() => {
                playStarkCue('activate');
                void loadWorldTrends(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-500/30 bg-[#02060D] text-xs font-medium text-cyan-200 hover:bg-cyan-500/15 disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${trendsRefreshing ? 'animate-spin' : ''}`} />
              {trendsRefreshing ? 'Scanning...' : 'Refresh Live'}
            </button>
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div
          role="group"
          aria-label="Global trend category filter"
          className="flex flex-wrap items-center gap-1.5"
        >
          <button
            type="button"
            onClick={() => {
              playStarkCue('nav');
              setTrendCategory('all');
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
              trendCategory === 'all'
                ? 'border-cyan-400/55 bg-cyan-500/20 text-cyan-100'
                : 'border-cyan-500/20 bg-[#02060D] text-slate-400 hover:text-slate-100'
            }`}
          >
            <Globe2 className="w-3 h-3" />
            All Live
            <span className="font-mono text-[10px] opacity-80">{totalRegionTrends}</span>
          </button>

          {(Object.keys(TREND_META) as Array<Exclude<WorldTrendCategory, 'all'>>).map((cat) => {
            const meta = TREND_META[cat];
            const Icon = meta.icon;
            const active = trendCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setTrendCategory(cat);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  active
                    ? meta.badgeClass
                    : 'border-cyan-500/20 bg-[#02060D] text-slate-400 hover:text-slate-100'
                }`}
              >
                <Icon className="w-3 h-3" />
                {meta.label}
                <span className="font-mono text-[10px] opacity-80">
                  {regionTrendCounts[cat] ?? trendCounts[cat]}
                </span>
              </button>
            );
          })}
        </div>

        {trendsError && (
          <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-200">
            {trendsError}
          </div>
        )}

        {trendsLoading && trendEvents.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="h-32 rounded-lg border border-cyan-500/15 bg-[#02060D] animate-pulse"
              />
            ))}
          </div>
        ) : visibleTrendEvents.length === 0 ? (
          <div className="rounded-lg border border-dashed border-cyan-500/20 bg-[#02060D] py-8 text-center text-xs text-slate-400">
            No live global events match the current region, category, or search filter.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 max-h-[540px] overflow-y-auto pr-1">
            {visibleTrendEvents.map((ev) => {
              const meta = TREND_META[ev.category];
              const Icon = meta.icon;
              const isSelected = ev.id === selectedEventId;
              return (
                <article
                  key={ev.id}
                  className={`rounded-lg border p-3.5 flex flex-col justify-between gap-2.5 transition-colors ${
                    isSelected
                      ? 'border-cyan-400/70 bg-cyan-500/[0.08]'
                      : 'border-cyan-500/20 bg-[#02060D]/90 hover:border-cyan-400/45'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border uppercase ${meta.badgeClass}`}
                      >
                        <Icon className="w-2.5 h-2.5" />
                        {meta.shortLabel}
                      </span>
                      <span className="text-slate-400 truncate">
                        {ev.publishedLabel}
                      </span>
                    </div>

                    <h3 className="text-xs sm:text-[13px] font-medium text-slate-100 leading-snug line-clamp-2">
                      {ev.title}
                    </h3>
                    <p className="text-[11px] text-slate-400 line-clamp-2">{ev.summary}</p>
                  </div>

                  <div className="space-y-2 pt-1.5 border-t border-cyan-500/10">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                      <span className="text-cyan-300 truncate">
                        {ev.locationName}, {ev.country}
                      </span>
                      <span className="text-slate-500 truncate max-w-[120px]">
                        {ev.sourceName}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => focusTrendEvent(ev)}
                        className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded border border-cyan-500/25 bg-[#031020] text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/15 whitespace-nowrap"
                      >
                        <Crosshair className="w-3 h-3" />
                        Locate
                      </button>
                      <button
                        type="button"
                        disabled={emergencyStop || scanningIntel}
                        onClick={() => void handleRunEventBrief(ev)}
                        className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded border border-amber-400/30 bg-amber-500/10 text-[11px] font-medium text-amber-200 hover:bg-amber-500/20 disabled:opacity-45 whitespace-nowrap"
                      >
                        <Sparkles className="w-3 h-3" />
                        Brief
                      </button>
                      <a
                        href={ev.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Open source article"
                        aria-label={`Open source for ${ev.title}`}
                        className="inline-flex items-center justify-center p-1 rounded border border-cyan-500/20 bg-[#031020] text-slate-300 hover:text-cyan-200 hover:border-cyan-400/45"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Live India City-by-City Trending Map & Data */}
      <IndiaLiveRadarPanel
        cities={indiaCities}
        loading={indiaLoading}
        refreshing={indiaRefreshing}
        error={indiaError}
        fetchedAt={indiaFetchedAt}
        selectedCityId={selectedIndiaCityId}
        cityDeepLoading={indiaCityDeepLoading}
        emergencyStop={emergencyStop}
        scanningIntel={scanningIntel}
        onSelectCity={handleSelectIndiaCity}
        onRefresh={() => void loadIndiaTrends({ forceRefresh: true, cityId: selectedIndiaCityId })}
        onFocusOnEarth={handleFocusIndiaCityOnEarth}
        onScanCityIntel={onScanRegionIntel}
      />
      </>
      )}

      {/* Bottom: Global Relay & Sector Telemetry Table */}
      {radarTab === 'overview' && (
      <section className="hud-panel rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Compass className="w-4 h-4 text-cyan-400" />
            <h2 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-200">
              Global Sector Relays &amp; Local Telemetry
            </h2>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={sectorSearch}
              onChange={(e) => setSectorSearch(e.target.value)}
              placeholder="Filter city, code, or signal..."
              className="w-full bg-[#02060D] border border-cyan-500/20 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-cyan-500/20 bg-[#02060D]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-cyan-500/15 text-[11px] font-mono uppercase text-slate-400">
              <tr>
                <th className="px-3 py-2.5">Sector</th>
                <th className="px-3 py-2.5">Coordinates</th>
                <th className="px-3 py-2.5">Local Time</th>
                <th className="px-3 py-2.5">Channel Band</th>
                <th className="px-3 py-2.5 text-right">Ping</th>
                <th className="px-3 py-2.5">State</th>
                <th className="px-3 py-2.5">Telemetry Brief</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cyan-500/10">
              {visibleNodes.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-slate-400">
                    No sectors match the active filter. Clear search or select Global projection.
                  </td>
                </tr>
              ) : (
                visibleNodes.map((node) => {
                  const active = node.id === selectedNode.id;
                  return (
                    <tr
                      key={node.id}
                      onClick={() => {
                        playStarkCue('nav');
                        setSelectedNodeId(node.id);
                        setSelectedEventId(null);
                        setLockedTarget(null);
                        setSelectedContactId(null);
                      }}
                      className={`cursor-pointer transition-colors ${
                        active ? 'bg-cyan-500/15' : 'hover:bg-cyan-500/5'
                      }`}
                    >
                      <td className="px-3 py-2.5 font-medium text-slate-100 whitespace-nowrap">
                        <span className="font-mono text-cyan-300 mr-2">{node.code}</span>
                        {node.name}
                      </td>
                      <td className="px-3 py-2.5 font-mono tabular-nums text-slate-300 whitespace-nowrap">
                        {node.lat.toFixed(2)}°, {node.lon.toFixed(2)}°
                      </td>
                      <td className="px-3 py-2.5 font-mono tabular-nums text-cyan-200 whitespace-nowrap">
                        {formatLocalTime(node.timezone, now)}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-300 whitespace-nowrap">
                        {node.band}
                      </td>
                      <td className="px-3 py-2.5 font-mono tabular-nums text-right text-slate-200 whitespace-nowrap">
                        {node.latencyMs} ms
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span
                          className={`font-mono text-[11px] uppercase ${
                            node.status === 'alert'
                              ? 'text-red-400'
                              : node.status === 'elevated'
                                ? 'text-amber-300'
                                : 'text-emerald-400'
                          }`}
                        >
                          {node.status}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-slate-400 max-w-xs truncate">
                        {node.summary}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
      )}
    </div>
  );
}
