import type { AiLaunchesResponse, AiProductLaunchItem } from '../types/jarvis.ts';
import { validateExternalUrl } from './sandbox.ts';

const LAUNCHES_CACHE_TTL_MS = 5 * 60 * 1000;
let launchesCache: { data: AiLaunchesResponse; expiresAt: number } | null = null;
let launchesInFlight: Promise<AiLaunchesResponse> | null = null;

const AI_KEYWORD_RE =
  /\b(ai|llm|gpt|claude|gemini|openai|anthropic|deepseek|qwen|mistral|llama|agent|copilot|mcp|rag|diffusion|vision|voice|speech|model|inference|neural|transformer|embedding|benchmark|robotics|video generation|open[- ]weights)\b/i;

function safeUrl(raw: string | undefined | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    return validateExternalUrl(raw.trim()).toString();
  } catch {
    return null;
  }
}

function stripHtml(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function relativeAge(tsMs: number): string {
  const diffMin = Math.max(1, Math.round((Date.now() - tsMs) / 60_000));
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHrs = Math.round(diffMin / 60);
  if (diffHrs < 48) return `${diffHrs}h ago`;
  const diffDays = Math.round(diffHrs / 24);
  return `${diffDays}d ago`;
}

async function fetchWithTimeout(url: string, timeoutMs = 9000): Promise<Response> {
  return fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      Accept: 'application/json, application/xml, text/xml;q=0.9, */*;q=0.8',
      'User-Agent': 'JarvisCommandCenter/1.0',
    },
  });
}

interface HnHit {
  objectID?: string;
  title?: string;
  url?: string;
  story_text?: string;
  created_at_i?: number;
  points?: number;
  num_comments?: number;
}

async function fetchHnAiLaunches(): Promise<AiProductLaunchItem[]> {
  const url =
    'https://hn.algolia.com/api/v1/search_by_date?query=AI+OR+LLM+OR+agent&tags=show_hn&hitsPerPage=18';
  const res = await fetchWithTimeout(url, 9000);
  if (!res.ok) throw new Error(`HN Show AI HTTP ${res.status}`);
  const data = (await res.json()) as { hits?: HnHit[] };
  const items: AiProductLaunchItem[] = [];

  for (const hit of data.hits ?? []) {
    const rawTitle = (hit.title || '').replace(/^Show HN:\s*/i, '').trim();
    if (!rawTitle || !AI_KEYWORD_RE.test(rawTitle)) continue;
    const validLink =
      safeUrl(hit.url) ||
      safeUrl(`https://news.ycombinator.com/item?id=${encodeURIComponent(hit.objectID || '')}`);
    if (!validLink) continue;

    const tsMs = (hit.created_at_i ?? Math.floor(Date.now() / 1000)) * 1000;
    const points = typeof hit.points === 'number' ? hit.points : 0;
    const comments = typeof hit.num_comments === 'number' ? hit.num_comments : 0;
    const summary = hit.story_text
      ? stripHtml(hit.story_text).slice(0, 140)
      : 'Newly launched AI tool or developer product featured on Show HN.';

    items.push({
      id: `hn_${hit.objectID || rawTitle.slice(0, 24)}`,
      title: rawTitle,
      summary,
      kind: 'product',
      sourceName: 'Show HN',
      url: validLink,
      publishedAtMs: tsMs,
      publishedLabel: relativeAge(tsMs),
      metricLabel: points > 0 ? `${points} pts · ${comments} cmt` : undefined,
      tag: 'Launch',
    });
  }

  return items.slice(0, 10);
}

interface HfModelRow {
  id?: string;
  modelId?: string;
  pipeline_tag?: string;
  likes?: number;
  downloads?: number;
  lastModified?: string;
  createdAt?: string;
}

function formatCompactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

async function fetchHfTrendingModels(): Promise<AiProductLaunchItem[]> {
  const url = 'https://huggingface.co/api/models?sort=trendingScore&direction=-1&limit=12';
  const res = await fetchWithTimeout(url, 9000);
  if (!res.ok) throw new Error(`Hugging Face models HTTP ${res.status}`);
  const data = (await res.json()) as HfModelRow[];
  const items: AiProductLaunchItem[] = [];

  for (const row of Array.isArray(data) ? data : []) {
    const modelId = row.modelId || row.id;
    if (!modelId) continue;
    const link = safeUrl(`https://huggingface.co/${modelId}`);
    if (!link) continue;
    const tsMs = row.lastModified
      ? Date.parse(row.lastModified)
      : row.createdAt
        ? Date.parse(row.createdAt)
        : Date.now();
    const safeTs = Number.isFinite(tsMs) ? tsMs : Date.now();
    const task = row.pipeline_tag ? row.pipeline_tag.replace(/-/g, ' ') : 'open model';
    const likes = typeof row.likes === 'number' ? row.likes : 0;
    const downloads = typeof row.downloads === 'number' ? row.downloads : 0;

    items.push({
      id: `hf_${modelId.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
      title: modelId,
      summary: `Trending ${task} release on Hugging Face Hub.`,
      kind: 'model',
      sourceName: 'Hugging Face',
      url: link,
      publishedAtMs: safeTs,
      publishedLabel: relativeAge(safeTs),
      metricLabel:
        likes > 0 || downloads > 0
          ? `${formatCompactCount(likes)} likes · ${formatCompactCount(downloads)} dl`
          : undefined,
      tag: task.slice(0, 18),
    });
  }

  return items.slice(0, 10);
}

async function fetchProductHuntAiRss(): Promise<AiProductLaunchItem[]> {
  const res = await fetchWithTimeout('https://www.producthunt.com/feed', 9000);
  if (!res.ok) throw new Error(`Product Hunt RSS HTTP ${res.status}`);
  const xml = await res.text();
  const entries = xml.split(/<entry[\s>]/i).slice(1);
  const items: AiProductLaunchItem[] = [];

  for (const raw of entries) {
    const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const linkMatch = raw.match(/<link[^>]*href="([^"]+)"/i);
    const updatedMatch = raw.match(/<(?:updated|published)[^>]*>([\s\S]*?)<\/(?:updated|published)>/i);
    const contentMatch = raw.match(/<content[^>]*>([\s\S]*?)<\/content>/i);

    const title = titleMatch ? stripHtml(titleMatch[1]) : '';
    const summary = contentMatch ? stripHtml(contentMatch[1]).slice(0, 140) : '';
    if (!title || (!AI_KEYWORD_RE.test(title) && !AI_KEYWORD_RE.test(summary))) continue;

    const validLink = safeUrl(linkMatch ? linkMatch[1] : '');
    if (!validLink) continue;

    const tsMs = updatedMatch ? Date.parse(updatedMatch[1].trim()) : Date.now();
    const safeTs = Number.isFinite(tsMs) ? tsMs : Date.now();

    items.push({
      id: `ph_${title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 28)}`,
      title,
      summary: summary || 'New AI product launch on Product Hunt.',
      kind: 'product',
      sourceName: 'Product Hunt',
      url: validLink,
      publishedAtMs: safeTs,
      publishedLabel: relativeAge(safeTs),
      tag: 'Product',
    });
  }

  return items.slice(0, 8);
}

export async function fetchAiProductLaunches(forceRefresh = false): Promise<AiLaunchesResponse> {
  if (!forceRefresh && launchesCache && launchesCache.expiresAt > Date.now()) {
    return { ...launchesCache.data, cached: true };
  }

  if (launchesInFlight) return launchesInFlight;

  launchesInFlight = (async () => {
    const [hnRes, hfRes, phRes] = await Promise.allSettled([
      fetchHnAiLaunches(),
      fetchHfTrendingModels(),
      fetchProductHuntAiRss(),
    ]);

    const combined: AiProductLaunchItem[] = [];
    if (phRes.status === 'fulfilled') combined.push(...phRes.value);
    if (hnRes.status === 'fulfilled') combined.push(...hnRes.value);
    if (hfRes.status === 'fulfilled') combined.push(...hfRes.value);

    // Deduplicate by normalized title
    const seen = new Set<string>();
    const deduped: AiProductLaunchItem[] = [];
    for (const item of combined) {
      const key = item.title.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (!key || seen.has(key)) continue;
      seen.add(key);
      deduped.push(item);
    }

    // Sort newest first while keeping products and models nicely interleaved
    deduped.sort((a, b) => b.publishedAtMs - a.publishedAtMs);

    if (deduped.length === 0 && launchesCache) {
      return { ...launchesCache.data, cached: true };
    }

    const productCount = deduped.filter((i) => i.kind === 'product').length;
    const modelCount = deduped.filter((i) => i.kind === 'model').length;

    const payload: AiLaunchesResponse = {
      items: deduped.slice(0, 22),
      fetchedAt: Date.now(),
      cached: false,
      counts: {
        all: Math.min(22, deduped.length),
        product: productCount,
        model: modelCount,
      },
    };

    launchesCache = {
      data: payload,
      expiresAt: Date.now() + LAUNCHES_CACHE_TTL_MS,
    };

    return payload;
  })();

  try {
    return await launchesInFlight;
  } finally {
    launchesInFlight = null;
  }
}
