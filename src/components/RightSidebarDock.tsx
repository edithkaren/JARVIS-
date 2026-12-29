import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Rocket, Shield, X } from 'lucide-react';
import { playStarkCue } from '../lib/starkSound';
import { AiLaunchesSidebarWindow } from './AiLaunchesSidebarWindow';
import { IronManSuitSidebarWindow } from './IronManSuitSidebarWindow';

type RightDockTab = 'suit' | 'launches';

const DOCK_OPEN_KEY = 'jarvis_right_dock_open_v2';
const DOCK_TAB_KEY = 'jarvis_right_dock_tab_v2';

interface RightSidebarDockProps {
  onAnalyzeLaunch?: (prompt: string) => void;
  onCreateBuildTask?: (title: string, description: string) => Promise<void>;
  onOpenSuitLabWindow?: () => void;
}

export function RightSidebarDock({
  onAnalyzeLaunch,
  onCreateBuildTask,
  onOpenSuitLabWindow,
}: RightSidebarDockProps) {
  const [open, setOpen] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(DOCK_OPEN_KEY);
      if (saved === '0') return false;
    } catch {
      // ignore
    }
    return true;
  });

  const [tab, setTab] = useState<RightDockTab>(() => {
    try {
      const saved = window.localStorage.getItem(DOCK_TAB_KEY);
      if (saved === 'launches' || saved === 'suit') return saved;
    } catch {
      // ignore
    }
    return 'suit';
  });

  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(DOCK_OPEN_KEY, open ? '1' : '0');
    } catch {
      // ignore
    }
  }, [open]);

  useEffect(() => {
    try {
      window.localStorage.setItem(DOCK_TAB_KEY, tab);
    } catch {
      // ignore
    }
  }, [tab]);

  const dockContent = (isDrawer: boolean) => (
    <div className="flex flex-col h-full min-h-0">
      {/* Unified Dock Switcher Header */}
      <div className="px-2.5 py-2 border-b border-cyan-500/20 bg-[#020813] flex items-center justify-between gap-1.5 shrink-0">
        <div
          role="tablist"
          aria-label="Side window modules"
          className="flex-1 grid grid-cols-2 gap-1 p-0.5 rounded-md bg-[#030A17] border border-cyan-500/20"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'suit'}
            onClick={() => {
              playStarkCue('nav');
              setTab('suit');
            }}
            className={`inline-flex items-center justify-center gap-1 px-2 py-1 rounded text-[10px] font-display font-semibold tracking-wider uppercase transition-colors whitespace-nowrap ${
              tab === 'suit'
                ? 'bg-teal-500/20 text-teal-200'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Shield className="w-3 h-3 shrink-0" />
            Suit Lab
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={tab === 'launches'}
            onClick={() => {
              playStarkCue('nav');
              setTab('launches');
            }}
            className={`inline-flex items-center justify-center gap-1 px-2 py-1 rounded text-[10px] font-display font-semibold tracking-wider uppercase transition-colors whitespace-nowrap ${
              tab === 'launches'
                ? 'bg-cyan-500/20 text-cyan-200'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Rocket className="w-3 h-3 shrink-0 text-amber-400" />
            AI Feed
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            playStarkCue('nav');
            if (isDrawer) setMobileOpen(false);
            else setOpen(false);
          }}
          title="Collapse side window"
          aria-label="Collapse side window"
          className="p-1.5 rounded-md border border-cyan-500/20 bg-[#030A17] text-slate-300 hover:text-cyan-200 hover:border-cyan-400/45 transition-colors shrink-0"
        >
          {isDrawer ? <X className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* Active Side Window Module */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {tab === 'suit' ? (
          <IronManSuitSidebarWindow
            onAskJarvis={(prompt) => {
              if (isDrawer) setMobileOpen(false);
              onAnalyzeLaunch?.(prompt);
            }}
            onCreateBuildTask={onCreateBuildTask}
            onOpenLabWindow={
              onOpenSuitLabWindow
                ? () => {
                    if (isDrawer) setMobileOpen(false);
                    onOpenSuitLabWindow();
                  }
                : undefined
            }
          />
        ) : (
          <AiLaunchesSidebarWindow
            variant="panel"
            onAnalyzeLaunch={(prompt) => {
              if (isDrawer) setMobileOpen(false);
              onAnalyzeLaunch?.(prompt);
            }}
          />
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Docked Right-Edge Rail (xl+) */}
      <aside
        aria-label="Side Window Rail"
        className={`hidden xl:flex shrink-0 flex-col border-l border-[#4D7F8E]/40 bg-[#030C12]/96 backdrop-blur-md transition-[width] duration-200 h-[calc(100vh-53px)] sticky top-[53px] z-20 ${
          open ? (tab === 'suit' ? 'w-[364px]' : 'w-72') : 'w-11'
        }`}
      >
        {open ? (
          dockContent(false)
        ) : (
          <div className="h-full w-full flex flex-col items-center pt-3 gap-4">
            <button
              type="button"
              onClick={() => {
                playStarkCue('nav');
                setTab('suit');
                setOpen(true);
              }}
              title="Open MK-I Suit Lab"
              aria-label="Open MK-I Suit Lab"
              className="flex flex-col items-center gap-2 py-2 px-1 rounded-md text-teal-300 hover:bg-teal-500/10 transition-colors"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <Shield className="w-4 h-4" />
              <span
                className="text-[10px] font-display font-semibold tracking-[0.2em] uppercase text-teal-200/90 whitespace-nowrap"
                style={{ writingMode: 'vertical-rl' }}
              >
                Suit Lab
              </span>
            </button>

            <div className="w-5 h-px bg-cyan-500/20" />

            <button
              type="button"
              onClick={() => {
                playStarkCue('nav');
                setTab('launches');
                setOpen(true);
              }}
              title="Open AI Launches feed"
              aria-label="Open AI Launches feed"
              className="flex flex-col items-center gap-2 py-2 px-1 rounded-md text-amber-400 hover:bg-cyan-500/10 transition-colors"
            >
              <Rocket className="w-4 h-4" />
              <span
                className="text-[10px] font-display font-semibold tracking-[0.2em] uppercase text-slate-300 whitespace-nowrap"
                style={{ writingMode: 'vertical-rl' }}
              >
                AI Feed
              </span>
            </button>
          </div>
        )}
      </aside>

      {/* Compact Right-Edge Trigger for < xl Viewports */}
      {!mobileOpen && (
        <button
          type="button"
          onClick={() => {
            playStarkCue('nav');
            setTab('suit');
            setMobileOpen(true);
          }}
          aria-label="Open Suit Lab side window"
          className="xl:hidden fixed right-0 top-1/2 -translate-y-1/2 z-30 flex flex-col items-center gap-1.5 px-1.5 py-3 rounded-l-lg border border-r-0 border-teal-500/40 bg-[#020A0E]/92 backdrop-blur-md text-teal-200 shadow-lg hover:bg-teal-500/15 transition-colors"
        >
          <Shield className="w-4 h-4 text-teal-300" />
          <span
            className="text-[9px] font-display font-semibold tracking-[0.18em] uppercase whitespace-nowrap"
            style={{ writingMode: 'vertical-rl' }}
          >
            Suit Lab
          </span>
        </button>
      )}

      {/* Slide-Over Side Window Drawer (< xl) */}
      {mobileOpen && (
        <div className="xl:hidden fixed inset-0 z-50 flex justify-end">
          <button
            type="button"
            aria-label="Close side window overlay"
            onClick={() => setMobileOpen(false)}
            className="flex-1 bg-slate-950/60 backdrop-blur-[2px]"
          />
          <aside
            aria-label="Suit Lab Side Window Drawer"
            className="w-[364px] max-w-[94vw] h-full border-l border-[#4D7F8E]/45 bg-[#030C12] shadow-2xl flex flex-col"
          >
            {dockContent(true)}
          </aside>
        </div>
      )}
    </>
  );
}
