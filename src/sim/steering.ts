const rad = (d: number) => (d * Math.PI) / 180, clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Wheel angle at full lock, like a real car. */
export const FULL_LOCK = rad(300);
const EASY_LOCK = rad(170), REGRIP = 0.7;

/** Easy steering needs far less wheel at junction speeds, then blends to normal by about 27 mph. */
export function lockAngle(easy: boolean, speed: number) {
  return easy ? EASY_LOCK + (FULL_LOCK - EASY_LOCK) * clamp((speed - 5) / 7, 0, 1) : FULL_LOCK;
}

/** A steering wheel that hands, a thumbstick or keys can turn. Left is positive. */
export class Steering {
  /** Fraction of full lock sent to the car, -1..1. */
  value = 0;
  /** What the rim itself has turned, in radians. Held hands stay fixed to this. */
  angle = 0;
  private byHand = false; private free = 0;

  reset() { this.value = this.angle = 0; this.byHand = false; }

  /** `turns` is how far each gripping hand moved around the rim. The hand doing the work leads; a resting hand adds no drag. */
  hands(turns: number[], lock: number) {
    const lead = turns.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0);
    this.angle = clamp(this.angle + lead, -lock, lock); this.value = this.angle / lock;
    this.byHand = true; this.free = 0;
  }
  /** Moves toward a requested position at a limited rate, for sticks and keys. */
  toward(want: number, step: number, lock: number) {
    this.value = clamp(this.value + clamp(want - this.value, -step, step), -1, 1); this.angle = this.value * lock; this.byHand = false;
  }
  /** Nobody is steering. After hands let go, the wheel waits for a regrip, then the rolling tyres straighten it. */
  release(dt: number, speed: number, lock: number) {
    if (!this.byHand) return this.toward(0, dt * 1.3, lock);
    this.free += dt;
    if (this.free > REGRIP) this.angle -= Math.sign(this.angle) * Math.min(Math.abs(this.angle), dt * lock * 1.3 * Math.min(1, speed / 4));
    this.angle = clamp(this.angle, -lock, lock); this.value = this.angle / lock;
  }
}
