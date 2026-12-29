import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { input, useGame } from './state';
import { LOCATIONS, getLocation, type Coordinates } from './locations';
import BikeModel from './BikeModel';
import { updateMotorcyclePhysics } from './vehiclePhysics';
import type { MotorcycleState } from './vehiclePhysics';
import RiderModel from './RiderModel';

type OSMPoint = { lon: number; lat: number };
type OSMWay = { id: number; type: string; geometry?: OSMPoint[]; tags?: Record<string, string> };
type OSMWorld = { elements: OSMWay[] };
type OSMRecord = { way: OSMWay; x: number; z: number };
type OSMGrid = Map<string, OSMRecord[]>;
type OSMIndex = { roads: OSMGrid; buildings: OSMGrid };
const GRID_SIZE = 220;

const ORIGIN: Coordinates = [85.30845, 27.7045];
const METRES_PER_DEGREE = 111_320;
const COS_LAT = Math.cos(ORIGIN[1] * Math.PI / 180);

function localPoint(point: OSMPoint) {
  return [(point.lon - ORIGIN[0]) * METRES_PER_DEGREE * COS_LAT, -(point.lat - ORIGIN[1]) * METRES_PER_DEGREE] as const;
}

function geoPoint(x: number, z: number): Coordinates {
  return [ORIGIN[0] + x / (METRES_PER_DEGREE * COS_LAT), ORIGIN[1] - z / METRES_PER_DEGREE];
}

function gridKey(x: number, z: number) {
  return `${Math.floor(x / GRID_SIZE)}:${Math.floor(z / GRID_SIZE)}`;
}

function indexWorld(world: OSMWorld): OSMIndex {
  const index: OSMIndex = { roads: new Map(), buildings: new Map() };
  for (const way of world.elements) {
    if (!way.geometry || way.geometry.length < 2) continue;
    const isRoad = Boolean(way.tags?.highway);
    const isBuilding = Boolean(way.tags?.building) && way.geometry.length >= 4;
    if (!isRoad && !isBuilding) continue;
    let x = 0, z = 0;
    for (const point of way.geometry) {
      const local = localPoint(point);
      x += local[0] / way.geometry.length;
      z += local[1] / way.geometry.length;
    }
    const grid = isRoad ? index.roads : index.buildings;
    const key = gridKey(x, z);
    const records = grid.get(key) ?? [];
    records.push({ way, x, z });
    grid.set(key, records);
  }
  return index;
}

function queryGrid(grid: OSMGrid, x: number, z: number, radius: number) {
  const cx = Math.floor(x / GRID_SIZE), cz = Math.floor(z / GRID_SIZE);
  const reach = Math.ceil(radius / GRID_SIZE) + 1;
  const result: OSMWay[] = [];
  for (let gx = cx - reach; gx <= cx + reach; gx++) for (let gz = cz - reach; gz <= cz + reach; gz++) {
    for (const record of grid.get(`${gx}:${gz}`) ?? []) {
      if (Math.hypot(record.x - x, record.z - z) <= radius) result.push(record.way);
    }
  }
  return result;
}

function collidesWithBuildings(x: number, z: number, buildings: OSMWay[], radius = 0.85) {
  for (const building of buildings) {
    const geometry = building.geometry;
    if (!geometry || geometry.length < 4) continue;
    let inside = false, nearestSq = Number.POSITIVE_INFINITY;
    for (let index = 0; index < geometry.length; index++) {
      const a = localPoint(geometry[index]);
      const b = localPoint(geometry[(index + 1) % geometry.length]);
      if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const t = THREE.MathUtils.clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const px = x - (a[0] + t * dx), pz = z - (a[1] + t * dz);
      nearestSq = Math.min(nearestSq, px * px + pz * pz);
    }
    if (inside || nearestSq < radius * radius) return true;
  }
  return false;
}

function findClearSpawn(x: number, z: number, buildings: OSMWay[]) {
  if (!collidesWithBuildings(x, z, buildings)) return [x, z] as const;
  for (let distance = 3; distance <= 150; distance += 3) {
    for (let step = 0; step < 24; step++) {
      const angle = step * Math.PI / 12;
      const candidateX = x + Math.cos(angle) * distance;
      const candidateZ = z + Math.sin(angle) * distance;
      if (!collidesWithBuildings(candidateX, candidateZ, buildings)) return [candidateX, candidateZ] as const;
    }
  }
  return [x, z] as const;
}

function numberTag(value: string | undefined) {
  if (!value) return undefined;
  const parsed = Number.parseFloat(value.replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : undefined;
}

function buildingHeight(tags: Record<string, string>, id: number) {
  const explicit = numberTag(tags.height);
  if (explicit && explicit > 2 && explicit < 80) return explicit;
  const floors = numberTag(tags['building:levels']);
  if (floors && floors > 0 && floors < 20) return floors * 2.9;
  
  // Specific building type heights
  if (tags.hotel) return 4.5 + (id % 5) * 1.2;  // hotels
  if (tags.shop && /commercial|retail/.test(tags.shop)) return 3.5 + (id % 3) * 1.5;  // shops
  if (tags.building && /commercial|office|bank/.test(tags.building)) return 6.0 + (id % 4) * 1.3;  // commercial
  
  if (/temple|religious|church|shrine/i.test(`${tags.building} ${tags.amenity} ${tags.historic}`)) return 8.5 + (id % 3) * 1.4;
  return 5.8 + (id % 5) * 1.12;
}

function stableColor(id: number, tags: Record<string, string>) {
  // Religious buildings
  if (/temple|religious|shrine/i.test(`${tags.building} ${tags.amenity}`)) return '#a7462b';
  
  // Hotel buildings
  if (tags.hotel) return ['#d2691e', '#e88310', '#f4a261'][id % 3];
  
  // Shop/commercial buildings
  if (/commercial|retail|market/i.test(`${tags.building} ${tags.shop}`)) return ['#a65437', '#b66a46', '#8c4b35'][id % 3];
  
  // Office/commercial
  if (tags.building && /office|bank/.test(tags.building)) return '#5a3e47';
  
  return ['#aa6749', '#c39b77', '#c58a68', '#9c624b', '#d0b08a', '#875543', '#a7a08a'][id % 7];
}

function shapeFor(points: OSMPoint[]) {
  const shape = new THREE.Shape();
  points.forEach((point, index) => {
    const [x, z] = localPoint(point);
    if (index === 0) shape.moveTo(x, -z); else shape.lineTo(x, -z);
  });
  shape.closePath();
  return shape;
}

function makeBrickTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 512;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#9a573e'; context.fillRect(0, 0, 512, 512);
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
  const points = way.geometry ?? [];
  const tags = way.tags ?? {};
  const height = buildingHeight(tags, way.id);
  const religious = /temple|religious|shrine/i.test(`${tags.building} ${tags.amenity} ${tags.historic}`);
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
  useEffect(() => () => { geometry?.dispose(); roofGeometry?.dispose(); }, [geometry, roofGeometry]);
  if (!geometry || !roofGeometry) return null;
  const center = points.reduce((sum, point) => {
    const [x, z] = localPoint(point);
    return [sum[0] + x / points.length, sum[1] + z / points.length];
  }, [0, 0]);
  const pagodaBase = Math.max(height, 7.5);
  
  // === Door at center ===
  const doorMatrix = useMemo(() => {
    if (points.length < 4 || height < 3) return null;
    const centerIdx = Math.floor(points.length / 2);
    const [cx, cz] = localPoint(points[centerIdx]);
    const dummy = new THREE.Object3D();
    dummy.position.set(cx, 0.65, cz);
    dummy.rotation.set(0, Math.PI, 0);
    dummy.updateMatrix();
    return dummy.matrix.clone();
  }, [points, height]);

  return <group>
    <mesh geometry={geometry}>
      <meshStandardMaterial map={brick} color={color} roughness={0.96} side={THREE.DoubleSide} />
    </mesh>
    <mesh geometry={roofGeometry} position={[0, height + 0.035, 0]}>
      <meshStandardMaterial color={religious ? '#552a20' : '#57382a'} roughness={1} side={THREE.DoubleSide} />
    </mesh>
    {religious && <PagodaRoof x={center[0]} z={center[1]} y={pagodaBase} id={way.id} />}
    {doorMatrix && <group matrix={doorMatrix}><boxGeometry args={[1.2, 2.1, 0.08]} /><meshStandardMaterial color="#2d1a15" roughness={0.88} /></group>}
  </group>;
}

function PagodaRoof({ x, z, y, id }: { x: number; z: number; y: number; id: number }) {
  const width = 2.2 + id % 2;
  return <group position={[x, y, z]}>
    {[0, 1, 2].map((tier) => <group key={tier} position={[0, tier * 0.75, 0]}>
      <mesh position={[0, 0.42, 0]} rotation={[0, Math.PI / 4, 0]}>
        <coneGeometry args={[width * (1 - tier * 0.22), 0.84, 4]} />
        <meshStandardMaterial color={tier === 0 ? '#5b2b20' : '#733a27'} roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.84, 0]}>
        <cylinderGeometry args={[0.04, 0.045, 0.16, 8]} />
        <meshStandardMaterial color="#c49548" metalness={0.45} roughness={0.45} />
      </mesh>
    </group>)}
  </group>;
}

function FacadeDetails({ buildings }: { buildings: OSMWay[] }) {
  const { windows, frames } = useMemo(() => {
    const items: THREE.Matrix4[] = [];
    const timber: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();
    for (const way of buildings) {
      const points = way.geometry ?? [];
      const tags = way.tags ?? {};
      const height = buildingHeight(tags, way.id);
      const religious = /temple|religious|shrine/i.test(`${tags.building} ${tags.amenity}`);
      if (religious || points.length < 4 || height < 5) continue;
      const center = points.reduce((sum, point) => {
        const [x, z] = localPoint(point);
        return [sum[0] + x / points.length, sum[1] + z / points.length];
      }, [0, 0]);
      for (let index = 0; index < points.length - 1; index++) {
        const [ax, az] = localPoint(points[index]);
        const [bx, bz] = localPoint(points[index + 1]);
        const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz);
        const count = Math.min(7, Math.floor(length / 1.75));
        if (count < 1) continue;
        const mx = (ax + bx) / 2, mz = (az + bz) / 2;
        const nx = mx - center[0], nz = mz - center[1];
        const yaw = Math.atan2(nx, nz);
        for (let floor = 0; floor < Math.floor(height / 2.85); floor++) {
          for (let column = 0; column < count; column++) {
            const t = (column + 1) / (count + 1);
            dummy.position.set(ax + dx * t, 1.05 + floor * 2.7, az + dz * t);
            dummy.rotation.set(0, yaw, 0);
            dummy.scale.set(0.9, 0.92, 1);
            dummy.updateMatrix();
            items.push(dummy.matrix.clone());
            const baseX = dummy.position.x, baseY = dummy.position.y, baseZ = dummy.position.z, frameYaw = dummy.rotation.y;
            const frame = (offsetX: number, offsetY: number, width: number, frameHeight: number) => {
              dummy.position.set(baseX + Math.cos(frameYaw) * offsetX, baseY + offsetY, baseZ - Math.sin(frameYaw) * offsetX);
              dummy.scale.set(width, frameHeight, 1.5);
              dummy.updateMatrix();
              timber.push(dummy.matrix.clone());
            };
            frame(-0.48, 0, 0.08, 1.08); frame(0.48, 0, 0.08, 1.08);
            frame(0, -0.5, 1.05, 0.08); frame(0, 0.5, 1.05, 0.08);
            frame(0, 0, 0.055, 0.95); frame(0, 0, 0.92, 0.055);
          }
        }
      }
    }
    return { windows: items, frames: timber };
  }, [buildings]);
  const mesh = useRef<THREE.InstancedMesh>(null);
  const frameMesh = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    if (!mesh.current) return;
    windows.forEach((matrix, index) => mesh.current?.setMatrixAt(index, matrix));
    mesh.current.instanceMatrix.needsUpdate = true;
  }, [windows]);
  useEffect(() => {
    if (!frameMesh.current) return;
    frames.forEach((matrix, index) => frameMesh.current?.setMatrixAt(index, matrix));
    frameMesh.current.instanceMatrix.needsUpdate = true;
  }, [frames]);
  if (!windows.length) return null;
  return <>
    <instancedMesh ref={mesh} args={[undefined, undefined, windows.length]} castShadow>
      <boxGeometry args={[1, 1, 0.045]} />
      <meshStandardMaterial color="#35251c" roughness={0.82} />
    </instancedMesh>
    <instancedMesh ref={frameMesh} args={[undefined, undefined, frames.length]} castShadow>
      <boxGeometry args={[1, 1, 0.08]} />
      <meshStandardMaterial color="#b17a4c" roughness={0.88} />
    </instancedMesh>
  </>;
}

function Tree({ position }: { position: [number, number] }) {
  return <group position={[position[0], 0, position[1]]}>    <mesh>
      <coneGeometry args={[0.3, 0.8, 8]} />
      <meshStandardMaterial color='#2d5a2d' />
    </mesh>
    <mesh position={[0, 1.5, 0]}>
      <cylinderGeometry args={[0.1, 0.15, 0.8, 8]} />
      <meshStandardMaterial color='#8b5a2b' />
    </mesh></group>;}

function NPC({ x, z, color, phase, scale = 1 }: { x: number; z: number; color: string; phase: number; scale?: number }) {
  const root = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (root.current) root.current.position.y = Math.sin(clock.elapsedTime * 1.5 + phase) * 0.035;
  });
  return <group ref={root} position={[x, 0, z]} scale={scale}>
    <mesh position={[0, 0.94, 0]} castShadow><capsuleGeometry args={[0.2, 0.55, 4, 7]} /><meshStandardMaterial color={color} roughness={0.9} /></mesh>
    <mesh position={[0, 1.55, 0]} castShadow><sphereGeometry args={[0.19, 10, 8]} /><meshStandardMaterial color="#b9855d" roughness={0.88} /></mesh>
    <mesh position={[0, 1.75, 0]} castShadow><cylinderGeometry args={[0.21, 0.23, 0.11, 8]} /><meshStandardMaterial color="#3a3028" roughness={0.9} /></mesh>
    <mesh position={[-0.11, 0.34, 0]}><capsuleGeometry args={[0.07, 0.48, 2, 5]} /><meshStandardMaterial color="#373b42" /></mesh>
    <mesh position={[0.11, 0.34, 0]}><capsuleGeometry args={[0.07, 0.48, 2, 5]} /><meshStandardMaterial color="#373b42" /></mesh>
  </group>;
}

function PlazaLife() {
  const stalls = useMemo(() => Array.from({ length: 12 }, (_, index) => ({
    x: -104 + (index % 4) * 8 + Math.floor(index / 4) * 2,
    z: 47 + Math.floor(index / 4) * 9,
    color: ['#d64b37', '#e0b141', '#315e91', '#688948'][index % 4],
  })), []);
  const people = useMemo(() => Array.from({ length: 22 }, (_, index) => ({
    x: -133 + ((index * 19) % 90), z: 39 + ((index * 13) % 53), color: ['#354b44', '#914a35', '#b58a54', '#283b58', '#a79a80'][index % 5], phase: index * 0.7,
  })), []);
  return <group>
    {stalls.map((stall, index) => <Stall key={index} {...stall} phase={index} />)}
    {people.map((person, index) => <NPC key={index} {...person} />)}
    <mesh position={[-190, 1.3, -48]} castShadow><cylinderGeometry args={[0.22, 0.35, 2.6, 8]} /><meshStandardMaterial color="#60442f" /></mesh>
    <mesh position={[-190, 3.2, -48]} castShadow><coneGeometry args={[2.1, 3.4, 9]} /><meshStandardMaterial color="#3e6546" roughness={1} /></mesh>
    <mesh position={[-190, 4.5, -48]} castShadow><coneGeometry args={[1.55, 2.7, 9]} /><meshStandardMaterial color="#54794c" roughness={1} /></mesh>
  </group>;
}

function Vehicle() {
  return <group>
    <Suspense fallback={null}><BikeModel includeRider={false} yOffset={0} /></Suspense>
    <group position={[0, -0.31, 0]}><RiderModel /></group>
  </group>;
}

function LandmarkMarker({ x, z, label }: { x: number; z: number; label: string }) {
  return <group position={[x, 0, z]}>
    <mesh position={[0, 7, 0]}><sphereGeometry args={[0.16, 12, 10]} /><meshBasicMaterial color="#e5b36c" /></mesh>
    <Html position={[0, 8, 0]} center distanceFactor={38} style={{ pointerEvents: 'none' }}>
      <div className="world-landmark"><span>◈</span><b>{label}</b></div>
    </Html>
  </group>;
}

function GameScene({ world, started }: { world: OSMWorld; started: boolean }) {
  const [chunkFocus, setChunkFocus] = useState({ x: -20, z: 65 });
  const chunkAnchor = useRef({ x: -20, z: 65 });
  const spatialIndex = useMemo(() => indexWorld(world), [world]);
  const roads = useMemo(() => queryGrid(spatialIndex.roads, chunkFocus.x, chunkFocus.z, 180), [spatialIndex, chunkFocus]);
  const buildings = useMemo(() => queryGrid(spatialIndex.buildings, chunkFocus.x, chunkFocus.z, 120), [spatialIndex, chunkFocus]);
  const brick = useMemo(makeBrickTexture, []);
  useEffect(() => () => brick.dispose(), [brick]);
  const root = useRef<THREE.Group>(null);
  const cameraMode = useGame((state) => state.camera);
  const destinationId = useGame((state) => state.destinationId);
  const setPlayerPosition = useGame((state) => state.setPlayerPosition);
  const setBikeMotion = useGame((state) => state.setBikeMotion);
  const setSpeed = useGame((state) => state.setSpeed);
  const setSuspensionDisplacement = useGame((state) => state.setSuspensionDisplacement);
  const position = useRef({ x: -20, z: 65, heading: -Math.PI / 2, speed: 0 });
  const view = useMemo(() => new THREE.Vector3(), []);
  const look = useMemo(() => new THREE.Vector3(), []);
  const lastStoreSync = useRef(0);
  const suspension = useRef({ displacement: 0, velocity: 0 });

  useEffect(() => {
    const destination = getLocation(destinationId);
    const [x, z] = destinationId === 'kathmandu-durbar'
      ? [-20, 65]
      : localPoint({ lon: destination.coordinates[0], lat: destination.coordinates[1] });
    const [spawnX, spawnZ] = findClearSpawn(x, z, queryGrid(spatialIndex.buildings, x, z, 100));
    position.current = { x: spawnX, z: spawnZ, heading: -Math.PI / 2, speed: 0 };
    chunkAnchor.current = { x: spawnX, z: spawnZ };
    setChunkFocus({ x: spawnX, z: spawnZ });
    setPlayerPosition(geoPoint(spawnX, spawnZ));
    setSpeed(0);
  }, [destinationId, setPlayerPosition, setSpeed, spatialIndex]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const p = position.current;
    if (started && !useGame.getState().paused) {
      // New physics model with proper motorcycle dynamics
      const physicsState: MotorcycleState = {
        speed: p.speed / 3.6, // convert km/h to m/s
        forward: input.forward,
        brake: input.brake,
        boost: input.boost,
        turn: input.turn,
        wheelie: input.wheelie ? 1 : 0,
        stoppie: input.brake && input.forward > 0 ? 1 : 0,
        brakeDive: 0,
      };
      const physics = updateMotorcyclePhysics(physicsState, suspension.current);
      
      // Update speed based on acceleration
      p.speed += physics.acceleration * dt;
      
      // Clamp speed to reasonable range
      p.speed = THREE.MathUtils.clamp(p.speed, -20, 30);
      
      // Apply yaw rate with proper steering
      const yawRate = physics.yawRate;
      p.heading -= yawRate * dt;
      
      // Direction vector for movement
      const direction = p.speed >= 0 ? 1 : -1;
      
      // Next position prediction
      const nextX = THREE.MathUtils.clamp(p.x + Math.sin(p.heading) * Math.abs(p.speed) * dt * direction, -6600, 13200);
      const nextZ = THREE.MathUtils.clamp(p.z - Math.cos(p.heading) * Math.abs(p.speed) * dt * direction, -12600, 7000);
      
      // Collision detection with buildings
      if (collidesWithBuildings(nextX, nextZ, buildings)) {
        const canSlideX = !collidesWithBuildings(nextX, p.z, buildings);
        const canSlideZ = !collidesWithBuildings(p.x, nextZ, buildings);
        if (canSlideX) p.x = nextX;
        else if (canSlideZ) p.z = nextZ;
        // Decelerate on collision (only if speed > 0)
        if (p.speed > 0) p.speed *= 0.3;
      } else {
        p.x = nextX;
        p.z = nextZ;
      }
      
      // Update chunk focus when crossing boundaries
      if (Math.hypot(p.x - chunkAnchor.current.x, p.z - chunkAnchor.current.z) > 65) {
        chunkAnchor.current = { x: p.x, z: p.z };
        setChunkFocus(chunkAnchor.current);
      }
      
      // Update speed display (km/h)
      if (state.clock.elapsedTime - lastStoreSync.current > 0.1) setSpeed(Math.round(Math.abs(p.speed) * 3.6));
      
      // Update bike lean and wheelie/stunt using new physics
      const leanInput = physics.leanAngle;
      const wheelieInput = physics.wheelie;
      const stoppieInput = physics.stoppie;
      setBikeMotion(leanInput, wheelieInput, stoppieInput);
      
      // Store suspension state for BikeModel
      if (suspension.current) {
        suspension.current.displacement = physics.suspension.displacement;
        suspension.current.velocity = physics.suspension.velocity;
        setSuspensionDisplacement(physics.suspension.displacement);
      }
    } else {
      // Deceleration when not started
      p.speed *= Math.pow(0.05, dt);
      setBikeMotion(0, 0, 0);
    }
    
    if (root.current) {
      root.current.position.set(p.x, 0, p.z);
      root.current.rotation.y = Math.PI - p.heading;
    }
    
    // FOV transition
    const close = cameraMode === 'first';
    const desiredFov = close ? 34 : 54;
    const perspective = state.camera as THREE.PerspectiveCamera;
    if (perspective.fov !== desiredFov) {
      perspective.fov = desiredFov;
      perspective.updateProjectionMatrix();
    }
    
    const distance = close ? 6 : 11.5;
    view.set(p.x - Math.sin(p.heading) * distance, close ? 3.3 : 7.0, p.z + Math.cos(p.heading) * distance);
    state.camera.position.lerp(view, 1 - Math.exp(-dt * 4.4));
    look.set(p.x + Math.sin(p.heading) * (close ? 16 : 14), close ? 1.5 : 1.4, p.z - Math.cos(p.heading) * (close ? 16 : 14));
    state.camera.lookAt(look);
    if (state.clock.elapsedTime - lastStoreSync.current > 0.1) {
      lastStoreSync.current = state.clock.elapsedTime;
      setPlayerPosition(geoPoint(p.x, p.z));
    }
  });

  return <>
    <color attach="background" args={['#a9c2cb']} />
    <fog attach="fog" args={['#a9b8b8', 120, 380]} />
    <ambientLight intensity={1.45} color="#fff0d9" />
    <hemisphereLight args={['#dcecff', '#78644e', 1.2]} />
    <directionalLight position={[-90, 125, 45]} intensity={3.3} color="#ffefd2" castShadow shadow-mapSize={[1024, 1024]} shadow-camera-left={-130} shadow-camera-right={130} shadow-camera-top={130} shadow-camera-bottom={-130} shadow-bias={-0.00025} />
    <Ground roads={roads} />
    <group>{buildings.map((way) => <Building key={way.id} way={way} brick={brick} />)}</group>
    <FacadeDetails buildings={buildings} />
    <PlazaLife />
    <group ref={root}><Suspense fallback={null}><Vehicle /></Suspense></group>
    {LOCATIONS.filter((place) => place.city === 'kathmandu').map((place) => {
      const [x, z] = localPoint({ lon: place.coordinates[0], lat: place.coordinates[1] });
      return <LandmarkMarker key={place.id} x={x} z={z} label={place.name} />;
    })}
  </>;
}

export default function BasantapurWorld({ started, onMapReady }: { started: boolean; onMapReady: () => void }) {
  const [world, setWorld] = useState<OSMWorld | null>(null);
  const setRouteStatus = useGame((state) => state.setRouteStatus);
  useEffect(() => {
    let live = true;
    fetch('/data/kathmandu-valley-osm.json')
      .then((response) => { if (!response.ok) throw new Error(`World data returned ${response.status}.`); return response.json() as Promise<OSMWorld>; })
      .then((data) => { if (live) { setWorld(data); setRouteStatus('ready'); onMapReady(); } })
      .catch((error: unknown) => { if (live) setRouteStatus('error', error instanceof Error ? error.message : 'Could not load the Kathmandu world data.'); });
    return () => { live = false; };
  }, [onMapReady, setRouteStatus]);

  return <div className="basantapur-world" aria-label="Playable 3D Kathmandu Valley with mapped buildings and roads">
    <Canvas shadows dpr={[1, 1.3]} camera={{ position: [-14.5, 4.2, 65], fov: 34, near: 0.1, far: 500 }} gl={{ antialias: true, powerPreference: 'high-performance' }}>
      {world && <GameScene world={world} started={started} />}
    </Canvas>
    {!world && <div className="world-loading">LOADING KATHMANDU VALLEY</div>}
  </div>;
}function Ground({ roads }: { roads: OSMWay[] }) {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#b4a78f'; ctx.fillRect(0, 0, 512, 512);
    const colors = ['#c4b8a1', '#bdb198', '#c9bda6', '#ada18b', '#d0c4ad'];
    for (let y = 0; y < 512; y += 32) for (let x = 0; x < 512; x += 48) {
      const offset = (Math.floor(y / 32) % 2) * 24;
      const left = (x + offset) % 512;
      ctx.fillStyle = colors[(x * 7 + y * 3) % colors.length];
      ctx.fillRect(left + 1, y + 1, 46, 30);
      ctx.strokeStyle = 'rgba(74,61,47,.25)'; ctx.lineWidth = 1;
      ctx.strokeRect(left + 0.5, y + 0.5, 47, 31);
    }
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(1350, 1350);
    return map;
  }, []);
  useEffect(() => () => texture.dispose(), [texture]);
  return <group>
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.09, 0]} receiveShadow>
      <planeGeometry args={[27000, 27000]} />
      <meshStandardMaterial map={texture} roughness={1} />
    </mesh>
    {roads.map((road) => <Road key={road.id} way={road} />)}
  </group>;
}

function Road({ way }: { way: OSMWay }) {
  const points = way.geometry ?? [];
  const width = /tertiary|secondary|primary/.test(way.tags?.highway ?? '') ? 6.5 : /pedestrian|footway|path/.test(way.tags?.highway ?? '') ? 2.3 : 3.6;
  return <group>
    {points.slice(1).map((point, index) => {
      const a = localPoint(points[index]), b = localPoint(point);
      const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
      const midpoint: [number, number, number] = [(a[0] + b[0]) / 2, -0.045, (a[1] + b[1]) / 2];
      return <group key={index} position={midpoint} rotation={[0, Math.atan2(dx, dz), 0]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[width, length + 0.7]} />
          <meshStandardMaterial color={width > 5 ? '#5b5650' : '#625e58'} roughness={1} />
        </mesh>
        {width > 5 && <mesh position={[0, 0.008, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.11, length * 0.55]} />
          <meshBasicMaterial color="#d7c68f" transparent opacity={0.52} />
        </mesh>}
      </group>;
    })}
  </group>;
}

function Stall({ x, z, color, phase }: { x: number; z: number; color: string; phase: number }) {
  return <group position={[x, 0, z]}>
    <mesh position={[0, 0.7, 0]} castShadow><boxGeometry args={[1.8, 1.35, 1.2]} /><meshStandardMaterial color="#603925" roughness={0.9} /></mesh>
    <mesh position={[0, 1.48, 0]} castShadow><cylinderGeometry args={[1.35, 0.85, 0.28, 8]} /><meshStandardMaterial color={color} roughness={0.85} side={THREE.DoubleSide} /></mesh>
    <mesh position={[0, 0.19, 0]}><boxGeometry args={[1.95, 0.2, 1.35]} /><meshStandardMaterial color="#835333" /></mesh>
    <NPC x={0.1} z={1.1} color="#853d32" phase={phase} scale={0.78} />
  </group>;


