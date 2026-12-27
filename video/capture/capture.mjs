// Captures clean, intentional screenshots of the real ATAM_FLOW dashboard for the tutorial videos.
// The app runs from its production build against the same fully mocked backend the browser tests use, so every screen is the
// real interface with synthetic data. Nothing touches the live Supabase project or n8n.
//
// For each screenshot it also records where the interesting elements are (as fractions of the screen), so the video can zoom
// and highlight them without hand-measuring. Output: public/shots/<id>.png and src/shots.json.
//
// Usage (from video/):  node capture/capture.mjs [scene ...]     (build the dashboard first: cd ../apps/dashboard && npm run build)
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const E2E = path.join(ROOT, 'apps', 'dashboard', 'e2e');
const OUT = path.join(HERE, '..', 'public', 'shots');
const MANIFEST = path.join(HERE, '..', 'src', 'shots.json');
mkdirSync(OUT, { recursive: true });

// The mocked backend lives at the top of the browser test. Reuse it as it is (everything before the line that starts the server)
// rather than copying it, so the videos always show what the tests show. The generated file is git-ignored.
const lines = readFileSync(path.join(E2E, 'exceptions.e2e.mjs'), 'utf8').split('\n');
const cut = lines.findIndex((l) => l.startsWith('const server = spawn'));
if (cut < 0) throw new Error('Could not find where the browser test starts its server; the capture harness needs updating.');
writeFileSync(path.join(E2E, '_capture_harness.gen.mjs'), lines.slice(0, cut).join('\n') + '\nexport { newPage, signIn, settle, goto, APP, PORT, af, dq, dp, SW };\n');
const { newPage: rawPage, signIn, settle, goto, APP, PORT, af, dq, dp, SW } = await import(path.join(E2E, '_capture_harness.gen.mjs'));
// Every capture: no seasonal theme, and give up on a missing element after a few seconds instead of half a minute.
const newPage = async (b, o) => { const r = await rawPage(b, { stockDefault: true, ordersDefault: true, ...o });   // the layouts people see first: order cards, stock by size
  await r.ctx.addInitScript(() => { try { localStorage.setItem('atamflow.newyear', 'off'); } catch { /* none */ } }); await r.ctx.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { const e = document.createElement('style'); e.textContent = '.content.page-in { animation: none !important; }'; document.head.append(e); }));   // the finished fade-in keeps dialogs pinned to the page instead of the window; without it they open where they are meant to
  // a design has a picture: the mocked storage answers with a red dot, so draw a small logo instead
  const art = (route) => { const q = route.request(), u = q.url(); return q.method() === 'GET' && !u.includes('download=') ? route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'image/svg+xml' }, body: logo(/back|star/.test(u) ? 'star' : 'anchor') }) : route.fallback(); };
  if (o.short) await r.page.route('**/rpc/ui_shortage_advice', (route) => { const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10); return route.request().method() === 'OPTIONS' ? route.fallback() : route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: JSON.stringify({ ok: true, units_short: 60, orders_affected: 2, earliest_due: day(3), days_to_due: 3, on_hand: 36, on_order: 60, incoming: [], alternatives: [], offers: [], recommendation: { action: 'wait', text: 'Wait: 60 are on order and due before the first order needs them.' } }) }); });
  if (o.shelf) await r.page.route(/\/webhook\/.*warehouse/, async (route) => (route.request().postDataJSON?.()?.action === 'suggest_bin' ? route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: JSON.stringify({ ok: true, suggestion: { bin_code: 'A4', zone: 'A', free: 24, why: 'Free bin with room for 20 units; tightest fit first.' }, alternatives: [], units: 20 }) }) : route.fallback()));
  await r.page.route('**/storage/v1/object/sign/**', art); await r.page.route('https://deco.example/**', art);
  if (o.morning) { const t = new Date(); t.setHours(8, 5, 0, 0); await r.page.clock.setFixedTime(t); }   // the making pages plan from now, so show them in the morning
  r.page.setDefaultTimeout(12000); return r; };
const logo = (k) => `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160" viewBox="0 0 240 160">` + (k === 'star'
  ? '<path d="M120 12l20 46 50 5-38 33 12 49-44-26-44 26 12-49-38-33 50-5z" fill="#f6c445" stroke="#1d3a6b" stroke-width="7" stroke-linejoin="round"/>'
  : '<circle cx="120" cy="80" r="70" fill="#f4f7fb" stroke="#12a594" stroke-width="8"/><g fill="none" stroke="#12a594" stroke-width="10" stroke-linecap="round"><circle cx="120" cy="42" r="10"/><path d="M120 54v66M98 70h44M76 92c4 40 84 40 88 0"/></g>') + '</svg>';
const logoUri = (k) => 'data:image/svg+xml;base64,' + Buffer.from(logo(k)).toString('base64');
const { chromium } = createRequire(import.meta.url)('playwright');
const F = await import(path.join(E2E, 'fixtures2.mjs'));
// sample numbers that agree with each other on screen: a purchase order's items are the sum of its lines
for (const p of F.pos) { const l = F.poLines.filter((x) => x.po_id === p.po_id); p.units_expected = l.reduce((a, x) => a + x.qty_expected, 0); p.units_received = l.reduce((a, x) => a + x.qty_received, 0); if ('units_outstanding' in p) p.units_outstanding = p.units_expected - p.units_received; }
const sizesOf = (name, colour, code, rows) => rows.map(([size, hand, need = 0, coming = 0]) => ({ stock: { ...F.stock[1], stock_item_id: `s-${code}-${size}`, sku: `${code}-${size}`, product_name: name, garment_type: null, colour, size, qty_on_hand: hand, qty_reserved: Math.min(hand, need), qty_available: Math.max(0, hand - need), qty_incoming: coming, is_low_stock: false, is_out_of_stock: hand === 0 }, need, coming }));
const SHELF = [...sizesOf('Hoodie', 'Navy', 'HD-NVY', [['S', 40, 12], ['M', 36, 96, 60], ['L', 58, 30], ['XL', 22, 8]]), ...sizesOf('Polo shirt', 'Black', 'PL-BLK', [['S', 18, 10], ['M', 24, 20], ['L', 12, 30, 18], ['XL', 16, 4]]), ...sizesOf('T-shirt', 'White', 'TS-WHT', [['S', 60, 15], ['M', 84, 40], ['L', 72, 36], ['XL', 35]]), ...sizesOf('Softshell jacket', 'Royal', 'SJ-RYL', [['S', 9], ['M', 14, 6], ['L', 11, 8], ['XL', 7]]), ...sizesOf('Hi-vis vest', 'Yellow', 'HV-YEL', [['M', 50, 22], ['L', 45, 18], ['XL', 28, 5]])];
const STOCKED = { ui_stock: SHELF.map((x) => x.stock), ui_shortages: SHELF.filter((x) => x.need > 0).map(({ stock: t, need, coming }) => ({ sku: t.sku, product_name: t.product_name, colour: t.colour, size: t.size, units_demanded: need, units_reserved: t.qty_reserved, units_short: Math.max(0, need - t.qty_on_hand), orders_affected: 2, earliest_due: new Date(Date.now() + 3 * 864e5).toISOString(), order_refs: ['#700101'], on_hand: t.qty_on_hand, on_order: coming })).filter((x) => x.units_short > 0) };
// the decorator portal's own mocked backend, the same way
const plines = readFileSync(path.join(E2E, 'portal.e2e.mjs'), 'utf8').split('\n');
const pcut = plines.findIndex((l) => l.startsWith('const server = spawn'));
if (pcut < 0) throw new Error('Could not find where the portal test starts its server.');
writeFileSync(path.join(E2E, '_capture_portal.gen.mjs'), plines.slice(0, pcut).join('\n') + '\nexport { newPage as newPortal, APP as PORTAL_APP, PORT as PORTAL_PORT };\n');
const { newPortal, PORTAL_APP, PORTAL_PORT } = await import(path.join(E2E, '_capture_portal.gen.mjs'));

const manifest = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : {};
const only = process.argv.slice(2);

// A rect can be one locator, a list of locators (their union), or { all: locator } (union of every match). Boxes are exact.
async function boxOf(spec) {
  const isAll = spec && !Array.isArray(spec) && spec.all && typeof spec.all !== 'function';   // { all: locator }, not a Locator (which has its own all() method)
  const locs = Array.isArray(spec) ? spec : isAll ? await spec.all.all() : [spec];
  const boxes = [];
  for (const l of locs) { const b = await l.first().boundingBox().catch(() => null); if (b) boxes.push(b); }
  if (!boxes.length) return null;
  const x0 = Math.min(...boxes.map((b) => b.x)), y0 = Math.min(...boxes.map((b) => b.y)), x1 = Math.max(...boxes.map((b) => b.x + b.width)), y1 = Math.max(...boxes.map((b) => b.y + b.height));
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}
async function snap(page, id, rects = {}, opts = {}) {
  if (!opts.quick) await settle(page, true);   // quick: a message that fades by itself is on screen
  const vp = page.viewportSize();
  const entry = { file: `shots/${id}.png`, rects: {} };
  for (const [name, spec] of Object.entries(rects)) {
    const box = await boxOf(spec);
    if (!box) { console.log(`  ! ${id}: no element for "${name}"`); continue; }
    let w = box.width / vp.width, h = box.height / vp.height, x = box.x / vp.width, y = box.y / vp.height;
    const minW = opts.minW ?? 0, minH = opts.minH ?? 0;   // exact boxes: highlights hug the element; the camera adds its own breathing room
    if (w < minW) { x -= (minW - w) / 2; w = minW; } if (h < minH) { y -= (minH - h) / 2; h = minH; }
    x = Math.max(0, Math.min(x, 1 - w)); y = Math.max(0, Math.min(y, 1 - h));
    entry.rects[name] = { x: +x.toFixed(4), y: +y.toFixed(4), w: +w.toFixed(4), h: +h.toFixed(4) };
  }
  await page.screenshot({ path: path.join(OUT, `${id}.png`) });
  manifest[id] = entry;
  console.log(`  ✓ ${id}`);
}

// One made-up day in the workshop, shared by Making today, My machine, Pack and send, Bins and With decorators. `made`: the first job is running, with that many made.
function workshop(made = null) {
  const day = (d) => new Date(Date.now() + d * 864e5).toISOString(), at = (h, m = 0) => { const x = new Date(); x.setHours(h, m, 0, 0); return x.toISOString(); };
  const C = [ // n, customer, status, due, scope, method, art, lines [name, colour, size, qty]
    [201, 'Harbour Cafe Group', 'ready_for_production', 5, 'in_house', 'embroidery', 'anchor', [['T-shirt', 'Black', 'M', 6], ['T-shirt', 'Black', 'L', 6]]],
    [202, 'Harbour Cafe Group', 'ready_for_production', 6, 'in_house', 'embroidery', 'anchor', [['T-shirt', 'Black', 'XL', 6]]],
    [203, 'Northside FC', 'ready_for_production', 6, 'in_house', 'embroidery', 'star', [['Polo shirt', 'Navy', 'M', 12]]],
    [204, 'Brightwell Joinery', 'ready_for_production', 7, 'in_house', 'embroidery', 'anchor', [['Hoodie', 'Bottle green', 'L', 4]]],
    [205, 'Kestrel Logistics', 'ready_for_production', 7, 'in_house', 'dtf', 'star', [['Hi-vis vest', 'Yellow', 'L', 20]]],
    [206, 'Tidewater Marine', 'ready_for_dispatch', 2, 'in_house', 'embroidery', 'anchor', [['Polo shirt', 'Royal', 'M', 6], ['Polo shirt', 'Royal', 'L', 4], ['Softshell jacket', 'Black', 'L', 2]]],
    [207, 'Maple Primary School', 'ready_for_dispatch', 3, 'in_house', null, null, [['Sweatshirt', 'Red', '9-10', 15]]],
    [208, 'Redline Motors', 'ready_for_dispatch', 3, 'in_house', 'embroidery', 'star', [['Hoodie', 'Black', 'L', 8]]],
    [209, 'Acme Safety Ltd', 'ready_for_dispatch', 1, 'in_house', 'dtf', 'star', [['Hi-vis vest', 'Orange', 'XL', 30]]],
    [210, 'Kestrel Logistics', 'ready_for_dispatch', 1, 'in_house', 'embroidery', 'anchor', [['T-shirt', 'White', 'M', 10]]],
    [211, 'Northside FC', 'ready_for_production', 4, 'in_house', 'dtf', 'star', [['T-shirt', 'Sky', 'M', 25]]],
    [221, 'Acme Safety Ltd', 'awaiting_stock', 13, 'third_party', 'embroidery', 'anchor', [['Softshell jacket', 'Navy', 'L', 40]]],
    [222, 'Redline Motors', 'awaiting_stock', 16, 'third_party', 'embroidery', 'star', [['Polo shirt', 'Red', 'M', 60]]],
    [223, 'Harbour Cafe Group', 'in_production', 12, 'third_party', 'embroidery', 'anchor', [['Hoodie', 'Navy', 'M', 35]]],
    [224, 'Tidewater Marine', 'in_production', 9, 'third_party', 'embroidery', 'anchor', [['T-shirt', 'White', 'L', 50]]],
  ];
  const id = (n) => 'w-' + n, ref = (n) => '#700' + n, sum = (l) => l.reduce((a, x) => a + x[3], 0), by = (n) => C.find((c) => c[0] === n), base = (n) => ({ order_id: id(n), order_ref: ref(n), customer_name: by(n)[1], due_date: day(by(n)[3]) });
  const order = ([n, c, st, due, scope, meth, , l]) => ({ ...F.orders[0], id: id(n), order_ref: ref(n), customer_name: c, order_status: st, is_overdue: false, due_date: day(due), decoration_methods: meth ? [meth] : [], total_units: sum(l), units_needed: sum(l), units_short: 0, status_reason: null, shipping_method: n === 210 ? 'Customer collection' : 'DPD Next Working Day Delivery', shipped_at: null });
  const line = ([n, , , , , meth, , l]) => l.map(([name, colour, size, q]) => ({ ...F.orderLines[0], id: `wl${n}${name}${size}`, order_line_id: `wl${n}${name}${size}`, order_id: id(n), order_ref: ref(n), product_name: name, colour, size, sku: `${name.slice(0, 2).toUpperCase()}-${colour.slice(0, 3).toUpperCase()}-${size}`, qty_required: q, decoration_methods: meth ? [meth] : [], stitches_per_piece: meth === 'embroidery' ? 5200 : null, supplier_name: null }));
  const step = (n, mc, code, h, m, est, who, o = {}) => ({ ...F.queue[0], ...base(n), step_id: 's-' + n, method_code: by(n)[5], status: 'ready', units: sum(by(n)[7]), est_minutes: est, machine_id: mc, machine_code: code, operator_id: who?.[0] ?? null, operator_name: who?.[1] ?? null, planned_start: at(h, m), planned_end: at(h + 1, m), blocked_reason: null, assigned_machine_id: null, machine_chosen: false, assignment_reason: null, ...o });
  const gill = ['op1', 'Gill Pick'], sam = ['op2', 'Sam Trew'], inh = C.filter((c) => c[4] === 'in_house'), tp = C.filter((c) => c[4] === 'third_party');
  const mach = (i, code, name, method_code, heads) => ({ id: i, code, name, method_code, heads, is_active: true, status: 'operational' }), move = (n, code, o) => ({ ...F.movements[0], movement_id: code, movement_code: code, order_refs: [ref(n)], units_sent: sum(by(n)[7]), units_outstanding: sum(by(n)[7]), units_expected_back: sum(by(n)[7]), units_returned: 0, ...o });
  const zone = (z, name, codes) => codes.map((code) => ({ ...F.bins[0], bin_id: 'b' + code, bin_code: code, zone_code: z, zone_name: name, is_active: true, order_refs: [], units_in_bin: 0, status: 'available' })), put = { 'A1': 201, 'A2': 202, 'A3': 203, 'A5': 204, 'B1': 206, 'B2': 208, 'B4': 207 };
  const bins = [...zone('A', 'Waiting to be made', ['A1', 'A2', 'A3', 'A4', 'A5', 'A6']), ...zone('B', 'Ready to go', ['B1', 'B2', 'B3', 'B4', 'B5', 'B6'])].map((b) => (put[b.bin_code] ? { ...b, order_refs: [ref(put[b.bin_code])], units_in_bin: sum(by(put[b.bin_code])[7]), status: 'in_use' } : b));
  const qd = (n, o) => dq({ ...base(n), units: sum(by(n)[7]), ready_units: sum(by(n)[7]), routed_units: sum(by(n)[7]), scope: 'in_house', bins: null, shipping_method: n === 210 ? 'Customer collection' : 'DPD Next Working Day Delivery', is_collection: n === 210, ...o }), pc = (n, i, of) => dp({ ...base(n), id: `p${n}${i}`, parcel_no: i, parcels_total: of, label_code: `DSP-700${n}-${i}of${of}`, print_count: 1, shipping_method: n === 210 ? 'Customer collection' : 'DPD Next Working Day Delivery' });
  return { ui_scope_switches: SW.map((x) => ({ ...x, enabled: true })), ui_order_scope: tp.map((c) => ({ order_id: id(c[0]), order_ref: ref(c[0]), scope: 'third_party' })), ui_make_plans: [], ui_make_machines: [mach('mh', 'HAPPY', 'Happy 6 head', 'embroidery', 6), mach('mt', 'TOYOTA', 'Toyota', 'embroidery', 1), mach('mp', 'BLACK', 'Black press', 'dtf', 1)],
    ui_operators: [gill, sam].map(([i, name]) => ({ id: i, name, role: 'operator', daily_capacity_minutes: 540, is_active: true })), ui_operator_skills: [{ operator_id: 'op1', kind: 'method', ref: 'embroidery', level: 3 }, { operator_id: 'op2', kind: 'method', ref: 'dtf', level: 3 }], ui_operator_absence: [],
    ui_orders: C.map(order), ui_order_lines: C.flatMap(line), ui_order_buying: C.map((c) => ({ order_id: id(c[0]), units_needed: sum(c[7]), units_on_hand: sum(c[7]), units_on_order: 0, units_to_buy: 0, buying_status: 'received' })),
    ui_preproduction: C.filter((c) => c[5]).map((c) => ({ ...base(c[0]), order_status: c[2], scope: c[4], total_units: sum(c[7]), decoration_methods: [c[5]], prints: c[5] === 'dtf' ? (c[0] === 211 ? 'red' : 'done') : 'none', prints_items: c[5] === 'dtf' ? 1 : 0, prints_units: c[5] === 'dtf' ? sum(c[7]) : 0, prints_done: c[5] === 'dtf' && c[0] !== 211 ? 1 : 0, embroidery: c[5] === 'embroidery' ? 'green' : 'none', embroidery_areas: 1, embroidery_approved: 1, embroidery_stored: 1, stock: 'green' })),
    ui_artwork_files: C.filter((c) => c[6]).map((c) => af({ ...base(c[0]), id: 'wf' + c[0], process: c[5], content_hash: c[6] + c[5] + c[1], approval_status: 'approved', version: 1, area: 'Left chest', width_mm: 90, height_mm: 60, stitch_count: 5200, thumbnail_url: logoUri(c[6]), storage_path: null, storage_status: 'stored', file_format: c[5] === 'dtf' ? 'png' : 'dst' })), ui_artwork_status: [], ui_emb_areas: [], ui_design_answers: [], ui_dtf_left_out: [], ui_dtf_items: [], ui_order_buy_lines: [], ui_person_packing: [],
    ui_production_queue: [step(201, 'mh', 'HAPPY', 8, 30, 20, gill, made == null ? {} : { status: 'in_progress' }), step(202, 'mh', 'HAPPY', 8, 50, 10, gill), step(203, 'mh', 'HAPPY', 9, 0, 20, gill), step(204, 'mt', 'TOYOTA', 8, 30, 40, null), step(205, 'mp', 'BLACK', 8, 30, 40, sam)],
    ui_job_time: made == null ? [] : [{ step_id: 's-201', order_ref: ref(201), method_code: 'embroidery', operator: 'Gill Pick', started_at: at(8, 0), finished_at: null, actual_minutes: 0, units_done: made, est_minutes: 20, status: 'in_progress' }],
    ui_dispatch_queue: [qd(206, { bins: 'B1' }), qd(207, { bins: 'B4' }), qd(208, { bins: 'B2', stage: 'blocked', can_pack: false, blockers: ['The final quality check has not been passed', 'Artwork changed after approval'] }), qd(209, { stage: 'packed', parcels: 3, parcels_printed: 3 }), qd(210, { stage: 'packed', parcels: 1, parcels_printed: 1 })], ui_dispatch_parcels: [pc(209, 1, 3), pc(209, 2, 3), pc(209, 3, 3), pc(210, 1, 1)],
    ui_order_decorator_named: tp.map((c) => ({ order_id: id(c[0]), producer_id: 'pr1', producer_name: 'Stitchworks Embroidery', can_direct_dispatch: true })), ui_order_decorators: [], ui_tp_movements: [move(223, 'TP-2026-00021', { status: 'dispatched' }), move(224, 'TP-2026-00020', { status: 'returned', units_returned: 50, units_outstanding: 0 })],
    ui_tp_sendable_lines: [221, 222].flatMap((n) => line(by(n)).map((l) => ({ ...base(n), order_line_id: l.id, sku: l.sku, product_name: l.product_name, colour: l.colour, size: l.size, decoration_methods: ['embroidery'], qty_needed: l.qty_required, qty_sendable: l.qty_required }))),
    ui_bins: bins, ui_bin_assignments: Object.entries(put).map(([code, n]) => ({ ...base(n), id: 'a' + n, bin_code: code, order_status: by(n)[2], units: sum(by(n)[7]), assigned_by: null, assigned_at: day(-1), removed_at: null, status_reason: null, is_active: true })), ui_orders_to_bin: [205, 211].map((n) => ({ ...base(n), order_status: by(n)[2], total_units: sum(by(n)[7]), units_binned: 0 })) };
}

const SCENES = {
  // ---- Tutorial: a tour of the Command Centre -------------------------------------------------------------
  async cc(browser) {
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false });
    await signIn(page); const first = page.getByRole('region', { name: 'Do these first' }); await first.waitFor(); await page.waitForTimeout(1200);
    const picture = page.getByRole('region', { name: 'Every open order' }), top = () => page.evaluate(() => window.scrollTo(0, 0));
    await snap(page, 'cc-home', { sidebar: page.locator('.sidebar'), quick: page.getByRole('button', { name: /Quick actions/ }), first, start: first.getByRole('article').first(), startBtn: first.getByRole('button', { name: 'Open issues' }), later: first.getByRole('button', { name: 'Not today' }).first(), lens: page.getByRole('tablist', { name: 'Show jobs for' }), stopped: page.getByRole('region', { name: 'Something has stopped' }), brief: page.locator('main p').nth(1) });
    await picture.evaluate((e) => window.scrollBy(0, e.getBoundingClientRect().top - 90)); await page.waitForTimeout(600);
    await snap(page, 'cc-picture', { picture, stock: page.getByRole('button', { name: /^25 Stock/ }), steps: { all: picture.locator('button', { hasText: /^\d+\s*(Stock|Artwork|Logo prep|Make|Send)/ }) } });
    const g = picture.getByRole('button', { name: /^#700101 / }); await g.click(); await page.waitForTimeout(900);
    await snap(page, 'cc-garment', { picture });
    await page.getByRole('region', { name: 'Coming up' }).evaluate((e) => window.scrollBy(0, e.getBoundingClientRect().top - 90)); await page.waitForTimeout(600);
    await snap(page, 'cc-coming', { coming: page.getByRole('region', { name: 'Coming up' }), after: page.getByRole('region', { name: 'After those' }), news: page.getByRole('region', { name: 'Since you were last here' }) });
    await top(); await page.keyboard.press('Control+k'); await page.getByRole('dialog', { name: 'Command palette' }).waitFor(); await page.keyboard.type('acme', { delay: 40 }); await page.waitForTimeout(500);
    await snap(page, 'cc-palette', { palette: page.getByRole('dialog', { name: 'Command palette' }) });
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await page.getByRole('button', { name: /Quick actions/ }).click(); await page.getByRole('menu').waitFor();
    await snap(page, 'cc-quick', { menu: page.getByRole('menu'), quick: page.getByRole('button', { name: /Quick actions/ }) });
    await ctx.close();
  },

  // ---- Tutorial: create and approve a purchase order ------------------------------------------------------
  async po(browser) {
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2 });
    await signIn(page); await goto(page, '#/purchasing'); const buy = page.getByRole('region', { name: 'What still needs buying' }); await buy.getByRole('article').first().waitFor(); await page.waitForTimeout(900);
    await snap(page, 'po-home', { create: page.getByRole('button', { name: 'Create PO' }), tabs: page.getByRole('tablist', { name: 'Purchasing section' }), days: page.getByRole('region', { name: 'Deliveries by day' }), all: page.getByRole('tab', { name: 'All purchase orders' }) });
    await buy.evaluate((e) => e.scrollIntoView({ block: 'end' })); await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await page.waitForTimeout(600);
    await snap(page, 'po-needs', { buy, card: buy.getByRole('article').first(), write: buy.getByRole('button', { name: /Write PO/ }).first() });
    await buy.getByRole('button', { name: /Write PO/ }).first().click(); await page.getByRole('dialog').waitFor(); await page.waitForTimeout(900);
    await snap(page, 'po-create', { dialog: page.getByRole('dialog') });
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await goto(page, '#/purchasing/all'); await page.waitForSelector('.dt-row'); await page.waitForTimeout(500);
    await snap(page, 'po-list', { table: page.locator('.dt').first(), row: page.locator('.dt-row', { hasText: 'AF-PO-1001' }) });
    await page.locator('.dt-row', { hasText: 'AF-PO-1001' }).click(); await page.getByRole('dialog').waitFor(); await page.waitForTimeout(500);
    await snap(page, 'po-drawer', { drawer: page.getByRole('dialog').first(), approve: page.getByRole('button', { name: /^Approve/ }) });
    await page.getByRole('button', { name: /^Approve/ }).first().click(); await page.getByText('Who can approve it').waitFor(); await page.waitForTimeout(400);
    await snap(page, 'po-approve', { dialog: page.getByRole('dialog').last(), rules: page.getByText('Who can approve it'), confirm: page.getByRole('button', { name: 'Approve PO' }) });
    await ctx.close();
  },

  // ---- Tutorial: generate and print labels ----------------------------------------------------------------
  async labels(browser) {
    const { page, ctx } = await newPage(browser, { role: 'warehouse', dsf: 2 });
    await signIn(page); await goto(page, '#/labels'); await page.waitForSelector('.dt-row'); await page.waitForTimeout(500);
    await snap(page, 'lb-list', { generate: page.getByRole('button', { name: 'Generate labels' }), table: page.locator('.dt').first(), tabs: page.locator('.dt .chip').first() });
    await page.getByRole('button', { name: 'Generate labels' }).click(); await page.getByRole('dialog').waitFor(); await page.waitForTimeout(500);
    await snap(page, 'lb-generate', { dialog: page.getByRole('dialog') });
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await page.locator('.dt-row').first().click(); await page.getByRole('dialog').waitFor(); await page.waitForTimeout(600);
    await page.evaluate(() => { for (const e of document.querySelectorAll('style')) if (e.textContent.includes('.lbl{')) { e.parentElement.setAttribute('data-label-preview', ''); e.textContent = '@scope ([data-label-preview]) { .lbl { color: #000; font-family: Arial, Helvetica, sans-serif; } ' + e.textContent + '}'; } });   // the label's print styles otherwise spill onto the menu
    await snap(page, 'lb-preview', { drawer: page.getByRole('dialog').first(), formats: page.locator('.seg').last(), print: page.getByRole('button', { name: /^Print/ }).last() });
    await ctx.close();
  },

  // ======================= Batch 2: daily staff work =======================
  // ---- Find any order, fast ----
  async orders(browser) {
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false });
    await signIn(page); await goto(page, '#/orders'); await page.getByRole('article').first().waitFor(); await page.waitForTimeout(1200);
    const card = page.getByRole('article', { name: 'Order #700101' }), box = page.getByRole('searchbox', { name: 'Search orders' }), views = page.getByRole('tablist', { name: 'How to show them' }), tile = (t) => page.getByRole('button', { name: new RegExp('^' + t) });
    await snap(page, 'od-cards', { card, steps: card.getByRole('list', { name: 'Progress' }), next: card.getByRole('button', { name: /^Create PO/ }), tiles: [tile('Late'), tile('Ready to go')], late: tile('Late'), search: box, views });
    await tile('Late').click(); await page.waitForTimeout(700); await snap(page, 'od-late', { late: tile('Late'), tiles: [tile('Late'), tile('Ready to go')] }); await tile('Late').click(); await page.waitForTimeout(400);
    await box.fill('navy polo'); await page.waitForTimeout(800); await snap(page, 'od-search', { search: box, cards: { all: page.getByRole('article') } }); await box.fill('');
    await views.getByRole('tab', { name: 'Calendar' }).click(); await page.waitForTimeout(900); await snap(page, 'od-calendar', { views, main: page.locator('main').first() });
    await views.getByRole('tab', { name: 'Table' }).click(); await page.waitForSelector('.dt-row'); await page.waitForTimeout(700); await snap(page, 'od-table', { views, table: page.locator('.dt').first(), save: [page.getByRole('button', { name: 'Save view' }), page.getByRole('button', { name: 'Export CSV' })] });
    await ctx.close();
  },
  // ---- Why the system says this ----
  async order(browser) {
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false });
    await signIn(page); await goto(page, '#/orders/700101'); const pg = page.getByRole('region', { name: 'Order #700101' }); await pg.waitFor(); await page.waitForTimeout(1200);
    const steps = pg.getByRole('tablist', { name: 'Order steps' }), why = pg.locator('.panel', { hasText: 'Why Flow says this' }).first(), at = async (l, gap = 90) => { await l.evaluate((e, g) => window.scrollBy(0, e.getBoundingClientRect().top - g), gap); await page.waitForTimeout(600); };
    await snap(page, 'ow-page', { steps, next: pg.getByRole('status').first(), head: [pg.getByRole('heading', { name: 'Acme Safety Ltd' }), pg.getByRole('status').first()], create: pg.getByRole('button', { name: 'Create PO' }), back: pg.getByRole('button', { name: 'Back to orders' }), nextOrder: pg.getByRole('button', { name: 'Next order' }) });
    await at(steps); await snap(page, 'ow-stock', { steps, items: pg.locator('.panel', { hasText: 'Items and stock' }).first(), why, stuck: pg.getByText('Why this order is stuck in Awaiting stock').locator('xpath=ancestor::*[@role="status"][1]') });
    await pg.getByRole('button', { name: 'Draft a delay message' }).evaluate((e) => e.scrollIntoView({ block: 'center' })); await page.waitForTimeout(500);
    await snap(page, 'ow-side', { delay: pg.getByRole('button', { name: 'Draft a delay message' }), how: pg.getByRole('button', { name: 'How Flow worked this out' }) });
    await pg.getByRole('button', { name: 'Print worksheet' }).evaluate((e) => e.scrollIntoView({ block: 'center' })); await page.waitForTimeout(500);
    await snap(page, 'ow-more', { more: [pg.getByRole('button', { name: 'Order details' }), pg.getByRole('button', { name: 'Print labels' })], send: pg.getByRole('button', { name: 'Send to a decorator' }) });
    await pg.getByRole('button', { name: 'How Flow worked this out' }).click(); await page.waitForTimeout(900);
    await snap(page, 'ow-score', { score: pg.locator('.panel', { hasText: 'Why the system says this' }).last() });
    await ctx.close();
  },
  // ---- Stock and shortage advice ----
  async stock(browser) {
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false, short: true, views: STOCKED });
    await signIn(page); await goto(page, '#/stock'); const grid = page.getByRole('region', { name: 'Stock by size' }); await grid.getByRole('table').waitFor(); await page.waitForTimeout(900);
    const what = grid.getByRole('group', { name: 'What the numbers show' }), cell = grid.getByRole('button', { name: /^Hoodie Navy M:/ });
    await snap(page, 'st-grid', { grid, table: grid.getByRole('table'), cell, what, search: grid.getByLabel('Search stock'), views: page.getByRole('tablist', { name: 'Layout' }) });
    await what.getByRole('button', { name: 'What is left' }).click(); await page.waitForTimeout(600); await snap(page, 'st-left', { what, table: grid.getByRole('table') }); await what.getByRole('button', { name: 'On the shelf' }).click();
    await cell.click(); await page.waitForTimeout(800); await snap(page, 'st-size', { panel: page.getByText('Short now').locator('xpath=ancestor::aside[1] | ancestor::section[1]').last(), short: page.getByText('Short now').locator('xpath=..'), correct: page.getByRole('button', { name: 'Correct the count' }), numbers: [page.getByText('Orders need', { exact: true }), page.getByText('Short now')] });
    await page.getByRole('tablist', { name: 'Layout' }).getByRole('tab', { name: 'Table' }).click(); await page.waitForSelector('.dt-row'); await page.waitForTimeout(500);
    await page.locator('.dt .chip', { hasText: 'Short for orders' }).click(); await page.waitForTimeout(500); await page.locator('.dt-row').first().click(); const dlg = page.getByRole('dialog').first(); await dlg.waitFor(); await page.waitForTimeout(800);
    await snap(page, 'st-drawer', { drawer: dlg, advice: [dlg.getByText(/what to do about the shortage/i), dlg.getByRole('region', { name: 'Shortage advice' }).getByRole('status')], reorder: dlg.locator('.callout', { hasText: 'Reorder recommendation' }).first() });
    await ctx.close();
  },
  // ---- Review supplier emails ----
  async emails(browser) {
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false });
    await signIn(page); await goto(page, '#/purchasing'); const days = page.getByRole('region', { name: 'Deliveries by day' }); await days.waitFor(); await page.waitForTimeout(1200);
    await snap(page, 'em-home', { start: page.getByRole('region', { name: 'Start here' }), draft: page.getByRole('button', { name: 'Draft the chases' }), days, emailsTab: page.getByRole('tab', { name: /Emails/ }) });
    await days.getByRole('button', { name: /AF-PO-1002/ }).click(); await page.waitForTimeout(800); const c = page.getByRole('region', { name: 'Check one delivery' });
    await snap(page, 'em-check', { card: c, yes: c.getByRole('button', { name: "Yes, it's here" }), no: c.getByRole('button', { name: 'No, chase it' }), box: days.getByRole('button', { name: /AF-PO-1002/ }) });
    await c.getByRole('button', { name: "Yes, it's here" }).click(); await page.getByRole('dialog').waitFor(); await page.waitForTimeout(600); await snap(page, 'em-here', { dialog: page.getByRole('dialog') }); await page.keyboard.press('Escape');
    await goto(page, '#/purchasing/emails'); const panel = page.locator('.panel', { hasText: 'Outgoing emails waiting for you' }).first(); await panel.waitFor(); await page.waitForTimeout(700);
    await snap(page, 'em-queue', { panel, badge: page.getByText('PENDING REVIEW'), approve: page.getByRole('button', { name: 'Approve & send' }), cancel: page.getByRole('button', { name: 'Cancel' }).first(), to: page.getByText(/To nobody/), emailsTab: page.getByRole('tab', { name: /Emails/ }) });
    await ctx.close();
  },
  // ---- Book a delivery in ----
  async goodsin(browser) {
    const { page, ctx } = await newPage(browser, { role: 'warehouse', dsf: 2, focusDefault: false });
    await signIn(page); await goto(page, '#/goods-in'); const list = page.getByRole('region', { name: 'Choose a delivery' }); await list.getByRole('button', { name: /AF-PO-1002/ }).waitFor(); await page.waitForTimeout(900);
    await snap(page, 'gi-start', { list, scan: list.getByLabel('PO number'), pick: list.getByRole('button', { name: /AF-PO-1002/ }) });
    await list.getByRole('button', { name: /AF-PO-1002/ }).click(); await page.waitForTimeout(900); const c = page.getByRole('region', { name: 'Count the delivery' }), size = (n) => c.getByRole('button', { name: new RegExp('^M, SKU-' + n + '-M:') });
    const group = c.getByRole('group', { name: /Polo shirt/ });
    await snap(page, 'gi-count', { count: c, group, size: size(1), all: c.getByRole('button', { name: 'Everything is here' }) });
    await size(1).click(); await page.waitForTimeout(300); await size(2).click(); await c.getByRole('button', { name: /^One fewer M, SKU-2-M/ }).click(); await c.getByRole('button', { name: /^One fewer M, SKU-2-M/ }).click(); await page.waitForTimeout(700);
    await snap(page, 'gi-short', { count: c, group, minus: c.getByRole('button', { name: /^One fewer M, SKU-2-M/ }), plus: c.getByRole('button', { name: /^One more M, SKU-2-M/ }), book: c.getByRole('button', { name: /Book (it )?in/ }).last() });
    const more = c.getByText(/Delivery note, batches, photos and notes/); await more.click(); await page.waitForTimeout(500); await c.getByRole('button', { name: /Book (it )?in/ }).last().scrollIntoViewIfNeeded(); await page.waitForTimeout(400);
    await snap(page, 'gi-extra', { more: more.locator('xpath=ancestor::details[1]'), book: c.getByRole('button', { name: /Book (it )?in/ }).last() });
    await ctx.close();
  },
  // ---- Artwork, proofs and job packs ----
  async artwork(browser) {
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false });
    await signIn(page); await goto(page, '#/artwork'); const one = page.getByRole('region', { name: 'Check this design' }), all = page.getByRole('region', { name: 'All designs' }); await one.waitFor(); await page.waitForTimeout(1200);
    await snap(page, 'ds-page', { all, one, yes: one.getByRole('button', { name: 'Yes, approve it' }), show: one.getByRole('button', { name: 'Customer needs to see it' }), wrong: one.getByRole('button', { name: 'Something is wrong with it' }), kinds: all.getByRole('group', { name: 'How it is made' }) });
    await one.getByRole('button', { name: 'Yes, approve it' }).click(); await page.getByRole('button', { name: 'Undo' }).waitFor(); await page.waitForTimeout(400); await snap(page, 'ds-undo', { undo: page.getByRole('button', { name: 'Undo' }), toast: page.getByText(/Approved for 1 order/) }, { quick: true });
    await all.getByRole('button', { name: /^Embroidery, Left Chest/ }).click(); await page.waitForTimeout(900); await snap(page, 'ds-emb', { one, buttons: { all: one.getByRole('button') } });
    const more = page.getByRole('region', { name: 'More in Designs' }); await more.evaluate((e) => e.scrollIntoView({ block: 'center' })); await page.waitForTimeout(600); await snap(page, 'ds-more', { more, proofs: more.getByRole('button', { name: 'Customer proofs' }), packs: more.getByRole('button', { name: 'Job packs' }) });
    await ctx.close();
  },
  // ---- Quality checks and rework ----
  async quality(browser) {
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false });
    await signIn(page); await goto(page, '#/quality'); await page.waitForSelector('.dt-row'); await page.waitForTimeout(600);
    await snap(page, 'qa-list', { table: page.locator('.dt').first(), tabs: page.getByRole('tab', { name: /Checklist/ }).locator('xpath=..'), record: page.getByRole('button', { name: 'Record check' }).first(), row: page.locator('.dt-row').first() });
    await page.getByRole('button', { name: 'Record check' }).first().click(); await page.getByRole('dialog').waitFor(); await page.waitForTimeout(700);
    await snap(page, 'qa-record', { dialog: page.getByRole('dialog').first() });
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await page.getByRole('tab', { name: /Checklist/ }).click(); await page.waitForTimeout(600);
    await snap(page, 'qa-checklist', { panel: page.locator('.panel', { hasText: 'What gets checked' }).first(), notice: page.locator('.callout', { hasText: 'Not confirmed yet' }).first(), items: page.locator('.panel', { hasText: 'What gets checked' }).first() });
    await page.getByRole('tab', { name: /Rework/ }).click(); await page.waitForTimeout(600);
    await snap(page, 'qa-rework', { table: page.locator('.dt').first(), row: page.locator('.dt-row').first(), tabs: page.getByRole('tab', { name: /Checklist/ }).locator('xpath=..') });
    await ctx.close();
  },
  // ---- Exceptions ----
  async exceptions(browser) {
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false });
    await signIn(page); await goto(page, '#/exceptions'); const list = page.getByRole('region', { name: 'Things to sort out' }), one = page.getByRole('region', { name: 'Sort this one' }); await one.waitFor(); await page.waitForTimeout(1200);
    await snap(page, 'ex-list', { list, one, fix: one.getByText('Suggested fix').locator('xpath=..'), go: one.getByRole('button').first(), raise: page.getByRole('button', { name: 'Raise an issue' }), every: page.getByRole('button', { name: 'See every issue' }), brief: page.getByText(/open issues, but only/) });
    await list.getByRole('button', { name: /^Designs not checked/ }).click(); await page.waitForTimeout(800); await snap(page, 'ex-group', { row: list.getByRole('button', { name: /^Designs not checked/ }), one, fix: one.getByText('Suggested fix').locator('xpath=..'), go: one.getByRole('button', { name: 'Check the designs' }) });
    await list.getByRole('button', { name: /^Order 700101 is at risk/ }).click(); await page.waitForTimeout(400); await one.getByRole('button', { name: /^Open issue/ }).first().click(); const dlg = page.getByRole('dialog').first(); await dlg.waitFor(); await page.waitForTimeout(800);
    await snap(page, 'ex-drawer', { drawer: dlg, actions: [dlg.getByRole('button', { name: /Take it/ }), dlg.getByRole('button', { name: 'Write off' })] });
    await page.keyboard.press('Escape'); await page.waitForTimeout(300); await page.getByRole('button', { name: 'Raise an issue' }).click(); await page.getByRole('dialog').waitFor(); await page.waitForTimeout(700); await snap(page, 'ex-raise', { dialog: page.getByRole('dialog').first() });
    await ctx.close();
  },

  // ---- Order rules ----
  async rules(browser) {
    const T0 = '2026-11-21T09:25:00Z';
    const dr = (n, o) => ({ order_id: o.id ?? 'o-' + n, order_ref: '#' + n, customer_name: o.c, due_date: '2026-11-30T00:00:00Z', outcome: o.out, rule_name: o.out === 'no_rule_matched' ? null : 'More than 20 decorations', would_scope: o.out === 'no_rule_matched' ? null : 'third_party', would_producer_id: o.out === 'no_rule_matched' ? null : 'p1', would_producer_name: o.out === 'no_rule_matched' ? null : 'DPS', current_scope: o.cur ?? 'unclassified', current_source: o.src ?? 'none', detail: o.detail ?? null, evaluated_at: T0, decoration_count: o.dec });
    const views = {
      ui_routing_decisions: [dr(700101, { id: 'o-1', c: 'Acme Ltd', out: 'would_change', dec: 42, detail: '42 decorations (more than 20)' }), dr(700102, { id: 'o-2', c: 'Beta Co', out: 'protected', dec: 30, detail: 'This order has already been dispatched, so it is never moved. 30 decorations (more than 20)' }), dr(700201, { c: 'Gamma Ltd', out: 'already_matches', dec: 25, cur: 'third_party', src: 'deco_flag' }), dr(700202, { c: 'Delta Ltd', out: 'no_rule_matched', dec: 4 })],
      ui_routing_rules: [{ id: 'r1', position: 10, name: 'More than 20 decorations', kind: 'decorations_over', params: { n: 20 }, outcome_scope: 'third_party', producer_id: 'p1', producer_name: 'DPS', is_active: true, created_at: T0, created_by: 'seed', mode: 'shadow' }],
      ui_tag_rules: [{ id: 't1', tag_code: 'person_packing', tag_label: 'Requires person packing', name: 'Names in the "Uniform For" field', kind: 'custom_field_filled', params: { field: 'Uniform For' }, is_active: true, created_at: T0, created_by: 'seed' }],
      ui_order_tags: [{ order_id: 'o-1', order_ref: '#700101', tag_code: 'person_packing', label: 'Requires person packing', quantity: 14, evidence: '14 name(s) in "Uniform For"', set_at: T0 }],
    };
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false, views });
    await signIn(page); await goto(page, '#/rules'); await page.waitForSelector('.dt-row'); await page.waitForTimeout(800);
    const panel = (t) => page.locator('.panel', { hasText: t }).first();
    await snap(page, 'ru-page', { heading: page.locator('.page-head').first(), shadow: page.getByText(/Shadow mode/).first().locator('xpath=ancestor-or-self::*[contains(@class,"callout")][1]'), decisions: panel('Orders: what would happen'), table: page.locator('.dt').first() });
    await panel('Routing rules').evaluate((e) => e.scrollIntoView({ block: 'start' })); await page.waitForTimeout(500);
    await snap(page, 'ru-rules', { rules: panel('Routing rules'), add: page.getByRole('button', { name: 'Add a routing rule' }), tags: panel('Tags'), addtag: page.getByRole('button', { name: 'Add a tag rule' }) });
    await page.getByRole('button', { name: 'Add a routing rule' }).click(); const dlg = page.getByRole('dialog').first(); await dlg.waitFor(); await page.waitForTimeout(700);
    await snap(page, 'ru-add', { dialog: dlg, reason: dlg.getByText(/Why\? \(recorded/) });
    await ctx.close();
  },
  // ---- Suppliers ----
  async suppliers(browser) {
    const sc = (id, o) => ({ id, code: id.toUpperCase(), name: o.name, contact_name: o.contact ?? null, email: o.email ?? null, phone: null, address: null, website: null, account_number: o.acc ?? null, payment_terms: null, lead_time_days: o.lead ?? 3, min_order_value: o.min ?? null, currency: 'GBP', order_method: o.method ?? 'email', order_method_notes: o.notes ?? null, notes: null, can_deliver_to_producer: false, is_active: o.active ?? true, updated_at: '2026-11-20T10:00:00Z', catalogue_items: o.items ?? 0 });
    const so = (id, sup, o) => ({ id, supplier_id: sup, name: o.name, cost: o.cost, free_over: o.free ?? null, lead_time_days: o.lead ?? null, cut_off_time: o.cut ?? null, is_default: !!o.def, is_active: o.active ?? true, notes: null, updated_at: '2026-11-20T10:00:00Z' });
    const views = { ui_supplier_cards: [sc('ral', { name: 'Ralawise', contact: 'Sam', email: 'orders@ralawise.test', method: 'api', items: 120, min: 150, acc: 'AC100' }), sc('orn', { name: 'ORN Workwear', method: 'api', items: 0 }), sc('btc', { name: 'BTC activewear', items: 3 }), sc('old', { name: 'Old Supplier', active: false })],
      ui_supplier_shipping: [so('o1', 'ral', { name: 'Standard', cost: 6.95, free: 150, lead: 3, cut: '14:30', def: true }), so('o2', 'ral', { name: 'Next day', cost: 9.95, lead: 1, cut: '12:00' })] };
    const offer = (id, sid, supplier, item_code, cost, o = {}) => ({ id, supplier_id: sid, supplier, item_code, cost, is_preferred: true, updated_at: '2026-12-01T00:00:00Z', product_name: null, title: null, min_qty: 1, stock_available: null, supplier_sku: null, ...o });
    const inf = (sku, style, product_name, garment_type, colour, size, o = {}) => ({ sku, style, product_name, garment_type, brand: null, colour, size, is_hidden: false, is_own: false, on_orders: 0, order_count: 0, ...o });
    const want = (sku, size, qty) => ({ sku, style: 'ZZ596', product_name: 'Harbour polo', colour: 'Navy', size, qty_needed: qty, order_count: 1, order_refs: ['#700101'], usual_supplier: null });
    const range = [['YY101', 'Quay hoodie', 'Sweatshirts & hoodies', 'Red', 'RD', 9.5], ['YY101', 'Quay hoodie', 'Sweatshirts & hoodies', 'Black', 'BK', 9.5], ['TT200', 'Jetty T-shirt', 'T-shirts', 'Royal', 'RO', 2.4], ['TT200', 'Jetty T-shirt', 'T-shirts', 'White', 'WH', 2.1], ['JJ310', 'Pier softshell jacket', 'Jackets', 'Black', 'BK', 21]].flatMap(([st, n, g, c, cc, cost]) => ['Small', 'Medium', 'Large', 'X Large'].map((z, i) => ({ sku: st + cc + 'SMLX'[i], st, n, g, c, z, cost })));
    views.ui_catalogue = [offer('1', 'ral', 'Ralawise', 'ZZ596NYS', 5.95), offer('2', 'ral', 'Ralawise', 'ZZ596NYL', 5.95), ...range.flatMap((r, i) => [offer('r' + i, 'ral', 'Ralawise', r.sku, r.cost), offer('b' + i, 'btc', 'BTC activewear', r.sku, +(r.cost * (r.st === 'YY101' ? 0.92 : 1.08)).toFixed(2), { is_preferred: false })])];
    views.ui_catalogue_items = [inf('ZZ596NYS', 'ZZ596', 'Harbour polo', 'Polos', 'Navy', 'Small'), inf('ZZ596NYL', 'ZZ596', 'Harbour polo', 'Polos', 'Navy', 'Large'), inf('111111111_1', 'ZZ596', 'Harbour polo', null, 'Navy', 'Small', { on_orders: 48, order_count: 1 }), inf('111111111_2', 'ZZ596', 'Harbour polo', null, 'Navy', 'Large', { on_orders: 20, order_count: 1 }), ...range.map((r) => inf(r.sku, r.st, r.n, r.g, r.c, r.z))];
    views.ui_items_to_set_up = [want('111111111_1', 'Small', 48), want('111111111_2', 'Large', 20)];
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false, views });
    await signIn(page); await goto(page, '#/suppliers'); await page.getByRole('button', { name: 'Supplier Ralawise' }).waitFor(); await page.waitForTimeout(700);
    const card = (n) => page.getByRole('button', { name: 'Supplier ' + n });
    await snap(page, 'su-list', { heading: page.locator('.page-head').first(), cards: { all: page.getByRole('button', { name: /^Supplier / }) }, ready: page.getByRole('region', { name: 'Ready to order from' }), needs: page.getByRole('region', { name: 'Needs something first' }), side: page.getByRole('complementary', { name: 'Chosen supplier' }), add: page.getByRole('button', { name: 'Add a supplier' }) });
    await card('Ralawise').click(); const side = page.getByRole('complementary', { name: 'Chosen supplier' }); await side.waitFor(); await page.waitForTimeout(700);
    await snap(page, 'su-card', { side, edit: side.getByRole('button', { name: 'Edit their card' }), ral: card('Ralawise') });
    await page.getByRole('button', { name: 'Add a supplier' }).click(); await page.getByRole('dialog').first().waitFor(); await page.waitForTimeout(700);
    await snap(page, 'su-add', { dialog: page.getByRole('dialog').first() });
    await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'detached' }); await goto(page, '#/catalogue'); await page.getByRole('searchbox', { name: 'Search the catalogue' }).waitFor(); await page.waitForTimeout(1000);
    await snap(page, 'ca-page', { search: page.getByRole('searchbox', { name: 'Search the catalogue' }), card: page.getByRole('article').first(), match: page.getByRole('tab', { name: /Match items/ }), prices: page.getByRole('tab', { name: 'Price files' }), tabs: page.getByRole('tablist', { name: 'Catalogue section' }) });
    await page.getByRole('button', { name: 'Open Quay hoodie' }).click(); await page.waitForTimeout(1000); await snap(page, 'ca-product', { sizes: page.locator('.panel', { hasText: 'Colours and sizes' }).first(), offers: page.locator('.panel', { hasText: 'Add or change a supplier' }).last() });
    await goto(page, '#/catalogue/match'); await page.waitForTimeout(1200); await snap(page, 'ca-match', { main: page.locator('main').first() });
    await ctx.close();
  },
  // ---- Stock-takes ----
  async stocktake(browser) {
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false });
    await signIn(page); await goto(page, '#/stocktake'); await page.waitForSelector('.dt-row'); await page.waitForTimeout(700);
    await snap(page, 'stk-list', { heading: page.locator('.page-head').first(), kpis: { all: page.locator('.kpi') }, table: page.locator('.dt').first(), nw: page.getByRole('button', { name: 'New stock-take' }), chips: page.locator('.dt .chip').first().locator('xpath=..') });
    await page.getByRole('button', { name: 'New stock-take' }).click(); await page.getByRole('dialog').first().waitFor(); await page.waitForTimeout(700);
    await snap(page, 'stk-new', { dialog: page.getByRole('dialog').first() });
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await page.locator('.dt-row', { hasText: 'Valuables' }).click(); const dlg = page.getByRole('dialog').first(); await dlg.waitFor(); await page.waitForTimeout(900);
    await snap(page, 'stk-detail', { drawer: dlg, top: dlg.locator('div').first() });
    await ctx.close();
  },
  // ---- Scanning ----
  async scan(browser) {
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false });
    await signIn(page); await goto(page, '#/warehouse/list'); await page.waitForSelector('.dt-row'); await page.waitForTimeout(600);
    await page.getByRole('button', { name: 'Scan' }).first().click(); await page.waitForTimeout(900);
    await snap(page, 'sc-open', { dialog: page.getByRole('dialog').first(), scanbtn: page.getByRole('button', { name: 'Scan' }).first(), camera: page.getByRole('button', { name: 'Scan with the camera' }), box: page.getByLabel('Scan or type a code') });
    await page.getByLabel('Scan or type a code').fill('WIP-01'); await page.waitForTimeout(400);
    await snap(page, 'sc-typed', { dialog: page.getByRole('dialog').first(), box: page.getByLabel('Scan or type a code'), go: page.getByRole('button', { name: 'Go', exact: true }) });
    await ctx.close();
  },

  // ---- Waste and loss ----
  async waste(browser) {
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false });
    await signIn(page); await goto(page, '#/waste'); await page.waitForSelector('.kpi, .panel'); await page.waitForTimeout(900);
    const panel = (t) => page.locator('.panel', { hasText: t }).first();
    await snap(page, 'wa-over', { heading: page.locator('.page-head').first(), buttons: [page.getByRole('button', { name: 'Check for waste' }), page.getByRole('button', { name: 'Record waste' })], record: page.getByRole('button', { name: 'Record waste' }), check: page.getByRole('button', { name: 'Check for waste' }), numbers: page.getByText('Last 30 days').locator('xpath=../..'), net: page.getByText('Net loss (30 days)').locator('xpath=..'), weeks: panel('Cost by week'), approve: page.getByText('Waiting for approval').locator('xpath=..'), suggested: page.getByText('Suggested by the system').locator('xpath=..') });
    await panel('Cost by week').evaluate((e) => e.scrollIntoView({ block: 'start' })); await page.waitForTimeout(400);
    await snap(page, 'wa-breakdown', { cause: panel('By cause'), stage: panel('By stage'), fault: panel('By whose fault'), decorator: panel('By decorator'), order: panel('By customer order'), operator: panel('By operator') });
    await page.evaluate(() => window.scrollTo(0, 0)); await page.getByRole('tab', { name: /Records/ }).click(); await page.waitForTimeout(800);
    await snap(page, 'wa-records', { tabs: page.getByRole('tab', { name: /Records/ }).locator('xpath=..'), table: page.locator('.dt').first(), row: page.locator('.dt-row').first(), chips: page.locator('.dt .chip').first().locator('xpath=..') });
    await page.getByRole('button', { name: 'Record waste' }).click(); const dlg = page.getByRole('dialog').first(); await dlg.waitFor(); await page.waitForTimeout(800);
    await snap(page, 'wa-record', { dialog: dlg });
    await ctx.close();
  },
  // ---- Control ----
  async control(browser) {
    const { page, ctx } = await newPage(browser, { role: 'admin', dsf: 2, focusDefault: false });
    await signIn(page); await goto(page, '#/control'); await page.waitForSelector('.panel'); await page.waitForTimeout(900);
    const panel = (t) => page.locator('.panel', { hasText: t }).first();
    await snap(page, 'co-page', { heading: page.locator('.page-head').first(), master: panel('In-house production'), toggle: page.getByRole('button', { name: /Switch on/ }), last: page.getByText(/Last changed/).first(), byprocess: panel('By process'), scope: panel('Orders by scope') });
    await page.getByRole('button', { name: /Switch on/ }).click(); const dlg = page.getByRole('dialog').first(); await dlg.waitFor(); await page.waitForTimeout(800);
    await snap(page, 'co-switch', { dialog: dlg, reason: dlg.getByText(/reason|why/i).first() });
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await panel('Orders by scope').evaluate((e) => e.scrollIntoView({ block: 'start' })); await page.waitForTimeout(500);
    await snap(page, 'co-scope', { scope: panel('Orders by scope') });
    await ctx.close();
    const v = await newPage(browser, { role: 'viewer', dsf: 2, focusDefault: false });
    await signIn(v.page); await goto(v.page, '#/control'); await v.page.waitForSelector('.panel'); await v.page.waitForTimeout(800);
    await snap(v.page, 'co-viewer', { note: v.page.getByText(/Only an admin can change the switches/).locator('xpath=ancestor-or-self::*[contains(@class,"callout")][1]'), master: v.page.locator('.panel', { hasText: 'In-house production' }).first() });
    await v.ctx.close();
  },
  // ---- The update log and suggestions ----
  async updatelog(browser) {
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false });
    await signIn(page); await goto(page, '#/update-log'); await page.waitForSelector('.panel'); await page.waitForTimeout(900);
    const panel = (t) => page.locator('.panel', { hasText: t }).first();
    await snap(page, 'ul-top', { heading: page.locator('.page-head').first(), intro: page.getByText(/Every change made to ATAM_FLOW/).locator('xpath=..'), tabs: page.getByRole('tab', { name: /Suggestions/ }).locator('xpath=..'), find: panel('Find an update'), search: page.getByPlaceholder(/Search updates/), date: page.getByText(/Something broke/).locator('xpath=..') });
    await page.getByPlaceholder(/Search updates/).fill('purchasing'); await page.waitForTimeout(700);
    await snap(page, 'ul-search', { search: page.getByPlaceholder(/Search updates/), find: panel('Find an update') });
    await page.getByPlaceholder(/Search updates/).fill(''); await page.waitForTimeout(300);
    await page.getByRole('tab', { name: /Suggestions/ }).click(); await page.waitForTimeout(800);
    await snap(page, 'ul-suggest', { tabs: page.getByRole('tab', { name: /Suggestions/ }).locator('xpath=..'), main: page.locator('main').first() });
    await ctx.close();
  },
  // ---- Signing in and your role ----
  async login(browser) {
    const o = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false });
    await o.page.goto(APP); await o.page.getByLabel('Email').waitFor(); await o.page.waitForTimeout(700);
    await snap(o.page, 'lg-login', { card: o.page.getByRole('button', { name: 'Sign in' }).locator('xpath=ancestor::form[1]'), email: o.page.getByLabel('Email'), password: o.page.getByLabel('Password'), button: o.page.getByRole('button', { name: 'Sign in' }) });
    await o.page.getByLabel('Email').fill('sam@atam.test'); await o.page.getByLabel('Password').fill('secret'); await o.page.getByRole('button', { name: 'Sign in' }).click(); await o.page.locator('.sidebar').waitFor(); await o.page.waitForTimeout(900);
    await snap(o.page, 'lg-home', { role: o.page.getByText(/sam@atam.test · manager/), sidebar: o.page.locator('.sidebar'), status: o.page.locator('footer, .statusbar').last() });
    await o.ctx.close();
    const v = await newPage(browser, { role: 'viewer', dsf: 2, focusDefault: false });
    await signIn(v.page); await goto(v.page, '#/stocktake'); await v.page.waitForSelector('.dt-row'); await v.page.waitForTimeout(800);
    await snap(v.page, 'lg-viewer', { role: v.page.getByText(/sam@atam.test · viewer/), nw: v.page.getByRole('button', { name: 'New stock-take' }), heading: v.page.locator('.page-head').first() });
    await v.ctx.close();
    const a = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false });
    await signIn(a.page); await goto(a.page, '#/settings'); await a.page.waitForSelector('.panel'); await a.page.waitForTimeout(800);
    await snap(a.page, 'lg-settings', { account: a.page.locator('.panel').first(), main: a.page.locator('main').first() });
    await a.ctx.close();
  },
  // ---- Producers, rate cards ----
  async producers(browser) {
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false });
    await signIn(page); await goto(page, '#/producers/list'); await page.waitForSelector('.dt-row'); await page.waitForTimeout(800);
    await snap(page, 'pd-list', { heading: page.locator('.page-head').first(), add: page.getByRole('button', { name: 'Add producer' }), tabs: page.getByRole('tab', { name: 'Movements' }).locator('xpath=..'), table: page.locator('.dt').first(), risk: page.locator('.dt-row').first(), stock: page.getByRole('tab', { name: 'Stock held' }) });
    await page.getByRole('button', { name: 'Add producer' }).click(); await page.getByRole('dialog').first().waitFor(); await page.waitForTimeout(700);
    await snap(page, 'pd-add', { dialog: page.getByRole('dialog').first() });
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await page.locator('.dt-row', { hasText: 'Stitchworks' }).click(); const dlg = page.getByRole('dialog').first(); await dlg.waitFor(); await page.waitForTimeout(900);
    await snap(page, 'pd-detail', { drawer: dlg, perf: dlg.getByText('Performance', { exact: true }).locator('xpath=..'), risk: dlg.getByText('Risk and recovery', { exact: true }).locator('xpath=..') });
    const addRate = dlg.getByRole('button', { name: 'Add rate' }); await addRate.scrollIntoViewIfNeeded(); await page.waitForTimeout(500);
    await snap(page, 'pd-rates', { drawer: dlg, rate: dlg.getByText('Rate card', { exact: true }).locator('xpath=..'), add: addRate, notes: dlg.getByText(/No rates yet/) });
    await addRate.click(); await page.getByRole('dialog').last().waitFor(); await page.waitForTimeout(800);
    await snap(page, 'pd-rate-add', { dialog: page.getByRole('dialog').last() });
    await ctx.close();
  },
  // ---- Sending work to a producer ----
  async movement(browser) {
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false });
    await signIn(page); await goto(page, '#/producers/list'); await page.waitForSelector('.dt-row'); await page.waitForTimeout(700);
    await page.getByRole('button', { name: 'New movement' }).click(); const dlg = page.getByRole('dialog').first(); await dlg.waitFor(); await page.waitForTimeout(900);
    await snap(page, 'mv-new', { dialog: dlg });
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await page.getByRole('tab', { name: 'Movements' }).click(); await page.waitForSelector('.dt-row'); await page.waitForTimeout(700);
    await snap(page, 'mv-list', { table: page.locator('.dt').first(), row: page.locator('.dt-row').first(), tabs: page.getByRole('tab', { name: 'Movements' }).locator('xpath=..') });
    await goto(page, '#/producers/movement/TP-2026-00007'); const d2 = page.getByRole('dialog').first(); await d2.waitFor(); await page.waitForTimeout(1200);
    await snap(page, 'mv-drawer', { drawer: d2, progress: d2.getByText('Progress', { exact: true }).locator('xpath=..'), buttons: d2.getByRole('button', { name: 'Generate labels' }) });
    await ctx.close();
  },
  // ---- Direct dispatch and discrepancies ----
  async discrepancy(browser) {
    const direct = { ...F.movements[0], movement_id: 'mv9', movement_code: 'TP-2026-00009', movement_type: 'direct_dispatch_to_customer', status: 'in_production', order_refs: ['#700104'], units_sent: 40, units_expected_back: 0, units_outstanding: 40 };
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false, views: { ui_tp_movements: [direct, ...F.movements] } });
    await signIn(page); await goto(page, '#/producers/movement/TP-2026-00009'); const d = page.getByRole('dialog').first(); await d.waitFor(); await page.waitForTimeout(1200);
    await snap(page, 'dd-direct', { drawer: d, btn: d.getByRole('button', { name: 'Producer shipped to customer' }), top: d.locator('div').first() });
    await d.getByRole('button', { name: 'Producer shipped to customer' }).click(); await page.getByRole('dialog').last().waitFor(); await page.waitForTimeout(900);
    await snap(page, 'dd-direct-dlg', { dialog: page.getByRole('dialog').last() });
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await goto(page, '#/producers/list'); await page.waitForSelector('.dt-row'); await page.waitForTimeout(500);
    await page.getByRole('tab', { name: /Discrepancies/ }).click(); await page.getByText('Open producer discrepancies').waitFor(); await page.waitForTimeout(800);
    await snap(page, 'dd-list', { panel: page.locator('.panel', { hasText: 'Open producer discrepancies' }).first(), resolve: page.getByRole('button', { name: 'Resolve…' }).first(), open: page.getByRole('link', { name: 'Open' }).first(), tabs: page.getByRole('tab', { name: /Discrepancies/ }).locator('xpath=..') });
    await page.getByRole('button', { name: 'Resolve…' }).first().click(); await page.getByRole('dialog').first().waitFor(); await page.waitForTimeout(800);
    await snap(page, 'dd-resolve', { dialog: page.getByRole('dialog').first() });
    await ctx.close();
  },
  // ---- The decorator portal ----
  // ---- Getting a job into production: release, plan, assign, floor ----
  async jobs(browser) {
    const OPS = [{ id: 'op1', name: 'Gill Pick', is_active: true, notes: null, history_name: 'Gill Pick' }, { id: 'op2', name: 'Sam Trew', is_active: true, notes: null, history_name: 'Sam Trew' }, { id: 'op3', name: 'Beth Harman', is_active: true, notes: null, history_name: null }];
    const waiting = F.orders.find((o) => o.order_status === 'awaiting_stock');
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false, views: { ui_operators: OPS, ui_scope_switches: [] } });
    await ctx.addInitScript(() => { try { localStorage.setItem('atamflow.newyear', 'off'); } catch { /* none */ } });
    await signIn(page);
    await goto(page, '#/orders/' + waiting.order_ref.replace('#', '')); const rb = page.getByRole('button', { name: /Release to production/ }); await rb.waitFor(); await rb.evaluate((e) => e.scrollIntoView({ block: 'center' })); await page.waitForTimeout(900);
    await snap(page, 'pj-release', { release: rb, more: [page.getByRole('button', { name: 'Order details' }), page.getByRole('button', { name: 'Print labels' })] });
    await page.getByRole('button', { name: /Release to production/ }).click(); const rd = page.getByRole('dialog', { name: /Release to production/ }); await rd.waitFor(); await page.waitForTimeout(700);
    await snap(page, 'pj-release-dlg', { dialog: rd, reason: rd.locator('textarea'), go: rd.getByRole('button', { name: 'Release' }) });
    await page.keyboard.press('Escape');
    await goto(page, '#/crew'); await page.waitForTimeout(1200);
    await snap(page, 'pj-crew', { heading: page.locator('.page-head').first(), give: page.getByRole('button', { name: /Give out all/ }), suggest: page.getByRole('button', { name: /Suggest for all/ }), workers: page.locator('.panel', { hasText: 'Workers today' }).first(), open: page.locator('.panel', { hasText: 'Jobs nobody has yet' }).first() });
    await page.getByRole('button', { name: /Suggest for all/ }).click(); await page.waitForSelector('text=Suggested for the day'); await page.waitForTimeout(900);
    await snap(page, 'pj-suggest', { panel: page.locator('.panel', { hasText: 'Suggested for the day' }).first(), apply: page.getByRole('button', { name: 'Assign the ticked suggestions' }), why: page.locator('.panel', { hasText: 'Suggested for the day' }).getByText(/Expert at/).first() });
    await page.getByRole('button', { name: 'Close', exact: true }).click(); await page.waitForTimeout(400);
    await page.locator('.panel', { hasText: 'Jobs nobody has yet' }).first().getByRole('button').first().click(); const ad = page.getByRole('dialog').first(); await ad.waitFor(); await page.waitForTimeout(1000);
    await snap(page, 'pj-assign', { dialog: ad, first: ad.locator('.panel').first(), people: ad.locator('.stack').nth(1), machine: ad.getByText('Run it on').locator('xpath=..') });
    await ctx.close();
  },
  // ---- Making today and My machine ----
  async making(browser) {
    const V = workshop(), { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false, morning: true, views: V }), reg = (n) => page.getByRole('region', { name: n }), lane = (c) => page.getByTestId('lane-' + c);
    await signIn(page); await goto(page, '#/production'); await reg('Machines').waitFor(); await page.waitForTimeout(1000);
    await snap(page, 'mk-today', { hero: reg('Do this first'), machines: reg('Machines'), job: lane('HAPPY').locator('.mk-block').first(), plan: page.getByRole('button', { name: 'Use this plan' }), who: lane('HAPPY').locator('.mk-name button'), board: page.getByRole('button', { name: 'See the full board' }), nothing: reg('Nothing to make'), stuck: reg('Can’t start yet') });
    await lane('HAPPY').locator('.mk-block').nth(1).click(); await page.waitForTimeout(600);
    await snap(page, 'mk-job', { machines: reg('Machines'), picked: page.getByLabel('Chosen job'), move: page.getByRole('button', { name: /^Move, / }).first() });
    await page.getByRole('button', { name: /^Move, / }).first().click(); await page.waitForTimeout(700);
    await snap(page, 'mk-moved', { hero: reg('Do this first'), plan: page.getByRole('button', { name: 'Use this plan' }), back: page.getByRole('button', { name: 'Put it back' }), machines: reg('Machines') });
    await page.getByRole('button', { name: 'Put it back' }).click(); await lane('HAPPY').locator('.mk-name button').click(); await page.getByRole('dialog').waitFor(); await page.waitForTimeout(700);
    await snap(page, 'mk-who', { dialog: page.getByRole('dialog') }); await page.keyboard.press('Escape');
    await goto(page, '#/floor'); const job = reg('Current job'); await job.waitFor(); await page.waitForTimeout(1000);
    await snap(page, 'mm-start', { job, start: job.getByRole('button', { name: 'Start this job' }), picture: job.locator('.mk-stage'), machines: page.getByRole('group', { name: 'Which machine' }) });
    await ctx.close();
    const run = async (made) => { const V2 = workshop(made), n = await newPage(browser, { role: 'production', dsf: 2, focusDefault: false, morning: true, views: V2 }); await signIn(n.page); await goto(n.page, '#/floor'); const j = n.page.getByRole('region', { name: 'Current job' }); await j.waitFor(); await n.page.waitForTimeout(1000); return { ...n, j, V2 }; };
    { const { page: p, ctx: c, j, V2 } = await run(0); await snap(p, 'mm-run', { job: j, load: j.locator('.mk-big'), pips: j.locator('.mk-pips'), wrong: j.getByRole('button', { name: 'Something’s wrong' }) });
      V2.ui_job_time[0].units_done = 6; await j.locator('.mk-big').click(); await p.getByText('6 made, 12 to go').waitFor(); await p.waitForTimeout(900); await snap(p, 'mm-counted', { job: j, back: j.getByRole('button', { name: 'Take the last count back' }), wrong: j.getByRole('button', { name: 'Something’s wrong' }), load: j.locator('.mk-big') });
      await j.getByRole('button', { name: 'Something’s wrong' }).click(); await p.waitForTimeout(500); await snap(p, 'mm-wrong', { job: j, choices: j.locator('.mk-acts') }); await c.close(); }
    { const { page: p, ctx: c, j } = await run(12); await snap(p, 'mm-last', { job: j, finish: j.locator('.mk-big') }); await c.close(); }
    const off = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false, morning: true, views: { ...workshop(), ui_scope_switches: SW, ui_production_queue: [], ui_job_time: [] } }); await signIn(off.page); await goto(off.page, '#/production'); await off.page.getByText('In-house production is switched off').first().waitFor(); await off.page.waitForTimeout(900);
    await snap(off.page, 'mk-off', { hero: off.page.getByRole('region', { name: 'Do this first' }), control: off.page.getByRole('button', { name: 'Open Control' }) }); await off.ctx.close();
  },
  // ---- Pack and send ----
  async sending(browser) {
    const { page, ctx } = await newPage(browser, { role: 'warehouse', dsf: 2, focusDefault: false, morning: true, views: workshop() }), reg = (n) => page.getByRole('region', { name: n });
    await signIn(page); await goto(page, '#/dispatch'); const pack = reg('Pack this order'); await pack.waitFor(); await page.waitForTimeout(1000);
    await snap(page, 'ps-home', { orders: reg('Orders to send'), ready: page.getByTestId('send-ready'), pack, tiles: pack.locator('.mk-tiles'), tile: pack.locator('.mk-tiles button').first(), go: pack.locator('.mk-go'), list: page.getByRole('button', { name: 'See them in a list' }) });
    for (const t of await pack.locator('.mk-tiles button').all()) await t.click(); await pack.getByRole('button', { name: 'One parcel more' }).click(); await page.waitForTimeout(700);
    await snap(page, 'ps-ticked', { pack, tiles: pack.locator('.mk-tiles'), parcels: pack.getByRole('group', { name: 'Number of parcels' }), go: pack.locator('.mk-go') });
    await page.getByTestId('send-blocked').getByRole('button').first().click(); await page.waitForTimeout(900);
    await snap(page, 'ps-blocked', { pack: reg('Pack this order'), why: reg('Pack this order').locator('.mk-why'), row: page.getByTestId('send-blocked').getByRole('button').first() });
    await reg('Waiting to leave').evaluate((e) => e.scrollIntoView({ block: 'center' })); await page.waitForTimeout(700);
    await snap(page, 'ps-leave', { leave: reg('Waiting to leave'), courier: page.getByRole('button', { name: 'Courier has them' }), scan: page.getByRole('button', { name: 'Hand over (scan)' }) });
    await goto(page, '#/dispatch/list'); await page.waitForSelector('.dt-row'); await page.waitForTimeout(800); await snap(page, 'ps-list', { table: page.locator('.dt').first(), heading: page.locator('.page-head').first() });
    await ctx.close();
  },
  // ---- Bins ----
  async bins(browser) {
    const { page, ctx } = await newPage(browser, { shelf: true, role: 'warehouse', dsf: 2, focusDefault: false, morning: true, views: workshop() }), reg = (n) => page.getByRole('region', { name: n });
    await signIn(page); await goto(page, '#/warehouse'); const bin = reg('This bin'); await bin.waitFor(); await page.waitForTimeout(1000); const racks = page.locator('.mk-bins > div').first();
    await snap(page, 'bn-home', { racks, bin, find: page.locator('.mk-find'), create: page.getByRole('button', { name: 'Create bins' }), used: page.locator('.mk-rack button').first() });
    await page.getByLabel('Find an order').fill('204'); await page.waitForTimeout(700); await snap(page, 'bn-find', { racks, find: page.locator('.mk-find'), hit: page.locator('.mk-rack .hit').first(), bin });
    await page.locator('.mk-rack .hit').first().click(); await page.waitForTimeout(600);   // open it first: straight from a search, Move it shows another bin's panel
    await bin.getByRole('button', { name: 'Move it' }).click(); await page.waitForTimeout(700); await snap(page, 'bn-move', { racks, bin, here: page.locator('.mk-rack .here').nth(1), cancel: bin.getByRole('button', { name: 'Cancel' }) }); await bin.getByRole('button', { name: 'Cancel' }).click();
    await reg('Orders with no bin').evaluate((e) => e.scrollIntoView({ block: 'end' })); await page.waitForTimeout(600); await snap(page, 'bn-none', { none: reg('Orders with no bin'), put: reg('Orders with no bin').getByRole('button', { name: 'Put away' }).first() });
    await reg('Orders with no bin').getByRole('button', { name: 'Put away' }).first().click(); await page.getByRole('dialog').waitFor(); await page.waitForTimeout(900); await snap(page, 'bn-put', { dialog: page.getByRole('dialog') });
    await ctx.close();
  },
  // ---- With decorators ----
  async decorators(browser) {
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false, morning: true, views: workshop() }), reg = (n) => page.getByRole('region', { name: n });
    await signIn(page); await goto(page, '#/producers'); const one = reg('Orders for Stitchworks Embroidery'); await one.waitFor(); await page.waitForTimeout(1000); const send = one.getByRole('button', { name: /^Send/ }).first();
    await snap(page, 'wd-home', { hero: reg('Most urgent'), orders: one, bars: { all: one.locator('.mk-db') }, bar: one.locator('.mk-db').nth(1), send, actions: { all: one.locator('.mk-dr > button:last-child') }, lists: page.getByRole('button', { name: 'Decorators and consignments' }), fresh: page.getByRole('button', { name: 'New consignment' }) });
    await send.click(); await page.getByRole('dialog').waitFor(); await page.waitForTimeout(1000); await snap(page, 'wd-send', { dialog: page.getByRole('dialog'), create: page.getByRole('button', { name: /Create consignment/ }) });
    await ctx.close();
  },
  // ---- Switching supplier when raising a purchase order ----
  async poswitch(browser) {
    const CAT = [
      { id: 'c1', supplier_id: 'sp1', supplier: 'Ralawise', item_code: 'JH-NAVY-M', cost: 4.25, is_preferred: true, updated_at: '2026-12-10T00:00:00Z', product_name: 'Polo', title: null, min_qty: null, stock_available: 500, supplier_sku: null },
      { id: 'c2', supplier_id: 'sp2', supplier: 'Portwest Clothing Ltd', item_code: 'JH-NAVY-M', cost: 3.8, is_preferred: false, updated_at: '2026-12-10T00:00:00Z', product_name: 'Polo', title: null, min_qty: null, stock_available: 400, supplier_sku: null },
      { id: 'c3', supplier_id: 'sp2', supplier: 'Portwest Clothing Ltd', item_code: 'PW-JKT-L', cost: 22, is_preferred: true, updated_at: '2026-12-10T00:00:00Z', product_name: 'Jacket', title: null, min_qty: null, stock_available: 120, supplier_sku: null },
      { id: 'c4', supplier_id: 'sp1', supplier: 'Ralawise', item_code: 'PW-JKT-L', cost: 20.5, is_preferred: false, updated_at: '2026-12-10T00:00:00Z', product_name: 'Jacket', title: null, min_qty: null, stock_available: 3, supplier_sku: null }];
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, views: { ui_catalogue: CAT } });
    await ctx.addInitScript(() => { try { localStorage.setItem('atamflow.newyear', 'off'); } catch { /* none */ } });
    await signIn(page); await goto(page, '#/purchasing'); await page.getByRole('region', { name: 'What still needs buying' }).waitFor(); await page.waitForTimeout(500);
    await page.getByRole('button', { name: 'Create PO' }).click(); const dlg = page.getByRole('dialog'); await dlg.waitFor(); await page.waitForTimeout(900);
    const groups = () => page.locator('section[aria-label^="Purchase order to"]');
    await snap(page, 'sw-whole', { dialog: dlg, whole: dlg.getByText(/Buy this whole order from one supplier/).locator('xpath=..') });
    await snap(page, 'sw-dialog', { dialog: dlg, callout: page.getByTestId('po-suggestions'), groups: { all: groups() }, button: page.getByRole('button', { name: /Switch these/ }) });
    const sel = page.getByLabel('Buy JH-NAVY-M from').first();
    await sel.scrollIntoViewIfNeeded(); await page.waitForTimeout(500);
    await snap(page, 'sw-line', { select: sel, row: sel.locator('xpath=ancestor::tr'), note: page.getByText(/Cheaper at/).first(), warn: page.getByText(/low stock|has only/).first() });
    await sel.selectOption({ label: 'Portwest Clothing Ltd £3.80 (cheapest)' }).catch(async () => { const o = await sel.locator('option').allTextContents(); const t = o.find((x) => /Portwest/.test(x)); await sel.selectOption({ label: t }); });
    await page.waitForTimeout(900);
    await snap(page, 'sw-split', { dialog: dlg, groups: { all: groups() }, first: groups().first() });
    await page.getByRole('button', { name: 'Raise purchase orders' }).scrollIntoViewIfNeeded().catch(() => {}); await page.waitForTimeout(500);
    await snap(page, 'sw-raise', { raise: page.getByRole('button', { name: /Raise (\d+ )?purchase order/ }), groups: { all: groups() } });
    await ctx.close();
  },
  async portal(browser) {
    const o = await newPortal(browser, { signedOut: true, viewport: { width: 1440, height: 900 } });
    await o.page.goto(PORTAL_APP); await o.page.getByRole('heading', { name: 'Sign in' }).waitFor(); await o.page.waitForTimeout(700);
    await snap(o.page, 'pt-login', { card: o.page.getByRole('heading', { name: 'Sign in' }).locator('xpath=..'), nopw: o.page.getByText('There is no password to remember'), email: o.page.getByLabel('Email'), button: o.page.getByRole('button', { name: 'Email me a sign-in link' }) });
    await o.page.getByLabel('Email').fill('sam@stitchers.test'); await o.page.getByRole('button', { name: 'Email me a sign-in link' }).click(); await o.page.getByText('If that address has been invited').waitFor(); await o.page.waitForTimeout(1800);
    await snap(o.page, 'pt-sent', { msg: o.page.getByText('If that address has been invited'), email: o.page.getByLabel('Email') });
    await o.ctx.close();
    const j = await newPortal(browser, { viewport: { width: 1440, height: 900 } });
    await j.page.goto(PORTAL_APP); await j.page.getByRole('heading', { name: 'Your work' }).waitFor(); await j.page.waitForTimeout(800);
    await snap(j.page, 'pt-list', { heading: j.page.getByRole('heading', { name: 'Your work' }), attention: j.page.getByText('Needs your attention'), jobs: j.page.getByText('TP-2026-00007').first().locator('xpath=ancestor::*[self::li or self::a or self::button or self::article][1]'), scan: j.page.getByRole('button', { name: 'Scan a parcel label' }) });
    await j.page.getByText('TP-2026-00007').first().click(); await j.page.getByRole('heading', { name: 'What to do next' }).waitFor(); await j.page.waitForTimeout(900);
    await snap(j.page, 'pt-job', { header: j.page.getByText(/due back/), sent: [j.page.getByText('Instructions for your work'), j.page.locator('table').first()], table: j.page.locator('table').first(), instructions: j.page.getByText('Instructions for your work').locator('xpath=..') });
    await j.page.getByRole('heading', { name: 'What to do next' }).evaluate((e) => e.scrollIntoView({ block: 'center' })); await j.page.waitForTimeout(600);
    await snap(j.page, 'pt-next', { next: j.page.getByRole('heading', { name: 'What to do next' }).locator('xpath=..'), accept: j.page.getByRole('button', { name: 'Accept this job' }), cannot: j.page.getByRole('button', { name: 'I cannot take this job' }), arrived: j.page.getByRole('button', { name: /goods have arrived/ }) });
    await j.page.getByRole('region', { name: 'Job pack' }).evaluate((e) => e.scrollIntoView({ block: 'start' })); await j.page.waitForTimeout(600);
    await snap(j.page, 'pt-pack', { pack: j.page.getByRole('region', { name: 'Job pack' }) });
    await j.ctx.close();
    const d = await newPortal(browser, { direct: true, state: 'in_production', viewport: { width: 1440, height: 900 } });
    await d.page.goto(PORTAL_APP + '#/job/TP-2026-00007'); await d.page.getByTestId('ship-to').waitFor(); await d.page.waitForTimeout(800);
    await snap(d.page, 'pt-direct', { shipto: d.page.getByTestId('ship-to') });
    await d.page.getByTestId('finished-photo').evaluate((e) => e.scrollIntoView({ block: 'center' })); await d.page.waitForTimeout(600);
    await snap(d.page, 'pt-finish', { photo: d.page.getByTestId('finished-photo'), complete: d.page.getByRole('button', { name: 'Production is complete' }) });
    await d.ctx.close();
  },
  // ---- The holding pen ----
  async pen(browser) {
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false, views: { ui_pen: F.pen, ui_pen_log: F.penLog } });
    await signIn(page); await goto(page, '#/pen'); const box = (t) => page.getByRole('region', { name: new RegExp('^' + t) }); await box('No delivery address').waitFor(); await page.waitForTimeout(900);
    await snap(page, 'pn-boxes', { first: box('No delivery address'), boxes: [box('No delivery address'), box('Not in ATAM_FLOW yet')], order: box('No delivery address').getByRole('button', { name: '700101' }), list: page.getByRole('button', { name: 'See them in a list' }), clear: box('Problems we look for') });
    await page.getByRole('button', { name: 'See them in a list' }).click(); await page.waitForSelector('.dt-row'); await page.waitForTimeout(700); await snap(page, 'pn-list', { explain: page.getByText(/An order goes into the pen/).locator('xpath=..'), table: page.locator('.dt').first(), activity: page.locator('.panel', { hasText: 'Recent activity' }).first() });
    await page.locator('.dt-row').first().click(); const dlg = page.getByRole('dialog').first(); await dlg.waitFor(); await page.waitForTimeout(800); await snap(page, 'pn-case', { drawer: dlg });
    await ctx.close();
  },
};

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { cwd: path.join(ROOT, 'apps', 'dashboard'), stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const pserver = spawn('npx', ['vite', 'preview', '--port', String(PORTAL_PORT), '--strictPort'], { cwd: path.join(ROOT, 'apps', 'dashboard'), stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch();
let failed = 0;
try {
  // Each scene has its own browser context, so six can run side by side.
  const todo = Object.entries(SCENES).filter(([name]) => !only.length || only.includes(name));
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let next = todo.shift(); next; next = todo.shift()) {
      const [name, run] = next;
      try { await run(browser); console.log(`${name} done`); } catch (e) { failed++; console.log(`  ✗ ${name} failed: ${String(e.message).split('\n').slice(0, 3).join(' | ')}`); }
    }
  }));
} finally {
  writeFileSync(MANIFEST, JSON.stringify(manifest, null, 1) + '\n');
  await browser.close(); server.kill(); pserver.kill();
}
process.exit(failed ? 1 : 0);
