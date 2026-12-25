import { describe, expect, it } from 'vitest';
import { Vehicle } from '../src/sim/vehicle';
import { FULL_LOCK, lockAngle, Steering } from '../src/sim/steering';
import { drive } from './driver';

const detail = (r: ReturnType<typeof drive>, id: string) => r.review.findings.find(f => f.id === id)!.detail;

describe('car physics', () => {
  const brakeFrom = (mph: number, grip: number) => {
    const v = new Vehicle(grip); v.v = mph * 0.44704; const z = v.z;
    while (v.v > 0) v.step(1 / 120, { throttle: 0, brake: 1, steer: 0 });
    return z - v.z;
  };
  it('stops from 30 mph in a realistic distance, and longer in rain', () => {
    expect(brakeFrom(30, 0.9)).toBeGreaterThan(9); expect(brakeFrom(30, 0.9)).toBeLessThan(13);
    expect(brakeFrom(30, 0.5)).toBeGreaterThan(brakeFrom(30, 0.9) * 1.5);
  });
  it('reaches 30 mph in a family-car time', () => {
    const v = new Vehicle(); let t = 0;
    while (v.v < 13.41) { v.step(1 / 120, { throttle: 1, brake: 0, steer: 0 }); t += 1 / 120; }
    expect(t).toBeGreaterThan(3); expect(t).toBeLessThan(6);
  });
  it('turns the way you steer, creeps in drive, and holds on the brake', () => {
    const v = new Vehicle(); for (let i = 0; i < 360; i++) v.step(1 / 120, { throttle: 0, brake: 0, steer: 0.5 });
    expect(v.v).toBeGreaterThan(0.5); expect(v.v).toBeLessThan(2); expect(v.yaw).toBeGreaterThan(0.05); expect(v.x).toBeLessThan(1.8);
    for (let i = 0; i < 360; i++) v.step(1 / 120, { throttle: 0, brake: 0.3, steer: 0 });
    expect(v.v).toBe(0);
  });
  it('stays stable under violent steering at speed and in rain', () => {
    const v = new Vehicle(0.5); v.v = 20;
    for (let i = 0; i < 1200; i++) v.step(1 / 120, { throttle: 0.4, brake: 0, steer: Math.sin(i / 40) });
    expect(Number.isFinite(v.x + v.z + v.yaw)).toBe(true); expect(Math.abs(v.latAccel)).toBeLessThan(12);
  });
});

describe('a careful drive passes', () => {
  for (const route of ['left', 'straight', 'right'] as const) for (const seed of [1, 2, 3, 4, 5, 6])
    for (const rain of [false, true]) it(`${route}, seed ${seed}${rain ? ', rain' : ''}`, () => {
      const r = drive({ route, seed, rain });
      expect(r.review.findings.filter(f => f.status !== 'pass')).toEqual([]);
      expect(r.ended).toBe('complete'); expect(r.review.passed).toBe(true);
    });
});

describe('each mistake is caught, and only that mistake', () => {
  it('rolling stop', () => { const r = drive({ traffic: false }, { stop: 'roll', look: false }); expect(r.fixes).toEqual(['stop', 'look']); expect(detail(r, 'stop')).toMatch(/mph/); });
  it('stopping past the line', () => { const r = drive({}, { stop: 'late' }); expect(r.fixes).toEqual(['stop']); expect(detail(r, 'stop')).toMatch(/past the line/); });
  it('not looking', () => expect(drive({}, { look: false }).fixes).toEqual(['look']));
  it('no signal', () => expect(drive({}, { signalAt: null }).fixes).toEqual(['signal']));
  it('late signal', () => { const r = drive({}, { signalAt: 20 }); expect(r.fixes).toEqual(['signal']); expect(detail(r, 'signal')).toMatch(/6[4-6] ft/); });
  it('wrong signal', () => expect(detail(drive({}, { wrongSignal: true }), 'signal')).toMatch(/signaled left but turned right/));
  it('missing the turn is a route note, not a signal mistake', () => {
    const r = drive({ route: 'straight' }, { asked: 'right' });
    expect(r.fixes).toEqual([]); expect(r.review.routeNote).toMatch(/asked to turn right/); expect(r.review.passed).toBe(false);
    expect(detail(drive({ route: 'left' }, { asked: 'right', signalAt: null }), 'signal')).toMatch(/without a left/);
  });
  it('speeding', () => { const r = drive({}, { cruise: 38, decel: 3.5 }); expect(r.fixes).toEqual(['speed']); expect(detail(r, 'speed')).toMatch(/3[5-8] mph in a 30/); });
  it('driving over the center line', () => expect(drive({ route: 'straight' }, { offset: -1.8 }).fixes).toContain('lane'));
  it('pulling out in front of traffic, for some arrival times', () => {
    const rs = Array.from({ length: 12 }, (_, seed) => drive({ route: 'left', seed }, { wait: false }));
    const bad = rs.filter(r => r.fixes.includes('yield'));
    expect(bad.length).toBeGreaterThan(2); expect(bad.length).toBeLessThan(12);
  });
});

it('the coach covers signal, brake, look and gap, and solo mode stays quiet', () => {
  expect(drive({}, { signalAt: 40 }).lines.length).toBeGreaterThanOrEqual(6);
  expect(drive({ guided: false }).lines.length).toBe(1);
});

describe('steering wheel', () => {
  const deg = (d: number) => (d * Math.PI) / 180, slow = 3;
  /** Steering a tight right from the stop line needs, from the scripted driver's 6.5 m radius. */
  const RIGHT_TURN = Math.atan(2.7 / 6.5) / deg(35);
  const needed = (easy: boolean) => { const s = new Steering(), lock = lockAngle(easy, slow); let d = 0; while (s.value < RIGHT_TURN) { s.hands([deg(1)], lock); d++; } return d; };
  it('easy mode makes the right turn one motion; realistic keeps the real amount', () => {
    expect(needed(true)).toBeLessThan(115); expect(needed(false)).toBeGreaterThan(185); expect(lockAngle(true, 14)).toBe(FULL_LOCK);
  });
  it('a resting second hand does not halve the turn, and two hands together do not double it', () => {
    const a = new Steering(), b = new Steering(), c = new Steering(); a.hands([0.5], 3); b.hands([0, 0.5], 3); c.hands([0.5, 0.5], 3);
    expect(b.angle).toBe(a.angle); expect(c.angle).toBe(a.angle);
  });
  it('waits for a regrip, then straightens as the car rolls', () => {
    const s = new Steering(); s.hands([1], 3); for (let i = 0; i < 60; i++) s.release(0.01, slow, 3);
    expect(s.angle).toBe(1); for (let i = 0; i < 200; i++) s.release(0.01, slow, 3); expect(s.angle).toBe(0);
  });
  it('stays turned while stopped, and never passes full lock', () => {
    const s = new Steering(); s.hands([-9], 3); expect(s.value).toBe(-1); for (let i = 0; i < 300; i++) s.release(0.01, 0, 3); expect(s.angle).toBe(-3);
  });
  it('holding the wheel still while speeding up keeps the rim still and eases the steering', () => {
    const s = new Steering(); s.hands([1.5], lockAngle(true, 4)); const v = s.value; s.hands([0], lockAngle(true, 10)); expect(s.angle).toBe(1.5); expect(s.value).toBeLessThan(v);
  });
});
