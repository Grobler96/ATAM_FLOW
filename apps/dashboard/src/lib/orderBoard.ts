import type { ArtworkStatusRow, OrderLineRow, OrderRow, TpOrderRow } from '../data/types';
import type { BuyingRow } from './buying';
import type { PreprodRow } from './preproduction';
import { compareSizes, kindOf, readTitle, sizeLabel, type Shape } from './catalogueBrowse';
import type { QueueRow } from './dispatch';
import { plural } from './domain';
import { wayOf, type Way } from './sending';

// Where each open order has got to, in five steps, and the one thing to do next. Worked out from what Flow already holds; nothing here changes an order.
export type StepId = 'stock' | 'artwork' | 'prep' | 'make' | 'send';
// you = someone here has to act; wait = it is with a supplier, printer, machine or decorator; go = everything before it is finished; todo = not yet; skip = this order does not need it
export type StepState = 'done' | 'you' | 'wait' | 'go' | 'todo' | 'skip';
export type Act = 'match' | 'po' | 'bookin' | 'release' | 'artwork' | 'logo' | 'prints' | 'production' | 'send' | 'movements' | 'qc' | 'dispatch' | 'packed' | 'pen' | 'shelf' | 'open';
export type ShelfState = 'check' | 'found' | 'missing';   // DecoNetwork says the stock is in: nobody has looked, it is there, or it is not
// soft = worth doing, but the order can be made without it
export interface Step { id: StepId; state: StepState; title: string; sub: string; act: Act; soft?: boolean }
export interface Next { at: StepId; bucket: 'you' | 'wait' | 'go'; title: string; sub: string; act: Act; others: number }

export const STEPS: { id: StepId; label: string }[] = [{ id: 'stock', label: 'Stock' }, { id: 'artwork', label: 'Artwork' }, { id: 'prep', label: 'Logo prep' }, { id: 'make', label: 'Make' }, { id: 'send', label: 'Send' }];
export const STATE_WORDS: Record<StepState, string> = { done: 'done', you: 'needs you', wait: 'waiting', go: 'ready', todo: 'not yet', skip: 'not needed' };
export const ACT_LABEL: Record<Act, string> = { match: 'Link supplier', po: 'Create PO', bookin: 'Book in', release: 'Open order', artwork: 'Check artwork', logo: 'Check the logo', prints: 'Open prints', production: 'Open production', send: 'Send to decorator', movements: 'Open consignment', qc: 'Record the check', dispatch: 'Pack', packed: 'See where it is', pen: 'See why', shelf: 'Check the shelf', open: 'Open order' };

export interface OrderFacts {
  scope: string; buying?: BuyingRow; noSupplier: number; po?: { expected: string | null; late: boolean } | null;
  art?: ArtworkStatusRow; prep?: PreprodRow | null; logosToReview: number; swatchesOut: number; tp?: TpOrderRow | null; inPen: boolean; shelf?: ShelfState;
  sending?: Pick<QueueRow, 'stage' | 'is_collection' | 'shipping_method' | 'parcels' | 'parcels_printed'>;
}
export type BoardOrder = Pick<OrderRow, 'order_status' | 'decoration_methods' | 'units_needed' | 'units_short' | 'status_reason'>;

const PAST_STOCK = ['ready_for_production', 'in_production', 'quality_check', 'ready_for_dispatch', 'dispatched'], BEING_MADE = ['in_production', 'quality_check', 'ready_for_dispatch', 'dispatched'];
const day = (iso: string | null | undefined) => (iso ? new Date(iso.slice(0, 10) + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '');
const items = (n: number) => plural(n, 'item');

function stock(o: BoardOrder, f: OrderFacts): Omit<Step, 'id'> {
  const b = f.buying, in_: Omit<Step, 'id'> = { state: 'done', title: 'Stock is in', sub: '', act: 'open' };
  if (f.shelf === 'check') return { state: 'you', title: 'Check the shelf', sub: 'DecoNetwork says this is in stock', act: 'shelf', soft: true };   // it can be made without an answer
  if (PAST_STOCK.includes(o.order_status) || o.order_status === 'stock_allocated') return in_;
  const status = b?.buying_status ?? (o.units_short > 0 ? 'requires_po' : o.units_needed > 0 ? 'received' : 'awaiting');
  if (status === 'requires_po') {
    if (f.noSupplier > 0) return { state: 'you', title: 'No supplier linked', sub: `${items(f.noSupplier)} to match`, act: 'match' };
    const n = b?.units_to_buy || o.units_short; return { state: 'you', title: 'Stock not ordered', sub: n > 0 ? `${items(n)} to buy` : 'Needs a purchase order', act: 'po' };
  }
  if (status === 'received') return o.order_status === 'awaiting_stock' ? { state: 'you', title: 'Stock is here', sub: 'DecoNetwork still says it is waiting', act: 'release' } : in_;
  if (f.shelf === 'missing' && b && b.units_on_order === 0) return { state: 'you', title: 'Has it come in?', sub: 'Say when it is on the shelf', act: 'open' };
  const when = f.po?.expected ? (f.po.late ? `Late, was due ${day(f.po.expected)}` : `Expected ${day(f.po.expected)}`) : 'No delivery date yet';
  return { state: 'wait', title: status === 'partial' ? 'Part of the stock is here' : 'Waiting for stock', sub: status === 'partial' && b ? `${b.units_on_hand} of ${b.units_needed} in. ${when}` : when, act: 'bookin' };
}
function artwork(o: BoardOrder, f: OrderFacts): Omit<Step, 'id'> {
  if (o.decoration_methods.length === 0) return { state: 'skip', title: 'No decoration', sub: '', act: 'open' };
  const a = f.art, p = f.prep, ok: Omit<Step, 'id'> = { state: 'done', title: 'Artwork is ready', sub: a ? `${a.approved} of ${a.areas} approved` : '', act: 'artwork' };
  if (BEING_MADE.includes(o.order_status) || (a && a.blocking_issues === 0)) return ok;
  if (p && (p.prints === 'green' || p.prints === 'none') && (p.embroidery === 'green' || p.embroidery === 'none') && !(p.prints === 'none' && p.embroidery === 'none')) return ok;   // the prints are made and the stitching has been checked
  if (!a) return { state: 'you', title: 'No artwork yet', sub: 'Nothing has come from DecoNetwork', act: 'artwork', soft: true };
  return { state: 'you', title: (a.issue_types ?? '').includes('missing') ? 'Artwork missing' : 'Artwork not approved', sub: `${a.approved} of ${plural(a.areas, 'logo position')} approved`, act: 'artwork', soft: true };
}
function prep(o: BoardOrder, f: OrderFacts): Omit<Step, 'id'> {
  const p = f.prep;
  if (o.decoration_methods.length === 0 || (p && p.prints === 'none' && p.embroidery === 'none')) return { state: 'skip', title: 'Nothing to prepare', sub: '', act: 'open' };
  if (BEING_MADE.includes(o.order_status)) return { state: 'done', title: 'Logos are ready', sub: '', act: 'open' };
  if (!p) return { state: 'todo', title: 'Not worked out yet', sub: '', act: 'open' };
  const jobs: Omit<Step, 'id'>[] = [];
  if (p.embroidery === 'red' || p.embroidery === 'amber') jobs.push(
    f.logosToReview > 0 ? { state: 'you', title: 'Is this logo new?', sub: 'A new logo needs a swatch first', act: 'logo', soft: true }
      : f.swatchesOut > 0 ? { state: 'wait', title: 'Swatch on its way', sub: 'Waiting for it to be signed off', act: 'logo' }
        : { state: 'you', title: 'Embroidery not checked', sub: `${p.embroidery_approved} of ${p.embroidery_areas} approved`, act: 'open', soft: true });
  const made = `${p.prints_done} of ${plural(p.prints_items, 'print')} done`;
  if (p.prints === 'red') jobs.push({ state: 'you', title: 'Prints not started', sub: made, act: 'prints' }); else if (p.prints === 'amber') jobs.push({ state: 'wait', title: 'Prints being made', sub: made, act: 'prints' });
  return jobs.find((j) => j.state === 'you' && !j.soft) ?? jobs.find((j) => j.state === 'wait') ?? jobs[0] ?? { state: 'done', title: 'Logos are ready', sub: '', act: 'open' };
}
function make(o: BoardOrder, f: OrderFacts, before: boolean, unchecked: boolean): Omit<Step, 'id'> {
  const t = f.tp, s = t?.tp_status ?? '', who = t?.producer_name ?? 'the decorator', third = f.scope === 'third_party';
  if (['ready_for_dispatch', 'dispatched'].includes(o.order_status)) return { state: 'done', title: 'Made', sub: '', act: 'open' };
  if (o.order_status === 'quality_check') return { state: 'you', title: 'Quality check', sub: 'Made, and waiting to be checked', act: 'qc' };
  if (s && s !== 'cancelled') {
    if (s === 'exception') return { state: 'you', title: `Problem at ${who}`, sub: t?.movement_code ?? '', act: 'movements' };
    if (['draft', 'ready_to_send', 'picked', 'packed'].includes(s)) return { state: 'go', title: `Ready to go to ${who}`, sub: t?.movement_code ?? '', act: 'movements' };
    if (['returned', 'checked', 'closed'].includes(s)) return { state: 'done', title: `Back from ${who}`, sub: '', act: 'movements' };
    return { state: 'wait', title: `With ${who}`, sub: t?.expected_return_date ? `${t.is_return_overdue ? 'Was due back' : 'Due back'} ${day(t.expected_return_date)}` : 'No return date yet', act: 'movements' };
  }
  if (o.order_status === 'in_production') return { state: 'wait', title: 'Being made', sub: 'On the floor', act: 'production' };
  if (o.decoration_methods.length === 0) return { state: 'skip', title: 'Nothing to make', sub: '', act: 'open' };
  if (before) return { state: 'go', title: third ? 'Ready for a decorator' : 'Ready to make', sub: unchecked ? 'Its artwork is not approved yet' : 'Stock and logos are here', act: third ? 'send' : 'production' };
  return { state: 'todo', title: third ? 'Not sent yet' : 'Not started', sub: '', act: third ? 'send' : 'production' };
}

// An order that has been packed, and one that has left but is not marked as shipped in DecoNetwork yet.
const PACKED: Record<Way, string> = { collection: 'Packed, waiting for collection', courier: 'Packed, waiting for the courier', local: 'Packed, waiting for delivery', collated: 'Packed, waiting to be sent' };
const LEFT: Record<Way, string> = { collection: 'Gone, the customer has it', courier: 'Gone with the courier', local: 'Gone out for delivery', collated: 'Gone, it has been sent' };
function packed(s: OrderFacts['sending']): Omit<Step, 'id'> | null {
  if (s?.stage === 'with_courier') return { state: 'wait', title: LEFT[wayOf(s)], sub: 'Mark it as shipped in DecoNetwork', act: 'packed' };
  if (s?.stage !== 'packed') return null;
  const left = s.parcels - s.parcels_printed; return { state: 'wait', title: PACKED[wayOf(s)], sub: left > 0 ? (s.parcels === 1 ? 'Its label is not printed yet' : `${left} of ${s.parcels} labels are not printed yet`) : '', act: 'packed' };
}
export function stepsFor(o: BoardOrder, f: OrderFacts): Step[] {
  const over = (s: Omit<Step, 'id'>) => s.state === 'done' || s.state === 'skip' || s.soft === true;   // artwork nobody has approved never holds an order up
  const a = stock(o, f), b = artwork(o, f), c = prep(o, f), d = make(o, f, over(a) && over(b) && over(c), b.soft === true || c.soft === true);
  const ready = o.order_status === 'ready_for_dispatch', plain = d.state === 'skip' && a.state === 'done';
  const e: Omit<Step, 'id'> = ready ? packed(f.sending) ?? { state: 'go', title: 'Ready to send', sub: 'Pack it and print the label', act: 'dispatch' } : o.order_status === 'dispatched' ? { state: 'done', title: 'Sent', sub: '', act: 'open' }
    : plain ? { state: 'go', title: 'Nothing to make', sub: 'It can go straight to packing', act: 'open' } : { state: 'todo', title: 'Not yet', sub: '', act: 'dispatch' };
  return [{ id: 'stock', ...a }, { id: 'artwork', ...b }, { id: 'prep', ...c }, { id: 'make', ...d }, { id: 'send', ...e }];
}

// The one thing to say about an order. A stop comes first, then anything already being made or ready to leave, then the first step waiting for a person, then what can start, then what we are waiting for.
export function nextFor(o: BoardOrder, f: OrderFacts, steps: Step[] = stepsFor(o, f)): Next {
  const mine = steps.filter((s) => s.state === 'you');
  const say = (s: Step): Next => ({ at: s.id, bucket: s.state === 'you' ? 'you' : s.state === 'go' ? 'go' : 'wait', title: s.title, sub: s.sub, act: s.act, others: s.state === 'you' ? mine.length - 1 : mine.length });
  if (f.inPen) return { at: 'stock', bucket: 'you', title: 'In the holding pen', sub: 'Something has to be put right first', act: 'pen', others: 0 };
  if (o.order_status === 'on_hold' || o.order_status === 'blocked') return { at: 'stock', bucket: 'you', title: o.order_status === 'on_hold' ? 'On hold' : 'Blocked', sub: o.status_reason ?? 'No reason is recorded', act: 'open', others: 0 };
  const send = steps[4], made = steps[3];
  if (steps[0].act === 'shelf' && (made.state === 'go' || made.state === 'todo' || made.state === 'skip' || o.order_status === 'ready_for_dispatch')) return say(steps[0]);   // before anyone starts it
  if (o.order_status === 'ready_for_dispatch') return say(send);
  if (made.state === 'you' || made.state === 'wait' || made.state === 'go') return say(made);
  const s = mine[0] ?? steps.find((x) => x.state === 'go') ?? steps.find((x) => x.state === 'wait');
  return s ? say(s) : { at: 'stock', bucket: 'wait', title: 'Nothing to do yet', sub: '', act: 'open', others: 0 };
}

// Garments grouped by product and colour, with their sizes in order. The biggest group is the picture on the card.
export type SizeState = 'here' | 'coming' | 'buy' | 'made' | '';
export const SIZE_WORDS: Record<SizeState, string> = { here: 'here', coming: 'on its way', buy: 'to order', made: 'made', '': 'not allocated yet' };
export interface Garments { key: string; name: string; colour: string; shape: Shape; qty: number; skus: string[]; sizes: { size: string; qty: number; state: SizeState; sku: string | null }[]; text: string }
export function garmentsOf(lines: readonly OrderLineRow[], stockIsIn: boolean): Garments[] {
  const m = new Map<string, Garments>(), rank: SizeState[] = ['buy', '', 'coming', 'here', 'made'];
  for (const l of lines) {
    const t = readTitle(l.product_name), name = t?.name ?? l.product_name ?? 'Unnamed item', colour = l.colour ?? t?.colour ?? '', key = name + '|' + colour, size = sizeLabel(l.size ?? t?.size) || 'One size';
    const g = m.get(key) ?? { key, name, colour, shape: kindOf(name, l.garment_type ?? null).shape, qty: 0, skus: [], sizes: [], text: '' };
    const state: SizeState = l.qty_required > 0 && l.qty_produced >= l.qty_required ? 'made' : stockIsIn || (l.qty_required > 0 && l.qty_allocated_on_hand >= l.qty_required) ? 'here' : l.qty_shortage > 0 ? 'buy' : l.qty_allocated_incoming > 0 ? 'coming' : '';
    const had = g.sizes.find((s) => s.size === size); if (had) { had.qty += l.qty_required; if (rank.indexOf(state) < rank.indexOf(had.state)) had.state = state; } else g.sizes.push({ size, qty: l.qty_required, state, sku: l.sku });
    g.qty += l.qty_required; if (l.sku) g.skus.push(l.sku); g.text += ` ${l.product_name ?? ''} ${name} ${colour} ${l.sku ?? ''}`.toLowerCase(); m.set(key, g);
  }
  for (const g of m.values()) g.sizes.sort((a, b) => compareSizes(a.size, b.size));
  return [...m.values()].sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name));
}

// Every word has to be found. Words about the garment have to be found on the same garment, so "navy polo" does not find a navy hoodie with a red polo.
export function searchOrder(q: string, head: string, garments: readonly Garments[]): { hit: boolean; garment: Garments | null } {
  const words = q.toLowerCase().trim().split(/\s+/).filter(Boolean), h = head.toLowerCase(), rest = words.filter((w) => !h.includes(w));
  if (rest.length === 0) return { hit: true, garment: null };
  const g = garments.find((x) => rest.every((w) => x.text.includes(w))) ?? null; return { hit: !!g, garment: g };
}

export function dueWords(o: Pick<OrderRow, 'due_date' | 'days_to_due' | 'is_overdue'>): string {
  const d = o.days_to_due; if (!o.due_date || d === null) return 'No due date';
  return o.is_overdue || d < 0 ? (d < 0 ? `${plural(-d, 'day')} late` : 'Late') : d === 0 ? 'Due today' : d === 1 ? 'Due tomorrow' : `Due ${day(o.due_date)}`;
}

// The calendar: whole weeks from this one to the last due date. Late orders sit under today. Weekends show only when something is on them.
export interface Day<T> { iso: string; label: string; today: boolean; rows: T[] }
export interface Week<T> { label: string; days: Day<T>[]; count: number }
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function weeksOf<T extends { due_date: string | null }>(rows: readonly T[], now: Date, most = 10): { weeks: Week<T>[]; later: T[]; undated: T[] } {
  const today = iso(now), on = new Map<string, T[]>(), undated: T[] = []; let last = today;
  for (const r of rows) { if (!r.due_date) { undated.push(r); continue; } const d = r.due_date.slice(0, 10) < today ? today : r.due_date.slice(0, 10); on.set(d, [...(on.get(d) ?? []), r]); if (d > last) last = d; }
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7), 12), at = (n: number) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + n, 12);
  const weekend = [...on.keys()].some((d) => [0, 6].includes(new Date(d + 'T12:00:00').getDay())), weeks: Week<T>[] = []; let end = '';
  for (let w = 0; w < most && (w === 0 || iso(at(w * 7)) <= last); w++) {
    const days = Array.from({ length: weekend ? 7 : 5 }, (_, i) => { const d = at(w * 7 + i), k = iso(d); return { iso: k, label: day(k), today: k === today, rows: on.get(k) ?? [] }; }); end = iso(at(w * 7 + 6));
    weeks.push({ label: w === 0 ? 'This week' : w === 1 ? 'Next week' : `Week of ${at(w * 7).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`, days, count: days.reduce((n, d) => n + d.rows.length, 0) });
  }
  return { weeks, later: [...on.entries()].filter(([d]) => d > end).sort((a, b) => a[0].localeCompare(b[0])).flatMap(([, r]) => r), undated };
}
