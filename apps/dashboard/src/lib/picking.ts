import { compareSizes, kindOf, readTitle, sizeLabel, type Shape } from './catalogueBrowse';
import { bare } from './tabletJobs';

// Picking from stock on the warehouse iPad: which orders use something we already have, which bay to walk to first, and what is half picked.
export interface PickRow {
  order_id: string; order_ref: string; customer_name: string | null; due_date: string | null; scope: string | null; decoration_methods: string[] | null; kind: 'waiting' | 'taken';
  sku: string; product_name: string | null; garment_type: string | null; colour: string | null; size: string | null; qty: number; should_be: number | null; bay: string | null; order_units: number;
}
export interface PickedItem { sku: string; product: string | null; type: string | null; colour: string | null; size: string | null; bay: string | null; picked: number; short: number }
export interface PickedRow {
  order_id: string; order_ref: string; customer_name: string | null; due_date: string | null; scope: string | null; decoration_methods: string[] | null; kind: 'waiting' | 'taken';
  picked: number; missing: number; to_come: number; picked_at: string; can_undo: boolean; items: PickedItem[];
}
export interface WrongCount { sku: string; product_name: string | null; colour: string | null; size: string | null; needed: number; found: number; count_says: number; order_ref: string; found_at: string }

export interface PickItem { sku: string; name: string; colour: string; size: string; shape: Shape; qty: number; shouldBe: number | null; bay: string | null }
export interface PickOrder { id: string; ref: string; customer: string; due: string | null; kind: 'waiting' | 'taken'; next: string; items: PickItem[]; n: number; rest: number }

export interface Bay { rack: string; shelf: string; spot: number }
export const readBay = (b: string | null | undefined): Bay | null => { const m = /^([A-Z])-([A-Z])-([1-9]\d?)$/.exec((b ?? '').trim().toUpperCase()); return m ? { rack: m[1], shelf: m[2], spot: Number(m[3]) } : null; };
// The order to walk the racking in. Spot 10 comes after spot 9, and things with no bay yet come last.
export function compareBays(a: string | null, b: string | null): number {
  const x = readBay(a), y = readBay(b);
  if (!x || !y) return x ? -1 : y ? 1 : 0;
  return x.rack.localeCompare(y.rack) || x.shelf.localeCompare(y.shelf) || x.spot - y.spot;
}

export function describeItem(name: string | null, type: string | null, colour: string | null, size: string | null, sku: string): { name: string; colour: string; size: string; shape: Shape } {
  const t = readTitle(name), n = t?.name ?? name ?? sku;
  return { name: n, colour: colour ?? t?.colour ?? '', size: sizeLabel(size ?? t?.size) || 'One size', shape: kindOf(n, type).shape };
}
export const itemWords = (i: { name: string; colour: string; size: string }): string => [i.name, i.colour, i.size].filter(Boolean).join(', ');

// Where the order goes once it is picked.
const NEXT: Record<string, string> = { embroidery: 'Embroidery', dtf: 'DTF press' };
export function nextStop(o: { scope: string | null; decoration_methods: string[] | null }): string {
  if (o.scope === 'third_party') return 'Sending to the decorator';
  const m = (o.decoration_methods ?? []).map((x) => NEXT[x] ?? (x.charAt(0).toUpperCase() + x.slice(1)).replace(/_/g, ' '));
  return m.length ? m.join(', then ') : 'Packing';
}

const soonest = (a: { due: string | null; ref: string }, b: { due: string | null; ref: string }) => (a.due ?? '9').localeCompare(b.due ?? '9') || a.ref.localeCompare(b.ref);
export function pickOrders(rows: readonly PickRow[]): PickOrder[] {
  const m = new Map<string, PickOrder>();
  for (const r of rows) {
    const o = m.get(r.order_id) ?? { id: r.order_id, ref: bare(r.order_ref), customer: r.customer_name ?? 'No customer name', due: r.due_date, kind: r.kind, next: nextStop(r), items: [], n: 0, rest: r.order_units };
    o.items.push({ sku: r.sku, ...describeItem(r.product_name, r.garment_type, r.colour, r.size, r.sku), qty: r.qty, shouldBe: r.should_be, bay: readBay(r.bay) ? r.bay : null });
    o.n += r.qty; o.rest -= r.qty; m.set(r.order_id, o);
  }
  for (const o of m.values()) { o.rest = Math.max(o.rest, 0); o.items.sort((a, b) => compareBays(a.bay, b.bay) || a.name.localeCompare(b.name) || a.colour.localeCompare(b.colour) || compareSizes(a.size, b.size)); }
  return [...m.values()].sort(soonest);
}

// What has been tapped so far, kept in the browser until the order is finished. An answer only counts while the number asked for is still the same.
export type Answers = Record<string, { asked: number; picked: number }>;
export const answerFor = (a: Answers, i: PickItem): number | null => { const x = a[i.sku]; return x && x.asked === i.qty && x.picked >= 0 && x.picked <= i.qty ? x.picked : null; };
export const firstLeft = (o: PickOrder, a: Answers): PickItem | null => o.items.find((i) => answerFor(a, i) === null) ?? null;
export function tally(o: PickOrder, a: Answers): { done: number; got: number; missing: number } {
  let done = 0, got = 0, missing = 0;
  for (const i of o.items) { const p = answerFor(a, i); if (p !== null) { done++; got += p; missing += i.qty - p; } }
  return { done, got, missing };
}
export const toSend = (o: PickOrder, a: Answers) => o.items.map((i) => ({ sku: i.sku, asked: i.qty, picked: answerFor(a, i) ?? 0 }));

// Orders that have been picked from. One with more to pick now is on the list to pick instead.
export function pickedOrders(rows: readonly PickedRow[], open: readonly PickOrder[]): { half: PickedRow[]; full: PickedRow[]; none: PickedRow[] } {
  const busy = new Set(open.map((o) => o.id)), l = rows.filter((r) => !busy.has(r.order_id)).sort((a, b) => soonest({ due: a.due_date, ref: a.order_ref }, { due: b.due_date, ref: b.order_ref }));
  return { half: l.filter((r) => r.picked > 0 && r.to_come > 0), full: l.filter((r) => r.picked > 0 && r.to_come === 0), none: l.filter((r) => r.picked === 0 && r.to_come > 0) };
}
