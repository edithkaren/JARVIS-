import {
  geoCircle,
  geoEquirectangular,
  geoGraticule10,
  geoOrthographic,
  geoPath,
} from 'd3';
import { feature, mesh } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import countriesAtlasRaw from 'world-atlas/countries-110m.json';

type CountriesTopology = Topology<{
  countries: GeometryCollection;
  land: GeometryCollection;
}>;

const countriesAtlas = countriesAtlasRaw as unknown as CountriesTopology;

export const WORLD_LAND_GEO = feature(countriesAtlas, countriesAtlas.objects.land);
export const WORLD_BORDERS_GEO = mesh(
  countriesAtlas,
  countriesAtlas.objects.countries,
  (a, b) => a !== b,
);
export const WORLD_GRATICULE_10 = geoGraticule10();

const EQUIRECT_W = 1000;
const EQUIRECT_H = 500;
const equirectProjection = geoEquirectangular()
  .scale(EQUIRECT_W / (2 * Math.PI))
  .translate([EQUIRECT_W / 2, EQUIRECT_H / 2]);
const equirectPathGen = geoPath(equirectProjection);

export const WORLD_LAND_SVG_PATH = equirectPathGen(WORLD_LAND_GEO) || '';
export const WORLD_BORDERS_SVG_PATH = equirectPathGen(WORLD_BORDERS_GEO) || '';

export function projectEquirectangular(lon: number, lat: number): { x: number; y: number } {
  const projected = equirectProjection([lon, lat]);
  if (!projected) return { x: EQUIRECT_W / 2, y: EQUIRECT_H / 2 };
  return { x: projected[0], y: projected[1] };
}

export function getSubsolarPoint(now: Date): [number, number] {
  const startOfYear = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  const dayOfYear = Math.floor((now.getTime() - startOfYear.getTime()) / 86_400_000) + 1;
  const declDeg = -23.44 * Math.cos(((360 / 365) * (dayOfYear + 10) * Math.PI) / 180);
  const utcHours =
    now.getUTCHours() + now.getUTCMinutes() / 60 + now.getUTCSeconds() / 3600;
  const subsolarLon = (12 - utcHours) * 15;
  return [subsolarLon, declDeg];
}

export function computeNightHemisphereSvgPath(now: Date): string {
  const [subsolarLon, declDeg] = getSubsolarPoint(now);
  const nightCircle = geoCircle()
    .center([subsolarLon + 180, -declDeg])
    .radius(90)
    .precision(3)();
  return equirectPathGen(nightCircle) || '';
}

export interface EarthRadarMarker {
  id: string;
  lon: number;
  lat: number;
  color: string;
  selected?: boolean;
}

export interface EarthStormTrack {
  id: string;
  color: string;
  points: Array<{ lon: number; lat: number }>;
  selected?: boolean;
}

export interface EarthAerosolPlume {
  id: string;
  lon: number;
  lat: number;
  /** Normalized intensity in 0..1 */
  intensity: number;
  color: string;
  selected?: boolean;
}

export interface EarthLightningFlash {
  id: string;
  lon: number;
  lat: number;
  /** Age normalized from 0 (fresh strike) to 1 (faded out) */
  ageRatio: number;
  /** Normalized intensity in 0..1 */
  intensity: number;
}

export interface EarthRadarRenderOptions {
  cx: number;
  cy: number;
  radius: number;
  centerLon: number;
  centerLat: number;
  sweepAngle: number;
  showSweep: boolean;
  now: Date;
  wireframe?: boolean;
  compact?: boolean;
  markers?: EarthRadarMarker[];
  stormTracks?: EarthStormTrack[];
  aerosols?: EarthAerosolPlume[];
  aerosolTint?: string;
  lightningFlashes?: EarthLightningFlash[];
}

/**
 * Exact 3D orthographic spherical projection returning visible hemisphere flag and
 * optional radial altitude multiplier (altitudeScale > 1 lifts points into 3D atmosphere).
 */
export function projectOrthographicPoint(
  lon: number,
  lat: number,
  centerLon: number,
  centerLat: number,
  cx: number,
  cy: number,
  radius: number,
  altitudeScale = 1,
): { x: number; y: number; cosDist: number; visible: boolean } {
  const rad = Math.PI / 180;
  const phi = lat * rad;
  const phi0 = centerLat * rad;
  const dLambda = (lon - centerLon) * rad;
  const cosDist = Math.sin(phi0) * Math.sin(phi) + Math.cos(phi0) * Math.cos(phi) * Math.cos(dLambda);
  const r = radius * altitudeScale;
  const x = cx + r * Math.cos(phi) * Math.sin(dLambda);
  const y = cy - r * (Math.cos(phi0) * Math.sin(phi) - Math.sin(phi0) * Math.cos(phi) * Math.cos(dLambda));
  return { x, y, cosDist, visible: cosDist > -0.18 };
}

/**
 * Draws an orthographic 3D-shaded holographic Earth globe fused with a
 * tactical polar radar graticule, solar terminator, and rotating sweep beam.
 */
export function renderEarthRadarSphere(
  ctx: CanvasRenderingContext2D,
  opts: EarthRadarRenderOptions,
): void {
  const {
    cx,
    cy,
    radius,
    centerLon,
    centerLat,
    sweepAngle,
    showSweep,
    now,
    wireframe = false,
    compact = false,
    markers = [],
    stormTracks = [],
    aerosols = [],
    aerosolTint,
    lightningFlashes = [],
  } = opts;

  const [subsolarLon, declDeg] = getSubsolarPoint(now);

  // Outer atmospheric halo glow
  const halo = ctx.createRadialGradient(cx, cy, radius * 0.88, cx, cy, radius * 1.18);
  halo.addColorStop(0, wireframe ? 'rgba(34, 211, 238, 0.24)' : 'rgba(56, 189, 248, 0.34)');
  halo.addColorStop(0.55, 'rgba(14, 165, 233, 0.11)');
  halo.addColorStop(1, 'rgba(2, 6, 13, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 1.18, 0, Math.PI * 2);
  ctx.fill();

  // Clip all Earth layers inside the planetary disc
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();

  // Deep ocean spherical shading (light offset toward upper-left)
  const oceanGrad = ctx.createRadialGradient(
    cx - radius * 0.32,
    cy - radius * 0.28,
    radius * 0.08,
    cx,
    cy,
    radius * 1.04,
  );
  if (wireframe) {
    oceanGrad.addColorStop(0, '#071b30');
    oceanGrad.addColorStop(0.65, '#030b18');
    oceanGrad.addColorStop(1, '#01040b');
  } else {
    oceanGrad.addColorStop(0, '#0f4c75');
    oceanGrad.addColorStop(0.38, '#082f4e');
    oceanGrad.addColorStop(0.76, '#041a30');
    oceanGrad.addColorStop(1, '#020814');
  }
  ctx.fillStyle = oceanGrad;
  ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);

  // Set up orthographic projection centered on target coordinates
  const projection = geoOrthographic()
    .scale(radius)
    .translate([cx, cy])
    .clipAngle(90)
    .precision(0.6)
    .rotate([-centerLon, -centerLat, 0]);

  const path = geoPath(projection, ctx);

  // Spherical latitude / longitude graticule curves
  ctx.beginPath();
  path(WORLD_GRATICULE_10);
  ctx.strokeStyle = compact ? 'rgba(56, 189, 248, 0.14)' : 'rgba(56, 189, 248, 0.18)';
  ctx.lineWidth = compact ? 0.55 : 0.7;
  ctx.stroke();

  // Real Earth continental landmasses
  ctx.beginPath();
  path(WORLD_LAND_GEO);
  if (wireframe) {
    ctx.fillStyle = 'rgba(34, 211, 238, 0.08)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(103, 232, 249, 0.85)';
    ctx.lineWidth = compact ? 0.8 : 1.05;
    ctx.stroke();
  } else {
    const landGrad = ctx.createRadialGradient(
      cx - radius * 0.25,
      cy - radius * 0.22,
      radius * 0.05,
      cx,
      cy,
      radius,
    );
    landGrad.addColorStop(0, 'rgba(52, 211, 153, 0.62)');
    landGrad.addColorStop(0.55, 'rgba(20, 184, 166, 0.52)');
    landGrad.addColorStop(1, 'rgba(14, 116, 144, 0.42)');
    ctx.fillStyle = landGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(165, 243, 252, 0.82)';
    ctx.lineWidth = compact ? 0.75 : 1.0;
    ctx.stroke();
  }

  // Country border lines inside continents
  if (!compact) {
    ctx.beginPath();
    path(WORLD_BORDERS_GEO);
    ctx.strokeStyle = wireframe ? 'rgba(34, 211, 238, 0.25)' : 'rgba(186, 230, 253, 0.24)';
    ctx.lineWidth = 0.55;
    ctx.stroke();
  }

  // Real UTC night-side hemisphere shading
  const nightCircle = geoCircle()
    .center([subsolarLon + 180, -declDeg])
    .radius(90)
    .precision(6)();
  ctx.beginPath();
  path(nightCircle);
  ctx.fillStyle = wireframe ? 'rgba(1, 4, 12, 0.46)' : 'rgba(1, 5, 14, 0.44)';
  ctx.fill();

  // Subtle solar terminator horizon line
  if (!compact) {
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.24)';
    ctx.lineWidth = 0.9;
    ctx.stroke();
  }

  // Atmospheric Fresnel edge sheen inside limb
  const limbGrad = ctx.createRadialGradient(cx, cy, radius * 0.72, cx, cy, radius);
  limbGrad.addColorStop(0, 'rgba(56, 189, 248, 0)');
  limbGrad.addColorStop(0.84, 'rgba(34, 211, 238, 0.08)');
  limbGrad.addColorStop(1, 'rgba(125, 211, 252, 0.42)');
  ctx.fillStyle = limbGrad;
  ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);

  // Subtle concentric tactical radar range rings layered over Earth
  ctx.lineWidth = compact ? 0.6 : 0.85;
  const ringRatios = compact ? [0.42, 0.74] : [0.3, 0.6, 0.86];
  for (const ratio of ringRatios) {
    ctx.strokeStyle = 'rgba(103, 232, 249, 0.22)';
    ctx.setLineDash(compact ? [] : [3, 4]);
    ctx.beginPath();
    ctx.arc(cx, cy, radius * ratio, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Radar phosphor sweep wedge gliding over Earth surface
  if (showSweep) {
    const steps = compact ? 16 : 24;
    for (let i = 0; i < steps; i += 1) {
      const a0 = sweepAngle - (i + 1) * (compact ? 0.046 : 0.036);
      const a1 = sweepAngle - i * (compact ? 0.046 : 0.036);
      const alpha = ((compact ? 0.22 : 0.24) * (1 - i / steps)).toFixed(3);
      ctx.fillStyle = `rgba(34, 211, 238, ${alpha})`;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radius, a0, a1);
      ctx.closePath();
      ctx.fill();
    }

    // Crisp leading sweep beam
    ctx.strokeStyle = 'rgba(165, 243, 252, 0.92)';
    ctx.lineWidth = compact ? 1.3 : 1.7;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(
      cx + Math.cos(sweepAngle) * radius,
      cy + Math.sin(sweepAngle) * radius,
    );
    ctx.stroke();
  }

  // Real-world geographic event & trend beacons rotating on the 3D Earth surface
  if (!compact && markers.length > 0) {
    const radDeg = Math.PI / 180;
    const centerLonRad = centerLon * radDeg;
    const centerLatRad = centerLat * radDeg;

    for (const marker of markers) {
      const mLonRad = marker.lon * radDeg;
      const mLatRad = marker.lat * radDeg;
      // Spherical dot product check: > 0 means marker is on the visible hemisphere
      const cosDist =
        Math.sin(centerLatRad) * Math.sin(mLatRad) +
        Math.cos(centerLatRad) * Math.cos(mLatRad) * Math.cos(mLonRad - centerLonRad);
      if (cosDist <= 0.04) continue;

      const projected = projection([marker.lon, marker.lat]);
      if (!projected) continue;
      const [mx, my] = projected;
      const horizonFade = Math.min(1, (cosDist - 0.04) / 0.28);

      ctx.save();
      ctx.globalAlpha = marker.selected ? 1 : 0.88 * horizonFade;

      if (marker.selected) {
        const pulse = 7 + 3 * (0.5 + 0.5 * Math.sin(now.getTime() / 220));
        ctx.strokeStyle = marker.color;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(mx, my, pulse, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.fillStyle = marker.color;
      ctx.globalAlpha = (marker.selected ? 0.34 : 0.22) * horizonFade;
      ctx.beginPath();
      ctx.arc(mx, my, marker.selected ? 6.8 : 4.8, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = marker.selected ? 1 : 0.92 * horizonFade;
      ctx.fillStyle = marker.color;
      ctx.beginPath();
      ctx.arc(mx, my, marker.selected ? 3.2 : 2.3, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  }

  // Projected severe storm tracks & pulsing cyclone/warning cores on the 3D Earth
  if (!compact && stormTracks.length > 0) {
    const radDeg = Math.PI / 180;
    const centerLonRad = centerLon * radDeg;
    const centerLatRad = centerLat * radDeg;
    const pulsePhase = 0.5 + 0.5 * Math.sin(now.getTime() / 240);

    for (const track of stormTracks) {
      if (track.points.length === 0) continue;
      ctx.save();
      ctx.strokeStyle = track.color;
      ctx.lineWidth = track.selected ? 2 : 1.3;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      let started = false;
      for (const pt of track.points) {
        const pLonRad = pt.lon * radDeg;
        const pLatRad = pt.lat * radDeg;
        const cosDist =
          Math.sin(centerLatRad) * Math.sin(pLatRad) +
          Math.cos(centerLatRad) * Math.cos(pLatRad) * Math.cos(pLonRad - centerLonRad);
        if (cosDist <= 0.02) {
          started = false;
          continue;
        }
        const pr = projection([pt.lon, pt.lat]);
        if (!pr) continue;
        if (!started) {
          ctx.moveTo(pr[0], pr[1]);
          started = true;
        } else {
          ctx.lineTo(pr[0], pr[1]);
        }
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // Draw storm origin pulsing warning beacon
      const origin = track.points[0];
      const oCos =
        Math.sin(centerLatRad) * Math.sin(origin.lat * radDeg) +
        Math.cos(centerLatRad) *
          Math.cos(origin.lat * radDeg) *
          Math.cos((origin.lon - centerLon) * radDeg);
      if (oCos > 0.05) {
        const pr = projection([origin.lon, origin.lat]);
        if (pr) {
          ctx.globalAlpha = 0.45 + 0.4 * pulsePhase;
          ctx.strokeStyle = track.color;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(pr[0], pr[1], 5 + pulsePhase * 4.5, 0, Math.PI * 2);
          ctx.stroke();

          ctx.globalAlpha = 1;
          ctx.fillStyle = track.color;
          ctx.beginPath();
          ctx.arc(pr[0], pr[1], 3.1, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }
  }

  // Real-time simulated lightning strike pulses & expanding shockwave rings on visible hemisphere
  if (!compact && lightningFlashes.length > 0) {
    for (const flash of lightningFlashes) {
      if (flash.ageRatio < 0 || flash.ageRatio >= 1) continue;
      const proj = projectOrthographicPoint(
        flash.lon,
        flash.lat,
        centerLon,
        centerLat,
        cx,
        cy,
        radius,
        1.006,
      );
      if (proj.cosDist <= 0.04) continue;

      const fade = Math.pow(1 - flash.ageRatio, 1.45);
      const horizonFade = Math.min(1, (proj.cosDist - 0.04) / 0.25);
      const alpha = fade * horizonFade;
      const ringR = 2.5 + flash.ageRatio * (11 + flash.intensity * 8);

      ctx.save();
      ctx.globalAlpha = 0.82 * alpha;
      ctx.strokeStyle = flash.intensity >= 0.7 ? '#fef08a' : '#7dd3fc';
      ctx.lineWidth = Math.max(0.7, 1.8 * (1 - flash.ageRatio));
      ctx.beginPath();
      ctx.arc(proj.x, proj.y, ringR, 0, Math.PI * 2);
      ctx.stroke();

      const glowR = 5.5 + (1 - flash.ageRatio) * 7;
      const grad = ctx.createRadialGradient(proj.x, proj.y, 0.5, proj.x, proj.y, glowR);
      grad.addColorStop(0, `rgba(255, 255, 255, ${(0.95 * alpha).toFixed(2)})`);
      grad.addColorStop(0.45, `rgba(250, 204, 21, ${(0.55 * alpha).toFixed(2)})`);
      grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.globalAlpha = 1;
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(proj.x, proj.y, glowR, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = 0.96 * alpha;
      ctx.fillStyle = '#fef9c3';
      ctx.beginPath();
      ctx.arc(proj.x, proj.y, flash.ageRatio < 0.2 ? 2.4 : 1.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  ctx.restore();

  // Outer planetary atmosphere & radar bezel ring
  ctx.strokeStyle = wireframe ? 'rgba(103, 232, 249, 0.82)' : 'rgba(56, 189, 248, 0.68)';
  ctx.lineWidth = compact ? 1.2 : 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  // 3D Atmospheric Aerosol & Particulate Shell (unclipped so elevated plumes protrude past Earth's limb)
  if (!compact && aerosols.length > 0) {
    const tSec = now.getTime() / 1000;

    // Subtle tinted atmospheric scattering rim halo
    if (aerosolTint) {
      ctx.save();
      const rim = ctx.createRadialGradient(cx, cy, radius * 0.94, cx, cy, radius * 1.15);
      rim.addColorStop(0, 'rgba(0, 0, 0, 0)');
      rim.addColorStop(0.45, aerosolTint);
      rim.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = rim;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Back-to-front depth sort using cosDist so nearer 3D plumes overlay farther ones cleanly
    const projectedPlumes = aerosols
      .map((plume) => {
        const altScale = 1 + 0.025 + Math.min(1, Math.max(0.05, plume.intensity)) * 0.145;
        const base = projectOrthographicPoint(plume.lon, plume.lat, centerLon, centerLat, cx, cy, radius, 1);
        const top = projectOrthographicPoint(plume.lon, plume.lat, centerLon, centerLat, cx, cy, radius, altScale);
        return { plume, base, top };
      })
      .filter((entry) => entry.base.cosDist > -0.14)
      .sort((a, b) => a.base.cosDist - b.base.cosDist);

    for (const { plume, base, top } of projectedPlumes) {
      const alphaBase =
        base.cosDist <= 0.05
          ? Math.max(0.18, (base.cosDist + 0.14) / 0.19)
          : Math.min(1, 0.45 + base.cosDist * 0.55);
      const isSelected = Boolean(plume.selected);
      const radiusPx = 4 + plume.intensity * 10.5;
      const pulse = 0.88 + 0.12 * Math.sin(tSec * 2.8 + plume.lon * 0.08 + plume.lat * 0.11);

      ctx.save();
      // Only draw surface-anchored atmospheric haze disc on the visible hemisphere
      if (base.cosDist > 0.03) {
        const haze = ctx.createRadialGradient(base.x, base.y, 1, base.x, base.y, radiusPx * 1.45);
        haze.addColorStop(0, plume.color);
        haze.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = (isSelected ? 0.45 : 0.24) * alphaBase * (0.4 + plume.intensity * 0.6);
        ctx.fillStyle = haze;
        ctx.beginPath();
        ctx.arc(base.x, base.y, radiusPx * 1.45, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3D radial particulate column connecting Earth's surface up to atmospheric shell altitude
      ctx.globalAlpha = (isSelected ? 0.95 : 0.56 + plume.intensity * 0.35) * alphaBase;
      ctx.strokeStyle = plume.color;
      ctx.lineWidth = isSelected ? 2.6 : 1.1 + plume.intensity * 1.8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(base.x, base.y);
      ctx.lineTo(top.x, top.y);
      ctx.stroke();

      // Elevated glowing aerosol plume cap with gentle 3D particle drift
      const capR = (isSelected ? 4.4 : 2.1 + plume.intensity * 2.8) * pulse;
      ctx.globalAlpha = (isSelected ? 1 : 0.82) * alphaBase;
      ctx.fillStyle = plume.color;
      ctx.beginPath();
      ctx.arc(top.x, top.y, capR, 0, Math.PI * 2);
      ctx.fill();

      if (plume.intensity >= 0.35 || isSelected) {
        // Orbiting micro-aerosol motes hovering around high-density plumes
        const moteCount = isSelected ? 4 : 2;
        for (let m = 0; m < moteCount; m += 1) {
          const ang = tSec * (1.2 + m * 0.35) + plume.lon + (m * Math.PI * 2) / moteCount;
          const dist = capR + 2.5 + Math.sin(tSec * 2 + m) * 1.5;
          ctx.globalAlpha = 0.62 * alphaBase;
          ctx.beginPath();
          ctx.arc(top.x + Math.cos(ang) * dist, top.y + Math.sin(ang) * dist, 1.05, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (isSelected) {
        ctx.globalAlpha = 0.92;
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(top.x, top.y, capR + 5.5, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
}
