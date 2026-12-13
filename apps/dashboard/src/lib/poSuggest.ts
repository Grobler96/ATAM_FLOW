import { deliveryFor, offersBySku, type Offer, type ShipOption } from './supplierCompare';

// Which supplier to suggest for each item on a purchase order. It only advises: the person decides (the Buy from list on every line always works).
// For the quantity wanted, a supplier is weighed on its real cost per unit: an item with a minimum quantity above what we need costs the whole minimum.
// A supplier whose known stock is short of the quantity is only suggested when nobody else can supply it. Delivery is weighed up over the whole order
// by `weighUp`, because it depends on the basket, not the item.
export type PricedOffer = Offer & { cost: number };
export interface Suggestion { sku: string; options: PricedOffer[]; cheapest: PricedOffer; current: PricedOffer | null; better: boolean; saving: number }

const r2 = (n: number) => Math.round(n * 100) / 100;
export const shortOn = (o: Offer, qty: number) => o.stock != null && o.stock < qty;
export const belowMin = (o: Offer, qty: number) => (o.min_qty ?? 1) > qty;
// What one unit really costs when we buy `qty`: the minimum quantity is paid for even if we only need fewer.
export const effectiveCost = (o: PricedOffer, qty: number) => (qty > 0 ? (o.cost * Math.max(qty, o.min_qty ?? 1)) / qty : o.cost);

export function buildSuggestions(offers: readonly Offer[]): Map<string, PricedOffer[]> {
  const by = offersBySku(offers);
  for (const v of by.values()) v.sort((a, b) => a.cost - b.cost || Number(b.is_preferred) - Number(a.is_preferred) || a.supplier.localeCompare(b.supplier));
  return by;
}

// `currentSupplierId` is the supplier the PO plan currently uses for the item (null when it has none yet). `qty` is how many we need (default 1).
export function suggestFor(sku: string, currentSupplierId: string | null, bySku: ReadonlyMap<string, PricedOffer[]>, qty = 1): Suggestion | null {
  const all = bySku.get(sku) ?? [];
  if (all.length === 0) return null;
  const options = [...all].sort((a, b) => effectiveCost(a, qty) - effectiveCost(b, qty) || Number(b.is_preferred) - Number(a.is_preferred) || a.supplier.localeCompare(b.supplier));
  const cheapest = options.find((o) => !shortOn(o, qty)) ?? options[0];
  const current = currentSupplierId ? options.find((o) => o.supplier_id === currentSupplierId) ?? null : null;
  const better = !!current ? cheapest.supplier_id !== current.supplier_id && (effectiveCost(cheapest, qty) < effectiveCost(current, qty) - 0.005 || (shortOn(current, qty) && !shortOn(cheapest, qty))) : !currentSupplierId;
  const saving = current && better ? Math.max(0, r2(effectiveCost(current, qty) - effectiveCost(cheapest, qty))) : 0;
  return { sku, options, cheapest, current, better, saving };
}

export interface BasketLine { sku: string; qty: number; supplierId: string | null }
export interface Weigh { goods: number; delivery: number; total: number; suppliers: number }
export interface WeighUp { asPlanned: Weigh; ifSwitched: Weigh; worthIt: boolean; saving: number }

// The whole order as planned, against every item bought from its suggested supplier: goods plus each supplier's delivery (free once their
// "free over" amount is reached). Switching only "pays" when the total, delivery included, is lower.
export function weighUp(lines: readonly BasketLine[], bySku: ReadonlyMap<string, PricedOffer[]>, shipping: readonly ShipOption[]): WeighUp {
  const total = (pick: (l: BasketLine) => PricedOffer | undefined): Weigh => {
    const goods = new Map<string, number>();
    for (const l of lines) { const o = pick(l); if (o) goods.set(o.supplier_id, (goods.get(o.supplier_id) ?? 0) + effectiveCost(o, l.qty) * l.qty); }
    let g = 0, d = 0; for (const [id, v] of goods) { g += v; d += deliveryFor(id, v, shipping).cost; }
    return { goods: r2(g), delivery: r2(d), total: r2(g + d), suppliers: goods.size };
  };
  const planned = total((l) => bySku.get(l.sku)?.find((o) => o.supplier_id === l.supplierId));
  const switched = total((l) => suggestFor(l.sku, l.supplierId, bySku, l.qty)?.cheapest);
  const saving = r2(planned.total - switched.total);
  return { asPlanned: planned, ifSwitched: switched, worthIt: saving >= 0.01, saving };
}
