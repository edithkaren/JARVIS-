import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  ClipboardPlus,
  ExternalLink,
  Flame,
  Maximize2,
  Plus,
  RotateCcw,
  ShieldCheck,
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
} from '../data/ironManSuitBlueprint';
import { playStarkCue } from '../lib/starkSound';
import {
  CoreCutawaySvg,
  FrontSuitXRaySvg,
  MarkPanelFrame,
  MetaDataRadialSvg,
  PeriodicElementsGrid,
  ProfileSuitSvg,
  StackedSetBars,
  SUIT_ELEMENTS,
} from './suitlab/MarkIVDiagrams';
import { SuitLabFullWorkstation } from './suitlab/SuitLabFullWorkstation';

type SuitTab = 'schematic' | 'checklist' | 'bom';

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

interface IronManSuitSidebarWindowProps {
  onAskJarvis?: (prompt: string) => void;
  onCreateBuildTask?: (title: string, description: string) => Promise<void>;
  onOpenLabWindow?: () => void;
}

export function IronManSuitSidebarWindow({
  onAskJarvis,
  onCreateBuildTask,
  onOpenLabWindow,
}: IronManSuitSidebarWindowProps) {
  const [progress, setProgress] = useState<StoredSuitProgress>(() => loadSuitProgress());
  const [selectedId, setSelectedId] = useState<SuitSubsystemId>('core');
  const [selectedElement, setSelectedElement] = useState<string | null>('Ti');
  const [tab, setTab] = useState<SuitTab>('schematic');
  const [newStepText, setNewStepText] = useState('');
  const [taskBusy, setTaskBusy] = useState(false);
  const [taskAddedLabel, setTaskAddedLabel] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const [expanded, setExpanded] = useState(false);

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

  const selected = useMemo(
    () => SUIT_SUBSYSTEMS.find((s) => s.id === selectedId) ?? SUIT_SUBSYSTEMS[1],
    [selectedId],
  );

  const equippedUpgrades = useMemo(
    () => getSelectedUpgradeOptions(progress.upgrades),
    [progress.upgrades],
  );
  const summary = useMemo(
    () => getSuitSummaryMetrics(progress.mode, progress.upgrades),
    [progress.mode, progress.upgrades],
  );
  const checkedSet = useMemo(() => new Set(progress.checkedIds), [progress.checkedIds]);

  const cycleUpgradeSlot = (slotId: SuitUpgradeSlotId) => {
    const slot = SUIT_UPGRADE_SLOTS.find((s) => s.id === slotId);
    if (!slot) return;
    playStarkCue('confirm');
    setProgress((prev) => {
      const curIdx = slot.options.findIndex((o) => o.id === prev.upgrades[slotId]);
      const nextOpt = slot.options[(curIdx + 1) % slot.options.length];
      return {
        ...prev,
        upgrades: {
          ...prev.upgrades,
          [slotId]: nextOpt.id,
        },
      };
    });
  };

  const allStepsForSubsystem = (id: SuitSubsystemId) => {
    const spec = SUIT_SUBSYSTEMS.find((s) => s.id === id);
    const base = spec?.steps ?? [];
    const custom = progress.customSteps.filter((c) => c.subsystemId === id);
    return [...base, ...custom];
  };

  const overallCompletion = useMemo(() => {
    let total = 0;
    let done = 0;
    for (const sub of activeSubsystems) {
      const steps = allStepsForSubsystem(sub.id);
      total += steps.length;
      done += steps.filter((s) => checkedSet.has(s.id)).length;
    }
    return {
      done,
      total,
      pct: total > 0 ? Math.round((done / total) * 100) : 0,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSubsystems, progress.customSteps, checkedSet]);

  const selectedSteps = allStepsForSubsystem(selected.id);
  const selectedDone = selectedSteps.filter((s) => checkedSet.has(s.id)).length;
  const selectedPct =
    selectedSteps.length > 0 ? Math.round((selectedDone / selectedSteps.length) * 100) : 0;
  const selectedBomTotal = getSubsystemBomTotal(selected);
  const activeElement = SUIT_ELEMENTS.find((e) => e.symbol === selectedElement) ?? null;

  const setBarItems = [
    {
      code: 'SET 09 B-1',
      label: `${overallCompletion.pct}%`,
      pct: overallCompletion.pct,
      tone: 'blue' as const,
    },
    {
      code: 'SET 09 B-2',
      label: `${selected.code}`,
      pct: selectedPct,
      tone: 'teal' as const,
    },
    {
      code: 'SET 10 Y-1',
      label:
        progress.mode === 'flight_rig'
          ? `T/W ${summary.thrustToWeight}:1`
          : `${summary.peakPowerKw} kW`,
      pct:
        progress.mode === 'flight_rig'
          ? Math.min(100, Math.round((summary.thrustToWeight ?? 1) * 58))
          : Math.min(100, Math.round((summary.peakPowerKw / 8) * 100)),
      tone: 'rose' as const,
    },
  ];

  const toggleStep = (stepId: string) => {
    playStarkCue('nav');
    setProgress((prev) => {
      const exists = prev.checkedIds.includes(stepId);
      return {
        ...prev,
        checkedIds: exists
          ? prev.checkedIds.filter((id) => id !== stepId)
          : [...prev.checkedIds, stepId],
      };
    });
  };

  const addCustomStep = (labelInput: string) => {
    const label = labelInput.trim().slice(0, 120);
    if (!label) return;
    playStarkCue('confirm');
    const created: CustomStep = {
      id: `cust_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      label,
      phase: 'Fabricate',
      subsystemId: selected.id,
    };
    setProgress((prev) => ({
      ...prev,
      customSteps: [...prev.customSteps, created],
    }));
  };

  const handleAddCustomStep = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStepText.trim()) return;
    addCustomStep(newStepText);
    setNewStepText('');
  };

  const handleDeleteCustomStep = (stepId: string) => {
    playStarkCue('alert');
    setProgress((prev) => ({
      ...prev,
      checkedIds: prev.checkedIds.filter((id) => id !== stepId),
      customSteps: prev.customSteps.filter((s) => s.id !== stepId),
    }));
  };

  const handleCreateTask = async () => {
    if (!onCreateBuildTask || taskBusy) return;
    setTaskBusy(true);
    setTaskAddedLabel('');
    try {
      const nextStep = selectedSteps.find((s) => !checkedSet.has(s.id));
      const title = nextStep
        ? `Suit ${selected.code}: ${nextStep.label}`
        : `Review ${selected.name} (${selected.code}) specs`;
      const desc = `Mark IV Suit Lab (${progress.mode === 'flight_rig' ? 'Flight Rig' : 'Ground Exo'}) — ${selected.summary} Est. module BOM: ${formatUsd(selectedBomTotal)}.`;
      await onCreateBuildTask(title, desc);
      playStarkCue('confirm');
      setTaskAddedLabel('Queued');
      window.setTimeout(() => setTaskAddedLabel(''), 2500);
    } finally {
      setTaskBusy(false);
    }
  };

  const handleAsk = () => {
    if (!onAskJarvis) return;
    playStarkCue('activate');
    onAskJarvis(
      `Act as my real-world exoskeleton engineering advisor for building a practical Iron Man inspired suit (${progress.mode === 'flight_rig' ? 'Flight Rig with micro-turbines' : 'Ground Exoskeleton'}). Focus on module "${selected.name}" (${selected.code}): ${selected.summary}. Provide concrete CAD/material recommendations, key failure modes, safety checks, and the smartest next build milestone.`,
    );
  };

  return (
    <div
      className="flex flex-col h-full min-h-0 bg-[#030C12] text-[#D8EEF2]"
      style={{
        backgroundImage:
          'linear-gradient(to right, rgba(103,188,200,0.04) 1px, transparent 1px), linear-gradient(to bottom, rgba(103,188,200,0.04) 1px, transparent 1px)',
        backgroundSize: '20px 20px',
      }}
    >
      {/* Top Micro Telemetry Strip */}
      <div className="px-2.5 py-1.5 border-b border-[#4D7F8E]/40 bg-[#071923] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="px-1.5 py-0.5 bg-[#3B6270] text-[8px] font-mono font-semibold tracking-[0.14em] uppercase text-[#F0FDFF] shrink-0">
            MK-IV
          </span>
          <span className="text-[9px] font-mono tracking-[0.12em] uppercase text-[#9AC6CF] truncate">
            {summary.totalMassKg}KG · {formatUsd(summary.totalBomUsd)}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {onOpenLabWindow && (
            <button
              type="button"
              onClick={() => {
                playStarkCue('activate');
                onOpenLabWindow();
              }}
              title="Open Dedicated Suit Lab Window"
              aria-label="Open dedicated Suit Lab window"
              className="inline-flex items-center gap-1 px-1.5 py-0.5 border border-[#7ECAD6]/55 bg-[#123344] hover:bg-[#1C475E] text-[9px] font-mono uppercase tracking-wider text-[#E8FBFF] transition-colors shrink-0"
            >
              <ExternalLink className="w-2.5 h-2.5" />
              Lab
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              playStarkCue('activate');
              setExpanded(true);
            }}
            title="Open Full Mark IV Diagnostic Overlay"
            aria-label="Expand full Suit Lab workstation"
            className="inline-flex items-center gap-1 px-1.5 py-0.5 border border-[#67BCC8]/45 bg-[#0B2330] hover:bg-[#173A4D] text-[9px] font-mono uppercase tracking-wider text-[#BFE9F0] transition-colors shrink-0"
          >
            <Maximize2 className="w-2.5 h-2.5" />
            Expand
          </button>
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="px-2.5 py-1.5 border-b border-[#4D7F8E]/30 bg-[#040F16] grid grid-cols-2 gap-1 shrink-0">
        <button
          type="button"
          onClick={() => {
            playStarkCue('nav');
            setProgress((prev) => ({ ...prev, mode: 'ground_exo' }));
          }}
          className={`py-1 text-[9px] font-mono uppercase tracking-[0.12em] border transition-colors ${
            progress.mode === 'ground_exo'
              ? 'bg-[#3B6270]/85 border-[#7ECAD6]/60 text-[#F2FDFF]'
              : 'bg-[#06151E] border-[#3B6270]/35 text-[#7BA4B0] hover:text-[#D8EEF2]'
          }`}
        >
          Ground Exo
        </button>
        <button
          type="button"
          onClick={() => {
            playStarkCue('nav');
            setProgress((prev) => ({ ...prev, mode: 'flight_rig' }));
          }}
          className={`inline-flex items-center justify-center gap-1 py-1 text-[9px] font-mono uppercase tracking-[0.12em] border transition-colors ${
            progress.mode === 'flight_rig'
              ? 'bg-[#6E3944]/85 border-[#C46677]/65 text-[#FBECEF]'
              : 'bg-[#06151E] border-[#3B6270]/35 text-[#7BA4B0] hover:text-[#D8EEF2]'
          }`}
        >
          <Flame className="w-2.5 h-2.5" />
          Flight Rig
        </button>
      </div>

      {/* Scrollable Diagnostic Workspace */}
      <div className="flex-1 overflow-y-auto px-2.5 py-2 space-y-2 min-h-0">
        {/* Dual Diagnostic Viewports: TEST 10 A. (Front) + TEST 18 A. (Profile) */}
        <div className="grid grid-cols-12 gap-2">
          <MarkPanelFrame
            title="MARK IV / TEST 10 A."
            tag="FRONT"
            className="col-span-7 h-44"
            bodyClassName="p-1 flex items-center justify-center"
          >
            <FrontSuitXRaySvg
              variant="xray"
              subsystems={activeSubsystems}
              selectedId={selected.id}
              checkedSet={checkedSet}
              flightMode={progress.mode === 'flight_rig'}
              onSelect={(id) => {
                playStarkCue('nav');
                setSelectedId(id);
              }}
            />
          </MarkPanelFrame>

          <MarkPanelFrame
            title="TEST 18 A."
            tag="SIDE"
            accent="rose"
            className="col-span-5 h-44"
            bodyClassName="p-1 flex items-center justify-center"
          >
            <ProfileSuitSvg
              selectedId={selected.id}
              onSelect={(id) => {
                playStarkCue('nav');
                setSelectedId(id);
              }}
            />
          </MarkPanelFrame>
        </div>

        {/* META DATA 10.09. Radial Wheel + SET Status Bars */}
        <div className="grid grid-cols-12 gap-2 items-stretch">
          <MarkPanelFrame
            title="META DATA 10.09."
            className="col-span-5 h-32"
            bodyClassName="p-1 flex items-center justify-center"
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

          <div className="col-span-7 flex flex-col justify-between gap-1.5">
            <StackedSetBars items={setBarItems} />
            <div className="text-[8px] font-mono uppercase tracking-[0.16em] text-[#7ECAD6] text-right">
              EXTRAPOLATION ENGAGED
            </div>
          </div>
        </div>

        {/* Patch Selector Keys (A.01 – A.06) */}
        <div className="grid grid-cols-3 gap-1">
          {activeSubsystems.map((sub, i) => {
            const active = sub.id === selected.id;
            return (
              <button
                key={`mk-btn-${sub.id}`}
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setSelectedId(sub.id);
                }}
                className={`px-1.5 py-1 border text-[9px] font-mono uppercase tracking-wider truncate transition-colors ${
                  active
                    ? sub.flightAddon
                      ? 'bg-[#6E3944]/90 border-[#D68593] text-[#FDF0F2]'
                      : 'bg-[#3B6270]/90 border-[#A6E3EC] text-[#F2FDFF]'
                    : 'bg-[#071822]/90 border-[#3B6270]/40 text-[#8BB3BE] hover:text-[#D8EEF2] hover:border-[#67BCC8]/60'
                }`}
              >
                A.0{i + 1} {sub.shortLabel}
              </button>
            );
          })}
        </div>

        {/* Sub-Tabs inside sharp Mark IV panel */}
        <MarkPanelFrame
          title={`MARK IV / ${selected.code}`}
          tag={`TRL ${selected.trl}/9`}
          accent={selected.flightAddon ? 'amber' : 'slate'}
          bodyClassName="flex flex-col"
        >
          <div className="grid grid-cols-3 border-b border-[#4D7F8E]/30 bg-[#040E14]">
            {(
              [
                { id: 'schematic', label: 'Specs' },
                { id: 'checklist', label: `Log (${selectedDone}/${selectedSteps.length})` },
                { id: 'bom', label: 'BOM' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setTab(item.id);
                }}
                className={`py-1.5 text-[9px] font-mono uppercase tracking-[0.12em] transition-colors whitespace-nowrap ${
                  tab === item.id
                    ? 'bg-[#3B6270]/75 text-[#F0FDFF]'
                    : 'text-[#7EA8B3] hover:text-[#D8EEF2]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="p-2.5 space-y-2">
            {tab === 'schematic' && (
              <>
                <div className="flex items-start gap-2">
                  <div className="w-20 h-20 border border-[#4D7F8E]/35 bg-[#040E14] shrink-0 p-0.5">
                    <CoreCutawaySvg selectedSubsystem={selected} mode={progress.mode} />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-[11px] font-display font-semibold text-[#EAF8FA] leading-tight">
                      {selected.name}
                    </div>
                    <p className="text-[10px] text-[#9AC0C9] leading-snug line-clamp-4">
                      {selected.summary}
                    </p>
                  </div>
                </div>

                {/* Periodic Elements Material Matrix */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[8px] font-mono uppercase tracking-[0.14em] text-[#7EA8B3]">
                    <span>Material Elements</span>
                    {activeElement && (
                      <span className="text-[#D6A954]">{activeElement.name}</span>
                    )}
                  </div>
                  <PeriodicElementsGrid
                    selectedId={selected.id}
                    selectedElement={selectedElement}
                    onSelectElement={(sym) => {
                      playStarkCue('nav');
                      setSelectedElement(sym);
                    }}
                    compact
                  />
                  {activeElement && (
                    <div className="text-[9px] font-mono text-[#94BCC6] bg-[#040E14] border border-[#3B6270]/35 px-2 py-1">
                      {activeElement.role}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-1 text-[9px] font-mono tabular-nums">
                  <div className="border border-[#3B6270]/35 bg-[#040E14] px-1.5 py-1">
                    <div className="text-[8px] text-[#6D96A1]">MASS</div>
                    <div className="text-[#E6F7FA]">{selected.massKg} kg</div>
                  </div>
                  <div className="border border-[#3B6270]/35 bg-[#040E14] px-1.5 py-1">
                    <div className="text-[8px] text-[#6D96A1]">PEAK</div>
                    <div className="text-[#8CC4E0]">
                      {selected.peakPowerW > 0 ? `${selected.peakPowerW}W` : 'Fuel'}
                    </div>
                  </div>
                  <div className="border border-[#3B6270]/35 bg-[#040E14] px-1.5 py-1">
                    <div className="text-[8px] text-[#6D96A1]">BOM</div>
                    <div className="text-[#D6A954]">{formatUsd(selectedBomTotal)}</div>
                  </div>
                </div>

                {/* Compact Interactive Upgrade Slots */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[8px] font-mono uppercase tracking-[0.14em] text-[#7EA8B3]">
                    <span>Upgrade Slots (tap to cycle)</span>
                    <span className="text-[#D6A954] tabular-nums">
                      {summary.upgradeCostUsd > 0 ? `+${formatUsd(summary.upgradeCostUsd)}` : 'STD'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {SUIT_UPGRADE_SLOTS.map((slot) => {
                      const opt = equippedUpgrades[slot.id];
                      return (
                        <button
                          key={`side-slot-${slot.id}`}
                          type="button"
                          onClick={() => cycleUpgradeSlot(slot.id)}
                          title={`${slot.title}: ${opt.label} (${opt.metricLabel}) — click to cycle tier`}
                          className="border border-[#3B6270]/45 hover:border-[#7ECAD6] bg-[#040E14] hover:bg-[#0B2230] px-1.5 py-1 text-left transition-colors"
                        >
                          <div className="text-[7px] font-mono uppercase text-[#6D96A1] truncate">
                            {slot.id === 'alloy_plating'
                              ? 'Plating'
                              : slot.id === 'thruster_vectoring'
                                ? 'Vector'
                                : 'Nano'}
                          </div>
                          <div className="text-[9px] font-mono font-semibold text-[#EAF8FA] truncate">
                            {opt.code}
                          </div>
                          <div className="text-[7px] font-mono text-[#D6A954] truncate">
                            {opt.tier} · {opt.metricValue}%
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="border border-[#B85464]/40 bg-[#6E3944]/22 p-2 flex items-start gap-1.5 text-[9px] text-[#EED0D6] leading-snug">
                  <AlertTriangle className="w-3 h-3 text-[#D68593] shrink-0 mt-0.5" />
                  <span>{selected.safetyNote}</span>
                </div>
              </>
            )}

            {tab === 'checklist' && (
              <div className="space-y-1.5">
                {selectedSteps.map((step) => {
                  const done = checkedSet.has(step.id);
                  const isCustom = step.id.startsWith('cust_');
                  return (
                    <div
                      key={step.id}
                      className={`border px-2 py-1.5 flex items-start gap-2 ${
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
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#76A672]" />
                        ) : (
                          <Circle className="w-3.5 h-3.5 text-[#5D8793]" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleStep(step.id)}
                        className={`flex-1 text-left text-[10px] leading-snug ${
                          done ? 'line-through text-[#6E929B]' : 'text-[#D8EEF2]'
                        }`}
                      >
                        {step.label}
                      </button>
                      {isCustom && (
                        <button
                          type="button"
                          onClick={() => handleDeleteCustomStep(step.id)}
                          aria-label="Remove custom step"
                          className="text-[#6E929B] hover:text-[#C46677] shrink-0"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  );
                })}

                <form onSubmit={handleAddCustomStep} className="flex items-center gap-1 pt-1">
                  <input
                    type="text"
                    maxLength={120}
                    value={newStepText}
                    onChange={(e) => setNewStepText(e.target.value)}
                    placeholder="Append step..."
                    className="flex-1 min-w-0 bg-[#040E14] border border-[#4D7F8E]/40 px-2 py-1 text-[10px] text-[#E6F7FA] placeholder:text-[#5B828D] focus:outline-none focus:border-[#7ECAD6]"
                  />
                  <button
                    type="submit"
                    disabled={!newStepText.trim()}
                    aria-label="Add build step"
                    className="p-1 bg-[#466B5F] hover:bg-[#568273] text-[#EFFBF7] disabled:opacity-40"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </form>

                {progress.checkedIds.length > 0 && (
                  <div className="flex justify-end pt-0.5">
                    {confirmReset ? (
                      <div className="flex items-center gap-2 text-[9px] font-mono">
                        <span className="text-[#D6A954]">Reset all?</span>
                        <button
                          type="button"
                          onClick={() => {
                            setProgress((prev) => ({ ...prev, checkedIds: [] }));
                            setConfirmReset(false);
                          }}
                          className="text-[#F0C97E] underline"
                        >
                          Yes
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmReset(false)}
                          className="text-[#7EA8B3]"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmReset(true)}
                        className="inline-flex items-center gap-1 text-[9px] font-mono text-[#6D96A1] hover:text-[#CFE6EB]"
                      >
                        <RotateCcw className="w-2.5 h-2.5" />
                        Reset
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {tab === 'bom' && (
              <div className="space-y-1.5">
                {selected.bom.map((item) => (
                  <div
                    key={item.part}
                    className="border border-[#3B6270]/35 bg-[#040E14] px-2 py-1.5 space-y-0.5"
                  >
                    <div className="flex items-start justify-between gap-2 text-[10px]">
                      <span className="text-[#E6F7FA] font-medium">{item.part}</span>
                      <span className="font-mono tabular-nums text-[#D6A954] shrink-0">
                        {formatUsd(item.estCostUsd)}
                      </span>
                    </div>
                    <div className="text-[9px] text-[#7EA8B3]">{item.spec}</div>
                  </div>
                ))}
                <div className="border border-[#67BCC8]/35 bg-[#081F2B] px-2 py-1.5 flex items-center justify-between text-[10px] font-mono tabular-nums">
                  <span className="text-[#9AC6CF]">FULL SUITE</span>
                  <span className="text-[#F0FDFF] font-semibold">
                    {formatUsd(summary.totalBomUsd)}
                  </span>
                </div>
              </div>
            )}
          </div>
        </MarkPanelFrame>
      </div>

      {/* Industrial Footer Action Bar */}
      <div className="px-2.5 py-2 border-t border-[#4D7F8E]/40 bg-[#071923] grid grid-cols-2 gap-1.5 shrink-0">
        {onAskJarvis && (
          <button
            type="button"
            onClick={handleAsk}
            className="inline-flex items-center justify-center gap-1 py-1.5 bg-[#3B6270] hover:bg-[#4B798A] border border-[#7ECAD6]/45 text-[10px] font-mono uppercase tracking-wider text-[#F2FDFF] transition-colors whitespace-nowrap"
          >
            <Sparkles className="w-3 h-3 shrink-0" />
            Ask Engineer
          </button>
        )}
        {onCreateBuildTask && (
          <button
            type="button"
            disabled={taskBusy}
            onClick={() => void handleCreateTask()}
            className="inline-flex items-center justify-center gap-1 py-1.5 bg-[#0A1F2B] hover:bg-[#133244] border border-[#76A672]/55 text-[10px] font-mono uppercase tracking-wider text-[#C6E8C4] transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            {taskAddedLabel ? (
              <ShieldCheck className="w-3 h-3 shrink-0" />
            ) : (
              <ClipboardPlus className="w-3 h-3 shrink-0" />
            )}
            {taskAddedLabel || (taskBusy ? 'Saving...' : 'Add Task')}
          </button>
        )}
      </div>

      {/* Full-Screen Expanded Mark IV Workstation Modal */}
      {expanded && (
        <SuitLabFullWorkstation
          mode={progress.mode}
          onChangeMode={(mode) => setProgress((prev) => ({ ...prev, mode }))}
          activeSubsystems={activeSubsystems}
          selected={selected}
          onSelectSubsystem={setSelectedId}
          checkedSet={checkedSet}
          getStepsForSubsystem={allStepsForSubsystem}
          onToggleStep={toggleStep}
          onAddCustomStep={addCustomStep}
          onDeleteCustomStep={handleDeleteCustomStep}
          summary={summary}
          overallPct={overallCompletion.pct}
          selectedElement={selectedElement}
          onSelectElement={(sym) => {
            playStarkCue('nav');
            setSelectedElement(sym);
          }}
          onAskJarvis={onAskJarvis ? handleAsk : undefined}
          onCreateTask={onCreateBuildTask ? () => void handleCreateTask() : undefined}
          taskBusy={taskBusy}
          taskAddedLabel={taskAddedLabel}
          onClose={() => setExpanded(false)}
        />
      )}
    </div>
  );
}
