import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { upgradeYatraGltfMaterials } from './assetMaterials';

export type YatraCategory =
  | 'two_wheeler'
  | 'car'
  | 'public'
  | 'bus'
  | 'building'
  | 'landmark'
  | 'tree'
  | 'prop'
  | 'person'
  | 'animal'
  | 'ground'
  | 'backdrop';

export type YatraManifestEntry = {
  file: string;
  category: YatraCategory;
  size_m: [number, number, number];
  center: [number, number, number];
  triangles: number;
  wheels: string[];
  animations: string[];
};

export type YatraManifest = Record<string, YatraManifestEntry>;

export type YatraInstance = {
  name: string;
  meta: YatraManifestEntry;
  object: THREE.Object3D;
  wheels: THREE.Object3D[];
  play: (clipName: string) => void;
  update: (dt: number, speedMs?: number) => void;
  dispose: () => void;
};

export function fitModelToHeight(object: THREE.Object3D, targetHeight: number) {
  object.updateWorldMatrix(true, true);
  const bounds = new THREE.Box3().setFromObject(object);
  const height = bounds.getSize(new THREE.Vector3()).y;
  const factor = height > 0 ? targetHeight / height : 1;
  return {
    scale: object.scale.clone().multiplyScalar(factor),
    groundOffset: Number.isFinite(bounds.min.y) ? -bounds.min.y * factor : 0,
  };
}

export type BikeVariant = 'classic' | 'red' | 'ridehail' | 'scooter' | 'tempo' | 'taxi' | 'hatchback' | 'sedan' | 'suv' | 'jeep' | 'microbus' | 'bus';

const BASE_URL = '/models/yatra/';
const loader = new GLTFLoader();
let manifestPromise: Promise<YatraManifest> | null = null;
const gltfCache = new Map<string, Promise<GLTF>>();
const resolvedGltf = new Map<string, GLTF>();
const resolvedManifest: { value: YatraManifest | null } = { value: null };
const activeUsers = new Map<string, number>();

export function getYatraManifest(): Promise<YatraManifest> {
  if (!manifestPromise) {
    manifestPromise = fetch(`${BASE_URL}manifest.json`)
      .then((res) => {
        if (!res.ok) throw new Error(`Yatra manifest returned ${res.status}`);
        return res.json() as Promise<YatraManifest>;
      })
      .then((m) => {
        resolvedManifest.value = m;
        return m;
      })
      .catch((err) => {
        manifestPromise = null;
        throw err;
      });
  }
  return manifestPromise;
}

function hasSkinnedMesh(root: THREE.Object3D): boolean {
  let found = false;
  root.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) found = true;
  });
  return found;
}

function enableShadows(root: THREE.Object3D, cast = true, receive = true) {
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      obj.castShadow = cast;
      obj.receiveShadow = receive;
    }
  });
}

export async function loadYatraModel(name: string): Promise<{ gltf: GLTF; meta: YatraManifestEntry }> {
  const manifest = resolvedManifest.value ?? (await getYatraManifest());
  const meta = manifest[name];
  if (!meta) throw new Error(`Unknown Yatra asset: ${name}`);
  const cached = resolvedGltf.get(name);
  if (cached) return { gltf: cached, meta };
  let p = gltfCache.get(name);
  if (!p) {
    p = loader
      .loadAsync(`${BASE_URL}${meta.file}`)
      .then((gltf) => {
        upgradeYatraGltfMaterials(gltf);
        resolvedGltf.set(name, gltf);
        return gltf;
      })
      .catch((err) => {
        gltfCache.delete(name);
        throw err;
      });
    gltfCache.set(name, p);
  }
  const gltf = await p;
  return { gltf, meta };
}

/**
 * Spawn an independent instance of a committed GLB asset.
 * Static assets share geometries and materials via `clone(true)`.
 * Skinned/animated assets use `SkeletonUtils.clone` so each mixer animates independently.
 */
export async function spawnYatraInstance(
  name: string,
  options?: { castShadow?: boolean; initialClip?: string },
): Promise<YatraInstance> {
  const { gltf, meta } = await loadYatraModel(name);
  const animated = gltf.animations.length > 0 || hasSkinnedMesh(gltf.scene);
  const object = animated ? SkeletonUtils.clone(gltf.scene) : gltf.scene.clone(true);
  enableShadows(object, options?.castShadow ?? true, true);

  activeUsers.set(name, (activeUsers.get(name) ?? 0) + 1);

  const wheels: THREE.Object3D[] = [];
  for (const wheelName of meta.wheels) {
    const w = object.getObjectByName(wheelName);
    if (w) wheels.push(w);
  }

  let mixer: THREE.AnimationMixer | null = null;
  let current: THREE.AnimationAction | null = null;
  if (gltf.animations.length > 0) {
    mixer = new THREE.AnimationMixer(object);
  }

  function play(clipName: string) {
    if (!mixer) return;
    const clip =
      THREE.AnimationClip.findByName(gltf.animations, clipName) ??
      (clipName === 'walk' ? THREE.AnimationClip.findByName(gltf.animations, 'idle') : null);
    if (!clip) return;
    const next = mixer.clipAction(clip);
    if (next === current) return;
    current?.fadeOut(0.22);
    current = next.reset().fadeIn(0.22).play();
  }

  function update(dt: number, speedMs = 0) {
    if (speedMs !== 0 && wheels.length > 0) {
      for (const w of wheels) {
        const radius = Math.max(0.18, Math.abs(w.position.y) || 0.31);
        w.rotation.x += (speedMs * dt) / radius;
      }
    }
    mixer?.update(dt);
  }

  function dispose() {
    if (mixer) {
      mixer.stopAllAction();
      mixer.uncacheRoot(object);
      mixer = null;
    }
    const nextCount = Math.max(0, (activeUsers.get(name) ?? 1) - 1);
    activeUsers.set(name, nextCount);
  }

  if (options?.initialClip) play(options.initialClip);
  else if (meta.animations.includes('idle')) play('idle');

  return { name, meta, object, wheels, play, update, dispose };
}

/**
 * React hook that lazily spawns a single Yatra GLB instance and disposes its
 * mixer on unmount or asset change. Returns null while loading or on failure.
 */
export function useYatraSpawn(
  name: string | null,
  options?: { castShadow?: boolean; initialClip?: string },
): YatraInstance | null {
  const [instance, setInstance] = useState<YatraInstance | null>(null);
  const castShadow = options?.castShadow ?? true;
  const initialClip = options?.initialClip;

  useEffect(() => {
    if (!name) {
      setInstance(null);
      return;
    }
    setInstance(null);
    let alive = true;
    let spawned: YatraInstance | null = null;
    void spawnYatraInstance(name, { castShadow, initialClip })
      .then((inst) => {
        if (!alive) {
          inst.dispose();
          return;
        }
        spawned = inst;
        setInstance(inst);
      })
      .catch((error: unknown) => {
        if (alive) {
          console.error(`Could not load Yatra asset "${name}"`, error);
          setInstance(null);
        }
      });
    return () => {
      alive = false;
      spawned?.dispose();
    };
  }, [name, castShadow, initialClip]);

  return instance?.name === name ? instance : null;
}

/** Warm a bounded list of assets in the background (safe to ignore failures). */
export function preloadYatraModels(names: string[], maxConcurrent = 3) {
  const queue = [...new Set(names)];
  let running = 0;
  const pump = () => {
    while (running < maxConcurrent && queue.length > 0) {
      const next = queue.shift()!;
      running++;
      void loadYatraModel(next)
        .catch(() => undefined)
        .finally(() => {
          running--;
          pump();
        });
    }
  };
  pump();
}

export const TRAFFIC_GLB_MAP: Record<number, string> = {
  0: 'motorcycle_red',
  1: 'scooter_white',
  2: 'car_hatchback',
  3: 'taxi',
  4: 'safa_tempo',
  5: 'microbus',
  6: 'bus_city_green',
  7: 'jeep_4x4',
  8: 'cycle_rickshaw',
  // type 9 uses the procedural Nepali cargo truck mesh (no truck GLB in pack)
};

// Richer rotating variety pool so nearby vehicles show diverse real Nepal models
export const TRAFFIC_GLB_VARIANTS: Record<number, readonly string[]> = {
  0: ['motorcycle_red', 'motorcycle_ridehail', 'nepal_full_motorcycle'],
  1: ['scooter_white', 'scooter_red', 'delivery_scooter_with_rider'],
  2: ['car_hatchback', 'car_sedan', 'car_compact_ev_suv'],
  3: ['taxi', 'kathmandu_taxi', 'nepal_light_taxi_hatchback'],
  4: ['safa_tempo', 'tempo_three_wheeler', 'nepal_light_safa_tempo'],
  5: ['microbus', 'nepal_light_microbus'],
  6: ['bus_city_green', 'bus_local_blue', 'bus_tourist_coach', 'nepal_light_local_bus'],
  7: ['jeep_4x4', 'jeep_hill_green'],
  8: ['cycle_rickshaw', 'kathmandu_cycle_rickshaw'],
};

export const PEDESTRIAN_GLB_VARIANTS = [
  'nepal_light_shopkeeper',
  'nepal_light_university_student',
  'nepal_light_office_worker',
  'nepal_light_street_vendor',
  'nepal_light_tourist',
  'nepal_light_elderly_pedestrian',
  'nepal_light_traffic_police',
  'person_man_daura',
  'person_woman_sari',
  'person_woman_kurta',
  'person_student',
  'person_young_man',
  'person_hoodie',
  'person_elder',
  'person_monk',
  'person_vendor_woman',
  'person_office',
  'person_porter_doko',
  'person_traffic_police',
] as const;

export const BIKE_VARIANT_GLB: Record<BikeVariant, string | null> = {
  classic: null,
  red: 'motorcycle_red',
  ridehail: 'motorcycle_ridehail',
  scooter: 'scooter_white',
  tempo: 'safa_tempo',
  taxi: 'taxi',
  hatchback: 'car_hatchback',
  sedan: 'car_sedan',
  suv: 'car_compact_ev_suv',
  jeep: 'jeep_4x4',
  microbus: 'microbus',
  bus: 'bus_city_green',
};
