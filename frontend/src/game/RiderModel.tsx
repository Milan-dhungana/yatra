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
  const riderStyle = useGame((s) => s.riderStyle);
  const isHer = riderStyle === 'she';
  const jacketColor = isHer ? '#8a3430' : '#4e4b34';
  const hemColor = isHer ? '#642320' : '#3c3a28';
  const sleeveLowerColor = isHer ? '#3a2c2b' : '#3b3c40';
  const helmetColor = isHer ? '#f7efe3' : '#f2f3f5';
  const stripeColor = isHer ? '#c84b31' : '#21469c';
  const pantsColor = isHer ? '#2e3e58' : '#38547a';
  const leatherColor = '#252629';
  const trimColor = isHer ? '#e5b253' : '#c7b98c';

  const upperBody = useRef<THREE.Group>(null);
  const helmet = useRef<THREE.Group>(null);
  const torso = useMemo(() => new THREE.Vector3(0, 1.63, -0.04), []);

  useFrame(({ clock }, delta) => {
    const { bikeLean, wheelie, speed } = useGame.getState();
    const dt = Math.min(delta, 0.05);
    const speedFactor = Math.min(1, Math.abs(speed) / 45);
    const bob = Math.sin(clock.elapsedTime * (4 + speedFactor * 6)) * (0.008 + speedFactor * 0.01);
    if (upperBody.current) {
      upperBody.current.rotation.z = THREE.MathUtils.damp(upperBody.current.rotation.z, -bikeLean * 0.24, 7, dt);
      upperBody.current.rotation.x = THREE.MathUtils.damp(upperBody.current.rotation.x, speedFactor * 0.08 - wheelie * 0.06, 6, dt);
      upperBody.current.position.y = bob;
    }
    if (helmet.current) {
      helmet.current.position.y = 2.12 + bob * 0.6;
      helmet.current.rotation.z = THREE.MathUtils.damp(helmet.current.rotation.z, bikeLean * 0.08, 6, dt);
      helmet.current.rotation.x = THREE.MathUtils.damp(helmet.current.rotation.x, wheelie * 0.05, 5, dt);
    }
  });

  return <group position={[0, 0.1, 0]} scale={0.84}>
    <group ref={upperBody}>
      {/* Riding jacket */}
      <mesh position={torso} rotation={[0.25, 0, 0]} castShadow>
        <capsuleGeometry args={[isHer ? 0.27 : 0.3, 0.62, 5, 10]} />
        <meshStandardMaterial color={jacketColor} roughness={0.68} metalness={0.05} />
      </mesh>
      <mesh position={[0, 1.24, -0.04]} rotation={[0.2, 0, 0]} castShadow>
        <boxGeometry args={[isHer ? 0.5 : 0.55, 0.22, 0.48]} />
        <meshStandardMaterial color={hemColor} roughness={0.76} />
      </mesh>
      <mesh position={[0, 1.84, 0.08]} rotation={[0.35, 0, 0]} castShadow>
        <cylinderGeometry args={[0.14, 0.17, 0.16, 12]} />
        <meshStandardMaterial color={isHer ? '#e8b04c' : '#9c452d'} roughness={0.8} />
      </mesh>
      <mesh position={[0, 1.58, 0.238]} rotation={[0.25, 0, 0]}>
        <boxGeometry args={[0.025, 0.42, 0.012]} />
        <meshStandardMaterial color={trimColor} roughness={0.76} />
      </mesh>
      {[-1, 1].map((side) => (
        <group key={side}>
          <mesh position={[side * 0.245, 1.78, 0.025]} rotation={[0.1, 0, side * -0.12]} castShadow>
            <sphereGeometry args={[0.115, 12, 10]} />
            <meshStandardMaterial color={hemColor} roughness={0.72} />
          </mesh>
          <mesh position={[side * 0.255, 1.7, 0.128]} rotation={[0.2, 0, side * -0.1]}>
            <boxGeometry args={[0.018, 0.24, 0.012]} />
            <meshStandardMaterial color={trimColor} roughness={0.8} />
          </mesh>
        </group>
      ))}
      {isHer && (
        <mesh position={[0, 1.72, -0.28]} rotation={[0.45, 0, 0]} castShadow>
          <capsuleGeometry args={[0.07, 0.26, 4, 8]} />
          <meshStandardMaterial color="#1d1816" roughness={0.78} />
        </mesh>
      )}
      {limb([-0.24, 1.83, 0.02], [-0.34, 1.46, 0.31], jacketColor)}
      {limb([-0.34, 1.46, 0.31], [-0.4, 1.08, 0.61], sleeveLowerColor)}
      {limb([0.24, 1.83, 0.02], [0.34, 1.46, 0.31], jacketColor)}
      {limb([0.34, 1.46, 0.31], [0.4, 1.08, 0.61], sleeveLowerColor)}
      {/* Riding gloves */}
      <mesh position={[-0.4, 1.08, 0.61]}><sphereGeometry args={[0.09, 12, 10]} /><meshStandardMaterial color={leatherColor} roughness={0.68} /></mesh>
      <mesh position={[0.4, 1.08, 0.61]}><sphereGeometry args={[0.09, 12, 10]} /><meshStandardMaterial color={leatherColor} roughness={0.68} /></mesh>
      {/* Dual-sport helmet with accent stripe & dark reflective visor */}
      <group ref={helmet} position={[0, 2.12, 0.15]}>
        <mesh castShadow><sphereGeometry args={[0.3, 28, 20]} /><meshStandardMaterial color={helmetColor} roughness={0.22} metalness={0.08} /></mesh>
        <mesh position={[0, 0.275, -0.015]}>
          <boxGeometry args={[0.075, 0.018, 0.34]} />
          <meshStandardMaterial color={stripeColor} roughness={0.36} />
        </mesh>
        <mesh position={[0, -0.14, 0.16]} castShadow>
          <boxGeometry args={[0.27, 0.11, 0.14]} />
          <meshStandardMaterial color={helmetColor} roughness={0.27} />
        </mesh>
        <mesh position={[0, -0.045, 0.248]} scale={[1, 0.65, 0.24]}>
          <sphereGeometry args={[0.25, 24, 14]} />
          <meshStandardMaterial color="#18252d" metalness={0.45} roughness={0.2} />
        </mesh>
        <mesh position={[0, 0.25, 0.015]}>
          <boxGeometry args={[0.11, 0.025, 0.25]} />
          <meshStandardMaterial color="#d7dce0" roughness={0.4} metalness={0.18} />
        </mesh>
      </group>
    </group>
    {/* Jeans & leather riding boots */}
    <mesh position={[-0.18, 0.77, -0.03]} rotation={[0.42, 0, 0.16]} castShadow>
      <capsuleGeometry args={[0.16, 0.66, 4, 8]} />
      <meshStandardMaterial color={pantsColor} roughness={0.88} />
    </mesh>
    <mesh position={[0.18, 0.77, -0.03]} rotation={[0.42, 0, -0.16]} castShadow>
      <capsuleGeometry args={[0.16, 0.66, 4, 8]} />
      <meshStandardMaterial color={pantsColor} roughness={0.88} />
    </mesh>
    <mesh position={[-0.24, 0.42, 0.12]} castShadow><boxGeometry args={[0.17, 0.15, 0.28]} /><meshStandardMaterial color="#3b281c" roughness={0.78} /></mesh>
    <mesh position={[0.24, 0.42, 0.12]} castShadow><boxGeometry args={[0.17, 0.15, 0.28]} /><meshStandardMaterial color="#3b281c" roughness={0.78} /></mesh>
  </group>;
}
