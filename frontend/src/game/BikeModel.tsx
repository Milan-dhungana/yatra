import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { Box3, CanvasTexture, Group, MathUtils, Mesh, SRGBColorSpace, type MeshStandardMaterial } from 'three';
import { input, useGame } from './state';
import RiderModel from './RiderModel';
import { BIKE_VARIANT_GLB, useYatraSpawn, type BikeVariant } from './yatraAssets';

function makeNepaliPlateTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 160;
  const g = c.getContext('2d')!;
  g.fillStyle = '#c12722';
  g.fillRect(0, 0, 256, 160);
  g.strokeStyle = '#f8f2eb';
  g.lineWidth = 8;
  g.strokeRect(8, 8, 240, 144);
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'bold 46px "Noto Sans Devanagari", Arial, sans-serif';
  g.fillText('बा ९९ प', 128, 56);
  g.font = 'bold 54px "Noto Sans Devanagari", Arial, sans-serif';
  g.fillText('८८४८', 128, 114);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

function NepaliPlate({ position }: { position: [number, number, number] }) {
  const tex = useMemo(makeNepaliPlateTexture, []);
  return (
    <mesh position={position} rotation={[0.18, Math.PI, 0]}>
      <boxGeometry args={[0.24, 0.15, 0.015]} />
      <meshStandardMaterial map={tex} roughness={0.38} metalness={0.12} />
    </mesh>
  );
}

function ClassicBike({ includeRider, yOffset }: { includeRider: boolean; yOffset: number }) {
  const root = useRef<Group>(null);
  const rearLamp = useRef<Mesh>(null);
  const wheelAngle = useRef(0);
  const { scene } = useGLTF('/assets/models/kathmandu-main-motorcycle.glb');
  const bike = useMemo(() => {
    const cloned = scene.clone(true);
    cloned.rotation.y = -Math.PI / 2;
    cloned.traverse((object) => {
      if (object instanceof Mesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
    return cloned;
  }, [scene]);
  const contactOffset = useMemo(() => {
    bike.updateMatrixWorld(true);
    const bounds = new Box3().setFromObject(bike);
    return Number.isFinite(bounds.min.y) ? 0.02 - bounds.min.y : 0;
  }, [bike]);

  const parts = useMemo(() => ({
    front: bike.getObjectByName('Wheel_Front'),
    rear: bike.getObjectByName('Wheel_Rear'),
    steering: bike.getObjectByName('Steering'),
  }), [bike]);
  const wheelSpin = useMemo(() => {
    const makePivot = (wheel: typeof parts.front) => {
      if (!(wheel instanceof Group)) return null;
      const pivot = new Group();
      for (const child of [...wheel.children]) pivot.add(child);
      wheel.add(pivot);
      return pivot;
    };
    return {
      front: makePivot(parts.front),
      rear: makePivot(parts.rear),
      frontRestY: parts.front?.position.y ?? 0,
      rearRestY: parts.rear?.position.y ?? 0,
    };
  }, [parts]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const state = useGame.getState();
    const speedMs = state.speed / 3.6;

    wheelAngle.current = (wheelAngle.current + (speedMs / 0.31) * dt) % (Math.PI * 2);

    const steer = input.turn * 0.32;
    if (wheelSpin.front) {
      wheelSpin.front.rotation.z = wheelAngle.current;
    }
    if (parts.front) {
      parts.front.position.y = MathUtils.damp(parts.front.position.y, wheelSpin.frontRestY + state.suspensionDisplacement * 0.45, 12, dt);
    }
    if (wheelSpin.rear) {
      wheelSpin.rear.rotation.z = wheelAngle.current;
    }
    if (parts.rear) {
      parts.rear.position.y = MathUtils.damp(parts.rear.position.y, wheelSpin.rearRestY + state.suspensionDisplacement * 0.25, 12, dt);
    }
    if (parts.steering) {
      parts.steering.rotation.y = steer * 0.85;
    }

    if (rearLamp.current) {
      const braking = input.brake || input.forward < 0;
      (rearLamp.current.material as MeshStandardMaterial).emissiveIntensity = braking ? 2.2 : 0.25;
    }

    if (root.current) {
      const targetLeanZ = -state.bikeLean * 0.55;
      const targetPitchX = -state.wheelie * 0.42 + state.stoppie * 0.32;
      root.current.rotation.z = MathUtils.damp(root.current.rotation.z, targetLeanZ, 8, dt);
      root.current.rotation.x = MathUtils.damp(root.current.rotation.x, targetPitchX, 7, dt);
    }
  });

  const carrying = useGame((s) => s.deliveryPhase === 'delivering');

  return (
    <group ref={root} position={[0, yOffset + contactOffset, 0]}>
      <primitive object={bike} />
      {includeRider && <RiderModel />}
      {carrying && (
        <group position={[0, 0.99, -0.82]}>
          <mesh castShadow><boxGeometry args={[0.46, 0.36, 0.38]} /><meshStandardMaterial color="#d8542e" roughness={0.6} /></mesh>
          <mesh position={[0, 0.21, 0]}><boxGeometry args={[0.5, 0.06, 0.42]} /><meshStandardMaterial color="#f2e8dc" roughness={0.6} /></mesh>
          <mesh position={[0, 0.04, 0.2]}><boxGeometry args={[0.3, 0.12, 0.02]} /><meshStandardMaterial color="#ffffff" roughness={0.5} /></mesh>
        </group>
      )}
      <mesh ref={rearLamp} position={[0, 0.78, -0.88]}>
        <boxGeometry args={[0.16, 0.08, 0.05]} />
        <meshStandardMaterial color="#e03128" emissive="#f20c08" emissiveIntensity={0.25} />
      </mesh>
      <NepaliPlate position={[0, 0.62, -0.92]} />
    </group>
  );
}

function YatraBike({ glbName, includeRider, yOffset }: { glbName: string; includeRider: boolean; yOffset: number }) {
  const root = useRef<Group>(null);
  const rearLamp = useRef<Mesh>(null);
  const instance = useYatraSpawn(glbName, { castShadow: true });
  const carrying = useGame((s) => s.deliveryPhase === 'delivering');

  const contactOffset = useMemo(() => {
    if (!instance) return 0;
    const bounds = new Box3().setFromObject(instance.object);
    return Number.isFinite(bounds.min.y) ? 0.02 - bounds.min.y : 0;
  }, [instance]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const state = useGame.getState();
    const speedMs = state.speed / 3.6;

    if (instance) {
      instance.update(dt, speedMs);
    }

    if (rearLamp.current) {
      const braking = input.brake || input.forward < 0;
      (rearLamp.current.material as MeshStandardMaterial).emissiveIntensity = braking ? 2.2 : 0.25;
    }

    if (root.current) {
      const targetLeanZ = -state.bikeLean * 0.52;
      const targetPitchX = -state.wheelie * 0.4 + state.stoppie * 0.3;
      root.current.rotation.z = MathUtils.damp(root.current.rotation.z, targetLeanZ, 8, dt);
      root.current.rotation.x = MathUtils.damp(root.current.rotation.x, targetPitchX, 7, dt);
    }
  });

  if (!instance) {
    return <ClassicBike includeRider yOffset={yOffset} />;
  }

  return (
    <group ref={root} position={[0, yOffset + contactOffset, 0]}>
      <primitive object={instance.object} />
      {includeRider && <RiderModel />}
      {carrying && (
        <group position={[0, 0.99, -0.82]}>
          <mesh castShadow><boxGeometry args={[0.46, 0.36, 0.38]} /><meshStandardMaterial color="#d8542e" roughness={0.6} /></mesh>
          <mesh position={[0, 0.21, 0]}><boxGeometry args={[0.5, 0.06, 0.42]} /><meshStandardMaterial color="#f2e8dc" roughness={0.6} /></mesh>
        </group>
      )}
      <mesh ref={rearLamp} position={[0, 0.78, -0.98]}>
        <boxGeometry args={[0.16, 0.08, 0.05]} />
        <meshStandardMaterial color="#e03128" emissive="#f20c08" emissiveIntensity={0.25} />
      </mesh>
    </group>
  );
}

export default function BikeModel({
  includeRider = true,
  yOffset = 0,
  variant,
}: {
  includeRider?: boolean;
  yOffset?: number;
  variant?: BikeVariant;
}) {
  const storeVariant = useGame((s) => s.bikeVariant);
  const chosen = variant ?? storeVariant;
  const glbName = BIKE_VARIANT_GLB[chosen];
  if (!glbName) return <ClassicBike includeRider={includeRider} yOffset={yOffset} />;
  return <YatraBike glbName={glbName} includeRider={includeRider} yOffset={yOffset} />;
}

useGLTF.preload('/assets/models/kathmandu-main-motorcycle.glb');
