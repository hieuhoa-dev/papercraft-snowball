// Plays the game in a real browser against a running server.  node tests/browser.mjs local|online|phone [url] [folder for pictures]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const [, , what = 'local', url = 'http://localhost:8080/', shots = null] = process.argv;
const ok = (v, m) => { if (!v) throw new Error('FAILED: ' + m); console.log('ok', m); };
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];
async function page(size, o = {}) {
  const p = await (await browser.newContext({ viewport: size, ...o })).newPage(); p.setDefaultTimeout(40000);
  p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text())); return p;
}
const open = async (p, at = '') => { await p.goto(url + '?graphics=low' + at); await p.waitForSelector('body.ready'); };
const me = (p) => p.evaluate(() => { const s = window.__snowball, v = s.view, i = s.match.me; return { ph: v?.ph, tick: v?.tick, i, ...(v?.p[i] ?? {}) }; });
const until = async (p, f, m) => { const t = Date.now(); while (Date.now() - t < 30000) { const v = await me(p); if (f(v)) return v; await p.waitForTimeout(60); } throw new Error('FAILED: never ' + m); };
const shot = async (p, n) => { if (shots) await p.screenshot({ path: `${shots}/${n}.png` }); };
const small = { width: 640, height: 360 };

try {
  if (what === 'local') {
    const p = await page(small); await open(p); await p.fill('#name', 'Hoa'); await p.click('label:has(input[value="1"][name="size"])'); await p.click('#play');
    const a = await until(p, (v) => v.ph === 1, 'started'); ok(a.n === 'Hoa' && a.t === 0, 'the player has a place on the red team');
    await p.keyboard.down('KeyD'); const b = await until(p, (v) => v.x > a.x + 2, 'walked'); await p.keyboard.up('KeyD'); ok(b.x > a.x + 2, 'D walks right');
    await p.mouse.move(600, 200); await p.mouse.down(); await until(p, (v) => v.ch > 0.3, 'wound up'); await p.mouse.up();
    const c = await until(p, (v) => v.am < 5, 'threw'); ok(c.am === 4, 'holding and letting go throws one ball');
    await until(p, (v) => v.am === 5 || v.dn > 0, 'packed'); ok(true, 'standing still packs snow');
    await p.click('#pause'); const t = (await me(p)).tick; await p.waitForTimeout(500); ok((await me(p)).tick === t, 'pause stops the match'); await p.click('#resume');
    await until(p, (v) => v.tick > t, 'resumed');
    // the end of a match: jump the clock by stepping the rules directly
    await p.evaluate(async () => { const { game } = await import('./js/rules.js'); for (let i = 0; i < 60 * 184; i++) game.step({ mx: 0, mz: 0, aim: 0, fire: false }); });
    await p.waitForSelector('#over:not([hidden])'); ok((await p.locator('#scoreboard tbody tr').count()) === 2, 'the end shows everyone\'s score'); await shot(p, 'over');
    await p.click('#again'); await until(p, (v) => v.ph === 0 || v.tl > 170, 'restarted'); ok(true, 'play again starts over');
  }
  if (what === 'online') {
    const a = await page(small), b = await page(small); await Promise.all([open(a), open(b)]);
    await a.fill('#name', 'An'); await a.click('#create'); await a.waitForSelector('#lobby:not([hidden])'); const code = await a.textContent('#room-code'); ok(/^[A-Z2-9]{4}$/.test(code), 'a room has a code');
    await b.goto('about:blank'); await open(b, '#phong=' + code); await b.fill('#name', 'Bình'); await b.click('#join button'); await b.waitForSelector('#lobby:not([hidden])');
    await a.waitForFunction(() => document.querySelector('#side1').textContent.includes('Bình')); ok(true, 'an invited friend shows up in the lobby'); await shot(a, 'lobby');
    ok(await b.locator('#go').isHidden(), 'only the host can start'); await a.click('#go');
    const [x, y] = await Promise.all([until(a, (v) => v.ph === 1, 'started'), until(b, (v) => v.ph === 1, 'started')]); ok(x.i !== y.i && x.t !== y.t, 'both have their own place');
    await a.keyboard.down('KeyD'); await until(a, (v) => v.x > x.x + 3, 'moved here');
    const seen = await b.waitForFunction(([i, x0]) => window.__snowball.view.p[i].x > x0 + 2.5, [x.i, x.x]); ok(seen, 'the friend sees the move'); await a.keyboard.up('KeyD'); await a.waitForTimeout(1200);
    const [mine, theirs] = await Promise.all([me(a), b.evaluate((i) => window.__snowball.view.p[i], x.i)]);
    if (!mine.dn && !theirs.dn) ok(Math.hypot(mine.x - theirs.x, mine.z - theirs.z) < 0.5, 'prediction and server agree at rest');
    await a.mouse.move(600, 150); await a.mouse.down(); await until(a, (v) => v.ch > 0.4, 'wound up'); await a.mouse.up(); await until(a, (v) => v.am < 5, 'threw'); ok(true, 'throws reach the server'); await shot(a, 'online');
    await a.close(); await b.waitForFunction((i) => window.__snowball.view.p[i].bot, x.i); ok(true, 'a bot takes over for someone who left');
  }
  if (what === 'phone') {
    const p = await page({ width: 740, height: 360 }, { hasTouch: true, isMobile: true, deviceScaleFactor: 1 }); await open(p); await shot(p, 'phone-menu'); await p.tap('#play'); const a = await until(p, (v) => v.ph === 1, 'started');
    const cdp = await p.context().newCDPSession(p), touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y, id]) => ({ x, y, id })) });
    await touch('touchStart', [[120, 250, 1]]); await touch('touchMove', [[165, 250, 1]]); await until(p, (v) => v.x > a.x + 1.5, 'moved'); ok(true, 'the left thumb walks');
    await touch('touchStart', [[165, 250, 1], [600, 250, 2]]); await touch('touchMove', [[165, 250, 1], [645, 230, 2]]); await until(p, (v) => v.ch > 0.3, 'wound up'); await shot(p, 'phone-play');
    await touch('touchEnd', [[165, 250, 1]]); await until(p, (v) => v.am < 5, 'threw'); ok(true, 'the right thumb aims and throws'); await touch('touchEnd', []);
    const q = await page({ width: 390, height: 780 }, { hasTouch: true, isMobile: true, deviceScaleFactor: 1 }); await open(q); await shot(q, 'portrait-menu'); await q.tap('#play'); await until(q, (v) => v.ph === 1, 'started'); await shot(q, 'portrait-play');
  }
  ok(errors.length === 0, 'no errors in the console' + (errors.length ? ': ' + errors.join(' | ') : ''));
} catch (e) { console.log(e.message, errors); process.exitCode = 1; } finally { await browser.close(); }
