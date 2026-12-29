import type { ReactNode } from 'react';
import {
  getSubsystemBomTotal,
  type SuitBuildMode,
  type SuitSubsystemId,
  type SuitSubsystemSpec,
} from '../../data/ironManSuitBlueprint';

export const SUIT_RENDER_ASSETS = {
  frontXray: '/assets/suit/test10_front_xray.png',
  frontStress: '/assets/suit/test15_front_stress.png',
  frontMatrix: '/assets/suit/test14_front_matrix.png',
  profileSide: '/assets/suit/test18_profile_side.png',
  coreCutaway: '/assets/suit/test45_core_cutaway.png',
  chestDiag: '/assets/suit/test85_chest_diag.png',
} as const;

export type SuitFinishPreset = 'hud_xray' | 'crimson_gold' | 'stealth_ti' | 'silver_proto';

export const SUIT_FINISH_FILTERS: Record<SuitFinishPreset, { label: string; filter: string; tint?: string }> = {
  hud_xray: {
    label: 'Mark IV HUD',
    filter: 'contrast(1.06) brightness(1.04)',
  },
  crimson_gold: {
    label: 'Crimson-Gold',
    filter: 'saturate(1.45) contrast(1.08) hue-rotate(-28deg) brightness(1.08)',
    tint: 'rgba(180, 42, 42, 0.16)',
  },
  stealth_ti: {
    label: 'Stealth Ti',
    filter: 'saturate(0.32) contrast(1.2) brightness(0.95)',
    tint: 'rgba(18, 32, 44, 0.25)',
  },
  silver_proto: {
    label: 'Silver Proto',
    filter: 'saturate(0.18) contrast(1.12) brightness(1.24)',
    tint: 'rgba(190, 220, 232, 0.12)',
  },
};

export interface ElementTileSpec {
  symbol: string;
  number: number;
  name: string;
  role: string;
  color: string;
  border: string;
  subsystems: SuitSubsystemId[];
}

export const SUIT_ELEMENTS: ElementTileSpec[] = [
  {
    symbol: 'Li',
    number: 3,
    name: 'Lithium',
    role: 'High-discharge 21700 cell chemistry (48V pack)',
    color: 'rgba(142, 62, 75, 0.34)',
    border: 'rgba(196, 73, 90, 0.65)',
    subsystems: ['core'],
  },
  {
    symbol: 'Ti',
    number: 22,
    name: 'Titanium',
    role: 'Grade-5 Ti-6Al-4V spine truss & high-load hinges',
    color: 'rgba(67, 107, 120, 0.38)',
    border: 'rgba(103, 188, 200, 0.65)',
    subsystems: ['torso', 'legs', 'flight'],
  },
  {
    symbol: 'Cu',
    number: 29,
    name: 'Copper',
    role: 'High-current BLDC windings & busbar conductors',
    color: 'rgba(185, 130, 68, 0.34)',
    border: 'rgba(214, 169, 84, 0.65)',
    subsystems: ['core', 'arms', 'legs'],
  },
  {
    symbol: 'Al',
    number: 13,
    name: 'Aluminum',
    role: '7075-T6 brackets, CNC heatsink ring & gauntlets',
    color: 'rgba(84, 126, 138, 0.34)',
    border: 'rgba(130, 195, 206, 0.58)',
    subsystems: ['core', 'torso', 'arms'],
  },
  {
    symbol: 'C',
    number: 6,
    name: 'Carbon',
    role: 'Prepreg carbon armor shells & braided leg struts',
    color: 'rgba(65, 92, 102, 0.4)',
    border: 'rgba(148, 179, 188, 0.55)',
    subsystems: ['helmet', 'torso', 'legs'],
  },
  {
    symbol: 'Sc',
    number: 21,
    name: 'Scandium',
    role: 'Aerospace Al-Sc alloy heat shrouds & gimbals',
    color: 'rgba(104, 138, 92, 0.32)',
    border: 'rgba(132, 184, 118, 0.6)',
    subsystems: ['flight'],
  },
  {
    symbol: 'Si',
    number: 14,
    name: 'Silicon',
    role: 'Waveguide micro-OLED optics, IMUs & FOC drivers',
    color: 'rgba(72, 96, 128, 0.36)',
    border: 'rgba(116, 152, 200, 0.6)',
    subsystems: ['helmet', 'arms', 'legs'],
  },
  {
    symbol: 'Ta',
    number: 73,
    name: 'Tantalum',
    role: 'High-temp capacitors & turbine ECU protection',
    color: 'rgba(67, 107, 120, 0.42)',
    border: 'rgba(103, 188, 200, 0.7)',
    subsystems: ['core', 'flight'],
  },
];

export const SECTOR_COLORS: Record<SuitSubsystemId, string> = {
  helmet: '#67BCC8',
  core: '#D6A954',
  torso: '#5A8FA0',
  arms: '#76A672',
  legs: '#486F82',
  flight: '#B85464',
};

// Coordinates aligned precisely to the real Mark IV front renders (0-100% box)
export const FRONT_HOTSPOTS: Record<SuitSubsystemId, { x: number; y: number }> = {
  helmet: { x: 50, y: 15 },
  core: { x: 50, y: 31 },
  torso: { x: 50, y: 42 },
  arms: { x: 28, y: 45 },
  legs: { x: 58, y: 69 },
  flight: { x: 74, y: 35 },
};

export const PROFILE_HOTSPOTS: Partial<Record<SuitSubsystemId, { x: number; y: number }>> = {
  helmet: { x: 54, y: 14 },
  core: { x: 55, y: 34 },
  torso: { x: 42, y: 41 },
  arms: { x: 50, y: 50 },
  legs: { x: 50, y: 74 },
};

export function MarkPanelFrame({
  title,
  tag,
  accent = 'slate',
  className = '',
  bodyClassName = '',
  onHeaderClick,
  children,
}: {
  title: string;
  tag?: string;
  accent?: 'slate' | 'rose' | 'sage' | 'amber';
  className?: string;
  bodyClassName?: string;
  onHeaderClick?: () => void;
  children: ReactNode;
}) {
  const headerTone =
    accent === 'rose'
      ? 'bg-[#6E3944]/85 text-[#F2DCE0]'
      : accent === 'sage'
        ? 'bg-[#466B5F]/85 text-[#DCEEE7]'
        : accent === 'amber'
          ? 'bg-[#6E5C38]/85 text-[#F4EAD2]'
          : 'bg-[#3B6270]/85 text-[#D8EEF2]';

  return (
    <div
      className={`relative border border-[#4D7F8E]/38 bg-[#041018] flex flex-col min-h-0 overflow-hidden ${className}`}
    >
      {/* Corner Calibration Reticles */}
      <span className="pointer-events-none absolute top-0 left-0 w-1.5 h-1.5 border-t border-l border-[#7ECAD6]/65 z-20" />
      <span className="pointer-events-none absolute top-0 right-0 w-1.5 h-1.5 border-t border-r border-[#7ECAD6]/65 z-20" />
      <span className="pointer-events-none absolute bottom-0 left-0 w-1.5 h-1.5 border-b border-l border-[#7ECAD6]/65 z-20" />
      <span className="pointer-events-none absolute bottom-0 right-0 w-1.5 h-1.5 border-b border-r border-[#7ECAD6]/65 z-20" />

      {/* Sharp Steel Header Strip */}
      <div
        onClick={onHeaderClick}
        className={`flex items-center justify-between gap-2 px-2 py-1 border-b border-[#67BCC8]/25 shrink-0 ${headerTone} ${
          onHeaderClick ? 'cursor-pointer hover:brightness-110 transition-[filter]' : ''
        }`}
      >
        <span className="text-[9px] font-mono font-semibold tracking-[0.14em] uppercase truncate">
          {title}
        </span>
        {tag && (
          <span className="text-[8px] font-mono tracking-[0.1em] uppercase opacity-80 shrink-0 tabular-nums">
            {tag}
          </span>
        )}
      </div>

      {/* Diagnostic Dot-Matrix Strip */}
      <div className="flex items-center justify-between px-2 py-0.5 bg-[#030C12] border-b border-[#3B6270]/30 shrink-0">
        <div className="flex items-center gap-1">
          <span className="w-1 h-1 bg-[#7ECAD6]/75" />
          <span className="w-1 h-1 bg-[#7ECAD6]/45" />
          <span className="w-1 h-1 bg-[#7ECAD6]/20" />
          <span className="w-4 h-px bg-[#67BCC8]/30 ml-1" />
        </div>
        <div className="flex items-center gap-1">
          <span className="w-3 h-px bg-[#B85464]/50" />
          <span className="w-1 h-1 rounded-full bg-[#D6A954]/75" />
        </div>
      </div>

      <div className={`relative flex-1 min-h-0 ${bodyClassName}`}>{children}</div>
    </div>
  );
}

export function FrontSuitXRaySvg({
  variant = 'xray',
  subsystems,
  selectedId,
  checkedSet,
  flightMode,
  onSelect,
  finish = 'hud_xray',
  showNodes = true,
  className = 'w-full h-full',
}: {
  variant?: 'xray' | 'stress' | 'matrix';
  subsystems: SuitSubsystemSpec[];
  selectedId: SuitSubsystemId;
  checkedSet: Set<string>;
  flightMode: boolean;
  onSelect: (id: SuitSubsystemId) => void;
  finish?: SuitFinishPreset;
  showNodes?: boolean;
  className?: string;
}) {
  const src =
    variant === 'stress'
      ? SUIT_RENDER_ASSETS.frontStress
      : variant === 'matrix'
        ? SUIT_RENDER_ASSETS.frontMatrix
        : SUIT_RENDER_ASSETS.frontXray;

  const finishCfg = SUIT_FINISH_FILTERS[finish];
  const activeCoord = FRONT_HOTSPOTS[selectedId] ?? { x: 50, y: 31 };

  return (
    <div className={`relative overflow-hidden bg-[#041018] ${className}`}>
      <img
        src={src}
        alt={`Mark IV front diagnostic ${variant}`}
        draggable={false}
        style={{ filter: finishCfg.filter }}
        className="w-full h-full object-cover object-top select-none"
      />

      {finishCfg.tint && (
        <div
          className="pointer-events-none absolute inset-0 mix-blend-color"
          style={{ backgroundColor: finishCfg.tint }}
        />
      )}

      {/* Subtle vignette to blend seamlessly into Mark IV frame */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 42%, transparent 45%, rgba(4,16,24,0.58) 100%)',
        }}
      />

      {flightMode && (
        <div className="pointer-events-none absolute top-1.5 right-1.5 px-1 py-0.5 bg-[#6E3944]/85 border border-[#C46677]/65 text-[7px] font-mono uppercase tracking-wider text-[#FBECEF]">
          TURBINE
        </div>
      )}

      {showNodes && (
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full"
          role="group"
          aria-label="Interactive suit subsystem hotspots"
        >
          {/* Power bus line from reactor core to active node */}
          {selectedId !== 'core' && (
            <line
              x1="50"
              y1="31"
              x2={activeCoord.x}
              y2={activeCoord.y}
              stroke="#7ECAD6"
              strokeWidth="0.6"
              strokeDasharray="2 1.5"
              opacity="0.9"
            />
          )}

          {subsystems.map((sub) => {
            const pt = FRONT_HOTSPOTS[sub.id];
            const active = sub.id === selectedId;
            const done = sub.steps.length > 0 && sub.steps.every((s) => checkedSet.has(s.id));
            const color = active ? (sub.flightAddon ? '#E06C7D' : '#D6A954') : done ? '#76A672' : '#7ECAD6';

            return (
              <g
                key={sub.id}
                onClick={() => onSelect(sub.id)}
                className="cursor-pointer"
                role="button"
                tabIndex={0}
                aria-label={`Select ${sub.name}`}
              >
                {active && (
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r="5.2"
                    fill="none"
                    stroke={color}
                    strokeWidth="0.6"
                  />
                )}
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={active ? 2.5 : 1.7}
                  fill={active ? color : 'rgba(6,20,28,0.85)'}
                  stroke={color}
                  strokeWidth="0.7"
                />
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

export function ProfileSuitSvg({
  selectedId,
  onSelect,
  finish = 'hud_xray',
  showNodes = true,
  className = 'w-full h-full',
}: {
  selectedId: SuitSubsystemId;
  onSelect: (id: SuitSubsystemId) => void;
  finish?: SuitFinishPreset;
  showNodes?: boolean;
  className?: string;
}) {
  const finishCfg = SUIT_FINISH_FILTERS[finish];
  return (
    <div className={`relative overflow-hidden bg-[#041018] ${className}`}>
      <img
        src={SUIT_RENDER_ASSETS.profileSide}
        alt="Mark IV side profile elevation"
        draggable={false}
        style={{ filter: finishCfg.filter }}
        className="w-full h-full object-cover object-top select-none"
      />
      {finishCfg.tint && (
        <div
          className="pointer-events-none absolute inset-0 mix-blend-color"
          style={{ backgroundColor: finishCfg.tint }}
        />
      )}
      {showNodes && (
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full">
          {(Object.entries(PROFILE_HOTSPOTS) as Array<[SuitSubsystemId, { x: number; y: number }]>).map(
            ([id, pt]) => {
              const active = id === selectedId;
              return (
                <g
                  key={id}
                  onClick={() => onSelect(id)}
                  className="cursor-pointer"
                  role="button"
                  tabIndex={0}
                  aria-label={`Inspect ${id}`}
                >
                  {active && (
                    <circle cx={pt.x} cy={pt.y} r="4.8" fill="none" stroke="#D6A954" strokeWidth="0.7" />
                  )}
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={active ? 2.4 : 1.5}
                    fill={active ? '#D6A954' : 'rgba(6,20,28,0.8)'}
                    stroke="#7ECAD6"
                    strokeWidth="0.7"
                  />
                </g>
              );
            },
          )}
        </svg>
      )}
    </div>
  );
}

export function CoreCutawaySvg({
  selectedSubsystem,
  mode,
  variant = 'core',
  finish = 'hud_xray',
  powerPct = 82,
  className = 'w-full h-full',
}: {
  selectedSubsystem: SuitSubsystemSpec;
  mode: SuitBuildMode;
  variant?: 'core' | 'diag';
  finish?: SuitFinishPreset;
  powerPct?: number;
  className?: string;
}) {
  const src = variant === 'diag' ? SUIT_RENDER_ASSETS.chestDiag : SUIT_RENDER_ASSETS.coreCutaway;
  const finishCfg = SUIT_FINISH_FILTERS[finish];
  const glowAlpha = Math.max(0.05, Math.min(0.6, (powerPct / 100) * 0.5));
  const glowColor = mode === 'flight_rig' ? `rgba(214,169,84,${glowAlpha})` : `rgba(103,188,200,${glowAlpha})`;

  return (
    <div className={`relative overflow-hidden bg-[#041018] ${className}`}>
      <img
        src={src}
        alt={`Mark IV chest core ${variant}`}
        draggable={false}
        style={{ filter: finishCfg.filter }}
        className="w-full h-full object-cover object-center select-none"
      />
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(circle at 50% 48%, ${glowColor} 0%, transparent 56%)`,
        }}
      />
      <div className="pointer-events-none absolute bottom-1 inset-x-1.5 flex items-center justify-between text-[7px] font-mono uppercase tracking-wider text-[#CFE9EE]/85 drop-shadow">
        <span>{selectedSubsystem.code}</span>
        <span>{powerPct}% PWR</span>
      </div>
    </div>
  );
}

export function MetaDataRadialSvg({
  subsystems,
  selectedId,
  onSelect,
  className = 'w-full h-full',
}: {
  subsystems: SuitSubsystemSpec[];
  selectedId: SuitSubsystemId;
  onSelect: (id: SuitSubsystemId) => void;
  className?: string;
}) {
  const totalBom = Math.max(1, subsystems.reduce((sum, s) => sum + getSubsystemBomTotal(s), 0));
  const cx = 100;
  const cy = 100;
  const stepAngle = (Math.PI * 2) / Math.max(1, subsystems.length);

  const slices = subsystems.map((sub, idx) => {
    const start = idx * stepAngle - Math.PI / 2;
    const end = start + stepAngle - 0.05;
    const bomRatio = getSubsystemBomTotal(sub) / totalBom;
    const outerR = Math.min(82, Math.max(48, 48 + bomRatio * 85));
    const innerR = 26;
    const x1 = cx + outerR * Math.cos(start);
    const y1 = cy + outerR * Math.sin(start);
    const x2 = cx + outerR * Math.cos(end);
    const y2 = cy + outerR * Math.sin(end);
    const x3 = cx + innerR * Math.cos(end);
    const y3 = cy + innerR * Math.sin(end);
    const x4 = cx + innerR * Math.cos(start);
    const y4 = cy + innerR * Math.sin(start);
    const path = `M ${x1} ${y1} A ${outerR} ${outerR} 0 0 1 ${x2} ${y2} L ${x3} ${y3} A ${innerR} ${innerR} 0 0 0 ${x4} ${y4} Z`;
    const mid = (start + end) / 2;
    return {
      sub,
      path,
      labelX: cx + (outerR + 8) * Math.cos(mid),
      labelY: cy + (outerR + 8) * Math.sin(mid),
    };
  });

  return (
    <svg viewBox="0 0 200 200" className={`${className} select-none`} role="img" aria-label="META DATA radial subsystem allocation">
      <rect width="200" height="200" fill="#041018" />
      <circle cx={cx} cy={cy} r="84" fill="none" stroke="rgba(103,188,200,0.16)" strokeWidth="0.8" />
      <circle cx={cx} cy={cy} r="62" fill="none" stroke="rgba(103,188,200,0.12)" strokeWidth="0.7" strokeDasharray="3 3" />
      <circle cx={cx} cy={cy} r="22" fill="#030C12" stroke="rgba(126,202,214,0.55)" strokeWidth="1.2" />
      <circle cx={cx} cy={cy} r="7" fill="rgba(126,202,214,0.35)" stroke="#D8EEF2" strokeWidth="1" />

      {slices.map(({ sub, path, labelX, labelY }) => {
        const active = sub.id === selectedId;
        const fill = SECTOR_COLORS[sub.id];
        return (
          <g key={sub.id} onClick={() => onSelect(sub.id)} className="cursor-pointer">
            <path
              d={path}
              fill={fill}
              fillOpacity={active ? 0.88 : 0.44}
              stroke={active ? '#F0FDFF' : 'rgba(103,188,200,0.3)'}
              strokeWidth={active ? 1.4 : 0.7}
            />
            <text
              x={labelX}
              y={labelY}
              textAnchor="middle"
              dominantBaseline="middle"
              fill={active ? '#F0FDFF' : '#94BBC3'}
              fontSize="7"
              fontFamily="JetBrains Mono"
            >
              {sub.code.slice(-3)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function PeriodicElementsGrid({
  selectedId,
  selectedElement,
  onSelectElement,
  compact = false,
}: {
  selectedId: SuitSubsystemId;
  selectedElement: string | null;
  onSelectElement: (sym: string) => void;
  compact?: boolean;
}) {
  return (
    <div className={`grid ${compact ? 'grid-cols-4 gap-1' : 'grid-cols-4 gap-1.5'}`}>
      {SUIT_ELEMENTS.map((el) => {
        const matchesSubsystem = el.subsystems.includes(selectedId);
        const isActive = selectedElement === el.symbol;
        return (
          <button
            key={el.symbol}
            type="button"
            onClick={() => onSelectElement(el.symbol)}
            style={{
              backgroundColor: el.color,
              borderColor: isActive ? '#F0FDFF' : matchesSubsystem ? el.border : 'rgba(77,127,142,0.35)',
            }}
            className={`relative border text-left transition-all ${
              compact ? 'px-1.5 py-1' : 'px-2 py-2'
            } ${matchesSubsystem || isActive ? 'opacity-100' : 'opacity-45 hover:opacity-80'}`}
            title={`${el.name}: ${el.role}`}
          >
            <div className="flex items-start justify-between leading-none">
              <span className={`${compact ? 'text-[12px]' : 'text-lg'} font-display font-bold text-[#F0F8FA]`}>
                {el.symbol}
              </span>
              <span className="text-[8px] font-mono text-[#CFE6EB]/85 tabular-nums">
                {el.number}
              </span>
            </div>
            <div className="text-[7px] font-mono uppercase tracking-wider text-[#CFE6EB]/80 truncate mt-0.5">
              {el.name}
            </div>
          </button>
        );
      })}
    </div>
  );
}

export function StackedSetBars({
  items,
}: {
  items: Array<{ code: string; label: string; pct: number; tone: 'blue' | 'teal' | 'rose' }>;
}) {
  return (
    <div className="space-y-1.5">
      {items.map((item) => {
        const bg =
          item.tone === 'rose'
            ? 'bg-[#6F3A45]/75 border-[#B85464]/55'
            : item.tone === 'teal'
              ? 'bg-[#3C6C73]/75 border-[#67BCC8]/55'
              : 'bg-[#365C72]/75 border-[#6BA6C8]/55';
        const fill =
          item.tone === 'rose'
            ? 'bg-[#C46677]'
            : item.tone === 'teal'
              ? 'bg-[#7ECAD6]'
              : 'bg-[#8CC4E0]';

        return (
          <div key={item.code} className={`relative border px-2 py-1.5 ${bg}`}>
            <div className="flex items-center justify-between text-[9px] font-mono uppercase tracking-[0.12em] text-[#E6F4F7]">
              <span>{item.code}</span>
              <span className="tabular-nums opacity-90">{item.label}</span>
            </div>
            <div className="mt-1 h-1 w-full bg-[#040E14]/70 overflow-hidden">
              <div className={`h-full ${fill} transition-all duration-300`} style={{ width: `${Math.max(4, Math.min(100, item.pct))}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
