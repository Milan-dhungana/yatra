import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import type { RoadLike } from './streetKit';
import { trafficGeometries } from './trafficModels';
import { gameEvents, useGame } from './state';
import { fitModelToHeight, PEDESTRIAN_GLB_VARIANTS, TRAFFIC_GLB_VARIANTS, useYatraSpawn, type YatraInstance } from './yatraAssets';
import { npcDialogueManager, type NpcType } from './dialogueManager';

// Living streets: walkers, traffic (bikes/scooters/taxis/microbuses/buses/jeeps/tempos),
// dogs, cows and pigeons. Repeated distant entities use InstancedMesh; near-camera
// entities swap smoothly to real committed Yatra GLB models with wheel spin and
// idle/walk skeletal animation clips. Positions are published through lifeRef for
// player collision and positional audio.
export type LifeRef = {
  current: {
    traffic: { x: number; z: number }[];
    walkers: { x: number; z: number }[];
    dogs: { x: number; z: number }[];
    cows: { x: number; z: number }[];
    birds: { x: number; z: number }[];
  };
};

type EndpointLink = { pathIndex: number; atStart: boolean };
type Junction = {
  key: string;
  x: number;
  z: number;
  phase: number;
  width: number;
  tangentX: number;
  tangentZ: number;
  hasOsmSignal: boolean;
};
type Path = {
  id: string;
  pts: [number, number][];
  cum: number[];
  total: number;
  width: number;
  highway: string;
  motorable: boolean;
  pedestrianFriendly: boolean;
  oneway: 0 | 1 | -1;
  speedLimit: number;
  transitStops: number[];
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
  curve: THREE.CatmullRomCurve3;
  startNode: string;
  endNode: string;
  startLinks: EndpointLink[];
  endLinks: EndpointLink[];
  startJunction: { key: string; phase: number; hasOsmSignal: boolean } | null;
  endJunction: { key: string; phase: number; hasOsmSignal: boolean } | null;
};

const MOTOR_HIGHWAYS = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service)(_link)?$/;
const PED_HIGHWAYS = /^(footway|pedestrian|sidewalk|path|living_street|steps)$/;

function speedTierFor(highway: string): number {
  if (/^(motorway|trunk|primary)/.test(highway)) return 9.5;
  if (/^(secondary|tertiary)/.test(highway)) return 6.8;
  if (/^(residential|unclassified)/.test(highway)) return 4.9;
  return 3.4;
}

function pointAt(path: Path, s: number) {
  const t = THREE.MathUtils.clamp(s / Math.max(0.001, path.total), 0, 1);
  const point = path.curve.getPointAt(t);
  const tangent = path.curve.getTangentAt(t);
  const length = Math.hypot(tangent.x, tangent.z) || 1;
  return { x: point.x, z: point.z, dx: tangent.x / length, dz: tangent.z / length };
}

/** Nearest arc-length position on a set of paths (used to migrate entities without teleporting). */
function closestPointOnPaths(paths: Path[], x: number, z: number): { index: number; s: number; distance: number } {
  let best = { index: 0, s: paths.length ? paths[0].total * 0.5 : 0, distance: Infinity };
  paths.forEach((p, index) => {
    if (x < p.minX - 30 || x > p.maxX + 30 || z < p.minZ - 30 || z > p.maxZ + 30) return;
    for (let i = 1; i < p.pts.length; i++) {
      const [ax, az] = p.pts[i - 1], [bx, bz] = p.pts[i];
      const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
      if (len2 < 0.01) continue;
      const u = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / len2, 0, 1);
      const distance = Math.hypot(x - (ax + dx * u), z - (az + dz * u));
      if (distance < best.distance) best = { index, s: p.cum[i - 1] + Math.sqrt(len2) * u, distance };
    }
  });
  return best;
}

/** Smooth distance-based visibility so entities never pop at their active radius. */
function distanceFade(distance: number, fullUntil: number, fadeBand = 14): number {
  return 1 - THREE.MathUtils.smoothstep(distance, fullUntil, fullUntil + fadeBand);
}

const oVisible = (o: { spawned: boolean; retiring: boolean; fade: number }) =>
  o.spawned && !o.retiring && o.fade > 0.35;

function keepOffMotorRoads(paths: Path[], x: number, z: number, extraMargin = 1.65) {
  let px = x, pz = z;
  for (let pass = 0; pass < 3; pass++) {
    for (const path of paths) {
      if (!path.motorable) continue;
      const margin = path.width / 2 + extraMargin;
      if (px < path.minX - margin || px > path.maxX + margin || pz < path.minZ - margin || pz > path.maxZ + margin) continue;
      for (let i = 1; i < path.pts.length; i++) {
        const [ax, az] = path.pts[i - 1], [bx, bz] = path.pts[i];
        const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
        if (len2 < 0.01) continue;
        const u = THREE.MathUtils.clamp(((px - ax) * dx + (pz - az) * dz) / len2, 0, 1);
        const qx = ax + dx * u, qz = az + dz * u;
        const ox = px - qx, oz = pz - qz;
        const distance = Math.hypot(ox, oz), clearance = margin;
        if (distance >= clearance) continue;
        const sign = distance > 0.05 ? 1 : ((Math.round(ax * 3 + az * 5) & 1) ? 1 : -1);
        const nx = distance > 0.05 ? ox / distance : (-dz / Math.sqrt(len2)) * sign;
        const nz = distance > 0.05 ? oz / distance : (dx / Math.sqrt(len2)) * sign;
        px = qx + nx * clearance;
        pz = qz + nz * clearance;
      }
    }
  }
  return [px, pz] as const;
}

const hash01 = (n: number) => {
  const s = Math.sin(n * 12.9898) * 43758.5453;
  return s - Math.floor(s);
};

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * (1 - Math.exp(-lambda * dt));
}

function groundSlopeAt(groundY: (x: number, z: number) => number, x: number, z: number): number {
  return (
    Math.abs(groundY(x + 1.0, z) - groundY(x - 1.0, z)) +
    Math.abs(groundY(x, z + 1.0) - groundY(x, z - 1.0))
  ) * 0.5;
}

function isOnMotorRoad(paths: Path[], x: number, z: number, extraMargin = 0.85): boolean {
  for (const path of paths) {
    if (!path.motorable) continue;
    const margin = path.width / 2 + extraMargin;
    if (x < path.minX - margin || x > path.maxX + margin || z < path.minZ - margin || z > path.maxZ + margin) continue;
    for (let i = 1; i < path.pts.length; i++) {
      const [ax, az] = path.pts[i - 1], [bx, bz] = path.pts[i];
      const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
      if (len2 < 0.01) continue;
      const u = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / len2, 0, 1);
      if (Math.hypot(x - (ax + dx * u), z - (az + dz * u)) < margin) return true;
    }
  }
  return false;
}

/**
 * Find a grounded, flat, building-free, off-road spot for dogs, cows, and pigeons.
 * Also enforces minimum separation from existing animals so none spawn stacked.
 */
function findSafeAnimalSpot(
  cx: number,
  cz: number,
  motorPaths: Path[],
  groundY: (x: number, z: number) => number,
  collides: ((x: number, z: number, r: number) => boolean) | undefined,
  minR: number,
  maxR: number,
  clearance: number,
  seed: number,
  avoid?: Array<{ x: number; z: number; minD: number }>,
): { x: number; z: number; ok: boolean } {
  for (let attempt = 0; attempt < 36; attempt++) {
    const angle = hash01(seed + attempt * 7.13) * Math.PI * 2;
    const dist = minR + hash01(seed * 1.7 + attempt * 13.37) * (maxR - minR);
    let x = cx + Math.cos(angle) * dist;
    let z = cz + Math.sin(angle) * dist;
    [x, z] = keepOffMotorRoads(motorPaths, x, z, 1.35);
    if (isOnMotorRoad(motorPaths, x, z, 0.9)) continue;
    if (Math.hypot(x - cx, z - cz) < Math.max(4, minR * 0.65)) continue;
    if (collides && collides(x, z, clearance)) continue;
    if (groundSlopeAt(groundY, x, z) > 0.34) continue;
    if (avoid && avoid.some((a) => Math.hypot(x - a.x, z - a.z) < a.minD)) continue;
    return { x, z, ok: true };
  }
  return { x: cx, z: cz, ok: false };
}

type SlotPose = {
  active: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  /** 0..1 GLB-vs-instanced crossfade blend (stable per slot). */
  blend: number;
  /** 0..1 final visibility scale, including distance and spawn fades. */
  fade: number;
};

const newSlotPose = (): React.MutableRefObject<SlotPose> => ({
  current: { active: false, x: 0, y: -100, z: 0, yaw: 0, speed: 0, blend: 0, fade: 0 },
});

/** Shared material cache key for the per-instance opacity shader patch. */
const FADE_CACHE_KEY = 'yatra-instance-fade';
const FADE_ATTR = 'instanceFade';

function patchFadeShader(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute float instanceFade;\nvarying float vInstanceFade;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvInstanceFade = instanceFade;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vInstanceFade;')
    .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'if ( vInstanceFade < 0.05 ) discard;\nvec4 diffuseColor = vec4( diffuse, opacity );');
}

/** Give each GLB instance its own alpha-hashed materials so fading one entity never fades another. */
function useFadeMaterials(inst: YatraInstance | null) {
  const matsRef = useRef<THREE.Material[]>([]);
  useEffect(() => {
    const mats: THREE.Material[] = [];
    if (inst) {
      inst.object.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.material) return;
        const cloneOne = (src: THREE.Material) => {
          const c = src.clone();
          c.alphaHash = false;
          c.transparent = false;
          c.opacity = 1;
          c.needsUpdate = true;
          mats.push(c);
          return c;
        };
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(cloneOne) : cloneOne(mesh.material);
      });
    }
    matsRef.current = mats;
    return () => {
      mats.forEach((m) => m.dispose());
      matsRef.current = [];
    };
  }, [inst]);
  return matsRef;
}

function setFadeOpacity(mats: THREE.Material[], fade: number) {
  const transparent = fade < 0.96;
  for (const m of mats) {
    if (m.transparent !== transparent) {
      m.transparent = transparent;
      m.depthWrite = !transparent;
      m.needsUpdate = true;
    }
    m.opacity = fade;
  }
}

function setInstanceFade(mesh: THREE.InstancedMesh | null, index: number, fade: number) {
  const attr = mesh?.geometry.getAttribute(FADE_ATTR) as THREE.InstancedBufferAttribute | undefined;
  if (attr && index < attr.count) attr.setX(index, fade);
}

function GlbVehicleSlot({
  name,
  poseRef,
  loadedRef,
}: {
  name: string;
  poseRef: React.MutableRefObject<SlotPose>;
  loadedRef: React.MutableRefObject<boolean>;
}) {
  const inst = useYatraSpawn(name, { castShadow: true });
  const fadeMats = useFadeMaterials(inst);
  const groundOffset = useMemo(() => {
    if (!inst) return 0;
    const bounds = new THREE.Box3().setFromObject(inst.object);
    return Number.isFinite(bounds.min.y) ? -bounds.min.y : 0;
  }, [inst]);
  useEffect(() => {
    loadedRef.current = Boolean(inst);
    return () => { loadedRef.current = false; };
  }, [inst, loadedRef]);

  useFrame((_, delta) => {
    if (!inst) return;
    const pose = poseRef.current;
    const fade = pose.active ? pose.fade : 0;
    inst.object.visible = fade > 0.02 && fadeMats.current.length > 0;
    if (!inst.object.visible) return;
    setFadeOpacity(fadeMats.current, fade);
    inst.object.position.set(pose.x, pose.y + groundOffset, pose.z);
    inst.object.rotation.set(0, pose.yaw, 0);
    inst.update(Math.min(delta, 0.05), pose.speed);
  });

  if (!inst) return null;
  return <primitive object={inst.object} />;
}

function GlbActorSlot({
  name,
  poseRef,
  loadedRef,
  targetHeight,
}: {
  name: string;
  poseRef: React.MutableRefObject<SlotPose>;
  loadedRef: React.MutableRefObject<boolean>;
  targetHeight: number;
}) {
  const inst = useYatraSpawn(name, { castShadow: true, initialClip: 'idle' });
  const fadeMats = useFadeMaterials(inst);
  const fit = useMemo(() => inst ? fitModelToHeight(inst.object, targetHeight) : { scale: new THREE.Vector3(1, 1, 1), groundOffset: 0 }, [inst, targetHeight]);
  useEffect(() => {
    if (inst) inst.object.scale.copy(fit.scale);
  }, [inst, fit.scale]);
  useEffect(() => {
    loadedRef.current = Boolean(inst);
    return () => { loadedRef.current = false; };
  }, [inst, loadedRef]);

  useFrame((state, delta) => {
    if (!inst) return;
    const pose = poseRef.current;
    const fade = pose.active ? pose.fade : 0;
    inst.object.visible = fade > 0.02 && fadeMats.current.length > 0;
    if (!inst.object.visible) return;
    setFadeOpacity(fadeMats.current, fade);
    const hasWalk = inst.meta.animations.includes('walk');
    const moving = Math.abs(pose.speed) > 0.12;
    const bob = moving && !hasWalk ? Math.abs(Math.sin(state.clock.elapsedTime * 6.5 + pose.z)) * 0.045 : 0;
    const tilt = moving && !hasWalk ? Math.sin(state.clock.elapsedTime * 6.5 + pose.z) * 0.04 : 0;
    inst.object.position.set(pose.x, pose.y + fit.groundOffset + bob, pose.z);
    inst.object.rotation.set(0, pose.yaw, tilt);
    inst.play(moving ? 'walk' : 'idle');
    inst.update(Math.min(delta, 0.05), 0);
  });

  if (!inst) return null;
  return <primitive object={inst.object} />;
}

function TrafficSignal({ junction, groundY }: { junction: Junction; groundY: (x: number, z: number) => number }) {
  const green = useRef<THREE.MeshStandardMaterial>(null);
  const yellow = useRef<THREE.MeshStandardMaterial>(null);
  const red = useRef<THREE.MeshStandardMaterial>(null);
  const x = junction.x - junction.tangentZ * (junction.width * 0.5 + 1.8);
  const z = junction.z + junction.tangentX * (junction.width * 0.5 + 1.8);
  const y = groundY(x, z);
  useFrame((state) => {
    const phase = (state.clock.elapsedTime + junction.phase) % 32;
    const active = phase < 18 ? green : phase < 21 ? yellow : red;
    for (const ref of [green, yellow, red]) {
      if (!ref.current) continue;
      const on = ref === active;
      ref.current.emissiveIntensity = on ? 2.8 : 0.04;
      ref.current.color.set(on ? (ref === green ? '#37e66b' : ref === yellow ? '#ffc247' : '#ff4d43') : '#1a1a1a');
      ref.current.emissive.set(on ? (ref === green ? '#24c45a' : ref === yellow ? '#e49a21' : '#db3028') : '#000000');
    }
  });
  return (
    <group position={[x, y, z]}>
      <mesh position={[0, 2.05, 0]} castShadow><cylinderGeometry args={[0.09, 0.11, 4.1, 8]} /><meshStandardMaterial color="#343b37" roughness={0.82} /></mesh>
      <mesh position={[0, 3.45, 0]}><boxGeometry args={[0.38, 0.94, 0.3]} /><meshStandardMaterial color="#242a27" roughness={0.8} /></mesh>
      <mesh position={[0, 3.73, 0.16]}><sphereGeometry args={[0.085, 10, 8]} /><meshStandardMaterial ref={red} color="#1a1a1a" emissive="#000" emissiveIntensity={0.04} /></mesh>
      <mesh position={[0, 3.45, 0.16]}><sphereGeometry args={[0.085, 10, 8]} /><meshStandardMaterial ref={yellow} color="#1a1a1a" emissive="#000" emissiveIntensity={0.04} /></mesh>
      <mesh position={[0, 3.17, 0.16]}><sphereGeometry args={[0.085, 10, 8]} /><meshStandardMaterial ref={green} color="#1a1a1a" emissive="#000" emissiveIntensity={0.04} /></mesh>
    </group>
  );
}

function CrosswalkMarking({ junction, groundY }: { junction: Junction; groundY: (x: number, z: number) => number }) {
  const yaw = Math.atan2(junction.tangentX, junction.tangentZ);
  // Road asphalt ribbons sit at groundY + 0.07, so place stripes cleanly above (+0.092).
  const y = groundY(junction.x, junction.z) + 0.092;
  return (
    <group position={[junction.x, y, junction.z]} rotation={[0, yaw, 0]}>
      {[-2, -1, 0, 1, 2].map((stripe) => (
        <mesh key={stripe} position={[0, 0, stripe * 0.62]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[Math.max(2.8, junction.width - 1.2), 0.32]} />
          <meshStandardMaterial color="#eee7d6" roughness={0.95} polygonOffset polygonOffsetFactor={-3} polygonOffsetUnits={-3} />
        </mesh>
      ))}
    </group>
  );
}

export const AMBIENT_PEDESTRIAN_COUNT = 64;
const WALKERS = AMBIENT_PEDESTRIAN_COUNT;
export const AMBIENT_TRAFFIC_COUNT = 20;
const VEHICLES = AMBIENT_TRAFFIC_COUNT;
const DOGS = 4;
const COWS = 2;
const PIGEONS_GROUND = 20;
const PIGEONS_FLY = 8;
const ACTIVE_RADIUS = 135;
const GLB_VEHICLE_RADIUS = 88;
const GLB_WALKER_RADIUS = 72;
const MAX_GLB_VEHICLES = AMBIENT_TRAFFIC_COUNT;
const MAX_GLB_WALKERS = 24;

function syncLifeRefEntries(entries: { x: number; z: number }[], count: number) {
  for (let i = 0; i < count; i++) {
    if (!entries[i]) entries[i] = { x: 1e9, z: 1e9 };
  }
  entries.length = count;
}

function makeBusStopSignTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 160;
  const g = c.getContext('2d')!;
  g.fillStyle = '#1f5e42';
  g.fillRect(0, 0, 256, 160);
  g.strokeStyle = '#f2e6cb';
  g.lineWidth = 8;
  g.strokeRect(8, 8, 240, 144);
  g.fillStyle = '#fff5df';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'bold 42px "Noto Sans Devanagari", Arial, sans-serif';
  g.fillText('बस स्टप', 128, 58);
  g.font = 'bold 26px Arial, sans-serif';
  g.fillStyle = '#f3cb77';
  g.fillText('BUS STOP', 128, 114);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let cachedBusStopTex: THREE.CanvasTexture | null = null;
function getBusStopTex() {
  if (!cachedBusStopTex) cachedBusStopTex = makeBusStopSignTexture();
  return cachedBusStopTex;
}

function TransitStopMarker({ x, z, yaw, groundY }: {
  x: number;
  z: number;
  yaw: number;
  groundY: (x: number, z: number) => number;
  stopKey: string;
  servedStops: { current: Map<string, number> };
}) {
  const tex = useMemo(getBusStopTex, []);
  const y = groundY(x, z);
  return (
    <group position={[x, y, z]} rotation={[0, yaw, 0]}>
      <mesh position={[0, 1.25, 0]} castShadow>
        <cylinderGeometry args={[0.04, 0.055, 2.5, 7]} />
        <meshStandardMaterial color="#373c36" roughness={0.85} />
      </mesh>
      <mesh position={[0, 2.35, 0]}>
        <boxGeometry args={[0.66, 0.42, 0.06]} />
        <meshStandardMaterial map={tex} roughness={0.62} />
      </mesh>
    </group>
  );
}

// Realistic Kathmandu traffic mix: motorcycles, scooters, hatchbacks, sedans,
// EV SUVs, taxis, Safa tempos, microbuses, city/local/tourist buses, jeeps,
// cycle rickshaws, and Nepali cargo trucks.
const VEHICLE_TYPES = [0, 2, 3, 1, 4, 0, 3, 1, 2, 1, 8, 6, 5, 4, 3, 0, 0, 2, 1, 3];
const VEHICLE_COUNTS = VEHICLE_TYPES.reduce((counts, type) => {
  counts[type] += 1;
  return counts;
}, Array(trafficGeometries.length).fill(0) as number[]);

export default function Life({
  roads,
  signals,
  toLocal,
  groundY,
  widthOf,
  plaza,
  lifeRef,
  collides,
  lowPower = false,
}: {
  roads: RoadLike[];
  signals: Array<{ id: number; lon: number; lat: number }>;
  toLocal: (lon: number, lat: number) => [number, number];
  groundY: (x: number, z: number) => number;
  widthOf: (road: RoadLike) => number;
  plaza: [number, number];
  lifeRef: LifeRef;
  collides?: (x: number, z: number, r: number) => boolean;
  lowPower?: boolean;
}) {
  const glbVehicleIndices = useMemo(
    () => lowPower ? [0, 1, 2, 11, 12] : Array.from({ length: MAX_GLB_VEHICLES }, (_, index) => index),
    [lowPower],
  );
  const glbVehicleSet = useMemo(() => new Set(glbVehicleIndices), [glbVehicleIndices]);
  const glbWalkerLimit = lowPower ? 3 : MAX_GLB_WALKERS;
  const { motorPaths, walkPaths, intersections } = useMemo(() => {
    const motor: Path[] = [];
    const walk: Path[] = [];
    const nodeKey = ([x, z]: [number, number]) => `${Math.round(x * 2) / 2}:${Math.round(z * 2) / 2}`;
    const signalNodeKeys = new Set(signals.map((signal) => nodeKey(toLocal(signal.lon, signal.lat))));
    for (const road of roads) {
      const sourcePoints = (road.geometry ?? []).map((p) => toLocal(p.lon, p.lat));
      if (sourcePoints.length < 2) continue;
      const sourceCum = [0];
      let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
      for (const [x, z] of sourcePoints) {
        minX = Math.min(minX, x); minZ = Math.min(minZ, z);
        maxX = Math.max(maxX, x); maxZ = Math.max(maxZ, z);
      }
      for (let i = 1; i < sourcePoints.length; i++) {
        sourceCum.push(sourceCum[i - 1] + Math.hypot(
          sourcePoints[i][0] - sourcePoints[i - 1][0],
          sourcePoints[i][1] - sourcePoints[i - 1][1],
        ));
      }
      const total = sourceCum[sourceCum.length - 1];
      const highway = road.tags?.highway ?? '';
      const width = widthOf(road);
      const motorable = MOTOR_HIGHWAYS.test(highway) && width >= 3.6 && total > 22;
      const pedestrianFriendly = PED_HIGHWAYS.test(highway) || (motorable && width >= 4.0);
      if (!motorable && !pedestrianFriendly) continue;

      const onewayTag = (road.tags?.oneway ?? '').toLowerCase();
      const oneway: 0 | 1 | -1 = onewayTag === 'yes' || onewayTag === '1' ? 1 : onewayTag === '-1' ? -1 : 0;
      if (total < 14) continue;
      const cuts = [0];
      for (let i = 1; i < sourcePoints.length - 1; i++) {
        if (
          signalNodeKeys.has(nodeKey(sourcePoints[i])) &&
          sourceCum[i] - sourceCum[cuts[cuts.length - 1]] >= 14 &&
          total - sourceCum[i] >= 14
        ) cuts.push(i);
      }
      cuts.push(sourcePoints.length - 1);
      for (let cut = 1; cut < cuts.length; cut++) {
        const start = cuts[cut - 1], end = cuts[cut];
        const pts = sourcePoints.slice(start, end + 1);
        const cum = [0];
        for (let i = 1; i < pts.length; i++) {
          cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
        }
        const segmentLength = cum[cum.length - 1];
        if (segmentLength < 14) continue;
        const bounds = pts.reduce((value, [x, z]) => ({
          minX: Math.min(value.minX, x),
          minZ: Math.min(value.minZ, z),
          maxX: Math.max(value.maxX, x),
          maxZ: Math.max(value.maxZ, z),
        }), { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity });
        const curve = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
        const transitStopCount = motorable && segmentLength >= 34 ? Math.max(1, Math.floor(segmentLength / 42)) : 0;
        const entry: Path = {
          id: `${road.id}:${nodeKey(pts[0])}:${nodeKey(pts[pts.length - 1])}`,
          pts, cum, total: segmentLength, width, highway, motorable, pedestrianFriendly, oneway,
          speedLimit: speedTierFor(highway),
          transitStops: Array.from(
            { length: transitStopCount },
            (_, index) => segmentLength * (index + 1) / (transitStopCount + 1),
          ),
          ...bounds, curve,
          startNode: nodeKey(pts[0]), endNode: nodeKey(pts[pts.length - 1]),
          startLinks: [], endLinks: [], startJunction: null, endJunction: null,
        };
        if (motorable) motor.push(entry);
        if (pedestrianFriendly) walk.push(entry);
      }
    }

    const nodeLinks = new Map<string, EndpointLink[]>();
    const nodeHasSignal = new Map<string, boolean>();
    motor.forEach((path, pathIndex) => {
      for (const [key, atStart] of [[path.startNode, true], [path.endNode, false]] as const) {
        const links = nodeLinks.get(key) ?? [];
        links.push({ pathIndex, atStart });
        nodeLinks.set(key, links);
      }
    });
    for (const signal of signals) {
      const [x, z] = toLocal(signal.lon, signal.lat);
      nodeHasSignal.set(`${Math.round(x * 2) / 2}:${Math.round(z * 2) / 2}`, true);
    }

    const visibleIntersections: Junction[] = [];
    for (const [key, links] of nodeLinks) {
      const [x, z] = key.split(':').map(Number);
      const hasOsmSignal = Boolean(nodeHasSignal.get(key));
      const junctionMeta = links.length >= 3 || (hasOsmSignal && links.length >= 2)
        ? { key, phase: hash01(Math.round(x * 53 + z * 97)) * 32, hasOsmSignal }
        : null;
      for (const link of links) {
        const path = motor[link.pathIndex];
        if (link.atStart) { path.startLinks = links; path.startJunction = junctionMeta; }
        else { path.endLinks = links; path.endJunction = junctionMeta; }
      }
      if (junctionMeta) {
        const ref = motor[links[0].pathIndex];
        const at = pointAt(ref, links[0].atStart ? 0 : ref.total);
        visibleIntersections.push({
          key, x, z, phase: junctionMeta.phase,
          width: Math.max(...links.map((l) => motor[l.pathIndex].width)),
          tangentX: at.dx, tangentZ: at.dz,
          hasOsmSignal,
        });
      }
    }
    return { motorPaths: motor, walkPaths: walk.length ? walk : motor, intersections: visibleIntersections };
  }, [roads, signals, toLocal, widthOf]);
  const servedTransitStops = useRef(new Map<string, number>());
  const transitStops = useMemo(() => {
    const unique = new Map<string, { x: number; z: number; yaw: number; stopKey: string }>();
    const currentPosition = useGame.getState().playerPosition;
    const [px, pz] = toLocal(currentPosition[0], currentPosition[1]);
    for (const path of motorPaths) {
      for (const s of path.transitStops) {
        const at = pointAt(path, s);
        const nx = -at.dz, nz = at.dx;
        const x = at.x + nx * (path.width / 2 + 2.85);
        const z = at.z + nz * (path.width / 2 + 2.85);
        if (Math.hypot(x - px, z - pz) > 125) continue;
        if (collides && collides(x, z, 0.8)) continue;
        if (isOnMotorRoad(motorPaths, x, z, 1.4)) continue;
        const stopKey = `${Math.round(at.x / 4)}:${Math.round(at.z / 4)}`;
        if (!unique.has(stopKey) && unique.size < 6) unique.set(stopKey, { x, z, yaw: Math.atan2(at.dx, at.dz), stopKey });
      }
    }
    return [...unique.values()];
  }, [motorPaths, toLocal]);

  const walkers = useMemo(() => Array.from({ length: WALKERS }, (_, i) => ({
    path: 0, pathId: '', initialized: false, s: 0, dir: i % 2 ? 1 : -1, yaw: Number.NaN, speed: 0.78 + hash01(i * 3.7) * 0.6,
    lateral: (hash01(i * 9.1) > 0.5 ? 1 : -1) * (1.2 + hash01(i * 5.3) * 0.7),
    dodge: 0, phase: hash01(i * 7.3) * 6.28, h: 0.98 + hash01(i * 4.1) * 0.06,
  })), []);

  const vehicles = useMemo(() => Array.from({ length: VEHICLES }, (_, i) => {
    const type = VEHICLE_TYPES[i % VEHICLE_TYPES.length];
    return {
      path: 0, pathId: '', initialized: false, s: 0, dir: i % 2 ? 1 : -1, yaw: Number.NaN, speed: 0,
      cruiseFactor: 0.72 + hash01(i * 6.3) * 0.42,
      type,
      slot: VEHICLE_TYPES.slice(0, i).filter((t) => t === type).length,
      length: [2.1, 2.0, 4.1, 4.2, 3.0, 6.1, 8.2, 4.7, 3.2, 7.0][type] ?? 4.2,
      serviceStopPathId: '',
      serviceStopS: Number.NaN,
      lastServiceStopPathId: '',
      lastServiceStopS: Number.NaN,
      dwellRemaining: 0,
      passengers: Math.floor(hash01(i * 19.7) * 5) + 2,
      x: Number.NaN,
      z: Number.NaN,
    };
  }), []);

  const dogs = useMemo(() => Array.from({ length: DOGS }, (_, i) => ({
    x: plaza[0] + (hash01(i * 3.3) - 0.5) * 30, z: plaza[1] + (hash01(i * 8.9) - 0.5) * 30,
    tx: plaza[0], tz: plaza[1], yaw: hash01(i) * 6.28, pause: hash01(i * 5) * 3, phase: i * 1.7,
    moving: false, spawned: false, retiring: false, respawns: 0, retryAt: 0, fade: 0,
  })), [plaza]);

  const cows = useMemo(() => Array.from({ length: COWS }, (_, i) => ({
    x: plaza[0] + (hash01(i * 4.3) - 0.5) * 26, z: plaza[1] + (hash01(i * 9.4) - 0.5) * 26,
    tx: plaza[0], tz: plaza[1], yaw: hash01(i * 2.1) * 6.28, phase: i * 2.4, pause: hash01(i * 5.7) * 2,
    moving: false, spawned: false, retiring: false, respawns: 0, retryAt: 0, fade: 0,
  })), [plaza]);

  const pigeons = useMemo(() => Array.from({ length: PIGEONS_GROUND }, (_, i) => ({
    // World-anchored flock positions (no longer magnetically orbiting the moving player!)
    x: plaza[0] + Math.cos(hash01(i * 3.9) * Math.PI * 2) * (3 + hash01(i * 7.7) * 14),
    z: plaza[1] + Math.sin(hash01(i * 3.9) * Math.PI * 2) * (3 + hash01(i * 7.7) * 14),
    yaw: hash01(i * 3.9) * Math.PI * 2,
    phase: hash01(i * 5.1) * 6.28,
    hop: hash01(i * 11.3) > 0.8,
    shade: ['#8a8f98', '#6e747e', '#a8adb4', '#7d7468'][i % 4],
    fleeHeight: 0,
    spawned: false, retiring: false, respawns: 0, retryAt: 0, fade: 0,
  })), [plaza]);

  const flyers = useMemo(() => Array.from({ length: PIGEONS_FLY }, (_, i) => ({
    r: 18 + hash01(i * 4.3) * 18,
    h: 11 + hash01(i * 6.1) * 9,
    speed: (0.14 + hash01(i * 9.7) * 0.1) * (i % 2 ? 1 : -1),
    phase: hash01(i * 3.3) * 6.28,
  })), []);

  // Mutable pose refs for the pooled GLB models (zero React re-renders per frame).
  const vehicleGlbPoses = useMemo(() => Array.from({ length: VEHICLES }, newSlotPose), []);
  const vehicleGlbLoaded = useMemo(
    () => Array.from({ length: VEHICLES }, () => ({ current: false })),
    [],
  );
  const walkerGlbPoses = useMemo(() => Array.from({ length: WALKERS }, newSlotPose), []);
  const walkerGlbLoaded = useMemo(
    () => Array.from({ length: WALKERS }, () => ({ current: false })),
    [],
  );
  const cowGlbPoses = useMemo(() => Array.from({ length: COWS }, newSlotPose), []);
  const cowGlbLoaded = useMemo(
    () => Array.from({ length: COWS }, () => ({ current: false })),
    [],
  );
  const dogGlbPoses = useMemo(() => Array.from({ length: DOGS }, newSlotPose), []);
  const dogGlbLoaded = useMemo(
    () => Array.from({ length: DOGS }, () => ({ current: false })),
    [],
  );

  const initialPlayer = useGame.getState().playerPosition;
  const playerLocalRef = useRef<[number, number]>(toLocal(initialPlayer[0], initialPlayer[1]));
  const birdFlockCenter = useRef<[number, number]>(plaza);
  const [transitNotice, setTransitNotice] = useState<{ x: number; z: number; message: string; expires: number } | null>(null);

  useEffect(() => {
    if (!motorPaths.length) return;
    const [px, pz] = playerLocalRef.current;
    const roadPaths = motorPaths.flatMap((p, i) => {
      let best = { distance: Infinity, s: p.total / 2 };
      for (let j = 1; j < p.pts.length; j++) {
        const [ax, az] = p.pts[j - 1], [bx, bz] = p.pts[j];
        const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
        const u = THREE.MathUtils.clamp(((px - ax) * dx + (pz - az) * dz) / (len2 || 1), 0, 1);
        const qx = ax + dx * u, qz = az + dz * u, distance = Math.hypot(px - qx, pz - qz);
        if (distance < best.distance) best = { distance, s: p.cum[j - 1] + Math.sqrt(len2) * u };
      }
      if (p.total <= 30) return [];
      const slots = [];
      for (const offset of [0, -12, 12, -24, 24, -36, 36, -48, 48]) {
        const s = best.s + offset;
        if (s < 6 || s > p.total - 6) continue;
        const at = pointAt(p, s);
        const distance = Math.hypot(at.x - px, at.z - pz);
        if (distance >= 42 && distance < ACTIVE_RADIUS - 10) slots.push({ p, i, s, distance, x: at.x, z: at.z });
      }
      return slots;
    }).sort((a, b) => a.distance - b.distance);
    const pedestrianPaths = walkPaths.flatMap((p, i) => {
      let best = { distance: Infinity, s: p.total / 2 };
      for (let j = 1; j < p.pts.length; j++) {
        const [ax, az] = p.pts[j - 1], [bx, bz] = p.pts[j];
        const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
        const u = THREE.MathUtils.clamp(((px - ax) * dx + (pz - az) * dz) / (len2 || 1), 0, 1);
        const qx = ax + dx * u, qz = az + dz * u, distance = Math.hypot(px - qx, pz - qz);
        if (distance < best.distance) best = { distance, s: p.cum[j - 1] + Math.sqrt(len2) * u };
      }
      if (p.total <= 16) return [];
      const slots = [];
      for (const offset of [0, -14, 14, -28, 28, -42, 42, -56, 56]) {
        const s = best.s + offset;
        if (s < 2 || s > p.total - 2) continue;
        const at = pointAt(p, s);
        const distance = Math.hypot(at.x - px, at.z - pz);
        if (distance >= 18 && distance < ACTIVE_RADIUS - 10) {
          slots.push({ p, i, s, distance, score: distance + (p.motorable ? 42 : 0), x: at.x, z: at.z });
        }
      }
      return slots;
    }).sort((a, b) => a.score - b.score);

    const walkById = new Map(walkPaths.map((p, i) => [p.id, i]));
    const motorById = new Map(motorPaths.map((p, i) => [p.id, i]));

    const reservedWalkerSpawns: Array<{ x: number; z: number }> = [];
    walkers.forEach((w, i) => {
      if (w.initialized) {
        // Keep the same path across road/chunk reloads instead of teleporting everyone.
        const same = walkById.get(w.pathId);
        if (same !== undefined) {
          w.path = same;
          w.s = THREE.MathUtils.clamp(w.s, 2, Math.max(2, walkPaths[same].total - 2));
        } else {
          const prev = lifeRef.current.walkers[i];
          const [wx, wz] = prev && prev.x < 1e8 ? [prev.x, prev.z] : [px, pz];
          const near = closestPointOnPaths(walkPaths, wx, wz);
          if (near.distance > 38) {
            w.initialized = false;
            lifeRef.current.walkers[i].x = 1e9;
            lifeRef.current.walkers[i].z = 1e9;
            return;
          }
          w.path = near.index;
          w.pathId = walkPaths[near.index].id;
          w.s = THREE.MathUtils.clamp(near.s, 2, Math.max(2, walkPaths[near.index].total - 2));
        }
        return;
      }
      const desiredDistance = 16 + (i % 7) * 9;
      const pick = pedestrianPaths
        .map((candidate) => {
          const at = pointAt(candidate.p, candidate.s);
          const nx = -at.dz, nz = at.dx;
          const lateral = candidate.p.motorable ? candidate.p.width / 2 + w.lateral : (w.lateral > 0 ? 0.5 : -0.5);
          const x = at.x + nx * lateral, z = at.z + nz * lateral;
          const tooCloseToReserved = reservedWalkerSpawns.some((other) => Math.hypot(x - other.x, z - other.z) < 6.5);
          const tooCloseToExisting = lifeRef.current.walkers.some((other, j) =>
            j !== i && other.x < 1e8 && Math.hypot(x - other.x, z - other.z) < 6.5,
          );
          const blocked = collides ? collides(x, z, 0.45) : false;
          return {
            candidate,
            x,
            z,
            invalid: tooCloseToReserved || tooCloseToExisting || blocked,
            score: Math.abs(candidate.distance - desiredDistance) + hash01(i * 23.7 + candidate.s) * 4.5,
          };
        })
        .filter((slot) => !slot.invalid)
        .sort((a, b) => a.score - b.score)[0];
      if (!pick) {
        w.initialized = false;
        lifeRef.current.walkers[i].x = 1e9;
        lifeRef.current.walkers[i].z = 1e9;
        return;
      }
      w.path = pick.candidate.i;
      w.pathId = pick.candidate.p.id;
      w.initialized = true;
      w.s = pick.candidate.s;
      reservedWalkerSpawns.push({ x: pick.x, z: pick.z });
    });
    const reservedRoadSpawns: Array<{ x: number; z: number; vehicleIndex: number }> = [];
    const transitSpawnPaths = motorPaths.flatMap((p, i) => p.transitStops.flatMap((s) => {
      const at = pointAt(p, s);
      const distance = Math.hypot(at.x - px, at.z - pz);
      return distance >= 42 && distance < ACTIVE_RADIUS - 10
        ? [{ p, i, s, distance, x: at.x, z: at.z }]
        : [];
    }));
    vehicles.forEach((v, i) => {
      if (v.initialized) {
        const same = motorById.get(v.pathId);
        if (same !== undefined) {
          v.path = same;
          v.pathId = motorPaths[same].id;
          const p = motorPaths[same];
          if (p.oneway !== 0) v.dir = p.oneway;
          v.s = THREE.MathUtils.clamp(v.s, 4.2, Math.max(4.2, p.total - 4.2));
        } else {
          const prev = lifeRef.current.traffic[i];
          const [vx, vz] = Number.isFinite(v.x) && Number.isFinite(v.z)
            ? [v.x, v.z]
            : prev && prev.x < 1e8 ? [prev.x, prev.z] : [px, pz];
          const near = closestPointOnPaths(motorPaths, vx, vz);
          if (near.distance > 45) {
            v.initialized = false;
          } else {
          const np = motorPaths[near.index];
          v.path = near.index;
          v.pathId = np.id;
          if (np.oneway !== 0) v.dir = np.oneway;
          v.s = THREE.MathUtils.clamp(near.s, 4.2, Math.max(4.2, np.total - 4.2));
          v.x = vx;
          v.z = vz;
          }
        }
        if (v.initialized) return;
      }
      if (!roadPaths.length) {
        v.initialized = false;
        lifeRef.current.traffic[i].x = 1e9;
        lifeRef.current.traffic[i].z = 1e9;
        return;
      }
      const desiredDistance = 36 + (i % 6) * 13;
      const servesPassengers = v.type === 5 || v.type === 6 || v.type === 8;
      const stopRoadPaths = servesPassengers
        ? transitSpawnPaths
        : roadPaths;
      const spawnPaths = stopRoadPaths.length ? stopRoadPaths : roadPaths;
      const src = spawnPaths
        .map((candidate) => {
          const tooCloseToSpawned = vehicles.some((other, j) => {
            if (j === i) return false;
            const existing = lifeRef.current.traffic[j];
            if (!existing || existing.x > 1e8) return false;
            const minSpacing = Math.max(10, (v.length + other.length) * 0.5 + 3);
            return Math.hypot(candidate.x - existing.x, candidate.z - existing.z) < minSpacing;
          });
          const tooCloseToReserved = reservedRoadSpawns.some((reserved) => {
            const other = vehicles[reserved.vehicleIndex];
            const minSpacing = Math.max(10, (v.length + other.length) * 0.5 + 3);
            return Math.hypot(candidate.x - reserved.x, candidate.z - reserved.z) < minSpacing;
          });
          return {
            candidate,
            tooClose: tooCloseToSpawned || tooCloseToReserved,
            score: Math.abs(candidate.distance - desiredDistance) + hash01(i * 19.7 + candidate.s) * 0.1,
          };
        })
        .filter(({ tooClose }) => !tooClose)
        .sort((a, b) => a.score - b.score)[0]?.candidate;
      if (!src) {
        v.initialized = false;
        lifeRef.current.traffic[i].x = 1e9;
        lifeRef.current.traffic[i].z = 1e9;
        return;
      }
      v.path = src.i;
      v.pathId = src.p.id;
      v.initialized = true;
      const p = src.p;
      v.dir = p.oneway !== 0 ? p.oneway : (i % 2 ? 1 : -1);
      v.s = src.s;
      const spawn = pointAt(p, v.s);
      v.x = spawn.x;
      v.z = spawn.z;
      lifeRef.current.traffic[i].x = spawn.x;
      lifeRef.current.traffic[i].z = spawn.z;
      reservedRoadSpawns.push({ x: spawn.x, z: spawn.z, vehicleIndex: i });
      v.speed = p.speedLimit * 0.4;
    });
  }, [motorPaths, walkPaths, walkers, vehicles, lifeRef]);

  const bodyRef = useRef<THREE.InstancedMesh>(null);
  const headRef = useRef<THREE.InstancedMesh>(null);
  const legRef = useRef<THREE.InstancedMesh>(null);
  const armRef = useRef<THREE.InstancedMesh>(null);
  const vehicleRefs = useRef<Array<THREE.InstancedMesh | null>>([]);
  const dogBodyRef = useRef<THREE.InstancedMesh>(null);
  const dogHeadRef = useRef<THREE.InstancedMesh>(null);
  const dogTailRef = useRef<THREE.InstancedMesh>(null);
  const dogLegRef = useRef<THREE.InstancedMesh>(null);
  const cowBodyRef = useRef<THREE.InstancedMesh>(null);
  const cowHeadRef = useRef<THREE.InstancedMesh>(null);
  const cowMuzzleRef = useRef<THREE.InstancedMesh>(null);
  const cowEyeRef = useRef<THREE.InstancedMesh>(null);
  const cowEarRef = useRef<THREE.InstancedMesh>(null);
  const cowLegRef = useRef<THREE.InstancedMesh>(null);
  const cowSpotRef = useRef<THREE.InstancedMesh>(null);
  const cowHornRef = useRef<THREE.InstancedMesh>(null);
  const pigRef = useRef<THREE.InstancedMesh>(null);
  const pigHeadRef = useRef<THREE.InstancedMesh>(null);
  const pigWingRef = useRef<THREE.InstancedMesh>(null);
  const pigBeakRef = useRef<THREE.InstancedMesh>(null);
  const flyRef = useRef<THREE.InstancedMesh>(null);
  const flyWingRef = useRef<THREE.InstancedMesh>(null);
  const groupRef = useRef<THREE.Group>(null);
  const fadeMeshesRef = useRef<THREE.InstancedMesh[]>([]);
  const walkerSlotMap = useRef<Array<number | null>>(Array(MAX_GLB_WALKERS).fill(null));
  const lastNpcReactionCheck = useRef(0);
  const [floatingBubble, setFloatingBubble] = useState<ReturnType<typeof npcDialogueManager.getActiveBubble>>(null);

  useEffect(() => {
    const meshes: THREE.InstancedMesh[] = [];
    groupRef.current?.traverse((obj) => {
      const mesh = obj as THREE.InstancedMesh;
      if (!mesh.isInstancedMesh) return;
      meshes.push(mesh);
      const count = mesh.instanceMatrix.count;
      const existing = mesh.geometry.getAttribute(FADE_ATTR) as THREE.InstancedBufferAttribute | undefined;
      if (!existing || existing.count < count) {
        const arr = new Float32Array(count);
        arr.fill(1);
        mesh.geometry.setAttribute(FADE_ATTR, new THREE.InstancedBufferAttribute(arr, 1));
      }
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        m.alphaHash = false;
        m.transparent = false;
        m.onBeforeCompile = patchFadeShader;
        m.customProgramCacheKey = () => FADE_CACHE_KEY;
        m.needsUpdate = true;
      }
    });
    fadeMeshesRef.current = meshes;
  }, [motorPaths.length > 0]);

  const nearbyIntersections = useMemo(() => {
    const [px, pz] = playerLocalRef.current;
    return intersections
      .map((junction) => ({ junction, distance: Math.hypot(junction.x - px, junction.z - pz) }))
      .filter(({ distance }) => distance < 150)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 8)
      .map(({ junction }) => junction);
  }, [intersections]);

  const legGeo = useMemo(() => {
    const g = new THREE.BoxGeometry(0.13, 0.78, 0.15);
    g.translate(0, -0.39, 0);
    return g;
  }, []);
  const dummy = useMemo(() => {
    const o = new THREE.Object3D();
    o.rotation.order = 'YXZ';
    return o;
  }, []);

  useEffect(() => {
    const setColors = (mesh: THREE.InstancedMesh | null, colors: string[]) => {
      if (!mesh) return;
      colors.forEach((c, i) => mesh.setColorAt(i, new THREE.Color(c)));
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };
    setColors(bodyRef.current, walkers.map((_, i) => ['#7a4a3a', '#3a5a7a', '#8a6a4a', '#5d6e52', '#9a7a5a', '#6e3a4a', '#4a4a5e', '#a87a3a'][i % 8]));
    setColors(armRef.current, walkers.flatMap((_, i) => {
      const color = ['#7a4a3a', '#3a5a7a', '#8a6a4a', '#5d6e52', '#9a7a5a', '#6e3a4a', '#4a4a5e', '#a87a3a'][i % 8];
      return [color, color];
    }));
    setColors(headRef.current, walkers.map((_, i) => ['#b9855d', '#9a6a48', '#c49a72', '#8a5a3c'][i % 4]));
    setColors(dogBodyRef.current, dogs.map((_, i) => ['#9a7a52', '#5d4a38', '#c8b088', '#7a6a58'][i % 4]));
    setColors(cowBodyRef.current, cows.map((_, i) => (i % 2 ? '#a78b6d' : '#e8dfce')));
    setColors(pigRef.current, pigeons.map((p) => p.shade));
  }, [walkers, dogs, cows, pigeons]);

  useFrame((state, delta) => {
    syncLifeRefEntries(lifeRef.current.walkers, WALKERS);
    syncLifeRefEntries(lifeRef.current.traffic, VEHICLES);
    syncLifeRefEntries(lifeRef.current.dogs, DOGS);
    syncLifeRefEntries(lifeRef.current.cows, COWS);
    syncLifeRefEntries(lifeRef.current.birds, PIGEONS_GROUND);
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    if (transitNotice && t >= transitNotice.expires) setTransitNotice(null);
    if (!motorPaths.length) return;
    const currentPlayer = useGame.getState().playerPosition;
    const playerLocal = toLocal(currentPlayer[0], currentPlayer[1]);
    playerLocalRef.current = playerLocal;
    if (Math.hypot(playerLocal[0] - birdFlockCenter.current[0], playerLocal[1] - birdFlockCenter.current[1]) > 105) {
      birdFlockCenter.current = playerLocal;
    }
    const D = dummy;
    const hornRecent = performance.now() - gameEvents.hornPulseAt < 2500;
    const hideInstance = (mesh: THREE.InstancedMesh | null, index: number) => {
      if (!mesh) return;
      D.position.set(0, -100, 0);
      D.scale.setScalar(0.001);
      D.updateMatrix();
      mesh.setMatrixAt(index, D.matrix);
      setInstanceFade(mesh, index, 0);
    };
    const flushFades = () => {
      for (const mesh of fadeMeshesRef.current) {
        const attr = mesh.geometry.getAttribute(FADE_ATTR) as THREE.InstancedBufferAttribute | undefined;
        if (attr) attr.needsUpdate = true;
      }
    };

    // 1) Walkers (prefer real footways/pedestrian paths, dodge player & horn).
    //    GLB slots are assigned with hysteresis so characters keep their identity
    //    and GLB / instanced fallback crossfade smoothly via dithered opacity.
    for (let s = 0; s < MAX_GLB_WALKERS; s++) walkerGlbPoses[s].current.active = false;
    const walkerNearby = walkers.map((w) => {
      const p = walkPaths[w.path % walkPaths.length];
      const at = pointAt(p, w.s);
      const nx = -at.dz, nz = at.dx;
      const baseOffset = p.motorable ? p.width / 2 + w.lateral : (w.lateral > 0 ? 0.5 : -0.5);
      return Math.hypot(at.x + nx * baseOffset - playerLocal[0], at.z + nz * baseOffset - playerLocal[1]);
    });
    const slots = walkerSlotMap.current;
    const occupants = new Set<number>();
    for (let s = 0; s < glbWalkerLimit; s++) {
      const wi = slots[s];
      if (wi !== null && walkerNearby[wi] < GLB_WALKER_RADIUS + 10) occupants.add(wi);
      else if (wi !== null) {
        slots[s] = null;
        walkerGlbPoses[s].current.active = false;
        walkerGlbPoses[s].current.fade = 0;
        walkerGlbPoses[s].current.blend = 0;
      }
    }
    const waiting = walkerNearby
      .map((d, wi) => ({ d, wi }))
      .filter(({ d, wi }) => d < GLB_WALKER_RADIUS && !occupants.has(wi))
      .sort((a, b) => a.d - b.d);
    let c = 0;
    for (let s = 0; s < glbWalkerLimit && c < waiting.length; s++) {
      if (slots[s] === null) {
        slots[s] = waiting[c++].wi;
        occupants.add(slots[s]!);
      }
    }
    const walkerSlotFor = new Map<number, number>();
    slots.forEach((wi, s) => { if (wi !== null) walkerSlotFor.set(wi, s); });

    walkers.forEach((w, i) => {
      if (!w.initialized && walkPaths.length > 0) {
        // Dynamically spawn/recycle pedestrians onto nearby streets around the player's current location
        const startIdx = (i * 7) % walkPaths.length;
        for (let step = 0; step < Math.min(walkPaths.length, 16); step++) {
          const pIdx = (startIdx + step) % walkPaths.length;
          const cand = walkPaths[pIdx];
          if (cand.total < 14) continue;
          const s = THREE.MathUtils.clamp(cand.total * hash01(i * 19.3 + step * 7.1 + t * 0.01), 2, Math.max(2, cand.total - 2));
          const at = pointAt(cand, s);
          const nx = -at.dz, nz = at.dx;
          const baseOffset = cand.motorable ? cand.width / 2 + w.lateral : (w.lateral > 0 ? 0.5 : -0.5);
          const rx = at.x + nx * baseOffset, rz = at.z + nz * baseOffset;
          const dist = Math.hypot(rx - playerLocal[0], rz - playerLocal[1]);
          if (dist >= 22 && dist <= ACTIVE_RADIUS - 16 && (!collides || !collides(rx, rz, 0.45))) {
            const tooClose = lifeRef.current.walkers.some((other, j) => j !== i && other.x < 1e8 && Math.hypot(rx - other.x, rz - other.z) < 5.5);
            if (!tooClose) {
              w.path = pIdx;
              w.pathId = cand.id;
              w.s = s;
              w.dodge = 0;
              w.initialized = true;
              break;
            }
          }
        }
      }
      if (!w.initialized || !walkPaths.length) {
        lifeRef.current.walkers[i].x = 1e9;
        lifeRef.current.walkers[i].z = 1e9;
        const slot = walkerSlotFor.get(i);
        if (slot !== undefined) {
          walkerGlbPoses[slot].current.active = false;
          walkerGlbPoses[slot].current.fade = 0;
        }
        hideInstance(bodyRef.current, i);
        hideInstance(headRef.current, i);
        for (let side = 0; side < 2; side++) {
          hideInstance(legRef.current, i * 2 + side);
          hideInstance(armRef.current, i * 2 + side);
        }
        return;
      }
      const path = walkPaths[w.path % walkPaths.length];
      w.s += w.speed * w.dir * dt;
      if (w.s > path.total - 2) { w.s = path.total - 2; w.dir = -1; }
      if (w.s < 2) { w.s = 2; w.dir = 1; }
      const at = pointAt(path, w.s);
      const nx = -at.dz, nz = at.dx;
      const baseOffset = path.motorable ? path.width / 2 + w.lateral : (w.lateral > 0 ? 0.5 : -0.5);
      const baseX = at.x + nx * baseOffset, baseZ = at.z + nz * baseOffset;
      const playerDx = baseX - playerLocal[0], playerDz = baseZ - playerLocal[1];
      const playerDistance = Math.hypot(playerDx, playerDz);

      const distFade = distanceFade(playerDistance, ACTIVE_RADIUS - 14, 14);
      const slotIdx = walkerSlotFor.get(i);
      const pose = slotIdx !== undefined ? walkerGlbPoses[slotIdx].current : null;
      if (distFade < 0.02) {
        w.initialized = false; // Recycle out-of-range walkers so NPCs appear everywhere the player rides
        lifeRef.current.walkers[i].x = 1e9; lifeRef.current.walkers[i].z = 1e9;
        if (pose) { pose.active = false; pose.fade = 0; pose.blend = 0; }
        hideInstance(bodyRef.current, i);
        hideInstance(headRef.current, i);
        for (let side = 0; side < 2; side++) {
          hideInstance(legRef.current, i * 2 + side);
          hideInstance(armRef.current, i * 2 + side);
        }
        return;
      }

      const dodgeRadius = hornRecent ? 13 : 6.5;
      let dodgeTarget = 0;
      if (playerDistance < dodgeRadius) {
        const playerSide = (playerLocal[0] - baseX) * nx + (playerLocal[1] - baseZ) * nz;
        const awaySide = playerSide >= 0 ? -1 : 1;
        dodgeTarget = awaySide * THREE.MathUtils.clamp((dodgeRadius - playerDistance) * (hornRecent ? 0.55 : 0.7), 0, 3.8);
      }
      w.dodge = THREE.MathUtils.damp(w.dodge, dodgeTarget, 3.8, dt);
      let wx = baseX + nx * w.dodge, wz = baseZ + nz * w.dodge;
      // Keep walkers outside building footprints when dodging or on narrow lanes.
      if (collides && collides(wx, wz, 0.45)) {
        if (!collides(baseX, baseZ, 0.45)) { wx = baseX; wz = baseZ; }
        else if (!collides(at.x, at.z, 0.45)) { wx = at.x; wz = at.z; }
        else {
          lifeRef.current.walkers[i].x = 1e9; lifeRef.current.walkers[i].z = 1e9;
          if (pose) { pose.active = false; pose.fade = 0; }
          hideInstance(bodyRef.current, i);
          hideInstance(headRef.current, i);
          for (let side = 0; side < 2; side++) {
            hideInstance(legRef.current, i * 2 + side);
            hideInstance(armRef.current, i * 2 + side);
          }
          return;
        }
      }
      const targetYaw = Math.atan2(at.dx * w.dir, at.dz * w.dir);
      w.yaw = Number.isFinite(w.yaw) ? dampAngle(w.yaw, targetYaw, 10, dt) : targetYaw;
      const yaw = w.yaw;
      const gy = groundY(wx, wz);
      if (distFade > 0.35) { lifeRef.current.walkers[i].x = wx; lifeRef.current.walkers[i].z = wz; }
      else { lifeRef.current.walkers[i].x = 1e9; lifeRef.current.walkers[i].z = 1e9; }

      const glbWanted = slotIdx !== undefined && slotIdx < glbWalkerLimit && walkerGlbLoaded[slotIdx].current && playerDistance < GLB_WALKER_RADIUS;
      if (pose) {
        pose.blend = THREE.MathUtils.damp(pose.blend, glbWanted ? 1 : 0, 8, dt);
        pose.active = true;
        pose.fade = distFade * pose.blend;
        pose.x = wx; pose.y = gy; pose.z = wz;
        pose.yaw = yaw; pose.speed = w.speed;
      }
      const instFade = distFade * (1 - (pose?.blend ?? 0));
      if (instFade < 0.02) {
        hideInstance(bodyRef.current, i);
        hideInstance(headRef.current, i);
        for (let side = 0; side < 2; side++) {
          hideInstance(legRef.current, i * 2 + side);
          hideInstance(armRef.current, i * 2 + side);
        }
        return;
      }

      setInstanceFade(bodyRef.current, i, instFade);
      setInstanceFade(headRef.current, i, instFade);
      for (let side = 0; side < 2; side++) {
        setInstanceFade(legRef.current, i * 2 + side, instFade);
        setInstanceFade(armRef.current, i * 2 + side, instFade);
      }
      const bob = Math.abs(Math.sin(t * 5.2 * w.speed + w.phase)) * 0.05;
      if (bodyRef.current) { D.position.set(wx, gy + 1.05 * w.h + bob, wz); D.rotation.set(0, yaw, 0); D.scale.setScalar(w.h); D.updateMatrix(); bodyRef.current.setMatrixAt(i, D.matrix); }
      if (headRef.current) { D.position.set(wx, gy + 1.58 * w.h + bob, wz); D.rotation.set(0, yaw, 0); D.scale.setScalar(w.h); D.updateMatrix(); headRef.current.setMatrixAt(i, D.matrix); }
      if (legRef.current) {
        const swing = Math.sin(t * 5.2 * w.speed + w.phase) * 0.55;
        for (let side = 0; side < 2; side++) {
          const sgn = side === 0 ? -1 : 1;
          const lx = wx + Math.cos(yaw) * 0.11 * sgn, lz = wz - Math.sin(yaw) * 0.11 * sgn;
          D.position.set(lx, gy + 0.82 * w.h, lz); D.rotation.set(swing * sgn, yaw, 0); D.scale.setScalar(w.h); D.updateMatrix();
          legRef.current.setMatrixAt(i * 2 + side, D.matrix);
        }
        if (armRef.current) for (let side = 0; side < 2; side++) {
          const sgn = side === 0 ? -1 : 1;
          D.position.set(wx + Math.cos(yaw) * 0.22 * sgn, gy + 1.24 * w.h + bob, wz - Math.sin(yaw) * 0.22 * sgn);
          D.rotation.set(0, yaw, -swing * sgn * 0.52); D.scale.setScalar(w.h); D.updateMatrix();
          armRef.current.setMatrixAt(i * 2 + side, D.matrix);
        }
      }
    });
    if (bodyRef.current) bodyRef.current.instanceMatrix.needsUpdate = true;
    if (headRef.current) headRef.current.instanceMatrix.needsUpdate = true;
    if (legRef.current) legRef.current.instanceMatrix.needsUpdate = true;
    if (armRef.current) armRef.current.instanceMatrix.needsUpdate = true;

    // Reactive NPC dialogue triggers (~4 Hz, independent of movement AI)
    if (t - lastNpcReactionCheck.current > 0.25) {
      lastNpcReactionCheck.current = t;
      const nowSec = performance.now() / 1000;
      const gs = useGame.getState();
      if (!gs.paused && !gs.photoMode) {
        const playerSpeedKmh = gs.speed;
        const doingWheelie = gs.wheelie > 0.35;
        let closestIdx = -1;
        let closestDist = 11.5;
        let closestX = 0;
        let closestZ = 0;
        for (let wi = 0; wi < lifeRef.current.walkers.length; wi++) {
          const wk = lifeRef.current.walkers[wi];
          if (wk.x > 1e8) continue;
          const d = Math.hypot(wk.x - playerLocal[0], wk.z - playerLocal[1]);
          if (d < closestDist) {
            closestDist = d;
            closestIdx = wi;
            closestX = wk.x;
            closestZ = wk.z;
          }
        }
        if (closestIdx >= 0) {
          const glbVariant = PEDESTRIAN_GLB_VARIANTS[closestIdx % PEDESTRIAN_GLB_VARIANTS.length];
          const npcType: NpcType =
            glbVariant.includes('traffic_police') ? 'traffic_police'
              : glbVariant.includes('monk') ? 'monk'
                : glbVariant.includes('shopkeeper') ? 'shopkeeper'
                  : glbVariant.includes('vendor') ? 'street_vendor'
                    : glbVariant.includes('tourist') ? 'tourist'
                      : glbVariant.includes('student') ? 'student'
                        : glbVariant.includes('elder') ? 'elderly_resident'
                          : 'pedestrian';
          let trig: 'too_fast' | 'too_close' | 'horn' | 'wheelie' | 'approach' | null = null;
          if (!gs.onFoot && playerSpeedKmh > 30 && closestDist < 8.5) trig = 'too_fast';
          else if (!gs.onFoot && closestDist < 3.6 && playerSpeedKmh > 4) trig = 'too_close';
          else if (hornRecent && closestDist < 9.5) trig = 'horn';
          else if (!gs.onFoot && doingWheelie && closestDist < 10.5) trig = 'wheelie';
          else if (playerSpeedKmh < 8 && closestDist < 5.0) trig = 'approach';
          if (trig) {
            const spawned = npcDialogueManager.trigger({
              nowSec,
              npcKey: `walker-${closestIdx}`,
              trigger: trig,
              npcTypes: trig === 'approach' ? [npcType, 'pedestrian'] : [npcType, 'pedestrian', 'traffic_police', 'monk'],
              worldX: closestX,
              worldZ: closestZ,
            });
            if (spawned) gs.setNpcBubble(spawned);
          }
        }
      }
      const active = npcDialogueManager.getActiveBubble(nowSec);
      if (active !== gs.npcBubble) gs.setNpcBubble(active);
      setFloatingBubble(active);
    }

    // 2) Traffic on motorable OSM roads (each vehicle keeps its own type-matched GLB slot).
    vehicles.forEach((v, i) => {
      if (!v.initialized) {
        lifeRef.current.traffic[i].x = 1e9;
        lifeRef.current.traffic[i].z = 1e9;
        vehicleGlbPoses[i].current.active = false;
        vehicleGlbPoses[i].current.fade = 0;
        vehicleGlbPoses[i].current.blend = 0;
        hideInstance(vehicleRefs.current[v.type], v.slot);
        return;
      }
      let path = motorPaths[v.path % motorPaths.length];
      let at = pointAt(path, v.s);
      const laneSide = v.dir > 0 ? -1 : 1; // Nepal drives on the left.
      const lane = Math.min(path.width * 0.23, 1.55);
      let x = at.x - at.dz * lane * laneSide;
      let z = at.z + at.dx * lane * laneSide;
      v.x = x;
      v.z = z;
      const fx = at.dx * v.dir, fz = at.dz * v.dir;

      let leaderGap = Infinity;
      let leaderSpeed = path.speedLimit * v.cruiseFactor;
      for (let j = 0; j < vehicles.length; j++) {
        if (j === i) continue;
        const other = vehicles[j];
        if (other.path === v.path && other.dir === v.dir) {
          const gap = (other.s - v.s) * v.dir - (other.length + v.length) * 0.5;
          if (gap > 0 && gap < leaderGap) {
            leaderGap = gap; leaderSpeed = other.speed;
          }
          continue;
        }
        // Cross-road / junction proximity avoidance so vehicles do not ghost through each other
        const oxRec = lifeRef.current.traffic[j];
        if (!oxRec || oxRec.x > 1e8) continue;
        const odx = oxRec.x - x, odz = oxRec.z - z;
        const ahead = odx * fx + odz * fz;
        const lateral = Math.abs(odx * -fz + odz * fx);
        if (ahead > 0 && ahead < 11 && lateral < 2.2) {
          const gap = Math.max(0, ahead - (other.length + v.length) * 0.5 - 0.6);
          if (gap < leaderGap) { leaderGap = gap; leaderSpeed = Math.min(other.speed, 1.5); }
        }
      }

      // Yield gently to pedestrians or player standing directly ahead in the lane.
      let hazardGap = Infinity;
      {
        const pdx = playerLocal[0] - x, pdz = playerLocal[1] - z;
        const ahead = pdx * fx + pdz * fz;
        const lateral = Math.abs(pdx * -fz + pdz * fx);
        if (ahead > 0 && ahead < 16 && lateral < 1.9) {
          hazardGap = Math.min(hazardGap, Math.max(0, ahead - v.length * 0.5 - 1.6));
        }
        for (let wi = 0; wi < lifeRef.current.walkers.length; wi++) {
          const wk = lifeRef.current.walkers[wi];
          if (wk.x > 1e8) continue;
          const wdx = wk.x - x, wdz = wk.z - z;
          const wa = wdx * fx + wdz * fz;
          const wl = Math.abs(wdx * -fz + wdz * fx);
          if (wa > 0 && wa < 11 && wl < 1.6) {
            hazardGap = Math.min(hazardGap, Math.max(0, wa - v.length * 0.5 - 1.2));
          }
        }
      }

      // Only stop at red lights when the junction genuinely carries an OSM signal tag.
      let signalGap = Infinity;
      const junction = v.dir > 0 ? path.endJunction : path.startJunction;
      const endpointDistance = v.dir > 0 ? path.total - v.s : v.s;
      if (junction && junction.hasOsmSignal && endpointDistance > 0) {
        const signalTime = (t + junction.phase) % 32;
        if (signalTime >= 18) signalGap = Math.max(0, endpointDistance - 5.2 - v.length * 0.5);
      }

      const servesPassengers = v.type === 5 || v.type === 6 || v.type === 8;
      if (servesPassengers && v.serviceStopPathId !== path.id) {
        v.serviceStopPathId = path.id;
        v.serviceStopS = Number.NaN;
        v.dwellRemaining = 0;
      }
      if (servesPassengers && !Number.isFinite(v.serviceStopS)) {
        const notJustServed = (stop: number) =>
          v.lastServiceStopPathId !== path.id || Math.abs(stop - v.lastServiceStopS) > 1;
        const nextStop = path.transitStops.find((stop) => (stop - v.s) * v.dir > 10 && notJustServed(stop))
          ?? path.transitStops.find((stop) => Math.abs(stop - v.s) <= 8 && notJustServed(stop));
        if (nextStop !== undefined) v.serviceStopS = nextStop;
      }
      let serviceStopGap = Infinity;
      if (servesPassengers && Number.isFinite(v.serviceStopS)) {
        serviceStopGap = (v.serviceStopS - v.s) * v.dir - v.length * 0.5;
        if (serviceStopGap <= 2.4 && serviceStopGap >= -v.length && v.dwellRemaining <= 0) {
          v.s = v.serviceStopS;
          v.speed = 0;
          v.lastServiceStopPathId = path.id;
          v.lastServiceStopS = v.serviceStopS;
          const alighting = Math.min(v.passengers, Math.floor(hash01(i * 37 + v.serviceStopS) * 3));
          const boarding = Math.min(8 - (v.passengers - alighting), 1 + Math.floor(hash01(i * 71 + v.serviceStopS) * 3));
          v.passengers += boarding - alighting;
          v.dwellRemaining = 3.2;
          const message = `${v.type === 8 ? 'Tempo' : 'Bus'} · ${boarding} boarded · ${alighting} got off · ${v.passengers} aboard`;
          const stopPoint = pointAt(path, v.s);
          servedTransitStops.current.set(
            `${Math.round(stopPoint.x / 4)}:${Math.round(stopPoint.z / 4)}`,
            t + 6.4,
          );
          if (Math.hypot(stopPoint.x - playerLocal[0], stopPoint.z - playerLocal[1]) < 160) {
            setTransitNotice({ x: stopPoint.x, z: stopPoint.z, message, expires: t + 3.8 });
          }
        }
      }

      const cruise = path.speedLimit * v.cruiseFactor;
      const obstacleGap = Math.min(leaderGap, signalGap, hazardGap, serviceStopGap);
      // Hard bumper-to-bumper guard: if already overlapping/very close to another vehicle ahead, freeze immediately.
      let targetSpeed = cruise;
      if (v.dwellRemaining > 0) {
        v.dwellRemaining = Math.max(0, v.dwellRemaining - dt);
        targetSpeed = 0;
        if (v.dwellRemaining === 0) v.serviceStopS = Number.NaN;
      } else if (obstacleGap <= 0.65) {
        targetSpeed = 0;
        v.speed = Math.min(v.speed, 0);
      } else if (obstacleGap < 100) {
        const closing = Math.max(0, v.speed - (leaderGap <= Math.min(signalGap, hazardGap) ? leaderSpeed : 0));
        const desiredGap = 2.6 + v.length * 0.5 + v.speed * 0.85 + (v.speed * closing) / 5.8;
        targetSpeed *= THREE.MathUtils.clamp((obstacleGap - 0.55) / Math.max(1, desiredGap), 0, 1);
      }
      v.speed = THREE.MathUtils.damp(v.speed, targetSpeed, targetSpeed < v.speed ? 4.2 : 1.25, dt);
      v.s += v.speed * v.dir * dt;

      const reachedEnd = v.dir > 0 && v.s >= path.total - 3.4;
      const reachedStart = v.dir < 0 && v.s <= 3.4;
      if (reachedEnd || reachedStart) {
        const links = reachedEnd ? path.endLinks : path.startLinks;
        const incoming = pointAt(path, reachedEnd ? path.total : 0);
        const ix = incoming.dx * v.dir, iz = incoming.dz * v.dir;
        const candidates = links.filter((link) => {
          const next = motorPaths[link.pathIndex];
          const nextDir = link.atStart ? 1 : -1;
          if (next.oneway !== 0 && next.oneway !== nextDir) return false;
          return link.pathIndex !== v.path || links.length === 1;
        });
        let best: EndpointLink | null = null, bestScore = -Infinity;
        for (const link of candidates) {
          const next = motorPaths[link.pathIndex];
          const out = pointAt(next, link.atStart ? 0 : next.total);
          const ox = out.dx * (link.atStart ? 1 : -1), oz = out.dz * (link.atStart ? 1 : -1);
          const score = ix * ox + iz * oz + hash01(i * 17 + link.pathIndex) * 0.15;
          if (score > bestScore) { bestScore = score; best = link; }
        }
        if (best && bestScore > -0.4) {
          v.path = best.pathIndex;
          v.pathId = motorPaths[v.path].id;
          path = motorPaths[v.path];
          v.dir = best.atStart ? 1 : -1;
          // Place cleanly past the junction margin so vehicles do not oscillate across endpoints.
          const margin = Math.min(4.0, path.total * 0.25);
          v.s = best.atStart ? margin : Math.max(margin, path.total - margin);
        } else {
          v.s = reachedEnd ? Math.max(4.2, path.total - 4.2) : 4.2;
          if (path.oneway === 0) v.dir *= -1;
          else v.s = path.oneway > 0 ? 4.2 : Math.max(4.2, path.total - 4.2);
        }
      }

      at = pointAt(path, v.s);
      x = at.x - at.dz * lane * (v.dir > 0 ? -1 : 1);
      z = at.z + at.dx * lane * (v.dir > 0 ? -1 : 1);
      v.x = x;
      v.z = z;
      const toPlayer = Math.hypot(x - playerLocal[0], z - playerLocal[1]);
      const distFade = distanceFade(toPlayer, ACTIVE_RADIUS - 14, 14);
      const pose = vehicleGlbPoses[i].current;
      const mesh = vehicleRefs.current[v.type];
      if (distFade < 0.02) {
        lifeRef.current.traffic[i].x = 1e9; lifeRef.current.traffic[i].z = 1e9;
        pose.active = false; pose.fade = 0; pose.blend = 0;
        hideInstance(mesh, v.slot);
        return;
      }
      const targetYaw = Math.atan2(at.dx * v.dir, at.dz * v.dir);
      v.yaw = Number.isFinite(v.yaw) ? dampAngle(v.yaw, targetYaw, 8, dt) : targetYaw;
      const yaw = v.yaw;
      const gy = groundY(x, z);
      if (distFade > 0.35) { lifeRef.current.traffic[i].x = x; lifeRef.current.traffic[i].z = z; }
      else { lifeRef.current.traffic[i].x = 1e9; lifeRef.current.traffic[i].z = 1e9; }

      const useGlb = glbVehicleSet.has(i) && vehicleGlbLoaded[i].current && toPlayer < GLB_VEHICLE_RADIUS;
      pose.blend = THREE.MathUtils.damp(pose.blend, useGlb ? 1 : 0, 8, dt);
      pose.active = true;
      pose.fade = distFade * pose.blend;
      pose.x = x; pose.y = gy + 0.075; pose.z = z;
      pose.yaw = yaw; pose.speed = v.speed;
      const instFade = distFade * (1 - pose.blend);
      if (instFade < 0.02) {
        hideInstance(mesh, v.slot);
      } else if (mesh) {
        setInstanceFade(mesh, v.slot, instFade);
        D.position.set(x, gy + 0.075, z); D.rotation.set(0, yaw, 0); D.scale.setScalar(1); D.updateMatrix();
        mesh.setMatrixAt(v.slot, D.matrix);
      }
    });
    vehicleRefs.current.forEach((mesh) => { if (mesh) mesh.instanceMatrix.needsUpdate = true; });

    // 3) Dogs (safe spawn off roads/buildings/steep hills; fade out before relocating)
    const hideDog = (i: number) => {
      dogGlbPoses[i].current.active = false;
      dogGlbPoses[i].current.fade = 0;
      hideInstance(dogBodyRef.current, i);
      hideInstance(dogHeadRef.current, i);
      hideInstance(dogTailRef.current, i);
      if (dogLegRef.current) for (let k = 0; k < 4; k++) hideInstance(dogLegRef.current, i * 4 + k);
      lifeRef.current.dogs[i].x = 1e9; lifeRef.current.dogs[i].z = 1e9;
    };
    dogs.forEach((d, i) => {
      const distFromPlayer = Math.hypot(d.x - playerLocal[0], d.z - playerLocal[1]);
      if (!d.spawned) {
        if (t < d.retryAt) { hideDog(i); return; }
        const avoid = [
          ...dogs.filter((_, j) => j !== i && oVisible(dogs[j])).map((o) => ({ x: o.x, z: o.z, minD: 5.5 })),
          ...cows.filter(oVisible).map((o) => ({ x: o.x, z: o.z, minD: 5.0 })),
        ];
        const spot = findSafeAnimalSpot(playerLocal[0], playerLocal[1], motorPaths, groundY, collides, 12, 36, 0.8, i * 19.3 + d.respawns * 7.31, avoid);
        d.respawns++;
        if (spot.ok) {
          d.x = spot.x; d.z = spot.z;
          d.tx = spot.x; d.tz = spot.z;
          d.pause = 0.8 + hash01(i * 5.1) * 2.2;
          d.moving = false; d.retiring = false; d.spawned = true; d.retryAt = 0; d.fade = 0.001;
        } else {
          d.retryAt = t + 2;
          hideDog(i);
          return;
        }
      } else if (distFromPlayer > 82 || (collides && collides(d.x, d.z, 0.55)) || isOnMotorRoad(motorPaths, d.x, d.z, 0.5)) {
        d.retiring = true;
      }
      if (d.retiring) {
        d.fade = THREE.MathUtils.damp(d.fade, 0, 6, dt);
        if (d.fade < 0.02) {
          d.spawned = false; d.retiring = false;
          hideDog(i);
          return;
        }
      } else {
        d.fade = THREE.MathUtils.damp(d.fade, 1, 5, dt);
      }
      const playerDistance = Math.hypot(d.x - playerLocal[0], d.z - playerLocal[1]);
      const alpha = d.fade * distanceFade(playerDistance, 70, 12);
      if (alpha < 0.02) { hideDog(i); return; }

      if (!d.retiring) {
        if (playerDistance < (hornRecent ? 12 : 6.5) && playerDistance > 0.05) {
          const awayX = (d.x - playerLocal[0]) / playerDistance;
          const awayZ = (d.z - playerLocal[1]) / playerDistance;
          d.tx = d.x + awayX * 9;
          d.tz = d.z + awayZ * 9;
          d.pause = 0;
        }
        if (d.pause > 0) {
          d.pause -= dt;
          d.moving = false;
        } else {
          const dx = d.tx - d.x, dz = d.tz - d.z, dist = Math.hypot(dx, dz);
          if (dist < 1.4) {
            const next = findSafeAnimalSpot(d.x, d.z, motorPaths, groundY, collides, 4, 14, 0.75, t * 0.37 + i * 9.7);
            d.pause = 1.6 + hash01(t * 0.37 + i * 9) * 3.5;
            d.tx = next.ok ? next.x : d.x;
            d.tz = next.ok ? next.z : d.z;
            d.moving = false;
          } else {
            const speed = playerDistance < 10 ? 3.2 : 1.0;
            const prevX = d.x, prevZ = d.z;
            let nx = d.x + (dx / dist) * speed * dt;
            let nz = d.z + (dz / dist) * speed * dt;
            const [px2, pz2] = keepOffMotorRoads(motorPaths, nx, nz);
            const pushDist = Math.hypot(px2 - nx, pz2 - nz);
            nx = THREE.MathUtils.damp(nx, px2, 9, dt);
            nz = THREE.MathUtils.damp(nz, pz2, 9, dt);
            const blocked = (collides && collides(nx, nz, 0.6)) || groundSlopeAt(groundY, nx, nz) > 0.4 || pushDist > speed * dt * 1.5;
            if (blocked) {
              const next = findSafeAnimalSpot(d.x, d.z, motorPaths, groundY, collides, 4, 14, 0.75, t * 0.73 + i * 11.1);
              d.tx = next.ok ? next.x : d.x;
              d.tz = next.ok ? next.z : d.z;
              d.pause = 1.2 + hash01(t + i * 3) * 2.0;
              d.moving = false;
            } else {
              d.x = nx; d.z = nz;
              d.yaw = dampAngle(d.yaw, Math.atan2(nx - prevX, nz - prevZ), 6.5, dt);
              d.moving = true;
            }
          }
        }
      }
      const gy = groundY(d.x, d.z);
      if (alpha > 0.5) { lifeRef.current.dogs[i].x = d.x; lifeRef.current.dogs[i].z = d.z; }
      else { lifeRef.current.dogs[i].x = 1e9; lifeRef.current.dogs[i].z = 1e9; }

      const pose = dogGlbPoses[i].current;
      const useGlb = !lowPower && dogGlbLoaded[i].current && playerDistance < GLB_WALKER_RADIUS;
      pose.blend = THREE.MathUtils.damp(pose.blend, useGlb ? 1 : 0, 8, dt);
      pose.active = true;
      pose.fade = alpha * pose.blend;
      pose.x = d.x; pose.y = gy; pose.z = d.z;
      pose.yaw = d.yaw; pose.speed = d.moving ? 1 : 0;
      const instFade = alpha * (1 - pose.blend);
      if (instFade < 0.02) {
        hideInstance(dogBodyRef.current, i);
        hideInstance(dogHeadRef.current, i);
        hideInstance(dogTailRef.current, i);
        if (dogLegRef.current) for (let k = 0; k < 4; k++) hideInstance(dogLegRef.current, i * 4 + k);
        return;
      }
      setInstanceFade(dogBodyRef.current, i, instFade);
      setInstanceFade(dogHeadRef.current, i, instFade);
      setInstanceFade(dogTailRef.current, i, instFade);
      for (let k = 0; k < 4; k++) setInstanceFade(dogLegRef.current, i * 4 + k, instFade);

      const sniff = d.pause > 0 ? 0.5 : 0;
      if (dogBodyRef.current) { D.position.set(d.x, gy + 0.43, d.z); D.rotation.set(0, d.yaw, 0); D.scale.set(0.37, 0.27, 0.68); D.updateMatrix(); dogBodyRef.current.setMatrixAt(i, D.matrix); }
      if (dogHeadRef.current) { D.position.set(d.x + Math.sin(d.yaw) * 0.42, gy + 0.5 - sniff * 0.18, d.z + Math.cos(d.yaw) * 0.42); D.rotation.set(sniff, d.yaw, 0); D.scale.set(0.23, 0.22, 0.27); D.updateMatrix(); dogHeadRef.current.setMatrixAt(i, D.matrix); }
      if (dogTailRef.current) { D.position.set(d.x - Math.sin(d.yaw) * 0.38, gy + 0.55, d.z - Math.cos(d.yaw) * 0.38); D.rotation.set(0, d.yaw + Math.sin(t * 9 + d.phase) * 0.5, 0.8); D.scale.setScalar(1); D.updateMatrix(); dogTailRef.current.setMatrixAt(i, D.matrix); }
      if (dogLegRef.current) {
        const fx = Math.sin(d.yaw), fz = Math.cos(d.yaw), rx = Math.cos(d.yaw), rz = -Math.sin(d.yaw);
        [[-0.12, 0.2], [0.12, 0.2], [-0.12, -0.22], [0.12, -0.22]].forEach(([sx, sz], k) => {
          D.position.set(d.x + rx * sx + fx * sz, gy + 0.14, d.z + rz * sx + fz * sz); D.rotation.set(0, d.yaw, 0); D.scale.set(1, 0.7, 1); D.updateMatrix();
          dogLegRef.current!.setMatrixAt(i * 4 + k, D.matrix);
        });
      }
    });
    if (dogBodyRef.current) dogBodyRef.current.instanceMatrix.needsUpdate = true;
    if (dogHeadRef.current) dogHeadRef.current.instanceMatrix.needsUpdate = true;
    if (dogTailRef.current) dogTailRef.current.instanceMatrix.needsUpdate = true;
    if (dogLegRef.current) dogLegRef.current.instanceMatrix.needsUpdate = true;

    // 4) Cows (safe spawn off roads/buildings/steep hills; fade out before relocating)
    const hideCow = (i: number) => {
      cowGlbPoses[i].current.active = false;
      cowGlbPoses[i].current.fade = 0;
      for (const ref of [cowBodyRef, cowHeadRef, cowMuzzleRef]) hideInstance(ref.current, i);
      for (let k = 0; k < 2; k++) {
        hideInstance(cowEyeRef.current, i * 2 + k);
        hideInstance(cowEarRef.current, i * 2 + k);
        hideInstance(cowHornRef.current, i * 2 + k);
      }
      for (let k = 0; k < 4; k++) {
        hideInstance(cowLegRef.current, i * 4 + k);
        hideInstance(cowSpotRef.current, i * 4 + k);
      }
      lifeRef.current.cows[i].x = 1e9; lifeRef.current.cows[i].z = 1e9;
    };
    cows.forEach((c, i) => {
      const distFromPlayer = Math.hypot(c.x - playerLocal[0], c.z - playerLocal[1]);
      if (!c.spawned) {
        if (t < c.retryAt) { hideCow(i); return; }
        const avoid = [
          ...cows.filter((_, j) => j !== i && oVisible(cows[j])).map((o) => ({ x: o.x, z: o.z, minD: 8.0 })),
          ...dogs.filter(oVisible).map((o) => ({ x: o.x, z: o.z, minD: 5.0 })),
        ];
        const spot = findSafeAnimalSpot(playerLocal[0], playerLocal[1], motorPaths, groundY, collides, 16, 40, 1.25, i * 29.7 + c.respawns * 11.3 + 3, avoid);
        c.respawns++;
        if (spot.ok) {
          c.x = spot.x; c.z = spot.z;
          c.tx = spot.x; c.tz = spot.z;
          c.pause = 1.2 + hash01(i * 7.3) * 2.5;
          c.moving = false; c.retiring = false; c.spawned = true; c.retryAt = 0; c.fade = 0.001;
        } else {
          c.retryAt = t + 2;
          hideCow(i);
          return;
        }
      } else if (distFromPlayer > 82 || (collides && collides(c.x, c.z, 0.95)) || isOnMotorRoad(motorPaths, c.x, c.z, 0.6)) {
        c.retiring = true;
      }
      if (c.retiring) {
        c.fade = THREE.MathUtils.damp(c.fade, 0, 6, dt);
        if (c.fade < 0.02) {
          c.spawned = false; c.retiring = false;
          hideCow(i);
          return;
        }
      } else {
        c.fade = THREE.MathUtils.damp(c.fade, 1, 5, dt);
      }
      const pd = Math.hypot(c.x - playerLocal[0], c.z - playerLocal[1]);
      const alpha = c.fade * distanceFade(pd, 70, 12);
      if (alpha < 0.02) { hideCow(i); return; }

      if (!c.retiring) {
        if (pd < (hornRecent ? 13 : 8) && pd > 0.05) {
          c.tx = c.x + ((c.x - playerLocal[0]) / pd) * 10;
          c.tz = c.z + ((c.z - playerLocal[1]) / pd) * 10;
          c.pause = 0;
        }
        if (c.pause > 0) {
          c.pause -= dt;
          c.moving = false;
        } else {
          const dx = c.tx - c.x, dz = c.tz - c.z, dist = Math.hypot(dx, dz);
          if (dist < 1.4) {
            const next = findSafeAnimalSpot(c.x, c.z, motorPaths, groundY, collides, 4, 15, 1.15, t * 0.41 + i * 12.7);
            c.pause = 2.0 + hash01(t + i * 4) * 3.5;
            c.tx = next.ok ? next.x : c.x;
            c.tz = next.ok ? next.z : c.z;
            c.moving = false;
          } else {
            const speed = pd < 14 ? 1.8 : 0.52;
            const prevX = c.x, prevZ = c.z;
            let nx = c.x + (dx / dist) * speed * dt;
            let nz = c.z + (dz / dist) * speed * dt;
            const [px2, pz2] = keepOffMotorRoads(motorPaths, nx, nz);
            const pushDist = Math.hypot(px2 - nx, pz2 - nz);
            nx = THREE.MathUtils.damp(nx, px2, 9, dt);
            nz = THREE.MathUtils.damp(nz, pz2, 9, dt);
            const blocked = (collides && collides(nx, nz, 1.0)) || groundSlopeAt(groundY, nx, nz) > 0.36 || pushDist > speed * dt * 1.5;
            if (blocked) {
              const next = findSafeAnimalSpot(c.x, c.z, motorPaths, groundY, collides, 4, 15, 1.15, t * 0.67 + i * 13.9);
              c.tx = next.ok ? next.x : c.x;
              c.tz = next.ok ? next.z : c.z;
              c.pause = 1.6 + hash01(t + i * 5) * 2.5;
              c.moving = false;
            } else {
              c.x = nx; c.z = nz;
              c.yaw = dampAngle(c.yaw, Math.atan2(nx - prevX, nz - prevZ), 4.5, dt);
              c.moving = true;
            }
          }
        }
      }
      const gy = groundY(c.x, c.z), bob = Math.sin(t * 2 + c.phase) * 0.025;
      if (alpha > 0.5) { lifeRef.current.cows[i].x = c.x; lifeRef.current.cows[i].z = c.z; }
      else { lifeRef.current.cows[i].x = 1e9; lifeRef.current.cows[i].z = 1e9; }

      const pose = cowGlbPoses[i].current;
      const useGlb = !lowPower && cowGlbLoaded[i].current && pd < GLB_VEHICLE_RADIUS;
      pose.blend = THREE.MathUtils.damp(pose.blend, useGlb ? 1 : 0, 8, dt);
      pose.active = true;
      pose.fade = alpha * pose.blend;
      pose.x = c.x; pose.y = gy; pose.z = c.z;
      pose.yaw = c.yaw; pose.speed = c.moving ? 0.6 : 0;
      const instFade = alpha * (1 - pose.blend);
      if (instFade < 0.02) {
        for (const ref of [cowBodyRef, cowHeadRef, cowMuzzleRef]) hideInstance(ref.current, i);
        for (let k = 0; k < 2; k++) {
          hideInstance(cowEyeRef.current, i * 2 + k);
          hideInstance(cowEarRef.current, i * 2 + k);
          hideInstance(cowHornRef.current, i * 2 + k);
        }
        for (let k = 0; k < 4; k++) {
          hideInstance(cowLegRef.current, i * 4 + k);
          hideInstance(cowSpotRef.current, i * 4 + k);
        }
        return;
      }
      setInstanceFade(cowBodyRef.current, i, instFade);
      setInstanceFade(cowHeadRef.current, i, instFade);
      setInstanceFade(cowMuzzleRef.current, i, instFade);
      for (let k = 0; k < 2; k++) {
        setInstanceFade(cowEyeRef.current, i * 2 + k, instFade);
        setInstanceFade(cowEarRef.current, i * 2 + k, instFade);
        setInstanceFade(cowHornRef.current, i * 2 + k, instFade);
      }
      for (let k = 0; k < 4; k++) {
        setInstanceFade(cowLegRef.current, i * 4 + k, instFade);
        setInstanceFade(cowSpotRef.current, i * 4 + k, instFade);
      }

      if (cowBodyRef.current) { D.position.set(c.x, gy + 0.76 + bob, c.z); D.rotation.set(0, c.yaw, 0); D.scale.set(0.61, 0.46, 0.86); D.updateMatrix(); cowBodyRef.current.setMatrixAt(i, D.matrix); }
      if (cowHeadRef.current) { D.position.set(c.x + Math.sin(c.yaw) * 0.68, gy + 0.9 + bob, c.z + Math.cos(c.yaw) * 0.68); D.rotation.set(0, c.yaw, 0); D.scale.set(0.27, 0.26, 0.31); D.updateMatrix(); cowHeadRef.current.setMatrixAt(i, D.matrix); }
      if (cowMuzzleRef.current) { D.position.set(c.x + Math.sin(c.yaw) * 0.9, gy + 0.84 + bob, c.z + Math.cos(c.yaw) * 0.9); D.rotation.set(0, c.yaw, 0); D.scale.set(0.15, 0.11, 0.16); D.updateMatrix(); cowMuzzleRef.current.setMatrixAt(i, D.matrix); }
      if (cowEyeRef.current) for (let side = 0; side < 2; side++) {
        const sx = side ? 0.16 : -0.16, sz = 0.24;
        D.position.set(c.x + Math.cos(c.yaw) * sx * 0.85 + Math.sin(c.yaw) * sz * 0.82, gy + 1.0 + bob, c.z - Math.sin(c.yaw) * sx * 0.85 + Math.cos(c.yaw) * sz * 0.82);
        D.rotation.set(0, c.yaw, 0); D.scale.setScalar(0.045); D.updateMatrix(); cowEyeRef.current.setMatrixAt(i * 2 + side, D.matrix);
      }
      if (cowEarRef.current) for (let side = 0; side < 2; side++) {
        const sx = side ? 0.28 : -0.28, sz = 0.75;
        D.position.set(c.x + Math.cos(c.yaw) * sx * 0.85 + Math.sin(c.yaw) * sz * 0.82, gy + 1.02 + bob, c.z - Math.sin(c.yaw) * sx * 0.85 + Math.cos(c.yaw) * sz * 0.82);
        D.rotation.set(0, c.yaw, side ? 0.2 : -0.2); D.scale.set(0.18, 0.09, 0.11); D.updateMatrix(); cowEarRef.current.setMatrixAt(i * 2 + side, D.matrix);
      }
      if (cowSpotRef.current) {
        const spots: [number, number, number][] = [[-0.42, 0.15, 0.2], [0.39, 0.2, 0.34], [-0.4, 0.18, -0.35], [0.39, 0.13, -0.5]];
        spots.forEach(([sx, sy, sz], k) => {
          D.position.set(c.x + Math.cos(c.yaw) * sx * 0.82 + Math.sin(c.yaw) * sz * 0.82, gy + 0.76 + sy * 0.82 + bob, c.z - Math.sin(c.yaw) * sx * 0.82 + Math.cos(c.yaw) * sz * 0.82);
          D.rotation.set(0, c.yaw, 0); D.scale.set(0.14, 0.12, 0.16); D.updateMatrix(); cowSpotRef.current!.setMatrixAt(i * spots.length + k, D.matrix);
        });
      }
      if (cowLegRef.current) for (let k = 0; k < 4; k++) {
        const sx = k % 2 ? 0.29 : -0.29, sz = k < 2 ? 0.42 : -0.42;
        D.position.set(c.x + Math.cos(c.yaw) * sx + Math.sin(c.yaw) * sz, gy + 0.4, c.z - Math.sin(c.yaw) * sx + Math.cos(c.yaw) * sz);
        D.rotation.set(0, c.yaw, 0); D.scale.setScalar(1); D.updateMatrix(); cowLegRef.current.setMatrixAt(i * 4 + k, D.matrix);
      }
      if (cowHornRef.current) for (let side = 0; side < 2; side++) {
        const sx = side ? 0.25 : -0.25;
        D.position.set(c.x + Math.cos(c.yaw) * sx * 0.85 + Math.sin(c.yaw) * 0.75, gy + 1.12 + bob, c.z - Math.sin(c.yaw) * sx * 0.85 + Math.cos(c.yaw) * 0.75);
        D.rotation.set(0.2, c.yaw, side ? -0.2 : 0.2); D.scale.setScalar(0.13); D.updateMatrix(); cowHornRef.current.setMatrixAt(i * 2 + side, D.matrix);
      }
    });
    if (cowBodyRef.current) cowBodyRef.current.instanceMatrix.needsUpdate = true;
    if (cowHeadRef.current) cowHeadRef.current.instanceMatrix.needsUpdate = true;
    if (cowMuzzleRef.current) cowMuzzleRef.current.instanceMatrix.needsUpdate = true;
    if (cowEyeRef.current) cowEyeRef.current.instanceMatrix.needsUpdate = true;
    if (cowEarRef.current) cowEarRef.current.instanceMatrix.needsUpdate = true;
    if (cowLegRef.current) cowLegRef.current.instanceMatrix.needsUpdate = true;
    if (cowSpotRef.current) cowSpotRef.current.instanceMatrix.needsUpdate = true;
    if (cowHornRef.current) cowHornRef.current.instanceMatrix.needsUpdate = true;

    // 5) Pigeons (world-anchored flocks; safe flat ground spawn; smooth take-off/landing)
    const hidePigeon = (i: number) => {
      if (lifeRef.current.birds[i]) { lifeRef.current.birds[i].x = 1e9; lifeRef.current.birds[i].z = 1e9; }
      hideInstance(pigRef.current, i);
      hideInstance(pigHeadRef.current, i);
      hideInstance(pigBeakRef.current, i);
      if (pigWingRef.current) for (let side = 0; side < 2; side++) hideInstance(pigWingRef.current, i * 2 + side);
    };
    pigeons.forEach((p, i) => {
      const distFromPlayer = Math.hypot(p.x - playerLocal[0], p.z - playerLocal[1]);
      if (!p.spawned) {
        if (t < p.retryAt) { hidePigeon(i); return; }
        const avoid = pigeons.filter((_, j) => j !== i && oVisible(pigeons[j]))
          .map((o) => ({ x: o.x, z: o.z, minD: 1.8 }));
        const [flockX, flockZ] = birdFlockCenter.current;
        const spot = findSafeAnimalSpot(flockX, flockZ, motorPaths, groundY, collides, 4, 22, 0.35, i * 17.9 + p.respawns * 5.9, avoid);
        p.respawns++;
        if (spot.ok) {
          p.x = spot.x; p.z = spot.z; p.fleeHeight = 0; p.spawned = true; p.retiring = false; p.retryAt = 0; p.fade = 0.001;
        } else {
          p.retryAt = t + 2;
          hidePigeon(i);
          return;
        }
      } else if (distFromPlayer > 75) {
        p.retiring = true;
      }
      if (p.retiring) {
        p.fade = THREE.MathUtils.damp(p.fade, 0, 6, dt);
        if (p.fade < 0.02) {
          p.spawned = false; p.retiring = false;
          hidePigeon(i);
          return;
        }
      } else {
        p.fade = THREE.MathUtils.damp(p.fade, 1, 5, dt);
      }
      const pd = Math.hypot(p.x - playerLocal[0], p.z - playerLocal[1]);
      const alpha = p.fade * distanceFade(pd, 63, 12);
      if (alpha < 0.02) { hidePigeon(i); return; }

      if (!p.retiring) {
        const fleeRadius = hornRecent ? 14 : 7.5;
        const frightened = pd < fleeRadius;
        if (frightened && pd > 0.05) {
          const fxOut = (p.x - playerLocal[0]) / pd;
          const fzOut = (p.z - playerLocal[1]) / pd;
          p.x += fxOut * 4.5 * dt;
          p.z += fzOut * 4.5 * dt;
          p.yaw = Math.atan2(fxOut, fzOut);
          p.fleeHeight = THREE.MathUtils.damp(p.fleeHeight, 2.8 + Math.sin(t * 4 + p.phase) * 0.4, 3.2, dt);
        } else {
          const [px2, pz2] = keepOffMotorRoads(motorPaths, p.x, p.z);
          p.x = THREE.MathUtils.damp(p.x, px2, 9, dt);
          p.z = THREE.MathUtils.damp(p.z, pz2, 9, dt);
          p.fleeHeight = THREE.MathUtils.damp(p.fleeHeight, 0, 2.4, dt);
        }
        if (p.fleeHeight < 0.25 && collides && collides(p.x, p.z, 0.5)) {
          p.retiring = true;
        }
      }

      const gy = groundY(p.x, p.z);
      const airFactor = THREE.MathUtils.clamp(p.fleeHeight / 1.4, 0, 1);
      const peck = airFactor < 0.1 ? Math.max(0, Math.sin(t * 2.2 + p.phase * 3)) * 0.35 : 0;
      const hop = p.hop && airFactor < 0.1 ? Math.max(0, Math.sin(t * 1.1 + p.phase * 5)) * 0.08 : 0;
      if (alpha > 0.5 && lifeRef.current.birds[i]) { lifeRef.current.birds[i].x = p.x; lifeRef.current.birds[i].z = p.z; }
      else if (lifeRef.current.birds[i]) { lifeRef.current.birds[i].x = 1e9; lifeRef.current.birds[i].z = 1e9; }
      const py = gy + 0.14 + hop + p.fleeHeight;
      const yaw = p.yaw, fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
      setInstanceFade(pigRef.current, i, alpha);
      setInstanceFade(pigHeadRef.current, i, alpha);
      setInstanceFade(pigBeakRef.current, i, alpha);
      for (let side = 0; side < 2; side++) setInstanceFade(pigWingRef.current, i * 2 + side, alpha);
      if (pigRef.current) { D.position.set(p.x, py, p.z); D.rotation.set(peck, yaw, 0); D.scale.set(0.36, 0.31, 0.58); D.updateMatrix(); pigRef.current.setMatrixAt(i, D.matrix); }
      if (pigHeadRef.current) { D.position.set(p.x + fx * 0.08, py + 0.045 - peck * 0.045, p.z + fz * 0.08); D.rotation.set(peck, yaw, 0); D.scale.set(0.33, 0.35, 0.36); D.updateMatrix(); pigHeadRef.current.setMatrixAt(i, D.matrix); }
      if (pigWingRef.current) for (let side = 0; side < 2; side++) {
        const sgn = side ? 1 : -1;
        const flap = airFactor > 0.05 ? Math.sin(t * 16 + p.phase) * 0.62 * airFactor : 0;
        D.position.set(p.x + rx * 0.06 * sgn - fx * 0.01, py + 0.015, p.z + rz * 0.06 * sgn - fz * 0.01);
        D.rotation.set(0, yaw, sgn * flap);
        const wingScale = airFactor > 0.1 ? 0.62 : 0.36;
        D.scale.set(wingScale, 0.09, 0.48);
        D.updateMatrix();
        pigWingRef.current.setMatrixAt(i * 2 + side, D.matrix);
      }
      if (pigBeakRef.current) { D.position.set(p.x + fx * 0.125, py + 0.038 - peck * 0.045, p.z + fz * 0.125); D.rotation.set(Math.PI / 2, yaw, 0); D.scale.setScalar(0.17); D.updateMatrix(); pigBeakRef.current.setMatrixAt(i, D.matrix); }
    });
    if (pigRef.current) pigRef.current.instanceMatrix.needsUpdate = true;
    if (pigHeadRef.current) pigHeadRef.current.instanceMatrix.needsUpdate = true;
    if (pigWingRef.current) pigWingRef.current.instanceMatrix.needsUpdate = true;
    if (pigBeakRef.current) pigBeakRef.current.instanceMatrix.needsUpdate = true;

    // 6) Circling sky birds (compact dark bird body + flapping wings, replaces giant cones)
    flyers.forEach((f, i) => {
      const a = f.phase + t * f.speed;
      const [flockX, flockZ] = birdFlockCenter.current;
      const x = flockX + Math.cos(a) * f.r, z = flockZ + Math.sin(a) * f.r;
      const by = groundY(x, z) + f.h + Math.sin(t * 0.9 + i) * 0.8;
      const dirSign = f.speed > 0 ? 1 : -1;
      const yaw = Math.atan2(-Math.sin(a) * dirSign, Math.cos(a) * dirSign);
      const rx = Math.cos(yaw), rz = -Math.sin(yaw);
      if (flyRef.current) {
        D.position.set(x, by, z);
        D.rotation.set(0, yaw, 0.12 * dirSign);
        D.scale.set(0.08, 0.06, 0.17);
        D.updateMatrix();
        flyRef.current.setMatrixAt(i, D.matrix);
      }
      if (flyWingRef.current) {
        const flap = Math.sin(t * 8.5 + f.phase * 2) * 0.48;
        for (let side = 0; side < 2; side++) {
          const sgn = side ? 1 : -1;
          D.position.set(x + rx * 0.15 * sgn, by + 0.02, z + rz * 0.15 * sgn);
          D.rotation.set(0, yaw, sgn * flap);
          D.scale.set(0.31, 0.02, 0.1);
          D.updateMatrix();
          flyWingRef.current.setMatrixAt(i * 2 + side, D.matrix);
        }
      }
    });
    if (flyRef.current) flyRef.current.instanceMatrix.needsUpdate = true;
    if (flyWingRef.current) flyWingRef.current.instanceMatrix.needsUpdate = true;
    flushFades();
  });

  const im = (ref: React.RefObject<THREE.InstancedMesh | null>, count: number, children: React.ReactNode, shadow = false) => (
    <instancedMesh ref={ref} args={[undefined, undefined, Math.max(1, count)]} count={count} frustumCulled={false} castShadow={shadow}>{children}</instancedMesh>
  );
  if (!motorPaths.length) return null;
  return (
    <group ref={groupRef}>
      {/* Crosswalks at mapped multi-way junctions; traffic signals ONLY where OSM tags them. */}
      {transitStops.map((stop) => (
        <TransitStopMarker key={stop.stopKey} {...stop} groundY={groundY} servedStops={servedTransitStops} />
      ))}
      {nearbyIntersections.map((junction) => (
        <group key={`junction-${junction.key}`}>
          {junction.hasOsmSignal && <TrafficSignal junction={junction} groundY={groundY} />}
          <CrosswalkMarking junction={junction} groundY={groundY} />
        </group>
      ))}
      {floatingBubble && floatingBubble.worldX !== undefined && floatingBubble.worldZ !== undefined && (
        <Html
          position={[floatingBubble.worldX, groundY(floatingBubble.worldX, floatingBubble.worldZ) + 2.25, floatingBubble.worldZ]}
          center
          distanceFactor={24}
          style={{ pointerEvents: 'none' }}
        >
          <div className={`npc-world-bubble emotion-${floatingBubble.emotion}`}>
            <span className="npc-world-role">{floatingBubble.npcIdentity}</span>
            <strong lang="ne">{floatingBubble.nepali}</strong>
            <small>{floatingBubble.english}</small>
          </div>
        </Html>
      )}
      {transitNotice && (
        <Html
          position={[transitNotice.x, groundY(transitNotice.x, transitNotice.z) + 3.4, transitNotice.z]}
          center
          distanceFactor={34}
          style={{ pointerEvents: 'none', whiteSpace: 'nowrap' }}
        >
          <div style={{ borderRadius: 16, padding: '7px 11px', color: '#fff5df', background: 'rgba(25, 45, 37, .9)', border: '1px solid rgba(232, 183, 105, .8)', font: '600 12px system-ui', boxShadow: '0 4px 16px rgba(0,0,0,.32)' }}>
            {transitNotice.message}
          </div>
        </Html>
      )}
      {glbVehicleIndices.map((i) => {
        const v = vehicles[i];
        if (!v) return null;
        const pool = TRAFFIC_GLB_VARIANTS[v.type];
        if (!pool || pool.length === 0) return null;
        const lowPowerModel: Record<number, string> = {
          3: 'nepal_light_taxi_hatchback',
          5: 'nepal_light_microbus',
          6: 'nepal_light_local_bus',
        };
        const glbName = lowPower ? lowPowerModel[v.type] ?? pool[i % pool.length] : pool[i % pool.length];
        return <GlbVehicleSlot key={`glbv-${i}`} name={glbName} poseRef={vehicleGlbPoses[i]} loadedRef={vehicleGlbLoaded[i]} />;
      })}
      {walkers.slice(0, glbWalkerLimit).map((_, i) => (
        <GlbActorSlot
          key={`glbw-${i}`}
          name={PEDESTRIAN_GLB_VARIANTS[i % PEDESTRIAN_GLB_VARIANTS.length]}
          poseRef={walkerGlbPoses[i]}
          loadedRef={walkerGlbLoaded[i]}
          targetHeight={1.75}
        />
      ))}
      {!lowPower && cows.map((_, i) => (
        <GlbActorSlot
          key={`glbc-${i}`}
          name={i % 2 === 0 ? 'cow_white' : 'cow_brown'}
          poseRef={cowGlbPoses[i]}
          loadedRef={cowGlbLoaded[i]}
          targetHeight={1.22}
        />
      ))}
      {!lowPower && dogs.map((_, i) => (
        <GlbActorSlot
          key={`glbd-${i}`}
          name="street_dog"
          poseRef={dogGlbPoses[i]}
          loadedRef={dogGlbLoaded[i]}
          targetHeight={0.72}
        />
      ))}
      {im(bodyRef, WALKERS, <><capsuleGeometry args={[0.18, 0.56, 3, 8]} /><meshStandardMaterial roughness={0.92} /></>, true)}
      {im(headRef, WALKERS, <><sphereGeometry args={[0.13, 10, 8]} /><meshStandardMaterial roughness={0.85} /></>)}
      <instancedMesh ref={legRef} args={[undefined, undefined, WALKERS * 2]} geometry={legGeo} count={WALKERS * 2} frustumCulled={false}>
        <meshStandardMaterial color="#3a3430" roughness={0.95} />
      </instancedMesh>
      <instancedMesh ref={armRef} args={[undefined, undefined, WALKERS * 2]} count={WALKERS * 2} frustumCulled={false}>
        <cylinderGeometry args={[0.07, 0.1, 0.65, 8]} />
        <meshStandardMaterial roughness={0.92} />
      </instancedMesh>
      {trafficGeometries.map((geometry, type) => (
        <instancedMesh key={`traffic-${type}`} ref={(mesh) => { vehicleRefs.current[type] = mesh; }} args={[geometry, undefined, VEHICLE_COUNTS[type]]} count={VEHICLE_COUNTS[type]} frustumCulled={false} castShadow receiveShadow>
          <meshStandardMaterial vertexColors roughness={0.44} metalness={0.28} envMapIntensity={1.15} />
        </instancedMesh>
      ))}
      {im(dogBodyRef, DOGS, <><sphereGeometry args={[1, 12, 9]} /><meshStandardMaterial roughness={0.95} /></>)}
      {im(dogHeadRef, DOGS, <><sphereGeometry args={[1, 12, 9]} /><meshStandardMaterial color="#6e5a44" roughness={0.95} /></>)}
      {im(dogTailRef, DOGS, <><boxGeometry args={[0.07, 0.07, 0.34]} /><meshStandardMaterial color="#6e5a44" roughness={0.95} /></>)}
      {im(dogLegRef, DOGS * 4, <><cylinderGeometry args={[0.065, 0.08, 0.4, 7]} /><meshStandardMaterial color="#5d4a38" roughness={0.95} /></>)}
      {im(cowBodyRef, COWS, <><sphereGeometry args={[1, 14, 10]} /><meshStandardMaterial roughness={0.92} /></>)}
      {im(cowHeadRef, COWS, <><sphereGeometry args={[1, 12, 9]} /><meshStandardMaterial color="#e0d4bd" roughness={0.92} /></>)}
      {im(cowMuzzleRef, COWS, <><sphereGeometry args={[1, 10, 8]} /><meshStandardMaterial color="#b98f75" roughness={0.9} /></>)}
      {im(cowEyeRef, COWS * 2, <><sphereGeometry args={[1, 8, 6]} /><meshStandardMaterial color="#2b211a" roughness={0.8} /></>)}
      {im(cowEarRef, COWS * 2, <><sphereGeometry args={[1, 9, 7]} /><meshStandardMaterial color="#aa8170" roughness={0.95} /></>)}
      {im(cowLegRef, COWS * 4, <><cylinderGeometry args={[0.095, 0.14, 0.8, 8]} /><meshStandardMaterial color="#55463a" roughness={0.95} /></>)}
      {im(cowSpotRef, COWS * 4, <><sphereGeometry args={[1, 10, 8]} /><meshStandardMaterial color="#554c43" roughness={0.98} /></>)}
      {im(cowHornRef, COWS * 2, <><coneGeometry args={[0.11, 0.42, 7]} /><meshStandardMaterial color="#ded0b5" roughness={0.9} /></>)}
      {im(pigRef, PIGEONS_GROUND, <><sphereGeometry args={[0.15, 8, 6]} /><meshStandardMaterial roughness={0.9} /></>)}
      {im(pigHeadRef, PIGEONS_GROUND, <><sphereGeometry args={[0.075, 8, 6]} /><meshStandardMaterial color="#5d6670" roughness={0.9} /></>)}
      <instancedMesh ref={pigWingRef} args={[undefined, undefined, PIGEONS_GROUND * 2]} count={PIGEONS_GROUND * 2} frustumCulled={false}>
        <sphereGeometry args={[0.15, 8, 6]} /><meshStandardMaterial color="#747b83" roughness={0.9} />
      </instancedMesh>
      {im(pigBeakRef, PIGEONS_GROUND, <><coneGeometry args={[0.07, 0.18, 6]} /><meshStandardMaterial color="#b78347" roughness={0.8} /></>)}
      {im(flyRef, PIGEONS_FLY, <><sphereGeometry args={[1, 8, 6]} /><meshStandardMaterial color="#464d55" roughness={0.88} /></>)}
      <instancedMesh ref={flyWingRef} args={[undefined, undefined, PIGEONS_FLY * 2]} count={PIGEONS_FLY * 2} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} /><meshStandardMaterial color="#383e46" roughness={0.86} />
      </instancedMesh>
    </group>
  );
}
