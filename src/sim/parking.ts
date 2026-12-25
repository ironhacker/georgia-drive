import { CAR_GAP, SPOT_Z } from './lot';
import { Review } from './monitor';
import { YardRule } from './rules';
import { DEG, RADIUS, REACT, YardOptions, YardSim } from './yard';

const INCH = 0.0254;
/** Center of mass position beside the space at which to start each turn, in metres past the space's center. */
const TURN_IN = 3.1, BACK_FROM = -6, PARALLEL_FROM = -6;
/** Inches to leave at the curb when swinging in. */
const LEFT_GAP = 6;
/** Angle at which to bring the wheel back. Any sooner and the car stays crooked. */
const UNWIND_AT = 12;

/** Practice parking in one space. */
export class ParkSim extends YardSim {
  private signaled = false; private committed = false; private maxYaw = 0;
  private aligned = false; private restart = false; private shuffled = false; private deep = false; private retried = false;

  constructor(options: YardOptions) {
    super(options);
    this.say('start', { pullin: 'Park nose first in the green space on your right.', backin: 'Back into the green space on your right.', parallel: 'Parallel park in the green space on your right.' }[options.bay as 'pullin' | 'backin' | 'parallel'] +
      (options.guided ? ' Signal right and creep forward.' : ' Shift into Park when you are done.'));
  }
  protected bumped() { this.shuffled = true; }
  protected watch() {
    const v = this.vehicle;
    if (this.signal === 'right') this.signaled = true;
    if (!this.committed && (Math.abs(v.yaw) > 20 * DEG || this.reversed)) { this.committed = true; if (!this.signaled) this.flag('parkSignal', 'You moved toward the space without signaling right.'); }
    this.maxYaw = Math.max(this.maxYaw, v.yaw);
  }

  /** Reference points a driving instructor would call out, said once each as the car reaches them. */
  protected coach() {
    const here = this.here, v = this.vehicle, past = v.z - SPOT_Z, turn = Math.abs(v.yaw) / DEG, R = v.gear === 'R', bay = this.options.bay;
    const finish = this.finish;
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
    const good: Partial<Record<YardRule, string>> = {
      inside: 'All four corners between the lines.', straight: 'Square with the space.', curb: `Right wheels ${Math.max(0, inches)} inches away. The legal limit is 12.`, contact: gap >= 0 ? 'You touched nothing.' : '',
      behind: this.reversed ? 'You looked behind you first.' : 'No backing needed.', slow: 'Slow and controlled.', parkSignal: 'You signaled first.',
    };
    return this.result(this.findings(['inside', parallel ? 'curb' : 'straight', 'contact', 'behind', 'slow', 'parkSignal'], good, ['inside', 'straight', 'curb']));
  }
}
