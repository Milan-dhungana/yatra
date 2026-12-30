import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// Original instanced traffic vehicle models (motorcycles, scooters, cars, taxis,
// Safa tempos, microbuses, buses, jeeps, cycle rickshaws, and Nepali cargo trucks).
// Each vehicle merges into one geometry so distant traffic stays one InstancedMesh per type.
const paint = (geometry: THREE.BufferGeometry, color: string) => {
  const c = new THREE.Color(color);
  const colors = new Float32Array(geometry.attributes.position.count * 3);
  for (let i = 0; i < colors.length; i += 3) colors.set([c.r, c.g, c.b], i);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
};
const box = (w: number, h: number, d: number, color: string, x = 0, y = 0, z = 0) => {
  const radius = Math.min(w, h, d) * 0.14;
  return paint(new RoundedBoxGeometry(w, h, d, 2, radius).translate(x, y, z), color);
};
const wheel = (radius: number, x: number, z: number, width = 0.2) => paint(new THREE.CylinderGeometry(radius, radius, width, 14).rotateZ(Math.PI / 2).translate(x, radius, z), '#161616');
const wheels = (radius: number, half: number, ...zs: number[]) => zs.flatMap((z) => [wheel(radius, -half, z), wheel(radius, half, z)]);
const lights = (half: number, y: number, front: number, back: number) => [-half, half].flatMap((x) => [
  box(0.22, 0.14, 0.05, '#fff2b0', x, y, front), box(0.22, 0.14, 0.05, '#d32020', x, y, back),
]);
const rider = (y: number, z: number) => [box(0.42, 0.65, 0.3, '#303945', 0, y, z), box(0.34, 0.34, 0.34, '#b01818', 0, y + 0.52, z)];
const GLASS = '#263943';
const car = (color: string, taxi = false) => [
  box(1.6, 0.55, 3.6, color, 0, 0.65), box(1.42, 0.58, 1.85, color, 0, 1.17, -0.28),
  box(1.1, 0.34, 1.12, GLASS, 0, 1.19, -0.28),
  box(0.055, 0.34, 0.72, GLASS, -0.72, 1.19, -0.28), box(0.055, 0.34, 0.72, GLASS, 0.72, 1.19, -0.28),
  box(1.12, 0.34, 0.06, GLASS, 0, 1.19, 0.66), box(1.12, 0.34, 0.06, GLASS, 0, 1.19, -1.22),
  ...wheels(0.32, 0.8, 1.2, -1.2), ...lights(0.55, 0.75, 1.82, -1.82),
  ...(taxi ? [box(0.6, 0.2, 0.3, '#f4c20d', 0, 1.58, -0.3)] : []),
];
const bus = (color: string, length: number, height: number) => [
  box(2.3, height, length, color, 0, 0.6 + height / 2),
  ...Array.from({ length: Math.max(3, Math.floor(length / 1.1)) }, (_, i) => {
    const z = -length / 2 + 0.7 + i * ((length - 1.4) / Math.max(1, Math.floor(length / 1.1) - 1));
    return [box(0.06, 0.56, 0.76, GLASS, -1.16, 0.85 + height * 0.62, z), box(0.06, 0.56, 0.76, GLASS, 1.16, 0.85 + height * 0.62, z)];
  }).flat(),
  box(2.08, 0.46, 0.07, GLASS, 0, 0.72 + height, length / 2 + 0.01),
  box(2.34, 0.14, length, '#eee9dc', 0, 0.9),
  box(2, 0.9, 0.06, GLASS, 0, 0.2 + height, length / 2 + 0.01),
  ...wheels(0.46, 1.1, length / 2 - 1.1, 1.1 - length / 2), ...lights(0.8, 0.85, length / 2 + 0.02, -length / 2 - 0.02),
];
const cycle = (color: string, scooter = false) => scooter ? [
  wheel(0.25, 0, 0.6, 0.14), wheel(0.25, 0, -0.6, 0.14),
  box(0.42, 0.45, 0.7, color, 0, 0.6, -0.35), box(0.45, 0.08, 0.7, '#222222', 0, 0.35, 0.2),
  box(0.4, 0.8, 0.15, color, 0, 0.75, 0.55), box(0.65, 0.06, 0.06, '#333333', 0, 1.18, 0.55), ...rider(1.2, -0.3),
] : [
  paint(new THREE.TorusGeometry(0.33, 0.045, 7, 16).rotateY(Math.PI / 2).translate(0, 0.37, 0.55), '#171717'),
  paint(new THREE.TorusGeometry(0.33, 0.045, 7, 16).rotateY(Math.PI / 2).translate(0, 0.37, -0.55), '#171717'),
  box(0.08, 0.07, 1.1, color, 0, 0.65), box(0.5, 0.05, 0.05, '#333333', 0, 1.05, 0.45),
  box(0.06, 0.65, 0.06, color, 0, 0.7, 0.5), ...rider(1.25, -0.2),
];
const rickshaw = (color: string, canopy: string) => [
  // Three-wheel chassis, driver nose and open passenger cabin make the local
  // tempo legible even at the chase camera's normal distance.
  wheel(0.34, 0, 0.92, 0.12), ...wheels(0.36, 0.62, -0.58),
  box(1.12, 0.16, 1.65, '#252a27', 0, 0.54, -0.12),
  box(1.12, 0.72, 0.94, color, 0, 1.0, 0.54),
  box(1.22, 0.12, 1.18, canopy, 0, 1.83, -0.58),
  box(0.08, 1.1, 0.08, '#34312b', -0.55, 1.26, -1.02),
  box(0.08, 1.1, 0.08, '#34312b', 0.55, 1.26, -1.02),
  box(1.08, 0.48, 0.08, GLASS, 0, 1.36, 1.01),
  box(0.84, 0.08, 0.08, '#333333', 0, 1.2, 1.02),
  box(0.52, 0.14, 0.34, '#332a25', 0, 0.92, -0.56),
  ...rider(1.13, 0.38),
  ...lights(0.4, 0.76, 1.03, -1.03),
];

const truck = (cabColor: string, bedColor: string) => [
  // Heavy chassis frame + front steel bumper
  box(2.15, 0.24, 6.4, '#232629', 0, 0.56, 0),
  box(2.26, 0.28, 0.22, '#cf9d2e', 0, 0.58, 3.24),
  // Tall cab with windscreen, roof visor and painted crown
  box(2.18, 1.55, 1.85, cabColor, 0, 1.44, 2.2),
  box(2.2, 0.24, 1.9, '#b92d25', 0, 2.34, 2.18),
  box(1.92, 0.62, 0.07, GLASS, 0, 1.72, 3.13),
  box(0.07, 0.56, 0.92, GLASS, -1.09, 1.72, 2.25),
  box(0.07, 0.56, 0.92, GLASS, 1.09, 1.72, 2.25),
  // Wooden slatted Nepali cargo bed with side rails & tarp arch
  box(2.24, 0.2, 4.35, '#4b3626', 0, 0.78, -0.98),
  box(0.14, 1.25, 4.35, bedColor, -1.06, 1.48, -0.98),
  box(0.14, 1.25, 4.35, bedColor, 1.06, 1.48, -0.98),
  box(2.24, 1.25, 0.14, bedColor, 0, 1.48, -3.08),
  box(2.24, 1.45, 0.14, bedColor, 0, 1.58, 1.12),
  // Decorative side stripe + tarp cover
  box(2.28, 0.14, 4.3, '#e0a938', 0, 1.52, -0.98),
  box(2.16, 0.42, 4.2, '#415b4b', 0, 2.28, -0.98),
  // Front axle + dual rear axles
  ...wheels(0.48, 1.02, 2.15),
  ...wheels(0.48, 1.02, -1.25, -2.25),
  ...lights(0.76, 0.88, 3.25, -3.16),
];

const partsByType: Array<THREE.BufferGeometry[]> = [
  [wheel(0.34, 0, 0.7, 0.14), wheel(0.34, 0, -0.7, 0.14), box(0.3, 0.35, 1.1, '#981a19', 0, 0.65), box(0.34, 0.25, 0.45, '#c0c0c0', 0, 0.9, 0.25), box(0.8, 0.06, 0.06, '#333333', 0, 1.15, 0.55), ...rider(1.3, -0.2)],
  cycle('#216ba4', true),
  car('#c9ccd1'),
  car('#ece9df', true),
  [box(1.5, 1.4, 2.4, '#16844d', 0, 1.15, -0.4), box(1.25, 0.62, 1.85, GLASS, 0, 1.42, -0.4), box(1.6, 0.12, 2.6, '#f2eee2', 0, 1.92, -0.4), box(1.1, 1, 0.8, '#17864d', 0, 0.95, 1.2), box(0.9, 0.45, 0.06, GLASS, 0, 1.2, 1.62), wheel(0.3, 0, 1.4), ...wheels(0.3, 0.75, -1.1)],
  bus('#e8e8e8', 4.8, 1.6),
  bus('#16834c', 7.2, 2.0),
  [box(1.8, 0.75, 3.9, '#526a42', 0, 0.85), box(1.7, 0.7, 2.3, '#526a42', 0, 1.55, -0.6), box(1.4, 0.38, 1.8, GLASS, 0, 1.6, -0.6), box(0.7, 0.7, 0.2, '#151515', 0, 1.1, -2.05), ...wheels(0.42, 0.92, 1.3, -1.3), ...lights(0.65, 0.95, 1.97, -1.97)],
  rickshaw('#17834c', '#d5a834'),
  truck('#d97a26', '#6e472b'),
];

export const trafficGeometries = partsByType.map((parts) => {
  // Cylinders and toruses are indexed while RoundedBoxGeometry is not. Three's
  // merge helper requires every input to agree, so normalize all parts first.
  const normalized = parts.map((part) => part.index ? part.toNonIndexed() : part.clone());
  const geometry = mergeGeometries(normalized, false);
  normalized.forEach((part, index) => {
    part.dispose();
    parts[index].dispose();
  });
  if (!geometry) throw new Error('Could not merge traffic model geometry');
  geometry.computeVertexNormals();
  return geometry;
});

