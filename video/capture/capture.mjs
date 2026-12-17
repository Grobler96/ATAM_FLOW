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
writeFileSync(path.join(E2E, '_capture_harness.gen.mjs'), lines.slice(0, cut).join('\n') + '\nexport { newPage, signIn, settle, goto, APP, PORT };\n');
const { newPage, signIn, settle, goto, APP, PORT } = await import(path.join(E2E, '_capture_harness.gen.mjs'));
const { chromium } = createRequire(import.meta.url)('playwright');
const F = await import(path.join(E2E, 'fixtures2.mjs'));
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
  await settle(page, true);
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

const SCENES = {
  // ---- Tutorial: a tour of the Command Centre -------------------------------------------------------------
  async cc(browser) {
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: true });
    await signIn(page); await page.waitForSelector('.kpi'); await page.waitForTimeout(600);
    const kpi = (t) => page.locator('.kpi', { hasText: t });
    await snap(page, 'cc-home', {
      sidebar: page.locator('.sidebar'), search: page.getByPlaceholder(/Search orders/), quick: page.getByRole('button', { name: /Quick actions/ }),
      kpis: page.locator('section[aria-label="Key numbers"]'), kpiOverdue: kpi('Overdue orders'), kpiRisk: kpi('Orders at risk'), kpiBlocked: kpi('Blocked by stock'),
      attention: page.locator('.panel', { hasText: 'What needs attention now' }).first(), pulse: page.locator('.panel', { hasText: 'Production pulse' }).first(),
      scopeBar: page.locator('.scope-banner, [class*="scope"]').first(),
    });
    await page.keyboard.press('Control+k'); await page.getByRole('dialog', { name: 'Command palette' }).waitFor(); await page.keyboard.type('acme', { delay: 40 }); await page.waitForTimeout(500);
    await snap(page, 'cc-palette', { palette: page.getByRole('dialog', { name: 'Command palette' }) });
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await page.getByRole('button', { name: /Quick actions/ }).click(); await page.getByRole('menu').waitFor();
    await snap(page, 'cc-quick', { menu: page.getByRole('menu'), quick: page.getByRole('button', { name: /Quick actions/ }) });
    await page.keyboard.press('Escape'); await page.mouse.click(700, 500); await page.waitForTimeout(300);
    await goto(page, '#/'); await page.waitForSelector('.kpi');
    await kpi('Overdue orders').click(); await page.waitForSelector('.dt-row'); await page.waitForTimeout(500);
    await snap(page, 'cc-drill', { table: page.locator('.dt').first(), tabs: page.locator('.dt .chip').first() });
    await ctx.close();
  },

  // ---- Tutorial: create and approve a purchase order ------------------------------------------------------
  async po(browser) {
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2 });
    await signIn(page); await goto(page, '#/purchasing'); await page.waitForSelector('.dt-row'); await page.waitForTimeout(500);
    await snap(page, 'po-list', { create: page.getByRole('button', { name: 'Create PO' }), table: page.locator('.dt').first(), tabs: page.locator('.seg').first() });
    await page.getByRole('button', { name: 'Create PO' }).click(); await page.getByRole('dialog').waitFor(); await page.waitForTimeout(500);
    await snap(page, 'po-create', { dialog: page.getByRole('dialog') });
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await page.locator('.dt-row', { hasText: 'AF-PO-1001' }).click(); await page.getByRole('dialog').waitFor(); await page.waitForTimeout(500);
    await snap(page, 'po-drawer', { drawer: page.getByRole('dialog').first(), approve: page.getByRole('button', { name: /^Approve/ }) });
    await page.getByRole('button', { name: /^Approve/ }).first().click(); await page.getByText('Who can approve it').waitFor(); await page.waitForTimeout(400);
    await snap(page, 'po-approve', { dialog: page.getByRole('dialog').last(), rules: page.getByText('Who can approve it'), confirm: page.getByRole('button', { name: 'Approve PO' }) });
    await page.getByRole('button', { name: 'Approve PO' }).click(); await page.waitForTimeout(700);
    await snap(page, 'po-done', { toast: page.locator('.toast').first() });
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
    await snap(page, 'lb-preview', { drawer: page.getByRole('dialog').first(), formats: page.locator('.seg').last(), print: page.getByRole('button', { name: /^Print/ }).last() });
    await ctx.close();
  },

  // ======================= Batch 2: daily staff work =======================
  // ---- Find any order, fast ----
  async orders(browser) {
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false });
    await signIn(page); await goto(page, '#/orders'); await page.waitForSelector('.dt-row'); await page.waitForTimeout(600);
    const dt = page.locator('.dt').first(), chips = page.locator('.dt .chip').first().locator('xpath=..');
    await snap(page, 'od-list', { table: dt, chips, search: page.getByPlaceholder(/Search order/), saveExport: [page.getByRole('button', { name: 'Save view' }), page.getByRole('button', { name: 'Export CSV' })] });
    await page.locator('.dt .chip', { hasText: 'Overdue' }).first().click(); await page.waitForTimeout(500);
    await snap(page, 'od-overdue', { table: dt, chip: page.locator('.dt .chip', { hasText: 'Overdue' }).first(), due: page.locator('.dt-row').first() });
    await page.locator('.dt .chip', { hasText: 'All open' }).first().click(); await page.getByPlaceholder(/Search order/).fill('acme'); await page.waitForTimeout(600);
    await snap(page, 'od-search', { search: page.getByPlaceholder(/Search order/), table: dt });
    await page.getByPlaceholder(/Search order/).fill(''); await page.waitForTimeout(300);
    await page.locator('.dt-row').first().click(); await page.getByRole('dialog').waitFor(); await page.waitForTimeout(700);
    await snap(page, 'od-drawer', { drawer: page.getByRole('dialog').first() });
    await ctx.close();
  },
  // ---- Why the system says this ----
  async order(browser) {
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false });
    await signIn(page); await goto(page, '#/orders/700101'); const dlg = page.getByRole('dialog').first(); await dlg.waitFor(); await page.waitForTimeout(800);
    await snap(page, 'ow-overview', { drawer: dlg, facts: dlg.locator('.facts').first(), why: dlg.locator('.panel', { hasText: 'Why the system says this' }).first(),
      tabs: dlg.getByRole('tablist').first(), send: dlg.getByRole('button', { name: 'Send to a decorator' }), buttons: dlg.getByRole('button', { name: 'Print worksheet' }).locator('xpath=..') });
    await dlg.getByRole('tab', { name: /Lines & stock/ }).click(); await page.waitForTimeout(600);
    await snap(page, 'ow-lines', { table: dlg.locator('table').first(), tabs: dlg.getByRole('tablist').first() });
    await ctx.close();
  },
  // ---- Stock and shortage advice ----
  async stock(browser) {
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false });
    await signIn(page); await goto(page, '#/stock'); await page.waitForSelector('.dt-row'); await page.waitForTimeout(600);
    const chips = page.locator('.dt .chip').first().locator('xpath=..');
    await snap(page, 'st-list', { table: page.locator('.dt').first(), chips, columns: page.locator('.dt-row').first() });
    await page.locator('.dt .chip', { hasText: 'Short for orders' }).click(); await page.waitForTimeout(500);
    await snap(page, 'st-short', { chip: page.locator('.dt .chip', { hasText: 'Short for orders' }), table: page.locator('.dt').first() });
    await page.locator('.dt-row').first().click(); const dlg = page.getByRole('dialog').first(); await dlg.waitFor(); await page.waitForTimeout(800);
    await snap(page, 'st-drawer', { drawer: dlg,
      advice: [dlg.getByText(/what to do about the shortage/i), dlg.locator('.callout', { hasText: /tell the customer|wait|substitute|reorder|split/i }).first()],
      orders: [dlg.getByText(/orders that need it/i), dlg.getByText('#700101').first()], reorder: dlg.locator('.callout', { hasText: 'Reorder recommendation' }).first(),
      incoming: dlg.getByText(/incoming purchase orders/i) });
    await ctx.close();
  },
  // ---- Review supplier emails ----
  async emails(browser) {
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false });
    await signIn(page); await goto(page, '#/purchasing'); await page.waitForSelector('.dt-row'); await page.waitForTimeout(500);
    await snap(page, 'em-list', { emailsTab: page.getByRole('tab', { name: /Emails/ }), chase: page.getByRole('button', { name: 'Draft chases for late POs' }), tabs: page.getByRole('tab', { name: /Emails/ }).locator('xpath=..') });
    await page.getByRole('tab', { name: /Emails/ }).click(); await page.waitForTimeout(700);
    const panel = page.locator('.panel', { hasText: 'Outgoing emails waiting for you' }).first();
    await snap(page, 'em-queue', { panel, row: panel.locator('xpath=.//*[contains(text(),"COM-")]/ancestor::div[1]'), subject: page.getByText(/Stock Shortage/).first(), badge: page.getByText('PENDING REVIEW'),
      approve: page.getByRole('button', { name: 'Approve & send' }), cancel: page.getByRole('button', { name: 'Cancel' }).first(), buttons: [page.getByRole('button', { name: 'Approve & send' }), page.getByRole('button', { name: 'Cancel' }).first()], to: page.getByText(/To nobody/) });
    await ctx.close();
  },
  // ---- Book a delivery in ----
  async goodsin(browser) {
    const { page, ctx } = await newPage(browser, { role: 'warehouse', dsf: 2, focusDefault: false });
    await signIn(page); await goto(page, '#/goods-in'); await page.waitForTimeout(600);
    await snap(page, 'gi-start', { picker: page.locator('select').first(), heading: page.getByRole('heading', { name: 'Goods in' }) });
    await page.locator('select').first().selectOption({ index: 1 }); await page.waitForTimeout(800);
    await snap(page, 'gi-form', { picker: page.locator('select').first(), card: page.locator('.panel', { hasText: 'AF-PO-1002' }).first(), lines: page.locator('table').first(),
      more: page.getByText('Yes, more to come').first(), moreAll: { all: page.getByText('Yes, more to come') }, fields: [page.getByText('Supplier delivery note / ref'), page.getByText('Received by')],
      notes: [page.getByText('Photos of the delivery or problem'), page.getByText('Notes', { exact: true })], book: page.getByRole('button', { name: 'Book in delivery' }), summary: page.getByText(/Booking in/).locator('xpath=..') });
    await ctx.close();
  },
  // ---- Artwork, proofs and job packs ----
  async artwork(browser) {
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false });
    await signIn(page); await goto(page, '#/artwork'); await page.waitForSelector('.dt-row'); await page.waitForTimeout(600);
    await snap(page, 'aw-list', { table: page.locator('.dt').first(), chips: page.locator('.dt .chip').first().locator('xpath=..'), tabs: page.getByRole('tab', { name: /Customer proofs/ }).locator('xpath=..'), status: page.locator('.dt-row').first() });
    await goto(page, '#/artwork/700101'); const dlg = page.getByRole('dialog').first(); await dlg.waitFor(); await page.waitForTimeout(900);
    await snap(page, 'aw-drawer', { drawer: dlg, areas: dlg.getByRole('region', { name: 'Artwork areas' }), proofs: [dlg.getByText(/customer proofs/i).first(), dlg.getByText(/a proof is a picture/i)] });
    await dlg.getByText(/job packs/i).last().scrollIntoViewIfNeeded(); await page.waitForTimeout(500);
    await snap(page, 'aw-packs', { drawer: dlg, packs: [dlg.getByText(/job packs/i).last(), dlg.getByText(/JP-2026-/).first(), dlg.getByRole('button', { name: 'Mark as sent' }).last()] });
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
  // ---- Dispatch and courier labels ----
  async dispatch(browser) {
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false });
    await signIn(page); await goto(page, '#/dispatch'); await page.waitForSelector('.dt-row'); await page.waitForTimeout(600);
    await snap(page, 'dp-list', { kpis: page.locator('.kpi').first().locator('xpath=..'), table: page.locator('.dt').first(), handover: page.getByRole('button', { name: 'Hand over (scan)' }), heading: page.locator('.page-head').first() });
    await page.locator('.dt-row', { hasText: '#700101' }).click(); const dlg = page.getByRole('dialog').first(); await dlg.waitFor(); await page.waitForTimeout(800);
    await snap(page, 'dp-pack', { drawer: dlg, form: [dlg.getByText(/pack and make labels/i).first(), dlg.getByRole('button', { name: 'Pack and make labels' })], button: dlg.getByRole('button', { name: 'Pack and make labels' }), deliver: dlg.getByText(/deliver to/i).first() });
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await page.locator('.dt .chip', { hasText: 'Blocked' }).click(); await page.locator('.dt-row', { hasText: '#700103' }).click(); await dlg.waitFor(); await page.waitForTimeout(800);
    await snap(page, 'dp-blocked', { drawer: dlg, why: dlg.locator('.callout', { hasText: 'Not ready to go out' }).first() });
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await page.locator('.dt .chip', { hasText: 'With courier' }).click(); await page.waitForTimeout(600);
    await snap(page, 'dp-courier', { chips: page.locator('.dt .chip').first().locator('xpath=..'), table: page.locator('.dt').first(), handover: page.getByRole('button', { name: 'Hand over (scan)' }), heading: page.locator('.page-head').first() });
    await ctx.close();
  },
  // ---- Exceptions ----
  async exceptions(browser) {
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false });
    await signIn(page); await goto(page, '#/exceptions'); await page.waitForSelector('.dt-row'); await page.waitForTimeout(700);
    await snap(page, 'ex-list', { kpis: { all: page.locator('.kpi') }, need: page.locator('.panel', { hasText: 'Needs a person' }).first(), raise: page.getByRole('button', { name: 'Raise an issue' }), check: page.getByRole('button', { name: 'Check now' }), heading: page.locator('.page-head').first() });
    await page.locator('.dt-row').first().click(); const dlg = page.getByRole('dialog').first(); await dlg.waitFor(); await page.waitForTimeout(800);
    await snap(page, 'ex-drawer', { drawer: dlg, recommended: dlg.locator('.callout', { hasText: 'Recommended action' }).first(), impact: dlg.locator('.callout', { hasText: 'Customer impact' }).first(),
      actions: [dlg.getByRole('button', { name: /Take it/ }), dlg.getByRole('button', { name: 'Write off' })], history: dlg.getByText('History', { exact: true }) });
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await page.getByRole('button', { name: 'Raise an issue' }).click(); await page.getByRole('dialog').waitFor(); await page.waitForTimeout(700);
    await snap(page, 'ex-raise', { dialog: page.getByRole('dialog').first() });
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
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false, views });
    await signIn(page); await goto(page, '#/suppliers'); await page.getByRole('button', { name: 'Supplier Ralawise' }).waitFor(); await page.waitForTimeout(700);
    const card = (n) => page.getByRole('button', { name: 'Supplier ' + n });
    await snap(page, 'su-list', { heading: page.locator('.page-head').first(), cards: { all: page.getByRole('button', { name: /^Supplier / }) }, ral: card('Ralawise'), btc: card('BTC activewear'), orn: card('ORN Workwear'), add: page.getByRole('button', { name: 'Add a supplier' }) });
    await card('Ralawise').click(); const dlg = page.getByRole('dialog').first(); await dlg.waitFor(); await page.waitForTimeout(800);
    await snap(page, 'su-card', { drawer: dlg, ship: dlg.getByText(/delivery/i).first(), form: dlg });
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await page.getByRole('button', { name: 'Add a supplier' }).click(); await page.getByRole('dialog').first().waitFor(); await page.waitForTimeout(700);
    await snap(page, 'su-add', { dialog: page.getByRole('dialog').first() });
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
  // ---- Warehouse ----
  async warehouse(browser) {
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false });
    await signIn(page); await goto(page, '#/warehouse'); await page.waitForSelector('.dt-row'); await page.waitForTimeout(700);
    await snap(page, 'wh-list', { heading: page.locator('.page-head').first(), waiting: page.locator('.panel', { hasText: 'Orders waiting for a bin' }).first(), putaway: page.getByRole('button', { name: 'Put away' }).first(), table: page.locator('.dt').first(), search: page.getByPlaceholder(/Find a bin/), create: page.getByRole('button', { name: 'Create bins' }) });
    await page.getByRole('button', { name: 'Put away' }).first().click(); const dlg = page.getByRole('dialog').first(); await dlg.waitFor(); await page.waitForTimeout(900);
    await snap(page, 'wh-put', { dialog: dlg });
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await page.locator('.dt-row', { hasText: 'WIP-01' }).click(); const d2 = page.getByRole('dialog').first(); await d2.waitFor(); await page.waitForTimeout(900);
    await snap(page, 'wh-bin', { drawer: d2 });
    await ctx.close();
  },
  // ---- Scanning ----
  async scan(browser) {
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, focusDefault: false });
    await signIn(page); await goto(page, '#/warehouse'); await page.waitForSelector('.dt-row'); await page.waitForTimeout(600);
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
    await signIn(page); await goto(page, '#/producers'); await page.waitForSelector('.dt-row'); await page.waitForTimeout(800);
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
    await signIn(page); await goto(page, '#/producers'); await page.waitForSelector('.dt-row'); await page.waitForTimeout(700);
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
    await goto(page, '#/producers'); await page.waitForSelector('.dt-row'); await page.waitForTimeout(500);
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
    await ctx.addInitScript(() => { try { localStorage.setItem('atamflow.xmas', 'off'); } catch { /* none */ } });
    await signIn(page); await goto(page, '#/production'); await page.waitForSelector('.panel, .kpi'); await page.waitForTimeout(1200);
    const col = (t) => page.locator('[role="group"], section, .panel', { hasText: t }).first();
    await snap(page, 'pj-board', { board: page.locator('main').first(), replan: page.getByRole('button', { name: 'Re-plan production' }), stock: page.getByText('Awaiting stock').first(), ready: page.getByText('Ready to produce').first(), queued: page.getByText('Queued', { exact: true }).first(), progress: page.getByText('In progress').first() });
    await goto(page, '#/orders/' + waiting.order_ref.replace('#', '')); const dlg = page.getByRole('dialog').first(); await dlg.waitFor(); await page.waitForTimeout(900);
    await snap(page, 'pj-release', { drawer: dlg, release: page.getByRole('button', { name: /Release to production/ }) });
    await page.getByRole('button', { name: /Release to production/ }).click(); const rd = page.getByRole('dialog', { name: /Release to production/ }); await rd.waitFor(); await page.waitForTimeout(700);
    await snap(page, 'pj-release-dlg', { dialog: rd, reason: rd.locator('textarea'), go: rd.getByRole('button', { name: 'Release' }) });
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    await goto(page, '#/crew'); await page.waitForTimeout(1200);
    await snap(page, 'pj-crew', { heading: page.locator('.page-head').first(), suggest: page.getByRole('button', { name: /Suggest for all/ }), workers: page.locator('.panel', { hasText: 'Workers today' }).first(), open: page.locator('.panel', { hasText: 'Jobs nobody has yet' }).first() });
    await page.getByRole('button', { name: /Suggest for all/ }).click(); await page.waitForSelector('text=Suggested for the day'); await page.waitForTimeout(900);
    await snap(page, 'pj-suggest', { panel: page.locator('.panel', { hasText: 'Suggested for the day' }).first(), apply: page.getByRole('button', { name: 'Assign the ticked suggestions' }), why: page.locator('.panel', { hasText: 'Suggested for the day' }).getByText(/Expert at/).first() });
    await page.getByRole('button', { name: 'Close', exact: true }).click(); await page.waitForTimeout(400);
    await page.locator('.panel', { hasText: 'Jobs nobody has yet' }).first().getByRole('button').first().click(); const ad = page.getByRole('dialog').first(); await ad.waitFor(); await page.waitForTimeout(1000);
    await snap(page, 'pj-assign', { dialog: ad, first: ad.locator('.panel').first(), people: ad.locator('.stack').nth(1), machine: ad.getByText('Run it on').locator('xpath=..') });
    await ctx.close();
    // the floor screen
    const q = F.queue.map((r, i) => (i === 1 ? { ...r, status: 'ready', operator_id: 'op1', operator_name: 'Gill Pick', blocked_reason: null } : i === 2 ? { ...r, status: 'ready', operator_id: 'op1', operator_name: 'Gill Pick', blocked_reason: null } : i === 0 ? { ...r, status: 'ready', operator_id: null } : r));
    const f = await newPage(browser, { role: 'production', dsf: 2, focusDefault: false, viewport: { width: 1180, height: 820 }, views: { ui_scope_switches: [], ui_operators: OPS, ui_production_queue: q, ui_job_time: [] } });
    await f.ctx.addInitScript(() => { try { localStorage.setItem('atamflow.xmas', 'off'); } catch { /* none */ } });
    await signIn(f.page); await goto(f.page, '#/floor'); await f.page.getByText('Who are you?').waitFor(); await f.page.waitForTimeout(700);
    await snap(f.page, 'pj-floor-pick', { title: f.page.getByText('Who are you?'), names: f.page.getByRole('button', { name: 'Gill Pick' }) });
    await f.page.getByRole('button', { name: 'Gill Pick' }).click(); await f.page.getByRole('heading', { name: 'Your jobs' }).waitFor(); await f.page.waitForTimeout(800);
    await snap(f.page, 'pj-floor-jobs', { jobs: f.page.getByRole('heading', { name: 'Your jobs' }).locator('xpath=..'), start: f.page.getByRole('button', { name: 'Start' }).first() });
    await f.ctx.close();
    const r = F.queue.map((x, i) => (i === 1 ? { ...x, status: 'in_progress', operator_id: 'op1', operator_name: 'Gill Pick', blocked_reason: null } : x));
    const g = await newPage(browser, { role: 'production', dsf: 2, focusDefault: false, viewport: { width: 1180, height: 820 }, views: { ui_scope_switches: [], ui_operators: OPS, ui_production_queue: r, ui_job_time: [{ step_id: r[1].step_id, order_ref: r[1].order_ref, method_code: r[1].method_code, operator: 'Gill Pick', started_at: new Date(Date.now() - 50 * 60000).toISOString(), finished_at: null, actual_minutes: null, units_done: null, est_minutes: 120, status: 'in_progress' }] } });
    await g.ctx.addInitScript(() => { try { localStorage.setItem('atamflow.xmas', 'off'); } catch { /* none */ } });
    await signIn(g.page); await goto(g.page, '#/floor'); await g.page.getByText('Who are you?').waitFor(); await g.page.getByRole('button', { name: 'Gill Pick' }).click(); await g.page.getByLabel('Running job').waitFor(); await g.page.waitForTimeout(800);
    await snap(g.page, 'pj-floor-run', { running: g.page.getByLabel('Running job'), finished: g.page.getByRole('button', { name: 'Finished' }) });
    await g.ctx.close();
  },
  // ---- Switching supplier when raising a purchase order ----
  async poswitch(browser) {
    const CAT = [
      { id: 'c1', supplier_id: 'sp1', supplier: 'Ralawise', item_code: 'JH-NAVY-M', cost: 4.25, is_preferred: true, updated_at: '2026-12-10T00:00:00Z', product_name: 'Polo', title: null, min_qty: null, stock_available: 500, supplier_sku: null },
      { id: 'c2', supplier_id: 'sp2', supplier: 'Portwest Clothing Ltd', item_code: 'JH-NAVY-M', cost: 3.8, is_preferred: false, updated_at: '2026-12-10T00:00:00Z', product_name: 'Polo', title: null, min_qty: null, stock_available: 400, supplier_sku: null },
      { id: 'c3', supplier_id: 'sp2', supplier: 'Portwest Clothing Ltd', item_code: 'PW-JKT-L', cost: 22, is_preferred: true, updated_at: '2026-12-10T00:00:00Z', product_name: 'Jacket', title: null, min_qty: null, stock_available: 120, supplier_sku: null },
      { id: 'c4', supplier_id: 'sp1', supplier: 'Ralawise', item_code: 'PW-JKT-L', cost: 20.5, is_preferred: false, updated_at: '2026-12-10T00:00:00Z', product_name: 'Jacket', title: null, min_qty: null, stock_available: 3, supplier_sku: null }];
    const { page, ctx } = await newPage(browser, { role: 'manager', dsf: 2, views: { ui_catalogue: CAT } });
    await ctx.addInitScript(() => { try { localStorage.setItem('atamflow.xmas', 'off'); } catch { /* none */ } });
    await signIn(page); await goto(page, '#/purchasing'); await page.waitForSelector('.dt-row'); await page.waitForTimeout(500);
    await page.getByRole('button', { name: 'Create PO' }).click(); const dlg = page.getByRole('dialog'); await dlg.waitFor(); await page.waitForTimeout(900);
    const groups = () => page.locator('section[aria-label^="Purchase order to"]');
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
    await o.page.getByLabel('Email').fill('sam@stitchers.test'); await o.page.getByRole('button', { name: 'Email me a sign-in link' }).click(); await o.page.getByText('If that address has been invited').waitFor(); await o.page.waitForTimeout(500);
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
    await signIn(page); await goto(page, '#/pen'); await page.waitForSelector('.dt-row'); await page.waitForTimeout(700);
    await snap(page, 'pn-list', { explain: page.getByText(/An order goes into the pen/).locator('xpath=..'), table: page.locator('.dt').first(), chips: page.locator('.dt .chip').first().locator('xpath=..'), wrong: page.locator('.dt-row').first(), activity: page.locator('.panel', { hasText: 'Recent activity' }).first() });
    await page.locator('.dt-row').first().click(); const dlg = page.getByRole('dialog').first(); await dlg.waitFor(); await page.waitForTimeout(800);
    await snap(page, 'pn-case', { drawer: dlg, why: [dlg.getByText(/why it is held/i), dlg.locator('.callout').first()], history: dlg.getByText('History', { exact: true }), open: dlg.getByRole('button', { name: 'Open the order' }), readonly: dlg.getByText(/not available on this screen/) });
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
  for (const [name, run] of Object.entries(SCENES)) {
    if (only.length && !only.includes(name)) continue;
    console.log(name);
    try { await run(browser); } catch (e) { failed++; console.log(`  ✗ ${name} failed: ${String(e.message).split('\n')[0]}`); }
  }
} finally {
  writeFileSync(MANIFEST, JSON.stringify(manifest, null, 1) + '\n');
  await browser.close(); server.kill(); pserver.kill();
}
process.exit(failed ? 1 : 0);
