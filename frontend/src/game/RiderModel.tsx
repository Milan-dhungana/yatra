import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useGame } from './state';

function limb(from: [number, number, number], to: [number, number, number], color: string) {
  const start = new THREE.Vector3(...from);
  const end = new THREE.Vector3(...to);
  const direction = end.clone().sub(start);
  const position = start.clone().add(end).multiplyScalar(0.5);
  const rotation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.clone().normalize());
  return <mesh position={position} quaternion={rotation} castShadow>
    <capsuleGeometry args={[0.11, Math.max(0.1, direction.length() - 0.18), 4, 8]} />
    <meshStandardMaterial color={color} roughness={0.88} />
  </mesh>;
}

export default function RiderModel() {
  const helmet = useRef<THREE.Group>(null);
  const bikeLean = useGame((state) => state.bikeLean);
  const wheelie = useGame((state) => state.wheelie);
  const torso = useMemo(() => new THREE.Vector3(0, 1.63, -0.04), []);

  useFrame(({ clock }, delta) => {
    if (!helmet.current) return;
    const bob = Math.sin(clock.elapsedTime * 7) * 0.012;
    helmet.current.position.y = 2.12 + bob;
    helmet.current.rotation.z = THREE.MathUtils.damp(helmet.current.rotation.z, -bikeLean * 0.2, 6, delta);
    helmet.current.rotation.x = THREE.MathUtils.damp(helmet.current.rotation.x, wheelie * 0.05, 5, delta);
  });

  return <group>
    <mesh position={torso} rotation={[0.25, 0, 0]} castShadow>
      <capsuleGeometry args={[0.3, 0.62, 5, 10]} />
      <meshStandardMaterial color="#47392e" roughness={0.91} />
    </mesh>
    <mesh position={[0, 1.24, -0.04]} rotation={[0.2, 0, 0]} castShadow>
      <boxGeometry args={[0.55, 0.22, 0.48]} />
      <meshStandardMaterial color="#70402f" roughness={0.86} />
    </mesh>
    {limb([-0.24, 1.83, 0.02], [-0.34, 1.46, 0.31], '#47392e')}
    {limb([-0.34, 1.46, 0.31], [-0.4, 1.08, 0.61], '#3c3028')}
    {limb([0.24, 1.83, 0.02], [0.34, 1.46, 0.31], '#47392e')}
    {limb([0.34, 1.46, 0.31], [0.4, 1.08, 0.61], '#3c3028')}
    <mesh position={[0, 2.12, 0.15]} castShadow>
      <sphereGeometry args={[0.29, 18, 14]} />
      <meshStandardMaterial color="#d5b990" roughness={0.65} />
    </mesh>
    <group ref={helmet} position={[0, 2.12, 0.15]}>
      <mesh castShadow><sphereGeometry args={[0.3, 18, 14]} /><meshStandardMaterial color="#8b3028" roughness={0.62} /></mesh>
      <mesh position={[0, -0.04, 0.24]}><boxGeometry args={[0.34, 0.1, 0.05]} /><meshStandardMaterial color="#202626" metalness={0.2} roughness={0.25} /></mesh>
    </group>
    <mesh position={[-0.18, 0.77, -0.03]} rotation={[0.42, 0, 0.16]} castShadow>
      <capsuleGeometry args={[0.16, 0.66, 4, 8]} />
      <meshStandardMaterial color="#26394b" roughness={0.87} />
    </mesh>
    <mesh position={[0.18, 0.77, -0.03]} rotation={[0.42, 0, -0.16]} castShadow>
      <capsuleGeometry args={[0.16, 0.66, 4, 8]} />
      <meshStandardMaterial color="#26394b" roughness={0.87} />
    </mesh>
  </group>;
}
