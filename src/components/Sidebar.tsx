import {
  Bot,
  Brain,
  CheckSquare,
  ChevronRight,
  Database,
  Globe,
  LayoutDashboard,
  MessageSquare,
  Mic,
  Plug,
  Radio,
  Settings,
  TrendingUp,
  Volume2,
  VolumeX,
  Workflow,
  Zap,
} from 'lucide-react';
import { AiLaunchesSidebarWindow } from './AiLaunchesSidebarWindow';
import { playStarkCue } from '../lib/starkSound';
import { useJarvisStore } from '../store/useJarvisStore';
import type { NavScreen } from '../types/jarvis';

interface SidebarProps {
  openTasksCount?: number;
  conversationsCount?: number;
  knowledgeCount?: number;
  memoriesCount?: number;
}

interface NavItem {
  id: NavScreen;
  label: string;
  icon: typeof LayoutDashboard;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Command Center', icon: LayoutDashboard },
  { id: 'markets', label: 'Markets & Crypto', icon: TrendingUp },
  { id: 'live_feed', label: 'Live Feed', icon: Radio },
  { id: 'voice', label: 'AI Core & Voice', icon: Mic },
  { id: 'agents', label: 'Agents', icon: Bot },
  { id: 'tasks', label: 'Tasks', icon: CheckSquare },
  { id: 'research', label: 'Research', icon: Globe },
  { id: 'memory', label: 'Memory', icon: Brain },
  { id: 'chat', label: 'Conversations', icon: MessageSquare },
  { id: 'knowledge', label: 'Knowledge Base', icon: Database },
  { id: 'integrations', label: 'Tools & Workspace', icon: Plug },
  { id: 'automation', label: 'Workflows', icon: Workflow },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const SIDEBAR_WAVE_BARS = [
  0.22, 0.36, 0.54, 0.38, 0.72, 0.92, 0.68, 0.44, 0.84, 1.0, 0.78, 0.52, 0.88, 0.62, 0.42, 0.58,
  0.34, 0.24,
];

export function Sidebar({
  openTasksCount = 0,
  conversationsCount = 0,
  knowledgeCount = 0,
  memoriesCount = 0,
}: SidebarProps) {
  const activeScreen = useJarvisStore((s) => s.activeScreen);
  const setActiveScreen = useJarvisStore((s) => s.setActiveScreen);
  const coreState = useJarvisStore((s) => s.coreState);
  const emergencyStop = useJarvisStore((s) => s.emergencyStop);
  const audioCuesEnabled = useJarvisStore((s) => s.audioCuesEnabled);
  const toggleAudioCues = useJarvisStore((s) => s.toggleAudioCues);
  const hudNeonPulse = useJarvisStore((s) => s.hudNeonPulse);
  const toggleHudNeonPulse = useJarvisStore((s) => s.toggleHudNeonPulse);
  const wakeEnabled = useJarvisStore((s) => s.wakeEnabled);
  const setWakeEnabled = useJarvisStore((s) => s.setWakeEnabled);
  const audioBands = useJarvisStore((s) => s.audioBands);
  const audioLevel = useJarvisStore((s) => s.audioLevel);

  const countForScreen = (id: NavScreen): number | null => {
    if (id === 'tasks' && openTasksCount > 0) return openTasksCount;
    if (id === 'chat' && conversationsCount > 0) return conversationsCount;
    if (id === 'knowledge' && knowledgeCount > 0) return knowledgeCount;
    if (id === 'memory' && memoriesCount > 0) return memoriesCount;
    if (id === 'agents') return 10;
    return null;
  };

  const isVoiceLive = coreState === 'speaking' || coreState === 'listening' || audioLevel > 0.015;

  return (
    <aside className="relative z-20 w-64 shrink-0 hidden lg:flex flex-col border-r border-cyan-500/20 bg-[#020813]/95 h-screen sticky top-0">
      {/* Brand Emblem Header */}
      <div className="px-4 py-4 border-b border-cyan-500/15 flex items-center gap-3">
        <div
          className="w-10 h-10 rounded-full border border-cyan-400/50 bg-[#031022] flex items-center justify-center shrink-0 shadow-[0_0_16px_rgba(34,211,238,0.28)]"
          aria-hidden="true"
        >
          <svg className="w-6 h-6" viewBox="0 0 32 32" fill="none">
            <circle cx="16" cy="16" r="12" stroke="#22d3ee" strokeWidth="1.2" strokeDasharray="4 2" />
            <circle cx="16" cy="16" r="7.5" stroke="#fbbf24" strokeWidth="1.2" />
            <circle cx="16" cy="16" r="3" fill="#67e8f9" />
          </svg>
        </div>
        <div className="min-w-0">
          <div className="font-display text-lg font-bold tracking-[0.22em] text-cyan-200 whitespace-nowrap">
            JARVIS
          </div>
          <div className="text-[10px] tracking-[0.18em] text-cyan-400/80 uppercase whitespace-nowrap">
            Command Center
          </div>
        </div>
      </div>

      {/* Primary Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5" aria-label="Main navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeScreen === item.id;
          const badge = countForScreen(item.id);

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                playStarkCue('nav');
                setActiveScreen(item.id);
              }}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-cyan-500/15 text-cyan-100 border border-cyan-400/40 shadow-[inset_0_0_14px_rgba(34,211,238,0.14)]'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-cyan-500/5 border border-transparent'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-cyan-300' : 'text-slate-400'}`} />
                <span className="truncate">{item.label}</span>
              </span>
              {badge !== null && (
                <span
                  className={`text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded shrink-0 ${
                    active
                      ? 'bg-cyan-400/20 text-cyan-200'
                      : 'bg-slate-900/90 text-cyan-300/85 border border-cyan-500/20'
                  }`}
                >
                  {badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Sidebar AI Product Launches & Voice Status Modules */}
      <div className="p-3 border-t border-cyan-500/15 space-y-2.5">
        <AiLaunchesSidebarWindow
          variant="embedded"
          onAnalyzeLaunch={() => {
            setActiveScreen('chat');
          }}
        />
        <div className="hud-panel rounded-xl p-3.5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold tracking-wider uppercase text-cyan-200">
              Voice Status
            </span>
            <button
              type="button"
              onClick={() => {
                playStarkCue('nav');
                setActiveScreen('voice');
              }}
              aria-label="Open Voice Assistant"
              className="text-slate-400 hover:text-cyan-300 transition-colors p-0.5"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Live Acoustic Waveform Strip */}
          <div
            className="flex items-center justify-center gap-[3px] h-7 px-1"
            aria-hidden="true"
          >
            {SIDEBAR_WAVE_BARS.map((weight, idx) => {
              const band = audioBands[idx % audioBands.length] ?? 0;
              const hPct = isVoiceLive
                ? Math.max(18, Math.min(100, Math.round(band * 100 * weight)))
                : Math.round(weight * 48);
              return (
                <span
                  key={idx}
                  className={`w-[3px] rounded-xs transition-[height,background-color] duration-100 ${
                    isVoiceLive
                      ? band > 0.62
                        ? 'bg-amber-400'
                        : 'bg-cyan-300'
                      : wakeEnabled
                        ? 'bg-cyan-400/75'
                        : 'bg-cyan-500/35'
                  }`}
                  style={{ height: `${hPct}%` }}
                />
              );
            })}
          </div>

          {/* Circular Voice Orb Trigger */}
          <div className="flex flex-col items-center gap-2 pt-0.5">
            <div className="text-[11px] font-mono text-slate-300">
              {emergencyStop
                ? 'System Halted'
                : coreState === 'speaking'
                  ? 'Speaking...'
                  : coreState === 'listening' || wakeEnabled
                    ? 'Listening...'
                    : 'Voice Standby'}
            </div>

            <button
              type="button"
              disabled={emergencyStop}
              onClick={() => {
                playStarkCue('activate');
                setActiveScreen('voice');
              }}
              title="Open Voice Assistant"
              className={`relative w-14 h-14 rounded-full flex items-center justify-center border transition-all disabled:opacity-45 ${
                isVoiceLive || wakeEnabled
                  ? 'border-cyan-300/80 bg-cyan-500/20 shadow-[0_0_24px_rgba(34,211,238,0.55)]'
                  : 'border-cyan-400/45 bg-[#041427] hover:border-cyan-300/75 shadow-[0_0_16px_rgba(34,211,238,0.25)]'
              }`}
            >
              <span
                aria-hidden="true"
                className="absolute inset-1 rounded-full border border-cyan-400/30"
              />
              <Mic className="w-5 h-5 text-cyan-200 relative z-10" />
            </button>

            <button
              type="button"
              disabled={emergencyStop}
              onClick={() => {
                playStarkCue(wakeEnabled ? 'nav' : 'activate');
                setWakeEnabled(!wakeEnabled);
              }}
              className="text-[11px] text-slate-400 hover:text-cyan-300 transition-colors disabled:opacity-45"
            >
              {wakeEnabled ? 'Voice Wake Armed' : 'Tap to Arm Wake'}
            </button>
          </div>
        </div>

        {/* Focus Mode & Audio Cue Controls */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            aria-pressed={hudNeonPulse}
            onClick={() => {
              const next = !hudNeonPulse;
              toggleHudNeonPulse();
              playStarkCue(next ? 'activate' : 'nav');
            }}
            className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              hudNeonPulse
                ? 'bg-cyan-500/20 border-cyan-400/55 text-cyan-100'
                : 'border-cyan-500/20 bg-[#030A17] text-slate-300 hover:border-cyan-400/40 hover:text-cyan-200'
            }`}
          >
            <Zap className={`w-3.5 h-3.5 ${hudNeonPulse ? 'text-amber-300' : 'text-cyan-400'}`} />
            Focus Mode
          </button>

          <button
            type="button"
            aria-pressed={audioCuesEnabled}
            onClick={() => {
              const next = !audioCuesEnabled;
              toggleAudioCues();
              if (next) playStarkCue('confirm');
            }}
            className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              audioCuesEnabled
                ? 'border-cyan-500/25 bg-[#030A17] text-slate-300 hover:border-cyan-400/45 hover:text-cyan-200'
                : 'border-slate-800 bg-[#02060D] text-slate-500 hover:text-slate-300'
            }`}
          >
            {audioCuesEnabled ? (
              <Volume2 className="w-3.5 h-3.5 text-cyan-400" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 text-slate-500" />
            )}
            {audioCuesEnabled ? 'Audio On' : 'Muted'}
          </button>
        </div>
      </div>
    </aside>
  );
}
