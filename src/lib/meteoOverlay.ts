import type {
  GlobalSynopticResponse,
  WeatherSeverityLevel,
} from '../types/jarvis';

export const SEVERITY_META: Record<
  WeatherSeverityLevel,
  { label: string; color: string; badge: string; border: string; text: string; bg: string }
> = {
  extreme: {
    label: 'EXTREME',
    color: '#fb7185',
    badge: 'border-rose-400/60 bg-rose-500/20 text-rose-200',
    border: 'border-rose-400/55',
    text: 'text-rose-300',
    bg: 'bg-rose-500/12',
  },
  warning: {
    label: 'WARNING',
    color: '#f97316',
    badge: 'border-orange-400/55 bg-orange-500/18 text-orange-200',
    border: 'border-orange-400/45',
    text: 'text-orange-300',
    bg: 'bg-orange-500/10',
  },
  watch: {
    label: 'WATCH',
    color: '#fbbf24',
    badge: 'border-amber-400/50 bg-amber-500/16 text-amber-200',
    border: 'border-amber-400/40',
    text: 'text-amber-300',
    bg: 'bg-amber-500/10',
  },
  advisory: {
    label: 'ADVISORY',
    color: '#22d3ee',
    badge: 'border-cyan-400/45 bg-cyan-500/15 text-cyan-200',
    border: 'border-cyan-400/35',
    text: 'text-cyan-300',
    bg: 'bg-cyan-500/10',
  },
};

export interface SynopticSample {
  pressureHpa: number;
  /** Eastward wind velocity (km/h) */
  u: number;
  /** Northward wind velocity (km/h) */
  v: number;
  speedKmh: number;
}

export interface IsobarSegment {
  level: number;
  lat1: number;
  lon1: number;
  lat2: number;
  lon2: number;
  major: boolean;
}

export interface IsobarLabelPoint {
  level: number;
  lat: number;
  lon: number;
  major: boolean;
}

function wrapLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

function windToUV(speedKmh: number, dirFromDeg: number): { u: number; v: number } {
  const flowRad = ((dirFromDeg + 180) * Math.PI) / 180;
  return {
    u: Math.sin(flowRad) * speedKmh,
    v: Math.cos(flowRad) * speedKmh,
  };
}

/**
 * Bilinearly interpolates real global Open-Meteo MSL pressure and (u, v) wind vectors
 * at any (lat, lon) coordinate with longitude wrap-around across the antimeridian.
 */
export function sampleSynopticField(
  synoptic: GlobalSynopticResponse,
  lat: number,
  lon: number,
): SynopticSample {
  const lats = synoptic.gridLats;
  const lons = synoptic.gridLons;
  const nRows = lats.length;
  const nCols = lons.length;

  const clampedLat = Math.max(lats[0], Math.min(lats[nRows - 1], lat));
  let r0 = 0;
  for (let r = 0; r < nRows - 1; r += 1) {
    if (clampedLat >= lats[r] && clampedLat <= lats[r + 1]) {
      r0 = r;
      break;
    }
  }
  const r1 = Math.min(nRows - 1, r0 + 1);
  const latSpan = lats[r1] - lats[r0] || 1;
  const ty = Math.max(0, Math.min(1, (clampedLat - lats[r0]) / latSpan));

  const wLon = wrapLon(lon);
  const firstLon = lons[0];
  let shifted = wLon - firstLon;
  while (shifted < 0) shifted += 360;
  while (shifted >= 360) shifted -= 360;

  let c0 = 0;
  let c1 = 0;
  let tx = 0;
  for (let c = 0; c < nCols; c += 1) {
    const loStart = (lons[c] - firstLon + 360) % 360;
    const nextIdx = (c + 1) % nCols;
    let loEnd = (lons[nextIdx] - firstLon + 360) % 360;
    if (loEnd <= loStart) loEnd += 360;
    const testShifted = shifted < loStart ? shifted + 360 : shifted;
    if (testShifted >= loStart && testShifted <= loEnd) {
      c0 = c;
      c1 = nextIdx;
      tx = (testShifted - loStart) / Math.max(0.0001, loEnd - loStart);
      break;
    }
  }

  const p00 = synoptic.points[r0 * nCols + c0];
  const p10 = synoptic.points[r0 * nCols + c1];
  const p01 = synoptic.points[r1 * nCols + c0];
  const p11 = synoptic.points[r1 * nCols + c1];

  const pressureHpa =
    (p00.pressureMslHpa * (1 - tx) + p10.pressureMslHpa * tx) * (1 - ty) +
    (p01.pressureMslHpa * (1 - tx) + p11.pressureMslHpa * tx) * ty;

  const uv00 = windToUV(p00.windKmh, p00.windDirDeg);
  const uv10 = windToUV(p10.windKmh, p10.windDirDeg);
  const uv01 = windToUV(p01.windKmh, p01.windDirDeg);
  const uv11 = windToUV(p11.windKmh, p11.windDirDeg);

  const u = (uv00.u * (1 - tx) + uv10.u * tx) * (1 - ty) + (uv01.u * (1 - tx) + uv11.u * tx) * ty;
  const v = (uv00.v * (1 - tx) + uv10.v * tx) * (1 - ty) + (uv01.v * (1 - tx) + uv11.v * tx) * ty;

  return {
    pressureHpa,
    u,
    v,
    speedKmh: Math.hypot(u, v),
  };
}

export function windSpeedColor(speedKmh: number): string {
  if (speedKmh >= 55) return '#fb7185'; // Gale / storm
  if (speedKmh >= 36) return '#fbbf24'; // Strong breeze / near-gale
  if (speedKmh >= 20) return '#34d399'; // Moderate wind
  return '#67e8f9'; // Light breeze
}

export function isobarColor(levelHpa: number): string {
  if (levelHpa <= 996) return 'rgba(251, 113, 133, 0.78)'; // Deep low
  if (levelHpa <= 1004) return 'rgba(251, 191, 36, 0.66)'; // Low trough
  if (levelHpa <= 1016) return 'rgba(103, 232, 249, 0.56)'; // Standard
  return 'rgba(52, 211, 153, 0.58)'; // High ridge
}

/**
 * Computes smooth Marching Squares isobar contour segments (in unwrapped lon/lat degrees)
 * over a resampled sub-grid of the real global Open-Meteo mean sea-level pressure field.
 */
export function extractIsobarSegments(
  synoptic: GlobalSynopticResponse,
  stepHpa = 4,
): { segments: IsobarSegment[]; labels: IsobarLabelPoint[] } {
  const latMin = synoptic.gridLats[0];
  const latMax = synoptic.gridLats[synoptic.gridLats.length - 1];
  const dLat = 5;
  const dLon = 7.5;
  const nRows = Math.floor((latMax - latMin) / dLat) + 1;
  const nCols = Math.floor(360 / dLon) + 1; // inclusive seam at +180

  const field: number[][] = Array.from({ length: nRows }, (_, r) => {
    const lat = latMin + r * dLat;
    return Array.from({ length: nCols }, (_, c) => {
      const lon = -180 + c * dLon;
      return sampleSynopticField(synoptic, lat, lon).pressureHpa;
    });
  });

  const minLevel = Math.floor(synoptic.minPressureHpa / stepHpa) * stepHpa;
  const maxLevel = Math.ceil(synoptic.maxPressureHpa / stepHpa) * stepHpa;

  const segments: IsobarSegment[] = [];
  const labels: IsobarLabelPoint[] = [];

  const interp = (aVal: number, bVal: number, level: number): number => {
    const denom = bVal - aVal;
    if (Math.abs(denom) < 0.0001) return 0.5;
    return Math.max(0, Math.min(1, (level - aVal) / denom));
  };

  for (let level = minLevel; level <= maxLevel; level += stepHpa) {
    const major = level % 8 === 0;
    let labelCounter = 0;

    for (let r = 0; r < nRows - 1; r += 1) {
      const y0 = latMin + r * dLat;
      const y1 = y0 + dLat;
      for (let c = 0; c < nCols - 1; c += 1) {
        const x0 = -180 + c * dLon;
        const x1 = x0 + dLon;

        const bl = field[r][c];
        const br = field[r][c + 1];
        const tr = field[r + 1][c + 1];
        const tl = field[r + 1][c];

        let mask = 0;
        if (bl >= level) mask |= 1;
        if (br >= level) mask |= 2;
        if (tr >= level) mask |= 4;
        if (tl >= level) mask |= 8;
        if (mask === 0 || mask === 15) continue;

        const bPt: [number, number] = [x0 + interp(bl, br, level) * dLon, y0];
        const rPt: [number, number] = [x1, y0 + interp(br, tr, level) * dLat];
        const tPt: [number, number] = [x0 + interp(tl, tr, level) * dLon, y1];
        const lPt: [number, number] = [x0, y0 + interp(bl, tl, level) * dLat];

        const pairs: Array<[[number, number], [number, number]]> = [];
        switch (mask) {
          case 1:
          case 14:
            pairs.push([lPt, bPt]);
            break;
          case 2:
          case 13:
            pairs.push([bPt, rPt]);
            break;
          case 3:
          case 12:
            pairs.push([lPt, rPt]);
            break;
          case 4:
          case 11:
            pairs.push([rPt, tPt]);
            break;
          case 5:
            pairs.push([lPt, tPt], [bPt, rPt]);
            break;
          case 6:
          case 9:
            pairs.push([bPt, tPt]);
            break;
          case 7:
          case 8:
            pairs.push([lPt, tPt]);
            break;
          case 10:
            pairs.push([lPt, bPt], [rPt, tPt]);
            break;
        }

        for (const [p1, p2] of pairs) {
          segments.push({
            level,
            lon1: p1[0],
            lat1: p1[1],
            lon2: p2[0],
            lat2: p2[1],
            major,
          });
          if (labelCounter % 18 === 6) {
            labels.push({
              level,
              lon: (p1[0] + p2[0]) / 2,
              lat: (p1[1] + p2[1]) / 2,
              major,
            });
          }
          labelCounter += 1;
        }
      }
    }
  }

  return { segments, labels };
}
