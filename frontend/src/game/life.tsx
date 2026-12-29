import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type { RoadLike } from './streetKit';
import { trafficGeometries } from './trafficModels';
import { useGame } from './state';

// Living streets: walkers, traffic (autos/taxis/vans), dogs and pigeons.
// All repeated bodies are InstancedMesh updated once per frame; positions are
// also published through lifeRef so the player bike can collide with them.
export type LifeRef = { current: { traffic: { x: number; z: number }[]; walkers: { x: number; z: number }[]; dogs: { x: number; z: number }[]; cows: { x: number; z: number }[]; birds: { x: number; z: number }[] } };

type Path = { pts: [number, number][]; cum: number[]; total: number; width: number; minX: number; minZ: number; maxX: number; maxZ: number };
function pointAt(path: Path, s: number) {
  const { pts, cum } = path;
  let i = 1;
  while (i < cum.length - 1 && cum[i] < s) i++;
  const segLen = Math.max(0.001, cum[i] - cum[i - 1]);
  const t = THREE.MathUtils.clamp((s - cum[i - 1]) / segLen, 0, 1);
  const x = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t;
  const z = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t;
  const dx = (pts[i][0] - pts[i - 1][0]) / segLen, dz = (pts[i][1] - pts[i - 1][1]) / segLen;
  return { x, z, dx, dz };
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

const WALKERS = 18, VEHICLES = 24, DOGS = 4, COWS = 2, PIGEONS_GROUND = 20, PIGEONS_FLY = 8;
const ACTIVE_RADIUS = 120;
const VEHICLE_TYPES = [0, 2, 3, 1, 4, 5, 0, 3, 6, 2, 1, 7, 0, 4, 3, 5, 2, 6, 1, 0, 7, 3, 4, 2];
const VEHICLE_COUNTS = VEHICLE_TYPES.reduce((counts, type) => { counts[type] += 1; return counts; }, Array(trafficGeometries.length).fill(0) as number[]);

export default function Life({ roads, toLocal, groundY, widthOf, plaza, lifeRef }: {
  roads: RoadLike[];
  toLocal: (lon: number, lat: number) => [number, number];
  groundY: (x: number, z: number) => number;
  widthOf: (road: RoadLike) => number;
  plaza: [number, number];
  lifeRef: LifeRef;
}) {
  const paths = useMemo<Path[]>(() => {
    const out: Path[] = [];
    for (const road of roads) {
      const pts = (road.geometry ?? []).map((p) => toLocal(p.lon, p.lat));
      if (pts.length < 2) continue;
      const cum = [0];
      let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
      for (const [x, z] of pts) { minX = Math.min(minX, x); minZ = Math.min(minZ, z); maxX = Math.max(maxX, x); maxZ = Math.max(maxZ, z); }
      for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const total = cum[cum.length - 1];
      if (total > 25) out.push({ pts, cum, total, width: widthOf(road), minX, minZ, maxX, maxZ });
    }
    return out;
  }, [roads, toLocal, widthOf]);

  const walkers = useMemo(() => Array.from({ length: WALKERS }, (_, i) => ({
    path: 0, s: 0, dir: i % 2 ? 1 : -1, speed: 0.75 + hash01(i * 3.7) * 0.65,
    lateral: (hash01(i * 9.1) > 0.5 ? 1 : -1) * (1.2 + hash01(i * 5.3) * 0.8), dodge: 0, phase: hash01(i * 7.3) * 6.28, h: 0.92 + hash01(i * 4.1) * 0.14,
  })), []);
  const vehicles = useMemo(() => Array.from({ length: VEHICLES }, (_, i) => ({
    path: 0, s: 0, dir: i % 2 ? 1 : -1, speed: 0, cruise: 3.6 + hash01(i * 6.3) * 2.8,
    type: VEHICLE_TYPES[i % VEHICLE_TYPES.length], slot: VEHICLE_TYPES.slice(0, i).filter((type) => type === VEHICLE_TYPES[i % VEHICLE_TYPES.length]).length,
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

    // Traffic
    vehicles.forEach((v, i) => {
      const path = paths[v.path % paths.length];
      const ahead = pointAt(path, THREE.MathUtils.clamp(v.s + v.dir * Math.min(8, path.total * 0.1), 4, path.total - 4));
      const laneSide = v.dir > 0 ? -1 : 1; // left-hand traffic in the local x/z plane
      const lane = path.width / 4 * 0.9;
      const lookX = ahead.x + (-ahead.dz) * lane * laneSide;
      const lookZ = ahead.z + ahead.dx * lane * laneSide;
      const toPlayer = Math.hypot(lookX - playerLocal[0], lookZ - playerLocal[1]);
      if (toPlayer > ACTIVE_RADIUS) {
        lifeRef.current.traffic[i].x = 1e9; lifeRef.current.traffic[i].z = 1e9;
        const mesh = vehicleRefs.current[v.type];
        if (mesh) { D.position.set(0, -100, 0); D.scale.setScalar(0.001); D.updateMatrix(); mesh.setMatrixAt(v.slot, D.matrix); }
        v.s += v.speed * v.dir * dt;
        if (v.s > path.total - 6) { v.s = 6; v.dir = -1; }
        if (v.s < 6) { v.s = path.total - 6; v.dir = 1; }
        return;
      }
      let blocked = false;
      const directionX = ahead.dx * v.dir, directionZ = ahead.dz * v.dir;
      for (let j = 0; j < vehicles.length; j++) {
        if (j === i) continue;
        const other = lifeRef.current.traffic[j];
        if (other.x > 1e8) continue;
        const ox = other.x - lookX, oz = other.z - lookZ;
        const forwardGap = ox * directionX + oz * directionZ;
        const sideGap = Math.abs(ox * directionZ - oz * directionX);
        if (forwardGap > 0 && forwardGap < 7 && sideGap < 2.8) { blocked = true; break; }
      }
      v.speed = THREE.MathUtils.damp(v.speed, blocked ? 0 : v.cruise, blocked ? 5 : 1.5, dt);
      v.s += v.speed * v.dir * dt;
      if (v.s > path.total - 6) { v.s = path.total - 6; v.dir = -1; }
      if (v.s < 6) { v.s = 6; v.dir = 1; }
      const at = pointAt(path, v.s);
      const nx = -at.dz, nz = at.dx;
      // Nepal drives on the left; laneSide places the vehicle on its left side.
      const x = at.x + nx * lane * laneSide, z = at.z + nz * lane * laneSide;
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
