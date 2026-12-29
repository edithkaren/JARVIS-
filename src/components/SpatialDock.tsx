import {
  Bot,
  Brain,
  CheckSquare,
  Database,
  Globe,
  Globe2,
  Grid3x3,
  LayoutDashboard,
  Menu,
  MessageSquare,
  Mic,
  Plug,
  Radio,
  ScanLine,
  Settings,
  Shield,
  TrendingUp,
  Volume2,
  VolumeX,
  Workflow,
  X,
  Zap,
} from 'lucide-react';
import { useState } from 'react';
import { playStarkCue } from '../lib/starkSound';
import { useJarvisStore } from '../store/useJarvisStore';
import type { NavScreen } from '../types/jarvis';

interface SpatialDockProps {
  openTasksCount?: number;
  conversationsCount?: number;
  knowledgeCount?: number;
  memoriesCount?: number;
}

interface DockItem {
  id: NavScreen;
  label: string;
  icon: typeof LayoutDashboard;
}

const CORE_WINDOWS: DockItem[] = [
  { id: 'dashboard', label: 'Center Core', icon: LayoutDashboard },
  { id: 'world_monitor', label: 'World Radar', icon: Globe2 },
  { id: 'markets', label: 'Markets', icon: TrendingUp },
  { id: 'suit_lab', label: 'Suit Lab', icon: Shield },
  { id: 'live_feed', label: 'Live Feed', icon: Radio },
];

const WORK_WINDOWS: DockItem[] = [
  { id: 'tasks', label: 'Tasks', icon: CheckSquare },
  { id: 'agents', label: 'Agents', icon: Bot },
  { id: 'automation', label: 'Workflows', icon: Workflow },
  { id: 'research', label: 'Research', icon: Globe },
];

const INTEL_WINDOWS: DockItem[] = [
  { id: 'voice', label: 'Voice', icon: Mic },
  { id: 'memory', label: 'Memory', icon: Brain },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'knowledge', label: 'Docs', icon: Database },
  { id: 'integrations', label: 'Workspace', icon: Plug },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function SpatialDock({
  openTasksCount = 0,
  conversationsCount = 0,
  knowledgeCount = 0,
  memoriesCount = 0,
}: SpatialDockProps) {
  const activeScreen = useJarvisStore((s) => s.activeScreen);
  const setActiveScreen = useJarvisStore((s) => s.setActiveScreen);
  const hudViewMode = useJarvisStore((s) => s.hudViewMode);
  const setHudViewMode = useJarvisStore((s) => s.setHudViewMode);
  const hudNeonPulse = useJarvisStore((s) => s.hudNeonPulse);
  const toggleHudNeonPulse = useJarvisStore((s) => s.toggleHudNeonPulse);
  const audioCuesEnabled = useJarvisStore((s) => s.audioCuesEnabled);
  const toggleAudioCues = useJarvisStore((s) => s.toggleAudioCues);
  const radarAlertHistory = useJarvisStore((s) => s.radarAlertHistory);
  const unreadRadarAlerts = radarAlertHistory.filter((h) => !h.acknowledged).length;
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const countForScreen = (id: NavScreen): number | null => {
    if (id === 'tasks' && openTasksCount > 0) return openTasksCount;
    if (id === 'chat' && conversationsCount > 0) return conversationsCount;
    if (id === 'knowledge' && knowledgeCount > 0) return knowledgeCount;
    if (id === 'memory' && memoriesCount > 0) return memoriesCount;
    if ((id === 'world_monitor' || id === 'automation') && unreadRadarAlerts > 0) {
      return unreadRadarAlerts;
    }
    return null;
  };

  const renderGroup = (items: DockItem[]) =>
    items.map((item) => {
      const Icon = item.icon;
      const active = activeScreen === item.id;
      const count = countForScreen(item.id);
      return (
        <button
          key={item.id}
          type="button"
          onClick={() => {
            playStarkCue('nav');
            setActiveScreen(item.id);
          }}
          title={item.label}
          className={`relative flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            active
              ? 'bg-cyan-500/20 text-cyan-100 border border-cyan-400/45 shadow-[0_0_16px_rgba(34,211,238,0.25)]'
              : 'text-slate-400 hover:text-slate-100 hover:bg-cyan-500/10 border border-transparent'
          }`}
        >
          <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-cyan-300' : 'text-slate-400'}`} />
          <span className="hidden xl:inline">{item.label}</span>
          {count !== null && (
            <span className="text-[10px] font-mono tabular-nums text-cyan-300/90">
              {count}
            </span>
          )}
        </button>
      );
    });

  const ALL_MOBILE_ITEMS: DockItem[] = [...CORE_WINDOWS, ...WORK_WINDOWS, ...INTEL_WINDOWS];
  const PRIMARY_MOBILE_ITEMS: DockItem[] = [
    { id: 'dashboard', label: 'Core', icon: LayoutDashboard },
    { id: 'world_monitor', label: 'Radar', icon: Globe2 },
    { id: 'chat', label: 'Chat', icon: MessageSquare },
    { id: 'voice', label: 'Voice', icon: Mic },
  ];

  return (
    <>
      {/* Desktop Floating Spatial OS Dock */}
      <div className="hidden lg:flex justify-center sticky bottom-11 z-30 px-4 pointer-events-none">
        <nav
          aria-label="Spatial OS Dock"
          className="pointer-events-auto inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-2xl border border-cyan-400/30 bg-[#030A17]/92 backdrop-blur-md shadow-[0_14px_38px_-10px_rgba(2,6,13,0.95),0_0_24px_-8px_rgba(34,211,238,0.38)] max-w-full overflow-x-auto"
        >
          <div className="flex items-center gap-1">{renderGroup(CORE_WINDOWS)}</div>
          <div className="h-5 w-px bg-cyan-500/20 shrink-0" aria-hidden="true" />
          <div className="flex items-center gap-1">{renderGroup(WORK_WINDOWS)}</div>
          <div className="h-5 w-px bg-cyan-500/20 shrink-0" aria-hidden="true" />
          <div className="flex items-center gap-1">{renderGroup(INTEL_WINDOWS)}</div>
          <div className="h-5 w-px bg-cyan-500/20 shrink-0" aria-hidden="true" />

          {/* Integrated HUD Visual & Audio Controls */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              aria-pressed={hudViewMode === 'wireframe'}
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
              className="p-1.5 rounded-lg border border-cyan-500/20 bg-[#02060D] text-slate-300 hover:text-cyan-200 hover:border-cyan-400/50 transition-colors shrink-0"
            >
              {hudViewMode === 'wireframe' ? (
                <ScanLine className="w-3.5 h-3.5 text-cyan-300" />
              ) : (
                <Grid3x3 className="w-3.5 h-3.5 text-cyan-300" />
              )}
            </button>

            <button
              type="button"
              aria-pressed={hudNeonPulse}
              onClick={() => {
                const next = !hudNeonPulse;
                toggleHudNeonPulse();
                playStarkCue(next ? 'activate' : 'nav');
              }}
              title="Toggle High-Contrast Neon Focus"
              className={`p-1.5 rounded-lg border transition-colors shrink-0 ${
                hudNeonPulse
                  ? 'border-amber-400/60 bg-amber-500/15 text-amber-300'
                  : 'border-cyan-500/20 bg-[#02060D] text-slate-400 hover:text-cyan-200'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              aria-pressed={audioCuesEnabled}
              onClick={() => {
                const next = !audioCuesEnabled;
                toggleAudioCues();
                if (next) playStarkCue('confirm');
              }}
              title={audioCuesEnabled ? 'Mute UI Audio Cues' : 'Enable UI Audio Cues'}
              className="p-1.5 rounded-lg border border-cyan-500/20 bg-[#02060D] text-slate-400 hover:text-cyan-200 transition-colors shrink-0"
            >
              {audioCuesEnabled ? (
                <Volume2 className="w-3.5 h-3.5 text-cyan-300" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 text-slate-500" />
              )}
            </button>
          </div>
        </nav>
      </div>

      {/* Mobile / Tablet Slide-Up Navigation Drawer */}
      {mobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-[#010409]/75 backdrop-blur-sm flex items-end"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="w-full rounded-t-2xl border-t border-cyan-400/35 bg-[#030A17] p-4 pb-6 space-y-4 max-h-[82vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-display font-semibold uppercase tracking-wider text-cyan-200">
                All Modules
              </span>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg border border-cyan-500/25 text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {ALL_MOBILE_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeScreen === item.id;
                const count = countForScreen(item.id);
                return (
                  <button
                    key={`mob-drawer-${item.id}`}
                    type="button"
                    onClick={() => {
                      playStarkCue('nav');
                      setActiveScreen(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`relative flex flex-col items-center gap-1.5 p-2.5 rounded-xl border text-[11px] font-medium transition-colors ${
                      active
                        ? 'border-cyan-400/55 bg-cyan-500/20 text-cyan-100'
                        : 'border-cyan-500/15 bg-[#02060D] text-slate-300 hover:border-cyan-400/35'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span className="truncate max-w-full">{item.label}</span>
                    {count !== null && (
                      <span className="absolute top-1.5 right-1.5 min-w-[16px] px-1 rounded-full bg-amber-500/25 border border-amber-400/50 text-[9px] font-mono text-amber-200 text-center">
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-cyan-500/15 text-xs">
              <button
                type="button"
                onClick={() => {
                  const next = hudViewMode === 'wireframe' ? 'holographic' : 'wireframe';
                  setHudViewMode(next);
                  playStarkCue(next === 'wireframe' ? 'mode_wireframe' : 'mode_holographic');
                }}
                className="flex-1 py-2 rounded-lg border border-cyan-500/20 bg-[#02060D] text-slate-200"
              >
                {hudViewMode === 'wireframe' ? 'Wireframe' : 'Holographic'}
              </button>
              <button
                type="button"
                onClick={() => {
                  toggleAudioCues();
                }}
                className="flex-1 py-2 rounded-lg border border-cyan-500/20 bg-[#02060D] text-slate-200"
              >
                {audioCuesEnabled ? 'Audio On' : 'Audio Muted'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile / Tablet Compact Fixed Bottom Navigation Bar */}
      <nav
        aria-label="Mobile Navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-cyan-500/25 bg-[#030A17]/95 backdrop-blur-md px-2 py-1.5 grid grid-cols-5 gap-1"
      >
        {PRIMARY_MOBILE_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeScreen === item.id;
          const count = countForScreen(item.id);
          return (
            <button
              key={`mob-bar-${item.id}`}
              type="button"
              onClick={() => {
                playStarkCue('nav');
                setActiveScreen(item.id);
              }}
              className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-lg text-[10px] font-medium transition-colors ${
                active ? 'text-cyan-200 bg-cyan-500/18' : 'text-slate-400'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
              {count !== null && (
                <span className="absolute top-0.5 right-2.5 min-w-[14px] px-1 rounded-full bg-rose-500/90 text-[9px] font-mono text-white text-center leading-tight">
                  {count}
                </span>
              )}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => {
            playStarkCue('nav');
            setMobileMenuOpen(true);
          }}
          className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-lg text-[10px] font-medium transition-colors ${
            mobileMenuOpen ? 'text-cyan-200 bg-cyan-500/18' : 'text-slate-400'
          }`}
        >
          <Menu className="w-4 h-4" />
          <span>More</span>
          {unreadRadarAlerts > 0 && (
            <span className="absolute top-1 right-3.5 w-2 h-2 rounded-full bg-rose-400" />
          )}
        </button>
      </nav>
    </>
  );
}
