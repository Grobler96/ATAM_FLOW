'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSelection } = require('../selector.js');
const { replay, replayRun } = require('../replay.js');

const line = (id, sku, qty) => ({ id, sku, qty, need_buy: qty, on_hand_qty: 0, stitches: 5000, areas: 1, methods: ['embroidery'] });
// Supplier S is cheap and slow, F is dearer and fast: which one wins depends on the weights.
const input = (ref, due) => ({ today: '2026-12-01', config: {},
  order: { id: 'o-' + ref, order_ref: ref, due_date: due, revenue: 400, methods: ['embroidery'], lines: [line('l1', 'P1', 20)] },
  suppliers: [
    { id: 'S', name: 'Slow cheap', lead_time_days: 9, delivery_cost: 5, on_time_rate: 95, offers: { P1: { unit_cost: 4, min_qty: 1, stock_available: 1000 } } },
    { id: 'F', name: 'Fast dear', lead_time_days: 1, delivery_cost: 5, on_time_rate: 95, offers: { P1: { unit_cost: 5.2, min_qty: 1, stock_available: 1000 } } }],
  producers: [], internal: { enabled: true, methods: ['embroidery'], queue_days: 1, units_per_day: 100, rates: { embroidery: { basis: 'per_1000_stitches', unit_price: 1, setup_fee: 10, min_job_charge: 0 } } } });
const record = (ref, due, extra = {}) => { const i = input(ref, due); const result = buildSelection(i); return Object.assign({ order_ref: ref, input: i, result, recommended_key: result.recommended_key, selected_key: result.selected_key }, extra); };

test('with no change to the settings, nothing moves and the decision is reproduced exactly', () => {
  const out = replay([record('#1', '2026-12-30')], { name: 'same', config: {} });
  assert.equal(out.totals.changed, 0); assert.equal(out.totals.not_reproduced, 0); assert.equal(out.totals.replayable, 1);
  assert.equal(out.results[0].reproduced, true);
});

test('a different weighting can change the pick, and the replay says what it would have saved and what it would have cost in time', () => {
  const run = record('#2', '2026-12-19');   // a tight deadline: today the engine takes the fast, dearer supplier
  const out = replay([run], { name: 'margin above all', config: { weights: { margin: 100, speed: 0, risk: 0 } } });
  const r = out.results[0];
  assert.equal(r.before.key, run.recommended_key); assert.match(r.before.supplier_plan, /Fast dear/);
  assert.ok(r.changed, 'a margin-only weighting picks a different option: ' + JSON.stringify(r.after)); assert.match(r.after.supplier_plan, /Slow cheap/);
  assert.ok(r.delta.cost < 0 && r.delta.profit > 0, 'it costs less and earns more');
  assert.ok(r.delta.slack_days < 0, 'but leaves less slack before the deadline');
  assert.equal(out.totals.changed, 1); assert.equal(out.totals.cost_delta, r.delta.cost);
});

test('a decision saved before the recorder (no input) is reported as not replayable, never guessed', () => {
  const out = replay([{ order_ref: '#old', input: null, result: {}, recommended_key: 'x' }, record('#3', '2026-12-30')], { config: {} });
  assert.equal(out.totals.not_replayable, 1); assert.equal(out.totals.replayable, 1);
  assert.equal(out.results[0].replayable, false); assert.match(out.results[0].reason, /flight recorder/);
});

test('it notices when the engine itself has changed since the decision was recorded', () => {
  const run = record('#4', '2026-12-30'); run.result = Object.assign({}, run.result, { recommended_key: 'something-else' });
  const out = replay([run], { config: {} });
  assert.equal(out.results[0].reproduced, false); assert.equal(out.totals.not_reproduced, 1);
});

test('it flags when a person overrode the recommendation, and does not change the stored run', () => {
  const run = record('#5', '2026-12-30', { selected_key: 'a-different-key' });
  const copy = JSON.stringify(run.input);
  const out = replayRun(run, { config: { weights: { margin: 100, speed: 0, risk: 0 } } });
  assert.equal(out.person_overrode, true);
  assert.equal(JSON.stringify(run.input), copy, 'the recorded input is untouched');
});
