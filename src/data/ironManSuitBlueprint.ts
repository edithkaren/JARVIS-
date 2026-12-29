export type SuitSubsystemId = 'helmet' | 'core' | 'torso' | 'arms' | 'legs' | 'flight';
export type SuitBuildMode = 'ground_exo' | 'flight_rig';

export interface SuitBuildStep {
  id: string;
  label: string;
  phase: 'Design' | 'Fabricate' | 'Integrate' | 'Test';
}

export interface SuitBomPart {
  part: string;
  spec: string;
  estCostUsd: number;
  sourceNote: string;
}

export interface SuitSubsystemSpec {
  id: SuitSubsystemId;
  code: string;
  name: string;
  shortLabel: string;
  trl: number; // Technology Readiness Level 1–9
  massKg: number;
  peakPowerW: number;
  groundOnly: boolean;
  flightAddon?: boolean;
  summary: string;
  realWorldRef: string;
  safetyNote: string;
  nodeX: number; // SVG x (0-200)
  nodeY: number; // SVG y (0-320)
  steps: SuitBuildStep[];
  bom: SuitBomPart[];
}

export const SUIT_SUBSYSTEMS: SuitSubsystemSpec[] = [
  {
    id: 'helmet',
    code: 'MK-H01',
    name: 'HUD Helmet & Optics',
    shortLabel: 'Helmet',
    trl: 8,
    massKg: 1.85,
    peakPowerW: 18,
    groundOnly: false,
    summary:
      'Carbon-Kevlar motorized faceplate housing a binocular waveguide AR display, low-latency depth camera, thermal overlay, and bone-conduction voice array.',
    realWorldRef: 'F-35 HMDS optics · Dual micro-OLED waveguides · Teensy/RPi CM4 HUD driver',
    safetyNote:
      'Always include a mechanical quick-release faceplate latch and passive optical see-through fallback in case of battery loss.',
    nodeX: 100,
    nodeY: 42,
    steps: [
      { id: 'h-1', label: '3D-scan head & model clearance shell in CAD', phase: 'Design' },
      { id: 'h-2', label: 'Print prototype faceplate & tune servo hinge linkage', phase: 'Fabricate' },
      { id: 'h-3', label: 'Mount micro-OLED AR waveguide & FLIR Lepton module', phase: 'Integrate' },
      { id: 'h-4', label: 'Calibrate IMU head-tracking & voice mic noise gate', phase: 'Test' },
    ],
    bom: [
      { part: 'Carbon/Kevlar Shell Layup', spec: '2x2 twill prepreg + EPS liner', estCostUsd: 650, sourceNote: 'Composite supply' },
      { part: 'AR Waveguide Display Kit', spec: 'Binocular 1080p micro-OLED', estCostUsd: 1450, sourceNote: 'Optics distributor' },
      { part: 'Thermal + Depth Camera', spec: 'LWIR module + RGB-D sensor', estCostUsd: 520, sourceNote: 'Robotics vendor' },
      { part: 'Faceplate Servo & Compute', spec: 'Dual metal-gear micro servos + SBC', estCostUsd: 240, sourceNote: 'Electronics supply' },
    ],
  },
  {
    id: 'core',
    code: 'MK-P02',
    name: 'Chest Power Core & BMS',
    shortLabel: 'Power Core',
    trl: 7,
    massKg: 4.4,
    peakPowerW: 4800,
    groundOnly: false,
    summary:
      'High-discharge 48V Li-ion / solid-state battery architecture styled as a concentric chest reactor ring with active cell balancing, CAN bus telemetry, and liquid micro-cooling.',
    realWorldRef: '48V 21700 high-drain pack · VESC/Smart BMS · CNC anodized LED ring housing',
    safetyNote:
      'Use UL-rated cell holders, pyro/blade main fuses, thermal runaway barriers, and an accessible hardware emergency kill switch on the sternum.',
    nodeX: 100,
    nodeY: 104,
    steps: [
      { id: 'c-1', label: 'Calculate continuous & burst current budget (100A peak)', phase: 'Design' },
      { id: 'c-2', label: 'CNC-mill aluminum heatsink ring & insulated cell tray', phase: 'Fabricate' },
      { id: 'c-3', label: 'Wire Smart BMS, CAN telemetry bus & sternum E-stop', phase: 'Integrate' },
      { id: 'c-4', label: 'Run load-bank discharge & thermal camera soak test', phase: 'Test' },
    ],
    bom: [
      { part: '48V High-Drain Cell Pack', spec: '13S3P 21700 Molicel P45B (~650Wh)', estCostUsd: 980, sourceNote: 'Battery specialist' },
      { part: 'Smart BMS & Telemetry', spec: '150A CAN-bus + temp probes', estCostUsd: 290, sourceNote: 'EV components' },
      { part: 'CNC Reactor Ring & Optics', spec: '6061-T6 housing + diffuser LEDs', estCostUsd: 420, sourceNote: 'Machine shop' },
      { part: 'HV Harness & E-Stop Relay', spec: '8 AWG silicone + contactor', estCostUsd: 210, sourceNote: 'Industrial electrical' },
    ],
  },
  {
    id: 'torso',
    code: 'MK-T03',
    name: 'Exo-Chassis & Armor',
    shortLabel: 'Torso Frame',
    trl: 8,
    massKg: 6.2,
    peakPowerW: 40,
    groundOnly: false,
    summary:
      'Load-bearing titanium-aluminum spine truss that routes suit mass down to the hips, wrapped in modular quick-release carbon composite chest and back plates.',
    realWorldRef: 'Grade-5 Ti-6Al-4V / 7075-T6 frame · Prepreg carbon panels · Fidlock magnetic latches',
    safetyNote:
      'Design every joint with physical hard-stops within safe human ROM to eliminate hyperextension risks under powered load.',
    nodeX: 100,
    nodeY: 142,
    steps: [
      { id: 't-1', label: 'FEA-validate spine load paths for 60 kg static payload', phase: 'Design' },
      { id: 't-2', label: 'Waterjet 7075-T6 brackets & cure composite armor shells', phase: 'Fabricate' },
      { id: 't-3', label: 'Fit padded harness & quick-release emergency latches', phase: 'Integrate' },
      { id: 't-4', label: 'Complete full-range mobility & weight transfer trial', phase: 'Test' },
    ],
    bom: [
      { part: 'Spine Truss & Hinges', spec: 'Waterjet 7075-T6 & Ti fasteners', estCostUsd: 1650, sourceNote: 'Metal fabrication' },
      { part: 'Outer Carbon Armor Set', spec: 'Prepreg shell panels + clearcoat', estCostUsd: 2200, sourceNote: 'Composite shop' },
      { part: 'Load-Bearing Harness', spec: 'Adjustable hip belt + D3O pads', estCostUsd: 390, sourceNote: 'Tactical / rescue gear' },
      { part: 'Magnetic Latch Hardware', spec: '12x quick-release fasteners', estCostUsd: 260, sourceNote: 'Specialty hardware' },
    ],
  },
  {
    id: 'arms',
    code: 'MK-A04',
    name: 'Actuator Arms & Gauntlets',
    shortLabel: 'Arms',
    trl: 6,
    massKg: 5.1,
    peakPowerW: 900,
    groundOnly: false,
    summary:
      'Quasi-direct-drive brushless elbow/shoulder torque assist paired with sensorized gauntlets, haptic feedback, and high-output palm LED/emitter modules.',
    realWorldRef: 'Mit-style QDD BLDC actuators · Strain-gauge wrist sensors · Articulated CNC knuckles',
    safetyNote:
      'Cap actuator torque in firmware with current limiting and dead-man wrist switches; never use laser emitters above Class 2.',
    nodeX: 43,
    nodeY: 152,
    steps: [
      { id: 'a-1', label: 'Size planetary gearboxes for 25 Nm continuous elbow assist', phase: 'Design' },
      { id: 'a-2', label: 'Machine forearm cuffs & articulated finger shells', phase: 'Fabricate' },
      { id: 'a-3', label: 'Install BLDC drivers, encoders & safe palm emitter rings', phase: 'Integrate' },
      { id: 'a-4', label: 'Tune admittance control loop for zero-lag lifting', phase: 'Test' },
    ],
    bom: [
      { part: 'QDD BLDC Actuator Pair', spec: '48V 9:1 planetary + FOC ESC', estCostUsd: 1840, sourceNote: 'Robotics actuators' },
      { part: 'Force/Torque Wrist Sensors', spec: 'Dual load cells + IMU', estCostUsd: 480, sourceNote: 'Sensor supplier' },
      { part: 'CNC Gauntlet & Palm Emitters', spec: 'Alum shell + high-CRI LED ring', estCostUsd: 620, sourceNote: 'Custom machining' },
      { part: 'Safety Limit Controllers', spec: 'Hardware torque/current cutoff', estCostUsd: 260, sourceNote: 'Industrial controls' },
    ],
  },
  {
    id: 'legs',
    code: 'MK-L05',
    name: 'Powered Exo Legs & Boots',
    shortLabel: 'Legs',
    trl: 7,
    massKg: 9.8,
    peakPowerW: 1600,
    groundOnly: false,
    summary:
      'Lower-body powered struts with series-elastic knee actuators, ankle pressure insoles, and carbon leaf-spring heels that carry the full suit mass during walking.',
    realWorldRef: 'Sarcos/Hypershell knee assist · Carbon footplates · Dual-axis IMU gait sync',
    safetyNote:
      'Incorporate fail-passive clutch locks so the legs remain free-swinging and balanced if actuator power cuts out mid-stride.',
    nodeX: 128,
    nodeY: 238,
    steps: [
      { id: 'l-1', label: 'Map hip/knee/ankle alignment to operator limb lengths', phase: 'Design' },
      { id: 'l-2', label: 'Fabricate carbon shin struts & reinforced sole plates', phase: 'Fabricate' },
      { id: 'l-3', label: 'Mount knee motors, pressure insoles & passive clutches', phase: 'Integrate' },
      { id: 'l-4', label: 'Run tethered walk-cycle & stair-load endurance test', phase: 'Test' },
    ],
    bom: [
      { part: 'Knee Actuator Modules (x2)', spec: '48V harmonic/planetary 65 Nm', estCostUsd: 3400, sourceNote: 'Robotics supplier' },
      { part: 'Carbon Struts & Ankle Plates', spec: 'Custom braided CF tubing + boots', estCostUsd: 1180, sourceNote: 'Composite supply' },
      { part: 'Gait Force Insoles & IMUs', spec: 'FSR matrix + dual 9-DOF IMU', estCostUsd: 390, sourceNote: 'Biomechanics kit' },
      { part: 'Fail-Passive Joint Brakes', spec: '2x spring-return freewheel locks', estCostUsd: 540, sourceNote: 'Motion control' },
    ],
  },
  {
    id: 'flight',
    code: 'MK-F06',
    name: 'Micro-Turbine Flight Rig',
    shortLabel: 'Flight Rig',
    trl: 5,
    massKg: 14.5,
    peakPowerW: 0,
    groundOnly: false,
    flightAddon: true,
    summary:
      'Arm-mounted vectorable micro-jet turbines plus a backpack core thruster running Jet-A1/kerosene for short hover bursts (~1,000 N combined static thrust).',
    realWorldRef: 'Gravity Industries 5-turbine Daedalus architecture · JetCat P250 / KingTech K260 class',
    safetyNote:
      'High-risk propulsion system: requires aviation fire-rated NOMEX suit, certified flight-test range, hearing protection, and dual kill throttles.',
    nodeX: 158,
    nodeY: 138,
    steps: [
      { id: 'f-1', label: 'Validate thrust-to-weight >= 1.25:1 with full suit mass', phase: 'Design' },
      { id: 'f-2', label: 'Weld heat-shielded arm gimbals & titanium back frame', phase: 'Fabricate' },
      { id: 'f-3', label: 'Plumb fuel bladder, ECUs & thumb dead-man throttle', phase: 'Integrate' },
      { id: 'f-4', label: 'Conduct tethered thrust-stand & hover PID stability runs', phase: 'Test' },
    ],
    bom: [
      { part: 'Micro-Jet Turbines (x4 arm)', spec: '250N-class JetCat/KingTech units', estCostUsd: 24000, sourceNote: 'Turbine manufacturer' },
      { part: 'Back Core Turbine + Mount', spec: '500N+ axial unit + heat shroud', estCostUsd: 16500, sourceNote: 'Aerospace vendor' },
      { part: 'Fuel System & Telemetry ECU', spec: 'Bladder tank, pump, HUD fuel gauge', estCostUsd: 3800, sourceNote: 'Aviation supply' },
      { part: 'Fireproof Rigging & Safety', spec: 'Nomex liner, ceramic shields, kills', estCostUsd: 2900, sourceNote: 'Safety equipment' },
    ],
  },
];

export type SuitUpgradeSlotId = 'alloy_plating' | 'thruster_vectoring' | 'nanotech_reserves';

export type SuitUpgradeConfig = Record<SuitUpgradeSlotId, string>;

export interface SuitUpgradeOption {
  id: string;
  label: string;
  code: string;
  tier: 'STD' | 'MK-II' | 'PRO' | 'APEX';
  massDeltaKg: number;
  powerDeltaKw: number;
  costDeltaUsd: number;
  trlDelta: number;
  metricValue: number; // % armor, % agility, or % nanotech reserve
  metricLabel: string;
  thrustBonusN?: number;
  nanoUnits?: number;
  spec: string;
  note: string;
}

export interface SuitUpgradeSlot {
  id: SuitUpgradeSlotId;
  code: string;
  title: string;
  accent: 'slate' | 'rose' | 'sage' | 'amber';
  defaultOptionId: string;
  options: SuitUpgradeOption[];
}

export const SUIT_UPGRADE_SLOTS: SuitUpgradeSlot[] = [
  {
    id: 'alloy_plating',
    code: 'SLOT 01',
    title: 'Alloy Plating',
    accent: 'slate',
    defaultOptionId: 'carbon_kevlar',
    options: [
      {
        id: 'carbon_kevlar',
        label: 'Carbon-Kevlar',
        code: 'AP-01',
        tier: 'STD',
        massDeltaKg: 0,
        powerDeltaKw: 0,
        costDeltaUsd: 0,
        trlDelta: 0,
        metricValue: 62,
        metricLabel: 'Armor 62%',
        spec: '2x2 twill prepreg composite',
        note: 'Baseline lightweight shell with low thermal mass.',
      },
      {
        id: 'ti_6al_4v',
        label: 'Ti-6Al-4V',
        code: 'AP-02',
        tier: 'MK-II',
        massDeltaKg: 3.4,
        powerDeltaKw: 0,
        costDeltaUsd: 4800,
        trlDelta: 0,
        metricValue: 84,
        metricLabel: 'Armor 84%',
        spec: 'Grade-5 titanium plate lattice',
        note: 'Strong ballistic & crush margin for high-load joints.',
      },
      {
        id: 'ceramic_sic',
        label: 'SiC Ceramic',
        code: 'AP-03',
        tier: 'PRO',
        massDeltaKg: 2.2,
        powerDeltaKw: 0,
        costDeltaUsd: 9200,
        trlDelta: 0,
        metricValue: 90,
        metricLabel: 'Armor 90%',
        spec: 'Silicon carbide thermal tiles',
        note: 'Optimal turbine heat shielding with minimal weight.',
      },
      {
        id: 'gold_ti_matrix',
        label: 'Gold-Ti Matrix',
        code: 'AP-04',
        tier: 'APEX',
        massDeltaKg: 4.1,
        powerDeltaKw: 0,
        costDeltaUsd: 18500,
        trlDelta: -1,
        metricValue: 96,
        metricLabel: 'Armor 96%',
        spec: 'Cryo-cured Au-Ti alloy cladding',
        note: 'Eliminates high-altitude icing and extreme thermal drift.',
      },
    ],
  },
  {
    id: 'thruster_vectoring',
    code: 'SLOT 02',
    title: 'Thruster Vectoring',
    accent: 'rose',
    defaultOptionId: 'fixed_nozzle',
    options: [
      {
        id: 'fixed_nozzle',
        label: 'Fixed Vanes',
        code: 'TV-01',
        tier: 'STD',
        massDeltaKg: 0,
        powerDeltaKw: 0,
        costDeltaUsd: 0,
        trlDelta: 0,
        metricValue: 48,
        metricLabel: 'Agility 48%',
        thrustBonusN: 0,
        spec: 'Static exhaust shrouds',
        note: 'Simplest mechanical mount; operator steers manually.',
      },
      {
        id: 'dual_gimbal',
        label: 'Dual Gimbal',
        code: 'TV-02',
        tier: 'MK-II',
        massDeltaKg: 1.8,
        powerDeltaKw: 0.35,
        costDeltaUsd: 5400,
        trlDelta: 0,
        metricValue: 74,
        metricLabel: 'Agility 74%',
        thrustBonusN: 220,
        spec: '±18° pitch/yaw servo rings',
        note: 'PID-stabilized hover trim with crosswind compensation.',
      },
      {
        id: 'omni_flaps',
        label: 'Omni Micro-Flaps',
        code: 'TV-03',
        tier: 'PRO',
        massDeltaKg: 2.9,
        powerDeltaKw: 0.72,
        costDeltaUsd: 11600,
        trlDelta: -1,
        metricValue: 88,
        metricLabel: 'Agility 88%',
        thrustBonusN: 410,
        spec: '4-vane Inconel deflectors',
        note: 'Rapid braking authority and tight yaw vectoring.',
      },
      {
        id: 'active_rcs',
        label: 'Active RCS Pod',
        code: 'TV-04',
        tier: 'APEX',
        massDeltaKg: 3.6,
        powerDeltaKw: 1.15,
        costDeltaUsd: 19800,
        trlDelta: -1,
        metricValue: 98,
        metricLabel: 'Agility 98%',
        thrustBonusN: 620,
        spec: 'Hybrid cold-gas + vector ring',
        note: 'Auto-leveling attitude recovery across all flight axes.',
      },
    ],
  },
  {
    id: 'nanotech_reserves',
    code: 'SLOT 03',
    title: 'Nanotech Reserves',
    accent: 'amber',
    defaultOptionId: 'static_bay',
    options: [
      {
        id: 'static_bay',
        label: 'Static Bay',
        code: 'NR-01',
        tier: 'STD',
        massDeltaKg: 0,
        powerDeltaKw: 0,
        costDeltaUsd: 0,
        trlDelta: 0,
        metricValue: 0,
        metricLabel: 'Reserve 0%',
        nanoUnits: 0,
        spec: 'Empty housing / tool stowage',
        note: 'No active repair reserve; maximum chest airflow.',
      },
      {
        id: 'polymer_cells',
        label: 'Polymer Patch',
        code: 'NR-02',
        tier: 'MK-II',
        massDeltaKg: 1.1,
        powerDeltaKw: 0.18,
        costDeltaUsd: 3200,
        trlDelta: 0,
        metricValue: 35,
        metricLabel: 'Reserve 35%',
        nanoUnits: 140,
        spec: 'Micro-encapsulated resin cells',
        note: 'Self-seals minor shell fractures and seal breaches.',
      },
      {
        id: 'ferro_lattice',
        label: 'Ferro Lattice',
        code: 'NR-03',
        tier: 'PRO',
        massDeltaKg: 2.3,
        powerDeltaKw: 0.54,
        costDeltaUsd: 8900,
        trlDelta: -1,
        metricValue: 68,
        metricLabel: 'Reserve 68%',
        nanoUnits: 270,
        spec: 'Magneto-rheological bladders',
        note: 'Dynamic joint stiffening on sudden impact spikes.',
      },
      {
        id: 'nano_core',
        label: 'Full Nano-Core',
        code: 'NR-04',
        tier: 'APEX',
        massDeltaKg: 3.4,
        powerDeltaKw: 1.05,
        costDeltaUsd: 24000,
        trlDelta: -2,
        metricValue: 100,
        metricLabel: 'Reserve 100%',
        nanoUnits: 400,
        spec: 'High-density modular patch array',
        note: 'Experimental rapid armor redeployment and shield reserve.',
      },
    ],
  },
];

export const DEFAULT_SUIT_UPGRADES: SuitUpgradeConfig = {
  alloy_plating: 'carbon_kevlar',
  thruster_vectoring: 'fixed_nozzle',
  nanotech_reserves: 'static_bay',
};

export function normalizeSuitUpgrades(raw: unknown): SuitUpgradeConfig {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<SuitUpgradeSlotId, unknown>>;
  const result: SuitUpgradeConfig = { ...DEFAULT_SUIT_UPGRADES };
  for (const slot of SUIT_UPGRADE_SLOTS) {
    const candidate = input[slot.id];
    if (typeof candidate === 'string' && slot.options.some((o) => o.id === candidate)) {
      result[slot.id] = candidate;
    } else {
      result[slot.id] = slot.defaultOptionId;
    }
  }
  return result;
}

export function getSelectedUpgradeOptions(
  upgrades: SuitUpgradeConfig = DEFAULT_SUIT_UPGRADES,
): Record<SuitUpgradeSlotId, SuitUpgradeOption> {
  const normalized = normalizeSuitUpgrades(upgrades);
  const pick = (slotId: SuitUpgradeSlotId): SuitUpgradeOption => {
    const slot = SUIT_UPGRADE_SLOTS.find((s) => s.id === slotId)!;
    return slot.options.find((o) => o.id === normalized[slotId]) ?? slot.options[0];
  };
  return {
    alloy_plating: pick('alloy_plating'),
    thruster_vectoring: pick('thruster_vectoring'),
    nanotech_reserves: pick('nanotech_reserves'),
  };
}

export function getActiveSubsystems(mode: SuitBuildMode): SuitSubsystemSpec[] {
  return SUIT_SUBSYSTEMS.filter((s) => (mode === 'flight_rig' ? true : !s.flightAddon));
}

export function getSubsystemBomTotal(spec: SuitSubsystemSpec): number {
  return spec.bom.reduce((sum, item) => sum + item.estCostUsd, 0);
}

export function getSuitSummaryMetrics(
  mode: SuitBuildMode,
  upgrades: SuitUpgradeConfig = DEFAULT_SUIT_UPGRADES,
): {
  totalMassKg: number;
  peakPowerKw: number;
  totalBomUsd: number;
  avgTrl: number;
  thrustToWeight: number | null;
  armorIntegrityPct: number;
  vectorAgilityPct: number;
  nanoReservePct: number;
  nanoReserveUnits: number;
  thrustBonusN: number;
  upgradeCostUsd: number;
} {
  const active = getActiveSubsystems(mode);
  const chosen = getSelectedUpgradeOptions(upgrades);
  const slotList = [chosen.alloy_plating, chosen.thruster_vectoring, chosen.nanotech_reserves];

  const massDeltaKg = slotList.reduce((sum, o) => sum + o.massDeltaKg, 0);
  const powerDeltaKw = slotList.reduce((sum, o) => sum + o.powerDeltaKw, 0);
  const upgradeCostUsd = slotList.reduce((sum, o) => sum + o.costDeltaUsd, 0);
  const trlDeltaSum = slotList.reduce((sum, o) => sum + o.trlDelta, 0);

  const totalMassKg = Number((active.reduce((sum, s) => sum + s.massKg, 0) + massDeltaKg).toFixed(1));
  const peakPowerKw = Number(
    (active.reduce((sum, s) => sum + s.peakPowerW, 0) / 1000 + powerDeltaKw).toFixed(2),
  );
  const totalBomUsd = active.reduce((sum, s) => sum + getSubsystemBomTotal(s), 0) + upgradeCostUsd;
  const baseAvgTrl = active.reduce((sum, s) => sum + s.trl, 0) / Math.max(1, active.length);
  const avgTrl = Math.max(1, Math.min(9, Math.round(baseAvgTrl + trlDeltaSum / 3)));

  const thrustBonusN = chosen.thruster_vectoring.thrustBonusN ?? 0;
  // Combined static micro-turbine thrust ~1500 N + thruster vectoring bonus
  const thrustToWeight =
    mode === 'flight_rig'
      ? Number(((1500 + thrustBonusN) / ((75 + totalMassKg) * 9.81)).toFixed(2))
      : null;

  return {
    totalMassKg,
    peakPowerKw,
    totalBomUsd,
    avgTrl,
    thrustToWeight,
    armorIntegrityPct: chosen.alloy_plating.metricValue,
    vectorAgilityPct: chosen.thruster_vectoring.metricValue,
    nanoReservePct: chosen.nanotech_reserves.metricValue,
    nanoReserveUnits: chosen.nanotech_reserves.nanoUnits ?? 0,
    thrustBonusN,
    upgradeCostUsd,
  };
}
