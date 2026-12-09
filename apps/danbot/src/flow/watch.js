// The always-watching part. Every 15 minutes Danbot looks over Flow, works out what needs attention, and saves it as insights the team
// sees in Flow. It only reads and writes his own notes: it never changes orders, stock, purchase orders or sends anything.
import { SB_URL } from '../go.js';
import { FLOW_KEY, queryView, rpc } from './db.js';
import { callClaude } from './agent.js';

const SYNC_MAX_HOURS = { sync_orders: 3, sync_stock: 3, allocation: 6, exceptions: 3, order_facts: 6, priority_flags: 3, sync_purchase_orders: 12 };
const hoursSince = (iso, now) => (iso ? (now - new Date(iso).getTime()) / 3600000 : Infinity);
const list = (a, n = 8) => a.slice(0, n).join(', ') + (a.length > n ? ` and ${a.length - n} more` : '');
const isoWeek = (d) => { const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); const day = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - day); const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 1)); return `${t.getUTCFullYear()}-W${Math.ceil(((t - y) / 86400000 + 1) / 7)}`; };

// Pure: turns what Flow looks like right now into a list of things worth saying. Easy to test.
export function detect(d, now = Date.now()) {
  const out = [];
  const add = (i) => out.push({ kind: 'alert', severity: 'info', area: 'general', source: 'watcher', ...i });

  const orders = d.orders || [];
  for (const o of orders) {
    if (o.is_overdue) {
      const late = Math.abs(Number(o.days_to_due) || 0);
      add({ fingerprint: `order:overdue:${o.order_ref}`, severity: 'urgent', area: 'orders',
        title: `${o.order_ref} for ${o.customer_name} is ${late || 'past'} day${late === 1 ? '' : 's'} overdue`,
        detail: `Status ${String(o.order_status).replace(/_/g, ' ')}${o.units_short > 0 ? `, ${o.units_short} units still short` : ''}${o.is_vip ? ', VIP customer' : ''}.`,
        why: 'Late orders cost goodwill and repeat business. This one needs a decision today: expedite, split the order, or warn the customer.',
        suggested: { say: `What is holding up ${o.order_ref}?` }, refs: { order_ref: o.order_ref, order_id: o.id } });
    } else if (o.days_to_due != null && o.days_to_due <= 3 && (['awaiting_stock', 'blocked', 'on_hold'].includes(o.order_status) || o.units_short > 0)) {
      add({ fingerprint: `order:risk:${o.order_ref}`, severity: o.days_to_due <= 1 ? 'urgent' : 'warn', area: 'orders',
        title: `${o.order_ref} for ${o.customer_name} is due ${o.days_to_due <= 0 ? 'today' : `in ${o.days_to_due} days`} but not ready`,
        detail: `Status ${String(o.order_status).replace(/_/g, ' ')}${o.units_short > 0 ? `, ${o.units_short} units short` : ''}.`,
        why: 'It will be late unless the garments or the hold are sorted now.',
        suggested: { say: `Help me get ${o.order_ref} out on time` }, refs: { order_ref: o.order_ref, order_id: o.id } });
    }
  }

  const exc = d.exceptions || [];
  const blockingUnowned = exc.filter((e) => e.is_blocking && e.needs_owner);
  if (blockingUnowned.length) add({ fingerprint: 'exc:blocking_unowned', severity: 'urgent', area: 'exceptions',
    title: `${blockingUnowned.length} blocking problem${blockingUnowned.length === 1 ? ' has' : 's have'} nobody looking after ${blockingUnowned.length === 1 ? 'it' : 'them'}`,
    detail: list(blockingUnowned.map((e) => `${e.exc_ref} (${e.type_code})`)),
    why: 'A blocking exception with no owner stops an order and nobody knows it is theirs.', suggested: { say: 'Who should own the blocking exceptions? Assign them for me.' }, refs: { exc_refs: blockingUnowned.map((e) => e.exc_ref).slice(0, 20) } });
  const critUnowned = exc.filter((e) => e.severity === 'critical' && e.needs_owner && !e.is_blocking);
  if (critUnowned.length) add({ fingerprint: 'exc:critical_unowned', severity: 'warn', area: 'exceptions',
    title: `${critUnowned.length} critical exception${critUnowned.length === 1 ? ' has' : 's have'} no owner`, detail: list(critUnowned.map((e) => e.exc_ref)),
    why: 'Critical items left unowned tend to be found when they are already a problem.', suggested: { say: 'Assign owners to the critical exceptions' }, refs: { exc_refs: critUnowned.map((e) => e.exc_ref).slice(0, 20) } });
  const stale = exc.filter((e) => ['critical', 'high'].includes(e.severity) && Number(e.age_hours) > 168);
  if (stale.length) add({ fingerprint: 'exc:stale', severity: 'warn', area: 'exceptions',
    title: `${stale.length} high or critical exception${stale.length === 1 ? ' is' : 's are'} over a week old`, detail: list(stale.map((e) => `${e.exc_ref} (${Math.round(e.age_hours / 24)}d)`)),
    why: 'Old serious items are either already fixed and never closed, or being ignored. Both hide the real picture.', suggested: { say: 'Go through the oldest exceptions with me' }, refs: { exc_refs: stale.map((e) => e.exc_ref).slice(0, 20) } });
  if (exc.length >= 40) add({ kind: 'suggestion', fingerprint: 'exc:backlog', severity: 'info', area: 'exceptions',
    title: `${exc.length} exceptions are open`, detail: `Median age ${d.headline && d.headline.exceptions_median_age_hours != null ? Math.round(d.headline.exceptions_median_age_hours) + ' hours' : 'not known'}.`,
    why: 'A long list stops people spotting the ones that matter. A set time each day to clear it keeps it short.', suggested: { say: 'Help me clear the exceptions backlog, start with the easiest' } });

  const pos = d.overduePos || [];
  const waiting = pos.filter((p) => p.orders_waiting > 0);
  for (const p of waiting.slice(0, 8)) add({ fingerprint: `po:overdue:${p.po_number}`, severity: 'warn', area: 'purchasing',
    title: `PO ${p.po_number} from ${p.supplier} is ${p.days_overdue} days late and ${p.orders_waiting} order${p.orders_waiting === 1 ? ' is' : 's are'} waiting`,
    detail: `${p.units_outstanding} units outstanding, was due ${p.expected_date}.`, why: 'Orders are held up by this delivery.', suggested: { say: `Chase ${p.supplier} about PO ${p.po_number}` }, refs: { po_number: p.po_number } });
  const old = pos.filter((p) => p.days_overdue > 30 && !(p.orders_waiting > 0));
  if (old.length) add({ kind: 'suggestion', fingerprint: 'po:old_overdue', severity: 'info', area: 'purchasing',
    title: `${old.length} purchase order${old.length === 1 ? ' is' : 's are'} more than a month overdue`, detail: list(old.map((p) => `${p.po_number} ${p.supplier} (${p.days_overdue}d)`), 6),
    why: 'POs this old are usually delivered and never booked in. Closing them makes the late list show only real problems.', suggested: { say: 'Check those old overdue POs with me' }, refs: { po_numbers: old.map((p) => p.po_number).slice(0, 20) } });

  const soonShort = (d.shortages || []).filter((s) => s.earliest_due && (new Date(s.earliest_due).getTime() - now) / 86400000 <= 7 && s.units_short > 0);
  if (soonShort.length) add({ fingerprint: 'short:soon', severity: 'warn', area: 'stock',
    title: `${soonShort.length} product line${soonShort.length === 1 ? ' is' : 's are'} short for orders due this week`,
    detail: list(soonShort.map((s) => `${s.sku} (${s.units_short} short)`), 6),
    why: 'These garments are needed before the due date and are not in stock or on a purchase order in time.', suggested: { say: 'What do I need to buy for orders due this week?' }, refs: { skus: soonShort.map((s) => s.sku).slice(0, 20) } });

  for (const s of d.sync || []) {
    const max = SYNC_MAX_HOURS[s.workflow];
    if (!max) continue;
    const age = hoursSince(s.last_ok_at, now);
    if (s.status !== 'success' || age > max) add({ fingerprint: `sync:${s.workflow}`, severity: age > max * 3 || s.status !== 'success' ? 'urgent' : 'warn', area: 'system',
      title: `The ${s.workflow.replace(/_/g, ' ')} update looks stuck`,
      detail: `Last good run ${Number.isFinite(age) ? Math.round(age) + ' hours ago' : 'never'}${s.status !== 'success' ? `, last attempt: ${s.status}${s.error ? ' - ' + String(s.error).slice(0, 120) : ''}` : ''}.`,
      why: 'Numbers built on this update may be out of date, so decisions made from them could be wrong.', suggested: { say: 'Is anything in Flow out of date?' } });
  }

  const ready = (d.dispatch || []).filter((x) => x.can_pack);
  if (ready.length) add({ kind: 'suggestion', fingerprint: 'dispatch:ready', severity: 'info', area: 'dispatch',
    title: `${ready.length} order${ready.length === 1 ? ' is' : 's are'} ready to pack and ship`, detail: list(ready.map((x) => x.order_ref)),
    why: 'Finished orders sitting on the shelf are money not collected and a customer waiting.', suggested: { say: 'What is ready to dispatch?' }, refs: { order_refs: ready.map((x) => x.order_ref).slice(0, 20) } });

  const h = d.headline;
  if (h && h.shipped_7d > h.shipped_prev_7d && h.shipped_7d >= 5) add({ kind: 'win', fingerprint: `win:shipped:${isoWeek(new Date(now))}`, severity: 'good', area: 'orders',
    title: `${h.shipped_7d} orders shipped in the last 7 days`, detail: `Up from ${h.shipped_prev_7d} the week before.${h.on_time_pct_30d != null ? ` On time over 30 days: ${h.on_time_pct_30d}%.` : ''}`, why: 'Good week. Worth saying so.' });
  return out;
}

// ───────── gathering and saving ─────────
let loginCache = { token: null, until: 0 };
export async function danbotLogin(env) {
  if (loginCache.token && loginCache.until > Date.now() + 60000) return loginCache.token;
  if (!env.DANBOT_EMAIL || !env.DANBOT_PASSWORD) return null;
  const res = await fetch(`${SB_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: FLOW_KEY(env), 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: env.DANBOT_EMAIL, password: env.DANBOT_PASSWORD })
  });
  if (!res.ok) throw new Error(`Danbot login failed (${res.status})`);
  const j = await res.json();
  loginCache = { token: j.access_token, until: Date.now() + (Number(j.expires_in) || 3600) * 1000 };
  return j.access_token;
}

async function gather(env, token) {
  const q = (view, args) => queryView(env, token, view, args).then((r) => (r.ok ? r.rows : null));
  const [orders, exceptions, overduePos, shortages, sync, dispatch, headline] = await Promise.all([
    q('ui_orders', { columns: ['id', 'order_ref', 'customer_name', 'due_date', 'days_to_due', 'order_status', 'alloc_state', 'is_overdue', 'is_vip', 'units_short'], limit: 300 }),
    q('ui_exceptions', { columns: ['exc_ref', 'type_code', 'severity', 'is_blocking', 'needs_owner', 'age_hours', 'status'], filters: [{ column: 'status', op: 'not.in', value: ['resolved', 'closed'] }], limit: 300 }),
    q('ui_overdue_pos', { limit: 100 }),
    q('ui_shortages', { limit: 100 }),
    q('ui_sync_runs', { limit: 30 }),
    q('ui_dispatch_queue', { columns: ['order_ref', 'can_pack'], limit: 100 }),
    q('ui_metric_headline', { limit: 1 })
  ]);
  if (!orders && !exceptions) throw new Error('Could not read Flow (login or view access problem).');
  return { orders: orders || [], exceptions: exceptions || [], overduePos: overduePos || [], shortages: shortages || [], sync: sync || [], dispatch: dispatch || [], headline: (headline && headline[0]) || null };
}

async function aiIdeas(env, token, data, found) {
  const p = await rpc(env, token, 'danbot_pulse', {});
  const mem = await queryView(env, token, 'ui_danbot_memory', { limit: 30 });
  const system = `You are DAN, the operations brain of ATAM Flow (a UK workwear embroidery and print business). You are doing your regular think over the live numbers, looking for ways to run the business better. Be specific and practical, never generic. Use only facts in the data.`;
  const prompt = `LIVE DATA:\n${JSON.stringify(p.ok ? p.data : {}).slice(0, 8000)}\n\nALREADY FLAGGED (do not repeat): ${found.map((f) => f.title).join(' | ').slice(0, 1500)}\n\nTEAM NOTES:\n${(mem.ok ? mem.rows : []).map((m) => `- ${m.note}`).join('\n').slice(0, 1500)}\n\nGive up to 4 ideas that would make operations faster, cheaper or less error-prone, based on patterns in the data (for example orders waiting on one supplier that could share a PO, problems without owners, work piling up in one stage, stale data). Each needs a clear reason from the data. If nothing real stands out, return an empty list. Reply with ONLY a JSON array of objects: {"key":"short-stable-slug","title":"one line","detail":"one or two sentences with the specifics","why":"why it saves time or money","area":"orders|purchasing|exceptions|stock|dispatch|production|system"}.`;
  const data2 = await callClaude(env, system, null, [{ role: 'user', content: prompt }], undefined, 1400);
  const text = (data2.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  const m = /\[[\s\S]*\]/.exec(text);
  if (!m) return [];
  let arr; try { arr = JSON.parse(m[0]); } catch (e) { return []; }
  return (Array.isArray(arr) ? arr : []).slice(0, 4).filter((x) => x && x.title && x.key).map((x) => ({
    fingerprint: `ai:${String(x.key).toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 60)}`, kind: 'idea', severity: 'info', area: String(x.area || 'general'),
    title: String(x.title).slice(0, 200), detail: String(x.detail || '').slice(0, 500), why: String(x.why || '').slice(0, 400), source: 'ai'
  }));
}

export async function runWatch(env, opts = {}) {
  const started = Date.now();
  let token = opts.token || null;
  try {
    if (!token) token = await danbotLogin(env);
    if (!token) return { ok: false, error: 'No Danbot login is set (DANBOT_EMAIL and DANBOT_PASSWORD).' };
    const data = await gather(env, token);
    const found = detect(data, started);
    let ideas = null;
    const hour = new Date().getUTCHours();
    const aiDue = opts.forceAi || (env.ANTHROPIC_API_KEY && new Date().getUTCMinutes() < 15 && hour % 3 === 0 && hour >= 6 && hour <= 18);
    if (aiDue && env.ANTHROPIC_API_KEY) { try { ideas = await aiIdeas(env, token, data, found); } catch (e) { console.error('ai think failed', e); } }
    const all = found.concat(ideas || []);
    const saved = await rpc(env, token, 'danbot_upsert_insights', { p_items: all });
    if (!saved.ok) throw new Error(`Saving insights failed: ${saved.error}`);
    await rpc(env, token, 'danbot_resolve_missing', { p_source: 'watcher', p_keep: found.map((f) => f.fingerprint) });
    if (ideas) await rpc(env, token, 'danbot_resolve_missing', { p_source: 'ai', p_keep: ideas.map((f) => f.fingerprint) });
    const summary = { found: found.length, ideas: ideas ? ideas.length : null, ms: Date.now() - started, source: opts.source || 'cron' };
    await rpc(env, token, 'danbot_log_run', { p_kind: 'watch', p_ok: true, p_summary: summary, p_error: null });
    return { ok: true, saved: all.length, ai: !!ideas, ...summary };
  } catch (e) {
    const msg = String((e && e.message) || e).slice(0, 300);
    try { if (token) await rpc(env, token, 'danbot_log_run', { p_kind: 'watch', p_ok: false, p_summary: {}, p_error: msg }); } catch (e2) { /* nothing more to do */ }
    return { ok: false, error: msg };
  }
}
