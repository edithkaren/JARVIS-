import type {
  GroundingSource,
  LiveFeedCategory,
  LiveFeedNewsResponse,
  LiveNewsItem,
} from '../types/jarvis.ts';
import { validateExternalUrl } from './sandbox.ts';

const NEWS_CACHE_TTL_MS = 3 * 60 * 1000;
const newsCache = new Map<LiveFeedCategory, { response: LiveFeedNewsResponse; expiresAt: number }>();
const inFlightRequests = new Map<LiveFeedCategory, Promise<LiveFeedNewsResponse>>();

type ConcreteCategory = Exclude<LiveFeedCategory, 'all'>;

interface FeedSourceSpec {
  id: string;
  name: string;
  url: string;
  category: ConcreteCategory;
  kind: 'rss_or_atom' | 'hn_algolia';
  defaultTopic: string;
}

const FEED_SOURCES: FeedSourceSpec[] = [
  // Global Technology
  {
    id: 'ars',
    name: 'Ars Technica',
    url: 'https://feeds.arstechnica.com/arstechnica/technology-lab',
    category: 'world_tech',
    kind: 'rss_or_atom',
    defaultTopic: 'Global Tech',
  },
  {
    id: 'verge',
    name: 'The Verge',
    url: 'https://www.theverge.com/rss/index.xml',
    category: 'world_tech',
    kind: 'rss_or_atom',
    defaultTopic: 'Tech & Hardware',
  },
  {
    id: 'wired',
    name: 'Wired',
    url: 'https://www.wired.com/feed/rss',
    category: 'world_tech',
    kind: 'rss_or_atom',
    defaultTopic: 'World Tech',
  },
  {
    id: 'hn_front',
    name: 'Hacker News',
    url: 'https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=12',
    category: 'world_tech',
    kind: 'hn_algolia',
    defaultTopic: 'Engineering & Tech',
  },

  // Global Business & Tech Economy
  {
    id: 'cnbc_biz',
    name: 'CNBC Business',
    url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10001147',
    category: 'business',
    kind: 'rss_or_atom',
    defaultTopic: 'Global Business',
  },
  {
    id: 'cnbc_tech',
    name: 'CNBC Tech',
    url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=19854910',
    category: 'business',
    kind: 'rss_or_atom',
    defaultTopic: 'Tech Markets',
  },

  // Startups & Venture Capital
  {
    id: 'gnews_startups',
    name: 'Startup Wire',
    url: 'https://news.google.com/rss/search?q=tech+startup+funding+OR+venture+capital+when:3d&hl=en-US&gl=US&ceid=US:en',
    category: 'startups',
    kind: 'rss_or_atom',
    defaultTopic: 'Startups & VC',
  },
  {
    id: 'hn_startups',
    name: 'Hacker News',
    url: 'https://hn.algolia.com/api/v1/search_by_date?query=startup+OR+funding+OR+launch&tags=story&hitsPerPage=10',
    category: 'startups',
    kind: 'hn_algolia',
    defaultTopic: 'Founders & Launches',
  },

  // AI Tools & Technologies
  {
    id: 'gnews_ai',
    name: 'AI Wire',
    url: 'https://news.google.com/rss/search?q=AI+tools+OR+LLM+OR+AI+agent+when:2d&hl=en-US&gl=US&ceid=US:en',
    category: 'ai_tools',
    kind: 'rss_or_atom',
    defaultTopic: 'AI Tools & LLMs',
  },
  {
    id: 'mit_tr',
    name: 'MIT Tech Review',
    url: 'https://www.technologyreview.com/feed/',
    category: 'ai_tools',
    kind: 'rss_or_atom',
    defaultTopic: 'AI & Frontier Tech',
  },
  {
    id: 'hf_blog',
    name: 'Hugging Face',
    url: 'https://huggingface.co/blog/feed.xml',
    category: 'ai_tools',
    kind: 'rss_or_atom',
    defaultTopic: 'Open AI Models',
  },
  {
    id: 'hn_ai',
    name: 'Hacker News',
    url: 'https://hn.algolia.com/api/v1/search?query=AI+OR+LLM+OR+agent&tags=story&hitsPerPage=12',
    category: 'ai_tools',
    kind: 'hn_algolia',
    defaultTopic: 'AI Engineering',
  },
];

interface ParsedInternalItem extends LiveNewsItem {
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
  if (!tsMs || !Number.isFinite(tsMs)) return 'Trending';
  const diffSec = Math.max(0, Math.floor((Date.now() - tsMs) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(tsMs).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function inferCategoryOverride(
  text: string,
  fallback: ConcreteCategory,
): ConcreteCategory {
  const lower = text.toLowerCase();
  if (/\b(openai|anthropic|claude|gemini|deepseek|mistral|hugging\s*face|llm|ai tool|ai agent|copilot|generative ai|diffusion|inference|transformer)\b/.test(lower)) {
    return 'ai_tools';
  }
  if (/\b(series [a-d]|seed round|pre-seed|venture capital|\bvc\b|unicorn|raised \$\d+|y combinator|startup)\b/.test(lower)) {
    return 'startups';
  }
  if (/\b(earnings|ipo|merger|acquisition|revenue|stock|nasdaq|s&p|fed|tariff|inflation|quarterly|billion-dollar)\b/.test(lower)) {
    return 'business';
  }
  return fallback;
}

function inferTopicTag(text: string, defaultTopic: string): string {
  const lower = text.toLowerCase();
  if (/\b(agent|copilot|assistant|workflow)\b/.test(lower)) return 'AI Agents';
  if (/\b(llm|gpt|claude|gemini|deepseek|model|open[- ]weights)\b/.test(lower)) return 'AI Models';
  if (/\b(chip|gpu|nvidia|amd|tsmc|semiconductor|silicon)\b/.test(lower)) return 'Semiconductors';
  if (/\b(funding|seed|series [a-d]|venture|raised|valuation)\b/.test(lower)) return 'Venture Funding';
  if (/\b(cyber|security|breach|zero[- ]day|ransomware|vulnerability)\b/.test(lower)) return 'Cybersecurity';
  if (/\b(cloud|aws|azure|kubernetes|devops|infrastructure)\b/.test(lower)) return 'Cloud Infra';
  if (/\b(robot|humanoid|autonomous|drone)\b/.test(lower)) return 'Robotics';
  if (/\b(earnings|market|ipo|merger|acquir|stock|economy)\b/.test(lower)) return 'Markets & M&A';
  return defaultTopic;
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

function parseRssOrAtomFeed(xml: string, spec: FeedSourceSpec): ParsedInternalItem[] {
  const isAtom = /<feed[\s>]/i.test(xml) && /<entry[\s>]/i.test(xml);
  const blockRegex = isAtom ? /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi : /<item\b[^>]*>([\s\S]*?)<\/item>/gi;

  const items: ParsedInternalItem[] = [];
  let match: RegExpExecArray | null;

  while ((match = blockRegex.exec(xml)) !== null && items.length < 14) {
    const block = match[1];
    let title = cleanPlainText(extractTagValue(block, 'title'), 135);
    if (!title) continue;

    const rawLink = extractLinkFromEntry(block);
    const url = safeExternalUrlOrEmpty(rawLink);
    if (!url) continue;

    // Google News embeds publisher in <source> and appends " - Publisher" to title
    const gnewsSource = cleanPlainText(extractTagValue(block, 'source'), 50);
    if (gnewsSource && title.endsWith(` - ${gnewsSource}`)) {
      title = title.slice(0, -(` - ${gnewsSource}`).length).trim();
    }

    const rawSummary =
      extractTagValue(block, 'description') ||
      extractTagValue(block, 'summary') ||
      extractTagValue(block, 'content');
    let summary = cleanPlainText(rawSummary, 240);

    // Google News descriptions often repeat the headline + publisher link; replace repetitive fluff cleanly
    if (!summary || summary.toLowerCase().startsWith(title.toLowerCase().slice(0, 32))) {
      summary = `Reported by ${gnewsSource || spec.name}. Open the verified source article for full coverage.`;
    }

    const rawDate =
      extractTagValue(block, 'pubDate') ||
      extractTagValue(block, 'published') ||
      extractTagValue(block, 'updated');
    const parsedDate = rawDate ? Date.parse(decodeHtmlEntities(rawDate).trim()) : NaN;
    const timestampMs = Number.isFinite(parsedDate) ? parsedDate : Date.now();

    const combinedText = `${title} ${summary}`;
    items.push({
      id: `${spec.id}_${items.length}_${timestampMs}`,
      title,
      summary,
      category: inferCategoryOverride(combinedText, spec.category),
      sourceName: gnewsSource || spec.name,
      publishedLabel: formatPublishedLabel(timestampMs),
      url,
      topicTag: inferTopicTag(combinedText, spec.defaultTopic),
      timestampMs,
    });
  }

  return items;
}

interface HnAlgoliaHit {
  objectID?: string;
  title?: string;
  url?: string;
  author?: string;
  points?: number;
  num_comments?: number;
  created_at_i?: number;
}

function parseHnAlgolia(jsonText: string, spec: FeedSourceSpec): ParsedInternalItem[] {
  let parsed: { hits?: HnAlgoliaHit[] };
  try {
    parsed = JSON.parse(jsonText) as { hits?: HnAlgoliaHit[] };
  } catch {
    return [];
  }

  const hits = Array.isArray(parsed.hits) ? parsed.hits : [];
  const items: ParsedInternalItem[] = [];

  for (const hit of hits) {
    const title = cleanPlainText(hit.title || '', 135);
    if (!title) continue;

    const fallbackDiscussionUrl = hit.objectID
      ? `https://news.ycombinator.com/item?id=${encodeURIComponent(hit.objectID)}`
      : '';
    const url = safeExternalUrlOrEmpty(hit.url || fallbackDiscussionUrl);
    if (!url) continue;

    const pts = typeof hit.points === 'number' ? hit.points : 0;
    const comments = typeof hit.num_comments === 'number' ? hit.num_comments : 0;
    let hostLabel = 'Hacker News';
    try {
      const host = new URL(url).hostname.replace(/^www\./, '');
      if (host && host !== 'news.ycombinator.com') hostLabel = `${host} · HN`;
    } catch {
      // keep default
    }

    const timestampMs =
      typeof hit.created_at_i === 'number' && hit.created_at_i > 0
        ? hit.created_at_i * 1000
        : Date.now();

    const summary = `${pts} points · ${comments} comments on Hacker News${
      hit.author ? ` (shared by ${hit.author})` : ''
    }.`;

    items.push({
      id: `${spec.id}_${hit.objectID || items.length}`,
      title,
      summary,
      category: inferCategoryOverride(title, spec.category),
      sourceName: hostLabel,
      publishedLabel: formatPublishedLabel(timestampMs),
      url,
      topicTag: inferTopicTag(title, spec.defaultTopic),
      timestampMs,
    });
  }

  return items;
}

async function fetchSingleSource(spec: FeedSourceSpec): Promise<ParsedInternalItem[]> {
  const res = await fetch(spec.url, {
    signal: AbortSignal.timeout(5500),
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; JarvisCommandCenter/1.0)',
      Accept: 'application/rss+xml, application/atom+xml, application/xml, application/json, text/xml',
    },
  });
  if (!res.ok) {
    throw new Error(`${spec.name} HTTP ${res.status}`);
  }
  const text = await res.text();
  return spec.kind === 'hn_algolia'
    ? parseHnAlgolia(text, spec)
    : parseRssOrAtomFeed(text, spec);
}

function interleaveByCategory(items: ParsedInternalItem[], limit: number): ParsedInternalItem[] {
  const order: ConcreteCategory[] = ['ai_tools', 'world_tech', 'startups', 'business'];
  const buckets = new Map<ConcreteCategory, ParsedInternalItem[]>();
  for (const cat of order) buckets.set(cat, []);
  for (const item of items) {
    buckets.get(item.category)?.push(item);
  }

  const result: ParsedInternalItem[] = [];
  let added = true;
  while (result.length < limit && added) {
    added = false;
    for (const cat of order) {
      const bucket = buckets.get(cat);
      if (bucket && bucket.length > 0) {
        result.push(bucket.shift()!);
        added = true;
        if (result.length >= limit) break;
      }
    }
  }
  return result;
}

export async function fetchLiveTrendingNews(
  category: LiveFeedCategory = 'all',
  forceRefresh = false,
): Promise<LiveFeedNewsResponse> {
  const now = Date.now();
  const cachedEntry = newsCache.get(category);
  if (!forceRefresh && cachedEntry && cachedEntry.expiresAt > now) {
    return {
      ...cachedEntry.response,
      cached: true,
    };
  }

  const existingInFlight = inFlightRequests.get(category);
  if (!forceRefresh && existingInFlight) {
    return existingInFlight;
  }

  const task = (async (): Promise<LiveFeedNewsResponse> => {
    const start = Date.now();
    const targetSources =
      category === 'all'
        ? FEED_SOURCES
        : FEED_SOURCES.filter((s) => s.category === category || s.id === 'hn_front');

    const settled = await Promise.allSettled(targetSources.map((spec) => fetchSingleSource(spec)));
    const allParsed: ParsedInternalItem[] = [];

    for (const result of settled) {
      if (result.status === 'fulfilled') {
        allParsed.push(...result.value);
      }
    }

    if (allParsed.length === 0) {
      if (cachedEntry) {
        return { ...cachedEntry.response, cached: true };
      }
      throw new Error('Unable to reach live technology and business news feeds right now.');
    }

    // Deduplicate by URL and normalized title
    const seenUrls = new Set<string>();
    const seenTitles = new Set<string>();
    const deduped: ParsedInternalItem[] = [];

    // Sort newest first before deduplicating so fresher timestamp wins
    allParsed.sort((a, b) => b.timestampMs - a.timestampMs);

    for (const item of allParsed) {
      const normTitle = item.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 64);
      if (seenUrls.has(item.url) || seenTitles.has(normTitle)) continue;
      if (category !== 'all' && item.category !== category) continue;
      seenUrls.add(item.url);
      seenTitles.add(normTitle);
      deduped.push(item);
    }

    const selected =
      category === 'all' ? interleaveByCategory(deduped, 28) : deduped.slice(0, 22);

    const items: LiveNewsItem[] = selected.map(({ timestampMs: _ts, ...rest }) => rest);
    const sources: GroundingSource[] = [];
    const seenSourceHosts = new Set<string>();
    for (const item of items) {
      if (!seenSourceHosts.has(item.sourceName)) {
        seenSourceHosts.add(item.sourceName);
        sources.push({ title: item.sourceName, uri: item.url });
      }
    }

    const payload: LiveFeedNewsResponse = {
      category,
      items,
      sources,
      fetchedAt: Date.now(),
      cached: false,
      durationMs: Date.now() - start,
    };

    newsCache.set(category, {
      response: payload,
      expiresAt: Date.now() + NEWS_CACHE_TTL_MS,
    });

    return payload;
  })();

  inFlightRequests.set(category, task);
  try {
    return await task;
  } finally {
    if (inFlightRequests.get(category) === task) {
      inFlightRequests.delete(category);
    }
  }
}
