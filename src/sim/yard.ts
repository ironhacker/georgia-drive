import { MPH, Signal } from './layout';
import { Bay, Lot, makeLot, SPOT_Z } from './lot';
import { End, Finding, Review } from './monitor';
import { YardRule } from './rules';
import { Input, Lesson, STEP } from './sim';
import { carCorners } from './traffic';
import { overlap, Vehicle } from './vehicle';

export const DEG = Math.PI / 180;
/** Turning radius of the rear axle at full lock, and how far ahead a cue has to come for a person to act on it. */
export const RADIUS = 3.86, REACT = 1.2;
export interface YardOptions { bay: Bay; rain: boolean; guided: boolean; /** Varies the start a little. */ seed?: number; /** How to select Park on this device. */ parkHow?: string }

/** Low-speed practice away from traffic. Bumps are recorded, not fatal: the learner can correct and carry on. */
export abstract class YardSim implements Lesson {
  vehicle: Vehicle; lot: Lot; signal: Signal = 'off'; time = 0; line = ''; end: End | null = null; readonly limit = 10;
  /** Goes up by one at every bump, for sound and vibration. */
  bumps = 0;
  protected said = new Set<string>(); protected reversed = false; protected tip = ''; protected tipAt = 0; protected asked = '';
  /** Holds the car still, without the usual creep, until the driver presses the gas or lets go of the brake. */
  protected waiting = false; private braked = false;
  private acc = 0; private path: [number, number][] = []; private lastPath = -1; private lookedBack = -9; private backing = false; private fast = 0; private touching = false;
  private problems = new Map<YardRule, { detail: string; at: [number, number] }>();

  constructor(public options: YardOptions) {
    this.lot = makeLot(options.bay); this.vehicle = new Vehicle(options.rain ? 0.5 : 0.9);
    this.vehicle.settle(this.lot.start.x, this.lot.start.z, 0);
  }
  /** Checks that belong to one exercise, made every step. */
  protected abstract watch(input: Input): void;
  protected abstract coach(): void;
  abstract review(): Review;
  protected bumped() {}
  protected notThere() { return 'You are not in the green space yet.'; }

  get start() { return this.lot.start; }
  get cars() { return this.lot.cars; }
  idle() {}
  toggleSignal(s: 'left' | 'right') { this.signal = this.signal === s ? 'off' : s; }
  protected get finish() { return `Stop, then shift into Park. ${this.options.parkHow ?? ''}`.trim(); }

  protected get here() { const s = this.lot.spot, v = this.vehicle; return v.x > s.minX && v.x < s.maxX && v.z > s.minZ && v.z < s.maxZ; }

  /** Finishes the exercise. Nothing else does, so the learner can stop and think for as long as they like. */
  park() {
    if (this.end) return;
    if (Math.abs(this.vehicle.v) > 0.15) this.line = 'Stop fully before you shift into Park.';
    else if (!this.here) this.line = this.notThere();
    else this.end = 'complete';
  }

  /** Gears change only at a standstill. */
  shift() {
    const v = this.vehicle;
    if (Math.abs(v.v) > 0.15) { this.line = 'Stop fully before you change gear.'; return; }
    v.v = 0; v.gear = v.gear === 'D' ? 'R' : 'D'; this.backing = false;
  }

  advance(dt: number, input: Input) { this.acc = Math.min(this.acc + dt, 0.1); while (this.acc >= STEP) { this.tick(input); this.acc -= STEP; } }

  tick(input: Input) {
    if (this.end) return;
    const v = this.vehicle, was = [v.x, v.z, v.yaw] as const; this.time += STEP;
    if (input.brake > 0.05) this.braked = true;
    if (input.throttle > 0.02 || (this.braked && input.brake <= 0.05)) this.waiting = false;
    v.step(STEP, this.waiting ? { ...input, brake: 1 } : input);

    const corners = v.corners(), car = this.cars.some(c => Math.abs(c.x - v.x) < 7 && Math.abs(c.z - v.z) < 7 && overlap(corners, carCorners(c)));
    const cone = this.lot.cones.some(([x, z]) => Math.hypot(x - v.x, z - v.z) < 4 && overlap(corners, [[x - 0.15, z - 0.15], [x + 0.15, z - 0.15], [x + 0.15, z + 0.15], [x - 0.15, z + 0.15]]));
    // Bumpers may hang over a street curb; tyres may not cross it
    const edge = this.lot.street ? [v.point(1.2, 0.86), v.point(1.2, -0.86), v.point(-1.5, 0.86), v.point(-1.5, -0.86)] : corners;
    const curb = edge.some(p => p[0] > this.lot.maxX || p[0] < this.lot.minX);
    if (car || curb || cone) {
      v.settle(...was);
      if (!this.touching) { this.bumps++; this.flag('contact', car ? 'You touched another car. Go slower and leave more room.' : cone ? 'You touched a cone. Go slower and correct sooner.' : 'You hit the curb. Stop a little sooner.'); this.line = `That was a bump. ${v.gear === 'R' ? 'Shift to drive and pull forward' : 'Shift to reverse and ease back'} a little.`; this.bumped(); }
      this.touching = true; this.tip = ''; this.tipAt = this.time + 2; this.asked = v.gear;
    } else if (Math.abs(v.v) > 0.3) this.touching = false;
    if (Math.abs(v.z - SPOT_Z) > 40) { this.end = 'offroad'; this.flag('inside', 'You left the practice area.'); return; }

    if (this.time - this.lastPath > 0.15) { this.path.push([v.x, v.z]); this.lastPath = this.time; }
    if (Math.abs(input.gazeYaw) > 60 * DEG) this.lookedBack = this.time;
    if (v.v < -0.12 && !this.backing) {
      this.backing = this.reversed = true;
      if (this.time - this.lookedBack > 3) this.flag('behind', 'You started backing without turning to look behind you.');
    }
    this.fast = v.v > 11 * MPH || v.v < -5.5 * MPH ? this.fast + STEP : 0;
    if (this.fast > 0.7) this.flag('slow', v.v < 0 ? 'You backed up faster than 5 mph.' : 'You went faster than 10 mph in the parking area.');
    this.watch(input);
    if (this.options.guided) this.coach();
  }


  protected flag(id: YardRule, detail: string) { if (!this.problems.has(id)) this.problems.set(id, { detail, at: [this.vehicle.x, this.vehicle.z] }); }
  protected say(key: string, text: string) { if (!this.said.has(key)) { this.said.add(key); this.line = text; } }

  /** Shows a tip when the situation changes, leaving time to hear the last one unless it is urgent. */
  protected now(key: string, text: string, urgent = false) {
    // After asking for a gear change, wait for it instead of changing the advice
    if (this.asked === this.vehicle.gear && this.time < this.tipAt + 6) return;
    if (key === this.tip || (this.time < this.tipAt && !urgent)) return;
    this.asked = /shift to (drive|reverse)/i.test(text) ? this.vehicle.gear : '';
    this.tip = key; this.tipAt = this.time + 2.5; this.line = text;
  }

  /** Findings in the given order. `needed` lists checks that only count once the exercise is finished. */
  protected findings(ids: YardRule[], good: Partial<Record<YardRule, string>>, needed: YardRule[]) {
    return ids.map((id): Finding => {
      const p = this.problems.get(id);
      return p ? { id, status: 'fix', ...p } : this.end !== 'complete' && needed.includes(id) ? { id, status: 'skipped', detail: 'Not reached this time.' } : { id, status: 'pass', detail: good[id]! };
    });
  }
  protected result(findings: Finding[]): Review {
    return { end: this.end ?? 'complete', findings, path: this.path, routeNote: '', passed: this.end === 'complete' && findings.every(f => f.status === 'pass'), lot: { bay: this.options.bay, final: this.vehicle.corners() } };
  }
}
