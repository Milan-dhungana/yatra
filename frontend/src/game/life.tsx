import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { useFrame } from '@react-three/fiber';
import type { RoadLike } from './streetKit';
import { trafficGeometries } from './trafficModels';
import { useGame } from './state';

// Living streets: walkers, traffic (autos/taxis/vans), dogs and pigeons.
// All repeated bodies are InstancedMesh updated once per frame; positions are
// also published through lifeRef so the player bike can collide with them.
export type LifeRef = { current: { traffic: { x: number; z: number }[]; walkers: { x: number; z: number }[]; dogs: { x: number; z: number }[]; cows: { x: number; z: number }[]; birds: { x: number; z: number }[] } };

type EndpointLink = { pathIndex: number; atStart: boolean };
type Junction = { key: string; x: number; z: number; phase: number; width: number; tangentX: number; tangentZ: number };
type Path = {
  pts: [number, number][]; cum: number[]; total: number; width: number;
  minX: number; minZ: number; maxX: number; maxZ: number;
  curve: THREE.CatmullRomCurve3; startNode: string; endNode: string;
  startLinks: EndpointLink[]; endLinks: EndpointLink[];
  startJunction: { key: string; phase: number } | null; endJunction: { key: string; phase: number } | null;
};
function pointAt(path: Path, s: number) {
  const t = THREE.MathUtils.clamp(s / Math.max(0.001, path.total), 0, 1);
  const point = path.curve.getPointAt(t);
  const tangent = path.curve.getTangentAt(t);
  const length = Math.hypot(tangent.x, tangent.z) || 1;
  return { x: point.x, z: point.z, dx: tangent.x / length, dz: tangent.z / length };
}
function keepOffMotorRoads(paths: Path[], x: number, z: number) {
  let px = x, pz = z;
  // Two passes handle intersections where pushing off one road can approach another.
  for (let pass = 0; pass < 2; pass++) {
    for (const path of paths) {
      if (path.width < 4.3) continue;
      const margin = path.width / 2 + 1.65;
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
        const nx = distance > 0.05 ? ox / distance : -dz / Math.sqrt(len2) * sign;
        const nz = distance > 0.05 ? oz / distance : dx / Math.sqrt(len2) * sign;
        px = qx + nx * clearance;
        pz = qz + nz * clearance;
      }
    }
  }
  return [px, pz] as const;
}
const hash01 = (n: number) => { const s = Math.sin(n * 12.9898) * 43758.5453; return s - Math.floor(s); };

function createCrossingRig() {
  const root = new THREE.Group();
  const hips = new THREE.Bone(); hips.name = 'Hips'; hips.position.y = 0.88; root.add(hips);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.43, 3, 8), new THREE.MeshStandardMaterial({ color: '#426450', roughness: 0.9 }));
  torso.position.y = 0.22; hips.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.145, 12, 10), new THREE.MeshStandardMaterial({ color: '#bd8968', roughness: 0.9 }));
  head.position.y = 0.61; hips.add(head);
  const leftLeg = new THREE.Bone(); leftLeg.name = 'LeftLeg'; leftLeg.position.set(-0.12, -0.1, 0); hips.add(leftLeg);
  const rightLeg = new THREE.Bone(); rightLeg.name = 'RightLeg'; rightLeg.position.set(0.12, -0.1, 0); hips.add(rightLeg);
  const legMat = new THREE.MeshStandardMaterial({ color: '#3c4149', roughness: 0.96 });
  for (const bone of [leftLeg, rightLeg]) {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.56, 3, 7), legMat);
    leg.position.y = -0.36; bone.add(leg);
  }
  const leftArm = new THREE.Bone(); leftArm.name = 'LeftArm'; leftArm.position.set(-0.24, 0.4, 0); hips.add(leftArm);
  const rightArm = new THREE.Bone(); rightArm.name = 'RightArm'; rightArm.position.set(0.24, 0.4, 0); hips.add(rightArm);
  const armMat = new THREE.MeshStandardMaterial({ color: '#bd8968', roughness: 0.9 });
  for (const bone of [leftArm, rightArm]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.48, 3, 7), armMat);
    arm.position.y = -0.26; bone.add(arm);
  }
  root.traverse((obj) => { if (obj instanceof THREE.Mesh) { obj.castShadow = true; obj.receiveShadow = true; } });
  return root;
}

const crossingClip = new THREE.AnimationClip('walk', 0.8, [
  new THREE.NumberKeyframeTrack('LeftLeg.rotation[x]', [0, 0.2, 0.4, 0.6, 0.8], [0.48, 0, -0.48, 0, 0.48]),
  new THREE.NumberKeyframeTrack('RightLeg.rotation[x]', [0, 0.2, 0.4, 0.6, 0.8], [-0.48, 0, 0.48, 0, -0.48]),
  new THREE.NumberKeyframeTrack('LeftArm.rotation[x]', [0, 0.2, 0.4, 0.6, 0.8], [-0.28, 0, 0.28, 0, -0.28]),
  new THREE.NumberKeyframeTrack('RightArm.rotation[x]', [0, 0.2, 0.4, 0.6, 0.8], [0.28, 0, -0.28, 0, 0.28]),
]);

function CrossingWalker({ junction, side, groundY }: {
  junction: Junction; side: number; groundY: (x: number, z: number) => number;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const actionRef = useRef<THREE.AnimationAction | null>(null);
  const rig = useMemo(() => {
    const cloned = SkeletonUtils.clone(createCrossingRig()) as THREE.Group;
    const mixer = new THREE.AnimationMixer(cloned);
    mixerRef.current = mixer;
    actionRef.current = mixer.clipAction(crossingClip);
    actionRef.current.play();
    return cloned;
  }, []);
  useEffect(() => () => { mixerRef.current?.stopAllAction(); }, []);
  useFrame((state, delta) => {
    const phase = (state.clock.elapsedTime + junction.phase) % 32;
    const crossing = phase >= 23 && phase < 31;
    actionRef.current?.setEffectiveTimeScale(crossing ? 1 : 0);
    mixerRef.current?.update(Math.min(delta, 0.05));
    const group = groupRef.current;
    if (!group) return;
    const along = crossing ? THREE.MathUtils.clamp((phase - 23) / 8, 0, 1) : 0;
    const span = junction.width * 0.5 + 2.3;
    const crossX = -junction.tangentZ, crossZ = junction.tangentX;
    const travel = (along - 0.5) * span * 2 * (side === 0 ? 1 : -1);
    const x = junction.x + crossX * travel, z = junction.z + crossZ * travel;
    group.visible = crossing;
    group.position.set(x, groundY(x, z), z);
    group.rotation.y = Math.atan2(crossX * (side === 0 ? 1 : -1), crossZ * (side === 0 ? 1 : -1));
  });
  return <group ref={groupRef}><primitive object={rig} /></group>;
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
  return <group position={[x, y, z]}>
    <mesh position={[0, 2.05, 0]} castShadow><cylinderGeometry args={[0.09, 0.11, 4.1, 8]} /><meshStandardMaterial color="#343b37" roughness={0.82} /></mesh>
    <mesh position={[0, 3.45, 0]}><boxGeometry args={[0.38, 0.94, 0.3]} /><meshStandardMaterial color="#242a27" roughness={0.8} /></mesh>
    <mesh position={[0, 3.73, 0.16]}><sphereGeometry args={[0.085, 10, 8]} /><meshStandardMaterial ref={red} color="#1a1a1a" emissive="#000" emissiveIntensity={0.04} /></mesh>
    <mesh position={[0, 3.45, 0.16]}><sphereGeometry args={[0.085, 10, 8]} /><meshStandardMaterial ref={yellow} color="#1a1a1a" emissive="#000" emissiveIntensity={0.04} /></mesh>
    <mesh position={[0, 3.17, 0.16]}><sphereGeometry args={[0.085, 10, 8]} /><meshStandardMaterial ref={green} color="#1a1a1a" emissive="#000" emissiveIntensity={0.04} /></mesh>
  </group>;
}

function CrosswalkMarking({ junction, groundY }: { junction: Junction; groundY: (x: number, z: number) => number }) {
  const yaw = Math.atan2(junction.tangentX, junction.tangentZ);
  const y = groundY(junction.x, junction.z) + 0.025;
  return <group position={[junction.x, y, junction.z]} rotation={[0, yaw, 0]}>
    {[-2, -1, 0, 1, 2].map((stripe) => <mesh key={stripe} position={[0, 0, stripe * 0.62]} rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[Math.max(2.8, junction.width - 1), 0.34]} />
      <meshStandardMaterial color="#eee7d6" roughness={0.95} />
    </mesh>)}
  </group>;
}

const WALKERS = 22, VEHICLES = 28, DOGS = 4, COWS = 2, PIGEONS_GROUND = 20, PIGEONS_FLY = 8;
const ACTIVE_RADIUS = 120;
// A street mix based on Kathmandu traffic: bikes, scooters, taxis, microbuses,
// Safa tempos, jeeps and a few three-wheel tempos.
const VEHICLE_TYPES = [0, 2, 3, 1, 4, 5, 0, 3, 6, 2, 1, 8, 0, 4, 3, 5, 2, 6, 1, 0, 7, 3, 4, 8, 2, 5, 1, 6];
const VEHICLE_COUNTS = VEHICLE_TYPES.reduce((counts, type) => { counts[type] += 1; return counts; }, Array(trafficGeometries.length).fill(0) as number[]);

export default function Life({ roads, toLocal, groundY, widthOf, plaza, lifeRef }: {
  roads: RoadLike[];
  toLocal: (lon: number, lat: number) => [number, number];
  groundY: (x: number, z: number) => number;
  widthOf: (road: RoadLike) => number;
  plaza: [number, number];
  lifeRef: LifeRef;
}) {
  const { paths, intersections } = useMemo(() => {
    const out: Path[] = [];
    for (const road of roads) {
      const pts = (road.geometry ?? []).map((p) => toLocal(p.lon, p.lat));
      if (pts.length < 2) continue;
      const cum = [0];
      let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
      for (const [x, z] of pts) { minX = Math.min(minX, x); minZ = Math.min(minZ, z); maxX = Math.max(maxX, x); maxZ = Math.max(maxZ, z); }
      for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const total = cum[cum.length - 1];
      if (total > 25 && widthOf(road) >= 3.8) {
        const nodeKey = ([x, z]: [number, number]) => `${Math.round(x * 2) / 2}:${Math.round(z * 2) / 2}`;
        const curve = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
        out.push({
          pts, cum, total, width: widthOf(road), minX, minZ, maxX, maxZ, curve,
          startNode: nodeKey(pts[0]), endNode: nodeKey(pts[pts.length - 1]),
          startLinks: [], endLinks: [], startJunction: null, endJunction: null,
        });
      }
    }
    const nodeLinks = new Map<string, EndpointLink[]>();
    out.forEach((path, pathIndex) => {
      for (const [key, atStart] of [[path.startNode, true], [path.endNode, false]] as const) {
        const links = nodeLinks.get(key) ?? [];
        links.push({ pathIndex, atStart });
        nodeLinks.set(key, links);
      }
    });
    const signalAt = (key: string) => {
      const [x, z] = key.split(':').map(Number);
      const seed = Math.round(x * 53 + z * 97);
      return { key, phase: hash01(seed) * 32 };
    };
    const visibleIntersections: Junction[] = [];
    for (const [key, links] of nodeLinks) {
      const signal = links.length >= 3 ? signalAt(key) : null;
      for (const link of links) {
        const path = out[link.pathIndex];
        const allLinks = nodeLinks.get(key) ?? [];
        if (link.atStart) {
          path.startLinks = allLinks;
          path.startJunction = signal;
        } else {
          path.endLinks = allLinks;
          path.endJunction = signal;
        }
      }
      if (signal) {
        const [x, z] = key.split(':').map(Number);
        const reference = out[links[0].pathIndex];
        const at = pointAt(reference, links[0].atStart ? 0 : reference.total);
        visibleIntersections.push({ key, x, z, phase: signal.phase, width: Math.max(...links.map((link) => out[link.pathIndex].width)), tangentX: at.dx, tangentZ: at.dz });
      }
    }
    return { paths: out, intersections: visibleIntersections };
  }, [roads, toLocal, widthOf]);

  const walkers = useMemo(() => Array.from({ length: WALKERS }, (_, i) => ({
    path: 0, s: 0, dir: i % 2 ? 1 : -1, speed: 0.75 + hash01(i * 3.7) * 0.65,
    lateral: (hash01(i * 9.1) > 0.5 ? 1 : -1) * (1.2 + hash01(i * 5.3) * 0.8), dodge: 0, phase: hash01(i * 7.3) * 6.28, h: 0.92 + hash01(i * 4.1) * 0.14,
  })), []);
  const vehicles = useMemo(() => Array.from({ length: VEHICLES }, (_, i) => ({
    path: 0, s: 0, dir: i % 2 ? 1 : -1, speed: 0, cruise: 3.6 + hash01(i * 6.3) * 2.8,
    type: VEHICLE_TYPES[i % VEHICLE_TYPES.length], slot: VEHICLE_TYPES.slice(0, i).filter((type) => type === VEHICLE_TYPES[i % VEHICLE_TYPES.length]).length,
    length: [2.1, 2.0, 4.1, 4.2, 3.0, 6.1, 8.0, 4.6, 3.2][VEHICLE_TYPES[i % VEHICLE_TYPES.length]],
  })), []);
  const dogs = useMemo(() => Array.from({ length: DOGS }, (_, i) => ({
    x: plaza[0] + (hash01(i * 3.3) - 0.5) * 30, z: plaza[1] + (hash01(i * 8.9) - 0.5) * 30,
    tx: plaza[0], tz: plaza[1], yaw: hash01(i) * 6.28, pause: hash01(i * 5) * 3, phase: i * 1.7,
  })), [plaza]);
  const cows = useMemo(() => Array.from({ length: COWS }, (_, i) => ({
    x: plaza[0] + (hash01(i * 4.3) - 0.5) * 26, z: plaza[1] + (hash01(i * 9.4) - 0.5) * 26,
    tx: plaza[0], tz: plaza[1], yaw: hash01(i * 2.1) * 6.28, phase: i * 2.4, pause: hash01(i * 5.7) * 2,
  })), [plaza]);
  const pigeons = useMemo(() => Array.from({ length: PIGEONS_GROUND }, (_, i) => ({
    a: hash01(i * 3.9) * Math.PI * 2, r: 2 + hash01(i * 7.7) * 9, phase: hash01(i * 5.1) * 6.28,
    hop: hash01(i * 11.3) > 0.8, shade: ['#8a8f98', '#6e747e', '#a8adb4', '#7d7468'][i % 4],
  })), []);
  const flyers = useMemo(() => Array.from({ length: PIGEONS_FLY }, (_, i) => ({
    r: 13 + hash01(i * 4.3) * 14, h: 10 + hash01(i * 6.1) * 8, speed: (0.12 + hash01(i * 9.7) * 0.1) * (i % 2 ? 1 : -1), phase: hash01(i * 3.3) * 6.28,
  })), []);
  const initialPlayer = useGame.getState().playerPosition;
  const playerLocalRef = useRef<[number, number]>(toLocal(initialPlayer[0], initialPlayer[1]));

  // Seed traffic on nearby mapped roads. Previously vehicles were scattered
  // over the whole chunk and frozen outside the active bubble, so most rides
  // had no visible traffic at all.
  useEffect(() => {
    if (!paths.length) return;
    const [px, pz] = playerLocalRef.current;
    const roadPaths = paths.map((p, i) => {
      let best = { distance: Infinity, s: p.total / 2 };
      for (let j = 1; j < p.pts.length; j++) {
        const [ax, az] = p.pts[j - 1], [bx, bz] = p.pts[j];
        const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
        const u = THREE.MathUtils.clamp(((px - ax) * dx + (pz - az) * dz) / (len2 || 1), 0, 1);
        const qx = ax + dx * u, qz = az + dz * u, distance = Math.hypot(px - qx, pz - qz);
        if (distance < best.distance) best = { distance, s: p.cum[j - 1] + Math.sqrt(len2) * u };
      }
      return { p, i, ...best };
    }).filter(({ p, distance }) => p.total > 35 && p.width >= 3.8 && distance < 105).sort((a, b) => a.distance - b.distance);
    walkers.forEach((w, i) => { const pick = paths[Math.floor(hash01(i * 13.7) * paths.length) % paths.length]; w.path = paths.indexOf(pick); w.s = pick.total * (0.15 + hash01(i * 3.3) * 0.7); });
    vehicles.forEach((v, i) => {
      const src = roadPaths.length ? roadPaths[(i * 5 + Math.floor(i / 8)) % Math.min(roadPaths.length, 18)] : { i: 0, s: paths[0].total / 2 };
      v.path = src.i; v.dir = i % 2 ? 1 : -1;
      const p = paths[v.path];
      // Keep the first traffic wave away from the rider. The old repeating
      // offset put every sixth vehicle directly on the nearest road point.
      const spread = 26 + Math.floor(i / Math.max(1, Math.min(roadPaths.length, 18))) * 20 + (i % 4) * 8;
      v.s = THREE.MathUtils.clamp(src.s + v.dir * spread, 12, p.total - 12);
      v.speed = 0;
    });
  }, [paths, walkers, vehicles]);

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

  const nearbyIntersections = useMemo(() => {
    const [px, pz] = playerLocalRef.current;
    return intersections.map((junction) => ({ junction, distance: Math.hypot(junction.x - px, junction.z - pz) }))
      .filter(({ distance }) => distance < 150).sort((a, b) => a.distance - b.distance).slice(0, 8)
      .map(({ junction }) => junction);
  }, [intersections]);

  const legGeo = useMemo(() => { const g = new THREE.BoxGeometry(0.13, 0.78, 0.15); g.translate(0, -0.39, 0); return g; }, []);
  const dummy = useMemo(() => new THREE.Object3D(), []);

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
    setColors(cowBodyRef.current, cows.map((_, i) => i % 2 ? '#a78b6d' : '#e8dfce'));
    setColors(pigRef.current, pigeons.map((p) => p.shade));
  }, [walkers, vehicles, dogs, cows, pigeons]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    if (!paths.length) return;
    const currentPlayer = useGame.getState().playerPosition;
    const playerLocal = toLocal(currentPlayer[0], currentPlayer[1]);
    playerLocalRef.current = playerLocal;
    const D = dummy;

    // Walkers
    walkers.forEach((w, i) => {
      const path = paths[w.path % paths.length];
      w.s += w.speed * w.dir * dt;
      if (w.s > path.total - 2) { w.s = path.total - 2; w.dir = -1; }
      if (w.s < 2) { w.s = 2; w.dir = 1; }
      const at = pointAt(path, w.s);
      const nx = -at.dz, nz = at.dx;
      const baseOffset = path.width / 2 + w.lateral;
      const baseX = at.x + nx * baseOffset, baseZ = at.z + nz * baseOffset;
      const playerDx = baseX - playerLocal[0], playerDz = baseZ - playerLocal[1];
      const playerDistance = Math.hypot(playerDx, playerDz);
      if (playerDistance > ACTIVE_RADIUS) {
        lifeRef.current.walkers[i].x = 1e9; lifeRef.current.walkers[i].z = 1e9;
        if (bodyRef.current) { D.position.set(0, -100, 0); D.scale.setScalar(0.001); D.updateMatrix(); bodyRef.current.setMatrixAt(i, D.matrix); }
        if (headRef.current) { D.position.set(0, -100, 0); D.scale.setScalar(0.001); D.updateMatrix(); headRef.current.setMatrixAt(i, D.matrix); }
        if (legRef.current) for (let side = 0; side < 2; side++) { D.position.set(0, -100, 0); D.scale.setScalar(0.001); D.updateMatrix(); legRef.current.setMatrixAt(i * 2 + side, D.matrix); }
        if (armRef.current) for (let side = 0; side < 2; side++) { D.position.set(0, -100, 0); D.scale.setScalar(0.001); D.updateMatrix(); armRef.current.setMatrixAt(i * 2 + side, D.matrix); }
        return;
      }
      let dodgeTarget = 0;
      if (playerDistance < 6) {
        const playerSide = (playerLocal[0] - baseX) * nx + (playerLocal[1] - baseZ) * nz;
        const awaySide = playerSide >= 0 ? -1 : 1;
        dodgeTarget = awaySide * THREE.MathUtils.clamp((6 - playerDistance) * 0.7, 0, 3.5);
      }
      w.dodge = THREE.MathUtils.damp(w.dodge, dodgeTarget, 3.8, dt);
      const wx = baseX + nx * w.dodge, wz = baseZ + nz * w.dodge;
      const yaw = Math.atan2(at.dx * w.dir, at.dz * w.dir);
      const gy = groundY(wx, wz);
      const bob = Math.abs(Math.sin(t * 5.2 * w.speed + w.phase)) * 0.05;
      lifeRef.current.walkers[i].x = wx; lifeRef.current.walkers[i].z = wz;
      if (bodyRef.current) { D.position.set(wx, gy + 1.08 * w.h + bob, wz); D.rotation.set(0, yaw, 0); D.scale.set(w.h, w.h, w.h); D.updateMatrix(); bodyRef.current.setMatrixAt(i, D.matrix); }
      if (headRef.current) { D.position.set(wx, gy + 1.68 * w.h + bob, wz); D.rotation.set(0, yaw, 0); D.scale.setScalar(w.h); D.updateMatrix(); headRef.current.setMatrixAt(i, D.matrix); }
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
          D.position.set(wx + Math.cos(yaw) * 0.22 * sgn, gy + 1.4 * w.h + bob, wz - Math.sin(yaw) * 0.22 * sgn);
          D.rotation.set(0, yaw, -swing * sgn * 0.52); D.scale.setScalar(w.h); D.updateMatrix();
          armRef.current.setMatrixAt(i * 2 + side, D.matrix);
        }
      }
    });
    if (bodyRef.current) bodyRef.current.instanceMatrix.needsUpdate = true;
    if (headRef.current) headRef.current.instanceMatrix.needsUpdate = true;
    if (legRef.current) legRef.current.instanceMatrix.needsUpdate = true;
    if (armRef.current) armRef.current.instanceMatrix.needsUpdate = true;

    // Traffic follows smoothed centerlines. A car-following gap and a signal
    // stop line provide gradual queues instead of vehicle-to-vehicle snapping.
    vehicles.forEach((v, i) => {
      let path = paths[v.path % paths.length];
      let at = pointAt(path, v.s);
      const laneSide = v.dir > 0 ? -1 : 1; // Nepal drives on the left.
      const lane = Math.min(path.width * 0.23, 1.55);
      let x = at.x - at.dz * lane * laneSide;
      let z = at.z + at.dx * lane * laneSide;

      // Find a leader in the same direction and lane. Use centerline distance
      // for curved roads, so a bend cannot make a neighboring car look ahead.
      let leaderGap = Infinity, leaderSpeed = v.cruise;
      for (let j = 0; j < vehicles.length; j++) {
        if (j === i) continue;
        const other = vehicles[j];
        if (other.path !== v.path || other.dir !== v.dir) continue;
        const gap = (other.s - v.s) * v.dir - (other.length + v.length) * 0.5;
        if (gap <= 0 || gap >= leaderGap) continue;
        const otherAt = pointAt(path, other.s);
        const side = Math.abs((otherAt.x - at.x) * -at.dz + (otherAt.z - at.z) * at.dx);
        if (side < 2.7) { leaderGap = gap; leaderSpeed = other.speed; }
      }

      let signalGap = Infinity;
      const junction = v.dir > 0 ? path.endJunction : path.startJunction;
      const endpointDistance = v.dir > 0 ? path.total - v.s : v.s;
      if (junction && endpointDistance > 0) {
        const signalTime = (t + junction.phase) % 32;
        const mustStop = signalTime >= 18;
        if (mustStop) signalGap = Math.max(0, endpointDistance - 5.2 - v.length * 0.5);
      }

      const obstacleGap = Math.min(leaderGap, signalGap);
      let targetSpeed = v.cruise;
      if (obstacleGap < 100) {
        const closing = Math.max(0, v.speed - (leaderGap <= signalGap ? leaderSpeed : 0));
        const desiredGap = 2.4 + v.length * 0.5 + v.speed * 0.78 + (v.speed * closing) / 6.3;
        targetSpeed *= THREE.MathUtils.clamp((obstacleGap - 0.35) / Math.max(1, desiredGap), 0, 1);
      }
      v.speed = THREE.MathUtils.damp(v.speed, targetSpeed, targetSpeed < v.speed ? 3.8 : 1.25, dt);
      v.s += v.speed * v.dir * dt;

      // At a mapped way endpoint, pick the connected road that continues most
      // naturally. This carries traffic through turns and curved junctions.
      const reachedEnd = v.dir > 0 && v.s >= path.total - 3.4;
      const reachedStart = v.dir < 0 && v.s <= 3.4;
      if (reachedEnd || reachedStart) {
        const links = reachedEnd ? path.endLinks : path.startLinks;
        const incoming = pointAt(path, reachedEnd ? path.total : 0);
        const ix = incoming.dx * v.dir, iz = incoming.dz * v.dir;
        const candidates = links.filter((link) => link.pathIndex !== v.path || links.length === 1);
        let best: EndpointLink | null = null, bestScore = -Infinity;
        for (const link of candidates) {
          const next = paths[link.pathIndex];
          const out = pointAt(next, link.atStart ? 0 : next.total);
          const ox = out.dx * (link.atStart ? 1 : -1), oz = out.dz * (link.atStart ? 1 : -1);
          const score = ix * ox + iz * oz + hash01(i * 17 + link.pathIndex) * 0.15;
          if (score > bestScore) { bestScore = score; best = link; }
        }
        if (best && bestScore > -0.4) {
          v.path = best.pathIndex;
          path = paths[v.path];
          v.dir = best.atStart ? 1 : -1;
          v.s = best.atStart ? 4.2 : path.total - 4.2;
        } else {
          v.s = reachedEnd ? path.total - 4.2 : 4.2;
          v.dir *= -1;
        }
      }

      at = pointAt(path, v.s);
      x = at.x - at.dz * lane * (v.dir > 0 ? -1 : 1);
      z = at.z + at.dx * lane * (v.dir > 0 ? -1 : 1);
      const toPlayer = Math.hypot(x - playerLocal[0], z - playerLocal[1]);
      if (toPlayer > ACTIVE_RADIUS) {
        lifeRef.current.traffic[i].x = 1e9; lifeRef.current.traffic[i].z = 1e9;
        const mesh = vehicleRefs.current[v.type];
        if (mesh) { D.position.set(0, -100, 0); D.scale.setScalar(0.001); D.updateMatrix(); mesh.setMatrixAt(v.slot, D.matrix); }
        return;
      }
      const yaw = Math.atan2(at.dx * v.dir, at.dz * v.dir);
      const gy = groundY(x, z);
      lifeRef.current.traffic[i].x = x; lifeRef.current.traffic[i].z = z;
      const mesh = vehicleRefs.current[v.type];
      if (mesh) {
        D.position.set(x, gy + 0.04, z); D.rotation.set(0, yaw, 0); D.scale.setScalar(1); D.updateMatrix();
        mesh.setMatrixAt(v.slot, D.matrix);
      }
    });
    vehicleRefs.current.forEach((mesh) => { if (mesh) mesh.instanceMatrix.needsUpdate = true; });

    // Dogs wander near the plaza, pausing to sniff
    dogs.forEach((d, i) => {
      if (Math.hypot(d.x - playerLocal[0], d.z - playerLocal[1]) > 90) {
        const angle = hash01(t + i * 3) * Math.PI * 2;
        const distance = 22 + hash01(t * 0.7 + i * 7) * 20;
        d.x = playerLocal[0] + Math.cos(angle) * distance; d.z = playerLocal[1] + Math.sin(angle) * distance;
        d.tx = d.x; d.tz = d.z; d.pause = 0.5;
      }
      const playerDistance = Math.hypot(d.x - playerLocal[0], d.z - playerLocal[1]);
      if (playerDistance < 7) {
        const away = playerDistance > 0.01 ? 1 / playerDistance : 0;
        d.tx = d.x + (d.x - playerLocal[0]) * away * 12;
        d.tz = d.z + (d.z - playerLocal[1]) * away * 12;
        d.pause = 0;
      }
      if (d.pause > 0) d.pause -= dt;
      else {
        const dx = d.tx - d.x, dz = d.tz - d.z, dist = Math.hypot(dx, dz);
        if (dist < 1.5) {
          d.pause = 1 + hash01(t * 0.37 + i * 9) * 4;
          d.tx = playerLocal[0] + (hash01(t * 0.51 + i * 7) - 0.5) * 35;
          d.tz = playerLocal[1] + (hash01(t * 0.43 + i * 13) - 0.5) * 35;
        } else {
          const speed = playerDistance < 13 ? 4.2 : 1.1;
          d.x += (dx / dist) * speed * dt; d.z += (dz / dist) * speed * dt;
          d.yaw = Math.atan2(dx, dz);
        }
      }
      // Dogs stay on pavements and open squares instead of wandering into traffic.
      [d.x, d.z] = keepOffMotorRoads(paths, d.x, d.z);
      const gy = groundY(d.x, d.z);
      const sniff = d.pause > 0 ? 0.5 : 0;
      lifeRef.current.dogs[i].x = d.x; lifeRef.current.dogs[i].z = d.z;
      if (dogBodyRef.current) { D.position.set(d.x, gy + 0.43, d.z); D.rotation.set(0, d.yaw, 0); D.scale.set(0.37, 0.27, 0.68); D.updateMatrix(); dogBodyRef.current.setMatrixAt(i, D.matrix); }
      if (dogHeadRef.current) { D.position.set(d.x + Math.sin(d.yaw) * 0.42, gy + 0.5 - sniff * 0.18, d.z + Math.cos(d.yaw) * 0.42); D.rotation.set(sniff, d.yaw, 0); D.scale.set(0.23, 0.22, 0.27); D.updateMatrix(); dogHeadRef.current.setMatrixAt(i, D.matrix); }
      if (dogTailRef.current) { D.position.set(d.x - Math.sin(d.yaw) * 0.38, gy + 0.55, d.z - Math.cos(d.yaw) * 0.38); D.rotation.set(0, d.yaw + Math.sin(t * 9 + d.phase) * 0.5, 0.8); D.scale.set(1, 1, 1); D.updateMatrix(); dogTailRef.current.setMatrixAt(i, D.matrix); }
      if (dogLegRef.current) {
        const fx = Math.sin(d.yaw), fz = Math.cos(d.yaw), rx = Math.cos(d.yaw), rz = -Math.sin(d.yaw);
        [[-0.12, 0.2], [0.12, 0.2], [-0.12, -0.22], [0.12, -0.22]].forEach(([sx, sz], k) => {
          D.position.set(d.x + rx * sx + fx * sz, gy + 0.19, d.z + rz * sx + fz * sz); D.rotation.set(0, d.yaw, 0); D.scale.set(1, 0.7, 1); D.updateMatrix();
          dogLegRef.current!.setMatrixAt(i * 4 + k, D.matrix);
        });
      }
    });
    if (dogBodyRef.current) dogBodyRef.current.instanceMatrix.needsUpdate = true;
    if (dogHeadRef.current) dogHeadRef.current.instanceMatrix.needsUpdate = true;
    if (dogTailRef.current) dogTailRef.current.instanceMatrix.needsUpdate = true;
    if (dogLegRef.current) dogLegRef.current.instanceMatrix.needsUpdate = true;

    // Cows graze locally and move away at a brisk walk when approached.
    cows.forEach((c, i) => {
      if (Math.hypot(c.x - playerLocal[0], c.z - playerLocal[1]) > 90) {
        const angle = hash01(t * 0.8 + i * 5) * Math.PI * 2;
        const distance = 30 + hash01(t * 0.6 + i * 8) * 22;
        c.x = playerLocal[0] + Math.cos(angle) * distance; c.z = playerLocal[1] + Math.sin(angle) * distance;
        c.tx = c.x; c.tz = c.z; c.pause = 0.4;
      }
      const pd = Math.hypot(c.x - playerLocal[0], c.z - playerLocal[1]);
      if (pd < 9 && pd > 0.01) { c.tx = c.x + (c.x - playerLocal[0]) / pd * 16; c.tz = c.z + (c.z - playerLocal[1]) / pd * 16; c.pause = 0; }
      if (c.pause > 0) c.pause -= dt;
      else {
        const dx = c.tx - c.x, dz = c.tz - c.z, dist = Math.hypot(dx, dz);
        if (dist < 1.5) {
          c.pause = 1.5 + hash01(t + i * 4) * 3;
          c.tx = playerLocal[0] + (hash01(t * 0.42 + i * 9) - 0.5) * 38;
          c.tz = playerLocal[1] + (hash01(t * 0.38 + i * 12) - 0.5) * 38;
        } else { c.x += dx / dist * (pd < 18 ? 2.3 : 0.55) * dt; c.z += dz / dist * (pd < 18 ? 2.3 : 0.55) * dt; c.yaw = Math.atan2(dx, dz); }
      }
      // Cows graze on verges and squares, never in a motor lane. This also
      // corrects the initial plaza placement and any flee target across a road.
      [c.x, c.z] = keepOffMotorRoads(paths, c.x, c.z);
      const gy = groundY(c.x, c.z), bob = Math.sin(t * 2 + c.phase) * 0.025;
      lifeRef.current.cows[i].x = c.x; lifeRef.current.cows[i].z = c.z;
      if (cowBodyRef.current) { D.position.set(c.x, gy + 0.76 + bob, c.z); D.rotation.set(0, c.yaw, 0); D.scale.set(0.61, 0.46, 0.86); D.updateMatrix(); cowBodyRef.current.setMatrixAt(i, D.matrix); }
      if (cowHeadRef.current) { D.position.set(c.x + Math.sin(c.yaw) * 0.68, gy + 0.9 + bob, c.z + Math.cos(c.yaw) * 0.68); D.rotation.set(0, c.yaw, 0); D.scale.set(0.27, 0.26, 0.31); D.updateMatrix(); cowHeadRef.current.setMatrixAt(i, D.matrix); }
      if (cowMuzzleRef.current) {
        D.position.set(c.x + Math.sin(c.yaw) * 0.9, gy + 0.84 + bob, c.z + Math.cos(c.yaw) * 0.9);
        D.rotation.set(0, c.yaw, 0); D.scale.set(0.15, 0.11, 0.16); D.updateMatrix(); cowMuzzleRef.current.setMatrixAt(i, D.matrix);
      }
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
        D.position.set(c.x + Math.cos(c.yaw) * sx + Math.sin(c.yaw) * sz, gy + 0.35, c.z - Math.sin(c.yaw) * sx + Math.cos(c.yaw) * sz);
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

    // Pigeons: ground flock pecking/hopping in the plaza + a flying circle
    pigeons.forEach((p, i) => {
      const wander = Math.sin(t * 0.23 + p.phase) * 0.6;
      const x = playerLocal[0] + Math.cos(p.a + wander * 0.1) * p.r, z = playerLocal[1] + Math.sin(p.a + wander * 0.1) * p.r;
      const gy = groundY(x, z);
      const peck = Math.max(0, Math.sin(t * 2.2 + p.phase * 3)) * 0.35;
      const hop = p.hop ? Math.max(0, Math.sin(t * 0.9 + p.phase * 5)) * 0.12 : 0;
      const pd = Math.hypot(x - playerLocal[0], z - playerLocal[1]);
      const flee = pd < 10 ? THREE.MathUtils.clamp((10 - pd) / 10, 0, 1) : 0;
      const fleeX = pd > 0.01 ? (x - playerLocal[0]) / pd : Math.cos(p.a), fleeZ = pd > 0.01 ? (z - playerLocal[1]) / pd : Math.sin(p.a);
      let px = x + fleeX * flee * 9, pz = z + fleeZ * flee * 9;
      // Keep the flock on the verge when it scatters from the rider.
      [px, pz] = keepOffMotorRoads(paths, px, pz);
      if (lifeRef.current.birds[i]) { lifeRef.current.birds[i].x = px; lifeRef.current.birds[i].z = pz; }
      const py = gy + 0.16 + hop + flee * (2.2 + Math.max(0, Math.sin(t * 5 + p.phase)) * 1.8);
      const yaw = p.a + p.phase, fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw);
      if (pigRef.current) { D.position.set(px, py, pz); D.rotation.set(peck * (1 - flee), yaw, flee * 0.45); D.scale.set(1, 0.72, 1.35); D.updateMatrix(); pigRef.current.setMatrixAt(i, D.matrix); }
      if (pigHeadRef.current) { D.position.set(px + fx * 0.19, py + 0.1 - peck * 0.1, pz + fz * 0.19); D.rotation.set(peck * (1 - flee), yaw, flee * 0.45); D.scale.set(0.9, 0.82, 0.9); D.updateMatrix(); pigHeadRef.current.setMatrixAt(i, D.matrix); }
      if (pigWingRef.current) for (let side = 0; side < 2; side++) {
        const flap = flee > 0 ? Math.sin(t * 16 + p.phase) * 0.55 : 0;
        D.position.set(px + rx * (side ? 0.105 : -0.105), py + 0.035, pz - fz * 0.02);
        D.rotation.set(0, yaw, (side ? 1 : -1) * flap); D.scale.set(0.72, 0.26, 1.08); D.updateMatrix();
        pigWingRef.current.setMatrixAt(i * 2 + side, D.matrix);
      }
      if (pigBeakRef.current) { D.position.set(px + fx * 0.32, py + 0.075 - peck * 0.09, pz + fz * 0.32); D.rotation.set(Math.PI / 2, yaw, 0); D.scale.setScalar(0.42); D.updateMatrix(); pigBeakRef.current.setMatrixAt(i, D.matrix); }
    });
    if (pigRef.current) pigRef.current.instanceMatrix.needsUpdate = true;
    if (pigHeadRef.current) pigHeadRef.current.instanceMatrix.needsUpdate = true;
    if (pigWingRef.current) pigWingRef.current.instanceMatrix.needsUpdate = true;
    if (pigBeakRef.current) pigBeakRef.current.instanceMatrix.needsUpdate = true;
    flyers.forEach((f, i) => {
      const a = f.phase + t * f.speed;
      const x = playerLocal[0] + Math.cos(a) * f.r, z = playerLocal[1] + Math.sin(a) * f.r;
      const dirSign = f.speed > 0 ? 1 : -1;
      const yaw = Math.atan2(-Math.sin(a) * dirSign, Math.cos(a) * dirSign);
      if (flyRef.current) {
        D.position.set(x, groundY(playerLocal[0], playerLocal[1]) + f.h + Math.sin(t * 0.9 + i) * 0.8, z);
        D.rotation.set(0, yaw, 0.45 * dirSign); D.scale.set(1.6, 0.8, 1); D.updateMatrix();
        flyRef.current.setMatrixAt(i, D.matrix);
      }
    });
    if (flyRef.current) flyRef.current.instanceMatrix.needsUpdate = true;
    // Reacting wildlife and flocking pigeons only occupy the player bubble.
  });

  const im = (ref: React.RefObject<THREE.InstancedMesh | null>, count: number, children: React.ReactNode, shadow = false) => (
    <instancedMesh ref={ref} args={[undefined, undefined, Math.max(1, count)]} count={count} frustumCulled={false} castShadow={shadow}>{children}</instancedMesh>
  );
  if (!paths.length) return null;
  return (
    <group>
      {nearbyIntersections.map((junction) => <group key={`junction-${junction.key}`}>
        <TrafficSignal junction={junction} groundY={groundY} />
        <CrosswalkMarking junction={junction} groundY={groundY} />
        <CrossingWalker junction={junction} side={0} groundY={groundY} />
        <CrossingWalker junction={junction} side={1} groundY={groundY} />
      </group>)}
      {im(bodyRef, WALKERS, <><capsuleGeometry args={[0.21, 0.72, 3, 8]} /><meshStandardMaterial roughness={0.92} /></>, true)}
      {im(headRef, WALKERS, <><sphereGeometry args={[0.165, 10, 8]} /><meshStandardMaterial roughness={0.85} /></>)}
      <instancedMesh ref={legRef} args={[undefined, undefined, WALKERS * 2]} geometry={legGeo} count={WALKERS * 2} frustumCulled={false}>
        <meshStandardMaterial color="#3a3430" roughness={0.95} />
      </instancedMesh>
      <instancedMesh ref={armRef} args={[undefined, undefined, WALKERS * 2]} count={WALKERS * 2} frustumCulled={false}>
        <cylinderGeometry args={[0.07, 0.1, 0.65, 8]} />
        <meshStandardMaterial roughness={0.92} />
      </instancedMesh>
      {trafficGeometries.map((geometry, type) => <instancedMesh key={`traffic-${type}`} ref={(mesh) => { vehicleRefs.current[type] = mesh; }} args={[geometry, undefined, VEHICLE_COUNTS[type]]} count={VEHICLE_COUNTS[type]} frustumCulled={false} castShadow>
        <meshStandardMaterial vertexColors roughness={0.78} metalness={0.04} />
      </instancedMesh>)}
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
      {im(flyRef, PIGEONS_FLY, <><coneGeometry args={[0.16, 0.55, 6]} /><meshStandardMaterial color="#9aa0a8" roughness={0.9} /></>)}
    </group>
  );
}
