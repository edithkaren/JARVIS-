import { useEffect, useState } from 'react';
import {
  Bell,
  Grid3x3,
  LogOut,
  OctagonAlert,
  Play,
  ScanLine,
  Search,
  Settings,
  UserCircle2,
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
}

const SCREEN_KEYWORDS: Array<{ screen: NavScreen; keywords: string[] }> = [
  { screen: 'dashboard', keywords: ['dashboard', 'command center', 'home'] },
  { screen: 'chat', keywords: ['chat', 'conversation', 'message', 'ai chat'] },
  { screen: 'voice', keywords: ['voice', 'mic', 'speak', 'audio'] },
  { screen: 'agents', keywords: ['agent', 'agents', 'multi-agent'] },
  { screen: 'automation', keywords: ['automation', 'workflow', 'workflows', 'cron'] },
  { screen: 'research', keywords: ['research', 'search web', 'market'] },
  { screen: 'knowledge', keywords: ['knowledge', 'docs', 'documents'] },
  { screen: 'integrations', keywords: ['integration', 'integrations', 'gmail', 'calendar', 'workspace'] },
  { screen: 'tasks', keywords: ['task', 'tasks', 'todo', 'schedule'] },
  { screen: 'memory', keywords: ['memory', 'memories', 'semantic'] },
  { screen: 'settings', keywords: ['setting', 'settings', 'wake', 'preferences'] },
];

export function TopBar({
  user,
  onToggleEmergencyStop,
  onSignOut,
  onQuickCommand,
}: TopBarProps) {
  const activeScreen = useJarvisStore((s) => s.activeScreen);
  const setActiveScreen = useJarvisStore((s) => s.setActiveScreen);
  const emergencyStop = useJarvisStore((s) => s.emergencyStop);
  const wsConnected = useJarvisStore((s) => s.wsConnected);
  const coreState = useJarvisStore((s) => s.coreState);
  const hudViewMode = useJarvisStore((s) => s.hudViewMode);
  const setHudViewMode = useJarvisStore((s) => s.setHudViewMode);
  const notifications = useJarvisStore((s) => s.notifications);
  const dismissNotification = useJarvisStore((s) => s.dismissNotification);

  const [now, setNow] = useState(() => new Date());
  const [searchQuery, setSearchQuery] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);

  const isSynthActive = coreState === 'speaking';

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const dateLabel = now.toLocaleDateString('en-US', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const timeLabel = now.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = searchQuery.trim();
    if (!raw) return;
    const lower = raw.toLowerCase();

    const matchedNav = SCREEN_KEYWORDS.find((entry) =>
      entry.keywords.some((kw) => lower === kw || lower.startsWith(`open ${kw}`)),
    );

    if (matchedNav) {
      playStarkCue('nav');
      setActiveScreen(matchedNav.screen);
      setSearchQuery('');
      return;
    }

    if (onQuickCommand && !emergencyStop) {
      playStarkCue('activate');
      setSearchQuery('');
      void onQuickCommand(raw);
    }
  };

  const operatorName = user.displayName?.split(' ')[0] || user.email?.split('@')[0] || 'Operator';

  return (
    <header
      className={`relative sticky top-0 z-30 flex flex-wrap items-center justify-between gap-4 px-5 md:px-6 py-3 border-b bg-[#020813]/95 backdrop-blur-sm transition-all ${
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

      {/* Zone 1: System Status Readout + Safety Gate */}
      <div className="flex items-center gap-3 min-w-0">
        <span className="lg:hidden font-display text-sm font-bold tracking-[0.2em] text-cyan-300 whitespace-nowrap shrink-0">
          JARVIS
        </span>

        <div className="hidden sm:flex items-center gap-2.5 px-3 py-1.5 rounded-lg border border-cyan-500/25 bg-[#040D1C]">
          <span className="text-[11px] uppercase tracking-wider text-slate-400 whitespace-nowrap">
            System Status
          </span>
          <span
            className={`text-xs font-mono font-semibold uppercase whitespace-nowrap ${
              emergencyStop
                ? 'text-red-400'
                : wsConnected
                  ? 'text-emerald-400'
                  : 'text-amber-300'
            }`}
          >
            {emergencyStop ? 'Halted' : wsConnected ? 'Optimal' : 'Syncing'}
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleEmergencyStop}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
            emergencyStop
              ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
              : 'bg-red-500/10 text-red-300 border border-red-500/35 hover:bg-red-500/20'
          }`}
        >
          {emergencyStop ? (
            <>
              <Play className="w-3.5 h-3.5" />
              Resume
            </>
          ) : (
            <>
              <OctagonAlert className="w-3.5 h-3.5" />
              Emergency Stop
            </>
          )}
        </button>
      </div>

      {/* Zone 2: Live Date & Glowing Digital Clock */}
      <div className="hidden xl:flex flex-col items-center justify-center text-center leading-tight">
        <div className="text-[11px] text-slate-400 tracking-wide">{dateLabel}</div>
        <div className="font-display text-lg font-bold tracking-wider text-cyan-300 tabular-nums drop-shadow-[0_0_10px_rgba(34,211,238,0.45)]">
          {timeLabel}
        </div>
      </div>

      {/* Zone 3: Quick Search/Directive + HUD Utilities + Operator */}
      <div className="flex items-center gap-2.5 shrink-0 ml-auto xl:ml-0">
        <form onSubmit={handleSearchSubmit} className="hidden md:block relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search or run directive..."
            aria-label="Search modules or run quick directive"
            className="w-48 lg:w-56 bg-[#030B18] border border-cyan-500/25 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
          />
        </form>

        <button
          type="button"
          onClick={() => {
            const next = hudViewMode === 'wireframe' ? 'holographic' : 'wireframe';
            setHudViewMode(next);
            playStarkCue(next === 'wireframe' ? 'mode_wireframe' : 'mode_holographic');
          }}
          title={
            hudViewMode === 'wireframe'
              ? 'Switch to Holographic Scanlines'
              : 'Switch to Wireframe Grid'
          }
          aria-label="Toggle HUD display mode"
          className="p-2 rounded-lg border border-cyan-500/20 bg-[#030B18] text-slate-300 hover:text-cyan-200 hover:border-cyan-400/45 transition-colors"
        >
          {hudViewMode === 'wireframe' ? (
            <ScanLine className="w-4 h-4 text-cyan-300" />
          ) : (
            <Grid3x3 className="w-4 h-4 text-cyan-300" />
          )}
        </button>

        {/* Notifications Popover Trigger */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              playStarkCue('nav');
              setNotifOpen((prev) => !prev);
            }}
            aria-label="System notifications"
            className="relative p-2 rounded-lg border border-cyan-500/20 bg-[#030B18] text-slate-300 hover:text-cyan-200 hover:border-cyan-400/45 transition-colors"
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

        <button
          type="button"
          onClick={() => {
            playStarkCue('nav');
            setActiveScreen('settings');
          }}
          aria-label="Open System Settings"
          className={`p-2 rounded-lg border bg-[#030B18] transition-colors ${
            activeScreen === 'settings'
              ? 'border-cyan-400/60 text-cyan-200'
              : 'border-cyan-500/20 text-slate-300 hover:text-cyan-200 hover:border-cyan-400/45'
          }`}
        >
          <Settings className="w-4 h-4" />
        </button>

        {/* Operator Identity + Sign Out */}
        <div className="hidden sm:flex items-center gap-2 pl-2 border-l border-cyan-500/20">
          <UserCircle2 className="w-4 h-4 text-cyan-300 shrink-0" />
          <div className="leading-tight">
            <div className="text-xs font-medium text-slate-100 whitespace-nowrap max-w-[110px] truncate">
              {operatorName}
            </div>
            <div className="text-[10px] text-slate-400 whitespace-nowrap">Commander</div>
          </div>
        </div>

        <button
          type="button"
          onClick={onSignOut}
          title={user.email || 'Sign out'}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-300 border border-slate-800 rounded-lg hover:bg-slate-800/70 transition-colors whitespace-nowrap shrink-0"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Sign Out</span>
        </button>
      </div>
    </header>
  );
}
