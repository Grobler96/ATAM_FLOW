import type { OrderLineRow, OrderRow, PoLineRow, PoRow } from '../data/types';
import { incomingPos, poLabel } from './poWhy';

// "Why is this order stuck?": a plain-English reason and the next step, worked out from what Flow already knows. It only explains.
// Nothing here changes an order. Only orders that are not moving are explained (awaiting stock, on hold).
type Ord = Pick<OrderRow, 'order_status' | 'status_reason' | 'is_overdue' | 'days_to_due'>;
type Line = Pick<OrderLineRow, 'sku' | 'colour' | 'size' | 'qty_required' | 'qty_produced' | 'qty_allocated_on_hand' | 'qty_allocated_incoming' | 'qty_shortage'>;
type PoLine = Pick<PoLineRow, 'po_id' | 'sku' | 'qty_outstanding'>;
type Po = Pick<PoRow, 'po_id' | 'po_ref' | 'origin' | 'supplier' | 'expected_date' | 'delivery_status'>;

export interface Stuck { title: string; points: string[]; next: string | null }

const item = (l: Line) => `${l.sku ?? 'item'}${[l.colour, l.size].filter(Boolean).length ? ` (${[l.colour, l.size].filter(Boolean).join(', ')})` : ''}`;
const list = (xs: string[], n = 4) => xs.slice(0, n).join(', ') + (xs.length > n ? ` and ${xs.length - n} more` : '');

export function whyStuck(o: Ord, lines: readonly Line[], poLines: readonly PoLine[], pos: readonly Po[]): Stuck | null {
  if (o.order_status === 'on_hold') {
    return { title: 'This order is on hold', points: [o.status_reason ? `The reason given: ${o.status_reason}.` : 'No reason is recorded on the order.'], next: 'Nothing will be planned for it until the hold is lifted.' };
  }
  if (o.order_status !== 'awaiting_stock') return null;

  const open = lines.filter((l) => l.qty_required - l.qty_produced > 0);
  const short = open.filter((l) => l.qty_shortage > 0);
  const coming = open.filter((l) => l.qty_shortage <= 0 && l.qty_allocated_incoming > 0);
  const points: string[] = [];

  if (short.length > 0) {
    const units = short.reduce((t, l) => t + l.qty_shortage, 0);
    points.push(`${units} unit${units === 1 ? '' : 's'} across ${short.length} item${short.length === 1 ? '' : 's'} still need buying: ${list(short.map(item))}.`);
  }
  if (coming.length > 0) {
    const bySku = new Map<string, string>();
    for (const l of coming) { const p = incomingPos(l.sku, poLines, pos)[0]; if (p && !bySku.has(p.po_ref)) bySku.set(p.po_ref, poLabel(p)); }
    points.push(bySku.size > 0 ? `${coming.length} item${coming.length === 1 ? ' is' : 's are'} reserved from stock on its way: ${[...bySku.values()].join('; ')}.` : `${coming.length} item${coming.length === 1 ? ' is' : 's are'} reserved from stock on its way, but no purchase order shows for ${coming.length === 1 ? 'it' : 'them'} yet.`);
  }
  if (short.length === 0 && coming.length === 0) {
    points.push('All the stock for this order is already reserved from the shelf, so Flow is not waiting on anything.');
    points.push('DecoNetwork still shows it as waiting for stock or a purchase order, and that is what keeps it here.');
  }
  if (o.status_reason) points.push(`DecoNetwork's note: ${o.status_reason}.`);
  if (o.is_overdue) points.push('It is already past its due date.');
  else if (o.days_to_due != null && o.days_to_due <= 3) points.push(`It is due in ${Math.max(0, o.days_to_due)} day${o.days_to_due === 1 ? '' : 's'}.`);

  const next = short.length > 0
    ? 'Raise a purchase order for the missing items (Purchasing, Raise purchase orders). It will move on when the stock arrives.'
    : coming.length > 0
      ? 'Wait for the delivery, or chase the supplier if it is late. If you really can start now, use Release to production.'
      : 'If it really is ready to make, use Release to production. Flow keeps it released even though DecoNetwork still says waiting.';
  return { title: 'Why this order is stuck in Awaiting stock', points, next };
}
