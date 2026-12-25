import { FT, LANE, MAIN_LIMIT, MPH, Route, SIDE_LIMIT, Signal, STOP_LINE } from './layout';
import type { Bay } from './lot';
import { RULE_ORDER, RuleId } from './rules';
import { FRONT, HALF_WIDTH, Vehicle } from './vehicle';

export type Status = 'pass' | 'fix' | 'skipped';
export interface Finding { id: RuleId; status: Status; detail: string; at?: [number, number] }
export type End = 'complete' | 'crash' | 'offroad';
export interface Review { end: End; findings: Finding[]; path: [number, number][]; passed: boolean; routeNote: string; lot?: { bay: Bay; final: [number, number][] } }

const LOOK_ANGLE = (35 * Math.PI) / 180, LOOK_HOLD = 0.25;
const SPEED_MARGIN = 2 * MPH, STOPPED = 0.05;
const HARD = 2; // m/s² another driver may need before we call it failing to yield

/** Watches the drive and judges it. It sees only observable facts, never the controls. */
export class Monitor {
  stopped = false; crossedLine = false; entered = false;
  looks: ('L' | 'R')[] = [];
  path: [number, number][] = [];
  end: End | null = null;
  private problems = new Map<RuleId, { detail: string; at: [number, number] }>();
  private t = 0; private lastPath = -1;
  private stopShort = 0; private stoppedLate = false; private signalFrom = 0; private shown: Signal = 'off'; private turnPoint: [number, number] | null = null;
  private lookSide: 'L' | 'R' | null = null; private lookTime = 0;
  private speeding = 0; private worst = 0; private drifting = 0;
  private exit: Route | null = null;

  constructor(private route: Route) {}

  get checkedLeftRightLeft() {
    let want = 0;
    for (const l of this.looks) if (l === 'LRL'[want]) want++;
    return want >= 3;
  }
  has(id: RuleId) { return this.problems.has(id); }

  private flag(id: RuleId, detail: string, v: Vehicle) {
    if (!this.problems.has(id)) this.problems.set(id, { detail, at: [v.x, v.z] });
  }

  /** gazeYaw: head direction relative to the car, radians, left positive. */
  step(dt: number, v: Vehicle, signal: Signal, gazeYaw: number, demand: number, hit: boolean) {
    if (this.end) return;
    this.t += dt;
    if (this.t - this.lastPath > 0.2) { this.path.push([v.x, v.z]); this.lastPath = this.t; }
    const front = v.point(FRONT, 0)[1];

    if (hit) {
      this.flag('yield', 'You and another car reached the same spot. Wait for a longer gap.', v);
      this.end = 'crash';
      return;
    }

    // Stopping
    if (!this.crossedLine) {
      if (v.v < STOPPED && front < STOP_LINE + 15) {
        const short = front - STOP_LINE;
        if (short <= 4) this.stopped = true; else this.stopShort = short;
      }
      if (front < STOP_LINE - 0.15) {
        this.crossedLine = true;
        if (!this.stopped) this.flag('stop', this.stopShort
          ? `You stopped ${Math.round(this.stopShort / FT)} ft back, then rolled over the line. Stop again at the line.`
          : `You crossed the line at ${Math.max(1, Math.round(v.v / MPH))} mph. The wheels must stop completely.`, v);
      }
    } else if (!this.entered && !this.stopped && v.v < STOPPED && !this.stoppedLate) {
      this.stoppedLate = true;
      this.problems.delete('stop');
      this.flag('stop', 'You did stop, but past the line. Stop with your front bumper behind it.', v);
    }

    // Observation, from just before the line until entering the main road
    if (!this.entered && front < STOP_LINE + 5) {
      const side = gazeYaw > LOOK_ANGLE ? 'L' : gazeYaw < -LOOK_ANGLE ? 'R' : null;
      this.lookTime = side && side === this.lookSide ? this.lookTime + dt : 0;
      this.lookSide = side;
      if (side && this.lookTime >= LOOK_HOLD && this.looks[this.looks.length - 1] !== side) this.looks.push(side);
    }

    // Signalling, measured back from the edge of the main road
    if (!this.entered && signal !== this.shown) { this.shown = signal; this.signalFrom = front - LANE; }

    if (!this.entered && front < LANE) {
      this.entered = true;
      if (!this.checkedLeftRightLeft) {
        const seen = this.looks.map(l => (l === 'L' ? 'left' : 'right')).join(', ');
        this.flag('look', seen ? `You looked ${seen}. Check left, right, then left again.`
          : 'You pulled out without turning your head to check for traffic.', v);
      }
      this.turnPoint = [v.x, v.z];
    }

    // Yielding: did anyone have to brake for you?
    if (this.entered && Math.hypot(v.x, v.z) < 30 && demand > HARD)
      this.flag('yield', 'A driver had to brake hard for you. Wait for a longer gap.', v);

    // Speed
    const onMain = this.entered && Math.abs(v.x) > 8;
    const limit = onMain ? MAIN_LIMIT : SIDE_LIMIT;
    this.speeding = v.v > limit + SPEED_MARGIN ? this.speeding + dt : 0;
    if (this.speeding > 0) this.worst = Math.max(this.worst, v.v);
    if (this.speeding > 1) {
      this.problems.delete('speed');
      this.flag('speed', `You reached ${Math.round(this.worst / MPH)} mph in a ${Math.round(limit / MPH)} mph zone.`, v);
    }

    // Lane keeping: offset is distance right of the centre line for the leg being driven
    let offset: number | null = null;
    if (!this.entered && v.z > STOP_LINE + 4) offset = v.x;
    else if (this.entered && v.x > 14) { offset = v.z; this.exit = 'right'; }
    else if (this.entered && v.x < -14) { offset = -v.z; this.exit = 'left'; }
    else if (this.entered && v.z < -14) { offset = v.x; this.exit = 'straight'; }
    const over = offset !== null && offset - HALF_WIDTH < -0.1, off = offset !== null && offset + HALF_WIDTH > LANE + 0.35;
    this.drifting = over || off ? this.drifting + dt : 0;
    if (this.drifting > 0.3) this.flag('lane', over ? 'You crossed the center line into the oncoming lane.'
      : 'You drifted off the right edge of the lane.', v);

    const onSide = Math.abs(v.x) < 9, onMainRoad = Math.abs(v.z) < 9;
    if ((!onSide && !onMainRoad) || v.z > 125) {
      this.flag('lane', 'You left the road.', v);
      this.end = 'offroad';
    } else if (this.exit && Math.max(Math.abs(v.x), Math.abs(v.z)) > 55) this.end = 'complete';
  }

  /** Judged on where the car actually went, so a missed turn is not also marked as a bad signal. */
  private signalProblem(): string | null {
    if (!this.turnPoint) return null;
    const went = this.exit ?? this.route, s = this.shown;
    if (went === 'straight') return s === 'off' ? null : 'Your signal was on, but you went straight. That misleads other drivers.';
    if (s === 'off') return `You turned without a ${went} signal.`;
    if (s !== went) return `You signaled ${s} but turned ${went}.`;
    return this.signalFrom >= 100 * FT ? null : `Your signal was on for ${Math.round(this.signalFrom / FT)} ft before the turn. It needs 100 ft.`;
  }

  review(): Review {
    const signal = this.signalProblem();
    if (signal) this.problems.set('signal', { detail: signal, at: this.turnPoint! });
    const good: Partial<Record<RuleId, string>> = {
      stop: 'Complete stop behind the line.', yield: 'Nobody had to brake hard for you.', look: 'You checked left, right, left.',
      signal: (this.exit ?? this.route) === 'straight' ? 'No signal needed going straight.' : 'Signal on in plenty of time.',
      speed: 'Within the limit throughout.', lane: 'Stayed in the correct lane.',
    };
    const findings = RULE_ORDER.map((id): Finding => {
      const p = this.problems.get(id);
      if (p) return { id, status: 'fix', ...p };
      const reached = this.entered || id === 'speed' || id === 'lane';
      return reached ? { id, status: 'pass', detail: good[id]! } : { id, status: 'skipped', detail: 'Not reached this time.' };
    });
    const routeNote = this.exit && this.exit !== this.route
      ? `You were asked to ${this.route === 'straight' ? 'go straight' : `turn ${this.route}`}. Missing a turn is fine: never swerve to fix it.` : '';
    return { end: this.end ?? 'complete', findings, path: this.path, routeNote,
      passed: this.end === 'complete' && !routeNote && findings.every(f => f.status === 'pass') };
  }
}
