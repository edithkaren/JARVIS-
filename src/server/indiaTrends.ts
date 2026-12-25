import type {
  IndiaCityLiveSummary,
  IndiaCityTrendItem,
  IndiaCityWeather,
  IndiaTrendCategory,
  IndiaTrendsResponse,
  IndiaZone,
} from '../types/jarvis.ts';
import { validateExternalUrl } from './sandbox.ts';

type ConcreteIndiaCategory = Exclude<IndiaTrendCategory, 'all'>;
type ConcreteIndiaZone = Exclude<IndiaZone, 'all'>;

const OVERVIEW_CACHE_TTL_MS = 4 * 60 * 1000;
const CITY_CACHE_TTL_MS = 3 * 60 * 1000;

interface IndiaCitySpec {
  id: string;
  code: string;
  name: string;
  queryTerm: string;
  state: string;
  zone: ConcreteIndiaZone;
  lat: number;
  lon: number;
  specialty: string;
}

export const INDIA_CITIES: IndiaCitySpec[] = [
  {
    id: 'delhi',
    code: 'DEL',
    name: 'New Delhi',
    queryTerm: '"New Delhi" OR Delhi OR NCR OR Gurugram OR Noida',
    state: 'Delhi NCR',
    zone: 'north',
    lat: 28.6139,
    lon: 77.209,
    specialty: 'Policy, AI & Telecom Hub',
  },
  {
    id: 'mumbai',
    code: 'BOM',
    name: 'Mumbai',
    queryTerm: 'Mumbai',
    state: 'Maharashtra',
    zone: 'west',
    lat: 19.076,
    lon: 72.8777,
    specialty: 'Finance, FinTech & Media',
  },
  {
    id: 'bengaluru',
    code: 'BLR',
    name: 'Bengaluru',
    queryTerm: 'Bengaluru OR Bangalore',
    state: 'Karnataka',
    zone: 'south',
    lat: 12.9716,
    lon: 77.5946,
    specialty: 'Startups, AI & DeepTech',
  },
  {
    id: 'hyderabad',
    code: 'HYD',
    name: 'Hyderabad',
    queryTerm: 'Hyderabad',
    state: 'Telangana',
    zone: 'south',
    lat: 17.385,
    lon: 78.4867,
    specialty: 'Cloud, BioTech & Pharma',
  },
  {
    id: 'chennai',
    code: 'MAA',
    name: 'Chennai',
    queryTerm: 'Chennai',
    state: 'Tamil Nadu',
    zone: 'south',
    lat: 13.0827,
    lon: 80.2707,
    specialty: 'SaaS, EV & Manufacturing',
  },
  {
    id: 'kolkata',
    code: 'CCU',
    name: 'Kolkata',
    queryTerm: 'Kolkata',
    state: 'West Bengal',
    zone: 'east',
    lat: 22.5726,
    lon: 88.3639,
    specialty: 'Trade, Culture & IT',
  },
  {
    id: 'pune',
    code: 'PNQ',
    name: 'Pune',
    queryTerm: 'Pune',
    state: 'Maharashtra',
    zone: 'west',
    lat: 18.5204,
    lon: 73.8567,
    specialty: 'Auto, Mobility & EdTech',
  },
  {
    id: 'ahmedabad',
    code: 'AMD',
    name: 'Ahmedabad',
    queryTerm: 'Ahmedabad OR "GIFT City"',
    state: 'Gujarat',
    zone: 'west',
    lat: 23.0225,
    lon: 72.5714,
    specialty: 'GIFT City, Energy & Industry',
  },
  {
    id: 'jaipur',
    code: 'JAI',
    name: 'Jaipur',
    queryTerm: 'Jaipur',
    state: 'Rajasthan',
    zone: 'north',
    lat: 26.9124,
    lon: 75.7873,
    specialty: 'Tourism, D2C & Digital',
  },
  {
    id: 'lucknow',
    code: 'LKO',
    name: 'Lucknow',
    queryTerm: 'Lucknow',
    state: 'Uttar Pradesh',
    zone: 'north',
    lat: 26.8467,
    lon: 80.9462,
    specialty: 'Infra, Civic & Defence',
  },
  {
    id: 'indore',
    code: 'IDR',
    name: 'Indore',
    queryTerm: 'Indore',
    state: 'Madhya Pradesh',
    zone: 'central',
    lat: 22.7196,
    lon: 75.8577,
    specialty: 'Smart City, IT & Commerce',
  },
  {
    id: 'bhopal',
    code: 'BHO',
    name: 'Bhopal',
    queryTerm: 'Bhopal',
    state: 'Madhya Pradesh',
    zone: 'central',
    lat: 23.2599,
    lon: 77.4126,
    specialty: 'Governance & Clean Energy',
  },
  {
    id: 'chandigarh',
    code: 'IXC',
    name: 'Chandigarh',
    queryTerm: 'Chandigarh OR Mohali',
    state: 'Punjab / Haryana',
    zone: 'north',
    lat: 30.7333,
    lon: 76.7794,
    specialty: 'Tricity IT & Urban Design',
  },
  {
    id: 'kochi',
    code: 'COK',
    name: 'Kochi',
    queryTerm: 'Kochi OR Ernakulam',
    state: 'Kerala',
    zone: 'south',
    lat: 9.9312,
    lon: 76.2673,
    specialty: 'Ports, Startups & Marine',
  },
  {
    id: 'surat',
    code: 'STV',
    name: 'Surat',
    queryTerm: 'Surat',
    state: 'Gujarat',
    zone: 'west',
    lat: 21.1702,
    lon: 72.8311,
    specialty: 'Diamonds, Textiles & Solar',
  },
  {
    id: 'nagpur',
    code: 'NAG',
    name: 'Nagpur',
    queryTerm: 'Nagpur',
    state: 'Maharashtra',
    zone: 'central',
    lat: 21.1458,
    lon: 79.0882,
    specialty: 'Logistics, Aviation & MIHAN',
  },
  {
    id: 'bhubaneswar',
    code: 'BBI',
    name: 'Bhubaneswar',
    queryTerm: 'Bhubaneswar',
    state: 'Odisha',
    zone: 'east',
    lat: 20.2961,
    lon: 85.8245,
    specialty: 'Sports, Metals & IT SEZ',
  },
  {
    id: 'guwahati',
    code: 'GAU',
    name: 'Guwahati',
    queryTerm: 'Guwahati',
    state: 'Assam',
    zone: 'northeast',
    lat: 26.1445,
    lon: 91.7362,
    specialty: 'NE Gateway & Semicon',
  },
  {
    id: 'patna',
    code: 'PAT',
    name: 'Patna',
    queryTerm: 'Patna',
    state: 'Bihar',
    zone: 'east',
    lat: 25.5941,
    lon: 85.1376,
    specialty: 'Transit, EdTech & Infra',
  },
  {
    id: 'visakhapatnam',
    code: 'VTZ',
    name: 'Visakhapatnam',
    queryTerm: 'Visakhapatnam OR Vizag',
    state: 'Andhra Pradesh',
    zone: 'south',
    lat: 17.6868,
    lon: 83.2185,
    specialty: 'Port Economy & FinTech',
  },
];

let overviewCache: { response: IndiaTrendsResponse; expiresAt: number } | null = null;
let inFlightOverview: Promise<IndiaTrendsResponse> | null = null;
const cityDeepCache = new Map<string, { items: IndiaCityTrendItem[]; expiresAt: number }>();

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#039;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&rsquo;/g, "'")
    .replace(/&lsquo;/g, "'")
    .replace(/&rdquo;/g, '"')
    .replace(/&ldquo;/g, '"');
}

function cleanPlainText(raw: string, maxLen: number): string {
  const decoded = decodeHtmlEntities(raw);
  const stripped = decoded.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (stripped.length <= maxLen) return stripped;
  return `${stripped.slice(0, maxLen - 1).trimEnd()}…`;
}

function safeExternalUrlOrEmpty(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = decodeHtmlEntities(raw).trim();
  if (!trimmed) return '';
  try {
    return validateExternalUrl(trimmed).toString();
  } catch {
    return '';
  }
}

function formatPublishedLabel(tsMs: number): string {
  if (!tsMs || !Number.isFinite(tsMs)) return 'Live';
  const diffSec = Math.max(0, Math.floor((Date.now() - tsMs) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 14) return `${diffDay}d ago`;
  return new Date(tsMs).toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
}

function extractTagValue(block: string, tagName: string): string {
  const match = block.match(
    new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'i'),
  );
  return match ? match[1] : '';
}

function extractLinkFromEntry(block: string): string {
  const direct = extractTagValue(block, 'link');
  if (direct && /^https?:\/\//i.test(decodeHtmlEntities(direct).trim())) {
    return direct;
  }
  const attrMatch =
    block.match(/<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["']/i) ||
    block.match(/<link[^>]*href=["']([^"']+)["'][^>]*>/i);
  return attrMatch ? attrMatch[1] : direct;
}

function classifyIndiaTrend(text: string): { category: ConcreteIndiaCategory; tag: string } {
  const lower = text.toLowerCase();

  if (
    /\b(startup|funding|series [a-e]|seed round|unicorn|ai\b|llm|tech\b|software|saas|semiconductor|ev\b|electric vehicle|robotics|data cent(er|re)|chip|cloud|cyber|app launch|it park)\b/.test(
      lower,
    )
  ) {
    if (/\b(ai|llm|agent|generative)\b/.test(lower)) return { category: 'tech_startup', tag: 'AI & Tech' };
    if (/\b(startup|funding|seed|series [a-e]|unicorn)\b/.test(lower)) return { category: 'tech_startup', tag: 'Startup' };
    if (/\b(semiconductor|chip|fab)\b/.test(lower)) return { category: 'tech_startup', tag: 'Semicon' };
    if (/\b(ev|electric|battery)\b/.test(lower)) return { category: 'tech_startup', tag: 'EV & Mobility' };
    return { category: 'tech_startup', tag: 'Tech' };
  }

  if (
    /\b(summit|festival|fest\b|techfest|expo|conclave|concert|match|ipl|cricket|marathon|exhibition|hackathon|competition|championship|award|cultural|fair\b)\b/.test(
      lower,
    )
  ) {
    if (/\b(hackathon|competition|championship)\b/.test(lower)) return { category: 'events', tag: 'Competition' };
    if (/\b(cricket|ipl|match|football|marathon)\b/.test(lower)) return { category: 'events', tag: 'Sports' };
    if (/\b(summit|conclave|expo|fest|festival)\b/.test(lower)) return { category: 'events', tag: 'Live Event' };
    return { category: 'events', tag: 'Event' };
  }

  if (
    /\b(stock|sensex|nifty|ipo|market|bank|rbi|invest|revenue|profit|deal|export|real estate|property|gdp|inflation|economy|business|rupee|crore|million|billion|retail|mall|aviation|airline)\b/.test(
      lower,
    )
  ) {
    if (/\b(ipo|sensex|nifty|stock|market)\b/.test(lower)) return { category: 'business', tag: 'Markets' };
    if (/\b(invest|deal|crore|billion)\b/.test(lower)) return { category: 'business', tag: 'Investment' };
    return { category: 'business', tag: 'Business' };
  }

  if (
    /\b(metro|airport|highway|flyover|weather|rain|heatwave|aqi|pollution|traffic|police|court|election|civic|municipality|water|power|smart city|railway|train|vande bharat|alert|advisory)\b/.test(
      lower,
    )
  ) {
    if (/\b(weather|rain|heatwave|monsoon|storm|fog|aqi)\b/.test(lower)) return { category: 'civic', tag: 'Weather & AQI' };
    if (/\b(metro|airport|flyover|railway|vande bharat|traffic|highway)\b/.test(lower)) return { category: 'civic', tag: 'Transit & Infra' };
    return { category: 'civic', tag: 'City Update' };
  }

  return { category: 'trending', tag: 'Trending' };
}

function wmoWeatherCondition(code: number): string {
  if (code === 0) return 'Clear';
  if (code === 1 || code === 2) return 'Partly Cloudy';
  if (code === 3) return 'Overcast';
  if (code === 45 || code === 48) return 'Haze / Fog';
  if (code >= 51 && code <= 57) return 'Drizzle';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'Rain';
  if (code >= 71 && code <= 77) return 'Snow';
  if (code >= 95) return 'Thunderstorm';
  return 'Clear';
}

async function fetchIndiaCitiesWeather(): Promise<Map<string, IndiaCityWeather>> {
  const weatherMap = new Map<string, IndiaCityWeather>();
  try {
    const lats = INDIA_CITIES.map((c) => c.lat.toFixed(4)).join(',');
    const lons = INDIA_CITIES.map((c) => c.lon.toFixed(4)).join(',');
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code&timezone=Asia%2FKolkata`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(4500),
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return weatherMap;
    const raw = (await res.json()) as unknown;
    const rows = Array.isArray(raw) ? raw : [raw];
    INDIA_CITIES.forEach((city, idx) => {
      const entry = rows[idx] as
        | {
            current?: {
              temperature_2m?: number;
              relative_humidity_2m?: number;
              wind_speed_10m?: number;
              weather_code?: number;
            };
          }
        | undefined;
      const cur = entry?.current;
      if (!cur || typeof cur.temperature_2m !== 'number') return;
      const code = typeof cur.weather_code === 'number' ? cur.weather_code : 0;
      weatherMap.set(city.id, {
        tempC: Math.round(cur.temperature_2m),
        humidityPercent:
          typeof cur.relative_humidity_2m === 'number' ? Math.round(cur.relative_humidity_2m) : 0,
        windKmh: typeof cur.wind_speed_10m === 'number' ? Math.round(cur.wind_speed_10m) : 0,
        weatherCode: code,
        condition: wmoWeatherCondition(code),
      });
    });
  } catch {
    // Non-fatal: return empty weather map if Open-Meteo is unreachable.
  }
  return weatherMap;
}

function parseCityRss(
  xml: string,
  city: IndiaCitySpec,
  maxItems: number,
): IndiaCityTrendItem[] {
  const blockRegex = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  const items: IndiaCityTrendItem[] = [];
  const seenTitles = new Set<string>();
  let match: RegExpExecArray | null;

  while ((match = blockRegex.exec(xml)) !== null && items.length < maxItems) {
    const block = match[1];
    let title = cleanPlainText(extractTagValue(block, 'title'), 130);
    if (!title) continue;

    const url = safeExternalUrlOrEmpty(extractLinkFromEntry(block));
    if (!url) continue;

    const sourceName = cleanPlainText(extractTagValue(block, 'source'), 42) || 'India Wire';
    if (sourceName && title.endsWith(` - ${sourceName}`)) {
      title = title.slice(0, -(` - ${sourceName}`).length).trim();
    }

    const norm = title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 55);
    if (seenTitles.has(norm)) continue;
    seenTitles.add(norm);

    const rawSummary =
      extractTagValue(block, 'description') || extractTagValue(block, 'summary');
    let summary = cleanPlainText(rawSummary, 200);
    if (!summary || summary.toLowerCase().startsWith(title.toLowerCase().slice(0, 24))) {
      summary = `Live ${city.name} update via ${sourceName}. Open source link for full report.`;
    }

    const rawDate = extractTagValue(block, 'pubDate') || extractTagValue(block, 'published');
    const parsedDate = rawDate ? Date.parse(decodeHtmlEntities(rawDate).trim()) : NaN;
    const timestampMs = Number.isFinite(parsedDate) ? parsedDate : Date.now();
    const { category, tag } = classifyIndiaTrend(`${title} ${summary}`);

    items.push({
      id: `in_${city.id}_${items.length}_${timestampMs}`,
      cityId: city.id,
      cityName: city.name,
      state: city.state,
      title,
      summary,
      category,
      sourceName,
      publishedLabel: formatPublishedLabel(timestampMs),
      publishedAtMs: timestampMs,
      url,
      tag,
    });
  }

  return items.sort((a, b) => b.publishedAtMs - a.publishedAtMs);
}

async function fetchCityFeed(
  city: IndiaCitySpec,
  maxItems: number,
  whenWindow: '2d' | '4d',
): Promise<IndiaCityTrendItem[]> {
  const query = encodeURIComponent(`(${city.queryTerm}) when:${whenWindow}`);
  const url = `https://news.google.com/rss/search?q=${query}&hl=en-IN&gl=IN&ceid=IN:en`;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(5500),
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; JarvisWorldRadar/1.0)',
      Accept: 'application/rss+xml, application/xml, text/xml',
    },
  });
  if (!res.ok) {
    throw new Error(`${city.name} RSS HTTP ${res.status}`);
  }
  const xml = await res.text();
  return parseCityRss(xml, city, maxItems);
}

function computeCityHeatScore(items: IndiaCityTrendItem[]): number {
  if (items.length === 0) return 0;
  const now = Date.now();
  let freshScore = 0;
  for (const item of items) {
    const ageHours = Math.max(0, (now - item.publishedAtMs) / 3_600_000);
    if (ageHours <= 3) freshScore += 16;
    else if (ageHours <= 12) freshScore += 12;
    else if (ageHours <= 24) freshScore += 8;
    else freshScore += 5;
  }
  return Math.min(100, Math.round(freshScore));
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let nextIdx = 0;

  async function worker() {
    while (nextIdx < items.length) {
      const i = nextIdx++;
      try {
        const value = await fn(items[i]);
        results[i] = { status: 'fulfilled', value };
      } catch (reason) {
        results[i] = { status: 'rejected', reason };
      }
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

async function fetchOverviewInternal(forceRefresh: boolean): Promise<IndiaTrendsResponse> {
  const now = Date.now();
  if (!forceRefresh && overviewCache && overviewCache.expiresAt > now) {
    return { ...overviewCache.response, cached: true };
  }
  if (!forceRefresh && inFlightOverview) {
    return inFlightOverview;
  }

  const task = (async (): Promise<IndiaTrendsResponse> => {
    const start = Date.now();
    const [weatherMap, cityFeedResults] = await Promise.all([
      fetchIndiaCitiesWeather(),
      runWithConcurrency(INDIA_CITIES, 6, (city) => fetchCityFeed(city, 5, '2d')),
    ]);

    const categoryCounts: Record<ConcreteIndiaCategory, number> = {
      trending: 0,
      tech_startup: 0,
      business: 0,
      events: 0,
      civic: 0,
    };
    let totalTrends = 0;

    const cities: IndiaCityLiveSummary[] = INDIA_CITIES.map((city, idx) => {
      const settled = cityFeedResults[idx];
      const trends = settled?.status === 'fulfilled' ? settled.value : [];
      for (const item of trends) {
        categoryCounts[item.category] += 1;
        totalTrends += 1;
      }
      const top = trends[0];
      return {
        id: city.id,
        code: city.code,
        name: city.name,
        state: city.state,
        zone: city.zone,
        lat: city.lat,
        lon: city.lon,
        specialty: city.specialty,
        trendCount: trends.length,
        topHeadline: top?.title || `Live scan active for ${city.name}. Click Refresh to retry.`,
        topCategory: top?.category || 'trending',
        topSource: top?.sourceName || 'India Wire',
        topPublishedLabel: top?.publishedLabel || '--',
        topTag: top?.tag || 'Trending',
        heatScore: computeCityHeatScore(trends),
        weather: weatherMap.get(city.id) || null,
        trends,
      };
    });

    if (totalTrends === 0 && overviewCache) {
      return { ...overviewCache.response, cached: true };
    }

    const payload: IndiaTrendsResponse = {
      cities,
      zone: 'all',
      totalTrends,
      categoryCounts,
      fetchedAt: Date.now(),
      cached: false,
      durationMs: Date.now() - start,
    };

    overviewCache = {
      response: payload,
      expiresAt: Date.now() + OVERVIEW_CACHE_TTL_MS,
    };
    return payload;
  })();

  inFlightOverview = task;
  try {
    return await task;
  } finally {
    if (inFlightOverview === task) inFlightOverview = null;
  }
}

export async function fetchIndiaRadarTrends(options: {
  zone?: IndiaZone;
  cityId?: string;
  forceRefresh?: boolean;
}): Promise<IndiaTrendsResponse> {
  const zone: IndiaZone = options.zone || 'all';
  const cityId = options.cityId?.trim().toLowerCase() || '';
  const forceRefresh = Boolean(options.forceRefresh);

  const base = await fetchOverviewInternal(forceRefresh);

  // If a specific city is requested, upgrade that city's live trends to a deeper 12-item scan
  let cities = base.cities;
  if (cityId) {
    const spec = INDIA_CITIES.find((c) => c.id === cityId);
    if (spec) {
      const now = Date.now();
      const cachedCity = cityDeepCache.get(spec.id);
      let deepItems: IndiaCityTrendItem[] | null = null;
      if (!forceRefresh && cachedCity && cachedCity.expiresAt > now) {
        deepItems = cachedCity.items;
      } else {
        try {
          const fresh = await fetchCityFeed(spec, 12, '4d');
          if (fresh.length > 0) {
            deepItems = fresh;
            cityDeepCache.set(spec.id, {
              items: fresh,
              expiresAt: now + CITY_CACHE_TTL_MS,
            });
          }
        } catch {
          deepItems = null;
        }
      }

      if (deepItems && deepItems.length > 0) {
        cities = base.cities.map((c) => {
          if (c.id !== spec.id) return c;
          const top = deepItems![0];
          return {
            ...c,
            trends: deepItems!,
            trendCount: deepItems!.length,
            topHeadline: top.title,
            topCategory: top.category,
            topSource: top.sourceName,
            topPublishedLabel: top.publishedLabel,
            topTag: top.tag,
            heatScore: computeCityHeatScore(deepItems!),
          };
        });
      }
    }
  }

  const zoneCities = zone === 'all' ? cities : cities.filter((c) => c.zone === zone);

  const categoryCounts: Record<ConcreteIndiaCategory, number> = {
    trending: 0,
    tech_startup: 0,
    business: 0,
    events: 0,
    civic: 0,
  };
  let totalTrends = 0;
  for (const c of zoneCities) {
    for (const item of c.trends) {
      categoryCounts[item.category] += 1;
      totalTrends += 1;
    }
  }

  return {
    ...base,
    cities: zoneCities,
    zone,
    totalTrends,
    categoryCounts,
    ...(cityId ? { focusedCityId: cityId } : {}),
  };
}
