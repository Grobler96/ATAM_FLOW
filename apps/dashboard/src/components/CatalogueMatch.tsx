import { useEffect, useState } from 'react';
import { Button, Panel } from '../ui/primitives';
import { useToast } from '../ui/overlay';
import { refreshAll } from '../data/store';
import { supabase } from '../lib/api';
import type { CatalogueRow } from '../data/types';

export interface MatchDraft { sku: string; supplierId: string; cost: string; minQty: string; stock: string; supplierSku: string }
export const blankMatch: MatchDraft = { sku: '', supplierId: '', cost: '', minQty: '', stock: '', supplierSku: '' };
export const draftFrom = (r: CatalogueRow): MatchDraft => ({ sku: r.item_code, supplierId: r.supplier_id, cost: r.cost == null ? '' : String(r.cost), minQty: r.min_qty && r.min_qty > 1 ? String(r.min_qty) : '', stock: r.stock_available == null ? '' : String(r.stock_available), supplierSku: r.supplier_sku ?? '' });
const num = (t: string) => (t.trim() === '' ? null : Number(t));

// Add a supplier's match for an item, or change one: cost, minimum quantity, stock, the supplier's own code. Managers only (the database checks too).
export function MatchEditor({ draft, suppliers, knownSkus, onClear }: { draft: MatchDraft; suppliers: { id: string; name: string }[]; knownSkus: string[]; onClear: () => void }) {
  const toast = useToast(); const [f, setF] = useState<MatchDraft>(draft); const [preferred, setPreferred] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  useEffect(() => { setF(draft); setErr(''); }, [draft]);
  const set = (k: keyof MatchDraft) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  async function save() {
    setErr('');
    const cost = num(f.cost), min = num(f.minQty), stock = num(f.stock);
    if (!f.sku.trim()) return setErr('Give the item code.'); if (!f.supplierId) return setErr('Choose the supplier.');
    if ([cost, min, stock].some((n) => n !== null && !Number.isFinite(n))) return setErr('Cost, minimum quantity and stock have to be numbers.');
    setBusy(true);
    const { data, error } = await supabase.rpc('catalogue_save_offer', { p_supplier: f.supplierId, p_sku: f.sku.trim(), p_cost: cost, p_min_qty: min, p_stock: stock, p_supplier_sku: f.supplierSku.trim() || null, p_make_preferred: preferred });
    setBusy(false);
    const r = (data ?? {}) as { ok?: boolean; error?: string; added?: boolean };
    if (error || r.ok === false) { setErr(error?.message ?? r.error ?? 'It did not save.'); return; }
    toast.push({ tone: 'good', title: r.added ? `${suppliers.find((s) => s.id === f.supplierId)?.name} added for ${f.sku.trim()}` : `${f.sku.trim()} updated` });
    setPreferred(false); setF(blankMatch); onClear(); void refreshAll();
  }
  const input = (label: string, k: keyof MatchDraft, extra: Record<string, string | number> = {}) => <label className="stack" style={{ gap: 4 }}><span className="dim">{label}</span><input className="input" aria-label={label} value={f[k]} onChange={set(k)} {...extra} /></label>;
  return (
    <Panel title="Match an item to a supplier">
      <div className="stack">
        <p className="dim">Flow matches by the item code. Pick the code and a supplier to add that supplier as another place to buy it, or change the cost, minimum quantity or stock of a match already there (the Edit button on a row fills this in). Blank boxes leave that value as it is. Create PO uses these to suggest the best supplier and warn about stock and minimum quantities.</p>
        <div className="row wrap">
          {input('Item code', 'sku', { list: 'catalogue-skus', placeholder: 'e.g. JC001' })}
          <datalist id="catalogue-skus">{knownSkus.slice(0, 2000).map((s) => <option key={s} value={s} />)}</datalist>
          <label className="stack" style={{ gap: 4 }}><span className="dim">Supplier</span><select className="input" aria-label="Supplier for the match" value={f.supplierId} onChange={set('supplierId')}><option value="">Choose…</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          {input('Cost (£ each)', 'cost', { inputMode: 'decimal', placeholder: '0.00' })}
          {input('Minimum quantity', 'minQty', { inputMode: 'numeric', placeholder: '1' })}
          {input('In stock', 'stock', { inputMode: 'numeric', placeholder: 'unknown' })}
          {input('Their own code', 'supplierSku')}
        </div>
        <label className="check"><input type="checkbox" checked={preferred} onChange={(e) => setPreferred(e.target.checked)} /> Make this the usual supplier for the item</label>
        {err && <div className="callout" style={{ borderColor: 'rgba(255,107,107,.5)', background: 'var(--critical-soft)' }} role="alert">{err}</div>}
        <div className="row"><Button variant="primary" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save match'}</Button><Button variant="ghost" onClick={() => { setF(blankMatch); setErr(''); onClear(); }}>Clear</Button></div>
      </div>
    </Panel>
  );
}
