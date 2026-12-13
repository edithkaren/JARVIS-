import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, Eye, ShieldAlert, X } from 'lucide-react';
import { playStarkCue } from '../lib/starkSound';
import type { PendingConfirmationAction } from '../types/jarvis';
import { RetinalScanOverlay } from './RetinalScanOverlay';

interface ConfirmationModalProps {
  action: PendingConfirmationAction | null;
  busy: boolean;
  onConfirm: (action: PendingConfirmationAction) => void;
  onCancel: (action: PendingConfirmationAction) => void;
}

export function ConfirmationModal({
  action,
  busy,
  onConfirm,
  onCancel,
}: ConfirmationModalProps) {
  const [scanOpen, setScanOpen] = useState(false);

  useEffect(() => {
    setScanOpen(false);
  }, [action?.id]);

  const handleRetinalVerified = useCallback(() => {
    setScanOpen(false);
    if (action) {
      onConfirm(action);
    }
  }, [action, onConfirm]);

  const handleRetinalAbort = useCallback(() => {
    setScanOpen(false);
  }, []);

  if (!action) return null;

  const requiresBiometric =
    action.riskLevel !== 'low' ||
    action.actionType === 'send_email' ||
    action.actionType === 'create_calendar_event' ||
    action.actionType === 'run_sandbox_script';

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-action-title"
      >
        <div className="w-full max-w-lg hud-panel rounded-xl p-6 space-y-5 shadow-2xl">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              {action.riskLevel === 'high' ? (
                <ShieldAlert className="w-5 h-5 text-red-400 shrink-0" />
              ) : (
                <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
              )}
              <div>
                <h3 id="confirm-action-title" className="text-base font-semibold text-slate-100">
                  {action.title}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Risk Level: {action.riskLevel.toUpperCase()} · Explicit Authorization Required
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onCancel(action)}
              disabled={busy}
              className="text-slate-400 hover:text-slate-200 p-1"
              aria-label="Close confirmation dialog"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-sm text-slate-300 leading-relaxed">{action.description}</p>

          {requiresBiometric && (
            <div className="rounded-lg border border-amber-400/30 bg-amber-500/5 px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
              <span className="inline-flex items-center gap-2 text-amber-200 font-medium">
                <Eye className="w-4 h-4 text-amber-300 shrink-0" />
                Stark Industries Biometric Retinal Clearance Required
              </span>
              <span className="font-mono text-amber-300 shrink-0">L2/L3 Gate</span>
            </div>
          )}

          <div className="rounded-lg border border-cyan-500/20 bg-[#02060D] p-3.5 space-y-1.5 text-xs font-mono text-slate-300 max-h-52 overflow-y-auto">
            {Object.entries(action.payload).map(([k, v]) => (
              <div key={k} className="break-words">
                <span className="text-cyan-400">{k}:</span>{' '}
                <span>{typeof v === 'string' ? v : JSON.stringify(v)}</span>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-end gap-3 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => onCancel(action)}
              className="px-4 py-2 text-sm font-medium text-slate-300 border border-slate-700 rounded-lg hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>
            {requiresBiometric ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  playStarkCue('activate');
                  setScanOpen(true);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-cyan-500 text-slate-950 rounded-lg hover:bg-cyan-400 disabled:opacity-50 transition-colors"
              >
                <Eye className="w-4 h-4" />
                {busy ? 'Executing...' : 'Authorize via Retinal Scan'}
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => onConfirm(action)}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-cyan-500 text-slate-950 rounded-lg hover:bg-cyan-400 disabled:opacity-50 transition-colors"
              >
                <Check className="w-4 h-4" />
                {busy ? 'Executing...' : 'Confirm & Execute'}
              </button>
            )}
          </div>
        </div>
      </div>

      <RetinalScanOverlay
        open={scanOpen}
        actionTitle={action.title}
        riskLevel={action.riskLevel}
        onVerified={handleRetinalVerified}
        onAbort={handleRetinalAbort}
      />
    </>
  );
}
