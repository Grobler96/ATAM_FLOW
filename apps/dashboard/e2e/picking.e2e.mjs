// End-to-end check of picking from stock on the warehouse iPad, on an iPad and a phone, with a small pretend database (synthetic data only).
// Usage: npm run build && node e2e/picking.e2e.mjs      (screenshots: $SHOTS or ./e2e/shots)
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import * as F from './fixtures2.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const SHOTS = process.env.SHOTS || new URL('./shots', import.meta.url).pathname; mkdirSync(SHOTS, { recursive: true });
const PORT = 4175, APP = `http://localhost:${PORT}/`, cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const LATER = Math.floor(Date.now() / 1000) + 9e6, b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url'), user = { id: 'u1', aud: 'authenticated', role: 'authenticated', email: 'sam@atam.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const session = { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'u1', role: 'authenticated', exp: LATER })}.sig`, token_type: 'bearer', expires_in: 9e6, expires_at: LATER, refresh_token: 'r', user };
let failures = 0; const check = (log) => (c, m) => { if (!c) failures += 1; log.push(`  ${c ? 'ok  ' : 'FAIL'} ${m}`); };
const day = (n) => new Date(Date.now() + n * 864e5).toISOString();

// Three orders: one partly in stock, one DecoNetwork had already taken the stock for, one that needs a big number.
function world() {
  const P = (id, ref, customer, due, kind, o) => ({ order_id: id, order_ref: '#' + ref, customer_name: customer, due_date: day(due), scope: 'in_house', decoration_methods: ['embroidery'], kind, sku: 'X', product_name: 'Polo Shirt', garment_type: 'Polos', colour: 'Black', size: 'Large', qty: 2, should_be: 9, bay: null, order_units: 20, ...o });
  const A = (o) => P('pa', '850001', 'Brightside Electrical', 2, 'waiting', o), B = (o) => P('pb', '850002', 'Riverside Cafe', 1, 'taken', { order_units: 5, should_be: null, ...o });
  const w = { rpcs: [], n8n: [], refuse: null, pick: [A({ sku: 'SOFT-10', product_name: 'Womens Softshell Jacket', garment_type: 'Jackets & softshells', size: '10', qty: 2, bay: 'B-A-10' }), A({ sku: 'SOFT-14', product_name: 'Womens Softshell Jacket', garment_type: 'Jackets & softshells', size: '14', qty: 3 }), A({ sku: 'POLO-L', qty: 1, bay: 'B-A-9' }),
    B({ sku: 'CAP-BLK', product_name: '5 Panel Cap', garment_type: 'Headwear', size: 'One Size', qty: 4, bay: 'A-C-3' }), B({ sku: 'POLO-M', size: 'Medium', qty: 1, bay: 'A-A-1' }), P('pc', '850003', 'Northcove Surf', 3, 'waiting', { sku: 'TEE-L', product_name: 'T-Shirt', garment_type: 'T-shirts', colour: 'Navy', qty: 60, should_be: 75, decoration_methods: ['dtf'], order_units: 60, bay: 'D-F-14' })], past: [], labels: [], saved: {} };
  w.rpc = { pick_set_bay: (b) => { w.pick.forEach((r) => { if (r.sku === b.p_sku) r.bay = b.p_bay; }); return { ok: true }; },
    pick_finish: (b) => { if (w.refuse) { const e = w.refuse; w.refuse = null; return { ok: false, changed: true, error: e }; }
      const mine = w.pick.filter((r) => r.order_id === b.p_order), o = mine[0], got = b.p_items.reduce((t, i) => t + i.picked, 0), missing = b.p_items.reduce((t, i) => t + i.asked - i.picked, 0), to_come = o.kind === 'taken' ? missing : o.order_units - got;
      w.saved[b.p_order] = mine; w.pick = w.pick.filter((r) => r.order_id !== b.p_order); w.past.push({ ...o, picked: got, missing, to_come, picked_at: new Date().toISOString(), can_undo: true, items: mine.map((r) => { const i = b.p_items.find((x) => x.sku === r.sku); return { sku: r.sku, product: r.product_name, type: r.garment_type, colour: r.colour, size: r.size, bay: r.bay, picked: i.picked, short: i.asked - i.picked }; }) });
      const code = 'PIC-' + o.order_ref.slice(1), old = w.labels.find((l) => l.label_code === code), payload = { title: to_come ? 'HALF PICKED' : 'PICKED', order_ref: o.order_ref, customer: o.customer_name, due_date: o.due_date, total_units: o.order_units, methods: o.decoration_methods, picked: got, to_come, lines: w.past.at(-1).items };
      if (got) { w.labels = [...w.labels.filter((l) => l !== old), { id: code, label_code: code, label_type: 'pick', order_id: b.p_order, order_ref: o.order_ref, bin_id: null, bin_code: null, print_status: 'pending', print_count: 0, printed_by: null, printed_at: null, version: (old?.version ?? 0) + 1, created_at: day(0), updated_at: day(0), qr_payload: 'order:' + o.order_ref, ref: null, payload }]; }
      return { ok: true, picked: got, missing, label_code: got ? code : null }; },
    pick_undo: (b) => { w.past = w.past.filter((r) => r.order_id !== b.p_order); w.pick.push(...w.saved[b.p_order]); return { ok: true }; },
    shelf_answer: (b) => { w.past.forEach((r) => { if (r.order_id === b.p_order) r.to_come = 0; }); return { ok: true }; } };
  return w;
}
async function open(browser, w, { viewport, role = 'warehouse', page: start = 'tablet.html', views = {}, dsf = 2 }) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: dsf }), page = await ctx.newPage(), errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/webhook/**', (r) => { if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors }); w.n8n.push(r.request().postDataJSON()); w.labels.forEach((l) => { l.print_status = 'printed'; l.print_count += 1; }); return r.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: '{"ok":true}' }); });
  await page.route('https://aobosyvlhgkxhjxkfzlz.supabase.co/**', (route) => {
    const req = route.request(), u = new URL(req.url()), json = (b) => route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(b) }); if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (u.pathname.startsWith('/auth/v1/token')) return json(session); if (u.pathname.startsWith('/auth/v1/user')) return json(user);
    const rpc = u.pathname.match(/\/rpc\/(\w+)/)?.[1]; if (rpc) { if (w.rpc[rpc]) { const b = req.postDataJSON(); w.rpcs.push({ name: rpc, ...b }); return json(w.rpc[rpc](b)); } return json(rpc === 'ui_my_role' ? role : []); }
    const v = u.pathname.match(/\/rest\/v1\/(\w+)/)?.[1], rows = { ui_pick_list: w.pick, ui_stock_picks: w.past, ui_labels: w.labels, ...views }[v] ?? [];
    if (v === 'ui_status') return json({ last_detection_at: day(0), server_time: day(0) });
    if (req.method() === 'HEAD') return route.fulfill({ status: 200, headers: { ...cors, 'access-control-expose-headers': 'content-range', 'content-range': `*/${rows.length}` }, body: '' });
    return json(rows); });
  await page.addInitScript(() => localStorage.setItem('atamflow.newyear', 'off'));
  await page.goto(APP + start); await page.getByLabel('Email').fill('sam@atam.test'); await page.getByLabel('Password').fill('secret'); await page.getByRole('button', { name: 'Sign in' }).click();
  return { page, ctx, errors };
}
const shot = async (page, n) => { await page.waitForTimeout(350); await page.screenshot({ path: join(SHOTS, n + '.png'), fullPage: true }); };

async function walk(browser, name, viewport) {
  const log = [name], ok = check(log), w = world(), { page: p, ctx, errors } = await open(browser, w, { viewport }); let wide = false; p.setDefaultTimeout(8000);
  const fits = async () => { wide ||= await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1); }, at = (s) => p.evaluate((h) => { location.hash = h; }, s), sent = (n) => w.rpcs.filter((r) => r.name === n), now = p.getByRole('region', { name: 'Pick this now' }), what = (r) => r.innerText().then((t) => t.replace(/\s+/g, ' '));
  try {
    const tile = p.getByRole('link', { name: /^Pick from stock/ }); await p.getByText('3 orders to pick').waitFor(); ok(await p.getByRole('link', { name: /Goods in/ }).isVisible() && await p.getByRole('link', { name: /^Embroidery/ }).isVisible(), 'the first page has the new button and keeps the others'); await fits(); await shot(p, `pick-1-home-${name}`);
    await tile.click(); const list = p.getByRole('region', { name: 'To pick' }); await list.waitFor(); const cards = await list.getByRole('link').allInnerTexts();
    ok(cards.length === 3 && /850002/.test(cards[0]) && /850001/.test(cards[1]), 'the order due first is at the top'); ok(/6 items to pick, 14 not here yet/.test(cards[1]) && /No bay yet/.test(cards[1]) && /B-A-10/.test(cards[1]), 'each one says how many, what is still to come and which bays'); await fits(); await shot(p, `pick-2-list-${name}`);

    await list.getByRole('link', { name: /850001/ }).click(); await now.waitFor(); ok(/B Racking A Shelf 9 Spot/.test(await what(now)) && /Polo Shirt/.test(await what(now)) && /9 should be there/.test(await what(now)), 'spot 9 comes before spot 10, in big letters'); await fits(); await shot(p, `pick-3-bay-${name}`);
    await now.getByRole('button', { name: 'Got it' }).click(); await now.getByText('10', { exact: true }).first().waitFor(); await now.getByRole('button', { name: 'It has moved' }).click(); await now.getByRole('group', { name: 'Spot' }).getByRole('button', { name: '11', exact: true }).click(); await fits(); await shot(p, `pick-4-keys-${name}`); await now.getByRole('button', { name: 'Save B-A-11' }).click(); await now.getByRole('img', { name: 'Racking B, shelf A, spot 11' }).waitFor(); ok(sent('pick_set_bay')[0].p_sku === 'SOFT-10' && sent('pick_set_bay')[0].p_bay === 'B-A-11', 'a moved item can be given its new bay');
    await now.getByRole('button', { name: 'Got all 2' }).click(); await now.getByText('No bay yet').first().waitFor(); ok(/Only the first time/.test(await what(now)), 'the one with no bay comes last and says so'); await now.getByRole('button', { name: 'Set its bay' }).click(); const save = now.getByRole('button', { name: /^Save/ }); ok(await save.isDisabled(), 'a bay needs all three parts');
    await now.getByRole('group', { name: 'Racking' }).getByRole('button', { name: 'C', exact: true }).click(); await now.getByRole('group', { name: 'Shelf' }).getByRole('button', { name: 'B', exact: true }).click(); await now.getByRole('button', { name: 'More for Spot' }).click(); await now.getByRole('group', { name: 'Spot' }).getByRole('button', { name: '18', exact: true }).click(); await now.getByRole('button', { name: 'Save C-B-18' }).click(); await now.getByRole('img', { name: 'Racking C, shelf B, spot 18' }).waitFor(); await fits(); ok(true, 'a high spot number can be reached too');
    await p.reload(); await now.waitFor(); ok(/2 of 3 done/.test(await p.locator('.tablet-title').innerText()), 'what was tapped is still there after the page is closed');
    await now.getByRole('button', { name: 'Stock missing' }).click(); ok((await now.getByRole('group', { name: 'How many did you find?' }).getByRole('button').allInnerTexts()).join() === 'None,1,2', 'missing asks how many were found'); await shot(p, `pick-5-missing-${name}`); await now.getByRole('button', { name: '1', exact: true }).click();
    const finish = p.getByRole('region', { name: 'Finish' }); await finish.getByText('Half picked: 4 here, 16 to come').waitFor(); const lines = p.getByRole('region', { name: 'Everything to pick' }); ok(/1 picked, 2 missing/.test(await what(lines)) && sent('pick_finish').length === 0, 'nothing is sent until Finish'); await fits(); await shot(p, `pick-6-finish-${name}`);
    await lines.getByRole('button', { name: 'Undo' }).first().click(); await now.getByRole('button', { name: 'Got it' }).click(); ok(true, 'a tap can be undone');
    w.refuse = 'This order has changed since you opened it.'; await finish.getByRole('button', { name: 'Finish and print label' }).click(); await p.getByText('This order has changed since you opened it.').waitFor(); ok(await finish.isVisible(), 'if it is refused, it says why and nothing is lost');
    await finish.getByRole('button', { name: 'Finish and print label' }).click(); const dlg = p.getByRole('dialog'); await dlg.getByText('HALF PICKED').waitFor(); const lab = await what(dlg); ok(/Here 4 of 20/.test(lab) && /To come 16/.test(lab) && /1 × Womens Softshell Jacket Black 14/.test(lab), 'the label says half picked, what is here and what is to come'); await fits(); await shot(p, `pick-7-label-${name}`);
    ok(JSON.stringify(sent('pick_finish').at(-1).p_items.map((i) => [i.sku, i.asked, i.picked]).sort()) === JSON.stringify([['POLO-L', 1, 1], ['SOFT-10', 2, 2], ['SOFT-14', 3, 1]]), 'the whole order is sent at once');
    const [pop] = await Promise.all([p.waitForEvent('popup'), dlg.getByRole('button', { name: 'Open print dialog' }).click()]); await pop.waitForFunction(() => /HALF PICKED/i.test(document.body.innerText)).catch(() => undefined); await pop.close(); await dlg.getByRole('button', { name: 'Yes, they printed' }).click(); await dlg.waitFor({ state: 'detached' });
    await p.getByText('Put the label on and keep it to one side').waitFor(); await p.getByRole('button', { name: 'Print the label again' }).waitFor(); ok(/2 items were missing, so they have gone on the buying list/.test(await p.locator('.tablet-main').innerText()), 'then it says where to put it'); ok(await p.evaluate(() => Object.keys(localStorage).every((k) => !k.startsWith('atamflow.pick.'))), 'and the taps are cleared'); await fits(); await shot(p, `pick-8-half-${name}`);
    await p.getByRole('link', { name: 'Next order' }).click(); await p.getByRole('region', { name: 'Half picked, waiting for the rest' }).getByText('4 picked, 16 still to come').waitFor(); ok(true, 'it waits in the half picked list'); await shot(p, `pick-9-after-${name}`);
    await p.getByRole('link', { name: /850001/ }).click(); await p.getByRole('button', { name: 'Go back to picking' }).click(); await now.waitFor(); ok(/0 of 3 done/.test(await p.locator('.tablet-title').innerText()), 'a finished one can be picked again');

    await at('#/pick/850002'); await now.waitFor(); ok(/A Racking A Shelf 1 Spot/.test(await what(now)) && /DecoNetwork says these are in stock/.test(await what(now)) && (await p.locator('.pk-note').count()) === 0, 'an order DecoNetwork took the stock for promises no number');
    await now.getByRole('button', { name: 'Got it' }).click(); await now.getByRole('button', { name: 'Stock missing' }).click(); await now.getByRole('button', { name: 'None' }).click(); await finish.getByRole('button', { name: 'Finish and print label' }).click(); await dlg.waitFor(); await dlg.getByRole('button', { name: 'Cancel' }).click(); await p.getByRole('button', { name: 'The rest is here now' }).click(); await p.getByText('Next: Embroidery').waitFor(); ok(sent('shelf_answer').at(-1).p_there === true, 'when the missing ones turn up, one tap finishes it');

    await at('#/pick/850003'); await now.waitFor(); ok(/D Racking F Shelf 14 Spot/.test(await what(now)), 'a high shelf and spot are drawn'); await shot(p, `pick-10-high-${name}`); await now.getByRole('button', { name: 'Stock missing' }).click(); const n = now.getByRole('textbox', { name: 'How many did you find?' }), go = now.getByRole('button', { name: 'That is all there was' }); await n.fill('60'); const too = await go.isDisabled(); await n.fill('0'); ok(too && await go.isEnabled(), 'a big number is typed, and has to be fewer than asked'); await go.click();
    await finish.getByText('None of it was there').waitFor(); await finish.getByRole('button', { name: 'Finish', exact: true }).click(); await p.getByText('There is nothing to put to one side').waitFor(); ok((await dlg.count()) === 0 && (await p.getByRole('button', { name: /Print the label/ }).count()) === 0, 'with nothing found there is no label'); await at('#/pick/999'); await p.getByText('999 has nothing to pick.').waitFor();
    ok(!wide, 'nothing runs off the side');
  } catch (e) { ok(false, 'it got stuck: ' + e.message.split('\n').slice(0, 3).join(' ')); await shot(p, `pick-stuck-${name}`).catch(() => undefined); }
  ok(errors.length === 0, 'no errors ' + errors.join()); await ctx.close(); console.log(log.join('\n'));
}
async function others(browser) {
  const log = ['a view-only login, the order page and the stock page'], ok = check(log);
  try {
    const w = world(), v = await open(browser, w, { viewport: { width: 1180, height: 820 }, role: 'viewer' }); v.page.setDefaultTimeout(8000); await v.page.evaluate(() => { location.hash = '#/pick/850001'; }); await v.page.getByText('Your login can look but not pick.').waitFor(); ok((await v.page.getByRole('button', { name: /^Got|Stock missing|bay/ }).count()) === 0 && w.rpcs.length === 0, 'a view-only login can look but not pick'); await v.ctx.close();
    const o = F.orders.find((x) => x.order_status === 'awaiting_stock') ?? F.orders[0], h = world(); h.past = [{ ...h.pick[0], order_id: o.id, order_ref: o.order_ref, picked: 3, missing: 0, to_come: 9, picked_at: day(0), can_undo: true, items: [] }];
    const wrong = [{ sku: 'SOFT-14', product_name: 'Womens Softshell Jacket', colour: 'Black', size: '14', needed: 3, found: 1, count_says: 9, order_ref: '#850001', found_at: day(0) }], m = await open(browser, h, { viewport: { width: 1440, height: 900 }, role: 'manager', page: '', dsf: 1, views: { ui_orders: F.orders, ui_order_lines: F.orderLines ?? [], ui_stock: F.stock, ui_wrong_counts: wrong } }), p = m.page; p.setDefaultTimeout(12000); await p.locator('.sidebar').waitFor();
    await p.evaluate((r) => { location.hash = '#/orders/' + r; }, o.order_ref.replace('#', '')); await p.getByTestId('pick-note').getByText('Half picked.').waitFor(); ok(/3 picked from stock and put to one side, 9 still to come/.test(await p.getByTestId('pick-note').innerText()), 'the order page says it is half picked'); await shot(p, 'pick-order');
    await p.evaluate(() => { location.hash = '#/stock'; }); const c = p.getByRole('region', { name: 'Counts to put right' }); await c.waitFor(); ok(/DecoNetwork says 9. Only 1 of the 3 needed could be found for 850001/.test((await c.innerText()).replace(/\s+/g, ' ')), 'the stock page lists the wrong count'); await shot(p, 'pick-stock'); await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(400); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'and fits a phone'); ok(m.errors.length === 0, 'no errors ' + m.errors.join()); await m.ctx.close();
  } catch (e) { ok(false, 'it got stuck: ' + e.message.split('\n').slice(0, 3).join(' ')); }
  console.log(log.join('\n'));
}
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { cwd: new URL('..', import.meta.url).pathname, stdio: 'ignore', detached: true }); await new Promise((r) => setTimeout(r, 2000));
const browser = await chromium.launch();
try { await Promise.all([walk(browser, 'ipad', { width: 1180, height: 820 }), walk(browser, 'phone', { width: 390, height: 844 }), others(browser)]); } finally { await browser.close(); try { process.kill(-server.pid); } catch { /* already gone */ } }
console.log(failures ? `\n${failures} check(s) FAILED` : '\nALL PICKING CHECKS PASSED'); process.exit(failures ? 1 : 0);
