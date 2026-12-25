import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Cpu, Database, Pause, Play, RefreshCw, Zap } from 'lucide-react';
import { authedFetch } from '../lib/apiClient';
import { playStarkCue } from '../lib/starkSound';
import { useJarvisStore } from '../store/useJarvisStore';
import type { NavScreen, TelemetrySample } from '../types/jarvis';

interface LiveTelemetryTickerBarProps {
  memoriesCount?: number;
  onInspectScreen?: (screen: NavScreen) => void;
}

interface TickerLogItem {
  id: string;
  timeLabel: string;
  cpuPercent: number;
  loadAvg1m: number;
  heapUsedMb: number;
  heapTotalMb: number;
  memoryPercent: number;
  rttMs: number;
  neuralPercent: number;
  activeExecutions: number;
  halted: boolean;
}

const MAX_TICKER_HISTORY = 8;

function formatUptime(uptimeSec: number): string {
  if (!Number.isFinite(uptimeSec) || uptimeSec < 0) return '0s';
  if (uptimeSec < 60) return `${uptimeSec}s`;
  const mins = Math.floor(uptimeSec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hrs}h ${remMins}m`;
}

export function LiveTelemetryTickerBar({
  memoriesCount = 0,
  onInspectScreen,
}: LiveTelemetryTickerBarProps) {
  const emergencyStop = useJarvisStore((s) => s.emergencyStop);
  const wsConnected = useJarvisStore((s) => s.wsConnected);
  const coreState = useJarvisStore((s) => s.coreState);
  const setActiveScreen = useJarvisStore((s) => s.setActiveScreen);

  const [telemetry, setTelemetry] = useState<TelemetrySample | null>(null);
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [prevCpu, setPrevCpu] = useState<number | null>(null);
  const [probeError, setProbeError] = useState(false);
  const [probing, setProbing] = useState(false);
  const [tickerPaused, setTickerPaused] = useState(false);
  const [history, setHistory] = useState<TickerLogItem[]>([]);
  const mountedRef = useRef(true);
  const lastCpuRef = useRef<number | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const pollTelemetry = useCallback(async () => {
    const start = performance.now();
    try {
      const sample = await authedFetch<TelemetrySample>('/api/system/telemetry');
      if (!mountedRef.current) return;
      const measuredRtt = Math.max(1, Math.round(performance.now() - start));
      setRttMs(measuredRtt);
      setProbeError(false);

      if (sample && typeof sample.cpuPercent === 'number' && Number.isFinite(sample.cpuPercent)) {
        setPrevCpu(lastCpuRef.current);
        lastCpuRef.current = sample.cpuPercent;
        setTelemetry(sample);

        const nowLabel = new Date(sample.timestamp || Date.now()).toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        });

        const entry: TickerLogItem = {
          id: `${sample.timestamp}-${measuredRtt}`,
          timeLabel: nowLabel,
          cpuPercent: sample.cpuPercent,
          loadAvg1m: sample.loadAvg1m ?? 0,
          heapUsedMb: sample.heapUsedMb ?? 0,
          heapTotalMb: Math.max(1, sample.heapTotalMb ?? Math.max(sample.heapUsedMb ?? 1, 1)),
          memoryPercent: sample.memoryPercent ?? 0,
          rttMs: measuredRtt,
          neuralPercent: sample.neuralPercent ?? 0,
          activeExecutions: sample.activeExecutions ?? 0,
          halted: Boolean(sample.halted),
        };
        setHistory((prev) => [...prev, entry].slice(-MAX_TICKER_HISTORY));
      }
    } catch {
      if (!mountedRef.current) return;
      setProbeError(true);
    }
  }, []);

  useEffect(() => {
    if (tickerPaused) return;
    void pollTelemetry();
    const timer = window.setInterval(() => {
      void pollTelemetry();
    }, 2000);
    return () => {
      window.clearInterval(timer);
    };
  }, [pollTelemetry, tickerPaused, emergencyStop]);

  const handleManualProbe = async () => {
    if (probing) return;
    playStarkCue('pulse');
    setProbing(true);
    try {
      await pollTelemetry();
    } finally {
      if (mountedRef.current) setProbing(false);
    }
  };

  const navigateTarget = (screen: NavScreen) => {
    playStarkCue('nav');
    if (onInspectScreen) {
      onInspectScreen(screen);
    } else {
      setActiveScreen(screen);
    }
  };

  const cpuPct = telemetry?.cpuPercent ?? null;
  const cpuDelta =
    cpuPct !== null && prevCpu !== null ? Number((cpuPct - prevCpu).toFixed(1)) : null;
  const cpuStateLabel = emergencyStop
    ? 'Halted'
    : cpuPct === null
      ? 'Sampling'
      : cpuPct >= 82
        ? 'Peak'
        : cpuPct >= 58
          ? 'Elevated'
          : 'Nominal';
  const cpuColorClass = emergencyStop
    ? 'text-red-400'
    : cpuPct !== null && cpuPct >= 82
      ? 'text-red-400'
      : cpuPct !== null && cpuPct >= 58
        ? 'text-amber-300'
        : 'text-cyan-300';

  const heapUsed = telemetry?.heapUsedMb ?? null;
  const heapTotal =
    telemetry && telemetry.heapTotalMb
      ? Math.max(1, telemetry.heapTotalMb)
      : heapUsed !== null
        ? Math.max(1, heapUsed)
        : null;
  const hostMemPct = telemetry?.memoryPercent ?? null;
  const heapUtilPct =
    heapUsed !== null && heapTotal !== null
      ? Math.min(100, Math.round((heapUsed / heapTotal) * 100))
      : null;
  const qBufferStatus = emergencyStop
    ? 'Locked'
    : hostMemPct === null
      ? 'Allocating'
      : hostMemPct >= 88 || (heapUtilPct !== null && heapUtilPct >= 90)
        ? 'Pressure'
        : hostMemPct >= 72
          ? 'Buffered'
          : 'Nominal';
  const qBufferColorClass = emergencyStop
    ? 'text-red-400'
    : qBufferStatus === 'Pressure'
      ? 'text-red-400'
      : qBufferStatus === 'Buffered'
        ? 'text-amber-300'
        : 'text-emerald-300';

  const neuralPct = telemetry?.neuralPercent ?? null;
  const syncStatusLabel = emergencyStop
    ? 'Halted'
    : probeError
      ? 'Degraded'
      : rttMs === null
        ? 'Syncing'
        : rttMs <= 120
          ? 'Synced'
          : rttMs <= 280
            ? 'Elevated'
            : 'High Lag';
  const syncColorClass = emergencyStop || probeError
    ? 'text-red-400'
    : rttMs !== null && rttMs > 280
      ? 'text-red-400'
      : rttMs !== null && rttMs > 120
        ? 'text-amber-300'
        : 'text-emerald-400';

  const tickerFeedText = useMemo(() => {
    if (history.length === 0) {
      return 'Sampling live host CPU, quantum memory buffer allocation, and neural channel latency...';
    }
    return history
      .slice()
      .reverse()
      .map(
        (item) =>
          `[${item.timeLabel}] CPU ${item.cpuPercent.toFixed(1)}% (L:${item.loadAvg1m.toFixed(2)}) · Q-MEM ${item.heapUsedMb}/${item.heapTotalMb}MB (${item.memoryPercent.toFixed(1)}%) · SYNC ${item.rttMs}ms (${item.neuralPercent.toFixed(0)}%) · EXEC ${item.activeExecutions}`,
      )
      .join('   ·   ');
  }, [history]);

  return (
    <footer
      aria-label="Live OS Telemetry Ticker"
      className="hidden lg:block sticky bottom-0 z-30 w-full border-t border-cyan-500/25 bg-[#02060D]/95 backdrop-blur-md text-[11px] text-slate-300"
    >
      <div className="max-w-[1720px] mx-auto px-3 md:px-5 h-9 flex items-center justify-between gap-3 overflow-x-auto">
        {/* Channel 1: CPU Load */}
        <button
          type="button"
          onClick={() => navigateTarget('dashboard')}
          title="Inspect CPU load in Command Center Telemetry"
          className="inline-flex items-center gap-2 pr-3 border-r border-cyan-500/15 hover:text-cyan-100 transition-colors whitespace-nowrap shrink-0"
        >
          <Cpu className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span className="text-slate-400 font-medium">CPU Load</span>
          <span className={`font-mono tabular-nums font-semibold ${cpuColorClass}`}>
            {cpuPct !== null ? `${cpuPct.toFixed(1)}%` : '--'}
          </span>
          <span className="hidden sm:inline font-mono tabular-nums text-slate-500">
            1m {telemetry ? telemetry.loadAvg1m.toFixed(2) : '--'}
            {cpuDelta !== null && cpuDelta !== 0
              ? ` (${cpuDelta > 0 ? '+' : ''}${cpuDelta.toFixed(1)}%)`
              : ''}
          </span>
          <span className="hidden md:inline-block w-12 h-1.5 rounded-full bg-slate-800/90 overflow-hidden">
            <span
              className="block h-full bg-gradient-to-r from-cyan-400 to-amber-400 transition-[width] duration-300"
              style={{ width: `${Math.max(4, Math.min(100, cpuPct ?? 4))}%` }}
            />
          </span>
          <span className={`text-[10px] font-mono ${cpuColorClass}`}>{cpuStateLabel}</span>
        </button>

        {/* Channel 2: Quantum Memory Buffer Status */}
        <button
          type="button"
          onClick={() => navigateTarget('memory')}
          title="Inspect memory graph and allocation status"
          className="inline-flex items-center gap-2 pr-3 border-r border-cyan-500/15 hover:text-cyan-100 transition-colors whitespace-nowrap shrink-0"
        >
          <Database className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="text-slate-400 font-medium">Quantum Memory Buffer</span>
          <span className={`font-mono tabular-nums font-semibold ${qBufferColorClass}`}>
            {qBufferStatus}
          </span>
          <span className="font-mono tabular-nums text-slate-200">
            {heapUsed !== null && heapTotal !== null ? `${heapUsed}/${heapTotal} MB` : '--'}
          </span>
          <span className="hidden sm:inline font-mono tabular-nums text-slate-500">
            {hostMemPct !== null ? `${hostMemPct.toFixed(1)}% Host` : '--'}
            {memoriesCount > 0 ? ` · ${memoriesCount} Nodes` : ''}
          </span>
        </button>

        {/* Channel 3: Neural Sync Latency */}
        <button
          type="button"
          onClick={() => navigateTarget('agents')}
          title="Inspect neural agents and live sync latency"
          className="inline-flex items-center gap-2 pr-3 border-r border-cyan-500/15 hover:text-cyan-100 transition-colors whitespace-nowrap shrink-0"
        >
          <Zap className="w-3.5 h-3.5 text-amber-300 shrink-0" />
          <span className="text-slate-400 font-medium">Neural Sync Latency</span>
          <span className={`font-mono tabular-nums font-semibold ${syncColorClass}`}>
            {rttMs !== null ? `${rttMs} ms` : '--'}
          </span>
          <span className="hidden sm:inline font-mono tabular-nums text-slate-300">
            {neuralPct !== null ? `${neuralPct.toFixed(0)}% Core` : '--'}
          </span>
          <span className={`text-[10px] font-mono ${syncColorClass}`}>
            {syncStatusLabel}
            {wsConnected ? ` · WS` : ' · Poll'}
          </span>
        </button>

        {/* Live Scrolling Telemetry Feed Wire */}
        <div
          className="hidden xl:flex flex-1 min-w-0 items-center gap-2 overflow-hidden"
          title="Live streaming telemetry probe ticker (hover to pause)"
        >
          <Activity
            className={`w-3.5 h-3.5 shrink-0 ${
              emergencyStop
                ? 'text-red-400'
                : coreState === 'thinking' || coreState === 'speaking'
                  ? 'text-amber-300'
                  : 'text-cyan-400'
            }`}
          />
          <div className="relative flex-1 min-w-0 overflow-hidden whitespace-nowrap group">
            <div
              className={`inline-block font-mono tabular-nums text-[10px] text-slate-400 ${
                tickerPaused ? '' : 'live-telemetry-marquee group-hover:[animation-play-state:paused]'
              }`}
            >
              <span>{tickerFeedText}</span>
              <span className="mx-8 text-cyan-500/40" aria-hidden="true">
                ·
              </span>
              <span aria-hidden="true">{tickerFeedText}</span>
            </div>
          </div>
        </div>

        {/* Right Controls: Uptime + Pause/Resume + Manual Probe */}
        <div className="flex items-center gap-1.5 shrink-0 pl-1">
          <span className="hidden 2xl:inline font-mono tabular-nums text-[10px] text-slate-500 pr-1">
            Up {telemetry ? formatUptime(telemetry.uptimeSec) : '--'}
          </span>

          <button
            type="button"
            onClick={() => {
              playStarkCue('nav');
              setTickerPaused((p) => !p);
            }}
            aria-label={tickerPaused ? 'Resume live telemetry polling' : 'Pause live telemetry polling'}
            title={tickerPaused ? 'Resume live telemetry' : 'Pause live telemetry'}
            className="p-1 rounded border border-cyan-500/20 bg-[#040B18] text-slate-300 hover:text-cyan-200 hover:border-cyan-400/50 transition-colors"
          >
            {tickerPaused ? <Play className="w-3 h-3 text-emerald-300" /> : <Pause className="w-3 h-3" />}
          </button>

          <button
            type="button"
            onClick={() => void handleManualProbe()}
            disabled={probing}
            aria-label="Sample telemetry now"
            title="Probe telemetry immediately"
            className="p-1 rounded border border-cyan-500/20 bg-[#040B18] text-slate-300 hover:text-cyan-200 hover:border-cyan-400/50 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${probing ? 'animate-spin text-cyan-300' : ''}`} />
          </button>
        </div>
      </div>
    </footer>
  );
}
