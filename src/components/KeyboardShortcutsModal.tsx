import { Keyboard, X } from 'lucide-react';

interface KeyboardShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUT_GROUPS: Array<{
  title: string;
  items: Array<{ keys: string; description: string }>;
}> = [
  {
    title: 'Global Command & Voice',
    items: [
      { keys: 'Ctrl/Cmd + K', description: 'Open Global Command & Voice Palette' },
      { keys: '?', description: 'Show or hide Keyboard Shortcuts reference' },
      { keys: 'Esc', description: 'Close active overlay or cancel editing' },
    ],
  },
  {
    title: 'Module Navigation',
    items: [
      { keys: 'Alt + 1', description: 'Command Center (Centered JARVIS Core)' },
      { keys: 'Alt + 2', description: 'World Monitor & Tactical Radar Window' },
      { keys: 'Alt + 3', description: 'AI Voice Studio & Waveform' },
      { keys: 'Alt + 4', description: 'Tasks, Sub-tasks & Kanban Board' },
      { keys: 'Alt + 5', description: 'Specialized Agent Directory' },
      { keys: 'Alt + 6', description: 'Automation Workflows & Webhooks' },
      { keys: 'Alt + 7', description: 'Live Research Center' },
      { keys: 'Alt + 8', description: 'Semantic Memory Constellation' },
      { keys: 'Alt + 9', description: 'Conversations History' },
      { keys: 'Alt + 0', description: 'Live Feed Monitor & News' },
    ],
  },
];

export function KeyboardShortcutsModal({ open, onClose }: KeyboardShortcutsModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard Shortcuts Reference"
    >
      <div
        className="w-full max-w-lg hud-panel rounded-2xl p-5 space-y-4 border border-cyan-400/40"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-cyan-500/20 pb-3">
          <h2 className="text-sm font-display font-semibold tracking-wider uppercase text-cyan-200 flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-cyan-400" />
            Keyboard Shortcuts
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Keyboard Shortcuts"
            className="p-1 text-slate-400 hover:text-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-4">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title} className="space-y-2">
              <h3 className="text-xs font-mono uppercase tracking-wider text-slate-400">
                {group.title}
              </h3>
              <div className="divide-y divide-cyan-500/10 rounded-lg border border-cyan-500/15 bg-[#02060D] px-3">
                {group.items.map((item) => (
                  <div
                    key={item.keys}
                    className="py-2 flex items-center justify-between gap-4 text-xs"
                  >
                    <span className="text-slate-300">{item.description}</span>
                    <kbd className="px-2 py-0.5 rounded border border-cyan-500/30 bg-[#040D1C] font-mono text-[11px] text-cyan-200 whitespace-nowrap shrink-0">
                      {item.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
