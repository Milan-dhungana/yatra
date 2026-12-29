import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useAnimations, useGLTF } from '@react-three/drei';
import { MathUtils, type AnimationAction, type Group, type Mesh, type MeshStandardMaterial } from 'three';
import { input } from './state';
import { useGame } from './state';
import RiderModel from './RiderModel';

export default function BikeModel({ includeRider = true, yOffset = -0.64 }: { includeRider?: boolean; yOffset?: number }) {
  const root = useRef<Group>(null);
  const rearLamp = useRef<Mesh>(null);
  const wheelAction = useRef<AnimationAction | null>(null);
  const suspension = useRef({ displacement: 0, velocity: 0 });
  const bikeLean = useGame((state) => state.bikeLean);
  const wheelie = useGame((state) => state.wheelie);
  const stoppie = useGame((state) => state.stoppie);
  const speed = useGame((state) => state.speed);
  const suspensionDisplacement = useGame((state) => state.suspensionDisplacement);
  const { scene, animations } = useGLTF('/assets/models/road-motorcycle.glb');
  const { actions } = useAnimations(animations, root);
  const bike = useMemo(() => scene.clone(true), [scene]);

  useEffect(() => {
    const available = Object.values(actions).filter((candidate): candidate is AnimationAction => candidate !== null);
    const action = available.find((candidate) => candidate.getClip().name === 'wheel-roll') ?? available[0];
    wheelAction.current = action ?? null;
    action?.reset().play();
    if (action) action.paused = true;
    return () => { action?.stop(); wheelAction.current = null; };
  }, [actions]);

  useFrame((_, delta) => {
    const action = wheelAction.current;
    if (action) {
      action.timeScale = Math.max(0.08, speed / 14);
      action.paused = speed < 0.25;
    }
    const front = bike.getObjectByName('wheel-front');
    const handlebars = bike.getObjectByName('handlebars');
    if (front) front.rotation.y = input.turn * 0.34;
    if (handlebars) handlebars.rotation.y = input.turn * 0.3;
    
    // Suspension update from physics state in BasantapurWorld
    if (front) {
      front.position.y = 0.31 + (suspensionDisplacement ?? suspension.current.displacement);
    }
    const rear = bike.getObjectByName('wheel-rear');
    if (rear) {
      rear.position.y = 0.31 + ((suspensionDisplacement ?? suspension.current.displacement) * 0.5);
    }
    
    // Brake light intensity
    if (rearLamp.current) (rearLamp.current.material as MeshStandardMaterial).emissiveIntensity = input.brake ? 1.8 : 0.25;
    
    // Bike lean from physics
    if (root.current) root.current.rotation.z = MathUtils.damp(root.current.rotation.z, bikeLean * 0.24, 8, delta);
    
    // Wheel rotation based on speed (radius 0.32m)
    if (front) {
      front.rotation.z = (front.rotation.z + 10 * speed * delta) % (Math.PI * 2);
    }
    if (rear) {
      rear.rotation.z = (rear.rotation.z + 10 * speed * delta) % (Math.PI * 2);
    }
    
    // Wheelie/stunt animation
    // Wheelie: rotate bike backwards (nose up)
    if (root.current) {
      root.current.rotation.x = MathUtils.damp(root.current.rotation.x, -wheelie * 0.15, 6, delta);
      // Stoppie: lift front end (nose up from braking)
      root.current.rotation.z = MathUtils.damp(root.current.rotation.z, stoppie * 0.1, 6, delta);
    }
  });

  // Create mirror group for given side
  const createMirror = (side: number) => (
    <group position={[side * -0.25, 0.8, side * 0.75]} rotation={[0, 0, side * 0.2]}>
      <boxGeometry args={[0.03, 0.04, 0.08]} />
      <meshStandardMaterial color="#555555" />
    </group>
  );

  // Exhaust mesh
  const exhaust = (
    <group position={[0.15, 0.4, -0.9]} rotation={[0, 0, -0.3]}>
      <cylinderGeometry args={[0.1, 0.15, 0.4, 8]} />
      <meshStandardMaterial color="#3a3a3a" metalness={0.7} roughness={0.4} />
    </group>
  );

  return (
    <group ref={root} position={[0, yOffset, 0]} rotation={[-wheelie * 0.2, 0, 0]}>
      <primitive object={bike} />
      
      // Detailed wheel components with tyres
      {[-1, 1].map((side) => (
        <group key={side} position={[side * 0.32, 0.58, -0.48]} rotation={[0.2, 0, side * 0.32]}>
          {/* Tyre */}
          <mesh position={[side * 0.07, 0.16, 0]} rotation={[0, 0, side * -0.36]}>
            <torusGeometry args={[0.025, 0.08, 16, 24]} />
            <meshStandardMaterial color="#555555" metalness={0.9} roughness={0.3} />
          </mesh>
          {/* Wheel rim */}
          <mesh position={[side * 0.14, 0.32, 0]} rotation={[0.2, 0, side * 0.12]}>
            <torusGeometry args={[0.11, 0.04, 16, 24]} />
            <meshStandardMaterial color="#3a3a3a" metalness={0.8} roughness={0.3} />
          </mesh>
          {/* Wheel central hub */}
          <mesh position={[side * 0.14, 0.32, 0.075]} rotation={[0.2, 0, side * 0.12]}>
            <circleGeometry args={[0.071, 12]} />
            <meshStandardMaterial color="#829598" metalness={0.72} roughness={0.2} />
          </mesh>
          {/* Mirror mount base */}
          <boxGeometry args={[0.03, 0.04, 0.08]} />
          <meshStandardMaterial color="#555555" />
          {/* Mirror glass */}
          {createMirror(side)}
        </group>
      ))}
      
      <mesh position={[0.31, 0.58, -0.48]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[0.075, 0.09, 0.68, 10]} />
        <meshStandardMaterial color="#8e9694" metalness={0.78} roughness={0.32} />
      </mesh>
      
      // Exhaust detail
      {exhaust}
      
      {includeRider && <RiderModel />}
      <mesh ref={rearLamp} position={[0, 1.03, -1.02]}>
        <boxGeometry args={[0.18, 0.1, 0.06]} />
        <meshStandardMaterial color="#e03128" emissive="#f20c08" emissiveIntensity={0.25} />
      </mesh>
    </group>
  );
}

useGLTF.preload('/assets/models/road-motorcycle.glb');
