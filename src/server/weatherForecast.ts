import type {
  AerosolGridPoint,
  GlobalAerosolResponse,
  GlobalAqiResponse,
  GlobalCityAqiRecord,
  GlobalSynopticResponse,
  MeteorologicalSeverityAlert,
  RainViewerFrame,
  SatelliteRadarManifest,
  StormTrackPoint,
  SynopticGridPoint,
  WeatherAirQuality,
  WeatherDailyPoint,
  WeatherForecastResponse,
  WeatherHourlyPoint,
  WeatherPastHourlyPoint,
  WeatherPredictorInsight,
  WeatherRiskLevel,
  WeatherSeverityLevel,
} from '../types/jarvis.ts';

const WEATHER_CACHE_TTL_MS = 3 * 60 * 1000;
const RADAR_CACHE_TTL_MS = 3 * 60 * 1000;
const GLOBAL_AQI_CACHE_TTL_MS = 4 * 60 * 1000;
const SYNOPTIC_CACHE_TTL_MS = 4 * 60 * 1000;
const AEROSOL_CACHE_TTL_MS = 4 * 60 * 1000;

const weatherCache = new Map<string, { data: WeatherForecastResponse; expiresAt: number }>();
let radarCache: { data: SatelliteRadarManifest; expiresAt: number } | null = null;
let globalAqiCache: { data: GlobalAqiResponse; expiresAt: number } | null = null;
let synopticCache: { data: GlobalSynopticResponse; expiresAt: number } | null = null;
let aerosolCache: { data: GlobalAerosolResponse; expiresAt: number } | null = null;
let synopticInFlight: Promise<GlobalSynopticResponse> | null = null;
let aerosolInFlight: Promise<GlobalAerosolResponse> | null = null;

async function fetchJsonWithRetry(
  url: string,
  timeoutMs = 15000,
  retries = 1,
): Promise<unknown> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) {
        if (attempt < retries && res.status >= 500) {
          await new Promise((resolve) => setTimeout(resolve, 450 * (attempt + 1)));
          continue;
        }
        throw new Error(`Upstream HTTP ${res.status}`);
      }
      return (await res.json()) as unknown;
    } catch (error) {
      lastError = error;
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, 450 * (attempt + 1)));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Upstream request failed.');
}

const GLOBAL_AQI_CITIES = [
  { id: 'delhi', code: 'DEL', name: 'New Delhi', country: 'India', lat: 28.6139, lon: 77.209 },
  { id: 'mumbai', code: 'BOM', name: 'Mumbai', country: 'India', lat: 19.076, lon: 72.8777 },
  { id: 'bengaluru', code: 'BLR', name: 'Bengaluru', country: 'India', lat: 12.9716, lon: 77.5946 },
  { id: 'singapore', code: 'SIN', name: 'Singapore', country: 'Singapore', lat: 1.3521, lon: 103.8198 },
  { id: 'tokyo', code: 'TYO', name: 'Tokyo', country: 'Japan', lat: 35.6762, lon: 139.6503 },
  { id: 'sydney', code: 'SYD', name: 'Sydney', country: 'Australia', lat: -33.8688, lon: 151.2093 },
  { id: 'dubai', code: 'DXB', name: 'Dubai', country: 'UAE', lat: 25.2048, lon: 55.2708 },
  { id: 'london', code: 'LON', name: 'London', country: 'UK', lat: 51.5072, lon: -0.1276 },
  { id: 'zurich', code: 'ZRH', name: 'Zurich', country: 'Switzerland', lat: 47.3769, lon: 8.5417 },
  { id: 'nyc', code: 'NYC', name: 'New York', country: 'USA', lat: 40.7128, lon: -74.006 },
  { id: 'sf', code: 'SFO', name: 'San Francisco', country: 'USA', lat: 37.7749, lon: -122.4194 },
  { id: 'sao-paulo', code: 'GRU', name: 'São Paulo', country: 'Brazil', lat: -23.5505, lon: -46.6333 },
];

function computeDominantPollutant(p: {
  pm25: number;
  pm10: number;
  o3: number;
  no2: number;
  so2: number;
  co: number;
}): string {
  // Ratio against typical 24h/8h reference thresholds (µg/m³)
  const ratios: Array<{ label: string; ratio: number }> = [
    { label: 'PM2.5', ratio: p.pm25 / 35 },
    { label: 'PM10', ratio: p.pm10 / 150 },
    { label: 'O₃', ratio: p.o3 / 120 },
    { label: 'NO₂', ratio: p.no2 / 100 },
    { label: 'SO₂', ratio: p.so2 / 75 },
    { label: 'CO', ratio: p.co / 4000 },
  ];
  ratios.sort((a, b) => b.ratio - a.ratio);
  return ratios[0]?.ratio > 0 ? ratios[0].label : 'PM2.5';
}

function parseAirQualitySnapshot(cur: {
  us_aqi?: number;
  european_aqi?: number;
  pm2_5?: number;
  pm10?: number;
  carbon_monoxide?: number;
  nitrogen_dioxide?: number;
  sulphur_dioxide?: number;
  ozone?: number;
  dust?: number;
}): WeatherAirQuality | null {
  if (typeof cur.us_aqi !== 'number') return null;
  const usAqi = Math.round(cur.us_aqi);
  const pm25 = Number((cur.pm2_5 ?? 0).toFixed(1));
  const pm10 = Number((cur.pm10 ?? 0).toFixed(1));
  const co = Math.round(cur.carbon_monoxide ?? 0);
  const no2 = Number((cur.nitrogen_dioxide ?? 0).toFixed(1));
  const so2 = Number((cur.sulphur_dioxide ?? 0).toFixed(1));
  const o3 = Math.round(cur.ozone ?? 0);
  const dust = Math.round(cur.dust ?? 0);
  return {
    usAqi,
    europeanAqi: Math.round(cur.european_aqi ?? 0),
    pm25,
    pm10,
    co,
    no2,
    so2,
    o3,
    dust,
    dominantPollutant: computeDominantPollutant({ pm25, pm10, o3, no2, so2, co }),
    label: classifyAqi(usAqi),
  };
}

function wmoToCondition(code: number): string {
  if (code === 0) return 'Clear Sky';
  if (code === 1) return 'Mainly Clear';
  if (code === 2) return 'Partly Cloudy';
  if (code === 3) return 'Overcast';
  if (code === 45 || code === 48) return 'Fog / Haze';
  if (code === 51 || code === 53 || code === 55) return 'Drizzle';
  if (code === 56 || code === 57) return 'Freezing Drizzle';
  if (code === 61) return 'Light Rain';
  if (code === 63) return 'Moderate Rain';
  if (code === 65) return 'Heavy Rain';
  if (code === 66 || code === 67) return 'Freezing Rain';
  if (code === 71 || code === 73 || code === 75 || code === 77) return 'Snow';
  if (code === 80 || code === 81) return 'Rain Showers';
  if (code === 82) return 'Violent Showers';
  if (code === 85 || code === 86) return 'Snow Showers';
  if (code === 95) return 'Thunderstorm';
  if (code === 96 || code === 99) return 'Severe Thunderstorm';
  return 'Fair';
}

function classifyAqi(usAqi: number): string {
  if (usAqi <= 50) return 'Good';
  if (usAqi <= 100) return 'Moderate';
  if (usAqi <= 150) return 'Sensitive';
  if (usAqi <= 200) return 'Unhealthy';
  if (usAqi <= 300) return 'Very Unhealthy';
  return 'Hazardous';
}

function formatHourLabel(isoTime: string, idx: number): string {
  if (idx === 0) return 'Now';
  const match = isoTime.match(/T(\d{2}:\d{2})/);
  return match ? match[1] : isoTime.slice(11, 16) || `+${idx}h`;
}

function formatDayLabel(isoDate: string, idx: number): string {
  if (idx === 0) return 'Today';
  if (idx === 1) return 'Tomorrow';
  const parsed = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function buildPredictorInsight(
  currentPressure: number,
  currentCode: number,
  hourly: WeatherHourlyPoint[],
  daily: WeatherDailyPoint[],
  airQuality: WeatherAirQuality | null,
): WeatherPredictorInsight {
  const advisories: string[] = [];
  let riskScore = 0;

  // 6-hour pressure trend
  const futurePressure = hourly[Math.min(6, hourly.length - 1)]?.pressureHpa ?? currentPressure;
  const deltaHpa = Number((futurePressure - currentPressure).toFixed(1));
  const pressureTrend: WeatherPredictorInsight['pressureTrend'] =
    deltaHpa <= -2.0 ? 'falling' : deltaHpa >= 2.0 ? 'rising' : 'steady';

  if (deltaHpa <= -3.5) {
    riskScore += 2;
    advisories.push(`Rapid pressure drop (${deltaHpa} hPa / 6h) signals an approaching frontal or storm system.`);
  } else if (pressureTrend === 'falling') {
    riskScore += 1;
    advisories.push(`Barometric pressure falling (${deltaHpa} hPa / 6h) — watch for increasing clouds or showers.`);
  } else if (pressureTrend === 'rising') {
    advisories.push(`Rising pressure (+${deltaHpa} hPa / 6h) indicates stabilizing atmospheric conditions.`);
  }

  // Next rain window
  const rainHit = hourly.find((h, i) => i > 0 && (h.precipProb >= 40 || h.precipMm >= 0.3));
  const maxRainProb24h = hourly.reduce((max, h) => Math.max(max, h.precipProb), 0);
  const totalRain24h = Number(hourly.reduce((sum, h) => sum + h.precipMm, 0).toFixed(1));
  const nextRainWindow = rainHit ? `${rainHit.hourLabel} (${rainHit.precipProb}% chance)` : null;

  if (maxRainProb24h >= 75 || totalRain24h >= 12) {
    riskScore += 2;
    advisories.push(`High precipitation window predicted (${maxRainProb24h}% peak probability, ~${totalRain24h} mm / 24h).`);
  } else if (rainHit) {
    riskScore += 1;
    advisories.push(`Possible rain starting around ${rainHit.hourLabel} (${rainHit.precipProb}% peak probability).`);
  }

  // Thunderstorm / severe weather codes
  const hasStorm =
    currentCode >= 95 || hourly.some((h) => h.weatherCode >= 95);
  if (hasStorm) {
    riskScore += 3;
    advisories.push('Thunderstorm signature detected within the next 24 hours — avoid exposed aerial/outdoor ops.');
  }

  // Wind & gusts
  const peakWindKmh = hourly.reduce((max, h) => Math.max(max, h.gustKmh || h.windKmh), 0);
  if (peakWindKmh >= 55) {
    riskScore += 2;
    advisories.push(`Strong wind gusts forecast up to ${Math.round(peakWindKmh)} km/h.`);
  } else if (peakWindKmh >= 35) {
    riskScore += 1;
    advisories.push(`Breezy conditions ahead with gusts reaching ${Math.round(peakWindKmh)} km/h.`);
  }

  // Temperature & UV
  const peakTempC = hourly.reduce((max, h) => Math.max(max, h.tempC), hourly[0]?.tempC ?? 0);
  const todayUv = daily[0]?.uvIndexMax ?? 0;
  if (peakTempC >= 40) {
    riskScore += 2;
    advisories.push(`Extreme heat forecast peaking near ${Math.round(peakTempC)}°C.`);
  } else if (peakTempC >= 35) {
    riskScore += 1;
    advisories.push(`High daytime heat reaching ${Math.round(peakTempC)}°C.`);
  } else if (peakTempC <= 0) {
    riskScore += 1;
    advisories.push('Freezing conditions present — monitor surface ice risk.');
  }

  if (todayUv >= 8) {
    advisories.push(`Very high UV index expected (${todayUv.toFixed(1)} peak).`);
  }

  // Air quality
  if (airQuality && airQuality.usAqi >= 200) {
    riskScore += 2;
    advisories.push(`Poor air quality (US AQI ${airQuality.usAqi}, PM2.5 ${airQuality.pm25} µg/m³) — limit outdoor exposure.`);
  } else if (airQuality && airQuality.usAqi >= 150) {
    riskScore += 1;
    advisories.push(`Unhealthy air quality (US AQI ${airQuality.usAqi}) detected locally.`);
  }

  if (advisories.length === 0) {
    advisories.push('Atmospheric parameters are stable with low precipitation and wind risk over the next 24 hours.');
  }

  const riskLevel: WeatherRiskLevel =
    riskScore >= 4 ? 'warning' : riskScore >= 2 ? 'watch' : riskScore >= 1 ? 'advisory' : 'nominal';

  const headline =
    riskLevel === 'warning'
      ? hasStorm
        ? 'Severe Storm & Weather Watch'
        : 'High Atmospheric Risk Alert'
      : riskLevel === 'watch'
        ? 'Weather Shift Predicted Within 24h'
        : riskLevel === 'advisory'
          ? 'Minor Weather Advisory Active'
          : 'Clear & Stable Forecast Window';

  const summaryParts: string[] = [];
  if (nextRainWindow) {
    summaryParts.push(`Next rain chance around ${nextRainWindow}.`);
  } else {
    summaryParts.push('No significant rainfall expected over the next 24 hours.');
  }
  summaryParts.push(
    `Peak temp ${Math.round(peakTempC)}°C · Max gusts ${Math.round(peakWindKmh)} km/h · Pressure ${pressureTrend}.`,
  );

  return {
    riskLevel,
    headline,
    summary: summaryParts.join(' '),
    pressureTrend,
    pressureDeltaHpa: deltaHpa,
    nextRainWindow,
    peakWindKmh: Math.round(peakWindKmh),
    peakTempC: Math.round(peakTempC),
    advisories: advisories.slice(0, 4),
  };
}

export async function fetchWeatherForecast(
  lat: number,
  lon: number,
  locationLabel: string,
  forceRefresh = false,
): Promise<WeatherForecastResponse> {
  const clampedLat = Math.max(-90, Math.min(90, lat));
  const clampedLon = Math.max(-180, Math.min(180, lon));
  const key = `${clampedLat.toFixed(2)},${clampedLon.toFixed(2)}`;
  const now = Date.now();

  if (!forceRefresh) {
    const hit = weatherCache.get(key);
    if (hit && hit.expiresAt > now) {
      return { ...hit.data, locationLabel: locationLabel || hit.data.locationLabel, cached: true };
    }
  }

  const forecastUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${clampedLat.toFixed(4)}&longitude=${clampedLon.toFixed(4)}` +
    '&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,surface_pressure,wind_speed_10m,wind_direction_10m,wind_gusts_10m' +
    '&hourly=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation_probability,precipitation,weather_code,surface_pressure,cloud_cover,wind_speed_10m,wind_gusts_10m,uv_index' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_sum,precipitation_probability_max,wind_speed_10m_max' +
    '&past_days=1&forecast_days=7&timezone=auto';

  const aqiUrl =
    `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${clampedLat.toFixed(4)}&longitude=${clampedLon.toFixed(4)}` +
    '&current=us_aqi,european_aqi,pm2_5,pm10,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone,dust' +
    '&hourly=us_aqi,pm2_5,pm10&past_days=1&forecast_days=1&timezone=auto';

  const [forecastRes, aqiRes] = await Promise.allSettled([
    fetch(forecastUrl, { signal: AbortSignal.timeout(7000), headers: { Accept: 'application/json' } }),
    fetch(aqiUrl, { signal: AbortSignal.timeout(5500), headers: { Accept: 'application/json' } }),
  ]);

  if (forecastRes.status !== 'fulfilled' || !forecastRes.value.ok) {
    const fallback = weatherCache.get(key);
    if (fallback) return { ...fallback.data, cached: true };
    throw new Error('Unable to reach live Open-Meteo weather forecast service right now.');
  }

  const raw = (await forecastRes.value.json()) as {
    timezone?: string;
    current?: {
      time?: string;
      temperature_2m?: number;
      apparent_temperature?: number;
      relative_humidity_2m?: number;
      wind_speed_10m?: number;
      wind_gusts_10m?: number;
      wind_direction_10m?: number;
      surface_pressure?: number;
      cloud_cover?: number;
      precipitation?: number;
      weather_code?: number;
      is_day?: number;
    };
    hourly?: {
      time?: string[];
      temperature_2m?: number[];
      apparent_temperature?: number[];
      relative_humidity_2m?: number[];
      precipitation_probability?: number[];
      precipitation?: number[];
      weather_code?: number[];
      surface_pressure?: number[];
      cloud_cover?: number[];
      wind_speed_10m?: number[];
      wind_gusts_10m?: number[];
      uv_index?: number[];
    };
    daily?: {
      time?: string[];
      weather_code?: number[];
      temperature_2m_max?: number[];
      temperature_2m_min?: number[];
      sunrise?: string[];
      sunset?: string[];
      uv_index_max?: number[];
      precipitation_sum?: number[];
      precipitation_probability_max?: number[];
      wind_speed_10m_max?: number[];
    };
  };

  let airQuality: WeatherAirQuality | null = null;
  const aqiByHourKey = new Map<string, { usAqi?: number; pm25?: number; pm10?: number }>();
  if (aqiRes.status === 'fulfilled' && aqiRes.value.ok) {
    try {
      const aqiJson = (await aqiRes.value.json()) as {
        current?: {
          us_aqi?: number;
          european_aqi?: number;
          pm2_5?: number;
          pm10?: number;
          carbon_monoxide?: number;
          nitrogen_dioxide?: number;
          sulphur_dioxide?: number;
          ozone?: number;
          dust?: number;
        };
        hourly?: {
          time?: string[];
          us_aqi?: Array<number | null>;
          pm2_5?: Array<number | null>;
          pm10?: Array<number | null>;
        };
      };
      if (aqiJson.current) {
        airQuality = parseAirQualitySnapshot(aqiJson.current);
      }
      const aTimes = aqiJson.hourly?.time || [];
      for (let i = 0; i < aTimes.length; i += 1) {
        const hk = aTimes[i].slice(0, 13);
        const u = aqiJson.hourly?.us_aqi?.[i];
        const p25 = aqiJson.hourly?.pm2_5?.[i];
        const p10 = aqiJson.hourly?.pm10?.[i];
        aqiByHourKey.set(hk, {
          ...(typeof u === 'number' ? { usAqi: Math.round(u) } : {}),
          ...(typeof p25 === 'number' ? { pm25: Number(p25.toFixed(1)) } : {}),
          ...(typeof p10 === 'number' ? { pm10: Number(p10.toFixed(1)) } : {}),
        });
      }
    } catch {
      airQuality = null;
    }
  }

  const hTimes = raw.hourly?.time || [];
  const curHourPrefix = (raw.current?.time || '').slice(0, 13);
  let startIdx = curHourPrefix ? hTimes.findIndex((t) => t.startsWith(curHourPrefix)) : 0;
  if (startIdx < 0) startIdx = 0;

  // Build past 24 hours meteorological + AQI observations for time-lapse replay
  const pastStart = Math.max(0, startIdx - 23);
  const pastHourly24h: WeatherPastHourlyPoint[] = [];
  for (let i = pastStart; i <= startIdx && i < hTimes.length; i += 1) {
    const code = Number(raw.hourly?.weather_code?.[i] ?? 0);
    const hoursAgo = startIdx - i;
    const aqiHit = aqiByHourKey.get(hTimes[i].slice(0, 13));
    pastHourly24h.push({
      time: hTimes[i],
      hourLabel: hoursAgo === 0 ? 'Now' : `-${hoursAgo}h`,
      tempC: Number((raw.hourly?.temperature_2m?.[i] ?? 0).toFixed(1)),
      feelsLikeC: Number((raw.hourly?.apparent_temperature?.[i] ?? 0).toFixed(1)),
      precipProb: Math.round(raw.hourly?.precipitation_probability?.[i] ?? 0),
      precipMm: Number((raw.hourly?.precipitation?.[i] ?? 0).toFixed(1)),
      windKmh: Math.round(raw.hourly?.wind_speed_10m?.[i] ?? 0),
      gustKmh: Math.round(raw.hourly?.wind_gusts_10m?.[i] ?? 0),
      cloudCover: Math.round(raw.hourly?.cloud_cover?.[i] ?? 0),
      humidity: Math.round(raw.hourly?.relative_humidity_2m?.[i] ?? 0),
      pressureHpa: Math.round(raw.hourly?.surface_pressure?.[i] ?? 1013),
      weatherCode: code,
      condition: wmoToCondition(code),
      ...(aqiHit || {}),
    });
  }

  const hourly: WeatherHourlyPoint[] = [];
  for (let offset = 0; offset < 24 && startIdx + offset < hTimes.length; offset += 1) {
    const i = startIdx + offset;
    const code = Number(raw.hourly?.weather_code?.[i] ?? 0);
    hourly.push({
      time: hTimes[i],
      hourLabel: formatHourLabel(hTimes[i], offset),
      tempC: Number((raw.hourly?.temperature_2m?.[i] ?? 0).toFixed(1)),
      feelsLikeC: Number((raw.hourly?.apparent_temperature?.[i] ?? 0).toFixed(1)),
      precipProb: Math.round(raw.hourly?.precipitation_probability?.[i] ?? 0),
      precipMm: Number((raw.hourly?.precipitation?.[i] ?? 0).toFixed(1)),
      windKmh: Math.round(raw.hourly?.wind_speed_10m?.[i] ?? 0),
      gustKmh: Math.round(raw.hourly?.wind_gusts_10m?.[i] ?? 0),
      cloudCover: Math.round(raw.hourly?.cloud_cover?.[i] ?? 0),
      humidity: Math.round(raw.hourly?.relative_humidity_2m?.[i] ?? 0),
      pressureHpa: Math.round(raw.hourly?.surface_pressure?.[i] ?? 1013),
      weatherCode: code,
      condition: wmoToCondition(code),
    });
  }

  // With past_days=1, skip yesterday in daily[] so daily[0] is Today
  const dTimesAll = raw.daily?.time || [];
  const todayStr = (raw.current?.time || '').slice(0, 10);
  const dailyOffset = Math.max(0, todayStr ? dTimesAll.findIndex((d) => d >= todayStr) : 0);
  const daily: WeatherDailyPoint[] = dTimesAll.slice(dailyOffset, dailyOffset + 7).map((date, idx) => {
    const i = dailyOffset + idx;
    const code = Number(raw.daily?.weather_code?.[i] ?? 0);
    return {
      date,
      dayLabel: formatDayLabel(date, idx),
      tempMaxC: Math.round(raw.daily?.temperature_2m_max?.[i] ?? 0),
      tempMinC: Math.round(raw.daily?.temperature_2m_min?.[i] ?? 0),
      precipProbMax: Math.round(raw.daily?.precipitation_probability_max?.[i] ?? 0),
      precipSumMm: Number((raw.daily?.precipitation_sum?.[i] ?? 0).toFixed(1)),
      uvIndexMax: Number((raw.daily?.uv_index_max?.[i] ?? 0).toFixed(1)),
      windMaxKmh: Math.round(raw.daily?.wind_speed_10m_max?.[i] ?? 0),
      sunrise: (raw.daily?.sunrise?.[i] || '').slice(11, 16),
      sunset: (raw.daily?.sunset?.[i] || '').slice(11, 16),
      weatherCode: code,
      condition: wmoToCondition(code),
    };
  });

  const curCode = Number(raw.current?.weather_code ?? 0);
  const curPressure = Math.round(raw.current?.surface_pressure ?? 1013);
  const currentUv = Number((raw.hourly?.uv_index?.[startIdx] ?? 0).toFixed(1));

  const data: WeatherForecastResponse = {
    locationLabel: locationLabel || `${clampedLat.toFixed(2)}°, ${clampedLon.toFixed(2)}°`,
    lat: Number(clampedLat.toFixed(4)),
    lon: Number(clampedLon.toFixed(4)),
    timezone: raw.timezone || 'UTC',
    current: {
      tempC: Number((raw.current?.temperature_2m ?? 0).toFixed(1)),
      feelsLikeC: Number((raw.current?.apparent_temperature ?? 0).toFixed(1)),
      humidityPercent: Math.round(raw.current?.relative_humidity_2m ?? 0),
      windKmh: Math.round(raw.current?.wind_speed_10m ?? 0),
      gustKmh: Math.round(raw.current?.wind_gusts_10m ?? 0),
      windDirDeg: Math.round(raw.current?.wind_direction_10m ?? 0),
      pressureHpa: curPressure,
      cloudCoverPercent: Math.round(raw.current?.cloud_cover ?? 0),
      precipMm: Number((raw.current?.precipitation ?? 0).toFixed(1)),
      uvIndex: currentUv,
      weatherCode: curCode,
      condition: wmoToCondition(curCode),
      isDay: raw.current?.is_day !== 0,
    },
    airQuality,
    hourly,
    pastHourly24h,
    daily,
    predictor: buildPredictorInsight(curPressure, curCode, hourly, daily, airQuality),
    fetchedAt: now,
    cached: false,
  };

  weatherCache.set(key, { data, expiresAt: now + WEATHER_CACHE_TTL_MS });
  return data;
}

export async function fetchGlobalCitiesAqi(forceRefresh = false): Promise<GlobalAqiResponse> {
  const now = Date.now();
  if (!forceRefresh && globalAqiCache && globalAqiCache.expiresAt > now) {
    return { ...globalAqiCache.data, cached: true };
  }

  const lats = GLOBAL_AQI_CITIES.map((c) => c.lat.toFixed(4)).join(',');
  const lons = GLOBAL_AQI_CITIES.map((c) => c.lon.toFixed(4)).join(',');
  const url =
    `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lats}&longitude=${lons}` +
    '&current=us_aqi,european_aqi,pm2_5,pm10,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone,dust';

  const res = await fetch(url, {
    signal: AbortSignal.timeout(6000),
    headers: { Accept: 'application/json' },
  });

  if (!res.ok) {
    if (globalAqiCache) return { ...globalAqiCache.data, cached: true };
    throw new Error('Unable to reach Open-Meteo global air quality telemetry service.');
  }

  const raw = (await res.json()) as unknown;
  const rows = Array.isArray(raw) ? raw : [raw];
  const cities: GlobalCityAqiRecord[] = [];

  GLOBAL_AQI_CITIES.forEach((city, idx) => {
    const entry = rows[idx] as
      | {
          current?: {
            us_aqi?: number;
            european_aqi?: number;
            pm2_5?: number;
            pm10?: number;
            carbon_monoxide?: number;
            nitrogen_dioxide?: number;
            sulphur_dioxide?: number;
            ozone?: number;
            dust?: number;
          };
        }
      | undefined;
    const aq = entry?.current ? parseAirQualitySnapshot(entry.current) : null;
    if (!aq) return;
    cities.push({
      id: city.id,
      code: city.code,
      name: city.name,
      country: city.country,
      lat: city.lat,
      lon: city.lon,
      airQuality: aq,
    });
  });

  const data: GlobalAqiResponse = {
    cities,
    fetchedAt: now,
    cached: false,
  };

  globalAqiCache = { data, expiresAt: now + GLOBAL_AQI_CACHE_TTL_MS };
  return data;
}

export async function fetchSatelliteRadarManifest(
  forceRefresh = false,
): Promise<SatelliteRadarManifest> {
  const now = Date.now();
  if (!forceRefresh && radarCache && radarCache.expiresAt > now) {
    return { ...radarCache.data, cached: true };
  }

  const res = await fetch('https://api.rainviewer.com/public/weather-maps.json', {
    signal: AbortSignal.timeout(5500),
    headers: { Accept: 'application/json' },
  });

  if (!res.ok) {
    if (radarCache) return { ...radarCache.data, cached: true };
    throw new Error('Unable to reach RainViewer live radar manifest.');
  }

  const raw = (await res.json()) as {
    host?: string;
    radar?: {
      past?: Array<{ time: number; path: string }>;
      nowcast?: Array<{ time: number; path: string }>;
    };
    satellite?: {
      infrared?: Array<{ time: number; path: string }>;
    };
  };

  const formatFrameLabel = (unixSec: number) =>
    new Date(unixSec * 1000).toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });

  const past: RainViewerFrame[] = (raw.radar?.past || []).map((f) => ({
    time: f.time,
    path: f.path,
    label: formatFrameLabel(f.time),
    isNowcast: false,
  }));

  const nowcast: RainViewerFrame[] = (raw.radar?.nowcast || []).map((f) => ({
    time: f.time,
    path: f.path,
    label: `${formatFrameLabel(f.time)} (Fcst)`,
    isNowcast: true,
  }));

  const satelliteFrames: RainViewerFrame[] = (raw.satellite?.infrared || []).map((f) => ({
    time: f.time,
    path: f.path,
    label: formatFrameLabel(f.time),
    isNowcast: false,
  }));

  const data: SatelliteRadarManifest = {
    host: raw.host || 'https://tilecache.rainviewer.com',
    radarFrames: [...past, ...nowcast],
    satelliteFrames,
    fetchedAt: now,
    cached: false,
  };

  radarCache = { data, expiresAt: now + RADAR_CACHE_TTL_MS };
  return data;
}

const SYNOPTIC_LATS = [-45, -20, 5, 25, 45, 60];
const SYNOPTIC_LONS = [-155, -120, -85, -50, -15, 20, 55, 90, 125, 160];

function wrapLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

function classifyGeoRegion(lat: number, lon: number): string {
  if (lat >= 35 && lon >= -65 && lon <= -10) return 'North Atlantic';
  if (lat >= 10 && lat < 35 && lon >= -85 && lon <= -20) return 'Western Atlantic';
  if (lat >= 35 && lon > -10 && lon <= 45) return 'Europe & N. Sea';
  if (lat >= 10 && lat < 35 && lon > -10 && lon <= 45) return 'N. Africa / Med.';
  if (lat >= 5 && lat < 35 && lon > 45 && lon <= 78) return 'Arabian Sea / W. India';
  if (lat >= 5 && lat < 32 && lon > 78 && lon <= 105) return 'Bay of Bengal / S. Asia';
  if (lat >= 20 && lat <= 60 && lon > 105 && lon <= 175) return 'Western Pacific';
  if (lat >= 20 && lon <= -115) return 'North Pacific';
  if (lat >= 22 && lon > -115 && lon < -65) return 'North America';
  if (lat >= 35 && lon > 45 && lon <= 115) return 'Central & E. Asia';
  if (lat >= -10 && lat < 20 && lon > 95 && lon <= 165) return 'Maritime Continent';
  if (lat < -10 && lon > 105 && lon <= 175) return 'Australia / Tasman';
  if (lat < -10 && lon >= -80 && lon <= -30) return 'South America';
  if (lat < -5 && lon > 5 && lon <= 50) return 'Southern Africa';
  if (lat < -25 && lon > 40 && lon <= 110) return 'South Indian Ocean';
  if (lat < -25 && lon >= -170 && lon <= -70) return 'South Pacific';
  if (lat < -25) return 'South Atlantic';
  return 'Global Basin';
}

function buildStormTrackProjection(
  pt: SynopticGridPoint,
  futurePressure12h: number,
  futureWind12h: number,
): StormTrackPoint[] {
  // Meteorological windDirDeg is direction wind comes FROM -> add 180° for downwind flow
  const flowRad = ((pt.windDirDeg + 180) * Math.PI) / 180;
  // Blend local synoptic advection with mid-latitude westerlies / tropical easterlies
  const uWind = Math.sin(flowRad) * Math.max(12, pt.windKmh);
  const vWind = Math.cos(flowRad) * Math.max(10, pt.windKmh);
  const isMidLat = Math.abs(pt.lat) >= 28;
  const zonalBiasKmh = isMidLat ? 22 : -14;
  const meridionalBiasKmh = isMidLat ? (pt.lat > 0 ? 6 : -6) : pt.lat > 0 ? 4 : -4;

  // Steering velocity typically ~55–65% of surface flow blended with planetary drift
  const steerU = uWind * 0.45 + zonalBiasKmh * 0.55;
  const steerV = vWind * 0.45 + meridionalBiasKmh * 0.55;

  const pressureRatePerHr = Math.max(-1.6, Math.min(1.4, (futurePressure12h - pt.pressureMslHpa) / 12));
  const windRatePerHr = Math.max(-2.5, Math.min(2.5, (futureWind12h - Math.max(pt.windKmh, pt.gustKmh)) / 12));

  const offsets = [0, 6, 12, 18, 24];
  return offsets.map((hr) => {
    // Slight curved deflection per Coriolis effect
    const curveFactor = (isMidLat ? 1 : -0.6) * (pt.lat >= 0 ? 0.015 : -0.015) * hr;
    const distE = steerU * hr;
    const distN = steerV * hr + Math.abs(steerU) * hr * curveFactor;

    const nextLat = Math.max(-72, Math.min(72, pt.lat + distN / 111));
    const cosLat = Math.max(0.32, Math.cos((nextLat * Math.PI) / 180));
    const nextLon = wrapLon(pt.lon + distE / (111 * cosLat));

    return {
      hourOffset: hr,
      label: hr === 0 ? 'NOW' : `+${hr}h`,
      lat: Number(nextLat.toFixed(2)),
      lon: Number(nextLon.toFixed(2)),
      pressureHpa: Math.round(pt.pressureMslHpa + pressureRatePerHr * hr),
      maxWindKmh: Math.max(15, Math.round(Math.max(pt.windKmh, pt.gustKmh) + windRatePerHr * hr)),
      coneRadiusKm: Math.round(55 + hr * 13.5),
    };
  });
}

export async function fetchGlobalSynopticData(
  forceRefresh = false,
): Promise<GlobalSynopticResponse> {
  const now = Date.now();
  if (!forceRefresh && synopticCache && synopticCache.expiresAt > now) {
    return { ...synopticCache.data, cached: true };
  }
  if (!forceRefresh && synopticInFlight) {
    return synopticInFlight;
  }

  const run = async (): Promise<GlobalSynopticResponse> => {
    const pLats: string[] = [];
    const pLons: string[] = [];
    for (const la of SYNOPTIC_LATS) {
      for (const lo of SYNOPTIC_LONS) {
        pLats.push(String(la));
        pLons.push(String(lo));
      }
    }

    // Split the 60-point grid into 2 parallel batches and trim unused hourly fields
    // to keep Open-Meteo responses fast and resilient against timeouts.
    const chunkSize = 30;
    const chunks: Array<{ lats: string[]; lons: string[] }> = [];
    for (let i = 0; i < pLats.length; i += chunkSize) {
      chunks.push({
        lats: pLats.slice(i, i + chunkSize),
        lons: pLons.slice(i, i + chunkSize),
      });
    }

    let rows: unknown[] = [];
    try {
      const batchResults = await Promise.all(
        chunks.map((chunk) => {
          const url =
            `https://api.open-meteo.com/v1/forecast?latitude=${chunk.lats.join(',')}&longitude=${chunk.lons.join(',')}` +
            '&current=pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,weather_code,precipitation' +
            '&hourly=pressure_msl,wind_speed_10m&forecast_hours=12&timezone=GMT';
          return fetchJsonWithRetry(url, 15000, 1);
        }),
      );
      rows = batchResults.flatMap((raw) => (Array.isArray(raw) ? raw : [raw]));
    } catch (error) {
      if (synopticCache) {
        return { ...synopticCache.data, cached: true };
      }
      throw error instanceof Error
        ? new Error(`Unable to reach live global synoptic weather grid: ${error.message}`)
        : new Error('Unable to reach live global synoptic weather grid.');
    }

    const nRows = SYNOPTIC_LATS.length;
    const nCols = SYNOPTIC_LONS.length;

  const points: SynopticGridPoint[] = [];
  const futurePressure12h: number[] = [];
  const futureWind12h: number[] = [];

  for (let r = 0; r < nRows; r += 1) {
    for (let c = 0; c < nCols; c += 1) {
      const idx = r * nCols + c;
      const entry = rows[idx] as
        | {
            current?: {
              pressure_msl?: number;
              wind_speed_10m?: number;
              wind_direction_10m?: number;
              wind_gusts_10m?: number;
              weather_code?: number;
              precipitation?: number;
            };
            hourly?: {
              pressure_msl?: number[];
              wind_speed_10m?: number[];
              weather_code?: number[];
            };
          }
        | undefined;
      const cur = entry?.current;
      const pNow = Number((cur?.pressure_msl ?? 1013.2).toFixed(1));
      const hPress = entry?.hourly?.pressure_msl || [];
      const p12 = Number((hPress[hPress.length - 1] ?? pNow).toFixed(1));
      const hWind = entry?.hourly?.wind_speed_10m || [];
      const wNow = Number((cur?.wind_speed_10m ?? 0).toFixed(1));
      const gNow = Number((cur?.wind_gusts_10m ?? wNow).toFixed(1));
      const w12 = Number((hWind[hWind.length - 1] ?? wNow).toFixed(1));

      points.push({
        lat: SYNOPTIC_LATS[r],
        lon: SYNOPTIC_LONS[c],
        pressureMslHpa: pNow,
        pressureDelta12h: Number((p12 - pNow).toFixed(1)),
        windKmh: wNow,
        windDirDeg: Math.round(cur?.wind_direction_10m ?? 0),
        gustKmh: gNow,
        precipMm: Number((cur?.precipitation ?? 0).toFixed(2)),
        weatherCode: Number(cur?.weather_code ?? 0),
      });
      futurePressure12h.push(p12);
      futureWind12h.push(Math.max(w12, gNow * 0.92));
    }
  }

  // Detect real local High (H) and Low (L) barometric pressure centers
  const highPressureCenters: Array<{ lat: number; lon: number; pressureHpa: number }> = [];
  const lowPressureCenters: Array<{ lat: number; lon: number; pressureHpa: number }> = [];

  for (let r = 0; r < nRows; r += 1) {
    for (let c = 0; c < nCols; c += 1) {
      const center = points[r * nCols + c];
      let isHigh = center.pressureMslHpa >= 1022;
      let isLow = center.pressureMslHpa <= 1004;

      for (let dr = -1; dr <= 1; dr += 1) {
        const nr = r + dr;
        if (nr < 0 || nr >= nRows) continue;
        for (let dc = -1; dc <= 1; dc += 1) {
          if (dr === 0 && dc === 0) continue;
          const nc = (c + dc + nCols) % nCols;
          const nbr = points[nr * nCols + nc];
          if (nbr.pressureMslHpa > center.pressureMslHpa) isHigh = false;
          if (nbr.pressureMslHpa < center.pressureMslHpa) isLow = false;
        }
      }

      if (isHigh) {
        highPressureCenters.push({
          lat: center.lat,
          lon: center.lon,
          pressureHpa: Math.round(center.pressureMslHpa),
        });
      }
      if (isLow) {
        lowPressureCenters.push({
          lat: center.lat,
          lon: center.lon,
          pressureHpa: Math.round(center.pressureMslHpa),
        });
      }
    }
  }

  highPressureCenters.sort((a, b) => b.pressureHpa - a.pressureHpa);
  lowPressureCenters.sort((a, b) => a.pressureHpa - b.pressureHpa);

  // Generate automated meteorological severity alerts from real live anomalies
  const severityCandidates: Array<{ score: number; alert: MeteorologicalSeverityAlert }> = [];
  const sevRank: Record<WeatherSeverityLevel, number> = {
    extreme: 4,
    warning: 3,
    watch: 2,
    advisory: 1,
  };

  points.forEach((pt, idx) => {
    const isThunder = pt.weatherCode >= 95;
    const isDeepLow = pt.pressureMslHpa <= 995;
    const isRapidDrop = pt.pressureDelta12h <= -5.5;
    const isGale = pt.gustKmh >= 50 || pt.windKmh >= 38;
    const isHeavyRain = pt.precipMm >= 2.2;

    if (!isThunder && !isDeepLow && !isRapidDrop && !isGale && !isHeavyRain) return;

    let score = 0;
    if (pt.pressureMslHpa <= 982) score += 5;
    else if (pt.pressureMslHpa <= 990) score += 4;
    else if (isDeepLow) score += 2;

    if (pt.gustKmh >= 85) score += 5;
    else if (pt.gustKmh >= 65) score += 3;
    else if (isGale) score += 2;

    if (pt.pressureDelta12h <= -9) score += 3;
    else if (isRapidDrop) score += 2;

    if (isThunder) score += 3;
    if (isHeavyRain) score += 2;

    const severity: WeatherSeverityLevel =
      score >= 7 ? 'extreme' : score >= 5 ? 'warning' : score >= 3 ? 'watch' : 'advisory';

    const category: MeteorologicalSeverityAlert['category'] =
      isDeepLow && isGale
        ? 'storm_cyclone'
        : isThunder
          ? 'thunderstorm'
          : isGale
            ? 'gale_wind'
            : isRapidDrop
              ? 'pressure_drop'
              : 'heavy_rain';

    const region = classifyGeoRegion(pt.lat, pt.lon);
    const title =
      category === 'storm_cyclone'
        ? `Deep Low / Cyclonic System · ${Math.round(pt.pressureMslHpa)} hPa`
        : category === 'thunderstorm'
          ? `Active Thunderstorm Core · ${region}`
          : category === 'gale_wind'
            ? `Gale Wind Corridor · ${Math.round(pt.gustKmh)} km/h gusts`
            : category === 'pressure_drop'
              ? `Rapid Barometric Drop (${pt.pressureDelta12h} hPa / 12h)`
              : `Heavy Precipitation Core · ${pt.precipMm} mm/h`;

    const summary = `Observed MSL pressure ${pt.pressureMslHpa} hPa (${pt.pressureDelta12h > 0 ? '+' : ''}${pt.pressureDelta12h} hPa / 12h), sustained wind ${Math.round(pt.windKmh)} km/h (gusts ${Math.round(pt.gustKmh)} km/h), precip ${pt.precipMm} mm.`;

    severityCandidates.push({
      score,
      alert: {
        id: `syn-${pt.lat}-${pt.lon}`,
        title,
        region,
        lat: pt.lat,
        lon: pt.lon,
        severity,
        category,
        summary,
        pressureHpa: Math.round(pt.pressureMslHpa),
        pressureDelta12h: pt.pressureDelta12h,
        windKmh: Math.round(pt.windKmh),
        gustKmh: Math.round(pt.gustKmh),
        precipMm: pt.precipMm,
        weatherCode: pt.weatherCode,
        trackProjection: buildStormTrackProjection(pt, futurePressure12h[idx], futureWind12h[idx]),
      },
    });
  });

  severityCandidates.sort(
    (a, b) => sevRank[b.alert.severity] - sevRank[a.alert.severity] || b.score - a.score,
  );

  // Keep distinct geographic systems (avoid duplicate neighboring points)
  const alerts: MeteorologicalSeverityAlert[] = [];
  for (const cand of severityCandidates) {
    const tooClose = alerts.some(
      (existing) =>
        Math.abs(existing.lat - cand.alert.lat) < 26 &&
        Math.min(
          Math.abs(existing.lon - cand.alert.lon),
          360 - Math.abs(existing.lon - cand.alert.lon),
        ) < 36,
    );
    if (!tooClose) alerts.push(cand.alert);
    if (alerts.length >= 10) break;
  }

  const pressures = points.map((p) => p.pressureMslHpa);
  const gusts = points.map((p) => p.gustKmh);

  const data: GlobalSynopticResponse = {
    gridLats: SYNOPTIC_LATS,
    gridLons: SYNOPTIC_LONS,
    points,
    alerts,
    highPressureCenters: highPressureCenters.slice(0, 6),
    lowPressureCenters: lowPressureCenters.slice(0, 6),
    minPressureHpa: Math.round(Math.min(...pressures)),
    maxPressureHpa: Math.round(Math.max(...pressures)),
    maxGustKmh: Math.round(Math.max(...gusts)),
    fetchedAt: now,
    cached: false,
  };

    synopticCache = { data, expiresAt: Date.now() + SYNOPTIC_CACHE_TTL_MS };
    return data;
  };

  const promise = run().finally(() => {
    if (synopticInFlight === promise) {
      synopticInFlight = null;
    }
  });
  synopticInFlight = promise;
  return promise;
}

const AEROSOL_LATS = [-35, -10, 15, 30, 45, 58];
const AEROSOL_LONS = [-150, -110, -70, -30, 10, 50, 90, 130, 170];

export async function fetchGlobalAerosolData(
  forceRefresh = false,
): Promise<GlobalAerosolResponse> {
  const now = Date.now();
  if (!forceRefresh && aerosolCache && aerosolCache.expiresAt > now) {
    return { ...aerosolCache.data, cached: true };
  }
  if (!forceRefresh && aerosolInFlight) {
    return aerosolInFlight;
  }

  const run = async (): Promise<GlobalAerosolResponse> => {
    const pLats: string[] = [];
    const pLons: string[] = [];
    for (const la of AEROSOL_LATS) {
      for (const lo of AEROSOL_LONS) {
        pLats.push(String(la));
        pLons.push(String(lo));
      }
    }

    const url =
      `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${pLats.join(',')}&longitude=${pLons.join(',')}` +
      '&current=aerosol_optical_depth,pm2_5,pm10,dust,us_aqi,carbon_monoxide';

    let raw: unknown;
    try {
      raw = await fetchJsonWithRetry(url, 12000, 1);
    } catch (error) {
      if (aerosolCache) return { ...aerosolCache.data, cached: true };
      throw error instanceof Error
        ? new Error(`Unable to reach live global aerosol optical depth service: ${error.message}`)
        : new Error('Unable to reach live global aerosol optical depth service.');
    }

    const rows = Array.isArray(raw) ? raw : [raw];
  const points: AerosolGridPoint[] = [];

  let idx = 0;
  for (const lat of AEROSOL_LATS) {
    for (const lon of AEROSOL_LONS) {
      const entry = rows[idx] as
        | {
            current?: {
              aerosol_optical_depth?: number | null;
              pm2_5?: number | null;
              pm10?: number | null;
              dust?: number | null;
              us_aqi?: number | null;
              carbon_monoxide?: number | null;
            };
          }
        | undefined;
      idx += 1;
      const cur = entry?.current;
      if (!cur) continue;
      points.push({
        id: `aer-${lat}-${lon}`,
        lat,
        lon,
        region: classifyGeoRegion(lat, lon),
        aod: Number((cur.aerosol_optical_depth ?? 0).toFixed(2)),
        pm25: Number((cur.pm2_5 ?? 0).toFixed(1)),
        pm10: Number((cur.pm10 ?? 0).toFixed(1)),
        dust: Math.round(cur.dust ?? 0),
        co: Math.round(cur.carbon_monoxide ?? 0),
        usAqi: Math.round(cur.us_aqi ?? 0),
      });
    }
  }

  const hotspots = [...points]
    .sort(
      (a, b) =>
        b.aod * 100 + b.pm25 * 2 + b.dust * 0.5 - (a.aod * 100 + a.pm25 * 2 + a.dust * 0.5),
    )
    .slice(0, 8);

  const aods = points.map((p) => p.aod);
  const pm25s = points.map((p) => p.pm25);
  const pm10s = points.map((p) => p.pm10);
  const dusts = points.map((p) => p.dust);

  const data: GlobalAerosolResponse = {
    points,
    hotspots,
    maxAod: Number(Math.max(0, ...aods).toFixed(2)),
    avgAod:
      aods.length > 0
        ? Number((aods.reduce((acc, v) => acc + v, 0) / aods.length).toFixed(2))
        : 0,
    maxPm25: Number(Math.max(0, ...pm25s).toFixed(1)),
    maxPm10: Number(Math.max(0, ...pm10s).toFixed(1)),
    maxDust: Math.round(Math.max(0, ...dusts)),
    fetchedAt: now,
    cached: false,
  };

    aerosolCache = { data, expiresAt: Date.now() + AEROSOL_CACHE_TTL_MS };
    return data;
  };

  const promise = run().finally(() => {
    if (aerosolInFlight === promise) {
      aerosolInFlight = null;
    }
  });
  aerosolInFlight = promise;
  return promise;
}
