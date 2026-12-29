import * as THREE from 'three';

// ==========================================
// Motorcycle Physics Constants
// ==========================================

// Engine & power characteristics
const PEAK_RPM = 8000;      // redline RPM
const PEAK_TORQUE_RPM = 6000; // RPM where max torque occurs
const ENGINE_MAX_POWER = 18.0; // max power in arbitrary units

// Drivetrain characteristics
const FINAL_DRIVE_RATIO = 2.8; // gear ratio (final drive)
const WHEEL_RADIUS = 0.32; // wheel radius in meters

// Suspension characteristics
const SUSPENSION_STIFFNESS = 28.0; // suspension spring constant (N/m)
const SUSPENSION_DAMPING = 4.0;     // suspension damping constant (N·s/m)
const SUSPENSION_MAX_COMPRESS = 0.12; // max suspension compression (m)
const SUSPENSION_MAX_EXTEND = 0.08;  // max suspension extension (m)

// Tyre grip characteristics
const GRIP_MULTIPLIER = 1.0; // tyre grip factor (1.0 = full dry grip)
const GRIP_DECREASE_SPEED = 40.0; // speed at which grip starts decreasing (m/s)
const MAX_ABS_TURN_RATE = 3.0; // maximum absolute turn rate (rad/s)

// Braking characteristics
const FRONT_BRAKE_FORCE = 0.7; // 70% of braking force to front wheel
const REAR_BRAKE_FORCE = 0.3;  // 30% of braking force to rear wheel
const MAX_DECEL = 14.0; // maximum possible deceleration (m/s²)
const ENGINE_BRAKE_FACTOR = 0.4; // engine braking contribution

// Wheelie & stunt characteristics
const WHEELIE_THROTTLE_THRESHOLD = 0.3; // throttle needed to initiate wheelie
const WHEELIE_SPEED_LIMIT = 25.0; // max speed for wheelie capability (m/s)
const WHEELIE_RECOVERY_RATE = 0.1; // how fast wheelie settles down
const STOPPY_BRAKE_THRESHOLD = 0.5; // brake needed for stoppie initiation

// Turning characteristics
const LOW_SPEED_TURN_FACTOR = 0.3; // increased from 0.15 for more responsive low-speed turning
const HIGH_SPEED_STEER_DECAY = 20.0; // speed at understeer begins to take effect
const MAX_TURN_RATE = 2.5; // increased from 3.0 for more stable high-speed feel

// Physics integration
const TIME_STEP = 1 / 60; // fixed timestep for physics (60 FPS)

// ==========================================
// Motorcycle State Interface
// ==========================================

/**
 * State interface for motorcycle physics.
 * All quantities are in SI units unless noted.
 */
export interface MotorcycleState {
  /** Current forward speed in meters per second (m/s) */
  speed: number;
  /** Throttle input: -1 (full brake/backwards) to 1 (full throttle) */
  forward: number;
  /** Braking state: true when brake is applied */
  brake: boolean;
  /** Boost state: true when boost/over throttle is active */
  boost: boolean;
  /** Steering input: -1 (left) to 1 (right) */
  turn: number;
  /** Wheelie state: 0 = no wheelie, positive = bike on rear wheel */
  wheelie: number;
  /** Stoppie state: 0 = normal, positive = front wheel lifted */
  stoppie: number;
  /** Brake dive displacement (suspension compression from braking) */
  brakeDive: number;
}

/** Convert meters per second to kilometers per hour */
const msToKmh = (ms: number) => ms * 3.6;

/**
 * Calculate the current engine RPM based on speed and gear.
 * @param speed m/s
 * @returns RPM value
 */
function calculateRPM(speed: number): number {
  // Simple model: RPM increases with speed, peaking at redline
  // At very low speeds, engine idle
  const baseRPM = speed * 100; // rough conversion
  const clamped = THREE.MathUtils.clamp(baseRPM, 1000, PEAK_RPM);
  return clamped;
}

/**
 * Calculate engine torque at current RPM.
 * Follows a simple power curve: torque peaks at PEAK_TORQUE_RPM,
 * then drops off towards redline.
 */
function calculateEngineTorque(rpm: number): number {
  let torque: number;

  if (rpm <= PEAK_TORQUE_RPM) {
    // Torque increases linearly from idle to peak
    const ratio = rpm / PEAK_TORQUE_RPM;
    torque = ENGINE_MAX_POWER * ratio;
  } else if (rpm <= PEAK_RPM) {
    // Torque decreases after peak (simplified power curve)
    const ratio = (PEAK_RPM - rpm) / (PEAK_RPM - PEAK_TORQUE_RPM);
    torque = ENGINE_MAX_POWER * 0.7 * ratio; // 70% of peak torque at redline
  } else {
    // Past redline - torque drops sharply
    torque = ENGINE_MAX_POWER * 0.3;
  }

  return Math.max(0, torque);
}

/**
 * Calculate grip factor based on speed.
 * Grip decreases at very high speeds (aerodynamic effects).
 */
function calculateGripFactor(speed: number): number {
  // Grip is full at low speeds, decreases above threshold
  const gripThreshold = GRIP_DECREASE_SPEED;
  if (speed <= gripThreshold) return GRIP_MULTIPLIER;

  // Gradual decrease above threshold
  const excess = speed - gripThreshold;
  const decreaseRatio = Math.min(excess / gripThreshold, 1.0);
  const gripFactor = GRIP_MULTIPLIER * (1.0 - 0.3 * decreaseRatio); // 30% grip loss max
  return Math.max(0.5, gripFactor); // minimum 50% grip
}

/**
 * Calculate acceleration based on throttle, braking, and current speed.
 * Returns acceleration in m/s².
 */
function calculateAcceleration(state: MotorcycleState): number {
  const { speed, forward, brake, boost } = state;
  const grip = calculateGripFactor(speed);

  // === BRAKING PHASE ===
  if (brake) {
    // Determine braking force distribution
    const frontForce = FRONT_BRAKE_FORCE * grip;
    const rearForce = REAR_BRAKE_FORCE * grip;

    // Calculate total deceleration
    const frontDecel = frontForce * MAX_DECEL * TIME_STEP;
    const rearDecel = rearForce * MAX_DECEL * TIME_STEP;

    // Total deceleration
    const totalDecel = frontDecel + rearDecel;

    // Add engine braking when off throttle too
    const engineBrake = ENGINE_BRAKE_FACTOR * MAX_DECEL * TIME_STEP;
    const totalDecelWithEngine = totalDecel + engineBrake;

    return -totalDecelWithEngine;
  }

  // === THROTTLE PHASE ===
  if (forward > 0) {
    // Calculate engine RPM and torque
    const rpm = calculateRPM(speed);
    const torque = calculateEngineTorque(rpm);

    // Apply boost multiplier if active
    const boostMultiplier = boost ? 1.5 : 1.0;

    // Torque at the wheel = engine torque * gear ratio * grip
    const torqueAtWheel = torque * FINAL_DRIVE_RATIO * grip * boostMultiplier;

    // Force at the wheel (F = T / r)
    const forceAtWheel = torqueAtWheel / WHEEL_RADIUS;

    // Calculate acceleration (F = m*a, we assume mass = 1 for simplicity)
    // But we need to account for motorcycle dynamics
    // Reduced damping constant for snappier initial acceleration
    const acceleration = forceAtWheel / (1 + 0.15 / speed); // mass factor + damping

    // Limit acceleration based on speed - decreases as speed increases
    const speedLimit = Math.max(0, 12 - speed * 0.3); // max accel decreases with speed
    const limitedAccel = Math.min(acceleration, speedLimit);

    return limitedAccel;
  }

  // === COASTING / ENGINE BRAKE ===
  if (forward === 0 && speed > 0) {
    // Rolling resistance + drag (simplified)
    const dragForce = 0.25 * speed * speed;
    const rrForce = 0.1;

    // Total resisting force
    const totalResistance = dragForce + rrForce;

    // Acceleration (negative = deceleration)
    const totalDecel = totalResistance;

    return -totalDecel;
  }

  // === STATIONARY ===
  return 0;
}

/**
 * Calculate yaw rate (turn rate in rad/s) based on speed and steering.
 * Includes understeer effect at high speeds.
 */
function calculateYawRate(speed: number, steering: number): number {
  if (Math.abs(speed) < 0.3) return 0; // virtually stationary

  // Base turn rate: faster turning at low speeds
  // Increased low-speed turn factor for more responsive handling
  const turnFactor = Math.abs(steering);
  const baseTurnRate = turnFactor * Math.min(Math.abs(speed) * LOW_SPEED_TURN_FACTOR, MAX_TURN_RATE);

  // Understeer effect: at high speeds, the motorcycle cannot turn as sharply
  const understeerKnee = HIGH_SPEED_STEER_DECAY;
  const understeerFactor = Math.max(0, 1 - Math.pow(speed / understeerKnee, 2));

  // Apply understeer
  const effectiveTurnRate = baseTurnRate * understeerFactor;

  // Clip to maximum turn rate
  const signedRate = steering < 0 ? -effectiveTurnRate : effectiveTurnRate;
  return THREE.MathUtils.clamp(signedRate, -MAX_ABS_TURN_RATE, MAX_ABS_TURN_RATE);
}

/**
 * Calculate lean angle based on speed and yaw rate.
 * Uses the physics formula: lean = atan2(v * ω, g)
 * Where v = speed, ω = yaw rate, g = gravity (9.81 m/s²)
 */
function calculateLean(speed: number, yawRate: number): number {
  if (Math.abs(speed) < 0.3 && Math.abs(yawRate) < 0.02) return 0;

  // Physics-based: lean angle = atan2(speed * yawRate, gravity)
  const leanAngle = THREE.MathUtils.clamp(
    Math.atan2(Math.abs(speed) * Math.abs(yawRate), 9.81),
    -1.0,
    1.0
  );

  // Counter-steering feel: lean opposite initial direction
  return leanAngle * Math.sign(yawRate);
}

/**
 * Update wheelie/stunt state based on throttle, speed, and current state.
 * Returns [wheelieAngle, stoppieAngle] where:
 * - wheelieAngle: 0 = no wheelie, positive = bike on rear wheel
 * - stoppieAngle: 0 = normal, positive = front wheel lifted (braking)
 */
function calculateWheelieState(
  speed: number,
  forward: number,
  brake: number,  // brake input [0, 1], positive when braking
  currentWheelie: number,
  currentStoppie: number
): [number, number] {
  // ---------- WHEELIE (throttle-induced) ----------
  const isAccelerating = forward > WHEELIE_THROTTLE_THRESHOLD;

  let newWheelie = currentWheelie; // default: stay as-is

  if (isAccelerating && speed < WHEELIE_SPEED_LIMIT) {
    // Strong throttle = weight transfer to rear = potential wheelie
    const wheeliePotential = (WHEELIE_THROTTLE_THRESHOLD - forward) * 2.0;
    const speedFactor = 1 - Math.min(speed / WHEELIE_SPEED_LIMIT, 1.0);
    const targetWheelie = wheeliePotential * speedFactor;

    // Smoothly transition toward target
    const delta = (targetWheelie - currentWheelie) * WHEELIE_RECOVERY_RATE;
    newWheelie = currentWheelie + delta;
  } else {
    // No throttle input or too fast - natural recovery to upright
    const speedRecovery = speed / WHEELIE_SPEED_LIMIT;
    const targetWheelie = 0;
    const delta = (targetWheelie - currentWheelie) * WHEELIE_RECOVERY_RATE * (1 + speedRecovery);
    newWheelie = currentWheelie + delta;
  }

  // ---------- STOPPY (brake-induced front-lift) ----------
  let newStoppie = currentStoppie;

  // Braking transfers weight forward, lifting the rear wheel
  // Strong brake application at moderate speeds can lift the rear wheel
  if (brake > STOPPY_BRAKE_THRESHOLD && speed > 3 && speed < 25) {
    // Brake-induced weight transfer to front
    const brakeForce = (brake - STOPPY_BRAKE_THRESHOLD) / (1 - STOPPY_BRAKE_THRESHOLD);
    const weightTransfer = brakeForce * Math.max(0, 1 - speed / 30.0); // more transfer at lower speed
    const targetStoppie = weightTransfer * 0.8; // max ~0.8 rad (~45° front lift)

    const delta = (targetStoppie - currentStoppie) * 0.15; // slower recovery than wheelie
    newStoppie = currentStoppie + delta;
  } else {
    // No brake or too slow/fast - recover
    const targetStoppie = 0;
    const recoveryFactor = brake > 0 ? 0.2 : 0.05; // faster recovery when braking, slower when coasting
    const delta = (targetStoppie - currentStoppie) * recoveryFactor;
    newStoppie = currentStoppie + delta;
  }

  return [newWheelie, newStoppie];
}

/**
 * Update suspension state with brake dive, rebound, and rider weight shifts.
 * Uses let declarations since displacement and velocity are updated.
 */
function updateSuspension(
  brake: boolean,
  current: { displacement: number; velocity: number }
): { displacement: number; velocity: number } {
  // Use let declarations since we need to reassign
  let { displacement, velocity } = current;

  // Brake dive calculation
  let brakeDive = 0;

  if (brake) {
    const diveFactor = Math.min(FRONT_BRAKE_FORCE * 0.8, 1.0);
    brakeDive = -diveFactor * 0.08;
  }

  // Spring force: F_spring = -k * x (restoring force toward 0)
  const springForce = -SUSPENSION_STIFFNESS * displacement;

  // Damping force: F_damp = -c * v (opposing velocity)
  const dampingForce = -SUSPENSION_DAMPING * velocity;

  // Total external forces
  const externalForce = brakeDive;

  // Integration
  const accel = springForce + dampingForce + externalForce;

  velocity += accel * TIME_STEP;
  displacement += velocity * TIME_STEP;

  // Clamp travel
  const maxCompress = -SUSPENSION_MAX_COMPRESS;
  const maxExtend = SUSPENSION_MAX_EXTEND;

  if (brake) {
    displacement = THREE.MathUtils.clamp(displacement, maxCompress * 1.2, maxExtend);
  } else {
    displacement = THREE.MathUtils.clamp(displacement, maxCompress, maxExtend);
  }

  return { displacement, velocity };
}

/**
 * Main physics update step for motorcycle dynamics.
 * 
 * @param state - Current motorcycle state (will be modified)
 * @param dt - Time step in seconds
 * @param suspension - Suspension state { displacement, velocity } (modified in place)
 * @returns Updated physics state
 */
export function updateMotorcyclePhysics(
  state: MotorcycleState,
  suspension: { displacement: number; velocity: number }
) {
  // 1. Calculate acceleration
  const acceleration = calculateAcceleration(state);

  // 2. Calculate yaw rate
  const yawRate = calculateYawRate(state.speed, state.turn);

  // 3. Calculate lean angle
  const leanAngle = calculateLean(state.speed, yawRate);

  // 4. Update wheelie/stunt state (wheelie + stoppie)
  const [newWheelie, newStoppie] = calculateWheelieState(
    state.speed,
    state.forward,
    state.brake ? 1 : 0,  // brake input 0-1
    state.wheelie,
    state.stoppie || 0
  );
  state.wheelie = newWheelie;
  state.stoppie = newStoppie;

  // 5. Update suspension
  const updatedSuspension = updateSuspension(
    state.brake,
    suspension
  );

  // Store brake dive
  state.brakeDive = updatedSuspension.displacement;

  // Return comprehensive physics state
  return {
    acceleration,
    yawRate,
    leanAngle,
    wheelie: state.wheelie,
    stoppie: state.stoppie,
    brakeDive: state.brakeDive,
    suspension: { ...updatedSuspension },
  };
}

/**
 * Get current speed in km/h from the motorcycle state.
 */
export function getSpeedKmh(state: MotorcycleState): number {
  return msToKmh(state.speed);
}

/**
 * Initialize a new motorcycle state with default values.
 */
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
  };
}

/**
 * Old-stepMotorcycleSpeed for backward compatibility.
 * Takes: speed, throttle(0-1), braking(boolean), boost(boolean), dt(seconds)
 * Returns: acceleration change in speed units per frame
 */
export function stepMotorcycleSpeed(
  speed: number,
  throttle: number,
  braking: boolean,
  boost: boolean,
  dt: number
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
  const result = updateMotorcyclePhysics(state, { displacement: 0, velocity: 0 });
  return result.acceleration * dt;
}

/**
 * Backward compatibility exports - original function signatures
 */
export const motorcycleLean = calculateLean;
export const motorcycleYawRate = calculateYawRate;