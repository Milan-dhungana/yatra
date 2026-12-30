import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { input, useGame, type TimeOfDay } from './state';
import { LOCATIONS, getLocation, type Coordinates } from './locations';
import BikeModel from './BikeModel';
import { integrateSpeed, updateMotorcyclePhysics, getEngineRpm, type MotorcycleState } from './vehiclePhysics';
import StreetKit from './streetKit';
import Life, { type LifeRef } from './life';
import Temples, { DurbarPagoda } from './temples';
import { engineSoundUpdate, engineSoundChime, engineSoundAmbientUpdate } from './engineSound';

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

// --- Real-world Basantapur assets (tools/gis/build_basantapur_real.py) ---
// Copernicus DEM terrain + Geofabrik OSM chunks (500 m cells). Heights/widths
// carry source flags in the chunk tags (_hs/_be, width); see manifest.json.
type TerrainData = { origin: Coordinates; originElev: number; minX: number; minZ: number; step: number; cols: number; rows: number; heights: number[] };
type ChunkWater = { id: number; pts: [number, number][]; closed: boolean; kind: string; name: string };
type ChunkLandmark = { id: number; name: string; kind: string; lon: number; lat: number; building?: string };
type ChunkPayload = {
  buildings?: Array<{ id: number; pts: [number, number][]; h: number; hs: string; be: number; bt: string; name?: string; tags?: Record<string, string> }>;
  roads?: Array<{ id: number; pts: [number, number][]; cls: string; w: number; ws: string; bridge?: boolean; name?: string }>;
  water?: ChunkWater[];
  landmarks?: ChunkLandmark[];
};
// Bounds match the real OSM/DEM crop exported in tools/gis/build_basantapur_real.py.
// They describe source coverage, not a claimed administrative valley boundary.
const REAL_BBOX = { minLon: 85.242748, maxLon: 85.429859, minLat: 27.644454, maxLat: 27.819797 };
const CHUNK_M = 500;
// Phone/low-power profile: smaller draw radii, no shadow map, plus-shaped chunk fetch.
const LOW_POWER = typeof navigator !== 'undefined' && (navigator.hardwareConcurrency <= 4 || (typeof window !== 'undefined' && window.innerWidth < 820));

// Food-delivery loop: real Basantapur places (OSM landmark coordinates).
type DeliveryPlace = { name: string; coord: Coordinates };
const DELIVERY_PLACES: Record<string, DeliveryPlace> = {
  durbar: { name: 'Kathmandu Durbar Square', coord: [85.30843, 27.7041] },
  dharahara: { name: 'Dharahara', coord: [85.31245, 27.70072] },
  sankata: { name: 'Sankata Temple', coord: [85.311928, 27.702054] },
  bhagwati: { name: 'Bhagwati Mandir', coord: [85.309458, 27.703826] },
  ganesh: { name: 'Ganesh Temple Sundhara', coord: [85.312841, 27.702087] },
};
const DELIVERY_ORDERS = [
  { from: 'durbar', to: 'dharahara', item: 'Steamed momos ×8' },
  { from: 'dharahara', to: 'sankata', item: 'Thukpa noodle soup' },
  { from: 'sankata', to: 'bhagwati', item: 'Sel roti + alu tama' },
  { from: 'bhagwati', to: 'ganesh', item: 'Newari khaja set' },
  { from: 'ganesh', to: 'durbar', item: 'Juju dhau (curd)' },
];
let TERRAIN_GRID: TerrainData | null = null;
function groundHeight(x: number, z: number) {
  const t = TERRAIN_GRID;
  if (!t) return 0;
  const fx = (x - t.minX) / t.step, fz = (z - t.minZ) / t.step;
  if (fx < 0 || fz < 0 || fx > t.cols - 1 || fz > t.rows - 1) return 0;
  const x0 = Math.min(Math.floor(fx), t.cols - 2), z0 = Math.min(Math.floor(fz), t.rows - 2);
  const tx = fx - x0, tz = fz - z0;
  const h = (r: number, c: number) => t.heights[r * t.cols + c];
  return (h(z0, x0) * (1 - tx) + h(z0, x0 + 1) * tx) * (1 - tz) + (h(z0 + 1, x0) * (1 - tx) + h(z0 + 1, x0 + 1) * tx) * tz;
}

const ORIGIN: Coordinates = [85.30845, 27.7045];
const METRES_PER_DEGREE = 111_320;
const COS_LAT = Math.cos((ORIGIN[1] * Math.PI) / 180);

function localPoint(point: OSMPoint) {
  return [
    (point.lon - ORIGIN[0]) * METRES_PER_DEGREE * COS_LAT,
    -(point.lat - ORIGIN[1]) * METRES_PER_DEGREE,
  ] as const;
}

const coverageMin = localPoint({ lon: REAL_BBOX.minLon, lat: REAL_BBOX.maxLat });
const coverageMax = localPoint({ lon: REAL_BBOX.maxLon, lat: REAL_BBOX.minLat });
const WORLD_MIN_X = coverageMin[0], WORLD_MAX_X = coverageMax[0];
const WORLD_MIN_Z = coverageMin[1], WORLD_MAX_Z = coverageMax[1];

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
    // Long diagonal roads can cover a huge rectangular bbox while crossing
    // only a thin corridor. Index those by points along the road instead of
    // putting the whole way in its center tile (which made the rest invisible).
    if ((gx1 - gx0 + 1) * (gz1 - gz0 + 1) > 400) {
      if (isRoad) {
        const indexedKeys = new Set<string>();
        for (let i = 1; i < geometry.length; i++) {
          const a = localPoint(geometry[i - 1]), b = localPoint(geometry[i]);
          const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const steps = Math.max(1, Math.ceil(length / (GRID_SIZE * 0.35)));
          for (let step = 0; step <= steps; step++) {
            const t = step / steps;
            const gx = Math.floor((a[0] + (b[0] - a[0]) * t) / GRID_SIZE);
            const gz = Math.floor((a[1] + (b[1] - a[1]) * t) / GRID_SIZE);
            const key = gridKey(gx, gz);
            if (indexedKeys.has(key)) continue;
            indexedKeys.add(key);
            const list = grid.get(key) ?? [];
            list.push(record); grid.set(key, list);
          }
        }
      } else {
        const key = gridKey(Math.floor(record.cx / GRID_SIZE), Math.floor(record.cz / GRID_SIZE));
        const list = grid.get(key) ?? [];
        list.push(record); grid.set(key, list);
      }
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
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const lenSq = dx * dx + dz * dz;
      const t = lenSq > 0 ? THREE.MathUtils.clamp(((x - a[0]) * dx + (z - a[1]) * dz) / lenSq, 0, 1) : 0;
      const px = x - (a[0] + t * dx), pz = z - (a[1] + t * dz);
      const d2 = px * px + pz * pz;
      if (d2 < nearestSq) nearestSq = d2;
      if (nearestSq < r2) return true;
    }
    // Ray casting is only complete after every edge has been visited. Returning
    // during the loop treats a temporary odd crossing as a final inside result,
    // which creates large phantom collision regions on concave footprints.
    if (inside) return true;
  }
  return false;
}

function ColliderDebug({ buildings }: { buildings: OSMWay[] }) {
  const geometry = useMemo(() => {
    const vertices: number[] = [];
    for (const building of buildings) {
      const pts = building.geometry;
      if (!pts || pts.length < 4) continue;
      for (let i = 0; i < pts.length; i++) {
        const [ax, az] = localPoint(pts[i]);
        const [bx, bz] = localPoint(pts[(i + 1) % pts.length]);
        vertices.push(ax, groundHeight(ax, az) + 0.28, az, bx, groundHeight(bx, bz) + 0.28, bz);
      }
    }
    const result = new THREE.BufferGeometry();
    result.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    return result;
  }, [buildings]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const boundary = useMemo(() => {
    const y = 0.35;
    const corners = [
      [WORLD_MIN_X, y, WORLD_MIN_Z], [WORLD_MAX_X, y, WORLD_MIN_Z],
      [WORLD_MAX_X, y, WORLD_MAX_Z], [WORLD_MIN_X, y, WORLD_MAX_Z],
    ];
    const result = new THREE.BufferGeometry();
    result.setAttribute('position', new THREE.Float32BufferAttribute(corners.flatMap((corner, i) => [...corner, ...corners[(i + 1) % corners.length]]), 3));
    return result;
  }, []);
  useEffect(() => () => boundary.dispose(), [boundary]);

  return <>
    <lineSegments geometry={geometry} frustumCulled={false} renderOrder={20}>
      <lineBasicMaterial color="#ff334f" depthTest={false} transparent opacity={0.95} />
    </lineSegments>
    <lineSegments geometry={boundary} frustumCulled={false} renderOrder={21}>
      <lineBasicMaterial color="#ffd34e" depthTest={false} />
    </lineSegments>
    <Html position={[0, 12, 0]} center>
      <div style={{ padding: '6px 9px', color: '#fff', background: 'rgba(20,20,20,.82)', font: '12px monospace', whiteSpace: 'nowrap' }}>
        B DEBUG · red: building footprints · yellow: map boundary
      </div>
    </Html>
  </>;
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

// Sun-warmed, locally familiar brick tones. The old dark red palette made
// nearby facades overpower the street and shaded the whole view crimson.
const BRICK_COLORS = ['#f1c8b2', '#ecc0a6', '#f2d0b6', '#e7b8a0', '#efc3a7'];
const PLASTER_COLORS = ['#d8c6a8', '#e6dcc4', '#cbb493', '#dcb49a', '#e0cdb2'];
function stableStyle(id: number, tags: Record<string, string>): { color: string; plaster: boolean } {
  if (isReligious(tags)) return { color: '#a7462b', plaster: false };
  const h = Math.abs(id) % 10;
  if (tags.tourism === 'hotel' || tags.hotel) return h < 5 ? { color: BRICK_COLORS[id % BRICK_COLORS.length], plaster: false } : { color: PLASTER_COLORS[id % PLASTER_COLORS.length], plaster: true };
  if (/commercial|retail|market/i.test(`${tags.building} ${tags.shop}`)) return h < 6 ? { color: BRICK_COLORS[(id + 1) % BRICK_COLORS.length], plaster: false } : { color: PLASTER_COLORS[(id + 2) % PLASTER_COLORS.length], plaster: true };
  if (tags.building && /office|bank/.test(tags.building)) return { color: '#7c5a4c', plaster: false };
  // Ordinary houses: mix of brick (40%) and plaster washes (60%)
  if (h < 4) return { color: BRICK_COLORS[Math.abs(id) % BRICK_COLORS.length], plaster: false };
  return { color: PLASTER_COLORS[Math.abs(id) % PLASTER_COLORS.length], plaster: true };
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
  context.fillStyle = '#c88869';
  context.fillRect(0, 0, 512, 512);
  const colors = ['#d19171', '#c37a5f', '#d99a7a', '#bd7057', '#d08a68'];
  for (let y = 0; y < 512; y += 28) {
    const offset = Math.floor(y / 28) % 2 ? 30 : 0;
    for (let x = -offset; x < 512; x += 60) {
      context.fillStyle = colors[Math.abs((x * 3 + y * 5) >> 3) % colors.length];
      context.fillRect(x + 1, y + 1, 58, 26);
      context.fillStyle = 'rgba(65,43,34,.34)';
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

function makePlasterTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#e9dfca';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) {
    const shades = ['rgba(190,165,130,.16)', 'rgba(220,205,175,.18)', 'rgba(165,145,115,.12)', 'rgba(235,225,205,.2)'];
    ctx.fillStyle = shades[i % shades.length];
    ctx.beginPath();
    ctx.ellipse(Math.random() * 256, Math.random() * 256, 6 + Math.random() * 22, 4 + Math.random() * 14, Math.random() * 3, 0, 7);
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(120,100,80,.10)';
  for (let i = 0; i < 500; i++) ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(0.12, 0.34);
  return texture;
}

function makeBrickBumpTexture() {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#555555'; ctx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 28) {
    const offset = Math.floor(y / 28) % 2 ? 30 : 0;
    for (let x = -offset; x < 512; x += 60) {
      ctx.fillStyle = '#a8a8a8'; ctx.fillRect(x + 1, y + 1, 58, 26);
      ctx.fillStyle = '#d0d0d0'; ctx.fillRect(x + 1, y + 1, 58, 2);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(0.12, 0.34);
  return texture;
}

function makePlasterBumpTexture() {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#999999'; ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1100; i++) {
    const value = 105 + Math.floor(Math.random() * 55);
    ctx.fillStyle = `rgb(${value},${value},${value})`;
    const size = 2 + Math.random() * 12;
    ctx.fillRect(Math.random() * 256, Math.random() * 256, size, size * 0.7);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(0.12, 0.34);
  return texture;
}

function makeShopSignTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#23473b'; ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = '#9d3f2b'; ctx.fillRect(0, 0, 512, 14);
  ctx.strokeStyle = '#e4bd72'; ctx.lineWidth = 5; ctx.strokeRect(7, 7, 498, 114);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f4e6c9'; ctx.font = 'bold 46px "Noto Sans Devanagari", sans-serif';
  ctx.fillText('नेपाली पसल', 256, 54);
  ctx.fillStyle = '#e4bd72'; ctx.font = 'bold 17px Arial, sans-serif';
  ctx.fillText('TEA  ·  MOMO  ·  GROCERIES', 256, 96);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function Building({ way, brick, plaster, brickBump, plasterBump }: { way: OSMWay; brick: THREE.CanvasTexture; plaster: THREE.CanvasTexture; brickBump: THREE.CanvasTexture; plasterBump: THREE.CanvasTexture }) {
  const points = useMemo(() => way.geometry ?? [], [way]);
  const tags = way.tags ?? {};
  const height = buildingHeight(tags, way.id);
  const baseY = Number.parseFloat(tags._be ?? '0') || 0;
  const religious = isReligious(tags);
  const style = stableStyle(way.id, tags);
  const color = style.color;
  const geometry = useMemo(() => {
    if (points.length < 4) return null;
    const shape = shapeFor(points);
    const built = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, curveSegments: 1 });
    built.rotateX(-Math.PI / 2);
    built.computeVertexNormals();
    return built;
  }, [points, height]);
  const locals = useMemo(() => points.map((p) => { const [x, z] = localPoint(p); return [x, z] as [number, number]; }), [points]);
  const metrics = useMemo(() => {
    if (locals.length < 4) return null;
    let area = 0, minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    locals.forEach(([x, z], i) => {
      const [nx, nz] = locals[(i + 1) % locals.length];
      area += x * nz - nx * z;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    });
    return { area: Math.abs(area / 2), spanX: maxX - minX, spanZ: maxZ - minZ };
  }, [locals]);
  // Roof variety: small/low houses get a tiled hip roof, larger buildings a
  // flat slab roof (religious buildings keep their tiered pagoda roofs).
  const hipRoof = !religious && !!metrics && metrics.area < 420 && metrics.area > 25 && height < 15 && Math.abs(way.id) % 5 !== 0;
  const roofGeometry = useMemo(() => {
    if (points.length < 4 || !metrics) return null;
    if (hipRoof) {
      const cx = locals.reduce((s, p) => s + p[0], 0) / locals.length;
      const cz = locals.reduce((s, p) => s + p[1], 0) / locals.length;
      const roofH = THREE.MathUtils.clamp(Math.min(metrics.spanX, metrics.spanZ) * 0.3, 1.3, 3.2);
      const pos: number[] = [];
      const ring = locals.map(([x, z]) => [cx + (x - cx) * 1.14, cz + (z - cz) * 1.14] as [number, number]);
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length];
        pos.push(cx, height + roofH, cz, a[0], height + 0.03, a[1], b[0], height + 0.03, b[1]);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      return g;
    }
    const roof = new THREE.ShapeGeometry(shapeFor(points));
    roof.rotateX(-Math.PI / 2);
    return roof;
  }, [points, locals, metrics, height, hipRoof]);
  const roofTileGeometry = useMemo(() => {
    if (!hipRoof || !metrics) return null;
    const cx = locals.reduce((sum, point) => sum + point[0] / locals.length, 0);
    const cz = locals.reduce((sum, point) => sum + point[1] / locals.length, 0);
    const roofH = THREE.MathUtils.clamp(Math.min(metrics.spanX, metrics.spanZ) * 0.3, 1.3, 3.2);
    const vertices: number[] = [];
    const rows = Math.max(3, Math.min(9, Math.floor(Math.max(metrics.spanX, metrics.spanZ) / 1.25)));
    for (let i = 0; i < locals.length; i++) {
      const a = locals[i], b = locals[(i + 1) % locals.length];
      for (let row = 1; row <= rows; row++) {
        const t = row / (rows + 0.2);
        const ax = cx + (a[0] - cx) * t, az = cz + (a[1] - cz) * t;
        const bx = cx + (b[0] - cx) * t, bz = cz + (b[1] - cz) * t;
        const y = height + roofH * (1 - t) + 0.025;
        vertices.push(ax, y, az, bx, y, bz);
      }
    }
    const result = new THREE.BufferGeometry();
    result.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    return result;
  }, [hipRoof, locals, metrics, height]);
  useEffect(
    () => () => {
      geometry?.dispose();
      roofGeometry?.dispose();
      roofTileGeometry?.dispose();
    },
    [geometry, roofGeometry, roofTileGeometry],
  );
  // Taleju Temple footprint is replaced by the detailed DurbarPagoda model
  // (collision still uses this footprint via the spatial index).
  if (/taleju/i.test(tags.name ?? '')) return null;
  if (!geometry || !roofGeometry) return null;
  const center = points.reduce<[number, number]>(
    (sum, point) => {
      const [x, z] = localPoint(point);
      return [sum[0] + x / points.length, sum[1] + z / points.length];
    },
    [0, 0],
  );
  const pagodaBase = Math.max(height, 7.5);
  const rooftopTank = !religious && height > 5 && Math.abs(way.id) % 6 === 0 && !!metrics && metrics.area > 38;
  const roofColor = religious ? '#552a20' : hipRoof ? ['#7a3b2a', '#6e3a2c', '#8a4a30', '#5d4a3e'][Math.abs(way.id) % 4] : ['#57382a', '#4e4238', '#63503e'][Math.abs(way.id) % 3];
  return (
    <group position={[0, baseY, 0]}>
      <mesh geometry={geometry}>
        <meshStandardMaterial map={style.plaster ? plaster : brick} bumpMap={style.plaster ? plasterBump : brickBump} bumpScale={style.plaster ? 0.045 : 0.075} color={color} roughness={style.plaster ? 0.94 : 0.9} side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={roofGeometry} position={hipRoof ? [0, 0, 0] : [0, height + 0.035, 0]} castShadow={!hipRoof}>
        <meshStandardMaterial color={roofColor} roughness={1} side={THREE.DoubleSide} flatShading={hipRoof} />
      </mesh>
      {roofTileGeometry && <lineSegments geometry={roofTileGeometry} renderOrder={2}>
        <lineBasicMaterial color="#3e2921" transparent opacity={0.48} />
      </lineSegments>}
      {rooftopTank && <group position={[center[0] + metrics!.spanX * 0.19, height, center[1] - metrics!.spanZ * 0.16]}>
        <mesh position={[0, 0.12, 0]} castShadow><boxGeometry args={[1.45, 0.24, 1.35]} /><meshStandardMaterial color="#8d8878" roughness={0.94} /></mesh>
        <mesh position={[0, 0.92, 0]} castShadow><cylinderGeometry args={[0.58, 0.62, 1.38, 12]} /><meshStandardMaterial color="#334a48" roughness={0.58} metalness={0.12} /></mesh>
        <mesh position={[0, 1.63, 0]}><cylinderGeometry args={[0.57, 0.57, 0.08, 12]} /><meshStandardMaterial color="#263b39" roughness={0.65} /></mesh>
      </group>}
      {religious && <PagodaRoof x={center[0]} z={center[1]} y={pagodaBase} id={way.id} size={Math.max(...points.map((p) => localPoint(p)[0]), -Infinity) - Math.min(...points.map((p) => localPoint(p)[0]), Infinity)} />}
    </group>
  );
}

function PagodaRoof({ x, z, y, id, size = 6 }: { x: number; z: number; y: number; id: number; size?: number }) {
  const width = THREE.MathUtils.clamp(size * 0.42, 2.4, 7) + (id % 2) * 0.3;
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
  const shopSignTexture = useMemo(makeShopSignTexture, []);
  const { windows, frames, bands, doors, bays, shutters, awningsF, signs } = useMemo(() => {
    const items: THREE.Matrix4[] = [];
    const timber: THREE.Matrix4[] = [];
    const bandItems: THREE.Matrix4[] = [];
    const doorItems: THREE.Matrix4[] = [];
    const bayItems: THREE.Matrix4[] = [];
    const shutterItems: THREE.Matrix4[] = [];
    const awningItems: THREE.Matrix4[] = [];
    const signItems: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();
    dummy.rotation.order = 'YXZ';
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
      const baseY = Number.parseFloat(tags._be ?? '0') || 0;
      const isShop = Boolean(tags.shop) || /commercial|retail|market|hotel/.test(`${tags.building} ${tags.shop} ${tags.tourism ?? ''}`);
      // OSM building rings are usually closed, but some are not. Include the
      // closing edge in either case so every side receives the same details.
      const edgeCount = points.length > 2 && points[0].lon === points[points.length - 1].lon && points[0].lat === points[points.length - 1].lat
        ? points.length - 1 : points.length;
      for (let index = 0; index < edgeCount; index++) {
        const [ax, az] = localPoint(points[index]);
        const [bx, bz] = localPoint(points[(index + 1) % points.length]);
        const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz);
        if (length < 2.2) continue;
        const count = Math.min(6, Math.floor(length / 1.9));
        const mx = (ax + bx) / 2, mz = (az + bz) / 2;
        // Derive the facade normal from this exact wall edge. A centroid ray
        // is unreliable on concave OSM footprints and rotated cornices out
        // into the street on those buildings.
        const tangentX = dx / length, tangentZ = dz / length;
        let normalX = -tangentZ, normalZ = tangentX;
        if ((mx - center[0]) * normalX + (mz - center[1]) * normalZ < 0) {
          normalX *= -1; normalZ *= -1;
        }
        const yaw = Math.atan2(normalX, normalZ);
        for (let floor = 0; floor < floors; floor++) {
          // Repeated timber cornices give the flat OSM footprint a readable
          // Newari floor rhythm, without creating a separate draw call per wall.
          dummy.position.set(mx, baseY + (floor + 1) * 2.72, mz);
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.set(length + 0.06, 0.12, 0.16);
          dummy.updateMatrix();
          bandItems.push(dummy.matrix.clone());
          for (let column = 0; column < count; column++) {
            const t = (column + 1) / (count + 1);
            // Skip ground-floor middle slot for a door
            if (floor === 0 && column === Math.floor(count / 2)) {
              dummy.position.set(ax + dx * t, baseY + 1.1, az + dz * t);
              dummy.rotation.set(0, yaw, 0);
              dummy.scale.set(1.05, 2.2, 1.4);
              dummy.updateMatrix();
              doorItems.push(dummy.matrix.clone());
              if (isShop) {
                // Shopfront: roller shutter + sloped awning over the pavement
                const ox = Math.sin(yaw), oz = Math.cos(yaw);
                dummy.position.set(ax + dx * t + ox * 0.1, baseY + 1.12, az + dz * t + oz * 0.1);
                dummy.rotation.set(0, yaw, 0);
                dummy.scale.set(2.3, 2.05, 1.7);
                dummy.updateMatrix();
                shutterItems.push(dummy.matrix.clone());
                // A shop shade is a thin canopy projecting from the facade.
                // The previous 1.15 m vertical scale made it look like a solid
                // floating slab when viewed close to the wall.
                dummy.position.set(ax + dx * t + ox * 0.58, baseY + 2.42, az + dz * t + oz * 0.58);
                dummy.rotation.set(0.2, yaw, 0);
                dummy.scale.set(2.25, 0.08, 1.05);
                dummy.updateMatrix();
                awningItems.push(dummy.matrix.clone());
                dummy.position.set(ax + dx * t + ox * 0.13, baseY + 3.03, az + dz * t + oz * 0.13);
                dummy.rotation.set(0, yaw, 0);
                dummy.scale.set(2.15, 0.48, 0.12);
                dummy.updateMatrix();
                signItems.push(dummy.matrix.clone());
              }
              continue;
            }
            dummy.position.set(ax + dx * t, baseY + 1.35 + floor * 2.7, az + dz * t);
            dummy.rotation.set(0, yaw, 0);
            dummy.scale.set(0.88, 0.95, 1);
            dummy.updateMatrix();
            items.push(dummy.matrix.clone());
            const baseX = dummy.position.x, baseWinY = dummy.position.y, baseZ = dummy.position.z, frameYaw = dummy.rotation.y;
            const frame = (offsetX: number, offsetY: number, width: number, frameHeight: number) => {
              dummy.position.set(baseX + Math.cos(frameYaw) * offsetX, baseWinY + offsetY, baseZ - Math.sin(frameYaw) * offsetX);
              dummy.scale.set(width, frameHeight, 1.5);
              dummy.updateMatrix();
              timber.push(dummy.matrix.clone());
            };
            frame(-0.47, 0, 0.08, 1.08);
            frame(0.47, 0, 0.08, 1.08);
            frame(0, -0.5, 1.02, 0.08);
            frame(0, 0.5, 1.02, 0.08);
            frame(0, 0, 0.055, 0.95);
            // Small lattice bars evoke carved timber window screens at street scale.
            for (const yOffset of [-0.18, 0.12]) frame(0, yOffset, 0.78, 0.045);
            for (const xOffset of [-0.16, 0.16]) frame(xOffset, 0, 0.045, 0.82);
            frame(0, -0.59, 1.16, 0.1);
            // Carved timber lintel above the window (Newari front detail)
            dummy.position.set(baseX, baseWinY + 0.68, baseZ);
            dummy.rotation.set(0, frameYaw, 0);
            dummy.scale.set(1.22, 0.17, 1.8);
            dummy.updateMatrix();
            timber.push(dummy.matrix.clone());
            // Protruding carved bay window on alternate upper windows
            if (floor >= 1 && column % 2 === 0 && !isShop) {
              const ox = Math.sin(frameYaw), oz = Math.cos(frameYaw);
              dummy.position.set(baseX + ox * 0.08, baseWinY, baseZ + oz * 0.08);
              dummy.rotation.set(0, frameYaw, 0);
              dummy.scale.set(0.88, 1.16, 0.18);
              dummy.updateMatrix();
              bayItems.push(dummy.matrix.clone());
            }
          }
        }
      }
    }
    return { windows: items, frames: timber, bands: bandItems, doors: doorItems, bays: bayItems, shutters: shutterItems, awningsF: awningItems, signs: signItems };
  }, [buildings]);

  const mesh = useRef<THREE.InstancedMesh>(null);
  const frameMesh = useRef<THREE.InstancedMesh>(null);
  const bandMesh = useRef<THREE.InstancedMesh>(null);
  const doorMesh = useRef<THREE.InstancedMesh>(null);
  const bayMesh = useRef<THREE.InstancedMesh>(null);
  const shutterMesh = useRef<THREE.InstancedMesh>(null);
  const awningMesh = useRef<THREE.InstancedMesh>(null);
  const signMesh = useRef<THREE.InstancedMesh>(null);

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
    if (!bandMesh.current) return;
    bands.forEach((matrix, index) => bandMesh.current?.setMatrixAt(index, matrix));
    bandMesh.current.instanceMatrix.needsUpdate = true;
    bandMesh.current.count = bands.length;
  }, [bands]);
  useEffect(() => {
    if (!doorMesh.current) return;
    doors.forEach((matrix, index) => doorMesh.current?.setMatrixAt(index, matrix));
    doorMesh.current.instanceMatrix.needsUpdate = true;
    doorMesh.current.count = doors.length;
  }, [doors]);
  useEffect(() => {
    if (bayMesh.current) { bays.forEach((m, i) => bayMesh.current?.setMatrixAt(i, m)); bayMesh.current.instanceMatrix.needsUpdate = true; bayMesh.current.count = bays.length; }
    if (shutterMesh.current) { shutters.forEach((m, i) => shutterMesh.current?.setMatrixAt(i, m)); shutterMesh.current.instanceMatrix.needsUpdate = true; shutterMesh.current.count = shutters.length; }
    if (awningMesh.current) {
      awningsF.forEach((m, i) => awningMesh.current?.setMatrixAt(i, m));
      awningMesh.current.instanceMatrix.needsUpdate = true; awningMesh.current.count = awningsF.length;
      awningsF.forEach((_, i) => awningMesh.current?.setColorAt(i, new THREE.Color(['#8a4a34', '#3f6b7a', '#7a5a3a'][i % 3])));
      if (awningMesh.current.instanceColor) awningMesh.current.instanceColor.needsUpdate = true;
    }
    if (signMesh.current) {
      signs.forEach((matrix, index) => signMesh.current?.setMatrixAt(index, matrix));
      signMesh.current.instanceMatrix.needsUpdate = true;
      signMesh.current.count = signs.length;
    }
  }, [bays, shutters, awningsF, signs]);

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
      <instancedMesh ref={bandMesh} args={[undefined, undefined, Math.max(1, bands.length)]} count={bands.length} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#a87850" roughness={0.9} />
      </instancedMesh>
      <instancedMesh ref={doorMesh} args={[undefined, undefined, Math.max(1, doors.length)]} count={doors.length} frustumCulled={false}>
        <boxGeometry args={[1, 1, 0.07]} />
        <meshStandardMaterial color="#3f291b" roughness={0.9} />
      </instancedMesh>
      <instancedMesh ref={bayMesh} args={[undefined, undefined, Math.max(1, bays.length)]} count={bays.length} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#62432b" roughness={0.85} />
      </instancedMesh>
      <instancedMesh ref={shutterMesh} args={[undefined, undefined, Math.max(1, shutters.length)]} count={shutters.length} frustumCulled={false}>
        <boxGeometry args={[1, 1, 0.08]} />
        <meshStandardMaterial color="#7e8b93" roughness={0.65} metalness={0.35} />
      </instancedMesh>
      <instancedMesh ref={awningMesh} args={[undefined, undefined, Math.max(1, awningsF.length)]} count={awningsF.length} frustumCulled={false}>
        <boxGeometry args={[1, 1, 0.06]} />
        <meshStandardMaterial roughness={0.9} side={THREE.DoubleSide} />
      </instancedMesh>
      <instancedMesh ref={signMesh} args={[undefined, undefined, Math.max(1, signs.length)]} count={signs.length} frustumCulled={false}>
        <boxGeometry args={[1, 1, 0.08]} />
        <meshStandardMaterial map={shopSignTexture} color="#ffffff" roughness={0.82} />
      </instancedMesh>
    </>
  );
}

function HeroHouseFront({ way }: { way: OSMWay | null }) {
  const facade = useMemo(() => {
    if (!way || (way.geometry?.length ?? 0) < 4) return null;
    const points = way.geometry!;
    const center = points.reduce<[number, number]>((sum, point) => {
      const [x, z] = localPoint(point); return [sum[0] + x / points.length, sum[1] + z / points.length];
    }, [0, 0]);
    let best: { x: number; z: number; dx: number; dz: number; length: number } | null = null;
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = localPoint(points[i - 1]), [bx, bz] = localPoint(points[i]);
      const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz);
      if (!best || length > best.length) best = { x: (ax + bx) / 2, z: (az + bz) / 2, dx, dz, length };
    }
    if (!best || best.length < 4) return null;
    let nx = -best.dz / best.length, nz = best.dx / best.length;
    if ((center[0] - best.x) * nx + (center[1] - best.z) * nz > 0) { nx *= -1; nz *= -1; }
    const yaw = Math.atan2(nx, nz);
    const width = Math.min(best.length * 0.82, 7.2);
    return { x: best.x + nx * 0.035, z: best.z + nz * 0.035, yaw, width, baseY: Number.parseFloat(way.tags?._be ?? '0') || 0 };
  }, [way]);
  if (!way || !facade) return null;
  const height = buildingHeight(way.tags ?? {}, way.id);
  const windowX = facade.width * 0.27;
  return (
    <group position={[facade.x, facade.baseY, facade.z]} rotation={[0, facade.yaw, 0]}>
      {[ -windowX, windowX ].map((x) => (
        <group key={x} position={[x, Math.min(3.35, height - 1.7), 0]}>
          <mesh position={[0, 0, 0.06]}><boxGeometry args={[0.86, 1.05, 0.08]} /><meshStandardMaterial color="#263a3a" roughness={0.62} /></mesh>
          <mesh position={[0, 0, 0.13]}><boxGeometry args={[1.05, 1.2, 0.09]} /><meshStandardMaterial color="#986a43" roughness={0.92} wireframe /></mesh>
          <mesh position={[0, 0.69, 0.16]}><boxGeometry args={[1.2, 0.16, 0.24]} /><meshStandardMaterial color="#67452f" roughness={0.9} /></mesh>
          <mesh position={[0, -0.64, 0.22]}><boxGeometry args={[1.16, 0.14, 0.38]} /><meshStandardMaterial color="#93653d" roughness={0.9} /></mesh>
        </group>
      ))}
      <mesh position={[0, 1.07, 0.12]}><boxGeometry args={[1.08, 2.12, 0.1]} /><meshStandardMaterial color="#422a1d" roughness={0.9} /></mesh>
      <mesh position={[0, 2.24, 0.19]}><boxGeometry args={[1.48, 0.2, 0.27]} /><meshStandardMaterial color="#9e7048" roughness={0.9} /></mesh>
      <mesh position={[0, 2.39, 0.21]}><boxGeometry args={[facade.width, 0.12, 0.54]} /><meshStandardMaterial color="#754b30" roughness={0.95} /></mesh>
      <mesh position={[0, 4.45, 0.18]}><boxGeometry args={[facade.width, 0.18, 0.34]} /><meshStandardMaterial color="#986d48" roughness={0.9} /></mesh>
    </group>
  );
}

const ROAD_CLASS_WIDTHS: Array<[RegExp, number]> = [
  [/motorway|trunk/, 11],
  [/primary/, 9],
  [/secondary/, 8],
  [/tertiary/, 7],
  [/residential|unclassified/, 5.5],
  [/living_street|service/, 4.5],
  [/pedestrian/, 3.2],
  [/footway|path|cycleway|bridleway/, 2.4],
  [/steps/, 2.0],
  [/track/, 3.2],
];
function roadWidth(way: OSMWay) {
  // Trust the OSM width tag; ignore pipeline class-default widths (tagged _ws)
  // in favour of the wider class table below so streets read as streets.
  const ws = way.tags?._ws;
  const tagged = numberTag(way.tags?.width);
  if (tagged && tagged > 0.8 && tagged < 40 && (!ws || ws === 'osm_width')) return tagged;
  const hw = way.tags?.highway ?? '';
  for (const [re, w] of ROAD_CLASS_WIDTHS) if (re.test(hw)) return w;
  return 4.2;
}
const isMainRoad = (way: OSMWay) => /motorway|trunk|primary|secondary|tertiary/.test(way.tags?.highway ?? '');

let asphaltTex: THREE.CanvasTexture | null = null;
let pavingTex: THREE.CanvasTexture | null = null;
function getAsphaltTexture() {
  if (asphaltTex) return asphaltTex;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#3d3d40'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5200; i++) {
    const v = 52 + Math.floor(Math.random() * 38);
    g.fillStyle = `rgb(${v},${v},${v + 3})`;
    g.fillRect(Math.random() * 256, Math.random() * 256, 1.6, 1.6);
  }
  g.strokeStyle = 'rgba(28,28,30,.5)'; g.lineWidth = 1;
  for (let i = 0; i < 7; i++) {
    g.beginPath();
    let x = Math.random() * 256, y = Math.random() * 256;
    g.moveTo(x, y);
    for (let k = 0; k < 5; k++) { x += (Math.random() - 0.5) * 46; y += (Math.random() - 0.5) * 46; g.lineTo(x, y); }
    g.stroke();
  }
  asphaltTex = new THREE.CanvasTexture(canvas);
  asphaltTex.colorSpace = THREE.SRGBColorSpace;
  asphaltTex.wrapS = asphaltTex.wrapT = THREE.RepeatWrapping;
  asphaltTex.anisotropy = 8;
  return asphaltTex;
}

function getPavingTexture() {
  if (pavingTex) return pavingTex;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#aaa493'; g.fillRect(0, 0, 256, 256);
  const stones = ['#bcb4a1', '#a9a18f', '#c4baa5', '#b1a894', '#c9c0ad'];
  for (let y = 0; y < 256; y += 32) {
    const shift = (Math.floor(y / 32) % 2) * 18;
    for (let x = -shift; x < 256; x += 64) {
      g.fillStyle = stones[Math.abs((x * 5 + y * 7) >> 2) % stones.length];
      g.fillRect(x + 1, y + 1, 62, 30);
      g.strokeStyle = 'rgba(66,58,47,.34)'; g.lineWidth = 1.5;
      g.strokeRect(x + 1, y + 1, 62, 30);
    }
  }
  pavingTex = new THREE.CanvasTexture(canvas);
  pavingTex.colorSpace = THREE.SRGBColorSpace;
  pavingTex.wrapS = pavingTex.wrapT = THREE.RepeatWrapping;
  pavingTex.anisotropy = 8;
  return pavingTex;
}

// Continuous ribbon road (adapted from the supplied street.js approach):
// resampled every 4 m along the mapped centreline with smoothed (mitered)
// joins, vertices draped on the DEM terrain, junction discs at bends, kerb
// strips at both edges, and dashed centre + solid edge markings on main roads.
function Road({ way }: { way: OSMWay }) {
  const points = way.geometry ?? [];
  const width = roadWidth(way);
  const pedestrian = /pedestrian|footway|path|cycleway|steps/.test(way.tags?.highway ?? '');
  const main = isMainRoad(way);
  const bridge = Boolean(way.tags?.bridge && way.tags.bridge !== 'no');
  const lift = bridge ? 0.42 : pedestrian ? 0.025 : 0.07;

  const built = useMemo(() => {
    const raw: [number, number][] = points.map((p) => { const [x, z] = localPoint(p); return [x, z]; });
    if (raw.length < 2) return null;
    // Resample every ~4 m so the ribbon follows terrain without segment joins
    const rs: [number, number][] = [raw[0]];
    for (let i = 1; i < raw.length; i++) {
      const a = raw[i - 1], b = raw[i];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.max(1, Math.round(len / 4));
      for (let k = 1; k <= n; k++) rs.push([a[0] + (b[0] - a[0]) * (k / n), a[1] + (b[1] - a[1]) * (k / n)]);
    }
    // Smoothed direction (central difference) -> normals average through bends
    const dirs = rs.map((_, i) => {
      const a = rs[Math.max(0, i - 1)], b = rs[Math.min(rs.length - 1, i + 1)];
      const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
      return [dx / l, dz / l] as const;
    });
    const dists = [0];
    for (let i = 1; i < rs.length; i++) dists.push(dists[i - 1] + Math.hypot(rs[i][0] - rs[i - 1][0], rs[i][1] - rs[i - 1][1]));
    const half = width / 2;

    const makeStrip = (offsets: number[], yAt: (x: number, z: number, off: number) => number, uvScale = 7) => {
      const pos: number[] = [], uv: number[] = [], idx: number[] = [];
      rs.forEach(([x, z], i) => {
        const [dx, dz] = dirs[i];
        const nx = -dz, nz = dx;
        for (const off of offsets) {
          const px = x + nx * off, pz = z + nz * off;
          pos.push(px, yAt(px, pz, off), pz);
          uv.push(offsets.length === 2 ? (off === offsets[0] ? 0 : 1) : (off + half) / width, dists[i] / uvScale);
        }
        if (i > 0) {
          const cols = offsets.length, base = (i - 1) * cols;
          for (let c = 0; c < cols - 1; c++) {
            const a = base + c, b = a + cols;
            idx.push(a, a + 1, b, a + 1, b + 1, b);
          }
        }
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    };

    const roadY = (x: number, z: number) => groundHeight(x, z) + lift;
    const roadGeo = makeStrip([-half, half], roadY);

    // Junction discs at original polyline vertices with a real bend
    const discPos: number[] = Array.from(roadGeo.attributes.position.array as Float32Array);
    const discUv: number[] = Array.from(roadGeo.attributes.uv.array as Float32Array);
    const discIdx: number[] = Array.from(roadGeo.index!.array);
    const vertexSet = new Set<string>();
    for (const [x, z] of raw) vertexSet.add(`${Math.round(x * 2)},${Math.round(z * 2)}`);
    raw.forEach(([x, z], vi) => {
      if (vi === 0 || vi === raw.length - 1) return;
      const centerIdx = discPos.length / 3;
      discPos.push(x, roadY(x, z) + 0.005, z); discUv.push(0.5, 0.5);
      const R = half + 0.12, N = 10;
      for (let k = 0; k < N; k++) {
        const a = (k / N) * Math.PI * 2;
        const px = x + Math.cos(a) * R, pz = z + Math.sin(a) * R;
        discPos.push(px, roadY(px, pz) + 0.005, pz); discUv.push(0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5);
        discIdx.push(centerIdx, centerIdx + 1 + ((k + 1) % N), centerIdx + 1 + k);
      }
    });
    void vertexSet;
    const junctionGeo = new THREE.BufferGeometry();
    junctionGeo.setAttribute('position', new THREE.Float32BufferAttribute(discPos, 3));
    junctionGeo.setAttribute('uv', new THREE.Float32BufferAttribute(discUv, 2));
    junctionGeo.setIndex(discIdx);
    junctionGeo.computeVertexNormals();

    // Kerbs: raised strips just outside each edge (offsets -half-0.32..-half, half..half+0.32)
    const kerbGeo = pedestrian ? null : makeStrip([-half - 0.32, -half, half, half + 0.32], (x, z, off) =>
      groundHeight(x, z) + lift + (Math.abs(off) > half ? 0.015 : 0.085));
    // Kerb strip indices connect -half-0.32..-half and half..half+0.32 but also
    // across the road (middle quad) — rebuild indices with only the side strips:
    if (kerbGeo) {
      const cols = 4, idx: number[] = [];
      for (let i = 1; i < rs.length; i++) {
        const base = (i - 1) * cols;
        idx.push(base, base + 1, base + cols, base + 1, base + cols + 1, base + cols);
        idx.push(base + 2, base + 3, base + cols + 2, base + 3, base + cols + 3, base + cols + 2);
      }
      kerbGeo.setIndex(idx);
      kerbGeo.computeVertexNormals();
    }

    // Keep paint restrained: only arterial roads get a dashed centre line.
    // Old-town and residential streets have no lane paint or edge stripes.
    let markGeo: THREE.BufferGeometry | null = null;
    if (main && /motorway|trunk|primary/.test(way.tags?.highway ?? '')) {
      const pos: number[] = [], idx: number[] = [];
      const quad = (ax: number, az: number, bx: number, bz: number, nx: number, nz: number, off: number, halfW: number) => {
        const base = pos.length / 3;
        const ay = groundHeight(ax, az) + lift + 0.03, by = groundHeight(bx, bz) + lift + 0.03;
        pos.push(ax + nx * (off - halfW), ay, az + nz * (off - halfW), ax + nx * (off + halfW), ay, az + nz * (off + halfW),
          bx + nx * (off - halfW), by, bz + nz * (off - halfW), bx + nx * (off + halfW), by, bz + nz * (off + halfW));
        idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      };
      for (let i = 1; i < rs.length; i++) {
        const [ax, az] = rs[i - 1], [bx, bz] = rs[i];
        const [dx, dz] = dirs[i];
        const nx = -dz, nz = dx;
        const mid = (dists[i - 1] + dists[i]) / 2;
        if (mid % 9 < 3.0) quad(ax, az, bx, bz, nx, nz, 0, 0.075);
      }
      markGeo = new THREE.BufferGeometry();
      markGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      const uvs = new Float32Array((pos.length / 3) * 2);
      markGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      markGeo.setIndex(idx);
      markGeo.computeVertexNormals();
    }
    return { roadGeo: junctionGeo, kerbGeo, markGeo };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, width, lift, main]);

  useEffect(() => () => { built?.roadGeo.dispose(); built?.kerbGeo?.dispose(); built?.markGeo?.dispose(); }, [built]);
  if (!built) return null;
  const tex = pedestrian ? getPavingTexture() : getAsphaltTexture();
  return (
    <group>
      <mesh geometry={built.roadGeo} receiveShadow>
        <meshStandardMaterial map={tex} color="#ffffff" roughness={1} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
      </mesh>
      {built.kerbGeo && <mesh geometry={built.kerbGeo} receiveShadow>
        <meshStandardMaterial color={pedestrian ? '#aaa493' : '#8f8a7e'} roughness={1} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />
      </mesh>}
      {built.markGeo && (
        <mesh geometry={built.markGeo}>
          <meshBasicMaterial color="#d8c690" transparent opacity={0.75} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-4} polygonOffsetUnits={-4} />
        </mesh>
      )}
    </group>
  );
}

function StreetTrees({ roads, nearbyBuildings }: { roads: OSMWay[]; nearbyBuildings: OSMWay[] }) {
  const positions = useMemo(() => {
    const out: Array<[number, number, number]> = [];
    const motorSegments = roads
      .filter((r) => !/footway|path|cycleway|pedestrian|steps|bridleway/.test(r.tags?.highway ?? ''))
      .flatMap((r) => {
        const pts = (r.geometry ?? []).map(localPoint);
        const half = roadWidth(r) / 2;
        return pts.slice(1).map((b, i) => ({ a: pts[i], b, half }));
      });
    const clearsRoads = (x: number, z: number, margin: number) => motorSegments.every(({ a, b, half }) => {
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const u = THREE.MathUtils.clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      return Math.hypot(x - a[0] - dx * u, z - a[1] - dz * u) >= half + margin;
    });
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
        // Account for nearby bends and junction roads too; a simple offset from
        // the source road can otherwise land a tree in a crossing lane.
        if (clearsRoads(tx, tz, 2.4) && !collidesWithBuildings(tx, tz, nearbyBuildings, 1.8)) {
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
        dummy.position.set(x, groundHeight(x, z) + 1.0 * s, z);
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        trunkRef.current!.setMatrixAt(i, dummy.matrix);
      });
      trunkRef.current.count = positions.length;
      trunkRef.current.instanceMatrix.needsUpdate = true;
    }
    if (crownRef.current) {
      positions.forEach(([x, z, s], i) => {
        // Several differently sized leaf masses make each crown read as a
        // broad roadside tree instead of a single round low-poly ball.
        const clusters: [number, number, number, number, number, number][] = [
          [0, 3.05, 0, 1.0, 0.78, 0.92],
          [-0.72, 2.7, -0.2, 0.7, 0.68, 0.75],
          [0.68, 2.75, 0.22, 0.72, 0.7, 0.78],
          [-0.28, 3.45, 0.36, 0.62, 0.68, 0.66],
          [0.36, 2.45, -0.42, 0.63, 0.63, 0.68],
          [-0.46, 2.38, 0.42, 0.58, 0.61, 0.65],
          [0.15, 3.62, -0.15, 0.54, 0.57, 0.56],
        ];
        clusters.forEach(([ox, oy, oz, sx, sy, sz], k) => {
          dummy.position.set(x + ox * s, groundHeight(x, z) + oy * s, z + oz * s);
          dummy.scale.set(s * sx, s * sy, s * sz);
          dummy.updateMatrix();
          crownRef.current!.setMatrixAt(i * clusters.length + k, dummy.matrix);
          const greens = ['#526f43', '#64804c', '#718451', '#45663f', '#7d8b53'];
          crownRef.current!.setColorAt(i * clusters.length + k, new THREE.Color(greens[(i * 3 + k * 2) % greens.length]));
        });
      });
      crownRef.current.count = positions.length * 7;
      crownRef.current.instanceMatrix.needsUpdate = true;
      if (crownRef.current.instanceColor) crownRef.current.instanceColor.needsUpdate = true;
    }
  }, [positions]);

  return (
    <>
      <instancedMesh ref={trunkRef} args={[undefined, undefined, Math.max(1, positions.length)]} count={positions.length} frustumCulled={false} castShadow>
        <cylinderGeometry args={[0.13, 0.19, 2.0, 6]} />
        <meshStandardMaterial color="#5c4230" roughness={1} />
      </instancedMesh>
      <instancedMesh ref={crownRef} args={[undefined, undefined, Math.max(1, positions.length * 7)]} count={positions.length * 7} frustumCulled={false} castShadow>
        <sphereGeometry args={[1.05, 10, 7]} />
        <meshStandardMaterial color="#52734b" roughness={0.95} />
      </instancedMesh>
    </>
  );
}

type MountainProfiles = { foothills: number[]; himalaya: number[] };

function ridgeGeometry(elevations: number[], scale: number, baseline: number) {
  const shape = new THREE.Shape();
  const xAt = (i: number) => (85 + i / Math.max(1, elevations.length - 1) - ORIGIN[0]) * METRES_PER_DEGREE * COS_LAT * 0.012;
  elevations.forEach((elevation, i) => {
    const y = Math.max(0, (elevation - baseline) * scale);
    if (i === 0) shape.moveTo(xAt(i), y);
    else shape.lineTo(xAt(i), y);
  });
  shape.lineTo(xAt(elevations.length - 1), 0);
  shape.lineTo(xAt(0), 0);
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}

function snowLineGeometry(elevations: number[], scale: number, baseline: number) {
  const vertices: number[] = [];
  const xAt = (i: number) => (85 + i / Math.max(1, elevations.length - 1) - ORIGIN[0]) * METRES_PER_DEGREE * COS_LAT * 0.012;
  for (let i = 1; i < elevations.length - 1; i++) {
    if (elevations[i] < 6500) continue;
    const top = Math.max(0, (elevations[i] - baseline) * scale);
    const depth = Math.min(26, top * 0.18);
    vertices.push(xAt(i - 1), top - depth, 0.02, xAt(i), top, 0.02, xAt(i + 1), top - depth, 0.02);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function MountainSkyline({ focus, dusk }: { focus: { x: number; z: number }; dusk: boolean }) {
  const clouds = useRef<THREE.Group>(null);
  const [profiles, setProfiles] = useState<MountainProfiles | null>(null);
  useEffect(() => {
    let active = true;
    fetch('/data/real/mountain_profiles.json')
      .then((response) => { if (!response.ok) throw new Error('Mountain profile unavailable'); return response.json() as Promise<MountainProfiles>; })
      .then((data) => { if (active) setProfiles(data); })
      .catch((error) => console.warn('Could not load real mountain profile', error));
    return () => { active = false; };
  }, []);
  const foothills = useMemo(() => profiles ? ridgeGeometry(profiles.foothills, 0.035, 1304) : null, [profiles]);
  const himalaya = useMemo(() => profiles ? ridgeGeometry(profiles.himalaya, 0.035, 1304) : null, [profiles]);
  const snow = useMemo(() => profiles ? snowLineGeometry(profiles.himalaya, 0.035, 1304) : null, [profiles]);
  useEffect(() => () => { foothills?.dispose(); himalaya?.dispose(); snow?.dispose(); }, [foothills, himalaya, snow]);
  useFrame((_, delta) => { if (clouds.current) clouds.current.position.x += delta * 0.35; });
  return (
    <group position={[focus.x, 0, focus.z]}>
      {foothills && <mesh geometry={foothills} position={[0, 0, -390]}>
        <meshStandardMaterial color={dusk ? '#505d56' : '#73836f'} roughness={1} side={THREE.DoubleSide} />
      </mesh>}
      {himalaya && <mesh geometry={himalaya} position={[0, 0, -900]}>
        <meshStandardMaterial color={dusk ? '#6a7478' : '#91a3a8'} roughness={1} side={THREE.DoubleSide} />
      </mesh>}
      {snow && <mesh geometry={snow} position={[0, 0, -899.7]}>
        <meshStandardMaterial color={dusk ? '#d0c9be' : '#f2f1eb'} roughness={0.95} side={THREE.DoubleSide} />
      </mesh>}
      <group ref={clouds}>
        {Array.from({ length: 9 }, (_, i) => {
          const x = -560 + i * 140, z = -520 - (i % 3) * 75;
          const scale = 32 + (i % 4) * 8;
          return (
            <group key={i} position={[x, 120 + (i % 3) * 24, z]}>
              <mesh scale={[scale * 1.8, scale * 0.62, scale * 0.78]}>
                <sphereGeometry args={[1, 14, 9]} />
                <meshStandardMaterial color={dusk ? '#b8a99c' : '#f4f3ef'} roughness={1} />
              </mesh>
              <mesh position={[-scale * 0.78, scale * 0.22, 0]} scale={[scale, scale * 0.76, scale * 0.78]}>
                <sphereGeometry args={[1, 14, 9]} />
                <meshStandardMaterial color={dusk ? '#c8b9ac' : '#ffffff'} roughness={1} />
              </mesh>
              <mesh position={[scale * 0.68, scale * 0.14, -scale * 0.08]} scale={[scale * 1.05, scale * 0.68, scale * 0.74]}>
                <sphereGeometry args={[1, 14, 9]} />
                <meshStandardMaterial color={dusk ? '#c8b9ac' : '#faf9f5'} roughness={1} />
              </mesh>
            </group>
          );
        })}
      </group>
    </group>
  );
}

function Stall({ x, z, color, phase }: { x: number; z: number; color: string; phase: number }) {
  const goods = Array.from({ length: 9 }, (_, i) => ({
    x: -0.62 + (i % 3) * 0.62,
    z: -0.34 + Math.floor(i / 3) * 0.34,
    color: ['#d8a33a', '#a84c35', '#72904b', '#e0bf68'][Math.floor((i * 7 + phase) % 4)],
  }));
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
      {goods.map((item, index) => <mesh key={index} position={[item.x, 0.91 + (index % 2) * 0.025, item.z]} castShadow>
        <sphereGeometry args={[0.15, 8, 7]} />
        <meshStandardMaterial color={item.color} roughness={0.82} />
      </mesh>)}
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
      <mesh position={[0, 1.7, -0.055]} scale={[1, 0.56, 0.9]} castShadow>
        <sphereGeometry args={[0.2, 10, 7]} />
        <meshStandardMaterial color="#25211d" roughness={0.96} />
      </mesh>
      <mesh position={[-0.065, 1.57, 0.16]}><sphereGeometry args={[0.018, 6, 5]} /><meshStandardMaterial color="#211914" /></mesh>
      <mesh position={[0.065, 1.57, 0.16]}><sphereGeometry args={[0.018, 6, 5]} /><meshStandardMaterial color="#211914" /></mesh>
      <mesh position={[-0.25, 0.98, 0]} rotation={[0, 0, -0.16]} castShadow>
        <capsuleGeometry args={[0.075, 0.43, 3, 6]} />
        <meshStandardMaterial color={color} roughness={0.9} />
      </mesh>
      <mesh position={[0.25, 0.98, 0]} rotation={[0, 0, 0.16]} castShadow>
        <capsuleGeometry args={[0.075, 0.43, 3, 6]} />
        <meshStandardMaterial color={color} roughness={0.9} />
      </mesh>
      <mesh position={[-0.28, 0.68, 0.015]}><sphereGeometry args={[0.075, 8, 6]} /><meshStandardMaterial color="#b9855d" roughness={0.9} /></mesh>
      <mesh position={[0.28, 0.68, 0.015]}><sphereGeometry args={[0.075, 8, 6]} /><meshStandardMaterial color="#b9855d" roughness={0.9} /></mesh>
      {Math.round(phase * 10) % 3 === 0 && <group position={[0.31, 1.02, -0.12]} rotation={[0, 0, -0.12]}>
        <mesh position={[0, -0.12, 0]}><boxGeometry args={[0.36, 0.42, 0.14]} /><meshStandardMaterial color="#9a6840" roughness={0.94} /></mesh>
        <mesh position={[-0.12, 0.16, 0.04]} rotation={[0, 0, -0.22]}><boxGeometry args={[0.055, 0.4, 0.045]} /><meshStandardMaterial color="#503b2c" roughness={0.92} /></mesh>
      </group>}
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

function TerrainMesh({ terrain, texture, bumpMap }: { terrain: TerrainData | null; texture: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture }) {
  const geometry = useMemo(() => {
    if (!terrain) return null;
    const geo = new THREE.PlaneGeometry((terrain.cols - 1) * terrain.step, (terrain.rows - 1) * terrain.step, terrain.cols - 1, terrain.rows - 1);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setY(i, terrain.heights[i] ?? 0);
    geo.computeVertexNormals();
    return geo;
  }, [terrain]);
  useEffect(() => () => geometry?.dispose(), [geometry]);
  if (!terrain || !geometry) return null;
  const cx = terrain.minX + ((terrain.cols - 1) * terrain.step) / 2;
  const cz = terrain.minZ + ((terrain.rows - 1) * terrain.step) / 2;
  return (
    <mesh geometry={geometry} position={[cx, 0, cz]} receiveShadow>
      <meshStandardMaterial map={texture} bumpMap={bumpMap} bumpScale={0.045} roughness={1} />
    </mesh>
  );
}

function Water({ items }: { items: ChunkWater[] }) {
  return (
    <group>
      {items.map((w) => {
        if (w.closed && w.pts.length >= 4) {
          const shape = new THREE.Shape();
          w.pts.forEach(([x, z], i) => (i === 0 ? shape.moveTo(x, -z) : shape.lineTo(x, -z)));
          shape.closePath();
          const geo = new THREE.ShapeGeometry(shape);
          geo.rotateX(-Math.PI / 2);
          const [cx, cz] = w.pts.reduce<[number, number]>((s, p) => [s[0] + p[0] / w.pts.length, s[1] + p[1] / w.pts.length], [0, 0]);
          return (
            <mesh key={w.id} geometry={geo} position={[0, groundHeight(cx, cz) + 0.18, 0]}>
              <meshStandardMaterial color="#3d6f7a" roughness={0.35} transparent opacity={0.82} side={THREE.DoubleSide} />
            </mesh>
          );
        }
        return (
          <group key={w.id}>
            {w.pts.slice(1).map((p, i) => {
              const a = w.pts[i], dx = p[0] - a[0], dz = p[1] - a[1], len = Math.hypot(dx, dz);
              if (len < 0.1) return null;
              const mx = (a[0] + p[0]) / 2, mz = (a[1] + p[1]) / 2;
              return (
                <mesh key={i} position={[mx, groundHeight(mx, mz) + 0.12, mz]} rotation={[-Math.PI / 2, 0, -Math.atan2(dx, dz)]}>
                  <planeGeometry args={[3.2, len + 0.6]} />
                  <meshStandardMaterial color="#3d6f7a" roughness={0.4} transparent opacity={0.8} />
                </mesh>
              );
            })}
          </group>
        );
      })}
    </group>
  );
}

function makeSoilTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#89764f'; ctx.fillRect(0, 0, 512, 512);
  const patches = ['rgba(103,86,58,.25)', 'rgba(179,151,100,.24)', 'rgba(121,111,69,.2)', 'rgba(203,177,119,.18)', 'rgba(71,70,48,.12)'];
  for (let i = 0; i < 240; i++) {
    const h = Math.sin(i * 91.7) * 43758.5453;
    const x = ((h - Math.floor(h)) * 512);
    const y = ((Math.sin(i * 23.1 + 7) * 19341.7) % 1 + 1) % 1 * 512;
    const rx = 10 + ((Math.sin(i * 5.2) + 1) * 13);
    const ry = 5 + ((Math.cos(i * 3.8) + 1) * 7);
    ctx.fillStyle = patches[i % patches.length];
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, i * 0.31, 0, Math.PI * 2); ctx.fill();
  }
  // Varied pebble flecks keep the ground from reading as a flat brown sheet.
  const grit = ['#6d5b3f', '#a18c61', '#b39c6e', '#725f41', '#d0b77f', '#5f563e'];
  for (let i = 0; i < 9200; i++) {
    const x = (i * 73.17 + Math.sin(i * 0.71) * 113) % 512;
    const y = (i * 137.31 + Math.cos(i * 0.39) * 97) % 512;
    const size = 0.55 + ((i * 17) % 13) * 0.19;
    ctx.fillStyle = grit[i % grit.length];
    ctx.globalAlpha = 0.24 + (i % 5) * 0.07;
    ctx.fillRect((x + 512) % 512, (y + 512) % 512, size, size * (0.6 + (i % 3) * 0.2));
  }
  ctx.globalAlpha = 1;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 12;
  return texture;
}

function makeSoilBumpTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#858585';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 7600; i++) {
    const x = (i * 73.17 + Math.sin(i * 0.71) * 113) % 512;
    const y = (i * 137.31 + Math.cos(i * 0.39) * 97) % 512;
    const shade = 95 + ((i * 37) % 75);
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctx.beginPath();
    ctx.ellipse((x + 512) % 512, (y + 512) % 512, 0.6 + (i % 4) * 0.35, 0.45 + (i % 3) * 0.24, i * 0.2, 0, Math.PI * 2);
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

function GrassCover({ roads, buildings, focus }: { roads: OSMWay[]; buildings: OSMWay[]; focus: { x: number; z: number } }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const placements = useMemo(() => {
    const radius = LOW_POWER ? 66 : 108;
    const roadSegments = roads.flatMap((road) => {
      const points = (road.geometry ?? []).map(localPoint);
      return points.slice(1).map((point, index) => ({ a: points[index], b: point, half: roadWidth(road) / 2 + 2.2 }));
    });
    const clearOfRoad = (x: number, z: number) => roadSegments.every(({ a, b, half }) => {
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const t = THREE.MathUtils.clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      return Math.hypot(x - (a[0] + dx * t), z - (a[1] + dz * t)) > half;
    });
    const out: Array<{ x: number; z: number; size: number; tone: number; yaw: number }> = [];
    const spacing = LOW_POWER ? 5.3 : 3.4;
    for (let gx = -radius; gx <= radius; gx += spacing) for (let gz = -radius; gz <= radius; gz += spacing) {
      const key = (Math.round((focus.x + gx) * 4) * 73856093) ^ (Math.round((focus.z + gz) * 4) * 19349663);
      const rand = (n: number) => { const v = Math.sin(key * 0.00017 + n * 78.233) * 43758.5453; return v - Math.floor(v); };
      if (rand(1) < 0.34) continue;
      const x = focus.x + gx + (rand(2) - 0.5) * spacing;
      const z = focus.z + gz + (rand(3) - 0.5) * spacing;
      if (Math.hypot(x - focus.x, z - focus.z) > radius || !clearOfRoad(x, z) || collidesWithBuildings(x, z, buildings, 1.1)) continue;
      const slope = Math.abs(groundHeight(x + 0.8, z) - groundHeight(x - 0.8, z)) + Math.abs(groundHeight(x, z + 0.8) - groundHeight(x, z - 0.8));
      if (slope > 0.9) continue;
      out.push({ x, z, size: 0.68 + rand(4) * 0.72, tone: rand(5), yaw: rand(6) * Math.PI });
      if (out.length >= (LOW_POWER ? 520 : 2000)) return out;
    }
    return out;
  }, [roads, buildings, focus]);
  useEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const blade = new THREE.Object3D();
    const colors = ['#526936', '#718347', '#8a9250', '#465b35', '#a09a58'];
    placements.forEach(({ x, z, size, tone, yaw }, i) => {
      for (let k = 0; k < 4; k++) {
        blade.position.set(x, groundHeight(x, z) + 0.02, z);
        blade.rotation.set(0, yaw + k * Math.PI / 4, 0);
        blade.scale.set(size, size * (0.78 + k * 0.08), size);
        blade.updateMatrix();
        const index = i * 4 + k;
        mesh.setMatrixAt(index, blade.matrix);
        mesh.setColorAt(index, new THREE.Color(colors[(Math.floor(tone * 10) + k) % colors.length]));
      }
    });
    mesh.count = placements.length * 4;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [placements]);
  const geometry = useMemo(() => {
    const result = new THREE.BufferGeometry();
    result.setAttribute('position', new THREE.Float32BufferAttribute([
      -0.09, 0, 0, 0.09, 0, 0, -0.045, 0.19, 0, 0.045, 0.19, 0, 0, 0.48, 0,
    ], 3));
    result.setIndex([0, 2, 1, 1, 2, 3, 2, 4, 3]);
    result.computeVertexNormals();
    return result;
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <instancedMesh ref={ref} args={[geometry, undefined, Math.max(1, placements.length * 4)]} count={placements.length * 4} frustumCulled={false}>
    <meshStandardMaterial roughness={1} side={THREE.DoubleSide} />
  </instancedMesh>;
}

function Ground({ roads, terrain }: { roads: OSMWay[]; terrain: TerrainData | null }) {
  const { texture, terrainTexture, bumpTexture, terrainBumpTexture } = useMemo(() => {
    const flat = makeSoilTexture();
    flat.repeat.set(900, 900); // about 44 m per tile across the 40 km fallback plane
    const terr = flat.clone();
    if (terrain) terr.repeat.set(Math.max(20, ((terrain.cols - 1) * terrain.step) / 44), Math.max(20, ((terrain.rows - 1) * terrain.step) / 44));
    const bump = makeSoilBumpTexture();
    bump.repeat.copy(flat.repeat);
    const terrainBump = bump.clone();
    terrainBump.repeat.copy(terr.repeat);
    return { texture: flat, terrainTexture: terr, bumpTexture: bump, terrainBumpTexture: terrainBump };
  }, [terrain]);
  useEffect(() => () => {
    texture.dispose();
    if (terrainTexture !== texture) terrainTexture.dispose();
    bumpTexture.dispose();
    terrainBumpTexture.dispose();
  }, [texture, terrainTexture, bumpTexture, terrainBumpTexture]);

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[2600, -0.15, -3100]} receiveShadow>
        <planeGeometry args={[40000, 40000]} />
        <meshStandardMaterial map={texture} bumpMap={bumpTexture} bumpScale={0.045} roughness={1} />
      </mesh>
      <TerrainMesh terrain={terrain} texture={terrainTexture} bumpMap={terrainBumpTexture} />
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
    <group position={[x, groundHeight(x, z), z]}>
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
    sky: '#d7c2a7',
    fog: '#d2c2ab',
    ambient: '#fff0dc',
    ambientIntensity: 1.2,
    hemiSky: '#f7e8d0',
    hemiGround: '#65594a',
    sun: '#ffdfa5',
    sunIntensity: 2.6,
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

function DeliveryMarker({ x, z, label, color }: { x: number; z: number; label: string; color: string }) {
  const ring = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (!ring.current) return;
    const s = 1 + Math.sin(clock.elapsedTime * 3.2) * 0.18;
    ring.current.scale.set(s, s, 1);
  });
  const gy = groundHeight(x, z);
  return (
    <group position={[x, gy, z]}>
      <mesh position={[0, 7, 0]}>
        <cylinderGeometry args={[1.1, 1.7, 14, 12, 1, true]} />
        <meshBasicMaterial color={color} transparent opacity={0.16} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <mesh ref={ring} position={[0, 0.25, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[2.2, 3.0, 24]} />
        <meshBasicMaterial color={color} transparent opacity={0.9} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 1.15, 0]} castShadow>
        <boxGeometry args={[1.05, 0.85, 0.85]} />
        <meshStandardMaterial color={color} roughness={0.55} />
      </mesh>
      <mesh position={[0, 1.68, 0]}>
        <boxGeometry args={[1.12, 0.12, 0.92]} />
        <meshStandardMaterial color="#f2e8dc" roughness={0.6} />
      </mesh>
      <Html position={[0, 3.6, 0]} center distanceFactor={55} style={{ pointerEvents: 'none' }}>
        <div className="world-landmark"><span>🍜</span><b>{label}</b></div>
      </Html>
    </group>
  );
}

function mergeIndex(a: OSMIndex, b: OSMIndex): OSMIndex {
  const mergeGrid = (ga: OSMGrid, gb: OSMGrid): OSMGrid => {
    const out: OSMGrid = new Map(ga);
    for (const [k, v] of gb) out.set(k, [...(out.get(k) ?? []), ...v]);
    return out;
  };
  return { roads: mergeGrid(a.roads, b.roads), buildings: mergeGrid(a.buildings, b.buildings) };
}

function chunkWays(data: ChunkPayload) {
  const toGeo = (pts: [number, number][]) => pts.map(([x, z]) => { const [lon, lat] = geoPoint(x, z); return { lon, lat }; });
  const buildings: OSMWay[] = (data.buildings ?? []).filter((b) => b.pts.length >= 4).map((b) => ({
    id: b.id + 20_000_000, type: 'way', geometry: toGeo(b.pts),
    tags: { ...(b.tags ?? {}), building: b.bt || 'yes', height: String(b.h), _be: String(b.be), _hs: b.hs, ...(b.name ? { name: b.name } : {}) },
  }));
  const roads: OSMWay[] = (data.roads ?? []).filter((r) => r.pts.length >= 2).map((r) => ({
    id: r.id + 20_000_000, type: 'way', geometry: toGeo(r.pts),
    tags: { highway: r.cls, width: String(r.w), _ws: r.ws, ...(r.bridge ? { bridge: 'yes' } : {}), ...(r.name ? { name: r.name } : {}) },
  }));
  return { buildings, roads };
}

function GameScene({ world, started, terrain }: { world: OSMWorld; started: boolean; terrain: TerrainData | null }) {
  const [showColliderDebug, setShowColliderDebug] = useState(false);
  TERRAIN_GRID = terrain; // module singleton used by groundHeight() in render/physics
  // Bundled valley data is suppressed inside the real-assets bbox (real chunks replace it);
  // outside the bbox the bundled world remains the fallback.
  const bundledIndex = useMemo(() => {
    const els = world.elements.filter((el) => {
      const g = el.geometry;
      if (!g || g.length === 0) return true;
      const allInside = g.every((p) => p.lon >= REAL_BBOX.minLon && p.lon <= REAL_BBOX.maxLon && p.lat >= REAL_BBOX.minLat && p.lat <= REAL_BBOX.maxLat);
      return !allInside;
    });
    return indexWorld({ elements: els });
  }, [world]);
  const bundledFullIndex = useMemo(() => indexWorld(world), [world]);
  const initialSpawn = useMemo(() => {
    const destination = getLocation(useGame.getState().destinationId);
    return findStreetSpawn(destination.coordinates, bundledFullIndex);
  }, [bundledFullIndex]);

  // Stable helpers for kit/life/temples + delivery spots snapped to mapped streets
  const toLocal = useCallback((lon: number, lat: number): [number, number] => { const [x, z] = localPoint({ lon, lat }); return [x, z]; }, []);
  const widthOfCb = useCallback((r: { tags?: Record<string, string> }) => roadWidth(r as OSMWay), []);
  const deliverySpots = useMemo(() => {
    const spots: Record<string, { x: number; z: number; coord: Coordinates; name: string }> = {};
    for (const [key, place] of Object.entries(DELIVERY_PLACES)) {
      const s = findStreetSpawn(place.coord, bundledFullIndex);
      spots[key] = { x: s.x, z: s.z, coord: place.coord, name: place.name };
    }
    return spots;
  }, [bundledFullIndex]);
  const lifeRef = useRef<LifeRef['current']>({
    // A distant sentinel prevents the first collision tick from treating
    // uninitialized agents as if they were clustered at the world origin.
    traffic: Array.from({ length: 28 }, () => ({ x: 1e9, z: 1e9 })),
    walkers: Array.from({ length: 22 }, () => ({ x: 1e9, z: 1e9 })),
    dogs: Array.from({ length: 4 }, () => ({ x: 1e9, z: 1e9 })),
    cows: Array.from({ length: 2 }, () => ({ x: 1e9, z: 1e9 })),
    birds: Array.from({ length: 20 }, () => ({ x: 1e9, z: 1e9 })),
  }) as LifeRef;
  const poleRef = useRef<{ x: number; z: number }[]>([]);
  const pitchRef = useRef(0);
  const deliveryTimer = useRef(0);
  const deliveryShown = useRef(-1);
  const lastThud = useRef(0);

  const [chunkFocus, setChunkFocus] = useState({ x: initialSpawn.x, z: initialSpawn.z });
  const chunkAnchor = useRef({ x: initialSpawn.x, z: initialSpawn.z });

  // Keep only the active 3x3 chunk window in memory. The earlier append-only
  // arrays retained every explored valley chunk and grew for the whole session.
  const [loadedChunks, setLoadedChunks] = useState<Record<string, ChunkPayload>>({});
  const loadedChunksRef = useRef<Record<string, ChunkPayload>>({});
  const activeChunkKeys = useRef<Set<string>>(new Set());
  const requestedChunks = useRef<Set<string>>(new Set());
  const missingChunks = useRef<Set<string>>(new Set());
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || (event.target instanceof HTMLElement && event.target.isContentEditable)) return;
      if (event.key.toLowerCase() === 'b') setShowColliderDebug((value) => !value);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
  useEffect(() => {
    const ccx = Math.floor(chunkFocus.x / CHUNK_M), ccz = Math.floor(chunkFocus.z / CHUNK_M);
    const desired = new Set<string>();
    for (let gx = ccx - 1; gx <= ccx + 1; gx++) {
      for (let gz = ccz - 1; gz <= ccz + 1; gz++) {
        if (LOW_POWER && gx !== ccx && gz !== ccz) continue; // plus-shaped fetch on phones
        desired.add(`${gx}_${gz}`);
      }
    }
    activeChunkKeys.current = desired;
    const kept = Object.fromEntries(Object.entries(loadedChunksRef.current).filter(([key]) => desired.has(key)));
    loadedChunksRef.current = kept;
    setLoadedChunks(kept);
    for (const key of desired) {
      if (loadedChunksRef.current[key] || requestedChunks.current.has(key) || missingChunks.current.has(key)) continue;
      requestedChunks.current.add(key);
      void (async () => {
        let succeeded = false;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const response = await fetch(`/data/real/chunks/${key}.json`);
            if (response.status === 404) { missingChunks.current.add(key); break; }
            if (!response.ok) throw new Error(`Chunk ${key} returned ${response.status}`);
            const data = await response.json() as ChunkPayload;
            if (activeChunkKeys.current.has(key)) setLoadedChunks((previous) => {
              const next = { ...previous, [key]: data };
              loadedChunksRef.current = next;
              return next;
            });
            succeeded = true;
            break;
          } catch {
            if (attempt < 2) await new Promise((resolve) => window.setTimeout(resolve, 300 * (attempt + 1)));
          }
        }
        requestedChunks.current.delete(key);
        if (!succeeded && !missingChunks.current.has(key)) window.setTimeout(() => setChunkFocus((focus) => ({ ...focus })), 1800);
      })();
    }
  }, [chunkFocus]);

  const { realBuildings, realRoads, realWater, chunkLandmarks } = useMemo(() => {
    const buildings: OSMWay[] = [], roads: OSMWay[] = [], water: ChunkWater[] = [], landmarks: ChunkLandmark[] = [];
    for (const data of Object.values(loadedChunks)) {
      const ways = chunkWays(data);
      buildings.push(...ways.buildings); roads.push(...ways.roads);
      if (data.water) water.push(...data.water);
      if (data.landmarks) landmarks.push(...data.landmarks);
    }
    return { realBuildings: buildings, realRoads: roads, realWater: water, chunkLandmarks: landmarks };
  }, [loadedChunks]);

  const spatialIndex = useMemo(() => {
    const realIndex = indexWorld({ elements: [...realBuildings, ...realRoads] });
    return mergeIndex(bundledIndex, realIndex);
  }, [bundledIndex, realBuildings, realRoads]);

  // Force a minimap resync after streamed chunks change the road index
  useEffect(() => { lastMapSync.current.time = 0; }, [spatialIndex]);
  const roads = useMemo(() => queryGrid(spatialIndex.roads, chunkFocus.x, chunkFocus.z, LOW_POWER ? 130 : 175), [spatialIndex, chunkFocus]);
  const renderBuildings = useMemo(() => queryGrid(spatialIndex.buildings, chunkFocus.x, chunkFocus.z, LOW_POWER ? 105 : 150), [spatialIndex, chunkFocus]);
  const detailedBuildings = useMemo(() => queryGrid(spatialIndex.buildings, chunkFocus.x, chunkFocus.z, LOW_POWER ? 52 : 88), [spatialIndex, chunkFocus]);
  const heroHouse = useMemo(() => {
    const homes = renderBuildings.filter((building) => /^(house|residential|detached|terrace|semidetached_house)$/i.test(building.tags?.building ?? ''));
    homes.sort((a, b) => {
      const center = (way: OSMWay) => (way.geometry ?? []).reduce<[number, number]>((sum, point) => {
        const [x, z] = localPoint(point); return [sum[0] + x / (way.geometry?.length ?? 1), sum[1] + z / (way.geometry?.length ?? 1)];
      }, [0, 0]);
      const [ax, az] = center(a), [bx, bz] = center(b);
      return Math.hypot(ax - chunkFocus.x, az - chunkFocus.z) - Math.hypot(bx - chunkFocus.x, bz - chunkFocus.z);
    });
    return homes[0] ?? null;
  }, [renderBuildings, chunkFocus]);
  const facadeBuildings = useMemo(() => heroHouse ? detailedBuildings.filter((building) => building.id !== heroHouse.id) : detailedBuildings, [detailedBuildings, heroHouse]);
  const treeBuildings = useMemo(() => queryGrid(spatialIndex.buildings, chunkFocus.x, chunkFocus.z, LOW_POWER ? 140 : 190), [spatialIndex, chunkFocus]);
  const streetPropRoads = useMemo(() => roads.filter((road) => (road.geometry ?? []).some((point) => {
    const [x, z] = localPoint(point);
    return Math.hypot(x - chunkFocus.x, z - chunkFocus.z) < (LOW_POWER ? 78 : 112);
  })), [roads, chunkFocus]);
  const collidesCb = useCallback((x: number, z: number, r: number) => collidesWithBuildings(x, z, treeBuildings, r), [treeBuildings]);
  // Riding surface height: road ribbon sits +0.07 over the terrain mesh, so
  // the bike must ride at ribbon height on roads to touch, not float/sink.
  const surfaceAt = (x: number, z: number) => {
    let bestDist = Infinity, bestHalf = 0;
    for (const road of roads) {
      const pts = road.geometry ?? [];
      for (let i = 1; i < pts.length; i++) {
        const a = localPoint(pts[i - 1]), b = localPoint(pts[i]);
        const vx = b[0] - a[0], vz = b[1] - a[1];
        const t = THREE.MathUtils.clamp(((x - a[0]) * vx + (z - a[1]) * vz) / Math.max(0.001, vx * vx + vz * vz), 0, 1);
        const d = Math.hypot(x - (a[0] + vx * t), z - (a[1] + vz * t));
        if (d < bestDist) { bestDist = d; bestHalf = roadWidth(road) / 2; }
      }
    }
    return groundHeight(x, z) + (bestDist <= bestHalf ? 0.075 : 0);
  };

  const brick = useMemo(makeBrickTexture, []);
  const plaster = useMemo(makePlasterTexture, []);
  const brickBump = useMemo(makeBrickBumpTexture, []);
  const plasterBump = useMemo(makePlasterBumpTexture, []);
  useEffect(() => () => { brick.dispose(); plaster.dispose(); brickBump.dispose(); plasterBump.dispose(); }, [brick, plaster, brickBump, plasterBump]);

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
    const spawn = findStreetSpawn(destination.coordinates, bundledFullIndex);
    position.current = { x: spawn.x, z: spawn.z, heading: spawn.heading, speed: 0, wheelie: 0, stoppie: 0, lean: 0 };
    chunkAnchor.current = { x: spawn.x, z: spawn.z };
    setChunkFocus({ x: spawn.x, z: spawn.z });
    setPlayerPosition(geoPoint(spawn.x, spawn.z));
    setSpeed(0);
    setHeading(Math.round(((spawn.heading * 180) / Math.PI + 360) % 360));
    cameraInitialized.current = false;
  }, [destinationId, cityId, setHeading, setPlayerPosition, setSpeed, bundledFullIndex]);

  const durbarCenter = useMemo(() => {
    const durbar = getLocation('kathmandu-durbar');
    return localPoint({ lon: durbar.coordinates[0], lat: durbar.coordinates[1] });
  }, []);
  const nearDurbar = Math.hypot(chunkFocus.x - durbarCenter[0], chunkFocus.z - durbarCenter[1]) < 220;

  const deliveryPhase = useGame((s) => s.deliveryPhase);
  const deliveryOrderIndex = useGame((s) => s.deliveryOrderIndex);
  // Auto-start the next order whenever the loop is idle and the ride has started.
  useEffect(() => {
    if (!started || deliveryPhase !== 'idle') return;
    const order = DELIVERY_ORDERS[deliveryOrderIndex % DELIVERY_ORDERS.length];
    const pickup = DELIVERY_PLACES[order.from];
    useGame.getState().startOrder(deliveryOrderIndex, pickup.coord, pickup.name, order.item);
  }, [started, deliveryPhase, deliveryOrderIndex]);
  const deliverySpot = useMemo(() => {
    if (deliveryPhase !== 'toPickup' && deliveryPhase !== 'delivering') return null;
    const order = DELIVERY_ORDERS[deliveryOrderIndex % DELIVERY_ORDERS.length];
    const key = deliveryPhase === 'toPickup' ? order.from : order.to;
    const spot = deliverySpots[key];
    return spot ? { ...spot, key } : null;
  }, [deliveryPhase, deliveryOrderIndex, deliverySpots]);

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
      engineSoundUpdate(physics.rpm, input.forward, p.speed, true, input.boost);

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

      // Collide (gently) with living things: push out + bleed speed + thud.
      {
        const push = (arr: { x: number; z: number }[], radius: number) => {
          for (const o of arr) {
            const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz);
            if (d > 0.001 && d < radius) {
              p.x = o.x + (dx / d) * radius; p.z = o.z + (dz / d) * radius;
              if (Math.abs(p.speed) > 2) {
                p.speed *= 0.45;
                if (state.clock.elapsedTime - lastThud.current > 0.6) { lastThud.current = state.clock.elapsedTime; engineSoundChime('thud'); }
              }
            }
          }
        };
        push(lifeRef.current.traffic, 1.9);
        push(lifeRef.current.walkers, 0.85);
        push(lifeRef.current.dogs, 0.75);
        push(lifeRef.current.cows, 1.45);
        push(poleRef.current, 1.0); // utility/lamp poles from the street kit
      }

      if (Math.hypot(p.x - chunkAnchor.current.x, p.z - chunkAnchor.current.z) > 70) {
        chunkAnchor.current = { x: p.x, z: p.z };
        setChunkFocus({ x: p.x, z: p.z });
      }

      // Food-delivery loop: timer while carrying, proximity pickup/dropoff.
      {
        const ds = useGame.getState();
        if (ds.deliveryPhase === 'delivering') {
          deliveryTimer.current -= dt;
          const shown = Math.max(0, Math.ceil(deliveryTimer.current));
          if (shown !== deliveryShown.current) { deliveryShown.current = shown; ds.setDeliveryTimeLeft(shown); }
          if (deliveryTimer.current <= 0) { ds.failOrder(); engineSoundChime('fail'); }
        }
        if ((ds.deliveryPhase === 'toPickup' || ds.deliveryPhase === 'delivering') && deliverySpot) {
          const dist = Math.hypot(p.x - deliverySpot.x, p.z - deliverySpot.z);
          if (dist < 6 && Math.abs(p.speed) < 3.5) {
            const order = DELIVERY_ORDERS[ds.deliveryOrderIndex % DELIVERY_ORDERS.length];
            if (ds.deliveryPhase === 'toPickup') {
              const from = deliverySpots[order.from], to = deliverySpots[order.to];
              const leg = from && to ? Math.hypot(to.x - from.x, to.z - from.z) : 400;
              const limit = THREE.MathUtils.clamp(Math.round((leg / 6.1) * 1.9), 60, 180);
              deliveryTimer.current = limit; deliveryShown.current = limit;
              ds.advanceToDropoff(DELIVERY_PLACES[order.to].coord, DELIVERY_PLACES[order.to].name, limit);
              engineSoundChime('pickup');
            } else {
              const pts = deliveryTimer.current > 0 ? 100 + Math.ceil(deliveryTimer.current) * 2 : 40;
              ds.completeDropoff(pts);
              engineSoundChime('dropoff');
            }
          }
        }
      }
    } else {
      engineSoundUpdate(getEngineRpm(p.speed), 0, p.speed, false);
      p.speed *= Math.pow(0.02, dt);
      if (Math.abs(p.speed) < 0.05) p.speed = 0;
      p.wheelie *= Math.pow(0.05, dt);
      p.stoppie *= Math.pow(0.05, dt);
      p.lean *= Math.pow(0.05, dt);
    }

    const groundY = surfaceAt(p.x, p.z);
    if (root.current) {
      // Keep the bike level (slope pitching overshot and buried the wheels on
      // slopes). The Y is set so the wheel bottoms coincide with the
      // sampled surface (road ribbon lift included).
      pitchRef.current = THREE.MathUtils.damp(pitchRef.current, 0, 10, dt);
      root.current.rotation.order = 'YXZ';
      // BikeModel's group is offset +2 cm so its local wheel bottom sits at
      // +0.02 in the group's space; place the scene root so the wheel bottoms
      // coincide with the sampled surface (road ribbon lift included).
      root.current.position.set(p.x, groundY - 0.02, p.z);
      root.current.rotation.y = Math.PI - p.heading;
      root.current.rotation.x = 0;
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
    const shake = Math.abs(p.speed) > 5 ? Math.sin(elapsed * 27) * Math.min(0.045, Math.abs(p.speed) * 0.0011) : 0;
    view.set(p.x - Math.sin(p.heading) * distance, groundY + height + shake, p.z + Math.cos(p.heading) * distance);
    look.set(p.x + Math.sin(p.heading) * 9, groundY + 1.35, p.z - Math.cos(p.heading) * 9);
    if (!cameraInitialized.current) {
      state.camera.position.copy(view);
      cameraInitialized.current = true;
    } else {
      state.camera.position.lerp(view, 1 - Math.exp(-dt * 6.5));
    }
    state.camera.lookAt(look);
    engineSoundAmbientUpdate(
      p.x, p.z,
      lifeRef.current.traffic, lifeRef.current.walkers, lifeRef.current.dogs, lifeRef.current.birds,
      { x: durbarCenter[0], z: durbarCenter[1] }, elapsed, started && !game.paused,
    );
  });

  const lights = LIGHTING[timeOfDay];
  const dusk = timeOfDay === 'dusk';

  return (
    <>
      <color attach="background" args={[lights.sky]} />
      <fog attach="fog" args={[lights.fog, 180, 1450]} />
      <ambientLight intensity={lights.ambientIntensity} color={lights.ambient} />
      <hemisphereLight args={[lights.hemiSky, lights.hemiGround, dusk ? 0.55 : 1.1]} />
      <directionalLight
        position={lights.sunPos}
        intensity={lights.sunIntensity}
        color={lights.sun}
        castShadow
        shadow-mapSize={LOW_POWER ? [512, 512] : [2048, 2048]}
        shadow-radius={LOW_POWER ? 2 : 4}
        shadow-camera-left={-130}
        shadow-camera-right={130}
        shadow-camera-top={130}
        shadow-camera-bottom={-130}
        shadow-bias={-0.00025}
      />
      <MountainSkyline focus={chunkFocus} dusk={dusk} />
      <Ground roads={roads} terrain={terrain} />
      <GrassCover roads={roads} buildings={treeBuildings} focus={chunkFocus} />
      <Water items={realWater} />
      <group>
        {renderBuildings.map((way) => (
          <Building key={way.id} way={way} brick={brick} plaster={plaster} brickBump={brickBump} plasterBump={plasterBump} />
        ))}
      </group>
      {showColliderDebug && <ColliderDebug buildings={queryGrid(spatialIndex.buildings, chunkFocus.x, chunkFocus.z, 260)} />}
      <FacadeDetails buildings={facadeBuildings} dusk={dusk} />
      <HeroHouseFront way={heroHouse} />
      <StreetTrees roads={roads} nearbyBuildings={treeBuildings} />
      <StreetKit roads={streetPropRoads} focus={chunkFocus} detailRadius={LOW_POWER ? 78 : 112} toLocal={toLocal} groundY={groundHeight} collides={collidesCb} widthOf={widthOfCb} dusk={dusk} polesRef={poleRef} />
      <Life roads={roads} toLocal={toLocal} groundY={groundHeight} widthOf={widthOfCb} plaza={[durbarCenter[0], durbarCenter[1]]} lifeRef={lifeRef} />
      <Temples landmarks={chunkLandmarks} focus={chunkFocus} toLocal={toLocal} groundY={groundHeight} limit={LOW_POWER ? 3 : 5} />
      {(() => { const lm = chunkLandmarks.find((l) => /taleju temple/i.test(l.name)); const [px, pz] = lm ? toLocal(lm.lon, lm.lat) : toLocal(85.307922, 27.704951); return <DurbarPagoda x={px} z={pz} groundY={groundHeight} />; })()}
      {nearDurbar && <DurbarPlazaLife />}
      {started && deliverySpot && (
        <DeliveryMarker
          x={deliverySpot.x} z={deliverySpot.z}
          label={`${deliveryPhase === 'toPickup' ? 'Pick up' : 'Deliver'} · ${deliverySpot.name}`}
          color={deliveryPhase === 'toPickup' ? '#e8a33a' : '#3aa655'}
        />
      )}
      <group ref={root}>
        <Vehicle dusk={dusk} />
      </group>
      {LOCATIONS.filter((place) => place.city === 'kathmandu').filter((place) => {
        const [x, z] = localPoint({ lon: place.coordinates[0], lat: place.coordinates[1] });
        return Math.hypot(x - chunkFocus.x, z - chunkFocus.z) < 190;
      }).map((place) => {
        const [x, z] = localPoint({ lon: place.coordinates[0], lat: place.coordinates[1] });
        return <LandmarkMarker key={place.id} x={x} z={z} label={place.name} />;
      })}
      {chunkLandmarks.filter((lm) => {
        const [x, z] = localPoint({ lon: lm.lon, lat: lm.lat });
        return Math.hypot(x - chunkFocus.x, z - chunkFocus.z) < 220 &&
          !LOCATIONS.filter((p) => p.city === 'kathmandu').some((p) => { const [lx, lz] = localPoint({ lon: p.coordinates[0], lat: p.coordinates[1] }); return Math.hypot(x - lx, z - lz) < 70; });
      }).map((lm) => {
        const [x, z] = localPoint({ lon: lm.lon, lat: lm.lat });
        return <LandmarkMarker key={`lm-${lm.id}`} x={x} z={z} label={lm.name} />;
      })}
    </>
  );
}

export default function BasantapurWorld({ started, onMapReady }: { started: boolean; onMapReady: () => void }) {
  const [world, setWorld] = useState<OSMWorld | null>(null);
  const [terrain, setTerrain] = useState<TerrainData | null>(null);
  const setRouteStatus = useGame((state) => state.setRouteStatus);

  useEffect(() => {
    let live = true;
    fetch('/data/real/terrain.json')
      .then((r) => (r.ok ? (r.json() as Promise<TerrainData>) : null))
      .then((t) => { if (live && t) setTerrain(t); })
      .catch(() => undefined);
    return () => { live = false; };
  }, []);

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
        shadows={!LOW_POWER}
        dpr={LOW_POWER ? [1, 1.2] : [1, 1.35]}
        camera={{ position: [-14.5, 4.2, 65], fov: 52, near: 0.1, far: 1800 }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
      >
        {world && <GameScene world={world} started={started} terrain={terrain} />}
      </Canvas>
      {!world && <div className="world-loading">LOADING KATHMANDU VALLEY</div>}
    </div>
  );
}
