import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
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
  Gauge,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Sun,
  TrendingDown,
  TrendingUp,
  Wind,
} from 'lucide-react';
import { authedFetch } from '../lib/apiClient';
import { playStarkCue } from '../lib/starkSound';
import type {
  GlobalCityAqiRecord,
  WeatherForecastResponse,
  WeatherPastHourlyPoint,
  WeatherRiskLevel,
} from '../types/jarvis';

interface CompareCityOption {
  id: string;
  code: string;
  name: string;
  country: string;
  lat: number;
  lon: number;
  label: string;
}

const DEFAULT_COMPARE_CITIES: CompareCityOption[] = [
  { id: 'del', code: 'DEL', name: 'New Delhi', country: 'India', lat: 28.6139, lon: 77.209, label: 'New Delhi, India' },
  { id: 'bom', code: 'BOM', name: 'Mumbai', country: 'India', lat: 19.076, lon: 72.8777, label: 'Mumbai, India' },
  { id: 'blr', code: 'BLR', name: 'Bengaluru', country: 'India', lat: 12.9716, lon: 77.5946, label: 'Bengaluru, India' },
  { id: 'sin', code: 'SIN', name: 'Singapore', country: 'Singapore', lat: 1.3521, lon: 103.8198, label: 'Singapore, Singapore' },
  { id: 'tyo', code: 'TYO', name: 'Tokyo', country: 'Japan', lat: 35.6762, lon: 139.6503, label: 'Tokyo, Japan' },
  { id: 'syd', code: 'SYD', name: 'Sydney', country: 'Australia', lat: -33.8688, lon: 151.2093, label: 'Sydney, Australia' },
  { id: 'dxb', code: 'DXB', name: 'Dubai', country: 'UAE', lat: 25.2048, lon: 55.2708, label: 'Dubai, UAE' },
  { id: 'lon', code: 'LON', name: 'London', country: 'UK', lat: 51.5072, lon: -0.1276, label: 'London, UK' },
  { id: 'zrh', code: 'ZRH', name: 'Zurich', country: 'Switzerland', lat: 47.3769, lon: 8.5417, label: 'Zurich, Switzerland' },
  { id: 'nyc', code: 'NYC', name: 'New York', country: 'USA', lat: 40.7128, lon: -74.006, label: 'New York, USA' },
  { id: 'sfo', code: 'SFO', name: 'San Francisco', country: 'USA', lat: 37.7749, lon: -122.4194, label: 'San Francisco, USA' },
  { id: 'gru', code: 'GRU', name: 'São Paulo', country: 'Brazil', lat: -23.5505, lon: -46.6333, label: 'São Paulo, Brazil' },
];

type CompareChartMetric = 'temp' | 'rain' | 'wind' | 'aqi';

interface WeatherCityComparePanelProps {
  primaryLat: number;
  primaryLon: number;
  primaryLabel: string;
  primaryForecast: WeatherForecastResponse | null;
  globalAqiCities: GlobalCityAqiRecord[];
  replayOffsetHours: number;
  refreshNonce: number;
  emergencyStop: boolean;
  scanningIntel: boolean;
  onLockOnEarth: (lat: number, lon: number, label: string) => void;
  onRunWeatherBrief: (prompt: string) => Promise<void>;
}

function getAqiTone(usAqi: number): { text: string; badge: string } {
  if (usAqi <= 50) {
    return {
      text: 'text-emerald-300',
      badge: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200',
    };
  }
  if (usAqi <= 100) {
    return {
      text: 'text-lime-300',
      badge: 'border-lime-400/40 bg-lime-500/15 text-lime-200',
    };
  }
  if (usAqi <= 150) {
    return {
      text: 'text-amber-300',
      badge: 'border-amber-400/45 bg-amber-500/15 text-amber-200',
    };
  }
  if (usAqi <= 200) {
    return {
      text: 'text-orange-300',
      badge: 'border-orange-400/45 bg-orange-500/15 text-orange-200',
    };
  }
  return {
    text: 'text-rose-300',
    badge: 'border-rose-400/50 bg-rose-500/18 text-rose-200',
  };
}

const RISK_BADGE: Record<WeatherRiskLevel, { badge: string; text: string; icon: typeof ShieldCheck }> = {
  nominal: {
    badge: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200',
    text: 'text-emerald-300',
    icon: ShieldCheck,
  },
  advisory: {
    badge: 'border-cyan-400/45 bg-cyan-500/15 text-cyan-200',
    text: 'text-cyan-300',
    icon: CloudSun,
  },
  watch: {
    badge: 'border-amber-400/45 bg-amber-500/15 text-amber-200',
    text: 'text-amber-300',
    icon: AlertTriangle,
  },
  warning: {
    badge: 'border-rose-400/50 bg-rose-500/18 text-rose-200',
    text: 'text-rose-300',
    icon: AlertTriangle,
  },
};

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

function getReplayedPoint(
  forecast: WeatherForecastResponse | null,
  replayOffsetHours: number,
): WeatherPastHourlyPoint | null {
  const past = forecast?.pastHourly24h || [];
  if (replayOffsetHours >= -0.25 || past.length === 0) return null;
  const hoursAgo = Math.min(past.length - 1, Math.max(0, Math.round(-replayOffsetHours)));
  return past[past.length - 1 - hoursAgo] || null;
}

function coordsMatch(aLat: number, aLon: number, bLat: number, bLon: number): boolean {
  return Math.abs(aLat - bLat) < 0.08 && Math.abs(aLon - bLon) < 0.08;
}

function formatDelta(diff: number, unit = '', decimals = 1): string {
  const rounded = Number(diff.toFixed(decimals));
  if (rounded === 0) return `0${unit}`;
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${rounded}${unit}`;
}

function shortCityName(label: string): string {
  return label.split(',')[0]?.trim() || label;
}

interface CompareSlotState {
  lat: number;
  lon: number;
  label: string;
}

interface CompareTooltipItem {
  name?: string;
  value?: number;
  color?: string;
  payload?: { label: string; a: number | null; b: number | null };
}

function CompareChartTooltip({
  active,
  payload,
  labelA,
  labelB,
  unit,
  suffix,
}: {
  active?: boolean;
  payload?: ReadonlyArray<CompareTooltipItem>;
  labelA: string;
  labelB: string;
  unit: string;
  suffix?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;
  return (
    <div className="rounded-lg border border-cyan-500/35 bg-[#02060D]/95 px-3 py-2 shadow-xl text-xs font-mono space-y-1 min-w-[180px]">
      <div className="text-cyan-100 border-b border-cyan-500/15 pb-1">
        {row.label}
        {suffix ? ` ${suffix}` : ''}
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-cyan-300 truncate max-w-[110px]">{labelA}</span>
        <span className="text-slate-100 tabular-nums">
          {row.a !== null && row.a !== undefined ? `${row.a}${unit}` : '--'}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-amber-300 truncate max-w-[110px]">{labelB}</span>
        <span className="text-slate-100 tabular-nums">
          {row.b !== null && row.b !== undefined ? `${row.b}${unit}` : '--'}
        </span>
      </div>
    </div>
  );
}

export function WeatherCityComparePanel({
  primaryLat,
  primaryLon,
  primaryLabel,
  primaryForecast,
  globalAqiCities,
  replayOffsetHours,
  refreshNonce,
  emergencyStop,
  scanningIntel,
  onLockOnEarth,
  onRunWeatherBrief,
}: WeatherCityComparePanelProps) {
  const cityOptions = useMemo<CompareCityOption[]>(() => {
    if (globalAqiCities.length > 0) {
      return globalAqiCities.map((c) => ({
        id: c.id,
        code: c.code,
        name: c.name,
        country: c.country,
        lat: c.lat,
        lon: c.lon,
        label: `${c.name}, ${c.country}`,
      }));
    }
    return DEFAULT_COMPARE_CITIES;
  }, [globalAqiCities]);

  const [slotA, setSlotA] = useState<CompareSlotState>({
    lat: primaryLat,
    lon: primaryLon,
    label: primaryLabel,
  });

  const [slotB, setSlotB] = useState<CompareSlotState>(() => {
    const fallback =
      DEFAULT_COMPARE_CITIES.find((c) => !coordsMatch(c.lat, c.lon, primaryLat, primaryLon) && c.id === 'tyo') ||
      DEFAULT_COMPARE_CITIES.find((c) => !coordsMatch(c.lat, c.lon, primaryLat, primaryLon)) ||
      DEFAULT_COMPARE_CITIES[0];
    return { lat: fallback.lat, lon: fallback.lon, label: fallback.label };
  });

  const [forecastA, setForecastA] = useState<WeatherForecastResponse | null>(primaryForecast);
  const [forecastB, setForecastB] = useState<WeatherForecastResponse | null>(null);
  const [loadingA, setLoadingA] = useState(false);
  const [loadingB, setLoadingB] = useState(false);
  const [errorA, setErrorA] = useState('');
  const [errorB, setErrorB] = useState('');
  const [metricMode, setMetricMode] = useState<CompareChartMetric>('temp');

  // Keep Slot A reusing the already-fetched primaryForecast when coordinates match
  useEffect(() => {
    if (primaryForecast && coordsMatch(slotA.lat, slotA.lon, primaryLat, primaryLon)) {
      setForecastA(primaryForecast);
      setErrorA('');
    }
  }, [primaryForecast, primaryLat, primaryLon, slotA.lat, slotA.lon]);

  // Keep Slot B reusing primaryForecast if user swapped primary into Slot B
  useEffect(() => {
    if (primaryForecast && coordsMatch(slotB.lat, slotB.lon, primaryLat, primaryLon)) {
      setForecastB(primaryForecast);
      setErrorB('');
    }
  }, [primaryForecast, primaryLat, primaryLon, slotB.lat, slotB.lon]);

  const fetchCityForecast = async (
    slot: CompareSlotState,
    which: 'A' | 'B',
    forceRefresh = false,
  ) => {
    if (which === 'A') {
      setLoadingA(true);
      setErrorA('');
    } else {
      setLoadingB(true);
      setErrorB('');
    }
    try {
      const qs = new URLSearchParams({
        lat: String(slot.lat),
        lon: String(slot.lon),
        label: slot.label,
        ...(forceRefresh ? { refresh: 'true' } : {}),
      });
      const res = await authedFetch<WeatherForecastResponse>(
        `/api/world-radar/weather?${qs.toString()}`,
      );
      if (which === 'A') setForecastA(res);
      else setForecastB(res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to fetch city weather.';
      if (which === 'A') setErrorA(msg);
      else setErrorB(msg);
    } finally {
      if (which === 'A') setLoadingA(false);
      else setLoadingB(false);
    }
  };

  useEffect(() => {
    if (!forceSkipPrimary(slotA, primaryLat, primaryLon, primaryForecast)) {
      void fetchCityForecast(slotA, 'A', false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slotA.lat, slotA.lon, slotA.label]);

  useEffect(() => {
    if (!forceSkipPrimary(slotB, primaryLat, primaryLon, primaryForecast)) {
      void fetchCityForecast(slotB, 'B', false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slotB.lat, slotB.lon, slotB.label]);

  // Trigger refresh when parent header Refresh Live is clicked
  useEffect(() => {
    if (refreshNonce === 0) return;
    void fetchCityForecast(slotA, 'A', true);
    void fetchCityForecast(slotB, 'B', true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshNonce]);

  const handleSwap = () => {
    playStarkCue('nav');
    const prevA = slotA;
    const prevB = slotB;
    const prevForecastA = forecastA;
    const prevForecastB = forecastB;
    setSlotA(prevB);
    setSlotB(prevA);
    setForecastA(prevForecastB);
    setForecastB(prevForecastA);
    setErrorA('');
    setErrorB('');
  };

  const handleSelectOption = (which: 'A' | 'B', optionId: string) => {
    playStarkCue('nav');
    if (optionId === '__map_target__') {
      const next = { lat: primaryLat, lon: primaryLon, label: primaryLabel };
      if (which === 'A') setSlotA(next);
      else setSlotB(next);
      return;
    }
    const found = cityOptions.find((c) => c.id === optionId);
    if (!found) return;
    const next = { lat: found.lat, lon: found.lon, label: found.label };
    if (which === 'A') setSlotA(next);
    else setSlotB(next);
  };

  const selectedOptionValue = (slot: CompareSlotState): string => {
    const match = cityOptions.find((c) => coordsMatch(c.lat, c.lon, slot.lat, slot.lon));
    if (match) return match.id;
    if (coordsMatch(primaryLat, primaryLon, slot.lat, slot.lon)) return '__map_target__';
    return '__custom__';
  };

  const nameA = shortCityName(slotA.label);
  const nameB = shortCityName(slotB.label);

  const replayedA = useMemo(
    () => getReplayedPoint(forecastA, replayOffsetHours),
    [forecastA, replayOffsetHours],
  );
  const replayedB = useMemo(
    () => getReplayedPoint(forecastB, replayOffsetHours),
    [forecastB, replayOffsetHours],
  );

  // Build synchronized comparison chart series
  const chartSeries = useMemo(() => {
    if (metricMode === 'aqi') {
      const pastA = forecastA?.pastHourly24h || [];
      const pastB = forecastB?.pastHourly24h || [];
      const len = Math.max(pastA.length, pastB.length);
      return Array.from({ length: len }, (_, idx) => ({
        label: pastA[idx]?.hourLabel || pastB[idx]?.hourLabel || `${idx}h`,
        a: typeof pastA[idx]?.usAqi === 'number' ? pastA[idx].usAqi! : null,
        b: typeof pastB[idx]?.usAqi === 'number' ? pastB[idx].usAqi! : null,
      }));
    }

    const hourlyA = forecastA?.hourly || [];
    const hourlyB = forecastB?.hourly || [];
    const len = Math.max(hourlyA.length, hourlyB.length);
    return Array.from({ length: len }, (_, idx) => {
      const rowA = hourlyA[idx];
      const rowB = hourlyB[idx];
      if (metricMode === 'temp') {
        return {
          label: rowA?.hourLabel || rowB?.hourLabel || `+${idx}h`,
          a: rowA ? rowA.tempC : null,
          b: rowB ? rowB.tempC : null,
        };
      }
      if (metricMode === 'rain') {
        return {
          label: rowA?.hourLabel || rowB?.hourLabel || `+${idx}h`,
          a: rowA ? rowA.precipProb : null,
          b: rowB ? rowB.precipProb : null,
        };
      }
      return {
        label: rowA?.hourLabel || rowB?.hourLabel || `+${idx}h`,
        a: rowA ? rowA.windKmh : null,
        b: rowB ? rowB.windKmh : null,
      };
    });
  }, [forecastA, forecastB, metricMode]);

  const metricMeta: Record<
    CompareChartMetric,
    { label: string; unit: string; suffix?: string }
  > = {
    temp: { label: 'Temperature', unit: '°C' },
    rain: { label: 'Rain Probability', unit: '%' },
    wind: { label: 'Wind Speed', unit: ' km/h' },
    aqi: { label: 'Past 24h US AQI', unit: '', suffix: '(Past 24h)' },
  };

  // Head-to-head metric table rows
  const comparisonRows = useMemo(() => {
    if (!forecastA || !forecastB) return [];
    const a = forecastA.current;
    const b = forecastB.current;
    const aqiA = forecastA.airQuality;
    const aqiB = forecastB.airQuality;

    const rows: Array<{
      id: string;
      label: string;
      valA: string;
      valB: string;
      delta: string;
      edge: 'a' | 'b' | 'tie';
      note?: string;
    }> = [
      {
        id: 'temp',
        label: 'Temperature',
        valA: `${replayedA ? replayedA.tempC : a.tempC}°C`,
        valB: `${replayedB ? replayedB.tempC : b.tempC}°C`,
        delta: formatDelta((replayedA ? replayedA.tempC : a.tempC) - (replayedB ? replayedB.tempC : b.tempC), '°C'),
        edge:
          (replayedA ? replayedA.tempC : a.tempC) < (replayedB ? replayedB.tempC : b.tempC)
            ? 'a'
            : (replayedA ? replayedA.tempC : a.tempC) > (replayedB ? replayedB.tempC : b.tempC)
              ? 'b'
              : 'tie',
        note: 'Cooler',
      },
      {
        id: 'feels',
        label: 'Feels Like',
        valA: `${replayedA ? replayedA.feelsLikeC : a.feelsLikeC}°C`,
        valB: `${replayedB ? replayedB.feelsLikeC : b.feelsLikeC}°C`,
        delta: formatDelta(
          (replayedA ? replayedA.feelsLikeC : a.feelsLikeC) -
            (replayedB ? replayedB.feelsLikeC : b.feelsLikeC),
          '°C',
        ),
        edge: 'tie',
      },
      {
        id: 'humidity',
        label: 'Humidity',
        valA: `${replayedA ? replayedA.humidity : a.humidityPercent}%`,
        valB: `${replayedB ? replayedB.humidity : b.humidityPercent}%`,
        delta: formatDelta(
          (replayedA ? replayedA.humidity : a.humidityPercent) -
            (replayedB ? replayedB.humidity : b.humidityPercent),
          '%',
          0,
        ),
        edge: 'tie',
      },
      {
        id: 'wind',
        label: 'Wind / Gust',
        valA: `${replayedA ? replayedA.windKmh : a.windKmh} / ${replayedA ? replayedA.gustKmh : a.gustKmh} km/h`,
        valB: `${replayedB ? replayedB.windKmh : b.windKmh} / ${replayedB ? replayedB.gustKmh : b.gustKmh} km/h`,
        delta: formatDelta(
          (replayedA ? replayedA.windKmh : a.windKmh) - (replayedB ? replayedB.windKmh : b.windKmh),
          ' km/h',
          0,
        ),
        edge:
          (replayedA ? replayedA.windKmh : a.windKmh) < (replayedB ? replayedB.windKmh : b.windKmh)
            ? 'a'
            : (replayedA ? replayedA.windKmh : a.windKmh) > (replayedB ? replayedB.windKmh : b.windKmh)
              ? 'b'
              : 'tie',
        note: 'Calmer',
      },
      {
        id: 'pressure',
        label: 'Pressure (6h Δ)',
        valA: `${replayedA ? replayedA.pressureHpa : a.pressureHpa} hPa (${forecastA.predictor.pressureDeltaHpa > 0 ? '+' : ''}${forecastA.predictor.pressureDeltaHpa})`,
        valB: `${replayedB ? replayedB.pressureHpa : b.pressureHpa} hPa (${forecastB.predictor.pressureDeltaHpa > 0 ? '+' : ''}${forecastB.predictor.pressureDeltaHpa})`,
        delta: formatDelta(
          (replayedA ? replayedA.pressureHpa : a.pressureHpa) -
            (replayedB ? replayedB.pressureHpa : b.pressureHpa),
          ' hPa',
          0,
        ),
        edge: 'tie',
      },
      {
        id: 'cloud_uv',
        label: 'Cloud Cover / UV',
        valA: `${a.cloudCoverPercent}% · UV ${a.uvIndex}`,
        valB: `${b.cloudCoverPercent}% · UV ${b.uvIndex}`,
        delta: formatDelta(a.cloudCoverPercent - b.cloudCoverPercent, '%', 0),
        edge: 'tie',
      },
    ];

    if (aqiA && aqiB) {
      const dispAqiA = replayedA?.usAqi ?? aqiA.usAqi;
      const dispAqiB = replayedB?.usAqi ?? aqiB.usAqi;
      const dispPm25A = replayedA?.pm25 ?? aqiA.pm25;
      const dispPm25B = replayedB?.pm25 ?? aqiB.pm25;
      const dispPm10A = replayedA?.pm10 ?? aqiA.pm10;
      const dispPm10B = replayedB?.pm10 ?? aqiB.pm10;

      rows.push(
        {
          id: 'us_aqi',
          label: 'US AQI',
          valA: `${dispAqiA} (${replayedA ? 'Replay' : aqiA.label})`,
          valB: `${dispAqiB} (${replayedB ? 'Replay' : aqiB.label})`,
          delta: formatDelta(dispAqiA - dispAqiB, '', 0),
          edge: dispAqiA < dispAqiB ? 'a' : dispAqiA > dispAqiB ? 'b' : 'tie',
          note: 'Cleaner',
        },
        {
          id: 'eu_aqi',
          label: 'EU AQI',
          valA: `${aqiA.europeanAqi}`,
          valB: `${aqiB.europeanAqi}`,
          delta: formatDelta(aqiA.europeanAqi - aqiB.europeanAqi, '', 0),
          edge: aqiA.europeanAqi < aqiB.europeanAqi ? 'a' : aqiA.europeanAqi > aqiB.europeanAqi ? 'b' : 'tie',
        },
        {
          id: 'pm25',
          label: 'PM2.5',
          valA: `${dispPm25A} µg/m³`,
          valB: `${dispPm25B} µg/m³`,
          delta: formatDelta(dispPm25A - dispPm25B, ' µg/m³'),
          edge: dispPm25A < dispPm25B ? 'a' : dispPm25A > dispPm25B ? 'b' : 'tie',
        },
        {
          id: 'pm10',
          label: 'PM10',
          valA: `${dispPm10A} µg/m³`,
          valB: `${dispPm10B} µg/m³`,
          delta: formatDelta(dispPm10A - dispPm10B, ' µg/m³'),
          edge: dispPm10A < dispPm10B ? 'a' : dispPm10A > dispPm10B ? 'b' : 'tie',
        },
        {
          id: 'o3_no2',
          label: 'O₃ / NO₂',
          valA: `${aqiA.o3} / ${aqiA.no2} µg/m³`,
          valB: `${aqiB.o3} / ${aqiB.no2} µg/m³`,
          delta: formatDelta(aqiA.o3 - aqiB.o3, ' O₃', 0),
          edge: 'tie',
        },
        {
          id: 'so2_co',
          label: 'SO₂ / CO',
          valA: `${aqiA.so2} / ${aqiA.co} µg/m³`,
          valB: `${aqiB.so2} / ${aqiB.co} µg/m³`,
          delta: formatDelta(aqiA.co - aqiB.co, ' CO', 0),
          edge: 'tie',
        },
        {
          id: 'dust',
          label: 'Mineral Dust',
          valA: `${aqiA.dust} µg/m³`,
          valB: `${aqiB.dust} µg/m³`,
          delta: formatDelta(aqiA.dust - aqiB.dust, ' µg/m³'),
          edge: aqiA.dust < aqiB.dust ? 'a' : aqiA.dust > aqiB.dust ? 'b' : 'tie',
        },
      );
    }

    return rows;
  }, [forecastA, forecastB, replayedA, replayedB]);

  const weekRange = useMemo(() => {
    const allDays = [...(forecastA?.daily || []), ...(forecastB?.daily || [])];
    if (allDays.length === 0) return { min: 0, max: 40 };
    return {
      min: Math.min(...allDays.map((d) => d.tempMinC)),
      max: Math.max(...allDays.map((d) => d.tempMaxC)),
    };
  }, [forecastA?.daily, forecastB?.daily]);

  const renderCityCard = (
    which: 'A' | 'B',
    slot: CompareSlotState,
    data: WeatherForecastResponse | null,
    isLoading: boolean,
    err: string,
    replayed: WeatherPastHourlyPoint | null,
  ) => {
    const isA = which === 'A';
    const borderAccent = isA ? 'border-cyan-400/45' : 'border-amber-400/45';
    const badgeAccent = isA
      ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-200'
      : 'border-amber-400/50 bg-amber-500/20 text-amber-200';
    const titleColor = isA ? 'text-cyan-200' : 'text-amber-200';
    const risk = data ? RISK_BADGE[data.predictor.riskLevel] : null;
    const RiskIcon = risk?.icon || ShieldCheck;

    return (
      <div className={`rounded-lg border ${borderAccent} bg-[#02060D] p-4 flex flex-col gap-3`}>
        {/* Card Header */}
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded border ${badgeAccent}`}>
                City {which}
              </span>
              <h3 className={`text-sm font-display font-semibold uppercase tracking-wide truncate ${titleColor}`}>
                {slot.label}
              </h3>
              {data && risk && (
                <span className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded border ${risk.badge}`}>
                  {data.predictor.riskLevel}
                </span>
              )}
            </div>
            <div className="text-[10px] font-mono tabular-nums text-slate-400">
              {slot.lat.toFixed(2)}°, {slot.lon.toFixed(2)}°
              {data ? ` · ${data.timezone}` : ''}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              playStarkCue('nav');
              onLockOnEarth(slot.lat, slot.lon, slot.label);
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-cyan-500/25 bg-[#031020] text-[10px] font-mono text-slate-200 hover:border-cyan-400/55 hover:text-cyan-200 shrink-0"
          >
            <Crosshair className="w-3 h-3" />
            Lock Radar
          </button>
        </div>

        {replayed && (
          <div className="rounded border border-amber-400/40 bg-amber-500/10 px-2.5 py-1 text-[10px] font-mono text-amber-200 flex items-center justify-between">
            <span>REPLAY ({replayed.hourLabel})</span>
            <span>
              {replayed.condition}
              {typeof replayed.usAqi === 'number' ? ` · AQI ${replayed.usAqi}` : ''}
            </span>
          </div>
        )}

        {err && (
          <div className="rounded border border-red-500/35 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-200">
            {err}
          </div>
        )}

        {isLoading && !data ? (
          <div className="h-[146px] flex flex-col items-center justify-center gap-2 text-xs font-mono text-cyan-300">
            <RefreshCw className="w-4 h-4 animate-spin" />
            <span>Loading {shortCityName(slot.label)} telemetry...</span>
          </div>
        ) : !data ? (
          <div className="h-[146px] flex items-center justify-center text-xs text-slate-400">
            Select a city above to inspect live conditions.
          </div>
        ) : (
          <>
            {/* Hero Temp + AQI */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-lg border border-cyan-500/25 bg-[#031020] flex items-center justify-center">
                  <WeatherGlyph
                    code={replayed ? replayed.weatherCode : data.current.weatherCode}
                    className="w-6 h-6 text-amber-300"
                  />
                </div>
                <div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-mono font-semibold tabular-nums text-slate-100">
                      {replayed ? replayed.tempC : data.current.tempC}°C
                    </span>
                    <span className="text-[11px] font-mono text-slate-400">
                      Feels {replayed ? replayed.feelsLikeC : data.current.feelsLikeC}°
                    </span>
                  </div>
                  <div className="text-xs text-slate-200">
                    {replayed ? replayed.condition : data.current.condition}
                  </div>
                </div>
              </div>

              {data.airQuality && (() => {
                const dispAqi = replayed?.usAqi ?? data.airQuality.usAqi;
                const dispPm25 = replayed?.pm25 ?? data.airQuality.pm25;
                const tone = getAqiTone(dispAqi);
                return (
                  <div className="rounded-md border border-cyan-500/20 bg-[#031020] px-2.5 py-1.5 text-right font-mono">
                    <div className="text-[9px] uppercase text-slate-400">US AQI</div>
                    <div className={`text-sm font-semibold tabular-nums ${tone.text}`}>
                      {dispAqi} · {replayed ? 'Replay' : data.airQuality.label}
                    </div>
                    <div className="text-[9px] text-slate-400">
                      PM2.5 {dispPm25} · {data.airQuality.dominantPollutant}
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Compact Telemetry Row */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px] font-mono tabular-nums">
              <div className="hud-tile rounded px-2 py-1.5 space-y-0.5">
                <div className="text-slate-400 flex items-center gap-1 uppercase text-[9px]">
                  <Droplets className="w-2.5 h-2.5 text-cyan-400" />
                  Humidity
                </div>
                <div className="text-slate-100 font-semibold">{data.current.humidityPercent}%</div>
              </div>
              <div className="hud-tile rounded px-2 py-1.5 space-y-0.5">
                <div className="text-slate-400 flex items-center gap-1 uppercase text-[9px]">
                  <Wind className="w-2.5 h-2.5 text-emerald-400" />
                  Wind
                </div>
                <div className="text-slate-100 font-semibold">
                  {data.current.windKmh}/{data.current.gustKmh} km/h
                </div>
              </div>
              <div className="hud-tile rounded px-2 py-1.5 space-y-0.5">
                <div className="text-slate-400 flex items-center gap-1 uppercase text-[9px]">
                  <Gauge className="w-2.5 h-2.5 text-amber-300" />
                  Pressure
                </div>
                <div className="text-slate-100 font-semibold inline-flex items-center gap-1">
                  {data.current.pressureHpa}
                  {data.predictor.pressureTrend === 'rising' ? (
                    <TrendingUp className="w-2.5 h-2.5 text-emerald-300" />
                  ) : data.predictor.pressureTrend === 'falling' ? (
                    <TrendingDown className="w-2.5 h-2.5 text-rose-300" />
                  ) : null}
                </div>
              </div>
              <div className="hud-tile rounded px-2 py-1.5 space-y-0.5">
                <div className="text-slate-400 flex items-center gap-1 uppercase text-[9px]">
                  <Cloud className="w-2.5 h-2.5 text-sky-300" />
                  Cloud / UV
                </div>
                <div className="text-slate-100 font-semibold">
                  {data.current.cloudCoverPercent}% · {data.current.uvIndex}
                </div>
              </div>
            </div>

            {/* Predictor Insight Line */}
            <div className="rounded-md border border-cyan-500/15 bg-[#031020]/70 px-2.5 py-2 space-y-1">
              <div className={`text-[11px] font-medium flex items-center gap-1.5 ${risk?.text || 'text-cyan-200'}`}>
                <RiskIcon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{data.predictor.headline}</span>
              </div>
              <div className="text-[10px] font-mono text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                <span>Next Rain: {data.predictor.nextRainWindow || 'None (24h)'}</span>
                <span>Peak Gust: {data.predictor.peakWindKmh} km/h</span>
                <span>Peak Temp: {data.predictor.peakTempC}°C</span>
              </div>
            </div>
          </>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* City Picker Control Bar */}
      <div className="rounded-lg border border-cyan-500/25 bg-[#02060D] p-3 flex flex-col lg:flex-row lg:items-center gap-2.5">
        <div className="flex-1 flex items-center gap-2 min-w-0">
          <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded border border-cyan-400/50 bg-cyan-500/15 text-cyan-200 shrink-0">
            A
          </span>
          <select
            aria-label="Select City A for comparison"
            value={selectedOptionValue(slotA)}
            onChange={(e) => handleSelectOption('A', e.target.value)}
            className="flex-1 min-w-0 bg-[#031020] border border-cyan-500/30 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
          >
            <option value="__map_target__">Map Target: {primaryLabel}</option>
            {selectedOptionValue(slotA) === '__custom__' && (
              <option value="__custom__">{slotA.label}</option>
            )}
            {cityOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}, {c.country} ({c.code})
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={handleSwap}
          title="Swap City A and City B"
          aria-label="Swap City A and City B"
          className="self-center inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-400/40 bg-amber-500/12 text-xs font-mono text-amber-200 hover:bg-amber-500/20 shrink-0"
        >
          <ArrowLeftRight className="w-3.5 h-3.5" />
          Swap
        </button>

        <div className="flex-1 flex items-center gap-2 min-w-0">
          <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded border border-amber-400/50 bg-amber-500/15 text-amber-200 shrink-0">
            B
          </span>
          <select
            aria-label="Select City B for comparison"
            value={selectedOptionValue(slotB)}
            onChange={(e) => handleSelectOption('B', e.target.value)}
            className="flex-1 min-w-0 bg-[#031020] border border-amber-500/30 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-amber-400"
          >
            <option value="__map_target__">Map Target: {primaryLabel}</option>
            {selectedOptionValue(slotB) === '__custom__' && (
              <option value="__custom__">{slotB.label}</option>
            )}
            {cityOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}, {c.country} ({c.code})
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={loadingA || loadingB}
            onClick={() => {
              playStarkCue('activate');
              void fetchCityForecast(slotA, 'A', true);
              void fetchCityForecast(slotB, 'B', true);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-cyan-500/30 bg-[#031020] text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/15 disabled:opacity-45 whitespace-nowrap"
          >
            <RefreshCw className={`w-3 h-3 ${loadingA || loadingB ? 'animate-spin' : ''}`} />
            Sync Both
          </button>
          <button
            type="button"
            disabled={emergencyStop || scanningIntel || !forecastA || !forecastB}
            onClick={() => {
              if (!forecastA || !forecastB) return;
              void onRunWeatherBrief(
                `Compare live weather and air quality between ${slotA.label} and ${slotB.label}. ${nameA}: ${forecastA.current.tempC}°C (${forecastA.current.condition}), humidity ${forecastA.current.humidityPercent}%, wind ${forecastA.current.windKmh} km/h, pressure ${forecastA.current.pressureHpa} hPa, US AQI ${forecastA.airQuality?.usAqi ?? 'N/A'} (PM2.5 ${forecastA.airQuality?.pm25 ?? 'N/A'}). ${nameB}: ${forecastB.current.tempC}°C (${forecastB.current.condition}), humidity ${forecastB.current.humidityPercent}%, wind ${forecastB.current.windKmh} km/h, pressure ${forecastB.current.pressureHpa} hPa, US AQI ${forecastB.airQuality?.usAqi ?? 'N/A'} (PM2.5 ${forecastB.airQuality?.pm25 ?? 'N/A'}). Summarize key differences and travel/outdoor advisories.`,
              );
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-400 text-slate-950 text-[11px] font-semibold hover:bg-amber-300 disabled:opacity-45 whitespace-nowrap"
          >
            <Sparkles className="w-3 h-3" />
            Compare Brief
          </button>
        </div>
      </div>

      {/* Side-by-Side Hero City Cards */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch">
        {renderCityCard('A', slotA, forecastA, loadingA, errorA, replayedA)}
        {renderCityCard('B', slotB, forecastB, loadingB, errorB, replayedB)}
      </div>

      {/* Synchronized Comparative Chart */}
      {chartSeries.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3 flex-wrap">
              <h3 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-200">
                Synchronized Overlay: {metricMeta[metricMode].label}
              </h3>
              <div className="flex items-center gap-3 text-[10px] font-mono">
                <span className="inline-flex items-center gap-1 text-cyan-300">
                  <span className="w-2.5 h-0.5 bg-cyan-400 inline-block" /> {nameA}
                </span>
                <span className="inline-flex items-center gap-1 text-amber-300">
                  <span className="w-2.5 h-0.5 bg-amber-400 inline-block" /> {nameB}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#02060D] border border-cyan-500/20">
              {(
                [
                  { id: 'temp', label: 'Temp' },
                  { id: 'rain', label: 'Rain %' },
                  { id: 'wind', label: 'Wind' },
                  { id: 'aqi', label: 'Past AQI' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    playStarkCue('nav');
                    setMetricMode(opt.id);
                  }}
                  className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                    metricMode === opt.id
                      ? 'bg-cyan-500/20 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="w-full h-[220px] rounded-lg border border-cyan-500/20 bg-[#02060D] p-2">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              {metricMode === 'rain' ? (
                <BarChart data={chartSeries} margin={{ top: 10, right: 10, left: -10, bottom: 2 }}>
                  <CartesianGrid stroke="rgba(56, 189, 248, 0.1)" vertical={false} />
                  <XAxis
                    dataKey="label"
                    interval={2}
                    tick={{ fill: '#94a3b8', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                    axisLine={{ stroke: 'rgba(56, 189, 248, 0.22)' }}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fill: '#94a3b8', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                    axisLine={{ stroke: 'rgba(56, 189, 248, 0.22)' }}
                    tickLine={false}
                    tickFormatter={(v: number) => `${v}%`}
                    width={40}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(34, 211, 238, 0.06)' }}
                    content={(props) => (
                      <CompareChartTooltip
                        active={props.active}
                        payload={props.payload as ReadonlyArray<CompareTooltipItem>}
                        labelA={nameA}
                        labelB={nameB}
                        unit="%"
                      />
                    )}
                  />
                  <Bar dataKey="a" name={nameA} fill="rgba(34, 211, 238, 0.72)" radius={[2, 2, 0, 0]} maxBarSize={12} />
                  <Bar dataKey="b" name={nameB} fill="rgba(251, 191, 36, 0.72)" radius={[2, 2, 0, 0]} maxBarSize={12} />
                </BarChart>
              ) : (
                <LineChart data={chartSeries} margin={{ top: 10, right: 10, left: -10, bottom: 2 }}>
                  <CartesianGrid stroke="rgba(56, 189, 248, 0.1)" vertical={false} />
                  <XAxis
                    dataKey="label"
                    interval={2}
                    tick={{ fill: '#94a3b8', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                    axisLine={{ stroke: 'rgba(56, 189, 248, 0.22)' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: '#94a3b8', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                    axisLine={{ stroke: 'rgba(56, 189, 248, 0.22)' }}
                    tickLine={false}
                    width={42}
                    tickFormatter={(v: number) =>
                      metricMode === 'temp' ? `${v}°` : `${v}`
                    }
                  />
                  <Tooltip
                    cursor={{ stroke: 'rgba(34, 211, 238, 0.3)', strokeDasharray: '3 3' }}
                    content={(props) => (
                      <CompareChartTooltip
                        active={props.active}
                        payload={props.payload as ReadonlyArray<CompareTooltipItem>}
                        labelA={nameA}
                        labelB={nameB}
                        unit={metricMeta[metricMode].unit}
                        suffix={metricMeta[metricMode].suffix}
                      />
                    )}
                  />
                  <Line
                    type="monotone"
                    dataKey="a"
                    name={nameA}
                    stroke="#22d3ee"
                    strokeWidth={2.2}
                    dot={false}
                    connectNulls
                    activeDot={{ r: 4, fill: '#22d3ee', stroke: '#02060D', strokeWidth: 2 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="b"
                    name={nameB}
                    stroke="#fbbf24"
                    strokeWidth={2.2}
                    strokeDasharray="4 3"
                    dot={false}
                    connectNulls
                    activeDot={{ r: 4, fill: '#fbbf24', stroke: '#02060D', strokeWidth: 2 }}
                  />
                </LineChart>
              )}
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Head-to-Head Telemetry & Pollutant Delta Table */}
      {comparisonRows.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-200">
            Head-to-Head Meteorological &amp; AQI Delta
          </h3>
          <div className="overflow-x-auto rounded-lg border border-cyan-500/20 bg-[#02060D]">
            <table className="w-full text-left text-xs font-mono">
              <thead className="border-b border-cyan-500/15 text-[10px] uppercase text-slate-400">
                <tr>
                  <th className="px-3 py-2">Metric</th>
                  <th className="px-3 py-2 text-cyan-300">{nameA} (A)</th>
                  <th className="px-3 py-2 text-amber-300">{nameB} (B)</th>
                  <th className="px-3 py-2 text-right">Δ (A − B)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cyan-500/10 tabular-nums">
                {comparisonRows.map((row) => (
                  <tr key={row.id} className="hover:bg-cyan-500/[0.04]">
                    <td className="px-3 py-2 text-slate-300 whitespace-nowrap">{row.label}</td>
                    <td
                      className={`px-3 py-2 whitespace-nowrap ${
                        row.edge === 'a' ? 'text-emerald-300 font-semibold' : 'text-slate-100'
                      }`}
                    >
                      {row.valA}
                      {row.edge === 'a' && row.note ? (
                        <span className="ml-1.5 text-[9px] uppercase text-emerald-400">
                          {row.note}
                        </span>
                      ) : null}
                    </td>
                    <td
                      className={`px-3 py-2 whitespace-nowrap ${
                        row.edge === 'b' ? 'text-emerald-300 font-semibold' : 'text-slate-100'
                      }`}
                    >
                      {row.valB}
                      {row.edge === 'b' && row.note ? (
                        <span className="ml-1.5 text-[9px] uppercase text-emerald-400">
                          {row.note}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 text-right text-slate-400 whitespace-nowrap">
                      {row.delta}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Side-by-Side 7-Day Outlook Comparison */}
      {forecastA && forecastB && forecastA.daily.length > 0 && forecastB.daily.length > 0 && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {[
            { role: 'A', label: nameA, accent: 'text-cyan-200', days: forecastA.daily },
            { role: 'B', label: nameB, accent: 'text-amber-200', days: forecastB.daily },
          ].map((group) => (
            <div key={group.role} className="rounded-lg border border-cyan-500/20 bg-[#02060D] p-3 space-y-2">
              <div className={`text-[11px] font-display font-semibold uppercase tracking-wider ${group.accent}`}>
                7-Day Outlook · {group.label}
              </div>
              <div className="space-y-1.5">
                {group.days.map((day) => {
                  const span = Math.max(1, weekRange.max - weekRange.min);
                  const leftPct = ((day.tempMinC - weekRange.min) / span) * 100;
                  const widthPct = Math.max(10, ((day.tempMaxC - day.tempMinC) / span) * 100);
                  return (
                    <div
                      key={day.date}
                      className="grid grid-cols-[64px_22px_1fr_64px] items-center gap-2 text-[10px] font-mono"
                    >
                      <span className="text-slate-300 truncate">{day.dayLabel}</span>
                      <WeatherGlyph code={day.weatherCode} className="w-3.5 h-3.5 text-cyan-300" />
                      <div className="flex items-center gap-2">
                        <span className="text-sky-300 w-7 text-right tabular-nums">{day.tempMinC}°</span>
                        <div className="relative flex-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className="absolute top-0 bottom-0 rounded-full bg-gradient-to-r from-cyan-400 to-amber-300"
                            style={{
                              left: `${leftPct}%`,
                              width: `${Math.min(100 - leftPct, widthPct)}%`,
                            }}
                          />
                        </div>
                        <span className="text-amber-300 w-7 tabular-nums">{day.tempMaxC}°</span>
                      </div>
                      <span className="text-right text-cyan-300 tabular-nums">
                        {day.precipProbMax}% rain
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function forceSkipPrimary(
  slot: CompareSlotState,
  primaryLat: number,
  primaryLon: number,
  primaryForecast: WeatherForecastResponse | null,
): boolean {
  return Boolean(primaryForecast && coordsMatch(slot.lat, slot.lon, primaryLat, primaryLon));
}
