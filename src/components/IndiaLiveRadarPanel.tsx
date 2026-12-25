import { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CloudSun,
  Crosshair,
  Droplets,
  ExternalLink,
  Flame,
  Landmark,
  MapPin,
  RefreshCw,
  Rocket,
  Search,
  Sparkles,
  Thermometer,
  Wind,
} from 'lucide-react';
import {
  INDIA_LAND_SVG_PATH,
  INDIA_NEIGHBORS_SVG_PATH,
  INDIA_SVG_H,
  INDIA_SVG_W,
  projectIndiaLonLat,
} from '../lib/indiaMapData';
import { playStarkCue } from '../lib/starkSound';
import { useJarvisStore } from '../store/useJarvisStore';
import type {
  IndiaCityLiveSummary,
  IndiaCityTrendItem,
  IndiaTrendCategory,
  IndiaZone,
} from '../types/jarvis';

interface IndiaLiveRadarPanelProps {
  cities: IndiaCityLiveSummary[];
  loading: boolean;
  refreshing: boolean;
  error: string;
  fetchedAt: number | null;
  selectedCityId: string;
  cityDeepLoading: boolean;
  emergencyStop: boolean;
  scanningIntel: boolean;
  onSelectCity: (city: IndiaCityLiveSummary, deepFetch?: boolean) => void;
  onRefresh: () => void;
  onFocusOnEarth: (city: IndiaCityLiveSummary) => void;
  onScanCityIntel: (prompt: string) => Promise<void>;
}

const INDIA_CAT_META: Record<
  Exclude<IndiaTrendCategory, 'all'>,
  {
    label: string;
    shortLabel: string;
    color: string;
    badgeClass: string;
    dotClass: string;
    icon: typeof Flame;
  }
> = {
  trending: {
    label: 'Trending',
    shortLabel: 'Trend',
    color: '#fbbf24',
    badgeClass: 'border-amber-400/40 bg-amber-500/12 text-amber-200',
    dotClass: 'bg-amber-400',
    icon: Flame,
  },
  tech_startup: {
    label: 'Tech & Startups',
    shortLabel: 'Tech',
    color: '#22d3ee',
    badgeClass: 'border-cyan-400/40 bg-cyan-500/12 text-cyan-200',
    dotClass: 'bg-cyan-400',
    icon: Rocket,
  },
  business: {
    label: 'Business',
    shortLabel: 'Business',
    color: '#34d399',
    badgeClass: 'border-emerald-400/40 bg-emerald-500/12 text-emerald-200',
    dotClass: 'bg-emerald-400',
    icon: Landmark,
  },
  events: {
    label: 'Events & Fests',
    shortLabel: 'Events',
    color: '#fb7185',
    badgeClass: 'border-rose-400/40 bg-rose-500/12 text-rose-200',
    dotClass: 'bg-rose-400',
    icon: Sparkles,
  },
  civic: {
    label: 'Civic & Weather',
    shortLabel: 'Civic',
    color: '#c084fc',
    badgeClass: 'border-purple-400/40 bg-purple-500/12 text-purple-200',
    dotClass: 'bg-purple-400',
    icon: Building2,
  },
};

const ZONE_OPTIONS: Array<{ id: IndiaZone; label: string }> = [
  { id: 'all', label: 'All India' },
  { id: 'north', label: 'North' },
  { id: 'south', label: 'South' },
  { id: 'west', label: 'West' },
  { id: 'east', label: 'East' },
  { id: 'central', label: 'Central' },
  { id: 'northeast', label: 'Northeast' },
];

// Manual label anchor offsets so nearby Indian metros never overlap on the map
const LABEL_OFFSETS: Record<string, { dx: number; dy: number; anchor: 'start' | 'end' | 'middle' }> = {
  delhi: { dx: 9, dy: -6, anchor: 'start' },
  chandigarh: { dx: -9, dy: -5, anchor: 'end' },
  jaipur: { dx: -9, dy: 4, anchor: 'end' },
  lucknow: { dx: 9, dy: 4, anchor: 'start' },
  patna: { dx: 9, dy: -5, anchor: 'start' },
  guwahati: { dx: -8, dy: -8, anchor: 'end' },
  ahmedabad: { dx: -9, dy: -4, anchor: 'end' },
  surat: { dx: -9, dy: 7, anchor: 'end' },
  indore: { dx: -9, dy: 4, anchor: 'end' },
  bhopal: { dx: 9, dy: -5, anchor: 'start' },
  kolkata: { dx: 9, dy: 6, anchor: 'start' },
  bhubaneswar: { dx: 9, dy: 6, anchor: 'start' },
  nagpur: { dx: 9, dy: 4, anchor: 'start' },
  mumbai: { dx: -9, dy: 2, anchor: 'end' },
  pune: { dx: 9, dy: 7, anchor: 'start' },
  hyderabad: { dx: 9, dy: 4, anchor: 'start' },
  visakhapatnam: { dx: 9, dy: 4, anchor: 'start' },
  chennai: { dx: 9, dy: 4, anchor: 'start' },
  bengaluru: { dx: -9, dy: 4, anchor: 'end' },
  kochi: { dx: -9, dy: 6, anchor: 'end' },
};

const ZONE_VIEWBOX: Record<IndiaZone, string> = {
  all: `0 0 ${INDIA_SVG_W} ${INDIA_SVG_H}`,
  north: '90 18 330 280',
  south: '105 395 310 275',
  west: '20 245 270 250',
  east: '260 210 265 245',
  central: '115 245 275 235',
  northeast: '375 155 245 215',
};

type SortMode = 'heat' | 'alpha' | 'temp';

function formatIstClock(date: Date): string {
  try {
    return date.toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  } catch {
    return '--:--:--';
  }
}

export function IndiaLiveRadarPanel({
  cities,
  loading,
  refreshing,
  error,
  fetchedAt,
  selectedCityId,
  cityDeepLoading,
  emergencyStop,
  scanningIntel,
  onSelectCity,
  onRefresh,
  onFocusOnEarth,
  onScanCityIntel,
}: IndiaLiveRadarPanelProps) {
  const hudViewMode = useJarvisStore((s) => s.hudViewMode);
  const isWireframe = hudViewMode === 'wireframe';

  const [zone, setZone] = useState<IndiaZone>('all');
  const [categoryFilter, setCategoryFilter] = useState<IndiaTrendCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('heat');
  const [hoveredCityId, setHoveredCityId] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const zoneCities = useMemo(() => {
    return zone === 'all' ? cities : cities.filter((c) => c.zone === zone);
  }, [cities, zone]);

  const filteredCities = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = zoneCities.filter((city) => {
      if (categoryFilter !== 'all') {
        const hasMatch =
          city.topCategory === categoryFilter ||
          city.trends.some((t) => t.category === categoryFilter);
        if (!hasMatch) return false;
      }
      if (!q) return true;
      return (
        city.name.toLowerCase().includes(q) ||
        city.state.toLowerCase().includes(q) ||
        city.code.toLowerCase().includes(q) ||
        city.topHeadline.toLowerCase().includes(q) ||
        city.trends.some((t) => t.title.toLowerCase().includes(q))
      );
    });

    const sorted = [...list];
    if (sortMode === 'heat') {
      sorted.sort((a, b) => b.heatScore - a.heatScore || b.trendCount - a.trendCount);
    } else if (sortMode === 'alpha') {
      sorted.sort((a, b) => a.name.localeCompare(b.name));
    } else if (sortMode === 'temp') {
      sorted.sort((a, b) => (b.weather?.tempC ?? -99) - (a.weather?.tempC ?? -99));
    }
    return sorted;
  }, [zoneCities, categoryFilter, searchQuery, sortMode]);

  const selectedCity = useMemo(() => {
    return (
      cities.find((c) => c.id === selectedCityId) ||
      filteredCities[0] ||
      zoneCities[0] ||
      cities[0] ||
      null
    );
  }, [cities, selectedCityId, filteredCities, zoneCities]);

  const hoveredCity = useMemo(
    () => (hoveredCityId ? cities.find((c) => c.id === hoveredCityId) || null : null),
    [cities, hoveredCityId],
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<Exclude<IndiaTrendCategory, 'all'>, number> = {
      trending: 0,
      tech_startup: 0,
      business: 0,
      events: 0,
      civic: 0,
    };
    for (const c of zoneCities) {
      for (const t of c.trends) {
        counts[t.category] += 1;
      }
    }
    return counts;
  }, [zoneCities]);

  const totalZoneTrends =
    categoryCounts.trending +
    categoryCounts.tech_startup +
    categoryCounts.business +
    categoryCounts.events +
    categoryCounts.civic;

  const selectedCityTrends = useMemo<IndiaCityTrendItem[]>(() => {
    if (!selectedCity) return [];
    if (categoryFilter === 'all') return selectedCity.trends;
    return selectedCity.trends.filter((t) => t.category === categoryFilter);
  }, [selectedCity, categoryFilter]);

  const selectedPos = selectedCity
    ? projectIndiaLonLat(selectedCity.lon, selectedCity.lat)
    : null;

  const meshNeighborCities = useMemo(() => {
    if (!selectedCity || !selectedPos) return [];
    return zoneCities
      .filter((c) => c.id !== selectedCity.id)
      .map((c) => {
        const p = projectIndiaLonLat(c.lon, c.lat);
        return { city: c, pos: p, dist: Math.hypot(p.x - selectedPos.x, p.y - selectedPos.y) };
      })
      .sort((a, b) => a.dist - b.dist)
      .slice(0, 4);
  }, [selectedCity, selectedPos, zoneCities]);

  const graticuleLons = [70, 75, 80, 85, 90, 95];
  const graticuleLats = [10, 15, 20, 25, 30, 35];

  return (
    <div className="space-y-4">
      {/* Header Control Bar */}
      <section className="hud-panel rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg border border-amber-400/40 bg-amber-500/10 flex items-center justify-center shrink-0">
              <MapPin className="w-4 h-4 text-amber-300" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xs sm:text-sm font-display font-semibold tracking-wider uppercase text-cyan-100 truncate">
                India Live City Trending Radar
              </h2>
              <div className="text-[11px] font-mono tabular-nums text-slate-400 flex flex-wrap items-center gap-2">
                <span>IST {formatIstClock(now)}</span>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-300">
                  {zoneCities.length} Cities · {totalZoneTrends} Live Stories
                </span>
                {fetchedAt && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      Updated {new Date(fetchedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="India zone focus"
              className="flex flex-wrap items-center gap-0.5 p-1 rounded-lg bg-[#02060D] border border-cyan-500/20"
            >
              {ZONE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    playStarkCue('nav');
                    setZone(opt.id);
                  }}
                  className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                    zone === opt.id
                      ? 'bg-amber-500/20 text-amber-200'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={refreshing || loading}
              onClick={() => {
                playStarkCue('activate');
                onRefresh();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-500/30 bg-[#02060D] text-xs font-medium text-cyan-200 hover:bg-cyan-500/15 disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              {refreshing ? 'Scanning...' : 'Refresh All India'}
            </button>
          </div>
        </div>

        {/* Category Filter Strip */}
        <div
          role="group"
          aria-label="India trend category filter"
          className="flex flex-wrap items-center gap-1.5"
        >
          <button
            type="button"
            onClick={() => {
              playStarkCue('nav');
              setCategoryFilter('all');
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-lg border transition-colors whitespace-nowrap ${
              categoryFilter === 'all'
                ? 'border-cyan-400/55 bg-cyan-500/20 text-cyan-100'
                : 'border-cyan-500/20 bg-[#02060D] text-slate-400 hover:text-slate-100'
            }`}
          >
            All Categories
            <span className="font-mono text-[10px] opacity-80">{totalZoneTrends}</span>
          </button>

          {(Object.keys(INDIA_CAT_META) as Array<Exclude<IndiaTrendCategory, 'all'>>).map((cat) => {
            const meta = INDIA_CAT_META[cat];
            const Icon = meta.icon;
            const active = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setCategoryFilter(cat);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  active
                    ? meta.badgeClass
                    : 'border-cyan-500/20 bg-[#02060D] text-slate-400 hover:text-slate-100'
                }`}
              >
                <Icon className="w-3 h-3" />
                {meta.label}
                <span className="font-mono text-[10px] opacity-80">{categoryCounts[cat]}</span>
              </button>
            );
          })}
        </div>

        {error && (
          <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-200">
            {error}
          </div>
        )}
      </section>

      {/* Main Split: Interactive Live India Map (7 cols) + City Deep-Dive Panel (5 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* Interactive India SVG Map */}
        <section className="xl:col-span-7 hud-panel rounded-xl p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
            <span>Click any city beacon to load live local trends &amp; weather</span>
            <span className="text-amber-300 uppercase">
              {zone === 'all' ? 'Pan-India Mercator' : `${zone} Sector`}
            </span>
          </div>

          <div className="relative flex-1 min-h-[440px] max-h-[600px] rounded-lg border border-cyan-500/25 bg-[#02060D] overflow-hidden flex items-center justify-center">
            {loading && cities.length === 0 ? (
              <div className="flex flex-col items-center gap-2 text-xs font-mono text-cyan-300">
                <RefreshCw className="w-5 h-5 animate-spin" />
                <span>Scanning live feeds across 20 Indian cities...</span>
              </div>
            ) : (
              <svg
                viewBox={ZONE_VIEWBOX[zone]}
                className="w-full h-full max-h-[580px]"
                preserveAspectRatio="xMidYMid meet"
                role="img"
                aria-label="Live trending radar map of India with individual cities"
              >
                <defs>
                  <radialGradient id="indiaBgGlow" cx="48%" cy="48%" r="60%">
                    <stop
                      offset="0%"
                      stopColor={isWireframe ? 'rgba(34, 211, 238, 0.08)' : 'rgba(14, 116, 144, 0.28)'}
                    />
                    <stop offset="65%" stopColor="rgba(3, 16, 32, 0.22)" />
                    <stop offset="100%" stopColor="rgba(2, 6, 13, 0.94)" />
                  </radialGradient>
                  <linearGradient id="indiaLandGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="rgba(251, 191, 36, 0.16)" />
                    <stop offset="48%" stopColor="rgba(20, 184, 166, 0.22)" />
                    <stop offset="100%" stopColor="rgba(34, 211, 238, 0.24)" />
                  </linearGradient>
                  <clipPath id="indiaCanvasClip">
                    <rect x="0" y="0" width={INDIA_SVG_W} height={INDIA_SVG_H} />
                  </clipPath>
                </defs>

                <g clipPath="url(#indiaCanvasClip)">
                  <rect x="0" y="0" width={INDIA_SVG_W} height={INDIA_SVG_H} fill="url(#indiaBgGlow)" />

                  {/* Mercator Lat/Lon Graticule */}
                  <g stroke="rgba(34, 211, 238, 0.1)" strokeWidth="0.7">
                    {graticuleLons.map((lon) => {
                      const p = projectIndiaLonLat(lon, 22);
                      return (
                        <g key={`in-lon-${lon}`}>
                          <line x1={p.x} y1={0} x2={p.x} y2={INDIA_SVG_H} />
                          <text
                            x={p.x + 3}
                            y={14}
                            fill="rgba(148, 163, 184, 0.45)"
                            fontSize="8.5"
                            fontFamily="JetBrains Mono, monospace"
                          >
                            {lon}°E
                          </text>
                        </g>
                      );
                    })}
                    {graticuleLats.map((lat) => {
                      const p = projectIndiaLonLat(78, lat);
                      return (
                        <g key={`in-lat-${lat}`}>
                          <line
                            x1={0}
                            y1={p.y}
                            x2={INDIA_SVG_W}
                            y2={p.y}
                            strokeDasharray="4 4"
                          />
                          <text
                            x={6}
                            y={p.y - 3}
                            fill="rgba(148, 163, 184, 0.45)"
                            fontSize="8.5"
                            fontFamily="JetBrains Mono, monospace"
                          >
                            {lat}°N
                          </text>
                        </g>
                      );
                    })}
                  </g>

                  {/* Neighboring landmass context */}
                  <path
                    d={INDIA_NEIGHBORS_SVG_PATH}
                    fill="rgba(15, 23, 42, 0.42)"
                    stroke="rgba(100, 116, 139, 0.28)"
                    strokeWidth="0.6"
                  />

                  {/* High-res Natural Earth India boundary */}
                  <path
                    d={INDIA_LAND_SVG_PATH}
                    fill={isWireframe ? 'rgba(34, 211, 238, 0.06)' : 'url(#indiaLandGrad)'}
                    stroke={isWireframe ? 'rgba(103, 232, 249, 0.9)' : 'rgba(125, 211, 252, 0.85)'}
                    strokeWidth={isWireframe ? '1.2' : '1.4'}
                  />

                  {/* Subtle water body labels */}
                  <text
                    x="62"
                    y="495"
                    fill="rgba(103, 232, 249, 0.26)"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                    letterSpacing="2"
                  >
                    ARABIAN SEA
                  </text>
                  <text
                    x="335"
                    y="505"
                    fill="rgba(103, 232, 249, 0.26)"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                    letterSpacing="2"
                  >
                    BAY OF BENGAL
                  </text>
                  <text
                    x="185"
                    y="665"
                    fill="rgba(103, 232, 249, 0.24)"
                    fontSize="9.5"
                    fontFamily="JetBrains Mono, monospace"
                    letterSpacing="2.2"
                  >
                    INDIAN OCEAN
                  </text>

                  {/* Mesh Links from Selected City to 4 Nearest Cities */}
                  {selectedPos && (
                    <g stroke="rgba(251, 191, 36, 0.34)" strokeWidth="1" strokeDasharray="3 4">
                      {meshNeighborCities.map(({ city, pos }) => (
                        <line
                          key={`in-link-${city.id}`}
                          x1={selectedPos.x}
                          y1={selectedPos.y}
                          x2={pos.x}
                          y2={pos.y}
                        />
                      ))}
                    </g>
                  )}

                  {/* Concentric Range Rings & Reticle around Selected City */}
                  {selectedPos && (
                    <g transform={`translate(${selectedPos.x}, ${selectedPos.y})`}>
                      <circle
                        r="48"
                        fill="none"
                        stroke="rgba(34, 211, 238, 0.22)"
                        strokeWidth="0.9"
                        strokeDasharray="3 4"
                      />
                      <circle
                        r="24"
                        fill="none"
                        stroke="rgba(251, 191, 36, 0.58)"
                        strokeWidth="1.2"
                        strokeDasharray="5 3"
                      />
                      <circle r="17" fill="rgba(251, 191, 36, 0.08)" />
                      <line x1="-30" y1="0" x2="-12" y2="0" stroke="#fbbf24" strokeWidth="1.1" />
                      <line x1="12" y1="0" x2="30" y2="0" stroke="#fbbf24" strokeWidth="1.1" />
                      <line x1="0" y1="-30" x2="0" y2="-12" stroke="#fbbf24" strokeWidth="1.1" />
                      <line x1="0" y1="12" x2="0" y2="30" stroke="#fbbf24" strokeWidth="1.1" />
                    </g>
                  )}

                  {/* Individual Indian City Live Trend Beacons */}
                  {zoneCities.map((city) => {
                    const pos = projectIndiaLonLat(city.lon, city.lat);
                    const meta = INDIA_CAT_META[city.topCategory];
                    const isSelected = selectedCity?.id === city.id;
                    const isHovered = hoveredCityId === city.id;
                    const matchesFilter =
                      filteredCities.some((fc) => fc.id === city.id);
                    const offset = LABEL_OFFSETS[city.id] || {
                      dx: 9,
                      dy: 4,
                      anchor: 'start' as const,
                    };
                    const beaconR = isSelected ? 6 : 3.6 + Math.min(2.4, city.heatScore / 45);

                    return (
                      <g
                        key={city.id}
                        transform={`translate(${pos.x}, ${pos.y})`}
                        opacity={matchesFilter || isSelected ? 1 : 0.28}
                        onClick={() => {
                          playStarkCue('nav');
                          onSelectCity(city, true);
                        }}
                        onMouseEnter={() => setHoveredCityId(city.id)}
                        onMouseLeave={() =>
                          setHoveredCityId((prev) => (prev === city.id ? null : prev))
                        }
                        className="cursor-pointer"
                      >
                        <circle
                          r={beaconR + (isSelected ? 7 : isHovered ? 5.5 : 3.5)}
                          fill={meta.color}
                          opacity={isSelected ? '0.32' : isHovered ? '0.28' : '0.18'}
                        />
                        {city.heatScore >= 60 && !isSelected && (
                          <circle
                            r={beaconR + 5.5}
                            fill="none"
                            stroke={meta.color}
                            strokeWidth="0.9"
                            opacity="0.55"
                          >
                            <animate
                              attributeName="r"
                              from={beaconR + 1}
                              to={beaconR + 13}
                              dur="2.4s"
                              repeatCount="indefinite"
                            />
                            <animate
                              attributeName="opacity"
                              from="0.65"
                              to="0"
                              dur="2.4s"
                              repeatCount="indefinite"
                            />
                          </circle>
                        )}
                        <circle
                          r={beaconR}
                          fill={meta.color}
                          stroke="#02060D"
                          strokeWidth="1.2"
                        />
                        <text
                          x={offset.dx}
                          y={offset.dy}
                          textAnchor={offset.anchor}
                          fill={isSelected ? '#fef08a' : isHovered ? '#e0f2fe' : '#cbd5e1'}
                          fontSize={isSelected ? '11' : '9.4'}
                          fontWeight={isSelected ? '700' : '600'}
                          fontFamily="JetBrains Mono, monospace"
                          paintOrder="stroke"
                          stroke="#02060D"
                          strokeWidth="2.8"
                          strokeLinejoin="round"
                        >
                          {city.name}
                          {city.weather ? ` ${city.weather.tempC}°` : ''}
                        </text>
                      </g>
                    );
                  })}
                </g>
              </svg>
            )}

            {/* Hover Live Tooltip */}
            {hoveredCity && (
              <div className="pointer-events-none absolute top-3 left-3 max-w-[260px] rounded-lg border border-cyan-400/45 bg-[#02060D]/95 px-3 py-2 shadow-xl space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-100">
                  <span>
                    {hoveredCity.name}
                    <span className="ml-1.5 font-mono text-[10px] text-cyan-300">
                      {hoveredCity.code}
                    </span>
                  </span>
                  {hoveredCity.weather && (
                    <span className="font-mono text-[11px] text-amber-300">
                      {hoveredCity.weather.tempC}°C
                    </span>
                  )}
                </div>
                <div className="text-[10px] font-mono text-slate-400">
                  {hoveredCity.state} · Heat {hoveredCity.heatScore}/100 · {hoveredCity.trendCount} live
                </div>
                <div className="text-[11px] text-slate-200 line-clamp-2 leading-snug">
                  {hoveredCity.topHeadline}
                </div>
              </div>
            )}

            {/* Bottom Map Legend Bar */}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[#02060D]/90 border-t border-cyan-500/15 text-[10px] font-mono text-slate-300">
              <span>
                {selectedCity
                  ? `${selectedCity.name} (${selectedCity.lat.toFixed(2)}°N, ${selectedCity.lon.toFixed(2)}°E)`
                  : 'India Sector'}
              </span>
              <div className="flex flex-wrap items-center gap-2.5">
                {(Object.keys(INDIA_CAT_META) as Array<Exclude<IndiaTrendCategory, 'all'>>).map(
                  (k) => (
                    <span key={k} className="inline-flex items-center gap-1">
                      <span className={`w-1.5 h-1.5 rounded-full ${INDIA_CAT_META[k].dotClass}`} />
                      {INDIA_CAT_META[k].shortLabel}
                    </span>
                  ),
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Individual City Live Trends & Telemetry Inspector (5 cols) */}
        <section className="xl:col-span-5 hud-panel rounded-xl p-4 flex flex-col gap-3 max-h-[660px]">
          {!selectedCity ? (
            <div className="flex-1 flex items-center justify-center text-xs text-slate-400">
              Select a city on the India map to view live trends.
            </div>
          ) : (
            <>
              <div className="rounded-lg border border-cyan-500/25 bg-[#02060D] p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-base font-display font-semibold text-cyan-100">
                        {selectedCity.name}
                      </h3>
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded border border-cyan-500/35 bg-cyan-500/10 text-cyan-300">
                        {selectedCity.code}
                      </span>
                      <span className="text-[11px] font-mono text-amber-300 uppercase">
                        {selectedCity.zone}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {selectedCity.state} · {selectedCity.specialty}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-[10px] font-mono uppercase text-slate-500">Live Heat</div>
                    <div className="text-sm font-mono font-semibold tabular-nums text-amber-300">
                      {selectedCity.heatScore}/100
                    </div>
                  </div>
                </div>

                {/* Live Heat Progress Bar */}
                <div className="h-1.5 rounded-full bg-slate-800/90 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-cyan-400 via-emerald-400 to-amber-400 transition-all duration-300"
                    style={{ width: `${Math.max(4, selectedCity.heatScore)}%` }}
                  />
                </div>

                {/* Real Open-Meteo Live Weather Strip */}
                {selectedCity.weather && (
                  <div className="grid grid-cols-3 gap-2 pt-1 text-[11px] font-mono tabular-nums">
                    <div className="rounded bg-[#031020] border border-cyan-500/15 px-2 py-1.5 flex items-center gap-1.5">
                      <Thermometer className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                      <div>
                        <div className="text-slate-100 font-semibold">
                          {selectedCity.weather.tempC}°C
                        </div>
                        <div className="text-[9px] text-slate-400 truncate max-w-[74px]">
                          {selectedCity.weather.condition}
                        </div>
                      </div>
                    </div>
                    <div className="rounded bg-[#031020] border border-cyan-500/15 px-2 py-1.5 flex items-center gap-1.5">
                      <Droplets className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                      <div>
                        <div className="text-slate-100 font-semibold">
                          {selectedCity.weather.humidityPercent}%
                        </div>
                        <div className="text-[9px] text-slate-400">Humidity</div>
                      </div>
                    </div>
                    <div className="rounded bg-[#031020] border border-cyan-500/15 px-2 py-1.5 flex items-center gap-1.5">
                      <Wind className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                      <div>
                        <div className="text-slate-100 font-semibold">
                          {selectedCity.weather.windKmh} km/h
                        </div>
                        <div className="text-[9px] text-slate-400">Wind</div>
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      playStarkCue('nav');
                      onFocusOnEarth(selectedCity);
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-cyan-500/30 bg-[#031020] text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/15 whitespace-nowrap"
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                    Lock on 3D Globe
                  </button>
                  <button
                    type="button"
                    disabled={emergencyStop || scanningIntel}
                    onClick={() =>
                      void onScanCityIntel(
                        `Give a concise live intelligence briefing on what is trending right now in ${selectedCity.name}, ${selectedCity.state}, India (${selectedCity.specialty}). Cover top local news, tech/startup momentum, upcoming events, and business signals.`,
                      )
                    }
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-cyan-500 text-slate-950 text-[11px] font-semibold hover:bg-cyan-400 disabled:opacity-45 whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {scanningIntel ? 'Scanning...' : `AI Brief: ${selectedCity.name}`}
                  </button>
                </div>
              </div>

              {/* Scrollable City Trends List */}
              <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 px-0.5">
                <span>
                  What&apos;s Trending in {selectedCity.name} ({selectedCityTrends.length})
                </span>
                {cityDeepLoading && (
                  <span className="inline-flex items-center gap-1 text-cyan-300">
                    <RefreshCw className="w-3 h-3 animate-spin" />
                    Deep scan...
                  </span>
                )}
              </div>

              <div className="flex-1 overflow-y-auto space-y-2.5 pr-1 min-h-[220px]">
                {selectedCityTrends.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-cyan-500/20 bg-[#02060D] py-8 px-3 text-center text-xs text-slate-400">
                    {categoryFilter === 'all'
                      ? `No live stories returned for ${selectedCity.name} right now. Click Refresh All India to retry.`
                      : `No ${INDIA_CAT_META[categoryFilter].label.toLowerCase()} trends in ${selectedCity.name} right now. Switch category to All Categories.`}
                  </div>
                ) : (
                  selectedCityTrends.map((item) => {
                    const meta = INDIA_CAT_META[item.category];
                    const Icon = meta.icon;
                    return (
                      <article
                        key={item.id}
                        className="rounded-lg border border-cyan-500/20 bg-[#02060D]/90 hover:border-cyan-400/45 p-3 space-y-1.5 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border uppercase ${meta.badgeClass}`}
                          >
                            <Icon className="w-2.5 h-2.5" />
                            {item.tag}
                          </span>
                          <span className="text-slate-400 truncate">
                            {item.sourceName} · {item.publishedLabel}
                          </span>
                        </div>
                        <h4 className="text-xs font-medium text-slate-100 leading-snug">
                          {item.title}
                        </h4>
                        <p className="text-[11px] text-slate-400 line-clamp-2">{item.summary}</p>
                        <div className="flex items-center gap-1.5 pt-1">
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-cyan-500/25 bg-[#031020] text-[10px] font-medium text-cyan-200 hover:bg-cyan-500/15"
                          >
                            <ExternalLink className="w-3 h-3" />
                            Source
                          </a>
                          <button
                            type="button"
                            disabled={emergencyStop || scanningIntel}
                            onClick={() =>
                              void onScanCityIntel(
                                `Explain why this trending story in ${selectedCity.name}, India matters: "${item.title}" (source: ${item.sourceName}). Highlight key impact, context, and takeaways.`,
                              )
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-amber-400/30 bg-amber-500/10 text-[10px] font-medium text-amber-200 hover:bg-amber-500/20 disabled:opacity-45"
                          >
                            <Sparkles className="w-3 h-3" />
                            Brief Story
                          </button>
                        </div>
                      </article>
                    );
                  })
                )}
              </div>
            </>
          )}
        </section>
      </div>

      {/* All-India Individual City Cards Matrix */}
      <section className="hud-panel rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CloudSun className="w-4 h-4 text-cyan-400" />
            <h3 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-200">
              All-India City Live Board ({filteredCities.length} Cities)
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-56">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search city, state, or topic..."
                className="w-full bg-[#02060D] border border-cyan-500/20 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div
              role="group"
              aria-label="Sort Indian cities"
              className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#02060D] border border-cyan-500/20"
            >
              {(
                [
                  { id: 'heat', label: 'Heat' },
                  { id: 'alpha', label: 'A–Z' },
                  { id: 'temp', label: 'Temp' },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    playStarkCue('nav');
                    setSortMode(s.id);
                  }}
                  className={`px-2 py-1 text-[10px] font-mono rounded transition-colors ${
                    sortMode === s.id
                      ? 'bg-cyan-500/20 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filteredCities.length === 0 ? (
          <div className="rounded-lg border border-dashed border-cyan-500/20 bg-[#02060D] py-8 text-center text-xs text-slate-400">
            No Indian cities match the current search, zone, or category filter.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {filteredCities.map((city) => {
              const isSelected = selectedCity?.id === city.id;
              const meta = INDIA_CAT_META[city.topCategory];
              return (
                <button
                  key={city.id}
                  type="button"
                  onClick={() => {
                    playStarkCue('nav');
                    onSelectCity(city, true);
                  }}
                  className={`text-left rounded-lg border p-3 flex flex-col justify-between gap-2 transition-colors ${
                    isSelected
                      ? 'border-amber-400/70 bg-amber-500/[0.08]'
                      : 'border-cyan-500/20 bg-[#02060D]/90 hover:border-cyan-400/45'
                  }`}
                >
                  <div className="space-y-1.5 w-full">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-slate-100 truncate">
                            {city.name}
                          </span>
                          <span className="text-[9px] font-mono text-cyan-300">{city.code}</span>
                        </div>
                        <div className="text-[10px] text-slate-500 truncate">{city.state}</div>
                      </div>
                      <div className="text-right shrink-0">
                        {city.weather ? (
                          <div className="text-xs font-mono font-semibold text-amber-300 tabular-nums">
                            {city.weather.tempC}°C
                          </div>
                        ) : (
                          <div className="text-[10px] font-mono text-slate-500">--</div>
                        )}
                        <div className="text-[9px] font-mono text-slate-400">
                          Heat {city.heatScore}
                        </div>
                      </div>
                    </div>

                    <p className="text-[11px] text-slate-300 leading-snug line-clamp-2">
                      {city.topHeadline}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-cyan-500/10 w-full text-[10px] font-mono">
                    <span
                      className={`px-1.5 py-0.5 rounded border uppercase truncate ${meta.badgeClass}`}
                    >
                      {city.topTag}
                    </span>
                    <span className="text-slate-400 whitespace-nowrap">
                      {city.trendCount} live · {city.topPublishedLabel}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
