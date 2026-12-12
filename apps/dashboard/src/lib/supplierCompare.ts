// Which supplier should we buy from? Compares suppliers on what the order really costs: the goods at each supplier's price, plus that supplier's delivery
// (their default delivery option, free once the goods reach its "free over" amount), and flags a supplier's minimum order and how long they take.
// Prices are per unit and before VAT. This only advises: a person decides, and "preferred supplier" on the catalogue is still what raises a PO.
export interface Offer { supplier_id: string; supplier: string; sku: string; cost: number | null; is_preferred: boolean; min_qty?: number | null; stock?: number | null }
export interface SupplierInfo { id: string; name: string; lead_time_days: number | null; min_order_value: number | null }
export interface ShipOption { supplier_id: string; cost: number; free_over: number | null; lead_time_days: number | null; is_default: boolean; is_active: boolean }
export interface Need { sku: string; qty: number }
export interface Delivery { cost: number; free: boolean; days: number | null; known: boolean }
export interface Basket { supplier_id: string; supplier: string; lines: { sku: string; qty: number; cost: number }[]; missing: string[]; goods: number; delivery: Delivery; total: number; lead_days: number | null; below_minimum: number | null; complete: boolean }
export interface Plan { name: 'single' | 'split' | 'current'; baskets: Basket[]; goods: number; delivery: number; total: number; uncovered: string[]; parcels: number }
export interface Comparison { baskets: Basket[]; current: Plan; split: Plan; best_single: Basket | null; recommended: Plan; recommended_kind: 'current' | 'single' | 'split'; saving: number }

// A split into several suppliers must save at least this much (£) to be worth the extra parcels and purchase orders.
export const SPLIT_MIN_SAVING = 5;
const r2 = (n: number) => Math.round(n * 100) / 100;

export function deliveryFor(supplierId: string, goods: number, shipping: readonly ShipOption[]): Delivery {
  const opts = shipping.filter((s) => s.supplier_id === supplierId && s.is_active); if (opts.length === 0) return { cost: 0, free: false, days: null, known: false };
  const o = opts.find((x) => x.is_default) ?? opts[0]; const free = o.free_over != null && goods >= o.free_over;
  return { cost: free ? 0 : o.cost, free, days: o.lead_time_days, known: true };
}

const priced = (o: Offer): o is Offer & { cost: number } => o.cost != null && o.cost > 0;
export function offersBySku(offers: readonly Offer[]): Map<string, (Offer & { cost: number })[]> {
  const m = new Map<string, (Offer & { cost: number })[]>();
  for (const o of offers) if (priced(o)) (m.get(o.sku) ?? m.set(o.sku, []).get(o.sku)!).push(o);
  for (const v of m.values()) v.sort((a, b) => a.cost - b.cost || a.supplier.localeCompare(b.supplier));
  return m;
}

function makeBasket(s: { id: string; name: string }, lines: { sku: string; qty: number; cost: number }[], missing: string[], info: Map<string, SupplierInfo>, shipping: readonly ShipOption[]): Basket {
  const goods = r2(lines.reduce((t, l) => t + l.cost * l.qty, 0)); const delivery = deliveryFor(s.id, goods, shipping); const i = info.get(s.id);
  const lead = Math.max(i?.lead_time_days ?? 0, delivery.days ?? 0) || null; const min = i?.min_order_value ?? null;
  return { supplier_id: s.id, supplier: s.name, lines, missing, goods, delivery, total: r2(goods + delivery.cost), lead_days: lead, below_minimum: min != null && goods < min ? r2(min - goods) : null, complete: missing.length === 0 };
}
function plan(name: Plan['name'], assign: Map<string, { id: string; name: string; sku: string; qty: number; cost: number }[]>, uncovered: string[], info: Map<string, SupplierInfo>, shipping: readonly ShipOption[]): Plan {
  const baskets = [...assign.entries()].map(([id, ls]) => makeBasket({ id, name: ls[0].name }, ls.map((l) => ({ sku: l.sku, qty: l.qty, cost: l.cost })), [], info, shipping)).sort((a, b) => a.supplier.localeCompare(b.supplier));
  const goods = r2(baskets.reduce((t, b) => t + b.goods, 0)), delivery = r2(baskets.reduce((t, b) => t + b.delivery.cost, 0));
  return { name, baskets, goods, delivery, total: r2(goods + delivery), uncovered, parcels: baskets.length };
}

export function compareSuppliers(needs: readonly Need[], offers: readonly Offer[], suppliers: readonly SupplierInfo[], shipping: readonly ShipOption[], opts: { minSplitSaving?: number } = {}): Comparison {
  const minSplit = opts.minSplitSaving ?? SPLIT_MIN_SAVING; const info = new Map(suppliers.map((s) => [s.id, s])); const by = offersBySku(offers);
  const merged = new Map<string, number>(); for (const n of needs) if (n.qty > 0) merged.set(n.sku, (merged.get(n.sku) ?? 0) + n.qty);
  const skus = [...merged.keys()].sort();
  // one basket per supplier that prices at least one needed item
  const ids = new Map<string, string>(); for (const sku of skus) for (const o of by.get(sku) ?? []) ids.set(o.supplier_id, o.supplier);
  const baskets = [...ids.entries()].map(([id, name]) => {
    const lines: Basket['lines'] = [], missing: string[] = [];
    for (const sku of skus) { const o = (by.get(sku) ?? []).find((x) => x.supplier_id === id); if (o) lines.push({ sku, qty: merged.get(sku)!, cost: o.cost }); else missing.push(sku); }
    return makeBasket({ id, name }, lines, missing, info, shipping);
  }).sort((a, b) => Number(b.complete) - Number(a.complete) || a.total - b.total || a.supplier.localeCompare(b.supplier));
  const best_single = baskets.find((b) => b.complete) ?? null;
  const group = (pick: (sku: string, offs: (Offer & { cost: number })[]) => (Offer & { cost: number }) | undefined) => {
    const assign = new Map<string, { id: string; name: string; sku: string; qty: number; cost: number }[]>(); const uncovered: string[] = [];
    for (const sku of skus) { const o = pick(sku, by.get(sku) ?? []); if (!o) { uncovered.push(sku); continue; } (assign.get(o.supplier_id) ?? assign.set(o.supplier_id, []).get(o.supplier_id)!).push({ id: o.supplier_id, name: o.supplier, sku, qty: merged.get(sku)!, cost: o.cost }); }
    return { assign, uncovered };
  };
  const cur = group((_s, offs) => offs.find((o) => o.is_preferred)); const spl = group((_s, offs) => offs[0]);
  const current = plan('current', cur.assign, cur.uncovered, info, shipping), split = plan('split', spl.assign, spl.uncovered, info, shipping);
  const single: Plan | null = best_single ? { name: 'single', baskets: [best_single], goods: best_single.goods, delivery: best_single.delivery.cost, total: best_single.total, uncovered: [], parcels: 1 } : null;
  // The recommendation: the cheapest way of buying everything that can be bought. A split needs to save enough to be worth the extra parcels.
  const covers = (p: Plan) => p.uncovered.length === 0;
  let rec: Plan = current, kind: Comparison['recommended_kind'] = 'current';
  const cands = [single, split].filter((p): p is Plan => !!p && covers(p));
  if (!covers(current) && cands.length === 0) { rec = split; kind = 'split'; }
  else {
    const base = covers(current) ? current : null; let best = base;
    for (const p of cands) { const need = p.name === 'split' ? minSplit : 0.005; if (!best || p.total < best.total - need) best = p; }
    if (best) { rec = best; kind = best.name === 'current' ? 'current' : best.name; }
  }
  return { baskets, current, split, best_single, recommended: rec, recommended_kind: kind, saving: covers(current) && covers(rec) ? r2(current.total - rec.total) : 0 };
}

// Items where a supplier other than the preferred one has a lower price.
export interface Cheaper { sku: string; preferred: Offer & { cost: number }; cheapest: Offer & { cost: number }; saving: number; saving_pct: number }
export function cheaperElsewhere(offers: readonly Offer[]): Cheaper[] {
  const out: Cheaper[] = [];
  for (const [sku, offs] of offersBySku(offers)) {
    const pref = offs.find((o) => o.is_preferred); const cheapest = offs[0]; if (!pref || !cheapest || cheapest.supplier_id === pref.supplier_id || cheapest.cost >= pref.cost) continue;
    out.push({ sku, preferred: pref, cheapest, saving: r2(pref.cost - cheapest.cost), saving_pct: Math.round(((pref.cost - cheapest.cost) / pref.cost) * 1000) / 10 });
  }
  return out.sort((a, b) => b.saving_pct - a.saving_pct || a.sku.localeCompare(b.sku));
}
