// Flow database access. Everything a person asks for runs AS that person (their login token), so the same row rules as the dashboard apply.
import { SB_URL, SB_ANON } from '../go.js';

export const FLOW_KEY = (env) => (env && env.FLOW_SUPABASE_KEY) || SB_ANON;
export const N8N_BASE = 'https://atamcpi.app.n8n.cloud/webhook/atam-flow';
const VIEW = /^ui_[a-z0-9_]+$/;
export const isView = (n) => typeof n === 'string' && VIEW.test(n);

async function readError(res) {
  let t = ''; try { t = await res.text(); } catch (e) { /* ignore */ }
  try { const j = JSON.parse(t); return String(j.message || j.error || t).slice(0, 300); } catch (e) { return t.slice(0, 300); }
}

export async function rpc(env, token, fn, args) {
  const res = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: FLOW_KEY(env), Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args || {})
  });
  if (!res.ok) return { ok: false, status: res.status, error: await readError(res) };
  const text = await res.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
  return { ok: true, data };
}

const OPS = new Set(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike', 'in', 'is', 'not.eq', 'not.in', 'not.is']);
const COL = /^[a-z_][a-z0-9_]*$/;

// Builds a PostgREST query string from a safe description. Only ui_ views, only known operators.
export function buildQuery(args) {
  const q = new URLSearchParams();
  const cols = Array.isArray(args.columns) ? args.columns.filter((c) => COL.test(c)) : [];
  q.set('select', cols.length ? cols.join(',') : '*');
  for (const f of Array.isArray(args.filters) ? args.filters : []) {
    if (!f || !COL.test(String(f.column)) || !OPS.has(f.op)) continue;
    let v = f.value;
    if (f.op === 'in' || f.op === 'not.in') v = `(${[].concat(v).map((x) => String(x).replace(/[(),]/g, ' ')).join(',')})`;
    else if (f.op === 'is' || f.op === 'not.is') v = String(v).toLowerCase() === 'null' ? 'null' : String(v).toLowerCase();
    else v = String(v);
    q.append(f.column, `${f.op}.${v}`);
  }
  if (args.order && COL.test(String(args.order.column))) q.set('order', `${args.order.column}.${args.order.desc ? 'desc' : 'asc'}.nullslast`);
  q.set('limit', String(Math.min(Math.max(parseInt(args.limit, 10) || 50, 1), 300)));
  if (args.offset) q.set('offset', String(Math.max(parseInt(args.offset, 10) || 0, 0)));
  return q.toString();
}

export async function queryView(env, token, view, args) {
  if (!isView(view)) return { ok: false, error: 'That is not a Flow screen view. Use flow_views to see the list.' };
  const res = await fetch(`${SB_URL}/rest/v1/${view}?${buildQuery(args || {})}`, {
    headers: { apikey: FLOW_KEY(env), Authorization: `Bearer ${token}`, Prefer: 'count=exact' }
  });
  if (!res.ok) return { ok: false, status: res.status, error: await readError(res) };
  const rows = await res.json();
  const range = res.headers.get('content-range') || '';
  const total = Number((range.split('/')[1] || '').replace('*', '')) || rows.length;
  return { ok: true, rows, total };
}

// Every ui_ view and its columns, read from the database so Danbot never goes stale when the app grows.
let schemaCache = { at: 0, views: null };
export async function viewCatalogue(env, token) {
  if (schemaCache.views && Date.now() - schemaCache.at < 30 * 60 * 1000) return schemaCache.views;
  const r = await rpc(env, token, 'danbot_views', {});
  if (!r.ok || !r.data) return schemaCache.views || {};
  schemaCache = { at: Date.now(), views: r.data };
  return r.data;
}
export function resetSchemaCache() { schemaCache = { at: 0, views: null }; }

// Small in-worker aggregation so Danbot can count and total across a lot of rows without reading them all aloud.
export function aggregate(rows, groupBy, sumCols) {
  const groups = new Map();
  for (const r of rows) {
    const key = groupBy ? String(r[groupBy] ?? 'none') : 'all';
    let g = groups.get(key);
    if (!g) { g = { group: key, count: 0 }; for (const s of sumCols || []) g[`sum_${s}`] = 0; groups.set(key, g); }
    g.count++;
    for (const s of sumCols || []) { const n = Number(r[s]); if (isFinite(n)) g[`sum_${s}`] += n; }
  }
  return [...groups.values()].sort((a, b) => b.count - a.count);
}
