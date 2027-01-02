import { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import { useYatraSpawn } from './yatraAssets';
import { createKathmanduPbrSet, type PbrTextureSet } from './kathmanduTextures';
import { createCarvedWoodLatticeTexture, createPrayerFlagTexture } from './nepaliArtwork';

// Realistic temple models placed at real OpenStreetMap landmark coordinates.
// Procedural fallback temples share our seamless Kathmandu PBR brick, plaster,
// cobblestone, and clay roof tile sets (with normal + roughness maps).
export type TempleLandmark = { id: number; name: string; kind: string; lon: number; lat: number; building?: string };

const GOLD = '#d4a342';
const DARKWOOD = '#4a2c1c';
const BRICK = '#b46b50';
const WHITE = '#eae2d0';

function useTemplePbr() {
  const [, setTick] = useState(0);
  const bump = () => setTick((t) => t + 1);
  const sets = useMemo(() => {
    const brick = createKathmanduPbrSet('newari_brick.webp', 'brick', { repeatX: 1.4, repeatY: 1.2, normalStrength: 2.0, roughMin: 0.72, roughMax: 0.96, invertRoughness: true }, bump);
    const roof = createKathmanduPbrSet('clay_roof_tiles.webp', 'roof', { repeatX: 2.2, repeatY: 1.8, normalStrength: 2.3, roughMin: 0.66, roughMax: 0.92, invertRoughness: true }, bump);
    const stone = createKathmanduPbrSet('plaza_cobblestone.webp', 'cobble', { repeatX: 1.6, repeatY: 1.6, normalStrength: 2.0, roughMin: 0.68, roughMax: 0.95, invertRoughness: true }, bump);
    const plaster = createKathmanduPbrSet('weathered_plaster.webp', 'plaster', { repeatX: 1.2, repeatY: 1.2, normalStrength: 1.4, roughMin: 0.78, roughMax: 0.97, invertRoughness: true }, bump);
    return { brick, roof, stone, plaster };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => () => {
    sets.brick.dispose();
    sets.roof.dispose();
    sets.stone.dispose();
    sets.plaster.dispose();
  }, [sets]);
  return sets;
}

type TempleMats = { brick: PbrTextureSet; roof: PbrTextureSet; stone: PbrTextureSet; plaster: PbrTextureSet };

function Finial({ y }: { y: number }) {
  return (
    <group position={[0, y, 0]}>
      <mesh position={[0, 0.18, 0]}><cylinderGeometry args={[0.05, 0.07, 0.36, 6]} /><meshStandardMaterial color={GOLD} metalness={0.6} roughness={0.35} /></mesh>
      <mesh position={[0, 0.5, 0]}><sphereGeometry args={[0.13, 8, 6]} /><meshStandardMaterial color={GOLD} metalness={0.6} roughness={0.35} /></mesh>
      <mesh position={[0, 0.72, 0]}><coneGeometry args={[0.09, 0.3, 6]} /><meshStandardMaterial color={GOLD} metalness={0.6} roughness={0.35} /></mesh>
    </group>
  );
}

export function PagodaTemple({ pbr }: { pbr?: TempleMats }) {
  return (
    <group>
      {[0, 1, 2].map((s) => (
        <mesh key={s} position={[0, 0.3 + s * 0.62, 0]} castShadow receiveShadow>
          <boxGeometry args={[6.4 - s * 0.5, 0.6, 6.4 - s * 0.5]} />
          <meshStandardMaterial map={pbr?.stone.map} normalMap={pbr?.stone.normalMap} roughnessMap={pbr?.stone.roughnessMap} color={s === 0 ? '#9c8f7a' : '#8d806b'} roughness={1} />
        </mesh>
      ))}
      <mesh position={[0, 3.1, 0]} castShadow receiveShadow><boxGeometry args={[4.4, 2.4, 4.4]} /><meshStandardMaterial map={pbr?.brick.map} normalMap={pbr?.brick.normalMap} roughnessMap={pbr?.brick.roughnessMap} color={BRICK} roughness={1} /></mesh>
      <mesh position={[0, 3.1, 2.24]}><boxGeometry args={[1.1, 1.7, 0.08]} /><meshStandardMaterial color={DARKWOOD} roughness={0.82} /></mesh>
      {[0, 1, 2].map((t) => (
        <group key={t} position={[0, 4.35 + t * 1.45, 0]}>
          <mesh position={[0, 0.55, 0]} rotation={[0, Math.PI / 4, 0]} castShadow receiveShadow>
            <coneGeometry args={[3.9 - t * 0.75, 1.1, 4]} />
            <meshStandardMaterial map={pbr?.roof.map} normalMap={pbr?.roof.normalMap} roughnessMap={pbr?.roof.roughnessMap} color={t === 0 ? '#9e543e' : '#b26148'} roughness={1} />
          </mesh>
          {t < 2 && <mesh position={[0, 1.15, 0]} castShadow receiveShadow><boxGeometry args={[2.6 - t * 0.6, 0.55, 2.6 - t * 0.6]} /><meshStandardMaterial map={pbr?.brick.map} normalMap={pbr?.brick.normalMap} roughnessMap={pbr?.brick.roughnessMap} color={BRICK} roughness={1} /></mesh>}
        </group>
      ))}
      <Finial y={8.1} />
    </group>
  );
}

export function ShikharaTemple() {
  return (
    <group>
      <mesh position={[0, 0.45, 0]} castShadow><boxGeometry args={[6.8, 0.9, 6.8]} /><meshStandardMaterial color="#8a7a63" roughness={1} /></mesh>
      <mesh position={[0, 1.9, 0]} castShadow><boxGeometry args={[5.2, 2.0, 5.2]} /><meshStandardMaterial color={BRICK} roughness={0.95} /></mesh>
      <mesh position={[0, 1.9, 2.64]}><boxGeometry args={[1.1, 1.6, 0.08]} /><meshStandardMaterial color={DARKWOOD} roughness={0.9} /></mesh>
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <mesh key={i} position={[0, 3.25 + i * 0.78, 0]} castShadow>
          <boxGeometry args={[4.4 - i * 0.55, 0.8, 4.4 - i * 0.55]} />
          <meshStandardMaterial color={i % 2 ? '#a86648' : '#96543a'} roughness={0.95} />
        </mesh>
      ))}
      <mesh position={[0, 8.15, 0]} castShadow><coneGeometry args={[0.85, 1.1, 6]} /><meshStandardMaterial color="#7c4a34" roughness={0.9} /></mesh>
      <Finial y={8.65} />
    </group>
  );
}

export function StupaModel() {
  const flagColors = ['#3a6fd8', '#e8e8e8', '#d03a3a', '#3a9e4f', '#e8c33a'];
  const flagTextures = useMemo(() => flagColors.map((c) => createPrayerFlagTexture(c)), []);
  useEffect(() => () => { flagTextures.forEach((t) => t.dispose()); }, [flagTextures]);
  return (
    <group>
      {[0, 1, 2].map((s) => (
        <mesh key={s} position={[0, 0.35 + s * 0.7, 0]} castShadow>
          <boxGeometry args={[7 - s * 1.1, 0.7, 7 - s * 1.1]} />
          <meshStandardMaterial color={s === 0 ? '#9c8f76' : '#a99a80'} roughness={1} />
        </mesh>
      ))}
      <mesh position={[0, 2.9, 0]} scale={[1, 0.82, 1]} castShadow><sphereGeometry args={[2.5, 14, 10]} /><meshStandardMaterial color={WHITE} roughness={0.85} /></mesh>
      {/* Eyes of Buddha on the harmika front */}
      <mesh position={[0, 4.55, 1.06]}><boxGeometry args={[1.5, 0.85, 0.1]} /><meshStandardMaterial color={GOLD} metalness={0.4} roughness={0.5} /></mesh>
      <mesh position={[0, 5.15, 0]}><boxGeometry args={[1.3, 0.7, 1.3]} /><meshStandardMaterial color="#b08a4a" roughness={0.8} /></mesh>
      <mesh position={[0, 5.95, 0]}><coneGeometry args={[0.7, 1.5, 8]} /><meshStandardMaterial color={GOLD} metalness={0.55} roughness={0.35} /></mesh>
      <Finial y={6.65} />
      {/* Prayer-flag strings from spire to base corners */}
      {[0, 1, 2, 3].map((corner) => {
        const a = (corner * Math.PI) / 2 + Math.PI / 4;
        const ex = Math.cos(a) * 4.6, ez = Math.sin(a) * 4.6;
        return (
          <group key={corner}>
            {Array.from({ length: 7 }, (_, i) => {
              const t = (i + 1) / 8;
              const sag = Math.sin(t * Math.PI) * 1.1;
              return (
                <mesh key={i} position={[ex * t, 6.6 - t * 4.9 - sag, ez * t]} rotation={[0, -a + Math.PI / 2, 0.25]}>
                  <planeGeometry args={[0.55, 0.42]} />
                  <meshStandardMaterial map={flagTextures[(i + corner) % 5]} side={THREE.DoubleSide} roughness={0.9} />
                </mesh>
              );
            })}
          </group>
        );
      })}
    </group>
  );
}

// The Durbar Square pagoda: Taleju Temple (five-tiered pagoda, ~24 m) at its
// real OSM coordinates. Placed by BasantapurWorld; the underlying footprint
// building is suppressed there so this model replaces it (collision retained).
export function DurbarPagoda({ x, z, groundY }: { x: number; z: number; groundY: (x: number, z: number) => number }) {
  const pbr = useTemplePbr();
  const latticeTex = useMemo(createCarvedWoodLatticeTexture, []);
  useEffect(() => () => latticeTex.dispose(), [latticeTex]);
  const tiers = [0, 1, 2, 3, 4];
  return (
    <group position={[x, groundY(x, z), z]} rotation={[0, 1.9, 0]}>
      {/* stepped plinth + front steps */}
      {[0, 1, 2].map((s) => (
        <mesh key={s} position={[0, 0.4 + s * 0.8, 0]} castShadow receiveShadow>
          <boxGeometry args={[19 - s * 2, 0.8, 19 - s * 2]} />
          <meshStandardMaterial map={pbr.stone.map} normalMap={pbr.stone.normalMap} roughnessMap={pbr.stone.roughnessMap} color={s === 0 ? '#9c8f78' : '#aa9c82'} roughness={1} />
        </mesh>
      ))}
      {[0, 1, 2].map((s) => (
        <mesh key={s} position={[0, 0.25 + s * 0.75, 9.6 - s * 0.9]} castShadow receiveShadow>
          <boxGeometry args={[3.2, 0.5, 1.1]} />
          <meshStandardMaterial map={pbr.stone.map} normalMap={pbr.stone.normalMap} roughnessMap={pbr.stone.roughnessMap} color="#b2a288" roughness={1} />
        </mesh>
      ))}
      {/* stacked bodies + roofs */}
      {tiers.map((t) => {
        const bodyW = 11.5 - t * 1.7;
        const bodyY = 3.4 + t * 3.55;
        const roofR = 10.2 - t * 1.55;
        return (
          <group key={t}>
            <mesh position={[0, bodyY, 0]} castShadow receiveShadow>
              <boxGeometry args={[bodyW, 2.5, bodyW]} />
              <meshStandardMaterial map={pbr.brick.map} normalMap={pbr.brick.normalMap} roughnessMap={pbr.brick.roughnessMap} color={t % 2 ? '#c47558' : '#b2654a'} roughness={1} />
            </mesh>
            {/* carved San Jhya lattice window insets on the front face */}
            {[-0.28, 0, 0.28].map((fx, wi) => (
              <mesh key={wi} position={[fx * bodyW, bodyY + 0.15, bodyW / 2 + 0.04]}>
                <boxGeometry args={[bodyW * 0.16, 1.15, 0.08]} />
                <meshStandardMaterial map={latticeTex} roughness={0.78} />
              </mesh>
            ))}
            {/* wide overhanging tiled roof */}
            <mesh position={[0, bodyY + 2.15, 0]} rotation={[0, Math.PI / 4, 0]} castShadow receiveShadow>
              <coneGeometry args={[roofR, 1.7, 4]} />
              <meshStandardMaterial map={pbr.roof.map} normalMap={pbr.roof.normalMap} roughnessMap={pbr.roof.roughnessMap} color="#9e543e" roughness={1} />
            </mesh>
            {t < 2 && [0, 1, 2, 3].map((c) => {
              const a = (c * Math.PI) / 2 + Math.PI / 4;
              return (
                <mesh key={c} position={[Math.cos(a) * roofR * 0.98, bodyY + 2.75, Math.sin(a) * roofR * 0.98]} rotation={[0, -a, 0.5]}>
                  <coneGeometry args={[0.32, 1.15, 5]} />
                  <meshStandardMaterial color="#6e3a26" roughness={0.9} />
                </mesh>
              );
            })}
          </group>
        );
      })}
      {/* Stone guardian lions (singha) flanking the main temple stairs */}
      {[-2.3, 2.3].map((lx) => (
        <group key={lx} position={[lx, 0, 10.6]}>
          <mesh position={[0, 0.45, 0]} castShadow><boxGeometry args={[1.25, 0.9, 1.55]} /><meshStandardMaterial color="#8f816a" roughness={0.95} /></mesh>
          <mesh position={[0, 1.25, 0]} castShadow><boxGeometry args={[0.85, 0.85, 1.05]} /><meshStandardMaterial color="#9e8e74" roughness={0.92} /></mesh>
          <mesh position={[0, 1.85, 0.28]} castShadow><sphereGeometry args={[0.42, 10, 8]} /><meshStandardMaterial color="#a8987d" roughness={0.9} /></mesh>
          <mesh position={[0, 1.55, 0.35]}><boxGeometry args={[0.72, 0.45, 0.4]} /><meshStandardMaterial color="#7e6f58" roughness={0.96} /></mesh>
        </group>
      ))}
      {/* eave struts under the lowest roof */}
      {Array.from({ length: 9 }, (_, i) => (
        <mesh key={i} position={[-4.4 + i * 1.1, 5.15, 5.85]} rotation={[0.5, 0, 0]}>
          <boxGeometry args={[0.16, 1.1, 0.16]} />
          <meshStandardMaterial color="#4a2c1a" roughness={0.9} />
        </mesh>
      ))}
      {/* hanging bell under the front eave */}
      <mesh position={[0, 4.55, 5.6]}>
        <coneGeometry args={[0.42, 0.75, 10]} />
        <meshStandardMaterial color="#3a3a3c" metalness={0.7} roughness={0.45} />
      </mesh>
      {/* door */}
      <mesh position={[0, 4.3, 5.79]}>
        <boxGeometry args={[1.7, 2.5, 0.1]} />
        <meshStandardMaterial color="#2e1a0e" roughness={0.9} />
      </mesh>
      {/* gold finial */}
      <group position={[0, 21.6, 0]}>
        <mesh position={[0, 0.5, 0]}><cylinderGeometry args={[0.09, 0.16, 1.6, 8]} /><meshStandardMaterial color={GOLD} metalness={0.65} roughness={0.3} /></mesh>
        <mesh position={[0, 1.05, 0]}><coneGeometry args={[0.85, 0.5, 10]} /><meshStandardMaterial color={GOLD} metalness={0.65} roughness={0.3} /></mesh>
        <mesh position={[0, 1.55, 0]}><sphereGeometry args={[0.22, 10, 8]} /><meshStandardMaterial color={GOLD} metalness={0.65} roughness={0.3} /></mesh>
        <mesh position={[0, 2.05, 0]}><coneGeometry args={[0.13, 0.65, 8]} /><meshStandardMaterial color={GOLD} metalness={0.65} roughness={0.3} /></mesh>
      </group>
    </group>
  );
}

function YatraLandmarkModel({ name, scale = 1, fallback }: { name: string; scale?: number; fallback: React.ReactNode }) {
  const inst = useYatraSpawn(name, { castShadow: true });
  if (!inst) return <>{fallback}</>;
  // Scale only the GLB: procedural fallbacks already have their own real-world size.
  return <primitive object={inst.object} scale={scale} />;
}

// Kathmandu Valley GLB pack landmarks mapped from real OSM landmark names.
// Models are metric (metres, +Z front, ground pivot at y=0) and use a single
// cached loader through yatraAssets.ts. Scales stay near 1 so shrines placed at
// OSM point coordinates don't engulf adjacent buildings.
function landmarkAsset(lm: TempleLandmark): { name: string; scale: number } | null {
  const n = lm.name.toLowerCase();
  const id = Math.abs(lm.id);
  const vary = 0.9 + (id % 5) * 0.05;
  if (/dhunge|hiti|spout|stone tap/.test(n)) return { name: 'nepal_light_dhunge_dhara', scale: vary };
  if (/mane|mani|prayer wheel/.test(n)) return { name: 'mani_prayer_wheel_wall', scale: vary };
  if (/ganesh|ganesha/.test(n)) return { name: 'ganesh_street_shrine', scale: 1.05 * vary };
  if (/machhindranath|chariot|rath/.test(n)) return { name: 'chariot_wheel_machhindranath', scale: vary };
  if (/garuda/.test(n)) return { name: 'garuda_pillar', scale: vary };
  if (/torana/.test(n)) return { name: 'gilded_torana_shrine', scale: vary };
  if (/nandi|bull/.test(n)) return { name: 'roadside_shrine_nandi', scale: vary };
  if (/bell|ghanta/.test(n)) return { name: id % 2 ? 'temple_bell_stone_pillars' : 'temple_bell_brick_arch', scale: vary };
  if (/chaitya/.test(n)) return { name: 'stone_chaitya', scale: 1.05 * vary };
  if (/chorten/.test(n)) return { name: 'votive_chorten', scale: vary };
  if (/stupa/.test(n)) return { name: 'nepal_light_buddhist_stupa', scale: 0.95 * vary };
  if (/pati|sattal|resthouse|rest house|shelter/.test(n)) {
    return { name: id % 2 ? 'pati_resthouse' : 'sattal_2storey_shelter', scale: 0.85 * vary };
  }
  if (/bahal|bihar|vihara|monastery/.test(n)) return { name: 'nepal_light_bahal_monastery', scale: vary };
  if (/chautari|pipal|peepal/.test(n)) return { name: 'pipal_chautara_shrine', scale: vary };
  if (/temple|mandir|pagoda|shrine|mahadev|krishna|durbar|devi|bhairav/.test(n)) {
    return { name: 'nepal_light_pagoda_temple', scale: 0.9 * vary };
  }
  const pick = ['pagoda_temple_shrine_2tier', 'stone_chaitya', 'votive_chorten', 'ganesh_street_shrine', 'mani_prayer_wheel_wall', 'gilded_torana_shrine', 'stone_pillar_gilded_finial'];
  return { name: pick[id % pick.length], scale: vary };
}

export function DharaharaTower({ x, z, groundY }: { x: number; z: number; groundY: (x: number, z: number) => number }) {
  const inst = useYatraSpawn('dharahara_tower', { castShadow: true });
  const y = groundY(x, z);
  return (
    <group position={[x, y, z]}>
      {inst ? (
        // Dharahara landmark GLB scaled toward the rebuilt tower silhouette.
        <primitive object={inst.object} scale={2.2} />
      ) : (
        <mesh position={[0, 24, 0]} castShadow>
          <cylinderGeometry args={[3.2, 4.4, 48, 12]} />
          <meshStandardMaterial color="#ece5d5" roughness={0.8} />
        </mesh>
      )}
    </group>
  );
}

export default function Temples({ landmarks, focus, toLocal, groundY, limit = 4 }: {
  landmarks: TempleLandmark[];
  focus: { x: number; z: number };
  toLocal: (lon: number, lat: number) => [number, number];
  groundY: (x: number, z: number) => number;
  limit?: number;
}) {
  const pbr = useTemplePbr();
  const placed = useMemo(() => {
    const religious = landmarks.filter(
      (lm) =>
        !lm.building &&
        (lm.kind === 'place_of_worship' ||
          /temple|stupa|mandir|bahal|bihar|monument|dhunge|hiti|spout/i.test(lm.name)),
    );
    return religious
      .map((lm) => { const [x, z] = toLocal(lm.lon, lm.lat); return { lm, x, z, d: Math.hypot(x - focus.x, z - focus.z) }; })
      .filter((p) => p.d < 230)
      .sort((a, b) => a.d - b.d)
      .slice(0, limit);
  }, [landmarks, focus, toLocal, limit]);

  return (
    <group>
      {placed.map(({ lm, x, z }) => {
        const isStupa = /stupa/i.test(lm.name);
        const yaw = (Math.abs(lm.id) % 8) * (Math.PI / 4);
        const fallback = isStupa ? <StupaModel /> : (Math.abs(lm.id) % 2 === 0 ? <PagodaTemple pbr={pbr} /> : <ShikharaTemple />);
        const asset = landmarkAsset(lm);
        return (
          <group key={lm.id} position={[x, groundY(x, z), z]} rotation={[0, yaw, 0]}>
            {asset ? <YatraLandmarkModel name={asset.name} scale={asset.scale} fallback={fallback} /> : fallback}
          </group>
        );
      })}
    </group>
  );
}
