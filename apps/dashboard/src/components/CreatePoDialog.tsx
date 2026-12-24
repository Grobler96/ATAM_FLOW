import { useMemo, useState } from 'react';
import { Modal, useToast } from '../ui/overlay';
import { Button, Field } from '../ui/primitives';
import { refreshAll, useView } from '../data/store';
import { useSupplierPrices } from '../data/catalogue';
import { exceptionActionTo } from '../lib/api';
import { navigate } from '../router';
import { trimLines } from '../lib/deliveries';
import { amounts, planPos, type PlanOrderInfo, type PlanOverride } from '../lib/poPlan';
import { buildSuggestions, suggestFor, weighUp, shortOn, belowMin } from '../lib/poSuggest';
import { noChoiceNote, samePicks, switchChoices, switchPicks } from '../lib/poSwitch';
import { money } from '../lib/domain';
import { whyNothingToBuy } from '../lib/poWhy';
import type { ShippingOptionRow } from '../lib/supplierCards';
import { chooseOption, deliveryWords } from '../lib/poDelivery';
import type { BuyLineRow, OrderDecoratorRow, OrderLineRow, OrderRow, PoLineRow, PoRow, ProducerRow } from '../data/types';

interface SupplierRow { id: string; name: string; email: string | null; lead_time_days: number; delivery_cost: number; can_deliver_to_producer?: boolean }

// Why a picked order has nothing left to buy: what each item is already covered by (the shelf, or a purchase order on its way, often one raised in DecoNetwork).
function Covered({ orderIds }: { orderIds: string[] }) {
  const lines = useView<OrderLineRow>('ui_order_lines'), poLines = useView<PoLineRow>('ui_po_lines'), pos = useView<PoRow>('ui_purchase_orders');
  const reasons = useMemo(() => whyNothingToBuy(lines.rows.filter((l) => orderIds.includes(l.order_id)), poLines.rows, pos.rows), [lines.rows, poLines.rows, pos.rows, orderIds]);
  if (reasons.length === 0) return null;
  return <ul data-testid="po-covered" style={{ margin: '6px 0', paddingLeft: 18 }}>{reasons.map((r) => <li key={r}>{r}</li>)}</ul>;
}

// Raises purchase orders from the stock that customer orders still need. The product catalogue decides the supplier for each item, so an
// order that needs items from two suppliers becomes two POs. Third-party orders are pre-set to be delivered straight to their decorator.
// A PO goes live as soon as it is raised (no draft, no approval); the email to the supplier still waits for a click on the Purchasing page.
export function CreatePoDialog({ open, onClose, presetOrders, presetPicks, onlySupplier, onlySkus, leaveOut }: { open: boolean; onClose: () => void; presetOrders?: string[]; presetPicks?: Record<string, string>; onlySupplier?: string; onlySkus?: string[]; leaveOut?: Record<string, number> }) {
  const suppliers = useView<SupplierRow>('ui_suppliers'), orders = useView<OrderRow>('ui_orders'), producers = useView<ProducerRow>('ui_producers');
  const shipping = useView<ShippingOptionRow>('ui_supplier_shipping'); const [opt, setOpt] = useState<Record<string, string>>({});
  const allBuy = useView<BuyLineRow>('ui_order_buy_lines'), dec = useView<OrderDecoratorRow>('ui_order_decorator_named');
  // Opened from a supplier's basket or a size on the Stock page: only those items, less what is already on its way or on the shelf.
  // Nothing is planned until the decorators and due dates are in: a third-party order planned without its decorator would be sent to the warehouse.
  const buy = useMemo(() => { const due = new Map(orders.rows.map((o) => [o.id, o.due_date])); const loading = allBuy.loading || dec.loading || orders.loading; return { loading, rows: loading ? [] : trimLines(allBuy.rows.filter((l) => (!onlySupplier || l.supplier_id === onlySupplier) && (!onlySkus || onlySkus.includes(l.sku))), leaveOut ?? {}, (id) => due.get(id) ?? null) }; }, [allBuy.loading, dec.loading, orders.loading, allBuy.rows, orders.rows, onlySupplier, onlySkus, leaveOut]);
  const leftOut = useMemo(() => Object.values(leaveOut ?? {}).reduce((t, n) => t + n, 0), [leaveOut]);
  const [picked, setPicked] = useState<string[] | null>(presetOrders && presetOrders.length ? presetOrders : null);
  const [fallback, setFallback] = useState(''); const [reqBy, setReqBy] = useState(''); const [busy, setBusy] = useState(false); const [errs, setErrs] = useState<string[]>([]);
  const [skip, setSkip] = useState<Set<string>>(new Set()); const [dest, setDest] = useState<Record<string, string>>({});
  const toast = useToast();
  const cat = useSupplierPrices(); const [pick, setPick] = useState<Record<string, string>>(() => ({ ...(presetPicks ?? {}) }));
  const bySku = useMemo(() => buildSuggestions(cat.rows.map((r) => ({ supplier_id: r.supplier_id, supplier: r.supplier, sku: r.item_code, cost: r.cost, is_preferred: r.is_preferred, min_qty: r.min_qty, stock: r.stock_available }))), [cat.rows]);
  // Items the person has switched to another supplier, at that supplier's catalogue cost.
  const overrides = useMemo(() => { const m = new Map<string, PlanOverride>(); for (const [sku, sid] of Object.entries(pick)) { const o = bySku.get(sku)?.find((x) => x.supplier_id === sid); if (o) m.set(sku, { id: o.supplier_id, name: o.supplier, cost: o.cost }); } return m; }, [pick, bySku]);

  const needing = useMemo(() => { const ids = new Set(buy.rows.map((l) => l.order_id)); return orders.rows.filter((o) => ids.has(o.id)).sort((a, b) => (a.due_date ?? '9').localeCompare(b.due_date ?? '9')); }, [orders.rows, buy.rows]);
  const chosen = picked ?? needing.map((o) => o.id);
  const info = useMemo(() => new Map<string, PlanOrderInfo>(dec.rows.map((d) => [d.order_id, { orderId: d.order_id, thirdParty: d.scope === 'third_party', producerId: d.producer_id, producerName: d.producer_name }])), [dec.rows]);
  // Opened for particular orders: only those are chosen. An order picked there that has nothing left to buy is said so, never swapped for "everything".
  const needingIds = useMemo(() => new Set(needing.map((o) => o.id)), [needing]);
  const nothingIds = useMemo(() => (presetOrders ?? []).filter((id) => !needingIds.has(id)), [presetOrders, needingIds]);
  const nothingToBuy = useMemo(() => nothingIds.map((id) => orders.rows.find((o) => o.id === id)?.order_ref ?? 'An order'), [nothingIds, orders.rows]);
  const fb = suppliers.rows.find((s) => s.id === fallback);
  const plan = useMemo(() => planPos(buy.rows.filter((l) => chosen.includes(l.order_id)), info, fb ? { id: fb.id, name: fb.name } : null, overrides), [buy.rows, chosen, info, fb, overrides]);
  // Items the plan would buy from a supplier that is not the cheapest one we hold a price from.
  const cheaperItems = useMemo(() => { const seen = new Map<string, NonNullable<ReturnType<typeof suggestFor>> & { qty: number }>(); for (const g of plan.groups) for (const l of g.lines) { const sg = suggestFor(l.sku, g.supplierId, bySku, l.qty); if (!sg || !sg.better || !sg.current) continue; const prev = seen.get(l.sku); if (prev) prev.qty += l.qty; else seen.set(l.sku, { ...sg, qty: l.qty }); } return [...seen.values()]; }, [plan.groups, bySku]);
  const weigh = useMemo(() => weighUp(plan.groups.flatMap((g) => g.lines.map((l) => ({ sku: l.sku, qty: l.qty, supplierId: g.supplierId }))), bySku, shipping.rows), [plan.groups, bySku, shipping.rows]);
  // "Buy this order from ...": a one-off switch of every item a chosen supplier prices. The usual supplier in the catalogue is never changed.
  const needs = useMemo(() => buy.rows.filter((l) => chosen.includes(l.order_id)).map((l) => ({ sku: l.sku, qty: l.qty_needed })), [buy.rows, chosen]);
  const choices = useMemo(() => switchChoices(needs, bySku, shipping.rows), [needs, bySku, shipping.rows]);
  const [whole, setWhole] = useState('');
  const wholeNow = whole && samePicks(pick, switchPicks(whole, needs, bySku)) ? whole : Object.keys(pick).length > 0 ? '__mixed' : '';
  const wholeChoice = choices.find((c) => c.supplier_id === wholeNow) ?? null;
  const live = plan.groups.filter((g) => !skip.has(g.key));
  const where = (g: (typeof plan.groups)[number]) => dest[g.key] ?? (g.deliverTo === 'producer' ? g.producerId ?? 'warehouse' : 'warehouse');

  const optionsOf = (supplierId: string | null) => shipping.rows.filter((o) => o.supplier_id === supplierId && o.is_active);
  const chosenOption = (key: string, supplierId: string | null) => chooseOption(optionsOf(supplierId), opt[key]);
  async function submit() {
    setBusy(true); setErrs([]);
    const made: { id: string; ref: string }[] = []; const bad: string[] = []; const done = new Set<string>();
    for (const g of live) {
      const w = where(g);
      const r = await exceptionActionTo('purchasing', 'create_po_for_orders', { supplier_id: g.supplierId, order_ids: g.orderIds, options: { live: true, ...amounts(g, leaveOut), ...(reqBy ? { required_by: reqBy } : {}), ...(chosenOption(g.key, g.supplierId) ? { shipping_option_id: chosenOption(g.key, g.supplierId) } : {}), ...(w !== 'warehouse' ? { deliver_to: 'producer', producer_id: w } : {}) } });
      if (r.ok === false) bad.push(`${g.supplier}: ${String(r.error ?? 'could not be raised')}`);
      else { made.push({ id: String(r.po_id ?? ''), ref: String(r.af_po_ref ?? '') }); done.add(g.key); }
    }
    setBusy(false); void refreshAll();
    if (made.length) toast.push({ tone: 'good', title: made.length === 1 ? `Purchase order ${made[0].ref} is live` : `${made.length} purchase orders are live`, body: `${made.map((m) => m.ref).join(', ')}. The email to the supplier is waiting under Purchasing → Emails.` });
    if (bad.length) { setErrs(bad); setSkip((s) => new Set([...s, ...done])); return; }
    onClose();
    if (made.length === 1 && made[0].id) navigate('purchasing/' + made[0].id); else navigate('purchasing/all');
  }
  const unassignedSkus = [...new Set(plan.unassigned.map((l) => l.sku))];
  return (
    <Modal open={open} onClose={onClose} title="Raise purchase orders">
      <div className="stack">
        {leftOut > 0 && <div className="callout" role="status" data-testid="po-left-out"><b>{leftOut} item{leftOut === 1 ? ' is' : 's are'} left out</b> because {leftOut === 1 ? 'it looks' : 'they look'} covered already: on a delivery that has not arrived, or on the shelf. The amounts below are what is left to buy.</div>}
        {nothingToBuy.length > 0 && !buy.loading && <div className="callout" role="status" data-testid="po-nothing-to-buy"><b className="callout-h">{nothingToBuy.join(', ')} {nothingToBuy.length === 1 ? 'has' : 'have'} nothing left to buy</b>Its stock is already covered, so nothing was chosen for {nothingToBuy.length === 1 ? 'it' : 'them'}.<Covered orderIds={nothingIds} />The orders below do still need stock: tick any you want to include.</div>}
        <Field label={`Customer orders that still need stock (${chosen.filter((id) => needingIds.has(id)).length} chosen)`}>
          <div className="panel" style={{ maxHeight: 190, overflow: 'auto', padding: 6 }}>
            {buy.loading && <p className="dim" style={{ padding: 8 }}>Loading…</p>}
            {!buy.loading && needing.length === 0 && <p className="dim" style={{ padding: 8 }}>No orders need stock buying right now.</p>}
            {needing.map((o) => <label key={o.id} className="check" style={{ padding: '5px 8px' }}><input type="checkbox" checked={chosen.includes(o.id)} onChange={() => setPicked(chosen.includes(o.id) ? chosen.filter((x) => x !== o.id) : [...chosen, o.id])} /><b>{o.order_ref}</b><span className="muted">{o.customer_name}</span><span className="dim">due {o.due_date?.slice(0, 10) ?? '—'}</span><span className="num" style={{ marginLeft: 'auto' }}>{buy.rows.filter((l) => l.order_id === o.id).reduce((t, l) => t + l.qty_needed, 0)} units to buy</span></label>)}
          </div>
        </Field>
        {plan.unassigned.length > 0 && <div className="callout" role="status"><b>{unassignedSkus.length} item(s) are not in the product catalogue</b>, so Flow does not know who to buy them from ({unassignedSkus.slice(0, 6).join(', ')}{unassignedSkus.length > 6 ? '…' : ''}). Choose a supplier for them, or match them in the Catalogue.
          <div style={{ marginTop: 8 }}><select className="select" aria-label="Supplier for items not in the catalogue" value={fallback} onChange={(e) => setFallback(e.target.value)}><option value="">Leave them out for now</option>{suppliers.rows.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div></div>}
        {plan.groups.length === 0 && plan.unassigned.length === 0 && chosen.length > 0 && !buy.loading && <p className="dim">{nothingToBuy.length > 0 ? 'Nothing is chosen yet, so there is nothing to raise.' : 'Nothing left to buy for these orders.'}</p>}
        {plan.groups.length > 0 && choices.length >= 2 && <div className="callout" role="status" data-testid="po-whole-switch">
          <b className="callout-h">Buy this whole order from one supplier</b>
          <div style={{ marginTop: 8 }}><select className="select" aria-label="Buy this whole order from" value={wholeNow} onChange={(e) => { const v = e.target.value; setWhole(v); setPick(v ? switchPicks(v, needs, bySku) : {}); }}>
            <option value="">Usual suppliers (as set in the catalogue)</option>
            {wholeNow === '__mixed' && <option value="__mixed" disabled>Mixed: changed line by line</option>}
            {choices.map((c) => <option key={c.supplier_id} value={c.supplier_id}>{c.supplier}: covers {c.covered} of {c.total} item{c.total === 1 ? '' : 's'}, about {money(c.cost, 2)}{c.deliveryKnown ? ' with delivery' : ' (delivery not set)'}</option>)}
          </select></div>
          {wholeChoice && wholeChoice.missing.length > 0 && <p className="dim" style={{ marginTop: 8 }} data-testid="po-whole-missing">{wholeChoice.supplier} has no price for {wholeChoice.missing.length} item{wholeChoice.missing.length === 1 ? '' : 's'} ({wholeChoice.missing.slice(0, 6).join(', ')}{wholeChoice.missing.length > 6 ? '…' : ''}), so {wholeChoice.missing.length === 1 ? 'it stays' : 'they stay'} with {wholeChoice.missing.length === 1 ? 'its' : 'their'} usual supplier.</p>}
          {wholeChoice && wholeChoice.lowStock.length > 0 && <p className="warn" style={{ marginTop: 8 }}>{wholeChoice.supplier} shows low stock on {wholeChoice.lowStock.length} item{wholeChoice.lowStock.length === 1 ? '' : 's'}: {wholeChoice.lowStock.slice(0, 6).join(', ')}{wholeChoice.lowStock.length > 6 ? '…' : ''}.</p>}
          <p className="dim" style={{ marginTop: 8 }}>This is for this purchase order only. It does not change who you usually buy each item from. You can still change any single line below.</p></div>}
        {plan.groups.length > 0 && choices.length < 2 && !buy.loading && !cat.loading && <p className="dim" data-testid="po-no-other-supplier">{choices.length === 1 ? `Only ${choices[0].supplier} has prices for these items, so there is no other supplier to switch to.` : 'No supplier has prices for these items yet.'} To buy from someone else, add their prices in the Catalogue.</p>}
        {cheaperItems.length > 0 && <div className="callout" role="status" data-testid="po-suggestions"><b>{cheaperItems.length} item{cheaperItems.length === 1 ? ' is' : 's are'} cheaper from another supplier.</b> {weigh.worthIt
            ? <>As planned this order costs about {money(weigh.asPlanned.total, 2)} (goods {money(weigh.asPlanned.goods, 2)} plus delivery {money(weigh.asPlanned.delivery, 2)}). Switching these would cost about {money(weigh.ifSwitched.total, 2)} ({weigh.ifSwitched.suppliers} supplier{weigh.ifSwitched.suppliers === 1 ? '' : 's'}), saving about {money(weigh.saving, 2)}.</>
            : <>Once delivery is counted, switching would not save anything: as planned about {money(weigh.asPlanned.total, 2)}, switched about {money(weigh.ifSwitched.total, 2)}. Use the Buy from list on a line if you still want to move it, for example because the other supplier has stock.</>} Minimum quantities and any stock we know about are counted. You decide: use the Buy from list on any line, or switch them all with the button.
                    <div style={{ marginTop: 8 }}><Button variant="ghost" onClick={() => setPick((p) => ({ ...p, ...Object.fromEntries(cheaperItems.map((c) => [c.sku, c.cheapest.supplier_id])) }))}>Switch these {cheaperItems.length} to the cheapest</Button></div></div>}
        {plan.groups.map((g) => { const sup = suppliers.rows.find((s) => s.id === g.supplierId); const w = where(g); const on = !skip.has(g.key);
          return (
            <section key={g.key} className="panel" style={{ padding: 12, opacity: on ? 1 : 0.55 }} aria-label={`Purchase order to ${g.supplier}`}>
              <div className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
                <label className="check"><input type="checkbox" checked={on} onChange={() => setSkip((s) => { const n = new Set(s); if (n.has(g.key)) n.delete(g.key); else n.add(g.key); return n; })} /><b>{g.supplier}</b></label>
                <span className="num">{g.units} units · {g.missingCost ? 'cost missing' : money(g.cost, 2)}</span></div>
              <div style={{ overflow: 'auto', margin: '8px 0' }}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                <thead><tr className="dim" style={{ textAlign: 'left' }}>{['Item', 'Product', 'Colour', 'Size', 'Qty', 'Cost', 'Buy from', 'For orders'].map((h) => <th key={h} style={{ padding: '4px 6px' }}>{h}</th>)}</tr></thead>
                <tbody>{g.lines.map((l) => <tr key={l.sku + l.colour + l.size} style={{ borderTop: '1px solid var(--border)' }}><td className="mono" style={{ padding: '4px 6px' }}>{l.sku}</td><td style={{ padding: '4px 6px' }}>{l.product}</td><td style={{ padding: '4px 6px' }}>{l.colour}</td><td style={{ padding: '4px 6px' }}>{l.size}</td><td className="num" style={{ padding: '4px 6px' }}>{l.qty}</td><td className={`num ${l.unitCost === null ? 'bad' : ''}`} style={{ padding: '4px 6px' }}>{l.unitCost === null ? 'no cost' : money(l.unitCost, 2)}</td><td style={{ padding: '4px 6px' }}>{(() => { const sg = suggestFor(l.sku, g.supplierId, bySku, l.qty); const here = sg?.current; const warn = here ? [shortOn(here, l.qty) ? `${g.supplier} has only ${here.stock} in stock` : '', belowMin(here, l.qty) ? `${g.supplier} has a minimum of ${here.min_qty}` : ''].filter(Boolean).join('; ') : ''; if (!sg || sg.options.length < 2) { const why = noChoiceNote(l.sku, bySku); return <><span className="dim">{g.supplier}</span>{why && <div className="dim" style={{ fontSize: 11.5 }} data-testid="po-no-choice">{why}</div>}{warn && <div className="warn" style={{ fontSize: 11.5 }}>{warn}</div>}</>; } return <><select className="select" aria-label={`Buy ${l.sku} from`} value={g.supplierId ?? ''} onChange={(e) => setPick((p) => ({ ...p, [l.sku]: e.target.value }))}>{sg.options.map((o) => <option key={o.supplier_id} value={o.supplier_id}>{o.supplier} {money(o.cost, 2)}{o.supplier_id === sg.cheapest.supplier_id ? ' (cheapest)' : ''}{o.is_preferred ? ' (usual)' : ''}{shortOn(o, l.qty) ? ' (low stock)' : ''}{belowMin(o, l.qty) ? ` (min ${o.min_qty})` : ''}</option>)}</select>{warn && <div className="warn" style={{ fontSize: 11.5 }}>{warn}</div>}{sg.better && sg.current && <div className="dim" style={{ fontSize: 11.5 }}>Cheaper at {sg.cheapest.supplier}: save {money(sg.saving, 2)} each</div>}</>; })()}</td><td className="dim" style={{ padding: '4px 6px' }}>{l.orders.join(', ')}</td></tr>)}</tbody></table></div>
              <Field label="Deliver to">
                <select className="select" value={w} onChange={(e) => setDest((d) => ({ ...d, [g.key]: e.target.value }))}>
                  <option value="warehouse">Our warehouse</option>
                  {producers.rows.filter((p) => p.is_active).map((p) => <option key={p.id} value={p.id}>Straight to {p.name}{p.id === g.producerId ? ' (this order’s decorator)' : ''}</option>)}
                </select></Field>
              {optionsOf(g.supplierId).length > 0 && <Field label="Delivery option">
                <select className="select" aria-label={`Delivery option for ${g.supplier}`} value={chosenOption(g.key, g.supplierId) ?? ''} onChange={(e) => setOpt((d) => ({ ...d, [g.key]: e.target.value }))}>
                  {optionsOf(g.supplierId).map((o) => <option key={o.id} value={o.id}>{deliveryWords(o, g.cost)}</option>)}
                </select></Field>}
              {w !== 'warehouse' && sup && sup.can_deliver_to_producer === false && <p className="warn" role="status">{sup.name} is not marked as able to deliver straight to a decorator. Check with them first.</p>}
              {g.missingCost > 0 && <p className="warn" role="status">{g.missingCost} item(s) have no cost in the catalogue. The PO cannot go live until every line has a cost.</p>}
            </section>); })}
        <Field label="Required by (optional)"><input type="date" className="input" value={reqBy} onChange={(e) => setReqBy(e.target.value)} /></Field>
        <p className="dim">Each PO goes live straight away. The email to the supplier waits for one click under Purchasing → Emails.</p>
        {errs.length > 0 && <div className="callout" style={{ borderColor: 'rgba(255,107,107,.5)', background: 'var(--critical-soft)' }} role="alert">{errs.map((e) => <div key={e}>{e}</div>)}</div>}
        <div className="row"><Button variant="primary" disabled={live.length === 0 || busy || live.some((g) => g.missingCost > 0)} onClick={() => void submit()}>{busy ? 'Raising…' : live.length > 1 ? `Raise ${live.length} purchase orders` : 'Raise purchase order'}</Button><Button variant="ghost" onClick={onClose}>Cancel</Button></div>
      </div>
    </Modal>
  );
}
