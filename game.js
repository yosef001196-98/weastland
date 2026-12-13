import * as THREE from 'three';

/* ============================================================
   أرض النجاة — first playable milestone (M1)
   Original low-poly 3D survival loop for mobile browsers.
   One clearing, one day, one night, one wolf.
   ============================================================ */

const SAVE_KEY = 'weastland.m1.v1';

const C = {
  worldRadius: 52,
  dayLength: 150,        // seconds of daylight
  nightLength: 90,       // seconds of night
  playerSpeed: 4.4,
  wolfSpeed: 3.35,
  fireProtect: 6.5,      // player inside this radius of a lit fire is safe
  wolfKeepAway: 9.5,
  biteRange: 1.9,
  biteDamage: 12,
  biteCooldown: 1.35,
  actionRange: 3.2,
  wolfHp: 100,
  axeHit: 34,
  fistHit: 12,
  nodeHp: 3,
};

/* ---------- tiny helpers ---------- */
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261213);
const rnd = (a, b) => a + rand() * (b - a);
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const AR_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
const arNum = (n) => String(n).split('').map((c) => (/[0-9]/.test(c) ? AR_DIGITS[+c] : c)).join('');

/* ---------- state ---------- */
const state = {
  started: false,
  phase: 'day',
  day: 1,
  timer: 0,
  hp: 100,
  wood: 0,
  stone: 0,
  hasAxe: false,
  fireLit: false,
  firePos: null,
  wolf: null,
  dead: false,
  won: false,
};

/* ---------- renderer / scene ---------- */
const canvas = document.getElementById('cv');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight, false);

const scene = new THREE.Scene();
const DAY_SKY = new THREE.Color(0x93b8d4);
const NIGHT_SKY = new THREE.Color(0x0b1226);
scene.background = DAY_SKY.clone();
scene.fog = new THREE.Fog(DAY_SKY.clone().getHex(), 40, 125);

const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 320);
const CAM_OFFSET = new THREE.Vector3(0, 11.6, 17.2);

const hemi = new THREE.HemisphereLight(0xcfe3ff, 0x2a3a24, 0.85);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0cc, 1.15);
sun.position.set(26, 44, 18);
scene.add(sun);

/* ---------- ground ---------- */
function buildGround() {
  const size = 140, seg = 56;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = [];
  const base = new THREE.Color(0x3f6b3a);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const d = Math.hypot(x, z);
    // gentle rolling ground, flatter in the middle clearing
    const h = (Math.sin(x * 0.11) + Math.cos(z * 0.13)) * 0.22 * clamp(d / 22, 0, 1) + rnd(-0.06, 0.06);
    pos.setY(i, h);
    const c = base.clone();
    c.offsetHSL(rnd(-0.02, 0.02), rnd(-0.06, 0.06), rnd(-0.05, 0.05));
    if (d < 16) c.offsetHSL(0.01, 0.03, 0.03); // lighter clearing
    colors.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  scene.add(mesh);
  return mesh;
}
buildGround();

/* ---------- trees & rocks ---------- */
const trunkGeo = new THREE.CylinderGeometry(0.17, 0.24, 1.5, 6);
const foliageGeo = new THREE.ConeGeometry(1.5, 3.7, 7);
const foliageGeo2 = new THREE.ConeGeometry(1.05, 2.6, 7);
const trunkMat = new THREE.MeshLambertMaterial({ color: 0x6b4a2f });
const foliageMat = new THREE.MeshLambertMaterial({ color: 0x2f6b3c });
const foliageMat2 = new THREE.MeshLambertMaterial({ color: 0x3b7d46 });
const rockGeo = new THREE.DodecahedronGeometry(0.62, 0);
const rockMat = new THREE.MeshLambertMaterial({ color: 0x8a8f8b });

const trees = [];
const rocks = [];

function makeTree(x, z) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(trunkGeo, trunkMat);
  trunk.position.y = 0.75;
  const f1 = new THREE.Mesh(foliageGeo, foliageMat);
  f1.position.y = 3.0;
  const f2 = new THREE.Mesh(foliageGeo2, foliageMat2);
  f2.position.y = 4.35;
  g.add(trunk, f1, f2);
  const s = rnd(0.82, 1.25);
  g.scale.setScalar(s);
  g.position.set(x, 0, z);
  g.rotation.y = rnd(0, Math.PI * 2);
  scene.add(g);
  return { type: 'tree', mesh: g, pos: { x, z }, hp: C.nodeHp, alive: true, trunk, f1, f2, baseScale: s };
}

function makeRock(x, z) {
  const m = new THREE.Mesh(rockGeo, rockMat);
  const s = rnd(0.7, 1.25);
  m.scale.set(s, s * rnd(0.6, 0.9), s);
  m.position.set(x, 0.3, z);
  m.rotation.set(rnd(0, 1), rnd(0, 6), rnd(0, 1));
  scene.add(m);
  return { type: 'rock', mesh: m, pos: { x, z }, hp: C.nodeHp, alive: true, baseScale: s };
}

(function placeNodes() {
  // ring of forest around the clearing
  for (let i = 0; i < 64; i++) {
    const a = rand() * Math.PI * 2;
    const r = rnd(16, 44);
    trees.push(makeTree(Math.cos(a) * r, Math.sin(a) * r));
  }
  for (let i = 0; i < 10; i++) {
    const a = rand() * Math.PI * 2;
    const r = rnd(7, 30);
    rocks.push(makeRock(Math.cos(a) * r, Math.sin(a) * r));
  }
})();

/* ---------- bushes (cheap depth cues) ---------- */
(function placeBushes() {
  const geo = new THREE.IcosahedronGeometry(0.42, 0);
  const mats = [
    new THREE.MeshLambertMaterial({ color: 0x2f5c34 }),
    new THREE.MeshLambertMaterial({ color: 0x3a6b3c }),
  ];
  for (let i = 0; i < 52; i++) {
    const a = rand() * Math.PI * 2;
    const r = rnd(6, 44);
    const m = new THREE.Mesh(geo, mats[i % 2]);
    const sc = rnd(0.7, 1.5);
    m.scale.set(sc, sc * rnd(0.6, 0.9), sc);
    m.position.set(Math.cos(a) * r, 0.18, Math.sin(a) * r);
    m.rotation.y = rand() * 6;
    scene.add(m);
  }
})();

/* ---------- campfire ---------- */
const fireGroup = new THREE.Group();
(function buildFire() {
  const logGeo = new THREE.CylinderGeometry(0.13, 0.13, 1.1, 5);
  const logMat = new THREE.MeshLambertMaterial({ color: 0x53381f });
  for (let i = 0; i < 4; i++) {
    const l = new THREE.Mesh(logGeo, logMat);
    l.rotation.z = Math.PI / 2;
    l.rotation.y = (i / 4) * Math.PI;
    l.position.y = 0.15;
    fireGroup.add(l);
  }
  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.42, 1.15, 6),
    new THREE.MeshBasicMaterial({ color: 0xff9a3c, transparent: true, opacity: 0.92 })
  );
  flame.position.y = 0.75;
  flame.name = 'flame';
  fireGroup.add(flame);
  const light = new THREE.PointLight(0xff9a4d, 0, 26, 2);
  light.position.y = 1.1;
  light.name = 'firelight';
  fireGroup.add(light);
  fireGroup.visible = false;
  scene.add(fireGroup);
})();

/* ---------- player ---------- */
const player = {
  pos: new THREE.Vector3(0, 0, 6),
  mesh: new THREE.Group(),
  parts: {},
  walk: 0,
};
(function buildPlayer() {
  const skin = new THREE.MeshLambertMaterial({ color: 0xc99a6b });
  const shirt = new THREE.MeshLambertMaterial({ color: 0x3b6ea5 });
  const pants = new THREE.MeshLambertMaterial({ color: 0x2f3b52 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.8, 0.36), shirt);
  body.position.y = 1.05;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.44, 0.44), skin);
  head.position.y = 1.72;
  const legGeo = new THREE.BoxGeometry(0.22, 0.62, 0.24);
  const lLeg = new THREE.Mesh(legGeo, pants); lLeg.position.set(0.16, 0.32, 0);
  const rLeg = new THREE.Mesh(legGeo, pants); rLeg.position.set(-0.16, 0.32, 0);
  const armGeo = new THREE.BoxGeometry(0.18, 0.6, 0.2);
  const lArm = new THREE.Mesh(armGeo, shirt); lArm.position.set(0.42, 1.1, 0);
  const rArm = new THREE.Mesh(armGeo, shirt); rArm.position.set(-0.42, 1.1, 0);
  player.mesh.add(body, head, lLeg, rLeg, lArm, rArm);
  player.mesh.position.copy(player.pos);
  scene.add(player.mesh);
  player.parts = { lLeg, rLeg, lArm, rArm, body, head };
})();

/* ---------- wolf ---------- */
const WOLF_BODY = new THREE.MeshLambertMaterial({ color: 0x5c5c5c });
const WOLF_DARK = new THREE.MeshLambertMaterial({ color: 0x434343 });
function buildWolf() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.52, 1.15), WOLF_BODY);
  body.position.y = 0.62;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.4, 0.42), WOLF_DARK);
  head.position.set(0, 0.78, 0.66);
  const snout = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.18, 0.3), WOLF_DARK);
  snout.position.set(0, 0.7, 0.95);
  const earGeo = new THREE.BoxGeometry(0.1, 0.18, 0.1);
  const e1 = new THREE.Mesh(earGeo, WOLF_DARK); e1.position.set(0.14, 1.02, 0.6);
  const e2 = new THREE.Mesh(earGeo, WOLF_DARK); e2.position.set(-0.14, 1.02, 0.6);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.5), WOLF_DARK);
  tail.position.set(0, 0.7, -0.72);
  const legGeo = new THREE.BoxGeometry(0.14, 0.45, 0.14);
  const legs = [];
  [[0.18, 0.42], [-0.18, 0.42], [0.18, -0.42], [-0.18, -0.42]].forEach(([x, z]) => {
    const l = new THREE.Mesh(legGeo, WOLF_DARK);
    l.position.set(x, 0.22, z);
    legs.push(l);
  });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffd75e });
  const eyeGeo = new THREE.SphereGeometry(0.045, 6, 5);
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat); eyeL.position.set(0.11, 0.84, 0.87);
  const eyeR = new THREE.Mesh(eyeGeo, eyeMat); eyeR.position.set(-0.11, 0.84, 0.87);
  g.add(body, head, snout, e1, e2, tail, ...legs, eyeL, eyeR);
  g.visible = false;
  scene.add(g);
  return { mesh: g, legs };
}
const wolfModel = buildWolf();

function spawnWolf() {
  const a = rand() * Math.PI * 2;
  const r = 26;
  const pos = new THREE.Vector3(
    clamp(player.pos.x + Math.cos(a) * r, -C.worldRadius, C.worldRadius), 0,
    clamp(player.pos.z + Math.sin(a) * r, -C.worldRadius, C.worldRadius)
  );
  state.wolf = { pos, hp: C.wolfHp, alive: true, cooldown: 0 };
  wolfModel.mesh.visible = true;
  wolfModel.mesh.scale.setScalar(1);
  wolfModel.mesh.position.copy(pos);
}
function despawnWolf() {
  if (state.wolf) state.wolf.alive = false;
  wolfModel.mesh.visible = false;
}

/* ---------- visuals: day / night ---------- */
function distPointSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz || 1;
  let t = ((px - ax) * dx + (pz - az) * dz) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

function updateCamera() {
  let ox = CAM_OFFSET.x, oy = CAM_OFFSET.y, oz = CAM_OFFSET.z;
  const cx = player.pos.x + ox, cz = player.pos.z + oz;
  let blocked = false;
  for (const t of trees) {
    if (!t.alive) continue;
    if (Math.hypot(t.pos.x - cx, t.pos.z - cz) < 4.6) { blocked = true; break; }
  }
  if (blocked) { ox *= 0.5; oy = oy * 0.82; oz *= 0.45; }
  camera.position.set(player.pos.x + ox, oy, player.pos.z + oz);
  camera.lookAt(player.pos.x, 1.2, player.pos.z);
  // never let a tree stand between the camera and the player
  const camX = camera.position.x, camZ = camera.position.z;
  for (const t of trees) {
    if (!t.alive) continue;
    const dCam = Math.hypot(t.pos.x - camX, t.pos.z - camZ);
    const dLine = distPointSeg(t.pos.x, t.pos.z, camX, camZ, player.pos.x, player.pos.z);
    t.mesh.visible = dCam > 11.0 && dLine > 1.9;
  }
}

let nightBlend = 0;
function applyPhaseVisuals(dt) {
  const target = state.phase === 'night' ? 1 : 0;
  nightBlend += (target - nightBlend) * Math.min(1, dt * 2.2);
  const sky = DAY_SKY.clone().lerp(NIGHT_SKY, nightBlend);
  scene.background.copy(sky);
  scene.fog.color.copy(sky);
  scene.fog.near = 40 - nightBlend * 18;
  scene.fog.far = 125 - nightBlend * 70;
  hemi.intensity = 0.85 - nightBlend * 0.45;
  hemi.color.setHex(0xcfe3ff).lerp(new THREE.Color(0x2a3a66), nightBlend);
  sun.intensity = 1.15 - nightBlend * 0.78;
  sun.color.setHex(0xfff0cc).lerp(new THREE.Color(0x8fa6ff), nightBlend);
  if (state.fireLit) {
    const l = fireGroup.getObjectByName('firelight');
    l.intensity = 1.6 + nightBlend * 2.6;
  }
}

/* ---------- input ---------- */
const input = { x: 0, y: 0 };
const stickEl = document.getElementById('stick');
const knobEl = document.getElementById('knob');
const actEl = document.getElementById('act');
let stickId = null;
let stickCenter = { x: 0, y: 0 };

function stickMove(e) {
  const dx = e.clientX - stickCenter.x;
  const dy = e.clientY - stickCenter.y;
  const max = 52;
  const len = Math.hypot(dx, dy) || 1;
  const k = Math.min(1, len / max);
  input.x = (dx / len) * k;
  input.y = (dy / len) * k;
  knobEl.style.transform = `translate(calc(-50% + ${input.x * max}px), calc(-50% + ${input.y * max}px))`;
}
stickEl.addEventListener('pointerdown', (e) => {
  stickId = e.pointerId;
  stickEl.setPointerCapture(e.pointerId);
  const r = stickEl.getBoundingClientRect();
  stickCenter = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  stickMove(e);
});
stickEl.addEventListener('pointermove', (e) => { if (e.pointerId === stickId) stickMove(e); });
['pointerup', 'pointercancel', 'pointerleave'].forEach((t) =>
  stickEl.addEventListener(t, (e) => {
    if (e.pointerId !== stickId) return;
    stickId = null; input.x = 0; input.y = 0;
    knobEl.style.transform = 'translate(-50%, -50%)';
  })
);

actEl.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  actEl.classList.add('busy');
  doAction();
});
['pointerup', 'pointercancel', 'pointerleave'].forEach((t) =>
  actEl.addEventListener(t, () => actEl.classList.remove('busy'))
);

document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());

/* ---------- UI ---------- */
const ui = {
  day: document.getElementById('chip-day'),
  hpbar: document.getElementById('hpbar'),
  wood: document.getElementById('wood'),
  stone: document.getElementById('stone'),
  axe: document.getElementById('craft-axe'),
  fire: document.getElementById('craft-fire'),
  hint: document.getElementById('hint'),
  overlay: document.getElementById('overlay'),
  ovTitle: document.getElementById('ov-title'),
  ovText: document.getElementById('ov-text'),
  ovList: document.getElementById('ov-list'),
  ovBtn: document.getElementById('ov-btn'),
  ovNote: document.getElementById('ov-note'),
};

let toastUntil = 0;
function toast(msg, sec = 3.2) {
  ui.hint.textContent = msg;
  toastUntil = performance.now() + sec * 1000;
}

let overlayHandler = null;
function showOverlay({ title, text, list, btn, note }) {
  ui.ovTitle.textContent = title;
  ui.ovText.innerHTML = text;
  ui.ovList.innerHTML = (list || []).map((li) => `<li>${li}</li>`).join('');
  ui.ovList.style.display = list && list.length ? 'block' : 'none';
  ui.ovBtn.textContent = btn;
  ui.ovNote.textContent = note || '';
  ui.overlay.classList.add('show');
}
function hideOverlay() { ui.overlay.classList.remove('show'); }

ui.ovBtn.addEventListener('click', () => {
  if (overlayHandler) overlayHandler();
});

function updateHud() {
  ui.day.textContent = `اليوم ${arNum(state.day)} · ${state.phase === 'night' ? 'ليل' : 'نهار'}`;
  ui.day.classList.toggle('night', state.phase === 'night');
  const hp = clamp(state.hp, 0, 100);
  ui.hpbar.style.width = `${hp}%`;
  ui.hpbar.style.background = hp > 60 ? '#6fd06a' : hp > 30 ? '#e8c14a' : '#e8664a';
  ui.wood.textContent = arNum(state.wood);
  ui.stone.textContent = arNum(state.stone);
  const canAxe = !state.hasAxe && state.wood >= 3 && state.stone >= 2;
  const canFire = !state.fireLit && state.wood >= 4 && state.stone >= 3;
  ui.axe.disabled = state.hasAxe;
  ui.fire.disabled = state.fireLit;
  ui.axe.classList.toggle('ready', canAxe);
  ui.fire.classList.toggle('ready', canFire);
  ui.axe.firstChild.textContent = state.hasAxe ? 'الفأس معاك ' : 'فأس ';
  ui.fire.firstChild.textContent = state.fireLit ? 'النار مولّعة ' : 'نار ';
}

function nearestNode(range) {
  let best = null, bestD = Infinity;
  for (const n of trees.concat(rocks)) {
    if (!n.alive) continue;
    const d = dist2(player.pos, n.pos);
    if (d <= range && d < bestD) { best = n; bestD = d; }
  }
  return best;
}

function updatePrompt() {
  const w = state.wolf;
  const wolfNear = w && w.alive && dist2(player.pos, w.pos) <= C.actionRange;
  const n = wolfNear ? null : nearestNode(C.actionRange);

  // the button always shows what the next tap will do
  if (wolfNear) {
    actEl.textContent = 'اهجم';
    actEl.classList.add('attack');
  } else {
    actEl.classList.remove('attack');
    actEl.textContent = n ? (n.type === 'tree' ? 'اقطع' : 'اكسر') : (state.hasAxe ? 'اهجم' : 'اقطع');
  }

  if (performance.now() < toastUntil) return;
  if (wolfNear) ui.hint.textContent = state.hasAxe ? 'الفأس في إيدك — اهجم' : 'من غير فأس الضرب ضعيف';
  else if (n) ui.hint.textContent = n.type === 'tree' ? 'شجرة قدامك' : 'حجر قدامك';
  else ui.hint.textContent = state.phase === 'night' && !state.fireLit ? 'الليل جه ومفيش نار!' : '';
}

/* ---------- actions ---------- */
function doAction() {
  if (!state.started || state.dead || state.won) return null;
  const w = state.wolf;
  if (w && w.alive && dist2(player.pos, w.pos) <= C.actionRange) {
    w.hp -= state.hasAxe ? C.axeHit : C.fistHit;
    wolfModel.mesh.scale.setScalar(w.hp > 0 ? 1 : 0.001);
    if (w.hp <= 0) { despawnWolf(); toast('قتلت الذئب', 4); }
    save();
    updateHud();
    return 'attack';
  }
  const n = nearestNode(C.actionRange);
  if (!n) return null;
  n.hp -= 1;
  if (n.type === 'tree') state.wood += 1; else state.stone += 1;
  if (n.hp <= 0) {
    n.alive = false;
    if (n.type === 'tree') {
      n.f1.visible = false; n.f2.visible = false;
      n.mesh.scale.y = n.baseScale * 0.34;
    } else {
      n.mesh.scale.setScalar(0.34);
      n.mesh.position.y = 0.12;
    }
  } else {
    n.mesh.rotation.y += 0.08;
  }
  save();
  updateHud();
  return n.type;
}

function craftAxe() {
  if (state.hasAxe) return 'have';
  if (state.wood < 3 || state.stone < 2) return 'no';
  state.wood -= 3; state.stone -= 2; state.hasAxe = true;
  toast('الفأس جاهز — ضربتك بقت أقوى', 4);
  save(); updateHud();
  return 'ok';
}

function craftFire() {
  if (state.fireLit) return 'have';
  if (state.wood < 4 || state.stone < 3) return 'no';
  state.wood -= 4; state.stone -= 3; state.fireLit = true;
  const fx = clamp(player.pos.x, -30, 30);
  const fz = clamp(player.pos.z, -30, 30);
  state.firePos = { x: fx, z: fz };
  fireGroup.position.set(fx, 0, fz);
  fireGroup.visible = true;
  toast('النار مولّعة — اقف جنبها بالليل', 4.5);
  save(); updateHud();
  return 'ok';
}

ui.axe.addEventListener('click', craftAxe);
ui.fire.addEventListener('click', craftFire);

/* ---------- simulation ---------- */
function clampWorld(v) {
  const r = Math.hypot(v.x, v.z);
  if (r > C.worldRadius) {
    v.x = (v.x / r) * C.worldRadius;
    v.z = (v.z / r) * C.worldRadius;
  }
}

function startNight() {
  state.phase = 'night';
  state.timer = 0;
  spawnWolf();
  toast(state.fireLit ? 'الليل جه — اقف جنب النار' : 'الليل جه ومفيش نار!', 4.5);
  save();
  updateHud();
}

function endNight() {
  state.phase = 'day';
  state.timer = 0;
  despawnWolf();
  state.day += 1;
  toast('طلع النهار — نجيت الليلة', 4);
  save();
  updateHud();
  if (state.day >= 2) win();
}

function win() {
  state.won = true;
  save();
  showOverlay({
    title: 'عدّيت الليلة',
    text: 'نجيت أول ليلة في أرض النجاة.<br>ده أول هدف في اللعبة، ومن هنا نكبر: عالم أوسع، حيوانات، ومخيم تبنيه.',
    list: [],
    btn: 'العب تاني',
    note: 'أول نسخة تجريبية — لسه من غير صوت وموديلات حقيقية.',
  });
  overlayHandler = () => { resetGame(); startGame(); };
}

function die() {
  state.dead = true;
  save();
  showOverlay({
    title: 'مِت',
    text: 'الذئب خدك. جرّب تاني: اصنع الفأس والنار قبل ما الليل ييجي، واقف جنب النار بالليل.',
    list: [],
    btn: 'من الأول',
    note: '',
  });
  overlayHandler = () => { resetGame(); startGame(); };
}

function updateWolf(dt) {
  const w = state.wolf;
  if (!w || !w.alive) return;
  const dx = player.pos.x - w.pos.x;
  const dz = player.pos.z - w.pos.z;
  const d = Math.hypot(dx, dz) || 1;
  const nx = dx / d, nz = dz / d;
  const protectedByFire = state.fireLit && state.firePos &&
    dist2(player.pos, state.firePos) < C.fireProtect;

  let vx = 0, vz = 0;
  if (protectedByFire) {
    if (d < C.wolfKeepAway) { vx = -nx; vz = -nz; }        // back away from the fire
    else { vx = -nz * 0.6; vz = nx * 0.6; }                 // circle
  } else if (d > C.biteRange) {
    vx = nx; vz = nz;
  } else {
    w.cooldown -= dt;
    if (w.cooldown <= 0) {
      w.cooldown = C.biteCooldown;
      state.hp = Math.max(0, state.hp - C.biteDamage);
      updateHud();
      if (state.hp <= 0) { die(); return; }
    }
  }
  const sp = C.wolfSpeed * (protectedByFire ? 0.8 : 1);
  w.pos.x += vx * sp * dt;
  w.pos.z += vz * sp * dt;
  clampWorld(w.pos);
  wolfModel.mesh.position.set(w.pos.x, 0, w.pos.z);
  if (vx || vz) wolfModel.mesh.rotation.y = Math.atan2(vx, vz);
  wolfModel.legs.forEach((l, i) => { l.rotation.x = Math.sin(performance.now() / 90 + i) * 0.5; });
}

let saveTimer = 0;
function step(dt) {
  if (!state.started || state.dead || state.won) return;

  // movement
  const mvx = input.x, mvz = input.y;
  const mlen = Math.hypot(mvx, mvz);
  if (mlen > 0.06) {
    const k = Math.min(1, mlen);
    player.pos.x += (mvx / (mlen || 1)) * C.playerSpeed * k * dt;
    player.pos.z += (mvz / (mlen || 1)) * C.playerSpeed * k * dt;
    clampWorld(player.pos);
    const target = Math.atan2(mvx, mvz);
    let diff = target - player.mesh.rotation.y;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    player.mesh.rotation.y += diff * Math.min(1, dt * 12);
    player.walk += dt * 9 * k;
    const s = Math.sin(player.walk) * 0.55;
    player.parts.lLeg.rotation.x = s;
    player.parts.rLeg.rotation.x = -s;
    player.parts.lArm.rotation.x = -s * 0.8;
    player.parts.rArm.rotation.x = s * 0.8;
  } else {
    ['lLeg', 'rLeg', 'lArm', 'rArm'].forEach((p) => {
      player.parts[p].rotation.x += (0 - player.parts[p].rotation.x) * Math.min(1, dt * 8);
    });
  }
  player.mesh.position.set(player.pos.x, 0, player.pos.z);

  // camera follows
  updateCamera();

  // clock
  state.timer += dt;
  if (state.phase === 'day' && state.timer >= C.dayLength) startNight();
  else if (state.phase === 'night' && state.timer >= C.nightLength) endNight();

  updateWolf(dt);
  applyPhaseVisuals(dt);

  // flame flicker
  if (state.fireLit) {
    const flame = fireGroup.getObjectByName('flame');
    const t = performance.now() / 1000;
    flame.scale.set(1 + Math.sin(t * 9) * 0.08, 1 + Math.sin(t * 7 + 1) * 0.14, 1 + Math.cos(t * 8) * 0.08);
    fireGroup.getObjectByName('firelight').intensity = 1.6 + nightBlend * 2.6 + Math.sin(t * 11) * 0.25;
  }

  updatePrompt();

  // slow recovery in daylight, so a bad night is not permanent
  if (state.phase === 'day' && state.hp < 100) state.hp = Math.min(100, state.hp + 2.2 * dt);

  saveTimer += dt;
  if (saveTimer > 2) { saveTimer = 0; save(); updateHud(); }
}

/* ---------- persistence ---------- */
function save() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      day: state.day, phase: state.phase, timer: state.timer, hp: state.hp,
      wood: state.wood, stone: state.stone, hasAxe: state.hasAxe,
      fireLit: state.fireLit, firePos: state.firePos,
      dead: state.dead, won: state.won,
      chopped: trees.map((t, i) => (t.alive ? null : i)).filter((v) => v !== null),
      mined: rocks.map((r, i) => (r.alive ? null : i)).filter((v) => v !== null),
    }));
  } catch (e) { /* storage may be blocked; the game still runs */ }
}

function load() {
  let raw = null;
  try { raw = localStorage.getItem(SAVE_KEY); } catch (e) { return null; }
  if (!raw) return null;
  try {
    const d = JSON.parse(raw);
    state.day = d.day ?? 1;
    state.phase = d.phase === 'night' ? 'night' : 'day';
    state.timer = d.timer ?? 0;
    state.hp = d.hp ?? 100;
    state.wood = d.wood ?? 0;
    state.stone = d.stone ?? 0;
    state.hasAxe = !!d.hasAxe;
    state.fireLit = !!d.fireLit;
    state.firePos = d.firePos || null;
    state.dead = !!d.dead;
    state.won = !!d.won;
    (d.chopped || []).forEach((i) => { const t = trees[i]; if (t) { t.alive = false; t.hp = 0; t.f1.visible = false; t.f2.visible = false; t.mesh.scale.y = t.baseScale * 0.34; } });
    (d.mined || []).forEach((i) => { const r = rocks[i]; if (r) { r.alive = false; r.hp = 0; r.mesh.scale.setScalar(0.34); r.mesh.position.y = 0.12; } });
    if (state.fireLit && state.firePos) {
      fireGroup.position.set(state.firePos.x, 0, state.firePos.z);
      fireGroup.visible = true;
    }
    return d;
  } catch (e) { return null; }
}

function resetGame() {
  try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ }
  state.started = false;
  state.phase = 'day';
  state.day = 1;
  state.timer = 0;
  state.hp = 100;
  state.wood = 0;
  state.stone = 0;
  state.hasAxe = false;
  state.fireLit = false;
  state.firePos = null;
  state.dead = false;
  state.won = false;
  despawnWolf();
  fireGroup.visible = false;
  trees.forEach((t) => {
    t.alive = true; t.hp = C.nodeHp; t.f1.visible = true; t.f2.visible = true;
    t.mesh.scale.y = t.baseScale;
  });
  rocks.forEach((r) => { r.alive = true; r.hp = C.nodeHp; r.mesh.scale.setScalar(r.baseScale); r.mesh.position.y = 0.3; });
  player.pos.set(0, 0, 6);
  player.mesh.position.copy(player.pos);
  nightBlend = state.phase === 'night' ? 1 : 0;
  updateHud();
}

/* ---------- boot ---------- */
function startGame() {
  state.started = true;
  hideOverlay();
  updateHud();
}

function boot() {
  const saved = load();
  updateHud();
  updateCamera();
  renderer.render(scene, camera);

  if (saved && saved.won) {
    showOverlay({ title: 'عدّيت الليلة', text: 'خلصت أول نسخة. تقدر تلعب تاني من الأول.', list: [], btn: 'من الأول', note: '' });
    overlayHandler = () => { resetGame(); startGame(); };
  } else if (saved && saved.dead) {
    showOverlay({ title: 'مِت', text: 'الذئب خدك في الليلة اللي فاتت.', list: [], btn: 'من الأول', note: '' });
    overlayHandler = () => { resetGame(); startGame(); };
  } else {
    overlayHandler = () => startGame();
  }
}

let last = performance.now();
function frame(t) {
  const dt = Math.min(0.05, (t - last) / 1000);
  last = t;
  step(dt);
  if (state.started) applyPhaseVisuals(dt * 0.5);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight, false);
});

boot();
requestAnimationFrame(frame);

/* ---------- test / debug hooks (used by the automated smoke test) ---------- */
window.__test = {
  ready: true,
  state,
  start: startGame,
  reset: resetGame,
  save,
  load,
  action: doAction,
  craftAxe,
  craftFire,
  advance(sec) {
    const n = Math.max(1, Math.round(sec * 60));
    for (let i = 0; i < n; i++) step(1 / 60);
    updateHud();
    renderer.render(scene, camera);
  },
  place(x, z) {
    player.pos.set(x, 0, z);
    player.mesh.position.copy(player.pos);
    updateCamera();
    renderer.render(scene, camera);
  },
  player: () => ({ x: player.pos.x, z: player.pos.z }),
  trees: () => trees.map((t) => ({ x: t.pos.x, z: t.pos.z, alive: t.alive, hp: t.hp })),
  rocks: () => rocks.map((r) => ({ x: r.pos.x, z: r.pos.z, alive: r.alive, hp: r.hp })),
  wolf: () => (state.wolf && state.wolf.alive ? { x: state.wolf.pos.x, z: state.wolf.pos.z, hp: state.wolf.hp } : null),
  fire: () => (state.fireLit ? { ...state.firePos } : null),
  render: () => renderer.render(scene, camera),
  info: () => ({ drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles }),
  scene, camera, renderer,
};
