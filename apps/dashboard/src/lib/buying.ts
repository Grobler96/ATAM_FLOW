import type { Tone } from '../ui/primitives';
import type { Light } from './preproduction';

// Where an order's stock has got to, in buying terms (public.ui_order_buying, judged per order).
export type BuyingStatus = 'requires_po' | 'awaiting' | 'partial' | 'received';
export interface BuyingRow { order_id: string; units_needed: number; units_on_hand: number; units_on_order: number; units_to_buy: number; buying_status: BuyingStatus }

export const BUYING_LABEL: Record<BuyingStatus, string> = { requires_po: 'Requires PO', awaiting: 'Awaiting stock', partial: 'Partial stock', received: 'Stock received' };
export const BUYING_TONE: Record<BuyingStatus, Tone> = { requires_po: 'high', awaiting: 'medium', partial: 'medium', received: 'good' };
// Order of "how far to go": Requires PO first, so the sort brings what needs buying to the top.
export const BUYING_RANK: Record<BuyingStatus, number> = { requires_po: 0, awaiting: 1, partial: 2, received: 3 };

// The pre-production stock light follows it: amber until all the stock is booked in, then green.
export const buyingLight = (s: BuyingStatus | undefined): Light | null => (s ? (s === 'received' ? 'green' : 'amber') : null);

// A sentence for the order drawer or a tooltip.
export function buyingWords(r: BuyingRow): string {
  const n = (x: number) => x.toLocaleString('en-GB');
  switch (r.buying_status) {
    case 'requires_po': return `${n(r.units_to_buy || Math.max(r.units_needed - r.units_on_hand - r.units_on_order, 0))} garment${r.units_to_buy === 1 ? '' : 's'} still need a purchase order.`;
    case 'awaiting': return `A purchase order is raised for ${n(r.units_on_order)} garment${r.units_on_order === 1 ? '' : 's'}; none have arrived for this order yet.`;
    case 'partial': return `${n(r.units_on_hand)} on our shelf for this order, ${n(r.units_on_order)} still on purchase orders.`;
    default: return 'All the stock for this order is in.';
  }
}
