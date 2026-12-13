import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { playStarkCue } from '../lib/starkSound';
import { useJarvisStore } from '../store/useJarvisStore';
import type { CoreVisualState, HudViewMode } from '../types/jarvis';

interface JarvisCore3DProps {
  state: CoreVisualState;
  audioLevel?: number;
  compact?: boolean;
  heroCenterpiece?: boolean;
  className?: string;
}

const _targetPrimary = new THREE.Color();
const _targetSecondary = new THREE.Color();

const STATE_CONFIG: Record<
  CoreVisualState,
  {
    primary: number;
    secondary: number;
    speed: number;
    expansion: number;
    label: string;
    badge: string;
  }
> = {
  idle: {
    primary: 0x38bdf8,
    secondary: 0x67e8f9,
    speed: 0.36,
    expansion: 1.0,
    label: 'Standby Ready',
    badge: 'ONLINE',
  },
  listening: {
    primary: 0x38bdf8,
    secondary: 0xa5f3fc,
    speed: 0.95,
    expansion: 1.04,
    label: 'Listening',
    badge: 'LISTENING',
  },
  thinking: {
    primary: 0x38bdf8,
    secondary: 0xf59e0b,
    speed: 1.55,
    expansion: 1.06,
    label: 'Neural Synthesis',
    badge: 'THINKING',
  },
  speaking: {
    primary: 0x22d3ee,
    secondary: 0xa5f3fc,
    speed: 1.2,
    expansion: 1.08,
    label: 'Voice Active',
    badge: 'SPEAKING',
  },
  alert: {
    primary: 0xf59e0b,
    secondary: 0xef4444,
    speed: 1.4,
    expansion: 1.05,
    label: 'Authorization Gate',
    badge: 'AUTH GATE',
  },
  halted: {
    primary: 0xef4444,
    secondary: 0x991b1b,
    speed: 0.05,
    expansion: 0.94,
    label: 'Emergency Halted',
    badge: 'HALTED',
  },
};

/**
 * Applies deterministic organic crystalline displacement to a geodesic sphere
 * purely as a function of vertex direction so adjacent triangles never tear.
 */
function buildPerturbedPlexusGeometry(radius: number, detail: number): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(radius, detail);
  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
  const arr = posAttr.array as Float32Array;

  for (let i = 0; i < posAttr.count; i++) {
    const idx = i * 3;
    const x = arr[idx];
    const y = arr[idx + 1];
    const z = arr[idx + 2];
    const len = Math.hypot(x, y, z) || 1;
    const nx = x / len;
    const ny = y / len;
    const nz = z / len;

    // Deterministic multi-frequency harmonic jitter matching the spiked neural mesh rim
    const h1 = Math.sin(nx * 9.4 + ny * 5.7) * Math.cos(nz * 8.3 - nx * 4.1);
    const h2 = Math.sin(ny * 15.1 - nz * 11.7) * Math.cos(nx * 13.3 + ny * 7.9);
    const h3 = Math.cos(nx * 23.0 + ny * 19.0 + nz * 21.0);
    const radialScale = 1 + h1 * 0.052 + h2 * 0.036 + h3 * 0.022;

    arr[idx] = nx * radius * radialScale;
    arr[idx + 1] = ny * radius * radialScale;
    arr[idx + 2] = nz * radius * radialScale;
  }

  posAttr.needsUpdate = true;
  return geo;
}

/**
 * Extracts deduplicated vertex coordinates from a perturbed geometry so
 * each neural intersection draws a single crisp pinpoint node.
 */
function buildUniqueVertexPointsGeometry(sourceGeo: THREE.BufferGeometry): THREE.BufferGeometry {
  const posAttr = sourceGeo.getAttribute('position') as THREE.BufferAttribute;
  const arr = posAttr.array as Float32Array;
  const seen = new Set<string>();
  const unique: number[] = [];

  for (let i = 0; i < posAttr.count; i++) {
    const idx = i * 3;
    const x = arr[idx];
    const y = arr[idx + 1];
    const z = arr[idx + 2];
    const key = `${Math.round(x * 1000)}_${Math.round(y * 1000)}_${Math.round(z * 1000)}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(x, y, z);
    }
  }

  const ptsGeo = new THREE.BufferGeometry();
  ptsGeo.setAttribute('position', new THREE.Float32BufferAttribute(unique, 3));
  return ptsGeo;
}

function createStarDustTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(canvas);

  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(224, 247, 255, 1)');
  grad.addColorStop(0.35, 'rgba(103, 232, 249, 0.72)');
  grad.addColorStop(1, 'rgba(2, 6, 13, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function JarvisCore3D({
  state,
  audioLevel = 0,
  compact = false,
  heroCenterpiece = false,
  className = '',
}: JarvisCore3DProps) {
  const hudViewMode = useJarvisStore((s) => s.hudViewMode);
  const storeAudioLevel = useJarvisStore((s) => s.audioLevel);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<CoreVisualState>(state);
  const audioLevelRef = useRef<number>(audioLevel);
  const hudViewModeRef = useRef<HudViewMode>(hudViewMode);
  const pointerTargetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const burstRef = useRef<number>(0);
  const [contextLost, setContextLost] = useState(false);
  const [reducedMotion] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  );

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    audioLevelRef.current = audioLevel;
  }, [audioLevel]);

  useEffect(() => {
    hudViewModeRef.current = hudViewMode;
  }, [hudViewMode]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container || reducedMotion) return;

    const isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const width = container.clientWidth || 320;
    const height = container.clientHeight || 320;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x02060d);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 60);
    camera.position.set(0, 0, 5.45);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    // Interactive gesture state (hover parallax, drag-to-spin inertia, click burst, wheel zoom)
    let isDragging = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let lastClientX = 0;
    let lastClientY = 0;
    let pointerDownAt = 0;
    let spinOffsetX = 0;
    let spinOffsetY = 0;
    let spinVelX = 0;
    let spinVelY = 0;
    let targetCamZ = 5.45;

    const handlePointerDown = (e: PointerEvent) => {
      isDragging = true;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      lastClientX = e.clientX;
      lastClientY = e.clientY;
      pointerDownAt = performance.now();
      container.setPointerCapture?.(e.pointerId);
    };

    const handlePointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
        pointerTargetRef.current.x = THREE.MathUtils.clamp(nx, -1, 1);
        pointerTargetRef.current.y = THREE.MathUtils.clamp(ny, -1, 1);
      }

      if (isDragging) {
        const dx = e.clientX - lastClientX;
        const dy = e.clientY - lastClientY;
        lastClientX = e.clientX;
        lastClientY = e.clientY;
        spinVelY += dx * 0.014;
        spinVelX += dy * 0.011;
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (!isDragging) return;
      isDragging = false;
      const dist = Math.hypot(e.clientX - dragStartX, e.clientY - dragStartY);
      const elapsedPress = performance.now() - pointerDownAt;
      if (dist < 6 && elapsedPress < 340) {
        burstRef.current = 1.0;
        playStarkCue('pulse');
      }
      container.releasePointerCapture?.(e.pointerId);
    };

    const handlePointerLeave = () => {
      pointerTargetRef.current.x = 0;
      pointerTargetRef.current.y = 0;
      isDragging = false;
    };

    const handleDoubleClick = () => {
      spinOffsetX = 0;
      spinOffsetY = 0;
      spinVelX = 0;
      spinVelY = 0;
      targetCamZ = 5.45;
      burstRef.current = 0.75;
      playStarkCue('nav');
    };

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      targetCamZ = THREE.MathUtils.clamp(targetCamZ + e.deltaY * 0.003, 4.1, 7.2);
    };

    container.addEventListener('pointerdown', handlePointerDown);
    container.addEventListener('pointermove', handlePointerMove);
    container.addEventListener('pointerup', handlePointerUp);
    container.addEventListener('pointercancel', handlePointerLeave);
    container.addEventListener('pointerleave', handlePointerLeave);
    container.addEventListener('dblclick', handleDoubleClick);
    container.addEventListener('wheel', handleWheel, { passive: false });

    const coreGroup = new THREE.Group();
    scene.add(coreGroup);

    // Layer 1: Velvety Radial Cyan Core Glow (soft interior luminance inside the plexus sphere)
    const coreGlowGeo = new THREE.PlaneGeometry(5.6, 5.6);
    const coreGlowMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uAudio: { value: 0 },
        uBurst: { value: 0 },
        uPrimary: { value: new THREE.Color(0x38bdf8) },
        uSecondary: { value: new THREE.Color(0x67e8f9) },
        uOpacityScale: { value: 1.0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        uniform float uTime;
        uniform float uAudio;
        uniform float uBurst;
        uniform vec3 uPrimary;
        uniform vec3 uSecondary;
        uniform float uOpacityScale;

        void main() {
          vec2 centered = (vUv - 0.5) * 2.0;
          float dist = length(centered);
          float energy = clamp(uAudio * 1.25 + uBurst * 0.85, 0.0, 1.4);

          // Luminous inner heart fading smoothly across the sphere radius
          float innerBloom = exp(-dist * dist * mix(6.8, 3.8, clamp(energy * 0.75, 0.0, 1.0)));
          float outerMist = exp(-dist * dist * 2.1) * (0.22 + energy * 0.28);
          float acousticPulse = 0.5 + 0.5 * sin(dist * 14.0 - uTime * (3.6 + uAudio * 4.5));
          float corona = smoothstep(0.22, 0.54, dist) * (1.0 - smoothstep(0.54, 0.94, dist))
                       * acousticPulse * (0.04 + energy * 0.34);

          float edgeMask = 1.0 - smoothstep(0.75, 0.99, dist);
          float intensity = (innerBloom * (0.58 + energy * 0.55) + outerMist + corona) * edgeMask;

          vec3 col = mix(uPrimary, uSecondary, clamp(innerBloom * 0.55 + energy * 0.3, 0.0, 1.0));
          float alpha = clamp(intensity * uOpacityScale, 0.0, 0.92);
          gl_FragColor = vec4(col * (1.05 + energy * 0.65), alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const coreGlowMesh = new THREE.Mesh(coreGlowGeo, coreGlowMat);
    coreGlowMesh.position.set(0, 0, -0.35);
    scene.add(coreGlowMesh);

    // Layer 2: Outer Triangulated Neural Plexus Mesh (wireframe + synchronized pinpoint nodes)
    const plexusSourceGeo = buildPerturbedPlexusGeometry(1.44, 3);
    const plexusWireGeo = new THREE.WireframeGeometry(plexusSourceGeo);
    const plexusPointsGeo = buildUniqueVertexPointsGeometry(plexusSourceGeo);
    plexusSourceGeo.dispose();

    const plexusSharedVertexChunk = `
      uniform float uTime;
      uniform float uAudio;
      uniform float uBurst;
      uniform float uPointSize;
      varying float vDepth;
      varying float vRim;

      void main() {
        vec3 dir = normalize(position);
        float harmonic = sin(dir.x * 5.4 + uTime * 2.1)
                       * cos(dir.y * 5.4 - uTime * 1.8)
                       * sin(dir.z * 5.4 + uTime * 2.4);
        float radialPulse = 1.0 + harmonic * (0.016 + uAudio * 0.11 + uBurst * 0.08)
                          + uAudio * 0.065 + uBurst * 0.055;
        vec3 displaced = position * radialPulse;
        vec4 mvPos = modelViewMatrix * vec4(displaced, 1.0);
        vDepth = clamp((-mvPos.z - 2.4) / 4.2, 0.0, 1.0);
        vec3 viewDir = normalize(-mvPos.xyz);
        vec3 viewDirNorm = normalize(normalMatrix * dir);
        vRim = pow(1.0 - abs(dot(viewDir, viewDirNorm)), 1.2);
        gl_Position = projectionMatrix * mvPos;
        gl_PointSize = (uPointSize + vRim * 3.8 + uAudio * 4.5 + uBurst * 3.2) * (5.2 / max(1.0, -mvPos.z));
      }
    `;

    const plexusWireMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uAudio: { value: 0 },
        uBurst: { value: 0 },
        uPointSize: { value: 1.0 },
        uPrimary: { value: new THREE.Color(0x38bdf8) },
        uSecondary: { value: new THREE.Color(0x67e8f9) },
        uOpacity: { value: 0.42 },
      },
      vertexShader: plexusSharedVertexChunk,
      fragmentShader: `
        uniform vec3 uPrimary;
        uniform vec3 uSecondary;
        uniform float uOpacity;
        uniform float uAudio;
        varying float vDepth;
        varying float vRim;

        void main() {
          vec3 col = mix(uPrimary, uSecondary, clamp(vRim * 0.55 + uAudio * 0.3, 0.0, 1.0));
          float depthFade = mix(0.28, 1.0, 1.0 - vDepth * 0.65);
          float alpha = clamp((uOpacity + vRim * 0.24 + uAudio * 0.18) * depthFade, 0.06, 0.92);
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const plexusWireMesh = new THREE.LineSegments(plexusWireGeo, plexusWireMat);
    coreGroup.add(plexusWireMesh);

    const plexusPointsMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uAudio: { value: 0 },
        uBurst: { value: 0 },
        uPointSize: { value: 5.4 },
        uPrimary: { value: new THREE.Color(0x67e8f9) },
        uSecondary: { value: new THREE.Color(0xe0f2fe) },
      },
      vertexShader: plexusSharedVertexChunk,
      fragmentShader: `
        uniform vec3 uPrimary;
        uniform vec3 uSecondary;
        uniform float uAudio;
        varying float vDepth;
        varying float vRim;

        void main() {
          vec2 uv = gl_PointCoord - vec2(0.5);
          float d = length(uv);
          if (d > 0.5) discard;

          float coreDot = smoothstep(0.28, 0.02, d);
          float halo = exp(-d * d * 18.0);
          float depthFade = mix(0.35, 1.0, 1.0 - vDepth * 0.55);

          vec3 col = mix(uPrimary, uSecondary, clamp(coreDot * 0.85 + vRim * 0.35, 0.0, 1.0));
          float alpha = clamp((halo * 0.88 + coreDot * 0.45) * (0.72 + vRim * 0.35 + uAudio * 0.25) * depthFade, 0.0, 1.0);
          gl_FragColor = vec4(col * (1.15 + uAudio * 0.45), alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const plexusPointsMesh = new THREE.Points(plexusPointsGeo, plexusPointsMat);
    coreGroup.add(plexusPointsMesh);

    // Layer 3: Subtle Inner Depth Lattice Shell (adds authentic multi-layered neural depth inside the sphere)
    const innerSourceGeo = buildPerturbedPlexusGeometry(1.08, 2);
    const innerWireGeo = new THREE.WireframeGeometry(innerSourceGeo);
    innerSourceGeo.dispose();
    const innerWireMat = new THREE.LineBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const innerWireMesh = new THREE.LineSegments(innerWireGeo, innerWireMat);
    coreGroup.add(innerWireMesh);

    // Layer 4: Ambient Starlight Field Particles around the Sphere
    const starCount = 140;
    const starDirs = new Float32Array(starCount * 3);
    const starPositions = new Float32Array(starCount * 3);
    const starRadii = new Float32Array(starCount);
    for (let i = 0; i < starCount; i++) {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / starCount);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const dx = Math.sin(phi) * Math.cos(theta);
      const dy = Math.sin(phi) * Math.sin(theta);
      const dz = Math.cos(phi);
      starDirs[i * 3] = dx;
      starDirs[i * 3 + 1] = dy;
      starDirs[i * 3 + 2] = dz;
      const r = 1.72 + (i % 11) * 0.21;
      starRadii[i] = r;
      starPositions[i * 3] = dx * r;
      starPositions[i * 3 + 1] = dy * r;
      starPositions[i * 3 + 2] = dz * r;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    const starTex = createStarDustTexture();
    const starMat = new THREE.PointsMaterial({
      size: 0.08,
      map: starTex,
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    const starPoints = new THREE.Points(starGeo, starMat);
    coreGroup.add(starPoints);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const clock = new THREE.Clock();
    let frameId = 0;
    let currentSpeed = 0.36;
    let currentExpansion = 1.0;
    let elapsed = 0;
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (disposed) return;
      const delta = Math.min(clock.getDelta(), 0.1);
      elapsed += delta;
      const cfg = STATE_CONFIG[stateRef.current];
      const storeAudio = useJarvisStore.getState();
      const rawSynthesisAmplitude = Math.max(audioLevelRef.current, storeAudio.audioLevel);
      const activeAudio =
        stateRef.current === 'speaking' ||
        stateRef.current === 'listening' ||
        rawSynthesisAmplitude > 0.015
          ? rawSynthesisAmplitude
          : 0;

      burstRef.current = THREE.MathUtils.damp(burstRef.current, 0, 3.6, delta);
      const burst = burstRef.current;

      currentSpeed = THREE.MathUtils.damp(currentSpeed, cfg.speed + burst * 1.1, 4.5, delta);
      currentExpansion = THREE.MathUtils.damp(
        currentExpansion,
        cfg.expansion + activeAudio * 0.14 + burst * 0.12,
        6.5,
        delta,
      );

      _targetPrimary.setHex(cfg.primary);
      _targetSecondary.setHex(cfg.secondary);

      const colorLerp = 1 - Math.exp(-5.5 * delta);
      const dampedAudio = THREE.MathUtils.damp(
        coreGlowMat.uniforms.uAudio.value,
        activeAudio,
        9.5,
        delta,
      );

      const isWireframe = hudViewModeRef.current === 'wireframe';

      coreGlowMat.uniforms.uTime.value = elapsed;
      coreGlowMat.uniforms.uAudio.value = dampedAudio;
      coreGlowMat.uniforms.uBurst.value = burst;
      coreGlowMat.uniforms.uPrimary.value.lerp(_targetPrimary, colorLerp);
      coreGlowMat.uniforms.uSecondary.value.lerp(_targetSecondary, colorLerp);
      coreGlowMat.uniforms.uOpacityScale.value = isWireframe ? 0.55 : 1.0;
      coreGlowMesh.scale.setScalar(1 + dampedAudio * 0.24 + burst * 0.16);

      plexusWireMat.uniforms.uTime.value = elapsed;
      plexusWireMat.uniforms.uAudio.value = dampedAudio;
      plexusWireMat.uniforms.uBurst.value = burst;
      plexusWireMat.uniforms.uPrimary.value.lerp(_targetPrimary, colorLerp);
      plexusWireMat.uniforms.uSecondary.value.lerp(_targetSecondary, colorLerp);
      plexusWireMat.uniforms.uOpacity.value = isWireframe ? 0.62 : 0.4;

      plexusPointsMat.uniforms.uTime.value = elapsed;
      plexusPointsMat.uniforms.uAudio.value = dampedAudio;
      plexusPointsMat.uniforms.uBurst.value = burst;
      plexusPointsMat.uniforms.uPrimary.value.lerp(_targetSecondary, colorLerp);

      innerWireMat.color.lerp(_targetPrimary, colorLerp);
      innerWireMat.opacity = isWireframe ? 0.28 : 0.15 + dampedAudio * 0.12;

      starMat.color.lerp(_targetSecondary, colorLerp);

      // Apply inertial drag spin + hover pointer tracking parallax + wheel zoom
      spinOffsetY += spinVelY * delta * 8.0;
      spinOffsetX = THREE.MathUtils.clamp(spinOffsetX + spinVelX * delta * 8.0, -1.1, 1.1);
      spinVelY = THREE.MathUtils.damp(spinVelY, 0, 4.8, delta);
      spinVelX = THREE.MathUtils.damp(spinVelX, 0, 4.8, delta);

      camera.position.z = THREE.MathUtils.damp(camera.position.z, targetCamZ, 5.5, delta);

      coreGroup.rotation.y = THREE.MathUtils.damp(
        coreGroup.rotation.y,
        pointerTargetRef.current.x * 0.34 + spinOffsetY,
        4.6,
        delta,
      );
      coreGroup.rotation.x = THREE.MathUtils.damp(
        coreGroup.rotation.x,
        -pointerTargetRef.current.y * 0.24 + spinOffsetX,
        4.6,
        delta,
      );

      plexusWireMesh.rotation.y += delta * currentSpeed * 0.42;
      plexusWireMesh.rotation.x += delta * currentSpeed * 0.14;
      plexusWireMesh.scale.setScalar(currentExpansion);

      plexusPointsMesh.rotation.copy(plexusWireMesh.rotation);
      plexusPointsMesh.scale.copy(plexusWireMesh.scale);

      innerWireMesh.rotation.y -= delta * currentSpeed * 0.36;
      innerWireMesh.rotation.z += delta * currentSpeed * 0.18;
      innerWireMesh.scale.setScalar(1 + (currentExpansion - 1) * 0.7);

      const posAttr = starGeo.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      for (let i = 0; i < starCount; i++) {
        const idx = i * 3;
        const drift = Math.sin(elapsed * 1.4 + i * 0.7) * 0.08;
        const r = starRadii[i] + drift + burst * 0.25 + dampedAudio * 0.18;
        arr[idx] = starDirs[idx] * r;
        arr[idx + 1] = starDirs[idx + 1] * r;
        arr[idx + 2] = starDirs[idx + 2] * r;
      }
      posAttr.needsUpdate = true;
      starPoints.rotation.y += delta * currentSpeed * 0.15;

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(120, entry.contentRect.width);
        const h = Math.max(120, entry.contentRect.height);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    resizeObserver.observe(container);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      container.removeEventListener('pointerdown', handlePointerDown);
      container.removeEventListener('pointermove', handlePointerMove);
      container.removeEventListener('pointerup', handlePointerUp);
      container.removeEventListener('pointercancel', handlePointerLeave);
      container.removeEventListener('pointerleave', handlePointerLeave);
      container.removeEventListener('dblclick', handleDoubleClick);
      container.removeEventListener('wheel', handleWheel);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);

      coreGlowGeo.dispose();
      coreGlowMat.dispose();
      plexusWireGeo.dispose();
      plexusWireMat.dispose();
      plexusPointsGeo.dispose();
      plexusPointsMat.dispose();
      innerWireGeo.dispose();
      innerWireMat.dispose();
      starGeo.dispose();
      starTex.dispose();
      starMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [reducedMotion]);

  const activeConfig = STATE_CONFIG[state];
  const effectiveAudioLevel = Math.max(audioLevel, storeAudioLevel);
  const auraGlowIntensity = Math.min(1, effectiveAudioLevel * 1.25);

  return (
    <div
      className={`hud-panel relative w-full overflow-hidden rounded-xl bg-[#02060D] transition-shadow duration-150 ${
        compact ? 'h-48' : heroCenterpiece ? 'h-[320px] xl:h-[340px]' : 'h-72 md:h-80'
      } ${className}`}
      style={{
        boxShadow:
          effectiveAudioLevel > 0.015
            ? `0 0 ${Math.round(24 + auraGlowIntensity * 34)}px rgba(56, 189, 248, ${(
                0.14 +
                auraGlowIntensity * 0.28
              ).toFixed(2)}), inset 0 0 ${Math.round(18 + auraGlowIntensity * 26)}px rgba(34, 211, 238, ${(
                0.08 +
                auraGlowIntensity * 0.16
              ).toFixed(2)})`
            : undefined,
      }}
    >
      <div
        ref={mountRef}
        className="w-full h-full cursor-grab active:cursor-grabbing select-none"
        title="Drag to rotate · Click for energy pulse · Double-click to reset"
      />

      {/* Precision Concentric Framing Reticle & Hairline Axis Overlay matching the Neural Face */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <svg
          className="w-[82%] h-[82%] max-w-[330px] max-h-[330px] opacity-85"
          viewBox="0 0 320 320"
          fill="none"
          aria-hidden="true"
        >
          {/* Faint optical crosshairs */}
          <line x1="160" y1="6" x2="160" y2="314" stroke="rgba(56, 189, 248, 0.08)" strokeWidth="1" />
          <line x1="6" y1="160" x2="314" y2="160" stroke="rgba(56, 189, 248, 0.08)" strokeWidth="1" />

          {/* Clean thin static concentric framing rings */}
          <circle cx="160" cy="160" r="144" stroke="rgba(56, 189, 248, 0.22)" strokeWidth="1" />
          <circle cx="160" cy="160" r="122" stroke="rgba(34, 211, 238, 0.34)" strokeWidth="1" />

          {/* Four symmetrical curved quadrant arc ticks */}
          <path
            d="M 86 64 A 114 114 0 0 1 132 50"
            stroke="rgba(103, 232, 249, 0.68)"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <path
            d="M 188 50 A 114 114 0 0 1 234 64"
            stroke="rgba(103, 232, 249, 0.68)"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <path
            d="M 234 256 A 114 114 0 0 1 188 270"
            stroke="rgba(103, 232, 249, 0.68)"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <path
            d="M 132 270 A 114 114 0 0 1 86 256"
            stroke="rgba(103, 232, 249, 0.68)"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      </div>

      {/* Top-Left Spaced Identity Reticle & Top-Right Telemetry Readout */}
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute top-3 left-3.5 space-y-1">
          <div className="font-display text-xs sm:text-sm font-semibold tracking-[0.34em] text-cyan-200 drop-shadow-[0_0_10px_rgba(34,211,238,0.55)]">
            J.A.R.V.I.S
          </div>
          <div className="text-[9px] font-mono tracking-[0.22em] text-cyan-400/75 uppercase">
            Personal AI System
          </div>
          <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded border border-cyan-500/30 bg-[#020813]/85 text-[9px] font-mono tracking-wider text-cyan-200">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                state === 'halted'
                  ? 'bg-red-400'
                  : state === 'thinking' || state === 'alert'
                    ? 'bg-amber-300 animate-pulse'
                    : 'bg-cyan-300 animate-pulse'
              }`}
            />
            {activeConfig.badge}
          </div>
        </div>

        <div className="absolute top-3 right-3.5 text-right text-[11px] font-mono tabular-nums text-cyan-300/85">
          {state === 'speaking' || state === 'listening' || effectiveAudioLevel > 0.015
            ? `Aura ${(effectiveAudioLevel * 100).toFixed(0)}%`
            : 'Neural Core'}
        </div>
      </div>

      {(contextLost || reducedMotion) && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#02060D] text-center p-4">
          <img
            src="/assets/aistudio/image_6535cbc6.png"
            alt="J.A.R.V.I.S Neural Core"
            className="w-48 h-48 object-cover rounded-full opacity-90 transition-transform duration-150"
            style={{
              transform: `scale(${(1 + auraGlowIntensity * 0.14).toFixed(3)})`,
              boxShadow: `0 0 ${Math.round(18 + auraGlowIntensity * 32)}px rgba(56, 189, 248, ${(
                0.28 +
                auraGlowIntensity * 0.55
              ).toFixed(2)})`,
            }}
          />
          <p className="mt-2 text-xs text-slate-400">
            {contextLost ? '3D context suspended' : 'Reduced motion mode active'}
          </p>
        </div>
      )}

      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between px-4 py-1.5 bg-[#02060D]/75 border-t border-cyan-500/15">
        <span className="text-[11px] font-medium text-slate-300">
          Neural Plexus Core · <span className="text-slate-500">Drag or click</span>
        </span>
        <span
          className={`text-[11px] font-mono tabular-nums ${
            state === 'halted'
              ? 'text-red-400'
              : state === 'thinking' || state === 'alert'
                ? 'text-amber-300'
                : 'text-cyan-300'
          }`}
        >
          {activeConfig.label}
        </span>
      </div>
    </div>
  );
}
