import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { input, useGame, type TimeOfDay } from './state';
import { LOCATIONS, getLocation, type Coordinates } from './locations';
import BikeModel from './BikeModel';
import { integrateSpeed, updateMotorcyclePhysics, type MotorcycleState } from './vehiclePhysics';

type OSMPoint = { lon: number; lat: number };
type OSMWay = { id: number; type: string; geometry?: OSMPoint[]; tags?: Record<string, string> };
type OSMWorld = { elements: OSMWay[] };
type IndexedRecord = {
  way: OSMWay;
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
  cx: number;
  cz: number;
};
type OSMGrid = Map<string, IndexedRecord[]>;
type OSMIndex = { roads: OSMGrid; buildings: OSMGrid };
const GRID_SIZE = 200;

const ORIGIN: Coordinates = [85.30845, 27.7045];
const METRES_PER_DEGREE = 111_320;
const COS_LAT = Math.cos((ORIGIN[1] * Math.PI) / 180);

// World bounds derived from OSM extract (with margin)
const WORLD_MIN_X = -7000;
const WORLD_MAX_X = 12600;
const WORLD_MIN_Z = -13400;
const WORLD_MAX_Z = 7300;

function localPoint(point: OSMPoint) {
  return [
    (point.lon - ORIGIN[0]) * METRES_PER_DEGREE * COS_LAT,
    -(point.lat - ORIGIN[1]) * METRES_PER_DEGREE,
  ] as const;
}

function geoPoint(x: number, z: number): Coordinates {
  return [ORIGIN[0] + x / (METRES_PER_DEGREE * COS_LAT), ORIGIN[1] - z / METRES_PER_DEGREE];
}

function gridKey(gx: number, gz: number) {
  return `${gx}:${gz}`;
}

function indexWorld(world: OSMWorld): OSMIndex {
  const index: OSMIndex = { roads: new Map(), buildings: new Map() };
  for (const way of world.elements) {
    const geometry = way.geometry;
    if (!geometry || geometry.length < 2) continue;
    const isRoad = Boolean(way.tags?.highway);
    const isBuilding = Boolean(way.tags?.building) && geometry.length >= 4;
    if (!isRoad && !isBuilding) continue;

    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (const point of geometry) {
      const [px, pz] = localPoint(point);
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (pz < minZ) minZ = pz;
      if (pz > maxZ) maxZ = pz;
    }
    const record: IndexedRecord = { way, minX, minZ, maxX, maxZ, cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2 };
    const grid = isRoad ? index.roads : index.buildings;
    const gx0 = Math.floor(minX / GRID_SIZE), gx1 = Math.floor(maxX / GRID_SIZE);
    const gz0 = Math.floor(minZ / GRID_SIZE), gz1 = Math.floor(maxZ / GRID_SIZE);
    // Avoid pathological spans
    if ((gx1 - gx0 + 1) * (gz1 - gz0 + 1) > 400) {
      const key = gridKey(Math.floor(record.cx / GRID_SIZE), Math.floor(record.cz / GRID_SIZE));
      const list = grid.get(key) ?? [];
      list.push(record);
      grid.set(key, list);
      continue;
    }
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const key = gridKey(gx, gz);
        const list = grid.get(key) ?? [];
        list.push(record);
        grid.set(key, list);
      }
    }
  }
  return index;
}

function bboxDistanceSq(rec: IndexedRecord, x: number, z: number) {
  const dx = Math.max(rec.minX - x, 0, x - rec.maxX);
  const dz = Math.max(rec.minZ - z, 0, z - rec.maxZ);
  return dx * dx + dz * dz;
}

function queryGrid(grid: OSMGrid, x: number, z: number, radius: number): OSMWay[] {
  const reach = Math.ceil(radius / GRID_SIZE);
  const cx = Math.floor(x / GRID_SIZE), cz = Math.floor(z / GRID_SIZE);
  const r2 = radius * radius;
  const seen = new Set<number>();
  const result: OSMWay[] = [];
  for (let gx = cx - reach; gx <= cx + reach; gx++) {
    for (let gz = cz - reach; gz <= cz + reach; gz++) {
      const list = grid.get(gridKey(gx, gz));
      if (!list) continue;
      for (const rec of list) {
        if (seen.has(rec.way.id)) continue;
        seen.add(rec.way.id);
        if (bboxDistanceSq(rec, x, z) <= r2) result.push(rec.way);
      }
    }
  }
  return result;
}

function collidesWithBuildings(x: number, z: number, buildings: OSMWay[], radius = 0.7) {
  const r2 = radius * radius;
  for (const building of buildings) {
    const geometry = building.geometry;
    if (!geometry || geometry.length < 4) continue;
    let inside = false;
    let nearestSq = Number.POSITIVE_INFINITY;
    for (let index = 0; index < geometry.length; index++) {
      const a = localPoint(geometry[index]);
      const b = localPoint(geometry[(index + 1) % geometry.length]);
      if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
      if (inside) return true;
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const lenSq = dx * dx + dz * dz;
      const t = lenSq > 0 ? THREE.MathUtils.clamp(((x - a[0]) * dx + (z - a[1]) * dz) / lenSq, 0, 1) : 0;
      const px = x - (a[0] + t * dx), pz = z - (a[1] + t * dz);
      const d2 = px * px + pz * pz;
      if (d2 < nearestSq) nearestSq = d2;
      if (nearestSq < r2) return true;
    }
  }
  return false;
}

function nearestWallInfo(x: number, z: number, buildings: OSMWay[]) {
  let bestDistSq = Number.POSITIVE_INFINITY;
  let nx = 0, nz = 0;
  let insideAny = false;
  for (const building of buildings) {
    const geometry = building.geometry;
    if (!geometry || geometry.length < 4) continue;
    let inside = false;
    let bestLocalSq = Number.POSITIVE_INFINITY;
    let qx = x, qz = z;
    for (let index = 0; index < geometry.length; index++) {
      const a = localPoint(geometry[index]);
      const b = localPoint(geometry[(index + 1) % geometry.length]);
      if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const lenSq = dx * dx + dz * dz;
      const t = lenSq > 0 ? THREE.MathUtils.clamp(((x - a[0]) * dx + (z - a[1]) * dz) / lenSq, 0, 1) : 0;
      const px = a[0] + t * dx, pz = a[1] + t * dz;
      const d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (d2 < bestLocalSq) {
        bestLocalSq = d2;
        qx = px;
        qz = pz;
      }
    }
    if (inside) insideAny = true;
    if (bestLocalSq < bestDistSq) {
      bestDistSq = bestLocalSq;
      const d = Math.sqrt(bestLocalSq) || 1e-4;
      if (inside) {
        nx = (qx - x) / d;
        nz = (qz - z) / d;
      } else {
        nx = (x - qx) / d;
        nz = (z - qz) / d;
      }
    }
  }
  return { nx, nz, dist: Math.sqrt(bestDistSq), found: Number.isFinite(bestDistSq), inside: insideAny };
}

function findClearSpawn(x: number, z: number, buildings: OSMWay[]) {
  if (!collidesWithBuildings(x, z, buildings, 0.8)) return [x, z] as const;
  for (let distance = 3; distance <= 160; distance += 3) {
    for (let step = 0; step < 24; step++) {
      const angle = (step * Math.PI) / 12;
      const cx = x + Math.cos(angle) * distance;
      const cz = z + Math.sin(angle) * distance;
      if (!collidesWithBuildings(cx, cz, buildings, 0.8)) return [cx, cz] as const;
    }
  }
  return [x, z] as const;
}

/**
 * Find a spawn point directly on a mapped street near the destination,
 * oriented along the road direction so the rider can pull away immediately.
 */
function findStreetSpawn(destination: Coordinates, index: OSMIndex) {
  const [tx, tz] = localPoint({ lon: destination[0], lat: destination[1] });
  const roads = queryGrid(index.roads, tx, tz, 700);
  type Candidate = { x: number; z: number; dx: number; dz: number; score: number; width: number };
  const candidates: Candidate[] = [];

  for (const road of roads) {
    const pts = road.geometry ?? [];
    const hw = road.tags?.highway ?? '';
    const isSmall = /footway|path|steps|cycleway/.test(hw);
    const width = /primary|secondary|tertiary/.test(hw) ? 6.5 : /pedestrian|footway|path/.test(hw) ? 2.4 : 3.6;
    for (let i = 1; i < pts.length; i++) {
      const a = localPoint(pts[i - 1]);
      const b = localPoint(pts[i]);
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 4) continue;
      const nx = dx / len, nz = dz / len;
      const samples = Math.max(1, Math.floor(len / 5));
      for (let s = 0; s <= samples; s++) {
        const t = s / samples;
        const px = a[0] + dx * t, pz = a[1] + dz * t;
        const distToTarget = Math.hypot(px - tx, pz - tz);
        if (distToTarget > 650) continue;
        const score = distToTarget + (isSmall ? 60 : 0) + (width < 3 ? 25 : 0);
        candidates.push({ x: px, z: pz, dx: nx, dz: nz, score, width });
      }
    }
  }

  candidates.sort((a, b) => a.score - b.score);
  const nearbyBuildings = queryGrid(index.buildings, tx, tz, 700);
  // First pass: require a clear stretch ahead so the bike never spawns nose-to-wall
  for (const requireAhead of [true, false]) {
    for (const candidate of candidates.slice(0, 180)) {
      const perpX = -candidate.dz, perpZ = candidate.dx;
      const offsets = [0, 1.2, -1.2, 2.4, -2.4, 4, -4, 7, -7, 11, -11];
      for (const off of offsets) {
        const x = candidate.x + perpX * off;
        const z = candidate.z + perpZ * off;
        if (collidesWithBuildings(x, z, nearbyBuildings, 0.85)) continue;
        const aheadClear = !collidesWithBuildings(x + candidate.dx * 5, z + candidate.dz * 5, nearbyBuildings, 0.85)
          && !collidesWithBuildings(x + candidate.dx * 10, z + candidate.dz * 10, nearbyBuildings, 0.85);
        if (requireAhead && !aheadClear) continue;
        // heading: forward vector is (sin h, -cos h) -> h = atan2(dx, -dz)
        const heading = Math.atan2(candidate.dx, -candidate.dz);
        return { x, z, heading };
      }
    }
  }

  const [fx, fz] = findClearSpawn(tx, tz, queryGrid(index.buildings, tx, tz, 200));
  return { x: fx, z: fz, heading: 0 };
}

function numberTag(value: string | undefined) {
  if (!value) return undefined;
  const parsed = Number.parseFloat(value.replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : undefined;
}

function isReligious(tags: Record<string, string>) {
  return /temple|religious|shrine|mosque|stupa|pagoda/i.test(`${tags.building} ${tags.amenity} ${tags.historic} ${tags.tourism}`);
}

function buildingHeight(tags: Record<string, string>, id: number) {
  const explicit = numberTag(tags.height);
  if (explicit && explicit > 2 && explicit < 80) return explicit;
  const floors = numberTag(tags['building:levels']);
  if (floors && floors > 0 && floors < 20) return floors * 2.9;
  if (tags.tourism === 'hotel' || tags.hotel) return 6.5 + (id % 4) * 1.4;
  if (tags.shop) return 3.8 + (id % 3) * 0.9;
  if (tags.building && /commercial|office|bank|hotel/.test(tags.building)) return 7.5 + (id % 4) * 1.4;
  if (isReligious(tags)) return 8.5 + (id % 3) * 1.4;
  return 6.4 + (id % 5) * 1.12;
}

function stableColor(id: number, tags: Record<string, string>) {
  if (isReligious(tags)) return '#a7462b';
  if (tags.tourism === 'hotel' || tags.hotel) return ['#d2691e', '#c86a32', '#d99052'][id % 3];
  if (/commercial|retail|market/i.test(`${tags.building} ${tags.shop}`)) return ['#a65437', '#b66a46', '#8c4b35'][id % 3];
  if (tags.building && /office|bank/.test(tags.building)) return '#7c5a4c';
  return ['#aa6749', '#c39b77', '#c58a68', '#9c624b', '#d0b08a', '#875543', '#a7a08a'][id % 7];
}

function shapeFor(points: OSMPoint[]) {
  const shape = new THREE.Shape();
  points.forEach((point, index) => {
    const [x, z] = localPoint(point);
    if (index === 0) shape.moveTo(x, -z);
    else shape.lineTo(x, -z);
  });
  shape.closePath();
  return shape;
}

function makeBrickTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#9a573e';
  context.fillRect(0, 0, 512, 512);
  const colors = ['#b16b4c', '#98523d', '#a55e43', '#bb7958', '#8c4b37'];
  for (let y = 0; y < 512; y += 28) {
    const offset = Math.floor(y / 28) % 2 ? 30 : 0;
    for (let x = -offset; x < 512; x += 60) {
      context.fillStyle = colors[Math.abs((x * 3 + y * 5) >> 3) % colors.length];
      context.fillRect(x + 1, y + 1, 58, 26);
      context.fillStyle = 'rgba(55,35,27,.48)';
      context.fillRect(x, y + 26, 60, 2);
      context.fillRect(x + 59, y, 1, 28);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(0.12, 0.34);
  return texture;
}

function Building({ way, brick }: { way: OSMWay; brick: THREE.CanvasTexture }) {
  const points = useMemo(() => way.geometry ?? [], [way]);
  const tags = way.tags ?? {};
  const height = buildingHeight(tags, way.id);
  const religious = isReligious(tags);
  const color = stableColor(way.id, tags);
  const geometry = useMemo(() => {
    if (points.length < 4) return null;
    const shape = shapeFor(points);
    const built = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, curveSegments: 1 });
    built.rotateX(-Math.PI / 2);
    built.computeVertexNormals();
    return built;
  }, [points, height]);
  const roofGeometry = useMemo(() => {
    if (points.length < 4) return null;
    const roof = new THREE.ShapeGeometry(shapeFor(points));
    roof.rotateX(-Math.PI / 2);
    return roof;
  }, [points]);
  useEffect(
    () => () => {
      geometry?.dispose();
      roofGeometry?.dispose();
    },
    [geometry, roofGeometry],
  );
  if (!geometry || !roofGeometry) return null;
  const center = points.reduce<[number, number]>(
    (sum, point) => {
      const [x, z] = localPoint(point);
      return [sum[0] + x / points.length, sum[1] + z / points.length];
    },
    [0, 0],
  );
  const pagodaBase = Math.max(height, 7.5);
  return (
    <group>
      <mesh geometry={geometry}>
        <meshStandardMaterial map={brick} color={color} roughness={0.96} side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={roofGeometry} position={[0, height + 0.035, 0]}>
        <meshStandardMaterial color={religious ? '#552a20' : '#57382a'} roughness={1} side={THREE.DoubleSide} />
      </mesh>
      {religious && <PagodaRoof x={center[0]} z={center[1]} y={pagodaBase} id={way.id} />}
    </group>
  );
}

function PagodaRoof({ x, z, y, id }: { x: number; z: number; y: number; id: number }) {
  const width = 2.2 + (id % 2);
  return (
    <group position={[x, y, z]}>
      {[0, 1, 2].map((tier) => (
        <group key={tier} position={[0, tier * 0.75, 0]}>
          <mesh position={[0, 0.42, 0]} rotation={[0, Math.PI / 4, 0]}>
            <coneGeometry args={[width * (1 - tier * 0.22), 0.84, 4]} />
            <meshStandardMaterial color={tier === 0 ? '#5b2b20' : '#733a27'} roughness={0.9} />
          </mesh>
          <mesh position={[0, 0.84, 0]}>
            <cylinderGeometry args={[0.04, 0.045, 0.16, 8]} />
            <meshStandardMaterial color="#c49548" metalness={0.45} roughness={0.45} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function FacadeDetails({ buildings, dusk }: { buildings: OSMWay[]; dusk: boolean }) {
  const { windows, frames, doors } = useMemo(() => {
    const items: THREE.Matrix4[] = [];
    const timber: THREE.Matrix4[] = [];
    const doorItems: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();
    for (const way of buildings) {
      const points = way.geometry ?? [];
      const tags = way.tags ?? {};
      const height = buildingHeight(tags, way.id);
      if (isReligious(tags) || points.length < 4 || height < 3.5) continue;
      const center = points.reduce<[number, number]>(
        (sum, point) => {
          const [x, z] = localPoint(point);
          return [sum[0] + x / points.length, sum[1] + z / points.length];
        },
        [0, 0],
      );
      const floors = Math.floor(height / 2.85);
      for (let index = 0; index < points.length - 1; index++) {
        const [ax, az] = localPoint(points[index]);
        const [bx, bz] = localPoint(points[index + 1]);
        const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz);
        if (length < 2.2) continue;
        const count = Math.min(6, Math.floor(length / 1.9));
        const mx = (ax + bx) / 2, mz = (az + bz) / 2;
        const nx = mx - center[0], nz = mz - center[1];
        const yaw = Math.atan2(nx, nz);
        for (let floor = 0; floor < floors; floor++) {
          for (let column = 0; column < count; column++) {
            const t = (column + 1) / (count + 1);
            // Skip ground-floor middle slot for a door
            if (floor === 0 && column === Math.floor(count / 2)) {
              dummy.position.set(ax + dx * t, 1.1, az + dz * t);
              dummy.rotation.set(0, yaw, 0);
              dummy.scale.set(1.05, 2.2, 1.4);
              dummy.updateMatrix();
              doorItems.push(dummy.matrix.clone());
              continue;
            }
            dummy.position.set(ax + dx * t, 1.35 + floor * 2.7, az + dz * t);
            dummy.rotation.set(0, yaw, 0);
            dummy.scale.set(0.88, 0.95, 1);
            dummy.updateMatrix();
            items.push(dummy.matrix.clone());
            const baseX = dummy.position.x, baseY = dummy.position.y, baseZ = dummy.position.z, frameYaw = dummy.rotation.y;
            const frame = (offsetX: number, offsetY: number, width: number, frameHeight: number) => {
              dummy.position.set(baseX + Math.cos(frameYaw) * offsetX, baseY + offsetY, baseZ - Math.sin(frameYaw) * offsetX);
              dummy.scale.set(width, frameHeight, 1.5);
              dummy.updateMatrix();
              timber.push(dummy.matrix.clone());
            };
            frame(-0.47, 0, 0.08, 1.08);
            frame(0.47, 0, 0.08, 1.08);
            frame(0, -0.5, 1.02, 0.08);
            frame(0, 0.5, 1.02, 0.08);
            frame(0, 0, 0.055, 0.95);
          }
        }
      }
    }
    return { windows: items, frames: timber, doors: doorItems };
  }, [buildings]);

  const mesh = useRef<THREE.InstancedMesh>(null);
  const frameMesh = useRef<THREE.InstancedMesh>(null);
  const doorMesh = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    if (!mesh.current) return;
    windows.forEach((matrix, index) => mesh.current?.setMatrixAt(index, matrix));
    mesh.current.instanceMatrix.needsUpdate = true;
    mesh.current.count = windows.length;
  }, [windows]);
  useEffect(() => {
    if (!frameMesh.current) return;
    frames.forEach((matrix, index) => frameMesh.current?.setMatrixAt(index, matrix));
    frameMesh.current.instanceMatrix.needsUpdate = true;
    frameMesh.current.count = frames.length;
  }, [frames]);
  useEffect(() => {
    if (!doorMesh.current) return;
    doors.forEach((matrix, index) => doorMesh.current?.setMatrixAt(index, matrix));
    doorMesh.current.instanceMatrix.needsUpdate = true;
    doorMesh.current.count = doors.length;
  }, [doors]);

  return (
    <>
      <instancedMesh ref={mesh} args={[undefined, undefined, Math.max(1, windows.length)]} count={windows.length} frustumCulled={false}>
        <boxGeometry args={[1, 1, 0.05]} />
        <meshStandardMaterial
          color={dusk ? '#6b5834' : '#35251c'}
          emissive={dusk ? '#d89a44' : '#000000'}
          emissiveIntensity={dusk ? 0.55 : 0}
          roughness={0.82}
        />
      </instancedMesh>
      <instancedMesh ref={frameMesh} args={[undefined, undefined, Math.max(1, frames.length)]} count={frames.length} frustumCulled={false}>
        <boxGeometry args={[1, 1, 0.08]} />
        <meshStandardMaterial color="#b17a4c" roughness={0.88} />
      </instancedMesh>
      <instancedMesh ref={doorMesh} args={[undefined, undefined, Math.max(1, doors.length)]} count={doors.length} frustumCulled={false}>
        <boxGeometry args={[1, 1, 0.07]} />
        <meshStandardMaterial color="#3f291b" roughness={0.9} />
      </instancedMesh>
    </>
  );
}

function roadWidth(way: OSMWay) {
  const hw = way.tags?.highway ?? '';
  if (/motorway|trunk|primary/.test(hw)) return 8.0;
  if (/secondary|tertiary/.test(hw)) return 6.5;
  if (/residential|unclassified|service/.test(hw)) return 4.2;
  if (/pedestrian|footway|path/.test(hw)) return 2.4;
  return 3.6;
}

function Road({ way }: { way: OSMWay }) {
  const points = way.geometry ?? [];
  const width = roadWidth(way);
  const segments = useMemo(() => {
    const out: Array<{ key: number; mx: number; mz: number; yaw: number; length: number }> = [];
    for (let index = 1; index < points.length; index++) {
      const a = localPoint(points[index - 1]);
      const b = localPoint(points[index]);
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const length = Math.hypot(dx, dz);
      if (length < 0.05) continue;
      out.push({ key: index, mx: (a[0] + b[0]) / 2, mz: (a[1] + b[1]) / 2, yaw: Math.atan2(dx, dz), length });
    }
    return out;
  }, [points]);

  return (
    <group>
      {segments.map((seg) => (
        <group key={seg.key} position={[seg.mx, 0.025, seg.mz]} rotation={[0, seg.yaw, 0]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
            <planeGeometry args={[width, seg.length + 0.8]} />
            <meshStandardMaterial color={width >= 6 ? '#4f4c49' : '#5b5753'} roughness={1} />
          </mesh>
          {width >= 6 && (
            <mesh position={[0, 0.006, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[0.12, seg.length * 0.5]} />
              <meshBasicMaterial color="#d7c68f" transparent opacity={0.5} />
            </mesh>
          )}
        </group>
      ))}
    </group>
  );
}

function StreetTrees({ roads, nearbyBuildings }: { roads: OSMWay[]; nearbyBuildings: OSMWay[] }) {
  const positions = useMemo(() => {
    const out: Array<[number, number, number]> = [];
    for (const road of roads) {
      const pts = road.geometry ?? [];
      if (pts.length < 2) continue;
      const offsetDist = roadWidth(road) / 2 + 1.7;
      for (let i = 1; i < pts.length; i++) {
        const a = localPoint(pts[i - 1]);
        const b = localPoint(pts[i]);
        const dx = b[0] - a[0], dz = b[1] - a[1];
        const length = Math.hypot(dx, dz);
        if (length < 14) continue;
        const nx = -dz / length, nz = dx / length;
        const hash = Math.abs(Math.sin(road.id * 12.9898 + i * 78.233) * 43758.5453) % 1;
        if (hash < 0.45) continue;
        const t = 0.5;
        const side = hash > 0.72 ? 1 : -1;
        const tx = a[0] + dx * t + nx * offsetDist * side;
        const tz = a[1] + dz * t + nz * offsetDist * side;
        if (!collidesWithBuildings(tx, tz, nearbyBuildings, 1.1)) {
          out.push([tx, tz, 0.85 + (hash % 0.4)]);
        }
      }
    }
    return out;
  }, [roads, nearbyBuildings]);

  const trunkRef = useRef<THREE.InstancedMesh>(null);
  const crownRef = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    const dummy = new THREE.Object3D();
    if (trunkRef.current) {
      positions.forEach(([x, z, s], i) => {
        dummy.position.set(x, 1.0 * s, z);
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        trunkRef.current!.setMatrixAt(i, dummy.matrix);
      });
      trunkRef.current.count = positions.length;
      trunkRef.current.instanceMatrix.needsUpdate = true;
    }
    if (crownRef.current) {
      positions.forEach(([x, z, s], i) => {
        dummy.position.set(x, 2.8 * s, z);
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        crownRef.current!.setMatrixAt(i, dummy.matrix);
      });
      crownRef.current.count = positions.length;
      crownRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [positions]);

  return (
    <>
      <instancedMesh ref={trunkRef} args={[undefined, undefined, Math.max(1, positions.length)]} count={positions.length} frustumCulled={false} castShadow>
        <cylinderGeometry args={[0.13, 0.19, 2.0, 6]} />
        <meshStandardMaterial color="#5c4230" roughness={1} />
      </instancedMesh>
      <instancedMesh ref={crownRef} args={[undefined, undefined, Math.max(1, positions.length)]} count={positions.length} frustumCulled={false} castShadow>
        <icosahedronGeometry args={[1.55, 1]} />
        <meshStandardMaterial color="#466b3f" roughness={0.95} flatShading />
      </instancedMesh>
    </>
  );
}

function Stall({ x, z, color, phase }: { x: number; z: number; color: string; phase: number }) {
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, 0.7, 0]} castShadow>
        <boxGeometry args={[1.8, 1.35, 1.2]} />
        <meshStandardMaterial color="#603925" roughness={0.9} />
      </mesh>
      <mesh position={[0, 1.48, 0]} castShadow>
        <cylinderGeometry args={[1.35, 0.85, 0.28, 8]} />
        <meshStandardMaterial color={color} roughness={0.85} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 0.19, 0]}>
        <boxGeometry args={[1.95, 0.2, 1.35]} />
        <meshStandardMaterial color="#835333" />
      </mesh>
      <NPC x={0.1} z={1.1} color="#853d32" phase={phase} scale={0.78} />
    </group>
  );
}

function NPC({ x, z, color, phase, scale = 1 }: { x: number; z: number; color: string; phase: number; scale?: number }) {
  const root = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (root.current) root.current.position.y = Math.sin(clock.elapsedTime * 1.5 + phase) * 0.035;
  });
  return (
    <group ref={root} position={[x, 0, z]} scale={scale}>
      <mesh position={[0, 0.94, 0]} castShadow>
        <capsuleGeometry args={[0.2, 0.55, 4, 7]} />
        <meshStandardMaterial color={color} roughness={0.9} />
      </mesh>
      <mesh position={[0, 1.55, 0]} castShadow>
        <sphereGeometry args={[0.19, 10, 8]} />
        <meshStandardMaterial color="#b9855d" roughness={0.88} />
      </mesh>
      <mesh position={[0, 1.72, 0]} castShadow>
        <cylinderGeometry args={[0.21, 0.23, 0.11, 8]} />
        <meshStandardMaterial color="#3a3028" roughness={0.9} />
      </mesh>
      <mesh position={[-0.11, 0.34, 0]}>
        <capsuleGeometry args={[0.07, 0.48, 2, 5]} />
        <meshStandardMaterial color="#373b42" />
      </mesh>
      <mesh position={[0.11, 0.34, 0]}>
        <capsuleGeometry args={[0.07, 0.48, 2, 5]} />
        <meshStandardMaterial color="#373b42" />
      </mesh>
    </group>
  );
}

function DurbarPlazaLife() {
  const stalls = useMemo(
    () =>
      Array.from({ length: 10 }, (_, index) => ({
        x: -104 + (index % 5) * 9,
        z: 68 + Math.floor(index / 5) * 11,
        color: ['#d64b37', '#e0b141', '#315e91', '#688948'][index % 4],
      })),
    [],
  );
  const people = useMemo(
    () =>
      Array.from({ length: 26 }, (_, index) => ({
        x: -118 + ((index * 19) % 95),
        z: 42 + ((index * 13) % 55),
        color: ['#354b44', '#914a35', '#b58a54', '#283b58', '#a79a80'][index % 5],
        phase: index * 0.7,
      })),
    [],
  );
  return (
    <group>
      {stalls.map((stall, index) => (
        <Stall key={index} {...stall} phase={index} />
      ))}
      {people.map((person, index) => (
        <NPC key={index} {...person} />
      ))}
    </group>
  );
}

function Ground({ roads }: { roads: OSMWay[] }) {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#b4a78f';
    ctx.fillRect(0, 0, 512, 512);
    const colors = ['#c4b8a1', '#bdb198', '#c9bda6', '#ada18b', '#d0c4ad'];
    for (let y = 0; y < 512; y += 32) {
      for (let x = 0; x < 512; x += 48) {
        const offset = (Math.floor(y / 32) % 2) * 24;
        const left = (x + offset) % 512;
        ctx.fillStyle = colors[(x * 7 + y * 3) % colors.length];
        ctx.fillRect(left + 1, y + 1, 46, 30);
        ctx.strokeStyle = 'rgba(74,61,47,.25)';
        ctx.lineWidth = 1;
        ctx.strokeRect(left + 0.5, y + 0.5, 47, 31);
      }
    }
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(1800, 1800);
    return map;
  }, []);
  useEffect(() => () => texture.dispose(), [texture]);

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[2600, 0, -3100]} receiveShadow>
        <planeGeometry args={[40000, 40000]} />
        <meshStandardMaterial map={texture} roughness={1} />
      </mesh>
      {roads.map((road) => (
        <Road key={road.id} way={road} />
      ))}
    </group>
  );
}

function Vehicle({ dusk }: { dusk: boolean }) {
  return (
    <group>
      <Suspense fallback={null}>
        <BikeModel includeRider yOffset={0} />
      </Suspense>
      {dusk && <pointLight position={[0, 1.2, 3.2]} intensity={18} distance={36} decay={1.6} color="#ffe0a3" />}
    </group>
  );
}

function LandmarkMarker({ x, z, label }: { x: number; z: number; label: string }) {
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, 8, 0]}>
        <sphereGeometry args={[0.28, 12, 10]} />
        <meshBasicMaterial color="#f2b86b" />
      </mesh>
      <Html position={[0, 11, 0]} center distanceFactor={55} style={{ pointerEvents: 'none' }}>
        <div className="world-landmark">
          <span>◈</span>
          <b>{label}</b>
        </div>
      </Html>
    </group>
  );
}

const LIGHTING: Record<
  TimeOfDay,
  { sky: string; fog: string; ambient: string; ambientIntensity: number; hemiSky: string; hemiGround: string; sun: string; sunIntensity: number; sunPos: [number, number, number] }
> = {
  morning: {
    sky: '#b9d8e8',
    fog: '#c7d8dd',
    ambient: '#f2f6ff',
    ambientIntensity: 1.15,
    hemiSky: '#e2f0ff',
    hemiGround: '#7c6c56',
    sun: '#fff4dc',
    sunIntensity: 2.8,
    sunPos: [110, 110, 40],
  },
  golden: {
    sky: '#d9b28c',
    fog: '#d6b493',
    ambient: '#ffe6c4',
    ambientIntensity: 1.25,
    hemiSky: '#ffe3ba',
    hemiGround: '#6f5640',
    sun: '#ffcf8b',
    sunIntensity: 3.2,
    sunPos: [-110, 85, -60],
  },
  dusk: {
    sky: '#232f47',
    fog: '#2a3650',
    ambient: '#8ea4d8',
    ambientIntensity: 0.62,
    hemiSky: '#6f86b8',
    hemiGround: '#2c2832',
    sun: '#9fb4e8',
    sunIntensity: 0.7,
    sunPos: [-60, 90, 50],
  },
};

function GameScene({ world, started }: { world: OSMWorld; started: boolean }) {
  const spatialIndex = useMemo(() => indexWorld(world), [world]);
  const initialSpawn = useMemo(() => {
    const destination = getLocation(useGame.getState().destinationId);
    return findStreetSpawn(destination.coordinates, spatialIndex);
  }, [spatialIndex]);

  const [chunkFocus, setChunkFocus] = useState({ x: initialSpawn.x, z: initialSpawn.z });
  const chunkAnchor = useRef({ x: initialSpawn.x, z: initialSpawn.z });

  const roads = useMemo(() => queryGrid(spatialIndex.roads, chunkFocus.x, chunkFocus.z, 175), [spatialIndex, chunkFocus]);
  const renderBuildings = useMemo(() => queryGrid(spatialIndex.buildings, chunkFocus.x, chunkFocus.z, 150), [spatialIndex, chunkFocus]);
  const treeBuildings = useMemo(() => queryGrid(spatialIndex.buildings, chunkFocus.x, chunkFocus.z, 190), [spatialIndex, chunkFocus]);

  const brick = useMemo(makeBrickTexture, []);
  useEffect(() => () => brick.dispose(), [brick]);

  const root = useRef<THREE.Group>(null);
  const cameraMode = useGame((state) => state.camera);
  const timeOfDay = useGame((state) => state.timeOfDay);
  const destinationId = useGame((state) => state.destinationId);
  const cityId = useGame((state) => state.cityId);
  const setPlayerPosition = useGame((state) => state.setPlayerPosition);
  const setBikeMotion = useGame((state) => state.setBikeMotion);
  const setSpeed = useGame((state) => state.setSpeed);
  const setHeading = useGame((state) => state.setHeading);
  const setMinimapRoads = useGame((state) => state.setMinimapRoads);
  const setSuspensionDisplacement = useGame((state) => state.setSuspensionDisplacement);

  const position = useRef({ x: initialSpawn.x, z: initialSpawn.z, heading: initialSpawn.heading, speed: 0, wheelie: 0, stoppie: 0, lean: 0 });
  const view = useMemo(() => new THREE.Vector3(), []);
  const look = useMemo(() => new THREE.Vector3(), []);
  const lastStoreSync = useRef(0);
  const lastMapSync = useRef({ x: initialSpawn.x, z: initialSpawn.z, heading: initialSpawn.heading, time: 0 });
  const suspension = useRef({ displacement: 0, velocity: 0 });
  const cameraInitialized = useRef(false);

  useEffect(() => {
    const destination = getLocation(destinationId);
    const spawn = findStreetSpawn(destination.coordinates, spatialIndex);
    position.current = { x: spawn.x, z: spawn.z, heading: spawn.heading, speed: 0, wheelie: 0, stoppie: 0, lean: 0 };
    chunkAnchor.current = { x: spawn.x, z: spawn.z };
    setChunkFocus({ x: spawn.x, z: spawn.z });
    setPlayerPosition(geoPoint(spawn.x, spawn.z));
    setSpeed(0);
    setHeading(Math.round(((spawn.heading * 180) / Math.PI + 360) % 360));
    cameraInitialized.current = false;
  }, [destinationId, cityId, setHeading, setPlayerPosition, setSpeed, spatialIndex]);

  const durbarCenter = useMemo(() => {
    const durbar = getLocation('kathmandu-durbar');
    return localPoint({ lon: durbar.coordinates[0], lat: durbar.coordinates[1] });
  }, []);
  const nearDurbar = Math.hypot(chunkFocus.x - durbarCenter[0], chunkFocus.z - durbarCenter[1]) < 220;

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const p = position.current;
    const game = useGame.getState();

    if (started && !game.paused) {
      const physicsState: MotorcycleState = {
        speed: p.speed,
        forward: input.forward,
        brake: input.brake,
        boost: input.boost,
        turn: input.turn,
        wheelie: p.wheelie,
        stoppie: p.stoppie,
        brakeDive: 0,
        wheelieButton: input.wheelie,
      };
      const physics = updateMotorcyclePhysics(physicsState, suspension.current, dt);
      p.speed = integrateSpeed(p.speed, physics.acceleration, dt);
      if (Math.abs(p.speed) < 0.04 && input.forward === 0) p.speed = 0;
      p.heading -= physics.yawRate * dt;
      p.wheelie = physics.wheelie;
      p.stoppie = physics.stoppie;
      p.lean = physics.leanAngle;

      const obstacles = queryGrid(spatialIndex.buildings, p.x, p.z, 50);
      // Safety depenetration if ever overlapping a building footprint
      const wallNow = nearestWallInfo(p.x, p.z, obstacles);
      if (wallNow.inside) {
        p.x += wallNow.nx * 0.6;
        p.z += wallNow.nz * 0.6;
      }

      const dx = Math.sin(p.heading) * p.speed * dt;
      const dz = -Math.cos(p.heading) * p.speed * dt;
      const stepLen = Math.hypot(dx, dz);
      if (stepLen > 0.00001) {
        const steps = Math.max(1, Math.ceil(stepLen / 0.4));
        const mx = dx / steps, mz = dz / steps;
        let sx = p.x, sz = p.z;
        for (let i = 0; i < steps; i++) {
          if (!collidesWithBuildings(sx + mx, sz + mz, obstacles)) {
            sx += mx;
            sz += mz;
          } else {
            // Slide along the actual wall tangent for smooth diagonal/curved wall gliding
            const wall = nearestWallInfo(sx, sz, obstacles);
            let moved = false;
            if (wall.found) {
              const tx = -wall.nz, tz = wall.nx;
              const proj = mx * tx + mz * tz;
              const slideX = tx * proj, slideZ = tz * proj;
              const push = wall.dist < 0.85 ? (0.85 - wall.dist) * 0.25 : 0;
              const nxPos = sx + slideX + wall.nx * push;
              const nzPos = sz + slideZ + wall.nz * push;
              if (!collidesWithBuildings(nxPos, nzPos, obstacles) && Math.abs(proj) > 0.0001) {
                sx = nxPos;
                sz = nzPos;
                p.speed *= 0.975;
                moved = true;
              }
            }
            if (!moved) {
              if (!collidesWithBuildings(sx + mx, sz, obstacles)) {
                sx += mx;
                p.speed *= 0.95;
              } else if (!collidesWithBuildings(sx, sz + mz, obstacles)) {
                sz += mz;
                p.speed *= 0.95;
              } else {
                p.speed = Math.abs(p.speed) < 4 ? 0 : p.speed * 0.2;
                break;
              }
            }
          }
        }
        p.x = THREE.MathUtils.clamp(sx, WORLD_MIN_X, WORLD_MAX_X);
        p.z = THREE.MathUtils.clamp(sz, WORLD_MIN_Z, WORLD_MAX_Z);
      }

      if (Math.hypot(p.x - chunkAnchor.current.x, p.z - chunkAnchor.current.z) > 70) {
        chunkAnchor.current = { x: p.x, z: p.z };
        setChunkFocus({ x: p.x, z: p.z });
      }
    } else {
      p.speed *= Math.pow(0.02, dt);
      if (Math.abs(p.speed) < 0.05) p.speed = 0;
      p.wheelie *= Math.pow(0.05, dt);
      p.stoppie *= Math.pow(0.05, dt);
      p.lean *= Math.pow(0.05, dt);
    }

    if (root.current) {
      root.current.position.set(p.x, 0.025, p.z);
      root.current.rotation.y = Math.PI - p.heading;
    }

    const elapsed = state.clock.elapsedTime;
    const compassDeg = (((p.heading * 180) / Math.PI) % 360 + 360) % 360;

    if (elapsed - lastStoreSync.current > 0.085) {
      lastStoreSync.current = elapsed;
      setSpeed(Math.round(Math.abs(p.speed) * 3.6));
      setPlayerPosition(geoPoint(p.x, p.z));
      setHeading(Math.round(compassDeg) % 360);
      setBikeMotion(p.lean, p.wheelie, p.stoppie);
      setSuspensionDisplacement(Math.round(suspension.current.displacement * 1000) / 1000);
    }

    if (elapsed - lastMapSync.current.time > 0.45) {
      const moved = Math.hypot(p.x - lastMapSync.current.x, p.z - lastMapSync.current.z);
      const turned = Math.abs(((compassDeg - lastMapSync.current.heading + 540) % 360) - 180);
      if (moved > 5 || turned > 12 || lastMapSync.current.time === 0) {
        lastMapSync.current = { x: p.x, z: p.z, heading: compassDeg, time: elapsed };
        const nearbyRoads = queryGrid(spatialIndex.roads, p.x, p.z, 170);
        let d = '';
        for (const road of nearbyRoads) {
          const pts = road.geometry;
          if (!pts || pts.length < 2) continue;
          d += 'M';
          for (let i = 0; i < pts.length; i++) {
            const [rx, rz] = localPoint(pts[i]);
            const px = Math.round(rx - p.x);
            const pz = Math.round(rz - p.z);
            d += i === 0 ? `${px} ${pz}` : `L${px} ${pz}`;
          }
          d += ' ';
        }
        setMinimapRoads(d);
      }
    }

    // Camera follow (heading-up chase)
    const close = cameraMode === 'first';
    const distance = close ? 6.2 : 11.5;
    const height = close ? 2.85 : 5.6;
    view.set(p.x - Math.sin(p.heading) * distance, height, p.z + Math.cos(p.heading) * distance);
    look.set(p.x + Math.sin(p.heading) * 9, 1.35, p.z - Math.cos(p.heading) * 9);
    if (!cameraInitialized.current) {
      state.camera.position.copy(view);
      cameraInitialized.current = true;
    } else {
      state.camera.position.lerp(view, 1 - Math.exp(-dt * 6.5));
    }
    state.camera.lookAt(look);
  });

  const lights = LIGHTING[timeOfDay];
  const dusk = timeOfDay === 'dusk';

  return (
    <>
      <color attach="background" args={[lights.sky]} />
      <fog attach="fog" args={[lights.fog, 95, 340]} />
      <ambientLight intensity={lights.ambientIntensity} color={lights.ambient} />
      <hemisphereLight args={[lights.hemiSky, lights.hemiGround, dusk ? 0.55 : 1.1]} />
      <directionalLight
        position={lights.sunPos}
        intensity={lights.sunIntensity}
        color={lights.sun}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-130}
        shadow-camera-right={130}
        shadow-camera-top={130}
        shadow-camera-bottom={-130}
        shadow-bias={-0.00025}
      />
      <Ground roads={roads} />
      <group>
        {renderBuildings.map((way) => (
          <Building key={way.id} way={way} brick={brick} />
        ))}
      </group>
      <FacadeDetails buildings={renderBuildings} dusk={dusk} />
      <StreetTrees roads={roads} nearbyBuildings={treeBuildings} />
      {nearDurbar && <DurbarPlazaLife />}
      <group ref={root}>
        <Vehicle dusk={dusk} />
      </group>
      {LOCATIONS.filter((place) => place.city === 'kathmandu').map((place) => {
        const [x, z] = localPoint({ lon: place.coordinates[0], lat: place.coordinates[1] });
        return <LandmarkMarker key={place.id} x={x} z={z} label={place.name} />;
      })}
    </>
  );
}

export default function BasantapurWorld({ started, onMapReady }: { started: boolean; onMapReady: () => void }) {
  const [world, setWorld] = useState<OSMWorld | null>(null);
  const setRouteStatus = useGame((state) => state.setRouteStatus);

  useEffect(() => {
    let live = true;
    fetch('/data/kathmandu-valley-osm.json')
      .then((response) => {
        if (!response.ok) throw new Error(`World data returned ${response.status}.`);
        return response.json() as Promise<OSMWorld>;
      })
      .then((data) => {
        if (live) {
          setWorld(data);
          setRouteStatus('ready');
          onMapReady();
        }
      })
      .catch((error: unknown) => {
        if (live) setRouteStatus('error', error instanceof Error ? error.message : 'Could not load the Kathmandu world data.');
      });
    return () => {
      live = false;
    };
  }, [onMapReady, setRouteStatus]);

  return (
    <div className="basantapur-world" aria-label="Playable 3D Kathmandu Valley with mapped buildings and roads">
      <Canvas
        shadows
        dpr={[1, 1.3]}
        camera={{ position: [-14.5, 4.2, 65], fov: 52, near: 0.1, far: 600 }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
      >
        {world && <GameScene world={world} started={started} />}
      </Canvas>
      {!world && <div className="world-loading">LOADING KATHMANDU VALLEY</div>}
    </div>
  );
}
