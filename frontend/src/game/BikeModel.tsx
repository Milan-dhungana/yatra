import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { MathUtils, type Group, type Mesh, type MeshStandardMaterial } from 'three';
import { input, useGame } from './state';
import RiderModel from './RiderModel';

export default function BikeModel({ includeRider = true, yOffset = 0 }: { includeRider?: boolean; yOffset?: number }) {
  const root = useRef<Group>(null);
  const rearLamp = useRef<Mesh>(null);
  const wheelAngle = useRef(0);
  const { scene } = useGLTF('/assets/models/road-motorcycle.glb');
  const bike = useMemo(() => {
    const cloned = scene.clone(true);
    const front = cloned.getObjectByName('wheel-front');
    const rear = cloned.getObjectByName('wheel-rear');
    if (front) front.rotation.order = 'YXZ';
    if (rear) rear.rotation.order = 'YXZ';
    return cloned;
  }, [scene]);

  const parts = useMemo(() => ({
    front: bike.getObjectByName('wheel-front'),
    rear: bike.getObjectByName('wheel-rear'),
    handlebars: bike.getObjectByName('handlebars'),
  }), [bike]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const state = useGame.getState();
    const speedMs = state.speed / 3.6; // store speed is km/h

    // Wheel rotation around axle (X axis), speed-dependent
    wheelAngle.current = (wheelAngle.current + (speedMs / 0.31) * dt) % (Math.PI * 2);

    const steer = input.turn * 0.32;
    if (parts.front) {
      parts.front.rotation.y = steer;
      parts.front.rotation.x = wheelAngle.current;
      parts.front.position.y = MathUtils.damp(parts.front.position.y, 0.31 + state.suspensionDisplacement * 0.45, 12, dt);
    }
    if (parts.rear) {
      parts.rear.rotation.x = wheelAngle.current;
      parts.rear.position.y = MathUtils.damp(parts.rear.position.y, 0.31 + state.suspensionDisplacement * 0.25, 12, dt);
    }
    if (parts.handlebars) {
      parts.handlebars.rotation.y = steer * 0.85;
    }

    if (rearLamp.current) {
      const braking = input.brake || input.forward < 0;
      (rearLamp.current.material as MeshStandardMaterial).emissiveIntensity = braking ? 2.2 : 0.25;
    }

    if (root.current) {
      // bikeLean > 0 = leaning left -> negative roll around local +Z (forward)
      const targetLeanZ = -state.bikeLean * 0.55;
      // Wheelie lifts front (+Z) via negative pitch around X; stoppie pitches nose down
      const targetPitchX = -state.wheelie * 0.42 + state.stoppie * 0.32;
      root.current.rotation.z = MathUtils.damp(root.current.rotation.z, targetLeanZ, 8, dt);
      root.current.rotation.x = MathUtils.damp(root.current.rotation.x, targetPitchX, 7, dt);
    }
  });

  return (
    <group ref={root} position={[0, yOffset, 0]}>
      <primitive object={bike} />
      {includeRider && <RiderModel />}
      <mesh ref={rearLamp} position={[0, 0.795, -1.04]}>
        <boxGeometry args={[0.16, 0.08, 0.05]} />
        <meshStandardMaterial color="#e03128" emissive="#f20c08" emissiveIntensity={0.25} />
      </mesh>
    </group>
  );
}

useGLTF.preload('/assets/models/road-motorcycle.glb');
