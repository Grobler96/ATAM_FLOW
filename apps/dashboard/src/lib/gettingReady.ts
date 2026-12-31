import type { Design } from './designs';
import type { OrderFacts, Step } from './orderBoard';
import type { DtfItemRow } from './preproduction';
import { hasFile } from './preproduction';
import { plural } from './domain';

// Which of three things an order is still waiting for before it can be made: its stock, its prints, or someone to say its design is right.
export type Lane = 'ready' | 'design' | 'print' | 'stock' | 'held' | 'made';
export interface ReadyRow { o: { id: string; order_ref: string; order_status: string; due_date: string | null; total_units?: number | null }; facts: OrderFacts; steps: Step[] }
const MADE = ['in_production', 'quality_check', 'ready_for_dispatch', 'dispatched'];
export const stockIn = (r: ReadyRow): boolean => r.steps[0].state === 'done' || r.steps[0].state === 'skip' || ['release', 'shelf'].includes(r.steps[0].act);
export const printsLeft = (r: ReadyRow): number => { const p = r.facts.prep; return r.facts.scope !== 'third_party' && p && (p.prints === 'red' || p.prints === 'amber') ? Math.max(1, p.prints_units) : 0; };   // a decorator buys their own
export const designDone = (r: ReadyRow): boolean => (r.steps[1].state === 'done' || r.steps[1].state === 'skip') && !['red', 'amber'].includes(r.facts.prep?.embroidery ?? 'none');
export function laneOf(r: ReadyRow): Lane {
  if (r.facts.inPen || ['on_hold', 'blocked'].includes(r.o.order_status)) return 'held';
  if (MADE.includes(r.o.order_status) || ['wait', 'done'].includes(r.steps[3].state) || r.steps[3].title.startsWith('Problem at')) return 'made';
  return !stockIn(r) ? 'stock' : printsLeft(r) ? 'print' : designDone(r) ? 'ready' : 'design';
}
export function designsByOrder(ds: readonly Design[]): Map<string, Design[]> { const m = new Map<string, Design[]>(); for (const d of ds) for (const o of d.orders) { const l = m.get(o.id); if (l) l.push(d); else m.set(o.id, [d]); } return m; }
// The designs that hold up orders whose stock is already here, the ones that free most orders first.
export function firstDesigns(waiting: readonly { o: { id: string } }[], by: ReadonlyMap<string, readonly Design[]>): Design[] {
  const n = new Map<Design, number>(); for (const r of waiting) for (const d of by.get(r.o.id) ?? []) if (d.state === 'new') n.set(d, (n.get(d) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || b[0].times - a[0].times).map(([d]) => d);
}
export const dayKey = (iso: string | null): string => (iso ? iso.slice(0, 10) : '');
export function byDay<T extends ReadyRow>(rows: readonly T[]): { day: string; rows: T[]; units: number }[] {
  const m = new Map<string, T[]>(); for (const r of rows) { const k = dayKey(r.o.due_date); m.set(k, [...(m.get(k) ?? []), r]); }
  return [...m].sort((a, b) => (a[0] || '9').localeCompare(b[0] || '9')).map(([day, l]) => ({ day, rows: [...l].sort((a, b) => (b.o.total_units ?? 0) - (a.o.total_units ?? 0)), units: l.reduce((t, r) => t + (r.o.total_units ?? 0), 0) }));
}
export const dueWords = (iso: string | null, today = new Date()): { text: string; late: boolean } => {
  if (!iso) return { text: 'No date', late: false };
  const d = new Date(iso.slice(0, 10) + 'T12:00:00'), t = new Date(today.getFullYear(), today.getMonth(), today.getDate()); return { text: d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), late: d.getTime() < t.getTime() };
};

// DTF prints ---------------------------------------------------------------------------------------------------------------------------------------
export interface PrintTile { hash: string; path: string | null; thumb: string | null; area: string; size: string; qty: number; orders: string[]; out: boolean }
const waitingToOrder = (i: DtfItemRow): boolean => i.scope !== 'third_party' && i.scope !== 'out_of_scope' && !i.batch_id && i.status === 'required' && i.qty > 0;
export interface PrintPlan { tiles: PrintTile[]; ready: number; prints: number; designs: number; orderIds: string[]; undecided: { id: string; ref: string; customer: string | null; due: string | null; prints: number }[]; missing: { ref: string; missing: number; total: number }[]; missingPrints: number }
export function readPrints(items: readonly DtfItemRow[], designs: ReadonlyMap<string, Design>, out: ReadonlySet<string>): PrintPlan {
  const todo = items.filter(waitingToOrder), m = new Map<string, PrintTile & { set: Set<string> }>(), who = new Map<string, PrintPlan['undecided'][number]>(), miss = new Map<string, { ref: string; missing: number; total: number }>(), ids = new Set<string>(); let missingPrints = 0;
  for (const i of todo) {
    if (i.scope === 'unclassified') { const w = who.get(i.order_id) ?? { id: i.order_id, ref: i.order_ref, customer: i.customer_name, due: i.due_date, prints: 0 }; w.prints += i.qty; who.set(i.order_id, w); }
    const x = miss.get(i.order_id) ?? { ref: i.order_ref, missing: 0, total: 0 }; x.total += i.qty; miss.set(i.order_id, x);
    if (!hasFile(i)) { x.missing += i.qty; missingPrints += i.qty; continue; }
    const h = i.content_hash ?? 'f:' + i.artwork_id, d = designs.get(h), gone = out.has(h), t = m.get(h) ?? { hash: h, path: d?.path ?? null, thumb: i.thumbnail_url, area: i.area, size: d?.width && d.height ? `${Math.round(d.width)} × ${Math.round(d.height)} mm` : '', qty: 0, orders: [], out: gone, set: new Set<string>() };
    t.qty += i.qty; t.set.add(i.order_ref); m.set(h, t); if (!gone) ids.add(i.order_id);
  }
  const tiles = [...m.values()].map(({ set, ...t }) => ({ ...t, orders: [...set] })).sort((a, b) => b.qty - a.qty || a.hash.localeCompare(b.hash)), on = tiles.filter((t) => !t.out), sum = (l: PrintTile[]) => l.reduce((n, t) => n + t.qty, 0);
  return { tiles, ready: sum(tiles), prints: sum(on), designs: on.length, orderIds: [...ids], undecided: [...who.values()].sort((a, b) => (a.due ?? '9').localeCompare(b.due ?? '9') || a.ref.localeCompare(b.ref)), missing: [...miss.values()].filter((x) => x.missing > 0).sort((a, b) => b.missing - a.missing || a.ref.localeCompare(b.ref)), missingPrints };
}
export const heldWords = (made: number, held: number): string => [made ? `${plural(made, 'order')} already being made or finished` : '', held ? `${plural(held, 'order')} on hold or in the holding pen` : ''].filter(Boolean).join(' and ');
