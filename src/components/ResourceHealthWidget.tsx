import { useCallback, useEffect, useState } from 'react';
import { HardDrive, RefreshCw, Wifi } from 'lucide-react';
import { authedFetch } from '../lib/apiClient';
import { playStarkCue } from '../lib/starkSound';
import { useJarvisStore } from '../store/useJarvisStore';
import type { TelemetrySample } from '../types/jarvis';

interface ResourceHealthWidgetProps {
  agentRunCount: number;
}

interface LatencySample {
  rttMs: number;
  ok: boolean;
  at: number;
}

const MAX_LATENCY_POINTS = 24;

export function ResourceHealthWidget({ agentRunCount }: ResourceHealthWidgetProps) {
  const hudViewMode = useJarvisStore((s) => s.hudViewMode);
  const emergencyStop = useJarvisStore((s) => s.emergencyStop);
  const wsConnected = useJarvisStore((s) => s.wsConnected);

  const [telemetry, setTelemetry] = useState<TelemetrySample | null>(null);
  const [latencyHistory, setLatencyHistory] = useState<LatencySample[]>([]);
  const [probing, setProbing] = useState(false);

  const runHealthProbe = useCallback(async () => {
    const start = performance.now();
    try {
      const sample = await authedFetch<TelemetrySample>('/api/system/telemetry');
      const rttMs = Math.max(1, Math.round(performance.now() - start));
      if (sample && typeof sample.memoryPercent === 'number' && Number.isFinite(sample.memoryPercent)) {
        setTelemetry(sample);
      }
      setLatencyHistory((prev) =>
        [...prev, { rttMs, ok: true, at: Date.now() }].slice(-MAX_LATENCY_POINTS),
      );
    } catch {
      const rttMs = Math.max(1, Math.round(performance.now() - start));
      setLatencyHistory((prev) =>
        [...prev, { rttMs, ok: false, at: Date.now() }].slice(-MAX_LATENCY_POINTS),
      );
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      if (cancelled) return;
      await runHealthProbe();
    };
    void poll();
    const timer = window.setInterval(() => {
      void poll();
    }, 2500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [agentRunCount, emergencyStop, runHealthProbe]);

  const handleManualProbe = async () => {
    if (probing) return;
    playStarkCue('pulse');
    setProbing(true);
    try {
      await runHealthProbe();
    } finally {
      setProbing(false);
    }
  };

  const validSamples = latencyHistory.filter((s) => s.ok);
  const latestSample = latencyHistory[latencyHistory.length - 1] || null;
  const currentRtt = latestSample?.rttMs ?? null;
  const avgRtt =
    validSamples.length > 0
      ? Math.round(validSamples.reduce((acc, s) => acc + s.rttMs, 0) / validSamples.length)
      : null;
  const minRtt =
    validSamples.length > 0 ? Math.min(...validSamples.map((s) => s.rttMs)) : null;
  const maxRtt =
    validSamples.length > 0 ? Math.max(...validSamples.map((s) => s.rttMs)) : null;
  const jitterMs = minRtt !== null && maxRtt !== null ? maxRtt - minRtt : null;
  const successRate =
    latencyHistory.length > 0
      ? Math.round((validSamples.length / latencyHistory.length) * 100)
      : 100;

  const latencyGrade =
    !latestSample
      ? { label: 'Probing', cls: 'text-slate-400' }
      : !latestSample.ok
        ? { label: 'Degraded', cls: 'text-red-400' }
        : latestSample.rttMs <= 120
          ? { label: 'Nominal', cls: 'text-emerald-400' }
          : latestSample.rttMs <= 280
            ? { label: 'Elevated', cls: 'text-amber-300' }
            : { label: 'High Latency', cls: 'text-red-400' };

  const hostUsedMb = telemetry?.usedMemMb ?? 0;
  const hostTotalMb = Math.max(1, telemetry?.totalMemMb ?? 1);
  const hostPct = telemetry?.memoryPercent ?? 0;

  const heapUsedMb = telemetry?.heapUsedMb ?? 0;
  const heapTotalMb = Math.max(1, telemetry?.heapTotalMb ?? Math.max(heapUsedMb, 1));
  const heapPct = Math.min(100, Math.round((heapUsedMb / heapTotalMb) * 100));
  const rssMb = telemetry?.rssMb ?? heapTotalMb;
  const externalMb = telemetry?.externalMb ?? 0;

  // Build SVG sparkline geometry for latency history
  const chartW = 320;
  const chartH = 74;
  const maxPlotRtt = Math.max(80, ...latencyHistory.map((s) => s.rttMs));
  const points = latencyHistory.map((s, idx) => {
    const x =
      latencyHistory.length <= 1
        ? chartW / 2
        : (idx / (latencyHistory.length - 1)) * (chartW - 12) + 6;
    const y = chartH - 8 - (s.rttMs / maxPlotRtt) * (chartH - 18);
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), ok: s.ok };
  });
  const polylinePts = points.map((p) => `${p.x},${p.y}`).join(' ');
  const areaPath =
    points.length >= 2
      ? `M ${points[0].x},${chartH - 6} L ${points.map((p) => `${p.x},${p.y}`).join(' L ')} L ${points[points.length - 1].x},${chartH - 6} Z`
      : '';
  const isWireframe = hudViewMode === 'wireframe';

  return (
    <section className="hud-panel rounded-xl p-5 space-y-4 flex flex-col justify-between">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-cyan-400" />
            Resource Health Monitor
          </h2>
          <p className="text-xs text-slate-400">
            Live OS & V8 heap memory allocation alongside real-time server RTT latency.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleManualProbe()}
          disabled={probing}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-cyan-500/30 bg-[#02060D] text-cyan-200 hover:border-cyan-400/60 hover:bg-cyan-500/10 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${probing ? 'animate-spin' : ''}`} />
          Probe Now
        </button>
      </div>

      {/* Memory Allocation Block */}
      <div className="hud-tile rounded-lg p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-medium text-slate-200">Host RAM Allocation</span>
          <span className="font-mono tabular-nums text-cyan-300">
            {telemetry
              ? `${hostUsedMb.toLocaleString()} / ${hostTotalMb.toLocaleString()} MB (${hostPct.toFixed(1)}%)`
              : '--'}
          </span>
        </div>

        <div className="h-2 w-full rounded-full bg-slate-900/90 border border-cyan-500/15 overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-cyan-500 via-sky-400 to-amber-400 transition-[width] duration-300"
            style={{ width: `${Math.max(2, Math.min(100, hostPct))}%` }}
          />
        </div>

        <div className="grid grid-cols-3 gap-3 pt-1 text-xs border-t border-cyan-500/10">
          <div>
            <div className="text-[11px] text-slate-400">Heap Used</div>
            <div className="font-mono tabular-nums text-slate-100 mt-0.5">
              {telemetry ? `${heapUsedMb} / ${heapTotalMb} MB` : '--'}
            </div>
            <div className="text-[10px] font-mono tabular-nums text-cyan-300/80">
              {telemetry ? `${heapPct}% utilized` : '--'}
            </div>
          </div>

          <div>
            <div className="text-[11px] text-slate-400">Resident (RSS)</div>
            <div className="font-mono tabular-nums text-slate-100 mt-0.5">
              {telemetry ? `${rssMb} MB` : '--'}
            </div>
            <div className="text-[10px] font-mono text-slate-400">Process footprint</div>
          </div>

          <div>
            <div className="text-[11px] text-slate-400">External Buffers</div>
            <div className="font-mono tabular-nums text-slate-100 mt-0.5">
              {telemetry ? `${externalMb} MB` : '--'}
            </div>
            <div className="text-[10px] font-mono text-slate-400">Native allocations</div>
          </div>
        </div>
      </div>

      {/* Network Latency & Channel Health Block */}
      <div className="hud-tile rounded-lg p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs">
            <Wifi className="w-3.5 h-3.5 text-cyan-400" />
            <span className="font-medium text-slate-200">Network Latency & Channel</span>
          </div>
          <div className="flex items-center gap-2 text-xs font-mono tabular-nums">
            <span className={latencyGrade.cls}>{latencyGrade.label}</span>
            <span className="text-slate-600">·</span>
            <span className="text-cyan-200 font-semibold">
              {currentRtt !== null ? `${currentRtt} ms` : '--'}
            </span>
          </div>
        </div>

        {/* Live RTT Sparkline */}
        <div className="w-full rounded-md border border-cyan-500/15 bg-[#02060D] px-2 py-1.5">
          {points.length === 0 ? (
            <div className="h-[74px] flex items-center justify-center text-xs text-slate-500">
              Measuring network round-trip latency...
            </div>
          ) : (
            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              className="w-full h-[74px] block select-none"
              role="img"
              aria-label="Real-time network round-trip latency sparkline"
            >
              <defs>
                <linearGradient id="resource-rtt-grad" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="rgba(34, 211, 238, 0.32)" />
                  <stop offset="100%" stopColor="rgba(34, 211, 238, 0)" />
                </linearGradient>
              </defs>

              <line
                x1="0"
                x2={chartW}
                y1={chartH / 2}
                y2={chartH / 2}
                stroke="rgba(56, 189, 248, 0.14)"
                strokeDasharray="3 4"
              />

              {!isWireframe && areaPath && (
                <path d={areaPath} fill="url(#resource-rtt-grad)" />
              )}

              {points.length >= 2 && (
                <polyline
                  fill="none"
                  stroke="#22d3ee"
                  strokeWidth={isWireframe ? '1.6' : '2'}
                  points={polylinePts}
                />
              )}

              {points.length > 0 && (
                <circle
                  cx={points[points.length - 1].x}
                  cy={points[points.length - 1].y}
                  r="3.5"
                  fill="#02060D"
                  stroke={points[points.length - 1].ok ? '#fbbf24' : '#ef4444'}
                  strokeWidth="2"
                />
              )}
            </svg>
          )}
        </div>

        <div className="grid grid-cols-4 gap-2 text-xs pt-0.5">
          <div>
            <div className="text-[11px] text-slate-400">Avg RTT</div>
            <div className="font-mono tabular-nums text-slate-100 mt-0.5">
              {avgRtt !== null ? `${avgRtt} ms` : '--'}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Jitter</div>
            <div className="font-mono tabular-nums text-slate-100 mt-0.5">
              {jitterMs !== null ? `${jitterMs} ms` : '--'}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Probe Rate</div>
            <div className="font-mono tabular-nums text-emerald-400 mt-0.5">
              {successRate}%
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">WebSocket</div>
            <div
              className={`font-mono tabular-nums mt-0.5 ${
                wsConnected ? 'text-cyan-300' : 'text-amber-300'
              }`}
            >
              {wsConnected
                ? `${telemetry?.wsConnections ?? 1} Link`
                : 'Syncing'}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
