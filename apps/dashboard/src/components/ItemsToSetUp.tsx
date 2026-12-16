import { useMemo, useState } from 'react';
import { Button, EmptyState, Panel, Skeleton } from '../ui/primitives';
import { useToast } from '../ui/overlay';
import { refreshAll, useView } from '../data/store';
import { useCtx } from '../data/context';
import { supabase } from '../lib/api';
import { money } from '../lib/domain';
import { suggestMatches, type SetUpItem } from '../lib/itemsToSetUp';
import type { CatalogueRow } from '../data/types';

// Items on orders that need buying but that no supplier is linked to. Pick the supplier's matching item (one click) or choose a supplier and cost by hand.
export function ItemsToSetUp({ catalogue, suppliers }: { catalogue: CatalogueRow[]; suppliers: { id: string; name: string }[] }) {
  const items = useView<SetUpItem>('ui_items_to_set_up'); const { senior } = useCtx(); const toast = useToast();
  const [open, setOpen] = useState<string | null>(null); const [sup, setSup] = useState(''); const [cost, setCost] = useState(''); const [code, setCode] = useState(''); const [busy, setBusy] = useState(false);
  const rows = useMemo(() => items.rows.map((i) => ({ i, sugg: suggestMatches(i, catalogue) })).sort((a, b) => (b.sugg.length > 0 ? 1 : 0) - (a.sugg.length > 0 ? 1 : 0) || b.i.qty_needed - a.i.qty_needed), [items.rows, catalogue]);
  async function link(i: SetUpItem, supplierId: string, supplierName: string, c: number | null, theirCode: string) {
    setBusy(true);
    const { data, error } = await supabase.rpc('catalogue_save_offer', { p_supplier: supplierId, p_sku: i.sku, p_cost: c, p_min_qty: null, p_stock: null, p_supplier_sku: theirCode || null, p_make_preferred: true });
    setBusy(false); const r = (data ?? {}) as { ok?: boolean; error?: string };
    if (error || r.ok === false) { toast.push({ tone: 'bad', title: 'Could not link it', body: error?.message ?? r.error }); return; }
    toast.push({ tone: 'good', title: `${supplierName} linked for ${i.product_name ?? i.sku}` }); setOpen(null); setSup(''); setCost(''); setCode(''); void refreshAll();
  }
  const label = (i: SetUpItem) => `${i.product_name ?? i.sku}${i.style ? ` (${i.style})` : ''} · ${[i.colour, i.size].filter(Boolean).join(' · ')}`;
  return (
    <Panel title={`Items to set up · ${items.rows.length}`} data-testid="items-to-set-up">
      <div className="stack">
        <p className="dim">These items are on orders that need stock, but no supplier is linked to them, so Flow can't pick who to buy from. Where a supplier's own item has the same style, colour and size, Flow suggests it: one click links it. You can also pick a supplier and a price by hand, or leave the price blank and fill it in later.</p>
        {items.loading ? <Skeleton h={120} /> : rows.length === 0 ? <EmptyState icon="check" title="Nothing to set up">Every item that needs buying already has a supplier.</EmptyState> :
          <div style={{ overflow: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead><tr className="dim" style={{ textAlign: 'left' }}>{['Item', 'Needed', 'Orders', 'Link to'].map((h) => <th key={h} style={{ padding: '8px 12px' }}>{h}</th>)}</tr></thead>
            <tbody>{rows.map(({ i, sugg }) => <tr key={i.sku} style={{ borderTop: '1px solid var(--border)', verticalAlign: 'top' }}>
              <td style={{ padding: '8px 12px' }}>{label(i)}<div className="dim mono" style={{ fontSize: 11 }}>{i.sku}{i.usual_supplier ? ` · usually ${i.usual_supplier}` : ''}</div></td>
              <td className="num" style={{ padding: '8px 12px' }}>{i.qty_needed}</td>
              <td style={{ padding: '8px 12px' }} title={i.order_refs.join(', ')}>{i.order_refs.slice(0, 3).join(', ')}{i.order_count > 3 ? ` +${i.order_count - 3}` : ''}</td>
              <td style={{ padding: '8px 12px' }}>{!senior ? <span className="dim">A manager can link this.</span> : open === i.sku ? <div className="row wrap">
                <select className="input" aria-label="Supplier" value={sup} onChange={(e) => setSup(e.target.value)}><option value="">Choose supplier…</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
                <input className="input" aria-label="Cost each" placeholder="Cost £ (optional)" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} style={{ width: 130 }} />
                <input className="input" aria-label="Supplier's own code" placeholder="Their code (optional)" value={code} onChange={(e) => setCode(e.target.value)} style={{ width: 150 }} />
                <Button variant="primary" size="sm" disabled={busy || !sup || (cost.trim() !== '' && !(Number(cost) > 0))} onClick={() => void link(i, sup, suppliers.find((s) => s.id === sup)?.name ?? '', cost.trim() ? Number(cost) : null, code.trim())}>Link</Button>
                <Button variant="ghost" size="sm" onClick={() => setOpen(null)}>Cancel</Button></div> : <div className="row wrap">
                {sugg.slice(0, 3).map((s) => <Button key={s.row.id} size="sm" disabled={busy} title={s.row.title ?? ''} onClick={() => void link(i, s.row.supplier_id, s.row.supplier, s.row.cost, s.row.supplier_sku ?? s.row.item_code)}>{s.row.supplier} {s.row.supplier_sku ?? s.row.item_code}{s.row.cost != null ? ` · ${money(s.row.cost, 2)}` : ''}</Button>)}
                <Button variant="ghost" size="sm" onClick={() => { setOpen(i.sku); setSup(''); setCost(''); setCode(''); }}>{sugg.length ? 'Other…' : 'Choose supplier…'}</Button></div>}</td></tr>)}</tbody></table></div>}
      </div>
    </Panel>
  );
}
