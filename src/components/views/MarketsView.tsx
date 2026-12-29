import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Copy,
  ExternalLink,
  Flame,
  Minus,
  RefreshCw,
  Search,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { authedFetch } from '../../lib/apiClient';
import { copyTextToClipboard } from '../../lib/exportUtils';
import { playStarkCue } from '../../lib/starkSound';
import { useJarvisStore } from '../../store/useJarvisStore';
import type {
  CryptoPortfolioHolding,
  MarketAnalysisResponse,
  MarketAssetQuote,
  MarketsOverviewResponse,
} from '../../types/jarvis';
import { CryptoPortfolioWidget } from '../CryptoPortfolioWidget';
import { SafeMarkdown } from '../SafeMarkdown';

type MarketTab = 'all' | 'stock' | 'crypto';

function formatMoney(value: number | null, currency = 'USD'): string {
  if (value === null || !Number.isFinite(value)) return '--';
  const maxFrac = value < 0.01 ? 6 : value < 1 ? 4 : 2;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: value < 1 ? 2 : 2,
      maximumFractionDigits: maxFrac,
    }).format(value);
  } catch {
    return `${currency} ${value.toFixed(maxFrac)}`;
  }
}

function formatCompactMoney(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '--';
  if (value >= 1e12) return `$${(value / 1e12).toFixed(2)}T`;
  if (value >= 1e9) return `$${(value / 1e9).toFixed(2)}B`;
  if (value >= 1e6) return `$${(value / 1e6).toFixed(1)}M`;
  if (value >= 1e3) return `$${(value / 1e3).toFixed(1)}K`;
  return `$${value.toFixed(0)}`;
}

function formatPct(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return '--';
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;
}

function MiniSparkline({
  points,
  positive,
}: {
  points: MarketAssetQuote['sparkline'];
  positive: boolean;
}) {
  if (!points || points.length < 2) {
    return <span className="text-[10px] font-mono text-slate-500">--</span>;
  }
  const prices = points.map((p) => p.price);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const span = Math.max(0.0001, max - min);
  const w = 78;
  const h = 24;

  const d = points
    .map((p, idx) => {
      const x = (idx / (points.length - 1)) * w;
      const y = h - 2 - ((p.price - min) / span) * (h - 4);
      return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="overflow-visible" aria-hidden="true">
      <path
        d={d}
        fill="none"
        stroke={positive ? '#2dd4bf' : '#f97316'}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface MarketsViewProps {
  onSyncPortfolio?: (holdings: CryptoPortfolioHolding[]) => Promise<void>;
}

export function MarketsView({ onSyncPortfolio }: MarketsViewProps = {}) {
  const pushNotification = useJarvisStore((s) => s.pushNotification);
  const emergencyStop = useJarvisStore((s) => s.emergencyStop);

  const [data, setData] = useState<MarketsOverviewResponse | null>(null);
  const [customStocks, setCustomStocks] = useState<MarketAssetQuote[]>([]);
  const [tab, setTab] = useState<MarketTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const [tickerInput, setTickerInput] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupError, setLookupError] = useState('');

  const [analyzing, setAnalyzing] = useState(false);
  const [analysisMap, setAnalysisMap] = useState<Record<string, MarketAnalysisResponse>>({});
  const [portfolioPrefill, setPortfolioPrefill] = useState<{
    asset: MarketAssetQuote;
    token: number;
  } | null>(null);

  const loadMarkets = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const res = await authedFetch<MarketsOverviewResponse>(
        `/api/markets${forceRefresh ? '?refresh=1' : ''}`,
      );
      setData(res);
      setSelectedId((prev) => {
        if (prev) return prev;
        return res.stocks[0]?.id || res.crypto[0]?.id || null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load live markets.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadMarkets(false);
    const id = window.setInterval(() => {
      void loadMarkets(false);
    }, 90_000);
    return () => window.clearInterval(id);
  }, [loadMarkets]);

  const allAssets = useMemo<MarketAssetQuote[]>(() => {
    const stocks = [...customStocks, ...(data?.stocks ?? [])];
    const seen = new Set<string>();
    const dedupedStocks = stocks.filter((s) => {
      if (seen.has(s.symbol)) return false;
      seen.add(s.symbol);
      return true;
    });
    const crypto = data?.crypto ?? [];
    return [...dedupedStocks, ...crypto];
  }, [customStocks, data]);

  const visibleAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allAssets.filter((asset) => {
      if (tab !== 'all' && asset.kind !== tab) return false;
      if (!q) return true;
      return (
        asset.symbol.toLowerCase().includes(q) ||
        asset.name.toLowerCase().includes(q)
      );
    });
  }, [allAssets, tab, searchQuery]);

  const selectedAsset = useMemo(
    () => allAssets.find((a) => a.id === selectedId) ?? visibleAssets[0] ?? allAssets[0] ?? null,
    [allAssets, selectedId, visibleAssets],
  );

  const movers = useMemo(() => {
    if (allAssets.length === 0) return { gainers: [] as MarketAssetQuote[], losers: [] as MarketAssetQuote[] };
    const sorted = [...allAssets].sort((a, b) => b.change24hPct - a.change24hPct);
    return {
      gainers: sorted.slice(0, 3),
      losers: sorted.slice(-3).reverse(),
    };
  }, [allAssets]);

  const momentumBarData = useMemo(
    () =>
      visibleAssets.slice(0, 12).map((item) => ({
        symbol: item.symbol,
        change: item.change24hPct,
        kind: item.kind,
      })),
    [visibleAssets],
  );

  const handleLookupTicker = async (e: React.FormEvent) => {
    e.preventDefault();
    const sym = tickerInput.trim().toUpperCase();
    if (!sym || lookupBusy) return;
    setLookupError('');
    setLookupBusy(true);
    try {
      const quote = await authedFetch<MarketAssetQuote>(
        `/api/markets/quote?symbol=${encodeURIComponent(sym)}`,
      );
      setCustomStocks((prev) => [quote, ...prev.filter((item) => item.symbol !== quote.symbol)]);
      setSelectedId(quote.id);
      setTickerInput('');
      setTab((prev) => (prev === 'crypto' ? 'all' : prev));
      playStarkCue('confirm');
      pushNotification({
        title: `${quote.symbol} added`,
        message: `Live quote loaded at ${formatMoney(quote.price, quote.currency)}.`,
        level: 'success',
      });
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : `Quote unavailable for ${sym}.`);
    } finally {
      setLookupBusy(false);
    }
  };

  const handleAnalyzeSelected = async () => {
    if (!selectedAsset || analyzing || emergencyStop) return;
    playStarkCue('activate');
    setAnalyzing(true);
    try {
      const res = await authedFetch<MarketAnalysisResponse>('/api/markets/analyze', {
        method: 'POST',
        body: JSON.stringify({
          symbol: selectedAsset.symbol,
          name: selectedAsset.name,
          kind: selectedAsset.kind,
          price: selectedAsset.price,
          currency: selectedAsset.currency,
          change24hPct: selectedAsset.change24hPct,
          change7dPct: selectedAsset.change7dPct,
          high24h: selectedAsset.high24h,
          low24h: selectedAsset.low24h,
          marketCap: selectedAsset.marketCap,
          volume24h: selectedAsset.volume24h,
          rsi14: selectedAsset.rsi14,
          smaShort: selectedAsset.smaShort,
          volatilityPct: selectedAsset.volatilityPct,
          signal: selectedAsset.signal,
        }),
      });
      setAnalysisMap((prev) => ({ ...prev, [selectedAsset.id]: res }));
      playStarkCue('confirm');
    } catch (err) {
      pushNotification({
        title: 'Market analysis failed',
        message: err instanceof Error ? err.message : 'Unable to generate AI brief.',
        level: 'error',
      });
    } finally {
      setAnalyzing(false);
    }
  };

  const selectedAnalysis = selectedAsset ? analysisMap[selectedAsset.id] : undefined;

  return (
    <div className="space-y-4">
      {/* Header & Controls */}
      <section className="hud-panel rounded-xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-teal-300 shrink-0" />
            <h1 className="font-display text-lg font-bold text-slate-100 truncate">
              Live Markets &amp; Crypto Analysis
            </h1>
          </div>
          <p className="text-xs text-slate-400">
            Real-time equity and cryptocurrency quotes, RSI-14 momentum bars, trending tokens, and grounded AI briefs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Custom stock symbol lookup */}
          <form onSubmit={handleLookupTicker} className="flex items-center gap-1.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={tickerInput}
                onChange={(e) => {
                  setTickerInput(e.target.value.toUpperCase());
                  setLookupError('');
                }}
                placeholder="Add ticker (e.g. PLTR)"
                className="w-40 bg-[#02060D] border border-cyan-500/25 rounded-lg pl-8 pr-2.5 py-1.5 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
              />
            </div>
            <button
              type="submit"
              disabled={lookupBusy || !tickerInput.trim()}
              className="px-3 py-1.5 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              {lookupBusy ? 'Loading...' : 'Track'}
            </button>
          </form>

          <button
            type="button"
            disabled={refreshing}
            onClick={() => {
              playStarkCue('pulse');
              void loadMarkets(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-500/30 bg-[#02060D] text-xs font-medium text-cyan-200 hover:border-cyan-300/60 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </section>

      {lookupError && (
        <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200">
          {lookupError}
        </div>
      )}

      {data?.warnings && data.warnings.length > 0 && (
        <div className="rounded-lg border border-cyan-500/25 bg-cyan-500/5 px-3.5 py-2 text-xs text-slate-300 flex flex-wrap gap-2">
          {data.warnings.map((w, i) => (
            <span key={i}>{w}</span>
          ))}
        </div>
      )}

      {/* Top Movers Strip */}
      {allAssets.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="hud-panel rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-teal-300">
              <TrendingUp className="w-3.5 h-3.5" />
              Top Gainers
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {movers.gainers.map((asset) => (
                <button
                  key={`g-${asset.id}`}
                  type="button"
                  onClick={() => setSelectedId(asset.id)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-teal-500/25 bg-[#020A0E] hover:border-teal-400/60 text-xs font-mono tabular-nums transition-colors"
                >
                  <span className="text-slate-100 font-semibold">{asset.symbol}</span>
                  <span className="text-teal-300">{formatPct(asset.change24hPct)}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="hud-panel rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-amber-400">
              <TrendingDown className="w-3.5 h-3.5" />
              Top Pullbacks
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {movers.losers.map((asset) => (
                <button
                  key={`l-${asset.id}`}
                  type="button"
                  onClick={() => setSelectedId(asset.id)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-amber-500/25 bg-[#0C0703] hover:border-amber-400/60 text-xs font-mono tabular-nums transition-colors"
                >
                  <span className="text-slate-100 font-semibold">{asset.symbol}</span>
                  <span className={asset.change24hPct >= 0 ? 'text-teal-300' : 'text-amber-400'}>
                    {formatPct(asset.change24hPct)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Dedicated Cryptocurrency & Digital Asset Portfolio Tracker */}
      <CryptoPortfolioWidget
        cryptoAssets={data?.crypto ?? []}
        trendingCrypto={data?.trendingCrypto ?? []}
        onSyncPortfolio={onSyncPortfolio}
        onSelectAsset={(assetId) => setSelectedId(assetId)}
        prefillRequest={portfolioPrefill}
        lastUpdatedAt={data?.fetchedAt ?? null}
      />

      {/* Main Loading / Error State */}
      {loading && !data ? (
        <div className="hud-panel rounded-xl p-10 flex flex-col items-center justify-center gap-3">
          <div className="w-7 h-7 rounded-full border-2 border-cyan-500/30 border-t-cyan-300 animate-spin" />
          <span className="text-xs font-mono text-cyan-300/85">
            Fetching live stock quotes and cryptocurrency orderbooks...
          </span>
        </div>
      ) : error && !data ? (
        <div className="hud-panel rounded-xl p-8 text-center space-y-3">
          <p className="text-sm text-amber-300">{error}</p>
          <button
            type="button"
            onClick={() => void loadMarkets(true)}
            className="px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400"
          >
            Retry Connection
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* Left 7 cols: Watchlist Table + Animated 24h Momentum Bar Chart */}
          <div className="xl:col-span-7 space-y-4">
            {/* Animated 24h Delta Bar Chart */}
            <section className="rounded-xl border border-teal-500/30 bg-[#020A0E]/95 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono tracking-[0.12em] uppercase">
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-400">-M-24H ::</span>
                  <span className="text-teal-300 font-semibold">Live Momentum Bar Spectrum</span>
                </div>
                <span className="text-amber-400 tabular-nums">
                  {visibleAssets.length} Assets
                </span>
              </div>

              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={momentumBarData}
                    margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(45,212,191,0.1)" vertical={false} />
                    <XAxis
                      dataKey="symbol"
                      tick={{ fill: '#94a3b8', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                      axisLine={{ stroke: 'rgba(45,212,191,0.2)' }}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fill: '#64748b', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => `${v}%`}
                    />
                    <ReferenceLine y={0} stroke="rgba(148,163,184,0.35)" />
                    <Tooltip
                      cursor={{ fill: 'rgba(34,211,238,0.06)' }}
                      contentStyle={{
                        backgroundColor: '#020813',
                        borderColor: 'rgba(45,212,191,0.4)',
                        borderRadius: '8px',
                        fontSize: '12px',
                        fontFamily: 'JetBrains Mono',
                      }}
                      formatter={(val: unknown) => {
                        const num = typeof val === 'number' ? val : Number(val);
                        return [formatPct(Number.isFinite(num) ? num : 0), '24h Change'];
                      }}
                    />
                    <Bar
                      dataKey="change"
                      radius={[3, 3, 0, 0]}
                      isAnimationActive
                      animationDuration={650}
                      onClick={(entry) => {
                        const sym = (entry?.payload as { symbol?: string } | undefined)?.symbol;
                        if (!sym) return;
                        const match = visibleAssets.find((a) => a.symbol === sym);
                        if (match) {
                          playStarkCue('nav');
                          setSelectedId(match.id);
                        }
                      }}
                    >
                      {momentumBarData.map((entry) => (
                        <Cell
                          key={entry.symbol}
                          cursor="pointer"
                          fill={entry.change >= 0 ? '#14b8a6' : '#ea580c'}
                          fillOpacity={selectedAsset?.symbol === entry.symbol ? 1 : 0.78}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            {/* Filter & Search Bar + Live Table */}
            <section className="hud-panel rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-cyan-500/15 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#02060D] border border-cyan-500/20">
                  {(
                    [
                      { id: 'all', label: `All (${allAssets.length})` },
                      { id: 'stock', label: `Stocks (${(data?.stocks.length ?? 0) + customStocks.length})` },
                      { id: 'crypto', label: `Crypto (${data?.crypto.length ?? 0})` },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        playStarkCue('nav');
                        setTab(item.id);
                      }}
                      className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        tab === item.id
                          ? 'bg-cyan-500/20 text-cyan-200'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter assets..."
                    className="w-40 bg-[#02060D] border border-cyan-500/20 rounded-lg pl-8 pr-2.5 py-1 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                  />
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-cyan-500/15 text-[10px] font-mono uppercase tracking-wider text-slate-400">
                      <th className="py-2.5 px-4 font-medium">Asset</th>
                      <th className="py-2.5 px-3 font-medium text-right">Price</th>
                      <th className="py-2.5 px-3 font-medium text-right">24h</th>
                      <th className="py-2.5 px-3 font-medium text-right hidden sm:table-cell">7d / 5d</th>
                      <th className="py-2.5 px-3 font-medium text-right hidden md:table-cell">RSI-14</th>
                      <th className="py-2.5 px-3 font-medium text-center hidden md:table-cell">Trend</th>
                      <th className="py-2.5 px-4 font-medium text-right">Signal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-cyan-500/10 text-xs">
                    {visibleAssets.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-slate-400">
                          No assets match your search filter.
                        </td>
                      </tr>
                    ) : (
                      visibleAssets.map((asset) => {
                        const active = selectedAsset?.id === asset.id;
                        const up = asset.change24hPct >= 0;
                        return (
                          <tr
                            key={asset.id}
                            onClick={() => {
                              playStarkCue('nav');
                              setSelectedId(asset.id);
                            }}
                            className={`cursor-pointer transition-colors ${
                              active
                                ? 'bg-cyan-500/12'
                                : 'hover:bg-cyan-500/6'
                            }`}
                          >
                            <td className="py-2.5 px-4">
                              <div className="flex items-center gap-2.5 min-w-0">
                                {asset.imageUrl ? (
                                  <img
                                    src={asset.imageUrl}
                                    alt={asset.name}
                                    referrerPolicy="no-referrer"
                                    className="w-5 h-5 rounded-full shrink-0 bg-slate-900"
                                  />
                                ) : (
                                  <span className="w-5 h-5 rounded-md bg-cyan-500/15 border border-cyan-500/30 text-[9px] font-mono font-semibold text-cyan-200 flex items-center justify-center shrink-0">
                                    {asset.symbol.slice(0, 2)}
                                  </span>
                                )}
                                <div className="min-w-0">
                                  <div className="font-semibold text-slate-100 flex items-center gap-1.5">
                                    <span>{asset.symbol}</span>
                                    <span className="text-[10px] font-mono text-slate-500 uppercase">
                                      {asset.kind === 'crypto' ? 'Crypto' : asset.exchange || 'Eq'}
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-slate-400 truncate max-w-[140px]">
                                    {asset.name}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-100 font-medium whitespace-nowrap">
                              {formatMoney(asset.price, asset.currency)}
                            </td>
                            <td
                              className={`py-2.5 px-3 text-right font-mono tabular-nums font-medium whitespace-nowrap ${
                                up ? 'text-teal-300' : 'text-amber-400'
                              }`}
                            >
                              {formatPct(asset.change24hPct)}
                            </td>
                            <td
                              className={`py-2.5 px-3 text-right font-mono tabular-nums hidden sm:table-cell whitespace-nowrap ${
                                asset.change7dPct >= 0 ? 'text-teal-300/85' : 'text-amber-400/85'
                              }`}
                            >
                              {formatPct(asset.change7dPct)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300 hidden md:table-cell">
                              {asset.rsi14 !== null ? asset.rsi14.toFixed(1) : '--'}
                            </td>
                            <td className="py-2.5 px-3 hidden md:table-cell">
                              <div className="flex justify-center">
                                <MiniSparkline points={asset.sparkline} positive={asset.change7dPct >= 0} />
                              </div>
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono text-[11px] capitalize whitespace-nowrap">
                              {asset.signal === 'bullish' ? (
                                <span className="inline-flex items-center gap-0.5 text-teal-300">
                                  <ArrowUpRight className="w-3 h-3" />
                                  Bullish
                                </span>
                              ) : asset.signal === 'bearish' ? (
                                <span className="inline-flex items-center gap-0.5 text-amber-400">
                                  <ArrowDownRight className="w-3 h-3" />
                                  Bearish
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-0.5 text-slate-400">
                                  <Minus className="w-3 h-3" />
                                  Neutral
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          {/* Right 5 cols: Selected Asset Deep Dive + AI Brief + Trending Crypto */}
          <div className="xl:col-span-5 space-y-4">
            {selectedAsset && (
              <section className="hud-panel rounded-xl p-4 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[11px] font-mono text-slate-400">
                      {selectedAsset.kind === 'crypto' ? 'Cryptocurrency' : 'Equity'} ·{' '}
                      {selectedAsset.symbol}
                    </div>
                    <h2 className="font-display text-lg font-bold text-slate-100 truncate">
                      {selectedAsset.name}
                    </h2>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-xl font-mono font-bold tabular-nums text-slate-100">
                      {formatMoney(selectedAsset.price, selectedAsset.currency)}
                    </div>
                    <div
                      className={`text-xs font-mono tabular-nums font-medium ${
                        selectedAsset.change24hPct >= 0 ? 'text-teal-300' : 'text-amber-400'
                      }`}
                    >
                      {formatPct(selectedAsset.change24hPct)} (24h)
                    </div>
                  </div>
                </div>

                {/* Price Trajectory Area Chart */}
                <div className="h-44 w-full rounded-lg border border-cyan-500/15 bg-[#010508] p-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={selectedAsset.sparkline}
                      margin={{ top: 6, right: 6, left: -12, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="marketAreaFill" x1="0" y1="0" x2="0" y2="1">
                          <stop
                            offset="0%"
                            stopColor={selectedAsset.change7dPct >= 0 ? '#14b8a6' : '#ea580c'}
                            stopOpacity={0.35}
                          />
                          <stop
                            offset="100%"
                            stopColor={selectedAsset.change7dPct >= 0 ? '#14b8a6' : '#ea580c'}
                            stopOpacity={0.02}
                          />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(45,212,191,0.08)" vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={{ fill: '#64748b', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                        axisLine={false}
                        tickLine={false}
                        minTickGap={28}
                      />
                      <YAxis
                        domain={['auto', 'auto']}
                        tick={{ fill: '#64748b', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                        axisLine={false}
                        tickLine={false}
                        width={54}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#020813',
                          borderColor: 'rgba(34,211,238,0.35)',
                          borderRadius: '8px',
                          fontSize: '12px',
                          fontFamily: 'JetBrains Mono',
                        }}
                        formatter={(val: unknown) => {
                          const num = typeof val === 'number' ? val : Number(val);
                          return [formatMoney(Number.isFinite(num) ? num : 0, selectedAsset.currency), 'Price'];
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="price"
                        stroke={selectedAsset.change7dPct >= 0 ? '#2dd4bf' : '#f97316'}
                        strokeWidth={2}
                        fill="url(#marketAreaFill)"
                        isAnimationActive
                        animationDuration={600}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>

                {/* Technical Metrics Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                  <div className="hud-tile rounded-lg p-2.5">
                    <div className="text-[10px] text-slate-400">24h Low / High</div>
                    <div className="font-mono tabular-nums text-slate-100 mt-0.5 truncate">
                      {formatMoney(selectedAsset.low24h, selectedAsset.currency)} –{' '}
                      {formatMoney(selectedAsset.high24h, selectedAsset.currency)}
                    </div>
                  </div>
                  <div className="hud-tile rounded-lg p-2.5">
                    <div className="text-[10px] text-slate-400">RSI-14</div>
                    <div className="font-mono tabular-nums text-cyan-200 mt-0.5">
                      {selectedAsset.rsi14 !== null ? selectedAsset.rsi14.toFixed(1) : '--'}
                    </div>
                  </div>
                  <div className="hud-tile rounded-lg p-2.5">
                    <div className="text-[10px] text-slate-400">Short SMA</div>
                    <div className="font-mono tabular-nums text-slate-100 mt-0.5">
                      {formatMoney(selectedAsset.smaShort, selectedAsset.currency)}
                    </div>
                  </div>
                  <div className="hud-tile rounded-lg p-2.5">
                    <div className="text-[10px] text-slate-400">Volatility</div>
                    <div className="font-mono tabular-nums text-amber-300 mt-0.5">
                      {selectedAsset.volatilityPct.toFixed(2)}%
                    </div>
                  </div>
                  <div className="hud-tile rounded-lg p-2.5">
                    <div className="text-[10px] text-slate-400">24h Volume</div>
                    <div className="font-mono tabular-nums text-slate-100 mt-0.5">
                      {formatCompactMoney(selectedAsset.volume24h)}
                    </div>
                  </div>
                  <div className="hud-tile rounded-lg p-2.5">
                    <div className="text-[10px] text-slate-400">Market Cap</div>
                    <div className="font-mono tabular-nums text-slate-100 mt-0.5">
                      {formatCompactMoney(selectedAsset.marketCap)}
                    </div>
                  </div>
                </div>

                {/* On-Demand Grounded AI Market Analysis */}
                <div className="space-y-2.5 pt-2 border-t border-cyan-500/15">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={analyzing || emergencyStop}
                        onClick={() => void handleAnalyzeSelected()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-50 transition-colors whitespace-nowrap"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        {analyzing ? 'Analyzing...' : `Analyze ${selectedAsset.symbol} with AI`}
                      </button>

                      {selectedAsset.kind === 'crypto' && (
                        <button
                          type="button"
                          onClick={() => {
                            playStarkCue('nav');
                            setPortfolioPrefill({ asset: selectedAsset, token: Date.now() });
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-teal-500/35 bg-[#020A0E] text-xs font-medium text-teal-200 hover:border-teal-400/70 transition-colors whitespace-nowrap"
                        >
                          <Wallet className="w-3.5 h-3.5" />
                          Track in Portfolio
                        </button>
                      )}
                    </div>

                    {selectedAnalysis && (
                      <button
                        type="button"
                        onClick={async () => {
                          await copyTextToClipboard(selectedAnalysis.analysis);
                          pushNotification({
                            title: 'Analysis copied',
                            message: `${selectedAsset.symbol} brief copied to clipboard.`,
                            level: 'info',
                          });
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-cyan-500/25 text-xs text-cyan-200 hover:bg-cyan-500/10"
                      >
                        <Copy className="w-3 h-3" />
                        Copy
                      </button>
                    )}
                  </div>

                  {selectedAnalysis && (
                    <div className="rounded-lg border border-cyan-500/20 bg-[#02060D]/90 p-3 text-xs leading-relaxed">
                      <SafeMarkdown content={selectedAnalysis.analysis} />
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* Trending Crypto Discovery */}
            <section className="hud-panel rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Flame className="w-4 h-4 text-amber-400" />
                  <h2 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-200">
                    Trending Crypto Discovery
                  </h2>
                </div>
                <span className="text-[10px] font-mono text-slate-400">CoinGecko Live</span>
              </div>

              {!data?.trendingCrypto || data.trendingCrypto.length === 0 ? (
                <p className="text-xs text-slate-400 py-2">
                  Trending cryptocurrency feed is currently refreshing.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {data.trendingCrypto.map((coin) => (
                    <a
                      key={coin.id}
                      href={coin.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hud-tile rounded-lg p-2.5 flex items-center justify-between gap-2 group"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {coin.thumb ? (
                          <img
                            src={coin.thumb}
                            alt={coin.name}
                            referrerPolicy="no-referrer"
                            className="w-5 h-5 rounded-full shrink-0"
                          />
                        ) : (
                          <span className="w-5 h-5 rounded-full bg-amber-500/15 text-[9px] font-mono text-amber-300 flex items-center justify-center shrink-0">
                            {coin.symbol.slice(0, 2)}
                          </span>
                        )}
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-100 group-hover:text-cyan-200 truncate">
                            {coin.symbol}
                          </div>
                          <div className="text-[10px] text-slate-400 truncate">
                            {coin.name}
                            {coin.marketCapRank ? ` · #${coin.marketCapRank}` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0 flex items-center gap-1.5">
                        <div className="font-mono tabular-nums text-[10px]">
                          <div className="text-slate-200">
                            {coin.priceUsd !== null ? formatMoney(coin.priceUsd, 'USD') : '--'}
                          </div>
                          <div
                            className={
                              coin.change24hPct === null
                                ? 'text-slate-500'
                                : coin.change24hPct >= 0
                                  ? 'text-teal-300'
                                  : 'text-amber-400'
                            }
                          >
                            {formatPct(coin.change24hPct)}
                          </div>
                        </div>
                        <ExternalLink className="w-3 h-3 text-slate-500 group-hover:text-cyan-300" />
                      </div>
                    </a>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
