import type { BuyLineRow, PoLineRow, PoRow, StockRow } from '../data/types';
import { compareSizes, kindOf, sizeLabel, type Shape } from './catalogueBrowse';
import { normText } from './itemsToSetUp';

// What is on its way, what may already be here, and what still needs buying. Everything on the front of Purchasing is worked out here.
export type Pic = Shape | 'logo';
export interface Item { name: string; colour: string; size: string; shape: Pic }
export type StockInfo = Pick<StockRow, 'sku' | 'product_name' | 'garment_type' | 'colour' | 'size'>;
type Described = { sku: string | null; product_name: string | null; colour: string | null; size: string | null };

const FINISHED = new Set(['received', 'cancelled', 'closed', 'draft']);
const DAY = 86400000;
export const dayOf = (iso: string): number => Date.parse(iso.slice(0, 10) + 'T00:00:00Z');
const todayOf = (now: Date): number => Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());

// Embroidery and printing bought from a decorator is on purchase orders too, but it is work, not stock.
export const isDecoration = (sku: string | null | undefined): boolean => /^(emb|embroidery|print|dtf)$/i.test((sku ?? '').trim());

// DecoNetwork's purchase order lines have no colour or size, so they come from the stock list under the same item code.
export function describe(l: Described, stock: ReadonlyMap<string, StockInfo>): Item {
  const s = l.sku ? stock.get(l.sku) : undefined, name = (l.product_name ?? s?.product_name ?? l.sku ?? 'Item').trim().replace(/\s+/g, ' ');
  if (isDecoration(l.sku)) return { name, colour: 'Decoration, not stock', size: '', shape: 'logo' };
  return { name, colour: (l.colour ?? s?.colour ?? '').trim(), size: sizeLabel(l.size ?? s?.size ?? ''), shape: kindOf(name, s?.garment_type ?? null).shape };
}
export const stockBySku = <T extends StockInfo>(rows: readonly T[]): Map<string, T> => new Map(rows.map((r) => [r.sku, r]));

export interface Bundle extends Omit<Item, 'size'> { key: string; qty: number }
// Lines put together by product and colour, the biggest first.
export function bundle(lines: readonly { item: Item; qty: number }[]): Bundle[] {
  const m = new Map<string, Bundle>();
  for (const { item, qty } of lines) { const key = normText(item.name) + '|' + normText(item.colour), b = m.get(key); if (b) b.qty += qty; else m.set(key, { key, name: item.name, colour: item.colour, shape: item.shape, qty }); }
  return [...m.values()].sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name));
}

export type DeliveryState = 'maybe' | 'late' | 'chased' | 'due' | 'here';
export interface Delivery { po: PoRow; state: DeliveryState; supplier: string; items: Bundle[]; day: number; service: boolean }
type Named = { id: string; name: string };
export const supplierName = (p: Pick<PoRow, 'supplier' | 'supplier_ref_id'>, suppliers: readonly Named[]): string => suppliers.find((s) => s.id === p.supplier_ref_id)?.name ?? p.supplier ?? 'Unknown supplier';
// Flow's own orders go by their own status; DecoNetwork's only have a delivery status.
export const stillComing = (p: PoRow): boolean => (p.units_outstanding ?? 0) > 0 && !FINISHED.has((p.origin === 'atam_flow' ? p.po_status : p.delivery_status) ?? '');
// The order to count them in: the latest one due so far first (it is the likeliest to be on the floor), then what is due next.
export function countingOrder<T extends Pick<PoRow, 'expected_date' | 'po_ref'>>(pos: readonly T[], now = new Date()): T[] {
  const today = todayOf(now), rank = (p: T) => (p.expected_date ? dayOf(p.expected_date) : null), group = (d: number | null) => (d === null ? 2 : d <= today ? 0 : 1);
  return [...pos].sort((a, b) => { const x = rank(a), y = rank(b); return group(x) - group(y) || (group(x) === 0 ? y! - x! : (x ?? 0) - (y ?? 0)) || a.po_ref.localeCompare(b.po_ref); });
}

export interface DeliveryInput { pos: readonly PoRow[]; lines: readonly PoLineRow[]; stock: ReadonlyMap<string, StockInfo>; suppliers: readonly Named[]; chased: ReadonlySet<string>; lastNews: string | null }
// Late, and due on or after the day DecoNetwork last told Flow about deliveries: it may have arrived without Flow hearing.
export function readDeliveries(x: DeliveryInput): Delivery[] {
  const mine = new Map<string, PoLineRow[]>(); for (const l of x.lines) if (!l.removed_at) { const a = mine.get(l.po_id); if (a) a.push(l); else mine.set(l.po_id, [l]); }
  const news = x.lastNews ? dayOf(x.lastNews) : null, out: Delivery[] = [];
  for (const po of x.pos) {
    if (!po.expected_date) continue;
    const day = dayOf(po.expected_date), arrived = news !== null && day >= news && (po.units_outstanding ?? 0) === 0 && (po.units_received ?? 0) > 0 && po.delivery_status === 'received' && !!po.actual_delivery && dayOf(po.actual_delivery) > news;
    if (!arrived && !stillComing(po)) continue;
    const ls = mine.get(po.po_id) ?? [], items = bundle(ls.map((l) => ({ item: describe(l, x.stock), qty: arrived ? l.qty_expected : l.qty_outstanding })).filter((l) => l.qty > 0));
    out.push({ po, day, items, supplier: supplierName(po, x.suppliers), service: ls.length > 0 && ls.every((l) => isDecoration(l.sku)),
      state: arrived ? 'here' : !po.is_late ? 'due' : x.chased.has(po.po_id) ? 'chased' : news !== null && day >= news ? 'maybe' : 'late' });
  }
  return out.sort((a, b) => a.day - b.day || a.po.units_outstanding - b.po.units_outstanding || a.po.po_ref.localeCompare(b.po.po_ref));
}
// The order to go through them: the newest first (it is the likeliest to be on the floor), then the biggest.
export const toCheck = (ds: readonly Delivery[], skipped: ReadonlySet<string>): Delivery[] => ds.filter((d) => d.state === 'maybe' && !skipped.has(d.po.po_id)).sort((a, b) => b.day - a.day || b.po.units_outstanding - a.po.units_outstanding);

export interface DayColumn { key: string; kind: 'before' | 'day' | 'today' | 'after'; day: number | null; units: number; deliveries: Delivery[]; more: number; quiet: boolean }
// Columns for the picture. The oldest late days share one column, and so do the furthest-off ones.
export function dayColumns(ds: readonly Delivery[], lastNews: string | null, now = new Date(), most = { late: 8, due: 4, stack: 7 }): DayColumn[] {
  const today = todayOf(now), news = lastNews ? dayOf(lastNews) : null, days = [...new Set(ds.map((d) => d.day))].sort((a, b) => a - b);
  const past = days.filter((d) => d < today), next = days.filter((d) => d > today), from = past.length > most.late ? past[past.length - most.late] : -Infinity, to = next.length > most.due ? next[most.due - 1] : Infinity;
  const units = (l: readonly Delivery[]) => l.reduce((t, d) => t + (d.state === 'here' ? d.po.units_ordered : d.po.units_outstanding), 0);
  const col = (day: number, kind: DayColumn['kind']): DayColumn => { const l = ds.filter((d) => d.day === day), cut = l.length > most.stack ? l.slice(-(most.stack - 1)) : l; return { key: String(day), kind, day, units: units(l), deliveries: cut, more: l.length - cut.length, quiet: news !== null && today - news >= DAY && day >= news && day < today }; };
  const lump = (kind: 'before' | 'after', l: Delivery[]): DayColumn[] => (l.length ? [{ key: kind, kind, day: kind === 'before' ? from : to, units: units(l), deliveries: [], more: l.length, quiet: false }] : []);
  return [...lump('before', ds.filter((d) => d.day < from)), ...past.filter((d) => d >= from).map((d) => col(d, 'day')), col(today, 'today'), ...next.filter((d) => d <= to).map((d) => col(d, 'day')), ...lump('after', ds.filter((d) => d.day > to))];
}

// ---- What still needs buying ----
export interface Twin { sku: string; code: string; item: Item; need: number; coming: number; take: number }
export interface Basket { id: string | null; name: string; lines: BuyLineRow[]; need: number; cost: number; noCost: number; orders: string[]; items: Bundle[]; skus: number; exact: Record<string, number>; exactUnits: number; exactCost: number; twins: Twin[]; twinUnits: number }
const itemKey = (i: Item): string | null => (i.colour && i.size ? [i.name, i.colour, i.size].map(normText).join('|') : null);

// One basket for each supplier. `coming` is what is still to arrive on orders the buying list does not count, so the same thing is not bought twice.
export function readBaskets(buy: readonly BuyLineRow[], coming: readonly PoLineRow[], stock: ReadonlyMap<string, StockInfo>): Basket[] {
  const left = new Map<string, number>(), byKey = new Map<string, { sku: string; qty: number }[]>();
  for (const l of coming) if (l.sku && l.qty_outstanding > 0 && !isDecoration(l.sku)) left.set(l.sku, (left.get(l.sku) ?? 0) + l.qty_outstanding);
  const seen = new Set<string>(); for (const l of coming) if (l.sku && left.has(l.sku) && !seen.has(l.sku)) { seen.add(l.sku); const k = itemKey(describe(l, stock)); if (k) { const a = byKey.get(k), v = { sku: l.sku, qty: left.get(l.sku)! }; if (a) a.push(v); else byKey.set(k, [v]); } }
  const groups = new Map<string, BuyLineRow[]>(); for (const l of buy) { const k = l.supplier && l.supplier_id ? l.supplier_id : ''; const g = groups.get(k); if (g) g.push(l); else groups.set(k, [l]); }
  return [...groups].map(([id, lines]) => {
    const need = new Map<string, { qty: number; cost: number; item: Item }>(); for (const l of lines) { const n = need.get(l.sku); if (n) n.qty += l.qty_needed; else need.set(l.sku, { qty: l.qty_needed, cost: l.unit_cost ?? 0, item: describe(l, stock) }); }
    const b: Basket = { id: id || null, name: id ? lines[0].supplier! : 'No supplier yet', lines, need: 0, cost: 0, noCost: 0, orders: [...new Set(lines.map((l) => l.order_id))], items: [], skus: need.size, exact: {}, exactUnits: 0, exactCost: 0, twins: [], twinUnits: 0 };
    for (const [sku, n] of need) {
      b.need += n.qty; b.cost += n.qty * n.cost; const here = Math.min(n.qty, left.get(sku) ?? 0);
      if (here > 0) { b.exact[sku] = here; b.exactUnits += here; b.exactCost += here * n.cost; continue; }
      const k = itemKey(n.item), other = k ? (byKey.get(k) ?? []).filter((o) => o.sku !== sku && o.qty > 0) : [], out = other.reduce((t, o) => t + o.qty, 0);
      if (out > 0) { const take = Math.min(n.qty, out); b.twins.push({ sku, code: other[0].sku, item: n.item, need: n.qty, coming: out, take }); b.twinUnits += take; let t = take; for (const o of other) { const u = Math.min(t, o.qty); o.qty -= u; t -= u; } }
    }
    b.noCost = new Set(lines.filter((l) => l.unit_cost === null).map((l) => l.sku)).size;
    b.twins.sort((x, y) => x.item.name.localeCompare(y.item.name) || x.item.colour.localeCompare(y.item.colour) || compareSizes(x.item.size, y.item.size));
    return b;
  }).sort((x, y) => Number(x.id === null) - Number(y.id === null) || y.need - x.need || x.name.localeCompare(y.name));
}
export interface BasketView { qty: number; cost: number; items: Bundle[]; leaveOut: Record<string, number> }
// A basket with what the person has chosen to leave out taken off.
export function basketView(b: Basket, stock: ReadonlyMap<string, StockInfo>, opts: { putBack: boolean; dropTwins: boolean }): BasketView {
  const leaveOut: Record<string, number> = { ...(opts.putBack ? {} : b.exact), ...(opts.dropTwins ? Object.fromEntries(b.twins.map((t) => [t.sku, t.take])) : {}) };
  const lines = trimLines(b.lines, leaveOut);
  return { qty: lines.reduce((t, l) => t + l.qty_needed, 0), cost: lines.reduce((t, l) => t + l.qty_needed * (l.unit_cost ?? 0), 0), items: bundle(lines.map((l) => ({ item: describe(l, stock), qty: l.qty_needed }))), leaveOut };
}

// Takes an amount of each item code off the buying list. The late delivery goes to the orders due first, so those are the ones that no longer need it bought.
// The database shares a part order out the same way (options.quantities).
export function trimLines(lines: readonly BuyLineRow[], leaveOut: Readonly<Record<string, number>>, dueOf: (orderId: string) => string | null = () => null): BuyLineRow[] {
  const left = new Map(Object.entries(leaveOut).filter(([, n]) => n > 0)); if (left.size === 0) return [...lines];
  const due = (l: BuyLineRow) => dueOf(l.order_id) ?? '9999', cut = new Map<BuyLineRow, number>();
  for (const l of [...lines].sort((a, b) => due(a).localeCompare(due(b)) || b.order_line_id.localeCompare(a.order_line_id))) { const n = Math.min(left.get(l.sku) ?? 0, l.qty_needed); if (n > 0) { cut.set(l, n); left.set(l.sku, left.get(l.sku)! - n); } }
  return lines.map((l) => (cut.has(l) ? { ...l, qty_needed: l.qty_needed - cut.get(l)! } : l)).filter((l) => l.qty_needed > 0);
}

export const andList = (l: readonly string[]): string => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}` : l[0] ?? '');
export const dayWords = (day: number, now = new Date()): string => { const d = new Date(day); return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC', ...(d.getUTCFullYear() === now.getFullYear() || Math.abs(day - now.getTime()) < 60 * DAY ? {} : { year: 'numeric' }) }); };
