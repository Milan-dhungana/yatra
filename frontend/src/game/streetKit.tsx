import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useYatraSpawn } from './yatraAssets';
import { createKathmanduPbrSet } from './kathmanduTextures';

function HeroProp({ name, x, y, z, yaw, scale = 1 }: {
  name: string; x: number; y: number; z: number; yaw: number;
  scale?: number | [number, number, number];
}) {
  const inst = useYatraSpawn(name, { castShadow: true });
  if (!inst) {
    const person = /vendor|shopkeeper/.test(name);
    const vehicle = /taxi|tempo|rickshaw|scooter|motorcycle|car/.test(name);
    const lamp = /lamp|lantern|streetlight/.test(name);
    const shelter = /shelter|bus_stop/.test(name);
    return (
      <group position={[x, y, z]} rotation={[0, yaw, 0]} scale={scale}>
        {person ? (
          <group>
            <mesh position={[0, 1.38, 0]}><sphereGeometry args={[0.2, 8, 8]} /><meshStandardMaterial color="#b9855c" /></mesh>
            <mesh position={[0, 0.9, 0]}><boxGeometry args={[0.38, 0.68, 0.24]} /><meshStandardMaterial color="#9d4937" /></mesh>
            <mesh position={[-0.1, 0.3, 0]}><boxGeometry args={[0.12, 0.55, 0.14]} /><meshStandardMaterial color="#353b43" /></mesh>
            <mesh position={[0.1, 0.3, 0]}><boxGeometry args={[0.12, 0.55, 0.14]} /><meshStandardMaterial color="#353b43" /></mesh>
          </group>
        ) : vehicle ? (
          <group>
            <mesh position={[0, 0.65, 0]}><boxGeometry args={[1.3, 0.65, 2.2]} /><meshStandardMaterial color="#a43d31" /></mesh>
            {[-0.48, 0.48].map((side) => [-0.68, 0.68].map((front) => (
              <mesh key={`${side}-${front}`} position={[side, 0.27, front]} rotation={[0, 0, Math.PI / 2]}>
                <cylinderGeometry args={[0.22, 0.22, 0.14, 10]} /><meshStandardMaterial color="#252525" />
              </mesh>
            )))}
          </group>
        ) : lamp ? (
          <group>
            <mesh position={[0, 2.2, 0]}><cylinderGeometry args={[0.06, 0.09, 4.4, 6]} /><meshStandardMaterial color="#494744" /></mesh>
            <mesh position={[0.5, 4.25, 0]}><boxGeometry args={[1.1, 0.12, 0.22]} /><meshStandardMaterial color="#e5c57d" emissive="#c57c2c" emissiveIntensity={0.45} /></mesh>
          </group>
        ) : shelter ? (
          <group>
            <mesh position={[0, 2.2, 0]}><boxGeometry args={[3, 0.14, 1.8]} /><meshStandardMaterial color="#5c5144" /></mesh>
            {[-1.2, 1.2].map((side) => <mesh key={side} position={[side, 1.1, 0]}><boxGeometry args={[0.1, 2.2, 0.1]} /><meshStandardMaterial color="#585858" /></mesh>)}
            <mesh position={[0, 0.55, 0]}><boxGeometry args={[1.8, 0.12, 0.45]} /><meshStandardMaterial color="#856b4f" /></mesh>
          </group>
        ) : (
          <group>
            <mesh position={[0, 0.65, 0]}><boxGeometry args={[1.8, 1.3, 1.2]} /><meshStandardMaterial color="#96673f" /></mesh>
            <mesh position={[0, 1.42, 0]}><boxGeometry args={[2.1, 0.12, 1.6]} /><meshStandardMaterial color="#b34f36" /></mesh>
          </group>
        )}
      </group>
    );
  }
  return <primitive object={inst.object} position={[x, y, z]} rotation={[0, yaw, 0]} scale={scale} />;
}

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

function faceYawOf(nx: number, nz: number, side: number) {
  return Math.atan2(-nx * side, -nz * side);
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

function nepaliShopSignTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d')!;
  const titles = ['किराना पसल', 'चिया घर', 'नेवारी खाजा'];
  const title = titles[Math.floor(Math.random() * titles.length)];
  g.fillStyle = '#24493e'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = 'rgba(255,245,220,0.06)';
  for (let i = 0; i < 60; i++) g.fillRect((i * 19) % 512, (i * 37) % 256, 18, 2);
  g.fillStyle = '#9d3f2b'; g.fillRect(0, 0, c.width, 22);
  g.strokeStyle = '#e7bd69'; g.lineWidth = 10; g.strokeRect(10, 10, 492, 236);
  g.fillStyle = '#f4e5c3'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'bold 74px "Tiro Devanagari Hindi", "Noto Sans Devanagari", sans-serif'; g.fillText(title, 256, 108);
  g.fillStyle = '#e8bd6c'; g.font = 'bold 26px "Mukta", Arial, sans-serif'; g.fillText('TEA · GROCERIES · MOMO', 256, 192);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

export default function StreetKit({ roads, focus, detailRadius, toLocal, groundY, collides, widthOf, dusk, polesRef, teaStallsRef, lowPower = false }: {
  roads: RoadLike[];
  focus: { x: number; z: number };
  detailRadius: number;
  toLocal: (lon: number, lat: number) => [number, number];
  groundY: (x: number, z: number) => number;
  collides: (x: number, z: number, r: number) => boolean;
  widthOf: (road: RoadLike) => number;
  dusk: boolean;
  polesRef?: React.MutableRefObject<{ x: number; z: number }[]>;
  teaStallsRef?: React.MutableRefObject<{ x: number; z: number }[]>;
  lowPower?: boolean;
}) {
  const placed = useMemo(() => {
    const dummy = makeDummy();
    const poles: { roadId: number; x: number; z: number; y: number; yaw: number; perpX: number; perpZ: number }[] = [];
    const poleM: Mat4[] = [], crossM: Mat4[] = [], transM: Mat4[] = [], lampArmM: Mat4[] = [], lampHeadM: Mat4[] = [];
    const shutterM: Mat4[] = [], awningM: Mat4[] = [], signM: Mat4[] = [], signPostM: Mat4[] = [];
    const crateM: Mat4[] = [], binM: Mat4[] = [], bollardM: Mat4[] = [];
    const stallCounterM: Mat4[] = [], stallCanopyM: Mat4[] = [], stallCanopyColors: string[] = [];
    const scooterBodyM: Mat4[] = [], scooterWheelM: Mat4[] = [], scooterColors: string[] = [];
    const potM: Mat4[] = [], plantM: Mat4[] = [];
    const heroProps: Array<{ key: string; name: string; x: number; y: number; z: number; yaw: number; radius: number; scale?: number | [number, number, number] }> = [];
    const teaStalls: { x: number; z: number }[] = [];
    let teaCount = 0, fruitCount = 0, vendorCount = 0, flagCount = 0, lampCount = 0, kioskCount = 0, shelterCount = 0, parkedCount = 0, furnitureCount = 0;
    // Keep hero GLB props separated from each other (and from buildings).
    const propClear = (x: number, z: number, r: number, checkBuildings = true) =>
      (!checkBuildings || !collides(x, z, r)) &&
      heroProps.every((p) => Math.hypot(p.x - x, p.z - z) > p.radius + r);
    const dummyAt = (x: number, z: number, y: number, yaw: number, sx = 1, sy = 1, sz = 1, rx = 0) => {
      dummy.position.set(x, y, z); dummy.rotation.set(rx, yaw, 0); dummy.scale.set(sx, sy, sz); dummy.updateMatrix();
      return dummy.matrix.clone();
    };
    const orderedRoads = [...roads].sort((a, b) => a.id - b.id);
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
    for (const road of orderedRoads) {
      const pts = (road.geometry ?? []).map((p) => toLocal(p.lon, p.lat));
      if (pts.length >= 2) {
        if (Math.hypot(pts[0][0] - focus.x, pts[0][1] - focus.z) < detailRadius) endpoints.push(pts[0]);
        const end = pts[pts.length - 1];
        if (Math.hypot(end[0] - focus.x, end[1] - focus.z) < detailRadius) endpoints.push(end);
      }
    }
    const nearJunction = (x: number, z: number, minD = 7) => endpoints.some(([ex, ez]) => Math.hypot(x - ex, z - ez) < minD);

    for (const road of orderedRoads) {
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
        // (Shop shutters & awnings are placed directly on real building facades in FacadeDetails
        //  to prevent detached shutters floating near curbs/roads.)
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
        // potted terracotta plants near shop edges
        if (h >= 0.45 && h < 0.72 && potM.length < 48) {
          const [px, pz] = edge(ax + dx * 0.28, az + dz * 0.28, side * (w / 2 + 0.52));
          if (!collides(px, pz, 0.45) && !nearJunction(px, pz, 5)) {
            const gy = groundY(px, pz);
            potM.push(dummyAt(px, pz, gy + 0.24, yaw));
            plantM.push(dummyAt(px, pz, gy + 0.62, yaw, 0.9 + h * 0.25, 0.9 + h * 0.3, 0.9 + h * 0.25));
          }
        }
        // litter bin
        if (h >= 0.88 && h < 0.92) {
          const [px, pz] = edge(ax + dx * 0.4, az + dz * 0.4, side * (w / 2 + 0.6));
          if (!collides(px, pz, 0.7)) binM.push(dummyAt(px, pz, groundY(px, pz) + 0.45, yaw));
        }
        // sign board (tucked well behind the kerb and clear of intersections/camera line)
        if (h >= 0.92 && h < 0.97) {
          const [px, pz] = edge(ax + dx * 0.6, az + dz * 0.6, side * (w / 2 + 1.45));
          if (!collides(px, pz, 0.85) && !nearJunction(px, pz, 10)) {
            const gy = groundY(px, pz);
            signPostM.push(dummyAt(px, pz, gy + 1.2, yaw));
            signM.push(dummyAt(px, pz, gy + 2.35, yaw));
          }
        }
        // bollards near a segment start (junction-ish detail)
        if (i === 1 && h > 0.75) {
          for (const s of [-1, 1]) {
            const [px, pz] = edge(ax, az, s * (w / 2 + 0.35));
            if (!collides(px, pz, 0.5)) bollardM.push(dummyAt(px, pz, groundY(px, pz) + 0.4, 0));
          }
        }
        // roadside stall (counter + canopy, upgraded to GLB tea_stall/fruit_cart near camera)
        if (len > 18 && h > 0.86) {
          const [px, pz] = edge(ax + dx * 0.5, az + dz * 0.5, side * (w / 2 + 1.2));
          if (!collides(px, pz, 1.2) && !nearJunction(px, pz, 8)) {
            const gy = groundY(px, pz);
            const faceYaw = faceYawOf(nx, nz, side);
                const near = Math.hypot(px - focus.x, pz - focus.z) < 95;
                if (near && teaCount < (lowPower ? 2 : 8) && hash01(road.id * 5 + i) > 0.35) {
              const stallPool = ['nepal_light_chiya_pasal', 'nepal_light_momo_restaurant', 'nepal_light_kirana_pasal', 'nepal_light_tarkari_pasal', 'nepal_light_bakery', 'nepal_light_mobile_shop', 'nepal_light_hardware_shop'];
              const stallName = stallPool[Math.floor(hash01(road.id * 13 + i * 3) * stallPool.length)];
              const r = stallName.endsWith('pasal') || stallName === 'newari_khaja_ghar' ? 2.0 : 1.6;
              if (propClear(px, pz, r)) {
                heroProps.push({ key: `tea-${road.id}-${i}`, name: stallName, x: px, y: gy, z: pz, yaw: faceYaw, radius: r });
                if (vendorCount < (lowPower ? 2 : 8)) {
                  const vx = px + (dx / len) * 2.6, vz = pz + (dz / len) * 2.6;
                  if (propClear(vx, vz, 0.55)) {
                    const vendorName = hash01(road.id * 31 + i) > 0.5 ? 'nepal_light_street_vendor' : 'nepal_light_shopkeeper';
                    heroProps.push({ key: `vendor-${road.id}-${i}`, name: vendorName, x: vx, y: groundY(vx, vz), z: vz, yaw: faceYaw, radius: 0.55 });
                    vendorCount++;
                  }
                }
                teaStalls.push({ x: px, z: pz });
                teaCount++;
              } else if (propClear(px, pz, 1.1)) {
                stallCounterM.push(dummyAt(px, pz, gy + 0.55, yaw));
                stallCanopyM.push(dummyAt(px, pz, gy + 2.35, yaw, 1, 1, 1, 0.12));
                stallCanopyColors.push(['#c8543a', '#3a6ea8', '#4d8a4a', '#d8a03a'][Math.floor(hash01(road.id * 3 + i) * 4) % 4]);
              }
            } else if (near && fruitCount < (lowPower ? 1 : 7) && hash01(road.id * 9 + i) > 0.42 && propClear(px, pz, 1.6)) {
              const cartName = hash01(road.id * 19 + i) > 0.5 ? 'vegetable_vendor_cart' : 'fruit_cart';
              heroProps.push({ key: `fruit-${road.id}-${i}`, name: cartName, x: px, y: gy, z: pz, yaw: faceYaw, radius: 1.6 });
              if (vendorCount < (lowPower ? 2 : 8)) {
                const vx = px + (dx / len) * 2.6, vz = pz + (dz / len) * 2.6;
                if (propClear(vx, vz, 0.55)) {
                  const vendorName = cartName === 'vegetable_vendor_cart' ? 'nepal_light_street_vendor' : 'nepal_light_shopkeeper';
                  heroProps.push({ key: `vendor-${road.id}-${i}`, name: vendorName, x: vx, y: groundY(vx, vz), z: vz, yaw: faceYaw, radius: 0.55 });
                  vendorCount++;
                }
              }
              fruitCount++;
            } else if (propClear(px, pz, 1.1)) {
              stallCounterM.push(dummyAt(px, pz, gy + 0.55, yaw));
              stallCanopyM.push(dummyAt(px, pz, gy + 2.35, yaw, 1, 1, 1, 0.12));
              stallCanopyColors.push(['#c8543a', '#3a6ea8', '#4d8a4a', '#d8a03a'][Math.floor(hash01(road.id * 3 + i) * 4) % 4]);
            }
          }
        }
        // Overhead prayer flags spanning the alley: ground-mounted posts at
        // x=+/-2.2 in local space, so they sit on the kerbs and local X must
        // cross the road (yaw = road tangent direction).
        if (!lowPower && flagCount < 4 && w <= 7.5 && len > 18 && h > 0.35 && h < 0.48) {
          const mx2 = ax + dx * 0.5, mz2 = az + dz * 0.5;
          if (Math.hypot(mx2 - focus.x, mz2 - focus.z) < 90 && !nearJunction(mx2, mz2, 8)) {
            const gy = groundY(mx2, mz2);
            const span = Math.max(4.4, w + 1.6);
            heroProps.push({
              key: `flag-${road.id}-${i}`, name: 'prayer_flags_and_lanterns',
              x: mx2, y: gy, z: mz2, yaw: Math.atan2(dx, dz),
              scale: [span / 4.4, 1, 1], radius: span / 2 + 0.4,
            });
            flagCount++;
          }
        }
        // GLB streetlights on wider roads near the camera. street_lamp_modern
        // has its arm along local +X; aim that arm across the kerb toward the road.
        if (lampCount < (lowPower ? 2 : 6) && w >= 6.5 && len > 24 && h > 0.18 && h < 0.32) {
          const [px, pz] = edge(ax + dx * 0.35, az + dz * 0.35, side * (w / 2 + 0.8));
          const lampName = lowPower ? 'nepal_light_streetlight' : hash01(road.id * 3 + i * 7) > 0.45 ? 'street_lamp_modern' : 'tuki_lantern_post';
          if (propClear(px, pz, 0.9) && !nearJunction(px, pz, 7) && Math.hypot(px - focus.x, pz - focus.z) < 85) {
            const lampYaw = lampName === 'street_lamp_modern'
              ? Math.atan2(nz * side, -nx * side)
              : faceYawOf(nx, nz, side);
            heroProps.push({ key: `lamp-${road.id}-${i}`, name: lampName, x: px, y: groundY(px, pz), z: pz, yaw: lampYaw, radius: 0.9 });
            lampCount++;
          }
        }
        // Roadside paan/beedi kiosk and bus shelter from the Kathmandu pack
        if (kioskCount < (lowPower ? 1 : 2) && w >= 6 && len > 26 && h > 0.62 && h < 0.78) {
          const [px, pz] = edge(ax + dx * 0.55, az + dz * 0.55, side * (w / 2 + 1.5));
          if (propClear(px, pz, 1.3) && !nearJunction(px, pz, 9) && Math.hypot(px - focus.x, pz - focus.z) < 75) {
            heroProps.push({ key: `kiosk-${road.id}-${i}`, name: lowPower ? 'nepal_light_kirana_pasal' : 'paan_kiosk', x: px, y: groundY(px, pz), z: pz, yaw: faceYawOf(nx, nz, side), radius: 1.3 });
            kioskCount++;
          }
        }
        if (shelterCount < 1 && w >= 7 && len > 30 && h > 0.55 && h < 0.62) {
          const [px, pz] = edge(ax + dx * 0.42, az + dz * 0.42, side * (w / 2 + 1.7));
          if (propClear(px, pz, 2.1) && !nearJunction(px, pz, 10) && Math.hypot(px - focus.x, pz - focus.z) < 70) {
            heroProps.push({ key: `shelter-${road.id}-${i}`, name: lowPower ? 'nepal_light_bus_stop' : 'bus_shelter', x: px, y: groundY(px, pz), z: pz, yaw: faceYawOf(nx, nz, side), radius: 2.1 });
            shelterCount++;
          }
        }
        // Parked Kathmandu taxi / tempo safely off the carriageway
        if (parkedCount < (lowPower ? 1 : 2) && w >= 7 && len > 28 && h > 0.04 && h < 0.14) {
          const [px, pz] = edge(ax + dx * 0.72, az + dz * 0.72, side * (w / 2 + 1.85));
          if (propClear(px, pz, 1.9) && !nearJunction(px, pz, 10) && Math.hypot(px - focus.x, pz - focus.z) < 70) {
            const veh = lowPower
              ? hash01(road.id * 23 + i) > 0.5 ? 'nepal_light_taxi_hatchback' : 'nepal_light_safa_tempo'
              : hash01(road.id * 23 + i) > 0.5 ? 'kathmandu_taxi' : 'tempo_three_wheeler';
            heroProps.push({ key: `parked-${road.id}-${i}`, name: veh, x: px, y: groundY(px, pz), z: pz, yaw: yaw + (hash01(road.id + i) - 0.5) * 0.12, radius: 1.9 });
            parkedCount++;
          }
        }
        // Kathmandu street furniture on the footpath (bounded, collision-safe)
        if (furnitureCount < (lowPower ? 2 : 4) && w >= 6 && len > 22 && h > 0.06 && h < 0.92) {
          const at = 0.25 + (furnitureCount % 3) * 0.22;
          const [px, pz] = edge(ax + dx * at, az + dz * at, side * (w / 2 + 1.45));
          const pick = hash01(road.id * 31 + i * 5);
          const item = pick > 0.78 ? (lowPower ? 'nepal_light_street_bin' : 'wheelie_bin_hub')
            : pick > 0.56 ? (lowPower ? 'nepal_light_park_bench' : 'public_drinking_tap')
            : pick > 0.34 ? (lowPower ? 'nepal_light_traffic_signs' : 'water_tank_street_stand')
            : (lowPower ? 'nepal_light_concrete_and_railing_barriers' : 'kathmandu_cycle_rickshaw');
          const r = item.includes('barriers') || item === 'wheelie_bin_hub' || item === 'kathmandu_cycle_rickshaw' ? 1.6 : 1.0;
          if (propClear(px, pz, r) && !nearJunction(px, pz, 8) && Math.hypot(px - focus.x, pz - focus.z) < 72) {
            heroProps.push({
              key: `furn-${road.id}-${i}`, name: item, x: px, y: groundY(px, pz), z: pz,
              yaw: item === 'kathmandu_cycle_rickshaw' ? yaw : faceYawOf(nx, nz, side), radius: r,
            });
            furnitureCount++;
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
      for (const road of orderedRoads) {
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

    // Tangled overhead black electrical/fiber wires (authentic Kathmandu bundle)
    const wirePts: number[] = [];
    for (let i = 1; i < poles.length; i++) {
      const a = poles[i - 1], b = poles[i];
      if (a.roadId !== b.roadId) continue;
      const dist = Math.hypot(b.x - a.x, b.z - a.z);
      if (dist > 75 || dist < 4) continue;
      const strands = [
        { off: -0.75, dy: 0, sag: 1.05 },
        { off: -0.25, dy: -0.18, sag: 1.45 },
        { off: 0.25, dy: -0.28, sag: 1.65 },
        { off: 0.75, dy: 0.04, sag: 1.15 },
      ];
      for (const st of strands) {
        const ax2 = a.x + a.perpX * st.off, az2 = a.z + a.perpZ * st.off;
        const bx2 = b.x + b.perpX * st.off, bz2 = b.z + b.perpZ * st.off;
        const segs = 7;
        for (let s = 0; s < segs; s++) {
          const t0 = s / segs, t1 = (s + 1) / segs;
          const sag0 = Math.sin(t0 * Math.PI) * st.sag;
          const sag1 = Math.sin(t1 * Math.PI) * st.sag;
          wirePts.push(
            ax2 + (bx2 - ax2) * t0, a.y + 6.55 + st.dy - sag0 + (b.y - a.y) * t0, az2 + (bz2 - az2) * t0,
            ax2 + (bx2 - ax2) * t1, a.y + 6.55 + st.dy - sag1 + (b.y - a.y) * t1, az2 + (bz2 - az2) * t1,
          );
        }
      }
    }
    const wireGeo = new THREE.BufferGeometry();
    wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wirePts, 3));
    // Drop any hero prop that ended up on top of a procedural utility pole.
    const safeHeroProps = poles.length
      ? heroProps.filter((p) => p.name === 'prayer_flags_and_lanterns' || poles.every((pole) => Math.hypot(pole.x - p.x, pole.z - p.z) > p.radius + 0.4))
      : heroProps;
    return { poles, heroProps: safeHeroProps, teaStalls, poleM, crossM, transM, lampArmM, lampHeadM, shutterM, awningM, signM, signPostM, crateM, binM, bollardM, stallCounterM, stallCanopyM, stallCanopyColors, scooterBodyM, scooterWheelM, scooterColors, potM, plantM, wireGeo };
  }, [roads, toLocal, groundY, collides, widthOf, focus, detailRadius, lowPower]);

  const refs = {
    pole: useRef<THREE.InstancedMesh>(null), cross: useRef<THREE.InstancedMesh>(null), trans: useRef<THREE.InstancedMesh>(null),
    lampArm: useRef<THREE.InstancedMesh>(null), lampHead: useRef<THREE.InstancedMesh>(null),
    shutter: useRef<THREE.InstancedMesh>(null), awning: useRef<THREE.InstancedMesh>(null),
    sign: useRef<THREE.InstancedMesh>(null), signPost: useRef<THREE.InstancedMesh>(null),
    crate: useRef<THREE.InstancedMesh>(null), bin: useRef<THREE.InstancedMesh>(null), bollard: useRef<THREE.InstancedMesh>(null),
    stallCounter: useRef<THREE.InstancedMesh>(null), stallCanopy: useRef<THREE.InstancedMesh>(null),
    scooterBody: useRef<THREE.InstancedMesh>(null), scooterWheel: useRef<THREE.InstancedMesh>(null),
    pot: useRef<THREE.InstancedMesh>(null), plant: useRef<THREE.InstancedMesh>(null),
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
  useInstances(refs.pot, placed.potM);
  useInstances(refs.plant, placed.plantM);

  // Publish pole & tea-stall positions for bike collision and interaction prompts
  useEffect(() => {
    if (polesRef) polesRef.current = placed.poles.map((p) => ({ x: p.x, z: p.z }));
    if (teaStallsRef) teaStallsRef.current = placed.teaStalls;
  }, [placed, polesRef, teaStallsRef]);

  const [shutterMaps, setShutterMaps] = useState<{ map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture } | null>(null);
  const shutterPbr = useMemo(
    () =>
      createKathmanduPbrSet(
        'shop_shutter_facade.webp',
        'shutter',
        { repeatX: 1, repeatY: 1, normalStrength: 2.2, roughMin: 0.48, roughMax: 0.88, invertRoughness: true },
        (updated) => setShutterMaps({ ...updated }),
      ),
    [],
  );
  const activeShutter = shutterMaps ?? { map: shutterPbr.map, normalMap: shutterPbr.normalMap, roughnessMap: shutterPbr.roughnessMap };
  const shopSignTex = useMemo(nepaliShopSignTexture, []);
  useEffect(() => () => { shutterPbr.dispose(); shopSignTex.dispose(); }, [shutterPbr, shopSignTex]);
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
      {im(refs.lampHead, placed.lampHeadM.length, <><boxGeometry args={[0.55, 0.12, 0.28]} /><meshStandardMaterial color={dusk ? '#ffe099' : '#5f6568'} emissive={dusk ? '#ffbf52' : '#000000'} emissiveIntensity={dusk ? 2.4 : 0} roughness={0.5} /></>)}
      {im(refs.shutter, placed.shutterM.length, <><boxGeometry args={[2.6, 2.2, 0.1]} /><meshStandardMaterial map={activeShutter.map} normalMap={activeShutter.normalMap} normalScale={new THREE.Vector2(0.85, 0.85)} roughnessMap={activeShutter.roughnessMap} roughness={0.95} metalness={0.35} /></>)}
      {im(refs.awning, placed.awningM.length, <><boxGeometry args={[3.0, 0.06, 1.3]} /><meshStandardMaterial color="#7a4a34" roughness={0.95} side={THREE.DoubleSide} /></>)}
      {im(refs.signPost, placed.signPostM.length, <><cylinderGeometry args={[0.04, 0.04, 2.4, 6]} /><meshStandardMaterial color="#4a4f52" roughness={0.8} /></>)}
      {im(refs.sign, placed.signM.length, <><boxGeometry args={[1.05, 0.56, 0.06]} /><meshStandardMaterial map={shopSignTex} roughness={0.72} /></>)}
      {im(refs.crate, placed.crateM.length, <><boxGeometry args={[0.62, 0.55, 0.62]} /><meshStandardMaterial color="#9a7a52" roughness={1} /></>)}
      {im(refs.bin, placed.binM.length, <><cylinderGeometry args={[0.32, 0.28, 0.85, 8]} /><meshStandardMaterial color="#33523c" roughness={0.9} /></>)}
      {im(refs.bollard, placed.bollardM.length, <><cylinderGeometry args={[0.09, 0.09, 0.8, 6]} /><meshStandardMaterial color="#c8a83a" roughness={0.8} /></>)}
      {im(refs.stallCounter, placed.stallCounterM.length, <><boxGeometry args={[2.0, 1.05, 1.1]} /><meshStandardMaterial color="#6e4a30" roughness={0.95} /></>)}
      {im(refs.stallCanopy, placed.stallCanopyM.length, <><boxGeometry args={[2.5, 0.08, 1.7]} /><meshStandardMaterial roughness={0.9} side={THREE.DoubleSide} /></>)}
      {im(refs.scooterBody, placed.scooterBodyM.length, <><boxGeometry args={[0.42, 0.55, 1.35]} /><meshStandardMaterial roughness={0.55} metalness={0.2} /></>)}
      {im(refs.scooterWheel, placed.scooterWheelM.length, <><torusGeometry args={[0.2, 0.075, 6, 12]} /><meshStandardMaterial color="#222222" roughness={0.95} /></>)}
      {im(refs.pot, placed.potM.length, <><cylinderGeometry args={[0.22, 0.16, 0.48, 8]} /><meshStandardMaterial color="#9e5236" roughness={0.92} /></>)}
      {im(refs.plant, placed.plantM.length, <><dodecahedronGeometry args={[0.3, 0]} /><meshStandardMaterial color="#3c6334" roughness={0.9} /></>)}
      <lineSegments geometry={placed.wireGeo}>
        <lineBasicMaterial color="#121214" transparent opacity={0.78} />
      </lineSegments>
      {placed.heroProps.map((prop) => (
        <HeroProp key={prop.key} name={prop.name} x={prop.x} y={prop.y} z={prop.z} yaw={prop.yaw} scale={prop.scale} />
      ))}
    </group>
  );
}
