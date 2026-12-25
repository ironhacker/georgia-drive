import { MPH, Signal } from './layout';
import { Bay, Lot, makeLot, SPOT_Z } from './lot';
import { End, Finding, Review } from './monitor';
import { ParkRule } from './rules';
import { Input, Lesson, STEP } from './sim';
import { carCorners } from './traffic';
import { overlap, Vehicle } from './vehicle';

const DEG = Math.PI / 180, INCH = 0.0254, HOLD = 1.5;
/** Center of mass position beside the space at which to start each turn, in metres past the space's center. */
const TURN_IN = 3.1, BACK_FROM = -6, PARALLEL_FROM = -5.6;

/** Practice parking in one space. Bumps are recorded, not fatal: the learner can pull out and correct. */
export class ParkSim implements Lesson {
  vehicle: Vehicle; lot: Lot; signal: Signal = 'off'; time = 0; line = ''; end: End | null = null; readonly limit = 10;
  /** Goes up by one at every bump, for sound and vibration. */
  bumps = 0;
  private acc = 0; private hold = 0; private said = new Set<string>(); private path: [number, number][] = []; private lastPath = -1;
  private problems = new Map<ParkRule, { detail: string; at: [number, number] }>();
  private signaled = false; private committed = false; private reversed = false; private lookedBack = -9; private backing = false; private fast = 0; private touching = false; private maxYaw = 0;

  constructor(public options: { bay: Bay; rain: boolean; guided: boolean }) {
    this.lot = makeLot(options.bay); this.vehicle = new Vehicle(options.rain ? 0.5 : 0.9);
    this.vehicle.settle(this.lot.start.x, this.lot.start.z, 0);
    this.say('start', { pullin: 'Park nose first in the green space on your right.', backin: 'Back into the green space on your right.', parallel: 'Parallel park in the green space on your right.' }[options.bay] +
      (options.guided ? ' Signal right and creep forward.' : ''));
  }
  get start() { return this.lot.start; }
  get cars() { return this.lot.cars; }
  idle() {}
  toggleSignal(s: 'left' | 'right') { this.signal = this.signal === s ? 'off' : s; }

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
    v.step(STEP, input);

    const corners = v.corners(), car = this.cars.some(c => Math.abs(c.x - v.x) < 7 && Math.abs(c.z - v.z) < 7 && overlap(corners, carCorners(c)));
    // Bumpers may hang over a street curb; tyres may not cross it
    const edge = this.options.bay === 'parallel' ? [v.point(1.2, 0.86), v.point(1.2, -0.86), v.point(-1.5, 0.86), v.point(-1.5, -0.86)] : corners;
    const curb = edge.some(p => p[0] > this.lot.maxX || p[0] < this.lot.minX);
    if (car || curb) {
      v.settle(...was);
      if (!this.touching) { this.bumps++; this.flag('contact', car ? 'You touched another car. Go slower and leave more room.' : 'You hit the curb. Stop a little sooner.'); this.line = 'That was a bump. Go back the other way and try again.'; }
      this.touching = true;
    } else if (Math.abs(v.v) > 0.3) this.touching = false;
    if (Math.abs(v.z - SPOT_Z) > 40) { this.end = 'offroad'; this.flag('inside', 'You left the practice area.'); return; }

    if (this.time - this.lastPath > 0.15) { this.path.push([v.x, v.z]); this.lastPath = this.time; }
    if (Math.abs(input.gazeYaw) > 60 * DEG) this.lookedBack = this.time;
    if (v.v < -0.12 && !this.backing) {
      this.backing = this.reversed = true;
      if (this.time - this.lookedBack > 3) this.flag('behind', 'You started backing without turning to look behind you.');
    }
    if (this.signal === 'right') this.signaled = true;
    if (!this.committed && (Math.abs(v.yaw) > 20 * DEG || this.reversed)) { this.committed = true; if (!this.signaled) this.flag('parkSignal', 'You moved toward the space without signaling right.'); }
    this.fast = v.v > 11 * MPH || v.v < -5.5 * MPH ? this.fast + STEP : 0;
    if (this.fast > 0.7) this.flag('slow', v.v < 0 ? 'You backed up faster than 5 mph.' : 'You went faster than 10 mph in the parking area.');
    this.maxYaw = Math.max(this.maxYaw, v.yaw);

    const s = this.lot.spot, here = v.x > s.minX && v.x < s.maxX && v.z > s.minZ && v.z < s.maxZ;
    this.hold = here && v.v === 0 && input.brake > 0.12 ? this.hold + STEP : 0;
    if (this.hold > HOLD) this.end = 'complete';
    if (this.options.guided) this.coach(here);
  }

  private flag(id: ParkRule, detail: string) { if (!this.problems.has(id)) this.problems.set(id, { detail, at: [this.vehicle.x, this.vehicle.z] }); }
  private say(key: string, text: string) { if (!this.said.has(key)) { this.said.add(key); this.line = text; } }

  /** Reference points a driving instructor would call out, said once each as the car reaches them. */
  private coach(here: boolean) {
    const v = this.vehicle, past = v.z - SPOT_Z, turn = Math.abs(v.yaw) / DEG, R = v.gear === 'R', bay = this.options.bay;
    if (bay === 'pullin') {
      if (past < TURN_IN + 0.5) this.say('turn', 'Now turn the wheel all the way right, slowly.');
      if (turn > 68) this.say('straight', 'Nearly square. Straighten the wheel.');
      if (here && turn > 80) this.say('stop', 'Ease in and stop before the curb. Then hold the brake to finish.');
    } else {
      const from = bay === 'backin' ? BACK_FROM : PARALLEL_FROM;
      if (!this.reversed && past < from + 0.5) this.say('stop', 'Stop here and shift into reverse.');
      // Rolling too far forward is fine: the turn cue waits until the car has backed up to the right place
      const ready = past > from - 0.4;
      if (R && this.said.has('stop') && !this.said.has('back')) {
        this.say('back', ready ? 'Turn and look behind you. Wheel all the way right, then back up slowly.' : 'Turn and look behind you, then back up slowly and straight.');
        if (ready) this.said.add('right');
      }
      if (R && this.said.has('back') && ready) this.say('right', 'Now turn the wheel all the way right.');
      if (bay === 'backin') {
        if (turn > 68) this.say('straight', 'Nearly square. Straighten the wheel and keep backing.');
        if (here && turn > 80) this.say('end', 'Ease back and stop before the curb. Then hold the brake to finish.');
      } else {
        if (R && turn > 43) this.say('left', 'Stop. Turn the wheel all the way left, then keep backing.');
        if (this.said.has('left') && turn < 8) this.say('end', 'Straighten up, stop in the middle, then hold the brake to finish.');
      }
    }
  }

  review(): Review {
    const v = this.vehicle, s = this.lot.spot, c = v.corners(), parallel = this.options.bay === 'parallel', done = this.end === 'complete';
    const wide = done ? c.filter(([x, z]) => x < s.minX - 0.05 || x > s.maxX + (parallel ? 0.05 : 0.35) || z < s.minZ - 0.02 || z > s.maxZ + 0.02).length : 0;
    if (wide) this.flag('inside', `${wide} of your 4 corners ${wide === 1 ? 'is' : 'are'} outside the lines. Pull out and straighten before backing in.`.replace(' before backing in', ''));
    const mod = ((v.yaw / DEG) % 180 + 180) % 180, off = parallel ? Math.min(mod, 180 - mod) : Math.abs(mod - 90);
    const gap = s.maxX - Math.max(...c.map(p => p[0])), inches = Math.round((s.maxX - Math.min(c[0][0], c[3][0])) / INCH);
    if (done && !parallel && off > 6) this.flag('straight', `You are ${Math.round(off)}° off square. Straighten the wheel sooner.`);
    if (done && parallel && (inches > 12 || off > 6)) this.flag('curb', inches > 18 ? `${inches} inches from the curb. The road test allows 18 and the code says 12.`
      : inches > 12 ? `${inches} inches from the curb. Enough for the road test, but the code says 12.` : 'You are close enough, but parked at an angle.');
    const facing = Math.sin(v.yaw);
    if (done && this.options.bay === 'backin' && facing < 0) this.flag('inside', 'You drove in nose first. This exercise is backing in.');
    const good: Record<ParkRule, string> = {
      inside: 'All four corners between the lines.', straight: 'Square with the space.', curb: `${Math.max(0, inches)} inches from the curb, and parallel.`, contact: gap >= 0 ? 'You touched nothing.' : '',
      behind: this.reversed ? 'You looked behind you first.' : 'No backing needed.', slow: 'Slow and controlled.', parkSignal: 'You signaled first.',
    };
    const ids: ParkRule[] = ['inside', parallel ? 'curb' : 'straight', 'contact', 'behind', 'slow', 'parkSignal'];
    const findings = ids.map((id): Finding => {
      const p = this.problems.get(id);
      return p ? { id, status: 'fix', ...p } : !done && (id === 'inside' || id === 'straight' || id === 'curb') ? { id, status: 'skipped', detail: 'Not reached this time.' } : { id, status: 'pass', detail: good[id] };
    });
    return { end: this.end ?? 'complete', findings, path: this.path, routeNote: '', passed: done && findings.every(f => f.status === 'pass'), lot: { bay: this.options.bay, final: c } };
  }
}
