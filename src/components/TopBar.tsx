import { useEffect, useState } from 'react';
import {
  Bell,
  Command,
  Keyboard,
  Lock,
  LogOut,
  Mic,
  MicOff,
  OctagonAlert,
  Play,
  Settings,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { playStarkCue } from '../lib/starkSound';
import { useJarvisStore } from '../store/useJarvisStore';
import type { NavScreen } from '../types/jarvis';

interface TopBarProps {
  user: User;
  onToggleEmergencyStop: () => void;
  onSignOut: () => void;
  onQuickCommand?: (prompt: string) => Promise<void>;
  onOpenCommandPalette?: () => void;
  onOpenShortcuts?: () => void;
  onLockJarvis?: () => void;
}

const TOP_NAV_LINKS: Array<{ id: NavScreen; label: string }> = [
  { id: 'dashboard', label: 'Command Center' },
  { id: 'world_monitor', label: 'World Radar' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'agents', label: 'Agents' },
  { id: 'voice', label: 'AI Voice' },
];

export function TopBar({
  user,
  onToggleEmergencyStop,
  onSignOut,
  onOpenCommandPalette,
  onOpenShortcuts,
  onLockJarvis,
}: TopBarProps) {
  const activeScreen = useJarvisStore((s) => s.activeScreen);
  const setActiveScreen = useJarvisStore((s) => s.setActiveScreen);
  const emergencyStop = useJarvisStore((s) => s.emergencyStop);
  const wsConnected = useJarvisStore((s) => s.wsConnected);
  const coreState = useJarvisStore((s) => s.coreState);
  const notifications = useJarvisStore((s) => s.notifications);
  const dismissNotification = useJarvisStore((s) => s.dismissNotification);
  const voiceCommandsEnabled = useJarvisStore((s) => s.voiceCommandsEnabled);
  const voiceCommandsListening = useJarvisStore((s) => s.voiceCommandsListening);
  const voiceCommandsBusy = useJarvisStore((s) => s.voiceCommandsBusy);
  const voiceCommandsPausedReason = useJarvisStore((s) => s.voiceCommandsPausedReason);
  const setVoiceCommandsEnabled = useJarvisStore((s) => s.setVoiceCommandsEnabled);

  const [now, setNow] = useState(() => new Date());
  const [notifOpen, setNotifOpen] = useState(false);

  const isSynthActive = coreState === 'speaking';

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const timeLabel = now.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const operatorName = user.displayName?.split(' ')[0] || user.email?.split('@')[0] || 'Operator';

  return (
    <header
      className={`relative sticky top-0 z-30 flex items-center justify-between gap-6 px-4 md:px-6 py-2.5 border-b bg-[#020712]/92 backdrop-blur-md transition-all ${
        isSynthActive
          ? 'border-cyan-300/80 shadow-[0_6px_28px_-10px_rgba(34,211,238,0.65)]'
          : 'border-cyan-500/20'
      }`}
    >
      {isSynthActive && (
        <span
          aria-hidden="true"
          className="stark-toolbar-synth-sweep pointer-events-none absolute inset-x-0 bottom-0 h-[2px]"
        />
      )}

      {/* Zone 1: Brand Wordmark + Safety Gate */}
      <div className="flex items-center gap-3 shrink-0">
        <button
          type="button"
          onClick={() => {
            playStarkCue('nav');
            setActiveScreen('dashboard');
          }}
          className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 group"
        >
          <span
            className="w-8 h-8 rounded-full border border-cyan-400/55 bg-[#031022] flex items-center justify-center shrink-0 shadow-[0_0_14px_rgba(34,211,238,0.28)]"
            aria-hidden="true"
          >
            <svg className="w-4 h-4" viewBox="0 0 32 32" fill="none">
              <circle cx="16" cy="16" r="11" stroke="#22d3ee" strokeWidth="1.4" strokeDasharray="4 2" />
              <circle cx="16" cy="16" r="6" stroke="#fbbf24" strokeWidth="1.4" />
              <circle cx="16" cy="16" r="2.5" fill="#67e8f9" />
            </svg>
          </span>
          <span className="font-display text-sm md:text-base font-bold tracking-[0.22em] text-cyan-200 group-hover:text-cyan-100 whitespace-nowrap">
            JARVIS OS
          </span>
        </button>

        <button
          type="button"
          onClick={onToggleEmergencyStop}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
            emergencyStop
              ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
              : 'bg-red-500/10 text-red-300 border border-red-500/35 hover:bg-red-500/20'
          }`}
        >
          {emergencyStop ? (
            <>
              <Play className="w-3 h-3" />
              Resume
            </>
          ) : (
            <>
              <OctagonAlert className="w-3 h-3" />
              <span className="hidden sm:inline">Stop</span>
            </>
          )}
        </button>
      </div>

      {/* Zone 2: Clean Single-Line Primary Window Navigation */}
      <nav
        aria-label="Primary OS Windows"
        className="hidden md:flex items-center gap-6 text-xs font-medium"
      >
        {TOP_NAV_LINKS.map((link) => {
          const active = activeScreen === link.id;
          return (
            <button
              key={link.id}
              type="button"
              onClick={() => {
                playStarkCue('nav');
                setActiveScreen(link.id);
              }}
              className={`relative py-1.5 transition-colors whitespace-nowrap shrink-0 ${
                active ? 'text-cyan-200' : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {link.label}
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 -bottom-2.5 h-[2px] bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.85)]"
                />
              )}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Command Palette + Telemetry Clock + Operator Actions */}
      <div className="flex items-center gap-2 shrink-0">
        <div className="hidden xl:flex items-center gap-2 text-xs font-mono tabular-nums text-slate-400 pr-2 border-r border-cyan-500/20">
          <span className={emergencyStop ? 'text-red-400' : wsConnected ? 'text-emerald-400' : 'text-amber-300'}>
            {emergencyStop ? 'HALT' : wsConnected ? 'SYNC' : 'INIT'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="text-cyan-300">{timeLabel}</span>
          <span aria-hidden="true">·</span>
          <span className="text-slate-300 max-w-[90px] truncate">{operatorName}</span>
        </div>

        <button
          type="button"
          disabled={emergencyStop}
          onClick={() => {
            playStarkCue(voiceCommandsEnabled ? 'nav' : 'activate');
            setVoiceCommandsEnabled(!voiceCommandsEnabled);
          }}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 ${
            voiceCommandsEnabled
              ? voiceCommandsBusy || voiceCommandsPausedReason === 'speaking'
                ? 'border-amber-400/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                : voiceCommandsListening
                  ? 'border-emerald-400/55 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25 shadow-[0_0_14px_-4px_rgba(52,211,153,0.55)]'
                  : 'border-cyan-400/40 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20'
              : 'border-cyan-500/20 bg-[#030B18] text-slate-400 hover:text-cyan-200 hover:border-cyan-400/40'
          }`}
          title={
            voiceCommandsEnabled
              ? voiceCommandsPausedReason === 'speaking'
                ? 'Voice commands paused while JARVIS speaks (click to mute)'
                : voiceCommandsPausedReason === 'voice_studio'
                  ? 'Paused inside AI Voice Studio (click to mute)'
                  : voiceCommandsBusy
                    ? 'Processing voice command...'
                    : 'Hands-free task voice commands active (click to pause)'
              : 'Enable hands-free task voice commands'
          }
          aria-pressed={voiceCommandsEnabled}
        >
          {voiceCommandsEnabled ? (
            <span
              aria-hidden="true"
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                voiceCommandsBusy || voiceCommandsPausedReason === 'speaking'
                  ? 'bg-amber-300 animate-pulse'
                  : voiceCommandsListening
                    ? 'bg-emerald-400 animate-pulse'
                    : 'bg-cyan-300'
              }`}
            />
          ) : null}
          {voiceCommandsEnabled ? (
            <Mic className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <MicOff className="w-3.5 h-3.5 shrink-0" />
          )}
          <span className="hidden lg:inline">
            {voiceCommandsEnabled ? 'Voice On' : 'Voice Off'}
          </span>
        </button>

        {onOpenCommandPalette && (
          <button
            type="button"
            onClick={() => {
              playStarkCue('activate');
              onOpenCommandPalette();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-400/35 bg-cyan-500/12 text-xs font-medium text-cyan-100 hover:bg-cyan-500/22 transition-colors whitespace-nowrap shrink-0"
            title="Open Global Command & Voice Palette (Ctrl+K / Cmd+K)"
          >
            <Command className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
            <span className="hidden sm:inline">Command</span>
          </button>
        )}

        {onOpenShortcuts && (
          <button
            type="button"
            onClick={() => {
              playStarkCue('nav');
              onOpenShortcuts();
            }}
            title="Keyboard Shortcuts (?)"
            aria-label="Keyboard Shortcuts"
            className="hidden sm:inline-flex p-1.5 rounded-lg border border-cyan-500/20 bg-[#030B18] text-slate-300 hover:text-cyan-200 hover:border-cyan-400/45 transition-colors"
          >
            <Keyboard className="w-4 h-4 text-cyan-300" />
          </button>
        )}

        <div className="relative">
          <button
            type="button"
            onClick={() => {
              playStarkCue('nav');
              setNotifOpen((prev) => !prev);
            }}
            aria-label="System notifications"
            className="relative p-1.5 rounded-lg border border-cyan-500/20 bg-[#030B18] text-slate-300 hover:text-cyan-200 hover:border-cyan-400/45 transition-colors"
          >
            <Bell className="w-4 h-4" />
            {notifications.length > 0 && (
              <span className="absolute -top-1 -right-1 px-1 min-w-[16px] h-4 text-[10px] font-mono tabular-nums bg-cyan-400 text-slate-950 font-semibold rounded flex items-center justify-center">
                {notifications.length}
              </span>
            )}
          </button>

          {notifOpen && (
            <div className="absolute right-0 mt-2 w-80 hud-panel rounded-xl p-3 space-y-2 shadow-2xl z-50">
              <div className="flex items-center justify-between border-b border-cyan-500/15 pb-2">
                <span className="text-xs font-semibold text-cyan-200">System Alerts</span>
                <button
                  type="button"
                  onClick={() => setNotifOpen(false)}
                  aria-label="Close alerts"
                  className="text-slate-400 hover:text-slate-100"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              {notifications.length === 0 ? (
                <p className="text-xs text-slate-400 py-3 text-center">No active alerts.</p>
              ) : (
                <div className="max-h-60 overflow-y-auto divide-y divide-slate-800/70">
                  {notifications.slice(0, 6).map((n) => (
                    <div key={n.id} className="py-2 flex items-start justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-medium text-slate-200 truncate">{n.title}</div>
                        <div className="text-slate-400 line-clamp-2">{n.message}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => dismissNotification(n.id)}
                        className="text-slate-500 hover:text-cyan-300 shrink-0"
                      >
                        Dismiss
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {onLockJarvis && (
          <button
            type="button"
            onClick={() => {
              playStarkCue('nav');
              onLockJarvis();
            }}
            title="Lock & Return to Wake Screen"
            aria-label="Lock and return to wake screen"
            className="p-1.5 rounded-lg border border-cyan-500/20 bg-[#030B18] text-slate-300 hover:text-amber-300 hover:border-amber-400/45 transition-colors"
          >
            <Lock className="w-4 h-4" />
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            playStarkCue('nav');
            setActiveScreen('settings');
          }}
          aria-label="Open System Settings"
          className={`p-1.5 rounded-lg border bg-[#030B18] transition-colors ${
            activeScreen === 'settings'
              ? 'border-cyan-400/60 text-cyan-200'
              : 'border-cyan-500/20 text-slate-300 hover:text-cyan-200 hover:border-cyan-400/45'
          }`}
        >
          <Settings className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onSignOut}
          title={user.email || 'Sign out'}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-300 border border-slate-800 rounded-lg hover:bg-slate-800/70 transition-colors whitespace-nowrap shrink-0"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span className="hidden lg:inline">Sign Out</span>
        </button>
      </div>
    </header>
  );
}
