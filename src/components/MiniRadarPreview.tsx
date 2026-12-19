import { useEffect, useRef, useState } from 'react';
import { Maximize2, Radar } from 'lucide-react';
import { playStarkCue } from '../lib/starkSound';

interface MiniRadarPreviewProps {
  onOpenWindow: () => void;
}

const MINI_TARGETS = [
  { angle: 0.7, dist: 0.42, label: 'NA-W', color: '#22d3ee' },
  { angle: 2.1, dist: 0.68, label: 'EU-C', color: '#34d399' },
  { angle: 3.8, dist: 0.54, label: 'APAC', color: '#fbbf24' },
  { angle: 5.1, dist: 0.78, label: 'LEO-1', color: '#67e8f9' },
];

export function MiniRadarPreview({ onOpenWindow }: MiniRadarPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [reducedMotion] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let sweepAngle = 0.4;
    let lastTime = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.08, (now - lastTime) / 1000);
      lastTime = now;
      if (!reducedMotion) {
        sweepAngle = (sweepAngle + dt * 1.15) % (Math.PI * 2);
      }

      const size = 128;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== size * dpr) {
        canvas.width = size * dpr;
        canvas.height = size * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      const cx = size / 2;
      const cy = size / 2;
      const r = size / 2 - 6;

      ctx.fillStyle = '#02060D';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();

      // Range rings
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.22)';
      ctx.lineWidth = 0.9;
      for (const ratio of [0.35, 0.68, 1]) {
        ctx.beginPath();
        ctx.arc(cx, cy, r * ratio, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Crosshairs
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.14)';
      ctx.beginPath();
      ctx.moveTo(cx - r, cy);
      ctx.lineTo(cx + r, cy);
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx, cy + r);
      ctx.stroke();

      // Phosphor sweep trail
      if (!reducedMotion) {
        for (let i = 0; i < 16; i += 1) {
          const a0 = sweepAngle - (i + 1) * 0.045;
          const a1 = sweepAngle - i * 0.045;
          ctx.fillStyle = `rgba(34, 211, 238, ${(0.2 - i * 0.011).toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.arc(cx, cy, r, a0, a1);
          ctx.closePath();
          ctx.fill();
        }
      }

      // Sweep line
      ctx.strokeStyle = '#67e8f9';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(sweepAngle) * r, cy + Math.sin(sweepAngle) * r);
      ctx.stroke();

      // Targets
      for (const t of MINI_TARGETS) {
        const tx = cx + Math.cos(t.angle) * (r * t.dist);
        const ty = cy + Math.sin(t.angle) * (r * t.dist);
        let diff = sweepAngle - t.angle;
        while (diff < 0) diff += Math.PI * 2;
        const glow = reducedMotion ? 0.8 : Math.max(0.35, 1 - diff / (Math.PI * 1.4));

        ctx.globalAlpha = glow;
        ctx.fillStyle = t.color;
        ctx.beginPath();
        ctx.arc(tx, ty, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(draw);
      }
    };

    rafId = window.requestAnimationFrame(draw);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [reducedMotion]);

  return (
    <section className="hud-panel rounded-xl p-4 flex flex-col justify-between space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Radar className="w-4 h-4 text-cyan-400 shrink-0" />
          <h2 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-200 truncate">
            World Monitor &amp; Radar
          </h2>
        </div>
        <span className="text-[10px] font-mono text-emerald-400 whitespace-nowrap">
          10 Sectors
        </span>
      </div>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => {
            playStarkCue('activate');
            onOpenWindow();
          }}
          aria-label="Open World Monitor & Radar Window"
          className="relative w-24 h-24 shrink-0 rounded-full border border-cyan-500/35 bg-[#02060D] flex items-center justify-center hover:border-cyan-300/80 transition-colors"
        >
          <canvas ref={canvasRef} className="w-24 h-24 rounded-full" />
        </button>

        <div className="min-w-0 flex-1 space-y-1.5 text-xs">
          <div className="font-medium text-slate-100 truncate">
            Global Telemetry &amp; Azimuth Sweep
          </div>
          <div className="text-[11px] text-slate-400 leading-snug">
            Live day/night solar map, orbital relays, and 360° target lock radar.
          </div>
          <div className="text-[10px] font-mono tabular-nums text-cyan-300/90">
            Americas · EMEA · APAC · LEO
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={() => {
          playStarkCue('activate');
          onOpenWindow();
        }}
        className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-cyan-400/40 bg-cyan-500/15 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/25 transition-colors whitespace-nowrap"
      >
        <Maximize2 className="w-3.5 h-3.5 text-cyan-300" />
        Open World Radar Window
      </button>
    </section>
  );
}
