import { LANE, START_Z } from './layout';

export interface Pedals { throttle: number; brake: number; /** -1..1, left positive */ steer: number }

const M = 1500, IZ = 2400, A = 1.2, B = 1.5, L = A + B, H = 0.55, G = 9.81;
const MAX_ROAD_WHEEL = (35 * Math.PI) / 180;
const STIFFNESS = 11; // cornering stiffness per unit of axle load, 1/rad
export const FRONT = 2.2, REAR = 2.4, HALF_WIDTH = 0.92;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Bicycle model: load transfer, saturating tyres and a friction limit shared by braking and cornering. */
export class Vehicle {
  x = LANE / 2; z = START_Z;
  /** Heading: 0 faces -Z, positive turns left (same sense as three.js rotation.y). */
  yaw = 0;
  v = 0; // forward speed, negative in reverse
  gear: 'D' | 'R' = 'D';
  vLat = 0; // sideways speed, left positive
  yawRate = 0;
  accel = 0; latAccel = 0;
  sliding = false;

  constructor(public grip = 0.9) {}

  step(dt: number, p: Pedals) {
    const throttle = clamp(p.throttle, 0, 1), brake = clamp(p.brake, 0, 1);
    const delta = clamp(p.steer, -1, 1) * MAX_ROAD_WHEEL;
    // Work in the direction of the selected gear, then flip the sign back at the end
    const dir = this.gear === 'R' ? -1 : 1, v = this.v * dir, mu = this.grip;

    const fzF = M * clamp((G * B - this.accel * H) / L, 1, G);
    const fzR = M * G - fzF;

    let drive = throttle * Math.min(5200, 95000 / Math.max(v, 1));
    if (brake < 0.05 && v < 1.8) drive += 1500 * (1 - v / 1.8); // automatic gearbox creep
    if (dir < 0) drive *= clamp((4.5 - v) / 1.5, 0, 1); // reverse is a slow gear
    drive = Math.min(drive, mu * fzF);
    const braking = brake * brake * 0.4 + brake * 0.6; // gentle first bite
    const bF = Math.min(braking * 0.68 * M * G, mu * fzF); // ABS holds each axle at the limit
    const bR = Math.min(braking * 0.32 * M * G, mu * fzR);
    const resist = v > 0 ? 180 + 0.42 * v * v + (throttle < 0.02 && v > 2.5 ? 250 : 0) : 0;

    const ax = (drive - bF - bR - resist) / M;
    let next = v + ax * dt;
    if (next <= 0 && drive < bF + bR + 180) next = 0;
    next = Math.max(0, next); this.v = next * dir || 0;
    const measured = ((next - v) / dt) * dir;
    this.accel += (measured - this.accel) * Math.min(1, dt * 12);

    // Below walking pace tyres roll without slip; blend to the dynamic model above it.
    const rKin = (this.v * Math.tan(delta)) / L;
    const w = clamp((this.v - 2) / 3, 0, 1);
    const left = (fx: number, fz: number) => Math.sqrt(Math.max(0.09, 1 - (fx / (mu * fz)) ** 2)) * mu * fz;
    let r = rKin, lat = B * rKin;
    this.sliding = false;
    if (w > 0) {
      const aF = Math.atan2(this.vLat + A * this.yawRate, this.v) - delta;
      const aR = Math.atan2(this.vLat - B * this.yawRate, this.v);
      const limF = left(drive - bF, fzF), limR = left(bR, fzR);
      const fyF = -limF * Math.tanh((STIFFNESS * fzF * aF) / limF);
      const fyR = -limR * Math.tanh((STIFFNESS * fzR * aR) / limR);
      this.sliding = Math.max(Math.abs(fyF) / limF, Math.abs(fyR) / limR) > 0.97;
      const dynLat = this.vLat + ((fyF * Math.cos(delta) + fyR) / M - this.yawRate * this.v) * dt;
      const dynR = this.yawRate + ((A * fyF * Math.cos(delta) - B * fyR) / IZ) * dt;
      lat = lat * (1 - w) + dynLat * w;
      r = r * (1 - w) + dynR * w;
    }
    // Stability control: ease the car back when it rotates faster than its tyres can carry it.
    const rMax = (1.05 * mu * G) / Math.max(this.v, 3);
    if (Math.abs(r) > rMax) { r = Math.sign(r) * rMax; lat *= 1 - Math.min(1, dt * 6); }
    this.vLat = lat; this.yawRate = r;
    this.latAccel += (r * this.v - this.latAccel) * Math.min(1, dt * 8);

    this.yaw += r * dt;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    this.x += (-s * this.v - c * lat) * dt;
    this.z += (-c * this.v + s * lat) * dt;
  }

  /** Puts the car back to an earlier pose at rest, for example after a bump. */
  settle(x: number, z: number, yaw: number) { this.x = x; this.z = z; this.yaw = yaw; this.v = this.vLat = this.yawRate = 0; }

  /** World point `f` metres ahead of and `r` metres right of the centre of mass. */
  point(f: number, r: number): [number, number] {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    return [this.x - s * f + c * r, this.z - c * f - s * r];
  }
  corners() {
    return [this.point(FRONT, HALF_WIDTH), this.point(FRONT, -HALF_WIDTH),
      this.point(-REAR, -HALF_WIDTH), this.point(-REAR, HALF_WIDTH)];
  }
  extent() {
    const c = this.corners(), xs = c.map(p => p[0]), zs = c.map(p => p[1]);
    return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
  }
}

/** Separating-axis test between two rectangles given as corners in order. */
export function overlap(a: number[][], b: number[][]) {
  return ![a, b].some(q => [0, 1].some(i => {
    const nx = q[i + 1][0] - q[i][0], nz = q[i + 1][1] - q[i][1], f = (p: number[]) => p[0] * nx + p[1] * nz;
    const A = a.map(f), B = b.map(f);
    return Math.max(...A) < Math.min(...B) || Math.max(...B) < Math.min(...A);
  }));
}
