import { LANE, MPH, Route, STOP_LINE } from '../src/sim/layout';
import { Options, Sim, STEP } from '../src/sim/sim';
import { FRONT } from '../src/sim/vehicle';

export interface Habits {
  cruise: number; stop: 'full' | 'roll' | 'late' | 'none'; look: boolean; signalAt: number | null;
  wrongSignal: boolean; wait: boolean; asked?: Route; decel: number; offset: number;
}
const careful: Habits = { cruise: 27, stop: 'full', look: true, signalAt: 45, wrongSignal: false, wait: true, decel: 2, offset: 0 };

/** Scripted driver. Habits are the mistakes to make; everything else is driven properly. */
export function drive(o: Partial<Options>, h: Partial<Habits> = {}) {
  const habit = { ...careful, ...h };
  const opts = { route: 'right' as Route, rain: false, guided: true, seed: 3, ...o };
  const sim = new Sim({ ...opts, route: habit.asked ?? opts.route });
  const route = opts.route, v = sim.vehicle, R = route === 'right' ? 6.5 : 9.5;
  let stoppedAt = -1, go = false, lines = new Set<string>();
  for (let i = 0; i < 120 * 150 && !sim.monitor.end; i++) {
    const front = v.point(FRONT, 0)[1], t = sim.time;
    if (habit.signalAt !== null && route !== 'straight' && sim.signal === 'off' && !sim.monitor.entered && front - LANE < habit.signalAt)
      sim.toggleSignal(habit.wrongSignal ? (route === 'left' ? 'right' : 'left') : route);
    let want = habit.cruise * MPH, gaze = 0;
    const line = habit.stop === 'late' ? STOP_LINE - 3 : STOP_LINE + 0.7;
    if (!go) {
      const d = Math.max(0, front - line);
      if (habit.stop === 'none' || habit.stop === 'roll') { want = Math.min(want, Math.sqrt(2 * 2 * d) + 2.5); if (d <= 0) go = true; }
      else want = d < 0.25 ? 0 : Math.min(want, Math.sqrt(2 * habit.decel * d));
      if (v.v === 0 && d < 1.5) {
        if (stoppedAt < 0) stoppedAt = t;
        const s = t - stoppedAt;
        if (habit.look) gaze = s < 0.6 ? 1 : s < 1.2 ? -1 : s < 1.8 ? 1 : 0;
        const clear = sim.traffic.cars.every(c => { const x = c.x * c.dir; return x > 8 || (-8 - x) / Math.max(c.v, 1) > 8; });
        if (s > 2 && (clear || !habit.wait)) go = true;
      }
    } else if (sim.monitor.entered && Math.hypot(v.x, v.z) > 9) want = 30 * MPH;
    else want = route === 'straight' ? 9 : 4.5;

    // Pure pursuit along the lane, the turning arc, then the exit lane
    const pts: [number, number][] = [];
    const cx = LANE / 2 + habit.offset;
    for (let z = 130; z > (route === 'straight' ? -90 : (route === 'right' ? LANE / 2 : -LANE / 2) + R); z -= 0.5) pts.push([z < 100 ? cx : LANE / 2, z]);
    if (route !== 'straight') {
      const s = route === 'right' ? 1 : -1, cz = (s * LANE) / 2 + R;
      for (let a = 0; a < Math.PI / 2; a += 0.05) pts.push([cx + s * R * (1 - Math.cos(a)), cz - R * Math.sin(a)]);
      for (let d = 0; d < 90; d += 0.5) pts.push([cx + s * (R + d), (s * LANE) / 2]);
    }
    let best = 0, bd = 1e9;
    const [rx, rz] = v.point(-1.5, 0);
    pts.forEach((p, k) => { const d = Math.hypot(p[0] - rx, p[1] - rz); if (d < bd) { bd = d; best = k; } });
    const Ld = 3 + v.v * 0.45;
    let k = best; while (k < pts.length - 1 && Math.hypot(pts[k][0] - rx, pts[k][1] - rz) < Ld) k++;
    const ang = Math.atan2(-(pts[k][0] - rx), -(pts[k][1] - rz)) - v.yaw;
    const steer = Math.atan((2 * 2.7 * Math.sin(ang)) / Ld) / 0.611;

    const err = want - v.v;
    sim.tick({ throttle: err > 0 ? Math.min(habit.cruise > 35 ? 1 : 0.6, err * 0.4) : 0, brake: want === 0 ? 0.4 : err < 0 ? Math.min(1, -err * 0.6) : 0, steer, gazeYaw: gaze });
    lines.add(sim.coach.line);
  }
  const review = sim.monitor.review();
  return { sim, review, ended: sim.monitor.end, lines: [...lines], fixes: review.findings.filter(f => f.status === 'fix').map(f => f.id), };
}
export { STEP };
