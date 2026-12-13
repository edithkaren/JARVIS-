import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { playStarkCue } from '../lib/starkSound';
import { useJarvisStore } from '../store/useJarvisStore';
import type { HudViewMode } from '../types/jarvis';
import type { VisualizerMode } from './VoiceVisualizerCanvas';

interface VoiceSpectrum3DProps {
  analyser: AnalyserNode | null;
  mode: VisualizerMode;
  onAudioLevel?: (level: number) => void;
}

const BAR_COUNT = 32;
const WAVE_POINTS = 64;
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _lowColor = new THREE.Color(0x06b6d4);
const _midColor = new THREE.Color(0x38bdf8);
const _highColor = new THREE.Color(0xfbbf24);
const _alertColor = new THREE.Color(0xef4444);

export function VoiceSpectrum3D({ analyser, mode, onAudioLevel }: VoiceSpectrum3DProps) {
  const hudViewMode = useJarvisStore((s) => s.hudViewMode);
  const storePeakHz = useJarvisStore((s) => s.audioPeakHz);
  const storeLevel = useJarvisStore((s) => s.audioLevel);

  const mountRef = useRef<HTMLDivElement | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(analyser);
  const modeRef = useRef<VisualizerMode>(mode);
  const hudViewModeRef = useRef<HudViewMode>(hudViewMode);
  const onAudioLevelRef = useRef(onAudioLevel);

  const [contextLost, setContextLost] = useState(false);
  const [liveTelemetry, setLiveTelemetry] = useState<{ peakHz: number | null; levelPct: number }>({
    peakHz: null,
    levelPct: 0,
  });
  const [reducedMotion] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  );

  useEffect(() => {
    analyserRef.current = analyser;
  }, [analyser]);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    hudViewModeRef.current = hudViewMode;
  }, [hudViewMode]);

  useEffect(() => {
    onAudioLevelRef.current = onAudioLevel;
  }, [onAudioLevel]);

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

    const width = Math.max(220, container.clientWidth || 380);
    const height = Math.max(140, container.clientHeight || 192);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x02060d);
    scene.fog = new THREE.FogExp2(0x02060d, 0.085);

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 60);
    camera.position.set(0, 1.45, 4.45);
    camera.lookAt(0, 0.35, 0);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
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

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    // 3-point warm/cool studio lighting
    const keyLight = new THREE.DirectionalLight(0xe0f2fe, 1.9);
    keyLight.position.set(3, 4.5, 3.5);
    scene.add(keyLight);

    const hemiLight = new THREE.HemisphereLight(0x38bdf8, 0x02060d, 0.85);
    scene.add(hemiLight);

    const rimLight = new THREE.DirectionalLight(0xfbbf24, 1.25);
    rimLight.position.set(-3.5, 2.2, -3);
    scene.add(rimLight);

    const stageGroup = new THREE.Group();
    scene.add(stageGroup);

    // Part 1: Calibrated Ground Deck Arc & Base Rings
    const deckRingGeo = new THREE.RingGeometry(1.78, 2.62, 64, 1, -Math.PI * 0.92, Math.PI * 0.84);
    const deckRingMat = new THREE.MeshBasicMaterial({
      color: 0x0891b2,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const deckRing = new THREE.Mesh(deckRingGeo, deckRingMat);
    deckRing.rotation.x = -Math.PI / 2;
    deckRing.position.y = -0.18;
    stageGroup.add(deckRing);

    const railGeo = new THREE.TorusGeometry(2.2, 0.014, 10, 64, Math.PI * 0.84);
    const railMat = new THREE.MeshStandardMaterial({
      color: 0x67e8f9,
      emissive: 0x06b6d4,
      emissiveIntensity: 0.65,
      metalness: 0.82,
      roughness: 0.24,
    });
    const frontRail = new THREE.Mesh(railGeo, railMat);
    frontRail.rotation.x = Math.PI / 2;
    frontRail.rotation.z = Math.PI * 0.08;
    frontRail.position.y = -0.16;
    stageGroup.add(frontRail);

    // Part 2: 32 Instanced 3D Harmonic Spectrum Columns along a curved arc
    const barGeo = new THREE.BoxGeometry(0.085, 1.0, 0.14);
    barGeo.translate(0, 0.5, 0);
    const barMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.52,
      metalness: 0.55,
      roughness: 0.25,
    });
    const barsMesh = new THREE.InstancedMesh(barGeo, barMat, BAR_COUNT);
    barsMesh.frustumCulled = false;

    // Part 3: 32 Instanced Peak-Hold Floating Caps
    const capGeo = new THREE.BoxGeometry(0.092, 0.032, 0.15);
    const capMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xfbbf24,
      emissiveIntensity: 1.05,
      metalness: 0.72,
      roughness: 0.2,
    });
    const capsMesh = new THREE.InstancedMesh(capGeo, capMat, BAR_COUNT);
    capsMesh.frustumCulled = false;

    const arcRadius = 2.2;
    const barAngles = new Float32Array(BAR_COUNT);
    const smoothed = new Float32Array(BAR_COUNT);
    const peakCaps = new Float32Array(BAR_COUNT);

    for (let i = 0; i < BAR_COUNT; i++) {
      const t = i / (BAR_COUNT - 1);
      const angle = (t - 0.5) * Math.PI * 0.76;
      barAngles[i] = angle;

      _dummy.position.set(Math.sin(angle) * arcRadius, -0.15, -Math.cos(angle) * arcRadius + 1.55);
      _dummy.rotation.set(0, -angle, 0);
      _dummy.scale.set(1, 0.08, 1);
      _dummy.updateMatrix();
      barsMesh.setMatrixAt(i, _dummy.matrix);
      barsMesh.setColorAt(i, _lowColor);

      _dummy.position.y = -0.05;
      _dummy.scale.setScalar(1);
      _dummy.updateMatrix();
      capsMesh.setMatrixAt(i, _dummy.matrix);
    }
    barsMesh.instanceMatrix.needsUpdate = true;
    if (barsMesh.instanceColor) barsMesh.instanceColor.needsUpdate = true;
    barsMesh.computeBoundingSphere();

    capsMesh.instanceMatrix.needsUpdate = true;
    capsMesh.computeBoundingSphere();

    stageGroup.add(barsMesh);
    stageGroup.add(capsMesh);

    // Part 4: Dynamic Time-Domain Acoustic Horizon Ribbon (zero GC allocations)
    const wavePositions = new Float32Array(WAVE_POINTS * 3);
    for (let i = 0; i < WAVE_POINTS; i++) {
      const t = i / (WAVE_POINTS - 1);
      const angle = (t - 0.5) * Math.PI * 0.78;
      wavePositions[i * 3] = Math.sin(angle) * 1.82;
      wavePositions[i * 3 + 1] = 0.05;
      wavePositions[i * 3 + 2] = -Math.cos(angle) * 1.82 + 1.55;
    }
    const waveGeo = new THREE.BufferGeometry();
    waveGeo.setAttribute('position', new THREE.BufferAttribute(wavePositions, 3));
    const waveMat = new THREE.LineBasicMaterial({
      color: 0xa5f3fc,
      transparent: true,
      opacity: 0.9,
    });
    const waveLine = new THREE.Line(waveGeo, waveMat);
    stageGroup.add(waveLine);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Gesture controls (drag orbit, click pulse, double-click reset)
    let isDragging = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let lastClientX = 0;
    let pointerDownAt = 0;
    let yawOffset = 0;
    let yawVelocity = 0;
    let hoverX = 0;
    let pulseBurst = 0;

    const handlePointerDown = (e: PointerEvent) => {
      isDragging = true;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      lastClientX = e.clientX;
      pointerDownAt = performance.now();
      container.setPointerCapture?.(e.pointerId);
    };

    const handlePointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.width > 0) {
        hoverX = THREE.MathUtils.clamp(((e.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
      }
      if (isDragging) {
        const dx = e.clientX - lastClientX;
        lastClientX = e.clientX;
        yawVelocity += dx * 0.01;
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (!isDragging) return;
      isDragging = false;
      const dist = Math.hypot(e.clientX - dragStartX, e.clientY - dragStartY);
      if (dist < 6 && performance.now() - pointerDownAt < 340) {
        pulseBurst = 0.75;
        playStarkCue('pulse');
      }
      container.releasePointerCapture?.(e.pointerId);
    };

    const handlePointerLeave = () => {
      isDragging = false;
      hoverX = 0;
    };

    const handleDoubleClick = () => {
      yawOffset = 0;
      yawVelocity = 0;
      pulseBurst = 0.5;
      playStarkCue('nav');
    };

    container.addEventListener('pointerdown', handlePointerDown);
    container.addEventListener('pointermove', handlePointerMove);
    container.addEventListener('pointerup', handlePointerUp);
    container.addEventListener('pointercancel', handlePointerLeave);
    container.addEventListener('pointerleave', handlePointerLeave);
    container.addEventListener('dblclick', handleDoubleClick);

    const freqBuf = new Uint8Array(256);
    const timeBuf = new Uint8Array(256);
    const telemetryBands = new Array<number>(16).fill(0);

    const clock = new THREE.Clock();
    let frameId = 0;
    let elapsed = 0;
    let disposed = false;
    let lastUiUpdateAt = 0;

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

      const activeAnalyser = analyserRef.current;
      const activeMode = modeRef.current;
      const storeState = useJarvisStore.getState();
      const storeBands = storeState.audioBands;
      const isWireframe = hudViewModeRef.current === 'wireframe';

      barMat.wireframe = isWireframe;
      capMat.wireframe = isWireframe;
      railMat.wireframe = isWireframe;

      pulseBurst = THREE.MathUtils.damp(pulseBurst, 0, 4.5, delta);

      let frameLevel = 0;
      let peakBin = 0;
      let peakMag = 0;
      let hasActiveAnalyser = false;

      if (activeAnalyser && (activeMode === 'speaking' || activeMode === 'listening')) {
        hasActiveAnalyser = true;
        const binCount = Math.min(freqBuf.length, activeAnalyser.frequencyBinCount);
        const timeCount = Math.min(timeBuf.length, activeAnalyser.fftSize);
        activeAnalyser.getByteFrequencyData(freqBuf.subarray(0, binCount));
        activeAnalyser.getByteTimeDomainData(timeBuf.subarray(0, timeCount));

        const usableBins = Math.max(BAR_COUNT, Math.floor(binCount * 0.72));
        let levelSum = 0;
        for (let b = 0; b < 16; b++) {
          const s = Math.floor((b / 16) * usableBins);
          const e = Math.max(s + 1, Math.floor(((b + 1) / 16) * usableBins));
          let sum = 0;
          for (let j = s; j < e; j++) {
            const v = freqBuf[j] || 0;
            sum += v;
            if (v > peakMag) {
              peakMag = v;
              peakBin = j;
            }
          }
          const bandNorm = Math.min(1, (sum / (e - s) / 255) * 1.3);
          telemetryBands[b] = bandNorm;
          levelSum += bandNorm;
        }
        frameLevel = Math.min(1, levelSum / 16);
        onAudioLevelRef.current?.(frameLevel);

        if (activeMode === 'listening') {
          const nowMs = performance.now();
          if (nowMs - lastUiUpdateAt > 55) {
            const sampleRate = activeAnalyser.context.sampleRate || 48000;
            const hz =
              peakMag > 14 ? Math.round((peakBin * sampleRate) / activeAnalyser.fftSize) : null;
            storeState.setAudioTelemetry(telemetryBands.slice(), frameLevel, hz);
          }
        }
      } else if (storeState.audioLevel > 0.01) {
        frameLevel = storeState.audioLevel;
        onAudioLevelRef.current?.(frameLevel);
      } else {
        onAudioLevelRef.current?.(0);
      }

      const nowMs = performance.now();
      if (nowMs - lastUiUpdateAt > 90) {
        lastUiUpdateAt = nowMs;
        if (hasActiveAnalyser && activeAnalyser) {
          const sampleRate = activeAnalyser.context.sampleRate || 48000;
          const hz =
            peakMag > 14 ? Math.round((peakBin * sampleRate) / activeAnalyser.fftSize) : null;
          setLiveTelemetry({ peakHz: hz, levelPct: Math.round(frameLevel * 100) });
        } else {
          setLiveTelemetry({
            peakHz: storeState.audioPeakHz,
            levelPct: Math.round(storeState.audioLevel * 100),
          });
        }
      }

      // Update 32 spectrum columns & peak-hold caps
      for (let i = 0; i < BAR_COUNT; i++) {
        let target = 0.05;

        if (hasActiveAnalyser && activeAnalyser) {
          const usableBins = Math.max(BAR_COUNT, Math.floor(activeAnalyser.frequencyBinCount * 0.72));
          const bStart = Math.floor((i / BAR_COUNT) * usableBins);
          const bEnd = Math.max(bStart + 1, Math.floor(((i + 1) / BAR_COUNT) * usableBins));
          let sum = 0;
          for (let j = bStart; j < bEnd; j++) {
            sum += freqBuf[j] || 0;
          }
          target = Math.min(1, (sum / (bEnd - bStart) / 255) * 1.32);
        } else if (storeState.audioLevel > 0.01) {
          const bIdx = Math.min(storeBands.length - 1, Math.floor((i / BAR_COUNT) * storeBands.length));
          target = storeBands[bIdx] ?? 0.05;
        } else if (activeMode === 'thinking') {
          target = 0.14 + 0.16 * (0.5 + 0.5 * Math.sin(elapsed * 4.4 + i * 0.35));
        } else if (activeMode === 'halted') {
          target = 0.06;
        } else {
          target = 0.05 + 0.04 * (0.5 + 0.5 * Math.sin(elapsed * 1.8 + i * 0.25));
        }

        target = Math.min(1, target + pulseBurst * (1 - Math.abs(i / (BAR_COUNT - 1) - 0.5) * 1.3));
        smoothed[i] = THREE.MathUtils.damp(smoothed[i], target, 14, delta);
        const hNorm = Math.max(0.05, smoothed[i]);

        if (hNorm > peakCaps[i]) {
          peakCaps[i] = hNorm;
        } else {
          peakCaps[i] = Math.max(0.06, peakCaps[i] - delta * 0.55);
        }

        const angle = barAngles[i];
        const colHeight = 0.12 + hNorm * 1.48;
        const x = Math.sin(angle) * arcRadius;
        const z = -Math.cos(angle) * arcRadius + 1.55;

        _dummy.position.set(x, -0.15, z);
        _dummy.rotation.set(0, -angle, 0);
        _dummy.scale.set(1, colHeight, 1);
        _dummy.updateMatrix();
        barsMesh.setMatrixAt(i, _dummy.matrix);

        if (activeMode === 'halted') {
          _color.copy(_alertColor);
        } else if (hNorm > 0.65) {
          _color.copy(_midColor).lerp(_highColor, (hNorm - 0.65) / 0.35);
        } else {
          _color.copy(_lowColor).lerp(_midColor, hNorm / 0.65);
        }
        barsMesh.setColorAt(i, _color);

        _dummy.position.set(x, -0.15 + 0.12 + peakCaps[i] * 1.48 + 0.055, z);
        _dummy.rotation.set(0, -angle, 0);
        _dummy.scale.setScalar(1);
        _dummy.updateMatrix();
        capsMesh.setMatrixAt(i, _dummy.matrix);
      }

      barsMesh.instanceMatrix.needsUpdate = true;
      if (barsMesh.instanceColor) barsMesh.instanceColor.needsUpdate = true;
      capsMesh.instanceMatrix.needsUpdate = true;

      // Update floating acoustic horizon wave ribbon
      const posAttr = waveGeo.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      for (let i = 0; i < WAVE_POINTS; i++) {
        const t = i / (WAVE_POINTS - 1);
        const angle = (t - 0.5) * Math.PI * 0.78;
        let waveY = 0;
        if (hasActiveAnalyser && activeAnalyser) {
          const idx = Math.min(
            activeAnalyser.fftSize - 1,
            Math.floor(t * (activeAnalyser.fftSize - 1)),
          );
          waveY = ((timeBuf[idx] - 128) / 128) * 0.45;
        } else if (storeState.audioLevel > 0.01) {
          const env = Math.sin(t * Math.PI);
          waveY = Math.sin(elapsed * 11 + i * 0.36) * storeState.audioLevel * 0.35 * env;
        } else {
          const env = Math.sin(t * Math.PI);
          waveY = Math.sin(elapsed * 2.5 + i * 0.25) * 0.04 * env;
        }
        arr[i * 3] = Math.sin(angle) * 1.82;
        arr[i * 3 + 1] = 0.08 + waveY;
        arr[i * 3 + 2] = -Math.cos(angle) * 1.82 + 1.55;
      }
      posAttr.needsUpdate = true;

      // Smooth orbit inertia + hover parallax
      yawOffset = THREE.MathUtils.clamp(yawOffset + yawVelocity * delta * 6.5, -0.65, 0.65);
      yawVelocity = THREE.MathUtils.damp(yawVelocity, 0, 5.2, delta);
      stageGroup.rotation.y = THREE.MathUtils.damp(
        stageGroup.rotation.y,
        hoverX * 0.14 + yawOffset,
        5.5,
        delta,
      );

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
        const w = Math.max(200, entry.contentRect.width);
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
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);

      deckRingGeo.dispose();
      deckRingMat.dispose();
      railGeo.dispose();
      railMat.dispose();
      barGeo.dispose();
      barMat.dispose();
      capGeo.dispose();
      capMat.dispose();
      waveGeo.dispose();
      waveMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [reducedMotion]);

  const peakDisplay = liveTelemetry.peakHz ?? storePeakHz;
  const levelDisplay = liveTelemetry.levelPct || Math.round(storeLevel * 100);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-400">
        <span>3D Harmonic Frequency Array · Drag to orbit</span>
        <span className="text-cyan-300">
          {peakDisplay !== null ? `${peakDisplay} Hz` : '-- Hz'} · {levelDisplay}%
        </span>
      </div>

      <div className="relative w-full h-48 rounded-lg bg-[#02060D] border border-cyan-500/20 overflow-hidden">
        <div
          ref={mountRef}
          className="w-full h-full cursor-grab active:cursor-grabbing select-none"
          title="Drag to rotate spectrum · Click to pulse · Double-click to reset"
        />

        {(contextLost || reducedMotion) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#02060D] p-4 text-center">
            <div className="text-xs font-mono text-cyan-300">
              {contextLost ? '3D Spectrum Context Suspended' : 'Reduced Motion Spectrum View'}
            </div>
            <div className="mt-2 text-[11px] font-mono tabular-nums text-slate-400">
              Output Gain: {levelDisplay}%
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
