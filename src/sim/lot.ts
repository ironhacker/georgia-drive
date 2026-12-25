import { FT } from './layout';
import type { TrafficCar } from './traffic';

/** Practice areas for low-speed skills, in metres. The learner starts facing -Z. */
export type Bay = 'pullin' | 'backin' | 'parallel' | 'backing' | 'turnabout';
export const AISLE = 3.65; // half width: a 24 ft aisle
export const SPOT_Z = 20;
/** Space between the marked parallel space and the cars around it. */
export const CAR_GAP = 1;
/** Straight-line backing: half the lane width, and how far to go. */
export const LANE_HALF = 6 * FT, BACK_DISTANCE = 50 * FT;
export interface Lot {
  bay: Bay; spot: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** Curbs the wheels must not cross. */
  minX: number; maxX: number; start: { x: number; z: number }; cars: TrafficCar[]; cones: [number, number][];
  /** A street has curbs that bumpers may hang over. */ street: boolean;
}

export function makeLot(bay: Bay): Lot {
  const cars: TrafficCar[] = [];
  const park = (x: number, z: number, yaw: number) => cars.push({ id: cars.length, dir: 1, x, z, v: 0, yaw, braking: false, look: (cars.length * 0.377 + 0.11) % 1 });
  if (bay === 'backing') {
    const start = { x: 0, z: SPOT_Z - 6 }, minZ = start.z + BACK_DISTANCE - 2.3, cones: [number, number][] = [];
    for (let z = start.z - 3; z < minZ + 9; z += 3) for (const s of [-1, 1]) cones.push([s * (LANE_HALF + 0.35), z]);
    for (const [x, z, yaw] of [[-7.6, 8, 0], [-7.6, 14.5, Math.PI], [7.6, 31, 0], [7.6, 11, Math.PI]]) park(x, z, yaw);
    return { bay, spot: { minX: -LANE_HALF, maxX: LANE_HALF, minZ, maxZ: minZ + 8 }, minX: -9, maxX: 9, start, cars, cones, street: false };
  }
  if (bay === 'turnabout') {
    const half = 15 * FT;
    return { bay, spot: { minX: -half, maxX: 0, minZ: SPOT_Z + 5, maxZ: SPOT_Z + 14 }, minX: -half, maxX: half, start: { x: half - 0.92 - 0.35, z: SPOT_Z }, cars, cones: [], street: true };
  }
  if (bay === 'parallel') {
    // The Georgia road test space: 22 ft long, 10 ft wide
    const half = 11 * FT, maxX = AISLE + 10 * FT, x = maxX - 0.25 - 0.92;
    for (const i of [0, 1]) for (const s of [-1, 1]) park(x, SPOT_Z + s * (half + CAR_GAP + 2.3 + i * 6.2), 0);
    for (const z of [2, 14, 27, 40]) park(-AISLE - 1.3, z, Math.PI);
    return { bay, spot: { minX: AISLE, maxX, minZ: SPOT_Z - half, maxZ: SPOT_Z + half }, minX: -AISLE - 2.6, maxX, start: { x: x - 1.84 - 0.95, z: SPOT_Z + 22 }, cars, cones: [], street: true };
  }
  const W = 2.9, D = 5.5, half = W / 2;
  for (let i = -6; i <= 6; i++) {
    // Leave room on the far side when learning to pull in nose first
    if (i !== 0 && !(bay === 'pullin' && i === -1) && i !== 4 && i !== -5) park(AISLE + D / 2 + 0.1, SPOT_Z + i * W, i % 2 ? Math.PI / 2 : -Math.PI / 2);
    if (i !== 3 && i !== -2 && i !== -3) park(-AISLE - D / 2 - 0.1, SPOT_Z + i * W, i % 3 ? Math.PI / 2 : -Math.PI / 2);
  }
  return { bay, spot: { minX: AISLE, maxX: AISLE + D, minZ: SPOT_Z - half, maxZ: SPOT_Z + half }, minX: -AISLE - D - 0.3, maxX: AISLE + D + 0.3, start: { x: 0, z: SPOT_Z + 22 }, cars, cones: [], street: false };
}
