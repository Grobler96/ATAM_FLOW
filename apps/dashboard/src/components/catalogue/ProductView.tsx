import { useEffect, useMemo, useState } from 'react';
import { Button, Field, Panel, Status } from '../../ui/primitives';
import { money } from '../../lib/domain';
import { normText } from '../../lib/itemsToSetUp';
import { GARMENT_TYPES, itemState, lowest, usualOf, worstState, type CatItem, type CatStyle } from '../../lib/catalogueBrowse';
import { findMatches, rejectionKey, type Rejection, type Spelling } from '../../lib/catalogueMatch';
import { rangeGrid, type RangeCell } from '../../lib/supplierRange';
import { useCatalogueHistory, useRange } from '../../data/catalogue';
import { useView } from '../../data/store';
import { useCtx } from '../../data/context';
import type { BuyLineRow } from '../../data/types';
import { OrderTags } from '../common';
import { Garment } from './Garment';
import { Dot, EMPTY_LINK, linkRows, plural, sizeWords, STATE_WORDS, useChange, type LinkDraft, type SupplierOption } from './shared';

const when = (at: string) => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const span = (a: number | null, b: number | null) => (a === null || b === null ? 'No price' : a === b ? money(a, 2) : `${money(a, 2)} to ${money(b, 2)}`);

export function ProductView({ style, item, suppliers, rejections, spelling, onMoved }: { style: CatStyle; item?: string; suppliers: SupplierOption[]; rejections: Rejection[]; spelling: Spelling; onMoved: (sku: string) => void }) {
  const { senior, canAct } = useCtx(); const { busy, run, undo } = useChange(); const history = useCatalogueHistory(), buy = useView<BuyLineRow>('ui_order_buy_lines');
  const cell = (i: CatItem) => style.items.filter((x) => normText(x.colour) === normText(i.colour) && x.size === i.size).map((x) => x.sku);
  const start = () => { const i = style.items.find((x) => x.sku === item) ?? style.items.find((x) => itemState(x) === 'needed') ?? style.items[0]; return cell(i); };
  const range = useRange(style.code), grid = useMemo(() => rangeGrid(style, range.rows), [style, range.rows]); const [full, setFull] = useState(true), [option, setOption] = useState<RangeCell | null>(null);
  const [sel, setSelNow] = useState<string[]>(start), setSel = (s: string[]) => { setOption(null); setSelNow(s); }; useEffect(() => { setSel(start()); }, [style.key, item]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [draft, setDraft] = useState<LinkDraft>(EMPTY_LINK); const [err, setErr] = useState(''); const [editing, setEditing] = useState(false);
  const picked = style.items.filter((i) => sel.includes(i.sku)), first = picked[0] ?? style.items[0], one = picked.length === 1;
  const cells = useMemo(() => { const m = new Map<string, CatItem[]>(); for (const i of style.items) { const k = normText(i.colour) + '|' + i.size, l = m.get(k); if (l) l.push(i); else m.set(k, [i]); } return m; }, [style.items]);
  const rowsOf = (c: string) => style.items.filter((i) => normText(i.colour) === normText(c));
  const what = one ? `${style.code ?? style.name} ${[first.colour, first.size].filter(Boolean).join(' ')}` : `${picked.length} items of ${style.code ?? style.name}`;

  // Each supplier of what is picked, cheapest first.
  const offers = useMemo(() => { const all = picked.flatMap((i) => i.offers.map((o) => ({ i, o }))), ids = [...new Set(all.map((x) => x.o.supplier_id))], top = Math.max(...all.map((x) => x.o.cost ?? 0), 0.01), low = lowest(all.map((x) => x.o));
    return ids.map((id) => { const mine = all.filter((x) => x.o.supplier_id === id), costs = mine.map((x) => x.o.cost).filter((c): c is number => c !== null); return { id, name: mine[0].o.supplier, mine, lo: costs.length ? Math.min(...costs) : null, hi: costs.length ? Math.max(...costs) : null, top, cheap: costs.length > 0 && low !== null && Math.min(...costs) <= low + 0.004, usual: mine.every((x) => x.o.is_preferred) }; }).sort((a, b) => (a.lo ?? 1e9) - (b.lo ?? 1e9)); }, [picked]);
  // Picked items with no supplier, where a supplier plainly sells the same style, colour and size.
  const matched = useMemo(() => { const no = new Set(rejections.map((r) => rejectionKey(r.sku, r.supplier_id, r.code))); return picked.filter((i) => i.offers.length === 0).flatMap((i) => { const m = findMatches(i, style, no, spelling, range.rows)[0]; return m?.kind === 'exact' ? [{ i, m }] : []; }); }, [picked, style, rejections, spelling, range.rows]);
  const waiting = useMemo(() => { const s = new Set(sel); return buy.rows.filter((b) => s.has(b.sku) && b.qty_needed > 0); }, [buy.rows, sel]);
  const orderIds = [...new Set(waiting.map((w) => w.order_id))], refs = [...new Set(waiting.map((w) => w.order_ref))];
  const changes = useMemo(() => { const mine = new Set(style.items.map((i) => i.sku)), seen = new Set<string>(); return [...history.rows].sort((a, b) => b.id - a.id).map((h) => { const latest = !h.skus.some((s) => seen.has(s)); h.skus.forEach((s) => seen.add(s)); return { h, latest }; }).filter((x) => x.h.skus.some((s) => mine.has(s))).slice(0, 12); }, [history.rows, style.items]);

  const [multi, setMulti] = useState(false); const wide = full && grid.count > 0, colours = wide ? grid.colours : style.colours, sizes = wide ? grid.sizes : style.sizes;
  const listed = style.suppliers.filter((s) => /ralawise|prestige|pencarrie/i.test(s));
  // One click picks one size. With "Pick several" on, clicks add and take away.
  const toggle = (its: CatItem[]) => { const ks = its.map((i) => i.sku); if (!multi) return setSel(ks); const on = ks.every((k) => sel.includes(k)), next = on ? sel.filter((k) => !ks.includes(k)) : [...new Set([...sel, ...ks])]; if (next.length) setSel(next); };
  async function save() { const r = linkRows(draft, picked); setErr(r.error); if (r.error) return; const name = suppliers.find((s) => s.id === draft.supplier)?.name ?? 'Supplier'; if (await run('catalogue_link', { p_rows: r.rows, p_make_usual: draft.usual }, sel, `${name} saved for ${what}`)) setDraft(EMPTY_LINK); }
  const edit = (id: string) => { const o = picked[0]?.offers.find((x) => x.supplier_id === id); setErr(''); setDraft({ supplier: id, usual: false, cost: one && o?.cost != null ? String(o.cost) : '', code: one ? o?.supplier_sku ?? '' : '', min: one && o?.min_qty && o.min_qty > 1 ? String(o.min_qty) : '', stock: one && o?.stock_available != null ? String(o.stock_available) : '' }); document.getElementById('cat-link')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
  const set = (k: 'cost' | 'code' | 'min' | 'stock') => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [k]: e.target.value }));
  const allHidden = style.items.every((i) => i.hidden), someHidden = picked.some((i) => i.hidden);

  return (<>
    {editing && senior && <EditDetails key={sel.join()} style={style} picked={picked} busy={busy} onClose={() => setEditing(false)} onSave={async (rows, sku) => { if (await run('catalogue_save_items', { p_rows: rows, p_new: false }, rows.map((r) => String(r.sku)), 'Details saved')) { setEditing(false); onMoved(sku); } }} />}
    <div className="cat-two">
      <div className="cat-col"><section className="panel" style={{ overflow: 'hidden' }}>
        <div className="cat-stage" style={{ padding: 16 }}><Garment shape={style.shape} colour={option?.colour ?? first.colour} height={250} label={`${style.type}, ${(option?.colour ?? first.colour) || 'colour not known'}`} /></div>
        <div className="stack" style={{ padding: 16, gap: 10 }}>
          <div><h2 style={{ fontSize: 20, lineHeight: 1.25 }}>{style.name}</h2><div className="dim" style={{ marginTop: 4 }}>{style.code ? <span className="mono">{style.code}</span> : 'No style code'} · {style.type}</div></div>
          <div className="row wrap" style={{ gap: 8 }}><Dot colour={option?.colour ?? first.colour} /><b>{(option?.colour ?? first.colour) || 'Colour not known'}</b>{first.own && <Status tone="info">Our own product</Status>}{allHidden && <Status>Hidden</Status>}</div>
          <p className={style.onOrders ? 'warn' : 'dim'} style={{ margin: 0 }}>{style.onOrders ? `${plural(style.onOrders, 'unit')} on open orders` : 'None on open orders right now'}</p>
          {senior && <div className="row wrap"><Button onClick={() => setEditing(!editing)} aria-expanded={editing}>Edit details</Button><Button disabled={busy} onClick={() => void run('catalogue_hide', { p_skus: style.items.map((i) => i.sku), p_hidden: !allHidden }, style.items.map((i) => i.sku), allHidden ? `${style.name} is back in the catalogue` : `${style.name} hidden from the catalogue`)}>{allHidden ? 'Put back in the catalogue' : 'Hide, discontinued'}</Button></div>}
        </div>
      </section>
      <Panel title="Changes" className="cat-last"><div className="cat-hist">{changes.length === 0 ? <p className="dim" style={{ margin: 0 }}>Every link, price and detail changed on this page is listed here with who did it.</p> : changes.map(({ h, latest }) => <div key={h.id} className="row"><div className="grow">{h.note}<div className="dim" style={{ fontSize: 12.5 }}>{h.who || 'Flow'}, {when(h.at)}, {plural(h.skus.length, 'item')}</div></div>{senior && latest && <Button size="sm" disabled={busy} onClick={() => void undo(h.id, h.skus)}>Undo</Button>}</div>)}</div></Panel></div>
      <div className="cat-col"><Panel title="Colours and sizes" actions={senior ? <><label className="check"><input type="checkbox" checked={multi} onChange={(e) => setMulti(e.target.checked)} /> Pick several</label><Button size="sm" onClick={() => { setMulti(true); setSel(style.items.map((i) => i.sku)); }}>Pick all {style.items.length}</Button></> : undefined}>
        <div className="stack" style={{ gap: 10 }}>
          <div className="row wrap" style={{ gap: '6px 16px' }}><span className="dim grow">Click a size to see who sells it, or a colour to pick every size in it.</span>{(['ok', 'dear', 'needed', 'none'] as const).map((s) => <span key={s} className="row dim" style={{ gap: 6, fontSize: 12.5 }}><span className={`cat-key cat-${s}`} />{STATE_WORDS[s]}</span>)}{wide && <span className="row dim" style={{ gap: 6, fontSize: 12.5 }}><span className="cat-key cat-option" />Not ordered yet</span>}</div>
          {grid.count > 0 ? <label className="check"><input type="checkbox" checked={full} onChange={(e) => { setFull(e.target.checked); setOption(null); }} /> Show the {plural(grid.count, 'colour and size', 'colours and sizes')} we have not ordered yet</label>
            : range.error ? <p className="dim" style={{ margin: 0 }}>The full range could not be loaded, so only what has been ordered shows here.</p>
              : !range.loading && range.rows.length === 0 && listed.length > 0 && <p className="dim" style={{ margin: 0 }} data-testid="range-missing">Only what has been on an order or in stock shows here. {senior ? <>Load the latest {listed.join(' or ')} price file in <a href="#/catalogue/files">Price files</a> to see every colour and size.</> : 'The rest shows once the latest price file is loaded.'}</p>}
          <div className="cat-matrix"><table><thead><tr><th scope="col">Colour</th>{sizes.map((z) => <th key={z} scope="col">{z || 'No size'}</th>)}</tr></thead>
            <tbody>{colours.map((c) => <tr key={c}><th scope="row"><Button size="sm" disabled={!style.colours.includes(c)} onClick={() => { setMulti(true); setSel(rowsOf(c).map((i) => i.sku)); }}><Dot colour={c} />{c || 'No colour'}</Button></th>
              {sizes.map((z) => { const its = cells.get(normText(c) + '|' + z) ?? [], o = wide ? grid.cells.get(normText(c) + '|' + z) : undefined;
                if (its.length === 0) return o ? <td key={z}><button className="cat-cell cat-option" aria-pressed={option === o} aria-label={`${c} ${z}: Not ordered yet, ${o.rows[0].supplier} ${money(o.rows[0].cost, 2)}`} title={o.rows[0].code} onClick={() => setOption(o)}>{money(o.rows[0].cost, 2)}</button></td> : <td key={z} />; const st = worstState(its), best = its.find((i) => i.offers.length > 0), u = best && usualOf(best);
                return <td key={z}><button className={`cat-cell cat-${st}`} aria-pressed={!option && its.every((i) => sel.includes(i.sku))} aria-label={`${c} ${z}: ${STATE_WORDS[st]}${u ? `, ${u.supplier}${u.cost !== null ? ` ${money(u.cost, 2)}` : ''}` : ''}`} title={its.length > 1 ? `${its.length} item codes` : its[0].sku} onClick={() => toggle(its)}>{st === 'needed' ? 'Link' : u ? (u.cost === null ? 'No price' : money(u.cost, 2)) : 'None'}</button></td>; })}</tr>)}</tbody></table></div>
        </div>
      </Panel>
      {option ? <Panel title={[option.colour, option.size].filter(Boolean).join(', ')}><div className="stack" data-testid="catalogue-option">
        <div><b>Not ordered yet.</b> <span className="dim">Nothing to buy or set up. When an order needs this size, Flow links the supplier and price below by itself, as long as the colour and size match exactly.</span></div>
        {option.rows.map((r) => <div key={r.supplier_id + r.code} className="cat-offer"><div className="grow"><b>{r.supplier}</b><div className="dim" style={{ fontSize: 12.5, overflowWrap: 'anywhere' }}><span className="mono">{r.code}</span> · price from {new Date(r.updated_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</div></div><b className="num" style={{ fontSize: 17 }}>{money(r.cost, 2)}</b></div>)}
      </div></Panel> : <Panel title={one ? sizeWords(first) : `${picked.length} items picked`} actions={<><Button variant="primary" disabled={!canAct || orderIds.length === 0} title={orderIds.length ? '' : 'No order needs this right now'} onClick={() => window.dispatchEvent(new CustomEvent('atamflow:create-po', { detail: orderIds }))}>Start a PO</Button>{senior && !allHidden && picked.length < style.items.length && <Button size="sm" disabled={busy} onClick={() => void run('catalogue_hide', { p_skus: sel, p_hidden: !someHidden }, sel, someHidden ? `${what} put back` : `${what} hidden`)}>{someHidden ? 'Put back' : 'Hide these'}</Button>}</>}>
        <div className="stack" data-testid="catalogue-suppliers">
          {one ? <div className="dim mono" style={{ overflowWrap: 'anywhere', fontSize: 12.5 }}>{sel[0]}</div> : <div className="row wrap" style={{ gap: 6 }}>{picked.slice(0, 6).map((i) => <button key={i.sku} className="chip mono" title="Look at this item code only" onClick={() => setSel([i.sku])}>{i.sku}</button>)}{picked.length > 6 && <span className="dim">and {picked.length - 6} more</span>}</div>}
          {refs.length > 0 && <div className="row wrap"><span className="warn">{plural(waiting.reduce((n, w) => n + w.qty_needed, 0), 'unit')} still to buy for</span><OrderTags refs={refs} max={6} /></div>}
          {senior && matched.length > 0 && <div className="callout soft" data-testid="catalogue-matched"><div className="row wrap"><span className="grow">{matched.length === 1 ? <>{matched[0].m.supplier} sells this as <span className="mono">{matched[0].m.code}</span>{matched[0].m.cost !== null ? ` at ${money(matched[0].m.cost, 2)}` : ''}, but the item on your orders is not linked to it.</> : `${matched.length} of these are not linked, and a supplier sells the same style, colour and size.`}</span><Button variant="primary" size="sm" disabled={busy} onClick={() => void run('catalogue_link', { p_rows: matched.map(({ i, m }) => ({ supplier_id: m.supplierId, sku: i.sku, supplier_sku: m.code, ...(m.cost !== null ? { cost: m.cost } : {}) })), p_make_usual: true }, matched.map((x) => x.i.sku), `${plural(matched.length, 'item')} linked`)}>{matched.length === 1 ? 'Link it' : `Link all ${matched.length}`}</Button></div></div>}
          {offers.length === 0 && <div className="callout" style={{ borderColor: 'rgba(255,107,107,.45)', background: 'var(--critical-soft)' }}>No supplier is linked, so Flow cannot order this.{senior ? ' Link one below.' : ' A manager can link one.'}</div>}
          {offers.map((o) => { const solo = one ? o.mine[0].o : null; return <div key={o.id} className={`cat-offer ${o.usual ? 'usual' : ''}`} data-testid="catalogue-offer">
            <div><b>{o.name}</b><div className="dim" style={{ fontSize: 12.5, overflowWrap: 'anywhere' }}>{solo ? <><span className="mono">{solo.supplier_sku ?? solo.item_code}</span>{solo.min_qty && solo.min_qty > 1 ? ` · at least ${solo.min_qty}` : ''}{solo.stock_available !== null && solo.stock_available !== undefined ? ` · ${solo.stock_available} in stock` : ''} · price from {new Date(solo.updated_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</> : `Sells ${o.mine.length} of these ${picked.length}`}</div></div>
            <div className="cat-barline" aria-hidden="true"><i className={o.cheap ? 'low' : ''} style={{ width: `${Math.round(((o.hi ?? 0) / o.top) * 100)}%` }} /></div><b className="num" style={{ fontSize: 17 }}>{span(o.lo, o.hi)}</b>
            {o.usual ? <Status tone="good">Usual supplier</Status> : senior && <Button size="sm" disabled={busy} onClick={() => void run('catalogue_make_usual', { p_supplier: o.id, p_skus: sel }, sel, `${o.name} is now the usual supplier for ${what}`)}>Make usual</Button>}
            {senior && <Button size="sm" onClick={() => edit(o.id)}>Change</Button>}{senior && <Button size="sm" disabled={busy} title="Take this supplier off. Flow remembers, so a price file will not bring the same link back." onClick={() => void run('catalogue_unlink', { p_supplier: o.id, p_skus: sel }, sel, `${o.name} unlinked from ${what}`)}>Unlink</Button>}
          </div>; })}
          {senior && <form id="cat-link" className="stack" style={{ borderTop: '1px solid var(--border)', paddingTop: 14, gap: 10 }} onSubmit={(e) => { e.preventDefault(); void save(); }}>
            <b>{one ? 'Add or change a supplier' : `Add or change a supplier for all ${picked.length}`}</b>
            <div className="cat-form">
              <Field label="Supplier"><select className="select" value={draft.supplier} onChange={(e) => setDraft((d) => ({ ...d, supplier: e.target.value }))}><option value="">Choose…</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
              <Field label="Cost each (£)"><input className="input" inputMode="decimal" placeholder="Leave as it is" value={draft.cost} onChange={set('cost')} /></Field>
              {one && <Field label="Their code"><input className="input" placeholder="Leave as it is" maxLength={60} value={draft.code} onChange={set('code')} /></Field>}
              <Field label="Minimum quantity"><input className="input" inputMode="numeric" placeholder="Leave as it is" value={draft.min} onChange={set('min')} /></Field>
              <Field label="Their stock"><input className="input" inputMode="numeric" placeholder="Leave as it is" value={draft.stock} onChange={set('stock')} /></Field>
            </div>
            <div className="row wrap"><label className="check grow"><input type="checkbox" checked={draft.usual} onChange={(e) => setDraft((d) => ({ ...d, usual: e.target.checked }))} /> Make this the usual supplier</label><Button variant="primary" type="submit" disabled={busy || !draft.supplier}>{busy ? 'Saving…' : one ? 'Save supplier' : `Save for ${picked.length} items`}</Button></div>
            {err && <p className="bad" role="alert" style={{ margin: 0 }}>{err}</p>}
          </form>}
        </div>
      </Panel>}
    </div></div>
  </>);
}

function EditDetails({ style, picked, busy, onClose, onSave }: { style: CatStyle; picked: CatItem[]; busy: boolean; onClose: () => void; onSave: (rows: Record<string, unknown>[], sku: string) => Promise<void> }) {
  const same = (k: 'colour' | 'size') => (picked.every((i) => i[k] === picked[0]?.[k]) ? picked[0]?.[k] ?? '' : '');
  const was = { product_name: style.name, style: style.code ?? '', garment_type: style.type, colour: same('colour'), size: same('size') };
  const [f, setF] = useState(was); const [only, setOnly] = useState(false); const set = (k: keyof typeof was) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const changed = (Object.keys(was) as (keyof typeof was)[]).filter((k) => f[k].trim() !== was[k]);
  const save = () => { const ids = new Set(picked.map((i) => i.sku)), rows = style.items.map((i) => { const mine = ids.has(i.sku), r: Record<string, unknown> = { sku: i.sku }; for (const k of changed) if (mine || (!only && k !== 'colour' && k !== 'size')) r[k] = f[k].trim() || null; return r; }).filter((r) => Object.keys(r).length > 1); if (rows.length) void onSave(rows, picked[0]?.sku ?? style.items[0].sku); };
  return <Panel title="Edit details" actions={<Button size="sm" variant="ghost" onClick={onClose}>Close</Button>}><div className="stack">
    <p className="dim" style={{ margin: 0 }}>This only changes how the item shows in the catalogue. DecoNetwork and your orders stay as they are. Clear a box to go back to what DecoNetwork says.</p>
    <div className="cat-form"><Field label="Name"><input className="input" value={f.product_name} onChange={set('product_name')} /></Field><Field label="Style code"><input className="input" value={f.style} onChange={set('style')} /></Field><Field label="Type"><select className="select" value={f.garment_type} onChange={set('garment_type')}>{[...new Set([f.garment_type, ...GARMENT_TYPES])].filter(Boolean).map((t) => <option key={t}>{t}</option>)}</select></Field>
      <Field label={`Colour (${plural(picked.length, 'picked item')})`}><input className="input" value={f.colour} placeholder="Several colours" onChange={set('colour')} /></Field><Field label={`Size (${plural(picked.length, 'picked item')})`}><input className="input" value={f.size} placeholder="Several sizes" onChange={set('size')} /></Field></div>
    <div className="row wrap"><label className="check grow"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> Only change the {plural(picked.length, 'picked item')}, not the whole product</label><Button variant="primary" disabled={busy || changed.length === 0} onClick={save}>Save details</Button></div>
  </div></Panel>;
}
