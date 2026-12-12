import { offersBySku, type Offer } from './supplierCompare';

// Which supplier to suggest for each item on a purchase order. It only advises: the person decides.
// The suggestion is the cheapest priced offer for the item (a tie goes to the preferred supplier). Delivery charges and minimum orders are not
// counted per item; the Cheapest supplier tab in Purchasing weighs those up for a whole basket.
export type PricedOffer = Offer & { cost: number };
export interface Suggestion { sku: string; options: PricedOffer[]; cheapest: PricedOffer; current: PricedOffer | null; better: boolean; saving: number }

export function buildSuggestions(offers: readonly Offer[]): Map<string, PricedOffer[]> {
  const by = offersBySku(offers);
  for (const v of by.values()) v.sort((a, b) => a.cost - b.cost || Number(b.is_preferred) - Number(a.is_preferred) || a.supplier.localeCompare(b.supplier));
  return by;
}

// `currentSupplierId` is the supplier the PO plan currently uses for the item (null when it has none yet).
export function suggestFor(sku: string, currentSupplierId: string | null, bySku: ReadonlyMap<string, PricedOffer[]>): Suggestion | null {
  const options = bySku.get(sku) ?? [];
  if (options.length === 0) return null;
  const cheapest = options[0];
  const current = currentSupplierId ? options.find((o) => o.supplier_id === currentSupplierId) ?? null : null;
  const better = !!current ? cheapest.supplier_id !== current.supplier_id && cheapest.cost < current.cost - 0.005 : !currentSupplierId;
  const saving = current && better ? Math.round((current.cost - cheapest.cost) * 100) / 100 : 0;
  return { sku, options, cheapest, current, better, saving };
}
