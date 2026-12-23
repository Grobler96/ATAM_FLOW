import { useMemo } from 'react';
import { Button, EmptyState, Panel, Skeleton, Status } from '../ui/primitives';
import { useToast } from '../ui/overlay';
import { refreshAll, useView } from '../data/store';
import { useSupplierPrices } from '../data/catalogue';
import { useCtx } from '../data/context';
import { supabase } from '../lib/api';
import { money } from '../lib/domain';
import type { BuyLineRow } from '../data/types';
import type { ShippingOptionRow } from '../lib/supplierCards';
import { cheaperElsewhere, compareSuppliers, type Basket, type Offer, type Plan } from '../lib/supplierCompare';
import { planPicks } from '../lib/poSwitch';

interface SupplierLite { id: string; name: string; lead_time_days: number | null; min_order_value: number | null }
const days = (n: number | null) => (n == null ? 'not known' : `${n} day${n === 1 ? '' : 's'}`);
const planWords = (p: Plan) => p.baskets.map((b) => `${b.supplier} ${money(b.total)}`).join(' + ');
const deliveryWords = (b: Basket) => (!b.delivery.known ? 'no delivery option set' : b.delivery.free ? 'free' : money(b.delivery.cost));

// Which supplier to buy from: prices at every supplier we hold a price from, plus their delivery, for what customer orders still need. It advises only.
export function CheapestSupplier() {
  const cat = useSupplierPrices(), buy = useView<BuyLineRow>('ui_order_buy_lines'), sup = useView<SupplierLite>('ui_suppliers'), ship = useView<ShippingOptionRow>('ui_supplier_shipping');
  const { senior, canAct } = useCtx(); const toast = useToast();
  // Opens the Raise purchase orders box with this plan already chosen. Nothing is raised until the person checks it and presses Raise.
  const raise = (p: Plan) => window.dispatchEvent(new CustomEvent('atamflow:create-po', { detail: { orders: [], picks: p.name === 'current' ? {} : planPicks(p) } }));
  const offers = useMemo<Offer[]>(() => cat.rows.map((r) => ({ supplier_id: r.supplier_id, supplier: r.supplier, sku: r.item_code, cost: r.cost, is_preferred: r.is_preferred })), [cat.rows]);
  const needs = useMemo(() => buy.rows.map((l) => ({ sku: l.sku, qty: l.qty_needed })), [buy.rows]);
  const cmp = useMemo(() => compareSuppliers(needs, offers, sup.rows, ship.rows), [needs, offers, sup.rows, ship.rows]);
  const cheaper = useMemo(() => cheaperElsewhere(offers), [offers]);
  const loading = cat.loading || buy.loading || sup.loading || ship.loading;
  async function use(sku: string, supplierId: string, name: string) {
    const { data, error } = await supabase.rpc('catalogue_set_preferred', { p_supplier: supplierId, p_sku: sku }); const r = (data ?? {}) as { ok?: boolean; error?: string };
    toast.push(error || r.ok === false ? { tone: 'bad', title: 'Could not change it', body: error?.message ?? r.error } : { tone: 'good', title: `${name} is now preferred for ${sku}` }); void refreshAll();
  }
  const rec = cmp.recommended; const nothingToBuy = needs.length === 0;
  const unpricedNote = rec.uncovered.length > 0;
  return (
    <div className="stack" style={{ gap: 16 }}>
      <Panel title="Cheapest way to buy what orders need">
        {loading ? <Skeleton h={120} /> : nothingToBuy ? <EmptyState icon="check" title="Nothing needs buying right now">When customer orders need stock, this compares suppliers on goods plus delivery.</EmptyState> : (
          <div className="stack" data-testid="cheapest-summary">
            <p>{needs.length} item{needs.length === 1 ? '' : 's'} still to buy. Prices are before VAT; delivery is each supplier's default option.</p>
            {cmp.recommended_kind === 'current' && <div className="callout soft" role="status"><b>Your preferred suppliers are already the cheapest way:</b> {planWords(rec)} ({money(rec.total)} in all).</div>}
            {cmp.recommended_kind !== 'current' && <div className="callout" role="status" data-testid="cheapest-saving"><b>{cmp.recommended_kind === 'split' ? `Buying from ${rec.baskets.length} suppliers` : `Buying everything from ${rec.baskets[0]?.supplier}`} would cost {money(rec.total)}</b>{cmp.saving > 0 ? <> against {money(cmp.current.total)} with your preferred suppliers: <b>save {money(cmp.saving)}</b></> : ''}. {planWords(rec)}.</div>}
            {canAct && rec.baskets.length > 0 && <div className="row wrap" style={{ gap: 12 }}><Button variant="primary" onClick={() => raise(rec)} data-testid="cheapest-raise">{cmp.recommended_kind === 'current' ? 'Raise these purchase orders' : 'Raise purchase orders using this plan'}</Button><span className="dim">Opens the Raise purchase orders box with this plan filled in. You check it and press Raise.</span></div>}
            {unpricedNote && <p className="dim">{rec.uncovered.length} item{rec.uncovered.length === 1 ? ' has' : 's have'} no price from any supplier, so {rec.uncovered.length === 1 ? 'it is' : 'they are'} not in these totals: {rec.uncovered.slice(0, 6).join(', ')}{rec.uncovered.length > 6 ? '…' : ''}.</p>}
            <table className="table" aria-label="Supplier baskets"><thead><tr><th>Supplier</th><th>Items priced</th><th>Goods</th><th>Delivery</th><th>Total</th><th>Arrives in</th><th></th></tr></thead>
              <tbody>{cmp.baskets.map((b) => (
                <tr key={b.supplier_id}><td>{b.supplier}</td><td>{b.lines.length} of {b.lines.length + b.missing.length}</td><td>{money(b.goods)}</td><td>{deliveryWords(b)}</td><td><b>{money(b.total)}</b></td><td>{days(b.lead_days)}</td>
                  <td>{!b.complete && <Status tone="medium">Cannot supply everything</Status>}{b.below_minimum != null && <Status tone="medium">{money(b.below_minimum)} under their minimum</Status>}{b.complete && cmp.best_single?.supplier_id === b.supplier_id && <Status tone="good">Cheapest single supplier</Status>}</td></tr>))}</tbody></table>
            {cmp.baskets.length === 0 && <p className="dim">No supplier has a price for these items yet. Load a price file on the Catalogue page.</p>}
          </div>)}
      </Panel>
      <Panel title="Items a supplier other than your preferred one sells cheaper" flush>
        {loading ? <Skeleton h={120} /> : cheaper.length === 0 ? <EmptyState icon="check" title="Nothing is cheaper elsewhere">Every item with prices from more than one supplier is already on its cheapest.</EmptyState> : (
          <table className="table" aria-label="Cheaper elsewhere"><thead><tr><th>Item</th><th>Preferred</th><th>Cheaper</th><th>Saving each</th><th></th></tr></thead>
            <tbody>{cheaper.map((c) => (<tr key={c.sku}><td>{c.sku}</td><td>{c.preferred.supplier} {money(c.preferred.cost)}</td><td>{c.cheapest.supplier} {money(c.cheapest.cost)}</td><td>{money(c.saving)} ({c.saving_pct}%)</td>
              <td>{senior ? <Button size="sm" onClick={() => void use(c.sku, c.cheapest.supplier_id, c.cheapest.supplier)}>Prefer {c.cheapest.supplier}</Button> : null}</td></tr>))}</tbody></table>)}
      </Panel>
    </div>
  );
}
