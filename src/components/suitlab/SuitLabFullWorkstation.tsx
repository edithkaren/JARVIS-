import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  ClipboardPlus,
  Flame,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  getSubsystemBomTotal,
  type SuitBuildMode,
  type SuitBuildStep,
  type SuitSubsystemId,
  type SuitSubsystemSpec,
} from '../../data/ironManSuitBlueprint';
import { playStarkCue } from '../../lib/starkSound';
import {
  CoreCutawaySvg,
  FrontSuitXRaySvg,
  MarkPanelFrame,
  MetaDataRadialSvg,
  PeriodicElementsGrid,
  ProfileSuitSvg,
  StackedSetBars,
  SUIT_ELEMENTS,
} from './MarkIVDiagrams';

interface CustomStep extends SuitBuildStep {
  subsystemId: SuitSubsystemId;
}

interface SuitLabFullWorkstationProps {
  mode: SuitBuildMode;
  onChangeMode: (mode: SuitBuildMode) => void;
  activeSubsystems: SuitSubsystemSpec[];
  selected: SuitSubsystemSpec;
  onSelectSubsystem: (id: SuitSubsystemId) => void;
  checkedSet: Set<string>;
  getStepsForSubsystem: (id: SuitSubsystemId) => SuitBuildStep[];
  onToggleStep: (stepId: string) => void;
  onAddCustomStep: (label: string) => void;
  onDeleteCustomStep: (stepId: string) => void;
  summary: {
    totalMassKg: number;
    peakPowerKw: number;
    totalBomUsd: number;
    avgTrl: number;
    thrustToWeight: number | null;
  };
  overallPct: number;
  selectedElement: string | null;
  onSelectElement: (sym: string) => void;
  onAskJarvis?: () => void;
  onCreateTask?: () => void;
  taskBusy: boolean;
  taskAddedLabel: string;
  onClose: () => void;
}

function formatUsd(val: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(val);
}

export function SuitLabFullWorkstation({
  mode,
  onChangeMode,
  activeSubsystems,
  selected,
  onSelectSubsystem,
  checkedSet,
  getStepsForSubsystem,
  onToggleStep,
  onAddCustomStep,
  onDeleteCustomStep,
  summary,
  overallPct,
  selectedElement,
  onSelectElement,
  onAskJarvis,
  onCreateTask,
  taskBusy,
  taskAddedLabel,
  onClose,
}: SuitLabFullWorkstationProps) {
  const [rightTab, setRightTab] = useState<'log' | 'bom'>('log');
  const [draftStep, setDraftStep] = useState('');

  const selectedSteps = getStepsForSubsystem(selected.id);
  const selectedDone = selectedSteps.filter((s) => checkedSet.has(s.id)).length;
  const selectedBom = getSubsystemBomTotal(selected);
  const activeElement = SUIT_ELEMENTS.find((e) => e.symbol === selectedElement) ?? null;

  const setBarItems = [
    {
      code: 'SET 09 B-1',
      label: `EXO ${overallPct}%`,
      pct: overallPct,
      tone: 'blue' as const,
    },
    {
      code: 'SET 09 B-2',
      label: `${selected.code} ${selectedSteps.length > 0 ? Math.round((selectedDone / selectedSteps.length) * 100) : 0}%`,
      pct: selectedSteps.length > 0 ? Math.round((selectedDone / selectedSteps.length) * 100) : 0,
      tone: 'teal' as const,
    },
    {
      code: 'SET 10 Y-1',
      label: mode === 'flight_rig' ? `T/W ${summary.thrustToWeight}:1` : `${summary.peakPowerKw} kW`,
      pct: mode === 'flight_rig' ? Math.min(100, Math.round((summary.thrustToWeight ?? 1) * 58)) : Math.min(100, Math.round((summary.peakPowerKw / 8) * 100)),
      tone: 'rose' as const,
    },
  ];

  const handleSubmitStep = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draftStep.trim();
    if (!clean) return;
    onAddCustomStep(clean);
    setDraftStep('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#030C12] text-[#D8EEF2] overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Mark IV Suit Lab Diagnostic Workstation"
    >
      {/* Subtle Background Lab Grid */}
      <div
        className="pointer-events-none absolute inset-0 opacity-40"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(103,188,200,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(103,188,200,0.06) 1px, transparent 1px)',
          backgroundSize: '28px 28px',
        }}
      />

      {/* Top Industrial Micro Telemetry Bar */}
      <header className="relative z-10 flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-b border-[#4D7F8E]/45 bg-[#071923] shrink-0">
        <div className="flex flex-wrap items-center gap-2 text-[9px] font-mono tracking-[0.14em] uppercase">
          <span className="px-1.5 py-0.5 bg-[#3B6270] text-[#E6F7FA] font-semibold">
            MENU 34.A
          </span>
          <span className="px-1.5 py-0.5 border border-[#4D7F8E]/40 text-[#9AC6CF]">
            MARK IV // EXO-LAB
          </span>
          <span className="px-1.5 py-0.5 border border-[#4D7F8E]/40 text-[#D6A954] tabular-nums">
            {summary.totalMassKg} KG
          </span>
          <span className="px-1.5 py-0.5 border border-[#4D7F8E]/40 text-[#76A672] tabular-nums">
            {formatUsd(summary.totalBomUsd)}
          </span>
          <span className="hidden sm:inline px-1.5 py-0.5 border border-[#4D7F8E]/40 text-[#8CC4E0] tabular-nums">
            TRL {summary.avgTrl}/9
          </span>
          <span className="hidden md:inline text-[#6A99A5] tabular-nums">
            SYST · {selected.code}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="flex items-center border border-[#4D7F8E]/45 bg-[#040E14] p-0.5">
            <button
              type="button"
              onClick={() => {
                playStarkCue('nav');
                onChangeMode('ground_exo');
              }}
              className={`px-2 py-0.5 text-[9px] font-mono uppercase tracking-wider transition-colors ${
                mode === 'ground_exo'
                  ? 'bg-[#3B6270] text-[#F0FDFF]'
                  : 'text-[#7EA8B3] hover:text-[#D8EEF2]'
              }`}
            >
              Ground Exo
            </button>
            <button
              type="button"
              onClick={() => {
                playStarkCue('nav');
                onChangeMode('flight_rig');
              }}
              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[9px] font-mono uppercase tracking-wider transition-colors ${
                mode === 'flight_rig'
                  ? 'bg-[#6E3944] text-[#F7E6E9]'
                  : 'text-[#7EA8B3] hover:text-[#D8EEF2]'
              }`}
            >
              <Flame className="w-2.5 h-2.5" />
              Flight Rig
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              playStarkCue('nav');
              onClose();
            }}
            aria-label="Exit full Suit Lab"
            className="inline-flex items-center gap-1 px-2 py-1 border border-[#4D7F8E]/45 bg-[#0A1F2B] hover:border-[#7ECAD6] text-[10px] font-mono uppercase text-[#D8EEF2] transition-colors"
          >
            <X className="w-3.5 h-3.5" />
            Close
          </button>
        </div>
      </header>

      {/* Main Multi-Panel Mark IV Grid */}
      <div className="relative z-10 flex-1 min-h-0 overflow-y-auto p-3 grid grid-cols-1 lg:grid-cols-12 gap-2.5">
        {/* LEFT 8 COLS: 2 Rows of Iconic Mark IV Diagnostic Panels */}
        <div className="lg:col-span-8 flex flex-col gap-2.5 min-h-0">
          {/* Top Row: TEST 10 A. | TEST 34 A. (META DATA) | TEST 15 A. | TEST 45 A. */}
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-2.5">
            <MarkPanelFrame
              title="MARK IV / TEST 10 A."
              tag="FRONT"
              className="h-64"
              bodyClassName="p-1.5 flex items-center justify-center"
            >
              <FrontSuitXRaySvg
                variant="xray"
                subsystems={activeSubsystems}
                selectedId={selected.id}
                checkedSet={checkedSet}
                flightMode={mode === 'flight_rig'}
                onSelect={(id) => {
                  playStarkCue('nav');
                  onSelectSubsystem(id);
                }}
              />
            </MarkPanelFrame>

            <MarkPanelFrame
              title="META DATA 10.09."
              tag="ALLOC"
              accent="slate"
              className="h-64"
              bodyClassName="p-1.5 flex flex-col items-center justify-center gap-1"
            >
              <div className="w-full h-44">
                <MetaDataRadialSvg
                  subsystems={activeSubsystems}
                  selectedId={selected.id}
                  onSelect={(id) => {
                    playStarkCue('nav');
                    onSelectSubsystem(id);
                  }}
                />
              </div>
              <div className="text-[8px] font-mono tracking-wider uppercase text-[#8CC4E0] tabular-nums">
                {selected.code} · {formatUsd(selectedBom)}
              </div>
            </MarkPanelFrame>

            <MarkPanelFrame
              title="MARK IV / TEST 15 A."
              tag="STRESS"
              accent="rose"
              className="h-64"
              bodyClassName="p-1.5 flex items-center justify-center"
            >
              <FrontSuitXRaySvg
                variant="stress"
                subsystems={activeSubsystems}
                selectedId={selected.id}
                checkedSet={checkedSet}
                flightMode={mode === 'flight_rig'}
                onSelect={(id) => {
                  playStarkCue('nav');
                  onSelectSubsystem(id);
                }}
              />
            </MarkPanelFrame>

            <MarkPanelFrame
              title="MARK IV / TEST 45 A."
              tag="CORE"
              accent="amber"
              className="h-64"
              bodyClassName="p-1.5 flex items-center justify-center"
            >
              <CoreCutawaySvg selectedSubsystem={selected} mode={mode} />
            </MarkPanelFrame>
          </div>

          {/* Bottom Row: Node Flow Graph | TEST 85 A. | TEST 18 A. | TEST 14 A. */}
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-2.5 flex-1 min-h-[250px]">
            {/* Node-Flow Patch Connector Panel */}
            <MarkPanelFrame
              title="MERGE PR. // NODES"
              tag="FLOW"
              className="min-h-[240px]"
              bodyClassName="p-2.5 flex flex-col justify-between gap-2"
            >
              <div className="relative flex-1 min-h-[160px]">
                {/* Curved bezier patch wires */}
                <svg
                  viewBox="0 0 180 180"
                  className="pointer-events-none absolute inset-0 w-full h-full opacity-55"
                  aria-hidden="true"
                >
                  <path d="M 90 12 C 40 35, 30 62, 60 88" fill="none" stroke="#67BCC8" strokeWidth="1" />
                  <path d="M 90 12 C 138 35, 148 64, 120 96" fill="none" stroke="#D6A954" strokeWidth="1" />
                  <path d="M 60 88 C 52 124, 92 140, 90 166" fill="none" stroke="#76A672" strokeWidth="1" />
                  <path d="M 120 96 C 122 128, 102 144, 90 166" fill="none" stroke="#B85464" strokeWidth="1" />
                </svg>

                <div className="relative z-10 flex flex-col gap-1.5">
                  {activeSubsystems.map((sub, i) => {
                    const active = sub.id === selected.id;
                    const steps = getStepsForSubsystem(sub.id);
                    const done = steps.filter((s) => checkedSet.has(s.id)).length;
                    return (
                      <button
                        key={`node-${sub.id}`}
                        type="button"
                        onClick={() => {
                          playStarkCue('nav');
                          onSelectSubsystem(sub.id);
                        }}
                        className={`flex items-center justify-between px-2 py-1 border text-[9px] font-mono tracking-wider uppercase transition-all ${
                          active
                            ? 'bg-[#3B6270] border-[#D8EEF2] text-[#F2FDFF]'
                            : 'bg-[#09202C]/90 border-[#4D7F8E]/45 text-[#9AC6CF] hover:border-[#7ECAD6]'
                        }`}
                      >
                        <span className="truncate">
                          A.0{i + 1} · {sub.shortLabel}
                        </span>
                        <span className="tabular-nums opacity-80 ml-1">
                          {done}/{steps.length}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="text-[8px] font-mono text-[#6F9BA6] uppercase tracking-wider">
                Click node to trace bus
              </div>
            </MarkPanelFrame>

            {/* TEST 85 A. Selected Module Engineering Dossier */}
            <MarkPanelFrame
              title={`MARK IV / TEST 85 A.`}
              tag={selected.code}
              className="min-h-[240px]"
              bodyClassName="p-2.5 flex flex-col justify-between gap-2"
            >
              <div className="space-y-1.5">
                <div className="text-xs font-display font-semibold text-[#EAF8FA]">
                  {selected.name}
                </div>
                <p className="text-[10px] text-[#9CC0C9] leading-relaxed">
                  {selected.summary}
                </p>
                <div className="text-[9px] font-mono text-[#76A672] pt-1 border-t border-[#3B6270]/35">
                  REF: {selected.realWorldRef}
                </div>
              </div>

              <div className="border border-[#B85464]/45 bg-[#6E3944]/25 p-2 flex items-start gap-1.5 text-[9px] text-[#EED0D6] leading-snug">
                <AlertTriangle className="w-3 h-3 text-[#D68593] shrink-0 mt-0.5" />
                <span>{selected.safetyNote}</span>
              </div>
            </MarkPanelFrame>

            {/* TEST 18 A. Side Profile Elevation */}
            <MarkPanelFrame
              title="MARK IV / TEST 18 A."
              tag="PROFILE"
              className="min-h-[240px]"
              bodyClassName="p-1.5 flex flex-col items-center justify-between"
            >
              <div className="w-full flex-1 min-h-0">
                <ProfileSuitSvg
                  selectedId={selected.id}
                  onSelect={(id) => {
                    playStarkCue('nav');
                    onSelectSubsystem(id);
                  }}
                />
              </div>
              <div className="text-[8px] font-mono tracking-[0.14em] uppercase text-[#9AC6CF]">
                ELEM. TEST INITIATED
              </div>
            </MarkPanelFrame>

            {/* TEST 14 A. Node Calibration Grid */}
            <MarkPanelFrame
              title="MARK IV / TEST 14 A."
              tag="CALIB"
              accent="sage"
              className="min-h-[240px]"
              bodyClassName="p-1.5 flex items-center justify-center"
            >
              <FrontSuitXRaySvg
                variant="matrix"
                subsystems={activeSubsystems}
                selectedId={selected.id}
                checkedSet={checkedSet}
                flightMode={mode === 'flight_rig'}
                onSelect={(id) => {
                  playStarkCue('nav');
                  onSelectSubsystem(id);
                }}
              />
            </MarkPanelFrame>
          </div>
        </div>

        {/* RIGHT 4 COLS: Periodic Elements + SET Bars + EXTRAPOLATION ENGAGED Build Log/BOM */}
        <div className="lg:col-span-4 flex flex-col gap-2.5 min-h-0">
          {/* Periodic Elements Panel */}
          <MarkPanelFrame
            title="LINEAR REGRESSION // MATERIALS"
            tag="ELEM"
            bodyClassName="p-2.5 space-y-2"
          >
            <PeriodicElementsGrid
              selectedId={selected.id}
              selectedElement={selectedElement}
              onSelectElement={onSelectElement}
            />
            <div className="border border-[#4D7F8E]/30 bg-[#040E14] px-2 py-1.5 text-[10px] font-mono text-[#A6CDD6]">
              {activeElement ? (
                <>
                  <span className="text-[#D6A954] font-semibold">
                    {activeElement.symbol} ({activeElement.name}):
                  </span>{' '}
                  {activeElement.role}
                </>
              ) : (
                'Click an element tile to inspect its role in this suit module.'
              )}
            </div>
          </MarkPanelFrame>

          {/* Stacked SET Status Bars & Patch Keys */}
          <div className="grid grid-cols-12 gap-2.5">
            <div className="col-span-7">
              <StackedSetBars items={setBarItems} />
            </div>
            <div className="col-span-5 border border-[#4D7F8E]/35 bg-[#06141C] p-2 flex flex-col justify-between gap-1.5">
              <div className="grid grid-cols-2 gap-1">
                {activeSubsystems.slice(0, 4).map((sub, idx) => (
                  <button
                    key={`patch-${sub.id}`}
                    type="button"
                    onClick={() => {
                      playStarkCue('nav');
                      onSelectSubsystem(sub.id);
                    }}
                    className={`py-1 text-[9px] font-mono border uppercase transition-colors ${
                      sub.id === selected.id
                        ? 'bg-[#6E3944] border-[#C46677] text-[#FCEEF0]'
                        : 'bg-[#0C2634] border-[#4D7F8E]/40 text-[#9CC0C9] hover:border-[#7ECAD6]'
                    }`}
                  >
                    A.0{idx + 3}
                  </button>
                ))}
              </div>
              <div className="text-[8px] font-mono tracking-[0.14em] uppercase text-[#7ECAD6] text-center">
                EXTRAPOLATION ENGAGED
              </div>
            </div>
          </div>

          {/* Interactive Build Log / Parts BOM Panel */}
          <MarkPanelFrame
            title={`EXTRAPOLATION // ${selected.code}`}
            tag={rightTab === 'log' ? `${selectedDone}/${selectedSteps.length}` : formatUsd(selectedBom)}
            className="flex-1 min-h-[260px]"
            bodyClassName="flex flex-col min-h-0"
          >
            <div className="grid grid-cols-2 border-b border-[#4D7F8E]/30 bg-[#040E14] shrink-0">
              <button
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setRightTab('log');
                }}
                className={`py-1.5 text-[9px] font-mono uppercase tracking-[0.14em] transition-colors ${
                  rightTab === 'log'
                    ? 'bg-[#3B6270]/70 text-[#F0FDFF]'
                    : 'text-[#7EA8B3] hover:text-[#D8EEF2]'
                }`}
              >
                Build Log
              </button>
              <button
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setRightTab('bom');
                }}
                className={`py-1.5 text-[9px] font-mono uppercase tracking-[0.14em] transition-colors ${
                  rightTab === 'bom'
                    ? 'bg-[#3B6270]/70 text-[#F0FDFF]'
                    : 'text-[#7EA8B3] hover:text-[#D8EEF2]'
                }`}
              >
                Parts / BOM
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5 min-h-0">
              {rightTab === 'log' ? (
                <>
                  {selectedSteps.map((step) => {
                    const done = checkedSet.has(step.id);
                    const isCustom = step.id.startsWith('cust_');
                    return (
                      <div
                        key={step.id}
                        className={`border px-2 py-1.5 flex items-start gap-2 ${
                          done
                            ? 'border-[#76A672]/45 bg-[#466B5F]/20'
                            : 'border-[#4D7F8E]/30 bg-[#040E14]/90'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onToggleStep(step.id)}
                          aria-label={done ? `Uncheck ${step.label}` : `Complete ${step.label}`}
                          className="mt-0.5 shrink-0 text-[#76A672]"
                        >
                          {done ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#76A672]" />
                          ) : (
                            <Circle className="w-3.5 h-3.5 text-[#5D8793]" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleStep(step.id)}
                          className={`flex-1 text-left text-[11px] leading-snug ${
                            done ? 'line-through text-[#6E929B]' : 'text-[#D8EEF2]'
                          }`}
                        >
                          {step.label}
                        </button>
                        {isCustom && (
                          <button
                            type="button"
                            onClick={() => onDeleteCustomStep(step.id)}
                            aria-label="Remove custom step"
                            className="text-[#6E929B] hover:text-[#C46677] shrink-0"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    );
                  })}

                  <form onSubmit={handleSubmitStep} className="flex items-center gap-1.5 pt-1">
                    <input
                      type="text"
                      maxLength={120}
                      value={draftStep}
                      onChange={(e) => setDraftStep(e.target.value)}
                      placeholder="Append fabrication step..."
                      className="flex-1 min-w-0 bg-[#040E14] border border-[#4D7F8E]/40 px-2 py-1 text-[11px] text-[#E6F7FA] placeholder:text-[#5B828D] focus:outline-none focus:border-[#7ECAD6]"
                    />
                    <button
                      type="submit"
                      disabled={!draftStep.trim()}
                      aria-label="Add build step"
                      className="px-2 py-1 bg-[#466B5F] hover:bg-[#568273] text-[#EFFBF7] disabled:opacity-40"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </form>
                </>
              ) : (
                selected.bom.map((part) => (
                  <div
                    key={part.part}
                    className="border border-[#4D7F8E]/30 bg-[#040E14]/90 px-2.5 py-2 space-y-0.5"
                  >
                    <div className="flex items-start justify-between gap-2 text-[11px]">
                      <span className="font-medium text-[#E6F7FA]">{part.part}</span>
                      <span className="font-mono tabular-nums text-[#D6A954] shrink-0">
                        {formatUsd(part.estCostUsd)}
                      </span>
                    </div>
                    <div className="text-[10px] text-[#8BB3BE]">{part.spec}</div>
                  </div>
                ))
              )}
            </div>

            <div className="grid grid-cols-2 gap-1.5 p-2 border-t border-[#4D7F8E]/30 bg-[#071923] shrink-0">
              {onAskJarvis && (
                <button
                  type="button"
                  onClick={() => {
                    onAskJarvis();
                    onClose();
                  }}
                  className="inline-flex items-center justify-center gap-1 py-1.5 bg-[#3B6270] hover:bg-[#4B798A] border border-[#7ECAD6]/45 text-[10px] font-mono uppercase tracking-wider text-[#F2FDFF]"
                >
                  <Sparkles className="w-3 h-3" />
                  Ask Engineer
                </button>
              )}
              {onCreateTask && (
                <button
                  type="button"
                  disabled={taskBusy}
                  onClick={onCreateTask}
                  className="inline-flex items-center justify-center gap-1 py-1.5 bg-[#0A1F2B] hover:bg-[#133244] border border-[#76A672]/55 text-[10px] font-mono uppercase tracking-wider text-[#C6E8C4] disabled:opacity-50"
                >
                  {taskAddedLabel ? (
                    <ShieldCheck className="w-3 h-3" />
                  ) : (
                    <ClipboardPlus className="w-3 h-3" />
                  )}
                  {taskAddedLabel || (taskBusy ? 'Saving...' : 'Add Task')}
                </button>
              )}
            </div>
          </MarkPanelFrame>
        </div>
      </div>
    </div>
  );
}
