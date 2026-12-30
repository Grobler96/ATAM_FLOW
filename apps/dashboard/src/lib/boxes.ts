import type { OrderLineRow } from '../data/types';
import { garmentsOf } from './orderBoard';
import { packTiles, type PackTile } from './sending';

// Pack and send with more than one box: which items are in which box. DecoNetwork's own lines are kept apart when they are for different people, so the delivery note is right about each one.
export interface BoxItem { line: string; sku: string | null; name: string | null; colour: string | null; size: string | null; qty: number }
export interface DeliveryFacts {
  job?: string | null; billing?: Party | null; shipping?: Party | null; seller?: (Party & { store?: string | null; domain?: string | null }) | null;
  lines?: Record<string, { title?: string | null; note?: string | null }>;
}
export interface Party { name?: string | null; company?: string | null; street?: string | null; city?: string | null; county?: string | null; postcode?: string | null; country?: string | null; phone?: string | null; email?: string | null }

export interface BoxTile extends PackTile { who: string | null; lines: { id: string; qty: number }[] }
export function boxTiles(lines: readonly OrderLineRow[], facts: DeliveryFacts | null): BoxTile[] {
  const m = new Map<string, { who: string | null; rows: OrderLineRow[] }>();
  for (const l of lines) if (l.qty_required > 0) { const f = l.deco_line_id ? facts?.lines?.[l.deco_line_id] : undefined, who = f?.note || null, k = `${who ?? ''}|${f?.title ?? ''}|${l.product_name ?? ''}|${l.sku ?? ''}`, g = m.get(k) ?? { who, rows: [] }; g.rows.push(l); m.set(k, g); }
  const out: BoxTile[] = [];
  for (const [k, g] of m) {
    const by = new Map<string, OrderLineRow[]>(); for (const l of g.rows) { const t = packTiles(garmentsOf([l], false))[0]; if (t) by.set(t.key, [...(by.get(t.key) ?? []), l]); }
    for (const [key, rows] of by) { const t = packTiles(garmentsOf(rows, false))[0]; out.push({ ...t, key: k + '|' + key, who: g.who, lines: rows.map((r) => ({ id: r.id, qty: r.qty_required })) }); }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name) || a.what.localeCompare(b.what) || (a.who ?? '').localeCompare(b.who ?? ''));
}

export type Boxed = Record<string, number[]>;   // for each tile, how many are in box 1, box 2 and so on
const at = (b: Boxed, key: string, n: number) => Array.from({ length: n }, (_, i) => b[key]?.[i] ?? 0);
export const inBoxes = (b: Boxed, key: string, n: number) => at(b, key, n).reduce((x, y) => x + y, 0);
export const allIn = (b: Boxed, t: BoxTile, n: number, box: number): Boxed => ({ ...b, [t.key]: Array.from({ length: n }, (_, i) => (i === box ? t.qty : 0)) });
// One more or one fewer in a box, never more than there are.
export function step(b: Boxed, t: BoxTile, n: number, box: number, by: 1 | -1): Boxed {
  const v = at(b, t.key, n); if (by > 0 ? inBoxes(b, t.key, n) >= t.qty : v[box] <= 0) return b;
  v[box] += by; return { ...b, [t.key]: v };
}
// Half in one box and half in the next is the usual reason to split, so start there. What was in a single box is shared out.
export const share = (b: Boxed, t: BoxTile, n: number): Boxed => ({ ...b, [t.key]: Array.from({ length: n }, (_, i) => (n === 1 ? t.qty : i === 0 ? Math.ceil(t.qty / 2) : i === 1 ? Math.floor(t.qty / 2) : 0)) });
// A box taken away gives its items back: they need a box again.
export const fewer = (b: Boxed, n: number): Boxed => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.slice(0, n)]));

// Why it cannot be packed yet, or null when it can.
export function boxGap(tiles: readonly BoxTile[], b: Boxed, n: number, need: number): string | null {
  const left = need - tiles.reduce((s, t) => s + inBoxes(b, t.key, n), 0);
  if (left > 0) return `${left} ${left === 1 ? 'item still needs' : 'items still need'} a box`;
  if (left < 0) return `Take out ${-left}. Only ${need} can go now`;
  for (let i = 0; i < n; i++) if (!tiles.some((t) => at(b, t.key, n)[i] > 0)) return `Box ${i + 1} is empty`;
  return null;
}
// What to save: each box as order lines. Lines in one tile are the same item for the same person, so it does not matter which goes first.
export function boxLines(tiles: readonly BoxTile[], b: Boxed, n: number): { line: string; qty: number }[][] {
  const out: { line: string; qty: number }[][] = Array.from({ length: n }, () => []);
  for (const t of tiles) { const left = t.lines.map((l) => ({ ...l })); at(b, t.key, n).forEach((q, i) => { for (const l of left) { const take = Math.min(q, l.qty); if (take > 0) { out[i].push({ line: l.id, qty: take }); l.qty -= take; q -= take; } } }); }
  return out;
}

// The list for a label or the screen: the same item is one row, however many lines it came from.
export function boxList(items: readonly BoxItem[] | null | undefined): { qty: number; text: string }[] {
  const m = new Map<string, number>(); for (const i of items ?? []) { const k = [i.name ?? i.sku ?? 'Item', i.colour, i.size].filter(Boolean).join(', '); m.set(k, (m.get(k) ?? 0) + i.qty); }
  return [...m].map(([text, qty]) => ({ text, qty })).sort((a, b) => b.qty - a.qty || a.text.localeCompare(b.text));
}
