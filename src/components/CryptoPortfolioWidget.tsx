import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Pencil,
  Plus,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { playStarkCue } from '../lib/starkSound';
import { useJarvisStore } from '../store/useJarvisStore';
import type {
  CryptoPortfolioHolding,
  MarketAssetQuote,
  TrendingCryptoItem,
} from '../types/jarvis';

interface CryptoPortfolioWidgetProps {
  cryptoAssets: MarketAssetQuote[];
  trendingCrypto?: TrendingCryptoItem[];
  onSyncPortfolio?: (holdings: CryptoPortfolioHolding[]) => Promise<void>;
  onSelectAsset?: (assetId: string) => void;
  prefillRequest?: { asset: MarketAssetQuote; token: number } | null;
  lastUpdatedAt?: number | null;
}

interface LiveMatch {
  priceUsd: number;
  change24hPct: number | null;
  imageUrl?: string;
  assetId?: string;
  isLive: boolean;
}

interface EnrichedHolding {
  holding: CryptoPortfolioHolding;
  livePriceUsd: number;
  change24hPct: number | null;
  imageUrl?: string;
  matchedAssetId?: string;
  isLive: boolean;
  costBasisUsd: number;
  marketValueUsd: number;
  unrealizedPnlUsd: number;
  unrealizedPnlPct: number;
  delta24hUsd: number;
  allocationPct: number;
}

const ALLOCATION_COLORS = [
  '#14b8a6',
  '#22d3ee',
  '#38bdf8',
  '#818cf8',
  '#f59e0b',
  '#fb923c',
  '#2dd4bf',
  '#94a3b8',
];

function formatUsd(value: number, signed = false): string {
  if (!Number.isFinite(value)) return '$0.00';
  const abs = Math.abs(value);
  const maxFrac = abs > 0 && abs < 0.01 ? 6 : abs > 0 && abs < 1 ? 4 : 2;
  const formatted = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: maxFrac,
  }).format(abs);
  if (signed) {
    if (value > 0) return `+${formatted}`;
    if (value < 0) return `-${formatted}`;
    return formatted;
  }
  return value < 0 ? `-${formatted}` : formatted;
}

function formatQty(value: number): string {
  if (!Number.isFinite(value)) return '0';
  if (value >= 1000) return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (value >= 1) return value.toLocaleString('en-US', { maximumFractionDigits: 4 });
  return value.toLocaleString('en-US', { maximumFractionDigits: 6 });
}

function formatPct(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '--';
  return `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`;
}

function findLiveQuote(
  holding: CryptoPortfolioHolding,
  cryptoAssets: MarketAssetQuote[],
  trendingCrypto: TrendingCryptoItem[],
): LiveMatch {
  const sym = holding.symbol.trim().toUpperCase();
  const byId = holding.assetId
    ? cryptoAssets.find((a) => a.id === holding.assetId)
    : undefined;
  const marketMatch = byId ?? cryptoAssets.find((a) => a.symbol.toUpperCase() === sym);
  if (marketMatch && Number.isFinite(marketMatch.price) && marketMatch.price > 0) {
    return {
      priceUsd: marketMatch.price,
      change24hPct: Number.isFinite(marketMatch.change24hPct) ? marketMatch.change24hPct : null,
      imageUrl: marketMatch.imageUrl,
      assetId: marketMatch.id,
      isLive: true,
    };
  }

  const trendingMatch = trendingCrypto.find((c) => c.symbol.toUpperCase() === sym);
  if (
    trendingMatch &&
    typeof trendingMatch.priceUsd === 'number' &&
    Number.isFinite(trendingMatch.priceUsd) &&
    trendingMatch.priceUsd > 0
  ) {
    return {
      priceUsd: trendingMatch.priceUsd,
      change24hPct: trendingMatch.change24hPct,
      imageUrl: trendingMatch.thumb,
      isLive: true,
    };
  }

  return {
    priceUsd: holding.avgBuyPriceUsd,
    change24hPct: null,
    isLive: false,
  };
}

export function CryptoPortfolioWidget({
  cryptoAssets,
  trendingCrypto = [],
  onSyncPortfolio,
  onSelectAsset,
  prefillRequest,
  lastUpdatedAt,
}: CryptoPortfolioWidgetProps) {
  const holdings = useJarvisStore((s) => s.cryptoPortfolio);
  const upsertCryptoHolding = useJarvisStore((s) => s.upsertCryptoHolding);
  const removeCryptoHolding = useJarvisStore((s) => s.removeCryptoHolding);
  const pushNotification = useJarvisStore((s) => s.pushNotification);

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [symbol, setSymbol] = useState('');
  const [name, setName] = useState('');
  const [assetId, setAssetId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [avgBuyPrice, setAvgBuyPrice] = useState('');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState('');
  const [syncState, setSyncState] = useState<'idle' | 'syncing' | 'synced'>('idle');

  const resetForm = () => {
    setEditingId(null);
    setSymbol('');
    setName('');
    setAssetId('');
    setQuantity('');
    setAvgBuyPrice('');
    setNote('');
    setFormError('');
  };

  const openPrefilledForm = (asset: MarketAssetQuote) => {
    const existing = holdings.find(
      (h) => h.assetId === asset.id || h.symbol.toUpperCase() === asset.symbol.toUpperCase(),
    );
    setFormError('');
    if (existing) {
      setEditingId(existing.id);
      setSymbol(existing.symbol);
      setName(existing.name);
      setAssetId(existing.assetId || asset.id);
      setQuantity(String(existing.quantity));
      setAvgBuyPrice(String(existing.avgBuyPriceUsd));
      setNote(existing.note || '');
    } else {
      setEditingId(null);
      setSymbol(asset.symbol.toUpperCase());
      setName(asset.name);
      setAssetId(asset.id);
      setQuantity('');
      setAvgBuyPrice(String(asset.price));
      setNote('');
    }
    setFormOpen(true);
  };

  useEffect(() => {
    if (!prefillRequest) return;
    openPrefilledForm(prefillRequest.asset);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillRequest?.token]);

  const enriched = useMemo(() => {
    const base = holdings.map((holding) => {
      const live = findLiveQuote(holding, cryptoAssets, trendingCrypto);
      const costBasisUsd = holding.quantity * holding.avgBuyPriceUsd;
      const marketValueUsd = holding.quantity * live.priceUsd;
      const unrealizedPnlUsd = marketValueUsd - costBasisUsd;
      const unrealizedPnlPct = costBasisUsd > 0 ? (unrealizedPnlUsd / costBasisUsd) * 100 : 0;
      const delta24hUsd =
        live.change24hPct !== null && live.change24hPct > -99.9
          ? marketValueUsd - marketValueUsd / (1 + live.change24hPct / 100)
          : 0;
      return {
        holding,
        livePriceUsd: live.priceUsd,
        change24hPct: live.change24hPct,
        imageUrl: live.imageUrl,
        matchedAssetId: live.assetId,
        isLive: live.isLive,
        costBasisUsd,
        marketValueUsd,
        unrealizedPnlUsd,
        unrealizedPnlPct,
        delta24hUsd,
      };
    });

    const totalValueUsd = base.reduce((acc, item) => acc + item.marketValueUsd, 0);
    const totalCostUsd = base.reduce((acc, item) => acc + item.costBasisUsd, 0);
    const totalPnlUsd = totalValueUsd - totalCostUsd;
    const totalPnlPct = totalCostUsd > 0 ? (totalPnlUsd / totalCostUsd) * 100 : 0;
    const totalDelta24hUsd = base.reduce((acc, item) => acc + item.delta24hUsd, 0);
    const prev24hTotal = totalValueUsd - totalDelta24hUsd;
    const totalDelta24hPct = prev24hTotal > 0 ? (totalDelta24hUsd / prev24hTotal) * 100 : 0;

    const rows: EnrichedHolding[] = base
      .map((item) => ({
        ...item,
        allocationPct: totalValueUsd > 0 ? (item.marketValueUsd / totalValueUsd) * 100 : 0,
      }))
      .sort((a, b) => b.marketValueUsd - a.marketValueUsd);

    const liveCount = rows.filter((r) => r.isLive).length;

    return {
      rows,
      totalValueUsd,
      totalCostUsd,
      totalPnlUsd,
      totalPnlPct,
      totalDelta24hUsd,
      totalDelta24hPct,
      liveCount,
    };
  }, [holdings, cryptoAssets, trendingCrypto]);

  const chartData = useMemo(
    () =>
      enriched.rows.slice(0, 10).map((r) => ({
        symbol: r.holding.symbol,
        value: Number(r.marketValueUsd.toFixed(2)),
        pnl: Number(r.unrealizedPnlUsd.toFixed(2)),
        allocation: Number(r.allocationPct.toFixed(1)),
      })),
    [enriched.rows],
  );

  const persistSync = async (next: CryptoPortfolioHolding[]) => {
    if (!onSyncPortfolio) return;
    setSyncState('syncing');
    try {
      await onSyncPortfolio(next);
      setSyncState('synced');
    } catch {
      setSyncState('idle');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSymbol = symbol.trim().toUpperCase();
    const cleanName = name.trim() || cleanSymbol;
    const qtyNum = Number(quantity);
    const avgNum = Number(avgBuyPrice);

    if (!cleanSymbol || cleanSymbol.length > 16) {
      setFormError('Enter a valid asset symbol (1–16 characters).');
      return;
    }
    if (!cleanName || cleanName.length > 80) {
      setFormError('Asset name must be 1–80 characters.');
      return;
    }
    if (!Number.isFinite(qtyNum) || qtyNum <= 0 || qtyNum > 1_000_000_000_000) {
      setFormError('Quantity must be greater than zero.');
      return;
    }
    if (!Number.isFinite(avgNum) || avgNum < 0 || avgNum > 1_000_000_000) {
      setFormError('Enter a valid average buy price in USD.');
      return;
    }
    if (!editingId && holdings.length >= 30) {
      setFormError('Portfolio limit reached (30 tracked assets). Remove one first.');
      return;
    }

    setFormError('');
    const next = upsertCryptoHolding({
      ...(editingId ? { id: editingId } : {}),
      symbol: cleanSymbol,
      name: cleanName,
      quantity: qtyNum,
      avgBuyPriceUsd: avgNum,
      assetId: assetId.trim() || undefined,
      note: note.trim() || undefined,
    });

    playStarkCue('confirm');
    pushNotification({
      title: editingId ? `${cleanSymbol} holding updated` : `${cleanSymbol} added to portfolio`,
      message: `${formatQty(qtyNum)} ${cleanSymbol} at avg ${formatUsd(avgNum)}.`,
      level: 'success',
    });
    resetForm();
    setFormOpen(false);
    await persistSync(next);
  };

  const handleEdit = (item: CryptoPortfolioHolding) => {
    playStarkCue('nav');
    setEditingId(item.id);
    setSymbol(item.symbol);
    setName(item.name);
    setAssetId(item.assetId || '');
    setQuantity(String(item.quantity));
    setAvgBuyPrice(String(item.avgBuyPriceUsd));
    setNote(item.note || '');
    setFormError('');
    setFormOpen(true);
  };

  const handleRemove = async (item: CryptoPortfolioHolding) => {
    playStarkCue('alert');
    const next = removeCryptoHolding(item.id);
    if (editingId === item.id) {
      resetForm();
      setFormOpen(false);
    }
    pushNotification({
      title: `${item.symbol} removed`,
      message: 'Digital asset position deleted from portfolio tracker.',
      level: 'info',
    });
    await persistSync(next);
  };

  const updatedLabel = lastUpdatedAt
    ? new Date(lastUpdatedAt).toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : null;

  const pnlPositive = enriched.totalPnlUsd >= 0;
  const deltaPositive = enriched.totalDelta24hUsd >= 0;

  return (
    <section className="hud-panel rounded-xl p-4 space-y-4 border border-teal-500/25">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2">
            <Wallet className="w-4 h-4 text-teal-300 shrink-0" />
            <h2 className="font-display text-sm font-bold tracking-wide uppercase text-slate-100">
              Crypto &amp; Digital Asset Portfolio
            </h2>
          </div>
          <p className="text-[11px] font-mono text-slate-400">
            {holdings.length > 0
              ? `${enriched.liveCount}/${holdings.length} live CoinGecko valuations`
              : 'Track holdings with real-time USD valuations synced to your account'}
            {updatedLabel ? ` · Updated ${updatedLabel}` : ''}
            {syncState === 'syncing' ? ' · Syncing...' : syncState === 'synced' ? ' · Synced' : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            playStarkCue('nav');
            if (formOpen && !editingId) {
              setFormOpen(false);
            } else {
              resetForm();
              setFormOpen(true);
            }
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-500/90 hover:bg-teal-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
        >
          {formOpen && !editingId ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
          {formOpen && !editingId ? 'Close' : 'Add Holding'}
        </button>
      </div>

      {/* Add / Edit Inline Form */}
      {formOpen && (
        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-cyan-500/25 bg-[#020813]/95 p-3.5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-mono uppercase tracking-wider text-cyan-200">
              {editingId ? `Edit ${symbol || 'Holding'}` : 'Add Digital Asset Holding'}
            </span>
            <button
              type="button"
              onClick={() => {
                resetForm();
                setFormOpen(false);
              }}
              className="text-xs text-slate-400 hover:text-slate-200"
            >
              Cancel
            </button>
          </div>

          {/* Quick-pick live CoinGecko assets */}
          {cryptoAssets.length > 0 && !editingId && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 mr-1">
                Quick pick:
              </span>
              {cryptoAssets.slice(0, 8).map((asset) => (
                <button
                  key={asset.id}
                  type="button"
                  onClick={() => {
                    playStarkCue('nav');
                    setSymbol(asset.symbol.toUpperCase());
                    setName(asset.name);
                    setAssetId(asset.id);
                    if (!avgBuyPrice) setAvgBuyPrice(String(asset.price));
                    setFormError('');
                  }}
                  className={`px-2 py-0.5 rounded border text-[11px] font-mono transition-colors ${
                    symbol.toUpperCase() === asset.symbol.toUpperCase()
                      ? 'border-teal-400/70 bg-teal-500/15 text-teal-200'
                      : 'border-cyan-500/20 bg-[#01050A] text-slate-300 hover:border-cyan-400/50'
                  }`}
                >
                  {asset.symbol}
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            <label className="space-y-1">
              <span className="block text-[10px] font-mono uppercase text-slate-400">Symbol</span>
              <input
                type="text"
                maxLength={16}
                value={symbol}
                onChange={(e) => {
                  const nextSym = e.target.value.toUpperCase();
                  setSymbol(nextSym);
                  const matched = cryptoAssets.find((a) => a.symbol.toUpperCase() === nextSym);
                  if (matched && !editingId) {
                    setName(matched.name);
                    setAssetId(matched.id);
                    if (!avgBuyPrice) setAvgBuyPrice(String(matched.price));
                  } else if (!matched && assetId) {
                    setAssetId('');
                  }
                  setFormError('');
                }}
                placeholder="BTC"
                className="w-full bg-[#01050A] border border-cyan-500/25 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-teal-400"
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[10px] font-mono uppercase text-slate-400">Asset Name</span>
              <input
                type="text"
                maxLength={80}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setFormError('');
                }}
                placeholder="Bitcoin"
                className="w-full bg-[#01050A] border border-cyan-500/25 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-teal-400"
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[10px] font-mono uppercase text-slate-400">Quantity</span>
              <input
                type="number"
                step="any"
                min="0"
                value={quantity}
                onChange={(e) => {
                  setQuantity(e.target.value);
                  setFormError('');
                }}
                placeholder="0.25"
                className="w-full bg-[#01050A] border border-cyan-500/25 rounded-lg px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-teal-400"
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[10px] font-mono uppercase text-slate-400">
                Avg Buy (USD)
              </span>
              <input
                type="number"
                step="any"
                min="0"
                value={avgBuyPrice}
                onChange={(e) => {
                  setAvgBuyPrice(e.target.value);
                  setFormError('');
                }}
                placeholder="65000"
                className="w-full bg-[#01050A] border border-cyan-500/25 rounded-lg px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-teal-400"
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[10px] font-mono uppercase text-slate-400">
                Note (Optional)
              </span>
              <input
                type="text"
                maxLength={160}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Cold wallet"
                className="w-full bg-[#01050A] border border-cyan-500/25 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-teal-400"
              />
            </label>
          </div>

          {formError && <p className="text-xs text-amber-300">{formError}</p>}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                resetForm();
                setFormOpen(false);
              }}
              className="px-3 py-1.5 rounded-lg border border-cyan-500/25 text-xs text-slate-300 hover:bg-cyan-500/10"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              {editingId ? 'Update Holding' : 'Save Holding'}
            </button>
          </div>
        </form>
      )}

      {/* Empty State */}
      {enriched.rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-cyan-500/25 bg-[#020813]/60 px-4 py-6 text-center space-y-3">
          <p className="text-xs text-slate-300">
            No digital assets tracked yet. Add your holdings to monitor live market value, unrealized P&amp;L, and allocation.
          </p>
          {cryptoAssets.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-2">
              {cryptoAssets.slice(0, 4).map((asset) => (
                <button
                  key={`empty-${asset.id}`}
                  type="button"
                  onClick={() => openPrefilledForm(asset)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-teal-500/30 bg-[#020A0E] hover:border-teal-400/70 text-xs font-mono text-teal-200 transition-colors"
                >
                  <Plus className="w-3 h-3" />
                  Track {asset.symbol}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <>
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="hud-tile rounded-lg p-3">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                Total Value
              </div>
              <div className="text-lg font-mono font-bold tabular-nums text-slate-100 mt-1 truncate">
                {formatUsd(enriched.totalValueUsd)}
              </div>
              <div className="text-[11px] font-mono text-slate-400 mt-0.5 tabular-nums">
                {enriched.rows.length} position{enriched.rows.length === 1 ? '' : 's'}
              </div>
            </div>

            <div className="hud-tile rounded-lg p-3">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                Cost Basis
              </div>
              <div className="text-lg font-mono font-bold tabular-nums text-slate-200 mt-1 truncate">
                {formatUsd(enriched.totalCostUsd)}
              </div>
              <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                Invested capital
              </div>
            </div>

            <div className="hud-tile rounded-lg p-3">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                Unrealized P&amp;L
              </div>
              <div
                className={`text-lg font-mono font-bold tabular-nums mt-1 truncate ${
                  pnlPositive ? 'text-teal-300' : 'text-amber-400'
                }`}
              >
                {formatUsd(enriched.totalPnlUsd, true)}
              </div>
              <div
                className={`inline-flex items-center gap-0.5 text-[11px] font-mono tabular-nums mt-0.5 ${
                  pnlPositive ? 'text-teal-300/90' : 'text-amber-400/90'
                }`}
              >
                {pnlPositive ? (
                  <ArrowUpRight className="w-3 h-3" />
                ) : (
                  <ArrowDownRight className="w-3 h-3" />
                )}
                {formatPct(enriched.totalPnlPct)}
              </div>
            </div>

            <div className="hud-tile rounded-lg p-3">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                24h Valuation Δ
              </div>
              <div
                className={`text-lg font-mono font-bold tabular-nums mt-1 truncate ${
                  deltaPositive ? 'text-teal-300' : 'text-amber-400'
                }`}
              >
                {formatUsd(enriched.totalDelta24hUsd, true)}
              </div>
              <div
                className={`text-[11px] font-mono tabular-nums mt-0.5 ${
                  deltaPositive ? 'text-teal-300/90' : 'text-amber-400/90'
                }`}
              >
                {formatPct(enriched.totalDelta24hPct)} live 24h
              </div>
            </div>
          </div>

          {/* Segmented Allocation Bar */}
          {enriched.totalValueUsd > 0 && (
            <div className="space-y-1.5">
              <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-[#01050A] border border-cyan-500/15">
                {enriched.rows.map((row, idx) => (
                  <div
                    key={`bar-${row.holding.id}`}
                    style={{
                      width: `${Math.max(1.2, row.allocationPct)}%`,
                      backgroundColor: ALLOCATION_COLORS[idx % ALLOCATION_COLORS.length],
                    }}
                    title={`${row.holding.symbol}: ${row.allocationPct.toFixed(1)}%`}
                    className="h-full transition-all duration-500 border-r border-[#020A0E]/80 last:border-r-0"
                  />
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-mono text-slate-400">
                {enriched.rows.slice(0, 6).map((row, idx) => (
                  <span key={`legend-${row.holding.id}`} className="inline-flex items-center gap-1.5 tabular-nums">
                    <span
                      className="w-2 h-2 rounded-xs shrink-0"
                      style={{ backgroundColor: ALLOCATION_COLORS[idx % ALLOCATION_COLORS.length] }}
                    />
                    <span className="text-slate-200">{row.holding.symbol}</span>
                    <span>{row.allocationPct.toFixed(1)}%</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Holdings Table + Value Bar Chart */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
            <div className="xl:col-span-8 overflow-x-auto rounded-lg border border-cyan-500/15 bg-[#020813]/70">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-cyan-500/15 text-[10px] font-mono uppercase tracking-wider text-slate-400">
                    <th className="py-2 px-3 font-medium">Asset</th>
                    <th className="py-2 px-2.5 font-medium text-right">Qty</th>
                    <th className="py-2 px-2.5 font-medium text-right hidden sm:table-cell">Avg Buy</th>
                    <th className="py-2 px-2.5 font-medium text-right">Live Price</th>
                    <th className="py-2 px-2.5 font-medium text-right">Value</th>
                    <th className="py-2 px-2.5 font-medium text-right">P&amp;L</th>
                    <th className="py-2 px-2.5 font-medium text-right hidden md:table-cell">Alloc</th>
                    <th className="py-2 px-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cyan-500/10 text-xs">
                  {enriched.rows.map((row) => {
                    const up = row.unrealizedPnlUsd >= 0;
                    const dayUp = (row.change24hPct ?? 0) >= 0;
                    return (
                      <tr
                        key={row.holding.id}
                        className="hover:bg-cyan-500/6 transition-colors"
                      >
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-2 min-w-0">
                            {row.imageUrl ? (
                              <img
                                src={row.imageUrl}
                                alt={row.holding.name}
                                referrerPolicy="no-referrer"
                                className="w-5 h-5 rounded-full shrink-0 bg-slate-900"
                              />
                            ) : (
                              <span className="w-5 h-5 rounded-full bg-teal-500/15 border border-teal-500/30 text-[9px] font-mono font-semibold text-teal-200 flex items-center justify-center shrink-0">
                                {row.holding.symbol.slice(0, 2)}
                              </span>
                            )}
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                {row.matchedAssetId && onSelectAsset ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      playStarkCue('nav');
                                      onSelectAsset(row.matchedAssetId!);
                                    }}
                                    className="font-semibold text-slate-100 hover:text-cyan-300 transition-colors"
                                  >
                                    {row.holding.symbol}
                                  </button>
                                ) : (
                                  <span className="font-semibold text-slate-100">
                                    {row.holding.symbol}
                                  </span>
                                )}
                                {!row.isLive && (
                                  <span className="text-[9px] font-mono text-amber-300/80">
                                    cost
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-slate-400 truncate max-w-[130px]">
                                {row.holding.note || row.holding.name}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-200 whitespace-nowrap">
                          {formatQty(row.holding.quantity)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-400 hidden sm:table-cell whitespace-nowrap">
                          {formatUsd(row.holding.avgBuyPriceUsd)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="text-slate-100">{formatUsd(row.livePriceUsd)}</div>
                          {row.change24hPct !== null && (
                            <div
                              className={`text-[10px] ${
                                dayUp ? 'text-teal-300' : 'text-amber-400'
                              }`}
                            >
                              {formatPct(row.change24hPct)}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-semibold text-slate-100 whitespace-nowrap">
                          {formatUsd(row.marketValueUsd)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className={up ? 'text-teal-300' : 'text-amber-400'}>
                            {formatUsd(row.unrealizedPnlUsd, true)}
                          </div>
                          <div
                            className={`text-[10px] ${
                              up ? 'text-teal-300/80' : 'text-amber-400/80'
                            }`}
                          >
                            {formatPct(row.unrealizedPnlPct)}
                          </div>
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300 hidden md:table-cell whitespace-nowrap">
                          {row.allocationPct.toFixed(1)}%
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleEdit(row.holding)}
                              title={`Edit ${row.holding.symbol}`}
                              aria-label={`Edit ${row.holding.symbol}`}
                              className="p-1.5 rounded hover:bg-cyan-500/15 text-slate-400 hover:text-cyan-200 transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleRemove(row.holding)}
                              title={`Delete ${row.holding.symbol}`}
                              aria-label={`Delete ${row.holding.symbol}`}
                              className="p-1.5 rounded hover:bg-amber-500/15 text-slate-400 hover:text-amber-300 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Live Holding Valuation Bar Chart */}
            <div className="xl:col-span-4 rounded-lg border border-teal-500/20 bg-[#01070C] p-3 space-y-2">
              <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-[0.12em]">
                <span className="text-teal-300">Holding Value (USD)</span>
                <span className="text-slate-400 tabular-nums">Top {chartData.length}</span>
              </div>
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartData}
                    margin={{ top: 8, right: 6, left: -8, bottom: 0 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="rgba(45,212,191,0.08)"
                      vertical={false}
                    />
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
                      tickFormatter={(v) =>
                        v >= 1000 ? `$${(v / 1000).toFixed(0)}k` : `$${v}`
                      }
                    />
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
                        return [formatUsd(Number.isFinite(num) ? num : 0), 'Value'];
                      }}
                    />
                    <Bar
                      dataKey="value"
                      radius={[3, 3, 0, 0]}
                      isAnimationActive
                      animationDuration={650}
                    >
                      {chartData.map((entry) => (
                        <Cell
                          key={entry.symbol}
                          fill={entry.pnl >= 0 ? '#14b8a6' : '#ea580c'}
                          fillOpacity={0.86}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
