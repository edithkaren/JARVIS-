import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  ClipboardPlus,
  Cpu,
  Flame,
  Layers,
  Navigation,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  SkipForward,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  DEFAULT_SUIT_UPGRADES,
  getActiveSubsystems,
  getSelectedUpgradeOptions,
  getSubsystemBomTotal,
  getSuitSummaryMetrics,
  normalizeSuitUpgrades,
  SUIT_SUBSYSTEMS,
  SUIT_UPGRADE_SLOTS,
  type SuitBuildMode,
  type SuitBuildStep,
  type SuitSubsystemId,
  type SuitUpgradeConfig,
  type SuitUpgradeSlotId,
} from '../../data/ironManSuitBlueprint';
import { playStarkCue } from '../../lib/starkSound';
import {
  FRONT_HOTSPOTS,
  MarkPanelFrame,
  MetaDataRadialSvg,
  PeriodicElementsGrid,
  PROFILE_HOTSPOTS,
  StackedSetBars,
  SUIT_ELEMENTS,
  SUIT_FINISH_FILTERS,
  SUIT_RENDER_ASSETS,
  type SuitFinishPreset,
} from '../suitlab/MarkIVDiagrams';

type MainViewportId = 'xray' | 'stress' | 'core' | 'diag' | 'profile' | 'matrix';

interface CustomStep extends SuitBuildStep {
  subsystemId: SuitSubsystemId;
}

interface StoredSuitProgress {
  mode: SuitBuildMode;
  checkedIds: string[];
  customSteps: CustomStep[];
  upgrades: SuitUpgradeConfig;
}

const SUIT_STORAGE_KEY = 'jarvis_ironman_suit_progress_v1';

function loadSuitProgress(): StoredSuitProgress {
  try {
    const raw = window.localStorage.getItem(SUIT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredSuitProgress>;
      return {
        mode: parsed.mode === 'flight_rig' ? 'flight_rig' : 'ground_exo',
        checkedIds: Array.isArray(parsed.checkedIds)
          ? parsed.checkedIds.filter((id): id is string => typeof id === 'string')
          : [],
        customSteps: Array.isArray(parsed.customSteps)
          ? parsed.customSteps.filter(
              (s): s is CustomStep =>
                Boolean(s) &&
                typeof s.id === 'string' &&
                typeof s.label === 'string' &&
                typeof s.subsystemId === 'string',
            )
          : [],
        upgrades: normalizeSuitUpgrades(parsed.upgrades),
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    mode: 'ground_exo',
    checkedIds: [],
    customSteps: [],
    upgrades: { ...DEFAULT_SUIT_UPGRADES },
  };
}

function formatUsd(val: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(val);
}

const VIEWPORT_PLATES: Array<{
  id: MainViewportId;
  code: string;
  label: string;
  src: string;
  accent: 'slate' | 'rose' | 'sage' | 'amber';
}> = [
  { id: 'xray', code: 'TEST 10 A.', label: 'Front X-Ray', src: SUIT_RENDER_ASSETS.frontXray, accent: 'slate' },
  { id: 'stress', code: 'TEST 15 A.', label: 'Stress Scan', src: SUIT_RENDER_ASSETS.frontStress, accent: 'rose' },
  { id: 'core', code: 'TEST 45 A.', label: 'Arc Core', src: SUIT_RENDER_ASSETS.coreCutaway, accent: 'amber' },
  { id: 'diag', code: 'TEST 85 A.', label: 'Exploded Bus', src: SUIT_RENDER_ASSETS.chestDiag, accent: 'slate' },
  { id: 'profile', code: 'TEST 18 A.', label: 'Side Profile', src: SUIT_RENDER_ASSETS.profileSide, accent: 'slate' },
  { id: 'matrix', code: 'TEST 14 A.', label: 'Calib Grid', src: SUIT_RENDER_ASSETS.frontMatrix, accent: 'sage' },
];

interface SuitLabViewProps {
  onAskJarvis?: (prompt: string) => void;
  onCreateBuildTask?: (title: string, description: string) => Promise<void>;
}

export function SuitLabView({ onAskJarvis, onCreateBuildTask }: SuitLabViewProps) {
  const [progress, setProgress] = useState<StoredSuitProgress>(() => loadSuitProgress());
  const [selectedId, setSelectedId] = useState<SuitSubsystemId>('core');
  const [viewport, setViewport] = useState<MainViewportId>('xray');
  const [finish, setFinish] = useState<SuitFinishPreset>('hud_xray');
  const [selectedElement, setSelectedElement] = useState<string | null>('Ti');
  const [controlTab, setControlTab] = useState<'log' | 'bom' | 'specs'>('log');

  // Interactive suit-making visual controls
  const [cutawayBlend, setCutawayBlend] = useState(25); // 0 = X-Ray, 100 = Stress Armor overlay
  const [reactorPower, setReactorPower] = useState(86); // 0–100%
  const [showNodes, setShowNodes] = useState(true);
  const [showBusLinks, setShowBusLinks] = useState(true);
  const [assembling, setAssembling] = useState(false);

  const [newStepText, setNewStepText] = useState('');
  const [taskBusy, setTaskBusy] = useState(false);
  const [taskAddedLabel, setTaskAddedLabel] = useState('');

  useEffect(() => {
    try {
      const nextSerialized = JSON.stringify(progress);
      if (window.localStorage.getItem(SUIT_STORAGE_KEY) !== nextSerialized) {
        window.localStorage.setItem(SUIT_STORAGE_KEY, nextSerialized);
        window.dispatchEvent(new CustomEvent('jarvis-suit-progress-updated'));
      }
    } catch {
      // ignore storage errors
    }
  }, [progress]);

  // Listen to edits coming from the right-edge Suit Lab side window
  useEffect(() => {
    const syncFromStorage = () => {
      const loaded = loadSuitProgress();
      setProgress((prev) =>
        JSON.stringify(prev) === JSON.stringify(loaded) ? prev : loaded,
      );
    };
    window.addEventListener('jarvis-suit-progress-updated', syncFromStorage);
    return () => window.removeEventListener('jarvis-suit-progress-updated', syncFromStorage);
  }, []);

  const activeSubsystems = useMemo(() => getActiveSubsystems(progress.mode), [progress.mode]);

  useEffect(() => {
    if (!activeSubsystems.some((s) => s.id === selectedId)) {
      setSelectedId('core');
    }
  }, [activeSubsystems, selectedId]);

  // Auto-cycle assembly sequence preview when user hits Start Assembly
  useEffect(() => {
    if (!assembling) return;
    const id = window.setInterval(() => {
      setSelectedId((prev) => {
        const idx = activeSubsystems.findIndex((s) => s.id === prev);
        const nextIdx = (idx + 1) % activeSubsystems.length;
        return activeSubsystems[nextIdx].id;
      });
    }, 2400);
    return () => window.clearInterval(id);
  }, [assembling, activeSubsystems]);

  const selected = useMemo(
    () => SUIT_SUBSYSTEMS.find((s) => s.id === selectedId) ?? SUIT_SUBSYSTEMS[1],
    [selectedId],
  );
  const equippedUpgrades = useMemo(
    () => getSelectedUpgradeOptions(progress.upgrades),
    [progress.upgrades],
  );
  const hasCustomUpgrades =
    progress.upgrades.alloy_plating !== DEFAULT_SUIT_UPGRADES.alloy_plating ||
    progress.upgrades.thruster_vectoring !== DEFAULT_SUIT_UPGRADES.thruster_vectoring ||
    progress.upgrades.nanotech_reserves !== DEFAULT_SUIT_UPGRADES.nanotech_reserves;

  const summary = useMemo(
    () => getSuitSummaryMetrics(progress.mode, progress.upgrades),
    [progress.mode, progress.upgrades],
  );
  const checkedSet = useMemo(() => new Set(progress.checkedIds), [progress.checkedIds]);

  const allStepsForSubsystem = (id: SuitSubsystemId) => {
    const spec = SUIT_SUBSYSTEMS.find((s) => s.id === id);
    return [
      ...(spec?.steps ?? []),
      ...progress.customSteps.filter((c) => c.subsystemId === id),
    ];
  };

  const overall = useMemo(() => {
    let total = 0;
    let done = 0;
    for (const sub of activeSubsystems) {
      const steps = allStepsForSubsystem(sub.id);
      total += steps.length;
      done += steps.filter((s) => checkedSet.has(s.id)).length;
    }
    return { done, total, pct: total > 0 ? Math.round((done / total) * 100) : 0 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSubsystems, progress.customSteps, checkedSet]);

  const selectedSteps = allStepsForSubsystem(selected.id);
  const selectedDone = selectedSteps.filter((s) => checkedSet.has(s.id)).length;
  const selectedPct =
    selectedSteps.length > 0 ? Math.round((selectedDone / selectedSteps.length) * 100) : 0;
  const selectedBomTotal = getSubsystemBomTotal(selected);
  const activePlate = VIEWPORT_PLATES.find((p) => p.id === viewport) ?? VIEWPORT_PLATES[0];
  const finishCfg = SUIT_FINISH_FILTERS[finish];
  const activeElement = SUIT_ELEMENTS.find((e) => e.symbol === selectedElement) ?? null;

  const isFrontBlendable = viewport === 'xray' || viewport === 'stress';
  const hotspotMap = viewport === 'profile' ? PROFILE_HOTSPOTS : FRONT_HOTSPOTS;
  const canShowHotspots = showNodes && (viewport === 'xray' || viewport === 'stress' || viewport === 'matrix' || viewport === 'profile');

  const estimatedDrawW = Math.round(((summary.peakPowerKw * 1000) || 1800) * (reactorPower / 100));
  const coreTempC = Math.round(28 + (reactorPower / 100) * (progress.mode === 'flight_rig' ? 68 : 34));

  const setBarItems = [
    { code: 'SET 09 B-1', label: `BUILD ${overall.pct}%`, pct: overall.pct, tone: 'blue' as const },
    { code: 'SET 09 B-2', label: `${selected.code} ${selectedPct}%`, pct: selectedPct, tone: 'teal' as const },
    {
      code: 'SET 10 Y-1',
      label: `${reactorPower}% · ${coreTempC}°C`,
      pct: reactorPower,
      tone: 'rose' as const,
    },
  ];

  const toggleStep = (stepId: string) => {
    playStarkCue('nav');
    setProgress((prev) => ({
      ...prev,
      checkedIds: prev.checkedIds.includes(stepId)
        ? prev.checkedIds.filter((id) => id !== stepId)
        : [...prev.checkedIds, stepId],
    }));
  };

  const handleAddStep = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newStepText.trim().slice(0, 120);
    if (!label) return;
    playStarkCue('confirm');
    const created: CustomStep = {
      id: `cust_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      label,
      phase: 'Fabricate',
      subsystemId: selected.id,
    };
    setProgress((prev) => ({ ...prev, customSteps: [...prev.customSteps, created] }));
    setNewStepText('');
  };

  const handleDeleteCustom = (stepId: string) => {
    playStarkCue('alert');
    setProgress((prev) => ({
      ...prev,
      checkedIds: prev.checkedIds.filter((id) => id !== stepId),
      customSteps: prev.customSteps.filter((s) => s.id !== stepId),
    }));
  };

  const handleStepAssembly = () => {
    playStarkCue('nav');
    const idx = activeSubsystems.findIndex((s) => s.id === selectedId);
    const next = activeSubsystems[(idx + 1) % activeSubsystems.length];
    setSelectedId(next.id);
  };

  const handleSelectUpgrade = (slotId: SuitUpgradeSlotId, optionId: string) => {
    playStarkCue('confirm');
    setProgress((prev) => ({
      ...prev,
      upgrades: {
        ...prev.upgrades,
        [slotId]: optionId,
      },
    }));
  };

  const handleResetUpgrades = () => {
    playStarkCue('nav');
    setProgress((prev) => ({
      ...prev,
      upgrades: { ...DEFAULT_SUIT_UPGRADES },
    }));
  };

  const handleAsk = () => {
    if (!onAskJarvis) return;
    playStarkCue('activate');
    const loadoutText = `Alloy Plating: ${equippedUpgrades.alloy_plating.label} (${equippedUpgrades.alloy_plating.metricLabel}), Thruster Vectoring: ${equippedUpgrades.thruster_vectoring.label} (${equippedUpgrades.thruster_vectoring.metricLabel}), Nanotech Reserves: ${equippedUpgrades.nanotech_reserves.label} (${equippedUpgrades.nanotech_reserves.metricLabel})`;
    onAskJarvis(
      `Act as my real-world exoskeleton engineering advisor for building a practical Iron Man inspired suit (${progress.mode === 'flight_rig' ? 'Flight Rig with micro-turbines' : 'Ground Exoskeleton'}, finish: ${finishCfg.label}, reactor output: ${reactorPower}%, upgrades: ${loadoutText}). Focus on module "${selected.name}" (${selected.code}): ${selected.summary}. Provide concrete CAD/material recommendations, key failure modes, safety checks, and the next build milestone.`,
    );
  };

  const handleCreateTask = async () => {
    if (!onCreateBuildTask || taskBusy) return;
    setTaskBusy(true);
    setTaskAddedLabel('');
    try {
      const nextStep = selectedSteps.find((s) => !checkedSet.has(s.id));
      const title = nextStep
        ? `Suit ${selected.code}: ${nextStep.label}`
        : `Review ${selected.name} (${selected.code}) assembly`;
      const loadoutCodes = `${equippedUpgrades.alloy_plating.code}/${equippedUpgrades.thruster_vectoring.code}/${equippedUpgrades.nanotech_reserves.code}`;
      const desc = `Mark IV Suit Lab (${progress.mode === 'flight_rig' ? 'Flight Rig' : 'Ground Exo'} · Loadout ${loadoutCodes}) — ${selected.summary} Est. suite BOM: ${formatUsd(summary.totalBomUsd)}.`;
      await onCreateBuildTask(title, desc);
      playStarkCue('confirm');
      setTaskAddedLabel('Queued');
      window.setTimeout(() => setTaskAddedLabel(''), 2500);
    } finally {
      setTaskBusy(false);
    }
  };

  return (
    <div
      className="space-y-3 text-[#D8EEF2]"
      style={{
        backgroundImage:
          'linear-gradient(to right, rgba(103,188,200,0.035) 1px, transparent 1px), linear-gradient(to bottom, rgba(103,188,200,0.035) 1px, transparent 1px)',
        backgroundSize: '26px 26px',
      }}
    >
      {/* Top Industrial Command Header */}
      <section className="border border-[#4D7F8E]/45 bg-[#071923]/95 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="px-2 py-0.5 bg-[#3B6270] text-[10px] font-mono font-semibold tracking-[0.16em] uppercase text-[#F2FDFF]">
            MENU 34.A
          </span>
          <h1 className="font-display text-sm sm:text-base font-bold tracking-wider uppercase text-[#EAF8FA] truncate">
            Mark IV Suit Lab &amp; Assembly Controller
          </h1>
          <span className="hidden md:inline text-[10px] font-mono text-[#7ECAD6] tabular-nums">
            {overall.done}/{overall.total} STEPS · {formatUsd(summary.totalBomUsd)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Build Mode Toggle */}
          <div className="flex items-center border border-[#4D7F8E]/45 bg-[#040E14] p-0.5">
            <button
              type="button"
              onClick={() => {
                playStarkCue('nav');
                setProgress((p) => ({ ...p, mode: 'ground_exo' }));
              }}
              className={`px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider transition-colors ${
                progress.mode === 'ground_exo'
                  ? 'bg-[#3B6270] text-[#F2FDFF]'
                  : 'text-[#7EA8B3] hover:text-[#D8EEF2]'
              }`}
            >
              Ground Exo
            </button>
            <button
              type="button"
              onClick={() => {
                playStarkCue('nav');
                setProgress((p) => ({ ...p, mode: 'flight_rig' }));
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider transition-colors ${
                progress.mode === 'flight_rig'
                  ? 'bg-[#6E3944] text-[#FBECEF]'
                  : 'text-[#7EA8B3] hover:text-[#D8EEF2]'
              }`}
            >
              <Flame className="w-3 h-3" />
              Flight Rig
            </button>
          </div>

          {/* Assembly Sequence Controls */}
          <div className="flex items-center border border-[#4D7F8E]/45 bg-[#040E14]">
            <button
              type="button"
              onClick={() => {
                playStarkCue('activate');
                setAssembling((prev) => !prev);
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[10px] font-mono uppercase tracking-wider transition-colors ${
                assembling
                  ? 'bg-[#6E5C38] text-[#F9EED7]'
                  : 'text-[#9AC6CF] hover:bg-[#0D2533]'
              }`}
            >
              {assembling ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              {assembling ? 'Pause' : 'Assemble'}
            </button>
            <button
              type="button"
              onClick={handleStepAssembly}
              title="Step to next subsystem"
              aria-label="Step to next subsystem"
              className="px-2 py-1.5 border-l border-[#4D7F8E]/35 text-[#9AC6CF] hover:text-[#F0FDFF] hover:bg-[#0D2533]"
            >
              <SkipForward className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => {
                playStarkCue('nav');
                setAssembling(false);
                setSelectedId('helmet');
                setCutawayBlend(25);
                setReactorPower(86);
              }}
              title="Reset view parameters"
              aria-label="Reset view parameters"
              className="px-2 py-1.5 border-l border-[#4D7F8E]/35 text-[#9AC6CF] hover:text-[#F0FDFF] hover:bg-[#0D2533]"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          </div>
        </div>
      </section>

      {/* Main 12-Col Workstation Layout */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-start">
        {/* LEFT 7 COLS: Hero Photorealistic Interactive Suit Viewport + Control Console */}
        <div className="xl:col-span-7 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-stretch">
            {/* Primary Interactive Suit Viewport */}
            <MarkPanelFrame
              title={`MARK IV / ${activePlate.code} · ${activePlate.label}`}
              tag={selected.code}
              accent={activePlate.accent}
              className="md:col-span-8 h-[460px] sm:h-[520px]"
              bodyClassName="relative bg-[#041018] overflow-hidden"
            >
              {/* Base realistic render */}
              <img
                src={activePlate.src}
                alt={`Mark IV ${activePlate.label}`}
                draggable={false}
                style={{ filter: finishCfg.filter }}
                className="w-full h-full object-contain object-center select-none transition-all duration-300"
              />

              {/* Cross-fade Stress / Armor Shell layer when using Front X-Ray or Stress */}
              {isFrontBlendable && (
                <img
                  src={SUIT_RENDER_ASSETS.frontStress}
                  alt="Armor stress overlay"
                  draggable={false}
                  style={{
                    filter: finishCfg.filter,
                    opacity: viewport === 'stress' ? 1 - cutawayBlend / 100 : cutawayBlend / 100,
                  }}
                  className="pointer-events-none absolute inset-0 w-full h-full object-contain object-center transition-opacity duration-150"
                />
              )}

              {/* Alloy Finish Color Tint */}
              {finishCfg.tint && (
                <div
                  className="pointer-events-none absolute inset-0 mix-blend-color"
                  style={{ backgroundColor: finishCfg.tint }}
                />
              )}

              {/* Dynamic Reactor Power Bloom */}
              <div
                className="pointer-events-none absolute inset-0 transition-opacity duration-200"
                style={{
                  background: `radial-gradient(circle at 50% ${viewport === 'core' || viewport === 'diag' ? '48%' : '32%'}, ${
                    progress.mode === 'flight_rig' ? 'rgba(214,169,84,0.45)' : 'rgba(103,188,200,0.42)'
                  } 0%, transparent 40%)`,
                  opacity: Math.max(0.08, reactorPower / 110),
                }}
              />

              {/* Interactive Glowing Holographic Hotspots */}
              {canShowHotspots && (
                <svg
                  viewBox="0 0 100 100"
                  preserveAspectRatio="xMidYMid meet"
                  className="absolute inset-0 w-full h-full"
                  role="group"
                  aria-label="Interactive Mark IV suit assembly hotspots"
                >
                  {showBusLinks &&
                    activeSubsystems.map((sub) => {
                      const pt = hotspotMap[sub.id];
                      if (!pt || sub.id === 'core') return null;
                      const active = sub.id === selected.id;
                      return (
                        <line
                          key={`bus-${sub.id}`}
                          x1="50"
                          y1="31"
                          x2={pt.x}
                          y2={pt.y}
                          stroke={active ? '#D6A954' : 'rgba(126,202,214,0.35)'}
                          strokeWidth={active ? '0.6' : '0.35'}
                          strokeDasharray="2 1.2"
                        />
                      );
                    })}

                  {activeSubsystems.map((sub) => {
                    const pt = hotspotMap[sub.id];
                    if (!pt) return null;
                    const active = sub.id === selected.id;
                    const steps = allStepsForSubsystem(sub.id);
                    const complete = steps.length > 0 && steps.every((s) => checkedSet.has(s.id));
                    const stroke = active
                      ? sub.flightAddon
                        ? '#E06C7D'
                        : '#D6A954'
                      : complete
                        ? '#76A672'
                        : '#7ECAD6';
                    return (
                      <g
                        key={`hs-${sub.id}`}
                        onClick={() => {
                          playStarkCue('nav');
                          setSelectedId(sub.id);
                        }}
                        className="cursor-pointer"
                        role="button"
                        tabIndex={0}
                        aria-label={`Select ${sub.name}`}
                      >
                        {active && (
                          <circle cx={pt.x} cy={pt.y} r="4.6" fill="none" stroke={stroke} strokeWidth="0.55" />
                        )}
                        <circle
                          cx={pt.x}
                          cy={pt.y}
                          r={active ? 2.1 : 1.4}
                          fill={active ? stroke : 'rgba(4,16,24,0.85)'}
                          stroke={stroke}
                          strokeWidth="0.6"
                        />
                      </g>
                    );
                  })}
                </svg>
              )}

              {/* Bottom Overlay Readout */}
              <div className="pointer-events-none absolute bottom-2 left-2 right-2 flex items-center justify-between gap-2 text-[9px] font-mono uppercase tracking-[0.14em] bg-[#040E14]/82 border border-[#4D7F8E]/35 px-2.5 py-1.5">
                <span className="text-[#EAF8FA] truncate">
                  {selected.code} · {equippedUpgrades.alloy_plating.code} /{' '}
                  {equippedUpgrades.thruster_vectoring.code} /{' '}
                  {equippedUpgrades.nanotech_reserves.code}
                </span>
                <span className="text-[#D6A954] tabular-nums shrink-0">
                  {estimatedDrawW} W · {coreTempC}°C
                </span>
              </div>
            </MarkPanelFrame>

            {/* Suit Control Knobs / Sliders Column */}
            <div className="md:col-span-4 flex flex-col gap-2.5">
              <MarkPanelFrame
                title="SUIT CONTROLS"
                tag={finishCfg.label}
                bodyClassName="p-2.5 space-y-3"
              >
                {/* Alloy / Shader Finish */}
                <div className="space-y-1.5">
                  <div className="text-[9px] font-mono uppercase tracking-[0.14em] text-[#7EA8B3]">
                    Armor Finish
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {(Object.keys(SUIT_FINISH_FILTERS) as SuitFinishPreset[]).map((key) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => {
                          playStarkCue('nav');
                          setFinish(key);
                        }}
                        className={`px-2 py-1.5 border text-[9px] font-mono uppercase tracking-wider transition-colors ${
                          finish === key
                            ? 'bg-[#3B6270] border-[#A6E3EC] text-[#F2FDFF]'
                            : 'bg-[#040E14] border-[#3B6270]/40 text-[#8BB3BE] hover:text-[#D8EEF2]'
                        }`}
                      >
                        {SUIT_FINISH_FILTERS[key].label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Reactor Power Output Slider */}
                <label className="block space-y-1">
                  <div className="flex items-center justify-between text-[9px] font-mono uppercase">
                    <span className="text-[#7EA8B3]">Reactor Output</span>
                    <span className="text-[#7ECAD6] tabular-nums">{reactorPower}%</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    value={reactorPower}
                    onChange={(e) => setReactorPower(Number(e.target.value))}
                    className="w-full accent-[#67BCC8] cursor-pointer"
                  />
                </label>

                {/* Cutaway / Stress Overlay Blend Slider */}
                <label className="block space-y-1">
                  <div className="flex items-center justify-between text-[9px] font-mono uppercase">
                    <span className="text-[#7EA8B3]">Cutaway Blend</span>
                    <span className="text-[#D6A954] tabular-nums">{cutawayBlend}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={cutawayBlend}
                    onChange={(e) => setCutawayBlend(Number(e.target.value))}
                    className="w-full accent-[#D6A954] cursor-pointer"
                  />
                  <div className="flex justify-between text-[8px] font-mono text-[#5B828D]">
                    <span>X-RAY</span>
                    <span>STRESS SHELL</span>
                  </div>
                </label>

                {/* Layer Visibility Toggles */}
                <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-[#3B6270]/35">
                  <button
                    type="button"
                    onClick={() => {
                      playStarkCue('nav');
                      setShowNodes((v) => !v);
                    }}
                    className={`py-1.5 border text-[9px] font-mono uppercase ${
                      showNodes
                        ? 'bg-[#466B5F]/65 border-[#76A672]/65 text-[#E8F8EE]'
                        : 'bg-[#040E14] border-[#3B6270]/35 text-[#6D96A1]'
                    }`}
                  >
                    Nodes {showNodes ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      playStarkCue('nav');
                      setShowBusLinks((v) => !v);
                    }}
                    className={`py-1.5 border text-[9px] font-mono uppercase ${
                      showBusLinks
                        ? 'bg-[#3B6270]/75 border-[#7ECAD6]/60 text-[#EAF8FA]'
                        : 'bg-[#040E14] border-[#3B6270]/35 text-[#6D96A1]'
                    }`}
                  >
                    Bus {showBusLinks ? 'ON' : 'OFF'}
                  </button>
                </div>
              </MarkPanelFrame>

              {/* Stacked Telemetry Bars + KPI Summary */}
              <StackedSetBars items={setBarItems} />

              <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono tabular-nums">
                <div className="border border-[#4D7F8E]/35 bg-[#06141C] p-2">
                  <div className="text-[8px] text-[#6D96A1] uppercase">Mass</div>
                  <div className="text-[#EAF8FA] font-semibold mt-0.5">{summary.totalMassKg} kg</div>
                </div>
                <div className="border border-[#4D7F8E]/35 bg-[#06141C] p-2">
                  <div className="text-[8px] text-[#6D96A1] uppercase">
                    {progress.mode === 'flight_rig' ? 'T/W' : 'Peak'}
                  </div>
                  <div className="text-[#D6A954] font-semibold mt-0.5">
                    {progress.mode === 'flight_rig'
                      ? `${summary.thrustToWeight}:1`
                      : `${summary.peakPowerKw} kW`}
                  </div>
                </div>
                <div className="border border-[#4D7F8E]/35 bg-[#06141C] p-2">
                  <div className="text-[8px] text-[#6D96A1] uppercase">TRL</div>
                  <div className="text-[#76A672] font-semibold mt-0.5">{summary.avgTrl}/9</div>
                </div>
              </div>
            </div>
          </div>

          {/* 6 Authentic Diagnostic Viewport Thumbnails */}
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
            {VIEWPORT_PLATES.map((plate) => {
              const active = viewport === plate.id;
              return (
                <button
                  key={plate.id}
                  type="button"
                  onClick={() => {
                    playStarkCue('nav');
                    setViewport(plate.id);
                  }}
                  className={`group border bg-[#041018] overflow-hidden text-left transition-all ${
                    active
                      ? 'border-[#D6A954] ring-1 ring-[#D6A954]/50'
                      : 'border-[#4D7F8E]/35 hover:border-[#7ECAD6]/80'
                  }`}
                >
                  <div className="h-24 w-full overflow-hidden bg-[#030C12]">
                    <img
                      src={plate.src}
                      alt={plate.label}
                      draggable={false}
                      style={{ filter: finishCfg.filter }}
                      className="w-full h-full object-cover object-top group-hover:scale-105 transition-transform duration-300"
                    />
                  </div>
                  <div className={`px-1.5 py-1 text-[8px] font-mono uppercase tracking-wider truncate ${
                    active ? 'bg-[#6E5C38]/85 text-[#FAF0D7]' : 'bg-[#071923] text-[#9AC6CF]'
                  }`}>
                    {plate.label}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Interactive Component Upgrade Slots */}
          <MarkPanelFrame
            title="COMPONENT UPGRADE SLOTS"
            tag={summary.upgradeCostUsd > 0 ? `+${formatUsd(summary.upgradeCostUsd)}` : 'BASE SPEC'}
            accent={hasCustomUpgrades ? 'amber' : 'slate'}
            bodyClassName="p-2.5 space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-[9px] font-mono uppercase tracking-[0.12em]">
              <div className="flex flex-wrap items-center gap-3 text-[#9AC6CF] tabular-nums">
                <span>
                  ARMOR <strong className="text-[#EAF8FA]">{summary.armorIntegrityPct}%</strong>
                </span>
                <span>
                  VECTOR{' '}
                  <strong className="text-[#E89BA8]">
                    {summary.vectorAgilityPct}%
                    {summary.thrustBonusN > 0 ? ` (+${summary.thrustBonusN}N)` : ''}
                  </strong>
                </span>
                <span>
                  NANO{' '}
                  <strong className="text-[#E8C57B]">
                    {summary.nanoReservePct}% ({summary.nanoReserveUnits} cells)
                  </strong>
                </span>
              </div>
              {hasCustomUpgrades && (
                <button
                  type="button"
                  onClick={handleResetUpgrades}
                  className="inline-flex items-center gap-1 px-2 py-0.5 border border-[#4D7F8E]/40 bg-[#040E14] text-[#9AC6CF] hover:text-[#F0FDFF] hover:border-[#7ECAD6] transition-colors"
                >
                  <RotateCcw className="w-2.5 h-2.5" />
                  Reset Loadout
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              {SUIT_UPGRADE_SLOTS.map((slot) => {
                const activeOption = equippedUpgrades[slot.id];
                const SlotIcon =
                  slot.id === 'alloy_plating'
                    ? Layers
                    : slot.id === 'thruster_vectoring'
                      ? Navigation
                      : Cpu;
                const barTone =
                  slot.id === 'alloy_plating'
                    ? 'bg-[#67BCC8]'
                    : slot.id === 'thruster_vectoring'
                      ? 'bg-[#C46677]'
                      : 'bg-[#D6A954]';
                const activeBtnTone =
                  slot.id === 'alloy_plating'
                    ? 'bg-[#3B6270] border-[#A6E3EC] text-[#F2FDFF]'
                    : slot.id === 'thruster_vectoring'
                      ? 'bg-[#6E3944] border-[#E08A98] text-[#FDF0F2]'
                      : 'bg-[#6E5C38] border-[#E6C173] text-[#FDF5E3]';

                return (
                  <div
                    key={slot.id}
                    className="border border-[#3B6270]/45 bg-[#040E14] p-2 flex flex-col gap-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1 text-[8px] font-mono uppercase tracking-[0.14em] text-[#7EA8B3]">
                          <SlotIcon className="w-3 h-3 text-[#7ECAD6] shrink-0" />
                          <span>{slot.code}</span>
                        </div>
                        <div className="text-[11px] font-display font-semibold text-[#EAF8FA] truncate mt-0.5">
                          {slot.title}
                        </div>
                      </div>
                      <span className="px-1.5 py-0.5 border border-[#4D7F8E]/45 bg-[#071923] text-[8px] font-mono uppercase text-[#D6A954] shrink-0">
                        {activeOption.tier}
                      </span>
                    </div>

                    {/* Live Slot Performance Bar */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[9px] font-mono tabular-nums">
                        <span className="text-[#C8E6EC]">{activeOption.metricLabel}</span>
                        <span className="text-[#7EA8B3]">
                          {activeOption.massDeltaKg > 0 ? `+${activeOption.massDeltaKg}kg` : '0kg'}
                          {' · '}
                          {activeOption.costDeltaUsd > 0 ? `+${formatUsd(activeOption.costDeltaUsd)}` : '$0'}
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-[#0A1D28] overflow-hidden">
                        <div
                          className={`h-full transition-all duration-300 ${barTone}`}
                          style={{ width: `${Math.max(4, activeOption.metricValue)}%` }}
                        />
                      </div>
                    </div>

                    {/* Selectable Tier Option Buttons */}
                    <div className="grid grid-cols-2 gap-1">
                      {slot.options.map((opt) => {
                        const equipped = opt.id === activeOption.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => handleSelectUpgrade(slot.id, opt.id)}
                            title={`${opt.spec} — ${opt.note}`}
                            className={`px-1.5 py-1 border text-left transition-colors ${
                              equipped
                                ? activeBtnTone
                                : 'bg-[#071923] border-[#3B6270]/35 text-[#8BB3BE] hover:text-[#EAF8FA] hover:border-[#67BCC8]/60'
                            }`}
                          >
                            <div className="flex items-center justify-between text-[8px] font-mono opacity-85">
                              <span>{opt.code}</span>
                              <span>{opt.tier}</span>
                            </div>
                            <div className="text-[9px] font-medium truncate mt-0.5">
                              {opt.label}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="text-[9px] font-mono text-[#7EA8B3] leading-snug border-t border-[#3B6270]/25 pt-1.5 mt-auto">
                      <span className="text-[#BCE0E7]">{activeOption.spec}.</span> {activeOption.note}
                    </div>
                  </div>
                );
              })}
            </div>
          </MarkPanelFrame>
        </div>

        {/* RIGHT 5 COLS: META DATA Radial + Periodic Elements + Subsystem Builder (Log/BOM/Specs) */}
        <div className="xl:col-span-5 space-y-3">
          {/* Subsystem Patch Matrix + Radial Wheel */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <MarkPanelFrame
              title="META DATA 10.09."
              tag="ALLOC"
              className="sm:col-span-5 h-44"
              bodyClassName="p-1.5 flex items-center justify-center"
            >
              <MetaDataRadialSvg
                subsystems={activeSubsystems}
                selectedId={selected.id}
                onSelect={(id) => {
                  playStarkCue('nav');
                  setSelectedId(id);
                }}
              />
            </MarkPanelFrame>

            <MarkPanelFrame
              title="LINEAR REGRESSION"
              tag="ELEM"
              className="sm:col-span-7"
              bodyClassName="p-2.5 space-y-2"
            >
              <PeriodicElementsGrid
                selectedId={selected.id}
                selectedElement={selectedElement}
                onSelectElement={(sym) => {
                  playStarkCue('nav');
                  setSelectedElement(sym);
                }}
                compact
              />
              <div className="text-[10px] font-mono text-[#9BC0C9] border border-[#3B6270]/35 bg-[#040E14] px-2 py-1.5 leading-snug">
                {activeElement ? (
                  <>
                    <span className="text-[#D6A954] font-semibold">
                      {activeElement.symbol} ({activeElement.name}):
                    </span>{' '}
                    {activeElement.role}
                  </>
                ) : (
                  'Select an element tile to inspect real-world material usage.'
                )}
              </div>
            </MarkPanelFrame>
          </div>

          {/* A.01 – A.06 Subsystem Nodes */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
            {activeSubsystems.map((sub, i) => {
              const active = sub.id === selected.id;
              const steps = allStepsForSubsystem(sub.id);
              const done = steps.filter((s) => checkedSet.has(s.id)).length;
              return (
                <button
                  key={`node-sel-${sub.id}`}
                  type="button"
                  onClick={() => {
                    playStarkCue('nav');
                    setSelectedId(sub.id);
                  }}
                  className={`px-2 py-1.5 border text-left transition-colors ${
                    active
                      ? sub.flightAddon
                        ? 'bg-[#6E3944] border-[#E08A98] text-[#FDF0F2]'
                        : 'bg-[#3B6270] border-[#A6E3EC] text-[#F2FDFF]'
                      : 'bg-[#071822] border-[#3B6270]/45 text-[#9AC6CF] hover:border-[#7ECAD6]'
                  }`}
                >
                  <div className="flex items-center justify-between text-[9px] font-mono">
                    <span>A.0{i + 1}</span>
                    <span className="tabular-nums opacity-85">
                      {done}/{steps.length}
                    </span>
                  </div>
                  <div className="text-[11px] font-display font-semibold truncate mt-0.5">
                    {sub.shortLabel}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Active Subsystem Engineering Workbench */}
          <MarkPanelFrame
            title={`${selected.code} // ${selected.name}`}
            tag={formatUsd(selectedBomTotal)}
            accent={selected.flightAddon ? 'rose' : 'slate'}
            bodyClassName="flex flex-col"
          >
            <div className="grid grid-cols-3 border-b border-[#4D7F8E]/30 bg-[#040E14]">
              {(
                [
                  { id: 'log', label: `Build Log (${selectedDone}/${selectedSteps.length})` },
                  { id: 'bom', label: 'Parts / BOM' },
                  { id: 'specs', label: 'Tech Specs' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    playStarkCue('nav');
                    setControlTab(t.id);
                  }}
                  className={`py-2 text-[9px] font-mono uppercase tracking-wider transition-colors whitespace-nowrap ${
                    controlTab === t.id
                      ? 'bg-[#3B6270]/75 text-[#F0FDFF]'
                      : 'text-[#7EA8B3] hover:text-[#D8EEF2]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="p-3 space-y-2 max-h-[340px] overflow-y-auto">
              {controlTab === 'log' && (
                <>
                  {selectedSteps.map((step) => {
                    const done = checkedSet.has(step.id);
                    const isCustom = step.id.startsWith('cust_');
                    return (
                      <div
                        key={step.id}
                        className={`border px-2.5 py-2 flex items-start gap-2 ${
                          done
                            ? 'border-[#76A672]/45 bg-[#466B5F]/20'
                            : 'border-[#3B6270]/35 bg-[#040E14]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleStep(step.id)}
                          aria-label={done ? `Uncheck ${step.label}` : `Complete ${step.label}`}
                          className="mt-0.5 shrink-0"
                        >
                          {done ? (
                            <CheckCircle2 className="w-4 h-4 text-[#76A672]" />
                          ) : (
                            <Circle className="w-4 h-4 text-[#5D8793]" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleStep(step.id)}
                          className={`flex-1 text-left text-xs leading-snug ${
                            done ? 'line-through text-[#6E929B]' : 'text-[#EAF6F9]'
                          }`}
                        >
                          {step.label}
                          <span className="block text-[9px] font-mono uppercase text-[#6D96A1] mt-0.5">
                            {step.phase}
                          </span>
                        </button>
                        {isCustom && (
                          <button
                            type="button"
                            onClick={() => handleDeleteCustom(step.id)}
                            aria-label="Remove custom step"
                            className="text-[#6E929B] hover:text-[#C46677] shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}

                  <form onSubmit={handleAddStep} className="flex items-center gap-1.5 pt-1">
                    <input
                      type="text"
                      maxLength={120}
                      value={newStepText}
                      onChange={(e) => setNewStepText(e.target.value)}
                      placeholder="Add custom fabrication step..."
                      className="flex-1 min-w-0 bg-[#040E14] border border-[#4D7F8E]/40 px-2.5 py-1.5 text-xs text-[#E6F7FA] placeholder:text-[#5B828D] focus:outline-none focus:border-[#7ECAD6]"
                    />
                    <button
                      type="submit"
                      disabled={!newStepText.trim()}
                      aria-label="Add build step"
                      className="px-3 py-1.5 bg-[#466B5F] hover:bg-[#568273] text-[#EFFBF7] disabled:opacity-40"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </form>
                </>
              )}

              {controlTab === 'bom' && (
                <>
                  {selected.bom.map((part) => (
                    <div
                      key={part.part}
                      className="border border-[#3B6270]/35 bg-[#040E14] px-3 py-2 space-y-0.5"
                    >
                      <div className="flex items-start justify-between gap-2 text-xs">
                        <span className="font-medium text-[#EAF8FA]">{part.part}</span>
                        <span className="font-mono tabular-nums text-[#D6A954] shrink-0">
                          {formatUsd(part.estCostUsd)}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#8BB3BE]">{part.spec}</div>
                      <div className="text-[9px] font-mono text-[#5B828D]">{part.sourceNote}</div>
                    </div>
                  ))}
                  <div className="border border-[#67BCC8]/35 bg-[#081F2B] px-3 py-2 flex items-center justify-between text-xs font-mono tabular-nums">
                    <span className="text-[#9AC6CF]">FULL SUIT ESTIMATE</span>
                    <span className="text-[#F0FDFF] font-semibold">
                      {formatUsd(summary.totalBomUsd)}
                    </span>
                  </div>
                </>
              )}

              {controlTab === 'specs' && (
                <div className="space-y-2.5">
                  <p className="text-xs text-[#BCE0E7] leading-relaxed">{selected.summary}</p>
                  <div className="text-[10px] font-mono text-[#76A672] border-t border-[#3B6270]/35 pt-2">
                    REF: {selected.realWorldRef}
                  </div>
                  <div className="border border-[#B85464]/45 bg-[#6E3944]/25 p-2.5 flex items-start gap-2 text-[11px] text-[#EED0D6] leading-snug">
                    <AlertTriangle className="w-4 h-4 text-[#D68593] shrink-0 mt-0.5" />
                    <span>{selected.safetyNote}</span>
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 p-2.5 border-t border-[#4D7F8E]/35 bg-[#071923]">
              {onAskJarvis && (
                <button
                  type="button"
                  onClick={handleAsk}
                  className="inline-flex items-center justify-center gap-1.5 py-2 bg-[#3B6270] hover:bg-[#4B798A] border border-[#7ECAD6]/45 text-[10px] font-mono uppercase tracking-wider text-[#F2FDFF] transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Ask Engineer
                </button>
              )}
              {onCreateBuildTask && (
                <button
                  type="button"
                  disabled={taskBusy}
                  onClick={() => void handleCreateTask()}
                  className="inline-flex items-center justify-center gap-1.5 py-2 bg-[#0A1F2B] hover:bg-[#133244] border border-[#76A672]/55 text-[10px] font-mono uppercase tracking-wider text-[#C6E8C4] transition-colors disabled:opacity-50"
                >
                  {taskAddedLabel ? (
                    <ShieldCheck className="w-3.5 h-3.5" />
                  ) : (
                    <ClipboardPlus className="w-3.5 h-3.5" />
                  )}
                  {taskAddedLabel || (taskBusy ? 'Saving...' : 'Add Build Task')}
                </button>
              )}
            </div>
          </MarkPanelFrame>
        </div>
      </div>
    </div>
  );
}
