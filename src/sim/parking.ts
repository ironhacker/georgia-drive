import { MPH, Signal } from './layout';
import { Bay, CAR_GAP, Lot, makeLot, SPOT_Z } from './lot';
import { End, Finding, Review } from './monitor';
import { ParkRule } from './rules';
import { Input, Lesson, STEP } from './sim';
import { carCorners } from './traffic';
import { overlap, Vehicle } from './vehicle';

const DEG = Math.PI / 180, INCH = 0.0254;
/** Center of mass position beside the space at which to start each turn, in metres past the space's center. */
const TURN_IN = 3.1, BACK_FROM = -6, PARALLEL_FROM = -6;
/** Turning radius of the rear axle at full lock, and how far ahead a cue has to come for a person to act on it. */
const LEFT_GAP = 6, RADIUS = 3.86, REACT = 1.2;
/** Angle at which to bring the wheel back. Any sooner and the car stays crooked. */
const UNWIND_AT = 12;

/** Practice parking in one space. Bumps are recorded, not fatal: the learner can pull out and correct. */
export class ParkSim implements Lesson {
  vehicle: Vehicle; lot: Lot; signal: Signal = 'off'; time = 0; line = ''; end: End | null = null; readonly limit = 10;
  /** Goes up by one at every bump, for sound and vibration. */
  bumps = 0;
  private acc = 0; private said = new Set<string>(); private path: [number, number][] = []; private lastPath = -1;
  private problems = new Map<ParkRule, { detail: string; at: [number, number] }>();
  private signaled = false; private committed = false; private reversed = false; private lookedBack = -9; private backing = false; private fast = 0; private touching = false; private maxYaw = 0;
  private tip = ''; private tipAt = 0; private aligned = false; private restart = false; private shuffled = false; private deep = false; private asked = ''; private retried = false;

  constructor(public options: { bay: Bay; rain: boolean; guided: boolean; /** How to select Park on this device. */ parkHow?: string }) {
    this.lot = makeLot(options.bay); this.vehicle = new Vehicle(options.rain ? 0.5 : 0.9);
    this.vehicle.settle(this.lot.start.x, this.lot.start.z, 0);
    this.say('start', { pullin: 'Park nose first in the green space on your right.', backin: 'Back into the green space on your right.', parallel: 'Parallel park in the green space on your right.' }[options.bay] +
      (options.guided ? ' Signal right and creep forward.' : ' Shift into Park when you are done.'));
  }
  get start() { return this.lot.start; }
  get cars() { return this.lot.cars; }
  idle() {}
  toggleSignal(s: 'left' | 'right') { this.signal = this.signal === s ? 'off' : s; }

  private get here() { const s = this.lot.spot, v = this.vehicle; return v.x > s.minX && v.x < s.maxX && v.z > s.minZ && v.z < s.maxZ; }

  /** Finishes the exercise. Nothing else does, so the learner can stop and think for as long as they like. */
  park() {
    if (this.end) return;
    if (Math.abs(this.vehicle.v) > 0.15) this.line = 'Stop fully before you shift into Park.';
    else if (!this.here) this.line = 'You are not in the green space yet.';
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
    v.step(STEP, input);

    const corners = v.corners(), car = this.cars.some(c => Math.abs(c.x - v.x) < 7 && Math.abs(c.z - v.z) < 7 && overlap(corners, carCorners(c)));
    // Bumpers may hang over a street curb; tyres may not cross it
    const edge = this.options.bay === 'parallel' ? [v.point(1.2, 0.86), v.point(1.2, -0.86), v.point(-1.5, 0.86), v.point(-1.5, -0.86)] : corners;
    const curb = edge.some(p => p[0] > this.lot.maxX || p[0] < this.lot.minX);
    if (car || curb) {
      v.settle(...was);
      if (!this.touching) { this.bumps++; this.flag('contact', car ? 'You touched another car. Go slower and leave more room.' : 'You hit the curb. Stop a little sooner.'); this.line = `That was a bump. ${v.gear === 'R' ? 'Shift to drive and pull forward' : 'Shift to reverse and ease back'} a little.`; this.shuffled = true; }
      this.touching = true; this.tip = ''; this.tipAt = this.time + 2; this.asked = v.gear;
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

    if (this.options.guided) this.coach(this.here);
  }

  private flag(id: ParkRule, detail: string) { if (!this.problems.has(id)) this.problems.set(id, { detail, at: [this.vehicle.x, this.vehicle.z] }); }
  private say(key: string, text: string) { if (!this.said.has(key)) { this.said.add(key); this.line = text; } }

  /** Reference points a driving instructor would call out, said once each as the car reaches them. */
  private coach(here: boolean) {
    const v = this.vehicle, past = v.z - SPOT_Z, turn = Math.abs(v.yaw) / DEG, R = v.gear === 'R', bay = this.options.bay;
    const finish = `Stop, then shift into Park. ${this.options.parkHow ?? ''}`.trim();
    if (bay === 'pullin') {
      if (this.said.has('turn') && R && turn < 12 && past > 4) this.again();
      if (!R && past < TURN_IN + 0.5) this.say('turn', 'Now turn the wheel all the way right, slowly.');
      if (turn > 68) this.say('straight', 'Nearly square. Straighten the wheel.');
      if (here && turn > 80) this.say('stop', `Ease in before the curb. ${finish}`);
      return;
    }
    const from = bay === 'backin' ? BACK_FROM : PARALLEL_FROM;
    // Pulled back out for another try: give all the cues again
    if (this.said.has('back') && !R && turn < 15 && past < -3 && v.x < this.lot.start.x + 0.8) this.again();
    if (!R && past < from + 0.5) this.say('stop', 'Stop here and shift into reverse.');
    // Rolling too far forward is fine: the turn cue waits until the car has backed up to the right place
    const ready = past > from - 0.4;
    if (R && this.said.has('stop') && !this.said.has('back')) {
      this.say('back', ready ? 'Turn and look behind you. Wheel all the way right, then back up slowly.' : 'Turn and look behind you, then back up slowly and straight.');
      if (ready) this.said.add('right');
    }
    if (R && this.said.has('back') && ready) this.say('right', 'Now turn the wheel all the way right.');
    if (bay === 'backin') {
      if (turn > 68) this.say('straight', 'Nearly square. Straighten the wheel and keep backing.');
      if (here && turn > 80) this.say('end', `Ease back before the curb. ${finish}`);
      return;
    }
    if (R && v.yaw > 12 * DEG) this.say('ready', 'Slowly now. Get ready to turn left.');
    if (R && v.yaw > 25 * DEG && this.gapAhead(REACT) < LEFT_GAP) this.say('left', 'Stop. Turn the wheel all the way left, then keep backing.');
    // A learner who turns left early still needs help with the rest
    if (this.maxYaw > 20 * DEG && v.yaw < this.maxYaw - 6 * DEG) this.said.add('left');
    if (this.said.has('left')) { if (v.yaw > 20 * DEG && !this.shuffled) this.swing(R); else this.straighten(past, v.yaw / DEG, R, finish); }
  }
  /** The rule is about the right wheels, so this measures from the farther one. */
  private curbInches() { return (this.lot.spot.maxX - Math.min(this.vehicle.point(1.2, 0.86)[0], this.vehicle.point(-1.5, 0.86)[0])) / INCH; }
  /** Inches left to the curb if the driver goes on like this for `react` seconds, then backs in with the wheel full left. */
  private gapAhead(react: number) {
    const v = this.vehicle, back = Math.max(0, -v.v) * react, yaw = v.yaw + Math.max(0, v.yawRate) * react;
    const x = v.point(-1.5, 0)[0] + back * Math.sin((v.yaw + yaw) / 2) + RADIUS * (1 - Math.cos(yaw)) + 0.92;
    return (this.lot.spot.maxX - x) / INCH;
  }
  /** Small corrections while the tail swings in, so a cue taken early or late still ends beside the curb. */
  private swing(R: boolean) {
    const gap = this.gapAhead(0);
    if (R && !this.deep && gap < -6) { this.deep = true; this.now('deep', 'Stop. A little too deep. Shift to drive, turn the wheel right, and pull forward a little.', true); }
    else if (this.deep && !R && gap > -2) { this.deep = false; this.retried = true; this.now('swing', 'Stop. Shift to reverse, wheel all the way left, and back up.', true); }
    else if (R && !this.deep && !this.retried && gap > 14 && this.vehicle.yawRate < -0.05) this.now('room', 'You have room. Straighten the wheel for a moment and keep backing.');
    else if (R && this.tip === 'room' && this.gapAhead(0.7) < LEFT_GAP) this.now('swing', 'Now all the way left again.', true);
  }
  private again() { this.said.clear(); this.said.add('start'); this.maxYaw = 0; this.tip = ''; this.restart = this.aligned = this.shuffled = this.deep = this.retried = false; this.asked = ''; }

  /** The end of a parallel park. These follow what the car is doing, so they can change back and forth. */
  private straighten(past: number, yaw: number, R: boolean, finish: string) {
    if (this.restart) return;
    const c = this.vehicle.corners(), s = this.lot.spot, turn = Math.abs(yaw), gap = (s.maxX - Math.max(...c.map(p => p[0]))) / INCH;
    const behind = s.maxZ + CAR_GAP - Math.max(...c.map(p => p[1]));
    // One degree of angle puts the front wheel about 2 inches farther from the curb
    this.aligned = turn < (this.aligned ? 3 : 1.8);
    const front = Math.min(...c.map(p => p[1])) - (s.minZ - CAR_GAP);
    const middle = Math.abs(past + 0.1) < (this.tip === 'done' ? 0.9 : 0.6);
    if (R && behind < 0.7) this.now('close', 'Stop. The car behind is close. Shift to drive and pull forward.', true);
    else if (gap < -1 && yaw < -2 && this.tip !== 'done') this.now(`nose${R}`, R ? 'Your nose is close to the curb. Steer right as you ease back.' : 'Stop. Your nose is close to the curb. Shift to reverse and steer right as you ease back.', true);
    else if ((turn < 9 && gap > 20) || (this.aligned && this.curbInches() > 18.5)) { this.now('far', 'You are too far from the curb. Shift to drive, pull out beside the front car, and try again.', true); this.restart = this.tip === 'far'; }
    else if (R && yaw > 4 && (this.tip !== 'unwind' || past < 0.9)) {
      if (this.shuffled) this.now('backLeft', 'Steer left as you ease back.', true);
      else if (this.tip === 'unwind' && this.vehicle.v < -0.1 && this.vehicle.yawRate > -0.04) this.now('more', 'Not quite straight. Steer left a little more.', true);
      else if (yaw < UNWIND_AT && this.tip !== 'more') this.now('unwind', 'Nearly straight. Bring the wheel back until the yellow mark is at the top.', true);
    }
    else if (this.aligned && middle) this.now('done', `Straight and centered. ${finish}`);
    else if (R) {
      if (past < -0.4) this.now('back', 'Wheel straight, and ease back to the middle.');
      else this.now('drive', 'Stop. Shift to drive, then pull forward slowly.', true);
    } else if ((this.shuffled = true) && (this.aligned ? past < -0.8 : front < 0.6)) this.now('over', 'Too far forward. Stop, shift to reverse and ease back.', true);
    else if (this.aligned) this.now('forward', 'You are straight. Yellow mark at the top, and roll forward to the middle.');
    else {
      const [side, nose] = yaw > 0 ? ['right', 'away from'] : ['left', 'at'], hard = turn > 7;
      this.now(`${side}${hard}`, `Your nose points ${nose} the curb. Steer ${hard ? 'well' : 'a little'} ${side} as you roll forward.`);
    }
  }
  /** Shows a tip when the situation changes, leaving time to hear the last one unless it is urgent. */
  private now(key: string, text: string, urgent = false) {
    // After asking for a gear change, wait for it instead of changing the advice
    if (this.asked === this.vehicle.gear && this.time < this.tipAt + 6) return;
    if (key === this.tip || (this.time < this.tipAt && !urgent)) return;
    this.asked = /shift to (drive|reverse)/i.test(text) ? this.vehicle.gear : '';
    this.tip = key; this.tipAt = this.time + 2.5; this.line = text;
  }

  review(): Review {
    const v = this.vehicle, s = this.lot.spot, c = v.corners(), parallel = this.options.bay === 'parallel', done = this.end === 'complete';
    const wide = done ? c.filter(([x, z]) => x < s.minX - 0.05 || x > s.maxX + (parallel ? 0.05 : 0.35) || z < s.minZ - 0.02 || z > s.maxZ + 0.02).length : 0;
    if (wide) this.flag('inside', `${wide} of your 4 corners ${wide === 1 ? 'is' : 'are'} outside the lines. Pull out and straighten before backing in.`.replace(' before backing in', ''));
    const mod = ((v.yaw / DEG) % 180 + 180) % 180, off = parallel ? Math.min(mod, 180 - mod) : Math.abs(mod - 90);
    const gap = s.maxX - Math.max(...c.map(p => p[0])), inches = Math.round(this.curbInches());
    if (done && !parallel && off > 6) this.flag('straight', `You are ${Math.round(off)}° off square. Straighten the wheel sooner.`);
    if (done && parallel && (inches > 12 || off > 6)) this.flag('curb', inches > 18 ? `${inches} inches away. The limit is 18 on the road test and 12 by law.`
      : inches > 12 ? `${inches} inches away. Fine for the road test (18), but the law says 12.`
      : 'You are close enough, but parked at an angle. Steer gently toward the curb or away from it as you pull forward.');
    const facing = Math.sin(v.yaw);
    if (done && this.options.bay === 'backin' && facing < 0) this.flag('inside', 'You drove in nose first. This exercise is backing in.');
    const good: Record<ParkRule, string> = {
      inside: 'All four corners between the lines.', straight: 'Square with the space.', curb: `Right wheels ${Math.max(0, inches)} inches away. The legal limit is 12.`, contact: gap >= 0 ? 'You touched nothing.' : '',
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
