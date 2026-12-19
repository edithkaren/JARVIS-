import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  Crosshair,
  Globe2,
  Minimize2,
  Pause,
  Play,
  Radar,
  Radio,
  Satellite,
  Search,
  Sparkles,
  Waves,
  Wind,
} from 'lucide-react';
import { playStarkCue } from '../../lib/starkSound';
import { useJarvisStore } from '../../store/useJarvisStore';

interface WorldMonitorViewProps {
  onMinimizeWindow: () => void;
  onScanRegionIntel: (prompt: string) => Promise<void>;
}

type SignalLayer = 'all' | 'network' | 'orbital' | 'air_sea' | 'thermal';
type RegionPreset = 'global' | 'americas' | 'emea' | 'apac';
type SweepSpeed = 'slow' | 'nominal' | 'fast' | 'hold';

interface WorldNode {
  id: string;
  code: string;
  name: string;
  region: Exclude<RegionPreset, 'global'>;
  category: Exclude<SignalLayer, 'all'>;
  lat: number;
  lon: number;
  timezone: string;
  status: 'nominal' | 'elevated' | 'alert';
  band: string;
  latencyMs: number;
  summary: string;
}

interface RadarContact {
  id: string;
  callsign: string;
  category: Exclude<SignalLayer, 'all'>;
  bearingDeg: number;
  distanceKm: number;
  altitude: string;
  speed: string;
  status: 'nominal' | 'elevated' | 'alert';
}

const WORLD_NODES: WorldNode[] = [
  {
    id: 'sf-core',
    code: 'US-SFO',
    name: 'San Francisco',
    region: 'americas',
    category: 'network',
    lat: 37.77,
    lon: -122.42,
    timezone: 'America/Los_Angeles',
    status: 'nominal',
    band: '10.4 GHz Ka',
    latencyMs: 14,
    summary: 'West Coast primary compute mesh and fiber gateway.',
  },
  {
    id: 'nyc-relay',
    code: 'US-NYC',
    name: 'New York',
    region: 'americas',
    category: 'network',
    lat: 40.71,
    lon: -74.01,
    timezone: 'America/New_York',
    status: 'nominal',
    band: '8.2 GHz X',
    latencyMs: 21,
    summary: 'Trans-Atlantic financial and data backbone relay.',
  },
  {
    id: 'gru-sensor',
    code: 'BR-GRU',
    name: 'São Paulo',
    region: 'americas',
    category: 'thermal',
    lat: -23.55,
    lon: -46.63,
    timezone: 'America/Sao_Paulo',
    status: 'elevated',
    band: '4.8 GHz C',
    latencyMs: 68,
    summary: 'South American atmospheric and grid telemetry station.',
  },
  {
    id: 'kef-polar',
    code: 'IS-KEF',
    name: 'Reykjavik',
    region: 'emea',
    category: 'orbital',
    lat: 64.15,
    lon: -21.94,
    timezone: 'Atlantic/Reykjavik',
    status: 'nominal',
    band: '26.5 GHz Ku',
    latencyMs: 39,
    summary: 'North Atlantic polar orbit ground tracking dish.',
  },
  {
    id: 'lon-hub',
    code: 'UK-LON',
    name: 'London',
    region: 'emea',
    category: 'air_sea',
    lat: 51.51,
    lon: -0.13,
    timezone: 'Europe/London',
    status: 'nominal',
    band: '5.6 GHz C',
    latencyMs: 28,
    summary: 'North Sea & Channel maritime/airspace corridor monitor.',
  },
  {
    id: 'zrh-vault',
    code: 'CH-ZRH',
    name: 'Zurich',
    region: 'emea',
    category: 'network',
    lat: 47.37,
    lon: 8.54,
    timezone: 'Europe/Zurich',
    status: 'nominal',
    band: '12.1 GHz Ku',
    latencyMs: 31,
    summary: 'Central European encrypted knowledge synchronization vault.',
  },
  {
    id: 'dxb-sector',
    code: 'AE-DXB',
    name: 'Dubai',
    region: 'emea',
    category: 'air_sea',
    lat: 25.2,
    lon: 55.27,
    timezone: 'Asia/Dubai',
    status: 'elevated',
    band: '9.4 GHz X',
    latencyMs: 52,
    summary: 'Middle East aviation and maritime transit telemetry relay.',
  },
  {
    id: 'sin-link',
    code: 'SG-SIN',
    name: 'Singapore',
    region: 'apac',
    category: 'air_sea',
    lat: 1.35,
    lon: 103.82,
    timezone: 'Asia/Singapore',
    status: 'nominal',
    band: '6.2 GHz S',
    latencyMs: 44,
    summary: 'Malacca Strait shipping lane & subsea cable monitor.',
  },
  {
    id: 'tyo-node',
    code: 'JP-TYO',
    name: 'Tokyo',
    region: 'apac',
    category: 'thermal',
    lat: 35.68,
    lon: 139.69,
    timezone: 'Asia/Tokyo',
    status: 'alert',
    band: '14.2 GHz Ku',
    latencyMs: 37,
    summary: 'Pacific Ring seismic, weather front, and edge compute beacon.',
  },
  {
    id: 'syd-array',
    code: 'AU-SYD',
    name: 'Sydney',
    region: 'apac',
    category: 'orbital',
    lat: -33.87,
    lon: 151.21,
    timezone: 'Australia/Sydney',
    status: 'nominal',
    band: '22.0 GHz K',
    latencyMs: 58,
    summary: 'Southern Hemisphere deep-space & orbital telemetry array.',
  },
];

// Simplified equirectangular world continental landmass polygons (lon [-180..180], lat [-60..85])
const CONTINENT_POLYGONS: Array<Array<[number, number]>> = [
  // North America
  [
    [-168, 66], [-152, 71], [-130, 70], [-100, 68], [-82, 63], [-64, 58],
    [-55, 51], [-66, 44], [-76, 36], [-81, 25], [-89, 21], [-83, 10],
    [-79, 8], [-85, 11], [-94, 15], [-106, 21], [-115, 31], [-124, 41],
    [-125, 49], [-138, 58], [-156, 58], [-166, 61],
  ],
  // Greenland
  [
    [-56, 60], [-52, 73], [-36, 82], [-18, 81], [-22, 70], [-40, 61],
  ],
  // South America
  [
    [-79, 10], [-70, 12], [-60, 7], [-49, 1], [-35, -6], [-39, -18],
    [-48, -28], [-58, -38], [-66, -50], [-70, -55], [-75, -47],
    [-72, -32], [-71, -18], [-81, -5], [-78, 4],
  ],
  // UK & Ireland
  [
    [-10, 52], [-6, 58], [-2, 58], [1, 51], [-5, 50],
  ],
  // Europe (Western / Central / Nordic)
  [
    [-9, 37], [-9, 43], [-2, 44], [-4, 48], [4, 52], [9, 55], [6, 61],
    [14, 68], [28, 71], [32, 65], [28, 59], [20, 54], [26, 46],
    [29, 41], [23, 37], [16, 38], [12, 43], [5, 43], [0, 39], [-5, 36],
  ],
  // Africa
  [
    [-17, 15], [-14, 28], [-6, 36], [10, 37], [16, 32], [32, 31],
    [43, 12], [51, 11], [41, -2], [40, -14], [34, -26], [20, -35],
    [15, -26], [12, -12], [9, 4], [2, 6], [-8, 5], [-16, 11],
  ],
  // Madagascar
  [
    [44, -25], [47, -14], [50, -13], [48, -24],
  ],
  // Eurasia / Asia
  [
    [28, 41], [36, 37], [36, 30], [44, 13], [59, 22], [56, 26], [66, 25],
    [73, 20], [77, 8], [82, 16], [90, 22], [98, 15], [103, 2], [108, 12],
    [108, 21], [121, 25], [122, 32], [120, 39], [128, 35], [131, 43],
    [141, 53], [156, 61], [174, 66], [164, 70], [124, 73], [95, 76],
    [68, 70], [44, 67], [34, 62], [30, 52],
  ],
  // Japan
  [
    [130, 31], [136, 34], [140, 36], [142, 41], [145, 44], [140, 44],
    [138, 37], [131, 34],
  ],
  // Indonesia / Borneo / Sumatra
  [
    [96, 5], [105, -6], [114, -8], [118, 2], [111, 1], [103, -2],
  ],
  // Australia
  [
    [114, -22], [124, -15], [131, -12], [137, -15], [142, -11],
    [150, -21], [153, -28], [148, -38], [138, -36], [129, -32],
    [116, -34], [113, -26],
  ],
  // New Zealand
  [
    [167, -46], [174, -39], [178, -37], [173, -43],
  ],
];

const SVG_W = 1000;
const SVG_H = 500;

function projectLonLat(lon: number, lat: number): { x: number; y: number } {
  const x = ((lon + 180) / 360) * SVG_W;
  const clampedLat = Math.max(-75, Math.min(85, lat));
  const y = ((90 - clampedLat) / 180) * SVG_H;
  return { x, y };
}

function polygonToPath(coords: Array<[number, number]>): string {
  return (
    coords
      .map(([lon, lat], idx) => {
        const { x, y } = projectLonLat(lon, lat);
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ') + ' Z'
  );
}

// Compute approximate night shadow polygon using solar declination & subsolar longitude
function computeNightShadowPath(now: Date): string {
  const startOfYear = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  const dayOfYear = Math.floor((now.getTime() - startOfYear.getTime()) / 86_400_000) + 1;
  const declDeg = -23.44 * Math.cos(((360 / 365) * (dayOfYear + 10) * Math.PI) / 180);
  const declRad = (declDeg * Math.PI) / 180;
  const utcHours = now.getUTCHours() + now.getUTCMinutes() / 60 + now.getUTCSeconds() / 3600;
  const subsolarLon = (12 - utcHours) * 15;

  const points: Array<[number, number]> = [];
  for (let lon = -180; lon <= 180; lon += 6) {
    const haRad = ((lon - subsolarLon) * Math.PI) / 180;
    const tanDecl = Math.abs(Math.tan(declRad)) < 0.01 ? 0.01 : Math.tan(declRad);
    const latRad = Math.atan(-Math.cos(haRad) / tanDecl);
    const latDeg = (latRad * 180) / Math.PI;
    points.push([lon, latDeg]);
  }

  const nightPoleLat = declDeg >= 0 ? -90 : 90;
  const boundaryPath = points
    .map(([lon, lat], i) => {
      const p = projectLonLat(lon, lat);
      return `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
    })
    .join(' ');
  const endCorner = projectLonLat(180, nightPoleLat);
  const startCorner = projectLonLat(-180, nightPoleLat);
  return `${boundaryPath} L ${endCorner.x.toFixed(1)} ${endCorner.y.toFixed(1)} L ${startCorner.x.toFixed(1)} ${startCorner.y.toFixed(1)} Z`;
}

function buildRadarContacts(node: WorldNode): RadarContact[] {
  const seed = node.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  return [
    {
      id: `${node.id}-c1`,
      callsign: `${node.code}-SAT1`,
      category: 'orbital',
      bearingDeg: (seed * 37) % 360,
      distanceKm: 280 + (seed % 180),
      altitude: '540 km LEO',
      speed: '7.66 km/s',
      status: 'nominal',
    },
    {
      id: `${node.id}-c2`,
      callsign: `SKY-${104 + (seed % 80)}`,
      category: 'air_sea',
      bearingDeg: (seed * 73 + 65) % 360,
      distanceKm: 190 + ((seed * 3) % 320),
      altitude: '11.2 km',
      speed: '890 km/h',
      status: 'nominal',
    },
    {
      id: `${node.id}-c3`,
      callsign: `RELAY-${node.code.slice(-3)}`,
      category: 'network',
      bearingDeg: (seed * 19 + 150) % 360,
      distanceKm: 110 + ((seed * 7) % 210),
      altitude: 'Surface',
      speed: 'Fixed Link',
      status: node.status,
    },
    {
      id: `${node.id}-c4`,
      callsign: `ATMOS-${(seed % 9) + 1}`,
      category: 'thermal',
      bearingDeg: (seed * 53 + 235) % 360,
      distanceKm: 410 + ((seed * 11) % 520),
      altitude: '18.4 km',
      speed: '64 km/h',
      status: node.status === 'alert' ? 'alert' : 'elevated',
    },
    {
      id: `${node.id}-c5`,
      callsign: `MAR-${220 + (seed % 50)}`,
      category: 'air_sea',
      bearingDeg: (seed * 91 + 305) % 360,
      distanceKm: 340 + ((seed * 13) % 410),
      altitude: 'Sea Level',
      speed: '22 kt',
      status: 'nominal',
    },
  ];
}

function formatLocalTime(timezone: string, now: Date): string {
  try {
    return now.toLocaleTimeString('en-US', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  } catch {
    return '--:--:--';
  }
}

const VIEWBOX_BY_REGION: Record<RegionPreset, string> = {
  global: `0 0 ${SVG_W} ${SVG_H}`,
  americas: '75 45 410 380',
  emea: '410 30 330 320',
  apac: '645 75 340 335',
};

export function WorldMonitorView({
  onMinimizeWindow,
  onScanRegionIntel,
}: WorldMonitorViewProps) {
  const emergencyStop = useJarvisStore((s) => s.emergencyStop);
  const hudViewMode = useJarvisStore((s) => s.hudViewMode);
  const isWireframe = hudViewMode === 'wireframe';

  const [now, setNow] = useState(() => new Date());
  const [layer, setLayer] = useState<SignalLayer>('all');
  const [regionPreset, setRegionPreset] = useState<RegionPreset>('global');
  const [selectedNodeId, setSelectedNodeId] = useState<string>(WORLD_NODES[0].id);
  const [selectedContactId, setSelectedContactId] = useState<string | null>(null);
  const [sweepSpeed, setSweepSpeed] = useState<SweepSpeed>('nominal');
  const [rangeScaleKm, setRangeScaleKm] = useState<500 | 1500 | 3000>(1500);
  const [sectorSearch, setSectorSearch] = useState('');
  const [scanningIntel, setScanningIntel] = useState(false);

  const radarCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pingWaveRef = useRef<number | null>(null);
  const sweepAngleRef = useRef<number>(0);

  const [reducedMotion] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  );

  // Live UTC + regional clock tick
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const visibleNodes = useMemo(() => {
    const q = sectorSearch.trim().toLowerCase();
    return WORLD_NODES.filter((node) => {
      if (layer !== 'all' && node.category !== layer) return false;
      if (regionPreset !== 'global' && node.region !== regionPreset) return false;
      if (!q) return true;
      return (
        node.name.toLowerCase().includes(q) ||
        node.code.toLowerCase().includes(q) ||
        node.summary.toLowerCase().includes(q)
      );
    });
  }, [layer, regionPreset, sectorSearch]);

  const selectedNode = useMemo(
    () => WORLD_NODES.find((n) => n.id === selectedNodeId) || WORLD_NODES[0],
    [selectedNodeId],
  );

  const radarContacts = useMemo(() => {
    const all = buildRadarContacts(selectedNode);
    return layer === 'all' ? all : all.filter((c) => c.category === layer || c.category === 'network');
  }, [selectedNode, layer]);

  const activeContact = useMemo(
    () => radarContacts.find((c) => c.id === selectedContactId) || radarContacts[0] || null,
    [radarContacts, selectedContactId],
  );

  // Orbital satellite positions parameterized by live clock
  const orbitalTracks = useMemo(() => {
    const t = now.getTime() / 1000;
    const sat1Lon = (((t * 1.4) % 360) + 540) % 360 - 180;
    const sat1Lat = Math.sin((sat1Lon * Math.PI) / 180) * 51.6;

    const sat2Lon = ((((t * 0.9 + 140) % 360) + 540) % 360) - 180;
    const sat2Lat = Math.cos((sat2Lon * Math.PI) / 180) * 38.0;

    const buildOrbitArc = (phaseDeg: number, incDeg: number) => {
      const segs: string[] = [];
      for (let lon = -180; lon <= 180; lon += 10) {
        const lat = Math.sin(((lon + phaseDeg) * Math.PI) / 180) * incDeg;
        const p = projectLonLat(lon, lat);
        segs.push(`${lon === -180 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`);
      }
      return segs.join(' ');
    };

    return {
      sat1: { lon: sat1Lon, lat: sat1Lat, pos: projectLonLat(sat1Lon, sat1Lat), arc: buildOrbitArc(0, 51.6) },
      sat2: { lon: sat2Lon, lat: sat2Lat, pos: projectLonLat(sat2Lon, sat2Lat), arc: buildOrbitArc(90, 38.0) },
    };
  }, [now]);

  const nightShadowPath = useMemo(() => computeNightShadowPath(now), [now]);

  // 60fps Polar Radar Canvas Renderer
  useEffect(() => {
    const canvas = radarCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTime = performance.now();

    const speedRadPerSec =
      sweepSpeed === 'hold' || reducedMotion
        ? 0
        : sweepSpeed === 'slow'
          ? 0.55
          : sweepSpeed === 'fast'
            ? 2.2
            : 1.15;

    const renderFrame = (ts: number) => {
      const dt = Math.min(0.08, (ts - lastTime) / 1000);
      lastTime = ts;
      sweepAngleRef.current = (sweepAngleRef.current + dt * speedRadPerSec) % (Math.PI * 2);
      const sweep = sweepAngleRef.current;

      const size = 280;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== size * dpr) {
        canvas.width = size * dpr;
        canvas.height = size * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      const cx = size / 2;
      const cy = size / 2;
      const radius = size / 2 - 20;

      // Backdrop disc
      const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, radius);
      grad.addColorStop(0, 'rgba(14, 165, 233, 0.14)');
      grad.addColorStop(0.7, 'rgba(3, 12, 26, 0.92)');
      grad.addColorStop(1, 'rgba(2, 6, 13, 0.98)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();

      // Concentric range circles
      ctx.lineWidth = 1;
      for (const ratio of [0.25, 0.5, 0.75, 1]) {
        ctx.strokeStyle =
          ratio === 1 ? 'rgba(34, 211, 238, 0.45)' : 'rgba(34, 211, 238, 0.16)';
        ctx.beginPath();
        ctx.arc(cx, cy, radius * ratio, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 30° azimuth radials & outer compass ticks
      for (let deg = 0; deg < 360; deg += 15) {
        const rad = ((deg - 90) * Math.PI) / 180;
        const inner = deg % 90 === 0 ? 0 : deg % 30 === 0 ? radius * 0.25 : radius * 0.93;
        ctx.strokeStyle =
          deg % 90 === 0 ? 'rgba(34, 211, 238, 0.24)' : 'rgba(34, 211, 238, 0.14)';
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(rad) * inner, cy + Math.sin(rad) * inner);
        ctx.lineTo(cx + Math.cos(rad) * radius, cy + Math.sin(rad) * radius);
        ctx.stroke();
      }

      // Compass labels
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(165, 243, 252, 0.85)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('N', cx, cy - radius - 10);
      ctx.fillText('S', cx, cy + radius + 10);
      ctx.fillText('E', cx + radius + 10, cy);
      ctx.fillText('W', cx - radius - 10, cy);

      // Sweep phosphor wedge
      if (sweepSpeed !== 'hold' && !reducedMotion) {
        const steps = 24;
        for (let i = 0; i < steps; i += 1) {
          const a0 = sweep - (i + 1) * 0.038;
          const a1 = sweep - i * 0.038;
          const alpha = (0.24 * (1 - i / steps)).toFixed(3);
          ctx.fillStyle = `rgba(34, 211, 238, ${alpha})`;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.arc(cx, cy, radius, a0, a1);
          ctx.closePath();
          ctx.fill();
        }
      }

      // Sweep line
      ctx.strokeStyle = '#67e8f9';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(sweep) * radius, cy + Math.sin(sweep) * radius);
      ctx.stroke();

      // Sonar ping wave
      if (pingWaveRef.current !== null) {
        const elapsed = (ts - pingWaveRef.current) / 1100;
        if (elapsed >= 1) {
          pingWaveRef.current = null;
        } else {
          ctx.strokeStyle = `rgba(251, 191, 36, ${(1 - elapsed).toFixed(2)})`;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(cx, cy, Math.max(4, radius * elapsed), 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Radar contacts
      for (const contact of radarContacts) {
        const angleRad = ((contact.bearingDeg - 90) * Math.PI) / 180;
        const normDist = Math.max(0.12, Math.min(0.92, contact.distanceKm / rangeScaleKm));
        const px = cx + Math.cos(angleRad) * radius * normDist;
        const py = cy + Math.sin(angleRad) * radius * normDist;

        let diff = sweep - angleRad;
        while (diff < 0) diff += Math.PI * 2;
        const intensity =
          sweepSpeed === 'hold' || reducedMotion
            ? 0.9
            : Math.max(0.32, 1 - diff / (Math.PI * 1.3));

        const baseColor =
          contact.status === 'alert'
            ? '248, 113, 113'
            : contact.status === 'elevated'
              ? '251, 191, 36'
              : '52, 211, 153';

        ctx.fillStyle = `rgba(${baseColor}, ${(0.22 * intensity).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(px, py, 8, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = `rgba(${baseColor}, ${intensity.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(px, py, activeContact?.id === contact.id ? 4.2 : 3.2, 0, Math.PI * 2);
        ctx.fill();

        if (activeContact?.id === contact.id) {
          ctx.strokeStyle = '#67e8f9';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(px, py, 8.5, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Center origin marker
      ctx.fillStyle = '#22d3ee';
      ctx.beginPath();
      ctx.arc(cx, cy, 3, 0, Math.PI * 2);
      ctx.fill();

      if (sweepSpeed !== 'hold' || pingWaveRef.current !== null) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [radarContacts, activeContact, rangeScaleKm, sweepSpeed, reducedMotion]);

  const triggerSonarPing = () => {
    playStarkCue('pulse');
    pingWaveRef.current = performance.now();
  };

  const handleRadarClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = radarCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 280;
    const y = ((e.clientY - rect.top) / rect.height) * 280;
    const cx = 140;
    const cy = 140;
    const radius = 120;

    let bestId: string | null = null;
    let bestDist = 18;
    for (const contact of radarContacts) {
      const angleRad = ((contact.bearingDeg - 90) * Math.PI) / 180;
      const normDist = Math.max(0.12, Math.min(0.92, contact.distanceKm / rangeScaleKm));
      const px = cx + Math.cos(angleRad) * radius * normDist;
      const py = cy + Math.sin(angleRad) * radius * normDist;
      const d = Math.hypot(x - px, y - py);
      if (d < bestDist) {
        bestDist = d;
        bestId = contact.id;
      }
    }

    if (bestId) {
      playStarkCue('nav');
      setSelectedContactId(bestId);
    } else {
      triggerSonarPing();
    }
  };

  const handleRunRegionScan = async () => {
    if (emergencyStop || scanningIntel) return;
    playStarkCue('activate');
    setScanningIntel(true);
    try {
      await onScanRegionIntel(
        `Provide a concise live intelligence & infrastructure brief for ${selectedNode.name} (${selectedNode.code}), covering current top news, tech/market signals, and operational considerations.`,
      );
    } finally {
      setScanningIntel(false);
    }
  };

  const selectedProjected = projectLonLat(selectedNode.lon, selectedNode.lat);
  const utcClock = now.toISOString().slice(11, 19);

  return (
    <div className="space-y-4">
      {/* Window Chrome Bar */}
      <section className="hud-panel rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg border border-cyan-400/40 bg-[#031022] flex items-center justify-center shrink-0">
            <Globe2 className="w-5 h-5 text-cyan-300" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm font-display font-semibold tracking-wider uppercase text-cyan-100 truncate">
              World Monitor &amp; Tactical Radar
            </h1>
            <div className="text-[11px] font-mono tabular-nums text-slate-400 flex flex-wrap items-center gap-2">
              <span>UTC {utcClock}</span>
              <span aria-hidden="true">·</span>
              <span>Locked: {selectedNode.name}</span>
              <span aria-hidden="true">·</span>
              <span>{visibleNodes.length} Active Relays</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Region Preset Selector */}
          <div
            role="group"
            aria-label="Region projection focus"
            className="flex items-center gap-1 p-1 rounded-lg bg-[#02060D] border border-cyan-500/20"
          >
            {(
              [
                { id: 'global', label: 'Global' },
                { id: 'americas', label: 'Americas' },
                { id: 'emea', label: 'EMEA' },
                { id: 'apac', label: 'APAC' },
              ] as const
            ).map((reg) => (
              <button
                key={reg.id}
                type="button"
                onClick={() => {
                  playStarkCue('nav');
                  setRegionPreset(reg.id);
                }}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  regionPreset === reg.id
                    ? 'bg-cyan-500/20 text-cyan-200'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {reg.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={triggerSonarPing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-400/40 bg-amber-500/15 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 transition-colors whitespace-nowrap shrink-0"
          >
            <Radio className="w-3.5 h-3.5" />
            Pulse Ping
          </button>

          <button
            type="button"
            onClick={() => {
              playStarkCue('nav');
              onMinimizeWindow();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-500/25 bg-[#02060D] text-xs font-medium text-slate-300 hover:text-cyan-200 transition-colors whitespace-nowrap shrink-0"
          >
            <Minimize2 className="w-3.5 h-3.5 text-cyan-400" />
            Command Center
          </button>
        </div>
      </section>

      {/* Main Split: World Monitor Map (8 cols) + Polar Radar Scope (4 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* Global World Monitor Canvas */}
        <section className="xl:col-span-8 hud-panel rounded-xl p-4 flex flex-col justify-between space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label="Signal layer filter"
              className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#02060D] border border-cyan-500/20"
            >
              {(
                [
                  { id: 'all', label: 'All Signals', icon: Globe2 },
                  { id: 'network', label: 'Network', icon: Radio },
                  { id: 'orbital', label: 'Orbital', icon: Satellite },
                  { id: 'air_sea', label: 'Air & Sea', icon: Wind },
                  { id: 'thermal', label: 'Thermal', icon: Waves },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      playStarkCue('nav');
                      setLayer(item.id);
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      layer === item.id
                        ? 'bg-cyan-500/20 text-cyan-200'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    {item.label}
                  </button>
                );
              })}
            </div>

            <div className="text-[11px] font-mono tabular-nums text-slate-400">
              Solar Terminator · LEO Orbit Live
            </div>
          </div>

          <div className="relative flex-1 min-h-[340px] rounded-lg border border-cyan-500/25 bg-[#02060D] overflow-hidden">
            <svg
              viewBox={VIEWBOX_BY_REGION[regionPreset]}
              className="w-full h-full min-h-[340px]"
              preserveAspectRatio="xMidYMid meet"
              role="img"
              aria-label="Global telemetry monitor map"
            >
              <defs>
                <radialGradient id="worldBgGlow" cx="50%" cy="50%" r="60%">
                  <stop offset="0%" stopColor="rgba(14, 165, 233, 0.08)" />
                  <stop offset="100%" stopColor="rgba(2, 6, 13, 0)" />
                </radialGradient>
              </defs>

              <rect x="0" y="0" width={SVG_W} height={SVG_H} fill="url(#worldBgGlow)" />

              {/* Graticule grid every 30° */}
              <g stroke="rgba(34, 211, 238, 0.1)" strokeWidth="0.7">
                {[-150, -120, -90, -60, -30, 0, 30, 60, 90, 120, 150].map((lon) => {
                  const { x } = projectLonLat(lon, 0);
                  return <line key={`lon-${lon}`} x1={x} y1={0} x2={x} y2={SVG_H} />;
                })}
                {[-60, -30, 0, 30, 60].map((lat) => {
                  const { y } = projectLonLat(0, lat);
                  return (
                    <line
                      key={`lat-${lat}`}
                      x1={0}
                      y1={y}
                      x2={SVG_W}
                      y2={y}
                      strokeDasharray={lat === 0 ? undefined : '4 4'}
                      stroke={lat === 0 ? 'rgba(34, 211, 238, 0.22)' : 'rgba(34, 211, 238, 0.1)'}
                    />
                  );
                })}
              </g>

              {/* Real UTC Solar Night Shadow Overlay */}
              <path
                d={nightShadowPath}
                fill="rgba(1, 4, 10, 0.48)"
                stroke="rgba(251, 191, 36, 0.22)"
                strokeWidth="1"
                strokeDasharray="5 4"
              />

              {/* Continental Landmasses */}
              <g
                fill={isWireframe ? 'rgba(34, 211, 238, 0.04)' : 'rgba(14, 116, 144, 0.24)'}
                stroke="rgba(56, 189, 248, 0.48)"
                strokeWidth={isWireframe ? '1.1' : '0.9'}
              >
                {CONTINENT_POLYGONS.map((poly, idx) => (
                  <path key={idx} d={polygonToPath(poly)} />
                ))}
              </g>

              {/* Orbital Satellite Ground Tracks */}
              {(layer === 'all' || layer === 'orbital') && (
                <g>
                  <path
                    d={orbitalTracks.sat1.arc}
                    fill="none"
                    stroke="rgba(103, 232, 249, 0.35)"
                    strokeWidth="1"
                    strokeDasharray="4 4"
                  />
                  <path
                    d={orbitalTracks.sat2.arc}
                    fill="none"
                    stroke="rgba(251, 191, 36, 0.28)"
                    strokeWidth="1"
                    strokeDasharray="3 5"
                  />
                  <g transform={`translate(${orbitalTracks.sat1.pos.x}, ${orbitalTracks.sat1.pos.y})`}>
                    <circle r="7" fill="rgba(34, 211, 238, 0.2)" />
                    <rect x="-3" y="-3" width="6" height="6" fill="#67e8f9" transform="rotate(45)" />
                    <text
                      x="9"
                      y="3"
                      fill="#67e8f9"
                      fontSize="9"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      LEO-01
                    </text>
                  </g>
                  <g transform={`translate(${orbitalTracks.sat2.pos.x}, ${orbitalTracks.sat2.pos.y})`}>
                    <circle r="7" fill="rgba(251, 191, 36, 0.18)" />
                    <rect x="-3" y="-3" width="6" height="6" fill="#fbbf24" transform="rotate(45)" />
                    <text
                      x="9"
                      y="3"
                      fill="#fcd34d"
                      fontSize="9"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      GEO-SYNC
                    </text>
                  </g>
                </g>
              )}

              {/* Backbone Mesh Links from Selected Node */}
              <g stroke="rgba(34, 211, 238, 0.22)" strokeWidth="0.9" strokeDasharray="3 4">
                {visibleNodes
                  .filter((n) => n.id !== selectedNode.id)
                  .slice(0, 5)
                  .map((target) => {
                    const p = projectLonLat(target.lon, target.lat);
                    return (
                      <line
                        key={`link-${target.id}`}
                        x1={selectedProjected.x}
                        y1={selectedProjected.y}
                        x2={p.x}
                        y2={p.y}
                      />
                    );
                  })}
              </g>

              {/* Active Target Lock Reticle */}
              <g transform={`translate(${selectedProjected.x}, ${selectedProjected.y})`}>
                <circle
                  r="17"
                  fill="none"
                  stroke="rgba(34, 211, 238, 0.65)"
                  strokeWidth="1.2"
                  strokeDasharray="4 3"
                />
                <line x1="-23" y1="0" x2="-10" y2="0" stroke="#67e8f9" strokeWidth="1.2" />
                <line x1="10" y1="0" x2="23" y2="0" stroke="#67e8f9" strokeWidth="1.2" />
                <line x1="0" y1="-23" x2="0" y2="-10" stroke="#67e8f9" strokeWidth="1.2" />
                <line x1="0" y1="10" x2="0" y2="23" stroke="#67e8f9" strokeWidth="1.2" />
              </g>

              {/* Clickable World Telemetry Nodes */}
              {visibleNodes.map((node) => {
                const pos = projectLonLat(node.lon, node.lat);
                const isSelected = node.id === selectedNode.id;
                const color =
                  node.status === 'alert'
                    ? '#f87171'
                    : node.status === 'elevated'
                      ? '#fbbf24'
                      : '#34d399';
                return (
                  <g
                    key={node.id}
                    transform={`translate(${pos.x}, ${pos.y})`}
                    onClick={() => {
                      playStarkCue('nav');
                      setSelectedNodeId(node.id);
                      setSelectedContactId(null);
                    }}
                    className="cursor-pointer"
                  >
                    <circle r="11" fill={color} opacity={isSelected ? '0.26' : '0.14'} />
                    <circle
                      r={isSelected ? '4.8' : '3.8'}
                      fill={color}
                      stroke="#02060D"
                      strokeWidth="1.2"
                    />
                    <text
                      x="8"
                      y="-5"
                      fill={isSelected ? '#e0f2fe' : '#94a3b8'}
                      fontSize="9.5"
                      fontWeight={isSelected ? '700' : '500'}
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {node.code}
                    </text>
                  </g>
                );
              })}
            </svg>

            {/* Bottom Map Status Bar */}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between px-3.5 py-2 bg-[#02060D]/85 border-t border-cyan-500/15 text-[11px] font-mono tabular-nums text-slate-300">
              <span>
                Target: {selectedNode.name} ({selectedNode.lat.toFixed(2)}°,{' '}
                {selectedNode.lon.toFixed(2)}°)
              </span>
              <span className="text-cyan-300">
                Local Time: {formatLocalTime(selectedNode.timezone, now)}
              </span>
            </div>
          </div>
        </section>

        {/* Tactical 360° Polar Radar Scope */}
        <section className="xl:col-span-4 hud-panel rounded-xl p-4 flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-200 flex items-center gap-2">
              <Radar className="w-4 h-4 text-cyan-400" />
              360° Azimuth Radar
            </h2>
            <div className="flex items-center gap-1 p-0.5 rounded-md bg-[#02060D] border border-cyan-500/20">
              {([500, 1500, 3000] as const).map((km) => (
                <button
                  key={km}
                  type="button"
                  onClick={() => {
                    playStarkCue('nav');
                    setRangeScaleKm(km);
                  }}
                  className={`px-1.5 py-0.5 text-[10px] font-mono rounded transition-colors ${
                    rangeScaleKm === km
                      ? 'bg-cyan-500/20 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {km}km
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col items-center justify-center py-1">
            <canvas
              ref={radarCanvasRef}
              onClick={handleRadarClick}
              title="Click a blip to lock contact or click empty scope to sonar ping"
              className="w-[260px] h-[260px] cursor-crosshair rounded-full"
            />
          </div>

          {/* Sweep Speed Controls */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-mono text-slate-400">Sweep Rate</span>
            <div className="flex items-center gap-1 p-0.5 rounded-md bg-[#02060D] border border-cyan-500/20">
              {(
                [
                  { id: 'slow', label: 'Slow' },
                  { id: 'nominal', label: '1x' },
                  { id: 'fast', label: '2x' },
                  { id: 'hold', label: 'Hold' },
                ] as const
              ).map((spd) => (
                <button
                  key={spd.id}
                  type="button"
                  onClick={() => {
                    playStarkCue('nav');
                    setSweepSpeed(spd.id);
                  }}
                  className={`px-2 py-0.5 text-[10px] font-mono rounded transition-colors inline-flex items-center gap-1 ${
                    sweepSpeed === spd.id
                      ? 'bg-cyan-500/20 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {spd.id === 'hold' ? (
                    <Pause className="w-2.5 h-2.5" />
                  ) : (
                    <Play className="w-2.5 h-2.5" />
                  )}
                  {spd.label}
                </button>
              ))}
            </div>
          </div>

          {/* Locked Contact Telemetry Readout */}
          {activeContact && (
            <div className="rounded-lg border border-cyan-500/20 bg-[#02060D] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-200">
                  <Crosshair className="w-3.5 h-3.5 text-cyan-400" />
                  {activeContact.callsign}
                </div>
                <span
                  className={`text-[10px] font-mono uppercase ${
                    activeContact.status === 'alert'
                      ? 'text-red-400'
                      : activeContact.status === 'elevated'
                        ? 'text-amber-300'
                        : 'text-emerald-400'
                  }`}
                >
                  {activeContact.status}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums">
                <div>
                  <div className="text-[10px] text-slate-500">Bearing</div>
                  <div className="text-slate-200">{activeContact.bearingDeg}°</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">Range</div>
                  <div className="text-slate-200">{activeContact.distanceKm} km</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">Altitude</div>
                  <div className="text-slate-200 truncate">{activeContact.altitude}</div>
                </div>
              </div>
            </div>
          )}

          <button
            type="button"
            disabled={emergencyStop || scanningIntel}
            onClick={() => void handleRunRegionScan()}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {scanningIntel ? 'Scanning Region...' : `Run Live Brief: ${selectedNode.name}`}
          </button>
        </section>
      </div>

      {/* Bottom: Global Relay & Sector Telemetry Table */}
      <section className="hud-panel rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Compass className="w-4 h-4 text-cyan-400" />
            <h2 className="text-xs font-display font-semibold tracking-wider uppercase text-cyan-200">
              Global Sector Relays &amp; Local Telemetry
            </h2>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={sectorSearch}
              onChange={(e) => setSectorSearch(e.target.value)}
              placeholder="Filter city, code, or signal..."
              className="w-full bg-[#02060D] border border-cyan-500/20 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-cyan-500/20 bg-[#02060D]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-cyan-500/15 text-[11px] font-mono uppercase text-slate-400">
              <tr>
                <th className="px-3 py-2.5">Sector</th>
                <th className="px-3 py-2.5">Coordinates</th>
                <th className="px-3 py-2.5">Local Time</th>
                <th className="px-3 py-2.5">Channel Band</th>
                <th className="px-3 py-2.5 text-right">Ping</th>
                <th className="px-3 py-2.5">State</th>
                <th className="px-3 py-2.5">Telemetry Brief</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cyan-500/10">
              {visibleNodes.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-slate-400">
                    No sectors match the active filter. Clear search or select Global projection.
                  </td>
                </tr>
              ) : (
                visibleNodes.map((node) => {
                  const active = node.id === selectedNode.id;
                  return (
                    <tr
                      key={node.id}
                      onClick={() => {
                        playStarkCue('nav');
                        setSelectedNodeId(node.id);
                        setSelectedContactId(null);
                      }}
                      className={`cursor-pointer transition-colors ${
                        active ? 'bg-cyan-500/15' : 'hover:bg-cyan-500/5'
                      }`}
                    >
                      <td className="px-3 py-2.5 font-medium text-slate-100 whitespace-nowrap">
                        <span className="font-mono text-cyan-300 mr-2">{node.code}</span>
                        {node.name}
                      </td>
                      <td className="px-3 py-2.5 font-mono tabular-nums text-slate-300 whitespace-nowrap">
                        {node.lat.toFixed(2)}°, {node.lon.toFixed(2)}°
                      </td>
                      <td className="px-3 py-2.5 font-mono tabular-nums text-cyan-200 whitespace-nowrap">
                        {formatLocalTime(node.timezone, now)}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-300 whitespace-nowrap">
                        {node.band}
                      </td>
                      <td className="px-3 py-2.5 font-mono tabular-nums text-right text-slate-200 whitespace-nowrap">
                        {node.latencyMs} ms
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span
                          className={`font-mono text-[11px] uppercase ${
                            node.status === 'alert'
                              ? 'text-red-400'
                              : node.status === 'elevated'
                                ? 'text-amber-300'
                                : 'text-emerald-400'
                          }`}
                        >
                          {node.status}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-slate-400 max-w-xs truncate">
                        {node.summary}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
