import { useEffect, useState } from 'react';
import { Eye, ShieldCheck, X } from 'lucide-react';
import { playStarkCue } from '../lib/starkSound';

interface RetinalScanOverlayProps {
  open: boolean;
  actionTitle: string;
  riskLevel: 'low' | 'medium' | 'high';
  onVerified: () => void;
  onAbort: () => void;
}

const IRIS_SPOKES = Array.from({ length: 36 }, (_, idx) => (idx / 36) * Math.PI * 2);

export function RetinalScanOverlay({
  open,
  actionTitle,
  riskLevel,
  onVerified,
  onAbort,
}: RetinalScanOverlayProps) {
  const [progress, setProgress] = useState(0);
  const [verified, setVerified] = useState(false);

  useEffect(() => {
    if (!open) {
      setProgress(0);
      setVerified(false);
      return;
    }

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    playStarkCue('activate');

    if (reducedMotion) {
      setProgress(100);
      setVerified(true);
      playStarkCue('confirm');
      const doneTimer = window.setTimeout(() => {
        onVerified();
      }, 280);
      return () => window.clearTimeout(doneTimer);
    }

    let rafId = 0;
    let completionTimer = 0;
    let midCuePlayed = false;
    const startAt = performance.now();
    const scanDurationMs = 1450;

    const step = (now: number) => {
      const pct = Math.min(100, ((now - startAt) / scanDurationMs) * 100);
      setProgress(pct);

      if (!midCuePlayed && pct >= 52) {
        midCuePlayed = true;
        playStarkCue('pulse');
      }

      if (pct < 100) {
        rafId = window.requestAnimationFrame(step);
      } else {
        setVerified(true);
        playStarkCue('confirm');
        completionTimer = window.setTimeout(() => {
          onVerified();
        }, 380);
      }
    };

    rafId = window.requestAnimationFrame(step);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        playStarkCue('alert');
        onAbort();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(completionTimer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onVerified, onAbort]);

  if (!open) return null;

  const statusText = verified
    ? 'Retinal Identity Confirmed · Clearance Granted'
    : progress < 35
      ? 'Acquiring Ocular Target...'
      : progress < 72
        ? 'Mapping Iris Vascular Pattern...'
        : 'Matching Stark Industries Biometric Key...';

  const ringRadius = 86;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const strokeDashoffset = ringCircumference * (1 - progress / 100);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[#02060D]/90 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="retinal-scan-title"
    >
      <div className="hud-panel w-full max-w-md rounded-xl p-6 space-y-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-xs font-mono text-amber-300">
              STARK INDUSTRIES · BIOMETRIC SECURITY GATE
            </div>
            <h3 id="retinal-scan-title" className="text-base font-semibold text-slate-100 mt-1">
              Retinal Scan Verification
            </h3>
            <p className="text-xs text-slate-400 mt-0.5 truncate max-w-xs">{actionTitle}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              playStarkCue('alert');
              onAbort();
            }}
            className="text-slate-400 hover:text-slate-200 p-1"
            aria-label="Abort retinal verification"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Biometric Iris & Retinal Scanner */}
        <div className="relative mx-auto w-56 h-56 flex items-center justify-center rounded-xl border border-cyan-500/25 bg-[#02060D] overflow-hidden">
          <svg className="w-48 h-48" viewBox="-105 -105 210 210" fill="none">
            {/* Outer progress lock ring */}
            <circle
              cx="0"
              cy="0"
              r={ringRadius}
              stroke="rgba(56, 189, 248, 0.16)"
              strokeWidth="4"
            />
            <circle
              cx="0"
              cy="0"
              r={ringRadius}
              stroke={verified ? '#10b981' : '#22d3ee'}
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray={ringCircumference}
              strokeDashoffset={strokeDashoffset}
              transform="rotate(-90)"
            />

            {/* Segmented caliper arcs */}
            <circle
              cx="0"
              cy="0"
              r="72"
              stroke="rgba(251, 191, 36, 0.45)"
              strokeWidth="1.2"
              strokeDasharray="16 10"
            />
            <circle
              cx="0"
              cy="0"
              r="54"
              stroke={verified ? 'rgba(16, 185, 129, 0.7)' : 'rgba(34, 211, 238, 0.55)'}
              strokeWidth="1.5"
            />

            {/* Iris radial mesh spokes */}
            {IRIS_SPOKES.map((angle, i) => {
              const r1 = 22;
              const r2 = i % 3 === 0 ? 54 : 46;
              return (
                <line
                  key={angle}
                  x1={Math.cos(angle) * r1}
                  y1={Math.sin(angle) * r1}
                  x2={Math.cos(angle) * r2}
                  y2={Math.sin(angle) * r2}
                  stroke={
                    verified
                      ? 'rgba(52, 211, 153, 0.55)'
                      : i % 2 === 0
                        ? 'rgba(34, 211, 238, 0.45)'
                        : 'rgba(251, 191, 36, 0.35)'
                  }
                  strokeWidth={i % 3 === 0 ? '1.3' : '0.8'}
                />
              );
            })}

            {/* Pupil & Crosshair Axes */}
            <circle
              cx="0"
              cy="0"
              r="20"
              fill={verified ? 'rgba(16, 185, 129, 0.14)' : 'rgba(34, 211, 238, 0.12)'}
              stroke={verified ? '#34d399' : '#67e8f9'}
              strokeWidth="1.5"
            />
            <circle cx="0" cy="0" r="6" fill={verified ? '#34d399' : '#22d3ee'} />
            <line x1="-98" y1="0" x2="-60" y2="0" stroke="rgba(34, 211, 238, 0.45)" strokeWidth="1" />
            <line x1="60" y1="0" x2="98" y2="0" stroke="rgba(34, 211, 238, 0.45)" strokeWidth="1" />
            <line x1="0" y1="-98" x2="0" y2="-60" stroke="rgba(34, 211, 238, 0.45)" strokeWidth="1" />
            <line x1="0" y1="60" x2="0" y2="98" stroke="rgba(34, 211, 238, 0.45)" strokeWidth="1" />
          </svg>

          {/* Animated Optical Laser Sweep Bar */}
          {!verified && (
            <div className="retinal-laser-sweep pointer-events-none absolute inset-x-4 h-0.5 bg-cyan-300 shadow-[0_0_12px_rgba(34,211,238,0.95)]" />
          )}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 text-slate-300">
              {verified ? (
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
              ) : (
                <Eye className="w-4 h-4 text-cyan-400" />
              )}
              {statusText}
            </span>
            <span
              className={`font-mono tabular-nums font-semibold ${
                verified ? 'text-emerald-400' : 'text-cyan-300'
              }`}
            >
              {Math.round(progress)}%
            </span>
          </div>

          <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 border-t border-cyan-500/15 pt-2.5">
            <span>Clearance Risk: {riskLevel.toUpperCase()}</span>
            <span>Sector: STARK-OCULAR-01</span>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            disabled={verified}
            onClick={() => {
              playStarkCue('alert');
              onAbort();
            }}
            className="px-4 py-2 text-xs font-medium text-slate-300 border border-cyan-500/25 rounded-lg hover:bg-cyan-500/10 disabled:opacity-40 transition-colors"
          >
            Abort Scan
          </button>
        </div>
      </div>
    </div>
  );
}
