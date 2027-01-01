import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Html, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { Sky as SkyDome } from 'three/addons/objects/Sky.js';
import { PostFX } from './postfx';
import { gameEvents, input, useGame, type PhotoFilter, type TimeOfDay } from './state';
import { LOCATIONS, getLocation, type Coordinates } from './locations';
import BikeModel from './BikeModel';
import { integrateSpeed, updateMotorcyclePhysics, getEngineRpm, type MotorcycleState } from './vehiclePhysics';
import StreetKit from './streetKit';
import Life, { AMBIENT_PEDESTRIAN_COUNT, AMBIENT_TRAFFIC_COUNT, type LifeRef } from './life';
import Temples, { DharaharaTower, DurbarPagoda } from './temples';
import { engineSoundUpdate, engineSoundChime, engineSoundAmbientUpdate, engineSoundHorn, engineSoundRain, engineSoundSetListener, engineSoundDialogue, engineSoundShopBell } from './engineSound';
import { RainSystem, WEATHER_CONFIG } from './WeatherEffects';
import { fitModelToHeight, useYatraSpawn } from './yatraAssets';
import { createKathmanduPbrSet, type PbrTextureSet } from './kathmanduTextures';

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
  signals?: Array<{ id: number; lon: number; lat: number }>;
};
// Bounds match the real OSM/DEM crop exported in tools/gis/build_basantapur_real.py.
// They describe source coverage, not a claimed administrative valley boundary.
const REAL_BBOX = { minLon: 85.242748, maxLon: 85.429859, minLat: 27.644454, maxLat: 27.819797 };
const CHUNK_M = 500;
// Phone/low-power profile: smaller draw radii, no shadow map, plus-shaped chunk fetch.
const LOW_POWER = typeof navigator !== 'undefined' && (navigator.hardwareConcurrency <= 2 || (typeof window !== 'undefined' && window.innerWidth < 820));

// Food-delivery loop: real Kathmandu Valley OSM landmark coordinates.
type DeliveryPlace = { name: string; coord: Coordinates };
const DELIVERY_PLACES: Record<string, DeliveryPlace> = {
  durbar: { name: 'Kathmandu Durbar Square', coord: [85.30843, 27.7041] },
  dharahara: { name: 'Dharahara', coord: [85.31245, 27.70072] },
  sankata: { name: 'Sankata Temple', coord: [85.311928, 27.702054] },
  bhagwati: { name: 'Bhagwati Mandir', coord: [85.309458, 27.703826] },
  ganesh: { name: 'Ganesh Temple Sundhara', coord: [85.312841, 27.702087] },
  patan: { name: 'Patan Durbar Square', coord: [85.32506, 27.6734] },
  swayambhu: { name: 'Swayambhunath Stupa', coord: [85.29039, 27.71493] },
  pashupatinath: { name: 'Pashupatinath Temple', coord: [85.34867, 27.71047] },
  boudhanath: { name: 'Boudhanath Stupa', coord: [85.3620, 27.7215] },
};
const DELIVERY_ORDERS = [
  { from: 'durbar', to: 'dharahara', item: 'Steamed momos ×8' },
  { from: 'dharahara', to: 'sankata', item: 'Thukpa noodle soup' },
  { from: 'sankata', to: 'bhagwati', item: 'Sel roti + alu tama' },
  { from: 'bhagwati', to: 'ganesh', item: 'Newari khaja set' },
  { from: 'ganesh', to: 'durbar', item: 'Juju dhau (curd)' },
  { from: 'durbar', to: 'patan', item: 'Bara & chatamari' },
  { from: 'patan', to: 'swayambhu', item: 'Masala chiya flask' },
  { from: 'swayambhu', to: 'pashupatinath', item: 'Samosa & lassi' },
  { from: 'pashupatinath', to: 'boudhanath', item: 'Tibetan tingmo & curry' },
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

function collidesWithBike(x: number, z: number, heading: number, buildings: OSMWay[]) {
  const forwardX = Math.sin(heading), forwardZ = -Math.cos(heading);
  const rightX = Math.cos(heading), rightZ = Math.sin(heading);
  for (const longitudinal of [-0.82, 0, 0.82]) {
    for (const lateral of [-0.34, 0, 0.34]) {
      if (collidesWithBuildings(
        x + forwardX * longitudinal + rightX * lateral,
        z + forwardZ * longitudinal + rightZ * lateral,
        buildings,
        0.36,
      )) return true;
    }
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
      COLLISION DEBUG · Ctrl+Alt+B
      </div>
    </Html>
  </>;
}

function nearestWallInfo(x: number, z: number, buildings: OSMWay[]) {
  let bestOutsideDistSq = Number.POSITIVE_INFINITY;
  let outsideNx = 0, outsideNz = 0;
  let bestInsideDistSq = Number.POSITIVE_INFINITY;
  let insideNx = 0, insideNz = 0;
  let insideAny = false;
  for (const building of buildings) {
    const geometry = building.geometry;
    if (!geometry || geometry.length < 4) continue;
    let inside = false;
    let bestLocalSq = Number.POSITIVE_INFINITY;
    let qx = x, qz = z;
    let edgeX = 0, edgeZ = 0, signedArea = 0;
    for (let index = 0; index < geometry.length; index++) {
      const a = localPoint(geometry[index]);
      const b = localPoint(geometry[(index + 1) % geometry.length]);
      if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
      const dx = b[0] - a[0], dz = b[1] - a[1];
      signedArea += a[0] * b[1] - b[0] * a[1];
      const lenSq = dx * dx + dz * dz;
      const t = lenSq > 0 ? THREE.MathUtils.clamp(((x - a[0]) * dx + (z - a[1]) * dz) / lenSq, 0, 1) : 0;
      const px = a[0] + t * dx, pz = a[1] + t * dz;
      const d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (d2 < bestLocalSq) {
        bestLocalSq = d2;
        qx = px;
        qz = pz;
        edgeX = dx;
        edgeZ = dz;
      }
    }
    if (inside) insideAny = true;
    const distance = Math.sqrt(bestLocalSq);
    let candidateNx: number, candidateNz: number;
    if (distance > 1e-4) {
      candidateNx = inside ? (qx - x) / distance : (x - qx) / distance;
      candidateNz = inside ? (qz - z) / distance : (z - qz) / distance;
    } else {
      const edgeLength = Math.hypot(edgeX, edgeZ) || 1;
      const winding = signedArea >= 0 ? 1 : -1;
      candidateNx = winding * edgeZ / edgeLength;
      candidateNz = -winding * edgeX / edgeLength;
    }
    if (inside && bestLocalSq < bestInsideDistSq) {
      bestInsideDistSq = bestLocalSq;
      insideNx = candidateNx;
      insideNz = candidateNz;
    } else if (!inside && bestLocalSq < bestOutsideDistSq) {
      bestOutsideDistSq = bestLocalSq;
      outsideNx = candidateNx;
      outsideNz = candidateNz;
    }
  }
  const distSq = insideAny ? bestInsideDistSq : bestOutsideDistSq;
  return {
    nx: insideAny ? insideNx : outsideNx,
    nz: insideAny ? insideNz : outsideNz,
    dist: Math.sqrt(distSq),
    found: Number.isFinite(distSq),
    inside: insideAny,
  };
}

function cameraInsideBuilding(x: number, y: number, z: number, buildings: OSMWay[]) {
  for (const building of buildings) {
    const tags = building.tags ?? {};
    const baseY = Number.parseFloat(tags._be ?? '0') || 0;
    if (y < baseY - 0.15 || y > baseY + buildingHeight(tags, building.id) + 0.45) continue;
    if (collidesWithBuildings(x, z, [building], 0.35)) return true;
  }
  return false;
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
    const isFootOnly = /footway|path|steps|cycleway|pedestrian/.test(hw);
    const isMotor = /primary|secondary|tertiary|unclassified|residential/.test(hw);
    const width = /primary|secondary|tertiary/.test(hw) ? 6.5 : isFootOnly ? 2.4 : 4.2;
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
        // Strongly favour proper motorable Kathmandu streets over footpaths/alleys.
        const score = distToTarget + (isFootOnly ? 260 : 0) + (isMotor ? -40 : 0) + (width < 3 ? 80 : 0);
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

type BuildingArchetype = 'newari_house' | 'newari_shop' | 'modern_cream' | 'modern_pastel' | 'modern_solar' | 'temple';

// Authentic Kathmandu palettes: deep Newari dachi appa clay brick, weathered cream/sand
// stucco, and faded pastel/terracotta plaster typical of residential valley blocks.
const BRICK_COLORS = ['#ca7556', '#bc684b', '#d48262', '#b36145', '#c57253'];
const CREAM_COLORS = ['#ddd2bc', '#e2d8c5', '#cfc2ab', '#d8cdb8', '#e6dccb'];
const PASTEL_COLORS = ['#c4b89f', '#b6c4c2', '#cbb3a2', '#b8bfd0', '#cfb9a0', '#b8c2a8'];

function classifyArchetype(id: number, tags: Record<string, string>): BuildingArchetype {
  if (isReligious(tags)) return 'temple';
  const b = (tags.building ?? '').toLowerCase();
  const h = Math.abs(id) % 12;
  if (tags.shop || /commercial|retail|market/.test(b)) return h < 6 ? 'newari_shop' : 'modern_solar';
  if (/office|bank|apartments|school|university|hospital/.test(b)) return h % 2 === 0 ? 'modern_solar' : 'modern_cream';
  if (tags.tourism === 'hotel' || tags.hotel) return h < 5 ? 'newari_house' : 'modern_pastel';
  if (h < 5) return 'newari_house';
  if (h < 7) return 'newari_shop';
  if (h < 9) return 'modern_cream';
  if (h < 11) return 'modern_pastel';
  return 'modern_solar';
}

function stableStyle(id: number, tags: Record<string, string>): { color: string; plaster: boolean; archetype: BuildingArchetype } {
  const archetype = classifyArchetype(id, tags);
  const idx = Math.abs(id);
  if (archetype === 'temple') return { color: '#9c422c', plaster: false, archetype };
  if (archetype === 'newari_house' || archetype === 'newari_shop') {
    return { color: BRICK_COLORS[idx % BRICK_COLORS.length], plaster: false, archetype };
  }
  if (archetype === 'modern_cream') {
    return { color: CREAM_COLORS[idx % CREAM_COLORS.length], plaster: true, archetype };
  }
  return { color: PASTEL_COLORS[idx % PASTEL_COLORS.length], plaster: true, archetype };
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

function Building({ way, terrain, brickPbr, plasterPbr, roofPbr, textureVersion }: { way: OSMWay; terrain: TerrainData | null; brickPbr: PbrTextureSet; plasterPbr: PbrTextureSet; roofPbr: PbrTextureSet; textureVersion: number }) {
  const points = useMemo(() => way.geometry ?? [], [way]);
  const tags = way.tags ?? {};
  const height = buildingHeight(tags, way.id);
  const baseY = Number.parseFloat(tags._be ?? '0') || 0;
  const religious = isReligious(tags);
  const style = stableStyle(way.id, tags);
  const color = style.color;
  const capColor = religious ? '#4f2419' : ['#6a635b', '#5e5850', '#756d63'][Math.abs(way.id) % 3];
  const capMat = useMemo(() => new THREE.MeshStandardMaterial({ color: capColor, roughness: 0.96, side: THREE.DoubleSide }), [capColor]);
  const wallMat = useMemo(() => {
    const set = style.plaster ? plasterPbr : brickPbr;
    return new THREE.MeshStandardMaterial({
      map: set.map,
      normalMap: set.normalMap,
      normalScale: new THREE.Vector2(style.plaster ? 0.36 : 0.72, style.plaster ? 0.36 : 0.72),
      roughnessMap: set.roughnessMap,
      color,
      roughness: 1,
      side: THREE.DoubleSide,
    });
  }, [style.plaster, plasterPbr, brickPbr, color, textureVersion]);
  const roofMat = useMemo(() => new THREE.MeshStandardMaterial({
    map: roofPbr.map,
    normalMap: roofPbr.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: roofPbr.roughnessMap,
    color: religious ? '#b86852' : '#d2a28c',
    roughness: 1,
    side: THREE.DoubleSide,
  }), [roofPbr, religious, textureVersion]);
  useEffect(() => () => { capMat.dispose(); wallMat.dispose(); roofMat.dispose(); }, [capMat, wallMat, roofMat]);
  const geometry = useMemo(() => {
    if (points.length < 4) return null;
    const shape = shapeFor(points);
    const built = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, curveSegments: 1 });
    built.rotateX(-Math.PI / 2);
    if (terrain) {
      const positions = built.getAttribute('position');
      for (let i = 0; i < positions.count; i++) {
        if (positions.getY(i) > 0.0001) continue;
        const x = positions.getX(i), z = positions.getZ(i);
        const fx = (x - terrain.minX) / terrain.step;
        const fz = (z - terrain.minZ) / terrain.step;
        if (fx < 0 || fz < 0 || fx > terrain.cols - 1 || fz > terrain.rows - 1) continue;
        positions.setY(i, groundHeight(x, z) - baseY);
      }
      positions.needsUpdate = true;
    }
    built.computeVertexNormals();
    return built;
  }, [points, height, baseY, terrain]);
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
  // Roof variety driven by the 6 architectural archetypes:
  // Newari houses/shops favour overhanging clay-tile hip roofs; modern concrete/stucco
  // blocks get parapet walls + Hilltake black water tanks + solar panels.
  const isNewari = style.archetype === 'newari_house' || style.archetype === 'newari_shop';
  const hipRoof = !religious && !!metrics && metrics.area < 460 && metrics.area > 22 && height < 16 && (isNewari ? Math.abs(way.id) % 5 !== 0 : Math.abs(way.id) % 6 === 0);
  const parapetGeo = useMemo(() => {
    if (hipRoof || religious || locals.length < 4) return null;
    const pts = locals.map(([x, z]) => new THREE.Vector3(x, height + 0.45, z));
    const closed = [...pts, pts[0]];
    const g = new THREE.BufferGeometry();
    const pos: number[] = [];
    for (let i = 0; i < closed.length - 1; i++) {
      const a = closed[i], b = closed[i + 1];
      pos.push(a.x, height, a.z, b.x, height, b.z, b.x, height + 0.72, b.z);
      pos.push(a.x, height, a.z, b.x, height + 0.72, b.z, a.x, height + 0.72, a.z);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  }, [hipRoof, religious, locals, height]);
  useEffect(() => () => { parapetGeo?.dispose(); }, [parapetGeo]);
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
  const isModern = style.archetype === 'modern_cream' || style.archetype === 'modern_pastel' || style.archetype === 'modern_solar';
  const rooftopTank = !religious && !hipRoof && height > 4.5 && !!metrics && metrics.area > 30 && (isModern ? Math.abs(way.id) % 2 === 0 : Math.abs(way.id) % 5 === 0);
  const hasSolar = !religious && !hipRoof && height > 5.5 && !!metrics && metrics.area > 45 && (style.archetype === 'modern_solar' || Math.abs(way.id) % 5 === 2);
  const roofColor = religious ? '#4f2419' : hipRoof ? ['#693122', '#5b2d20', '#773b27', '#4f3a2e'][Math.abs(way.id) % 4] : ['#5c544b', '#4e4841', '#695f53'][Math.abs(way.id) % 3];
  void roofColor;
  return (
    <group position={[0, baseY, 0]}>
      {/* Group 0 = top/bottom caps (concrete roof), Group 1 = extruded brick/stucco walls */}
      <mesh geometry={geometry} material={[capMat, wallMat]} receiveShadow castShadow={!LOW_POWER} />
      {hipRoof && (
        <mesh geometry={roofGeometry} material={roofMat} position={[0, 0, 0]} receiveShadow />
      )}
      {parapetGeo && (
        <mesh geometry={parapetGeo} castShadow receiveShadow>
          <meshStandardMaterial color={color} roughness={0.94} side={THREE.DoubleSide} />
        </mesh>
      )}
      {roofTileGeometry && <lineSegments geometry={roofTileGeometry} renderOrder={2}>
        <lineBasicMaterial color="#2e1d16" transparent opacity={0.55} />
      </lineSegments>}
      {/* Black plastic Hilltake-style rooftop water tank on concrete plinth */}
      {rooftopTank && <group position={[center[0] + metrics!.spanX * 0.24, height + 0.12, center[1] - metrics!.spanZ * 0.22]}>
        <mesh position={[0, 0.25, 0]} castShadow><boxGeometry args={[1.55, 0.5, 1.45]} /><meshStandardMaterial color="#878175" roughness={0.94} /></mesh>
        <mesh position={[0, 1.25, 0]} castShadow><cylinderGeometry args={[0.62, 0.66, 1.55, 12]} /><meshStandardMaterial color="#181c1f" roughness={0.44} metalness={0.18} /></mesh>
        <mesh position={[0, 2.08, 0]}><cylinderGeometry args={[0.58, 0.6, 0.1, 12]} /><meshStandardMaterial color="#111417" roughness={0.55} /></mesh>
        {/* Horizontal structural ribs on tank */}
        {[0.82, 1.25, 1.68].map((ry) => (
          <mesh key={ry} position={[0, ry, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.64, 0.028, 6, 12]} />
            <meshStandardMaterial color="#0f1215" roughness={0.5} />
          </mesh>
        ))}
      </group>}
      {/* Tilted rooftop solar thermal/PV panel array */}
      {hasSolar && <group position={[center[0] - metrics!.spanX * 0.16, height + 0.16, center[1] + metrics!.spanZ * 0.12]} rotation={[0, (Math.abs(way.id) % 4) * (Math.PI / 2), 0]}>
        <mesh position={[0, 0.55, 0]} rotation={[0.42, 0, 0]} castShadow>
          <boxGeometry args={[2.1, 0.06, 1.35]} />
          <meshStandardMaterial color="#1c2f4f" metalness={0.65} roughness={0.22} />
        </mesh>
        <mesh position={[-0.75, 0.28, -0.3]}><boxGeometry args={[0.08, 0.56, 0.08]} /><meshStandardMaterial color="#6e767d" metalness={0.6} roughness={0.4} /></mesh>
        <mesh position={[0.75, 0.28, -0.3]}><boxGeometry args={[0.08, 0.56, 0.08]} /><meshStandardMaterial color="#6e767d" metalness={0.6} roughness={0.4} /></mesh>
      </group>}
      {religious && <PagodaRoof x={center[0]} z={center[1]} y={pagodaBase} id={way.id} size={Math.max(...points.map((p) => localPoint(p)[0]), -Infinity) - Math.min(...points.map((p) => localPoint(p)[0]), Infinity)} roofPbr={roofPbr} />}
    </group>
  );
}

function PagodaRoof({ x, z, y, id, size = 6, roofPbr }: { x: number; z: number; y: number; id: number; size?: number; roofPbr: PbrTextureSet }) {
  const width = THREE.MathUtils.clamp(size * 0.42, 2.4, 7) + (id % 2) * 0.3;
  return (
    <group position={[x, y, z]}>
      {[0, 1, 2].map((tier) => (
        <group key={tier} position={[0, tier * 0.75, 0]}>
          <mesh position={[0, 0.42, 0]} rotation={[0, Math.PI / 4, 0]}>
            <coneGeometry args={[width * (1 - tier * 0.22), 0.84, 4]} />
            <meshStandardMaterial map={roofPbr.map} normalMap={roofPbr.normalMap} roughnessMap={roofPbr.roughnessMap} color={tier === 0 ? '#a85a46' : '#c06c52'} roughness={1} />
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

function FacadeDetails({ buildings, dusk, shutterPbr }: { buildings: OSMWay[]; dusk: boolean; shutterPbr: PbrTextureSet }) {
  const shopSignTexture = useMemo(makeShopSignTexture, []);
  const { windows, windowLit, windowNewari, frames, bands, doors, bays, shutters, awningsF, signs, struts, balconies, railings, plinths } = useMemo(() => {
    const items: THREE.Matrix4[] = [];
    const itemLit: number[] = [];
    const itemNewari: number[] = [];
    const timber: THREE.Matrix4[] = [];
    const bandItems: THREE.Matrix4[] = [];
    const doorItems: THREE.Matrix4[] = [];
    const bayItems: THREE.Matrix4[] = [];
    const shutterItems: THREE.Matrix4[] = [];
    const awningItems: THREE.Matrix4[] = [];
    const signItems: THREE.Matrix4[] = [];
    const strutItems: THREE.Matrix4[] = [];
    const balconyItems: THREE.Matrix4[] = [];
    const railingItems: THREE.Matrix4[] = [];
    const plinthItems: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();
    dummy.rotation.order = 'YXZ';
    for (const way of buildings) {
      const points = way.geometry ?? [];
      const tags = way.tags ?? {};
      const height = buildingHeight(tags, way.id);
      if (isReligious(tags) || points.length < 4 || height < 3.5) continue;
      const arch = classifyArchetype(way.id, tags);
      const isNewariArch = arch === 'newari_house' || arch === 'newari_shop';
      const isModernArch = arch === 'modern_cream' || arch === 'modern_pastel' || arch === 'modern_solar';
      const center = points.reduce<[number, number]>(
        (sum, point) => {
          const [x, z] = localPoint(point);
          return [sum[0] + x / points.length, sum[1] + z / points.length];
        },
        [0, 0],
      );
      const floors = Math.floor(height / 2.85);
      const baseY = Number.parseFloat(tags._be ?? '0') || 0;
      const isShop = Boolean(tags.shop) || arch === 'newari_shop' || /commercial|retail|market|hotel/.test(`${tags.building} ${tags.shop} ${tags.tourism ?? ''}`);
      const edgeCount = points.length > 2 && points[0].lon === points[points.length - 1].lon && points[0].lat === points[points.length - 1].lat
        ? points.length - 1 : points.length;
      for (let index = 0; index < edgeCount; index++) {
        const [ax, az] = localPoint(points[index]);
        const [bx, bz] = localPoint(points[(index + 1) % points.length]);
        const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz);
        if (length < 2.2) continue;
        const count = Math.min(6, Math.floor(length / 1.9));
        const mx = (ax + bx) / 2, mz = (az + bz) / 2;
        const tangentX = dx / length, tangentZ = dz / length;
        let normalX = -tangentZ, normalZ = tangentX;
        if ((mx - center[0]) * normalX + (mz - center[1]) * normalZ < 0) {
          normalX *= -1; normalZ *= -1;
        }
        const yaw = Math.atan2(normalX, normalZ);
        const ox = Math.sin(yaw), oz = Math.cos(yaw);

        // Darkened stone/moisture plinth band anchoring every building solidly to the pavement (ground AO look)
        dummy.position.set(mx + ox * 0.04, baseY + 0.24, mz + oz * 0.04);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(length + 0.1, 0.48, 0.18);
        dummy.updateMatrix();
        plinthItems.push(dummy.matrix.clone());

        // Carved diagonal wooden tundal struts under overhanging eaves on Newari houses
        if (isNewariArch && length >= 3.2) {
          const strutCount = Math.min(6, Math.floor(length / 1.6));
          for (let s = 0; s < strutCount; s++) {
            const t = (s + 0.5) / strutCount;
            dummy.position.set(ax + dx * t + ox * 0.24, baseY + height - 0.34, az + dz * t + oz * 0.24);
            dummy.rotation.set(0.58, yaw, 0);
            dummy.scale.set(0.11, 0.85, 0.14);
            dummy.updateMatrix();
            strutItems.push(dummy.matrix.clone());
          }
        }

        for (let floor = 0; floor < floors; floor++) {
          // Timber cornices on Newari walls / concrete slab bands on modern blocks
          dummy.position.set(mx + ox * 0.04, baseY + (floor + 1) * 2.72, mz + oz * 0.04);
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.set(length + 0.08, isNewariArch ? 0.14 : 0.1, isNewariArch ? 0.22 : 0.16);
          dummy.updateMatrix();
          bandItems.push(dummy.matrix.clone());

          // Modern concrete cantilevered balcony + metal railing on alternate upper floors
          if (isModernArch && floor >= 1 && index % 2 === 0 && length >= 4.2 && floor === 1) {
            const balW = Math.min(length * 0.62, 4.4);
            const balY = baseY + floor * 2.72 + 0.08;
            dummy.position.set(mx + ox * 0.45, balY, mz + oz * 0.45);
            dummy.rotation.set(0, yaw, 0);
            dummy.scale.set(balW, 0.14, 0.88);
            dummy.updateMatrix();
            balconyItems.push(dummy.matrix.clone());
            // Top horizontal metal rail
            dummy.position.set(mx + ox * 0.84, balY + 0.92, mz + oz * 0.84);
            dummy.scale.set(balW, 0.06, 0.06);
            dummy.updateMatrix();
            railingItems.push(dummy.matrix.clone());
            // Vertical railing pickets
            const pickets = Math.max(3, Math.floor(balW / 0.65));
            for (let pk = 0; pk <= pickets; pk++) {
              const pt = (pk / pickets - 0.5) * balW;
              dummy.position.set(mx + ox * 0.84 + tangentX * pt, balY + 0.48, mz + oz * 0.84 + tangentZ * pt);
              dummy.scale.set(0.045, 0.9, 0.045);
              dummy.updateMatrix();
              railingItems.push(dummy.matrix.clone());
            }
          }

          for (let column = 0; column < count; column++) {
            const t = (column + 1) / (count + 1);
            if (floor === 0 && column === Math.floor(count / 2)) {
              dummy.position.set(ax + dx * t, baseY + 1.1, az + dz * t);
              dummy.rotation.set(0, yaw, 0);
              dummy.scale.set(1.05, 2.2, 1.4);
              dummy.updateMatrix();
              doorItems.push(dummy.matrix.clone());
              if (isShop) {
                dummy.position.set(ax + dx * t + ox * 0.1, baseY + 1.12, az + dz * t + oz * 0.1);
                dummy.rotation.set(0, yaw, 0);
                dummy.scale.set(2.3, 2.05, 1.7);
                dummy.updateMatrix();
                shutterItems.push(dummy.matrix.clone());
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
            dummy.scale.set(isNewariArch ? 0.86 : 1.02, isNewariArch ? 0.96 : 1.08, 1);
            dummy.updateMatrix();
            items.push(dummy.matrix.clone());
            const hashLit = Math.abs(Math.sin(way.id * 3.1 + floor * 7.7 + column * 11.3));
            itemLit.push(hashLit > 0.48 ? 1 : 0);
            itemNewari.push(isNewariArch ? 1 : 0);
            const baseX = dummy.position.x, baseWinY = dummy.position.y, baseZ = dummy.position.z, frameYaw = dummy.rotation.y;
            const frame = (offsetX: number, offsetY: number, width: number, frameHeight: number) => {
              dummy.position.set(baseX + Math.cos(frameYaw) * offsetX, baseWinY + offsetY, baseZ - Math.sin(frameYaw) * offsetX);
              dummy.scale.set(width, frameHeight, 1.5);
              dummy.updateMatrix();
              timber.push(dummy.matrix.clone());
            };
            frame(-0.47, 0, 0.09, 1.1);
            frame(0.47, 0, 0.09, 1.1);
            frame(0, -0.5, 1.04, 0.09);
            frame(0, 0.5, 1.04, 0.09);
            frame(0, 0, 0.055, 0.95);
            // Richer lattice bars on Newari ankhijhyal windows
            for (const yOffset of [-0.22, 0, 0.22]) frame(0, yOffset, 0.82, 0.045);
            for (const xOffset of [-0.2, 0.2]) frame(xOffset, 0, 0.045, 0.88);
            frame(0, -0.59, 1.18, 0.11);
            dummy.position.set(baseX, baseWinY + 0.68, baseZ);
            dummy.rotation.set(0, frameYaw, 0);
            dummy.scale.set(isNewariArch ? 1.28 : 1.14, isNewariArch ? 0.19 : 0.12, 1.85);
            dummy.updateMatrix();
            timber.push(dummy.matrix.clone());
            if (isNewariArch && floor >= 1 && column % 2 === 0) {
              dummy.position.set(baseX + ox * 0.11, baseWinY, baseZ + oz * 0.11);
              dummy.rotation.set(0, frameYaw, 0);
              dummy.scale.set(0.92, 1.18, 0.2);
              dummy.updateMatrix();
              bayItems.push(dummy.matrix.clone());
            }
          }
        }
      }
    }
    return { windows: items, windowLit: itemLit, windowNewari: itemNewari, frames: timber, bands: bandItems, doors: doorItems, bays: bayItems, shutters: shutterItems, awningsF: awningItems, signs: signItems, struts: strutItems, balconies: balconyItems, railings: railingItems, plinths: plinthItems };
  }, [buildings]);

  const mesh = useRef<THREE.InstancedMesh>(null);
  const frameMesh = useRef<THREE.InstancedMesh>(null);
  const bandMesh = useRef<THREE.InstancedMesh>(null);
  const doorMesh = useRef<THREE.InstancedMesh>(null);
  const bayMesh = useRef<THREE.InstancedMesh>(null);
  const shutterMesh = useRef<THREE.InstancedMesh>(null);
  const awningMesh = useRef<THREE.InstancedMesh>(null);
  const signMesh = useRef<THREE.InstancedMesh>(null);
  const strutMesh = useRef<THREE.InstancedMesh>(null);
  const balconyMesh = useRef<THREE.InstancedMesh>(null);
  const railingMesh = useRef<THREE.InstancedMesh>(null);
  const plinthMesh = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    if (!mesh.current) return;
    windows.forEach((matrix, index) => {
      mesh.current?.setMatrixAt(index, matrix);
      const lit = dusk && windowLit[index] === 1;
      const color = lit ? '#ffc970' : windowNewari[index] ? '#38271c' : dusk ? '#30353a' : '#58636a';
      mesh.current?.setColorAt(index, new THREE.Color(color));
    });
    mesh.current.instanceMatrix.needsUpdate = true;
    if (mesh.current.instanceColor) mesh.current.instanceColor.needsUpdate = true;
    mesh.current.count = windows.length;
  }, [windows, windowLit, windowNewari, dusk]);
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
      awningsF.forEach((_, i) => awningMesh.current?.setColorAt(i, new THREE.Color(['#7d3626', '#2b5868', '#3c6142', '#8f5d2a'][i % 4])));
      if (awningMesh.current.instanceColor) awningMesh.current.instanceColor.needsUpdate = true;
    }
    if (signMesh.current) {
      signs.forEach((matrix, index) => signMesh.current?.setMatrixAt(index, matrix));
      signMesh.current.instanceMatrix.needsUpdate = true;
      signMesh.current.count = signs.length;
    }
    if (strutMesh.current) {
      struts.forEach((m, i) => strutMesh.current?.setMatrixAt(i, m));
      strutMesh.current.instanceMatrix.needsUpdate = true;
      strutMesh.current.count = struts.length;
    }
    if (balconyMesh.current) {
      balconies.forEach((m, i) => balconyMesh.current?.setMatrixAt(i, m));
      balconyMesh.current.instanceMatrix.needsUpdate = true;
      balconyMesh.current.count = balconies.length;
    }
    if (railingMesh.current) {
      railings.forEach((m, i) => railingMesh.current?.setMatrixAt(i, m));
      railingMesh.current.instanceMatrix.needsUpdate = true;
      railingMesh.current.count = railings.length;
    }
    if (plinthMesh.current) {
      plinths.forEach((m, i) => plinthMesh.current?.setMatrixAt(i, m));
      plinthMesh.current.instanceMatrix.needsUpdate = true;
      plinthMesh.current.count = plinths.length;
    }
  }, [bays, shutters, awningsF, signs, struts, balconies, railings, plinths]);

  return (
    <>
      <instancedMesh ref={mesh} args={[undefined, undefined, Math.max(1, windows.length)]} count={windows.length} frustumCulled={false}>
        <boxGeometry args={[1, 1, 0.05]} />
        <meshStandardMaterial
          color="#ffffff"
          emissive={dusk ? '#ffb550' : '#1b2633'}
          emissiveIntensity={dusk ? 0.85 : 0.16}
          roughness={dusk ? 0.35 : 0.28}
          metalness={dusk ? 0.05 : 0.28}
        />
      </instancedMesh>
      <instancedMesh ref={frameMesh} args={[undefined, undefined, Math.max(1, frames.length)]} count={frames.length} frustumCulled={false}>
        <boxGeometry args={[1, 1, 0.08]} />
        <meshStandardMaterial color="#5e3d28" roughness={0.86} />
      </instancedMesh>
      <instancedMesh ref={bandMesh} args={[undefined, undefined, Math.max(1, bands.length)]} count={bands.length} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#6a4932" roughness={0.9} />
      </instancedMesh>
      <instancedMesh ref={doorMesh} args={[undefined, undefined, Math.max(1, doors.length)]} count={doors.length} frustumCulled={false}>
        <boxGeometry args={[1, 1, 0.07]} />
        <meshStandardMaterial color="#4a2f1e" roughness={0.88} />
      </instancedMesh>
      <instancedMesh ref={bayMesh} args={[undefined, undefined, Math.max(1, bays.length)]} count={bays.length} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#3f2617" roughness={0.84} />
      </instancedMesh>
      <instancedMesh ref={strutMesh} args={[undefined, undefined, Math.max(1, struts.length)]} count={struts.length} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#311d11" roughness={0.86} />
      </instancedMesh>
      <instancedMesh ref={balconyMesh} args={[undefined, undefined, Math.max(1, balconies.length)]} count={balconies.length} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#b4aba0" roughness={0.92} />
      </instancedMesh>
      <instancedMesh ref={railingMesh} args={[undefined, undefined, Math.max(1, railings.length)]} count={railings.length} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#262c30" roughness={0.42} metalness={0.72} />
      </instancedMesh>
      <instancedMesh ref={shutterMesh} args={[undefined, undefined, Math.max(1, shutters.length)]} count={shutters.length} frustumCulled={false}>
        <boxGeometry args={[1, 1, 0.08]} />
        <meshStandardMaterial map={shutterPbr.map} normalMap={shutterPbr.normalMap} normalScale={new THREE.Vector2(0.85, 0.85)} roughnessMap={shutterPbr.roughnessMap} color="#d6dce0" roughness={0.92} metalness={0.35} />
      </instancedMesh>
      <instancedMesh ref={awningMesh} args={[undefined, undefined, Math.max(1, awningsF.length)]} count={awningsF.length} frustumCulled={false}>
        <boxGeometry args={[1, 1, 0.06]} />
        <meshStandardMaterial roughness={0.9} side={THREE.DoubleSide} />
      </instancedMesh>
      <instancedMesh ref={signMesh} args={[undefined, undefined, Math.max(1, signs.length)]} count={signs.length} frustumCulled={false}>
        <boxGeometry args={[1, 1, 0.08]} />
        <meshStandardMaterial map={shopSignTexture} color="#ffffff" roughness={0.82} />
      </instancedMesh>
      <instancedMesh ref={plinthMesh} args={[undefined, undefined, Math.max(1, plinths.length)]} count={plinths.length} frustumCulled={false} receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#4e473f" roughness={0.96} />
      </instancedMesh>
    </>
  );
}

function YatraProp({ name, x = 0, y = 0, z = 0, yaw = 0, scale = 1, fitSize, fallback }: {
  name: string; x?: number; y?: number; z?: number; yaw?: number; scale?: number | [number, number, number];
  fitSize?: [number, number, number]; fallback?: ReactNode;
}) {
  const inst = useYatraSpawn(name, { castShadow: true });
  const fit = useMemo(() => {
    if (!inst || !fitSize) return null;
    inst.object.updateWorldMatrix(true, true);
    const bounds = new THREE.Box3().setFromObject(inst.object);
    const size = bounds.getSize(new THREE.Vector3());
    const fittedScale: [number, number, number] = [
      fitSize[0] / Math.max(size.x, 0.001),
      fitSize[1] / Math.max(size.y, 0.001),
      fitSize[2] / Math.max(size.z, 0.001),
    ];
    const center = bounds.getCenter(new THREE.Vector3());
    return {
      scale: fittedScale,
      offset: [
        -center.x * fittedScale[0],
        -bounds.min.y * fittedScale[1],
        -center.z * fittedScale[2],
      ] as [number, number, number],
    };
  }, [inst, fitSize]);
  if (!inst) return fallback ?? null;
  const position: [number, number, number] = fit
    ? [
      x + fit.offset[0] * Math.cos(yaw) + fit.offset[2] * Math.sin(yaw),
      y + fit.offset[1],
      z - fit.offset[0] * Math.sin(yaw) + fit.offset[2] * Math.cos(yaw),
    ]
    : [x, y, z];
  return <primitive object={inst.object} position={position} rotation={[0, yaw, 0]} scale={fit?.scale ?? scale} />;
}

function facadeOf(way: OSMWay) {
  if ((way.geometry?.length ?? 0) < 4) return null;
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
  // Project all footprint corners onto the facade tangent / outward normal
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  const tx = best.dx / best.length, tz = best.dz / best.length;
  for (const p of points) {
    const [x, z] = localPoint(p);
    const u = (x - best.x) * tx + (z - best.z) * tz;
    const v = (x - best.x) * nx + (z - best.z) * nz;
    minU = Math.min(minU, u); maxU = Math.max(maxU, u);
    minV = Math.min(minV, v); maxV = Math.max(maxV, v);
  }
  const uMid = (minU + maxU) / 2, vMid = (minV + maxV) / 2;
  return {
    x: best.x + nx * 0.035, z: best.z + nz * 0.035, yaw: Math.atan2(nx, nz),
    nx, nz,
    cx: best.x + tx * uMid + nx * vMid, cz: best.z + tz * uMid + nz * vMid,
    width: maxU - minU, depth: maxV - minV,
    faceWidth: Math.min(best.length * 0.82, 7.2),
    baseY: Number.parseFloat(way.tags?._be ?? '0') || 0,
  };
}

// Upgrades selected OSM residential footprints with detailed Kathmandu GLBs.
// Selection is ID-based so approach distance never changes a house's model.
function HeroNewariBuilding({ way, fallback }: { way: OSMWay; fallback: ReactNode }) {
  const info = useMemo(() => {
    const f = facadeOf(way);
    if (!f) return null;
    const height = buildingHeight(way.tags ?? {}, way.id);
    const name = height > 6.5 ? 'nepal_light_bahal_monastery' : height > 5.2 ? 'nepal_light_newari_courtyard_building' : (Math.abs(way.id) % 2 ? 'nepal_light_newari_townhouse' : 'nepal_light_newari_shop_house');
    return { name, f, fitSize: [f.width, height, f.depth] as [number, number, number] };
  }, [way]);
  if (!info) return null;
  return (
    <YatraProp
      name={info.name}
      x={info.f.cx}
      y={info.f.baseY}
      z={info.f.cz}
      yaw={info.f.yaw}
      fitSize={info.fitSize}
      fallback={fallback}
    />
  );
}

function HeroKathmanduBuilding({ way, fallback }: { way: OSMWay; fallback: ReactNode }) {
  const info = useMemo(() => {
    const f = facadeOf(way);
    if (!f) return null;
    const height = buildingHeight(way.tags ?? {}, way.id);
    const pool = height >= 10
      ? ['nepal_light_apartment_building', 'nepal_light_concrete_residential_house', 'nepal_light_commercial_building']
      : height >= 7
        ? ['nepal_light_apartment_building', 'nepal_light_commercial_building', 'nepal_light_concrete_residential_house', 'nepal_light_commercial_building']
        : ['nepal_light_concrete_residential_house', 'nepal_light_commercial_building', 'nepal_light_commercial_building', 'nepal_light_commercial_building'];
    const id = Math.abs(way.id);
    const name = pool[id % pool.length];
    return { name, f, fitSize: [f.width, height, f.depth] as [number, number, number] };
  }, [way]);
  if (!info) return null;
  return (
    <YatraProp
      name={info.name}
      x={info.f.cx}
      y={info.f.baseY}
      z={info.f.cz}
      yaw={info.f.yaw}
      fitSize={info.fitSize}
      fallback={fallback}
    />
  );
}

function heroHouseEligible(way: OSMWay | null): boolean {
  if (!way) return false;
  const f = facadeOf(way);
  if (!f) return false;
  return f.width >= 4 && f.width <= 42 && f.depth >= 3 && f.depth <= 36;
}

function heroBuildingRank(id: number) {
  const mixed = Math.imul(id ^ (id >>> 16), 0x45d9f3b);
  return (mixed ^ (mixed >>> 16)) >>> 0;
}

function KathmanduBuildingAsset({ way, fallback }: { way: OSMWay; fallback: ReactNode }) {
  const archetype = classifyArchetype(way.id, way.tags ?? {});
  return archetype === 'newari_house' || archetype === 'newari_shop'
    ? <HeroNewariBuilding way={way} fallback={fallback} />
    : <HeroKathmanduBuilding way={way} fallback={fallback} />;
}

function footprintAwayFromRoads(way: OSMWay, roads: OSMWay[]): boolean {
  const points = way.geometry ?? [];
  if (points.length < 4) return false;
  const [cx, cz] = points.reduce<[number, number]>((sum, point) => {
    const [x, z] = localPoint(point);
    return [sum[0] + x / points.length, sum[1] + z / points.length];
  }, [0, 0]);
  for (const road of roads) {
    if (/footway|path|cycleway|pedestrian|steps|bridleway/.test(road.tags?.highway ?? '')) continue;
    const roadPoints = road.geometry ?? [];
    const clearance = roadWidth(road) / 2 + 0.65;
    for (let i = 1; i < roadPoints.length; i++) {
      const [ax, az] = localPoint(roadPoints[i - 1]);
      const [bx, bz] = localPoint(roadPoints[i]);
      const dx = bx - ax, dz = bz - az;
      const lenSq = dx * dx + dz * dz;
      if (lenSq < 0.01) continue;
      const t = THREE.MathUtils.clamp(((cx - ax) * dx + (cz - az) * dz) / lenSq, 0, 1);
      if (Math.hypot(cx - (ax + t * dx), cz - (az + t * dz)) < clearance) return false;
    }
  }
  return true;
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

function pointInFootprint(x: number, z: number, points: readonly (readonly [number, number])[]) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, az] = points[i];
    const [bx, bz] = points[j];
    if ((az > z) !== (bz > z) && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}

function pointSegmentDistanceSq(x: number, z: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  const t = lenSq > 0 ? THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / lenSq, 0, 1) : 0;
  const px = x - (ax + t * dx), pz = z - (az + t * dz);
  return px * px + pz * pz;
}

function buildingOverlapsMotorRoad(way: OSMWay, roads: OSMWay[]) {
  const points = way.geometry ?? [];
  if (points.length < 4) return false;
  const footprint = points.map(localPoint);
  const minX = Math.min(...footprint.map(([x]) => x)), maxX = Math.max(...footprint.map(([x]) => x));
  const minZ = Math.min(...footprint.map(([, z]) => z)), maxZ = Math.max(...footprint.map(([, z]) => z));
  for (const road of roads) {
    const highway = road.tags?.highway ?? '';
    if (/footway|path|cycleway|pedestrian|steps|bridleway/.test(highway)) continue;
    const roadPoints = road.geometry ?? [];
    const clearance = Math.max(0, roadWidth(road) / 2 - 0.4);
    const clearanceSq = clearance * clearance;
    const sampleStep = Math.max(1, clearance * 0.6);
    for (let i = 1; i < roadPoints.length; i++) {
      const [ax, az] = localPoint(roadPoints[i - 1]);
      const [bx, bz] = localPoint(roadPoints[i]);
      if (Math.max(ax, bx) + clearance < minX || Math.min(ax, bx) - clearance > maxX
        || Math.max(az, bz) + clearance < minZ || Math.min(az, bz) - clearance > maxZ) continue;
      const length = Math.hypot(bx - ax, bz - az);
      if (length < 0.01) continue;
      const steps = Math.max(1, Math.ceil(length / sampleStep));
      for (let step = 0; step <= steps; step++) {
        const t = step / steps;
        const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        if (pointInFootprint(x, z, footprint)) return true;
        for (let edge = 0; edge < footprint.length; edge++) {
          const [ex, ez] = footprint[edge];
          const [nx, nz] = footprint[(edge + 1) % footprint.length];
          if (pointSegmentDistanceSq(x, z, ex, ez, nx, nz) < clearanceSq) return true;
        }
      }
    }
  }
  return false;
}

const isMainRoad = (way: OSMWay) => /motorway|trunk|primary|secondary|tertiary/.test(way.tags?.highway ?? '');

// Road asphalt and cobblestone paving now use createKathmanduPbrSet in kathmanduTextures.ts.

// Continuous ribbon road (adapted from the supplied street.js approach):
// resampled every 4 m along the mapped centreline with smoothed (mitered)
// joins, vertices draped on the DEM terrain, junction discs at bends, kerb
// strips at both edges, and dashed centre + solid edge markings on main roads.
function Road({ way, roughness = 0.92, asphaltPbr, cobblePbr }: { way: OSMWay; roughness?: number; asphaltPbr: PbrTextureSet; cobblePbr: PbrTextureSet }) {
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
    const miters = dirs.map(([dx, dz], i) => {
      if (i === 0 || i === rs.length - 1) return [-dz, dx, 1] as const;
      const prev = rs[i - 1], current = rs[i], next = rs[i + 1];
      const prevLength = Math.hypot(current[0] - prev[0], current[1] - prev[1]) || 1;
      const nextLength = Math.hypot(next[0] - current[0], next[1] - current[1]) || 1;
      const prevNormal: [number, number] = [-(current[1] - prev[1]) / prevLength, (current[0] - prev[0]) / prevLength];
      const nextNormal: [number, number] = [-(next[1] - current[1]) / nextLength, (next[0] - current[0]) / nextLength];
      let mx = prevNormal[0] + nextNormal[0], mz = prevNormal[1] + nextNormal[1];
      const miterLength = Math.hypot(mx, mz);
      if (miterLength < 0.001) return [nextNormal[0], nextNormal[1], 1] as const;
      mx /= miterLength;
      mz /= miterLength;
      const scale = THREE.MathUtils.clamp(1 / Math.max(0.5, mx * nextNormal[0] + mz * nextNormal[1]), 1, 2);
      return [mx, mz, scale] as const;
    });
    const dists = [0];
    for (let i = 1; i < rs.length; i++) dists.push(dists[i - 1] + Math.hypot(rs[i][0] - rs[i - 1][0], rs[i][1] - rs[i - 1][1]));
    const half = width / 2;

    const makeStrip = (offsets: number[], yAt: (x: number, z: number, off: number) => number, uvScale = 7) => {
      const pos: number[] = [], uv: number[] = [], idx: number[] = [];
      rs.forEach(([x, z], i) => {
        const [nx, nz, miterScale] = miters[i];
        for (const off of offsets) {
          const px = x + nx * off * miterScale, pz = z + nz * off * miterScale;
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

    // Junction discs removed: mitered ribbon strips already join segments smoothly without dark circular sidewalk overhang.
    const junctionGeo = roadGeo;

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
    let sidewalkGeo: THREE.BufferGeometry | null = null;
    if (!pedestrian && !bridge) {
      const sidewalkWidth = main ? 1.8 : 1.2;
      sidewalkGeo = makeStrip([
        -half - sidewalkWidth - 0.32,
        -half - 0.32,
        half + 0.32,
        half + sidewalkWidth + 0.32,
      ], (x, z) => groundHeight(x, z) + lift + 0.026);
      const cols = 4, idx: number[] = [];
      for (let i = 1; i < rs.length; i++) {
        const base = (i - 1) * cols;
        idx.push(base, base + 1, base + cols, base + 1, base + cols + 1, base + cols);
        idx.push(base + 2, base + 3, base + cols + 2, base + 3, base + cols + 3, base + cols + 2);
      }
      sidewalkGeo.setIndex(idx);
      sidewalkGeo.computeVertexNormals();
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
    return { roadGeo: junctionGeo, kerbGeo, sidewalkGeo, markGeo };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, width, lift, main]);

  useEffect(() => () => { built?.roadGeo.dispose(); built?.kerbGeo?.dispose(); built?.sidewalkGeo?.dispose(); built?.markGeo?.dispose(); }, [built]);
  if (!built) return null;
  const set = pedestrian ? cobblePbr : asphaltPbr;
  return (
    <group>
      <mesh geometry={built.roadGeo} receiveShadow>
        <meshStandardMaterial
          map={set.map}
          normalMap={set.normalMap}
          normalScale={new THREE.Vector2(pedestrian ? 0.68 : 0.48, pedestrian ? 0.68 : 0.48)}
          roughnessMap={set.roughnessMap}
          color={roughness < 0.5 ? '#c6ced6' : '#ffffff'}
          roughness={pedestrian ? Math.max(0.55, roughness) : roughness}
          metalness={roughness < 0.5 ? 0.18 : 0.03}
          side={THREE.DoubleSide}
          polygonOffset
          polygonOffsetFactor={-2}
          polygonOffsetUnits={-2}
        />
      </mesh>
      {built.kerbGeo && <mesh geometry={built.kerbGeo} receiveShadow>
        <meshStandardMaterial color={pedestrian ? '#aaa493' : '#8f8a7e'} roughness={1} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />
      </mesh>}
      {built.sidewalkGeo && <mesh geometry={built.sidewalkGeo} receiveShadow>
        <meshStandardMaterial
          map={cobblePbr.map}
          normalMap={cobblePbr.normalMap}
          normalScale={new THREE.Vector2(0.55, 0.55)}
          roughnessMap={cobblePbr.roughnessMap}
          roughness={0.96}
          side={THREE.DoubleSide}
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-1}
        />
      </mesh>}
      {built.markGeo && (
        <mesh geometry={built.markGeo}>
          <meshBasicMaterial color="#d8c690" transparent opacity={0.75} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-4} polygonOffsetUnits={-4} />
        </mesh>
      )}
    </group>
  );
}

function RoadJunctions({ roads, terrain, roughness, asphaltPbr }: { roads: OSMWay[]; terrain: TerrainData | null; roughness: number; asphaltPbr: PbrTextureSet }) {
  const geometries = useMemo(() => {
    const nodes = new Map<string, { x: number; z: number; arms: Array<{ dx: number; dz: number; halfWidth: number }> }>();
    for (const road of roads) {
      const tags = road.tags ?? {};
      if (/footway|path|cycleway|pedestrian|steps|bridleway/.test(tags.highway ?? '') || (tags.bridge && tags.bridge !== 'no')) continue;
      const points = (road.geometry ?? []).map(localPoint);
      if (points.length < 2) continue;
      for (let i = 0; i < points.length; i++) {
        const [x, z] = points[i];
        const key = `${Math.round(x * 2)},${Math.round(z * 2)}`;
        let node = nodes.get(key);
        if (!node) {
          node = { x, z, arms: [] };
          nodes.set(key, node);
        }
        const neighbors = [points[i - 1], points[i + 1]].filter((point): point is [number, number] => Boolean(point));
        for (const [nx, nz] of neighbors) {
          const dx = nx - x, dz = nz - z;
          const length = Math.hypot(dx, dz);
          if (length > 0.01) node.arms.push({ dx: dx / length, dz: dz / length, halfWidth: roadWidth(road) / 2 });
        }
      }
    }

    const cross = (origin: [number, number], a: [number, number], b: [number, number]) =>
      (a[0] - origin[0]) * (b[1] - origin[1]) - (a[1] - origin[1]) * (b[0] - origin[0]);
    const result: THREE.BufferGeometry[] = [];
    for (const node of nodes.values()) {
      if (node.arms.length < 3) continue;
      const corners: [number, number][] = [];
      for (const { dx, dz, halfWidth } of node.arms) {
        corners.push([node.x - dz * halfWidth, node.z + dx * halfWidth]);
        corners.push([node.x + dz * halfWidth, node.z - dx * halfWidth]);
      }
      corners.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const unique = corners.filter((point, index) => index === 0
        || Math.hypot(point[0] - corners[index - 1][0], point[1] - corners[index - 1][1]) > 0.05);
      if (unique.length < 3) continue;
      const lower: [number, number][] = [];
      for (const point of unique) {
        while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], point) <= 0) lower.pop();
        lower.push(point);
      }
      const upper: [number, number][] = [];
      for (let i = unique.length - 1; i >= 0; i--) {
        const point = unique[i];
        while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], point) <= 0) upper.pop();
        upper.push(point);
      }
      const hull = [...lower.slice(0, -1), ...upper.slice(0, -1)];
      if (hull.length < 3) continue;
      const center: [number, number] = [
        hull.reduce((sum, [x]) => sum + x / hull.length, 0),
        hull.reduce((sum, [, z]) => sum + z / hull.length, 0),
      ];
      const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
      const addVertex = (x: number, z: number) => {
        positions.push(x, groundHeight(x, z) + 0.078, z);
        uvs.push(x / 7, z / 7);
      };
      addVertex(center[0], center[1]);
      hull.forEach(([x, z]) => addVertex(x, z));
      for (let i = 0; i < hull.length; i++) indices.push(0, i + 1, (i + 1) % hull.length + 1);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geometry.setIndex(indices);
      geometry.computeVertexNormals();
      result.push(geometry);
    }
    return result;
  }, [roads, terrain]);
  useEffect(() => () => geometries.forEach((geometry) => geometry.dispose()), [geometries]);

  return <group>{geometries.map((geometry, index) => (
    <mesh key={index} geometry={geometry} receiveShadow>
      <meshStandardMaterial
        map={asphaltPbr.map}
        normalMap={asphaltPbr.normalMap}
        normalScale={new THREE.Vector2(0.48, 0.48)}
        roughnessMap={asphaltPbr.roughnessMap}
        roughness={roughness}
        metalness={0.03}
        side={THREE.DoubleSide}
        polygonOffset
        polygonOffsetFactor={-3}
        polygonOffsetUnits={-3}
      />
    </mesh>
  ))}</group>;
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
  const width = 3200;
  const xAt = (i: number) => (i / Math.max(1, elevations.length - 1) - 0.5) * width;
  elevations.forEach((elevation, i) => {
    const y = Math.max(0, (elevation - baseline) * scale);
    if (i === 0) shape.moveTo(xAt(i), y);
    else shape.lineTo(xAt(i), y);
  });
  shape.lineTo(xAt(elevations.length - 1), 0);
  shape.lineTo(xAt(0), 0);
  shape.closePath();
  const geometry = new THREE.ShapeGeometry(shape);
  const positions = geometry.attributes.position;
  const colors = new Float32Array(positions.count * 4);
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), y = positions.getY(i);
    const edgeFade = Math.min(
      THREE.MathUtils.smoothstep(x + width / 2, 0, width * 0.12),
      THREE.MathUtils.smoothstep(width / 2 - x, 0, width * 0.12),
    );
    const heightFade = THREE.MathUtils.smoothstep(y, 0, 32);
    const offset = i * 4;
    colors[offset] = 1;
    colors[offset + 1] = 1;
    colors[offset + 2] = 1;
    colors[offset + 3] = edgeFade * heightFade;
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  return geometry;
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
  const foothills = useMemo(() => profiles ? ridgeGeometry(profiles.foothills, 0.048, 1280) : null, [profiles]);
  const himalaya = useMemo(() => profiles ? ridgeGeometry(profiles.himalaya, 0.048, 1280) : null, [profiles]);
  const snow = useMemo(() => profiles ? snowLineGeometry(profiles.himalaya, 0.048, 1280) : null, [profiles]);
  useEffect(() => () => { foothills?.dispose(); himalaya?.dispose(); snow?.dispose(); }, [foothills, himalaya, snow]);
  useFrame((_, delta) => { if (clouds.current) clouds.current.position.x += delta * 0.35; });
  const baseY = groundHeight(focus.x, focus.z) - 24;
  return (
    <group position={[focus.x, baseY, focus.z]}>
      {/* Surround Kathmandu Valley with DEM foothills & Himalayan skyline on all cardinal sides */}
      {foothills && [0, Math.PI / 2, Math.PI, -Math.PI / 2].map((ry) => (
        <mesh key={`fh-${ry}`} geometry={foothills} rotation={[0, ry, 0]} position={[Math.sin(ry) * -520, 0, Math.cos(ry) * -520]}>
          <meshStandardMaterial color={dusk ? '#46524d' : '#6f826c'} roughness={1} side={THREE.DoubleSide} fog={false} transparent vertexColors opacity={dusk ? 0.65 : 0.72} />
        </mesh>
      ))}
      {himalaya && (
        <mesh geometry={himalaya} position={[0, 12, -960]}>
          <meshStandardMaterial color={dusk ? '#5e6b74' : '#96aab4'} roughness={1} side={THREE.DoubleSide} fog={false} transparent vertexColors opacity={dusk ? 0.72 : 0.8} />
        </mesh>
      )}
      {snow && (
        <mesh geometry={snow} position={[0, 12, -959.6]}>
          <meshStandardMaterial color={dusk ? '#cfc8bd' : '#f4f5f2'} roughness={0.92} side={THREE.DoubleSide} fog={false} transparent opacity={dusk ? 0.75 : 0.88} />
        </mesh>
      )}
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

function DurbarPlazaLife({ center, collides }: { center: [number, number]; collides?: (x: number, z: number, r: number) => boolean }) {
  const [cx, cz] = center;
  const stalls = useMemo(
    () => [
      { dx: -16, dz: -8, color: '#d43a32' },
      { dx: -10, dz: -11, color: '#e8b62c' },
      { dx: -4, dz: -13, color: '#2768b0' },
      { dx: 4, dz: -12, color: '#218b82' },
      { dx: 11, dz: -9, color: '#d43a32' },
      { dx: 17, dz: -5, color: '#315ea8' },
      { dx: -12, dz: -3, color: '#f2f3f5' },
      { dx: 8, dz: -3, color: '#e6a52a' },
    ].map((s) => ({ x: cx + s.dx, z: cz + s.dz, y: groundHeight(cx + s.dx, cz + s.dz), color: s.color })),
    [cx, cz],
  );
  // Detailed Kathmandu Pack characters beside the Durbar market stalls
  const vendors = useMemo(
    () => [
      { x: cx - 15.2, z: cz - 6.6, yaw: 0.4, name: 'nepal_light_street_vendor', fitSize: [0.58, 1.72, 0.58] as [number, number, number] },
      { x: cx - 3.4, z: cz - 11.4, yaw: -0.2, name: 'nepal_light_shopkeeper', fitSize: [0.58, 1.72, 0.58] as [number, number, number] },
      { x: cx + 4.8, z: cz - 10.6, yaw: 0.1, name: 'nepal_light_university_student', fitSize: [0.58, 1.72, 0.58] as [number, number, number] },
      { x: cx + 12.8, z: cz - 6.7, yaw: -0.4, name: 'nepal_light_elderly_pedestrian', fitSize: [0.58, 1.72, 0.58] as [number, number, number] },
    ]
      .map((v) => ({ ...v, y: groundHeight(v.x, v.z) }))
      .filter((v) => !collides || !collides(v.x, v.z, 0.5)),
    [cx, cz, collides],
  );
  const ambient = useMemo(
    () => [
      { x: cx + 2.5, z: cz - 14.2, yaw: -0.3, name: 'nepal_light_tourist', fitSize: [0.58, 1.72, 0.58] as [number, number, number] },
      { x: cx - 13.5, z: cz - 13.3, yaw: 0.6, name: 'nepal_light_elderly_pedestrian', fitSize: [0.58, 1.72, 0.58] as [number, number, number] },
      { x: cx + 7.8, z: cz - 14.6, yaw: -0.8, name: 'nepal_light_office_worker', fitSize: [0.58, 1.72, 0.58] as [number, number, number] },
      { x: cx - 1.2, z: cz - 6.2, yaw: 0.2, name: 'nepal_light_university_student', fitSize: [0.58, 1.72, 0.58] as [number, number, number] },
    ]
      .map((v) => ({ ...v, y: groundHeight(v.x, v.z) }))
      .filter((v) => !collides || !collides(v.x, v.z, 0.5)),
    [cx, cz, collides],
  );
  const glbStalls: Record<number, string> = {
    0: 'nepal_light_tarkari_pasal', 1: 'nepal_light_chiya_pasal',
    2: 'nepal_light_momo_restaurant', 3: 'nepal_light_kirana_pasal',
    4: 'nepal_light_pharmacy', 5: 'nepal_light_hardware_shop',
    6: 'nepal_light_mobile_shop', 7: 'nepal_light_bakery',
  };
  const shrineY = groundHeight(cx - 2, cz - 18);
  const plazaPieces = useMemo(
    () => [
      { name: 'mani_prayer_wheel_wall', dx: -9, dz: -18, yaw: 0.2, scale: 1 },
      { name: 'guardian_lion_pair', dx: -5.8, dz: -15.2, yaw: 0.1, scale: 1 },
      { name: 'dhunge_dhara_stone_spout', dx: 5.5, dz: -17, yaw: -0.4, scale: 1 },
      { name: 'brass_butter_lamp_stand', dx: 1.6, dz: -15.8, yaw: 0, scale: 1 },
      { name: 'ganesh_street_shrine', dx: 10, dz: -16, yaw: -0.5, scale: 1.1 },
      { name: 'tuki_lantern_post', dx: -13, dz: -16, yaw: 0, scale: 1 },
      { name: 'tuki_lantern_post', dx: 13, dz: -13, yaw: 0, scale: 1 },
    ]
      .map((p) => ({ ...p, x: cx + p.dx, z: cz + p.dz, y: groundHeight(cx + p.dx, cz + p.dz) }))
      .filter((p) => !collides || !collides(p.x, p.z, 1.1)),
    [cx, cz, collides],
  );
  return (
    <group>
      {vendors.map((v, idx) => (
        <YatraProp key={`v-${idx}`} name={v.name} x={v.x} y={v.y} z={v.z} yaw={v.yaw} fitSize={v.fitSize} />
      ))}
      {ambient.map((v, idx) => (
        <YatraProp key={`a-${idx}`} name={v.name} x={v.x} y={v.y} z={v.z} yaw={v.yaw} fitSize={v.fitSize} />
      ))}
      {plazaPieces.map((p, idx) => (
        <YatraProp key={`p-${idx}`} name={p.name} x={p.x} y={p.y} z={p.z} yaw={p.yaw} scale={p.scale} />
      ))}
      {/* Colorful Durbar Square market umbrellas & stalls */}
      {stalls.map((stall, index) => (
        glbStalls[index] ? (
          <YatraProp key={index} name={glbStalls[index]} x={stall.x} y={stall.y} z={stall.z} yaw={index === 5 ? -0.3 : 0.2} />
        ) : (
          <group key={index} position={[stall.x, stall.y, stall.z]}>
            {/* Wooden table + wares */}
            <mesh position={[0, 0.42, 0]} castShadow>
              <boxGeometry args={[1.9, 0.84, 1.1]} />
              <meshStandardMaterial color="#3c4c57" roughness={0.85} />
            </mesh>
            <mesh position={[-0.4, 0.92, 0]} castShadow><sphereGeometry args={[0.22, 8, 6]} /><meshStandardMaterial color="#d8a33a" roughness={0.8} /></mesh>
            <mesh position={[0.15, 0.92, 0.1]} castShadow><sphereGeometry args={[0.2, 8, 6]} /><meshStandardMaterial color="#c93e2e" roughness={0.8} /></mesh>
            <mesh position={[0.55, 0.92, -0.05]} castShadow><sphereGeometry args={[0.18, 8, 6]} /><meshStandardMaterial color="#4e8c44" roughness={0.8} /></mesh>
            {/* Umbrella pole & canopy */}
            <mesh position={[0, 1.45, 0]} castShadow><cylinderGeometry args={[0.04, 0.05, 2.2, 6]} /><meshStandardMaterial color="#4a3a2a" roughness={0.8} /></mesh>
            <mesh position={[0, 2.55, 0]} castShadow><coneGeometry args={[1.75, 0.55, 8]} /><meshStandardMaterial color={stall.color} roughness={0.78} side={THREE.DoubleSide} /></mesh>
          </group>
        )
      ))}
      {/* Traditional Basantapur Newari rest pavilion (pati) */}
      <YatraProp name="pati_square_pavilion" x={cx - 2} y={shrineY} z={cz - 18} yaw={0} />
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
  // Natural Kathmandu valley earth, dry grass, and fine gravel — looks grounded
  // across both flat valley areas and steep hillsides like Swayambhunath.
  ctx.fillStyle = '#8b8372';
  ctx.fillRect(0, 0, 512, 512);
  const patches = [
    'rgba(104, 114, 78, 0.24)',
    'rgba(148, 134, 108, 0.24)',
    'rgba(122, 114, 96, 0.22)',
    'rgba(88, 96, 68, 0.18)',
  ];
  for (let i = 0; i < 320; i++) {
    ctx.fillStyle = patches[i % patches.length];
    const x = (i * 83.7) % 512;
    const y = (i * 141.3) % 512;
    const rx = 18 + (i % 7) * 9;
    const ry = 14 + (i % 5) * 8;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, (i % 6) * 0.5, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 9500; i++) {
    const x = (i * 73.17) % 512;
    const y = (i * 137.31) % 512;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(64,58,46,0.16)' : i % 3 === 1 ? 'rgba(186,174,148,0.14)' : 'rgba(92,102,68,0.14)';
    ctx.fillRect(x, y, 2, 2);
  }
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
    const spacing = LOW_POWER ? 9.5 : 7.2;
    const startX = Math.floor((focus.x - radius) / spacing);
    const endX = Math.ceil((focus.x + radius) / spacing);
    const startZ = Math.floor((focus.z - radius) / spacing);
    const endZ = Math.ceil((focus.z + radius) / spacing);
    for (let cellX = startX; cellX <= endX; cellX++) for (let cellZ = startZ; cellZ <= endZ; cellZ++) {
      const key = (cellX * 73856093) ^ (cellZ * 19349663);
      const rand = (n: number) => { const v = Math.sin(key * 0.00017 + n * 78.233) * 43758.5453; return v - Math.floor(v); };
      if (rand(1) < 0.72) continue;
      const x = (cellX + 0.5) * spacing + (rand(2) - 0.5) * spacing;
      const z = (cellZ + 0.5) * spacing + (rand(3) - 0.5) * spacing;
      if (Math.hypot(x - focus.x, z - focus.z) > radius || !clearOfRoad(x, z) || collidesWithBuildings(x, z, buildings, 1.3)) continue;
      const slope = Math.abs(groundHeight(x + 0.8, z) - groundHeight(x - 0.8, z)) + Math.abs(groundHeight(x, z + 0.8) - groundHeight(x, z - 0.8));
      if (slope > 0.9) continue;
      out.push({ x, z, size: 0.48 + rand(4) * 0.42, tone: rand(5), yaw: rand(6) * Math.PI });
      if (out.length >= (LOW_POWER ? 180 : 420)) return out;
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
    // Low rounded ground-cover tuft instead of tall pointy spikes.
    const result = new THREE.BufferGeometry();
    result.setAttribute('position', new THREE.Float32BufferAttribute([
      -0.16, 0, 0, 0.16, 0, 0, -0.14, 0.12, 0, 0.14, 0.12, 0, 0, 0.21, 0,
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

function Ground({ roads, terrain, roadRoughness = 0.92, asphaltPbr, cobblePbr }: { roads: OSMWay[]; terrain: TerrainData | null; roadRoughness?: number; asphaltPbr: PbrTextureSet; cobblePbr: PbrTextureSet }) {
  const { texture, terrainTexture, bumpTexture, terrainBumpTexture } = useMemo(() => {
    const flat = makeSoilTexture();
    flat.repeat.set(3600, 3600); // ~11 m per tile (~1.3 m realistic courtyard slabs)
    const terr = flat.clone();
    if (terrain) terr.repeat.set(Math.max(80, ((terrain.cols - 1) * terrain.step) / 10), Math.max(80, ((terrain.rows - 1) * terrain.step) / 10));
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
        <Road key={road.id} way={road} roughness={roadRoughness} asphaltPbr={asphaltPbr} cobblePbr={cobblePbr} />
      ))}
      <RoadJunctions roads={roads} terrain={terrain} roughness={roadRoughness} asphaltPbr={asphaltPbr} />
    </group>
  );
}

/** Walking-mode avatar powered by the committed Yatra GLB with idle/walk clips. */
function WalkerAvatar({ poseRef }: { poseRef: React.MutableRefObject<{ x: number; y: number; z: number; yaw: number; speed: number; visible: boolean }> }) {
  const riderStyle = useGame((state) => state.riderStyle);
  const model = riderStyle === 'she' ? 'person_woman_kurta' : 'person_man_daura';
  const inst = useYatraSpawn(model, { castShadow: true, initialClip: 'idle' });
  const fit = useMemo(() => inst ? fitModelToHeight(inst.object, 1.72) : { scale: new THREE.Vector3(1, 1, 1), groundOffset: 0 }, [inst]);
  useEffect(() => {
    if (inst) inst.object.scale.copy(fit.scale);
  }, [inst, fit.scale]);
  useFrame((_, delta) => {
    if (!inst) return;
    const p = poseRef.current;
    inst.object.visible = p.visible;
    if (!p.visible) return;
    inst.object.position.set(p.x, p.y + fit.groundOffset, p.z);
    inst.object.rotation.set(0, p.yaw, 0);
    inst.play(Math.abs(p.speed) > 0.15 ? 'walk' : 'idle');
    inst.update(Math.min(delta, 0.05), 0);
  });
  if (!inst) return null;
  return <primitive object={inst.object} />;
}

/** Minimalist cockpit handlebar/gauge cluster shown in cameraMode === 'cockpit'. */
function CockpitOverlay({ rootRef }: { rootRef: React.MutableRefObject<THREE.Group | null> }) {
  const steerRef = useRef<THREE.Group>(null);
  const needleRef = useRef<THREE.Mesh>(null);
  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    if (steerRef.current) {
      steerRef.current.rotation.y = THREE.MathUtils.damp(steerRef.current.rotation.y, input.turn * 0.22, 10, dt);
    }
    if (needleRef.current) {
      const spd = useGame.getState().speed;
      const ratio = THREE.MathUtils.clamp(spd / 140, 0, 1);
      needleRef.current.rotation.z = Math.PI * 0.65 - ratio * Math.PI * 1.3;
    }
    void rootRef;
  });
  return (
    <group ref={steerRef} position={[0, 1.08, 0.42]}>
      {/* Handlebars */}
      <mesh position={[0, 0.04, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.018, 0.018, 0.72, 10]} />
        <meshStandardMaterial color="#1f2326" roughness={0.45} metalness={0.7} />
      </mesh>
      <mesh position={[-0.36, 0.04, -0.02]} rotation={[0.1, 0.18, Math.PI / 2]}>
        <cylinderGeometry args={[0.025, 0.025, 0.16, 10]} />
        <meshStandardMaterial color="#141414" roughness={0.9} />
      </mesh>
      <mesh position={[0.36, 0.04, -0.02]} rotation={[0.1, -0.18, Math.PI / 2]}>
        <cylinderGeometry args={[0.025, 0.025, 0.16, 10]} />
        <meshStandardMaterial color="#141414" roughness={0.9} />
      </mesh>
      {/* Analog gauge cluster */}
      <group position={[0, 0.11, 0.09]} rotation={[-0.55, 0, 0]}>
        <mesh>
          <cylinderGeometry args={[0.08, 0.086, 0.04, 18]} />
          <meshStandardMaterial color="#1c2024" roughness={0.35} metalness={0.6} />
        </mesh>
        <mesh position={[0, 0.022, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[0.068, 18]} />
          <meshStandardMaterial color="#e8dec9" emissive="#4a3f28" emissiveIntensity={0.3} roughness={0.6} />
        </mesh>
        <mesh ref={needleRef} position={[0, 0.026, 0]} rotation={[-Math.PI / 2, 0, Math.PI * 0.65]}>
          <boxGeometry args={[0.008, 0.055, 0.004]} />
          <meshStandardMaterial color="#c93024" />
        </mesh>
      </group>
      {/* Mirrors */}
      {[-0.38, 0.38].map((mx) => (
        <group key={mx} position={[mx, 0.18, 0.04]}>
          <mesh position={[0, -0.07, 0]} rotation={[0, 0, mx < 0 ? 0.25 : -0.25]}>
            <cylinderGeometry args={[0.007, 0.007, 0.15, 6]} />
            <meshStandardMaterial color="#2a2d30" metalness={0.8} roughness={0.3} />
          </mesh>
          <mesh rotation={[0, mx < 0 ? 0.25 : -0.25, 0]}>
            <boxGeometry args={[0.12, 0.075, 0.015]} />
            <meshStandardMaterial color="#222528" metalness={0.6} roughness={0.4} />
          </mesh>
          <mesh position={[0, 0, -0.009]} rotation={[0, mx < 0 ? 0.25 : -0.25, 0]}>
            <planeGeometry args={[0.1, 0.06]} />
            <meshStandardMaterial color="#8fa8be" metalness={0.95} roughness={0.12} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function Vehicle({ dusk, hideRider, showCockpit, rootRef }: { dusk: boolean; hideRider?: boolean; showCockpit?: boolean; rootRef: React.MutableRefObject<THREE.Group | null> }) {
  return (
    <group>
      {/* Ground contact shadow disc so the bike always sits planted on the road even on LOW_POWER */}
      <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={[0.72, 1.35, 1]}>
        <circleGeometry args={[0.92, 18]} />
        <meshBasicMaterial color="#0b0c0e" transparent opacity={0.28} depthWrite={false} polygonOffset polygonOffsetFactor={-4} polygonOffsetUnits={-4} />
      </mesh>
      <Suspense fallback={null}>
        <BikeModel includeRider={!hideRider} yOffset={0} />
      </Suspense>
      {showCockpit && <CockpitOverlay rootRef={rootRef} />}
      {dusk && <pointLight position={[0, 1.35, 3.8]} intensity={24} distance={44} decay={1.5} color="#ffe2a6" />}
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
      <Html position={[0, 15, 0]} center distanceFactor={68} style={{ pointerEvents: 'none' }}>
        <div className="world-landmark">
          <span>◈</span>
          <b>{label}</b>
        </div>
      </Html>
    </group>
  );
}

type LightingPreset = {
  sky: string;
  skyZenith: string;
  skyHorizon: string;
  fog: string;
  fogNear: number;
  fogFar: number;
  ambient: string;
  ambientIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  sun: string;
  sunIntensity: number;
  sunPos: [number, number, number];
  /** Physical sky scattering parameters; omitted at dusk where a starfield is used. */
  skyAtmosphere?: { turbidity: number; rayleigh: number; mieCoefficient: number; mieDirectionalG: number };
  post: { bloomStrength: number; bloomThreshold: number; exposure: number; contrast: number; saturation: number; sunGlow: number; sunTint: string };
};

const LIGHTING: Record<TimeOfDay, LightingPreset> = {
  morning: {
    sky: '#7aa9d6',
    skyZenith: '#77a9d8',
    skyHorizon: '#f5d9bb',
    fog: '#c4d2de',
    fogNear: 260,
    fogFar: 1800,
    ambient: '#e2ecfb',
    ambientIntensity: 0.46,
    hemiSky: '#a8d0f8',
    hemiGround: '#6c6860',
    hemiIntensity: 0.8,
    sun: '#fff4dc',
    sunIntensity: 3.15,
    sunPos: [140, 88, 60],
    skyAtmosphere: { turbidity: 2.4, rayleigh: 0.9, mieCoefficient: 0.0020, mieDirectionalG: 0.76 },
    post: { bloomStrength: 0.07, bloomThreshold: 1.4, exposure: 1.0, contrast: 1.04, saturation: 1.03, sunGlow: 0.03, sunTint: '#fff2d8' },
  },
  golden: {
    sky: '#e9a49a',
    skyZenith: '#c18eaa',
    skyHorizon: '#ffd0a4',
    fog: '#d7a19a',
    fogNear: 230,
    fogFar: 1550,
    ambient: '#f0bba9',
    ambientIntensity: 0.48,
    hemiSky: '#ffd0b5',
    hemiGround: '#66514a',
    hemiIntensity: 0.78,
    sun: '#ffb06e',
    sunIntensity: 3.15,
    sunPos: [72, 22, 112],
    skyAtmosphere: { turbidity: 7.5, rayleigh: 2.1, mieCoefficient: 0.0075, mieDirectionalG: 0.88 },
    post: { bloomStrength: 0.12, bloomThreshold: 1.26, exposure: 1.03, contrast: 1.05, saturation: 1.1, sunGlow: 0.09, sunTint: '#ffad7b' },
  },
  dusk: {
    sky: '#dd958f',
    skyZenith: '#77738b',
    skyHorizon: '#f6ac91',
    fog: '#b67f7a',
    fogNear: 175,
    fogFar: 1350,
    ambient: '#efb7a3',
    ambientIntensity: 0.52,
    hemiSky: '#ffc4a4',
    hemiGround: '#493b37',
    hemiIntensity: 0.68,
    sun: '#ffac79',
    sunIntensity: 2.45,
    sunPos: [72, 18, 112],
    skyAtmosphere: { turbidity: 8, rayleigh: 1.9, mieCoefficient: 0.0065, mieDirectionalG: 0.86 },
    post: { bloomStrength: 0.15, bloomThreshold: 1.22, exposure: 1.04, contrast: 1.05, saturation: 1.1, sunGlow: 0.1, sunTint: '#ff9d78' },
  },
};

/** Atmospheric sky + player-following sun so shadows stay sharp anywhere in the valley. */
function SceneLighting({
  preset,
  follow,
}: {
  preset: LightingPreset;
  follow: React.MutableRefObject<{ x: number; z: number }>;
}) {
  const sunRef = useRef<THREE.DirectionalLight>(null);
  const skyRef = useRef<THREE.Mesh>(null);
  const sunDiscRef = useRef<THREE.Group>(null);
  const target = useMemo(() => new THREE.Object3D(), []);
  const sunDirection = useMemo(() => new THREE.Vector3(...preset.sunPos).normalize(), [preset.sunPos]);
  const skyGeometry = useMemo(() => {
    const geometry = new THREE.SphereGeometry(1500, 64, 32);
    const positions = geometry.getAttribute('position');
    const colors = new Float32Array(positions.count * 3);
    const zenith = new THREE.Color(preset.skyZenith);
    const horizon = new THREE.Color(preset.skyHorizon);
    for (let i = 0; i < positions.count; i++) {
      const height = THREE.MathUtils.clamp((positions.getY(i) / 1500 + 0.08) / 0.58, 0, 1);
      const mix = height * height * (3 - 2 * height);
      const color = horizon.clone().lerp(zenith, mix);
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geometry;
  }, [preset.skyHorizon, preset.skyZenith]);

  useEffect(() => {
    if (sunRef.current) sunRef.current.target = target;
  }, [target]);
  useEffect(() => () => skyGeometry.dispose(), [skyGeometry]);

  useFrame(() => {
    if (!sunRef.current) return;
    const p = follow.current;
    const ground = groundHeight(p.x, p.z);
    sunRef.current.position.set(p.x + preset.sunPos[0], ground + preset.sunPos[1], p.z + preset.sunPos[2]);
    target.position.set(p.x, ground, p.z);
    target.updateMatrixWorld();
    skyRef.current?.position.set(p.x, ground, p.z);
    sunDiscRef.current?.position.set(p.x + sunDirection.x * 700, ground + sunDirection.y * 700, p.z + sunDirection.z * 700);
  });

  return (
    <>
      <ambientLight intensity={preset.ambientIntensity} color={preset.ambient} />
      <hemisphereLight args={[preset.hemiSky, preset.hemiGround, preset.hemiIntensity]} />
      <directionalLight
        ref={sunRef}
        position={preset.sunPos}
        intensity={preset.sunIntensity}
        color={preset.sun}
        castShadow
        shadow-mapSize={LOW_POWER ? [512, 512] : [2048, 2048]}
        shadow-radius={LOW_POWER ? 2 : 3}
        shadow-camera-left={-90}
        shadow-camera-right={90}
        shadow-camera-top={90}
        shadow-camera-bottom={-90}
        shadow-bias={-0.00015}
        shadow-normalBias={0.025}
      />
      <primitive object={target} />
      <mesh ref={skyRef} geometry={skyGeometry} renderOrder={-1000} frustumCulled={false}>
        <meshBasicMaterial vertexColors side={THREE.BackSide} depthWrite={false} toneMapped={false} />
      </mesh>
      <group ref={sunDiscRef}>
        <mesh>
          <sphereGeometry args={[40, 16, 12]} />
          <meshBasicMaterial color={preset.sun} transparent opacity={0.14} depthWrite={false} toneMapped={false} />
        </mesh>
        <mesh>
          <sphereGeometry args={[5, 16, 12]} />
          <meshBasicMaterial color="#fff0d4" toneMapped={false} />
        </mesh>
      </group>
    </>
  );
}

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

function uniqueById<T extends { id: number }>(items: T[]) {
  return [...new Map(items.map((item) => [item.id, item])).values()];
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
    traffic: Array.from({ length: AMBIENT_TRAFFIC_COUNT }, () => ({ x: 1e9, z: 1e9 })),
    walkers: Array.from({ length: AMBIENT_PEDESTRIAN_COUNT }, () => ({ x: 1e9, z: 1e9 })),
    dogs: Array.from({ length: 4 }, () => ({ x: 1e9, z: 1e9 })),
    cows: Array.from({ length: 2 }, () => ({ x: 1e9, z: 1e9 })),
    birds: Array.from({ length: 20 }, () => ({ x: 1e9, z: 1e9 })),
  }) as LifeRef;
  const poleRef = useRef<{ x: number; z: number }[]>([]);
  const teaStallsRef = useRef<{ x: number; z: number }[]>([]);
  const pitchRef = useRef(0);
  const deliveryTimer = useRef(0);
  const deliveryShown = useRef(-1);
  const lastThud = useRef(0);
  const lastHornPlayed = useRef(0);
  const lastDiscoveryCheck = useRef(0);
  const lastInteractAt = useRef(0);
  const autoCycleClock = useRef(0);
  const walkerPoseRef = useRef({ x: initialSpawn.x, y: 0, z: initialSpawn.z, yaw: initialSpawn.heading, speed: 0, visible: false });
  const footPos = useRef({ x: initialSpawn.x, z: initialSpawn.z, heading: initialSpawn.heading, speed: 0 });
  const { gl, scene, camera } = useThree();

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
      if (event.key.toLowerCase() === 'b' && event.ctrlKey && event.altKey) setShowColliderDebug((value) => !value);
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
          } catch (error) {
            if (attempt < 2) await new Promise((resolve) => window.setTimeout(resolve, 300 * (attempt + 1)));
            else console.error(`Could not load Kathmandu data chunk ${key}`, error);
          }
        }
        requestedChunks.current.delete(key);
        if (!succeeded && !missingChunks.current.has(key)) window.setTimeout(() => setChunkFocus((focus) => ({ ...focus })), 1800);
      })();
    }
  }, [chunkFocus]);

  const { realBuildings, realRoads, realWater, chunkLandmarks, realSignals } = useMemo(() => {
    const buildings: OSMWay[] = [], roads: OSMWay[] = [], water: ChunkWater[] = [], landmarks: ChunkLandmark[] = [];
    const signals: NonNullable<ChunkPayload['signals']> = [];
    for (const data of Object.values(loadedChunks)) {
      const ways = chunkWays(data);
      buildings.push(...ways.buildings); roads.push(...ways.roads);
      if (data.water) water.push(...data.water);
      if (data.landmarks) landmarks.push(...data.landmarks);
      if (data.signals) signals.push(...data.signals);
    }
    return {
      realBuildings: uniqueById(buildings),
      realRoads: uniqueById(roads),
      realWater: uniqueById(water),
      chunkLandmarks: uniqueById(landmarks),
      realSignals: uniqueById(signals),
    };
  }, [loadedChunks]);

  const spatialIndex = useMemo(() => {
    const realIndex = indexWorld({ elements: [...realBuildings, ...realRoads] });
    return mergeIndex(bundledIndex, realIndex);
  }, [bundledIndex, realBuildings, realRoads]);

  // Force a minimap resync after streamed chunks change the road index
  useEffect(() => { lastMapSync.current.time = 0; }, [spatialIndex]);
  const roads = useMemo(() => queryGrid(spatialIndex.roads, chunkFocus.x, chunkFocus.z, LOW_POWER ? 130 : 175), [spatialIndex, chunkFocus]);
  const trafficRoads = useMemo(
    () => queryGrid(spatialIndex.roads, chunkFocus.x, chunkFocus.z, 450),
    [spatialIndex, chunkFocus],
  );
  const renderBuildings = useMemo(
    () => queryGrid(spatialIndex.buildings, chunkFocus.x, chunkFocus.z, LOW_POWER ? 130 : 210)
      .filter((building) => !buildingOverlapsMotorRoad(building, roads)),
    [spatialIndex, chunkFocus, roads],
  );
  const detailedBuildings = useMemo(
    () => queryGrid(spatialIndex.buildings, chunkFocus.x, chunkFocus.z, LOW_POWER ? 52 : 88)
      .filter((building) => !buildingOverlapsMotorRoad(building, roads)),
    [spatialIndex, chunkFocus, roads],
  );
  const heroBuildings = useMemo(() => {
    return renderBuildings
      .map((way) => ({ way, facade: facadeOf(way) }))
      .filter(({ way, facade }) => {
        const type = way.tags?.building ?? '';
        const suitable = Boolean(type || way.tags?.shop);
        return suitable && !isReligious(way.tags ?? {}) && facade !== null
          && heroHouseEligible(way) && Math.hypot(facade.cx - chunkFocus.x, facade.cz - chunkFocus.z) < (LOW_POWER ? 110 : 130);
      })
      .sort((a, b) => {
        const roadSafeOrder = Number(footprintAwayFromRoads(b.way, roads)) - Number(footprintAwayFromRoads(a.way, roads));
        if (roadSafeOrder) return roadSafeOrder;
        return heroBuildingRank(a.way.id) - heroBuildingRank(b.way.id);
      })
      .slice(0, LOW_POWER ? 18 : 32)
      .map(({ way }) => way);
  }, [renderBuildings, roads, chunkFocus]);
  const heroBuildingIds = useMemo(() => new Set(heroBuildings.map((building) => building.id)), [heroBuildings]);
  const facadeBuildings = useMemo(
    () => detailedBuildings.filter((building) => !heroBuildingIds.has(building.id)),
    [detailedBuildings, heroBuildingIds],
  );
  const treeBuildings = useMemo(
    () => queryGrid(spatialIndex.buildings, chunkFocus.x, chunkFocus.z, LOW_POWER ? 140 : 190)
      .filter((building) => !buildingOverlapsMotorRoad(building, roads)),
    [spatialIndex, chunkFocus, roads],
  );
  const streetPropRoads = useMemo(() => roads.filter((road) => (road.geometry ?? []).some((point) => {
    const [x, z] = localPoint(point);
    return Math.hypot(x - chunkFocus.x, z - chunkFocus.z) < (LOW_POWER ? 78 : 112);
  })), [roads, chunkFocus]);
  const collidesCb = useCallback((x: number, z: number, r: number) => collidesWithBuildings(x, z, treeBuildings, r), [treeBuildings]);
  // Riding surface height: road ribbon sits +0.07 over the terrain mesh, so
  // the bike must ride at ribbon height on roads to touch, not float/sink.
  const surfaceAt = (x: number, z: number) => {
    let bestDist = Infinity, bestHalf = 0;
    for (const road of queryGrid(spatialIndex.roads, x, z, 18)) {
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

  const [textureVersion, setTextureVersion] = useState(0);
  const bump = useCallback(() => setTextureVersion((v) => v + 1), []);
  const brickPbr = useMemo(
    () => createKathmanduPbrSet('newari_brick.webp', 'brick', { repeatX: 2.2, repeatY: 2.2, normalStrength: 1.25, roughMin: 0.72, roughMax: 0.96, invertRoughness: true }, bump),
    [bump],
  );
  const plasterPbr = useMemo(
    () => createKathmanduPbrSet('weathered_plaster.webp', 'plaster', { repeatX: 1.25, repeatY: 1.25, normalStrength: 0.6, roughMin: 0.82, roughMax: 0.97, invertRoughness: true }, bump),
    [bump],
  );
  const roofPbr = useMemo(
    () => createKathmanduPbrSet('clay_roof_tiles.webp', 'roof', { repeatX: 2.0, repeatY: 2.0, normalStrength: 1.6, roughMin: 0.68, roughMax: 0.94, invertRoughness: true }, bump),
    [bump],
  );
  const asphaltPbr = useMemo(
    () => createKathmanduPbrSet('ktm_asphalt.webp', 'asphalt', { repeatX: 1, repeatY: 1, normalStrength: 1.9, roughMin: 0.72, roughMax: 0.98, invertRoughness: true }, bump),
    [bump],
  );
  const cobblePbr = useMemo(
    () => createKathmanduPbrSet('plaza_cobblestone.webp', 'cobble', { repeatX: 1, repeatY: 1, normalStrength: 2.1, roughMin: 0.65, roughMax: 0.95, invertRoughness: true }, bump),
    [bump],
  );
  const shutterPbr = useMemo(
    () => createKathmanduPbrSet('shop_shutter_facade.webp', 'shutter', { repeatX: 1, repeatY: 1, normalStrength: 2.2, roughMin: 0.45, roughMax: 0.86, invertRoughness: true }, bump),
    [bump],
  );
  useEffect(() => () => {
    brickPbr.dispose();
    plasterPbr.dispose();
    roofPbr.dispose();
    asphaltPbr.dispose();
    cobblePbr.dispose();
    shutterPbr.dispose();
  }, [brickPbr, plasterPbr, roofPbr, asphaltPbr, cobblePbr, shutterPbr]);

  const root = useRef<THREE.Group>(null);
  const cameraMode = useGame((state) => state.camera);
  const onFoot = useGame((state) => state.onFoot);
  const timeOfDay = useGame((state) => state.timeOfDay);
  const weather = useGame((state) => state.weather);
  const photoMode = useGame((state) => state.photoMode);
  const destinationId = useGame((state) => state.destinationId);
  const cityId = useGame((state) => state.cityId);
  const setPlayerPosition = useGame((state) => state.setPlayerPosition);
  const setBikeMotion = useGame((state) => state.setBikeMotion);
  const setSpeed = useGame((state) => state.setSpeed);
  const setHeading = useGame((state) => state.setHeading);
  const setMinimapRoads = useGame((state) => state.setMinimapRoads);
  const setSuspensionDisplacement = useGame((state) => state.setSuspensionDisplacement);

  const position = useRef({ x: initialSpawn.x, z: initialSpawn.z, heading: initialSpawn.heading, speed: 0, wheelie: 0, stoppie: 0, lean: 0 });
  const rollRef = useRef(0);
  const view = useMemo(() => new THREE.Vector3(), []);
  const look = useMemo(() => new THREE.Vector3(), []);
  const cameraAnchor = useMemo(() => new THREE.Vector3(), []);
  const cameraDesired = useMemo(() => new THREE.Vector3(), []);
  const lastStoreSync = useRef(0);
  const lastMapSync = useRef({ x: initialSpawn.x, z: initialSpawn.z, heading: initialSpawn.heading, time: 0 });
  const suspension = useRef({ displacement: 0, velocity: 0 });
  const cameraInitialized = useRef(false);

  useEffect(() => {
    const destination = getLocation(destinationId);
    const spawn = findStreetSpawn(destination.coordinates, bundledFullIndex);
    position.current = { x: spawn.x, z: spawn.z, heading: spawn.heading, speed: 0, wheelie: 0, stoppie: 0, lean: 0 };
    footPos.current = { x: spawn.x, z: spawn.z, heading: spawn.heading, speed: 0 };
    chunkAnchor.current = { x: spawn.x, z: spawn.z };
    setChunkFocus({ x: spawn.x, z: spawn.z });
    setPlayerPosition(geoPoint(spawn.x, spawn.z));
    setSpeed(0);
    setHeading(Math.round(((spawn.heading * 180) / Math.PI + 360) % 360));
    cameraInitialized.current = false;
  }, [destinationId, cityId, setHeading, setPlayerPosition, setSpeed, bundledFullIndex]);

  // Register photo-mode canvas capture (forces a synchronous render so preserveDrawingBuffer stays false).
  useEffect(() => {
    const filterCss: Record<PhotoFilter, string> = {
      none: 'none',
      warm: 'sepia(0.24) saturate(1.18) brightness(1.04)',
      noir: 'grayscale(1) contrast(1.22)',
      vintage: 'sepia(0.45) contrast(0.92) brightness(0.98)',
      vivid: 'saturate(1.38) contrast(1.1)',
    };
    gameEvents.capturePhoto = (filter: PhotoFilter) => {
      try {
        gl.render(scene, camera);
        const src = gl.domElement;
        const out = document.createElement('canvas');
        out.width = src.width;
        out.height = src.height;
        const ctx = out.getContext('2d');
        if (!ctx) return;
        ctx.filter = filterCss[filter] ?? 'none';
        ctx.drawImage(src, 0, 0);
        const link = document.createElement('a');
        link.download = `yatra-kathmandu-${Date.now()}.png`;
        link.href = out.toDataURL('image/png');
        link.click();
      } catch {
        // ignore capture errors on tainted canvases
      }
    };
    return () => { gameEvents.capturePhoto = null; };
  }, [gl, scene, camera]);

  // Sync rain ambience audio with weather setting
  useEffect(() => {
    engineSoundRain(weather === 'rain' ? 1 : 0);
  }, [weather]);

  const durbarCenter = useMemo(() => {
    const durbar = getLocation('kathmandu-durbar');
    return localPoint({ lon: durbar.coordinates[0], lat: durbar.coordinates[1] });
  }, []);
  const nearDurbar = Math.hypot(chunkFocus.x - durbarCenter[0], chunkFocus.z - durbarCenter[1]) < 220;

  const deliveryPhase = useGame((s) => s.deliveryPhase);
  const deliveryOrderIndex = useGame((s) => s.deliveryOrderIndex);
  // Start delivery orders only when explicitly toggled on from Menu (keeps free-ride clean).
  useEffect(() => {
    void started;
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
    const f = footPos.current;
    const game = useGame.getState();
    const wCfg = WEATHER_CONFIG[game.weather];
    const elapsed = state.clock.elapsedTime;

    // Optional automatic time-of-day cycle (morning -> golden -> dusk every ~45 s each).
    if (started && !game.paused && !game.photoMode && game.autoTimeCycle) {
      autoCycleClock.current += dt;
      if (autoCycleClock.current > 45) {
        autoCycleClock.current = 0;
        const order: TimeOfDay[] = ['morning', 'golden', 'dusk'];
        game.setTimeOfDay(order[(order.indexOf(game.timeOfDay) + 1) % order.length]);
      }
    }

    // Horn sound (one-shot on H press)
    if (gameEvents.hornPulseAt > lastHornPlayed.current) {
      lastHornPlayed.current = gameEvents.hornPulseAt;
      engineSoundHorn();
    }

    // Dismount / remount bike toggle (E key)
    if (gameEvents.dismountToggle) {
      gameEvents.dismountToggle = false;
      if (!game.onFoot && Math.abs(p.speed) < 3.5) {
        const leftX = p.x - Math.cos(p.heading) * 1.15;
        const leftZ = p.z - Math.sin(p.heading) * 1.15;
        f.x = leftX;
        f.z = leftZ;
        f.heading = p.heading;
        f.speed = 0;
        game.setOnFoot(true);
        cameraInitialized.current = false;
      } else if (game.onFoot && Math.hypot(f.x - p.x, f.z - p.z) < 4.8) {
        game.setOnFoot(false);
        cameraInitialized.current = false;
      }
    }

    if (started && !game.paused && !game.photoMode) {
      if (game.onFoot) {
        engineSoundUpdate(1200, 0, 0, false);
        p.speed *= Math.pow(0.02, dt);
        if (Math.abs(p.speed) < 0.05) p.speed = 0;
        p.wheelie *= Math.pow(0.05, dt);
        p.stoppie *= Math.pow(0.05, dt);
        p.lean *= Math.pow(0.05, dt);

        f.heading -= input.turn * 2.1 * dt;
        const targetSpeed = input.forward * (input.boost ? 5.6 : 3.2);
        f.speed = THREE.MathUtils.damp(f.speed, targetSpeed, 10, dt);
        const dx = Math.sin(f.heading) * f.speed * dt;
        const dz = -Math.cos(f.heading) * f.speed * dt;
        const obstacles = queryGrid(spatialIndex.buildings, f.x, f.z, 35);
        if (!collidesWithBuildings(f.x + dx, f.z + dz, obstacles, 0.45)) {
          f.x = THREE.MathUtils.clamp(f.x + dx, WORLD_MIN_X, WORLD_MAX_X);
          f.z = THREE.MathUtils.clamp(f.z + dz, WORLD_MIN_Z, WORLD_MAX_Z);
        } else if (!collidesWithBuildings(f.x + dx, f.z, obstacles, 0.45)) {
          f.x += dx;
        } else if (!collidesWithBuildings(f.x, f.z + dz, obstacles, 0.45)) {
          f.z += dz;
        } else {
          f.speed = 0;
        }
        if (Math.hypot(f.x - chunkAnchor.current.x, f.z - chunkAnchor.current.z) > 70) {
          chunkAnchor.current = { x: f.x, z: f.z };
          setChunkFocus({ x: f.x, z: f.z });
        }
      } else {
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
          grip: wCfg.grip,
        };
        const physics = updateMotorcyclePhysics(physicsState, suspension.current, dt);
      p.speed = integrateSpeed(p.speed, physics.acceleration, dt);
      if (Math.abs(p.speed) < 0.04 && input.forward === 0) p.speed = 0;
      p.heading -= physics.yawRate * dt;
      p.wheelie = physics.wheelie;
      p.stoppie = physics.stoppie;
      p.lean = physics.leanAngle;
      engineSoundUpdate(physics.rpm, input.forward, p.speed, true, input.boost, input.brake);

      const obstacles = queryGrid(spatialIndex.buildings, p.x, p.z, 8);
      const bikeCollidesAt = (x: number, z: number) => collidesWithBike(x, z, p.heading, obstacles);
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
          if (!bikeCollidesAt(sx + mx, sz + mz)) {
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
              if (!bikeCollidesAt(nxPos, nzPos) && Math.abs(proj) > 0.0001) {
                sx = nxPos;
                sz = nzPos;
                p.speed *= 0.975;
                moved = true;
              }
            }
            if (!moved) {
              if (!bikeCollidesAt(sx + mx, sz)) {
                sx += mx;
                p.speed *= 0.95;
              } else if (!bikeCollidesAt(sx, sz + mz)) {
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
              const basePts = deliveryTimer.current > 0 ? 100 + Math.ceil(deliveryTimer.current) * 2 : 40;
              const duskBonus = game.timeOfDay === 'dusk' ? 1.15 : 1.0;
              const pts = Math.round(basePts * wCfg.bonusMultiplier * duskBonus);
              ds.completeDropoff(pts);
              engineSoundChime('dropoff');
            }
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
      f.speed *= Math.pow(0.02, dt);
    }

    const activeX = game.onFoot ? f.x : p.x;
    const activeZ = game.onFoot ? f.z : p.z;
    const activeHeading = game.onFoot ? f.heading : p.heading;
    const activeSpeed = game.onFoot ? f.speed : p.speed;

    const groundY = surfaceAt(p.x, p.z);
    const activeGroundY = game.onFoot ? surfaceAt(f.x, f.z) : groundY;
    if (root.current) {
      const forwardX = Math.sin(p.heading), forwardZ = -Math.cos(p.heading);
      const rightX = Math.cos(p.heading), rightZ = Math.sin(p.heading);
      const pitchTarget = game.onFoot ? 0 : THREE.MathUtils.clamp(
        -Math.atan2(
          surfaceAt(p.x + forwardX * 0.9, p.z + forwardZ * 0.9)
            - surfaceAt(p.x - forwardX * 0.9, p.z - forwardZ * 0.9),
          1.8,
        ),
        -0.35,
        0.35,
      );
      const bikeRightX = -rightX, bikeRightZ = -rightZ;
      const rollTarget = game.onFoot ? 0 : THREE.MathUtils.clamp(
        Math.atan2(
          surfaceAt(p.x + bikeRightX * 0.45, p.z + bikeRightZ * 0.45)
            - surfaceAt(p.x - bikeRightX * 0.45, p.z - bikeRightZ * 0.45),
          0.9,
        ),
        -0.35,
        0.35,
      );
      pitchRef.current = THREE.MathUtils.damp(pitchRef.current, pitchTarget, 8, dt);
      rollRef.current = THREE.MathUtils.damp(rollRef.current, rollTarget, 8, dt);
      root.current.rotation.order = 'YXZ';
      root.current.position.set(p.x, groundY - 0.02, p.z);
      root.current.rotation.y = Math.PI - p.heading;
      root.current.rotation.x = pitchRef.current;
      root.current.rotation.z = rollRef.current;
    }

    // Update walking-mode GLB avatar pose
    walkerPoseRef.current.visible = game.onFoot && game.camera === 'follow';
    walkerPoseRef.current.x = f.x;
    walkerPoseRef.current.y = activeGroundY;
    walkerPoseRef.current.z = f.z;
    walkerPoseRef.current.yaw = Math.PI - f.heading;
    walkerPoseRef.current.speed = f.speed;

    // Landmark discovery & contextual interaction prompts (capped ~2 Hz)
    if (started && !game.paused && elapsed - lastDiscoveryCheck.current > 0.45) {
      lastDiscoveryCheck.current = elapsed;
      const canMount = !game.onFoot || Math.hypot(f.x - p.x, f.z - p.z) < 4.8;
      game.setCanMountBike(canMount);

      for (const place of LOCATIONS) {
        if (place.city !== 'kathmandu') continue;
        const [lx, lz] = localPoint({ lon: place.coordinates[0], lat: place.coordinates[1] });
        if (Math.hypot(activeX - lx, activeZ - lz) < 38) {
          if (game.discoverLandmark(place.id, place.name, place.subtitle, 100)) {
            engineSoundChime('discover');
          }
        }
      }
      for (const lm of chunkLandmarks) {
        if (!lm.name) continue;
        if (lm.kind !== 'place_of_worship' && lm.kind !== 'monument' && lm.kind !== 'attraction') continue;
        const [lx, lz] = localPoint({ lon: lm.lon, lat: lm.lat });
        if (Math.hypot(activeX - lx, activeZ - lz) < 28) {
          if (game.discoverLandmark(`osm-${lm.id}`, lm.name, lm.kind.replace(/_/g, ' '), 50)) {
            engineSoundChime('discover');
          }
        }
      }

      let prompt: { label: string; kind: 'tea' | 'temple' | 'viewpoint' | 'mount' | 'npc' } | null = null;
      if (game.onFoot && Math.hypot(f.x - p.x, f.z - p.z) < 4.8) {
        prompt = { label: 'Mount motorcycle', kind: 'mount' };
      } else {
        if (game.onFoot) {
          const npcSpots = [
            { x: durbarCenter[0] - 3.4, z: durbarCenter[1] - 11.4, name: 'Asha', role: 'Kirāna shopkeeper', lines: ['Namaste! I sell tea, rice, and a little bit of every story in Asan.', 'The old lanes are busy today. Take the wider road if you are riding to Pashupatinath.', 'Have a good journey, and keep your helmet on!'] },
            { x: durbarCenter[0] - 15.2, z: durbarCenter[1] - 6.6, name: 'Maya', role: 'Vegetable vendor', lines: ['Fresh vegetables today, brother or sister!', 'Durbar Square is beautiful early in the morning, before the crowds arrive.', 'Thank you—come back for tomatoes when the sun gets low.'] },
            { x: durbarCenter[0] + 12.8, z: durbarCenter[1] - 6.7, name: 'Laxmi', role: 'Market visitor', lines: ['Namaste! Are you exploring the old city by bike?', 'The best view is near the square, but walk slowly—there are many small shrines here.', 'Enjoy Kathmandu!'] },
          ];
          for (const npc of npcSpots) {
            if (Math.hypot(activeX - npc.x, activeZ - npc.z) < 4.2) {
              prompt = { label: `Talk to ${npc.name} · ${npc.role}`, kind: 'npc' };
              break;
            }
          }
        }
        for (const stall of teaStallsRef.current) {
          if (Math.hypot(activeX - stall.x, activeZ - stall.z) < 5.5) {
            prompt = { label: 'Sip chiya (+15 XP)', kind: 'tea' };
            break;
          }
        }
        if (!prompt) {
          const dharaharaLocal = localPoint({ lon: 85.31245, lat: 27.70072 });
          if (Math.hypot(activeX - dharaharaLocal[0], activeZ - dharaharaLocal[1]) < 22) {
            prompt = { label: 'Take in Dharahara view (+20 XP)', kind: 'viewpoint' };
          }
        }
        if (!prompt) {
          for (const lm of chunkLandmarks) {
            if (lm.kind !== 'place_of_worship') continue;
            const [lx, lz] = localPoint({ lon: lm.lon, lat: lm.lat });
            if (Math.hypot(activeX - lx, activeZ - lz) < 15) {
              prompt = { label: `Ring bell · ${lm.name} (+15 XP)`, kind: 'temple' };
              break;
            }
          }
        }
      }
      game.setInteractionPrompt(prompt);
    }

    if (gameEvents.interactPulse) {
      gameEvents.interactPulse = false;
      const prompt = game.interactionPrompt;
      if (prompt && elapsed - lastInteractAt.current > 1.5) {
        lastInteractAt.current = elapsed;
        if (prompt.kind === 'tea') { game.addXp(15); engineSoundChime('tea'); engineSoundShopBell(activeX, activeZ); }
        else if (prompt.kind === 'temple') { game.addXp(15); engineSoundChime('pickup'); }
        else if (prompt.kind === 'viewpoint') { game.addXp(20); engineSoundChime('discover'); }
        else if (prompt.kind === 'npc') {
          const npcSpots = [
            { x: durbarCenter[0] - 3.4, z: durbarCenter[1] - 11.4, name: 'Asha', role: 'Kirāna shopkeeper', lines: ['Namaste! I sell tea, rice, and a little bit of every story in Asan.', 'The old lanes are busy today. Take the wider road if you are riding to Pashupatinath.', 'Have a good journey, and keep your helmet on!'] },
            { x: durbarCenter[0] - 15.2, z: durbarCenter[1] - 6.6, name: 'Maya', role: 'Vegetable vendor', lines: ['Fresh vegetables today, brother or sister!', 'Durbar Square is beautiful early in the morning, before the crowds arrive.', 'Thank you—come back for tomatoes when the sun gets low.'] },
            { x: durbarCenter[0] + 12.8, z: durbarCenter[1] - 6.7, name: 'Laxmi', role: 'Market visitor', lines: ['Namaste! Are you exploring the old city by bike?', 'The best view is near the square, but walk slowly—there are many small shrines here.', 'Enjoy Kathmandu!'] },
          ];
          const npc = npcSpots.find((item) => Math.hypot(activeX - item.x, activeZ - item.z) < 4.2);
          if (npc) {
            engineSoundDialogue();
            game.openDialogue(npc.name, npc.role, npc.lines);
          }
        }
      }
    }

    const compassDeg = (((activeHeading * 180) / Math.PI) % 360 + 360) % 360;

    if (elapsed - lastStoreSync.current > 0.085) {
      lastStoreSync.current = elapsed;
      setSpeed(Math.round(Math.abs(activeSpeed) * 3.6));
      setPlayerPosition(geoPoint(activeX, activeZ));
      setHeading(Math.round(compassDeg) % 360);
      setBikeMotion(game.onFoot ? 0 : p.lean, game.onFoot ? 0 : p.wheelie, game.onFoot ? 0 : p.stoppie);
      setSuspensionDisplacement(Math.round(suspension.current.displacement * 1000) / 1000);
    }

    if (elapsed - lastMapSync.current.time > 0.45) {
      const moved = Math.hypot(activeX - lastMapSync.current.x, activeZ - lastMapSync.current.z);
      const turned = Math.abs(((compassDeg - lastMapSync.current.heading + 540) % 360) - 180);
      if (moved > 5 || turned > 12 || lastMapSync.current.time === 0) {
        lastMapSync.current = { x: activeX, z: activeZ, heading: compassDeg, time: elapsed };
        const nearbyRoads = queryGrid(spatialIndex.roads, activeX, activeZ, 170);
        let d = '';
        for (const road of nearbyRoads) {
          const pts = road.geometry;
          if (!pts || pts.length < 2) continue;
          d += 'M';
          for (let i = 0; i < pts.length; i++) {
            const [rx, rz] = localPoint(pts[i]);
            const px = Math.round(rx - activeX);
            const pz = Math.round(rz - activeZ);
            d += i === 0 ? `${px} ${pz}` : `L${px} ${pz}`;
          }
          d += ' ';
        }
        setMinimapRoads(d);
      }
    }

    // Camera handling: photo mode delegates to OrbitControls; otherwise follow / true first-person / cockpit.
    const cam = state.camera as THREE.PerspectiveCamera;
    if (game.photoMode) {
      if (cam.isPerspectiveCamera && Math.abs(cam.fov - game.photoFocal) > 0.2) {
        cam.fov = THREE.MathUtils.damp(cam.fov, game.photoFocal, 8, dt);
        cam.updateProjectionMatrix();
      }
    } else {
      const speedAbs = Math.abs(activeSpeed);
      const targetFov = game.onFoot ? 54 : (cameraMode === 'cockpit' ? 58 + Math.min(10, speedAbs * 0.28) : cameraMode === 'first' ? 56 + Math.min(8, speedAbs * 0.24) : 56 + Math.min(5, speedAbs * 0.12));
      if (cam.isPerspectiveCamera && Math.abs(cam.fov - targetFov) > 0.1) {
        cam.fov = THREE.MathUtils.damp(cam.fov, targetFov, 6, dt);
        cam.updateProjectionMatrix();
      }

      const fwdX = Math.sin(activeHeading), fwdZ = -Math.cos(activeHeading);
      const shake = !game.onFoot && speedAbs > 5 ? Math.sin(elapsed * 27) * Math.min(0.032, speedAbs * 0.0008) : 0;

      if (game.onFoot) {
        const walkBob = speedAbs > 0.2 ? Math.sin(elapsed * 9.5) * 0.045 : 0;
        if (cameraMode === 'follow') {
          view.set(f.x - fwdX * 4.4, activeGroundY + 2.35, f.z - fwdZ * 4.4);
          look.set(f.x + fwdX * 6, activeGroundY + 1.35, f.z + fwdZ * 6);
        } else {
          view.set(f.x + fwdX * 0.12, activeGroundY + 1.65 + walkBob, f.z + fwdZ * 0.12);
          look.set(f.x + fwdX * 16, activeGroundY + 1.55 + walkBob * 0.4, f.z + fwdZ * 16);
        }
      } else if (cameraMode === 'cockpit') {
        view.set(p.x - fwdX * 0.06, groundY + 1.44 + shake, p.z - fwdZ * 0.06);
        look.set(p.x + fwdX * 26, groundY + 1.18 + shake, p.z + fwdZ * 26);
      } else if (cameraMode === 'first') {
        view.set(p.x + fwdX * 0.35, groundY + 1.62 + shake, p.z + fwdZ * 0.35);
        look.set(p.x + fwdX * 28, groundY + 1.35 + shake, p.z + fwdZ * 28);
      } else {
        view.set(p.x - fwdX * 10, groundY + 4.1 + shake, p.z - fwdZ * 10);
        look.set(p.x + fwdX * 12, groundY + 1.45, p.z + fwdZ * 12);
      }

      if (cameraMode === 'follow') {
        cameraAnchor.set(activeX, activeGroundY + 1.4, activeZ);
        cameraDesired.copy(view);
        const distance = cameraAnchor.distanceTo(cameraDesired);
        const steps = Math.ceil(distance / 0.75);
        for (let step = 1; step <= steps; step++) {
          const t = step / steps;
          const x = THREE.MathUtils.lerp(cameraAnchor.x, cameraDesired.x, t);
          const y = THREE.MathUtils.lerp(cameraAnchor.y, cameraDesired.y, t);
          const z = THREE.MathUtils.lerp(cameraAnchor.z, cameraDesired.z, t);
          const nearby = queryGrid(spatialIndex.buildings, x, z, 0.6);
          if (cameraInsideBuilding(x, y, z, nearby)) {
            view.copy(cameraAnchor).lerp(cameraDesired, Math.max(0.08, (step - 1) / steps - 0.02));
            break;
          }
        }
      }

      if (!cameraInitialized.current) {
        state.camera.position.copy(view);
        cameraInitialized.current = true;
      } else {
        const lerpRate = cameraMode === 'cockpit' || cameraMode === 'first' ? 18 : 6.5;
        state.camera.position.lerp(view, 1 - Math.exp(-dt * lerpRate));
      }
      if (cameraMode === 'follow') {
        const cameraBuildings = queryGrid(spatialIndex.buildings, state.camera.position.x, state.camera.position.z, 0.6);
        if (cameraInsideBuilding(
          state.camera.position.x,
          state.camera.position.y,
          state.camera.position.z,
          cameraBuildings,
        )) state.camera.position.copy(view);
      }
      state.camera.lookAt(look);
      if (!game.onFoot && (cameraMode === 'cockpit' || cameraMode === 'first')) {
        state.camera.rotation.z += -p.lean * 0.14;
      }
    }

    engineSoundSetListener(Math.sin(activeHeading), -Math.cos(activeHeading), activeX, activeZ);
    engineSoundAmbientUpdate(
      activeX, activeZ,
      lifeRef.current.traffic, lifeRef.current.walkers, lifeRef.current.dogs, lifeRef.current.birds,
      { x: durbarCenter[0], z: durbarCenter[1] }, elapsed, started && !game.paused && !game.photoMode,
    );
  });

  const lights = LIGHTING[timeOfDay];
  const wCfg = WEATHER_CONFIG[weather];
  const dusk = timeOfDay === 'dusk';
  const sunDirection = useMemo(() => new THREE.Vector3(...lights.sunPos).normalize(), [lights.sunPos]);
  const effectiveLights = useMemo<LightingPreset>(() => {
    const baseFog = new THREE.Color(lights.fog);
    const baseSky = new THREE.Color(lights.sky);
    if (wCfg.fogTint && wCfg.fogMix > 0) {
      const tint = new THREE.Color(wCfg.fogTint);
      baseFog.lerp(tint, wCfg.fogMix);
      baseSky.lerp(tint, wCfg.fogMix * 0.72);
    }
    return {
      ...lights,
      sky: `#${baseSky.getHexString()}`,
      fog: `#${baseFog.getHexString()}`,
      fogNear: Math.round(lights.fogNear * wCfg.fogNearMul),
      fogFar: Math.round(lights.fogFar * wCfg.fogFarMul),
      ambientIntensity: lights.ambientIntensity * wCfg.ambientMul,
      sunIntensity: lights.sunIntensity * wCfg.sunMul,
      post: {
        ...lights.post,
        exposure: lights.post.exposure * wCfg.exposureMul,
        saturation: lights.post.saturation * wCfg.saturationMul,
        sunGlow: weather === 'rain' || weather === 'fog' ? 0 : lights.post.sunGlow,
      },
    };
  }, [lights, wCfg, weather]);
  const dharaharaLocal = useMemo(() => localPoint({ lon: 85.31245, lat: 27.70072 }), []);
  const nearDharahara = Math.hypot(chunkFocus.x - dharaharaLocal[0], chunkFocus.z - dharaharaLocal[1]) < 420;
  const hideRider = !onFoot && (cameraMode === 'cockpit' || cameraMode === 'first') && !photoMode;
  const showCockpit = !onFoot && cameraMode === 'cockpit' && !photoMode;

  const fogDensity =
    weather === 'fog' ? 0.0085
      : weather === 'rain' ? 0.0042
        : weather === 'haze' ? 0.0024
          : timeOfDay === 'dusk' ? 0.0014
            : timeOfDay === 'golden' ? 0.00095
              : 0.00085;

  // Physical outdoor PBR environment: atmospheric sky dome + warm earth bounce.
  // Gives metal, glass and plaster realistic sky reflections instead of studio light panels.
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const envScene = new THREE.Scene();
    const sky = new SkyDome();
    sky.scale.setScalar(90);
    const atmo = effectiveLights.skyAtmosphere;
    const uniforms = sky.material.uniforms;
    uniforms.turbidity.value = atmo?.turbidity ?? 8;
    uniforms.rayleigh.value = atmo?.rayleigh ?? 1.2;
    uniforms.mieCoefficient.value = atmo?.mieCoefficient ?? 0.004;
    uniforms.mieDirectionalG.value = atmo?.mieDirectionalG ?? 0.8;
    uniforms.sunPosition.value.copy(sunDirection);
    envScene.add(sky);

    const groundGeo = new THREE.SphereGeometry(42, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
    const groundMat = new THREE.MeshBasicMaterial({ color: dusk ? '#493936' : '#8d806c', side: THREE.BackSide });
    envScene.add(new THREE.Mesh(groundGeo, groundMat));

    const envTarget = pmrem.fromScene(envScene, 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = dusk ? 0.58 : 0.8;
    return () => {
      if (scene.environment === envTarget.texture) scene.environment = null;
      envTarget.dispose();
      sky.geometry.dispose();
      sky.material.dispose();
      groundGeo.dispose();
      groundMat.dispose();
      pmrem.dispose();
    };
  }, [gl, scene, dusk, effectiveLights, sunDirection]);

  return (
    <>
      <color attach="background" args={[effectiveLights.sky]} />
      <fogExp2 attach="fog" args={[effectiveLights.fog, fogDensity]} />
      <SceneLighting preset={effectiveLights} follow={onFoot ? footPos : position} />
      <RainSystem weather={weather} anchorRef={onFoot ? footPos : position} lowPower={LOW_POWER} />
      {photoMode && (
        <OrbitControls
          makeDefault
          target={[onFoot ? footPos.current.x : position.current.x, (onFoot ? surfaceAt(footPos.current.x, footPos.current.z) : surfaceAt(position.current.x, position.current.z)) + 1.3, onFoot ? footPos.current.z : position.current.z]}
          enablePan={false}
          minDistance={2.2}
          maxDistance={60}
          maxPolarAngle={Math.PI * 0.49}
        />
      )}
      {!LOW_POWER && (
        <PostFX
          params={{
            bloomStrength: effectiveLights.post.bloomStrength,
            bloomThreshold: effectiveLights.post.bloomThreshold,
            exposure: effectiveLights.post.exposure,
            contrast: effectiveLights.post.contrast,
            saturation: effectiveLights.post.saturation,
            sunGlow: effectiveLights.post.sunGlow,
            sunTint: effectiveLights.post.sunTint,
            sunPosition: sunDirection,
          }}
        />
      )}
      <MountainSkyline focus={chunkFocus} dusk={dusk} />
      <Ground roads={roads} terrain={terrain} roadRoughness={wCfg.roadRoughness} asphaltPbr={asphaltPbr} cobblePbr={cobblePbr} />
      <GrassCover roads={roads} buildings={treeBuildings} focus={chunkFocus} />
      <Water items={realWater} />
      <group>
        {renderBuildings.map((way) => heroBuildingIds.has(way.id) ? null : (
          <Building key={way.id} way={way} terrain={terrain} brickPbr={brickPbr} plasterPbr={plasterPbr} roofPbr={roofPbr} textureVersion={textureVersion} />
        ))}
      </group>
      {heroBuildings.map((way) => (
        <KathmanduBuildingAsset
          key={way.id}
          way={way}
          fallback={<Building way={way} terrain={terrain} brickPbr={brickPbr} plasterPbr={plasterPbr} roofPbr={roofPbr} textureVersion={textureVersion} />}
        />
      ))}
      {showColliderDebug && <ColliderDebug buildings={queryGrid(spatialIndex.buildings, chunkFocus.x, chunkFocus.z, 55)} />}
      <FacadeDetails buildings={facadeBuildings} dusk={dusk} shutterPbr={shutterPbr} />
      <StreetTrees roads={roads} nearbyBuildings={treeBuildings} />
      <StreetKit roads={streetPropRoads} focus={chunkFocus} detailRadius={LOW_POWER ? 78 : 112} toLocal={toLocal} groundY={groundHeight} collides={collidesCb} widthOf={widthOfCb} dusk={dusk} polesRef={poleRef} teaStallsRef={teaStallsRef} lowPower={LOW_POWER} />
      <Life roads={trafficRoads} signals={realSignals} toLocal={toLocal} groundY={groundHeight} widthOf={widthOfCb} plaza={[durbarCenter[0], durbarCenter[1]]} lifeRef={lifeRef} collides={collidesCb} lowPower={LOW_POWER} />
      <Temples landmarks={chunkLandmarks} focus={chunkFocus} toLocal={toLocal} groundY={groundHeight} limit={LOW_POWER ? 3 : 5} />
      {(() => { const lm = chunkLandmarks.find((l) => /taleju temple/i.test(l.name)); const [px, pz] = lm ? toLocal(lm.lon, lm.lat) : toLocal(85.307922, 27.704951); return <DurbarPagoda x={px} z={pz} groundY={groundHeight} />; })()}
      {nearDharahara && <DharaharaTower x={dharaharaLocal[0]} z={dharaharaLocal[1]} groundY={groundHeight} />}
      {nearDurbar && <DurbarPlazaLife center={[durbarCenter[0], durbarCenter[1]]} collides={collidesCb} />}
      {started && deliverySpot && (
        <DeliveryMarker
          x={deliverySpot.x} z={deliverySpot.z}
          label={`${deliveryPhase === 'toPickup' ? 'Pick up' : 'Deliver'} · ${deliverySpot.name}`}
          color={deliveryPhase === 'toPickup' ? '#e8a33a' : '#3aa655'}
        />
      )}
      <group ref={root}>
        <Vehicle dusk={dusk} hideRider={hideRider} showCockpit={showCockpit} rootRef={root} />
      </group>
      <WalkerAvatar poseRef={walkerPoseRef} />
      {LOCATIONS.filter((place) => place.city === 'kathmandu').filter((place) => {
        const [x, z] = localPoint({ lon: place.coordinates[0], lat: place.coordinates[1] });
        return Math.hypot(x - chunkFocus.x, z - chunkFocus.z) < 190;
      }).map((place) => {
        const [x, z] = localPoint({ lon: place.coordinates[0], lat: place.coordinates[1] });
        return <LandmarkMarker key={place.id} x={x} z={z} label={place.name} />;
      })}
      {chunkLandmarks
        .map((lm) => {
          const [x, z] = localPoint({ lon: lm.lon, lat: lm.lat });
          return { lm, x, z, d: Math.hypot(x - chunkFocus.x, z - chunkFocus.z) };
        })
        .filter(({ lm, x, z, d }) =>
          Boolean(lm.name) &&
          d > 24 &&
          d < 190 &&
          !LOCATIONS.filter((p) => p.city === 'kathmandu').some((p) => {
            const [lx, lz] = localPoint({ lon: p.coordinates[0], lat: p.coordinates[1] });
            return Math.hypot(x - lx, z - lz) < 70;
          }),
        )
        .sort((a, b) => a.d - b.d)
        .slice(0, 3)
        .map(({ lm, x, z }) => (
          <LandmarkMarker key={`lm-${lm.id}`} x={x} z={z} label={lm.name} />
        ))}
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
        gl={{
          antialias: true,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.0,
        }}
      >
        {world && <GameScene world={world} started={started} terrain={terrain} />}
      </Canvas>
      {!world && <div className="world-loading">LOADING KATHMANDU VALLEY</div>}
    </div>
  );
}
