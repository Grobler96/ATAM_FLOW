import { useMemo, useState } from 'react';
import { Button, EmptyState, Skeleton, Status } from '../ui/primitives';
import { useToast } from '../ui/overlay';
import { refreshAll, useView } from '../data/store';
import { useCtx } from '../data/context';
import { SupplierCardDialog } from '../components/SupplierCardDialog';
import { priceAgeWords } from '../lib/profit';
import { spAction } from '../lib/suppliers';
import { stillComing } from '../lib/deliveries';
import { navigate } from '../router';
import type { PoRow, SupplierPriceAgeRow } from '../data/types';
import { canEditSuppliers, cardGaps, isAutomatic, matchesCard, optionsFor, orderMethodLabel, readiness, shippingSummary, sortCards, type Ready, type ShippingOptionRow, type SupplierCardRow } from '../lib/supplierCards';
import { money, plural } from '../lib/domain';

interface RecordRow { id: string; delivery_cost: number; free_delivery_over: number | null; on_time_rate: number | null; pos_considered: number; pos_late: number; avg_days_late: number | null }
interface Late { count: number; units: number; name: string }
const deliveries = (n: number) => (n === 1 ? '1 delivery' : `${n} deliveries`), days = (n: number) => plural(n, 'day');

// Who we buy from, what is missing before an order can go to them, and how they are doing. The catalogue holds their prices; purchase orders use both.
export function SuppliersPage() {
  const cards = useView<SupplierCardRow>('ui_supplier_cards'), shipping = useView<ShippingOptionRow>('ui_supplier_shipping'), age = useView<SupplierPriceAgeRow>('ui_supplier_price_age'), record = useView<RecordRow>('ui_suppliers'), pos = useView<PoRow>('ui_purchase_orders'); const { role } = useCtx(); const can = canEditSuppliers(role);
  const [q, setQ] = useState(''); const [off, setOff] = useState(false); const [sel, setSel] = useState<string | null>(null); const [open, setOpen] = useState<string | 'new' | null>(null);
  const list = useMemo(() => sortCards(cards.rows.filter((c) => (off || c.is_active) && matchesCard(c, q))).map((c) => ({ c, opts: optionsFor(shipping.rows, c.id) })).map((x) => ({ ...x, ready: readiness(x.c, x.opts) })), [cards.rows, shipping.rows, off, q]);
  const late = useMemo(() => { const m = new Map<string, Late>(); for (const p of pos.rows) if (p.is_late && stillComing(p) && p.supplier_ref_id) { const l = m.get(p.supplier_ref_id) ?? { count: 0, units: 0, name: p.supplier ?? '' }; l.count++; l.units += p.units_outstanding; m.set(p.supplier_ref_id, l); } return m; }, [pos.rows]);
  const on = list.filter((x) => x.c.is_active), good = on.filter((x) => x.ready.ok), bad = on.filter((x) => !x.ready.ok), gone = list.filter((x) => !x.c.is_active);
  const shown = list.find((x) => x.c.id === sel) ?? bad[0] ?? good[0] ?? gone[0] ?? null, current = open && open !== 'new' ? cards.rows.find((c) => c.id === open) ?? null : null, ageOf = (id: string) => age.rows.find((a) => a.supplier_id === id)?.days_old;
  const pick = (id: string) => { setSel(id); requestAnimationFrame(() => { const el = document.getElementById('sup-one'); if (el && el.getBoundingClientRect().top > window.innerHeight * 0.7) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }); };
  return (
    <div className="stack sup" style={{ gap: 16 }}>
      <div className="page-head"><div><h1>Suppliers</h1><p>{cards.loading ? 'Loading…' : `${good.length === 0 ? 'No supplier is' : good.length === 1 ? '1 supplier is' : `${good.length} suppliers are`} ready to order from.${bad.length ? ` ${bad.length} ${bad.length === 1 ? 'is' : 'are'} missing something.` : ''}`}</p></div>
        <Button variant="primary" disabled={!can} title={can ? '' : 'Managers and admins only'} onClick={() => setOpen('new')}>Add a supplier</Button></div>
      <div className="row wrap" style={{ gap: 12 }}><input className="input" placeholder="Search suppliers…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search suppliers" style={{ maxWidth: 320 }} />
        <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={off} onChange={(e) => setOff(e.target.checked)} /> Show suppliers that are switched off</label></div>
      {cards.loading || shipping.loading ? <Skeleton h={260} r={14} /> : cards.error ? <div className="callout" role="alert">{cards.error} <Button size="sm" onClick={() => void cards.refresh()}>Try again</Button></div> : list.length === 0 ? <EmptyState icon="check" title="No suppliers here">{q ? 'No supplier matches that search.' : 'Add your first supplier.'}</EmptyState> :
        <div className="sup-two"><div className="stack" style={{ gap: 20 }}>{([['Ready to order from', good], ['Needs something first', bad], ['Switched off', gone]] as const).filter(([, l]) => l.length > 0).map(([t, l]) => <section key={t} aria-label={t}><h2>{t} ({l.length})</h2>
          <div className="sup-cards">{l.map(({ c, ready }) => { const w = late.get(c.id), miss = missing(ready); return (
            <button key={c.id} type="button" className="panel sup-card" onClick={() => pick(c.id)} aria-pressed={shown?.c.id === c.id} aria-label={`Supplier ${c.name}`}>
              <span className="sup-top"><b>{c.name}</b><small>{orderMethodLabel(c.order_method)}</small></span>
              <span className={`sup-say ${w || miss ? 'warn' : ''}`}>{w ? `${deliveries(w.count)} late, ${plural(w.units, 'item')}` : miss ? `Needs ${miss}` : 'Nothing late'}</span>
              <span className="sup-ticks">{([['Contact', ready.contact], ['Prices', ready.prices], ['Delivery', ready.delivery]] as const).map(([k, ok]) => <span key={k} className={ok ? 'good' : 'bad'}>{ok ? '✓' : '✗'} {k}</span>)}</span>
            </button>); })}</div></section>)}</div>
          {shown && <OneSupplier key={shown.c.id} c={shown.c} opts={shown.opts} ready={shown.ready} late={late.get(shown.c.id)} record={record.rows.find((r) => r.id === shown.c.id)} age={ageOf(shown.c.id)} can={can} onEdit={() => setOpen(shown.c.id)} />}</div>}
      {open && (open === 'new' || current) && <SupplierCardDialog key={open} supplier={current} canEdit={can} onClose={() => setOpen(null)} onCreated={(id) => { setSel(id); setOpen(id); }} />}
    </div>
  );
}

const missing = (r: Ready): string => { const l = [r.contact ? '' : 'an email address', r.prices ? '' : 'prices', r.delivery ? '' : 'delivery costs'].filter(Boolean); return l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}` : l[0] ?? ''; };

function OneSupplier({ c, opts, ready, late, record, age, can, onEdit }: { c: SupplierCardRow; opts: ShippingOptionRow[]; ready: Ready; late?: Late; record?: RecordRow; age?: number | null; can: boolean; onEdit: () => void }) {
  const toast = useToast(); const [busy, setBusy] = useState(false), gaps = cardGaps(c, opts, age);
  const refresh = async () => { setBusy(true); const r = await spAction('refresh_stats', {}); setBusy(false); toast.push(r.ok === false ? { tone: 'bad', title: 'Could not refresh', body: String(r.error) } : { tone: 'good', title: 'Delivery records worked out again', body: String(r.note ?? '') }); void refreshAll(); };
  const facts: [string, string, boolean?][] = [['Contact', [c.contact_name, c.email].filter(Boolean).join(', ') || 'Missing', !ready.contact], ['Prices', c.catalogue_items ? `${plural(c.catalogue_items, 'item')} in the catalogue` : 'None', !ready.prices], ['Delivery', shippingSummary(opts), !ready.delivery], ['Late now', late ? `${deliveries(late.count)}, ${plural(late.units, 'item')}` : 'Nothing'], ['Days to deliver', days(c.lead_time_days)], ['Smallest order', c.min_order_value ? money(c.min_order_value) : 'None set'],
    ['On time', record?.on_time_rate != null ? `${Math.round(record.on_time_rate)}% (${record.pos_late} of ${record.pos_considered} late${record.avg_days_late != null ? `, by ${days(Math.round(record.avg_days_late))} on average` : ''})` : record?.pos_considered ? 'Not enough deliveries to say' : 'No record yet'], ['Delivers to decorators', c.can_deliver_to_producer ? 'Yes' : 'No']];
  const acts: [string, () => void, boolean?][] = [...(!ready.contact ? [['Add an email address', onEdit, !can] as [string, () => void, boolean]] : []), ...(!ready.prices ? [['Load their prices', () => navigate('catalogue/files')] as [string, () => void]] : []), ...(!ready.delivery ? [['Add delivery costs', onEdit, !can] as [string, () => void, boolean]] : []), ...(late ? [[`See the ${deliveries(late.count)} late`, () => navigate('purchasing/all', { view: 'late', 'f.supplier': late.name })] as [string, () => void]] : []), [can ? 'Edit their card' : 'See their card', onEdit]];
  return (
    <aside className="panel sup-one" id="sup-one" aria-label="Chosen supplier">
      <div><h2>{c.name}</h2><p className="muted">Ordered by: {orderMethodLabel(c.order_method)}{isAutomatic(c.order_method) ? ' · ordered automatically' : ''}</p></div>
      {!c.is_active && <Status tone="medium">Switched off</Status>}
      {gaps.length > 0 && <div className="buy-note">{gaps.map((g) => <div key={g}>{g}</div>)}</div>}
      <dl>{facts.map(([k, v, miss]) => <div key={k}><dt>{k}</dt><dd className={miss ? 'warn' : ''}>{v}</dd></div>)}</dl>
      {c.catalogue_items > 0 && age != null && <p className="muted">{priceAgeWords(age)}</p>}
      {acts.map(([l, go, no], i) => <Button key={l} variant={i === 0 ? 'primary' : ''} disabled={no} onClick={go}>{l}</Button>)}
      {can && <Button variant="ghost" disabled={busy} onClick={() => void refresh()}>{busy ? 'Working it out…' : 'Work out delivery records again'}</Button>}
    </aside>
  );
}
