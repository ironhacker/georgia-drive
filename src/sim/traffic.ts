import { LANE, MAIN_LIMIT } from './layout';
import { HALF_WIDTH, Vehicle } from './vehicle';

export interface TrafficCar { id: number; dir: 1 | -1; x: number; z: number; v: number; look: number; braking: boolean }

const LEN = 4.6, SPAWN = 175, GONE = 200;
// Cars arrive in groups; the pause between groups is a comfortable gap in both directions.
const PERIOD = 26, SLOTS = [0, 2.9, 6.4, 9.8, 12.8];

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Traffic {
  cars: TrafficCar[] = [];
  /** Hardest braking any driver needs right now to avoid the learner, m/s². */
  demand = 0;
  private t = 0; private id = 0;
  private queue: { t: number; dir: 1 | -1 }[] = [];
  private cycle = 0;
  private rand: () => number;

  constructor(seed = 1, public enabled = true) {
    this.rand = rng(seed);
    this.t = this.rand() * PERIOD;
    const warm = this.t + 14;
    while (enabled && this.t < warm) this.step(1 / 30, null);
  }

  step(dt: number, player: Vehicle | null) {
    this.demand = 0;
    if (!this.enabled) return;
    this.t += dt;
    while (this.cycle * PERIOD < this.t + PERIOD) {
      for (const dir of [1, -1] as const) for (const s of SLOTS)
        this.queue.push({ t: this.cycle * PERIOD + s + this.rand() * 0.5 + (dir < 0 ? 0.7 : 0), dir });
      this.cycle++;
    }
    this.queue = this.queue.filter(q => {
      if (q.t > this.t) return true;
      if (q.t > this.t - 1) this.cars.push({ id: this.id++, dir: q.dir, x: -q.dir * SPAWN, z: (q.dir * LANE) / 2,
        v: MAIN_LIMIT, look: this.rand(), braking: false });
      return false;
    });

    const e = player?.extent();
    for (const c of this.cars) {
      let gap = Infinity, lead = MAIN_LIMIT;
      for (const o of this.cars) if (o !== c && o.dir === c.dir) {
        const g = (o.x - c.x) * c.dir - LEN;
        if (g > -LEN && g < gap) { gap = g; lead = o.v; }
      }
      if (player && e && e.maxZ > c.z - 1.5 && e.minZ < c.z + 1.5) {
        const near = c.dir > 0 ? e.minX : -e.maxX, far = c.dir > 0 ? e.maxX : -e.minX;
        const nose = c.x * c.dir + LEN / 2, g = near - nose;
        if (far > nose) {
          const along = Math.max(0, -Math.sin(player.yaw) * player.v * c.dir);
          const dv = c.v - along;
          if (dv > 0 && g < 120) this.demand = Math.max(this.demand, (dv * dv) / (2 * Math.max(g, 0.1)));
          if (g < gap) { gap = Math.max(g, 0.1); lead = along; }
        }
      }
      // Intelligent Driver Model
      const s = 2 + Math.max(0, c.v * 1.2 + (c.v * (c.v - lead)) / (2 * Math.sqrt(1.8 * 2.5)));
      const a = 1.8 * (1 - (c.v / MAIN_LIMIT) ** 4 - (s / Math.max(gap, 0.1)) ** 2);
      const acc = Math.max(-7, a);
      c.braking = acc < -0.8;
      c.v = Math.max(0, c.v + acc * dt);
      c.x += c.v * c.dir * dt;
    }
    this.cars = this.cars.filter(c => Math.abs(c.x) < GONE);
  }

  /** Separating-axis test between the learner's car and each traffic car. */
  hit(p: Vehicle): TrafficCar | null {
    const pc = p.corners();
    const axes = [[1, 0], [0, 1], [-Math.sin(p.yaw), -Math.cos(p.yaw)], [Math.cos(p.yaw), -Math.sin(p.yaw)]];
    for (const c of this.cars) {
      if (Math.abs(c.x - p.x) > 7 || Math.abs(c.z - p.z) > 7) continue;
      const cc = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([i, j]) => [c.x + (i * LEN) / 2, c.z + j * HALF_WIDTH]);
      const apart = axes.some(([ax, az]) => {
        const f = (q: number[]) => q[0] * ax + q[1] * az;
        const P = pc.map(f), C = cc.map(f);
        return Math.max(...P) < Math.min(...C) || Math.max(...C) < Math.min(...P);
      });
      if (!apart) return c;
    }
    return null;
  }
}
