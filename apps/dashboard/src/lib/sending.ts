import type { ParcelRow, QueueRow } from './dispatch';
import type { Garments } from './orderBoard';

// Pack and send: what to tick before an order is packed, and how packed orders leave.
export interface PackTile { key: string; name: string; what: string; qty: number; shape: Garments['shape']; colour: string }
export const packTiles = (garments: readonly Garments[]): PackTile[] => garments.flatMap((g) => g.sizes.filter((s) => s.qty > 0).map((s) => ({ key: g.key + '|' + s.size, name: g.name, what: [g.colour, s.size].filter(Boolean).join(', '), qty: s.qty, shape: g.shape, colour: g.colour })));

export interface SendGroups { ready: QueueRow[]; person: QueueRow[]; blocked: QueueRow[]; packed: QueueRow[]; gone: QueueRow[] }
const soon = (a: QueueRow, b: QueueRow) => (a.due_date ?? '9').localeCompare(b.due_date ?? '9') || a.order_ref.localeCompare(b.order_ref);
export function groupQueue(rows: readonly QueueRow[], waiting: ReadonlySet<string>): SendGroups {
  const g: SendGroups = { ready: [], person: [], blocked: [], packed: [], gone: [] };
  for (const r of [...rows].sort(soon)) if (r.stage === 'ready') g.ready.push(r); else if (r.stage === 'blocked') g[waiting.has(r.order_id) ? 'person' : 'blocked'].push(r); else if (r.stage === 'packed') g.packed.push(r); else if (r.stage === 'with_courier' && !r.shipped_at) g.gone.push(r);
  return g;
}

export type Way = 'collection' | 'local' | 'collated' | 'courier';
export const wayOf = (r: Pick<QueueRow, 'is_collection' | 'shipping_method'>): Way => { const m = (r.shipping_method ?? '').toLowerCase(); return r.is_collection || /collect(ion)?\b/.test(m) ? 'collection' : /collated/.test(m) ? 'collated' : /local/.test(m) ? 'local' : 'courier'; };
export const LEAVES: Record<Way, string> = { collection: 'Customer collected', local: 'Out for delivery', collated: 'Sent', courier: 'Courier has them' };
export interface Shelf { method: string; way: Way; orders: QueueRow[]; parcels: ParcelRow[] }
// One card for each way of leaving, with the parcels that have not gone yet.
export function shelves(packed: readonly QueueRow[], parcels: readonly ParcelRow[]): Shelf[] {
  const m = new Map<string, Shelf>();
  for (const r of packed) { const way = wayOf(r), method = way === 'collection' ? 'Collection' : r.shipping_method ?? 'No delivery method', s = m.get(method) ?? { method, way, orders: [], parcels: [] }; s.orders.push(r); s.parcels.push(...parcels.filter((p) => p.order_id === r.order_id && p.status === 'packed')); m.set(method, s); }
  return [...m.values()].sort((a, b) => b.parcels.length - a.parcels.length || a.method.localeCompare(b.method));
}
