import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowLeftRight,
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Crosshair,
  Droplets,
  FastForward,
  Gauge,
  Layers,
  Minus,
  Navigation,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Satellite,
  ShieldCheck,
  Sparkles,
  Sun,
  TrendingDown,
  TrendingUp,
  Wind,
  Zap,
} from 'lucide-react';
import { playStarkCue } from '../lib/starkSound';
import { SEVERITY_META } from '../lib/meteoOverlay';
import { useJarvisStore } from '../store/useJarvisStore';
import { SynopticOverlayCanvas } from './SynopticOverlayCanvas';
import { WeatherCityComparePanel } from './WeatherCityComparePanel';
import type {
  GlobalCityAqiRecord,
  GlobalSynopticResponse,
  SatelliteRadarManifest,
  SimulatedLightningFlash,
  WeatherForecastResponse,
  WeatherHourlyPoint,
  WeatherPastHourlyPoint,
  WeatherRiskLevel,
} from '../types/jarvis';

interface EarthWeatherPredictorPanelProps {
  lat: number;
  lon: number;
  locationLabel: string;
  forecast: WeatherForecastResponse | null;
  loading: boolean;
  refreshing: boolean;
  error: string;
  radarManifest: SatelliteRadarManifest | null;
  globalAqiCities?: GlobalCityAqiRecord[];
  globalAqiLoading?: boolean;
  synopticData?: GlobalSynopticResponse | null;
  synopticLoading?: boolean;
  showLightning?: boolean;
  onToggleLightning?: () => void;
  lightningFlashes?: SimulatedLightningFlash[];
  lightningStats?: {
    strikesPerMin: number;
    totalStrikes: number;
    peakKa: number;
    activeCells: number;
  };
  onResetLightning?: () => void;
  replayOffsetHours?: number;
  emergencyStop: boolean;
  scanningIntel: boolean;
  onRefresh: () => void;
  onSelectCoords: (lat: number, lon: number, label: string) => void;
  onRunWeatherBrief: (prompt: string) => Promise<void>;
}

function getAqiTone(usAqi: number): {
  text: string;
  badge: string;
  bar: string;
} {
  if (usAqi <= 50) {
    return {
      text: 'text-emerald-300',
      badge: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200',
      bar: 'bg-emerald-400',
    };
  }
  if (usAqi <= 100) {
    return {
      text: 'text-lime-300',
      badge: 'border-lime-400/40 bg-lime-500/15 text-lime-200',
      bar: 'bg-lime-400',
    };
  }
  if (usAqi <= 150) {
    return {
      text: 'text-amber-300',
      badge: 'border-amber-400/45 bg-amber-500/15 text-amber-200',
      bar: 'bg-amber-400',
    };
  }
  if (usAqi <= 200) {
    return {
      text: 'text-orange-300',
      badge: 'border-orange-400/45 bg-orange-500/15 text-orange-200',
      bar: 'bg-orange-400',
    };
  }
  return {
    text: 'text-rose-300',
    badge: 'border-rose-400/50 bg-rose-500/18 text-rose-200',
    bar: 'bg-rose-400',
  };
}

const TILE_SIZE = 256;

function latLonToWorldPx(lat: number, lon: number, zoom: number): { x: number; y: number } {
  const scale = TILE_SIZE * 2 ** zoom;
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const x = ((lon + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function worldPxToLatLon(x: number, y: number, zoom: number): { lat: number; lon: number } {
  const scale = TILE_SIZE * 2 ** zoom;
  const lon = ((((x / scale) * 360 - 180) + 540) % 360) - 180;
  const n = Math.PI - (2 * Math.PI * y) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return {
    lat: Math.max(-85, Math.min(85, Number(lat.toFixed(4)))),
    lon: Number(lon.toFixed(4)),
  };
}

function WeatherGlyph({ code, className }: { code: number; className?: string }) {
  if (code === 0 || code === 1) return <Sun className={className || 'w-4 h-4 text-amber-300'} />;
  if (code === 2) return <CloudSun className={className || 'w-4 h-4 text-amber-200'} />;
  if (code === 3) return <Cloud className={className || 'w-4 h-4 text-slate-300'} />;
  if (code === 45 || code === 48) return <CloudFog className={className || 'w-4 h-4 text-slate-400'} />;
  if (code >= 51 && code <= 57) return <CloudDrizzle className={className || 'w-4 h-4 text-sky-300'} />;
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82))
    return <CloudRain className={className || 'w-4 h-4 text-cyan-300'} />;
  if ((code >= 71 && code <= 77) || code === 85 || code === 86)
    return <CloudSnow className={className || 'w-4 h-4 text-sky-100'} />;
  if (code >= 95) return <CloudLightning className={className || 'w-4 h-4 text-amber-300'} />;
  return <CloudSun className={className || 'w-4 h-4 text-cyan-200'} />;
}

const RISK_STYLES: Record<
  WeatherRiskLevel,
  { badge: string; panel: string; text: string; icon: typeof ShieldCheck }
> = {
  nominal: {
    badge: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200',
    panel: 'border-emerald-500/30 bg-emerald-500/[0.06]',
    text: 'text-emerald-300',
    icon: ShieldCheck,
  },
  advisory: {
    badge: 'border-cyan-400/45 bg-cyan-500/15 text-cyan-200',
    panel: 'border-cyan-500/30 bg-cyan-500/[0.06]',
    text: 'text-cyan-300',
    icon: CloudSun,
  },
  watch: {
    badge: 'border-amber-400/45 bg-amber-500/15 text-amber-200',
    panel: 'border-amber-500/35 bg-amber-500/[0.07]',
    text: 'text-amber-300',
    icon: AlertTriangle,
  },
  warning: {
    badge: 'border-rose-400/50 bg-rose-500/18 text-rose-200',
    panel: 'border-rose-500/40 bg-rose-500/[0.08]',
    text: 'text-rose-300',
    icon: AlertTriangle,
  },
};

type ForecastChartMode = 'temp_rain' | 'wind_cloud' | 'aqi_pm25';
type DopplerSchemeId = 6 | 4 | 2 | 8;

const DOPPLER_SCHEMES: Array<{
  id: DopplerSchemeId;
  label: string;
  gradientClass: string;
}> = [
  {
    id: 6,
    label: 'NEXRAD',
    gradientClass: 'from-emerald-500 via-yellow-400 via-orange-500 via-red-500 to-fuchsia-500',
  },
  {
    id: 4,
    label: 'TWC',
    gradientClass: 'from-sky-400 via-emerald-400 via-yellow-400 via-red-500 to-purple-500',
  },
  {
    id: 2,
    label: 'Blue',
    gradientClass: 'from-sky-600 via-sky-400 to-cyan-200',
  },
  {
    id: 8,
    label: 'Selex',
    gradientClass: 'from-cyan-400 via-emerald-400 via-orange-400 via-rose-500 to-fuchsia-400',
  },
];

function classifyStormIntensity(
  precipMm: number,
  weatherCode: number,
  gustKmh: number,
): { label: string; badge: string } | null {
  if (weatherCode >= 96 || precipMm >= 10 || gustKmh >= 85) {
    return { label: 'EXTREME 65+ dBZ', badge: 'border-fuchsia-400/60 bg-fuchsia-500/20 text-fuchsia-200' };
  }
  if (weatherCode >= 95 || precipMm >= 5 || gustKmh >= 60) {
    return { label: 'SEVERE 55 dBZ', badge: 'border-rose-400/55 bg-rose-500/20 text-rose-200' };
  }
  if (weatherCode >= 65 || weatherCode >= 82 || precipMm >= 2) {
    return { label: 'HEAVY 45 dBZ', badge: 'border-orange-400/50 bg-orange-500/18 text-orange-200' };
  }
  if (weatherCode >= 61 || weatherCode >= 80 || precipMm >= 0.4) {
    return { label: 'MODERATE 30 dBZ', badge: 'border-amber-400/45 bg-amber-500/15 text-amber-200' };
  }
  if (weatherCode >= 51 || precipMm > 0) {
    return { label: 'LIGHT 15 dBZ', badge: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200' };
  }
  return null;
}

function hourlyPrecipBarColor(precipProb: number, precipMm: number, weatherCode: number): string {
  if (weatherCode >= 95 || precipMm >= 5) return 'rgba(239, 68, 68, 0.78)';
  if (precipMm >= 2 || precipProb >= 80) return 'rgba(249, 115, 22, 0.72)';
  if (precipProb >= 55 || precipMm >= 0.5) return 'rgba(250, 204, 21, 0.65)';
  if (precipProb >= 30) return 'rgba(52, 211, 153, 0.58)';
  return 'rgba(56, 189, 248, 0.44)';
}

interface CustomTooltipPayloadItem {
  payload?: WeatherHourlyPoint & { usAqi?: number; pm25?: number; pm10?: number };
}

function HourlyWeatherTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: ReadonlyArray<CustomTooltipPayloadItem>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  return (
    <div className="rounded-lg border border-cyan-500/35 bg-[#02060D]/95 px-3 py-2.5 shadow-xl text-xs space-y-1 min-w-[195px]">
      <div className="flex items-center justify-between gap-3 border-b border-cyan-500/15 pb-1">
        <span className="font-mono font-semibold text-cyan-100">{row.hourLabel}</span>
        <span className="text-[11px] text-slate-300 truncate">{row.condition}</span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-amber-300">Temperature</span>
        <span className="font-mono tabular-nums text-slate-100">
          {row.tempC}°C <span className="text-slate-500">(feels {row.feelsLikeC}°)</span>
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-cyan-300">Rain Chance</span>
        <span className="font-mono tabular-nums text-cyan-200">
          {row.precipProb}% {row.precipMm > 0 ? `(${row.precipMm} mm)` : ''}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-emerald-300">Wind / Gust</span>
        <span className="font-mono tabular-nums text-emerald-200">
          {row.windKmh} / {row.gustKmh} km/h
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-slate-400">Cloud / Pressure</span>
        <span className="font-mono tabular-nums text-slate-300">
          {row.cloudCover}% · {row.pressureHpa} hPa
        </span>
      </div>
    </div>
  );
}

export function EarthWeatherPredictorPanel({
  lat,
  lon,
  locationLabel,
  forecast,
  loading,
  refreshing,
  error,
  radarManifest,
  globalAqiCities = [],
  globalAqiLoading = false,
  synopticData = null,
  synopticLoading = false,
  showLightning = false,
  onToggleLightning,
  lightningFlashes = [],
  lightningStats,
  onResetLightning,
  replayOffsetHours = 0,
  emergencyStop,
  scanningIntel,
  onRefresh,
  onSelectCoords,
  onRunWeatherBrief,
}: EarthWeatherPredictorPanelProps) {
  const hudViewMode = useJarvisStore((s) => s.hudViewMode);
  const isWireframe = hudViewMode === 'wireframe';

  const [zoom, setZoom] = useState<number>(5);
  const [mapCenter, setMapCenter] = useState<{ lat: number; lon: number }>({ lat, lon });
  const [showSatellite, setShowSatellite] = useState(true);
  const [showRainRadar, setShowRainRadar] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [showWindVectors, setShowWindVectors] = useState(true);
  const [showVelocityVectors, setShowVelocityVectors] = useState(true);
  const [showIsobars, setShowIsobars] = useState(true);
  const [radarOpacity, setRadarOpacity] = useState<number>(0.76);
  const [dopplerScheme, setDopplerScheme] = useState<DopplerSchemeId>(6);
  const [stormSpeed, setStormSpeed] = useState<number>(1);
  const [stormPaused, setStormPaused] = useState<boolean>(false);
  const [radarPlaying, setRadarPlaying] = useState(true);
  const [frameIndex, setFrameIndex] = useState<number>(0);
  const [chartMode, setChartMode] = useState<ForecastChartMode>('temp_rain');
  const [aqiSort, setAqiSort] = useState<'worst' | 'cleanest' | 'alpha'>('worst');
  const [compareMode, setCompareMode] = useState(false);
  const [compareRefreshNonce, setCompareRefreshNonce] = useState(0);

  const isReplaying = replayOffsetHours < -0.25;
  const replayedPoint = useMemo<WeatherPastHourlyPoint | null>(() => {
    const past = forecast?.pastHourly24h || [];
    if (!isReplaying || past.length === 0) return null;
    const hoursAgo = Math.min(past.length - 1, Math.max(0, Math.round(-replayOffsetHours)));
    return past[past.length - 1 - hoursAgo] || null;
  }, [forecast?.pastHourly24h, isReplaying, replayOffsetHours]);

  const sortedGlobalAqi = useMemo(() => {
    const list = [...globalAqiCities];
    if (aqiSort === 'worst') list.sort((a, b) => b.airQuality.usAqi - a.airQuality.usAqi);
    else if (aqiSort === 'cleanest') list.sort((a, b) => a.airQuality.usAqi - b.airQuality.usAqi);
    else list.sort((a, b) => a.name.localeCompare(b.name));
    return list;
  }, [globalAqiCities, aqiSort]);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>({ w: 560, h: 360 });
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    startWorldX: number;
    startWorldY: number;
  }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    startWorldX: 0,
    startWorldY: 0,
  });

  // Sync map center when locked Earth Radar target changes
  useEffect(() => {
    setMapCenter({ lat, lon });
  }, [lat, lon]);

  // Measure satellite viewer container
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setViewportSize({ w: Math.round(rect.width), h: Math.round(rect.height) });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const radarFrames = radarManifest?.radarFrames || [];

  // Default to the latest radar frame when manifest loads
  useEffect(() => {
    if (radarFrames.length > 0 && frameIndex >= radarFrames.length) {
      setFrameIndex(radarFrames.length - 1);
    }
  }, [radarFrames.length, frameIndex]);

  // Animate live Doppler precipitation radar frames synced with storm velocity multiplier
  useEffect(() => {
    if (!radarPlaying || stormPaused || !showRainRadar || radarFrames.length <= 1) return;
    const intervalMs = Math.max(120, Math.min(1800, Math.round(820 / Math.max(0.25, stormSpeed))));
    const id = window.setInterval(() => {
      setFrameIndex((prev) => (prev + 1) % radarFrames.length);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [radarPlaying, stormPaused, showRainRadar, radarFrames.length, stormSpeed]);

  const activeFrame = radarFrames[frameIndex] || radarFrames[radarFrames.length - 1] || null;

  // Compute visible Web Mercator tiles
  const { tiles, targetPx } = useMemo(() => {
    const maxTile = 2 ** zoom;
    const centerPx = latLonToWorldPx(mapCenter.lat, mapCenter.lon, zoom);
    const leftPx = centerPx.x - viewportSize.w / 2;
    const topPx = centerPx.y - viewportSize.h / 2;

    const startX = Math.floor(leftPx / TILE_SIZE);
    const endX = Math.floor((leftPx + viewportSize.w) / TILE_SIZE);
    const startY = Math.max(0, Math.floor(topPx / TILE_SIZE));
    const endY = Math.min(maxTile - 1, Math.floor((topPx + viewportSize.h) / TILE_SIZE));

    const out: Array<{ key: string; tx: number; ty: number; left: number; top: number }> = [];
    for (let y = startY; y <= endY; y += 1) {
      for (let x = startX; x <= endX; x += 1) {
        const wrappedX = ((x % maxTile) + maxTile) % maxTile;
        out.push({
          key: `${zoom}-${x}-${y}`,
          tx: wrappedX,
          ty: y,
          left: Math.round(x * TILE_SIZE - leftPx),
          top: Math.round(y * TILE_SIZE - topPx),
        });
      }
    }

    const tWorld = latLonToWorldPx(lat, lon, zoom);
    let dx = tWorld.x - centerPx.x;
    const worldW = maxTile * TILE_SIZE;
    if (dx > worldW / 2) dx -= worldW;
    if (dx < -worldW / 2) dx += worldW;

    return {
      tiles: out,
      targetPx: {
        x: Math.round(viewportSize.w / 2 + dx),
        y: Math.round(viewportSize.h / 2 + (tWorld.y - centerPx.y)),
      },
    };
  }, [mapCenter, zoom, viewportSize, lat, lon]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const startWorld = latLonToWorldPx(mapCenter.lat, mapCenter.lon, zoom);
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      startWorldX: startWorld.x,
      startWorldY: startWorld.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.hypot(dx, dy) > 4) {
      dragRef.current.moved = true;
    }
    const nextWorldX = dragRef.current.startWorldX - dx;
    const maxY = TILE_SIZE * 2 ** zoom - 1;
    const nextWorldY = Math.max(0, Math.min(maxY, dragRef.current.startWorldY - dy));
    setMapCenter(worldPxToLatLon(nextWorldX, nextWorldY, zoom));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (!wasMoved) {
      const rect = e.currentTarget.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const clickY = e.clientY - rect.top;
      const centerWorld = latLonToWorldPx(mapCenter.lat, mapCenter.lon, zoom);
      const picked = worldPxToLatLon(
        centerWorld.x + (clickX - rect.width / 2),
        centerWorld.y + (clickY - rect.height / 2),
        zoom,
      );
      playStarkCue('nav');
      onSelectCoords(
        picked.lat,
        picked.lon,
        `Pin ${picked.lat.toFixed(2)}°, ${picked.lon.toFixed(2)}°`,
      );
    }
  };

  const weekTempRange = useMemo(() => {
    const days = forecast?.daily || [];
    if (days.length === 0) return { min: 0, max: 40 };
    return {
      min: Math.min(...days.map((d) => d.tempMinC)),
      max: Math.max(...days.map((d) => d.tempMaxC)),
    };
  }, [forecast?.daily]);

  const riskMeta = RISK_STYLES[forecast?.predictor.riskLevel || 'nominal'];
  const RiskIcon = riskMeta.icon;

  return (
    <section className="hud-panel rounded-xl p-4 space-y-4">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-lg border border-cyan-400/40 bg-[#031022] flex items-center justify-center shrink-0">
            <Satellite className="w-4 h-4 text-cyan-300" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-xs sm:text-sm font-display font-semibold tracking-wider uppercase text-cyan-100 truncate">
                Live Satellite View &amp; Weather Predictor
              </h2>
              {forecast && (
                <span
                  className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded border whitespace-nowrap ${riskMeta.badge}`}
                >
                  {forecast.predictor.riskLevel}
                </span>
              )}
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-400 flex flex-wrap items-center gap-2">
              <span className="text-cyan-300">{locationLabel}</span>
              <span aria-hidden="true">·</span>
              <span>
                {lat.toFixed(2)}°, {lon.toFixed(2)}°
              </span>
              {forecast && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{forecast.timezone}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              playStarkCue('nav');
              setCompareMode((prev) => !prev);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              compareMode
                ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                : 'border-cyan-500/30 bg-[#02060D] text-cyan-200 hover:bg-cyan-500/15'
            }`}
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            {compareMode ? 'Exit Compare' : 'Compare Cities'}
          </button>
          <button
            type="button"
            disabled={refreshing || loading}
            onClick={() => {
              playStarkCue('activate');
              onRefresh();
              if (compareMode) {
                setCompareRefreshNonce((n) => n + 1);
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-500/30 bg-[#02060D] text-xs font-medium text-cyan-200 hover:bg-cyan-500/15 disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Updating...' : 'Refresh Live'}
          </button>
          {!compareMode && (
            <button
              type="button"
              disabled={emergencyStop || scanningIntel || !forecast}
              onClick={() => {
                if (!forecast) return;
                void onRunWeatherBrief(
                  `Provide a concise meteorological and operational weather forecast briefing for ${locationLabel} (${lat.toFixed(2)}°, ${lon.toFixed(2)}°). Current: ${forecast.current.tempC}°C, ${forecast.current.condition}, humidity ${forecast.current.humidityPercent}%, wind ${forecast.current.windKmh} km/h, pressure ${forecast.current.pressureHpa} hPa (${forecast.predictor.pressureTrend}). ${forecast.predictor.summary} Advise on travel, outdoor operations, and weather risks.`,
                );
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              AI Weather Brief
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-200">
          {error}
        </div>
      )}

      {compareMode ? (
        <WeatherCityComparePanel
          primaryLat={lat}
          primaryLon={lon}
          primaryLabel={locationLabel}
          primaryForecast={forecast}
          globalAqiCities={globalAqiCities}
          replayOffsetHours={replayOffsetHours}
          refreshNonce={compareRefreshNonce}
          emergencyStop={emergencyStop}
          scanningIntel={scanningIntel}
          onLockOnEarth={(nextLat, nextLon, nextLabel) => {
            onSelectCoords(nextLat, nextLon, nextLabel);
            setCompareMode(false);
          }}
          onRunWeatherBrief={onRunWeatherBrief}
        />
      ) : (
        <>
      {/* Main Split: Live Satellite + Rain Radar Map (6 cols) & Telemetry + Predictor (6 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* Interactive Live Satellite Imagery + RainViewer Precipitation Radar */}
        <div className="xl:col-span-6 flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-1 p-0.5 rounded-lg bg-[#02060D] border border-cyan-500/20">
              <button
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setShowSatellite((p) => !p);
                }}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium transition-colors ${
                  showSatellite ? 'bg-cyan-500/20 text-cyan-200' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <Satellite className="w-3 h-3" />
                Satellite
              </button>
              <button
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setShowRainRadar((p) => !p);
                }}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium transition-colors ${
                  showRainRadar ? 'bg-emerald-500/20 text-emerald-200' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <Radio className="w-3 h-3" />
                Doppler
              </button>
              <button
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setShowLabels((p) => !p);
                }}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium transition-colors ${
                  showLabels ? 'bg-amber-500/20 text-amber-200' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <Layers className="w-3 h-3" />
                Labels
              </button>
              <button
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setShowWindVectors((p) => !p);
                }}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium transition-colors ${
                  showWindVectors ? 'bg-sky-500/22 text-sky-200' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <Wind className="w-3 h-3" />
                Wind
              </button>
              <button
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setShowVelocityVectors((p) => !p);
                }}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium transition-colors ${
                  showVelocityVectors ? 'bg-cyan-500/22 text-cyan-100' : 'text-slate-400 hover:text-slate-100'
                }`}
                title="Toggle regional velocity vector arrows and storm trajectory headings"
              >
                <Navigation className="w-3 h-3" />
                Vectors
              </button>
              <button
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setShowIsobars((p) => !p);
                }}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium transition-colors ${
                  showIsobars ? 'bg-purple-500/22 text-purple-200' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <Gauge className="w-3 h-3" />
                Isobars
              </button>
              {onToggleLightning && (
                <button
                  type="button"
                  onClick={() => {
                    playStarkCue('nav');
                    onToggleLightning();
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium transition-colors ${
                    showLightning ? 'bg-yellow-400/20 text-yellow-200' : 'text-slate-400 hover:text-slate-100'
                  }`}
                  title="Toggle real-time simulated lightning strike pulses around active storm cells"
                >
                  <Zap className="w-3 h-3" />
                  Lightning
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 font-mono text-[10px] text-slate-400">
              <span>Opacity</span>
              <input
                type="range"
                min={0.2}
                max={1}
                step={0.05}
                value={radarOpacity}
                onChange={(e) => setRadarOpacity(Number(e.target.value))}
                aria-label="Rain radar overlay opacity"
                className="w-16 accent-cyan-400 cursor-pointer"
              />
            </div>
          </div>

          {/* Interactive Tile Viewport */}
          <div
            ref={viewportRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            title="Drag to pan satellite view · Click anywhere on Earth to inspect live forecast"
            className="relative h-[340px] w-full rounded-lg border border-cyan-500/30 bg-[#02060D] overflow-hidden cursor-grab active:cursor-grabbing touch-none select-none"
          >
            {/* Satellite & Radar Tiles */}
            {tiles.map((tile) => (
              <div
                key={tile.key}
                className="pointer-events-none absolute w-[256px] h-[256px]"
                style={{ left: `${tile.left}px`, top: `${tile.top}px` }}
              >
                {showSatellite && (
                  <img
                    src={`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${tile.ty}/${tile.tx}`}
                    alt=""
                    width={256}
                    height={256}
                    draggable={false}
                    className={`absolute inset-0 w-full h-full ${isWireframe ? 'opacity-65 saturate-50' : ''}`}
                  />
                )}
                {!showSatellite && (
                  <div className="absolute inset-0 border border-cyan-500/15 bg-[#031020]" />
                )}
                {showLabels && (
                  <img
                    src={`https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/${zoom}/${tile.ty}/${tile.tx}`}
                    alt=""
                    width={256}
                    height={256}
                    draggable={false}
                    className="absolute inset-0 w-full h-full opacity-90"
                  />
                )}
                {showRainRadar && radarManifest && activeFrame && (
                  <img
                    src={`${radarManifest.host}${activeFrame.path}/256/${zoom}/${tile.tx}/${tile.ty}/${dopplerScheme}/1_1.png`}
                    alt=""
                    width={256}
                    height={256}
                    draggable={false}
                    style={{ opacity: radarOpacity }}
                    className="absolute inset-0 w-full h-full"
                  />
                )}
              </div>
            ))}

            {/* Animated Global Wind Vectors, Velocity Arrows, Barometric Isobars, Doppler Sweep, Storm Tracks & Lightning */}
            <SynopticOverlayCanvas
              synoptic={synopticData}
              width={viewportSize.w}
              height={viewportSize.h}
              centerLat={mapCenter.lat}
              centerLon={mapCenter.lon}
              zoom={zoom}
              showWindVectors={showWindVectors}
              showVelocityVectors={showVelocityVectors}
              showIsobars={showIsobars}
              showStormTracks
              showDopplerOverlay={showRainRadar}
              dopplerScheme={dopplerScheme}
              showLightning={showLightning}
              lightningFlashes={lightningFlashes}
              animationSpeed={stormPaused ? 0 : stormSpeed}
              targetLat={lat}
              targetLon={lon}
            />

            {/* Locked Target Crosshair */}
            <div
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
              style={{ left: `${targetPx.x}px`, top: `${targetPx.y}px` }}
            >
              <div className="w-8 h-8 rounded-full border-2 border-amber-400/90 bg-amber-400/15 flex items-center justify-center shadow-[0_0_16px_rgba(251,191,36,0.55)]">
                <Crosshair className="w-4 h-4 text-amber-200" />
              </div>
            </div>

            {/* Zoom & Recenter Controls */}
            <div
              className="absolute top-2.5 right-2.5 flex flex-col gap-1 z-10"
              onPointerDown={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                aria-label="Zoom in satellite view"
                onClick={() => {
                  playStarkCue('nav');
                  setZoom((z) => Math.min(10, z + 1));
                }}
                className="w-7 h-7 rounded-md border border-cyan-500/35 bg-[#02060D]/90 text-cyan-200 hover:bg-cyan-500/20 flex items-center justify-center"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Zoom out satellite view"
                onClick={() => {
                  playStarkCue('nav');
                  setZoom((z) => Math.max(3, z - 1));
                }}
                className="w-7 h-7 rounded-md border border-cyan-500/35 bg-[#02060D]/90 text-cyan-200 hover:bg-cyan-500/20 flex items-center justify-center"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Recenter satellite view on target"
                title="Recenter on target"
                onClick={() => {
                  playStarkCue('nav');
                  setMapCenter({ lat, lon });
                }}
                className="w-7 h-7 rounded-md border border-amber-400/40 bg-[#02060D]/90 text-amber-200 hover:bg-amber-500/20 flex items-center justify-center"
              >
                <Crosshair className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Live Badge */}
            <div className="pointer-events-none absolute top-2.5 left-2.5 rounded-md border border-cyan-500/35 bg-[#02060D]/85 px-2 py-1 text-[10px] font-mono text-cyan-200 flex items-center gap-1.5 z-10">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              ESRI Sat · Z{zoom}
              {showRainRadar && activeFrame ? ` · Doppler ${activeFrame.label}` : ''}
              {(stormPaused || stormSpeed !== 1) && (
                <span className="text-amber-300">
                  · {stormPaused ? 'SIM PAUSED' : `SIM ${stormSpeed.toFixed(stormSpeed % 1 === 0 ? 0 : 1)}x`}
                </span>
              )}
            </div>

            {/* Dynamic Doppler Reflectivity dBZ Storm Intensity Scale Legend */}
            <div className="pointer-events-none absolute bottom-2 left-2.5 rounded-md border border-cyan-500/20 bg-[#02060D]/88 px-2 py-1 text-[9px] font-mono text-slate-300 flex items-center gap-1.5 z-10">
              <span>10</span>
              <span
                className={`w-14 h-1.5 rounded-full bg-gradient-to-r ${
                  (DOPPLER_SCHEMES.find((s) => s.id === dopplerScheme) || DOPPLER_SCHEMES[0]).gradientClass
                }`}
              />
              <span>65+ dBZ</span>
            </div>

            {/* Wind, Vectors, Isobar & Lightning Legend */}
            {(showWindVectors || showVelocityVectors || showIsobars || showLightning) && (
              <div className="pointer-events-none absolute bottom-2 right-2.5 rounded-md border border-cyan-500/20 bg-[#02060D]/85 px-2 py-1 text-[9px] font-mono text-slate-300 flex items-center gap-2 z-10">
                {(showWindVectors || showVelocityVectors) && (
                  <span className="inline-flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-cyan-300" />
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
                    {showVelocityVectors ? 'Vectors' : 'Wind'}
                  </span>
                )}
                {showIsobars && (
                  <span className="text-purple-200">
                    Isobars 4 hPa
                    {synopticData ? ` (${synopticData.minPressureHpa}–${synopticData.maxPressureHpa})` : ''}
                  </span>
                )}
                {showLightning && (
                  <span className="text-yellow-200 inline-flex items-center gap-0.5">
                    <Zap className="w-2.5 h-2.5" />
                    SIM
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Animated Doppler Radar Timeline Scrubber & Storm Intensity Palette Selector */}
          {radarFrames.length > 0 && (
            <div className="rounded-lg border border-cyan-500/20 bg-[#02060D] px-3 py-2 space-y-2 text-[11px] font-mono">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    playStarkCue('nav');
                    if (!showRainRadar) setShowRainRadar(true);
                    setRadarPlaying((p) => !p);
                  }}
                  className="w-6 h-6 rounded border border-cyan-500/35 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25 flex items-center justify-center shrink-0"
                  aria-label={radarPlaying ? 'Pause Doppler animation' : 'Play Doppler animation'}
                >
                  {radarPlaying && showRainRadar ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                </button>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, radarFrames.length - 1)}
                  value={frameIndex}
                  onChange={(e) => {
                    setRadarPlaying(false);
                    setFrameIndex(Number(e.target.value));
                  }}
                  aria-label="Doppler radar frame timeline"
                  className="flex-1 accent-cyan-400 cursor-pointer"
                />
                {activeFrame && (
                  <span
                    className={`px-1.5 py-0.5 rounded border text-[9px] uppercase whitespace-nowrap ${
                      activeFrame.isNowcast
                        ? 'border-amber-400/45 bg-amber-500/15 text-amber-200'
                        : 'border-emerald-400/40 bg-emerald-500/12 text-emerald-200'
                    }`}
                  >
                    {activeFrame.isNowcast ? 'NOWCAST' : 'PAST'}
                  </span>
                )}
                <span className="text-cyan-200 whitespace-nowrap tabular-nums text-[10px]">
                  {activeFrame?.label || '--:--'}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                <div className="flex items-center gap-1">
                  <span className="text-slate-500 mr-0.5">Palette:</span>
                  {DOPPLER_SCHEMES.map((scheme) => (
                    <button
                      key={scheme.id}
                      type="button"
                      onClick={() => {
                        playStarkCue('nav');
                        setDopplerScheme(scheme.id);
                        if (!showRainRadar) setShowRainRadar(true);
                      }}
                      className={`px-1.5 py-0.5 rounded border transition-colors ${
                        dopplerScheme === scheme.id
                          ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-100'
                          : 'border-cyan-500/15 bg-[#031020] text-slate-400 hover:text-slate-100'
                      }`}
                    >
                      {scheme.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-0.5 p-0.5 rounded bg-[#031020] border border-cyan-500/15">
                  {([0.5, 1, 2, 4, 8] as const).map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      onClick={() => {
                        playStarkCue('nav');
                        setStormPaused(false);
                        setStormSpeed(spd);
                      }}
                      className={`px-1.5 py-0.5 rounded transition-colors ${
                        !stormPaused && Math.abs(stormSpeed - spd) < 0.05
                          ? 'bg-emerald-500/20 text-emerald-200'
                          : 'text-slate-400 hover:text-slate-100'
                      }`}
                    >
                      {spd}x
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Storm Velocity Simulation Speed Multiplier Control */}
          <div className="rounded-lg border border-cyan-500/20 bg-[#030A18] px-3 py-2 font-mono text-[10px] space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-cyan-200 font-semibold uppercase tracking-wide">
                <FastForward className="w-3 h-3 text-cyan-400" />
                Storm Velocity Speed
              </span>
              <span className="text-amber-200 tabular-nums font-semibold">
                {stormPaused ? 'Paused (0x)' : `${stormSpeed.toFixed(stormSpeed % 1 === 0 ? 0 : 2)}x`}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label={stormPaused ? 'Resume storm velocity simulation' : 'Pause storm velocity simulation'}
                onClick={() => {
                  playStarkCue('nav');
                  setStormPaused((p) => !p);
                }}
                className="w-6 h-6 rounded border border-cyan-500/35 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25 flex items-center justify-center shrink-0"
              >
                {stormPaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
              </button>
              <input
                type="range"
                min={0.25}
                max={8}
                step={0.25}
                value={stormSpeed}
                onChange={(e) => {
                  setStormPaused(false);
                  setStormSpeed(Number(e.target.value));
                }}
                aria-label="Storm velocity animation speed multiplier"
                className="flex-1 accent-cyan-400 cursor-pointer"
              />
              <div className="hidden sm:flex items-center gap-0.5 p-0.5 rounded bg-[#02060D] border border-cyan-500/15">
                {([0.5, 1, 2, 4, 8] as const).map((spd) => (
                  <button
                    key={`sv-${spd}`}
                    type="button"
                    onClick={() => {
                      playStarkCue('nav');
                      setStormPaused(false);
                      setStormSpeed(spd);
                    }}
                    className={`px-1.5 py-0.5 rounded transition-colors ${
                      !stormPaused && Math.abs(stormSpeed - spd) < 0.05
                        ? 'bg-amber-500/20 text-amber-200'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Simulated Lightning Strike Telemetry Strip */}
          {showLightning && lightningStats && (
            <div className="rounded-lg border border-yellow-400/30 bg-[#030A18] px-3 py-2 font-mono text-[10px] space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-yellow-200 font-semibold uppercase tracking-wide">
                  <Zap className="w-3 h-3 text-yellow-300" />
                  Lightning Strike Telemetry
                  <span className="px-1 py-0.2 rounded border border-yellow-400/40 bg-yellow-500/15 text-[8px] text-yellow-100">
                    SIM
                  </span>
                </div>
                {onResetLightning && (
                  <button
                    type="button"
                    onClick={() => {
                      playStarkCue('nav');
                      onResetLightning();
                    }}
                    className="text-[9px] text-slate-400 hover:text-cyan-200 transition-colors"
                  >
                    Reset
                  </button>
                )}
              </div>
              <div className="grid grid-cols-4 gap-2 tabular-nums">
                <div className="rounded bg-[#02060D] border border-cyan-500/15 px-2 py-1">
                  <div className="text-[9px] text-slate-400">Strikes/min</div>
                  <div className="text-yellow-200 font-semibold">{lightningStats.strikesPerMin}</div>
                </div>
                <div className="rounded bg-[#02060D] border border-cyan-500/15 px-2 py-1">
                  <div className="text-[9px] text-slate-400">Total</div>
                  <div className="text-slate-100 font-semibold">{lightningStats.totalStrikes}</div>
                </div>
                <div className="rounded bg-[#02060D] border border-cyan-500/15 px-2 py-1">
                  <div className="text-[9px] text-slate-400">Active Cells</div>
                  <div className="text-cyan-200 font-semibold">{lightningStats.activeCells}</div>
                </div>
                <div className="rounded bg-[#02060D] border border-cyan-500/15 px-2 py-1">
                  <div className="text-[9px] text-slate-400">Peak kA</div>
                  <div className="text-amber-300 font-semibold">{lightningStats.peakKa || '--'}</div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right: Current Weather Metrics + Atmospheric Risk Predictor */}
        <div className="xl:col-span-6 flex flex-col gap-3">
          {loading && !forecast ? (
            <div className="flex-1 min-h-[340px] rounded-lg border border-cyan-500/20 bg-[#02060D] flex flex-col items-center justify-center gap-2 text-xs font-mono text-cyan-300">
              <RefreshCw className="w-5 h-5 animate-spin" />
              <span>Acquiring live atmospheric telemetry &amp; forecast...</span>
            </div>
          ) : !forecast ? (
            <div className="flex-1 min-h-[340px] rounded-lg border border-dashed border-cyan-500/20 bg-[#02060D] flex items-center justify-center text-xs text-slate-400">
              Click anywhere on the satellite map or select a sector node to load live forecasting.
            </div>
          ) : (
            <>
              {/* Current (or Time-Lapse Replayed) Hero Telemetry Card */}
              <div className="rounded-lg border border-cyan-500/25 bg-[#02060D] p-4 space-y-3">
                {replayedPoint && (
                  <div className="rounded-md border border-amber-400/40 bg-amber-500/12 px-2.5 py-1 flex items-center justify-between text-[10px] font-mono text-amber-200">
                    <span>TIME-LAPSE SNAPSHOT ({replayedPoint.hourLabel})</span>
                    <span>
                      {replayedPoint.condition}
                      {typeof replayedPoint.usAqi === 'number'
                        ? ` · AQI ${replayedPoint.usAqi}`
                        : ''}
                    </span>
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-xl border border-cyan-500/25 bg-[#031020] flex items-center justify-center">
                      <WeatherGlyph
                        code={replayedPoint ? replayedPoint.weatherCode : forecast.current.weatherCode}
                        className="w-7 h-7 text-amber-300"
                      />
                    </div>
                    <div>
                      <div className="flex items-baseline gap-2">
                        <span className="text-3xl font-mono font-semibold tabular-nums text-slate-100">
                          {replayedPoint ? replayedPoint.tempC : forecast.current.tempC}°C
                        </span>
                        <span className="text-xs font-mono text-slate-400">
                          Feels {replayedPoint ? replayedPoint.feelsLikeC : forecast.current.feelsLikeC}°
                        </span>
                      </div>
                      <div className="text-xs text-cyan-200 font-medium flex items-center gap-2 flex-wrap">
                        <span>{replayedPoint ? replayedPoint.condition : forecast.current.condition}</span>
                        {(() => {
                          const stormTier = classifyStormIntensity(
                            replayedPoint ? replayedPoint.precipMm : forecast.current.precipMm,
                            replayedPoint ? replayedPoint.weatherCode : forecast.current.weatherCode,
                            replayedPoint ? replayedPoint.gustKmh : forecast.current.gustKmh,
                          );
                          return stormTier ? (
                            <span
                              className={`text-[9px] font-mono uppercase px-1.5 py-0.5 rounded border ${stormTier.badge}`}
                            >
                              {stormTier.label}
                            </span>
                          ) : null;
                        })()}
                      </div>
                    </div>
                  </div>

                  {forecast.airQuality && (() => {
                    const displayAqi = replayedPoint?.usAqi ?? forecast.airQuality.usAqi;
                    const displayPm25 = replayedPoint?.pm25 ?? forecast.airQuality.pm25;
                    const tone = getAqiTone(displayAqi);
                    return (
                      <div className="rounded-lg border border-cyan-500/20 bg-[#031020] px-3 py-2 text-right font-mono">
                        <div className="text-[9px] uppercase text-slate-400">
                          {replayedPoint ? `US AQI (${replayedPoint.hourLabel})` : 'Air Quality (US AQI)'}
                        </div>
                        <div className={`text-sm font-semibold tabular-nums ${tone.text}`}>
                          {displayAqi} · {replayedPoint ? 'Replay' : forecast.airQuality.label}
                        </div>
                        <div className="text-[9px] text-slate-400">
                          PM2.5 {displayPm25} µg/m³ · Dom: {forecast.airQuality.dominantPollutant}
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* Live Metric Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
                  <div className="hud-tile rounded-md px-2.5 py-2 space-y-0.5">
                    <div className="text-[9px] text-slate-400 flex items-center gap-1 uppercase">
                      <Droplets className="w-3 h-3 text-cyan-400" />
                      Humidity
                    </div>
                    <div className="text-slate-100 font-semibold">
                      {forecast.current.humidityPercent}%
                    </div>
                  </div>

                  <div className="hud-tile rounded-md px-2.5 py-2 space-y-0.5">
                    <div className="text-[9px] text-slate-400 flex items-center gap-1 uppercase">
                      <Wind className="w-3 h-3 text-emerald-400" />
                      Wind / Gust
                    </div>
                    <div className="text-slate-100 font-semibold">
                      {forecast.current.windKmh}/{forecast.current.gustKmh} km/h
                    </div>
                  </div>

                  <div className="hud-tile rounded-md px-2.5 py-2 space-y-0.5">
                    <div className="text-[9px] text-slate-400 flex items-center gap-1 uppercase">
                      <Gauge className="w-3 h-3 text-amber-300" />
                      Pressure
                    </div>
                    <div className="text-slate-100 font-semibold inline-flex items-center gap-1">
                      {forecast.current.pressureHpa} hPa
                      {forecast.predictor.pressureTrend === 'rising' ? (
                        <TrendingUp className="w-3 h-3 text-emerald-300" />
                      ) : forecast.predictor.pressureTrend === 'falling' ? (
                        <TrendingDown className="w-3 h-3 text-rose-300" />
                      ) : null}
                    </div>
                  </div>

                  <div className="hud-tile rounded-md px-2.5 py-2 space-y-0.5">
                    <div className="text-[9px] text-slate-400 flex items-center gap-1 uppercase">
                      <Cloud className="w-3 h-3 text-sky-300" />
                      Cloud / UV
                    </div>
                    <div className="text-slate-100 font-semibold">
                      {forecast.current.cloudCoverPercent}% · UV {forecast.current.uvIndex}
                    </div>
                  </div>
                </div>
              </div>

              {/* Atmospheric Predictor Engine Card */}
              <div className={`rounded-lg border p-3.5 space-y-2.5 flex-1 ${riskMeta.panel}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <RiskIcon className={`w-4 h-4 shrink-0 ${riskMeta.text}`} />
                    <h3 className={`text-xs font-display font-semibold uppercase tracking-wide ${riskMeta.text}`}>
                      {forecast.predictor.headline}
                    </h3>
                  </div>
                  <span className="text-[10px] font-mono text-slate-400 whitespace-nowrap">
                    24h Predictor
                  </span>
                </div>

                <p className="text-xs text-slate-200 leading-relaxed">
                  {forecast.predictor.summary}
                </p>

                <div className="grid grid-cols-3 gap-2 text-[10px] font-mono">
                  <div className="rounded bg-[#02060D]/80 border border-cyan-500/15 px-2.5 py-1.5">
                    <div className="text-slate-400">Next Rain</div>
                    <div className="text-cyan-200 truncate">
                      {forecast.predictor.nextRainWindow || 'None (24h)'}
                    </div>
                  </div>
                  <div className="rounded bg-[#02060D]/80 border border-cyan-500/15 px-2.5 py-1.5">
                    <div className="text-slate-400">6h Pressure</div>
                    <div
                      className={
                        forecast.predictor.pressureTrend === 'falling'
                          ? 'text-amber-300'
                          : forecast.predictor.pressureTrend === 'rising'
                            ? 'text-emerald-300'
                            : 'text-slate-200'
                      }
                    >
                      {forecast.predictor.pressureDeltaHpa > 0
                        ? `+${forecast.predictor.pressureDeltaHpa}`
                        : forecast.predictor.pressureDeltaHpa}{' '}
                      hPa
                    </div>
                  </div>
                  <div className="rounded bg-[#02060D]/80 border border-cyan-500/15 px-2.5 py-1.5">
                    <div className="text-slate-400">Peak Gust</div>
                    <div className="text-slate-100">{forecast.predictor.peakWindKmh} km/h</div>
                  </div>
                </div>

                <ul className="space-y-1 text-[11px] text-slate-300">
                  {forecast.predictor.advisories.map((adv, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className={`mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ${riskMeta.text} bg-current`} />
                      <span>{adv}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Automated Meteorological Severity Warnings & Storm Track Projections */}
      {((synopticData && synopticData.alerts.length > 0) || synopticLoading) && (
        <div className="rounded-lg border border-cyan-500/25 bg-[#02060D] p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-display font-semibold tracking-wider uppercase text-amber-200 flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
              Automated Meteorological Severity Warnings &amp; Storm Tracks
            </h3>
            {synopticData && (
              <span className="text-[10px] font-mono text-slate-400">
                Global MSL Range: {synopticData.minPressureHpa}–{synopticData.maxPressureHpa} hPa ·
                Peak Gust {synopticData.maxGustKmh} km/h
              </span>
            )}
          </div>

          {synopticLoading && !synopticData ? (
            <div className="h-16 rounded-md border border-cyan-500/15 bg-[#031020] animate-pulse" />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2">
              {(synopticData?.alerts || []).slice(0, 8).map((alert) => {
                const meta = SEVERITY_META[alert.severity];
                const lastPt = alert.trackProjection[alert.trackProjection.length - 1];
                return (
                  <button
                    key={alert.id}
                    type="button"
                    onClick={() => {
                      playStarkCue('pulse');
                      onSelectCoords(alert.lat, alert.lon, `${alert.region} (${alert.pressureHpa} hPa)`);
                      setZoom(4);
                    }}
                    className={`text-left rounded-lg border p-2.5 space-y-1.5 font-mono transition-colors hover:brightness-110 ${meta.border} ${meta.bg}`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className={`text-[9px] font-semibold uppercase px-1.5 py-0.5 rounded border ${meta.badge}`}>
                        {meta.label}
                      </span>
                      <span className="text-[10px] text-slate-300 truncate">{alert.region}</span>
                    </div>
                    <div className="text-[11px] font-medium text-slate-100 leading-snug line-clamp-1">
                      {alert.title}
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-slate-300 tabular-nums">
                      <span>{alert.pressureHpa} hPa ({alert.pressureDelta12h > 0 ? '+' : ''}{alert.pressureDelta12h})</span>
                      <span>{alert.gustKmh} km/h</span>
                    </div>
                    {lastPt && (
                      <div className="text-[9px] text-slate-400 pt-1 border-t border-cyan-500/15 flex items-center justify-between">
                        <span>+24h Track: {lastPt.pressureHpa} hPa</span>
                        <span>{lastPt.maxWindKmh} km/h</span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 24-Hour Weather & Rain Predictor Recharts Graph */}
      {forecast && forecast.hourly.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-200">
              24-Hour Real-Time Forecast Predictor
            </h3>
            <div className="flex items-center gap-3">
              <div className="hidden sm:flex items-center gap-3 text-[10px] font-mono">
                {chartMode === 'temp_rain' ? (
                  <>
                    <span className="inline-flex items-center gap-1 text-amber-300">
                      <span className="w-2.5 h-0.5 bg-amber-300 inline-block" /> Temp °C
                    </span>
                    <span className="inline-flex items-center gap-1 text-cyan-300">
                      <span className="w-2 h-2 rounded-xs bg-cyan-400/70 inline-block" /> Rain %
                    </span>
                  </>
                ) : chartMode === 'wind_cloud' ? (
                  <>
                    <span className="inline-flex items-center gap-1 text-emerald-300">
                      <span className="w-2.5 h-2 rounded-xs bg-emerald-400/60 inline-block" /> Wind km/h
                    </span>
                    <span className="inline-flex items-center gap-1 text-cyan-300">
                      <span className="w-2.5 h-0.5 bg-cyan-400 inline-block" /> Cloud %
                    </span>
                  </>
                ) : (
                  <>
                    <span className="inline-flex items-center gap-1 text-rose-300">
                      <span className="w-2.5 h-2 rounded-xs bg-rose-400/60 inline-block" /> PM2.5 µg/m³
                    </span>
                    <span className="inline-flex items-center gap-1 text-amber-300">
                      <span className="w-2.5 h-0.5 bg-amber-300 inline-block" /> US AQI
                    </span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#02060D] border border-cyan-500/20">
                {(
                  [
                    { id: 'temp_rain', label: 'Temp & Rain' },
                    { id: 'wind_cloud', label: 'Wind & Cloud' },
                    { id: 'aqi_pm25', label: 'AQI & PM2.5' },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => {
                      playStarkCue('nav');
                      setChartMode(mode.id);
                    }}
                    className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                      chartMode === mode.id
                        ? 'bg-cyan-500/20 text-cyan-200'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="w-full h-[210px] rounded-lg border border-cyan-500/20 bg-[#02060D] p-2">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              {chartMode === 'temp_rain' ? (
                <ComposedChart data={forecast.hourly} margin={{ top: 10, right: 8, left: -8, bottom: 2 }}>
                  <defs>
                    <linearGradient id="weatherTempFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#fbbf24" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#fbbf24" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="rgba(56, 189, 248, 0.1)" vertical={false} />
                  <XAxis
                    dataKey="hourLabel"
                    interval={2}
                    tick={{ fill: '#94a3b8', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                    axisLine={{ stroke: 'rgba(56, 189, 248, 0.22)' }}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="temp"
                    tick={{ fill: '#fcd34d', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                    axisLine={{ stroke: 'rgba(251, 191, 36, 0.22)' }}
                    tickLine={false}
                    tickFormatter={(v: number) => `${v}°`}
                    width={40}
                  />
                  <YAxis
                    yAxisId="rain"
                    orientation="right"
                    domain={[0, 100]}
                    ticks={[0, 50, 100]}
                    tick={{ fill: '#67e8f9', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                    axisLine={{ stroke: 'rgba(34, 211, 238, 0.22)' }}
                    tickLine={false}
                    tickFormatter={(v: number) => `${v}%`}
                    width={40}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(34, 211, 238, 0.06)' }}
                    content={(props) => (
                      <HourlyWeatherTooltip
                        active={props.active}
                        payload={props.payload as ReadonlyArray<CustomTooltipPayloadItem>}
                      />
                    )}
                  />
                  <Bar
                    yAxisId="rain"
                    dataKey="precipProb"
                    name="Rain Chance"
                    maxBarSize={18}
                    radius={[2, 2, 0, 0]}
                  >
                    {forecast.hourly.map((pt, idx) => (
                      <Cell
                        key={`precip-bar-${idx}`}
                        fill={hourlyPrecipBarColor(pt.precipProb, pt.precipMm, pt.weatherCode)}
                      />
                    ))}
                  </Bar>
                  <Area
                    yAxisId="temp"
                    type="monotone"
                    dataKey="tempC"
                    name="Temperature"
                    stroke="#fbbf24"
                    strokeWidth={2.2}
                    fill="url(#weatherTempFill)"
                    activeDot={{ r: 4.5, fill: '#fbbf24', stroke: '#02060D', strokeWidth: 2 }}
                  />
                </ComposedChart>
              ) : chartMode === 'wind_cloud' ? (
                <ComposedChart data={forecast.hourly} margin={{ top: 10, right: 8, left: -8, bottom: 2 }}>
                  <defs>
                    <linearGradient id="weatherWindFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#34d399" stopOpacity={0.32} />
                      <stop offset="95%" stopColor="#34d399" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="rgba(56, 189, 248, 0.1)" vertical={false} />
                  <XAxis
                    dataKey="hourLabel"
                    interval={2}
                    tick={{ fill: '#94a3b8', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                    axisLine={{ stroke: 'rgba(56, 189, 248, 0.22)' }}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="wind"
                    tick={{ fill: '#6ee7b7', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                    axisLine={{ stroke: 'rgba(52, 211, 153, 0.22)' }}
                    tickLine={false}
                    tickFormatter={(v: number) => `${v}`}
                    width={36}
                  />
                  <YAxis
                    yAxisId="cloud"
                    orientation="right"
                    domain={[0, 100]}
                    ticks={[0, 50, 100]}
                    tick={{ fill: '#67e8f9', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                    axisLine={{ stroke: 'rgba(34, 211, 238, 0.22)' }}
                    tickLine={false}
                    tickFormatter={(v: number) => `${v}%`}
                    width={40}
                  />
                  <Tooltip
                    cursor={{ stroke: 'rgba(34, 211, 238, 0.28)', strokeDasharray: '3 3' }}
                    content={(props) => (
                      <HourlyWeatherTooltip
                        active={props.active}
                        payload={props.payload as ReadonlyArray<CustomTooltipPayloadItem>}
                      />
                    )}
                  />
                  <Area
                    yAxisId="wind"
                    type="monotone"
                    dataKey="windKmh"
                    name="Wind Speed"
                    stroke="#34d399"
                    strokeWidth={2}
                    fill="url(#weatherWindFill)"
                  />
                  <Line
                    yAxisId="cloud"
                    type="monotone"
                    dataKey="cloudCover"
                    name="Cloud Cover"
                    stroke="#22d3ee"
                    strokeWidth={2}
                    strokeDasharray="4 3"
                    dot={false}
                    activeDot={{ r: 4, fill: '#22d3ee', stroke: '#02060D', strokeWidth: 2 }}
                  />
                </ComposedChart>
              ) : (
                <ComposedChart
                  data={forecast.pastHourly24h || []}
                  margin={{ top: 10, right: 8, left: -8, bottom: 2 }}
                >
                  <defs>
                    <linearGradient id="weatherPm25Fill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#fb7185" stopOpacity={0.38} />
                      <stop offset="95%" stopColor="#fb7185" stopOpacity={0.04} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="rgba(56, 189, 248, 0.1)" vertical={false} />
                  <XAxis
                    dataKey="hourLabel"
                    interval={2}
                    tick={{ fill: '#94a3b8', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                    axisLine={{ stroke: 'rgba(56, 189, 248, 0.22)' }}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="pm"
                    tick={{ fill: '#fda4af', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                    axisLine={{ stroke: 'rgba(251, 113, 133, 0.25)' }}
                    tickLine={false}
                    width={40}
                  />
                  <YAxis
                    yAxisId="aqi"
                    orientation="right"
                    tick={{ fill: '#fcd34d', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                    axisLine={{ stroke: 'rgba(251, 191, 36, 0.25)' }}
                    tickLine={false}
                    width={42}
                  />
                  <Tooltip
                    cursor={{ stroke: 'rgba(251, 191, 36, 0.3)', strokeDasharray: '3 3' }}
                    content={(props) => {
                      const row = (props.payload as ReadonlyArray<CustomTooltipPayloadItem>)?.[0]?.payload;
                      if (!props.active || !row) return null;
                      return (
                        <div className="rounded-lg border border-cyan-500/35 bg-[#02060D]/95 px-3 py-2 shadow-xl text-xs space-y-1 font-mono min-w-[170px]">
                          <div className="text-cyan-100 border-b border-cyan-500/15 pb-1">
                            {row.hourLabel} (Past 24h)
                          </div>
                          <div className="flex justify-between gap-4">
                            <span className="text-amber-300">US AQI</span>
                            <span className="text-slate-100">{row.usAqi ?? '--'}</span>
                          </div>
                          <div className="flex justify-between gap-4">
                            <span className="text-rose-300">PM2.5</span>
                            <span className="text-slate-100">{row.pm25 ?? '--'} µg/m³</span>
                          </div>
                          <div className="flex justify-between gap-4">
                            <span className="text-slate-400">PM10</span>
                            <span className="text-slate-200">{row.pm10 ?? '--'} µg/m³</span>
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Area
                    yAxisId="pm"
                    type="monotone"
                    dataKey="pm25"
                    name="PM2.5"
                    stroke="#fb7185"
                    strokeWidth={2}
                    fill="url(#weatherPm25Fill)"
                  />
                  <Line
                    yAxisId="aqi"
                    type="monotone"
                    dataKey="usAqi"
                    name="US AQI"
                    stroke="#fbbf24"
                    strokeWidth={2.2}
                    dot={false}
                    activeDot={{ r: 4.5, fill: '#fbbf24', stroke: '#02060D', strokeWidth: 2 }}
                  />
                </ComposedChart>
              )}
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Real-Time AQI Pollutant Breakdown & Particulate Matter Telemetry */}
      {forecast?.airQuality && (
        <div className="rounded-lg border border-cyan-500/25 bg-[#02060D] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <h3 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-200 flex items-center gap-2">
                <Wind className="w-3.5 h-3.5 text-cyan-400" />
                Air Quality Pollutant Breakdown &amp; Particulate Matter
              </h3>
              <div className="text-[10px] font-mono text-slate-400">
                {locationLabel} · EU AQI {forecast.airQuality.europeanAqi} · Mineral Dust{' '}
                {forecast.airQuality.dust} µg/m³ · Dominant: {forecast.airQuality.dominantPollutant}
              </div>
            </div>
            <span
              className={`px-2.5 py-1 rounded border text-[11px] font-mono font-semibold uppercase ${getAqiTone(forecast.airQuality.usAqi).badge}`}
            >
              US AQI {forecast.airQuality.usAqi} · {forecast.airQuality.label}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {(
              [
                { label: 'PM2.5', sub: 'Fine Part.', value: forecast.airQuality.pm25, unit: 'µg/m³', max: 150, color: 'bg-rose-400' },
                { label: 'PM10', sub: 'Coarse Part.', value: forecast.airQuality.pm10, unit: 'µg/m³', max: 250, color: 'bg-amber-400' },
                { label: 'O₃', sub: 'Ozone', value: forecast.airQuality.o3, unit: 'µg/m³', max: 200, color: 'bg-cyan-400' },
                { label: 'NO₂', sub: 'Nitrogen Ox.', value: forecast.airQuality.no2, unit: 'µg/m³', max: 120, color: 'bg-purple-400' },
                { label: 'SO₂', sub: 'Sulphur Ox.', value: forecast.airQuality.so2, unit: 'µg/m³', max: 100, color: 'bg-sky-400' },
                { label: 'CO', sub: 'Carbon Monox.', value: forecast.airQuality.co, unit: 'µg/m³', max: 4000, color: 'bg-emerald-400' },
              ] as const
            ).map((pollutant) => {
              const pct = Math.max(4, Math.min(100, Math.round((pollutant.value / pollutant.max) * 100)));
              const isDom = forecast.airQuality?.dominantPollutant === pollutant.label;
              return (
                <div
                  key={pollutant.label}
                  className={`rounded-md border p-2.5 space-y-1.5 font-mono ${
                    isDom
                      ? 'border-amber-400/55 bg-amber-500/[0.06]'
                      : 'border-cyan-500/15 bg-[#031020]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold text-slate-100">{pollutant.label}</span>
                    {isDom && <span className="text-[8px] uppercase text-amber-300">Peak</span>}
                  </div>
                  <div className="text-sm font-semibold tabular-nums text-cyan-100">
                    {pollutant.value}
                    <span className="text-[9px] text-slate-400 ml-0.5">{pollutant.unit}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${pollutant.color}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="text-[9px] text-slate-400 truncate">{pollutant.sub}</div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Global Cities Live AQI & Particulate Matter Telemetry Matrix */}
      {(sortedGlobalAqi.length > 0 || globalAqiLoading) && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-200">
              Global Cities Real-Time AQI Telemetry
            </h3>
            <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#02060D] border border-cyan-500/20 text-[10px] font-mono">
              {(
                [
                  { id: 'worst', label: 'Highest AQI' },
                  { id: 'cleanest', label: 'Cleanest' },
                  { id: 'alpha', label: 'A–Z' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    playStarkCue('nav');
                    setAqiSort(opt.id);
                  }}
                  className={`px-2 py-1 rounded transition-colors ${
                    aqiSort === opt.id
                      ? 'bg-cyan-500/20 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {globalAqiLoading && sortedGlobalAqi.length === 0 ? (
            <div className="h-20 rounded-lg border border-cyan-500/15 bg-[#02060D] animate-pulse" />
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-2">
              {sortedGlobalAqi.map((city) => {
                const tone = getAqiTone(city.airQuality.usAqi);
                const isSelected =
                  Math.abs(city.lat - lat) < 0.25 && Math.abs(city.lon - lon) < 0.25;
                return (
                  <button
                    key={city.id}
                    type="button"
                    onClick={() => {
                      playStarkCue('nav');
                      onSelectCoords(city.lat, city.lon, `${city.name}, ${city.country}`);
                    }}
                    className={`text-left rounded-lg border p-2.5 space-y-1.5 transition-colors font-mono ${
                      isSelected
                        ? 'border-amber-400/70 bg-amber-500/[0.08]'
                        : 'border-cyan-500/20 bg-[#02060D] hover:border-cyan-400/45'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] font-semibold text-slate-100 truncate">
                        {city.name}
                      </span>
                      <span className="text-[9px] text-cyan-300 shrink-0">{city.code}</span>
                    </div>
                    <div className="flex items-baseline justify-between gap-1">
                      <span className={`text-base font-semibold tabular-nums ${tone.text}`}>
                        {city.airQuality.usAqi}
                      </span>
                      <span className="text-[9px] uppercase text-slate-400 truncate">
                        {city.airQuality.label}
                      </span>
                    </div>
                    <div className="h-1 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${tone.bar}`}
                        style={{ width: `${Math.max(6, Math.min(100, (city.airQuality.usAqi / 300) * 100))}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[9px] text-slate-400">
                      <span>PM2.5 {city.airQuality.pm25}</span>
                      <span>PM10 {city.airQuality.pm10}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 7-Day Forecast Strip */}
      {forecast && forecast.daily.length > 0 && (
        <div className="space-y-2">
          <div className="text-[11px] font-display font-semibold tracking-wider uppercase text-slate-300">
            7-Day Weather Forecast Outlook
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
            {forecast.daily.map((day) => {
              const span = Math.max(1, weekTempRange.max - weekTempRange.min);
              const leftPct = ((day.tempMinC - weekTempRange.min) / span) * 100;
              const widthPct = Math.max(12, ((day.tempMaxC - day.tempMinC) / span) * 100);
              return (
                <div
                  key={day.date}
                  className="rounded-lg border border-cyan-500/20 bg-[#02060D] p-2.5 flex flex-col justify-between gap-2 text-center"
                >
                  <div className="text-[10px] font-mono text-slate-300 truncate">{day.dayLabel}</div>
                  <div className="flex flex-col items-center gap-1">
                    <WeatherGlyph code={day.weatherCode} className="w-5 h-5 text-cyan-300" />
                    <span className="text-[10px] text-slate-400 truncate max-w-full">
                      {day.condition}
                    </span>
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                      <span className="text-sky-300">{day.tempMinC}°</span>
                      <span className="text-amber-300 font-semibold">{day.tempMaxC}°</span>
                    </div>
                    <div className="relative h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="absolute top-0 bottom-0 rounded-full bg-gradient-to-r from-cyan-400 to-amber-300"
                        style={{
                          left: `${leftPct}%`,
                          width: `${Math.min(100 - leftPct, widthPct)}%`,
                        }}
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-[9px] font-mono text-slate-400 pt-1 border-t border-cyan-500/10">
                    <span className="text-cyan-300">{day.precipProbMax}%</span>
                    <span>{day.windMaxKmh} km/h</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
        </>
      )}
    </section>
  );
}
