import type {
  MarketAnalysisResponse,
  MarketAssetKind,
  MarketAssetQuote,
  MarketHistoryPoint,
  MarketsOverviewResponse,
  MarketTrendSignal,
  TrendingCryptoItem,
} from '../types/jarvis.ts';
import { generateContentResilient, MODELS } from './gemini.ts';

const MARKETS_CACHE_TTL_MS = 90 * 1000;
const QUOTE_CACHE_TTL_MS = 60 * 1000;
const SAFE_STOCK_SYMBOL_RE = /^[A-Z0-9.\-^]{1,12}$/;

const DEFAULT_STOCK_TICKERS: Array<{ symbol: string; name: string }> = [
  { symbol: 'NVDA', name: 'NVIDIA Corp.' },
  { symbol: 'AAPL', name: 'Apple Inc.' },
  { symbol: 'MSFT', name: 'Microsoft Corp.' },
  { symbol: 'GOOGL', name: 'Alphabet Inc.' },
  { symbol: 'AMZN', name: 'Amazon.com' },
  { symbol: 'META', name: 'Meta Platforms' },
  { symbol: 'TSLA', name: 'Tesla Inc.' },
  { symbol: 'AMD', name: 'Advanced Micro Devices' },
  { symbol: 'AVGO', name: 'Broadcom Inc.' },
  { symbol: 'SPY', name: 'S&P 500 ETF' },
  { symbol: 'QQQ', name: 'Nasdaq 100 ETF' },
  { symbol: 'NFLX', name: 'Netflix Inc.' },
];

let overviewCache: { data: MarketsOverviewResponse; expiresAt: number } | null = null;
let overviewInFlight: Promise<MarketsOverviewResponse> | null = null;
const singleQuoteCache = new Map<string, { data: MarketAssetQuote; expiresAt: number }>();

async function fetchJsonWithTimeout(url: string, timeoutMs = 10000): Promise<unknown> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      Accept: 'application/json',
      'User-Agent': 'Mozilla/5.0 (compatible; JarvisCommandCenter/1.0)',
    },
  });
  if (!res.ok) {
    throw new Error(`Upstream HTTP ${res.status}`);
  }
  return (await res.json()) as unknown;
}

function computeRsi14(closes: number[]): number | null {
  if (closes.length < 15) return null;
  let gains = 0;
  let losses = 0;
  const start = Math.max(1, closes.length - 14);
  let count = 0;
  for (let i = start; i < closes.length; i += 1) {
    const delta = closes[i] - closes[i - 1];
    if (!Number.isFinite(delta)) continue;
    if (delta >= 0) gains += delta;
    else losses += Math.abs(delta);
    count += 1;
  }
  if (count === 0) return null;
  const avgGain = gains / count;
  const avgLoss = losses / count;
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  const rs = avgGain / avgLoss;
  return Number((100 - 100 / (1 + rs)).toFixed(1));
}

function computeVolatilityPct(closes: number[]): number {
  if (closes.length < 3) return 0;
  const returns: number[] = [];
  for (let i = 1; i < closes.length; i += 1) {
    if (closes[i - 1] > 0 && Number.isFinite(closes[i])) {
      returns.push((closes[i] - closes[i - 1]) / closes[i - 1]);
    }
  }
  if (returns.length < 2) return 0;
  const mean = returns.reduce((acc, v) => acc + v, 0) / returns.length;
  const variance = returns.reduce((acc, v) => acc + (v - mean) ** 2, 0) / returns.length;
  return Number((Math.sqrt(variance) * 100).toFixed(2));
}

function computeSignal(price: number, smaShort: number | null, change24hPct: number, rsi: number | null): MarketTrendSignal {
  let score = 0;
  if (change24hPct >= 1.2) score += 1;
  else if (change24hPct <= -1.2) score -= 1;

  if (smaShort !== null && smaShort > 0) {
    if (price > smaShort * 1.003) score += 1;
    else if (price < smaShort * 0.997) score -= 1;
  }

  if (rsi !== null) {
    if (rsi >= 55 && rsi <= 72) score += 1;
    else if (rsi <= 42) score -= 1;
  }

  if (score >= 1) return 'bullish';
  if (score <= -1) return 'bearish';
  return 'neutral';
}

function formatPointLabel(tsMs: number, rangeMode: 'intraday' | 'multi'): string {
  const d = new Date(tsMs);
  if (rangeMode === 'multi') {
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
  return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
}

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      meta?: {
        symbol?: string;
        shortName?: string;
        longName?: string;
        currency?: string;
        exchangeName?: string;
        regularMarketPrice?: number;
        chartPreviousClose?: number;
        previousClose?: number;
        regularMarketDayHigh?: number;
        regularMarketDayLow?: number;
        regularMarketVolume?: number;
      };
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          close?: Array<number | null>;
          volume?: Array<number | null>;
        }>;
      };
    }>;
  };
}

export async function fetchStockQuote(rawSymbol: string, fallbackName?: string): Promise<MarketAssetQuote> {
  const symbol = rawSymbol.trim().toUpperCase();
  if (!SAFE_STOCK_SYMBOL_RE.test(symbol)) {
    throw new Error('Invalid ticker symbol. Use letters, digits, dot, or hyphen (max 12 chars).');
  }

  const cached = singleQuoteCache.get(symbol);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=5d&interval=1h&includePrePost=false`;
  const json = (await fetchJsonWithTimeout(url, 9000)) as YahooChartResponse;
  const result = json?.chart?.result?.[0];
  const meta = result?.meta;
  if (!result || !meta || typeof meta.regularMarketPrice !== 'number' || !Number.isFinite(meta.regularMarketPrice)) {
    throw new Error(`No live quote found for symbol ${symbol}.`);
  }

  const timestamps = Array.isArray(result.timestamp) ? result.timestamp : [];
  const rawCloses = result.indicators?.quote?.[0]?.close ?? [];
  const rawVolumes = result.indicators?.quote?.[0]?.volume ?? [];

  const points: MarketHistoryPoint[] = [];
  const closes: number[] = [];
  for (let i = 0; i < timestamps.length; i += 1) {
    const closeVal = rawCloses[i];
    if (typeof closeVal === 'number' && Number.isFinite(closeVal) && closeVal > 0) {
      const tsMs = timestamps[i] * 1000;
      closes.push(closeVal);
      points.push({
        label: formatPointLabel(tsMs, 'multi'),
        timestamp: tsMs,
        price: Number(closeVal.toFixed(2)),
        volume: typeof rawVolumes[i] === 'number' && Number.isFinite(rawVolumes[i]) ? (rawVolumes[i] as number) : 0,
      });
    }
  }

  const price = Number(meta.regularMarketPrice.toFixed(2));
  const prevClose =
    typeof meta.chartPreviousClose === 'number' && meta.chartPreviousClose > 0
      ? meta.chartPreviousClose
      : typeof meta.previousClose === 'number' && meta.previousClose > 0
        ? meta.previousClose
        : closes.length > 0
          ? closes[0]
          : price;

  // Approximate 24h delta from last ~7 trading hours or previous close
  const lastDayAnchor = closes.length >= 8 ? closes[closes.length - 8] : prevClose;
  const change24hPct = lastDayAnchor > 0 ? Number((((price - lastDayAnchor) / lastDayAnchor) * 100).toFixed(2)) : 0;
  const change7dPct = prevClose > 0 ? Number((((price - prevClose) / prevClose) * 100).toFixed(2)) : 0;

  const recentSlice = closes.slice(-24);
  const high24h =
    typeof meta.regularMarketDayHigh === 'number' && Number.isFinite(meta.regularMarketDayHigh)
      ? Number(meta.regularMarketDayHigh.toFixed(2))
      : recentSlice.length > 0
        ? Number(Math.max(...recentSlice).toFixed(2))
        : price;
  const low24h =
    typeof meta.regularMarketDayLow === 'number' && Number.isFinite(meta.regularMarketDayLow)
      ? Number(meta.regularMarketDayLow.toFixed(2))
      : recentSlice.length > 0
        ? Number(Math.min(...recentSlice).toFixed(2))
        : price;

  const smaWindow = closes.slice(-12);
  const smaShort =
    smaWindow.length > 0
      ? Number((smaWindow.reduce((sum, v) => sum + v, 0) / smaWindow.length).toFixed(2))
      : null;
  const rsi14 = computeRsi14(closes);
  const volatilityPct = computeVolatilityPct(closes);
  const signal = computeSignal(price, smaShort, change24hPct, rsi14);

  // Downsample to max 36 clean points for crisp rendering
  const step = Math.max(1, Math.floor(points.length / 36));
  const sparkline = points.filter((_, idx) => idx % step === 0 || idx === points.length - 1);

  const quote: MarketAssetQuote = {
    id: `stock_${symbol}`,
    symbol,
    name: meta.shortName || meta.longName || fallbackName || symbol,
    kind: 'stock',
    currency: meta.currency || 'USD',
    price,
    change24hPct,
    change7dPct,
    high24h,
    low24h,
    marketCap: null,
    volume24h:
      typeof meta.regularMarketVolume === 'number' && Number.isFinite(meta.regularMarketVolume)
        ? meta.regularMarketVolume
        : null,
    rsi14,
    smaShort,
    volatilityPct,
    signal,
    exchange: meta.exchangeName || undefined,
    sparkline,
    updatedAt: Date.now(),
  };

  singleQuoteCache.set(symbol, { data: quote, expiresAt: Date.now() + QUOTE_CACHE_TTL_MS });
  return quote;
}

interface CoinGeckoMarketRow {
  id?: string;
  symbol?: string;
  name?: string;
  image?: string;
  current_price?: number;
  market_cap?: number;
  total_volume?: number;
  high_24h?: number;
  low_24h?: number;
  price_change_percentage_24h?: number;
  price_change_percentage_7d_in_currency?: number;
  sparkline_in_7d?: { price?: number[] };
}

interface CoinGeckoTrendingResponse {
  coins?: Array<{
    item?: {
      id?: string;
      symbol?: string;
      name?: string;
      market_cap_rank?: number;
      thumb?: string;
      slug?: string;
      data?: {
        price?: number;
        price_change_percentage_24h?: { usd?: number };
      };
    };
  }>;
}

async function fetchCryptoMarkets(): Promise<{
  crypto: MarketAssetQuote[];
  trendingCrypto: TrendingCryptoItem[];
}> {
  const [marketsRes, trendingRes] = await Promise.allSettled([
    fetchJsonWithTimeout(
      'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=12&page=1&sparkline=true&price_change_percentage=24h,7d',
      10000,
    ),
    fetchJsonWithTimeout('https://api.coingecko.com/api/v3/search/trending', 10000),
  ]);

  const crypto: MarketAssetQuote[] = [];
  if (marketsRes.status === 'fulfilled' && Array.isArray(marketsRes.value)) {
    const nowMs = Date.now();
    for (const row of marketsRes.value as CoinGeckoMarketRow[]) {
      if (!row?.id || !row?.symbol || typeof row.current_price !== 'number') continue;
      const rawPrices = Array.isArray(row.sparkline_in_7d?.price)
        ? row.sparkline_in_7d!.price!.filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
        : [];
      const totalHrs = Math.max(1, rawPrices.length - 1);
      const step = Math.max(1, Math.floor(rawPrices.length / 36));
      const sparkline: MarketHistoryPoint[] = [];
      for (let i = 0; i < rawPrices.length; i += step) {
        const tsMs = nowMs - (totalHrs - i) * 3600_000;
        sparkline.push({
          label: formatPointLabel(tsMs, 'multi'),
          timestamp: tsMs,
          price: Number(rawPrices[i].toFixed(rawPrices[i] < 1 ? 5 : 2)),
        });
      }
      if (rawPrices.length > 0 && sparkline[sparkline.length - 1]?.timestamp !== nowMs) {
        const last = rawPrices[rawPrices.length - 1];
        sparkline.push({
          label: formatPointLabel(nowMs, 'multi'),
          timestamp: nowMs,
          price: Number(last.toFixed(last < 1 ? 5 : 2)),
        });
      }

      const price = Number(row.current_price.toFixed(row.current_price < 1 ? 5 : 2));
      const change24hPct = Number((row.price_change_percentage_24h ?? 0).toFixed(2));
      const change7dPct = Number((row.price_change_percentage_7d_in_currency ?? 0).toFixed(2));
      const smaWindow = rawPrices.slice(-24);
      const smaShort =
        smaWindow.length > 0
          ? Number(
              (smaWindow.reduce((sum, v) => sum + v, 0) / smaWindow.length).toFixed(
                price < 1 ? 5 : 2,
              ),
            )
          : null;
      const rsi14 = computeRsi14(rawPrices);
      const volatilityPct = computeVolatilityPct(rawPrices);

      crypto.push({
        id: `crypto_${row.id}`,
        symbol: row.symbol.toUpperCase(),
        name: row.name || row.symbol.toUpperCase(),
        kind: 'crypto',
        currency: 'USD',
        price,
        change24hPct,
        change7dPct,
        high24h: Number((row.high_24h ?? price).toFixed(price < 1 ? 5 : 2)),
        low24h: Number((row.low_24h ?? price).toFixed(price < 1 ? 5 : 2)),
        marketCap: typeof row.market_cap === 'number' ? row.market_cap : null,
        volume24h: typeof row.total_volume === 'number' ? row.total_volume : null,
        rsi14,
        smaShort,
        volatilityPct,
        signal: computeSignal(price, smaShort, change24hPct, rsi14),
        imageUrl: typeof row.image === 'string' && row.image.startsWith('https://') ? row.image : undefined,
        sparkline,
        updatedAt: nowMs,
      });
    }
  } else {
    throw new Error('CoinGecko market endpoint unavailable');
  }

  const trendingCrypto: TrendingCryptoItem[] = [];
  if (trendingRes.status === 'fulfilled') {
    const tJson = trendingRes.value as CoinGeckoTrendingResponse;
    for (const entry of (tJson?.coins ?? []).slice(0, 8)) {
      const item = entry?.item;
      if (!item?.id || !item?.name || !item?.symbol) continue;
      const slug = item.slug || item.id;
      trendingCrypto.push({
        id: item.id,
        symbol: item.symbol.toUpperCase(),
        name: item.name,
        marketCapRank: typeof item.market_cap_rank === 'number' ? item.market_cap_rank : null,
        priceUsd:
          typeof item.data?.price === 'number' && Number.isFinite(item.data.price)
            ? Number(item.data.price.toFixed(item.data.price < 1 ? 6 : 2))
            : null,
        change24hPct:
          typeof item.data?.price_change_percentage_24h?.usd === 'number'
            ? Number(item.data.price_change_percentage_24h.usd.toFixed(2))
            : null,
        thumb: typeof item.thumb === 'string' && item.thumb.startsWith('https://') ? item.thumb : undefined,
        url: `https://www.coingecko.com/en/coins/${encodeURIComponent(slug)}`,
      });
    }
  }

  return { crypto, trendingCrypto };
}

export async function fetchMarketsOverview(forceRefresh = false): Promise<MarketsOverviewResponse> {
  if (!forceRefresh && overviewCache && overviewCache.expiresAt > Date.now()) {
    return { ...overviewCache.data, cached: true };
  }

  if (overviewInFlight) {
    return overviewInFlight;
  }

  overviewInFlight = (async () => {
    const warnings: string[] = [];

    const [stockSettlements, cryptoResult] = await Promise.all([
      Promise.allSettled(
        DEFAULT_STOCK_TICKERS.map((ticker) => fetchStockQuote(ticker.symbol, ticker.name)),
      ),
      fetchCryptoMarkets().catch((err) => {
        warnings.push(err instanceof Error ? err.message : 'Crypto data temporarily unavailable.');
        return {
          crypto: overviewCache?.data.crypto ?? [],
          trendingCrypto: overviewCache?.data.trendingCrypto ?? [],
        };
      }),
    ]);

    const stocks: MarketAssetQuote[] = [];
    let stockFailedCount = 0;
    for (const s of stockSettlements) {
      if (s.status === 'fulfilled') stocks.push(s.value);
      else stockFailedCount += 1;
    }

    if (stocks.length === 0 && overviewCache?.data.stocks.length) {
      stocks.push(...overviewCache.data.stocks);
      warnings.push('Live stock feed timed out; displaying last cached quotes.');
    } else if (stockFailedCount > 0) {
      warnings.push(`${stockFailedCount} stock ticker${stockFailedCount > 1 ? 's' : ''} delayed by upstream.`);
    }

    if (stocks.length === 0 && cryptoResult.crypto.length === 0) {
      if (overviewCache) {
        return {
          ...overviewCache.data,
          cached: true,
          warnings: ['Live market feeds are temporarily unavailable; showing last snapshot.'],
        };
      }
      throw new Error('Unable to reach live stock and crypto feeds right now.');
    }

    const payload: MarketsOverviewResponse = {
      stocks,
      crypto: cryptoResult.crypto,
      trendingCrypto: cryptoResult.trendingCrypto,
      fetchedAt: Date.now(),
      cached: false,
      warnings,
    };

    overviewCache = {
      data: payload,
      expiresAt: Date.now() + MARKETS_CACHE_TTL_MS,
    };
    return payload;
  })();

  try {
    return await overviewInFlight;
  } finally {
    overviewInFlight = null;
  }
}

export async function generateMarketAssetAnalysis(params: {
  symbol: string;
  name: string;
  kind: MarketAssetKind;
  price: number;
  currency: string;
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
}): Promise<MarketAnalysisResponse> {
  const safeSymbol = String(params.symbol || '').trim().toUpperCase().slice(0, 12);
  const safeName = String(params.name || safeSymbol).trim().slice(0, 80);

  const prompt = [
    `Provide a sharp, objective, concise technical & market sentiment analysis for ${safeName} (${safeSymbol}, ${params.kind === 'crypto' ? 'Cryptocurrency' : 'Equity'}).`,
    `Use ONLY the live verified metrics provided below (do not invent earnings numbers or fake price targets):`,
    `- Spot Price: ${params.currency} ${params.price}`,
    `- 24h Change: ${params.change24hPct}%`,
    `- 7d / 5d Change: ${params.change7dPct}%`,
    `- 24h Range: ${params.low24h} – ${params.high24h}`,
    `- Volume: ${params.volume24h !== null ? params.volume24h.toLocaleString('en-US') : 'N/A'}`,
    `- Market Cap: ${params.marketCap !== null ? params.marketCap.toLocaleString('en-US') : 'N/A'}`,
    `- RSI-14 (from chart series): ${params.rsi14 !== null ? params.rsi14 : 'N/A'}`,
    `- Short SMA: ${params.smaShort !== null ? params.smaShort : 'N/A'}`,
    `- Period Volatility: ${params.volatilityPct}%`,
    `- Derived Momentum Signal: ${params.signal.toUpperCase()}`,
    '',
    'Format as crisp Markdown with 3 short sections:',
    '### Trend & Momentum',
    '### Key Levels & Risk',
    '### Watchlist Takeaway',
    'End with a single-line disclaimer: *Informational analysis only, not financial advice.*',
  ].join('\n');

  const response = await generateContentResilient({
    model: MODELS.INTELLIGENCE,
    contents: prompt,
  });

  const text = (response.text ?? '').trim();
  return {
    symbol: safeSymbol,
    kind: params.kind,
    analysis: text || 'Unable to generate market brief right now.',
    generatedAt: Date.now(),
  };
}
