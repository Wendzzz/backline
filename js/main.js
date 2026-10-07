import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { VERT, FRAG_FLOOR, FRAG_BACK, FRAG_STRIPE } from './shaders.js';
import { createCar } from './car.js';
import { createWater } from './water.js';
import { createSound } from './audio.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = t => t * t * (3 - 2 * t);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = matchMedia('(hover: none)').matches;

history.scrollRestoration = 'manual';
scrollTo(0, 0);

// ------------------------------------------------------------------ shared uniforms
const BLACK = new THREE.Color().setRGB(0.012, 0.012, 0.014);
const GREEN = new THREE.Color().setRGB(0.004, 0.105, 0.05);
const U = {
  uTime: { value: 0 },
  uKey: { value: 0 }, uSide: { value: 0 }, uAmb: { value: 0.3 },
  uStripeX: { value: -9 }, uStripeI: { value: 0 },
  uCur: { value: new THREE.Vector3(0, 1.4, 3) }, uCurI: { value: 0 },
  uColA: { value: BLACK.clone() }, uColB: { value: GREEN.clone() }, uCapCol: { value: BLACK.clone() },
  uCarX: { value: new THREE.Vector3(1, 0, 0) },
  uWrap: { value: 0 }, uSatin: { value: 0 }, uPpf: { value: 0 },
  uDamage: { value: 0 }, uSplit: { value: 0.5 }, uRes: { value: new THREE.Vector2(1, 1) },
  uDRL: { value: 0 }, uTail: { value: 0 },
  uRip: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 0, -100)) },
  uYaw: { value: 0 }, uBack: { value: 0 }, uBackAll: { value: 0 },
  uTint: { value: new THREE.Color().setRGB(0.55, 0.6, 0.68) },
};

// ------------------------------------------------------------------ renderer and scene
const canvas = $('#stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.setClearColor(0x000000, 1);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(28, 1, 0.5, 80);

const { car, reflection, proxy, surface, setSteer } = createCar(U);
scene.add(reflection, car);
reflection.renderOrder = -1;

const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
  vertexShader: VERT, fragmentShader: FRAG_FLOOR, transparent: true, depthWrite: false,
  uniforms: { ...U, uMirror: { value: 0 } },
}));
floor.renderOrder = 1;
scene.add(floor);

const back = new THREE.Mesh(new THREE.PlaneGeometry(70, 16).translate(0, 8, -5.75), new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG_BACK, uniforms: U }));
scene.add(back);

const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.03, 3.4, 0.03).translate(0, 1.7, -5.6), new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG_STRIPE, uniforms: U }));
scene.add(stripe);

const water = createWater(car, surface, U);
const sound = createSound();

const target = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, target);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(2, 2), 0.32, 0.7, 1.0);
composer.addPass(bloom);
composer.addPass(new OutputPass());

let W = 1, H = 1, PR = 1, fit = 1, narrow = false;
function resize() {
  W = innerWidth; H = innerHeight;
  PR = Math.min(devicePixelRatio || 1, W < 860 ? 2 : 1.75);
  renderer.setPixelRatio(PR);
  renderer.setSize(W, H, false);
  composer.setPixelRatio(PR);
  composer.setSize(W, H);
  U.uRes.value.set(W * PR, H * PR);
  camera.aspect = W / H;
  narrow = W < 860;
  // keep the whole car in frame: portrait screens centre it, landscape ones leave room beside it for copy
  fit = Math.max(1, (narrow ? 1.16 : 1.62) / camera.aspect);
  measure();
}

// ------------------------------------------------------------------ chapters
// Each chapter holds a pose for the car, camera and lights while it is pinned,
// then hands over to the next during the last screen of scroll.
const TINT = [0.55, 0.6, 0.68];
const K = {
  hero:        { yaw: -0.55, dyaw: -0.75, cy: 1.0,  cz: 9.6,  ty: 0.6,  sx: 0,     sy: 0.09,  key: 0.5,  side: 0.5,  lamp: 1.0, drl: 1, tail: 0.25, dmg: 0, steer: 0.22, tint: TINT },
  film:        { yaw: -0.5,  dyaw: 0.55,  cy: 1.15, cz: 8.8,  ty: 0.6,  sx: 0.15,  sy: 0,     key: 0.6,  side: 0.55, lamp: 1.0, drl: 1, tail: 0.25, dmg: 0, steer: 0.0,  tint: [0.5, 0.62, 0.75] },
  ceramic:     { yaw: -0.95, dyaw: 0.2,   cy: 3.7,  cz: 6.9,  ty: 0.5,  sx: 0.13,  sy: 0,     key: 0.55, side: 0.3,  lamp: 1.0, drl: 1, tail: 0.2,  dmg: 0, steer: 0.0,  tint: [0.45, 0.58, 0.7] },
  wrap:        { yaw: 0,     dyaw: 0,     cy: 0.95, cz: 10.2, ty: 0.6,  sx: 0,     sy: 0.03,  key: 0.75, side: 0.6,  lamp: 1.0, drl: 1, tail: 0.25, dmg: 0, steer: 0.0,  tint: TINT },
  correct:     { yaw: 0.32,  dyaw: 0.1,   cy: 1.05, cz: 5.5,  ty: 0.74, sx: 0.24,  sy: 0.15,   key: 0.3,  side: 0.2,  lamp: 1.7, drl: 0.4, tail: 0.25, dmg: 1, steer: 0.0, tint: [0.4, 0.42, 0.46] },
  method:      { yaw: -0.72, dyaw: 0.25,  cy: 2.1,  cz: 8.8,  ty: 0.6,  sx: 0.16,  sy: 0,     key: 0.65, side: 0.45, lamp: 1.0, drl: 1, tail: 0.25, dmg: 0, steer: 0.15, tint: TINT },
  commissions: { yaw: 0.5,   dyaw: 0.5,   cy: 1.3,  cz: 11.5, ty: 0.6,  sx: 0,     sy: 0.02,  key: 0.1,  side: 0.14, lamp: 0.35, drl: 0.3, tail: 0.5, dmg: 0, steer: 0.0, tint: [0.3, 0.3, 0.34] },
  reserve:     { yaw: 1.2,   dyaw: 0.1,   cy: 1.0,  cz: 8.6,  ty: 0.62, sx: 0.17,  sy: 0.02,  key: 0.09, side: 0.2,  lamp: 0.8, drl: 0.6, tail: 1,   dmg: 0, steer: -0.2, tint: [0.75, 0.3, 0.26] },
};
// on phones the car sits in the upper part of the screen and the copy below it
for (const k of Object.values(K)) k.msy = 0.16;
K.reserve.msy = 0.3; K.correct.msy = 0.2;
const NUM = ['yaw', 'cy', 'cz', 'ty', 'sx', 'sy', 'msy', 'key', 'side', 'lamp', 'drl', 'tail', 'dmg', 'steer'];
const sections = $$('.ch').map(el => ({ el, name: el.dataset.ch, k: K[el.dataset.ch], top: 0, h: 1 }));
const railLinks = $$('.rail a');
const goal = { tint: [...TINT] }, cur = { tint: [...TINT] };
for (const n of NUM) { goal[n] = K.hero[n]; cur[n] = K.hero[n]; }

function measure() {
  for (const s of sections) { s.top = s.el.offsetTop; s.h = s.el.offsetHeight; }
}

let active = 0, local = 0, lastScroll = 0, scrollSpeed = 0;
function sample() {
  const y = scrollY;
  let i = 0;
  while (i < sections.length - 1 && y >= sections[i + 1].top) i++;
  const A = sections[i], B = sections[i + 1];
  local = clamp((y - A.top) / Math.max(1, A.h - H));
  const raw = B ? clamp((y - (B.top - H)) / H) : 0;
  const t = smooth(raw);
  for (const n of NUM) {
    const a = A.k[n] + (n === 'yaw' ? A.k.dyaw * local : 0);
    goal[n] = B ? lerp(a, B.k[n], t) : a;
  }
  for (let c = 0; c < 3; c++) goal.tint[c] = B ? lerp(A.k.tint[c], B.k.tint[c], t) : A.k.tint[c];
  // A section's copy holds still for the whole section. Between two sections it clears,
  // the car moves to its next pose on an empty stage, then the next copy arrives.
  const idx = raw > 0.5 ? i + 1 : i;
  const settled = !(raw > 0.06 && raw < 0.94);
  if (idx !== active || settled !== showing) setActive(idx, settled);
  return { i, t };
}

let showing = false, started = false;
function setActive(i, settled = true) {
  const changed = i !== active || !started;
  started = true;
  active = i; showing = settled;
  sections.forEach((s, n) => s.el.classList.toggle('is-on', n === i && settled));
  railLinks.forEach((a, n) => a.classList.toggle('is-on', n === i));
  const name = sections[i].name;
  $('#split').classList.toggle('is-on', name === 'correct' && settled);
  if (!changed) return;
  if (name === 'ceramic') water.burst(now);
  if (name === 'method') startReadings();
}

// ------------------------------------------------------------------ tiny tween helper
// Everything runs on one simulated clock so the intro can be stepped and never drifts from the frame loop.
let now = 0;
const timers = [];
const after = (sec, fn) => timers.push({ at: now + sec, fn });
const tweens = [];
const ease = {
  out: t => 1 - Math.pow(1 - t, 3),
  inOut: t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2,
  sine: t => 0.5 - 0.5 * Math.cos(Math.PI * t),
  linear: t => t,
};
function tween(obj, key, to, dur, fn = ease.out, delay = 0) {
  for (let i = tweens.length - 1; i >= 0; i--) if (tweens[i].obj === obj && tweens[i].key === key && tweens[i].delay <= 0) tweens.splice(i, 1);
  tweens.push({ obj, key, to, from: null, dur, fn, delay, t: 0 });
}
function runTweens(dt) {
  for (let i = timers.length - 1; i >= 0; i--) if (now >= timers[i].at) timers.splice(i, 1)[0].fn();
  for (let i = tweens.length - 1; i >= 0; i--) {
    const w = tweens[i];
    if (w.delay > 0) { w.delay -= dt; continue; }
    if (w.from === null) w.from = w.obj[w.key];
    w.t += dt / w.dur;
    w.obj[w.key] = lerp(w.from, w.to, w.fn(clamp(w.t)));
    if (w.t >= 1) tweens.splice(i, 1);
  }
}

// ------------------------------------------------------------------ ignition
const intro = { lights: 0, yaw: 0.55, drl: 0, shake: 0 };
const body = document.body;
const ignitionBtn = $('#ignition');
let holdTimer = 0, lit = false, armed = false;

// Browsers only allow sound to start from inside a real press. A mouse press or key press
// counts straight away, so the engine fires the moment the ring completes. A finger touching
// the screen does not count until it lifts (Safari, iOS), so on touch the ring completes,
// the button arms, and the engine fires on release with the sound in step.
function hold() {
  if (lit || holdTimer || armed) return;
  sound.unlock();
  ignitionBtn.classList.add('holding');
  holdTimer = setTimeout(() => {
    holdTimer = 0;
    if (sound.running) return ignite(true);
    armed = true;
    ignitionBtn.classList.add('armed');
    $('#gateHint').textContent = 'Release to start';
  }, 700);
}
function release() {
  clearTimeout(holdTimer); holdTimer = 0;
  ignitionBtn.classList.remove('holding');
}
function letGo() {
  if (armed && !lit) { armed = false; ignite(true); }
  else release();
}
function cancelHold() {
  armed = false;
  ignitionBtn.classList.remove('armed');
  $('#gateHint').textContent = 'Hold to start the engine';
  release();
}
ignitionBtn.addEventListener('pointerdown', e => { hold(); try { ignitionBtn.setPointerCapture(e.pointerId); } catch {} });
ignitionBtn.addEventListener('pointerup', letGo);
ignitionBtn.addEventListener('touchend', e => { if (armed) { e.preventDefault(); letGo(); } });
ignitionBtn.addEventListener('pointercancel', cancelHold);
ignitionBtn.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); hold(); } });
ignitionBtn.addEventListener('keyup', letGo);
ignitionBtn.addEventListener('contextmenu', e => e.preventDefault());
$('#silent').addEventListener('click', () => ignite(false));

function setSound(on, starting = false) {
  sound.setEnabled(on);
  // switched on after a silent start: bring the engine in at idle
  if (on && lit && !starting) sound.ignite(true);
  $('#sound').setAttribute('aria-pressed', String(on));
  $('#soundLabel').textContent = on ? 'Sound on' : 'Sound off';
}
$('#sound').addEventListener('click', () => setSound(!sound.enabled));
// keep audio alive: Safari suspends it when the tab is hidden or a call comes in
for (const type of ['pointerup', 'touchend', 'click', 'keydown']) {
  addEventListener(type, () => { if (sound.enabled && !sound.running) sound.unlock(); }, { capture: true, passive: true });
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && sound.enabled) sound.unlock(); });

function ignite(withSound) {
  if (lit) return;
  lit = true;
  release();
  setSound(withSound, true);
  sound.ignite();
  body.classList.add('lit');

  if (reduced) {
    U.uBack.value = 1; U.uBackAll.value = 1;
    tween(intro, 'lights', 1, 1.2); tween(intro, 'drl', 1, 0.6); intro.yaw = 0;
    after(0.7, goLive);
    return;
  }
  const crank = 0.85, sweep = 2.5;
  // the lamps catch twice while the starter turns
  tween(intro, 'drl', 0.3, 0.06, ease.linear, 0.18); tween(intro, 'drl', 0, 0.12, ease.linear, 0.3);
  tween(intro, 'drl', 0.45, 0.06, ease.linear, 0.52); tween(intro, 'drl', 0, 0.14, ease.linear, 0.66);
  // one line of light crosses the room and leaves the silhouette behind it
  after(crank, () => { U.uBack.value = 1; U.uStripeI.value = 1; intro.shake = 1; tween(intro, 'shake', 0, 0.9); });
  tween(U.uStripeX, 'value', 9, sweep, ease.sine, crank);
  const done = crank + sweep;
  tween(U.uStripeI, 'value', 0, 0.4, ease.out, done - 0.2);
  tween(U.uBackAll, 'value', 1, 1.2, ease.out, done - 0.6);
  tween(intro, 'drl', 1, 0.08, ease.linear, done - 0.5);
  tween(intro, 'drl', 0.2, 0.06, ease.linear, done - 0.4);
  tween(intro, 'drl', 1, 0.5, ease.out, done - 0.32);
  tween(intro, 'lights', 1, 2.8, ease.inOut, done - 0.5);
  tween(intro, 'yaw', 0, 3.6, ease.inOut, done - 0.7);
  after(done + 0.5, goLive);
}
function goLive() {
  body.classList.remove('pre');
  body.classList.add('live');
  measure();
}

// ------------------------------------------------------------------ pointer: the hand lamp
const ptr = new THREE.Vector2(0.15, 0.1);
let ptrSeen = false, ptrIdle = 0;
addEventListener('pointermove', e => {
  ptr.set(e.clientX / W * 2 - 1, -(e.clientY / H) * 2 + 1);
  ptrSeen = true; ptrIdle = 0;
}, { passive: true });

const ray = new THREE.Raycaster();
const lampGoal = new THREE.Vector3(0.5, 1.4, 2.5);
const hitN = new THREE.Vector3(), tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3();
function castCar(ndc) {
  ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObject(proxy, false);
  return hits.length ? hits[0] : null;
}
function updateLamp(t, dt) {
  ptrIdle += dt;
  const auto = !ptrSeen || (coarse && ptrIdle > 2.5);
  const ndc = auto ? tmpV2.set(Math.sin(t * 0.42) * 0.5, 0.05 + Math.sin(t * 0.63) * 0.16, 0) : ptr;
  const hit = castCar(ndc);
  if (hit) {
    hitN.copy(hit.face.normal).transformDirection(car.matrixWorld);
    if (hitN.dot(ray.ray.direction) > 0) hitN.negate();
    lampGoal.copy(hit.point).addScaledVector(hitN, 0.5).addScaledVector(ray.ray.direction, -0.12);
  } else {
    const o = ray.ray.origin, d = ray.ray.direction;
    const tt = -(o.x * d.x + (o.y - 0.7) * d.y + o.z * d.z);
    lampGoal.copy(o).addScaledVector(d, tt - 1.1);
  }
  lampGoal.y = Math.max(lampGoal.y, 0.22);
  U.uCur.value.lerp(lampGoal, 1 - Math.exp(-dt * 9));
}

// click the bodywork: an impact the film swallows
let ripN = 0;
addEventListener('pointerdown', e => {
  if (!lit || e.target.closest('a,button,input,label,form,#split,#gate')) return;
  tmpV2.set(e.clientX / W * 2 - 1, -(e.clientY / H) * 2 + 1, 0);
  const hit = castCar(tmpV2);
  if (!hit) return;
  const p = car.worldToLocal(hit.point.clone());
  const edge = lerp(2.9, -2.9, U.uPpf.value);
  if (U.uPpf.value < 0.05 || p.x < edge) return;
  U.uRip.value[ripN++ % 4].set(p.x, p.y, p.z, U.uTime.value);
  sound.impact();
});

// ------------------------------------------------------------------ controls
const wrapRange = $('#wrapRange'), wrapFill = $('#wrapFill');
let wrapGoal = 0, lastTick = 0;
wrapRange.addEventListener('input', () => {
  wrapGoal = wrapRange.value / 1000;
  wrapFill.style.transform = `scaleX(${wrapGoal})`;
  wrapRange.setAttribute('aria-valuetext', wrapGoal < 0.02 ? 'Black' : wrapGoal > 0.98 ? 'Racing green' : `${Math.round(wrapGoal * 100)}% racing green`);
  const step = Math.round(wrapGoal * 24);
  if (step !== lastTick) { lastTick = step; sound.tick(900 + wrapGoal * 500, 0.03); }
});
const satin = { v: 0 };
$$('.seg').forEach(b => b.addEventListener('click', () => {
  $$('.seg').forEach(o => { const on = o === b; o.classList.toggle('is-on', on); o.setAttribute('aria-pressed', String(on)); });
  tween(satin, 'v', +b.dataset.finish, 0.5);
  sound.tick(1400, 0.04);
}));

const splitEl = $('#split');
let splitGoal = 0.5, splitDrag = false;
function setSplit(v) {
  splitGoal = clamp(v, 0.04, 0.96);
  splitEl.setAttribute('aria-valuenow', Math.round(splitGoal * 100));
}
splitEl.addEventListener('pointerdown', e => { e.preventDefault(); splitDrag = true; splitEl.classList.add('dragging'); try { splitEl.setPointerCapture(e.pointerId); } catch {} });
splitEl.addEventListener('pointermove', e => { if (splitDrag) setSplit(e.clientX / W); });
const endDrag = () => { splitDrag = false; splitEl.classList.remove('dragging'); };
splitEl.addEventListener('pointerup', endDrag);
splitEl.addEventListener('pointercancel', endDrag);
splitEl.addEventListener('keydown', e => {
  const d = { ArrowLeft: -0.04, ArrowRight: 0.04, Home: -1, End: 1 }[e.key];
  if (d) { e.preventDefault(); setSplit(splitGoal + d); }
});

$('#rinse').addEventListener('click', () => { water.burst(now); sound.tick(700, 0.04); });

railLinks.forEach((a, i) => a.addEventListener('click', e => {
  e.preventDefault();
  scrollTo({ top: sections[i].top + (i === 0 ? 0 : 2), behavior: reduced ? 'auto' : 'smooth' });
}));
$$('a[href="#reserve"], a[href="#top"]').forEach(a => a.addEventListener('click', e => {
  if (a.closest('.rail')) return;
  e.preventDefault();
  const s = a.getAttribute('href') === '#top' ? 0 : sections[sections.length - 1].top + sections[sections.length - 1].h;
  scrollTo({ top: s, behavior: reduced ? 'auto' : 'smooth' });
}));

// ------------------------------------------------------------------ paint depth callouts
const READINGS = [
  { label: 'Bonnet', x: 1.42, s7: 6.55, side: 1, um: 118 },
  { label: 'Front wing', x: 1.28, s7: 3.75, side: 1, um: 124 },
  { label: 'Door', x: 0.22, s7: 3.5, side: 1, um: 131 },
  { label: 'Roof', x: -0.25, s7: 6.72, side: 1, um: 112 },
  { label: 'Rear quarter', x: -1.3, s7: 4.05, side: 1, um: 127 },
].map(r => {
  const u = surface.xToU(r.x), v = surface.sToV(r.s7, r.side);
  const el = document.createElement('div');
  el.className = 'callout';
  el.innerHTML = `<div><b>0 µm</b>${r.label}</div>`;
  $('#callouts').append(el);
  return { ...r, el, val: el.querySelector('b'), p: new THREE.Vector3().fromArray(surface.P(u, v, [])), n: new THREE.Vector3().fromArray(surface.N(u, v, [])).normalize(), shown: 0 };
});
let readingsAt = -1;
function startReadings() { readingsAt = now; }
function updateCallouts(t) {
  const on = sections[active].name === 'method';
  READINGS.forEach((r, i) => {
    tmpV.copy(r.p).applyMatrix4(car.matrixWorld);
    hitN.copy(r.n).transformDirection(car.matrixWorld);
    const facing = hitN.dot(tmpV2.copy(camera.position).sub(tmpV).normalize()) > 0.12;
    const age = t - readingsAt - 0.35 - i * 0.16;
    const show = on && facing && age > 0;
    r.el.classList.toggle('is-on', show);
    if (!on) return;
    tmpV.project(camera);
    r.el.style.transform = `translate3d(${((tmpV.x + 1) / 2 * W).toFixed(1)}px, ${((1 - tmpV.y) / 2 * H).toFixed(1)}px, 0)`;
    const n = Math.round(r.um * ease.out(clamp(age / 0.9)));
    if (n !== r.shown) { r.shown = n; r.val.textContent = `${n} µm`; }
  });
}

// ------------------------------------------------------------------ booking form
const form = $('#reserveForm');
const MESSAGES = { 'f-name': 'Add your name so we know who to ask for.', 'f-contact': 'Add an email address or phone number.', 'f-car': 'Tell us which car it is.' };
function check(input) {
  const bad = !input.value.trim();
  input.setAttribute('aria-invalid', String(bad));
  $(`.err[data-for="${input.id}"]`).textContent = bad ? MESSAGES[input.id] : '';
  return !bad;
}
$$('input[required]', form).forEach(i => i.addEventListener('input', () => { if (i.getAttribute('aria-invalid') === 'true') check(i); }));
form.addEventListener('submit', e => {
  e.preventDefault();
  const inputs = $$('input[required]', form);
  const ok = inputs.map(check);
  if (ok.includes(false)) { inputs[ok.indexOf(false)].focus(); return; }
  const btn = $('#reserveBtn');
  btn.classList.add('is-busy');
  setTimeout(() => {
    btn.classList.remove('is-busy');
    btn.disabled = true;
    btn.querySelector('span').textContent = 'Bay requested';
    $('#formDone').textContent = `Thanks, ${form.name.value.trim().split(' ')[0]}. We will call within one working day.`;
    // the car answers with its brake light
    intro.flash = 1; tween(intro, 'flash', 0, 1.6, ease.out, 0.25);
    sound.tick(520, 0.06);
  }, 450);
});
intro.flash = 0;

// ------------------------------------------------------------------ frame loop
const coverageEl = $('#coverage'), coverageBar = $('#coverageBar'), filmTry = $('#filmTry');
let shownCoverage = -1, lastRain = 0;
const filmIndex = sections.findIndex(s => s.name === 'film');
const ceramicIndex = sections.findIndex(s => s.name === 'ceramic');
const capCol = new THREE.Color();

let lastFrame = performance.now();
function frame(ms) {
  const dt = Math.min(Math.max((ms - lastFrame) / 1000, 0), 0.05);
  lastFrame = ms;
  requestAnimationFrame(frame);
  step(dt);
}
function step(dt) {
  now += dt;
  const t = now;
  U.uTime.value = t;
  runTweens(dt);

  const { i } = sample();
  const k = 1 - Math.exp(-dt * (reduced ? 30 : 4.2));
  for (const n of NUM) cur[n] = lerp(cur[n], goal[n], k);
  for (let c = 0; c < 3; c++) cur.tint[c] = lerp(cur.tint[c], goal.tint[c], k);

  const v = Math.abs(scrollY - lastScroll) / Math.max(dt, 1e-3) / Math.max(H, 1);
  lastScroll = scrollY;
  body.classList.toggle('scrolled', scrollY > 8);
  scrollSpeed = lerp(scrollSpeed, clamp(v * 0.35), 1 - Math.exp(-dt * 5));
  sound.rev(scrollSpeed);

  // pose
  const yaw = cur.yaw + intro.yaw;
  car.rotation.y = yaw; reflection.rotation.y = yaw;
  setSteer(cur.steer * intro.lights);
  U.uYaw.value = yaw;
  U.uCarX.value.set(Math.cos(yaw), 0, -Math.sin(yaw));
  const shake = reduced ? 0 : intro.shake * 0.006;
  camera.position.set(Math.sin(t * 91) * shake, cur.cy + Math.sin(t * 77) * shake, cur.cz * fit);
  camera.lookAt(0, cur.ty, 0);
  const sx = narrow ? 0 : cur.sx, sy = narrow ? cur.msy : cur.sy;
  camera.setViewOffset(W, H, -sx * W, sy * H, W, H);
  camera.updateMatrixWorld();
  car.updateMatrixWorld();

  // light rig
  const L = intro.lights;
  U.uKey.value = cur.key * L;
  U.uSide.value = cur.side * L;
  U.uAmb.value = lerp(0.3, 1, L);
  U.uCurI.value = cur.lamp * lerp(0.35, 1, L);
  U.uDRL.value = cur.drl * intro.drl;
  U.uTail.value = cur.tail * L + intro.flash * 1.5;
  U.uTint.value.setRGB(cur.tint[0], cur.tint[1], cur.tint[2]);
  stripe.position.x = U.uStripeX.value;
  stripe.visible = U.uStripeI.value > 0.001;
  updateLamp(t, dt);

  // film
  const ppfGoal = i < filmIndex ? 0 : i > filmIndex ? 1 : smooth(clamp((local - 0.05) / 0.75));
  U.uPpf.value = lerp(U.uPpf.value, ppfGoal, 1 - Math.exp(-dt * 6));
  const cov = Math.round(clamp(U.uPpf.value * 1.01) * 100);
  if (cov !== shownCoverage) {
    shownCoverage = cov;
    coverageEl.textContent = cov;
    coverageBar.style.transform = `scaleX(${cov / 100})`;
    filmTry.classList.toggle('is-ready', cov > 60);
  }

  // colour
  U.uWrap.value = lerp(U.uWrap.value, wrapGoal, 1 - Math.exp(-dt * 10));
  U.uSatin.value = satin.v;
  capCol.copy(U.uColA.value).lerp(U.uColB.value, smooth(clamp((U.uWrap.value - 0.6) / 0.06)));
  U.uCapCol.value.copy(capCol);
  if (sections[active].name === 'wrap') {
    const w = U.uWrap.value;
    U.uTint.value.setRGB(lerp(cur.tint[0], 0.3, w), lerp(cur.tint[1], 0.62, w), lerp(cur.tint[2], 0.45, w));
  }

  // correction
  U.uDamage.value = cur.dmg > 0.02 ? clamp(cur.dmg * 1.1) : 0;
  U.uSplit.value = lerp(U.uSplit.value, splitGoal, 1 - Math.exp(-dt * 14));
  if (U.uDamage.value > 0) splitEl.style.transform = `translate3d(${(U.uSplit.value * W).toFixed(1)}px,0,0)`;

  // water
  const inCeramic = active === ceramicIndex;
  if (inCeramic && t - water.lastBurst > 9.5) water.burst(t);
  const w = water.update(t, dt, inCeramic);
  if (Math.abs(w.raining - lastRain) > 0.02) { lastRain = w.raining; sound.rain(w.raining); }

  updateCallouts(t);
  composer.render(dt);
}

// ?skip jumps past the ignition sequence; ?debug exposes a stepper for working on a single moment
const params = new URLSearchParams(location.search);
if (params.has('debug')) window.__bl = { U, K, intro, cur, water, ignite, run: (sec, dt = 1 / 60) => { for (let n = Math.round(sec / dt); n > 0; n--) step(dt); } };
if (params.has('skip')) {
  lit = true; body.classList.add('lit');
  U.uBack.value = 1; U.uBackAll.value = 1; intro.lights = 1; intro.drl = 1; intro.yaw = 0;
  goLive();
}

addEventListener('resize', resize);
resize();
setActive(0);
requestAnimationFrame(frame);
document.fonts?.ready.then(measure);
