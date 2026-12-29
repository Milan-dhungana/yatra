import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';

// Reusable street kit (~10 pieces), scattered deterministically along the
// mapped roads near the player. Everything repeated is InstancedMesh.
// Pieces: utility poles, crossarms, transformers, sagging wires, street
// lamps, shop shutters + awnings, sign boards, crate stacks, stalls,
// parked scooters, bollards, litter bins.
export type RoadLike = { id: number; geometry?: { lon: number; lat: number }[]; tags?: Record<string, string> };

function hash01(n: number) {
  const s = Math.sin(n * 12.9898 + n * 0.0001) * 43758.5453;
  return s - Math.floor(s);
}

type Mat4 = THREE.Matrix4;
function makeDummy() { return new THREE.Object3D(); }

function useInstances(ref: React.RefObject<THREE.InstancedMesh | null>, matrices: Mat4[]) {
  useEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.count = matrices.length;
    mesh.instanceMatrix.needsUpdate = true;
  }, [ref, matrices]);
}

function shutterTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#7e8b93'; g.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 18) {
    g.fillStyle = '#98a4ab'; g.fillRect(0, y, 256, 7);
    g.fillStyle = '#5d686f'; g.fillRect(0, y + 12, 256, 4);
  }
  g.fillStyle = 'rgba(60,50,40,.35)';
  for (let i = 0; i < 40; i++) g.fillRect(Math.random() * 256, Math.random() * 256, 8, 3);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function nepaliShopSignTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#24493e'; g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = '#e7bd69'; g.lineWidth = 10; g.strokeRect(10, 10, 492, 236);
  g.fillStyle = '#f4e5c3'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'bold 76px "Noto Sans Devanagari", sans-serif'; g.fillText('किराना पसल', 256, 103);
  g.fillStyle = '#e8bd6c'; g.font = 'bold 27px Arial, sans-serif'; g.fillText('TEA · GROCERIES · MOMO', 256, 190);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

export default function StreetKit({ roads, focus, detailRadius, toLocal, groundY, collides, widthOf, dusk, polesRef }: {
  roads: RoadLike[];
  focus: { x: number; z: number };
  detailRadius: number;
  toLocal: (lon: number, lat: number) => [number, number];
  groundY: (x: number, z: number) => number;
  collides: (x: number, z: number, r: number) => boolean;
  widthOf: (road: RoadLike) => number;
  dusk: boolean;
  polesRef?: React.MutableRefObject<{ x: number; z: number }[]>;
}) {
  const placed = useMemo(() => {
    const dummy = makeDummy();
    const poles: { roadId: number; x: number; z: number; y: number; yaw: number; perpX: number; perpZ: number }[] = [];
    const poleM: Mat4[] = [], crossM: Mat4[] = [], transM: Mat4[] = [], lampArmM: Mat4[] = [], lampHeadM: Mat4[] = [];
    const shutterM: Mat4[] = [], awningM: Mat4[] = [], signM: Mat4[] = [], signPostM: Mat4[] = [];
    const crateM: Mat4[] = [], binM: Mat4[] = [], bollardM: Mat4[] = [];
    const stallCounterM: Mat4[] = [], stallCanopyM: Mat4[] = [], stallCanopyColors: string[] = [];
    const scooterBodyM: Mat4[] = [], scooterWheelM: Mat4[] = [], scooterColors: string[] = [];
    const dummyAt = (x: number, z: number, y: number, yaw: number, sx = 1, sy = 1, sz = 1, rx = 0) => {
      dummy.position.set(x, y, z); dummy.rotation.set(rx, yaw, 0); dummy.scale.set(sx, sy, sz); dummy.updateMatrix();
      return dummy.matrix.clone();
    };
    const pushPoleSet = (x: number, z: number, yaw: number, perpX: number, perpZ: number, roadId: number) => {
      const gy = groundY(x, z);
      poles.push({ roadId, x, z, y: gy, yaw, perpX, perpZ });
      poleM.push(dummyAt(x, z, gy + 3.5, yaw));
      crossM.push(dummyAt(x, z, gy + 6.55, yaw));
      transM.push(dummyAt(x + perpX * 0.35, z + perpZ * 0.35, gy + 5.3, yaw));
      if (hash01(x * 0.37 + z * 0.91) < 0.45) {
        // street lamp reaching over the road
        const lx = x - perpX * 1.1, lz = z - perpZ * 1.1;
        lampArmM.push(dummyAt((x + lx) / 2, (z + lz) / 2, gy + 6.1, yaw + Math.PI / 2, 1, 1, 1));
        lampHeadM.push(dummyAt(lx, lz, gy + 6.0, yaw));
      }
    };

    // Junction nodes (OSM ways split at intersections): keep kit off them.
    const endpoints: [number, number][] = [];
    for (const road of roads) {
      const pts = (road.geometry ?? []).map((p) => toLocal(p.lon, p.lat));
      if (pts.length >= 2) {
        if (Math.hypot(pts[0][0] - focus.x, pts[0][1] - focus.z) < detailRadius) endpoints.push(pts[0]);
        const end = pts[pts.length - 1];
        if (Math.hypot(end[0] - focus.x, end[1] - focus.z) < detailRadius) endpoints.push(end);
      }
    }
    const nearJunction = (x: number, z: number, minD = 7) => endpoints.some(([ex, ez]) => Math.hypot(x - ex, z - ez) < minD);

    for (const road of roads) {
      const pts = (road.geometry ?? []).map((p) => toLocal(p.lon, p.lat));
      if (pts.length < 2) continue;
      const w = widthOf(road);
      for (let i = 1; i < pts.length; i++) {
        const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
        const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
        if (len < 12) continue;
        // OSM ways can span several blocks. Keep the dense prop kit local even
        // when just one vertex of a long way is inside the detailed radius.
        const mx = (ax + bx) * 0.5, mz = (az + bz) * 0.5;
        if (Math.hypot(mx - focus.x, mz - focus.z) > detailRadius) continue;
        const h = hash01(road.id * 3.1 + i * 17.7);
        const nx = -dz / len, nz = dx / len; // left normal
        const yaw = Math.atan2(dx, dz);
        const side = h > 0.5 ? 1 : -1;
        const edge = (px: number, pz: number, off: number) => [px + nx * off, pz + nz * off] as const;

        // utility pole mid-segment (skip if inside a building or near a junction)
        if (h < 0.68 && poles.length < 56) {
          const [px, pz] = edge(ax + dx * 0.5, az + dz * 0.5, side * (w / 2 + 0.7));
          if (!collides(px, pz, 1.0) && !nearJunction(px, pz)) pushPoleSet(px, pz, yaw, nx * side, nz * side, road.id);
        }
        // shop shutter + awning at the road edge
        if (h >= 0.68 && h < 0.82) {
          const t = 0.3 + hash01(road.id + i * 31) * 0.4;
          const [px, pz] = edge(ax + dx * t, az + dz * t, side * (w / 2 + 0.45));
          if (!collides(px, pz, 0.6) && !nearJunction(px, pz, 5)) {
            const gy = groundY(px, pz);
            const faceYaw = Math.atan2(-nx * side, -nz * side);
            shutterM.push(dummyAt(px, pz, gy + 1.15, faceYaw));
            awningM.push(dummyAt(px - nx * side * 0.4, pz - nz * side * 0.4, gy + 2.5, faceYaw, 1, 1, 1, 0.5));
          }
        }
        // crate stack
        if (h >= 0.82 && h < 0.88) {
          const [px, pz] = edge(ax + dx * 0.5, az + dz * 0.5, side * (w / 2 + 0.6));
          if (!collides(px, pz, 0.8)) {
            const gy = groundY(px, pz); const n = hash01(road.id * 7 + i) > 0.5 ? 3 : 5;
            for (let k = 0; k < n; k++) {
              const jx = (hash01(k * 13.3 + road.id) - 0.5) * 0.5, jz = (hash01(k * 7.1 + i) - 0.5) * 0.5;
              crateM.push(dummyAt(px + jx, pz + jz, gy + 0.3 + Math.floor(k / 2) * 0.58, yaw + (hash01(k + road.id) - 0.5) * 0.4));
            }
          }
        }
        // litter bin
        if (h >= 0.88 && h < 0.92) {
          const [px, pz] = edge(ax + dx * 0.4, az + dz * 0.4, side * (w / 2 + 0.6));
          if (!collides(px, pz, 0.7)) binM.push(dummyAt(px, pz, groundY(px, pz) + 0.45, yaw));
        }
        // sign board
        if (h >= 0.92 && h < 0.97) {
          const [px, pz] = edge(ax + dx * 0.6, az + dz * 0.6, side * (w / 2 + 1.0));
          if (!collides(px, pz, 0.7)) {
            const gy = groundY(px, pz);
            signPostM.push(dummyAt(px, pz, gy + 1.4, yaw));
            signM.push(dummyAt(px, pz, gy + 2.6, yaw));
          }
        }
        // bollards near a segment start (junction-ish detail)
        if (i === 1 && h > 0.75) {
          for (const s of [-1, 1]) {
            const [px, pz] = edge(ax, az, s * (w / 2 + 0.35));
            if (!collides(px, pz, 0.5)) bollardM.push(dummyAt(px, pz, groundY(px, pz) + 0.4, 0));
          }
        }
        // roadside stall (counter + canopy)
        if (len > 22 && h > 0.9) {
          const [px, pz] = edge(ax + dx * 0.5, az + dz * 0.5, side * (w / 2 + 1.2));
          if (!collides(px, pz, 1.2) && !nearJunction(px, pz, 8)) {
            const gy = groundY(px, pz);
            stallCounterM.push(dummyAt(px, pz, gy + 0.55, yaw));
            stallCanopyM.push(dummyAt(px, pz, gy + 2.35, yaw, 1, 1, 1, 0.12));
            stallCanopyColors.push(['#c8543a', '#3a6ea8', '#4d8a4a', '#d8a03a'][Math.floor(hash01(road.id * 3 + i) * 4) % 4]);
          }
        }
        // parked scooter at the kerb
        if (len > 20 && h >= 0.82 && h < 0.86) {
          // Park on the footpath side of the kerb. The old negative offset
          // put scooters in the carriageway, where the rider could hit them.
          const [px, pz] = edge(ax + dx * 0.65, az + dz * 0.65, side * (w / 2 + 0.9));
          if (!collides(px, pz, 1.0) && !nearJunction(px, pz, 5)) {
            const gy = groundY(px, pz);
            const sy = yaw + (hash01(road.id + i * 3) - 0.5) * 0.15;
            scooterBodyM.push(dummyAt(px, pz, gy + 0.55, sy));
            const fx = Math.sin(sy), fz = Math.cos(sy);
            scooterWheelM.push(dummyAt(px + fx * 0.55, pz + fz * 0.55, gy + 0.28, sy));
            scooterWheelM.push(dummyAt(px - fx * 0.55, pz - fz * 0.55, gy + 0.28, sy));
            scooterColors.push(['#8a2f28', '#2f4a6e', '#3d3d3d', '#7a6a3a'][Math.floor(hash01(road.id * 11 + i) * 4) % 4]);
          }
        }
      }
    }

    // Guaranteed pole run along the longest nearby road (visible wires near spawn)
    {
      let best: { pts: [number, number][]; id: number; total: number } | null = null;
      for (const road of roads) {
        const pts = (road.geometry ?? []).map((p) => toLocal(p.lon, p.lat));
        let total = 0;
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1], b = pts[i];
          if (Math.hypot((a[0] + b[0]) * 0.5 - focus.x, (a[1] + b[1]) * 0.5 - focus.z) <= detailRadius) {
            total += Math.hypot(b[0] - a[0], b[1] - a[1]);
          }
        }
        if (!best || total > best.total) best = { pts, id: road.id, total };
      }
      if (best && best.total > 70 && poles.length < 56) {
        let acc = 0;
        const targets = [best.total * 0.25, best.total * 0.5, best.total * 0.75];
        for (let i = 1; i < best.pts.length; i++) {
          const a = best.pts[i - 1], b = best.pts[i];
          const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (Math.hypot((a[0] + b[0]) * 0.5 - focus.x, (a[1] + b[1]) * 0.5 - focus.z) > detailRadius) {
            acc += segLen;
            continue;
          }
          while (targets.length && acc + segLen >= targets[0]) {
            const t = (targets[0] - acc) / Math.max(0.001, segLen);
            const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
            const dx = (b[0] - a[0]) / Math.max(0.001, segLen), dz = (b[1] - a[1]) / Math.max(0.001, segLen);
            const px = x - dz * 3.4, pz = z + dx * 3.4;
            if (!collides(px, pz, 1.0) && !nearJunction(px, pz, 9) && poles.length < 56) {
              pushPoleSet(px, pz, Math.atan2(dx, dz), -dz, dx, best.id);
            }
            targets.shift();
          }
          acc += segLen;
        }
      }
    }

    // sagging wires between consecutive poles on the same road
    const wirePts: number[] = [];
    for (let i = 1; i < poles.length; i++) {
      const a = poles[i - 1], b = poles[i];
      if (a.roadId !== b.roadId) continue;
      const dist = Math.hypot(b.x - a.x, b.z - a.z);
      if (dist > 75 || dist < 4) continue;
      for (const off of [-0.75, 0.75]) {
        const ax2 = a.x + a.perpX * off, az2 = a.z + a.perpZ * off;
        const bx2 = b.x + b.perpX * off, bz2 = b.z + b.perpZ * off;
        const segs = 6;
        for (let s = 0; s < segs; s++) {
          const t0 = s / segs, t1 = (s + 1) / segs;
          const sag = (t: number) => Math.sin(t * Math.PI) * 1.15;
          wirePts.push(
            ax2 + (bx2 - ax2) * t0, a.y + 6.55 - sag(t0), az2 + (bz2 - az2) * t0,
            ax2 + (bx2 - ax2) * t1, a.y + 6.55 - sag(t1) + (b.y - a.y) * t1, az2 + (bz2 - az2) * t1,
          );
        }
      }
    }
    const wireGeo = new THREE.BufferGeometry();
    wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wirePts, 3));
    return { poles, poleM, crossM, transM, lampArmM, lampHeadM, shutterM, awningM, signM, signPostM, crateM, binM, bollardM, stallCounterM, stallCanopyM, stallCanopyColors, scooterBodyM, scooterWheelM, scooterColors, wireGeo };
  }, [roads, toLocal, groundY, collides, widthOf, focus, detailRadius]);

  const refs = {
    pole: useRef<THREE.InstancedMesh>(null), cross: useRef<THREE.InstancedMesh>(null), trans: useRef<THREE.InstancedMesh>(null),
    lampArm: useRef<THREE.InstancedMesh>(null), lampHead: useRef<THREE.InstancedMesh>(null),
    shutter: useRef<THREE.InstancedMesh>(null), awning: useRef<THREE.InstancedMesh>(null),
    sign: useRef<THREE.InstancedMesh>(null), signPost: useRef<THREE.InstancedMesh>(null),
    crate: useRef<THREE.InstancedMesh>(null), bin: useRef<THREE.InstancedMesh>(null), bollard: useRef<THREE.InstancedMesh>(null),
    stallCounter: useRef<THREE.InstancedMesh>(null), stallCanopy: useRef<THREE.InstancedMesh>(null),
    scooterBody: useRef<THREE.InstancedMesh>(null), scooterWheel: useRef<THREE.InstancedMesh>(null),
  };
  useInstances(refs.pole, placed.poleM);
  useInstances(refs.cross, placed.crossM);
  useInstances(refs.trans, placed.transM);
  useInstances(refs.lampArm, placed.lampArmM);
  useInstances(refs.lampHead, placed.lampHeadM);
  useInstances(refs.shutter, placed.shutterM);
  useInstances(refs.awning, placed.awningM);
  useInstances(refs.sign, placed.signM);
  useInstances(refs.signPost, placed.signPostM);
  useInstances(refs.crate, placed.crateM);
  useInstances(refs.bin, placed.binM);
  useInstances(refs.bollard, placed.bollardM);
  useInstances(refs.stallCounter, placed.stallCounterM);
  useInstances(refs.stallCanopy, placed.stallCanopyM);
  useInstances(refs.scooterBody, placed.scooterBodyM);
  useInstances(refs.scooterWheel, placed.scooterWheelM);

  // Publish pole positions for bike collision in the parent scene
  useEffect(() => {
    if (polesRef) polesRef.current = placed.poles.map((p) => ({ x: p.x, z: p.z }));
  }, [placed, polesRef]);

  const shutterTex = useMemo(shutterTexture, []);
  const shopSignTex = useMemo(nepaliShopSignTexture, []);
  useEffect(() => () => { shutterTex.dispose(); shopSignTex.dispose(); }, [shutterTex, shopSignTex]);
  useEffect(() => {
    const body = refs.scooterBody.current;
    if (body) placed.scooterColors.forEach((c, i) => body.setColorAt(i, new THREE.Color(c)));
    if (body && body.instanceColor) body.instanceColor.needsUpdate = true;
    const canopy = refs.stallCanopy.current;
    if (canopy) placed.stallCanopyColors.forEach((c, i) => canopy.setColorAt(i, new THREE.Color(c)));
    if (canopy && canopy.instanceColor) canopy.instanceColor.needsUpdate = true;
  }, [placed]);

  const im = (ref: React.RefObject<THREE.InstancedMesh | null>, count: number, children: React.ReactNode) => (
    <instancedMesh ref={ref} args={[undefined, undefined, Math.max(1, count)]} count={count} frustumCulled={false}>{children}</instancedMesh>
  );

  return (
    <group>
      {im(refs.pole, placed.poleM.length, <><cylinderGeometry args={[0.09, 0.13, 7, 6]} /><meshStandardMaterial color="#5a4632" roughness={1} /></>)}
      {im(refs.cross, placed.crossM.length, <><boxGeometry args={[1.7, 0.09, 0.09]} /><meshStandardMaterial color="#4a3a28" roughness={1} /></>)}
      {im(refs.trans, placed.transM.length, <><boxGeometry args={[0.65, 0.9, 0.5]} /><meshStandardMaterial color="#5d6a70" roughness={0.8} metalness={0.3} /></>)}
      {im(refs.lampArm, placed.lampArmM.length, <><boxGeometry args={[0.07, 0.07, 2.3]} /><meshStandardMaterial color="#3a3f42" roughness={0.8} /></>)}
      {im(refs.lampHead, placed.lampHeadM.length, <><boxGeometry args={[0.55, 0.12, 0.28]} /><meshStandardMaterial color={dusk ? '#ffd98a' : '#6a6f72'} emissive={dusk ? '#ffca66' : '#000000'} emissiveIntensity={dusk ? 1.6 : 0} roughness={0.6} /></>)}
      {im(refs.shutter, placed.shutterM.length, <><boxGeometry args={[2.6, 2.2, 0.1]} /><meshStandardMaterial map={shutterTex} roughness={0.75} metalness={0.25} /></>)}
      {im(refs.awning, placed.awningM.length, <><boxGeometry args={[3.0, 0.06, 1.3]} /><meshStandardMaterial color="#7a4a34" roughness={0.95} side={THREE.DoubleSide} /></>)}
      {im(refs.signPost, placed.signPostM.length, <><cylinderGeometry args={[0.05, 0.05, 2.8, 6]} /><meshStandardMaterial color="#4a4f52" roughness={0.8} /></>)}
      {im(refs.sign, placed.signM.length, <><boxGeometry args={[1.5, 0.95, 0.07]} /><meshStandardMaterial map={shopSignTex} roughness={0.72} /></>)}
      {im(refs.crate, placed.crateM.length, <><boxGeometry args={[0.62, 0.55, 0.62]} /><meshStandardMaterial color="#9a7a52" roughness={1} /></>)}
      {im(refs.bin, placed.binM.length, <><cylinderGeometry args={[0.32, 0.28, 0.85, 8]} /><meshStandardMaterial color="#33523c" roughness={0.9} /></>)}
      {im(refs.bollard, placed.bollardM.length, <><cylinderGeometry args={[0.09, 0.09, 0.8, 6]} /><meshStandardMaterial color="#c8a83a" roughness={0.8} /></>)}
      {im(refs.stallCounter, placed.stallCounterM.length, <><boxGeometry args={[2.0, 1.05, 1.1]} /><meshStandardMaterial color="#6e4a30" roughness={0.95} /></>)}
      {im(refs.stallCanopy, placed.stallCanopyM.length, <><boxGeometry args={[2.5, 0.08, 1.7]} /><meshStandardMaterial roughness={0.9} side={THREE.DoubleSide} /></>)}
      {im(refs.scooterBody, placed.scooterBodyM.length, <><boxGeometry args={[0.42, 0.55, 1.35]} /><meshStandardMaterial roughness={0.55} metalness={0.2} /></>)}
      {im(refs.scooterWheel, placed.scooterWheelM.length, <><torusGeometry args={[0.2, 0.075, 6, 12]} /><meshStandardMaterial color="#222222" roughness={0.95} /></>)}
      <lineSegments geometry={placed.wireGeo}>
        <lineBasicMaterial color="#181818" transparent opacity={0.55} />
      </lineSegments>
    </group>
  );
}
