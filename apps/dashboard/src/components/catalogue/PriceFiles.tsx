import { useMemo, useRef, useState } from 'react';
import { Button, Panel } from '../../ui/primitives';
import { useToast } from '../../ui/overlay';
import { refreshAll, useView } from '../../data/store';
import { useCtx } from '../../data/context';
import { supabase } from '../../lib/api';
import { parseCatalogue, TEMPLATE_CSV, type CatalogueRow } from '../../lib/catalogue';
import { comparePrices, type CatStyle, type PriceDiff } from '../../lib/catalogueBrowse';
import { priceAgeWords, priceIsStale } from '../../lib/profit';
import { itemsToLink, itemsToLinkCsv, parseLinks } from '../../lib/supplierCodeLink';
import { LAYOUTS, parsePriceFile, readSpreadsheet, type InternalLine, type PriceLayout } from '../../lib/priceFiles';
import { hasRange, readRange, type RangeResult } from '../../lib/supplierRange';
import { saveRange } from '../../data/catalogue';
import { money } from '../../lib/domain';
import type { CatalogueRow as Offer, SupplierPriceAgeRow } from '../../data/types';
import { plural, type SupplierOption } from './shared';

const leftOut = (n?: number) => (n ? `${plural(n, 'line')} left out, because somebody unlinked that supplier or said it was not a match.` : undefined);
const Problems = ({ list }: { list: string[] }) => <div className="callout" style={{ borderColor: 'rgba(255,107,107,.5)', background: 'var(--critical-soft)' }} role="alert">{list.map((p) => <div key={p}>{p}</div>)}</div>;
function PriceChanges({ diff }: { diff: PriceDiff }) {
  const some = (l: PriceDiff['up']) => l.slice(0, 5).map((x) => `${x.code} ${money(x.from, 2)} to ${money(x.to, 2)}`).join(', ');
  return <div data-testid="price-changes" style={{ margin: '6px 0' }}><div className="row wrap" style={{ gap: '4px 16px' }}><span><b className="num">{diff.fresh}</b> new</span><span className={diff.up.length ? 'warn' : ''}><b className="num">{diff.up.length}</b> going up</span><span className={diff.down.length ? 'good' : ''}><b className="num">{diff.down.length}</b> going down</span><span><b className="num">{diff.same}</b> the same</span></div>{diff.up.length > 0 && <div className="dim">Biggest rises: {some(diff.up)}</div>}{diff.down.length > 0 && <div className="dim">Biggest drops: {some(diff.down)}</div>}</div>;
}

// Suppliers' price files: how old each one is, and loading a new one. Nothing is saved until the changes have been shown.
export function PriceFiles({ offers, suppliers: activeSuppliers, styles }: { offers: Offer[]; suppliers: SupplierOption[]; styles: CatStyle[] }) {
  const { senior } = useCtx(); const toast = useToast(); const file = useRef<HTMLInputElement>(null), loader = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState<CatalogueRow[] | null>(null); const [problems, setProblems] = useState<string[]>([]), [csvProblems, setCsvProblems] = useState<string[]>([]); const [busy, setBusy] = useState(false); const [fileName, setFileName] = useState('');
  const ages = useView<SupplierPriceAgeRow>('ui_supplier_price_age'); const stale = useMemo(() => ages.rows.filter((a) => a.priced_items > 0 && priceIsStale(a.days_old)), [ages.rows]); const known = useView<{ sku: string }>('ui_known_skus'), internalLines = useView<InternalLine>('ui_known_sku_lines'), itemLines = useView<InternalLine>('ui_known_item_lines');
  const [layout, setLayout] = useState<PriceLayout>('ralawise'); const [supplierName, setSupplierName] = useState(''); const [pf, setPf] = useState<{ rows: CatalogueRow[]; notes: string[]; unpriced: string[]; name: string; range: RangeResult } | null>(null); const [pfBusy, setPfBusy] = useState(false); const pfFile = useRef<HTMLInputElement>(null);
  const [links, setLinks] = useState<Map<string, string>>(new Map()); const [linkName, setLinkName] = useState(''); const linkFile = useRef<HTMLInputElement>(null);
  const toLink = useMemo(() => itemsToLink(internalLines.rows.filter((l) => !l.supplier || /ralawise/i.test(l.supplier)), new Set(offers.map((r) => r.item_code))), [internalLines.rows, offers]);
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
      const sheet = await readSpreadsheet(f), r = parsePriceFile(layout, sheet, chosenSupplier, new Set(known.rows.map((k) => k.sku)), layout === 'prestige' ? itemLines.rows : internalLines.rows, links);
      if (r.problems.length) setProblems(r.problems); else setPf({ rows: r.rows, notes: r.notes, unpriced: r.unpriced, name: f.name, range: readRange(layout, sheet, new Set(styles.flatMap((s) => (s.code ? [s.code] : []))), new Map(styles.flatMap((s) => s.items.map((i) => [i.sku, i] as const))), r.rows) });
    } catch { setProblems(['That file could not be read. It needs to be the file as the supplier sent it: Excel (.xlsx), or the CSV for Prestige.']); }
    setPfBusy(false);
  }
  async function savePriceFile() {
    if (!pf) return; setBusy(true); setProblems([]);
    const { data, error } = await supabase.rpc('catalogue_import', { p_rows: pf.rows });
    const r = (data ?? {}) as { ok?: boolean; error?: string; problems?: string[]; rows?: number; left_out?: number };
    if (error || r.ok === false) { setBusy(false); setProblems([...(r.problems ?? [error?.message ?? r.error ?? 'The import did not work.'])]); return; }
    const wide = pf.range.rows.length ? await saveRange(chosenSupplier, pf.range.rows) : null; setBusy(false);
    if (wide && !wide.ok) { setProblems([`The ${r.rows ?? pf.rows.length} prices were saved, but the full range was not: ${wide.error} Press Save again to retry.`]); void refreshAll(); return; }
    toast.push({ tone: 'good', title: `${r.rows ?? pf.rows.length} prices saved for ${chosenSupplier}`, body: [wide && `${plural(pf.range.rows.length, 'colour and size', 'colours and sizes')} in their range saved too.`, wide?.linked && `${plural(wide.linked, 'item')} on your orders linked.`, leftOut(r.left_out)].filter(Boolean).join(' ') || undefined }); setPf(null); if (pfFile.current) pfFile.current.value = ''; void refreshAll();
  }

  async function pick(f: File | undefined) {
    if (!f) return; setFileName(f.name);
    const p = parseCatalogue(await f.text()); setRows(p.problems.length ? null : p.rows); setCsvProblems(p.problems);
  }
  async function doImport() {
    if (!rows) return; setBusy(true); setCsvProblems([]);
    const { data, error } = await supabase.rpc('catalogue_import', { p_rows: rows }); setBusy(false);
    const r = (data ?? {}) as { ok?: boolean; error?: string; problems?: string[]; rows?: number; left_out?: number };
    if (error || r.ok === false) { setCsvProblems([...(r.problems ?? [error?.message ?? r.error ?? 'The import did not work.'])]); return; }
    toast.push({ tone: 'good', title: `${r.rows ?? rows.length} catalogue lines saved`, body: leftOut(r.left_out) }); setRows(null); setFileName(''); if (file.current) file.current.value = ''; void refreshAll();
  }
  const download = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([TEMPLATE_CSV], { type: 'text/csv' })); a.download = 'product-catalogue-template.csv'; a.click(); URL.revokeObjectURL(a.href); };
  const diff = useMemo(() => (pf ? comparePrices(pf.rows, offers, chosenSupplier) : null), [pf, offers, chosenSupplier]);
  const counts = useMemo(() => { const m = new Map<string, number>(); for (const o of offers) m.set(o.supplier_id, (m.get(o.supplier_id) ?? 0) + 1); return m; }, [offers]);
  const load = (s: SupplierOption) => { const l = LAYOUTS.find((x) => guess(x.id) === s.name); if (l) setLayout(l.id); setSupplierName(s.name); setPf(null); setProblems([]); if (pfFile.current) pfFile.current.value = ''; loader.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  return (
    <div className="stack" style={{ gap: 16 }}>
      {stale.length > 0 && <div className="callout" role="status" data-testid="stale-prices">{stale.map((a) => <div key={a.supplier_id}><b>{a.supplier}</b>: {priceAgeWords(a.days_old).toLowerCase()}. Prices change about every 3 months, so load their latest price file.</div>)}</div>}
      <Panel title="Prices we hold"><div className="cat-suppliers">{activeSuppliers.filter((s) => counts.has(s.id)).map((s) => { const age = ages.rows.find((a) => a.supplier_id === s.id); return <div key={s.id}><b>{s.name}</b><span className="dim">{plural(counts.get(s.id) ?? 0, 'price')}{age ? `. ${priceAgeWords(age.days_old)}` : ''}</span>{senior && LAYOUTS.some((l) => guess(l.id) === s.name) && <Button size="sm" onClick={() => load(s)}>Load a new file</Button>}</div>; })}</div></Panel>
      {senior && <div ref={loader}><Panel title="Load a supplier's price file">
        <div className="stack">
          <p className="dim">Pick the supplier and the file they sent us (Excel). Flow updates the price of every item it already knows from stock and orders. From Ralawise, Prestige and PenCarrie it also keeps every other colour and size of the styles you sell, shown in the catalogue as not ordered yet. No price you hold is deleted. Load the file again when the supplier sends a new one.</p>
          <div className="row wrap">
            <label className="stack" style={{ gap: 4 }}><span className="dim">Layout</span><select className="input" aria-label="Price file layout" value={layout} onChange={(e) => { setLayout(e.target.value as PriceLayout); setSupplierName(''); setPf(null); setProblems([]); }}>{LAYOUTS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</select></label>
            <label className="stack" style={{ gap: 4 }}><span className="dim">Supplier</span><select className="input" aria-label="Supplier for the price file" value={chosenSupplier} onChange={(e) => { setSupplierName(e.target.value); setPf(null); }}><option value="">Choose…</option>{activeSuppliers.map((s) => <option key={s.id} value={s.name}>{s.name}</option>)}</select></label>
            <input ref={pfFile} type="file" accept={layout === 'prestige' || layout === 'uneek' ? '.csv,text/csv' : '.xlsx'} aria-label="Supplier price file" disabled={pfBusy || known.loading || itemLines.loading} onChange={(e) => void pickPriceFile(e.target.files?.[0])} />
          </div>
          <p className="dim">{LAYOUTS.find((l) => l.id === layout)?.hint}</p>
          {layout === 'ralawise' && <div className="callout soft" data-testid="link-codes">
            <b className="callout-h">Items Flow could not link to a Ralawise code ({toLink.length})</b>
            <p className="dim" style={{ margin: '4px 0' }}>These carry a DecoNetwork number, so Flow cannot order them until it knows Ralawise's own code. Download the list, fill in the Ralawise code column, then pick the filled-in file here <i>before</i> the price file. Flow takes each item's price from the price file.</p>
            <div className="row wrap"><Button size="sm" disabled={toLink.length === 0} onClick={downloadToLink}>Download the list</Button><input ref={linkFile} type="file" accept=".csv,text/csv" aria-label="Ralawise codes file" onChange={(e) => void pickLinks(e.target.files?.[0])} />{linkName && <span className="dim" data-testid="link-codes-loaded">{linkName}</span>}</div>
          </div>}
          {pfBusy && <p className="dim" role="status">Reading the file…</p>}
          {pf && diff && <div className="callout soft" data-testid="price-file-ready"><b>{pf.name}</b>: {pf.rows.length} prices ready for {chosenSupplier}. <PriceChanges diff={diff} />{hasRange(layout) && <div data-testid="range-ready">{pf.range.rows.length === 0 ? 'No other colours or sizes could be read from this file for the styles you sell.' : <>Also keeps the full range of {plural(pf.range.styles, 'style')} you sell: <b className="num">{pf.range.rows.length.toLocaleString('en-GB')}</b> colours and sizes.</>}{pf.range.unread > 0 && ` ${plural(pf.range.unread, 'line')} could not be read with certainty and ${pf.range.unread === 1 ? 'was' : 'were'} left out.`}</div>}{pf.notes.map((n) => <div key={n}>{n}</div>)}{pf.unpriced.length > 0 && <div>{pf.unpriced.length} items Flow knows have no price in this file{pf.unpriced.length <= 12 ? `: ${pf.unpriced.join(', ')}` : ' (for example ' + pf.unpriced.slice(0, 5).join(', ') + ')'}.</div>} <Button variant="primary" size="sm" disabled={busy} onClick={() => void savePriceFile()}>{busy ? 'Saving…' : `Save ${pf.rows.length} prices`}</Button></div>}
          {problems.length > 0 && <Problems list={problems} />}
        </div></Panel></div>}
      {senior && <Panel title="Load products from a spreadsheet">
        <div className="stack">
          <p className="dim">One row per supplier and item: <b>Supplier, Item code, Cost</b>, and optionally <b>Preferred</b> (put yes on the supplier you normally buy that item from). Save from Excel as CSV. The item code should be the same code DecoNetwork uses on orders. Loading it again updates costs; nothing is deleted. Any item with no preferred supplier gets its cheapest one.</p>
          <div className="row wrap"><input ref={file} type="file" accept=".csv,text/csv" aria-label="Catalogue CSV file" onChange={(e) => void pick(e.target.files?.[0])} /><Button size="sm" onClick={download}>Download a blank template</Button></div>
          {rows && <div className="callout soft"><b>{fileName}</b>: {rows.length} lines ready. <Button variant="primary" size="sm" disabled={busy} onClick={() => void doImport()}>{busy ? 'Saving…' : `Save ${rows.length} lines`}</Button></div>}
          {csvProblems.length > 0 && <Problems list={csvProblems} />}
        </div></Panel>}
    </div>
  );
}
