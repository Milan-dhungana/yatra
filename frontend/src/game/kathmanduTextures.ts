import * as THREE from 'three';

export type PbrTextureSet = {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  dispose: () => void;
};

const BASE = '/textures/kathmandu/';

/**
 * Derive a tangent-space normal map and a roughness map from an image or canvas
 * using a Sobel filter over perceptual luminance. Keeps PBR surfaces grounded
 * with zero external runtime downloads.
 */
function buildDerivedMaps(
  source: HTMLImageElement | HTMLCanvasElement,
  options: {
    normalStrength: number;
    roughMin: number;
    roughMax: number;
    invertRoughness?: boolean;
    repeatX: number;
    repeatY: number;
  },
): { normalMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const size = 256;
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = size;
  srcCanvas.height = size;
  const sctx = srcCanvas.getContext('2d')!;
  sctx.drawImage(source, 0, 0, size, size);
  const src = sctx.getImageData(0, 0, size, size).data;

  const luma = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    const p = i * 4;
    luma[i] = (src[p] * 0.299 + src[p + 1] * 0.587 + src[p + 2] * 0.114) / 255;
  }

  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = size;
  normalCanvas.height = size;
  const nctx = normalCanvas.getContext('2d')!;
  const nimg = nctx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d')!;
  const rimg = rctx.createImageData(size, size);

  const sample = (x: number, y: number) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return luma[wy * size + wx];
  };

  const strength = options.normalStrength;
  const rSpan = options.roughMax - options.roughMin;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Seamless Sobel gradients
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, nz);

      const p = (y * size + x) * 4;
      nimg.data[p] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      nimg.data[p + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      nimg.data[p + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      nimg.data[p + 3] = 255;

      const h = luma[y * size + x];
      const rf = options.invertRoughness ? 1 - h : h;
      const rv = Math.round(Math.max(0, Math.min(1, options.roughMin + rf * rSpan)) * 255);
      rimg.data[p] = rv;
      rimg.data[p + 1] = rv;
      rimg.data[p + 2] = rv;
      rimg.data[p + 3] = 255;
    }
  }

  nctx.putImageData(nimg, 0, 0);
  rctx.putImageData(rimg, 0, 0);

  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(options.repeatX, options.repeatY);
  normalMap.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(options.repeatX, options.repeatY);
  roughnessMap.anisotropy = 4;

  return { normalMap, roughnessMap };
}

function makeFallbackCanvas(kind: 'brick' | 'plaster' | 'cobble' | 'asphalt' | 'roof' | 'shutter'): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;

  if (kind === 'brick') {
    g.fillStyle = '#8b7162';
    g.fillRect(0, 0, 512, 512);
    const colors = ['#c76e50', '#b96043', '#d07a5c', '#ab573e', '#c0684b'];
    const bh = 16;
    const bw = 44;
    for (let row = 0; row < 512 / bh; row++) {
      const y = row * bh;
      const off = (row % 2) * (bw / 2);
      for (let x = -off; x < 512; x += bw) {
        const s = Math.abs(Math.sin(x * 12.98 + y * 78.23) * 43758.5);
        g.fillStyle = colors[Math.floor(s) % colors.length];
        g.fillRect(x + 1, y + 1, bw - 2, bh - 2);
      }
    }
  } else if (kind === 'plaster') {
    g.fillStyle = '#e0d6c3';
    g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 240; i++) {
      g.fillStyle = i % 2 ? 'rgba(130,118,98,.12)' : 'rgba(248,242,230,.15)';
      g.beginPath();
      g.ellipse((i * 73.1) % 512, (i * 137.7) % 512, 16 + (i % 7) * 5, 12 + (i % 5) * 6, i * 0.4, 0, Math.PI * 2);
      g.fill();
    }
  } else if (kind === 'cobble') {
    g.fillStyle = '#6b5e4f';
    g.fillRect(0, 0, 512, 512);
    const tones = ['#9d7a65', '#8c8377', '#a6836c', '#7d756b', '#988875'];
    for (let y = 0; y < 512; y += 32) {
      const sh = (Math.floor(y / 32) % 2) * 32;
      for (let x = -sh; x < 512; x += 64) {
        g.fillStyle = tones[Math.abs((x * 5 + y * 7) >> 3) % tones.length];
        g.fillRect(x + 2, y + 2, 60, 28);
      }
    }
  } else if (kind === 'asphalt') {
    g.fillStyle = '#333538';
    g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 10000; i++) {
      const v = 40 + ((i * 37) % 44);
      g.fillStyle = `rgb(${v},${v},${v + 2})`;
      g.fillRect((i * 193.7) % 512, (i * 83.3) % 512, 1.8, 1.8);
    }
  } else if (kind === 'roof') {
    g.fillStyle = '#47251c';
    g.fillRect(0, 0, 512, 512);
    const tiles = ['#783825', '#682f20', '#87402a', '#5d2b1d'];
    for (let y = 0; y < 512; y += 24) {
      const off = (Math.floor(y / 24) % 2) * 16;
      for (let x = -off; x < 512; x += 32) {
        g.fillStyle = tiles[Math.abs((x * 3 + y * 11) >> 2) % tiles.length];
        g.fillRect(x + 1, y + 1, 30, 22);
        g.fillStyle = 'rgba(0,0,0,0.22)';
        g.fillRect(x + 1, y + 20, 30, 3);
      }
    }
  } else {
    g.fillStyle = '#6f7e86';
    g.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 512; y += 22) {
      g.fillStyle = '#8d9ca4';
      g.fillRect(0, y, 512, 9);
      g.fillStyle = '#4f5b62';
      g.fillRect(0, y + 14, 512, 6);
    }
  }
  return c;
}

/**
 * Create an immediately usable PBR texture set backed by a procedural canvas,
 * and progressively swap in the high-detail original seamless artwork from
 * `/textures/kathmandu/<file>` once loaded.
 */
export function createKathmanduPbrSet(
  filename: string,
  fallbackKind: 'brick' | 'plaster' | 'cobble' | 'asphalt' | 'roof' | 'shutter',
  options: {
    repeatX: number;
    repeatY: number;
    normalStrength: number;
    roughMin: number;
    roughMax: number;
    invertRoughness?: boolean;
  },
  onUpgrade?: (updated: { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture }) => void,
): PbrTextureSet {
  const fallback = makeFallbackCanvas(fallbackKind);
  const map = new THREE.CanvasTexture(fallback);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(options.repeatX, options.repeatY);
  map.anisotropy = 8;

  const derived = buildDerivedMaps(fallback, options);
  const state: PbrTextureSet = {
    map,
    normalMap: derived.normalMap,
    roughnessMap: derived.roughnessMap,
    dispose: () => {
      state.map.dispose();
      state.normalMap.dispose();
      state.roughnessMap.dispose();
    },
  };

  let disposed = false;
  const baseDispose = state.dispose;
  state.dispose = () => {
    disposed = true;
    baseDispose();
  };

  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.decoding = 'async';
  img.onload = () => {
    if (disposed) return;
    const upgradedMap = new THREE.Texture(img);
    upgradedMap.colorSpace = THREE.SRGBColorSpace;
    upgradedMap.wrapS = upgradedMap.wrapT = THREE.RepeatWrapping;
    upgradedMap.repeat.set(options.repeatX, options.repeatY);
    upgradedMap.anisotropy = 8;
    upgradedMap.needsUpdate = true;

    const upgradedDerived = buildDerivedMaps(img, options);
    const oldMap = state.map;
    const oldNormal = state.normalMap;
    const oldRough = state.roughnessMap;

    state.map = upgradedMap;
    state.normalMap = upgradedDerived.normalMap;
    state.roughnessMap = upgradedDerived.roughnessMap;

    onUpgrade?.({
      map: upgradedMap,
      normalMap: upgradedDerived.normalMap,
      roughnessMap: upgradedDerived.roughnessMap,
    });
    // Defer disposal until after React swaps live materials to the upgraded textures.
    window.setTimeout(() => {
      oldMap.dispose();
      oldNormal.dispose();
      oldRough.dispose();
    }, 500);
  };
  img.onerror = () => {
    // Keep procedural PBR fallback silently if the optional file isn't present.
  };
  img.src = `${BASE}${filename}`;

  return state;
}

/**
 * Load an optional standalone texture (e.g., Himalayan skyline backdrop or
 * carved Newari wood facade) with alpha/sRGB configured.
 */
export function loadKathmanduTexture(
  filename: string,
  options?: { wrapS?: THREE.Wrapping; wrapT?: THREE.Wrapping; repeatX?: number; repeatY?: number },
): Promise<THREE.Texture | null> {
  return new Promise((resolve) => {
    const loader = new THREE.TextureLoader();
    loader.load(
      `${BASE}${filename}`,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = options?.wrapS ?? THREE.RepeatWrapping;
        tex.wrapT = options?.wrapT ?? THREE.RepeatWrapping;
        tex.repeat.set(options?.repeatX ?? 1, options?.repeatY ?? 1);
        tex.anisotropy = 8;
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      () => resolve(null),
    );
  });
}
