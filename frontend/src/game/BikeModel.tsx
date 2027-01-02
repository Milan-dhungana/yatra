import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { Box3, CanvasTexture, Group, MathUtils, Mesh, MeshStandardMaterial, SRGBColorSpace } from 'three';
import { input, useGame } from './state';
import RiderModel from './RiderModel';
import { useYatraSpawn, type BikeVariant } from './yatraAssets';
import { getVehicleSpec } from './vehicles';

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
  useEffect(() => () => tex.dispose(), [tex]);
  return (
    <mesh position={position} rotation={[0.18, Math.PI, 0]}>
      <boxGeometry args={[0.24, 0.15, 0.015]} />
      <meshStandardMaterial map={tex} roughness={0.38} metalness={0.12} />
    </mesh>
  );
}

function VehicleLights({
  width,
  headlightZ,
  rearLightZ,
  headlightY,
  rearLightY,
}: {
  width: number;
  headlightZ: number;
  rearLightZ: number;
  headlightY: number;
  rearLightY: number;
}) {
  const rearLamp = useRef<Mesh>(null);
  const headLamp = useRef<Mesh>(null);
  const leftInd = useRef<Mesh>(null);
  const rightInd = useRef<Mesh>(null);
  const isBike = width < 1.1;
  const sideOffset = isBike ? 0.24 : Math.max(0.45, width * 0.36);

  useFrame(({ clock }) => {
    const st = useGame.getState();
    const braking = input.brake || input.forward < 0;
    const lightsOn = st.headlightsOn || st.timeOfDay === 'dusk' || st.timeOfDay === 'night';
    const blink = Math.floor(clock.elapsedTime * 2.6) % 2 === 0;
    if (rearLamp.current) {
      (rearLamp.current.material as MeshStandardMaterial).emissiveIntensity = braking ? 2.8 : lightsOn ? 0.9 : 0.2;
    }
    if (headLamp.current) {
      (headLamp.current.material as MeshStandardMaterial).emissiveIntensity = lightsOn ? 2.4 : 0.1;
    }
    const leftOn = blink && (st.turnSignal === 'left' || st.turnSignal === 'hazard');
    const rightOn = blink && (st.turnSignal === 'right' || st.turnSignal === 'hazard');
    if (leftInd.current) (leftInd.current.material as MeshStandardMaterial).emissiveIntensity = leftOn ? 2.6 : 0;
    if (rightInd.current) (rightInd.current.material as MeshStandardMaterial).emissiveIntensity = rightOn ? 2.6 : 0;
  });

  return (
    <>
      <mesh ref={rearLamp} position={[0, rearLightY, rearLightZ]}>
        <boxGeometry args={[isBike ? 0.16 : Math.min(0.9, width * 0.65), 0.08, 0.05]} />
        <meshStandardMaterial color="#e03128" emissive="#f20c08" emissiveIntensity={0.25} />
      </mesh>
      <mesh ref={headLamp} position={[0, headlightY, headlightZ]}>
        <boxGeometry args={[isBike ? 0.16 : Math.min(1.0, width * 0.72), 0.08, 0.05]} />
        <meshStandardMaterial color="#fff7df" emissive="#ffe5a3" emissiveIntensity={0.2} />
      </mesh>
      <mesh ref={leftInd} position={[sideOffset, rearLightY, rearLightZ - 0.01]}>
        <boxGeometry args={[0.09, 0.06, 0.04]} />
        <meshStandardMaterial color="#ff9d1c" emissive="#ff9d1c" emissiveIntensity={0} />
      </mesh>
      <mesh ref={rightInd} position={[-sideOffset, rearLightY, rearLightZ - 0.01]}>
        <boxGeometry args={[0.09, 0.06, 0.04]} />
        <meshStandardMaterial color="#ff9d1c" emissive="#ff9d1c" emissiveIntensity={0} />
      </mesh>
    </>
  );
}

function applyPaintTint(root: Group | { traverse: (fn: (obj: unknown) => void) => void }, color: string | undefined): () => void {
  if (!color) return () => {};
  const entries: Array<{ mesh: Mesh; orig: MeshStandardMaterial; cloned: MeshStandardMaterial }> = [];
  root.traverse((obj) => {
    const mesh = obj as Mesh;
    if (!mesh.isMesh) return;
    const mat = mesh.material;
    if (!(mat instanceof MeshStandardMaterial)) return;
    const orig = (mesh.userData.__origMat as MeshStandardMaterial | undefined) ?? mat;
    const n = (orig.name || '').toLowerCase();
    if (/tyre|tire|rubber|glass|window|chrome|metal|wheel|rim|seat|lamp|light|dark|black|skin|hair/.test(n)) return;
    if (orig.metalness > 0.75 || orig.transparent) return;
    const cloned = orig.clone();
    cloned.color.set(color);
    mesh.userData.__origMat = orig;
    mesh.material = cloned;
    entries.push({ mesh, orig, cloned });
  });
  return () => {
    for (const { mesh, orig, cloned } of entries) {
      if (mesh.material === cloned) mesh.material = orig;
      cloned.dispose();
    }
  };
}

function ClassicBike({ includeRider, yOffset, paintColor }: { includeRider: boolean; yOffset: number; paintColor?: string }) {
  const root = useRef<Group>(null);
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
  useEffect(() => {
    if (!paintColor) return;
    return applyPaintTint(bike, paintColor);
  }, [bike, paintColor]);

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
    if (wheelSpin.front) wheelSpin.front.rotation.z = wheelAngle.current;
    if (parts.front) parts.front.position.y = MathUtils.damp(parts.front.position.y, wheelSpin.frontRestY + state.suspensionDisplacement * 0.45, 12, dt);
    if (wheelSpin.rear) wheelSpin.rear.rotation.z = wheelAngle.current;
    if (parts.rear) parts.rear.position.y = MathUtils.damp(parts.rear.position.y, wheelSpin.rearRestY + state.suspensionDisplacement * 0.25, 12, dt);
    if (parts.steering) parts.steering.rotation.y = steer * 0.85;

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
      <VehicleLights width={0.78} headlightZ={0.95} rearLightZ={-0.88} headlightY={0.86} rearLightY={0.78} />
      <NepaliPlate position={[0, 0.62, -0.92]} />
    </group>
  );
}

function YatraVehicle({
  variant,
  glbName,
  includeRider,
  yOffset,
  paintColor,
}: {
  variant: BikeVariant;
  glbName: string;
  includeRider: boolean;
  yOffset: number;
  paintColor?: string;
}) {
  const root = useRef<Group>(null);
  const spec = getVehicleSpec(variant);
  const instance = useYatraSpawn(glbName, { castShadow: true });
  const carrying = useGame((s) => s.deliveryPhase === 'delivering');

  useEffect(() => {
    if (!instance || !paintColor) return;
    return applyPaintTint(instance.object, paintColor);
  }, [instance, paintColor]);

  const contactOffset = useMemo(() => {
    if (!instance) return 0;
    const bounds = new Box3().setFromObject(instance.object);
    return Number.isFinite(bounds.min.y) ? 0.02 - bounds.min.y : 0;
  }, [instance]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const state = useGame.getState();
    const speedMs = state.speed / 3.6;

    if (instance) instance.update(dt, speedMs);

    if (root.current) {
      const targetLeanZ = -state.bikeLean * spec.leanScale * spec.leanSign;
      const targetPitchX = spec.canWheelie ? -state.wheelie * 0.4 + state.stoppie * 0.3 : 0;
      root.current.rotation.z = MathUtils.damp(root.current.rotation.z, targetLeanZ, 8, dt);
      root.current.rotation.x = MathUtils.damp(root.current.rotation.x, targetPitchX, 7, dt);
    }
  });

  if (!instance) {
    return <ClassicBike includeRider={includeRider && spec.showRider} yOffset={yOffset} paintColor={paintColor} />;
  }

  return (
    <group ref={root} position={[0, yOffset + contactOffset, 0]}>
      <primitive object={instance.object} />
      {includeRider && spec.showRider && <RiderModel />}
      {carrying && spec.showRider && (
        <group position={[0, 0.99, -0.82]}>
          <mesh castShadow><boxGeometry args={[0.46, 0.36, 0.38]} /><meshStandardMaterial color="#d8542e" roughness={0.6} /></mesh>
          <mesh position={[0, 0.21, 0]}><boxGeometry args={[0.5, 0.06, 0.42]} /><meshStandardMaterial color="#f2e8dc" roughness={0.6} /></mesh>
        </group>
      )}
      <VehicleLights
        width={spec.width}
        headlightZ={spec.headlightZ}
        rearLightZ={spec.rearLightZ}
        headlightY={spec.showRider ? 0.85 : Math.min(1.05, spec.height * 0.45)}
        rearLightY={spec.showRider ? 0.78 : Math.min(1.1, spec.height * 0.48)}
      />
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
  const vehicleColors = useGame((s) => s.vehicleColors);
  const chosen = variant ?? storeVariant;
  const spec = getVehicleSpec(chosen);
  const paintColor = vehicleColors[chosen];
  if (!spec.glbName) {
    return <ClassicBike includeRider={includeRider} yOffset={yOffset} paintColor={paintColor} />;
  }
  return (
    <YatraVehicle
      variant={chosen}
      glbName={spec.glbName}
      includeRider={includeRider && spec.showRider}
      yOffset={yOffset}
      paintColor={paintColor}
    />
  );
}

useGLTF.preload('/assets/models/kathmandu-main-motorcycle.glb');
