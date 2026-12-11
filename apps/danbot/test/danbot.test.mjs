import test from 'node:test';
import assert from 'node:assert/strict';
import { detect } from '../src/flow/watch.js';
import { buildQuery, aggregate, isView } from '../src/flow/db.js';
import { searchKnowledge } from '../src/flow/knowledge.js';
import { doAction, makeTicket, checkTicket } from '../src/flow/actions.js';
import { CATALOGUE, findAction } from '../src/flow/catalogue.js';
import worker from '../src/index.js';

const NOW = Date.parse('2026-12-09T12:00:00Z');
const user = { id: 'u1', name: 'Dan', token: 'tok' };

test('detect: overdue order is urgent, risky due-soon order is flagged, healthy order is quiet', () => {
  const out = detect({
    orders: [
      { id: 'a', order_ref: 'A1', customer_name: 'Acme', is_overdue: true, days_to_due: -2, order_status: 'awaiting_stock', units_short: 5 },
      { id: 'b', order_ref: 'B1', customer_name: 'Beta', is_overdue: false, days_to_due: 2, order_status: 'awaiting_stock', units_short: 0 },
      { id: 'c', order_ref: 'C1', customer_name: 'Cee', is_overdue: false, days_to_due: 9, order_status: 'ready_for_production', units_short: 0 }
    ]
  }, NOW);
  const fp = out.map((o) => o.fingerprint);
  assert.ok(fp.includes('order:overdue:A1'));
  assert.ok(fp.includes('order:risk:B1'));
  assert.ok(!fp.some((f) => f.includes('C1')));
  assert.equal(out.find((o) => o.fingerprint === 'order:overdue:A1').severity, 'urgent');
});

test('detect: groups exceptions, old POs, stale syncs and ready dispatch', () => {
  const out = detect({
    exceptions: [{ exc_ref: 'E1', type_code: 'x', severity: 'critical', is_blocking: true, needs_owner: true, age_hours: 200 }],
    overduePos: [{ po_number: '1', supplier: 'S', days_overdue: 89, orders_waiting: null }, { po_number: '2', supplier: 'T', days_overdue: 5, orders_waiting: 3, units_outstanding: 4, expected_date: '2026-12-01' }],
    sync: [{ workflow: 'sync_orders', last_ok_at: '2026-12-09T01:00:00Z', status: 'success' }, { workflow: 'scheduler', last_ok_at: '2026-11-07T00:00:00Z', status: 'success' }],
    dispatch: [{ order_ref: 'D1', can_pack: true }]
  }, NOW);
  const fp = out.map((o) => o.fingerprint);
  for (const f of ['exc:blocking_unowned', 'exc:stale', 'po:overdue:2', 'po:old_overdue', 'sync:sync_orders', 'dispatch:ready']) assert.ok(fp.includes(f), f);
  assert.ok(!fp.includes('sync:scheduler'));   // not on the watch list
});

test('detect: a quiet system raises nothing', () => assert.equal(detect({}, NOW).length, 0));

test('buildQuery only allows safe columns and operators', () => {
  const q = buildQuery({ columns: ['order_ref', 'bad col;'], filters: [{ column: 'status', op: 'in', value: ['a', 'b'] }, { column: 'x', op: 'drop', value: 1 }, { column: 'y; z', op: 'eq', value: 1 }], order: { column: 'due_date', desc: true }, limit: 9999 });
  assert.match(q, /select=order_ref/);
  assert.ok(!q.includes('bad'));
  assert.match(q, /status=in\.%28a%2Cb%29/);
  assert.ok(!q.includes('drop'));
  assert.match(q, /limit=300/);
  assert.match(q, /order=due_date\.desc/);
});

test('only ui_ views can be read', () => { assert.ok(isView('ui_orders')); assert.ok(!isView('orders')); assert.ok(!isView('ui_orders;x')); });
test('aggregate counts and sums', () => {
  const g = aggregate([{ s: 'a', n: 2 }, { s: 'a', n: 3 }, { s: 'b', n: 1 }], 's', ['n']);
  assert.deepEqual(g[0], { group: 'a', count: 2, sum_n: 5 });
});

test('knowledge search finds the right doc', () => {
  const r = searchKnowledge('how does goods in work for a purchase order');
  assert.ok(r.length > 0);
  assert.ok(r.some((x) => /goods|purchas/.test(x.doc + x.section)));
});

test('catalogue is consistent', () => {
  const seen = new Set();
  for (const a of CATALOGUE) { const k = `${a.path}/${a.action}`; assert.ok(!seen.has(k), k); seen.add(k); assert.ok(['normal', 'critical', 'email'].includes(a.risk)); }
  assert.equal(findAction('purchasing', 'send_po').risk, 'email');
});

function mockFetch(handler) { const calls = []; globalThis.fetch = async (url, init) => { calls.push({ url: String(url), init }); return handler(String(url), init); }; return calls; }
const res = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('normal action calls the n8n door as the user and logs it', async () => {
  const calls = mockFetch((u) => res(200, u.includes('/webhook/') ? { ok: true } : null));
  const out = await doAction({}, user, { source: 'chat' }, { path: 'operations', action: 'hold', params: { order_id: 'x', reason: 'r' } });
  assert.equal(out.ok, true);
  assert.match(calls[0].url, /webhook\/atam-flow\/operations$/);
  assert.equal(calls[0].init.headers.Authorization, 'Bearer tok');
  assert.deepEqual(JSON.parse(calls[0].init.body), { action: 'hold', params: { order_id: 'x', reason: 'r' } });
  assert.ok(calls.some((c) => c.url.includes('danbot_log_action')));
});

test('critical action: preview first, same-turn ticket refused, later turn works, changed params refused', async () => {
  const calls = mockFetch(() => res(200, { ok: true }));
  const params = { po_id: 'p1', reason: 'ok' };
  const ctx1 = { source: 'chat' };
  const prev = await doAction({}, user, ctx1, { path: 'purchasing', action: 'approve_po', params });
  assert.equal(prev.needs_confirmation, true);
  assert.equal(calls.length, 0);
  const same = await doAction({}, user, ctx1, { path: 'purchasing', action: 'approve_po', params, confirm_ticket: prev.ticket });
  assert.equal(same.ok, false);
  assert.equal(calls.length, 0);
  const ctx2 = { source: 'chat' };   // the person's next message
  const changed = await doAction({}, user, ctx2, { path: 'purchasing', action: 'approve_po', params: { po_id: 'p2', reason: 'ok' }, confirm_ticket: prev.ticket });
  assert.equal(changed.ok, false);
  const done = await doAction({}, user, ctx2, { path: 'purchasing', action: 'approve_po', params, confirm_ticket: prev.ticket });
  assert.equal(done.ok, true);
  assert.ok(calls.some((c) => c.url.endsWith('/purchasing')));
  const other = await doAction({}, { ...user, id: 'u2' }, { source: 'chat' }, { path: 'purchasing', action: 'approve_po', params, confirm_ticket: prev.ticket });
  assert.equal(other.ok, false);   // a ticket belongs to one person
});

test('tickets expire', async () => {
  const t = await makeTicket({}, user, 'a', 'b', { x: 1 }, 0);
  assert.equal(await checkTicket({}, user, 'a', 'b', { x: 1 }, t, 60000), true);
  assert.equal(await checkTicket({}, user, 'a', 'b', { x: 1 }, t, 11 * 60000), false);
});

test('email actions are off unless switched on; watcher cannot act', async () => {
  const calls = mockFetch(() => res(200, { ok: true }));
  const off = await doAction({}, user, { source: 'chat' }, { path: 'purchasing', action: 'send_po', params: { po_id: 'p' } });
  assert.equal(off.blocked, true);
  const w = await doAction({ DANBOT_EMAIL_ACTIONS: 'on' }, user, { source: 'watcher' }, { path: 'operations', action: 'hold', params: {} });
  assert.equal(w.ok, false);
  assert.equal(calls.length, 0);
  const on = await doAction({ DANBOT_EMAIL_ACTIONS: 'on' }, user, { source: 'chat' }, { path: 'purchasing', action: 'send_po', params: { po_id: 'p' } });
  assert.equal(on.needs_confirmation, true);   // still needs a yes
});

test('role refusal is reported plainly', async () => {
  mockFetch((u) => (u.includes('/webhook/') ? res(403, { message: 'Only a manager or admin can change an order priority.' }) : res(200, null)));
  const out = await doAction({}, user, { source: 'chat' }, { path: 'operations', action: 'priority', params: { order_id: 'x' } });
  assert.equal(out.ok, false);
  assert.match(out.error, /manager or admin/);
});

test('unknown action is refused', async () => {
  const out = await doAction({}, user, { source: 'chat' }, { path: 'operations', action: 'nuke', params: {} });
  assert.equal(out.ok, false);
});

test('routing: health answers, /flow/health answers, GO paths still go to GO', async () => {
  const env = {};
  const h = await (await worker.fetch(new Request('https://x/health'), env, {})).json();
  assert.equal(h.version, 'v18');
  const fh = await (await worker.fetch(new Request('https://x/flow/health'), env, {})).json();
  assert.equal(fh.flow === undefined, true);
  assert.equal(fh.ok, true);
  const goUnauth = await worker.fetch(new Request('https://x/chat', { method: 'POST', body: '{}' }), env, {});
  assert.equal(goUnauth.status, 401);
  const flowUnauth = await worker.fetch(new Request('https://x/flow/chat', { method: 'POST', body: '{}' }), env, {});
  assert.equal(flowUnauth.status, 401);
});

test('chat end to end: signs in, loads context, runs a tool, answers', async () => {
  let step = 0; const seenSystem = [];
  mockFetch((u, init) => {
    if (u.includes('/auth/v1/user')) return res(200, { id: 'u9', email: 'd@x.co' });
    if (u.includes('/rest/v1/profiles')) return res(200, [{ full_name: 'Daniel Spooner' }]);
    if (u.includes('rpc/ui_my_role')) return res(200, 'manager');
    if (u.includes('rpc/danbot_pulse')) return res(200, { orders_overdue: 2, headline: { overdue_open: 2 } });
    if (u.includes('ui_danbot_memory')) return res(200, [{ topic: 'rule', note: 'Always ring Acme first' }]);
    if (u.includes('ui_danbot_insights')) return res(200, []);
    if (u.includes('api.anthropic.com')) {
      const body = JSON.parse(init.body); seenSystem.push(body.system.map((s) => s.text).join('\n'));
      step++;
      if (step === 1) return res(200, { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'flow_pulse', input: {} }] });
      return res(200, { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Two orders are overdue.' }] });
    }
    return res(404, {});
  });
  const r = await worker.fetch(new Request('https://x/flow/chat', { method: 'POST', headers: { Authorization: 'Bearer abc' }, body: JSON.stringify({ message: 'how are we doing?' }) }), { ANTHROPIC_API_KEY: 'k' }, {});
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.reply, 'Two orders are overdue.');
  assert.deepEqual(j.tools, ['flow_pulse']);
  assert.match(seenSystem[0], /Always ring Acme first/);
  assert.match(seenSystem[0], /manager/);
  assert.match(seenSystem[0], /orders_overdue/);
});

test('watch cycle saves findings and logs the run', async () => {
  const { runWatch } = await import('../src/flow/watch.js');
  const rpcs = [];
  mockFetch((u, init) => {
    if (u.includes('/rpc/')) { rpcs.push(u.split('/rpc/')[1]); return res(200, 1); }
    if (u.includes('ui_orders')) return res(200, [{ id: 'a', order_ref: 'A1', customer_name: 'Acme', is_overdue: true, days_to_due: -1, order_status: 'blocked', units_short: 0 }]);
    return res(200, []);
  });
  const r = await runWatch({}, { token: 'tok', source: 'test' });
  assert.equal(r.ok, true);
  assert.ok(r.found >= 1);
  assert.deepEqual(rpcs, ['danbot_upsert_insights', 'danbot_resolve_missing', 'danbot_log_run']);
});

test('watch without a login says so plainly', async () => {
  const { runWatch } = await import('../src/flow/watch.js');
  const r = await runWatch({}, {});
  assert.equal(r.ok, false);
  assert.match(r.error, /DANBOT_EMAIL/);
});
