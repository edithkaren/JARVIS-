import { useEffect, useRef, useState } from 'react';
import * as d3 from 'd3';
import { Activity, Cpu } from 'lucide-react';
import { authedFetch } from '../lib/apiClient';
import { playStarkCue } from '../lib/starkSound';
import { useJarvisStore } from '../store/useJarvisStore';
import type { TelemetrySample } from '../types/jarvis';

interface TelemetryGraphWidgetProps {
  agentRunCount: number;
}

type SeriesFilter = 'both' | 'cpu' | 'neural';

const MAX_SAMPLES = 30;

function isValidTelemetrySample(val: unknown): val is TelemetrySample {
  if (!val || typeof val !== 'object') return false;
  const s = val as Record<string, unknown>;
  return (
    typeof s.timestamp === 'number' &&
    Number.isFinite(s.timestamp) &&
    typeof s.cpuPercent === 'number' &&
    Number.isFinite(s.cpuPercent) &&
    typeof s.neuralPercent === 'number' &&
    Number.isFinite(s.neuralPercent) &&
    typeof s.memoryPercent === 'number' &&
    Number.isFinite(s.memoryPercent) &&
    typeof s.loadAvg1m === 'number' &&
    Number.isFinite(s.loadAvg1m)
  );
}

export function TelemetryGraphWidget({ agentRunCount }: TelemetryGraphWidgetProps) {
  const hudViewMode = useJarvisStore((s) => s.hudViewMode);
  const emergencyStop = useJarvisStore((s) => s.emergencyStop);

  const [samples, setSamples] = useState<TelemetrySample[]>([]);
  const [seriesFilter, setSeriesFilter] = useState<SeriesFilter>('both');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [fetchError, setFetchError] = useState<string>('');
  const [svgWidth, setSvgWidth] = useState<number>(640);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    setSvgWidth(Math.max(300, Math.floor(el.clientWidth)));
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const nextW = Math.max(300, Math.floor(entry.contentRect.width));
        setSvgWidth(nextW);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;

    const pullTelemetry = async () => {
      try {
        const point = await authedFetch<TelemetrySample>('/api/system/telemetry');
        if (cancelled) return;
        if (!isValidTelemetrySample(point)) return;
        setFetchError('');
        setSamples((prev) => [...prev, point].slice(-MAX_SAMPLES));
      } catch (err) {
        if (!cancelled) {
          setFetchError(err instanceof Error ? err.message : 'Telemetry offline');
        }
      }
    };

    void pullTelemetry();
    const timer = window.setInterval(() => {
      void pullTelemetry();
    }, 2000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [agentRunCount, emergencyStop]);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const width = svgWidth;
    const height = 210;
    const margin = { top: 14, right: 16, bottom: 26, left: 38 };
    const innerW = Math.max(100, width - margin.left - margin.right);
    const innerH = height - margin.top - margin.bottom;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const defs = svg.append('defs');

    const cpuGrad = defs
      .append('linearGradient')
      .attr('id', 'telemetry-cpu-area')
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '0%')
      .attr('y2', '100%');
    cpuGrad.append('stop').attr('offset', '0%').attr('stop-color', 'rgba(34, 211, 238, 0.34)');
    cpuGrad.append('stop').attr('offset', '100%').attr('stop-color', 'rgba(34, 211, 238, 0.0)');

    const neuralGrad = defs
      .append('linearGradient')
      .attr('id', 'telemetry-neural-area')
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '0%')
      .attr('y2', '100%');
    neuralGrad.append('stop').attr('offset', '0%').attr('stop-color', 'rgba(251, 191, 36, 0.28)');
    neuralGrad.append('stop').attr('offset', '100%').attr('stop-color', 'rgba(251, 191, 36, 0.0)');

    const rootG = svg
      .attr('viewBox', `0 0 ${width} ${height}`)
      .append('g')
      .attr('transform', `translate(${margin.left},${margin.top})`);

    const plotData: TelemetrySample[] =
      samples.length >= 2
        ? samples
        : samples.length === 1
          ? [samples[0], { ...samples[0], timestamp: samples[0].timestamp + 1000 }]
          : [];

    const xMax = Math.max(1, plotData.length - 1);
    const xScale = d3.scaleLinear().domain([0, xMax]).range([0, innerW]);
    const yScale = d3.scaleLinear().domain([0, 100]).range([innerH, 0]);

    // Horizontal reference grid lines
    const yTicks = [0, 25, 50, 75, 100];
    const isWireframe = hudViewMode === 'wireframe';

    rootG
      .selectAll('.grid-y')
      .data(yTicks)
      .join('line')
      .attr('class', 'grid-y')
      .attr('x1', 0)
      .attr('x2', innerW)
      .attr('y1', (d) => yScale(d))
      .attr('y2', (d) => yScale(d))
      .attr('stroke', isWireframe ? 'rgba(34, 211, 238, 0.2)' : 'rgba(56, 189, 248, 0.12)')
      .attr('stroke-dasharray', isWireframe ? '3 5' : 'none');

    const yAxis = d3
      .axisLeft(yScale)
      .tickValues(yTicks)
      .tickFormat((d) => `${d}%`)
      .tickSize(0)
      .tickPadding(8);

    const yAxisGroup = rootG.append('g').call(yAxis);
    yAxisGroup.select('.domain').attr('stroke', 'rgba(56, 189, 248, 0.22)');
    yAxisGroup
      .selectAll('text')
      .attr('fill', '#94a3b8')
      .attr('font-size', '10px')
      .attr('font-family', 'var(--font-mono)');

    // Bottom axis ticks
    const xAxisGroup = rootG
      .append('g')
      .attr('transform', `translate(0,${innerH})`)
      .call(
        d3
          .axisBottom(xScale)
          .ticks(5)
          .tickFormat((v) => {
            const idx = Math.round(Number(v));
            const s = plotData[idx];
            if (!s) return '';
            const d = new Date(s.timestamp);
            return d.toLocaleTimeString([], { minute: '2-digit', second: '2-digit' });
          })
          .tickSize(3),
      );
    xAxisGroup.select('.domain').attr('stroke', 'rgba(56, 189, 248, 0.22)');
    xAxisGroup.selectAll('line').attr('stroke', 'rgba(56, 189, 248, 0.25)');
    xAxisGroup
      .selectAll('text')
      .attr('fill', '#64748b')
      .attr('font-size', '10px')
      .attr('font-family', 'var(--font-mono)');

    if (plotData.length === 0) return;

    const showCpu = seriesFilter === 'both' || seriesFilter === 'cpu';
    const showNeural = seriesFilter === 'both' || seriesFilter === 'neural';

    if (showCpu) {
      if (!isWireframe) {
        const cpuArea = d3
          .area<TelemetrySample>()
          .x((_d, i) => xScale(i))
          .y0(innerH)
          .y1((d) => yScale(Number.isFinite(d.cpuPercent) ? d.cpuPercent : 0))
          .curve(d3.curveMonotoneX);
        rootG
          .append('path')
          .datum(plotData)
          .attr('fill', 'url(#telemetry-cpu-area)')
          .attr('d', cpuArea);
      }

      const cpuLine = d3
        .line<TelemetrySample>()
        .x((_d, i) => xScale(i))
        .y((d) => yScale(Number.isFinite(d.cpuPercent) ? d.cpuPercent : 0))
        .curve(d3.curveMonotoneX);

      rootG
        .append('path')
        .datum(plotData)
        .attr('fill', 'none')
        .attr('stroke', '#22d3ee')
        .attr('stroke-width', isWireframe ? 1.8 : 2.1)
        .attr('d', cpuLine);
    }

    if (showNeural) {
      if (!isWireframe) {
        const neuralArea = d3
          .area<TelemetrySample>()
          .x((_d, i) => xScale(i))
          .y0(innerH)
          .y1((d) => yScale(Number.isFinite(d.neuralPercent) ? d.neuralPercent : 0))
          .curve(d3.curveMonotoneX);
        rootG
          .append('path')
          .datum(plotData)
          .attr('fill', 'url(#telemetry-neural-area)')
          .attr('d', neuralArea);
      }

      const neuralLine = d3
        .line<TelemetrySample>()
        .x((_d, i) => xScale(i))
        .y((d) => yScale(Number.isFinite(d.neuralPercent) ? d.neuralPercent : 0))
        .curve(d3.curveMonotoneX);

      rootG
        .append('path')
        .datum(plotData)
        .attr('fill', 'none')
        .attr('stroke', '#fbbf24')
        .attr('stroke-width', isWireframe ? 1.8 : 2.1)
        .attr('stroke-dasharray', isWireframe ? '6 3' : 'none')
        .attr('d', neuralLine);
    }

    // Active inspection reticle or latest end-node marker
    const activeIndex =
      hoverIdx !== null ? Math.min(plotData.length - 1, Math.max(0, hoverIdx)) : plotData.length - 1;
    const activePoint = plotData[activeIndex];
    const ax = xScale(activeIndex);

    if (hoverIdx !== null) {
      rootG
        .append('line')
        .attr('x1', ax)
        .attr('x2', ax)
        .attr('y1', 0)
        .attr('y2', innerH)
        .attr('stroke', 'rgba(103, 232, 249, 0.5)')
        .attr('stroke-dasharray', '3 3');
    }

    if (showCpu && activePoint && Number.isFinite(activePoint.cpuPercent)) {
      rootG
        .append('circle')
        .attr('cx', ax)
        .attr('cy', yScale(activePoint.cpuPercent))
        .attr('r', 4)
        .attr('fill', '#02060D')
        .attr('stroke', '#22d3ee')
        .attr('stroke-width', 2);
    }

    if (showNeural && activePoint && Number.isFinite(activePoint.neuralPercent)) {
      rootG
        .append('circle')
        .attr('cx', ax)
        .attr('cy', yScale(activePoint.neuralPercent))
        .attr('r', 4)
        .attr('fill', '#02060D')
        .attr('stroke', '#fbbf24')
        .attr('stroke-width', 2);
    }

    // Transparent pointer overlay for smooth scrubbing
    rootG
      .append('rect')
      .attr('width', innerW)
      .attr('height', innerH)
      .attr('fill', 'transparent')
      .on('pointermove', (event: PointerEvent) => {
        const [px] = d3.pointer(event);
        const approx = Math.round(xScale.invert(px));
        setHoverIdx(Math.min(plotData.length - 1, Math.max(0, approx)));
      })
      .on('pointerleave', () => {
        setHoverIdx(null);
      });
  }, [samples, seriesFilter, hoverIdx, svgWidth, hudViewMode]);

  const displaySample =
    hoverIdx !== null && samples[hoverIdx]
      ? samples[hoverIdx]
      : samples[samples.length - 1] || null;

  return (
    <section className="hud-panel rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-0.5">
          <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
            <Activity className="w-4 h-4 text-cyan-400" />
            CPU & Neural Engine Telemetry
          </h2>
          <p className="text-xs text-slate-400">
            Real-time host CPU utilization, orchestrator compute load, and memory allocation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-4 text-xs">
            <span className="inline-flex items-center gap-1.5 text-cyan-300 font-mono tabular-nums">
              <span className="w-2.5 h-0.5 bg-cyan-400 inline-block" />
              CPU{' '}
              {displaySample && Number.isFinite(displaySample.cpuPercent)
                ? `${displaySample.cpuPercent.toFixed(1)}%`
                : '--'}
            </span>
            <span className="inline-flex items-center gap-1.5 text-amber-300 font-mono tabular-nums">
              <span className="w-2.5 h-0.5 bg-amber-400 inline-block" />
              Neural{' '}
              {displaySample && Number.isFinite(displaySample.neuralPercent)
                ? `${displaySample.neuralPercent.toFixed(1)}%`
                : '--'}
            </span>
          </div>

          <div
            role="group"
            aria-label="Telemetry series filter"
            className="flex items-center gap-1 p-1 bg-[#02060D] border border-cyan-500/20 rounded-lg"
          >
            {(
              [
                { id: 'both', label: 'Combined' },
                { id: 'cpu', label: 'CPU' },
                { id: 'neural', label: 'Neural' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setSeriesFilter(opt.id);
                }}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  seriesFilter === opt.id
                    ? 'bg-cyan-500/20 text-cyan-200'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* D3 Chart Container */}
      <div
        ref={containerRef}
        className="relative w-full rounded-lg border border-cyan-500/20 bg-[#02060D] p-2.5"
      >
        {fetchError && samples.length === 0 ? (
          <div className="h-[210px] flex items-center justify-center text-xs text-slate-400">
            {fetchError}
          </div>
        ) : (
          <svg
            ref={svgRef}
            className="w-full h-[210px] block select-none"
            role="img"
            aria-label="Real-time CPU and Neural Compute Telemetry Graph"
          />
        )}
      </div>

      {/* Live Numeric Readout Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-1 text-xs border-t border-cyan-500/15">
        <div>
          <div className="text-slate-400 flex items-center gap-1.5">
            <Cpu className="w-3.5 h-3.5 text-cyan-400" />
            System Memory
          </div>
          <div className="font-mono tabular-nums text-sm text-slate-100 mt-0.5">
            {displaySample && Number.isFinite(displaySample.memoryPercent)
              ? `${displaySample.memoryPercent.toFixed(1)}% · ${displaySample.heapUsedMb ?? 0} MB heap`
              : '--'}
          </div>
        </div>
        <div>
          <div className="text-slate-400">Load Average (1m)</div>
          <div className="font-mono tabular-nums text-sm text-slate-100 mt-0.5">
            {displaySample && Number.isFinite(displaySample.loadAvg1m)
              ? displaySample.loadAvg1m.toFixed(2)
              : '--'}
          </div>
        </div>
        <div>
          <div className="text-slate-400">Active Orchestrations</div>
          <div className="font-mono tabular-nums text-sm text-cyan-300 mt-0.5">
            {displaySample ? `${displaySample.activeExecutions ?? 0} running` : '--'}
          </div>
        </div>
        <div>
          <div className="text-slate-400">Sample Window</div>
          <div className="font-mono tabular-nums text-sm text-slate-200 mt-0.5">
            {samples.length} / {MAX_SAMPLES} frames
          </div>
        </div>
      </div>
    </section>
  );
}
