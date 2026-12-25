import '@fontsource/overpass/latin-600.css';
import '@fontsource/overpass/latin-700.css';
import '@fontsource/overpass/latin-800.css';
import * as THREE from 'three';
import { MPH } from './sim/layout';
import { ParkSim } from './sim/parking';
import { BackingSim, TurnaboutSim } from './sim/skills';
import { YardSim } from './sim/yard';
import { Lesson, Sim } from './sim/sim';
import { FULL_LOCK, lockAngle, Steering } from './sim/steering';
import { findUpdate, loadUpdate } from './update';
import { Sound } from './view/audio';
import { TrafficView } from './view/cars';
import { Cockpit, EYE, RIM } from './view/cockpit';
import { Glove } from './view/glove';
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
const choices: Choices = { lesson: 'stop', bay: 'pullin', skill: 'backing', route: 'right', guided: true, rain: false, easy: true };
const wheel = new Steering();
let mode: Mode = 'menu', sim: Lesson, bumps = 0, black = 0, spoken = '', attempt = Math.floor(Math.random() * 1000);
let scenery = '';
function newSim(): Lesson {
  const options = { ...choices, seed: ++attempt, parkHow: renderer.xr.isPresenting ? 'Hold a thumbstick pressed in for one second.' : touch ? 'Tap Park.' : 'Press P.' };
  const s = choices.lesson === 'park' ? new ParkSim(options) : choices.lesson === 'stop' ? new Sim(options)
    : choices.skill === 'backing' ? new BackingSim({ ...options, bay: 'backing' }) : new TurnaboutSim({ ...options, bay: 'turnabout' });
  const want = s instanceof YardSim ? s.options.bay : 'street';
  if (want !== scenery) { scenery = want; town.showLot(s instanceof YardSim ? s.lot : null); renderer.shadowMap.needsUpdate = true; }
  bumps = 0; document.body.dataset.lesson = s instanceof YardSim ? 'yard' : 'street'; return s;
}
const shift = () => { if (mode === 'drive' && sim instanceof YardSim) { sim.shift(); sound.tick(false); } };
const park = () => { if (mode === 'drive' && sim instanceof YardSim) { sim.park(); sound.tick(true); } };
const hint = () => renderer.xr.isPresenting
  ? 'Grip the wheel or use a thumbstick to steer. Right trigger: gas. Left trigger: brake. X: left signal. A: right signal. Y: recenter. B: leave.' + (choices.lesson !== 'stop' ? ' Click a thumbstick to change gear, hold it for Park.' : '')
  : touch ? 'Use the on-screen pedals and wheel buttons. Hold Look to check for traffic.'
    : 'W gas, S brake, A and D steer, Q and E signal, hold J or L to look left or right, ' + (choices.lesson !== 'stop' ? 'R for reverse, P for Park, ' : '') + 'Esc to leave. Or drag to look.';

// ---- Updates: looked for only while the menu is open, and loaded only when asked ----
let update = 0, updating = false, checked = -Infinity;
const showMenu = () => panel.menu(choices, hint(), renderer.xr.isPresenting, updating ? 'loading' : update ? 'ready' : 'none');
async function checkUpdate() {
  if (mode !== 'menu' || update || performance.now() - checked < 15000) return;
  checked = performance.now(); update = await findUpdate();
  if (update && mode === 'menu') showMenu();
}
setInterval(checkUpdate, 60000);
/** VR is closed first: reloading a page while its VR session is open can leave a headset stuck on a blank screen. */
async function leaveAndLoad() {
  const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
  await wait(150); await Promise.race([renderer.xr.getSession()?.end().catch(() => {}), wait(1500)]); loadUpdate(update);
}

function act(a: Action) {
  sound.start();
  if (updating) return;
  if (a === 'update') { updating = true; showMenu(); void leaveAndLoad(); return; }
  if (a === 'guided' || a === 'rain' || a === 'easy') choices[a] = !choices[a];
  else if (a === 'stop' || a === 'park' || a === 'skills') choices.lesson = a;
  else if (a === 'backing' || a === 'turnabout') choices.skill = a;
  else if (a === 'pullin' || a === 'backin' || a === 'parallel') choices.bay = a;
  else if (a === 'left' || a === 'right' || a === 'straight') choices.route = a;
  if (a === 'start') {
    sim = newSim(); mode = 'drive'; spoken = ''; wheel.reset(); look = lookTo = pitch = 0; grabs.clear();
  } else { if (a === 'menu') sound.quiet(); mode = 'menu'; sim = newSim(); showMenu(); void checkUpdate(); }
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
  if (k === 'q') signal('left'); if (k === 'e') signal('right'); if (k === 'r') shift(); if (k === 'p') park();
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
$('shift').addEventListener('click', shift); $('park').addEventListener('click', park);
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
  lookTo = clamp(lookTo + (e.clientX - drag.x) * 0.006, -2.9, 2.9); pitch = clamp(pitch + (e.clientY - drag.y) * 0.004, -0.7, 0.5);
  drag.x = e.clientX; drag.y = e.clientY;
});
renderer.domElement.addEventListener('pointerup', e => { aim(e); const a = pick(); if (a && !drag?.moved) act(a); drag = null; lookTo = 0; pitch = 0; });

// ---- VR hands ----
interface Hand { ray: THREE.XRTargetRaySpace; grip: THREE.Group; side: XRHandedness; pad?: Gamepad; was: boolean[]; beam: THREE.Mesh; glove?: Glove; onRim: number; rim?: number; /** When the stick was pressed in. */ stickAt: number }
/** Hands holding the wheel: `last` is the real hand's angle, `at` is the spot on the rim it holds. */
const grabs = new Map<Hand, { last: number; at: number }>();
const hands: Hand[] = [0, 1].map(i => {
  const h: Hand = { ray: renderer.xr.getController(i), grip: renderer.xr.getControllerGrip(i), side: 'none', was: [], onRim: 0, stickAt: 0,
    beam: new THREE.Mesh(new THREE.CylinderGeometry(0.0015, 0.0015, 1.2).rotateX(Math.PI / 2).translate(0, 0, -0.6), new THREE.MeshBasicMaterial({ color: '#ffffff', depthTest: false })) };
  h.beam.renderOrder = 60;
  h.ray.add(h.beam); rig.add(h.ray, h.grip); h.grip.visible = h.ray.visible = false;
  h.ray.addEventListener('connected', e => {
    h.pad = e.data.gamepad; if (e.data.handedness === h.side) return;
    h.side = e.data.handedness; h.glove?.mesh.removeFromParent();
    h.glove = new Glove(h.side === 'left' ? 'left' : 'right'); rig.add(h.glove.mesh);
  });
  h.ray.addEventListener('disconnected', () => { h.pad = undefined; grabs.delete(h); });
  return h;
});
const tmp = new THREE.Vector3(), dir = new THREE.Vector3(), quat = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
const handAngle = (h: Hand) => {
  cockpit.wheelFrame.worldToLocal(h.grip.getWorldPosition(tmp)); const r = Math.hypot(tmp.x, tmp.y);
  return { a: Math.atan2(tmp.y, tmp.x), near: Math.abs(tmp.z) < 0.16 && r > 0.06 && r < 0.3, center: r < 0.05 };
};
const shortest = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** A held hand sits on the rim and turns with it; a free one follows the controller. The change is eased. */
const free = new THREE.Matrix4(), rim = new THREE.Matrix4(), rimQ = new THREE.Quaternion(), rimP = new THREE.Vector3(), scale = new THREE.Vector3();
function poseGloves(dt: number) {
  for (const h of hands) {
    const g = h.glove; if (!g) continue;
    const held = grabs.get(h), b = h.pad?.buttons; g.mesh.visible = !!h.pad && h.grip.visible; if (!g.mesh.visible) continue;
    const squeeze = b?.[1]?.value ?? 0, trigger = b?.[0]?.value ?? 0;
    // Even an idle hand is curled a little, because it is really holding a controller
    g.pose(held ? 1 : 0.45 + squeeze * 0.5, held ? 0.9 + trigger * 0.1 : 0.35 + trigger * 0.4, Math.min(1, dt * 18));
    h.onRim = clamp(h.onRim + (held ? dt : -dt) * 9, 0, 1); if (held) g.onRim(held.at, RIM, rim);
    g.mesh.position.copy(h.grip.position); g.mesh.quaternion.copy(h.grip.quaternion);
    if (h.onRim && (held || h.rim !== undefined)) {
      if (held) h.rim = held.at; else g.onRim(h.rim!, RIM, rim);
      cockpit.wheel.updateWorldMatrix(true, false); rig.updateWorldMatrix(true, false);
      free.copy(rig.matrixWorld).invert().multiply(cockpit.wheel.matrixWorld).multiply(rim).decompose(rimP, rimQ, scale);
      const t = h.onRim * h.onRim * (3 - 2 * h.onRim); g.mesh.position.lerp(rimP, t); g.mesh.quaternion.slerp(rimQ, t);
    }
  }
}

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
      // A quick click changes gear; holding it in for a second is Park
      const now = performance.now(); if (hit(3)) h.stickAt = now;
      if (h.stickAt && b[3] && now - h.stickAt > 1000) { h.stickAt = 0; park(); void h.pad.hapticActuators?.[0]?.pulse?.(0.7, 80); }
      if (h.stickAt && !b[3]) { if (now - h.stickAt < 600) shift(); h.stickAt = 0; }
      if (hit(4)) signal(h.side === 'left' ? 'left' : 'right');
      if (b[1] && !grabs.has(h)) { const w = handAngle(h); if (w.near) { grabs.set(h, { last: w.a, at: w.a - wheel.angle }); void h.pad.hapticActuators?.[0]?.pulse?.(0.4, 30); } }
      if (!b[1]) grabs.delete(h);
    }
    if (hit(5)) { if (h.side === 'left') recenter(); else if (mode === 'drive') act('menu'); }
    h.was = b;
  }
  panel.setHover(hot);
  const turns: number[] = [];
  for (const [h, g] of grabs) { const { a, center } = handAngle(h); if (!center) { turns.push(shortest(a - g.last)); g.last = a; } }
  return { ...out, turns };
}

// ---- Entering VR ----
const vr = $<HTMLButtonElement>('vr');
navigator.xr?.isSessionSupported('immersive-vr').then(ok => { vr.hidden = !ok; $('quest').hidden = ok; }).catch(() => {});
async function enterVR() {
  sound.start();
  try {
    const s = await navigator.xr!.requestSession('immersive-vr', { optionalFeatures: ['local-floor'] });
    renderer.xr.setFoveation(0.6); await renderer.xr.setSession(s); settle = 20; act('menu');
    s.addEventListener('end', () => { rig.position.copy(EYE); rig.rotation.set(0, 0, 0); camera.position.set(0, 0, 0); hands.forEach(h => (h.pad = undefined)); setTimeout(() => { resize(); act('menu'); }); });
  } catch { $('note').textContent = 'VR could not start here. Open this page directly in the Quest browser.'; }
}
vr.addEventListener('click', enterVR);

function resize() {
  if (renderer.xr.isPresenting) return;
  renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight;
  // Keep about 66 degrees across, so the whole board fits on an upright phone
  camera.fov = clamp(THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(33)) / camera.aspect)), 62, 108); camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

// ---- Frame loop ----
let last = 0, tickOn = false, clock = 0, roll = 0, nod = 0;
/** Most steering a stick or key may ask for: full at walking pace, less as speed rises, so the car isn't twitchy. */
const steerCap = (v: number) => Math.min(0.7, Math.atan(11 / Math.max(v * v, 1)) / 0.611);
function frame(now: number) {
  const dt = Math.min((now - last) / 1000 || 0, 0.05); last = now; clock += dt;
  const xr = renderer.xr.isPresenting, v = sim.vehicle;
  if (xr && settle > 0 && --settle === 0) recenter();

  const lock = lockAngle(choices.easy, v.v);
  let gas = held.has('gas') ? 0.55 : 0, brake = held.has('brake') ? 0.5 : 0;
  if (xr) {
    const i = vrInput(); gas = i.gas; brake = i.brake;
    // The stick always wins, so a stray squeeze can't take over. Turning the wheel by hand is optional.
    if (i.stick) {
      const push = Math.max(0, Math.abs(i.stick) - 0.12) / 0.88;
      wheel.toward(Math.sign(i.stick) * push ** 1.6 * steerCap(v.v), dt * 1.3, lock);
    } else if (grabs.size) wheel.hands(i.turns, lock);
    else wheel.release(dt, v.v, lock);
  } else {
    const want = ((held.has('left') ? 1 : 0) - (held.has('right') ? 1 : 0)) * steerCap(v.v);
    wheel.toward(want, dt * (want ? 0.9 : 1.6), FULL_LOCK);
    // In reverse the look keys turn all the way round to the rear window
    const far = v.gear === 'R' ? 2.85 : 1.25, target = clamp(lookTo + (held.has('lookL') ? far : 0) - (held.has('lookR') ? far : 0), -2.9, 2.9);
    look += (target - look) * Math.min(1, dt * 9); camera.rotation.set(pitch, look, 0, 'YXZ'); camera.position.set(0.3 * THREE.MathUtils.smoothstep(-look, 1.5, 2.6), 0, 0); // lean between the seats to see out the back
  }

  let gaze = look;
  if (xr) { camera.getWorldDirection(dir).applyAxisAngle(up, -car.rotation.y); gaze = Math.atan2(-dir.x, -dir.z); }
  const paused = xr && renderer.xr.getSession()?.visibilityState !== 'visible';
  if (mode === 'drive' && !paused) {
    sim.advance(dt, { throttle: gas, brake, steer: wheel.value, gazeYaw: gaze });
    if (sim.line !== spoken) { spoken = sim.line; sound.say(spoken); }
    if (sim instanceof YardSim && sim.bumps !== bumps) { bumps = sim.bumps; sound.thud(); for (const h of hands) void h.pad?.hapticActuators?.[0]?.pulse?.(0.9, 140); }
    if (sim.end) mode = 'ending';
  }
  // Fade out, park the car, then show the review: no sudden stop in the headset
  black = clamp(black + (mode === 'ending' ? dt * 4 : -dt * 3), 0, 1);
  if (mode === 'ending' && black === 1) { mode = 'review'; document.body.dataset.mode = mode; wheel.reset(); grabs.clear(); panel.review(sim.review()); }
  (fade.material as THREE.MeshBasicMaterial).opacity = black; fade.visible = black > 0;

  const parked = mode === 'review';
  car.position.set(parked ? sim.start.x : v.x, 0, parked ? sim.start.z : v.z); car.rotation.y = parked ? 0 : v.yaw;
  roll += (clamp(v.latAccel * 0.004, -0.03, 0.03) - roll) * Math.min(1, dt * 6); nod += (clamp(v.accel * 0.003, -0.03, 0.02) - nod) * Math.min(1, dt * 6);
  cockpit.group.rotation.set(parked ? 0 : nod, 0, parked ? 0 : -roll);
  cockpit.wheel.rotation.z = wheel.angle; if (xr) poseGloves(dt);
  panel.mesh.visible = mode === 'menu' || parked; cockpit.wheelFrame.visible = !panel.mesh.visible;
  for (const h of hands) h.beam.visible = panel.mesh.visible;

  const on = mode === 'drive' && sim.signal !== 'off' && clock % 0.7 < 0.38; if (on !== tickOn) { tickOn = on; if (mode === 'drive') sound.tick(on); }
  const speed = mode === 'drive' || mode === 'ending' ? v.v : 0;
  cockpit.guide.visible = xr;
  cockpit.update(speed, sim.signal, on, sim.limit, mode === 'drive' ? v.gear : 'D', choices.lesson !== 'stop');
  const line = mode === 'drive' ? sim.line : ''; caption.set(xr ? line : '');
  if (!xr) { $('say').textContent = line; $('mph').textContent = String(Math.round(Math.abs(speed) / MPH)); $('shift').textContent = v.gear === 'R' ? 'Drive' : 'Reverse'; document.body.dataset.signal = on ? sim.signal : 'off'; }
  if (mode === 'menu') sim.idle(dt);
  trafficView.update(parked && !(sim instanceof YardSim) ? [] : sim.cars); town.update(clock, car.position.x, car.position.z, car.rotation.y);
  sound.update(Math.abs(speed), gas, mode === 'drive', choices.rain);

  cockpit.renderMirror(renderer, scene, [rig, panel.mesh, fade]);
  renderer.render(scene, camera);
}

async function boot() {
  try { await Promise.race([Promise.all(['600 40px Overpass', '800 40px Overpass'].map(f => document.fonts.load(f))), new Promise(r => setTimeout(r, 1500))]); } catch { /* fallback font */ }
  resize(); sim = newSim(); mode = 'menu'; document.body.dataset.mode = mode; showMenu(); void checkUpdate();
  renderer.setAnimationLoop(frame); $('loading').remove();
}
sim = newSim();
void boot();
if (import.meta.env.DEV) Object.assign(window, { dev: { act, get sim() { return sim; }, get mode() { return mode; }, set look(x: number) { lookTo = x; }, renderer, camera, rig, panel, cockpit, wheel, hands } });
