// End-to-end check of the owner's monitoring page in a real browser, backend mocked, synthetic data only.
// Usage: npm run build && node e2e/root.e2e.mjs   (SHOTS=folder saves pictures)
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const PORT = Number(process.env.PORT || 4175), APP = `http://localhost:${PORT}/root.html`, SB = 'https://aobosyvlhgkxhjxkfzlz.supabase.co', SHOTS = process.env.SHOTS;
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
let failures = 0; const ok = (c, m) => { if (c) console.log('  ok  ' + m); else { failures += 1; console.log('  FAIL ' + m); } };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = (aal) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'u1', aal, session_id: 's1', exp: Math.floor(Date.now() / 1000) + 3600, amr: [{ method: 'password', timestamp: 1 }] })}.c2ln`;
const QR = `data:image/svg+xml;utf-8,<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="#fff"/><path d="M10 10h30v30H10zM60 10h30v30H60zM10 60h30v30H10zM60 60h15v15H60z"/></svg>`;
const NOW = Date.now(), at = (m) => new Date(NOW - m * 60000).toISOString();
const ck = (key, node, level, title, detail) => ({ key, node, level, title, detail });
const job = (id, name, app, node, o = {}) => ({ id, name, app, node, how_often: 'Every hour', state: 'ok', last_start: at(12), last_status: 'success', message: null, runs_24h: 24, fails_24h: 0, fails_7d: 0, no_alert: false, ...o });

function data(o) {
  const hist = !o.noKey;
  return { at: at(0), history: hist ? 'ok' : 'no_key', hours_from: hist ? 'n8n' : 'flow',
    checks: [ck('monitor', 'n8n', 'ok', "Root's own monitor", 'Checked in just now.'), ck('n8n_up', 'n8n', 'ok', 'n8n is answering', 'Answered in 84 ms.'), hist ? ck('n8n_history', 'n8n', 'ok', "n8n's own run history", 'Connected. Every saved run is read, whether or not it has an alert.') : ck('n8n_history', 'n8n', 'look', "n8n's own run history", 'Not connected: the n8n key has not been added. Only failures that raised an alert can be seen.'),
      ...(hist ? [ck('failing', 'n8n', o.broken ? 'bad' : 'ok', 'Workflows failing now', o.broken ? '1 failed on their last run: Ralawise orders.' : 'The last run of every workflow finished.'), ck('overdue', 'n8n', 'ok', 'Workflows that should have run', 'Every timed workflow has run when it should.'), ck('unseen', 'n8n', 'note', 'Workflows that keep no history', 'Phone alerts: set not to save its runs, so Root only hears about it if it raises an alert.')] : []),
      ck('go_data', 'go', 'ok', "GO's figures are fresh", 'All 9 sets of figures are up to date, and no approved invoice is stuck.'), ck('deco_read', 'deco', 'ok', 'Orders read from DecoNetwork', 'Last read 4 minutes ago.'), ck('orders_match', 'flow', 'ok', 'Every open order is in Flow', 'DecoNetwork and Flow hold the same open orders.'), ck('drive_read', 'drive', 'ok', 'Artwork folder read', 'Last read 11 minutes ago.'), ck('supplier_orders', 'sup', 'ok', 'Supplier orders going out', 'None are stuck.'), ck('danbot', 'dan', 'ok', 'Danbot is watching', 'Last finished check 3 minutes ago.'), ck('xero_post', 'xero', 'ok', 'Invoices reaching Xero', 'No approved customer invoice has been refused.'), ck('database', 'db', 'ok', 'Database', 'Answering, with 22 of 60 connections in use.')],
    workflows: [job('w3', 'Ralawise orders', 'Flow', 'sup', o.broken ? { state: 'failing', last_status: 'error', message: 'Connection timed out while sending', fails_7d: 1, how_often: 'Every 5 minutes' } : { how_often: 'Every 5 minutes' }), job('w1', 'Order sync', 'Flow', 'deco'), job('w2', 'Problem finder', 'Flow', 'flow', { how_often: 'Every 30 minutes' }), job('w4', 'Upcoming orders', 'GO', 'deco'), job('w5', 'Phone alerts', 'GO', 'go', { state: 'unseen', last_start: null, last_status: null }), job('w6', 'Customer invoices to Xero', 'GO', 'xero', { no_alert: true })].map((j) => (hist ? j : { ...j, state: 'unknown', last_start: null, message: null, no_alert: false })),
    failures: Array.from({ length: 14 }, (_, i) => ({ id: `f${i}`, name: i ? 'Upcoming orders' : 'Ralawise orders', at: at(8 + i * 700), node: 'Send the order', message: i === 1 ? null : 'Connection timed out while sending', by_hand: i === 2, alerted: i % 2 === 0, recovered: i > 0 })),
    hours: Array.from({ length: 24 }, (_, i) => ({ at: at((24 - i) * 60), runs: 60 + ((i * 17) % 30), failed: i === 20 ? 1 : 0 })), recent: Array.from({ length: 20 }, (_, i) => ({ id: i, at: at(i * 2), name: ['Order sync', 'Artwork reader', 'Ralawise orders', 'Supplier invoice inbox'][i % 4], status: i === 2 && o.broken ? 'error' : 'success' })),
    numbers: { orders_open: 46, problems_open: 31, runs_24h: 1893, database_mb: 263, workflows_live: 6 }, visits: [{ first_at: at(1), last_at: at(0), this_one: true }, { first_at: at(3000), last_at: at(2900), this_one: false }] };
}

async function open(browser, o = {}) {
  const ctx = await browser.newContext({ viewport: o.viewport || { width: 1440, height: 950 }, deviceScaleFactor: SHOTS ? 2 : 1, reducedMotion: o.motion ? 'no-preference' : 'reduce' });
  const page = await ctx.newPage(); const st = { ...o, factors: o.factors ?? [{ id: 'f1', factor_type: 'totp', status: 'verified', friendly_name: 'Root' }], calls: [], errors: [], ended: false }; page.on('pageerror', (e) => st.errors.push(e.message));
  const user = () => ({ id: 'u1', email: 'owner@test.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, factors: st.factors, created_at: '2026-01-01T00:00:00Z' });
  const session = (aal) => ({ access_token: token(aal), refresh_token: 'r', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user: user() });
  await page.route(`${SB}/**`, async (route) => {
    const req = route.request(), u = new URL(req.url()); if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const json = (b, s = 200) => route.fulfill({ status: s, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(b) }), p = u.pathname, body = req.postDataJSON?.() ?? {};
    st.calls.push(`${req.method()} ${p}`); const full = (req.headers().authorization || '').replace('Bearer ', '') === token('aal2') || JSON.parse(Buffer.from((req.headers().authorization || '').split('.')[1] || 'e30', 'base64url')).aal === 'aal2';
    if (p === '/auth/v1/token') return body.password === 'right' ? json(session('aal1')) : json({ code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400);
    if (p === '/auth/v1/user') return json(user()); if (p === '/auth/v1/logout') return route.fulfill({ status: 204, headers: cors });
    if (p === '/auth/v1/factors' && req.method() === 'POST') { st.factors.push({ id: 'new', factor_type: 'totp', status: 'unverified' }); return json({ id: 'new', type: 'totp', friendly_name: 'Root', totp: { qr_code: QR.replace('data:image/svg+xml;utf-8,', ''), secret: 'ABCDEFGH', uri: 'otpauth://x' } }); }
    if (/factors\/\w+$/.test(p) && req.method() === 'DELETE') { st.factors = st.factors.filter((f) => !p.endsWith(f.id)); return json({ id: 'x' }); }
    if (p.endsWith('/challenge')) return json({ id: 'c1', type: 'totp', expires_at: 9999999999 });
    if (p.endsWith('/verify')) return body.code === '123456' ? json(session('aal2')) : json({ code: 422, error_code: 'mfa_verification_failed', msg: 'Invalid TOTP code entered' }, 422);
    if (p.endsWith('/rpc/root_access')) return json({ owner: !o.stranger, in: !o.stranger && full });
    if (p.endsWith('/rpc/root_overview')) return st.ended || !full ? json({ message: 'not allowed' }, 400) : json(data(st));
    if (p.endsWith('/functions/v1/root-monitor')) return json({ ok: !o.noMonitor }, o.noMonitor ? 500 : 200);
    if (p.endsWith('/ui_orders')) return json(u.search.includes('637154') ? [{ order_ref: '#637154', customer_name: 'Northside FC', order_status: 'awaiting_stock', due_date: at(-20000), is_overdue: false, total_units: 57, units_short: 57, artwork_status: null, status_reason: null, assigned_to: 'Sam', decoration_methods: ['dtf', 'embroidery'] }] : []);
    if (p.endsWith('/ui_exceptions')) return json([{ type_label: 'Stock short', severity: 'high', description: '57 garments are not covered.' }]);
    return json({});
  });
  await page.goto(APP); return { page, st, ctx };
}
const password = async (page, pw = 'right') => { await page.getByLabel('Email').fill('owner@test.test'); await page.getByLabel('Password').fill(pw); await page.getByRole('button', { name: 'Continue' }).click(); };
const code = async (page, c = '123456', b = 'Enter') => { await page.getByLabel('6-digit code').fill(c); await page.getByRole('button', { name: b }).click(); };
const enter = async (page) => { await password(page); await code(page); await page.getByTestId('headline').waitFor(); };
const shot = async (page, n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/root-${n}.png`, fullPage: true }); };
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore', detached: true });
let browser;
try {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(APP)).ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }
  browser = await chromium.launch();
  const tests = {
    async 'keeps strangers out'() {
      const a = await open(browser); ok(await a.page.title() === 'Sign in' && !/root/i.test(await a.page.innerText('body')), 'the sign-in page gives nothing away');
      await password(a.page, 'wrong'); await a.page.getByRole('alert').waitFor(); const m1 = await a.page.getByRole('alert').innerText();
      const b = await open(browser, { stranger: true }); await password(b.page); await b.page.getByRole('alert').waitFor(); ok(m1 === await b.page.getByRole('alert').innerText(), 'a wrong password and a real login that is not the owner get the same answer');
      ok(!b.st.calls.some((c) => c.includes('root_overview') || c.includes('/factors')) && !await b.page.getByLabel('6-digit code').count(), 'someone else never reaches the code step or the data'); ok(await b.page.evaluate(() => !sessionStorage.getItem('atam-root-auth')), 'and is signed straight back out');
      await a.ctx.close(); await b.ctx.close();
    },
    async 'phone code'() {
      const { page, st, ctx } = await open(browser); await password(page); await page.getByLabel('6-digit code').waitFor(); await code(page, '000000'); ok(/did not match/.test(await page.getByRole('alert').innerText()), 'a wrong code is refused'); ok(!st.calls.some((c) => c.includes('root_overview')), 'no data is asked for before the code');
      await page.reload(); await page.getByLabel('Password').waitFor(); ok(true, 'refreshing half way through starts again');
      await enter(page); ok(await page.title() === 'ROOT', 'the right code gets in'); await page.reload(); await page.getByTestId('headline').waitFor(); ok(true, 'a refresh keeps you in');
      ok(await page.evaluate(() => !localStorage.getItem('atam-root-auth')), 'the sign-in is kept for this tab only'); ok(!st.errors.length, 'no page errors ' + st.errors.join()); await ctx.close();
    },
    async 'first time set-up'() {
      const { page, st, ctx } = await open(browser, { factors: [{ id: 'old', factor_type: 'totp', status: 'unverified', friendly_name: 'Root' }] }); await password(page); await page.getByRole('img', { name: /Code to scan/ }).waitFor();
      ok(st.calls.includes('DELETE /auth/v1/factors/old'), 'an unfinished set-up is cleared'); ok(await page.evaluate(() => document.querySelector('.qr').naturalWidth > 0), 'the picture to scan shows'); await shot(page, 'setup'); await code(page, '123456', 'Finish and enter'); await page.getByTestId('headline').waitFor(); ok(true, 'the first code finishes set-up'); await ctx.close();
    },
    async 'the console'() {
      const { page, st, ctx } = await open(browser); await enter(page); ok(/All systems running/.test(await page.getByTestId('headline').innerText()), 'the headline sums it up'); await shot(page, 'map');
      await page.locator('[data-node=deco]').click(); ok(/Orders read from DecoNetwork/.test(await page.getByTestId('node').innerText()), 'tapping a part shows its checks'); await page.locator('[data-node=xero]').focus(); await page.keyboard.press('Enter'); ok(/Xero/.test(await page.getByTestId('node').innerText()), 'the map works from the keyboard');
      await page.getByRole('button', { name: 'Run full scan' }).click(); await page.locator('#scan [role=status]').waitFor(); ok(st.calls.some((c) => c.includes('root-monitor')), 'a scan really asks the monitor to look'); ok(await page.locator('#scan .ck').count() === 14, 'every check is listed'); ok(/Checked just now/.test(await page.locator('#scan').innerText()), 'and says when'); await shot(page, 'scan');
      const nav = (n) => page.getByRole('navigation').getByRole('button', { name: n }).click();
      await nav('Workflows'); ok(await page.locator('.job').count() === 6 && /Sends no alert if it fails/.test(await page.innerText('main')), 'workflows are listed, with missing alerts'); await shot(page, 'workflows');
      await nav('Failures'); ok(await page.locator('.fl li').count() === 12, 'failures start short'); await page.getByRole('button', { name: 'Show all 14' }).click(); ok(await page.locator('.fl li').count() === 14 && /No alert was raised/.test(await page.innerText('main')), 'and open in full, saying which raised no alert'); await shot(page, 'failures'); await nav('Access'); await shot(page, 'access');
      const cmd = async (t) => { await page.getByLabel('oliver@root').fill(t); await page.keyboard.press('Enter'); };
      await cmd('trace 637154'); await page.getByRole('heading', { name: '#637154' }).waitFor(); ok(/57 garments are not covered/.test(await page.innerText('main')), 'an order can be traced'); await shot(page, 'trace'); await cmd('trace 999999'); await page.getByText('No open order 999999').waitFor(); ok(true, 'an unknown order is said plainly'); await cmd('drop table'); ok(/not a command/.test(await page.locator('.cmd .note').innerText()), 'an unknown command is explained');
      await cmd('skin ice'); ok(await page.evaluate(() => document.body.dataset.skin === 'ice'), 'colours change'); await cmd('exit'); await page.getByLabel('Password').waitFor(); ok(await page.evaluate(() => !sessionStorage.getItem('atam-root-auth')), 'exit signs out'); ok(!st.errors.length, 'no page errors ' + st.errors.join()); await ctx.close();
    },
    async 'honest when it cannot see, or something breaks'() {
      const a = await open(browser, { noKey: true, noMonitor: true }); await enter(a.page); ok(/history not connected/.test(await a.page.getByTestId('headline').innerText()), 'without the key it never says all is well'); await a.page.getByRole('navigation').getByRole('button', { name: 'Workflows' }).click(); ok(await a.page.locator('.jr .ok').count() === 0, 'and no workflow is called fine'); await a.page.getByRole('navigation').getByRole('button', { name: 'Diagnostics' }).click(); await a.page.getByRole('button', { name: 'Run full scan' }).click(); await a.page.locator('#scan [role=status]').waitFor(); ok(/could not be started by hand/.test(await a.page.locator('#scan').innerText()), 'a scan that could not reach the monitor says so');
      const b = await open(browser, { broken: true }); await enter(b.page); ok(/1 thing is broken/.test(await b.page.getByTestId('headline').innerText()) && await b.page.locator('[data-node=sup].bad').count() === 1, 'a failure turns the headline and the right box red'); await shot(b.page, 'broken'); b.st.ended = true; await b.page.getByRole('navigation').getByRole('button', { name: 'Diagnostics' }).click(); await b.page.getByRole('button', { name: 'Run full scan' }).click(); await b.page.getByLabel('Password').waitFor(); ok(/sign-in ended/.test(await b.page.getByRole('alert').innerText()), 'losing access sends you back to the start'); await a.ctx.close(); await b.ctx.close();
    },
    async 'phone and motion'() {
      const a = await open(browser, { viewport: { width: 390, height: 844 } }); await enter(a.page); ok(await wide(a.page) <= 0, 'the map fits a phone'); await shot(a.page, 'phone-map'); for (const n of ['Workflows', 'Diagnostics', 'Failures', 'Access']) { await a.page.getByRole('navigation').getByRole('button', { name: n }).click(); ok(await wide(a.page) <= 0, `${n} fits a phone`); if (n === 'Workflows') await shot(a.page, 'phone-workflows'); }
      const b = await open(browser, { motion: true }); await password(b.page); await code(b.page); await b.page.locator('.boot').waitFor(); await b.page.waitForFunction(() => /WELCOME BACK, BOSS/.test(document.querySelector('.boot')?.textContent ?? '')); ok(true, 'the opening plays'); await b.page.getByTestId('headline').waitFor(); await b.page.waitForTimeout(1500); if (SHOTS) await b.page.screenshot({ path: `${SHOTS}/root-motion.png` });
      await b.page.getByRole('button', { name: 'Run full scan' }).click(); await b.page.locator('#scan [role=status]').waitFor(); ok(await b.page.locator('#scan .ck').count() === 14, 'an animated scan finishes'); ok(!a.st.errors.length && !b.st.errors.length, 'no page errors ' + [...a.st.errors, ...b.st.errors].join()); await a.ctx.close(); await b.ctx.close();
    }
  };
  for (const [n, f] of Object.entries(tests)) { console.log(n); await f(); }
} catch (e) { failures += 1; console.log('  FAIL ' + e.message.slice(0, 600)); } finally { await browser?.close(); try { process.kill(-server.pid); } catch { /* already gone */ } }
console.log(failures ? `${failures} failed` : 'all passed'); process.exit(failures ? 1 : 0);
