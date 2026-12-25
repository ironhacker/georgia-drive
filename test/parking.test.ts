import { describe, expect, it } from 'vitest';
import { Bay, SPOT_Z } from '../src/sim/lot';
import { ParkSim } from '../src/sim/parking';
import { Vehicle } from '../src/sim/vehicle';

const DEG = Math.PI / 180, LOCK = 35;
interface Habit { look?: boolean; signal?: boolean; crooked?: boolean; fast?: boolean; ram?: boolean; rain?: boolean; deg?: number; early?: number }
/** Scripted driver that follows the same reference points the coach calls out. */
function park(bay: Bay, h: Habit = {}) {
  const sim = new ParkSim({ bay, rain: !!h.rain, guided: true }), v = sim.vehicle, lines = new Set<string>();
  const go = (steer: number, until: () => boolean, speed = 1.3, gaze = 0) => {
    for (let i = 0; i < 120 * 40 && !sim.end && !until() && !(h.ram && sim.bumps); i++) {
      const e = speed - Math.abs(v.v); sim.tick({ steer, throttle: e > 0 ? Math.min(0.5, e * 0.5) : 0, brake: e < 0 ? Math.min(1, -e) : 0, gazeYaw: gaze }); lines.add(sim.line);
    }
  };
  const wait = (s: number, gaze = 0, steer = 0) => { for (let i = 0; i < s * 120; i++) { sim.tick({ steer, throttle: 0, brake: 0.5, gazeYaw: gaze }); lines.add(sim.line); } };
  const steer = (radius: number) => Math.atan(2.7 / radius) / DEG / LOCK, past = () => v.z - SPOT_Z;
  if (h.signal !== false) sim.toggleSignal('right');
  go(0, () => past() < 8, h.fast ? 7 : 2.5);
  if (bay === 'pullin') {
    go(0, () => past() < 3.1); go(-steer(4.5), () => v.yaw < (h.crooked ? -76 : -89) * DEG); go(0, () => v.x > 6.5);
  } else {
    const parallel = bay === 'parallel';
    const from = parallel ? -5.6 : -6;
    go(0, () => past() < from + (h.early ?? 0)); wait(1); sim.shift(); wait(0.8, h.look === false ? 0 : 2);
    if (h.early) go(0, () => past() > from - 0.4 || [...lines].includes('Now turn the wheel all the way right.'), 0.8);
    if (!parallel) { go(-steer(4.5), () => v.yaw > (h.crooked ? 76 : 89) * DEG, 0.9); go(0, () => v.x > (h.ram ? 99 : 6.3), 0.9); }
    else { go(-steer(4.3), () => v.yaw > (h.deg ?? 48) * DEG, 0.8); go(steer(4.3), () => v.yaw < 1 * DEG, 0.8); wait(0.5); sim.shift(); go(0, () => past() < 0.1, 0.8); }
  }
  wait(2.5);
  const review = sim.review();
  return { sim, review, lines: [...lines], fixes: review.findings.filter(f => f.status === 'fix').map(f => f.id) };
}

describe('reverse gear', () => {
  it('backs up slowly, and steering right swings the tail right', () => {
    const v = new Vehicle(); v.settle(0, 0, 0); v.gear = 'R'; for (let i = 0; i < 1200; i++) v.step(1 / 120, { throttle: 1, brake: 0, steer: 0 });
    expect(v.z).toBeGreaterThan(20); expect(v.v).toBeLessThan(-3); expect(v.v).toBeGreaterThan(-5);
    v.settle(0, 0, 0); for (let i = 0; i < 240; i++) v.step(1 / 120, { throttle: 0.1, brake: 0, steer: -0.8 }); expect(v.point(-1.5, 0)[0]).toBeGreaterThan(0); expect(v.yaw).toBeGreaterThan(0);
    for (let i = 0; i < 240; i++) v.step(1 / 120, { throttle: 0, brake: 0.5, steer: 0 }); expect(v.v).toBe(0);
  });
  it('will not change gear while moving', () => { const s = new ParkSim({ bay: 'backin', rain: false, guided: true }); s.vehicle.v = 2; s.shift(); expect(s.vehicle.gear).toBe('D'); });
});

describe('parking by the coach\'s reference points works', () => {
  for (const bay of ['pullin', 'backin', 'parallel'] as Bay[]) for (const rain of [false, true]) it(`${bay}${rain ? ' in rain' : ''}`, () => {
    const r = park(bay, { rain }); expect(r.review.findings.filter(f => f.status !== 'pass')).toEqual([]); expect(r.review.passed).toBe(true); expect(r.lines.length).toBeGreaterThanOrEqual(4);
  });
});

it('parallel parking leaves room for a learner to be a little off', () => {
  // Turn point from 47 to 50 degrees, and stopping from 1 ft short to 5 ft too far
  for (const deg of [47, 48.5, 50]) for (const early of [-1.5, -0.6, 0, 0.3]) expect(park('parallel', { deg, early }).sim.bumps, `${deg} ${early}`).toBe(0);
});

describe('parking mistakes are caught', () => {
  it('not looking back', () => expect(park('backin', { look: false }).fixes).toEqual(['behind']));
  it('no signal', () => expect(park('parallel', { signal: false }).fixes).toEqual(['parkSignal']));
  it('too fast', () => expect(park('pullin', { fast: true }).fixes).toEqual(['slow']));
  it('crooked', () => expect(park('backin', { crooked: true }).fixes).toContain('straight'));
  it('backing into the curb is a bump you can recover from', () => { const r = park('backin', { ram: true }); expect(r.fixes).toEqual(['contact']); expect(r.sim.bumps).toBe(1); expect(r.sim.end).toBe('complete'); });
  it('stopping outside the space does not count as parked', () => {
    const s = new ParkSim({ bay: 'pullin', rain: false, guided: true }); for (let i = 0; i < 600; i++) s.tick({ steer: 0, throttle: 0, brake: 1, gazeYaw: 0 }); expect(s.end).toBeNull();
  });
});
