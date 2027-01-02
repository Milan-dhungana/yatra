import * as THREE from 'three';

// ==========================================
// Motorcycle Physics Constants (SI units)
// ==========================================

const WHEEL_RADIUS = 0.31; // metres

// Speed limits (m/s). 1 m/s = 3.6 km/h
const MAX_SPEED = 30; // ~108 km/h
const MAX_SPEED_BOOST = 40; // ~144 km/h
const MAX_REVERSE_SPEED = 4; // ~14.4 km/h

// Longitudinal dynamics
const ACCEL_FROM_REST = 6.8; // m/s^2 initial pull-away acceleration
const BOOST_ACCEL_MULTIPLIER = 1.45;
const BRAKE_DECEL = 11.0; // m/s^2 hard brake (Space)
const SLOW_DECEL = 4.5; // m/s^2 when pressing S while moving forward
const REVERSE_ACCEL = 3.4; // m/s^2 when pressing S from standstill

// Suspension
const SUSPENSION_STIFFNESS = 42.0;
const SUSPENSION_DAMPING = 7.5;
const SUSPENSION_MAX_COMPRESS = 0.08;
const SUSPENSION_MAX_EXTEND = 0.06;

// Turning
const LOW_SPEED_TURN_RATE = 2.2; // rad/s cap at low speed
const LOW_SPEED_TURN_GAIN = 0.55; // rad/s per (m/s)
const UNDERSTEER_KNEE_SPEED = 14.0; // m/s where high-speed understeer softens steering
const MAX_ABS_TURN_RATE = 2.4; // rad/s

// Stunts
const WHEELIE_MIN_SPEED = 1.5;
const WHEELIE_MAX_SPEED = 26.0;
const STOPPY_MIN_SPEED = 6.0;
const STOPPY_MAX_SPEED = 26.0;

export const msToKmh = (ms: number) => ms * 3.6;
/** Engine RPM for the speed-based gearbox model (used by engine audio). */
export const getEngineRpm = (speedMs: number) => calculateRPM(speedMs);

/**
 * State interface for motorcycle physics.
 * Speed is in metres per second (m/s), throttle in [-1, 1].
 */
export interface VehicleTuning {
  maxSpeedMs?: number;
  boostSpeedMs?: number;
  maxReverseMs?: number;
  accelMs2?: number;
  brakeDecelMs2?: number;
  turnRateRadS?: number;
  understeerKneeMs?: number;
  wheelRadius?: number;
  canWheelie?: boolean;
  leanSign?: -1 | 1;
  leanScale?: number;
}

export interface MotorcycleState {
  /** Current forward speed in metres per second (m/s) */
  speed: number;
  /** Throttle input: -1 (reverse / slow) to 1 (full throttle) */
  forward: number;
  /** Hard braking state (Space bar) */
  brake: boolean;
  /** Boost state (Shift) */
  boost: boolean;
  /** Steering input: +1 = left (A), -1 = right (D) */
  turn: number;
  /** Current smoothed wheelie amount [0..1] */
  wheelie: number;
  /** Current smoothed stoppie amount [0..1] */
  stoppie: number;
  /** Brake dive displacement (suspension compression from braking) */
  brakeDive: number;
  /** Optional explicit wheelie button state (F) */
  wheelieButton?: boolean;
  /** Surface grip multiplier (1.0 dry asphalt, ~0.72 wet/rain road) */
  grip?: number;
  /** Optional per-vehicle physics tuning from vehicles.ts */
  tuning?: VehicleTuning;
}

export function getGearLabel(speedMs: number): string {
  if (speedMs < -0.25) return 'R';
  const absSpeed = Math.abs(speedMs);
  if (absSpeed < 0.25) return 'N';
  if (absSpeed < 5.5) return '1';
  if (absSpeed < 11.5) return '2';
  if (absSpeed < 18.5) return '3';
  if (absSpeed < 26.5) return '4';
  return '5';
}

function calculateRPM(speed: number): number {
  // Simple 5-speed gearbox model for display/feel (always >= idle, finite at 0)
  const absSpeed = Math.abs(speed);
  const gear = absSpeed < 5 ? 1 : absSpeed < 11 ? 2 : absSpeed < 18 ? 3 : absSpeed < 26 ? 4 : 5;
  const gearLow = gear === 1 ? 0 : gear === 2 ? 5 : gear === 3 ? 11 : gear === 4 ? 18 : 26;
  const gearSpan = gear === 1 ? 5 : gear === 2 ? 6 : gear === 3 ? 7 : gear === 4 ? 8 : 14;
  const within = THREE.MathUtils.clamp((absSpeed - gearLow) / gearSpan, 0, 1);
  return 1400 + within * 6600;
}

/**
 * Longitudinal acceleration in m/s^2.
 * Guaranteed finite and non-zero at standstill when throttle is applied.
 */
function calculateAcceleration(state: MotorcycleState): number {
  const { speed, forward, brake, boost, tuning } = state;
  const grip = THREE.MathUtils.clamp(state.grip ?? 1.0, 0.5, 1.1);
  const absSpeed = Math.abs(speed);
  const maxSpeed = tuning?.maxSpeedMs ?? MAX_SPEED;
  const maxBoost = tuning?.boostSpeedMs ?? MAX_SPEED_BOOST;
  const maxReverse = tuning?.maxReverseMs ?? MAX_REVERSE_SPEED;
  const accelFromRest = tuning?.accelMs2 ?? ACCEL_FROM_REST;
  const brakeDecel = tuning?.brakeDecelMs2 ?? BRAKE_DECEL;

  // Hard brake (Space): strong deceleration scaled by road grip with ABS modulation
  // to avoid instant unnatural lockup at high speed on wet/cobble surfaces.
  if (brake) {
    const absEfficiency = absSpeed > 12 && grip < 0.85 ? 0.92 + 0.08 * Math.sin(absSpeed * 3.1) : 1.0;
    const decel = brakeDecel * grip * absEfficiency;
    if (speed > 0.05) return -decel;
    if (speed < -0.05) return decel;
    return 0;
  }

  // Throttle forward (W / Up)
  if (forward > 0) {
    if (speed < -0.1) {
      return accelFromRest * forward * 1.4 * grip;
    }
    const topSpeed = boost ? maxBoost : maxSpeed;
    const accelBase = accelFromRest * forward * (boost ? BOOST_ACCEL_MULTIPLIER : 1) * (0.72 + 0.28 * grip);
    const ratio = THREE.MathUtils.clamp(speed / topSpeed, 0, 1);
    // Tyre traction envelope: slightly softens peak launch force on slippery surfaces
    const tractionLimit = 9.81 * grip * 1.15;
    return Math.min(tractionLimit, accelBase * Math.max(0, 1 - Math.pow(ratio, 1.5)));
  }

  // S / Down: slows the bike down, and rolls backwards once stopped
  if (forward < 0) {
    if (speed > 0.25) {
      return SLOW_DECEL * forward * grip;
    }
    const reverseRatio = THREE.MathUtils.clamp(absSpeed / maxReverse, 0, 1);
    return REVERSE_ACCEL * forward * Math.max(0, 1 - reverseRatio);
  }

  // Coasting: gear-dependent engine braking + rolling resistance + aerodynamic drag
  if (absSpeed > 0.01) {
    const rpmNorm = (calculateRPM(speed) - 1400) / 6600;
    const engineBrake = 0.55 + rpmNorm * 0.95;
    const dragDecel = engineBrake + 0.5 + 0.017 * absSpeed * absSpeed;
    return speed > 0 ? -dragDecel : dragDecel;
  }

  return 0;
}

/**
 * Integrate speed over dt, preventing overshoot through zero while braking/coasting.
 */
export function integrateSpeed(speed: number, acceleration: number, dt: number, maxReverse = MAX_REVERSE_SPEED, maxForward = MAX_SPEED_BOOST + 2): number {
  const next = speed + acceleration * dt;
  // If acceleration opposes current motion, do not let it flip sign in one step
  if (speed !== 0 && Math.sign(acceleration) !== 0 && Math.sign(acceleration) !== Math.sign(speed)) {
    if (Math.sign(next) !== Math.sign(speed)) return 0;
  }
  if (Math.abs(next) < 0.02 && acceleration === 0) return 0;
  return THREE.MathUtils.clamp(next, -maxReverse, maxForward);
}

/**
 * Yaw rate in rad/s. Positive yawRate = turning left (matches steering = +1 for A/left).
 */
function calculateYawRate(speed: number, steering: number, maxTurn = LOW_SPEED_TURN_RATE, knee = UNDERSTEER_KNEE_SPEED): number {
  const absSpeed = Math.abs(speed);
  if (Math.abs(steering) < 0.01) return 0;
  // Low-speed pivot so a stopped motorcycle can always turn away from walls/obstacles
  if (absSpeed < 0.5) {
    return Math.sign(steering) * (0.9 * (maxTurn / LOW_SPEED_TURN_RATE) + absSpeed * 0.45);
  }

  const baseTurnRate = Math.min(absSpeed * LOW_SPEED_TURN_GAIN, maxTurn);
  const understeerFactor = 1 / (1 + Math.pow(absSpeed / knee, 2));
  const magnitude = Math.min(baseTurnRate * understeerFactor, Math.max(MAX_ABS_TURN_RATE, maxTurn));

  // Steering left (+1) turns left when moving forward; reverses steering sense in reverse
  const direction = Math.sign(steering) * (speed < 0 ? -1 : 1);
  return direction * magnitude;
}

/**
 * Lean angle (positive = leaning left, matching positive yawRate).
 */
function calculateLean(speed: number, yawRate: number): number {
  if (Math.abs(speed) < 0.3 && Math.abs(yawRate) < 0.02) return 0;
  return THREE.MathUtils.clamp(Math.atan2(Math.abs(speed) * yawRate, 9.81), -0.95, 0.95);
}

function updateStunts(
  dt: number,
  speed: number,
  forward: number,
  brake: boolean,
  wheelieButton: boolean,
  currentWheelie: number,
  currentStoppie: number,
): [number, number] {
  const absSpeed = Math.abs(speed);
  let targetWheelie = 0;
  if (wheelieButton && forward > 0.2 && absSpeed > WHEELIE_MIN_SPEED && absSpeed < WHEELIE_MAX_SPEED) {
    targetWheelie = 0.85;
  } else if (forward > 0.85 && absSpeed > 0.5 && absSpeed < 7) {
    // Slight natural front-end lift on hard launch
    targetWheelie = 0.14;
  }
  const wheelieRate = targetWheelie > currentWheelie ? 4.5 : 3.2;
  const newWheelie = currentWheelie + (targetWheelie - currentWheelie) * Math.min(1, wheelieRate * dt);

  let targetStoppie = 0;
  if (brake && absSpeed > STOPPY_MIN_SPEED && absSpeed < STOPPY_MAX_SPEED) {
    const speedFactor = THREE.MathUtils.clamp((absSpeed - STOPPY_MIN_SPEED) / (STOPPY_MAX_SPEED - STOPPY_MIN_SPEED), 0, 1);
    targetStoppie = 0.25 + speedFactor * 0.35;
  }
  const stoppieRate = targetStoppie > currentStoppie ? 6.0 : 4.0;
  const newStoppie = currentStoppie + (targetStoppie - currentStoppie) * Math.min(1, stoppieRate * dt);

  return [newWheelie, newStoppie];
}

function updateSuspension(
  dt: number,
  brake: boolean,
  forwardAccel: number,
  current: { displacement: number; velocity: number },
): { displacement: number; velocity: number } {
  let { displacement, velocity } = current;
  // Weight transfer: negative displacement compresses front fork (brake dive),
  // positive extends front slightly under hard acceleration (launch squat).
  const brakeDiveForce = brake ? -1.65 : 0;
  const throttleSquatForce = forwardAccel > 0.5 ? Math.min(0.65, forwardAccel * 0.065) : 0;

  // Sub-step for stability with variable frame times
  const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    const springForce = -SUSPENSION_STIFFNESS * displacement;
    const dampingForce = -SUSPENSION_DAMPING * velocity;
    const accel = springForce + dampingForce + brakeDiveForce + throttleSquatForce;
    velocity += accel * h;
    displacement += velocity * h;
    const bounded = THREE.MathUtils.clamp(displacement, -SUSPENSION_MAX_COMPRESS, SUSPENSION_MAX_EXTEND);
    if (bounded !== displacement && Math.sign(velocity) === Math.sign(displacement - bounded)) velocity = 0;
    displacement = bounded;
  }
  return { displacement, velocity };
}

/**
 * Main motorcycle physics update.
 * `state` is updated in place for wheelie/stoppie/brakeDive and returns computed forces/motion.
 */
export function updateMotorcyclePhysics(
  state: MotorcycleState,
  suspension: { displacement: number; velocity: number },
  dt = 1 / 60,
) {
  const safeDt = THREE.MathUtils.clamp(dt, 0.0001, 0.05);
  const grip = THREE.MathUtils.clamp(state.grip ?? 1.0, 0.5, 1.1);
  const acceleration = calculateAcceleration(state);
  const yawRate = calculateYawRate(
    state.speed,
    state.turn,
    state.tuning?.turnRateRadS ?? LOW_SPEED_TURN_RATE,
    state.tuning?.understeerKneeMs ?? UNDERSTEER_KNEE_SPEED,
  ) * (0.82 + 0.18 * grip);
  const leanAngle = calculateLean(state.speed, yawRate);
  const allowStunts = state.tuning?.canWheelie ?? true;

  const [newWheelie, newStoppie] = allowStunts
    ? updateStunts(
        safeDt,
        state.speed,
        state.forward,
        state.brake,
        Boolean(state.wheelieButton),
        state.wheelie || 0,
        state.stoppie || 0,
      )
    : [0, 0];
  state.wheelie = newWheelie;
  state.stoppie = newStoppie;

  const updatedSuspension = updateSuspension(safeDt, state.brake, acceleration, suspension);
  suspension.displacement = updatedSuspension.displacement;
  suspension.velocity = updatedSuspension.velocity;
  state.brakeDive = updatedSuspension.displacement;

  const radius = state.tuning?.wheelRadius ?? WHEEL_RADIUS;
  return {
    acceleration,
    yawRate,
    leanAngle,
    wheelie: state.wheelie,
    stoppie: state.stoppie,
    brakeDive: state.brakeDive,
    rpm: calculateRPM(state.speed),
    gear: getGearLabel(state.speed),
    wheelAngularSpeed: state.speed / radius,
    suspension: { ...updatedSuspension },
  };
}

export function getSpeedKmh(state: MotorcycleState): number {
  return msToKmh(state.speed);
}

export function createInitialState(): MotorcycleState {
  return {
    speed: 0,
    forward: 0,
    brake: false,
    boost: false,
    turn: 0,
    wheelie: 0,
    stoppie: 0,
    brakeDive: 0,
    wheelieButton: false,
  };
}

/**
 * Integrate motorcycle speed (in m/s) and return the NEW speed (not the delta).
 */
export function stepMotorcycleSpeed(
  speed: number,
  throttle: number,
  braking: boolean,
  boost: boolean,
  dt: number,
): number {
  const state: MotorcycleState = {
    speed,
    forward: throttle,
    brake: braking,
    boost,
    turn: 0,
    wheelie: 0,
    stoppie: 0,
    brakeDive: 0,
  };
  const result = updateMotorcyclePhysics(state, { displacement: 0, velocity: 0 }, dt);
  return integrateSpeed(speed, result.acceleration, dt);
}

export const motorcycleLean = calculateLean;
export const motorcycleYawRate = calculateYawRate;
