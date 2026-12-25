import type {
  WorldTrendCategory,
  WorldTrendEvent,
  WorldTrendRegion,
  WorldTrendsResponse,
} from '../types/jarvis.ts';
import { validateExternalUrl } from './sandbox.ts';

type ConcreteTrendCategory = Exclude<WorldTrendCategory, 'all'>;
type ConcreteRegion = Exclude<WorldTrendRegion, 'global'>;

const CACHE_TTL_MS = 4 * 60 * 1000;
let globalCache: { response: WorldTrendsResponse; expiresAt: number } | null = null;
let inFlightGlobal: Promise<WorldTrendsResponse> | null = null;

interface TrendFeedSpec {
  id: string;
  name: string;
  url: string;
  category: ConcreteTrendCategory;
  defaultHubIndex: number;
  defaultTag: string;
  kind: 'rss_or_atom' | 'hn_algolia';
}

interface GeoHub {
  name: string;
  country: string;
  region: ConcreteRegion;
  lat: number;
  lon: number;
  patterns: RegExp[];
}

const GEO_HUBS: GeoHub[] = [
  // Iconic Global Events / Venues & Major Cities (checked in order — more specific first)
  { name: 'Bengaluru', country: 'India', region: 'apac', lat: 12.97, lon: 77.59, patterns: [/\b(bengaluru|bangalore|bengaluru tech summit)\b/i] },
  { name: 'New Delhi', country: 'India', region: 'apac', lat: 28.61, lon: 77.21, patterns: [/\b(new delhi|delhi|india mobile congress|bharat mandapam|noida|gurugram|gurgaon)\b/i] },
  { name: 'Mumbai', country: 'India', region: 'apac', lat: 19.08, lon: 72.88, patterns: [/\b(mumbai|global fintech fest|iit bombay|techfest)\b/i] },
  { name: 'Hyderabad', country: 'India', region: 'apac', lat: 17.39, lon: 78.49, patterns: [/\b(hyderabad|t-hub|bioasia)\b/i] },
  { name: 'Chennai', country: 'India', region: 'apac', lat: 13.08, lon: 80.27, patterns: [/\b(chennai|iit madras|shaastra)\b/i] },
  { name: 'Pune', country: 'India', region: 'apac', lat: 18.52, lon: 73.86, patterns: [/\bpune\b/i] },
  { name: 'Kolkata', country: 'India', region: 'apac', lat: 22.57, lon: 88.36, patterns: [/\bkolkata\b/i] },
  { name: 'San Francisco', country: 'USA', region: 'americas', lat: 37.77, lon: -122.42, patterns: [/\b(san francisco|silicon valley|palo alto|mountain view|techcrunch disrupt|bay area|y combinator|dreamforce)\b/i] },
  { name: 'Las Vegas', country: 'USA', region: 'americas', lat: 36.17, lon: -115.14, patterns: [/\b(las vegas|\bces\s*20\d\d\b|\bces\b|aws re:invent|black hat|def con)\b/i] },
  { name: 'Austin', country: 'USA', region: 'americas', lat: 30.27, lon: -97.74, patterns: [/\b(austin|sxsw)\b/i] },
  { name: 'New York', country: 'USA', region: 'americas', lat: 40.71, lon: -74.01, patterns: [/\b(new york|nyc|manhattan|brooklyn)\b/i] },
  { name: 'Seattle', country: 'USA', region: 'americas', lat: 47.61, lon: -122.33, patterns: [/\b(seattle|redmond|microsoft build)\b/i] },
  { name: 'Boston', country: 'USA', region: 'americas', lat: 42.36, lon: -71.06, patterns: [/\b(boston|cambridge, ma|mit\b|harvard)\b/i] },
  { name: 'Miami', country: 'USA', region: 'americas', lat: 25.76, lon: -80.19, patterns: [/\b(miami|emerge americas)\b/i] },
  { name: 'Los Angeles', country: 'USA', region: 'americas', lat: 34.05, lon: -118.24, patterns: [/\b(los angeles|santa monica)\b/i] },
  { name: 'Chicago', country: 'USA', region: 'americas', lat: 41.88, lon: -87.63, patterns: [/\bchicago\b/i] },
  { name: 'Toronto', country: 'Canada', region: 'americas', lat: 43.65, lon: -79.38, patterns: [/\b(toronto|collision conference|waterloo)\b/i] },
  { name: 'Vancouver', country: 'Canada', region: 'americas', lat: 49.28, lon: -123.12, patterns: [/\bvancouver\b/i] },
  { name: 'São Paulo', country: 'Brazil', region: 'americas', lat: -23.55, lon: -46.63, patterns: [/\b(s[aã]o paulo|brazil|rio de janeiro|web summit rio)\b/i] },
  { name: 'Mexico City', country: 'Mexico', region: 'americas', lat: 19.43, lon: -99.13, patterns: [/\b(mexico city|mexico)\b/i] },
  { name: 'Buenos Aires', country: 'Argentina', region: 'americas', lat: -34.6, lon: -58.38, patterns: [/\b(buenos aires|argentina)\b/i] },
  { name: 'London', country: 'UK', region: 'emea', lat: 51.51, lon: -0.13, patterns: [/\b(london|london tech week|united kingdom|\buk\b|britain|british|cambridge|oxford)\b/i] },
  { name: 'Barcelona', country: 'Spain', region: 'emea', lat: 41.39, lon: 2.17, patterns: [/\b(barcelona|\bmwc\b|mobile world congress)\b/i] },
  { name: 'Madrid', country: 'Spain', region: 'emea', lat: 40.42, lon: -3.7, patterns: [/\b(madrid|spain)\b/i] },
  { name: 'Lisbon', country: 'Portugal', region: 'emea', lat: 38.72, lon: -9.14, patterns: [/\b(lisbon|portugal|web summit(?! rio| qatar| vancouver))\b/i] },
  { name: 'Paris', country: 'France', region: 'emea', lat: 48.86, lon: 2.35, patterns: [/\b(paris|vivatech|viva tech|france|french)\b/i] },
  { name: 'Berlin', country: 'Germany', region: 'emea', lat: 52.52, lon: 13.4, patterns: [/\b(berlin|\bifa\b|germany|german|munich|hannover|cebit)\b/i] },
  { name: 'Amsterdam', country: 'Netherlands', region: 'emea', lat: 52.37, lon: 4.9, patterns: [/\b(amsterdam|netherlands|tnw conference)\b/i] },
  { name: 'Dublin', country: 'Ireland', region: 'emea', lat: 53.35, lon: -6.26, patterns: [/\b(dublin|ireland)\b/i] },
  { name: 'Davos', country: 'Switzerland', region: 'emea', lat: 46.8, lon: 9.84, patterns: [/\b(davos|world economic forum|\bwef\b|zurich|geneva|switzerland|swiss)\b/i] },
  { name: 'Helsinki', country: 'Finland', region: 'emea', lat: 60.17, lon: 24.94, patterns: [/\b(helsinki|slush|finland)\b/i] },
  { name: 'Stockholm', country: 'Sweden', region: 'emea', lat: 59.33, lon: 18.07, patterns: [/\b(stockholm|sweden)\b/i] },
  { name: 'Milan', country: 'Italy', region: 'emea', lat: 45.46, lon: 9.19, patterns: [/\b(milan|rome|italy)\b/i] },
  { name: 'Warsaw', country: 'Poland', region: 'emea', lat: 52.23, lon: 21.01, patterns: [/\b(warsaw|poland|krakow)\b/i] },
  { name: 'Dubai', country: 'UAE', region: 'emea', lat: 25.2, lon: 55.27, patterns: [/\b(dubai|gitex|abu dhabi|\buae\b|emirates|expand north star)\b/i] },
  { name: 'Riyadh', country: 'Saudi Arabia', region: 'emea', lat: 24.71, lon: 46.68, patterns: [/\b(riyadh|saudi|leap\s*20\d\d|fii\b|future investment initiative)\b/i] },
  { name: 'Doha', country: 'Qatar', region: 'emea', lat: 25.29, lon: 51.53, patterns: [/\b(doha|qatar|web summit qatar)\b/i] },
  { name: 'Tel Aviv', country: 'Israel', region: 'emea', lat: 32.09, lon: 34.78, patterns: [/\b(tel aviv|israel)\b/i] },
  { name: 'Lagos', country: 'Nigeria', region: 'emea', lat: 6.52, lon: 3.38, patterns: [/\b(lagos|nigeria|africa tech)\b/i] },
  { name: 'Nairobi', country: 'Kenya', region: 'emea', lat: -1.29, lon: 36.82, patterns: [/\b(nairobi|kenya)\b/i] },
  { name: 'Cape Town', country: 'South Africa', region: 'emea', lat: -33.92, lon: 18.42, patterns: [/\b(cape town|johannesburg|south africa)\b/i] },
  { name: 'Cairo', country: 'Egypt', region: 'emea', lat: 30.04, lon: 31.24, patterns: [/\b(cairo|egypt)\b/i] },
  { name: 'Singapore', country: 'Singapore', region: 'apac', lat: 1.35, lon: 103.82, patterns: [/\b(singapore|token2049|switch singapore|fintech festival)\b/i] },
  { name: 'Tokyo', country: 'Japan', region: 'apac', lat: 35.68, lon: 139.69, patterns: [/\b(tokyo|japan|japanese|susHi tech|ceatec)\b/i] },
  { name: 'Seoul', country: 'South Korea', region: 'apac', lat: 37.57, lon: 126.98, patterns: [/\b(seoul|south korea|korean|korea)\b/i] },
  { name: 'Taipei', country: 'Taiwan', region: 'apac', lat: 25.03, lon: 121.57, patterns: [/\b(taipei|computex|taiwan|tsmc)\b/i] },
  { name: 'Shanghai', country: 'China', region: 'apac', lat: 31.23, lon: 121.47, patterns: [/\b(shanghai|waic)\b/i] },
  { name: 'Beijing', country: 'China', region: 'apac', lat: 39.9, lon: 116.41, patterns: [/\b(beijing|zhongguancun)\b/i] },
  { name: 'Shenzhen', country: 'China', region: 'apac', lat: 22.54, lon: 114.06, patterns: [/\b(shenzhen|guangzhou|china|chinese)\b/i] },
  { name: 'Hong Kong', country: 'Hong Kong', region: 'apac', lat: 22.32, lon: 114.17, patterns: [/\bhong kong\b/i] },
  { name: 'Bangkok', country: 'Thailand', region: 'apac', lat: 13.76, lon: 100.5, patterns: [/\b(bangkok|thailand)\b/i] },
  { name: 'Jakarta', country: 'Indonesia', region: 'apac', lat: -6.21, lon: 106.85, patterns: [/\b(jakarta|indonesia|bali)\b/i] },
  { name: 'Kuala Lumpur', country: 'Malaysia', region: 'apac', lat: 3.14, lon: 101.69, patterns: [/\b(kuala lumpur|malaysia)\b/i] },
  { name: 'Sydney', country: 'Australia', region: 'apac', lat: -33.87, lon: 151.21, patterns: [/\b(sydney|melbourne|australia|sxsw sydney)\b/i] },
  // Broad country fallbacks
  { name: 'India', country: 'India', region: 'apac', lat: 22.5, lon: 78.96, patterns: [/\b(india|indian|bharat)\b/i] },
  { name: 'United States', country: 'USA', region: 'americas', lat: 39.83, lon: -98.58, patterns: [/\b(united states|u\.s\.|\busa\b|american|washington|california|texas)\b/i] },
  { name: 'Europe', country: 'EU', region: 'emea', lat: 50.11, lon: 8.68, patterns: [/\b(europe|european|\beu\b|brussels)\b/i] },
  { name: 'Asia-Pacific', country: 'APAC', region: 'apac', lat: 14.6, lon: 120.98, patterns: [/\b(asia|apac|southeast asia|vietnam|manila|philippines)\b/i] },
];

const FALLBACK_HUB_ROTATION: GeoHub[] = [
  GEO_HUBS[7],  // San Francisco
  GEO_HUBS[21], // London
  GEO_HUBS[0],  // Bengaluru
  GEO_HUBS[42], // Singapore
  GEO_HUBS[34], // Dubai
  GEO_HUBS[43], // Tokyo
  GEO_HUBS[25], // Berlin
  GEO_HUBS[10], // New York
  GEO_HUBS[1],  // New Delhi
  GEO_HUBS[24], // Paris
  GEO_HUBS[53], // Sydney
  GEO_HUBS[18], // São Paulo
];

const TREND_FEEDS: TrendFeedSpec[] = [
  // Trending Technologies (Global)
  {
    id: 'tech_global',
    name: 'Global Tech Wire',
    url: 'https://news.google.com/rss/search?q=(emerging+technology+OR+quantum+computing+OR+robotics+OR+AI+breakthrough+OR+semiconductor)+when:7d&hl=en-US&gl=US&ceid=US:en',
    category: 'trending_tech',
    defaultHubIndex: 0,
    defaultTag: 'Frontier Tech',
    kind: 'rss_or_atom',
  },
  {
    id: 'tech_hn',
    name: 'Hacker News',
    url: 'https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=10',
    category: 'trending_tech',
    defaultHubIndex: 0,
    defaultTag: 'Trending Tech',
    kind: 'hn_algolia',
  },
  // Business Summits & Global Forums
  {
    id: 'summits_global',
    name: 'Global Summits',
    url: 'https://news.google.com/rss/search?q=(business+summit+OR+global+economic+forum+OR+AI+summit+OR+tech+conference+OR+leadership+summit)+when:14d&hl=en-US&gl=US&ceid=US:en',
    category: 'business_summit',
    defaultHubIndex: 1,
    defaultTag: 'Business Summit',
    kind: 'rss_or_atom',
  },
  {
    id: 'summits_india',
    name: 'India Summits',
    url: 'https://news.google.com/rss/search?q=(India+summit+OR+fintech+fest+OR+startup+conclave+OR+tech+summit)+when:14d&hl=en-IN&gl=IN&ceid=IN:en',
    category: 'business_summit',
    defaultHubIndex: 8,
    defaultTag: 'India Summit',
    kind: 'rss_or_atom',
  },
  // Hackathons & Global Competitions
  {
    id: 'competitions_global',
    name: 'Competitions Wire',
    url: 'https://news.google.com/rss/search?q=(hackathon+OR+pitch+competition+OR+AI+competition+OR+coding+championship+OR+robotics+challenge)+when:21d&hl=en-US&gl=US&ceid=US:en',
    category: 'competition',
    defaultHubIndex: 6,
    defaultTag: 'Competition',
    kind: 'rss_or_atom',
  },
  {
    id: 'competitions_india',
    name: 'Asia Competitions',
    url: 'https://news.google.com/rss/search?q=(hackathon+OR+startup+challenge+OR+innovation+competition+India+OR+Singapore+OR+Japan)+when:21d&hl=en-IN&gl=IN&ceid=IN:en',
    category: 'competition',
    defaultHubIndex: 2,
    defaultTag: 'Hackathon',
    kind: 'rss_or_atom',
  },
  // Startups & Funding Worldwide
  {
    id: 'startups_global',
    name: 'Global Startups',
    url: 'https://news.google.com/rss/search?q=(startup+raises+OR+seed+round+OR+series+A+OR+unicorn+OR+accelerator+demo+day)+when:7d&hl=en-US&gl=US&ceid=US:en',
    category: 'startup',
    defaultHubIndex: 7,
    defaultTag: 'Startup & VC',
    kind: 'rss_or_atom',
  },
  {
    id: 'startups_india',
    name: 'India Startups',
    url: 'https://news.google.com/rss/search?q=(Indian+startup+funding+OR+Bengaluru+startup+OR+Mumbai+fintech+startup)+when:7d&hl=en-IN&gl=IN&ceid=IN:en',
    category: 'startup',
    defaultHubIndex: 2,
    defaultTag: 'India Startup',
    kind: 'rss_or_atom',
  },
  // Live Tech Fests & Expos
  {
    id: 'fests_global',
    name: 'Global Tech Fests',
    url: 'https://news.google.com/rss/search?q=("tech fest"+OR+"Web Summit"+OR+GITEX+OR+MWC+OR+CES+OR+VivaTech+OR+Computex+OR+Slush+OR+"tech week")+when:21d&hl=en-US&gl=US&ceid=US:en',
    category: 'tech_fest',
    defaultHubIndex: 4,
    defaultTag: 'Tech Fest',
    kind: 'rss_or_atom',
  },
  {
    id: 'fests_india',
    name: 'Tech Fests Asia',
    url: 'https://news.google.com/rss/search?q=(techfest+OR+"tech fest"+OR+"developer festival"+OR+IIT+tech+fest+OR+"Bengaluru Tech Summit"+OR+"India Mobile Congress")+when:21d&hl=en-IN&gl=IN&ceid=IN:en',
    category: 'tech_fest',
    defaultHubIndex: 8,
    defaultTag: 'Live Tech Fest',
    kind: 'rss_or_atom',
  },
];

interface ParsedTrendInternal extends WorldTrendEvent {
  timestampMs: number;
}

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
  const stripped = decoded
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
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
  return new Date(tsMs).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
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

function inferCategory(text: string, fallback: ConcreteTrendCategory): ConcreteTrendCategory {
  const lower = text.toLowerCase();
  if (/\b(hackathon|pitch competition|coding competition|robotics challenge|innovation challenge|championship|olympiad|kaggle)\b/.test(lower)) {
    return 'competition';
  }
  if (/\b(tech\s*fest|techfest|web summit|gitex|mwc|ces\s*20\d\d|vivatech|computex|slush|sxsw|devcon|tech week|mobile congress|expo)\b/.test(lower)) {
    return 'tech_fest';
  }
  if (/\b(summit|economic forum|leadership forum|conclave|world forum|global conference|keynote)\b/.test(lower)) {
    return 'business_summit';
  }
  if (/\b(startup|series [a-e]|seed round|pre-seed|raised \$|venture capital|unicorn|accelerator|demo day|y combinator)\b/.test(lower)) {
    return 'startup';
  }
  return fallback;
}

function resolveTag(text: string, fallback: string): string {
  const lower = text.toLowerCase();
  if (/\bhackathon\b/.test(lower)) return 'Hackathon';
  if (/\bpitch\b/.test(lower)) return 'Pitch Event';
  if (/\bfintech\b/.test(lower)) return 'FinTech';
  if (/\bquantum\b/.test(lower)) return 'Quantum';
  if (/\brobot|humanoid|drone\b/.test(lower)) return 'Robotics';
  if (/\bsemiconductor|chip|gpu|nvidia\b/.test(lower)) return 'Semiconductors';
  if (/\b(ai|llm|agent|generative)\b/.test(lower)) return 'AI & ML';
  if (/\b(climate|green tech|clean energy|ev\b)\b/.test(lower)) return 'CleanTech';
  if (/\b(biotech|healthtech|medtech)\b/.test(lower)) return 'BioTech';
  if (/\b(web3|crypto|blockchain)\b/.test(lower)) return 'Web3';
  if (/\b(funding|seed|series [a-e]|unicorn)\b/.test(lower)) return 'Funding';
  return fallback;
}

function hashOffset(seed: string): { dLat: number; dLon: number } {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) {
    h = (h * 31 + seed.charCodeAt(i)) | 0;
  }
  const angle = ((Math.abs(h) % 360) * Math.PI) / 180;
  const mag = 0.8 + ((Math.abs(h >> 4) % 10) / 10) * 2.2;
  return {
    dLat: Math.sin(angle) * mag,
    dLon: Math.cos(angle) * mag,
  };
}

function resolveLocation(
  text: string,
  spec: TrendFeedSpec,
  index: number,
): {
  locationName: string;
  country: string;
  region: ConcreteRegion;
  lat: number;
  lon: number;
  exactGeo: boolean;
} {
  for (const hub of GEO_HUBS) {
    if (hub.patterns.some((p) => p.test(text))) {
      const off = hashOffset(`${text}_${index}`);
      return {
        locationName: hub.name,
        country: hub.country,
        region: hub.region,
        lat: Number((hub.lat + off.dLat * 0.45).toFixed(2)),
        lon: Number((hub.lon + off.dLon * 0.45).toFixed(2)),
        exactGeo: true,
      };
    }
  }

  const fallback =
    FALLBACK_HUB_ROTATION[(spec.defaultHubIndex + index) % FALLBACK_HUB_ROTATION.length];
  const off = hashOffset(`${spec.id}_${index}_${text.slice(0, 12)}`);
  return {
    locationName: fallback.name,
    country: fallback.country,
    region: fallback.region,
    lat: Number((fallback.lat + off.dLat).toFixed(2)),
    lon: Number((fallback.lon + off.dLon).toFixed(2)),
    exactGeo: false,
  };
}

function parseRssFeed(xml: string, spec: TrendFeedSpec): ParsedTrendInternal[] {
  const isAtom = /<feed[\s>]/i.test(xml) && /<entry[\s>]/i.test(xml);
  const blockRegex = isAtom
    ? /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi
    : /<item\b[^>]*>([\s\S]*?)<\/item>/gi;

  const items: ParsedTrendInternal[] = [];
  let match: RegExpExecArray | null;

  while ((match = blockRegex.exec(xml)) !== null && items.length < 10) {
    const block = match[1];
    let title = cleanPlainText(extractTagValue(block, 'title'), 135);
    if (!title) continue;

    const url = safeExternalUrlOrEmpty(extractLinkFromEntry(block));
    if (!url) continue;

    const gnewsSource = cleanPlainText(extractTagValue(block, 'source'), 48);
    if (gnewsSource && title.endsWith(` - ${gnewsSource}`)) {
      title = title.slice(0, -(` - ${gnewsSource}`).length).trim();
    }

    const rawSummary =
      extractTagValue(block, 'description') ||
      extractTagValue(block, 'summary') ||
      extractTagValue(block, 'content');
    let summary = cleanPlainText(rawSummary, 220);
    if (!summary || summary.toLowerCase().startsWith(title.toLowerCase().slice(0, 28))) {
      summary = `Live report via ${gnewsSource || spec.name}. Open the source article for event details and registration.`;
    }

    const rawDate =
      extractTagValue(block, 'pubDate') ||
      extractTagValue(block, 'published') ||
      extractTagValue(block, 'updated');
    const parsedDate = rawDate ? Date.parse(decodeHtmlEntities(rawDate).trim()) : NaN;
    const timestampMs = Number.isFinite(parsedDate) ? parsedDate : Date.now();

    const combined = `${title} ${summary}`;
    const loc = resolveLocation(combined, spec, items.length);

    items.push({
      id: `${spec.id}_${items.length}_${timestampMs}`,
      title,
      summary,
      category: inferCategory(combined, spec.category),
      locationName: loc.locationName,
      country: loc.country,
      region: loc.region,
      lat: loc.lat,
      lon: loc.lon,
      sourceName: gnewsSource || spec.name,
      publishedLabel: formatPublishedLabel(timestampMs),
      url,
      tag: resolveTag(combined, spec.defaultTag),
      exactGeo: loc.exactGeo,
      timestampMs,
    });
  }

  return items;
}

interface HnHit {
  objectID?: string;
  title?: string;
  url?: string;
  points?: number;
  num_comments?: number;
  created_at_i?: number;
}

function parseHnFeed(jsonText: string, spec: TrendFeedSpec): ParsedTrendInternal[] {
  let parsed: { hits?: HnHit[] };
  try {
    parsed = JSON.parse(jsonText) as { hits?: HnHit[] };
  } catch {
    return [];
  }
  const hits = Array.isArray(parsed.hits) ? parsed.hits : [];
  const items: ParsedTrendInternal[] = [];

  for (const hit of hits) {
    const title = cleanPlainText(hit.title || '', 135);
    if (!title) continue;
    const fallbackUrl = hit.objectID
      ? `https://news.ycombinator.com/item?id=${encodeURIComponent(hit.objectID)}`
      : '';
    const url = safeExternalUrlOrEmpty(hit.url || fallbackUrl);
    if (!url) continue;

    const pts = typeof hit.points === 'number' ? hit.points : 0;
    const comments = typeof hit.num_comments === 'number' ? hit.num_comments : 0;
    const ts =
      typeof hit.created_at_i === 'number' && hit.created_at_i > 0
        ? hit.created_at_i * 1000
        : Date.now();
    const loc = resolveLocation(title, spec, items.length);

    items.push({
      id: `${spec.id}_${hit.objectID || items.length}`,
      title,
      summary: `${pts} points · ${comments} comments trending on Hacker News.`,
      category: inferCategory(title, spec.category),
      locationName: loc.locationName,
      country: loc.country,
      region: loc.region,
      lat: loc.lat,
      lon: loc.lon,
      sourceName: 'Hacker News',
      publishedLabel: formatPublishedLabel(ts),
      url,
      tag: resolveTag(title, spec.defaultTag),
      exactGeo: loc.exactGeo,
      timestampMs: ts,
    });
  }
  return items;
}

async function fetchTrendSource(spec: TrendFeedSpec): Promise<ParsedTrendInternal[]> {
  const res = await fetch(spec.url, {
    signal: AbortSignal.timeout(6000),
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; JarvisWorldRadar/1.0)',
      Accept: 'application/rss+xml, application/atom+xml, application/xml, application/json, text/xml',
    },
  });
  if (!res.ok) {
    throw new Error(`${spec.name} HTTP ${res.status}`);
  }
  const body = await res.text();
  return spec.kind === 'hn_algolia' ? parseHnFeed(body, spec) : parseRssFeed(body, spec);
}

function interleaveByCategory(items: ParsedTrendInternal[], limit: number): ParsedTrendInternal[] {
  const order: ConcreteTrendCategory[] = [
    'trending_tech',
    'business_summit',
    'tech_fest',
    'startup',
    'competition',
  ];
  const buckets = new Map<ConcreteTrendCategory, ParsedTrendInternal[]>();
  for (const cat of order) buckets.set(cat, []);
  for (const item of items) {
    buckets.get(item.category)?.push(item);
  }

  const out: ParsedTrendInternal[] = [];
  let added = true;
  while (out.length < limit && added) {
    added = false;
    for (const cat of order) {
      const bucket = buckets.get(cat);
      if (bucket && bucket.length > 0) {
        out.push(bucket.shift()!);
        added = true;
        if (out.length >= limit) break;
      }
    }
  }
  return out;
}

async function fetchAllGlobalTrendsInternal(forceRefresh: boolean): Promise<WorldTrendsResponse> {
  const now = Date.now();
  if (!forceRefresh && globalCache && globalCache.expiresAt > now) {
    return { ...globalCache.response, cached: true };
  }
  if (!forceRefresh && inFlightGlobal) {
    return inFlightGlobal;
  }

  const task = (async (): Promise<WorldTrendsResponse> => {
    const start = Date.now();
    const settled = await Promise.allSettled(TREND_FEEDS.map((s) => fetchTrendSource(s)));
    const allItems: ParsedTrendInternal[] = [];
    for (const r of settled) {
      if (r.status === 'fulfilled') allItems.push(...r.value);
    }

    if (allItems.length === 0) {
      if (globalCache) return { ...globalCache.response, cached: true };
      throw new Error('Unable to reach live global trend and event feeds right now.');
    }

    // Prioritize items with exact geo matches and fresher timestamps
    allItems.sort((a, b) => {
      if (a.exactGeo !== b.exactGeo) return a.exactGeo ? -1 : 1;
      return b.timestampMs - a.timestampMs;
    });

    const seenUrls = new Set<string>();
    const seenTitles = new Set<string>();
    const deduped: ParsedTrendInternal[] = [];

    for (const item of allItems) {
      const normTitle = item.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 60);
      if (seenUrls.has(item.url) || seenTitles.has(normTitle)) continue;
      seenUrls.add(item.url);
      seenTitles.add(normTitle);
      deduped.push(item);
    }

    const interleaved = interleaveByCategory(deduped, 50);
    const counts: Record<ConcreteTrendCategory, number> = {
      trending_tech: 0,
      business_summit: 0,
      competition: 0,
      startup: 0,
      tech_fest: 0,
    };
    const events: WorldTrendEvent[] = interleaved.map(({ timestampMs, ...rest }) => {
      counts[rest.category] += 1;
      return { ...rest, publishedAtMs: timestampMs };
    });

    const payload: WorldTrendsResponse = {
      category: 'all',
      region: 'global',
      events,
      counts,
      fetchedAt: Date.now(),
      cached: false,
      durationMs: Date.now() - start,
    };

    globalCache = {
      response: payload,
      expiresAt: Date.now() + CACHE_TTL_MS,
    };
    return payload;
  })();

  inFlightGlobal = task;
  try {
    return await task;
  } finally {
    if (inFlightGlobal === task) inFlightGlobal = null;
  }
}

export async function fetchWorldRadarTrends(
  category: WorldTrendCategory = 'all',
  region: WorldTrendRegion = 'global',
  forceRefresh = false,
): Promise<WorldTrendsResponse> {
  const base = await fetchAllGlobalTrendsInternal(forceRefresh);
  const regionFiltered =
    region === 'global' ? base.events : base.events.filter((e) => e.region === region);

  const counts: Record<ConcreteTrendCategory, number> = {
    trending_tech: 0,
    business_summit: 0,
    competition: 0,
    startup: 0,
    tech_fest: 0,
  };
  for (const e of regionFiltered) counts[e.category] += 1;

  const events =
    category === 'all'
      ? regionFiltered
      : regionFiltered.filter((e) => e.category === category);

  return {
    ...base,
    category,
    region,
    events,
    counts,
  };
}
