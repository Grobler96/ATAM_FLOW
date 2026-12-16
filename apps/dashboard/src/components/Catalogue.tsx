import { useMemo, useRef, useState } from 'react';
import { Button, EmptyState, Panel, Skeleton, Status } from '../ui/primitives';
import { useToast } from '../ui/overlay';
import { refreshAll, useView } from '../data/store';
import { useCtx } from '../data/context';
import { supabase } from '../lib/api';
import { parseCatalogue, TEMPLATE_CSV, type CatalogueRow } from '../lib/catalogue';
import { priceAgeWords, priceIsStale } from '../lib/profit';
import type { SupplierPriceAgeRow } from '../data/types';
import { itemsToLink, itemsToLinkCsv, parseLinks } from '../lib/supplierCodeLink';
import { LAYOUTS, parsePriceFile, readSpreadsheet, type InternalLine, type PriceLayout } from '../lib/priceFiles';
import type { SupplierCardRow } from '../lib/supplierCards';
import { money } from '../lib/domain';
import type { CatalogueRow as Item } from '../data/types';
import { ItemsToSetUp } from './ItemsToSetUp';
import { MatchEditor, blankMatch, draftFrom, type MatchDraft } from './CatalogueMatch';

// The product catalogue: which suppliers sell which item code, at what cost, and who is preferred. Raising a PO uses it to pick the supplier for each item.
export function CataloguePanel() {
  const cat = useView<Item>('ui_catalogue'); const { senior } = useCtx(); const toast = useToast(); const file = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<MatchDraft>(blankMatch); const [q, setQ] = useState(''); const [rows, setRows] = useState<CatalogueRow[] | null>(null); const [problems, setProblems] = useState<string[]>([]); const [busy, setBusy] = useState(false); const [fileName, setFileName] = useState('');
  const shown = useMemo(() => { const t = q.trim().toLowerCase(); return cat.rows.filter((r) => !t || `${r.item_code} ${r.supplier} ${r.product_name ?? ''} ${r.title ?? ''}`.toLowerCase().includes(t)).sort((a, b) => a.item_code.localeCompare(b.item_code) || a.supplier.localeCompare(b.supplier)).slice(0, 500); }, [cat.rows, q]);
  const items = useMemo(() => new Set(cat.rows.map((r) => r.item_code)).size, [cat.rows]);
  const ages = useView<SupplierPriceAgeRow>('ui_supplier_price_age'); const stale = useMemo(() => ages.rows.filter((a) => a.priced_items > 0 && priceIsStale(a.days_old)), [ages.rows]); const known = useView<{ sku: string }>('ui_known_skus'), internalLines = useView<InternalLine>('ui_known_sku_lines'), itemLines = useView<InternalLine>('ui_known_item_lines'), suppliers = useView<SupplierCardRow>('ui_supplier_cards');
  const activeSuppliers = useMemo(() => suppliers.rows.filter((s) => s.is_active).sort((a, b) => a.name.localeCompare(b.name)), [suppliers.rows]);
  const [layout, setLayout] = useState<PriceLayout>('ralawise'); const [supplierName, setSupplierName] = useState(''); const [pf, setPf] = useState<{ rows: CatalogueRow[]; notes: string[]; unpriced: string[]; name: string } | null>(null); const [pfBusy, setPfBusy] = useState(false); const pfFile = useRef<HTMLInputElement>(null);
  const [links, setLinks] = useState<Map<string, string>>(new Map()); const [linkName, setLinkName] = useState(''); const linkFile = useRef<HTMLInputElement>(null);
  const toLink = useMemo(() => itemsToLink(internalLines.rows.filter((l) => !l.supplier || /ralawise/i.test(l.supplier)), new Set(cat.rows.map((r) => r.item_code))), [internalLines.rows, cat.rows]);
  const downloadToLink = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([itemsToLinkCsv(toLink)], { type: 'text/csv' })); a.download = 'items-to-link.csv'; a.click(); URL.revokeObjectURL(a.href); };
  async function pickLinks(f: File | undefined) {
    if (!f) return; const r = parseLinks(await f.text()); setProblems(r.problems);
    if (r.problems.length && r.links.size === 0) { setLinks(new Map()); setLinkName(''); return; }
    setLinks(r.links); setLinkName(`${f.name}: ${r.links.size} code${r.links.size === 1 ? '' : 's'}${r.blank ? `, ${r.blank} left blank` : ''}`); setPf(null);
  }
  const guess = (l: PriceLayout) => activeSuppliers.find((s) => s.name.toLowerCase().includes(l === 'orn' ? 'orn' : l === 'pencarrie' ? 'pencarrie' : l === 'portwest' ? 'portwest' : l === 'prestige' ? 'prestige' : l === 'uneek' ? 'uneek' : 'ralawise'))?.name ?? '';
  const chosenSupplier = supplierName || guess(layout);
  async function pickPriceFile(f: File | undefined) {
    if (!f) return; setPf(null); setProblems([]);
    if (!chosenSupplier) { setProblems(['Choose the supplier first.']); return; }
    setPfBusy(true);
    try {
      const r = parsePriceFile(layout, await readSpreadsheet(f), chosenSupplier, new Set(known.rows.map((k) => k.sku)), layout === 'prestige' ? itemLines.rows : internalLines.rows, links);
      if (r.problems.length) setProblems(r.problems); else setPf({ rows: r.rows, notes: r.notes, unpriced: r.unpriced, name: f.name });
    } catch { setProblems(['That file could not be read. It needs to be the file as the supplier sent it: Excel (.xlsx), or the CSV for Prestige.']); }
    setPfBusy(false);
  }
  async function savePriceFile() {
    if (!pf) return; setBusy(true); setProblems([]);
    const { data, error } = await supabase.rpc('catalogue_import', { p_rows: pf.rows }); setBusy(false);
    const r = (data ?? {}) as { ok?: boolean; error?: string; problems?: string[]; rows?: number };
    if (error || r.ok === false) { setProblems([...(r.problems ?? [error?.message ?? r.error ?? 'The import did not work.'])]); return; }
    toast.push({ tone: 'good', title: `${r.rows ?? pf.rows.length} prices saved for ${chosenSupplier}` }); setPf(null); if (pfFile.current) pfFile.current.value = ''; void refreshAll();
  }

  async function pick(f: File | undefined) {
    if (!f) return; setFileName(f.name);
    const p = parseCatalogue(await f.text()); setRows(p.problems.length ? null : p.rows); setProblems(p.problems);
  }
  async function doImport() {
    if (!rows) return; setBusy(true); setProblems([]);
    const { data, error } = await supabase.rpc('catalogue_import', { p_rows: rows }); setBusy(false);
    const r = (data ?? {}) as { ok?: boolean; error?: string; problems?: string[]; rows?: number };
    if (error || r.ok === false) { setProblems([...(r.problems ?? [error?.message ?? r.error ?? 'The import did not work.'])]); return; }
    toast.push({ tone: 'good', title: `${r.rows ?? rows.length} catalogue lines saved` }); setRows(null); setFileName(''); if (file.current) file.current.value = ''; void refreshAll();
  }
  async function prefer(it: Item) {
    const { data, error } = await supabase.rpc('catalogue_set_preferred', { p_supplier: it.supplier_id, p_sku: it.item_code });
    const r = (data ?? {}) as { ok?: boolean; error?: string };
    toast.push(error || r.ok === false ? { tone: 'bad', title: 'Could not change it', body: error?.message ?? r.error } : { tone: 'good', title: `${it.supplier} is now preferred for ${it.item_code}` }); void cat.refresh();
  }
  const download = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([TEMPLATE_CSV], { type: 'text/csv' })); a.download = 'product-catalogue-template.csv'; a.click(); URL.revokeObjectURL(a.href); };
  return (
    <div className="stack" style={{ gap: 16 }}>
      {stale.length > 0 && <div className="callout" role="status" data-testid="stale-prices">{stale.map((a) => <div key={a.supplier_id}><b>{a.supplier}</b>: {priceAgeWords(a.days_old).toLowerCase()}. Prices change about every 3 months, so load their latest price file.</div>)}</div>}
      <ItemsToSetUp catalogue={cat.rows} suppliers={activeSuppliers} />
      {senior && <MatchEditor draft={draft} suppliers={activeSuppliers} knownSkus={[...new Set([...known.rows.map((k) => k.sku), ...cat.rows.map((r) => r.item_code)])].sort()} onClear={() => setDraft(blankMatch)} />}
      {senior && <Panel title="Load a supplier's price file">
        <div className="stack">
          <p className="dim">Pick the supplier and the file they sent us (Excel). Flow keeps only the items it already knows from stock and orders, with the supplier's title and price, and updates any price already there. Nothing is deleted. Load the file again when the supplier sends a new one.</p>
          <div className="row wrap">
            <label className="stack" style={{ gap: 4 }}><span className="dim">Layout</span><select className="input" aria-label="Price file layout" value={layout} onChange={(e) => { setLayout(e.target.value as PriceLayout); setSupplierName(''); setPf(null); setProblems([]); }}>{LAYOUTS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</select></label>
            <label className="stack" style={{ gap: 4 }}><span className="dim">Supplier</span><select className="input" aria-label="Supplier for the price file" value={chosenSupplier} onChange={(e) => { setSupplierName(e.target.value); setPf(null); }}><option value="">Choose…</option>{activeSuppliers.map((s) => <option key={s.id} value={s.name}>{s.name}</option>)}</select></label>
            <input ref={pfFile} type="file" accept={layout === 'prestige' || layout === 'uneek' ? '.csv,text/csv' : '.xlsx'} aria-label="Supplier price file" disabled={pfBusy || known.loading || itemLines.loading} onChange={(e) => void pickPriceFile(e.target.files?.[0])} />
          </div>
          <p className="dim">{LAYOUTS.find((l) => l.id === layout)?.hint}</p>
          {layout === 'ralawise' && <div className="callout soft" data-testid="link-codes">
            <b>Items Flow could not link to a Ralawise code ({toLink.length})</b>
            <p className="dim" style={{ margin: '4px 0' }}>These carry a DecoNetwork number, so Flow cannot order them until it knows Ralawise's own code. Download the list, fill in the <b>Ralawise code</b> column (the script <span className="mono">scripts/ralawise_link.py</span> suggests codes from Ralawise's customer data file), then pick the filled-in file here <i>before</i> the price file. Flow takes each item's price from the price file.</p>
            <div className="row wrap"><Button size="sm" disabled={toLink.length === 0} onClick={downloadToLink}>Download the list</Button><input ref={linkFile} type="file" accept=".csv,text/csv" aria-label="Ralawise codes file" onChange={(e) => void pickLinks(e.target.files?.[0])} />{linkName && <span className="dim" data-testid="link-codes-loaded">{linkName}</span>}</div>
          </div>}
          {pfBusy && <p className="dim" role="status">Reading the file…</p>}
          {pf && <div className="callout soft" data-testid="price-file-ready"><b>{pf.name}</b>: {pf.rows.length} prices ready for {chosenSupplier}. {pf.notes.map((n) => <div key={n}>{n}</div>)}{pf.unpriced.length > 0 && <div>{pf.unpriced.length} items Flow knows have no price in this file{pf.unpriced.length <= 12 ? `: ${pf.unpriced.join(', ')}` : ' (for example ' + pf.unpriced.slice(0, 5).join(', ') + ')'}.</div>} <Button variant="primary" size="sm" disabled={busy} onClick={() => void savePriceFile()}>{busy ? 'Saving…' : `Save ${pf.rows.length} prices`}</Button></div>}
        </div></Panel>}
      {senior && <Panel title="Load products from a spreadsheet">
        <div className="stack">
          <p className="dim">One row per supplier and item: <b>Supplier, Item code, Cost</b>, and optionally <b>Preferred</b> (put yes on the supplier you normally buy that item from). Save from Excel as CSV. The item code should be the same code DecoNetwork uses on orders. Loading it again updates costs; nothing is deleted. Any item with no preferred supplier gets its cheapest one.</p>
          <div className="row wrap"><input ref={file} type="file" accept=".csv,text/csv" aria-label="Catalogue CSV file" onChange={(e) => void pick(e.target.files?.[0])} /><Button size="sm" onClick={download}>Download a blank template</Button></div>
          {rows && <div className="callout soft"><b>{fileName}</b>: {rows.length} lines ready. <Button variant="primary" size="sm" disabled={busy} onClick={() => void doImport()}>{busy ? 'Saving…' : `Save ${rows.length} lines`}</Button></div>}
          {problems.length > 0 && <div className="callout" style={{ borderColor: 'rgba(255,107,107,.5)', background: 'var(--critical-soft)' }} role="alert">{problems.map((p) => <div key={p}>{p}</div>)}</div>}
        </div></Panel>}
      <Panel title={`Product catalogue · ${items} items, ${cat.rows.length} supplier prices`} flush actions={<input className="input" placeholder="Search item code, product or supplier…" aria-label="Search the catalogue" value={q} onChange={(e) => setQ(e.target.value)} />}>
        {cat.loading ? <Skeleton h={160} /> : cat.rows.length === 0 ? <EmptyState icon="stock" title="No products in the catalogue yet">{senior ? 'Load a spreadsheet above to add suppliers, item codes and costs.' : 'A manager or admin can load the catalogue from a spreadsheet.'}</EmptyState> :
          <div style={{ overflow: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}><thead><tr className="dim" style={{ textAlign: 'left' }}>{['Item code', 'Product', 'Supplier title', 'Supplier', 'Cost', 'Min qty', 'Stock', 'Preferred', ''].map((h) => <th key={h} style={{ padding: '10px 12px' }}>{h}</th>)}</tr></thead>
            <tbody>{shown.map((r) => <tr key={r.id} style={{ borderTop: '1px solid var(--border)' }}><td className="mono" style={{ padding: '8px 12px' }}>{r.item_code}</td><td style={{ padding: '8px 12px' }}>{r.product_name ?? <span className="dim">—</span>}</td><td style={{ padding: '8px 12px' }}>{r.title ?? <span className="dim">—</span>}</td><td style={{ padding: '8px 12px' }}>{r.supplier}</td><td className="num" style={{ padding: '8px 12px' }}>{r.cost === null ? '—' : money(r.cost, 2)}</td><td className="num" style={{ padding: '8px 12px' }}>{r.min_qty && r.min_qty > 1 ? r.min_qty : <span className="dim">—</span>}</td><td className="num" style={{ padding: '8px 12px' }}>{r.stock_available ?? <span className="dim">—</span>}</td><td style={{ padding: '8px 12px' }}>{r.is_preferred ? <Status tone="good">Preferred</Status> : ''}</td><td style={{ padding: '8px 12px', whiteSpace: 'nowrap' }}>{senior && <Button size="sm" onClick={() => { setDraft(draftFrom(r)); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Edit</Button>} {senior && !r.is_preferred && <Button size="sm" onClick={() => void prefer(r)}>Make preferred</Button>}</td></tr>)}</tbody></table>
            {cat.rows.length > shown.length && !q && <p className="dim" style={{ padding: 12 }}>Showing the first 500. Search to find a specific item.</p>}</div>}
      </Panel>
    </div>
  );
}
