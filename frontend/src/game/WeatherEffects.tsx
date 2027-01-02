import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type { Weather } from './state';

export type WeatherConfig = {
  fogNearMul: number;
  fogFarMul: number;
  fogTint?: string;
  fogMix: number;
  ambientMul: number;
  sunMul: number;
  rainIntensity: number;
  grip: number;
  roadRoughness: number;
  exposureMul: number;
  saturationMul: number;
  bonusMultiplier: number;
};

export const WEATHER_CONFIG: Record<Weather, WeatherConfig> = {
  clear: {
    fogNearMul: 1.0,
    fogFarMul: 1.0,
    fogMix: 0.0,
    ambientMul: 1.0,
    sunMul: 1.0,
    rainIntensity: 0,
    grip: 1.0,
    roadRoughness: 0.9,
    exposureMul: 1.0,
    saturationMul: 1.0,
    bonusMultiplier: 1.0,
  },
  cloudy: {
    fogNearMul: 0.78,
    fogFarMul: 0.72,
    fogTint: '#aeb8c2',
    fogMix: 0.34,
    ambientMul: 1.12,
    sunMul: 0.56,
    rainIntensity: 0,
    grip: 0.97,
    roadRoughness: 0.85,
    exposureMul: 0.97,
    saturationMul: 0.9,
    bonusMultiplier: 1.05,
  },
  haze: {
    fogNearMul: 0.58,
    fogFarMul: 0.52,
    fogTint: '#d8cbb4',
    fogMix: 0.42,
    ambientMul: 1.05,
    sunMul: 0.82,
    rainIntensity: 0,
    grip: 0.96,
    roadRoughness: 0.9,
    exposureMul: 0.98,
    saturationMul: 0.88,
    bonusMultiplier: 1.1,
  },
  rain: {
    fogNearMul: 0.42,
    fogFarMul: 0.36,
    fogTint: '#6c7c8d',
    fogMix: 0.58,
    ambientMul: 0.88,
    sunMul: 0.42,
    rainIntensity: 1.0,
    grip: 0.72,
    roadRoughness: 0.28,
    exposureMul: 0.92,
    saturationMul: 0.84,
    bonusMultiplier: 1.35,
  },
  fog: {
    fogNearMul: 0.22,
    fogFarMul: 0.2,
    fogTint: '#c8d0d6',
    fogMix: 0.72,
    ambientMul: 1.08,
    sunMul: 0.38,
    rainIntensity: 0,
    grip: 0.88,
    roadRoughness: 0.72,
    exposureMul: 0.95,
    saturationMul: 0.74,
    bonusMultiplier: 1.25,
  },
};

const DROP_COUNT_DESKTOP = 1400;
const DROP_COUNT_LOW = 420;
const AREA = 72;
const HEIGHT = 34;

/**
 * Lightweight instanced rain streaks centered on the player/camera position.
 * Uses a single LineSegments draw call so GPU cost stays minimal even on laptops.
 */
export function RainSystem({
  weather,
  anchorRef,
  lowPower = false,
}: {
  weather: Weather;
  anchorRef: React.MutableRefObject<{ x: number; z: number }>;
  lowPower?: boolean;
}) {
  const count = lowPower ? DROP_COUNT_LOW : DROP_COUNT_DESKTOP;
  const linesRef = useRef<THREE.LineSegments>(null);

  const { geometry, speeds, offsets } = useMemo(() => {
    const positions = new Float32Array(count * 2 * 3);
    const speeds = new Float32Array(count);
    const offsets = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const rx = (Math.random() - 0.5) * AREA;
      const ry = Math.random() * HEIGHT;
      const rz = (Math.random() - 0.5) * AREA;
      offsets[i * 3] = rx;
      offsets[i * 3 + 1] = ry;
      offsets[i * 3 + 2] = rz;
      speeds[i] = 16 + Math.random() * 10;
      positions[i * 6] = rx;
      positions[i * 6 + 1] = ry;
      positions[i * 6 + 2] = rz;
      positions[i * 6 + 3] = rx - 0.08;
      positions[i * 6 + 4] = ry - 0.95;
      positions[i * 6 + 5] = rz;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return { geometry: g, speeds, offsets };
  }, [count]);

  useFrame((state, delta) => {
    const mesh = linesRef.current;
    if (!mesh) return;
    const active = weather === 'rain';
    mesh.visible = active;
    if (!active) return;

    const dt = Math.min(delta, 0.05);
    const attr = geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const ax = anchorRef.current.x;
    const az = anchorRef.current.z;
    const baseY = state.camera.position.y - 6;

    for (let i = 0; i < count; i++) {
      let y = offsets[i * 3 + 1] - speeds[i] * dt;
      if (y < -4) y += HEIGHT;
      offsets[i * 3 + 1] = y;
      const x = ax + offsets[i * 3];
      const z = az + offsets[i * 3 + 2];
      const py = baseY + y;
      const idx = i * 6;
      arr[idx] = x;
      arr[idx + 1] = py;
      arr[idx + 2] = z;
      arr[idx + 3] = x - 0.09;
      arr[idx + 4] = py - 1.05;
      arr[idx + 5] = z + 0.03;
    }
    attr.needsUpdate = true;
  });

  return (
    <lineSegments ref={linesRef} geometry={geometry} frustumCulled={false} visible={weather === 'rain'}>
      <lineBasicMaterial color="#c8daeb" transparent opacity={0.42} depthWrite={false} />
    </lineSegments>
  );
}
