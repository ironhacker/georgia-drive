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
  wait(1); sim.park();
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
    const s = new ParkSim({ bay: 'pullin', rain: false, guided: true }); for (let i = 0; i < 600; i++) s.tick({ steer: 0, throttle: 0, brake: 1, gazeYaw: 0 }); s.park(); expect(s.end).toBeNull(); expect(s.line).toContain('not in the green space');
  });
});

/** A learner who only does what the coach says, `react` seconds late, turning the wheel at a human pace. */
function obey(react: number, wheelRate: number, sloppy = 0) {
  const sim = new ParkSim({ bay: 'parallel', rain: false, guided: true }), v = sim.vehicle, heard: string[] = [];
  const todo: { at: number; say: string }[] = [];
  let last = '', line = '', steer = 0, want = 0, go = 1, gear = 'D', park = false;
  sim.toggleSignal('right');
  for (let t = 0; t < 180 && !sim.end; t += 1 / 120) {
    if (sim.line !== last) { last = sim.line; todo.push({ at: t + react, say: last }); heard.push(last); }
    if (todo.length && t >= todo[0].at) {
      line = todo.shift()!.say; go = 1;
      if (/shift into reverse|shift to reverse/i.test(line)) { gear = 'R'; want = 0; }
      if (/shift to drive/i.test(line)) { gear = 'D'; want = 0; }
      if (/turn the wheel right/.test(line)) want = -1;
      if (/Straighten the wheel for/.test(line)) want = 0;
      if (/all the way right/.test(line)) want = -1;
      if (/all the way left/.test(line)) want = 1;
      if (/yellow mark|Wheel straight|straight,/.test(line)) want = sloppy;
      if (/little right/.test(line)) want = -0.35;
      if (/left a little more/.test(line)) want = 0.6;
      if (/little left/.test(line)) want = 0.35;
      if (/steer right as you ease/i.test(line)) want = -0.5;
      if (/well right/.test(line)) want = -0.9;
      if (/well left|Steer left/.test(line)) want = 0.9;
      if (/into Park/.test(line)) { want = 0; go = 0; park = true; } else park = false;
    }
    // Big wheel movements are made standing still
    const move = go && gear === v.gear && Math.abs(want - steer) < 0.6;
    if (!move && v.v === 0 && gear !== v.gear) sim.shift();
    if (park && v.v === 0) sim.park();
    steer += Math.max(-wheelRate / 120, Math.min(wheelRate / 120, want - steer));
    const e = (v.z > SPOT_Z + 8 ? 2 : /Slowly now|all the way left|a little|a moment|ease back|roll forward/.test(line) ? 0.45 : 0.7) - Math.abs(v.v);
    sim.tick({ steer, throttle: move && e > 0 ? Math.min(0.5, e * 0.5) : 0, brake: !move ? 0.4 : e < 0 ? Math.min(1, -e) : 0, gazeYaw: v.gear === 'R' || gear === 'R' ? 2 : 0 });
  }
  return { sim, heard, bad: sim.review().findings.filter(f => f.status !== 'pass').map(f => `${f.id}: ${f.detail}`) };
}

describe('the coach alone gets a learner parallel parked', () => {
  for (const react of [0.3, 0.7, 1.1]) for (const rate of [0.6, 1.2]) for (const sloppy of [-0.1, 0, 0.1]) it(`reacting in ${react}s, wheel ${rate}, off by ${sloppy}`, () => {
    const r = obey(react, rate, sloppy), inches = Number(/(\d+) inches/.exec(r.sim.review().findings.find(f => f.id === 'curb')!.detail)?.[1]);
    expect(r.sim.end).toBe('complete'); expect(r.sim.bumps).toBe(0); expect(r.bad.filter(x => !x.startsWith('curb'))).toEqual([]); expect(inches).toBeLessThanOrEqual(18);
  });
  it('a slow reaction that ends up wide is told to go round again', () => expect(obey(1.5, 1.2).heard.join()).toContain('pull out beside the front car, and try again'));
});

it('waiting in the space with the brake on never ends the lesson', () => {
  const s = new ParkSim({ bay: 'parallel', rain: false, guided: true }), q = s.lot.spot; s.vehicle.settle((q.minX + q.maxX) / 2, SPOT_Z, 0);
  for (let i = 0; i < 120 * 60; i++) s.tick({ steer: 0, throttle: 0, brake: 1, gazeYaw: 0 });
  expect(s.end).toBeNull(); s.park(); expect(s.end).toBe('complete');
});

it('a wide attempt is sent round again, with the cues repeated', () => {
  const s = new ParkSim({ bay: 'parallel', rain: false, guided: true }), v = s.vehicle, x = v.x, still = () => { for (let i = 0; i < 400; i++) s.tick({ steer: 0, throttle: 0, brake: 1, gazeYaw: 2 }); };
  const at = (dx: number, z: number, deg: number) => { v.settle(x + dx, SPOT_Z + z, deg * DEG); still(); };
  at(0, -5.6, 0); s.shift(); at(0.3, -3, 30); at(0.8, 0.2, 5);
  expect(s.line).toContain('too far from the curb'); s.shift(); at(0, -4, 2); at(0, -5.6, 0); expect(s.line).toBe('Stop here and shift into reverse.');
});
