import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';

/**
 * PBR surface upgrade for the bundled Yatra GLB fleet.
 *
 * The supplied GLBs are metric, palette-coloured blockouts: they carry neither
 * UVs nor textures, and the newer Kathmandu pack omits normals as well, which
 * leaves its faces unshaded. This module upgrades every loaded GLTF once (in
 * the cache, so clones remain free) with:
 *   - box-projected, metre-scaled UVs (consistent brick/tile/wood sizes),
 *   - computed face normals where absent,
 *   - baked vertex ambient occlusion / weathering,
 *   - shared neutral detail albedo + normal + roughness PBR maps,
 *     progressively enriched from the real Kathmandu seamless webp artwork.
 *
 * The detail albedo is neutral (~0.75..1.0) so it modulates each GLB's existing
 * palette instead of replacing the authentic Nepalese colour scheme.
 */

type ProfileKey = 'brick' | 'tile' | 'stone' | 'wood' | 'metal' | 'paint' | 'fabric' | 'organic' | 'glass';

type Profile = {
  /** Texture repeats per metre of mesh surface. */
  uvScale: number;
  normalStrength: number;
  roughMin: number;
  roughMax: number;
  envIntensity: number;
  webp?: { file: string; contrast: number };
};

const LOW_POWER = typeof navigator !== 'undefined' && /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
const SIZE = LOW_POWER ? 256 : 512;
const BASE = '/textures/kathmandu/';

const PROFILES: Record<ProfileKey, Profile> = {
  brick: { uvScale: 1.35, normalStrength: 2.6, roughMin: 0.72, roughMax: 0.96, envIntensity: 0.55, webp: { file: 'newari_brick.webp', contrast: 0.55 } },
  tile: { uvScale: 1.45, normalStrength: 2.8, roughMin: 0.62, roughMax: 0.93, envIntensity: 0.6, webp: { file: 'clay_roof_tiles.webp', contrast: 0.6 } },
  stone: { uvScale: 1.1, normalStrength: 2.1, roughMin: 0.68, roughMax: 0.95, envIntensity: 0.65, webp: { file: 'plaza_cobblestone.webp', contrast: 0.45 } },
  wood: { uvScale: 1.8, normalStrength: 1.5, roughMin: 0.55, roughMax: 0.88, envIntensity: 0.7 },
  metal: { uvScale: 2.2, normalStrength: 0.75, roughMin: 0.26, roughMax: 0.52, envIntensity: 1.25 },
  paint: { uvScale: 0.85, normalStrength: 0.85, roughMin: 0.58, roughMax: 0.88, envIntensity: 0.8, webp: { file: 'weathered_plaster.webp', contrast: 0.28 } },
  fabric: { uvScale: 3.2, normalStrength: 0.9, roughMin: 0.76, roughMax: 0.98, envIntensity: 0.45 },
  organic: { uvScale: 2.4, normalStrength: 1.2, roughMin: 0.62, roughMax: 0.9, envIntensity: 0.55 },
  glass: { uvScale: 1.0, normalStrength: 0.25, roughMin: 0.08, roughMax: 0.22, envIntensity: 1.5 },
};

type DetailSet = {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  mapCanvas: HTMLCanvasElement;
  normalCanvas: HTMLCanvasElement;
  roughCanvas: HTMLCanvasElement;
  profile: Profile;
};

function hash(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Neutral, tileable detail albedo (dark = mortar / crevice / grain). */
function drawProceduralDetail(kind: ProfileKey, size: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const s = size / 512;

  if (kind === 'brick' || kind === 'tile' || kind === 'stone') {
    g.fillStyle = kind === 'stone' ? '#c4c0b8' : '#bab3a8';
    g.fillRect(0, 0, size, size);
    const rows = kind === 'tile' ? 16 : kind === 'brick' ? 20 : 10;
    const cols = kind === 'tile' ? 16 : kind === 'brick' ? 10 : 10;
    const bh = size / rows;
    const bw = size / cols;
    for (let row = 0; row < rows; row++) {
      const offset = (kind === 'brick' && row % 2 ? 0.5 : 0) * bw;
      for (let col = -1; col <= cols; col++) {
        const x = col * bw + offset;
        const y = row * bh;
        const v = 216 + Math.floor(hash(col + 13, row + 7) * 34);
        g.fillStyle = `rgb(${v},${v - 2},${v - 5})`;
        if (kind === 'tile') {
          // Curved overlapping clay tile with shaded lower lip
          g.fillRect(x + 1.2 * s, y + 1 * s, bw - 2.4 * s, bh - 2.5 * s);
          g.fillStyle = 'rgba(70,62,54,0.35)';
          g.fillRect(x + 1.2 * s, y + bh - 4 * s, bw - 2.4 * s, 2.6 * s);
          g.fillStyle = 'rgba(255,255,255,0.14)';
          g.fillRect(x + 3 * s, y + 2 * s, (bw - 6 * s) * 0.45, bh - 6 * s);
        } else if (kind === 'stone') {
          const j = hash(col + 31, row + 19) * 4 * s;
          g.fillRect(x + 2 * s, y + 2 * s, bw - 4 * s - j * 0.4, bh - 4 * s);
        } else {
          g.fillRect(x + 1.6 * s, y + 1.6 * s, bw - 3.2 * s, bh - 3.2 * s);
        }
      }
    }
  } else if (kind === 'wood') {
    g.fillStyle = '#e6dfd4';
    g.fillRect(0, 0, size, size);
    for (let x = 0; x < size; x += 2) {
      const w = 0.8 + hash(x, 3) * 3.5;
      const v = 205 + Math.floor(hash(x, 11) * 42);
      g.fillStyle = `rgba(${v},${v - 6},${v - 12},0.65)`;
      g.fillRect(x, 0, w * s, size);
    }
    for (let i = 0; i < 14; i++) {
      const x = hash(i, 5) * size;
      const y = hash(i, 9) * size;
      g.strokeStyle = 'rgba(120,105,90,0.22)';
      g.lineWidth = 1.5 * s;
      g.beginPath();
      g.ellipse(x, y, (4 + hash(i, 2) * 7) * s, (14 + hash(i, 4) * 22) * s, 0, 0, Math.PI * 2);
      g.stroke();
    }
  } else if (kind === 'metal') {
    g.fillStyle = '#e9e9e7';
    g.fillRect(0, 0, size, size);
    for (let i = 0; i < 900; i++) {
      const y = hash(i, 17) * size;
      const v = 198 + Math.floor(hash(i, 23) * 54);
      g.fillStyle = `rgba(${v},${v},${v},0.3)`;
      g.fillRect(hash(i, 29) * size, y, (20 + hash(i, 31) * 90) * s, 1 * s);
    }
    for (let i = 0; i < 400; i++) {
      const v = 120 + Math.floor(hash(i, 41) * 60);
      g.fillStyle = `rgba(${v},${v},${v},0.12)`;
      g.fillRect(hash(i, 43) * size, hash(i, 47) * size, 1.3 * s, 1.3 * s);
    }
  } else if (kind === 'fabric') {
    g.fillStyle = '#ece8e2';
    g.fillRect(0, 0, size, size);
    for (let i = 0; i < size; i += 4 * s) {
      g.fillStyle = 'rgba(150,142,132,0.2)';
      g.fillRect(i, 0, 1.4 * s, size);
      g.fillRect(0, i, size, 1.4 * s);
    }
  } else if (kind === 'organic') {
    g.fillStyle = '#e4e8de';
    g.fillRect(0, 0, size, size);
    for (let i = 0; i < 360; i++) {
      const x = hash(i, 61) * size;
      const y = hash(i, 67) * size;
      const v = 190 + Math.floor(hash(i, 71) * 55);
      g.fillStyle = `rgba(${v},${v + 3},${v - 4},0.32)`;
      g.beginPath();
      g.ellipse(x, y, (3 + hash(i, 73) * 9) * s, (2 + hash(i, 79) * 5) * s, hash(i, 83) * Math.PI, 0, Math.PI * 2);
      g.fill();
    }
  } else if (kind === 'glass') {
    g.fillStyle = '#f4f6f7';
    g.fillRect(0, 0, size, size);
    for (let i = 0; i < 90; i++) {
      const v = 215 + Math.floor(hash(i, 97) * 35);
      g.fillStyle = `rgba(${v},${v},${v},0.15)`;
      g.beginPath();
      g.ellipse(hash(i, 101) * size, hash(i, 103) * size, (8 + hash(i, 107) * 18) * s, 5 * s, 0, 0, Math.PI * 2);
      g.fill();
    }
  } else {
    // Weathered lime plaster / painted surface
    g.fillStyle = '#ebe6dc';
    g.fillRect(0, 0, size, size);
    for (let i = 0; i < 260; i++) {
      const v = 195 + Math.floor(hash(i, 109) * 52);
      g.fillStyle = `rgba(${v},${v - 3},${v - 8},0.18)`;
      g.beginPath();
      g.ellipse(hash(i, 113) * size, hash(i, 127) * size, (8 + hash(i, 131) * 30) * s, (6 + hash(i, 137) * 20) * s, hash(i, 139) * Math.PI, 0, Math.PI * 2);
      g.fill();
    }
    for (let i = 0; i < 1600; i++) {
      const v = 175 + Math.floor(hash(i, 149) * 70);
      g.fillStyle = `rgba(${v},${v},${v},0.22)`;
      g.fillRect(hash(i, 151) * size, hash(i, 157) * size, 1.5 * s, 1.5 * s);
    }
  }
  return c;
}

/** Derive seamless tangent-space normal and roughness maps from a detail canvas. */
function deriveMaps(
  source: HTMLCanvasElement | HTMLImageElement,
  size: number,
  normalStrength: number,
  roughMin: number,
  roughMax: number,
): { normalCanvas: HTMLCanvasElement; roughCanvas: HTMLCanvasElement } {
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = srcCanvas.height = size;
  const sctx = srcCanvas.getContext('2d')!;
  sctx.drawImage(source, 0, 0, size, size);
  const src = sctx.getImageData(0, 0, size, size).data;

  const luma = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    const p = i * 4;
    luma[i] = (src[p] * 0.299 + src[p + 1] * 0.587 + src[p + 2] * 0.114) / 255;
  }

  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = normalCanvas.height = size;
  const nctx = normalCanvas.getContext('2d')!;
  const nimg = nctx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d')!;
  const rimg = rctx.createImageData(size, size);

  const sample = (x: number, y: number) => luma[(((y % size) + size) % size) * size + (((x % size) + size) % size)];
  const span = roughMax - roughMin;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = sample(x - 1, y - 1), t = sample(x, y - 1), tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y), r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1), b = sample(x, y + 1), br = sample(x + 1, y + 1);
      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * normalStrength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * normalStrength;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const p = (y * size + x) * 4;
      nimg.data[p] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      nimg.data[p + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      nimg.data[p + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      nimg.data[p + 3] = 255;

      // Crevices are rougher and catch less specular than raised faces.
      const h = luma[y * size + x];
      const rv = Math.round((roughMin + (1 - h) * span) * 255);
      rimg.data[p] = rv;
      rimg.data[p + 1] = rv;
      rimg.data[p + 2] = rv;
      rimg.data[p + 3] = 255;
    }
  }
  nctx.putImageData(nimg, 0, 0);
  rctx.putImageData(rimg, 0, 0);
  return { normalCanvas, roughCanvas };
}

/** Convert a full-colour seamless photo into a near-white detail modulation map. */
function neutraliseArtwork(img: HTMLImageElement, size: number, contrast: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.drawImage(img, 0, 0, size, size);
  const data = g.getImageData(0, 0, size, size);
  const px = data.data;
  const luma = new Float32Array(size * size);
  let sum = 0;
  for (let i = 0; i < luma.length; i++) {
    const p = i * 4;
    luma[i] = (px[p] * 0.299 + px[p + 1] * 0.587 + px[p + 2] * 0.114) / 255;
    sum += luma[i];
  }
  const mean = sum / luma.length;
  for (let i = 0; i < luma.length; i++) {
    const p = i * 4;
    const d = Math.max(0.52, Math.min(1.0, 0.92 + (luma[i] - mean) * contrast));
    px[p] = Math.round(d * 255);
    px[p + 1] = Math.round(d * 252);
    px[p + 2] = Math.round(d * 246);
    px[p + 3] = 255;
  }
  g.putImageData(data, 0, 0);
  return c;
}

const detailSets = new Map<ProfileKey, DetailSet>();

function getDetailSet(key: ProfileKey): DetailSet {
  const cached = detailSets.get(key);
  if (cached) return cached;
  const profile = PROFILES[key];
  const mapCanvas = drawProceduralDetail(key, SIZE);
  const derived = deriveMaps(mapCanvas, SIZE, profile.normalStrength, profile.roughMin, profile.roughMax);

  const map = new THREE.CanvasTexture(mapCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;

  const normalMap = new THREE.CanvasTexture(derived.normalCanvas);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(derived.roughCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 4;

  const set: DetailSet = { map, normalMap, roughnessMap, mapCanvas, normalCanvas: derived.normalCanvas, roughCanvas: derived.roughCanvas, profile };
  detailSets.set(key, set);

  if (profile.webp) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      const neutral = neutraliseArtwork(img, SIZE, profile.webp!.contrast);
      const mctx = mapCanvas.getContext('2d')!;
      mctx.clearRect(0, 0, SIZE, SIZE);
      mctx.drawImage(neutral, 0, 0);
      map.needsUpdate = true;
      const up = deriveMaps(neutral, SIZE, profile.normalStrength, profile.roughMin, profile.roughMax);
      set.normalCanvas.getContext('2d')!.drawImage(up.normalCanvas, 0, 0);
      set.roughCanvas.getContext('2d')!.drawImage(up.roughCanvas, 0, 0);
      normalMap.needsUpdate = true;
      roughnessMap.needsUpdate = true;
    };
    img.src = `${BASE}${profile.webp.file}`;
  }

  return set;
}

/** Box-projected, metric UVs from vertex position + face normal. */
function ensureMetricUVs(geometry: THREE.BufferGeometry, scale: number): void {
  if (geometry.getAttribute('uv')) return;
  const pos = geometry.getAttribute('position');
  if (!pos) return;
  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
  const nrm = geometry.getAttribute('normal');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const nx = Math.abs(nrm.getX(i)), ny = Math.abs(nrm.getY(i)), nz = Math.abs(nrm.getZ(i));
    if (ny >= nx && ny >= nz) {
      uv[i * 2] = x * scale;
      uv[i * 2 + 1] = z * scale;
    } else if (nx >= nz) {
      uv[i * 2] = z * scale;
      uv[i * 2 + 1] = y * scale;
    } else {
      uv[i * 2] = x * scale;
      uv[i * 2 + 1] = y * scale;
    }
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/** Bake subtle contact darkening, sky-facing lift and surface grain into vertex colours. */
function bakeWeathering(geometry: THREE.BufferGeometry): void {
  const pos = geometry.getAttribute('position');
  if (!pos) return;
  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
  const nrm = geometry.getAttribute('normal');
  geometry.computeBoundingBox();
  const minY = geometry.boundingBox?.min.y ?? 0;
  const maxY = geometry.boundingBox?.max.y ?? minY + 1;
  const span = Math.max(0.6, maxY - minY);
  const prev = geometry.getAttribute('color');
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const h = (y - minY) / span;
    const groundAO = 0.8 + 0.2 * Math.min(1, h * 3.2);
    const faceAO = 0.9 + 0.1 * Math.max(-1, Math.min(1, nrm.getY(i)));
    const grain = 0.975 + 0.05 * (0.5 + 0.5 * Math.sin(x * 17.13 + y * 23.7 + z * 13.9));
    const f = Math.max(0.62, Math.min(1.04, groundAO * faceAO * grain));
    colors[i * 3] = (prev ? prev.getX(i) : 1) * f;
    colors[i * 3 + 1] = (prev ? prev.getY(i) : 1) * f;
    colors[i * 3 + 2] = (prev ? prev.getZ(i) : 1) * f;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

function profileFor(name: string): ProfileKey {
  const n = name.toLowerCase();
  if (/brick/.test(n)) return 'brick';
  if (/tile|roof|clay/.test(n)) return 'tile';
  if (/gold|metal|chrome|steel/.test(n)) return 'metal';
  if (/glass|water/.test(n)) return 'glass';
  if (/leaf|grass/.test(n)) return 'organic';
  if (/wood|#7a5535|#5a4a3a|#6b6048/.test(n)) return 'wood';
  if (/stone|concrete|plaster|white|cream|#8a7d74|#6e6356|#999999/.test(n)) return 'stone';
  if (/cloth|sari|kurta|fabric|flag|skin|pink/.test(n)) return 'fabric';
  return 'paint';
}

const bySourceName = new Map<string, THREE.MeshStandardMaterial>();
const upgradedMaterials = new Map<string, THREE.MeshStandardMaterial>();

function upgradedMaterial(source: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const key = source.name;
  const existing = bySourceName.get(key);
  if (existing) return existing;

  const profileKey = profileFor(key);
  const set = getDetailSet(profileKey);
  const metalness = profileKey === 'metal' ? Math.max(0.65, source.metalness) : profileKey === 'glass' ? 0.08 : source.metalness;
  const cacheKey = [
    profileKey,
    source.color.getHexString(),
    metalness.toFixed(2),
    source.side,
    source.transparent ? source.opacity.toFixed(2) : '1',
    source.emissive.getHexString(),
  ].join('|');
  const cached = upgradedMaterials.get(cacheKey);
  if (cached) {
    bySourceName.set(key, cached);
    return cached;
  }

  const ns = profileKey === 'brick' || profileKey === 'tile' ? 0.78
    : profileKey === 'stone' ? 0.55
      : profileKey === 'wood' ? 0.42
        : profileKey === 'metal' || profileKey === 'glass' ? 0.18
          : 0.24;

  const mat = new THREE.MeshStandardMaterial({
    name: `upgraded:${cacheKey}`,
    color: source.color.clone(),
    map: set.map,
    normalMap: set.normalMap,
    normalScale: new THREE.Vector2(ns, ns),
    roughnessMap: set.roughnessMap,
    roughness: 1,
    metalness,
    envMapIntensity: set.profile.envIntensity,
    vertexColors: true,
    side: source.side,
    transparent: source.transparent,
    opacity: source.opacity,
    alphaTest: source.alphaTest,
    emissive: source.emissive.clone(),
    emissiveIntensity: source.emissiveIntensity,
  });
  upgradedMaterials.set(cacheKey, mat);
  bySourceName.set(key, mat);
  return mat;
}

/** Upgrade a freshly loaded GLTF in place (call once before caching / cloning). */
export function upgradeYatraGltfMaterials(gltf: GLTF): void {
  gltf.scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const geometry = mesh.geometry as THREE.BufferGeometry;
    if (!geometry) return;

    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    let profileKey: ProfileKey = 'paint';
    const upgraded = materials.map((m) => {
      if (!(m instanceof THREE.MeshStandardMaterial)) return m;
      profileKey = profileFor(m.name);
      return upgradedMaterial(m);
    });

    ensureMetricUVs(geometry, PROFILES[profileKey].uvScale);
    bakeWeathering(geometry);
    mesh.material = Array.isArray(mesh.material) ? upgraded : upgraded[0];
  });
}
