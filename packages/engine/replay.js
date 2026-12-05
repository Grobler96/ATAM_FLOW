'use strict';
// ATAM_FLOW flight recorder, part 2: the time machine (pure function, no I/O, runs in n8n, the browser and the tests).
// Takes decisions Flow recorded (the full engine input it saw, and the result it gave) and runs the SAME selection engine again with different settings,
// so you can see what would have changed before changing anything for real. Nothing here touches live data.
// A run saved before the recorder existed has no input and is reported as not replayable, never guessed at.
const { buildSelection } = require('./selector.js');

const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
const deepMerge = (base, extra) => {
  const out = Object.assign({}, isObj(base) ? base : {});
  for (const k of Object.keys(extra || {})) out[k] = isObj(extra[k]) && isObj(out[k]) ? deepMerge(out[k], extra[k]) : extra[k];
  return out;
};
const r2 = (x) => Math.round(x * 100) / 100;

// What the engine would have picked: the option the recommendation points at, boiled down to the numbers that matter.
function pick(res) {
  const o = (res.options || []).find((x) => x.key === res.recommended_key);
  if (!o) return null;
  return { key: o.key, supplier_plan: o.supplier_plan, route: o.route && o.route.name, cost: o.costs.total, profit: o.profit, margin_pct: o.margin_pct,
    ready_date: o.timeline && o.timeline.ready_date, slack_days: o.timeline && o.timeline.slack_days, risk: o.risk && o.risk.score, late: !!o.late };
}

// run: { order_ref, input, result, recommended_key, selected_key }   scenario: { name, config: {weights?, thresholds?, risk?}, overrides? }
function replayRun(run, scenario) {
  const ref = run.order_ref || (run.input && run.input.order && run.input.order.order_ref) || null;
  if (!run.input) return { order_ref: ref, replayable: false, reason: 'This decision was saved before the flight recorder existed, so its inputs were not kept.' };
  const before = buildSelection(run.input);
  const after = buildSelection(Object.assign({}, run.input, {
    config: deepMerge(run.input.config, scenario && scenario.config),
    overrides: deepMerge(run.input.overrides, scenario && scenario.overrides) }));
  const a = pick(before), b = pick(after);
  const reproduced = run.result ? before.recommended_key === run.result.recommended_key : null;   // false means the engine itself has changed since this was recorded
  const changed = (a && a.key) !== (b && b.key);
  const out = { order_ref: ref, replayable: true, reproduced, changed, person_overrode: !!(run.selected_key && run.recommended_key && run.selected_key !== run.recommended_key), before: a, after: b };
  if (a && b) {
    out.delta = { cost: r2(b.cost - a.cost), profit: r2(b.profit - a.profit), margin_pct: r2(b.margin_pct - a.margin_pct), risk: r2(b.risk - a.risk),
      slack_days: a.slack_days != null && b.slack_days != null ? b.slack_days - a.slack_days : null };
    out.newly_late = !a.late && b.late; out.no_longer_late = a.late && !b.late;
  }
  return out;
}

function replay(runs, scenario) {
  const results = (runs || []).map((r) => replayRun(r, scenario));
  const ok = results.filter((r) => r.replayable), moved = ok.filter((r) => r.changed && r.delta);
  const sum = (arr, f) => r2(arr.reduce((t, r) => t + f(r), 0));
  return { scenario: (scenario && scenario.name) || 'unnamed', results, totals: {
    runs: results.length, replayable: ok.length, not_replayable: results.length - ok.length,
    not_reproduced: ok.filter((r) => r.reproduced === false).length,
    changed: moved.length, unchanged: ok.length - moved.length,
    cost_delta: sum(moved, (r) => r.delta.cost), profit_delta: sum(moved, (r) => r.delta.profit),
    newly_late: moved.filter((r) => r.newly_late).length, no_longer_late: moved.filter((r) => r.no_longer_late).length } };
}

if (typeof module !== 'undefined' && module.exports) module.exports = { replay, replayRun, deepMerge };
