import { useEffect, useMemo, useRef } from 'react';
import {
  extractIsobarSegments,
  isobarColor,
  sampleSynopticField,
  SEVERITY_META,
  windSpeedColor,
} from '../lib/meteoOverlay';
import type { GlobalSynopticResponse, SimulatedLightningFlash } from '../types/jarvis';

const TILE_SIZE = 256;

function latLonToWorldPx(lat: number, lon: number, zoom: number): { x: number; y: number } {
  const scale = TILE_SIZE * 2 ** zoom;
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const x = ((lon + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function worldPxToLatLon(x: number, y: number, zoom: number): { lat: number; lon: number } {
  const scale = TILE_SIZE * 2 ** zoom;
  const lon = ((((x / scale) * 360 - 180) + 540) % 360) - 180;
  const n = Math.PI - (2 * Math.PI * y) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return {
    lat: Math.max(-85, Math.min(85, lat)),
    lon,
  };
}

interface WindParticle {
  x: number;
  y: number;
  age: number;
  maxAge: number;
}

interface SynopticOverlayCanvasProps {
  synoptic: GlobalSynopticResponse | null;
  width: number;
  height: number;
  centerLat: number;
  centerLon: number;
  zoom: number;
  showWindVectors: boolean;
  showVelocityVectors?: boolean;
  showIsobars: boolean;
  showStormTracks?: boolean;
  showDopplerOverlay?: boolean;
  dopplerScheme?: number;
  showLightning?: boolean;
  lightningFlashes?: SimulatedLightningFlash[];
  animationSpeed?: number;
  targetLat?: number;
  targetLon?: number;
}

function reflectivityColor(intensity: number, scheme: number): string {
  // intensity in 0..1 (mapped from real precipMm / weatherCode / gustKmh)
  if (scheme === 2) {
    // Universal Blue
    if (intensity >= 0.8) return '125, 211, 252';
    if (intensity >= 0.55) return '56, 189, 248';
    if (intensity >= 0.3) return '14, 165, 233';
    return '2, 132, 199';
  }
  if (scheme === 4) {
    // TWC
    if (intensity >= 0.85) return '192, 132, 252';
    if (intensity >= 0.65) return '239, 68, 68';
    if (intensity >= 0.45) return '250, 204, 21';
    if (intensity >= 0.25) return '34, 197, 94';
    return '56, 189, 248';
  }
  if (scheme === 8) {
    // Selex / Rainbow
    if (intensity >= 0.85) return '232, 121, 249';
    if (intensity >= 0.65) return '244, 63, 94';
    if (intensity >= 0.45) return '251, 146, 60';
    if (intensity >= 0.25) return '52, 211, 153';
    return '34, 211, 238';
  }
  // Default: NEXRAD Level III (scheme 6)
  if (intensity >= 0.85) return '217, 70, 239';
  if (intensity >= 0.65) return '239, 68, 68';
  if (intensity >= 0.45) return '249, 115, 22';
  if (intensity >= 0.28) return '250, 204, 21';
  return '34, 197, 94';
}

/**
 * Renders georeferenced barometric pressure contour lines (isobars), H/L centers,
 * projected storm tracks, animated Doppler reflectivity & sweep, and animated
 * real-data global wind vector streamlines aligned precisely over Web Mercator tiles.
 */
export function SynopticOverlayCanvas({
  synoptic,
  width,
  height,
  centerLat,
  centerLon,
  zoom,
  showWindVectors,
  showVelocityVectors = true,
  showIsobars,
  showStormTracks = true,
  showDopplerOverlay = false,
  dopplerScheme = 6,
  showLightning = false,
  lightningFlashes = [],
  animationSpeed = 1,
  targetLat,
  targetLon,
}: SynopticOverlayCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<WindParticle[]>([]);
  const simTimeRef = useRef<number>(0);
  const lightningRef = useRef<SimulatedLightningFlash[]>(lightningFlashes);
  lightningRef.current = lightningFlashes;
  const viewRef = useRef({
    width,
    height,
    centerLat,
    centerLon,
    zoom,
    showWindVectors,
    showVelocityVectors,
    showIsobars,
    showStormTracks,
    showDopplerOverlay,
    dopplerScheme,
    showLightning,
    animationSpeed,
    targetLat,
    targetLon,
  });
  viewRef.current = {
    width,
    height,
    centerLat,
    centerLon,
    zoom,
    showWindVectors,
    showVelocityVectors,
    showIsobars,
    showStormTracks,
    showDopplerOverlay,
    dopplerScheme,
    showLightning,
    animationSpeed,
    targetLat,
    targetLon,
  };

  const isobars = useMemo(() => {
    if (!synoptic) return null;
    return extractIsobarSegments(synoptic, 4);
  }, [synoptic]);

  const isobarsRef = useRef(isobars);
  isobarsRef.current = isobars;

  const reducedMotion = useMemo(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
    [],
  );

  // Initialize wind streamline particles whenever viewport size changes
  useEffect(() => {
    const count = 175;
    particlesRef.current = Array.from({ length: count }, () => ({
      x: Math.random() * Math.max(100, width),
      y: Math.random() * Math.max(100, height),
      age: Math.random() * 65,
      maxAge: 45 + Math.random() * 45,
    }));
  }, [width, height]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!synoptic && !showDopplerOverlay && !showLightning) {
      ctx.clearRect(0, 0, width, height);
      return;
    }
    if (
      !showWindVectors &&
      !showVelocityVectors &&
      !showIsobars &&
      !showStormTracks &&
      !showDopplerOverlay &&
      !showLightning
    ) {
      ctx.clearRect(0, 0, width, height);
      return;
    }

    let rafId = 0;

    const projectToScreen = (
      lat: number,
      lon: number,
      cPx: { x: number; y: number },
      z: number,
      w: number,
      h: number,
      wrapOffset = 0,
    ) => {
      const pt = latLonToWorldPx(lat, lon, z);
      const worldW = TILE_SIZE * 2 ** z;
      return {
        x: w / 2 + (pt.x + wrapOffset * worldW - cPx.x),
        y: h / 2 + (pt.y - cPx.y),
      };
    };

    const drawStaticLayers = (
      ts: number,
      w: number,
      h: number,
      cLat: number,
      cLon: number,
      z: number,
    ) => {
      const cPx = latLonToWorldPx(cLat, cLon, z);
      const vIso = isobarsRef.current;

      // 0. Doppler Precipitation Reflectivity Heat Cells & Animated Radial Sweep
      if (viewRef.current.showDopplerOverlay) {
        const scheme = viewRef.current.dopplerScheme ?? 6;
        if (synoptic) {
          const pulse = 0.88 + 0.12 * Math.sin(ts / 480);
          for (const pt of synoptic.points) {
            const precipScore = pt.precipMm >= 4 ? 0.92 : pt.precipMm >= 1.5 ? 0.68 : pt.precipMm >= 0.3 ? 0.42 : pt.precipMm > 0 ? 0.22 : 0;
            const codeScore = pt.weatherCode >= 95 ? 0.9 : pt.weatherCode >= 80 || pt.weatherCode >= 65 ? 0.72 : pt.weatherCode >= 61 ? 0.5 : pt.weatherCode >= 51 ? 0.28 : 0;
            const intensity = Math.max(precipScore, codeScore);
            if (intensity <= 0.18) continue;

            const rgb = reflectivityColor(intensity, scheme);
            const cellRadius = Math.max(26, Math.min(82, (28 + intensity * 38) * (z <= 4 ? 0.9 : 1.15)));
            for (const wrapOff of [-1, 0, 1]) {
              const p = projectToScreen(pt.lat, pt.lon, cPx, z, w, h, wrapOff);
              if (p.x < -cellRadius || p.x > w + cellRadius || p.y < -cellRadius || p.y > h + cellRadius) continue;
              const grad = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, cellRadius);
              grad.addColorStop(0, `rgba(${rgb}, ${(0.34 * pulse).toFixed(2)})`);
              grad.addColorStop(0.45, `rgba(${rgb}, ${(0.18 * pulse).toFixed(2)})`);
              grad.addColorStop(1, `rgba(${rgb}, 0)`);
              ctx.fillStyle = grad;
              ctx.beginPath();
              ctx.arc(p.x, p.y, cellRadius, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }

        // Subtle animated Doppler radar range rings + sweep wedge around locked target
        const tLat = viewRef.current.targetLat ?? cLat;
        const tLon = viewRef.current.targetLon ?? cLon;
        const tp = projectToScreen(tLat, tLon, cPx, z, w, h, 0);
        const dopplerR = Math.min(w, h) * 0.44;
        ctx.save();
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.22)';
        ctx.lineWidth = 0.85;
        ctx.setLineDash([4, 4]);
        for (const frac of [0.35, 0.68, 1]) {
          ctx.beginPath();
          ctx.arc(tp.x, tp.y, dopplerR * frac, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.setLineDash([]);

        if (!reducedMotion) {
          const sweepAng = (ts * 0.00095) % (Math.PI * 2);
          const wedgeSteps = 14;
          for (let i = 0; i < wedgeSteps; i += 1) {
            const a0 = sweepAng - (i + 1) * 0.04;
            const a1 = sweepAng - i * 0.04;
            const alpha = (0.14 * (1 - i / wedgeSteps)).toFixed(3);
            ctx.fillStyle = `rgba(34, 211, 238, ${alpha})`;
            ctx.beginPath();
            ctx.moveTo(tp.x, tp.y);
            ctx.arc(tp.x, tp.y, dopplerR, a0, a1);
            ctx.closePath();
            ctx.fill();
          }
          ctx.strokeStyle = 'rgba(103, 232, 249, 0.55)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(tp.x, tp.y);
          ctx.lineTo(tp.x + Math.cos(sweepAng) * dopplerR, tp.y + Math.sin(sweepAng) * dopplerR);
          ctx.stroke();
        }
        ctx.restore();
      }

      if (!synoptic) return;

      // 1. Barometric Pressure Contour Lines (Isobars) + labels + H/L markers
      if (viewRef.current.showIsobars && vIso) {
        const grouped = new Map<number, typeof vIso.segments>();
        for (const seg of vIso.segments) {
          if (!grouped.has(seg.level)) grouped.set(seg.level, []);
          grouped.get(seg.level)!.push(seg);
        }

        for (const [level, segs] of grouped.entries()) {
          const major = level % 8 === 0;
          ctx.strokeStyle = isobarColor(level);
          ctx.lineWidth = major ? 1.5 : 0.9;
          if (!major) ctx.setLineDash([4, 3]);
          else ctx.setLineDash([]);
          ctx.beginPath();

          for (const wrapOff of [-1, 0, 1]) {
            for (const s of segs) {
              const p1 = projectToScreen(s.lat1, s.lon1, cPx, z, w, h, wrapOff);
              const p2 = projectToScreen(s.lat2, s.lon2, cPx, z, w, h, wrapOff);
              if (
                (p1.x < -60 && p2.x < -60) ||
                (p1.x > w + 60 && p2.x > w + 60) ||
                (p1.y < -60 && p2.y < -60) ||
                (p1.y > h + 60 && p2.y > h + 60)
              ) {
                continue;
              }
              ctx.moveTo(p1.x, p1.y);
              ctx.lineTo(p2.x, p2.y);
            }
          }
          ctx.stroke();
        }
        ctx.setLineDash([]);

        // Isobar numeric labels (hPa)
        ctx.font = '600 9px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const drawnLabels: Array<{ x: number; y: number }> = [];
        for (const lbl of vIso.labels) {
          if (!lbl.major && z < 4) continue;
          for (const wrapOff of [-1, 0, 1]) {
            const p = projectToScreen(lbl.lat, lbl.lon, cPx, z, w, h, wrapOff);
            if (p.x < 18 || p.x > w - 18 || p.y < 14 || p.y > h - 14) continue;
            if (drawnLabels.some((d) => Math.hypot(d.x - p.x, d.y - p.y) < 58)) continue;
            drawnLabels.push(p);
            const text = String(lbl.level);
            ctx.fillStyle = 'rgba(2, 6, 13, 0.78)';
            ctx.fillRect(p.x - 14, p.y - 6, 28, 12);
            ctx.fillStyle = isobarColor(lbl.level);
            ctx.fillText(text, p.x, p.y);
          }
        }

        // High (H) & Low (L) barometric centers inside satellite viewport
        const drawCenterBadge = (
          lat: number,
          lon: number,
          symbol: 'H' | 'L',
          pressure: number,
          color: string,
        ) => {
          for (const wrapOff of [-1, 0, 1]) {
            const p = projectToScreen(lat, lon, cPx, z, w, h, wrapOff);
            if (p.x < 16 || p.x > w - 16 || p.y < 16 || p.y > h - 16) continue;
            ctx.fillStyle = 'rgba(2, 6, 13, 0.8)';
            ctx.beginPath();
            ctx.arc(p.x, p.y, 12, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = color;
            ctx.lineWidth = 1.2;
            ctx.stroke();

            ctx.fillStyle = color;
            ctx.font = '700 11px "JetBrains Mono", monospace';
            ctx.fillText(symbol, p.x, p.y - 2);
            ctx.font = '500 7px "JetBrains Mono", monospace';
            ctx.fillText(String(pressure), p.x, p.y + 7);
          }
        };

        for (const hc of synoptic.highPressureCenters) {
          drawCenterBadge(hc.lat, hc.lon, 'H', hc.pressureHpa, '#34d399');
        }
        for (const lc of synoptic.lowPressureCenters) {
          drawCenterBadge(lc.lat, lc.lon, 'L', lc.pressureHpa, '#fb7185');
        }
      }

      // 2. Active Storm Track Projections overlaid on Satellite Imagery
      if (viewRef.current.showStormTracks && synoptic.alerts.length > 0) {
        const pulse = 0.5 + 0.5 * Math.sin(ts / 260);
        for (const alert of synoptic.alerts) {
          const meta = SEVERITY_META[alert.severity];
          const track = alert.trackProjection;
          if (track.length === 0) continue;

          for (const wrapOff of [-1, 0, 1]) {
            const pts = track.map((tp) => ({
              ...tp,
              ...projectToScreen(tp.lat, tp.lon, cPx, z, w, h, wrapOff),
            }));
            const inView = pts.some((p) => p.x >= -40 && p.x <= w + 40 && p.y >= -40 && p.y <= h + 40);
            if (!inView) continue;

            ctx.save();
            ctx.strokeStyle = meta.color;
            ctx.lineWidth = 1.6;
            ctx.setLineDash([5, 4]);
            ctx.beginPath();
            for (let i = 0; i < pts.length; i += 1) {
              const p = pts[i];
              if (i === 0 || Math.abs(p.x - pts[i - 1].x) > TILE_SIZE * 2 ** (z - 1)) {
                ctx.moveTo(p.x, p.y);
              } else {
                ctx.lineTo(p.x, p.y);
              }
            }
            ctx.stroke();
            ctx.setLineDash([]);

            // Uncertainty circles & labels
            for (let i = 1; i < pts.length; i += 1) {
              const p = pts[i];
              const pxPerKm = (TILE_SIZE * 2 ** z) / 40075;
              const radPx = Math.max(6, Math.min(34, p.coneRadiusKm * pxPerKm));
              ctx.fillStyle = meta.color;
              ctx.globalAlpha = 0.1;
              ctx.beginPath();
              ctx.arc(p.x, p.y, radPx, 0, Math.PI * 2);
              ctx.fill();
              ctx.globalAlpha = 0.7;
              ctx.beginPath();
              ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
              ctx.fill();
              ctx.font = '600 8px "JetBrains Mono", monospace';
              ctx.fillText(p.label, p.x, p.y - 7);
            }

            // Animated marching directional trajectory chevrons along +0h -> +24h track
            const worldJump = TILE_SIZE * 2 ** (z - 1);
            for (let i = 0; i < pts.length - 1; i += 1) {
              const a = pts[i];
              const b = pts[i + 1];
              const segDx = b.x - a.x;
              const segDy = b.y - a.y;
              const segLen = Math.hypot(segDx, segDy);
              if (segLen < 12 || Math.abs(segDx) > worldJump) continue;
              const ang = Math.atan2(segDy, segDx);
              const phaseOffset = reducedMotion ? 0.5 : ((ts * 0.00075 + i * 0.3) % 1);
              const chevronCount = segLen > 56 ? 2 : 1;
              for (let c = 0; c < chevronCount; c += 1) {
                const frac = (phaseOffset + c / chevronCount) % 1;
                const cx = a.x + segDx * frac;
                const cy = a.y + segDy * frac;
                ctx.globalAlpha = 0.92;
                ctx.strokeStyle = meta.color;
                ctx.lineWidth = 1.75;
                ctx.beginPath();
                ctx.moveTo(cx - Math.cos(ang - 0.65) * 5.2, cy - Math.sin(ang - 0.65) * 5.2);
                ctx.lineTo(cx + Math.cos(ang) * 2.2, cy + Math.sin(ang) * 2.2);
                ctx.lineTo(cx - Math.cos(ang + 0.65) * 5.2, cy - Math.sin(ang + 0.65) * 5.2);
                ctx.stroke();
              }
            }

            // Pulsing storm core beacon
            const origin = pts[0];
            ctx.globalAlpha = 0.4 + 0.4 * pulse;
            ctx.strokeStyle = meta.color;
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.arc(origin.x, origin.y, 8 + pulse * 8, 0, Math.PI * 2);
            ctx.stroke();

            ctx.globalAlpha = 1;
            ctx.fillStyle = meta.color;
            ctx.beginPath();
            ctx.arc(origin.x, origin.y, 4, 0, Math.PI * 2);
            ctx.fill();

            // Compact directional heading & speed vector badge at storm origin
            if (pts.length >= 2) {
              const p0 = track[0];
              const p1 = track[1];
              const dLon = (p1.lon - p0.lon) * Math.cos((((p0.lat + p1.lat) * 0.5) * Math.PI) / 180);
              const dLat = p1.lat - p0.lat;
              const bearing = Math.round(((Math.atan2(dLon, dLat) * 180) / Math.PI + 360) % 360);
              const hrs = Math.max(1, p1.hourOffset - p0.hourOffset);
              const distKm = Math.hypot(dLon * 111, dLat * 111);
              const speedKmh = Math.round(distKm / hrs);
              const tag = `${String(bearing).padStart(3, '0')}° · ${speedKmh}km/h`;
              ctx.font = '600 8px "JetBrains Mono", monospace';
              const tw = ctx.measureText(tag).width + 8;
              ctx.fillStyle = 'rgba(2, 6, 13, 0.85)';
              ctx.fillRect(origin.x + 10, origin.y - 16, tw, 13);
              ctx.strokeStyle = meta.color;
              ctx.lineWidth = 0.8;
              ctx.strokeRect(origin.x + 10, origin.y - 16, tw, 13);
              ctx.fillStyle = meta.color;
              ctx.textAlign = 'left';
              ctx.textBaseline = 'middle';
              ctx.fillText(tag, origin.x + 14, origin.y - 9.5);
            }
            ctx.restore();
          }
        }
      }

      // 3. Animated Regional Velocity Vector Field Lines (wind speed & direction arrows)
      if (viewRef.current.showVelocityVectors && synoptic) {
        const step = 62;
        ctx.save();
        ctx.lineCap = 'round';
        for (let y = step / 2; y < h; y += step) {
          for (let x = step / 2; x < w; x += step) {
            const geo = worldPxToLatLon(cPx.x + (x - w / 2), cPx.y + (y - h / 2), z);
            const sample = sampleSynopticField(synoptic, geo.lat, geo.lon);
            const speed = sample.speedKmh;
            if (speed < 4) continue;

            const mag = Math.max(0.01, speed);
            const ux = sample.u / mag;
            const uy = -sample.v / mag;
            const len = Math.max(12, Math.min(34, 8 + speed * 0.44));
            const sx = x - ux * len * 0.42;
            const sy = y - uy * len * 0.42;
            const ex = x + ux * len * 0.58;
            const ey = y + uy * len * 0.58;
            const ang = Math.atan2(uy, ux);
            const color = windSpeedColor(speed);

            // Base vector shaft
            ctx.globalAlpha = speed >= 35 ? 0.82 : 0.48;
            ctx.strokeStyle = color;
            ctx.lineWidth = speed >= 45 ? 1.8 : 1.15;
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(ex, ey);
            ctx.stroke();

            // Animated travelling velocity pulse along shaft
            if (!reducedMotion) {
              const pulseRate = 0.001 + Math.min(0.0032, speed * 0.000045);
              const tPulse = ((ts * pulseRate + x * 0.013 + y * 0.019) % 1);
              const px = sx + (ex - sx) * tPulse;
              const py = sy + (ey - sy) * tPulse;
              ctx.globalAlpha = 0.92;
              ctx.fillStyle = '#e0f2fe';
              ctx.beginPath();
              ctx.arc(px, py, speed >= 40 ? 2 : 1.4, 0, Math.PI * 2);
              ctx.fill();
            }

            // Directional arrowhead
            const headLen = speed >= 35 ? 5.2 : 4;
            ctx.globalAlpha = speed >= 35 ? 0.94 : 0.65;
            ctx.beginPath();
            ctx.moveTo(ex, ey);
            ctx.lineTo(ex - Math.cos(ang - 0.52) * headLen, ey - Math.sin(ang - 0.52) * headLen);
            ctx.moveTo(ex, ey);
            ctx.lineTo(ex - Math.cos(ang + 0.52) * headLen, ey - Math.sin(ang + 0.52) * headLen);
            ctx.stroke();

            // Speed readout label on strong / gale velocity vectors
            if (speed >= 35) {
              ctx.globalAlpha = 0.86;
              ctx.font = '600 8px "JetBrains Mono", monospace';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'bottom';
              const label = `${Math.round(speed)}`;
              ctx.fillStyle = 'rgba(2, 6, 13, 0.72)';
              ctx.fillRect(x - 8, y - len * 0.25 - 9, 16, 9);
              ctx.fillStyle = color;
              ctx.fillText(label, x, y - len * 0.25);
            }
          }
        }
        ctx.restore();
      }
    };

    const drawLightningLayer = (
      w: number,
      h: number,
      cLat: number,
      cLon: number,
      z: number,
    ) => {
      if (!viewRef.current.showLightning) return;
      const flashes = lightningRef.current;
      if (flashes.length === 0) return;

      const nowMs = Date.now();
      const cPx = latLonToWorldPx(cLat, cLon, z);

      ctx.save();
      for (const flash of flashes) {
        const ageMs = nowMs - flash.createdAt;
        if (ageMs < 0 || ageMs > 1550) continue;
        const life = ageMs / 1550; // 0..1
        const ringAlpha = Math.pow(1 - life, 1.5);
        const boltActive = ageMs < 380 && !reducedMotion;

        // Deterministic jitter seed from flash.id so bolt shape stays crisp across frames
        let seed = 0;
        for (let i = 0; i < flash.id.length; i += 1) {
          seed = (seed * 31 + flash.id.charCodeAt(i)) | 0;
        }
        const rand = (n: number) => {
          const v = Math.sin(seed + n * 12.9898) * 43758.5453;
          return v - Math.floor(v);
        };

        for (const wrapOff of [-1, 0, 1]) {
          const p = projectToScreen(flash.lat, flash.lon, cPx, z, w, h, wrapOff);
          if (p.x < -50 || p.x > w + 50 || p.y < -50 || p.y > h + 50) continue;

          // Expanding shockwave ring
          const ringR = 5 + life * (24 + flash.intensity * 18);
          ctx.globalAlpha = 0.78 * ringAlpha;
          ctx.strokeStyle = flash.intensity >= 0.7 ? '#fef08a' : '#7dd3fc';
          ctx.lineWidth = Math.max(0.8, 2.2 * (1 - life));
          ctx.beginPath();
          ctx.arc(p.x, p.y, ringR, 0, Math.PI * 2);
          ctx.stroke();

          // Inner electric corona glow
          const glowR = 10 + (1 - life) * 14;
          const grad = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, glowR);
          grad.addColorStop(0, `rgba(255, 255, 255, ${(0.88 * ringAlpha).toFixed(2)})`);
          grad.addColorStop(0.45, `rgba(250, 204, 21, ${(0.45 * ringAlpha).toFixed(2)})`);
          grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
          ctx.globalAlpha = 1;
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(p.x, p.y, glowR, 0, Math.PI * 2);
          ctx.fill();

          // Jagged downward lightning bolt discharge on fresh strike
          if (boltActive) {
            const boltFade = 1 - ageMs / 380;
            const boltH = 18 + flash.intensity * 14;
            let bx = p.x + (rand(1) - 0.5) * 8;
            let by = p.y - boltH;
            ctx.globalAlpha = 0.95 * boltFade;
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1.9;
            ctx.shadowColor = '#38bdf8';
            ctx.shadowBlur = 8;
            ctx.beginPath();
            ctx.moveTo(bx, by);
            const segs = 4;
            for (let s = 1; s <= segs; s += 1) {
              const t = s / segs;
              const nx = s === segs ? p.x : p.x + (rand(s * 3) - 0.5) * 12;
              const ny = p.y - boltH * (1 - t);
              ctx.lineTo(nx, ny);
              // Short side branch
              if (s === 2) {
                ctx.moveTo(nx, ny);
                ctx.lineTo(nx + (rand(17) > 0.5 ? 7 : -7), ny + 7);
                ctx.moveTo(nx, ny);
              }
              bx = nx;
              by = ny;
            }
            ctx.stroke();
            ctx.shadowBlur = 0;
          }

          // Crisp core strike dot
          ctx.globalAlpha = 0.9 * ringAlpha;
          ctx.fillStyle = '#fef9c3';
          ctx.beginPath();
          ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    };

    const drawStaticWindGrid = (w: number, h: number, cLat: number, cLon: number, z: number) => {
      if (!synoptic) return;
      const cPx = latLonToWorldPx(cLat, cLon, z);
      const step = 48;
      ctx.lineWidth = 1.3;
      for (let y = step / 2; y < h; y += step) {
        for (let x = step / 2; x < w; x += step) {
          const geo = worldPxToLatLon(cPx.x + (x - w / 2), cPx.y + (y - h / 2), z);
          const sample = sampleSynopticField(synoptic, geo.lat, geo.lon);
          const len = Math.max(8, Math.min(20, sample.speedKmh * 0.34));
          const mag = Math.max(0.01, sample.speedKmh);
          const dx = (sample.u / mag) * len;
          const dy = (-sample.v / mag) * len;
          const color = windSpeedColor(sample.speedKmh);
          ctx.strokeStyle = color;
          ctx.beginPath();
          ctx.moveTo(x - dx * 0.5, y - dy * 0.5);
          ctx.lineTo(x + dx * 0.5, y + dy * 0.5);
          ctx.stroke();

          const angle = Math.atan2(dy, dx);
          ctx.beginPath();
          ctx.moveTo(x + dx * 0.5, y + dy * 0.5);
          ctx.lineTo(x + dx * 0.5 - Math.cos(angle - 0.5) * 4, y + dy * 0.5 - Math.sin(angle - 0.5) * 4);
          ctx.moveTo(x + dx * 0.5, y + dy * 0.5);
          ctx.lineTo(x + dx * 0.5 - Math.cos(angle + 0.5) * 4, y + dy * 0.5 - Math.sin(angle + 0.5) * 4);
          ctx.stroke();
        }
      }
    };

    let lastTs = performance.now();

    const frame = (ts: number) => {
      const dt = Math.min(0.06, Math.max(0, (ts - lastTs) / 1000));
      lastTs = ts;
      const {
        width: w,
        height: h,
        centerLat: cLat,
        centerLon: cLon,
        zoom: z,
        showWindVectors: showW,
        animationSpeed: rawSpeed,
      } = viewRef.current;
      const speedMult = Math.max(0, Math.min(8, Number.isFinite(rawSpeed) ? rawSpeed : 1));
      simTimeRef.current += dt * 1000 * speedMult;
      const simTs = simTimeRef.current;
      const simDt = dt * speedMult;

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      drawStaticLayers(simTs, w, h, cLat, cLon, z);
      drawLightningLayer(w, h, cLat, cLon, z);

      if (showW && synoptic) {
        if (reducedMotion) {
          drawStaticWindGrid(w, h, cLat, cLon, z);
        } else {
          const cPx = latLonToWorldPx(cLat, cLon, z);
          const speedScale = 1.45;
          const particles = particlesRef.current;
          ctx.lineCap = 'round';

          for (let i = 0; i < particles.length; i += 1) {
            const p = particles[i];
            p.age += simDt * 32;
            if (p.age >= p.maxAge || p.x < -20 || p.x > w + 20 || p.y < -20 || p.y > h + 20) {
              p.x = Math.random() * w;
              p.y = Math.random() * h;
              p.age = 0;
              p.maxAge = 45 + Math.random() * 45;
              continue;
            }

            const geo = worldPxToLatLon(cPx.x + (p.x - w / 2), cPx.y + (p.y - h / 2), z);
            const sample = sampleSynopticField(synoptic, geo.lat, geo.lon);
            const vx = sample.u * speedScale;
            const vy = -sample.v * speedScale; // Screen Y grows downward

            const nx = p.x + vx * simDt;
            const ny = p.y + vy * simDt;

            const tailFactor = (0.08 + Math.min(0.14, sample.speedKmh * 0.0022)) * Math.min(2.2, Math.max(0.75, Math.sqrt(Math.max(0.25, speedMult))));
            const lifeFade = Math.sin((p.age / p.maxAge) * Math.PI);
            const color = windSpeedColor(sample.speedKmh);

            ctx.save();
            ctx.globalAlpha = Math.max(0.14, lifeFade * 0.85);
            ctx.strokeStyle = color;
            ctx.lineWidth = sample.speedKmh >= 42 ? 1.85 : 1.3;
            ctx.beginPath();
            ctx.moveTo(p.x - vx * tailFactor, p.y - vy * tailFactor);
            ctx.lineTo(nx, ny);
            ctx.stroke();

            // Crisp miniature wind vector head on stronger streams
            if (sample.speedKmh >= 18) {
              const ang = Math.atan2(vy, vx);
              ctx.beginPath();
              ctx.moveTo(nx, ny);
              ctx.lineTo(nx - Math.cos(ang - 0.55) * 3.8, ny - Math.sin(ang - 0.55) * 3.8);
              ctx.moveTo(nx, ny);
              ctx.lineTo(nx - Math.cos(ang + 0.55) * 3.8, ny - Math.sin(ang + 0.55) * 3.8);
              ctx.stroke();
            }
            ctx.restore();

            p.x = nx;
            p.y = ny;
          }
        }
      }

      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(frame);
      }
    };

    rafId = window.requestAnimationFrame(frame);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [
    synoptic,
    showWindVectors,
    showVelocityVectors,
    showIsobars,
    showStormTracks,
    showDopplerOverlay,
    dopplerScheme,
    showLightning,
    targetLat,
    targetLon,
    width,
    height,
    reducedMotion,
    centerLat,
    centerLon,
    zoom,
  ]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 w-full h-full z-[5]"
    />
  );
}
