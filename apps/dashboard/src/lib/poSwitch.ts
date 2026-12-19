import { deliveryFor, type ShipOption } from './supplierCompare';
import { belowMin, effectiveCost, shortOn, type PricedOffer } from './poSuggest';

// "Buy this order from ...": for the items a purchase order still needs, which suppliers hold a price for them, how much of the order each can cover,
// and what that part would cost with their delivery. It only advises, and the choice is a one-off for the purchase order: it never changes
// the usual (preferred) supplier in the catalogue. Items a supplier does not price stay with their usual supplier.
export interface SwitchNeed { sku: string; qty: number }
export interface SwitchChoice {
  supplier_id: string; supplier: string;
  covered: number; total: number; missing: string[];
  goods: number; delivery: number; deliveryKnown: boolean; cost: number;
  lowStock: string[]; underMinimum: string[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;

function merge(needs: readonly SwitchNeed[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const n of needs) if (n.qty > 0) m.set(n.sku, (m.get(n.sku) ?? 0) + n.qty);
  return m;
}

// Every supplier that prices at least one needed item, the one covering the most items first, then the cheapest.
export function switchChoices(needs: readonly SwitchNeed[], bySku: ReadonlyMap<string, PricedOffer[]>, shipping: readonly ShipOption[]): SwitchChoice[] {
  const merged = merge(needs); const skus = [...merged.keys()].sort();
  const names = new Map<string, string>();
  for (const sku of skus) for (const o of bySku.get(sku) ?? []) names.set(o.supplier_id, o.supplier);
  const out: SwitchChoice[] = [];
  for (const [id, name] of names) {
    const missing: string[] = [], lowStock: string[] = [], underMinimum: string[] = []; let goods = 0, covered = 0;
    for (const sku of skus) {
      const qty = merged.get(sku)!; const o = (bySku.get(sku) ?? []).find((x) => x.supplier_id === id);
      if (!o) { missing.push(sku); continue; }
      covered += 1; goods += effectiveCost(o, qty) * qty;
      if (shortOn(o, qty)) lowStock.push(sku);
      if (belowMin(o, qty)) underMinimum.push(sku);
    }
    goods = r2(goods); const d = deliveryFor(id, goods, shipping);
    out.push({ supplier_id: id, supplier: name, covered, total: skus.length, missing, goods, delivery: d.cost, deliveryKnown: d.known, cost: r2(goods + d.cost), lowStock, underMinimum });
  }
  return out.sort((a, b) => b.covered - a.covered || a.cost - b.cost || a.supplier.localeCompare(b.supplier));
}

// The Buy from picks that send every item the supplier prices to that supplier (item code -> supplier id). Other items are left alone.
export function switchPicks(supplierId: string, needs: readonly SwitchNeed[], bySku: ReadonlyMap<string, PricedOffer[]>): Record<string, string> {
  const picks: Record<string, string> = {};
  for (const sku of merge(needs).keys()) if ((bySku.get(sku) ?? []).some((o) => o.supplier_id === supplierId)) picks[sku] = supplierId;
  return picks;
}

// The Buy from picks that follow a supplier plan (item code -> supplier id), so a recommended plan can be put straight into the Raise purchase orders box.
export function planPicks(plan: { baskets: readonly { supplier_id: string; lines: readonly { sku: string }[] }[] }): Record<string, string> {
  const picks: Record<string, string> = {};
  for (const b of plan.baskets) for (const l of b.lines) picks[l.sku] = b.supplier_id;
  return picks;
}

export function samePicks(a: Readonly<Record<string, string>>, b: Readonly<Record<string, string>>): boolean {
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => a[k] === b[k]);
}

// Why an item has no Buy from list: nobody else holds a price for it.
export function noChoiceNote(sku: string, bySku: ReadonlyMap<string, PricedOffer[]>): string | null {
  const offers = bySku.get(sku) ?? [];
  if (offers.length === 0) return 'No supplier has a price for this item yet';
  if (offers.length === 1) return `Only ${offers[0].supplier} has a price for this item`;
  return null;
}
