import { Coach } from './coach';
import { LANE, Route, Signal, START_Z } from './layout';
import { End, Monitor, Review } from './monitor';
import { Traffic, TrafficCar } from './traffic';
import { Pedals, Vehicle } from './vehicle';

export interface Options { route: Route; rain: boolean; guided: boolean; seed: number; traffic?: boolean }
export interface Input extends Pedals { gazeYaw: number }
export const STEP = 1 / 120;

/** What the app needs from any lesson. */
export interface Lesson {
  vehicle: Vehicle; signal: Signal; time: number;
  readonly cars: TrafficCar[]; readonly line: string; readonly end: End | null;
  /** Speed limit in mph. */
  readonly limit: number; readonly start: { x: number; z: number };
  toggleSignal(s: 'left' | 'right'): void;
  advance(dt: number, input: Input): void;
  /** Keeps the world alive behind the menu. */
  idle(dt: number): void;
  review(): Review;
}

/** One attempt at the lesson. No graphics or browser APIs, so tests can drive it. */
export class Sim implements Lesson {
  readonly start = { x: LANE / 2, z: START_Z };
  vehicle: Vehicle; traffic: Traffic; monitor: Monitor; coach: Coach;
  signal: Signal = 'off'; time = 0;
  private turned = 0; private acc = 0;

  constructor(public options: Options) {
    this.vehicle = new Vehicle(options.rain ? 0.5 : 0.9);
    this.traffic = new Traffic(options.seed, options.traffic ?? true);
    this.monitor = new Monitor(options.route);
    this.coach = new Coach(options.route, options.guided);
  }
  get cars() { return this.traffic.cars; }
  get line() { return this.coach.line; }
  get end() { return this.monitor.end; }
  get limit() { return this.monitor.entered && Math.abs(this.vehicle.x) > 8 ? 35 : 30; }
  idle(dt: number) { this.traffic.step(dt, null); }
  review() { return this.monitor.review(); }
  toggleSignal(s: 'left' | 'right') { this.signal = this.signal === s ? 'off' : s; this.turned = 0; }

  advance(dt: number, input: Input) {
    this.acc = Math.min(this.acc + dt, 0.1);
    while (this.acc >= STEP) { this.tick(input); this.acc -= STEP; }
  }
  tick(input: Input) {
    if (this.monitor.end) return;
    const v = this.vehicle;
    this.time += STEP;
    v.step(STEP, input);
    this.traffic.step(STEP, v);
    this.monitor.step(STEP, v, this.signal, input.gazeYaw, this.traffic.demand, !!this.traffic.hit(v));
    this.coach.step(v, this.monitor, this.signal);
    // The stalk cancels itself once the wheel comes back after a turn.
    if (this.signal !== 'off') {
      this.turned += v.yawRate * STEP * (this.signal === 'left' ? 1 : -1);
      if (this.turned > 0.9 && Math.abs(input.steer) < 0.08) this.signal = 'off';
    }
  }
}
