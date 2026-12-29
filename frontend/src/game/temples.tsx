import { useMemo } from 'react';
import * as THREE from 'three';

// Low-poly temple models built procedurally (own geometry, no licensed assets
// needed) and placed at real OpenStreetMap landmark coordinates. Used for
// point landmarks that have no building footprint in the chunk data;
// footprint buildings get the scaled roof treatment in BasantapurWorld.
export type TempleLandmark = { id: number; name: string; kind: string; lon: number; lat: number; building?: string };

const GOLD = '#c9973f';
const DARKWOOD = '#4a2c1c';
const BRICK = '#9a5a40';
const WHITE = '#e8e0cc';

function Finial({ y }: { y: number }) {
  return (
    <group position={[0, y, 0]}>
      <mesh position={[0, 0.18, 0]}><cylinderGeometry args={[0.05, 0.07, 0.36, 6]} /><meshStandardMaterial color={GOLD} metalness={0.6} roughness={0.35} /></mesh>
      <mesh position={[0, 0.5, 0]}><sphereGeometry args={[0.13, 8, 6]} /><meshStandardMaterial color={GOLD} metalness={0.6} roughness={0.35} /></mesh>
      <mesh position={[0, 0.72, 0]}><coneGeometry args={[0.09, 0.3, 6]} /><meshStandardMaterial color={GOLD} metalness={0.6} roughness={0.35} /></mesh>
    </group>
  );
}

export function PagodaTemple() {
  return (
    <group>
      {[0, 1, 2].map((s) => (
        <mesh key={s} position={[0, 0.3 + s * 0.62, 0]} castShadow>
          <boxGeometry args={[6.4 - s * 0.5, 0.6, 6.4 - s * 0.5]} />
          <meshStandardMaterial color={s === 0 ? '#8a7a63' : '#7a6a54'} roughness={1} />
        </mesh>
      ))}
      <mesh position={[0, 3.1, 0]} castShadow><boxGeometry args={[4.4, 2.4, 4.4]} /><meshStandardMaterial color={BRICK} roughness={0.95} /></mesh>
      <mesh position={[0, 3.1, 2.24]}><boxGeometry args={[1.1, 1.7, 0.08]} /><meshStandardMaterial color={DARKWOOD} roughness={0.9} /></mesh>
      {[0, 1, 2].map((t) => (
        <group key={t} position={[0, 4.35 + t * 1.45, 0]}>
          <mesh position={[0, 0.55, 0]} rotation={[0, Math.PI / 4, 0]} castShadow>
            <coneGeometry args={[3.9 - t * 0.75, 1.1, 4]} />
            <meshStandardMaterial color={t === 0 ? '#5b2b20' : '#6e3524'} roughness={0.9} flatShading />
          </mesh>
          {t < 2 && <mesh position={[0, 1.15, 0]}><boxGeometry args={[2.6 - t * 0.6, 0.55, 2.6 - t * 0.6]} /><meshStandardMaterial color={BRICK} roughness={0.95} /></mesh>}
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
                  <meshStandardMaterial color={flagColors[(i + corner) % 5]} side={THREE.DoubleSide} roughness={0.9} />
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
  const tiers = [0, 1, 2, 3, 4];
  return (
    <group position={[x, groundY(x, z), z]} rotation={[0, 1.9, 0]}>
      {/* stepped plinth + front steps */}
      {[0, 1, 2].map((s) => (
        <mesh key={s} position={[0, 0.4 + s * 0.8, 0]} castShadow>
          <boxGeometry args={[19 - s * 2, 0.8, 19 - s * 2]} />
          <meshStandardMaterial color={s === 0 ? '#8a7a63' : '#97876c'} roughness={1} />
        </mesh>
      ))}
      {[0, 1, 2].map((s) => (
        <mesh key={s} position={[0, 0.25 + s * 0.75, 9.6 - s * 0.9]} castShadow>
          <boxGeometry args={[3.2, 0.5, 1.1]} />
          <meshStandardMaterial color="#a08e72" roughness={1} />
        </mesh>
      ))}
      {/* stacked bodies + roofs */}
      {tiers.map((t) => {
        const bodyW = 11.5 - t * 1.7;
        const bodyY = 3.4 + t * 3.55;
        const roofR = 10.2 - t * 1.55;
        return (
          <group key={t}>
            <mesh position={[0, bodyY, 0]} castShadow>
              <boxGeometry args={[bodyW, 2.5, bodyW]} />
              <meshStandardMaterial color={t % 2 ? '#a55f42' : '#9a563c'} roughness={0.95} />
            </mesh>
            {/* carved dark window insets on the front face */}
            {[-0.28, 0, 0.28].map((fx, wi) => (
              <mesh key={wi} position={[fx * bodyW, bodyY + 0.15, bodyW / 2 + 0.04]}>
                <boxGeometry args={[bodyW * 0.16, 1.15, 0.08]} />
                <meshStandardMaterial color="#2c1a10" roughness={0.9} />
              </mesh>
            ))}
            {/* wide overhanging tiled roof */}
            <mesh position={[0, bodyY + 2.15, 0]} rotation={[0, Math.PI / 4, 0]} castShadow>
              <coneGeometry args={[roofR, 1.7, 4]} />
              <meshStandardMaterial color="#55301f" roughness={0.92} flatShading />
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

export default function Temples({ landmarks, focus, toLocal, groundY, limit = 4 }: {
  landmarks: TempleLandmark[];
  focus: { x: number; z: number };
  toLocal: (lon: number, lat: number) => [number, number];
  groundY: (x: number, z: number) => number;
  limit?: number;
}) {
  const placed = useMemo(() => {
    const religious = landmarks.filter((lm) => !lm.building && (lm.kind === 'place_of_worship' || /temple|stupa|mandir|bahal|bihar|monument/i.test(lm.name)));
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
        const scale = 0.85 + ((Math.abs(lm.id) % 5) * 0.14);
        const yaw = (Math.abs(lm.id) % 8) * (Math.PI / 4);
        return (
          <group key={lm.id} position={[x, groundY(x, z), z]} rotation={[0, yaw, 0]} scale={scale}>
            {isStupa ? <StupaModel /> : (Math.abs(lm.id) % 2 === 0 ? <PagodaTemple /> : <ShikharaTemple />)}
          </group>
        );
      })}
    </group>
  );
}
