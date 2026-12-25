import { describe, expect, it } from 'vitest';
import { BackingSim, TurnaboutSim } from '../src/sim/skills';

const STEP = 1 / 120;
interface Person { react?: number; rate?: number; look?: boolean; signal?: boolean; seed?: number; rain?: boolean; ignore?: RegExp; speed?: number }
/** A learner who does only what the coach says, late, turning the wheel at a human pace. */
function obey(kind: 'backing' | 'turnabout', p: Person = {}) {
  const o = { bay: kind, rain: !!p.rain, guided: true, seed: p.seed ?? 0 } as const, sim = kind === 'backing' ? new BackingSim(o) : new TurnaboutSim(o), v = sim.vehicle;
  const react = p.react ?? 0.7, rate = p.rate ?? 1, todo: { at: number; say: string }[] = [], heard: string[] = [];
  let last = '', steer = 0, want = 0, gear = 'D', go = false, park = false, gaze = 0;
  for (let t = 0; t < 120 && !sim.end; t += STEP) {
    if (sim.line !== last) { last = sim.line; heard.push(`${t.toFixed(0)}s x${v.x.toFixed(1)} z${v.z.toFixed(1)} yaw${(v.yaw * 57.3).toFixed(0)} b${sim.bumps} ${last}`); todo.push({ at: t + react, say: last }); }
    if (todo.length && t >= todo[0].at) {
      const say = todo.shift()!.say; if (p.ignore?.test(say)) continue;
      if (/signal left/.test(say) && p.signal !== false) sim.toggleSignal('left');
      if (/left shoulder/.test(say)) gaze = p.look === false ? 0 : 1.5;
      if (/back window|behind you/.test(say)) { gaze = p.look === false ? 0 : 2.3; go = true; }
      if (/[Ss]hift (in)?to reverse/.test(say)) { gear = 'R'; go = false; }
      if (/[Ss]hift to drive/.test(say)) { gear = 'D'; go = false; gaze = 0; }
      if (/all the way left/.test(say)) { want = 1; go = true; }
      if (/all the way right/.test(say)) { want = -1; go = true; }
      if (/[Ss]traighten|Straight\./.test(say)) want = 0;
      if (/a little left/.test(say)) want = 0.12;
      if (/a little right/.test(say)) want = -0.12;
      if (/into Park/.test(say)) park = true;
    }
    if (v.v === 0 && gear !== v.gear) sim.shift();
    if (v.v === 0 && park) sim.park();
    // Without a cue to signal, the coach would wait for ever, so this learner just goes
    if (p.signal === false && t > 4 && !go && !heard[1]) { want = 1; go = true; gaze = 1.5; }
    const move = go && !park && gear === v.gear && Math.abs(want - steer) < 0.6;
    steer += Math.max(-rate * STEP, Math.min(rate * STEP, want - steer));
    const e = (p.speed ?? 0.7) - Math.abs(v.v);
    sim.tick({ steer, throttle: move && e > 0 ? Math.min(0.6, e * 0.5) : 0, brake: !move ? 0.4 : e < 0 ? Math.min(1, -e) : 0, gazeYaw: gaze });
  }
  const review = sim.review();
  return { sim, heard, review, bad: review.findings.filter(f => f.status !== 'pass').map(f => `${f.id}: ${f.detail}`) };
}
const fine = (r: ReturnType<typeof obey>) => expect({ end: r.sim.end, bad: r.bad, heard: r.bad.length || !r.sim.end ? r.heard : [] }).toEqual({ end: 'complete', bad: [], heard: [] });

for (const kind of ['backing', 'turnabout'] as const) describe(`${kind}: the coach alone gets a learner through`, () => {
  for (const react of [0.3, 0.7, 1.1]) for (const rate of [0.6, 1.2]) for (const seed of [0, 1]) it(`reacting in ${react}s, wheel ${rate}, start ${seed}`, () => fine(obey(kind, { react, rate, seed })));
  it('in rain', () => fine(obey(kind, { rain: true })));
});

it('the car waits for the driver before it starts to creep', () => {
  for (const s of [new BackingSim({ bay: 'backing', rain: false, guided: true }), new TurnaboutSim({ bay: 'turnabout', rain: false, guided: true })]) {
    const run = (brake: number) => { for (let i = 0; i < 240; i++) s.tick({ steer: 0, throttle: 0, brake, gazeYaw: 0 }); };
    run(0); expect(s.vehicle.v).toBe(0); run(0.5); s.shift(); expect(s.vehicle.gear).toBe('R'); run(0); expect(s.vehicle.v).toBeLessThan(-0.3);
  }
});

describe('mistakes are caught', () => {
  it('backing without looking', () => expect(obey('backing', { look: false }).bad.map(b => b.split(':')[0])).toEqual(['behind']));
  it('backing too fast', () => expect(obey('backing', { speed: 3.2 }).bad.join()).toContain('slow'));
  it('backing with the wheel turned', () => {
    const s = new BackingSim({ bay: 'backing', rain: false, guided: true }); s.shift(); for (let i = 0; i < 120 * 12; i++) s.tick({ steer: 0.3, throttle: 0.1, brake: 0, gazeYaw: 2.3 });
    const ids = s.review().findings.filter(f => f.status === 'fix').map(f => f.id); expect(ids).toContain('lines'); expect(ids).toContain('backStraight'); expect(s.bumps).toBeGreaterThan(0);
  });
  it('parking early says how far is left', () => { const s = new BackingSim({ bay: 'backing', rain: false, guided: true }); s.park(); expect(s.end).toBeNull(); expect(s.line).toContain('50 feet left'); });
  it('turning about without checking or signaling', () => {
    expect(obey('turnabout', { look: false }).bad.map(b => b.split(':')[0])).toEqual(['behind', 'shoulder']);
    expect(obey('turnabout', { signal: false }).bad.join()).toContain('parkSignal');
  });
  it('driving straight over the curb is a bump', () => {
    const s = new TurnaboutSim({ bay: 'turnabout', rain: false, guided: true }); for (let i = 0; i < 120 * 12; i++) s.tick({ steer: 1, throttle: 0.15, brake: 0, gazeYaw: 0 }); expect(s.bumps).toBeGreaterThan(0);
  });
});
