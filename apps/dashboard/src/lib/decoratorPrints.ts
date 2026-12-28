import { garmentsOf, type Garments } from './orderBoard';
import { plural } from './domain';
import { shortDay } from './decorators';
import type { DtfThirdPartyRow, OrderLineRow } from '../data/types';

// 3PD DTF prints: the prints a decorator buys for our orders. Each order goes through the same four steps, and the page asks one question at a time.
export type PrintStep = 'files' | 'order' | 'start' | 'make' | 'done';
export interface PrintGroup { key: string; garment: Garments | undefined; area: string; art: DtfThirdPartyRow | null; qty: number; ids: string[] }
export interface PrintOrder { id: string; ref: string; customer: string; due: string | null; producerId: string | null; producer: string; groups: PrintGroup[]; total: number; have: number; ordered: number; started: number; made: number; orderedAt: string | null; step: PrintStep; rows: DtfThirdPartyRow[] }

const place = (area: string) => area.replace(/ \(\d+\)$/, '');
export const hasFile = (r: DtfThirdPartyRow): boolean => !!r.artwork_id && ['stored', 'manual'].includes(r.storage_status ?? '');
const isOrdered = (r: DtfThirdPartyRow) => !!r.ordered_at || r.status !== 'required';
const sum = (l: readonly DtfThirdPartyRow[]) => l.reduce((a, r) => a + r.qty, 0);

export function printOrders(rows: readonly DtfThirdPartyRow[], lines: readonly OrderLineRow[]): PrintOrder[] {
  const byLine = new Map<string, OrderLineRow[]>(); for (const l of lines) { const k = `${l.order_id}|${l.deco_line_id ?? ''}`; byLine.set(k, [...(byLine.get(k) ?? []), l]); }
  const orders = new Map<string, DtfThirdPartyRow[]>(); for (const r of rows) orders.set(r.order_id, [...(orders.get(r.order_id) ?? []), r]);
  return [...orders.values()].map((l) => {
    const by = new Map<string, DtfThirdPartyRow[]>();
    for (const r of l) { const g = garmentsOf(byLine.get(`${r.order_id}|${r.deco_line_id}`) ?? [], true)[0], k = [g?.key ?? r.product_name ?? '', place(r.area), hasFile(r) ? r.content_hash ?? r.artwork_id : ''].join('|'); by.set(k, [...(by.get(k) ?? []), r]); }
    const groups = [...by].map(([key, g]): PrintGroup => { const mine = [...new Set(g.map((r) => r.deco_line_id))].flatMap((id) => byLine.get(`${g[0].order_id}|${id}`) ?? []); return { key, garment: garmentsOf(mine, true)[0], area: place(g[0].area), art: g.find(hasFile) ?? null, qty: sum(g), ids: g.map((r) => r.id) }; })
      .sort((a, b) => Number(!!a.art) - Number(!!b.art) || b.qty - a.qty);
    const f = l[0], total = sum(l), have = sum(l.filter(hasFile)), ordered = sum(l.filter(isOrdered)), started = sum(l.filter((r) => r.status !== 'required')), made = sum(l.filter((r) => r.status === 'done'));
    // Prints that are already being made do not need Flow to hold the file.
    const step: PrintStep = made === total ? 'done' : l.some((r) => !hasFile(r) && !isOrdered(r)) ? 'files' : ordered < total ? 'order' : started < total ? 'start' : 'make';
    return { id: f.order_id, ref: f.order_ref.replace('#', ''), customer: f.customer_name ?? '', due: f.due_date, producerId: f.producer_id, producer: f.producer_name ?? 'The decorator', groups, total, have, ordered, started, made, orderedAt: l.map((r) => r.ordered_at ?? '').filter(Boolean).sort().pop() ?? null, step, rows: l };
  });
}
// The prints the next answer is about.
export const waiting = (o: PrintOrder): string[] => o.rows.filter((r) => (o.step === 'order' ? !isOrdered(r) : o.step === 'start' ? r.status === 'required' : o.step === 'make' ? r.status !== 'done' : false)).map((r) => r.id);
// The design the prints with no file most likely share: the same place on the same order, used the most, and the same kind of garment if there is a choice.
export function likely(o: PrintOrder, g: PrintGroup): PrintGroup | null {
  const same = (x: PrintGroup) => Number(x.garment?.name === g.garment?.name) * 2 + Number(x.garment?.shape === g.garment?.shape);
  return o.groups.filter((x) => x.art && x.area === g.area).sort((a, b) => same(b) - same(a) || b.qty - a.qty)[0] ?? null;
}
export const sizeMm = (g: Pick<PrintGroup, 'art'>): string => (g.art?.width_mm && g.art.height_mm ? `${Math.round(g.art.width_mm)} × ${Math.round(g.art.height_mm)} mm` : '');

export function messageFor(orders: readonly { o: PrintOrder; by: number | null }[]): string {
  return orders.map(({ o, by }) => {
    const go = by == null ? '' : `\nThe garments should leave us by ${shortDay(by)}.`, n = plural(o.total, 'print'), sizes = [...new Set(o.groups.map(sizeMm).filter(Boolean))], all = sizes.length === 1 ? `, all ${sizes[0]}` : '', left = o.total - o.have;
    if (o.step === 'files') return `Hi, order ${o.ref} needs ${n}${all}.\n${o.have ? `${o.have} ${o.have === 1 ? 'is' : 'are'} ready to order now. I'm checking the design for the other ${left}` : `I'm still sorting the ${o.total === 1 ? 'design' : 'designs'}`} and will let you know.${go}`;
    if (o.step === 'order') return `Hi, ${o.total === 1 ? 'the print' : `all ${n}`} for order ${o.ref} ${o.total === 1 ? 'is' : 'are'} ready to order${all}.\nThe files are on your DTF prints page.${go}`;
    if (o.step === 'done') return `Hi, thanks for sorting the ${o.total === 1 ? 'print' : 'prints'} for order ${o.ref}.${go}`;
    return `Hi, how ${o.total === 1 ? 'is the print' : `are the ${n}`} for order ${o.ref} getting on?${go}`;
  }).map((t, i) => (i ? t.replace(/^Hi, (.)/, (_, c: string) => c.toUpperCase()) : t)).join('\n\n');
}
