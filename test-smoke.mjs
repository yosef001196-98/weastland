import puppeteer from 'puppeteer';
import fs from 'node:fs';

import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = process.env.GAME_ROOT || path.dirname(fileURLToPath(import.meta.url));
const URL = 'file://' + path.join(ROOT, 'index.html');
const SHOTS = path.join(ROOT, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
}

const browser = await puppeteer.launch({
  headless: 'new',
  executablePath: '/usr/bin/google-chrome',
  args: [
    '--no-sandbox', '--disable-dev-shm-usage',
    '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader',
    '--hide-scrollbars',
  ],
});

const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

const consoleErrors = [];
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));

await page.goto(URL, { waitUntil: 'load' });
await page.waitForFunction('window.__test && window.__test.ready === true', { timeout: 15000 });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await sleep(600);

// ---------- 1. boot ----------
const boot = await page.evaluate(() => ({
  started: __test.state.started,
  phase: __test.state.phase,
  overlay: document.getElementById('overlay').classList.contains('show'),
  info: __test.info(),
  webgl: !!document.getElementById('cv').getContext('webgl2') || !!document.getElementById('cv').getContext('webgl'),
}));
check('boots with the intro overlay, game not started', boot.started === false && boot.overlay === true, `phase=${boot.phase}`);
check('WebGL context alive', boot.webgl, `drawCalls=${boot.info.drawCalls} triangles=${boot.info.triangles}`);
check('intro screenshot', true, 'shots/01-intro.png');
await page.screenshot({ path: `${SHOTS}/01-intro.png` });

// ---------- 2. start + day view ----------
await page.evaluate(() => { __test.start(); __test.advance(1); });
const dayShot = await page.evaluate(() => ({ started: __test.state.started, phase: __test.state.phase, info: __test.info() }));
check('starts in daylight', dayShot.started && dayShot.phase === 'day', `drawCalls=${dayShot.info.drawCalls} triangles=${dayShot.info.triangles}`);
await page.screenshot({ path: `${SHOTS}/02-day.png` });

// ---------- 3. gather: 3 trees, 2 rocks ----------
async function gather(kind, count) {
  return page.evaluate(({ kind, count }) => {
    const nodesNow = (k) => (k === 'tree' ? __test.trees() : __test.rocks());
    let done = 0;
    for (let i = 0; i < 200 && done < count; i++) {
      const mine = nodesNow(kind);
      const n = mine[i];
      if (!n || !n.alive) continue;
      // stand where THIS node is the closest live node, so the action hits it
      let spot = null;
      for (let a = 0; a < 24 && !spot; a++) {
        const ang = (a / 24) * Math.PI * 2;
        const px = n.x + Math.cos(ang) * 1.4;
        const pz = n.z + Math.sin(ang) * 1.4;
        const live = nodesNow('tree').map((o) => ({ o, k: 'tree' }))
          .concat(nodesNow('rock').map((o) => ({ o, k: 'rock' })))
          .filter((e) => e.o.alive)
          .map((e) => ({ ...e, d: Math.hypot(e.o.x - px, e.o.z - pz) }))
          .sort((p, q) => p.d - q.d);
        if (live.length && live[0].k === kind && Math.abs(live[0].o.x - n.x) < 1e-9 && Math.abs(live[0].o.z - n.z) < 1e-9) {
          spot = { px, pz };
        }
      }
      if (!spot) continue;
      __test.place(spot.px, spot.pz);
      for (let h = 0; h < 8; h++) {
        __test.action();
        __test.advance(0.08);
        if (!nodesNow(kind)[i].alive) break;
      }
      done++;
    }
    return { done, wood: __test.state.wood, stone: __test.state.stone };
  }, { kind, count });
}
const g1 = await gather('tree', 3);
check('chopping 3 trees yields wood', g1.wood === 9, `wood=${g1.wood} trees done=${g1.done}`);
const g2 = await gather('rock', 2);
check('breaking 2 rocks yields stone', g2.stone === 6, `stone=${g2.stone} rocks done=${g2.done}`);

// ---------- 4. crafting ----------
const craft = await page.evaluate(() => {
  const axe = __test.craftAxe();
  const afterAxe = { wood: __test.state.wood, stone: __test.state.stone, hasAxe: __test.state.hasAxe };
  const fire = __test.craftFire();
  const afterFire = { wood: __test.state.wood, stone: __test.state.stone, fireLit: __test.state.fireLit, fire: __test.fire() };
  return { axe, afterAxe, fire, afterFire };
});
check('craft axe costs 3 wood + 2 stone', craft.axe === 'ok' && craft.afterAxe.hasAxe && craft.afterAxe.wood === 6 && craft.afterAxe.stone === 4, JSON.stringify(craft.afterAxe));
check('craft fire costs 4 wood + 3 stone', craft.fire === 'ok' && craft.afterFire.fireLit && craft.afterFire.wood === 2 && craft.afterFire.stone === 1, JSON.stringify(craft.afterFire));
check('craft buttons lock after crafting', await page.evaluate(() => document.getElementById('craft-axe').disabled && document.getElementById('craft-fire').disabled));

// ---------- 5. night falls, wolf spawns ----------
const night = await page.evaluate(() => {
  const left = 150 - __test.state.timer;
  __test.advance(left + 1);
  return { phase: __test.state.phase, wolf: __test.wolf(), hp: __test.state.hp, day: __test.state.day };
});
check('night falls after the day timer', night.phase === 'night', `day=${night.day}`);
check('a wolf spawns at night', !!night.wolf, night.wolf ? `at ${night.wolf.x.toFixed(1)},${night.wolf.z.toFixed(1)}` : 'none');

// ---------- 6. fire protects ----------
const protectedRun = await page.evaluate(() => {
  const f = __test.fire();
  __test.place(f.x, f.z);
  const before = __test.state.hp;
  __test.advance(25);
  return { before, after: __test.state.hp, wolf: __test.wolf() };
});
check('standing at the lit fire keeps him safe', protectedRun.after === protectedRun.before, `hp ${protectedRun.before} -> ${protectedRun.after}`);
await page.screenshot({ path: `${SHOTS}/03-night-fire.png` });

// ---------- 7. away from fire, the wolf bites ----------
const exposedRun = await page.evaluate(() => {
  const f = __test.fire();
  __test.place(f.x + 9, f.z + 9);
  const before = __test.state.hp;
  let waited = 0;
  while (__test.state.hp === before && waited < 30) { __test.advance(1); waited++; }
  return { before, after: __test.state.hp, waited, wolf: __test.wolf() };
});
check('away from the fire the wolf hunts and does damage', exposedRun.after < exposedRun.before, `hp ${exposedRun.before} -> ${exposedRun.after} after ${exposedRun.waited}s`);
await page.screenshot({ path: `${SHOTS}/04-wolf.png` });

// ---------- 8. fighting back with the axe ----------
const fight = await page.evaluate(() => {
  const out = [];
  for (let i = 0; i < 6; i++) {
    const w = __test.wolf();
    if (!w) break;
    __test.place(w.x + 0.8, w.z + 0.8);
    const before = w.hp;
    __test.action();
    __test.advance(0.05);
    const after = __test.wolf();
    out.push({ before, after: after ? after.hp : 0 });
  }
  return { hits: out, wolf: __test.wolf() };
});
check('axe hits damage the wolf and kill it', fight.wolf === null, JSON.stringify(fight.hits.slice(0, 4)));

// ---------- 9. survive the night -> win ----------
const winState = await page.evaluate(() => {
  __test.advance(95);
  return {
    won: __test.state.won, dead: __test.state.dead, day: __test.state.day, phase: __test.state.phase,
    overlay: document.getElementById('overlay').classList.contains('show'),
    title: document.getElementById('ov-title').textContent,
  };
});
check('surviving the night wins the run', winState.won && winState.overlay && winState.day === 2, `title="${winState.title}" day=${winState.day} phase=${winState.phase}`);
await page.screenshot({ path: `${SHOTS}/05-win.png` });

// ---------- 10. persistence across reload ----------
const saved = await page.evaluate(() => localStorage.getItem('weastland.m1.v1'));
await page.reload({ waitUntil: 'load' });
await page.waitForFunction('window.__test && window.__test.ready === true', { timeout: 15000 });
await sleep(400);
const afterReload = await page.evaluate(() => ({
  won: __test.state.won, wood: __test.state.wood, day: __test.state.day,
  overlay: document.getElementById('overlay').classList.contains('show'),
}));
check('progress persists across a reload', afterReload.won === true && afterReload.overlay === true, JSON.stringify(afterReload));
check('save blob is valid JSON', !!saved && !!JSON.parse(saved).phase, `${saved ? saved.length : 0} bytes`);

// ---------- 11. death path ----------
const death = await page.evaluate(() => {
  __test.reset();
  __test.start();
  __test.advance(151);            // into the night, no fire crafted
  const w = __test.wolf();
  __test.place(w ? w.x + 1 : 0, w ? w.z + 1 : 0);
  __test.advance(30);             // let it bite repeatedly
  return { hp: __test.state.hp, dead: __test.state.dead, title: document.getElementById('ov-title').textContent, overlay: document.getElementById('overlay').classList.contains('show') };
});
check('dying to the wolf ends the run with the death card', death.dead && death.overlay, `hp=${death.hp} title="${death.title}"`);
await page.screenshot({ path: `${SHOTS}/06-dead.png` });

// ---------- 12. restart works ----------
const restart = await page.evaluate(() => {
  document.getElementById('ov-btn').click();
  __test.advance(0.5);
  return { started: __test.state.started, day: __test.state.day, hp: __test.state.hp, wood: __test.state.wood, dead: __test.state.dead, overlay: document.getElementById('overlay').classList.contains('show') };
});
check('restart resets the run', restart.started && restart.day === 1 && restart.hp === 100 && restart.wood === 0 && !restart.dead && !restart.overlay, JSON.stringify(restart));

// ---------- 13. console clean ----------
check('no console or page errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));

const summary = {
  passed: results.filter((r) => r.ok).length,
  failed: results.filter((r) => !r.ok).length,
  results,
  consoleErrors,
};
fs.writeFileSync(path.join(ROOT, 'test-report.json'), JSON.stringify(summary, null, 2));
console.log(`\n${summary.passed} passed, ${summary.failed} failed`);
await browser.close();
process.exit(summary.failed ? 1 : 0);
