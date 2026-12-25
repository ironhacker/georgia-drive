import * as THREE from 'three';
import { LANE, MPH, START_Z } from './sim/layout';
import { Sim } from './sim/sim';
import { Sound } from './view/audio';
import { TrafficView } from './view/cars';
import { Cockpit, EYE, WHEEL_TURN } from './view/cockpit';
import { Parts } from './view/geo';
import { Action, Caption, Choices, Panel } from './view/panel';
import { Town } from './view/town';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const clamp = THREE.MathUtils.clamp, touch = matchMedia('(pointer: coarse)').matches;

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true;
renderer.xr.enabled = true; renderer.xr.setReferenceSpaceType('local');
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const town = new Town(scene), trafficView = new TrafficView(), cockpit = new Cockpit(), panel = new Panel(), caption = new Caption(), sound = new Sound();
/** The car. It only ever yaws; body roll is shown on the cockpit so the VR horizon stays level. */
const car = new THREE.Group(), rig = new THREE.Group();
const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 600);
rig.position.copy(EYE); rig.add(camera); car.add(cockpit.group, rig, panel.mesh); cockpit.group.add(caption.mesh); scene.add(car, trafficView.group);
panel.mesh.position.set(EYE.x, EYE.y + 0.03, -0.95);
const fade = new THREE.Mesh(new THREE.SphereGeometry(0.4, 12, 8), new THREE.MeshBasicMaterial({ color: '#0b1210', side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false, fog: false }));
fade.renderOrder = 40; fade.position.copy(EYE); car.add(fade);

// ---- Lesson state ----
type Mode = 'menu' | 'drive' | 'ending' | 'review';
const choices: Choices = { route: 'right', guided: true, rain: false };
let mode: Mode = 'menu', sim: Sim, black = 0, spoken = '', attempt = Math.floor(Math.random() * 1000);
const newSim = () => new Sim({ ...choices, seed: ++attempt });
const hint = () => renderer.xr.isPresenting
  ? 'Thumbstick: steer. Right trigger: gas. Left trigger: brake. X: left signal. A: right signal. Y: recenter. B: leave lesson.'
  : touch ? 'Use the on-screen pedals and wheel buttons. Hold Look to check for traffic.'
    : 'W gas, S brake, A and D steer, Q and E signal, hold J or L to look left or right, Esc to leave. Or drag to look.';

function act(a: Action) {
  sound.start();
  if (a === 'guided' || a === 'rain') choices[a] = !choices[a];
  else if (a === 'left' || a === 'right' || a === 'straight') choices.route = a;
  if (a === 'start') {
    sim = newSim(); mode = 'drive'; spoken = ''; steer = 0; look = lookTo = pitch = 0; grabs.clear();
  } else { if (a === 'menu') sound.quiet(); mode = 'menu'; sim = newSim(); panel.menu(choices, hint()); }
  town.weather(choices.rain); document.body.dataset.mode = mode;
}

// ---- Keyboard, mouse and touch ----
const held = new Set<string>();
const keyMap: Record<string, string> = { w: 'gas', arrowup: 'gas', s: 'brake', ' ': 'brake', arrowdown: 'brake', a: 'left', arrowleft: 'left', d: 'right', arrowright: 'right', j: 'lookL', l: 'lookR' };
const signal = (s: 'left' | 'right') => { if (mode === 'drive') sim.toggleSignal(s); };
addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (keyMap[k]) { held.add(keyMap[k]); e.preventDefault(); }
  if (e.repeat) return;
  if (k === 'q') signal('left'); if (k === 'e') signal('right');
  if (k === 'enter' && mode !== 'drive' && mode !== 'ending') act('start');
  if (k === 'escape') act('menu');
});
addEventListener('keyup', e => held.delete(keyMap[e.key.toLowerCase()]));
addEventListener('blur', () => held.clear());
document.querySelectorAll<HTMLButtonElement>('[data-hold]').forEach(b => {
  const id = b.dataset.hold!;
  b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); held.add(id); });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(n, () => held.delete(id));
  b.addEventListener('contextmenu', e => e.preventDefault());
});
document.querySelectorAll<HTMLButtonElement>('[data-signal]').forEach(b => b.addEventListener('click', () => signal(b.dataset.signal as 'left' | 'right')));
$('leave').addEventListener('click', () => act('menu'));

const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
const pick = () => (panel.mesh.visible ? panel.at(ray.intersectObject(panel.mesh)[0]?.uv) : null);
const aim = (e: PointerEvent) => { ptr.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2); ray.setFromCamera(ptr, camera); };
let look = 0, lookTo = 0, pitch = 0, drag: { x: number; y: number; moved: boolean } | null = null;
renderer.domElement.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, moved: false }; renderer.domElement.setPointerCapture(e.pointerId); });
renderer.domElement.addEventListener('pointermove', e => {
  if (renderer.xr.isPresenting) return;
  aim(e); const a = pick(); panel.setHover(a); renderer.domElement.style.cursor = a ? 'pointer' : 'grab';
  if (!drag || mode !== 'drive') return;
  if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 4) drag.moved = true;
  lookTo = clamp(lookTo + (e.clientX - drag.x) * 0.006, -2, 2); pitch = clamp(pitch + (e.clientY - drag.y) * 0.004, -0.7, 0.5);
  drag.x = e.clientX; drag.y = e.clientY;
});
renderer.domElement.addEventListener('pointerup', e => { aim(e); const a = pick(); if (a && !drag?.moved) act(a); drag = null; lookTo = 0; pitch = 0; });

// ---- VR hands ----
interface Hand { ray: THREE.XRTargetRaySpace; grip: THREE.Group; side: XRHandedness; pad?: Gamepad; was: boolean[]; beam: THREE.Mesh }
const grabs = new Map<Hand, number>();
const hands: Hand[] = [0, 1].map(i => {
  const h: Hand = { ray: renderer.xr.getController(i), grip: renderer.xr.getControllerGrip(i), side: 'none', was: [],
    beam: new THREE.Mesh(new THREE.CylinderGeometry(0.0015, 0.0015, 1.2).rotateX(Math.PI / 2).translate(0, 0, -0.6), new THREE.MeshBasicMaterial({ color: '#ffffff', depthTest: false })) };
  h.beam.renderOrder = 60;
  const glove = new Parts().box(0.075, 0.035, 0.09, '#3d4a55', 0, 0, 0.02).box(0.07, 0.03, 0.06, '#4a5966', 0, -0.012, -0.045, 0.5).box(0.022, 0.026, 0.06, '#4a5966', 0.045 * (i ? -1 : 1), 0.008, -0.012).mesh();
  h.grip.add(glove); h.ray.add(h.beam); rig.add(h.ray, h.grip); h.grip.visible = h.ray.visible = false;
  h.ray.addEventListener('connected', e => { h.side = e.data.handedness; h.pad = e.data.gamepad; });
  h.ray.addEventListener('disconnected', () => { h.pad = undefined; grabs.delete(h); });
  return h;
});
const tmp = new THREE.Vector3(), dir = new THREE.Vector3(), quat = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
const handAngle = (h: Hand) => { cockpit.wheelFrame.worldToLocal(h.grip.getWorldPosition(tmp)); return { a: Math.atan2(tmp.y, tmp.x), near: Math.abs(tmp.z) < 0.16 && Math.hypot(tmp.x, tmp.y) < 0.3 }; };

let settle = -1;
function recenter() {
  dir.set(0, 0, -1).applyQuaternion(camera.quaternion); rig.rotation.y = Math.atan2(dir.x, -dir.z);
  rig.position.copy(EYE).sub(tmp.copy(camera.position).applyAxisAngle(up, rig.rotation.y));
}

function vrInput() {
  const out = { gas: 0, brake: 0, stick: 0 }; let hot: Action | null = null;
  for (const h of hands) {
    if (!h.pad) continue;
    const b = h.pad.buttons.map(x => x.pressed), hit = (i: number) => b[i] && !h.was[i];
    if (panel.mesh.visible) {
      h.ray.getWorldPosition(ray.ray.origin); ray.ray.direction.set(0, 0, -1).applyQuaternion(h.ray.getWorldQuaternion(quat));
      const a = pick(); hot ??= a; if (a && hit(0)) { act(a); h.was = b; continue; }
    } else {
      if (h.side === 'right') out.gas = h.pad.buttons[0]?.value ?? 0; if (h.side === 'left') out.brake = h.pad.buttons[0]?.value ?? 0;
      const x = h.pad.axes[2] ?? 0; if (Math.abs(x) > 0.12 && Math.abs(x) > Math.abs(out.stick)) out.stick = -x;
      if (hit(4)) signal(h.side === 'left' ? 'left' : 'right');
      if (hit(1)) { const w = handAngle(h); if (w.near) { grabs.set(h, w.a); void h.pad.hapticActuators?.[0]?.pulse?.(0.4, 30); } }
      if (!b[1]) grabs.delete(h);
    }
    if (hit(5)) { if (h.side === 'left') recenter(); else if (mode === 'drive') act('menu'); }
    h.was = b;
  }
  panel.setHover(hot);
  let turn = 0;
  for (const [h, last] of grabs) { const { a } = handAngle(h); turn += Math.atan2(Math.sin(a - last), Math.cos(a - last)) / grabs.size; grabs.set(h, a); }
  return { ...out, turn };
}

// ---- Entering VR ----
const vr = $<HTMLButtonElement>('vr');
navigator.xr?.isSessionSupported('immersive-vr').then(ok => { vr.hidden = !ok; }).catch(() => {});
vr.addEventListener('click', async () => {
  sound.start();
  try {
    const s = await navigator.xr!.requestSession('immersive-vr', { optionalFeatures: ['local-floor'] });
    renderer.xr.setFoveation(0.6); await renderer.xr.setSession(s); settle = 20; act('menu');
    s.addEventListener('end', () => { rig.position.copy(EYE); rig.rotation.set(0, 0, 0); camera.position.set(0, 0, 0); hands.forEach(h => (h.pad = undefined)); setTimeout(() => { resize(); act('menu'); }); });
  } catch { $('note').textContent = 'VR could not start here. Open this page directly in the Quest browser.'; }
});

function resize() {
  if (renderer.xr.isPresenting) return;
  renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight;
  // Keep about 66 degrees across, so the whole board fits on an upright phone
  camera.fov = clamp(THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(33)) / camera.aspect)), 62, 108); camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

// ---- Frame loop ----
let steer = 0, last = 0, tickOn = false, clock = 0, roll = 0, nod = 0;
/** Most steering a stick or key may ask for: full at walking pace, less as speed rises, so the car isn't twitchy. */
const steerCap = (v: number) => Math.min(0.7, Math.atan(11 / Math.max(v * v, 1)) / 0.611);
function frame(now: number) {
  const dt = Math.min((now - last) / 1000 || 0, 0.05); last = now; clock += dt;
  const xr = renderer.xr.isPresenting, v = sim.vehicle;
  if (xr && settle > 0 && --settle === 0) recenter();

  let gas = held.has('gas') ? 0.55 : 0, brake = held.has('brake') ? 0.5 : 0;
  if (xr) {
    const i = vrInput(); gas = i.gas; brake = i.brake;
    // The stick always wins, so a stray squeeze can't take over. Turning the wheel by hand is optional.
    if (i.stick || !grabs.size) {
      const push = Math.max(0, Math.abs(i.stick) - 0.12) / 0.88, want = Math.sign(i.stick) * push ** 1.6 * steerCap(v.v);
      steer += clamp(want - steer, -dt * 1.3, dt * 1.3);
    } else steer += i.turn / WHEEL_TURN;
  } else {
    const want = ((held.has('left') ? 1 : 0) - (held.has('right') ? 1 : 0)) * steerCap(v.v);
    const rate = dt * (want ? 0.9 : 1.6); steer += clamp(want - steer, -rate, rate);
    const target = lookTo + (held.has('lookL') ? 1.25 : 0) - (held.has('lookR') ? 1.25 : 0);
    look += (target - look) * Math.min(1, dt * 9); camera.rotation.set(pitch, look, 0, 'YXZ'); camera.position.set(0, 0, 0);
  }
  steer = clamp(steer, -1, 1);

  let gaze = look;
  if (xr) { camera.getWorldDirection(dir).applyAxisAngle(up, -car.rotation.y); gaze = Math.atan2(-dir.x, -dir.z); }
  const paused = xr && renderer.xr.getSession()?.visibilityState !== 'visible';
  if (mode === 'drive' && !paused) {
    sim.advance(dt, { throttle: gas, brake, steer, gazeYaw: gaze });
    if (sim.coach.line !== spoken) { spoken = sim.coach.line; sound.say(spoken); }
    if (sim.monitor.end) mode = 'ending';
  }
  // Fade out, park the car, then show the review: no sudden stop in the headset
  black = clamp(black + (mode === 'ending' ? dt * 4 : -dt * 3), 0, 1);
  if (mode === 'ending' && black === 1) { mode = 'review'; document.body.dataset.mode = mode; steer = 0; panel.review(sim.monitor.review()); }
  (fade.material as THREE.MeshBasicMaterial).opacity = black; fade.visible = black > 0;

  const parked = mode === 'review';
  car.position.set(parked ? LANE / 2 : v.x, 0, parked ? START_Z : v.z); car.rotation.y = parked ? 0 : v.yaw;
  roll += (clamp(v.latAccel * 0.004, -0.03, 0.03) - roll) * Math.min(1, dt * 6); nod += (clamp(v.accel * 0.003, -0.03, 0.02) - nod) * Math.min(1, dt * 6);
  cockpit.group.rotation.set(parked ? 0 : nod, 0, parked ? 0 : -roll);
  cockpit.wheel.rotation.z = steer * WHEEL_TURN;
  panel.mesh.visible = mode === 'menu' || parked; cockpit.wheelFrame.visible = !panel.mesh.visible;
  for (const h of hands) h.beam.visible = panel.mesh.visible;

  const on = mode === 'drive' && sim.signal !== 'off' && clock % 0.7 < 0.38; if (on !== tickOn) { tickOn = on; if (mode === 'drive') sound.tick(on); }
  const speed = mode === 'drive' || mode === 'ending' ? v.v : 0;
  cockpit.guide.visible = xr;
  cockpit.update(speed, sim.signal, on, sim.monitor.entered && Math.abs(v.x) > 8 ? 35 : 30);
  const line = mode === 'drive' ? sim.coach.line : ''; caption.set(xr ? line : '');
  if (!xr) { $('say').textContent = line; $('mph').textContent = String(Math.round(speed / MPH)); document.body.dataset.signal = on ? sim.signal : 'off'; }
  if (mode === 'menu') sim.traffic.step(dt, null);
  trafficView.update(parked ? [] : sim.traffic.cars); town.update(clock, car.position.x, car.position.z, car.rotation.y);
  sound.update(speed, gas, mode === 'drive', choices.rain);

  cockpit.renderMirror(renderer, scene, [rig, panel.mesh, fade]);
  renderer.render(scene, camera);
}

async function boot() {
  try { await Promise.race([Promise.all(['600 40px Overpass', '800 40px Overpass'].map(f => document.fonts.load(f))), new Promise(r => setTimeout(r, 1500))]); } catch { /* fallback font */ }
  resize(); sim = newSim(); mode = 'menu'; document.body.dataset.mode = mode; panel.menu(choices, hint());
  renderer.setAnimationLoop(frame); $('loading').remove();
}
sim = newSim();
void boot();
if (import.meta.env.DEV) Object.assign(window, { dev: { act, get sim() { return sim; }, get mode() { return mode; }, set look(x: number) { lookTo = x; }, renderer, camera, rig, panel, cockpit } });
