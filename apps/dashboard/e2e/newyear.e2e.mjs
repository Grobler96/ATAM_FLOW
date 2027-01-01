// End-to-end check of the New Year look, with the date set by the test and the whole backend mocked (synthetic data only).
// Usage: npm run build && node e2e/newyear.e2e.mjs      (screenshots: $SHOTS or ./e2e/shots)
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import * as F from './fixtures2.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const SHOTS = process.env.SHOTS || new URL('./shots', import.meta.url).pathname; mkdirSync(SHOTS, { recursive: true });
const PORT = 4171, APP = `http://localhost:${PORT}/`, cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const LATER = Math.floor(Date.UTC(2027, 5, 1) / 1000), b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url'), user = { id: 'u1', aud: 'authenticated', role: 'authenticated', email: 'sam@atam.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const session = { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'u1', role: 'authenticated', exp: LATER })}.sig`, token_type: 'bearer', expires_in: 9e6, expires_at: LATER, refresh_token: 'r', user };
const sent = [48, 220, 12, 96, 30, 150].map((n, i) => ({ ...F.orders[0], id: `sent-${i}`, order_ref: `#80010${i}`, order_status: 'dispatched', is_overdue: false, is_due_today: false, total_units: n, shipped_at: `2026-12-2${i % 4}T1${i}:00:00Z` }));
const YEAR = { orders: 2699, garments: 39649, customers: 356, months: [2116, 2141, 2765, 2768, 2593, 4725, 3453, 4840, 4646, 3437, 4462, 1703] };
let failures = 0; const ok = (c, m) => { if (c) console.log('  ok  ' + m); else { failures += 1; console.log('  FAIL ' + m); } };

async function open(browser, time, o = {}) {
  const ctx = await browser.newContext({ viewport: o.viewport ?? { width: 1440, height: 900 }, deviceScaleFactor: o.dsf ?? 1, reducedMotion: o.reducedMotion ?? 'no-preference', timezoneId: 'Europe/London' }), page = await ctx.newPage(), errors = [], asked = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('request', (r) => asked.push(r.url()));
  if (!o.greet) await ctx.addInitScript(() => localStorage.setItem('atamflow.hny2027.u1', '1'));   // the one-time greeting has its own part below
  if (o.off) await ctx.addInitScript(() => localStorage.setItem('atamflow.newyear', 'off'));
  if (time) await page.clock.install({ time: new Date(time) });
  const st = { orders: [...F.orders.filter((x) => x.order_status !== 'dispatched'), ...(o.sent ?? sent)] };
  await page.route('https://aobosyvlhgkxhjxkfzlz.supabase.co/**', (route) => {
    const req = route.request(), u = new URL(req.url()), json = (b) => route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(b) }); if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (u.pathname.startsWith('/auth/v1/token')) return json(session); if (u.pathname.startsWith('/auth/v1/user')) return json(user);
    const rpc = u.pathname.match(/\/rpc\/(\w+)/)?.[1]; if (rpc) return json(rpc === 'ui_my_role' ? 'manager' : rpc === 'ui_year_in_stitches' ? YEAR : []);
    const v = u.pathname.match(/\/rest\/v1\/(\w+)/)?.[1]; if (v === 'ui_status') return json({ last_detection_at: new Date().toISOString(), server_time: new Date().toISOString() });
    const rows = { ui_orders: st.orders, ui_production_queue: F.queue, ui_machines: F.machines, ui_exceptions: F.exceptions, ui_stock: F.stock, ui_producers: F.producers }[v] ?? [];
    if (req.method() === 'HEAD') return route.fulfill({ status: 200, headers: { ...cors, 'access-control-expose-headers': 'content-range', 'content-range': `*/${rows.length}` }, body: '' });
    return json(rows);
  });
  await page.goto(APP + (o.hash ?? '')); await page.getByLabel('Email').fill('sam@atam.test'); await page.getByLabel('Password').fill('secret'); await page.getByRole('button', { name: 'Sign in' }).click(); await page.locator('.sidebar').waitFor(); await page.waitForTimeout(o.wait ?? 2200);
  return { page, ctx, st, errors, asked };
}
// How much of a drawing changes in a moment. Nothing should change while it is meant to hold still.
const picture = (page) => page.evaluate(() => [...document.querySelectorAll('.ny-cloth canvas')].slice(0, 2).map((c) => c.toDataURL()).join());
const shot = (page, n) => page.screenshot({ path: join(SHOTS, n + '.png') });
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { cwd: new URL('..', import.meta.url).pathname, stdio: 'ignore', detached: true });
await new Promise((r) => setTimeout(r, 2000));
const browser = await chromium.launch();
const parts = {
  async 'before the end of the year'() {
    const { page, ctx, errors } = await open(browser, '2026-12-28T10:20:00Z', { dsf: 2 });
    const a = await picture(page); await page.waitForTimeout(3300); const b = await picture(page); ok(a !== b, 'the fireworks move by themselves'); await shot(page, 'ny-1-home');
    ok(/^3d 13:3\d$/.test((await page.locator('.ny-clock span').textContent()).trim()), 'the top bar counts down: ' + (await page.locator('.ny-clock').textContent()));
    ok(await page.evaluate(() => { const r = document.querySelector('.ny-cloth').getBoundingClientRect(); return document.elementFromPoint(r.right - 100, r.top + 40)?.closest('.ny-cloth') === null; }), 'the sky takes no clicks');
    ok(await page.evaluate(() => { const p = document.querySelector('.cc-brief').getBoundingClientRect(), s = document.querySelector('.ny-cloth').getBoundingClientRect(); return p.right < s.left + s.width / 2 && p.bottom < s.bottom; }), 'the greeting keeps its own half');
    await page.locator('.ny-sky .seg button').first().click(); await page.waitForTimeout(150); ok(await page.locator('.ny-over').isVisible(), 'pressing a button sews a few stitches'); await page.waitForTimeout(1000); ok(!(await page.locator('.ny-over').isVisible()), 'and they are gone in under a second');
    await page.locator('.cmd').click(); const d = page.getByRole('dialog', { name: 'Command palette' }); await d.waitFor(); await page.waitForTimeout(2700); const c = await picture(page); await page.waitForTimeout(3200); ok(c === await picture(page), 'nothing moves while a window is open'); await page.keyboard.press('Escape'); await d.waitFor({ state: 'detached' });
    await page.locator('.ny-clock').click(); const show = page.getByRole('dialog', { name: 'New Year' }); await show.waitFor(); await page.waitForTimeout(500); await shot(page, 'ny-2-full'); await page.keyboard.press('g'); await show.waitFor({ state: 'detached' }); await page.keyboard.press('s'); await page.waitForTimeout(200); ok(!(await page.evaluate(() => location.hash)).includes('stock'), 'the key that closes it does nothing else');
    await page.locator('.ny-clock').click(); await page.getByRole('button', { name: 'Turn this off on this device' }).click(); await page.waitForTimeout(300); ok((await page.locator('.ny-cloth').count()) === 0 && (await page.locator('.ny-sky').count()) === 0, 'it can be turned off, and the page goes back to how it was');
    await page.reload(); await page.locator('.cc-brief').waitFor(); await page.waitForTimeout(900); ok((await page.locator('.ny-cloth').count()) === 0, 'it stays off'); await page.getByRole('button', { name: 'Turn the New Year look on' }).click(); await page.locator('.ny-cloth canvas').first().waitFor({ state: 'attached' }); ok(true, 'and can be turned back on'); ok(errors.length === 0, 'no errors ' + errors.join()); await ctx.close();
  },
  async 'typing, phones and less motion'() {
    const { page, ctx, errors } = await open(browser, '2026-12-28T10:20:00Z', { viewport: { width: 390, height: 844 } });
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'it fits a phone'); ok(await page.evaluate(() => { const s = document.querySelector('.ny-cloth').getBoundingClientRect(), last = [...document.querySelectorAll('.ny-sky > :not(.ny-cloth)')].pop().getBoundingClientRect(); return s.bottom - last.bottom > 150; }), 'on a phone the clock has its own space under the words'); await shot(page, 'ny-3-phone');
    for (let i = 0; i < 6; i++) { await page.keyboard.press('Shift'); await page.waitForTimeout(500); } const a = await picture(page); for (let i = 0; i < 6; i++) { await page.keyboard.press('Shift'); await page.waitForTimeout(500); } ok(a === await picture(page), 'it holds still while someone types'); ok(errors.length === 0, 'no errors ' + errors.join()); await ctx.close();
    const q = await open(browser, '2026-12-28T10:20:00Z', { reducedMotion: 'reduce' }), s = await picture(q.page); await q.page.waitForTimeout(3300); ok(s === await picture(q.page), 'it holds still for people who ask for less motion'); await q.ctx.close();
  },
  async 'an order goes out'() {
    const { page, ctx, st } = await open(browser, '2026-12-28T10:20:00Z', { sent: sent.slice(0, 3) }); await page.keyboard.press('Shift'); const n = () => page.evaluate(() => document.querySelectorAll('.ny-cloth canvas')[0].toDataURL()); await page.waitForTimeout(1200); const a = await n();
    st.orders = [...st.orders, { ...sent[1], id: 'new-one', shipped_at: '2026-12-28T10:20:30Z' }]; for (let i = 0; i < 9; i++) { await page.clock.runFor(10_000); await page.keyboard.press('Shift'); }
    // A key now and then keeps the rest of the sky still. Otherwise the picture can be taken just as the new firework is unpicked to be sewn again, when it looks as if it never came.
    let joined = false; for (let i = 0; i < 20 && !joined; i++) { await page.keyboard.press('Shift'); await page.waitForTimeout(500); joined = a !== await n(); } ok(joined, 'a new firework joins the sky when an order is sent'); await shot(page, 'ny-4-new-order'); await ctx.close();
  },
  async 'midnight'() {
    const { page, ctx, errors } = await open(browser, '2026-12-31T23:58:20Z', { hash: '#/production' }); ok(/^00:01:\d\d$/.test((await page.locator('.ny-clock span').textContent()).trim()), 'the last day counts in seconds'); const show = page.getByRole('dialog', { name: 'New Year' });
    await page.clock.runFor(60_000); await page.mouse.move(300, 300); await page.clock.runFor(33_000); ok((await show.count()) === 0, 'a screen in use is left alone in the last ten seconds'); await ctx.close();
    const w = await open(browser, '2026-12-31T23:58:20Z', { hash: '#/wall' }), s2 = w.page.getByRole('dialog', { name: 'New Year' }); ok((await w.page.locator('.ny-wall canvas').count()) === 3, 'the wall screen has the countdown on New Year\'s Eve'); await shot(w.page, 'ny-5-wall');
    await w.page.clock.runFor(92_000); await s2.waitFor(); await shot(w.page, 'ny-6-ten'); ok(true, 'a screen nobody has touched shows the last ten seconds'); await w.page.clock.runFor(14_000); await w.page.waitForTimeout(300); await shot(w.page, 'ny-7-midnight'); ok((await s2.innerText()).includes('Happy New Year'), 'then Happy New Year');
    await w.page.keyboard.press('Escape'); await s2.waitFor({ state: 'detached' }); await w.page.waitForTimeout(300); ok((await w.page.evaluate(() => location.hash)).includes('wall'), 'any key closes it, and the wall screen stays up'); ok(errors.length + w.errors.length === 0, 'no errors ' + [...errors, ...w.errors].join()); await w.ctx.close();
  },
  async 'the first days back'() {
    const { page, ctx, errors } = await open(browser, '2027-01-04T08:30:00Z', { wait: 1500 }), show = page.getByRole('dialog', { name: 'New Year' }); await show.waitFor({ timeout: 8000 }); await page.waitForTimeout(3500); await shot(page, 'ny-8-year'); ok((await show.innerText()).includes('2,699 orders sent to 356 customers. August was the biggest month.'), 'the year in stitches opens with the real totals');
    await page.getByRole('button', { name: 'Close', exact: true }).click(); await page.reload(); await page.locator('.cc-brief').waitFor(); await page.waitForTimeout(4000); ok((await show.count()) === 0, 'it opens by itself only once'); await page.locator('.ny-clock').click(); await show.waitFor(); ok(true, 'and can be opened again'); ok(errors.length === 0, 'no errors ' + errors.join()); await ctx.close();
  },
  async 'the one-time greeting'() {
    const on = { greet: true, wait: 0 }, hello = (p) => p.getByRole('dialog', { name: 'Happy New Year 2027' });
    const a = await open(browser, '2027-01-04T08:30:00Z', { ...on, dsf: 2 }), g = hello(a.page); await g.waitFor({ timeout: 8000 }); ok(true, 'it opens after signing in'); await a.page.waitForTimeout(5500); await shot(a.page, 'ny-9-greeting');
    await g.waitFor({ state: 'detached', timeout: 40_000 }); ok(true, 'it goes by itself'); await a.page.waitForTimeout(2500); ok((await a.page.getByRole('dialog').count()) === 0, 'the year in stitches does not open straight after it');
    await a.page.locator('.sidebar a, .sidebar button').nth(3).click(); await a.page.reload(); await a.page.locator('.sidebar').waitFor(); await a.page.waitForTimeout(2000); ok((await g.count()) === 0, 'it never comes back for that login'); ok(a.errors.length === 0, 'no errors ' + a.errors.join()); await a.ctx.close();
    const b = await open(browser, '2027-01-20T08:30:00Z', { ...on, viewport: { width: 390, height: 844 } }), gb = hello(b.page); await gb.waitFor({ timeout: 8000 }); ok(true, 'somebody back later in January still gets it'); await b.page.waitForTimeout(5500); await shot(b.page, 'ny-10-greeting-phone'); await b.page.keyboard.press('g'); await gb.waitFor({ state: 'detached' }); await b.page.keyboard.press('s'); await b.page.waitForTimeout(200); ok(!(await b.page.evaluate(() => location.hash)).includes('stock'), 'any key skips it and does nothing else'); await b.ctx.close();
    const c = await open(browser, '2027-01-02T08:30:00Z', { ...on, reducedMotion: 'reduce' }), gc = hello(c.page), still = () => c.page.evaluate(() => document.querySelector('.hny canvas').toDataURL()); await gc.waitFor({ timeout: 8000 }); await c.page.waitForTimeout(1200); const s = await still(); await c.page.waitForTimeout(700); ok(s === await still(), 'it is a still picture for people who ask for less motion'); await shot(c.page, 'ny-11-greeting-still'); await c.page.getByRole('button', { name: 'Close', exact: true }).click(); await gc.waitFor({ state: 'detached' }); ok(true, 'with a Close button'); await c.ctx.close();
    for (const [when, why, o] of [['2026-12-31T10:00:00Z', 'not before New Year', {}], ['2027-02-01T10:00:00Z', 'not after January', {}], ['2027-01-04T08:30:00Z', 'not where the New Year look is turned off', { off: true }]]) { const d = await open(browser, when, { ...on, ...o, wait: 2200 }); ok((await hello(d.page).count()) === 0 && !d.asked.some((u) => /burst/.test(u)), why); await d.ctx.close(); }
  },
  async 'after 5 January'() {
    const { page, ctx, asked } = await open(browser, '2027-01-06T08:00:00Z'); ok((await page.locator('.ny-clock, .ny-cloth, .ny-sky').count()) === 0, 'it has taken itself down'); ok(!asked.some((u) => /engine|alfa-slab/.test(u)), 'and nothing of it is loaded'); await ctx.close();
    const t = await open(browser, '2027-01-05T23:59:40Z'); await t.page.clock.runFor(30_000); await t.page.waitForTimeout(300); ok(!(await t.page.evaluate(() => { return document.querySelectorAll('.ny-clock, .ny-cloth, .ny-sky').length; })), 'a screen left open stops too'); await t.ctx.close();
  }
};
try { const out = await Promise.allSettled(Object.entries(parts).map(async ([name, f]) => { try { await f(); } catch (e) { failures += 1; console.log(`  FAIL ${name}: ${e.message.slice(0, 400)}`); } })); void out; } finally { await browser.close(); try { process.kill(-server.pid); } catch { server.kill(); } }
console.log(failures ? `\n${failures} check(s) FAILED` : '\nALL E2E CHECKS PASSED'); process.exit(failures ? 1 : 0);
