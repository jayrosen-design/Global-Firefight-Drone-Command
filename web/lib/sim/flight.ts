/**
 * Heavy-lift multirotor flight model. The drone accelerates by tilting, so it
 * carries momentum, slides through turns, leans into boost and gets heavier with a
 * full tank. Heat columns push it up and shake it.
 */
export interface FlightState {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  yaw: number;
  /** Body lean, radians (visual and physical). */
  pitch: number;
  roll: number;
  yawRate: number;
}

export interface FlightInput {
  /** −0.6 (reverse) … 1. */
  throttle: number;
  /** +1 = left. */
  turn: number;
  climb: number;
  boost: boolean;
}

export interface FlightEnv {
  groundY: number;
  windX: number;
  windZ: number;
  /** 0…1 heat of the column the drone is in. */
  heat: number;
  /** Tank fill, 0…1. */
  load: number;
  time: number;
}

const G = 9.81;
const lerpRate = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

export function stepFlight(s: FlightState, input: FlightInput, spec: { maxSpeed: number; turnRate: number; agility?: number }, env: FlightEnv, dt: number) {
  const agility = 1.12 - 0.3 * env.load;
  s.yawRate += (input.turn * spec.turnRate - s.yawRate) * lerpRate(6.5, dt);
  s.yaw += s.yawRate * dt;
  const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);

  // Ask for a velocity, get an acceleration limited by how far the frame can lean.
  const speed = input.throttle * spec.maxSpeed * (input.boost && input.throttle > 0 ? 1.8 : 1);
  let ax = (fx * speed - s.vx) * 1.5, az = (fz * speed - s.vz) * 1.5;
  const limit = (input.boost ? 34 : 23) * agility * (spec.agility ?? 1), a = Math.hypot(ax, az);
  if (a > limit) {
    ax *= limit / a;
    az *= limit / a;
  }
  // Light breeze drift plus buffeting inside smoke columns.
  const t = env.time, shake = env.heat * 16;
  ax += env.windX * 0.05 + shake * Math.sin(t * 7.3 + s.z * 0.02);
  az += env.windZ * 0.05 + shake * Math.sin(t * 6.1 + s.x * 0.02 + 2);
  s.vx += ax * dt;
  s.vz += az * dt;

  const climbSpeed = 34 * agility;
  let ay = (input.climb * climbSpeed - s.vy) * 3.2 + env.heat * (11 + 10 * Math.sin(t * 5.2));
  const agl = s.y - env.groundY;
  if (agl < 14) ay += (14 - agl) * 1.6 * (input.climb < 0 ? 0.35 : 1); // ground effect cushion
  s.vy += ay * dt;
  s.x += s.vx * dt;
  s.y += s.vy * dt;
  s.z += s.vz * dt;

  // Lean = the acceleration the frame is producing, in body axes; clamped so it never looks out of control.
  const fwdA = ax * fx + az * fz, sideA = ax * fz - az * fx;
  const along = s.vx * fx + s.vz * fz;
  const pitch = Math.atan2(fwdA * 0.75 + along * 0.075, G * 2.2), roll = Math.atan2(-sideA * 0.8 - s.yawRate * along * 0.32, G * 2.2);
  s.pitch += (Math.max(-0.5, Math.min(0.62, pitch)) - s.pitch) * lerpRate(6, dt);
  s.roll += (Math.max(-0.75, Math.min(0.75, roll)) - s.roll) * lerpRate(6, dt);
}
