import { FT } from './layout';
import { BACK_DISTANCE, LANE_HALF } from './lot';
import { Review } from './monitor';
import { Input, STEP } from './sim';
import { DEG, RADIUS, REACT, YardOptions, YardSim } from './yard';

/** Straight-line backing: 50 feet in reverse between two rows of cones. */
export class BackingSim extends YardSim {
  private away = 0;
  constructor(options: YardOptions) {
    super(options);
    this.waiting = true;
    // Never quite straight to begin with, so there is always something small to correct
    this.vehicle.settle(this.start.x, this.start.z, (options.seed ?? 0) % 2 ? 1.3 * DEG : -1.3 * DEG);
    this.say('start', 'Back up 50 feet, straight, to the green area behind you.' + (options.guided ? ' Hold the brake and shift into reverse.' : ' Shift into Park when you are done.'));
  }
  private get moved() { return this.vehicle.z - this.start.z; }
  protected get here() { return this.moved > BACK_DISTANCE - 0.2; }
  protected notThere() { return `Keep going. About ${Math.max(1, Math.round((BACK_DISTANCE - this.moved) / FT))} feet left.`; }

  protected watch(input: Input) {
    const v = this.vehicle, out = v.corners().find(([x, z]) => Math.abs(x) > LANE_HALF || z > this.lot.spot.maxZ);
    if (out) this.flag('lines', out[1] > this.lot.spot.maxZ ? 'You backed past the end of the green area.' : `You crossed the line on the ${out[0] > 0 ? 'right' : 'left'}. Make small corrections early.`);
    if (Math.abs(v.yaw) > 7 * DEG) this.flag('backStraight', 'The car swung more than 7° off straight. Use smaller turns of the wheel.');
    this.away = v.v < -0.12 && Math.abs(input.gazeYaw) < 60 * DEG ? this.away + STEP : 0;
    if (this.away > 3) this.flag('behind', 'You looked away from the back for more than 3 seconds while moving.');
  }
  protected coach() {
    const v = this.vehicle;
    if (this.here) return this.now('done', `That is 50 feet. ${this.finish}`, true);
    if (v.gear === 'D') { if (this.said.has('look')) this.now('gear', 'Shift to reverse to keep going.'); return; }
    if (!this.said.has('look')) { this.say('look', 'Turn and look out the back window. Ease off the brake, and keep looking back.'); this.tipAt = this.time + 3.5; return; }
    // Where the back of the car will be a few metres from now, if nothing changes
    const drift = v.point(-2.4, 0)[0] + Math.sin(v.yaw) * 4;
    if (Math.abs(drift) > 0.3) { const side = drift > 0 ? 'left' : 'right'; this.now(side, `The back is drifting ${drift > 0 ? 'right' : 'left'}. Steer a little ${side}.`); }
    else if (Math.abs(drift) < 0.14 && (this.tip === 'left' || this.tip === 'right')) this.now('center', 'Good. Now straighten the wheel.', true);
  }
  review(): Review {
    return this.result(this.findings(['distance', 'lines', 'backStraight', 'contact', 'behind', 'slow'], {
      distance: 'You backed up the full 50 feet.', lines: 'You stayed in the lane.', backStraight: 'Smooth and straight.', contact: 'You touched nothing.',
      behind: 'You kept looking behind you.', slow: 'Slow and controlled. The road test limit is 10 mph.',
    }, ['distance', 'lines', 'backStraight', 'behind']));
  }
}

/** Distance from the turning center to the outer front tyre at full lock. */
const SWEEP = Math.hypot(RADIUS + 0.86, 2.7);

/** Turnabout: a three-point turn in a 30 ft street. */
export class TurnaboutSim extends YardSim {
  private moves = 0; private way = 0; private signaled = false; private lookedLeft = -9;
  constructor(options: YardOptions) {
    super(options); this.waiting = true;
    this.say('start', 'Turn the car around in three moves, and stop in the green area.' + (options.guided ? ' First, signal left.' : ' Shift into Park when you are done.'));
  }
  protected watch(input: Input) {
    const v = this.vehicle, way = v.v > 0.12 ? 1 : v.v < -0.12 ? -1 : 0;
    if (input.gazeYaw > 60 * DEG) this.lookedLeft = this.time;
    if (this.signal === 'left') this.signaled = true;
    if (way && !this.moves) {
      if (!this.signaled) this.flag('parkSignal', 'You pulled out without signaling left.');
      if (this.time - this.lookedLeft > 4) this.flag('shoulder', 'You pulled out without looking over your left shoulder.');
    }
    if (way && way !== this.way) { this.way = way; this.moves++; }
  }
  /** Room left at the far curb if the car now went forward with the wheel full left. */
  private get clearance() { const v = this.vehicle; return v.point(-1.5, 0)[0] - RADIUS * Math.cos(v.yaw) - SWEEP - this.lot.minX; }

  protected coach() {
    const v = this.vehicle, deg = v.yaw / DEG, R = v.gear === 'R', side = Math.max(0, Math.sin(v.yaw)), ahead = Math.abs(v.v) * REACT * side;
    if (!this.moves && !R) { if (this.signaled) this.now('left', 'Look over your left shoulder. Wheel all the way left, then a little gas.'); return; }
    if (R) {
      const gap = this.lot.maxX - Math.max(v.point(-1.5, 0.86)[0], v.point(-1.5, -0.86)[0]) - ahead;
      if (gap < 0.3 || (this.clearance > 0.35 && deg > 60)) this.now('drive', 'Stop. Shift to drive.', true);
      else this.now('back', 'Look behind you. Wheel all the way right, then back up slowly.', true);
      return;
    }
    const gap = Math.min(v.point(1.2, 0.86)[0], v.point(1.2, -0.86)[0]) - this.lot.minX - ahead;
    if (deg < 150 && gap < 0.35 && this.clearance < 0.1) this.now('reverse', 'Stop before the curb. Shift to reverse.', true);
    else if (deg < 160) { if (this.reversed) this.now('left2', 'Wheel all the way left, then pull forward slowly.', true); }
    else if (this.here && Math.abs(deg - 180) < 8) this.now('done', `You are facing the other way. ${this.finish}`, true);
    else if (!this.said.has('unwind')) { this.said.add('unwind'); this.now('unwind', 'Nearly around. Straighten the wheel and roll into the green area.', true); }
    else if (deg < 175) this.now('more', 'Steer a little left.');
    else if (deg > 185) this.now('less', 'Steer a little right.');
    else this.now('roll', 'Straight. Roll forward into the green area.');
  }
  review(): Review {
    const v = this.vehicle, off = Math.abs(v.yaw / DEG - 180), done = this.end === 'complete', over = v.corners().some(([x]) => x > 0.1);
    if (done && (off > 12 || over)) this.flag('turned', off > 90 ? 'You are still facing the way you started.' : over ? 'You finished over the center line. Keep to the right half.' : `You stopped ${Math.round(off)}° off straight.`);
    if (done && this.moves > 3) this.flag('moves', `It took ${this.moves} moves. Use the full width of the street and turn the wheel all the way each time.`);
    return this.result(this.findings(['turned', 'moves', 'contact', 'behind', 'shoulder', 'parkSignal'], {
      turned: 'You are in the right lane, facing the other way.', moves: this.moves < 3 ? `You did it in ${this.moves}.` : 'Forward, back, forward.', contact: 'You touched no curbs.',
      behind: 'You looked behind you first.', shoulder: 'You checked over your left shoulder.', parkSignal: 'You signaled first.',
    }, ['turned', 'moves', 'behind', 'shoulder', 'parkSignal']));
  }
}
