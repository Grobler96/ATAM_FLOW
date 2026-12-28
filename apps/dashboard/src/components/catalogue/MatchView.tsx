import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, EmptyState, Field, Panel, Progress } from '../../ui/primitives';
import { money } from '../../lib/domain';
import { itemState, type CatItem, type CatStyle } from '../../lib/catalogueBrowse';
import { findMatches, rejectionKey, type Match, type Rejection, type Spelling } from '../../lib/catalogueMatch';
import { useRange } from '../../data/catalogue';
import type { SetUpItem } from '../../lib/itemsToSetUp';
import { useCtx } from '../../data/context';
import { OrderTags } from '../common';
import { Garment } from './Garment';
import { Dot, EMPTY_LINK, linkRows, plural, sizeWords, styleHref, useChange, type LinkDraft, type SupplierOption } from './shared';

interface Row { item: CatItem; style: CatStyle; matches: Match[] }
const TITLE = { exact: 'Best match', close: 'Close match, check the colour', built: 'Possible match, check it first' };
function reasons(r: Row, m: Match): [string, boolean, string][] {
  return [['Style', true, `Same style, ${r.item.style}`],
    ['Colour', m.kind !== 'close', m.kind === 'close' ? `They call it ${m.colour}, the order says ${r.item.colour}` : `Same colour, ${r.item.colour || 'none given'}`],
    ['Size', m.kind !== 'built', m.kind === 'built' ? `We do not hold this exact code. Flow worked it out from size ${m.pricedFrom}, and the price is for that size too. Check both with the supplier.` : `Same size, ${r.item.size}`]];
}

// One item at a time: what the order needs on one side, the most likely supplier item on the other. Nothing is linked until somebody presses the button.
export function MatchView({ styles, waiting, rejections, spelling, suppliers }: { styles: CatStyle[]; waiting: SetUpItem[]; rejections: Rejection[]; spelling: Spelling; suppliers: SupplierOption[] }) {
  const { senior } = useCtx(); const { busy, run } = useChange();
  const [all, setAll] = useState(false); const [skipped, setSkipped] = useState<Set<string>>(new Set()); const [cur, setCur] = useState(''); const [draft, setDraft] = useState<LinkDraft>(EMPTY_LINK); const [err, setErr] = useState(''); const [done, setDone] = useState(0);
  const known = useMemo<Row[]>(() => {
    const no = new Set(rejections.map((r) => rejectionKey(r.sku, r.supplier_id, r.code))), out: Row[] = [];
    for (const style of styles) for (const item of style.items) { const s = itemState(item); if (item.hidden || !(s === 'needed' || (all && s === 'none'))) continue; out.push({ item, style, matches: findMatches(item, style, no, spelling) }); }
    const urgent = new Map<string, number>(); for (const r of out) urgent.set(r.style.key, (urgent.get(r.style.key) ?? 0) + r.item.needed);
    return out.sort((a, b) => Number(skipped.has(a.item.sku)) - Number(skipped.has(b.item.sku)) || (urgent.get(b.style.key) ?? 0) - (urgent.get(a.style.key) ?? 0) || a.style.key.localeCompare(b.style.key) || b.item.needed - a.item.needed || a.item.sku.localeCompare(b.item.sku));
  }, [styles, rejections, spelling, all, skipped]);
  const extra = useMemo(() => styles.reduce((n, s) => n + s.items.filter((i) => !i.hidden && itemState(i) === 'none').length, 0), [styles]);
  // The product being looked at is checked against the suppliers' full lists as well.
  const nowStyle = (known.find((r) => r.item.sku === cur) ?? known[0])?.style, range = useRange(nowStyle?.code).rows;
  const queue = useMemo<Row[]>(() => { if (!nowStyle || range.length === 0) return known; const no = new Set(rejections.map((r) => rejectionKey(r.sku, r.supplier_id, r.code))); return known.map((r) => (r.style.key === nowStyle.key ? { ...r, matches: findMatches(r.item, r.style, no, spelling, range) } : r)); }, [known, nowStyle, range, rejections, spelling]);
  const at = Math.max(0, queue.findIndex((r) => r.item.sku === cur)), row = queue[at] as Row | undefined, best = row?.matches[0], others = row?.matches.slice(1) ?? [];
  const refs = row ? waiting.find((w) => w.sku === row.item.sku)?.order_refs ?? [] : [];
  useEffect(() => { setDraft(EMPTY_LINK); setErr(''); }, [row?.item.sku]);
  // The other sizes of this product that the same supplier plainly sells. Worked-out codes are never linked in bulk.
  const together = useMemo(() => (!row || !best || best.kind !== 'exact' ? [] : queue.flatMap((r) => { const m = r.style.key === row.style.key ? r.matches.find((x) => x.supplierId === best.supplierId && x.kind === 'exact') : undefined; return m ? [{ r, m }] : []; })), [queue, row, best]);

  const after = (gone: string[]) => { const left = queue.filter((r) => !gone.includes(r.item.sku)); return left.slice(Math.min(at, left.length))[0]?.item.sku ?? left[0]?.item.sku ?? ''; };
  async function link(pairs: { sku: string; m: Match }[], words: string) {
    const next = after(pairs.map((p) => p.sku));
    if (await run('catalogue_link', { p_rows: pairs.map(({ sku, m }) => ({ supplier_id: m.supplierId, sku, supplier_sku: m.code, ...(m.cost !== null ? { cost: m.cost } : {}) })), p_make_usual: true }, pairs.map((p) => p.sku), words)) { setDone((d) => d + pairs.length); setCur(next); }
  }
  const linkOne = (m: Match) => row && void link([{ sku: row.item.sku, m }], `${m.supplier} linked for ${row.style.code ?? row.style.name}, ${sizeWords(row.item)}`);
  const skip = () => { if (!row) return; const next = after([row.item.sku]); setSkipped((s) => new Set(s).add(row.item.sku)); setCur(next); };
  async function byHand() { if (!row) return; const r = linkRows(draft, [row.item]); setErr(r.error); if (r.error) return; const next = after([row.item.sku]); if (await run('catalogue_link', { p_rows: r.rows, p_make_usual: true }, [row.item.sku], `${suppliers.find((s) => s.id === draft.supplier)?.name ?? 'Supplier'} linked for ${row.style.code ?? row.style.name}, ${sizeWords(row.item)}`)) { setDone((d) => d + 1); setCur(next); } }

  // L links and S skips, unless somebody is typing, a window is open, or it is the second half of a "g then s" page shortcut.
  const keys = useRef<(k: string) => void>(() => undefined); keys.current = (k) => { if (busy || !senior || !row) return; if (k === 'l' && best) linkOne(best); if (k === 's') skip(); };
  useEffect(() => { let g = 0; const h = (e: KeyboardEvent) => { const t = e.target as HTMLElement; if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || t.matches('input, textarea, select, [contenteditable]') || document.querySelector('[role="dialog"]')) return; if (e.key === 'g') { g = Date.now(); return; } if (Date.now() - g < 900) return; if (e.key === 'l' || e.key === 's') keys.current(e.key); }; window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, []);

  const left = queue.filter((r) => r.item.needed > 0).length;
  return (<>
    <Panel><div className="row wrap" style={{ gap: 14 }}><div style={{ flex: '1 1 260px' }}><b data-testid="match-left">{left === 0 ? 'Every item on your orders has a supplier' : `${plural(left, 'item')} on your orders ${left === 1 ? 'needs' : 'need'} a supplier`}</b><div className="dim">{done > 0 ? `${done} linked just now. ` : ''}The products holding up the most stock come first.</div></div>
      <div style={{ flex: '2 1 220px' }}><Progress value={done + left === 0 ? 100 : (done / (done + left)) * 100} tone="good" /></div>
      <label className="check"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Also show {extra.toLocaleString('en-GB')} not on orders</label></div></Panel>
    {!row ? <EmptyState icon="check" title="Nothing left to match">Every item that needs buying has a supplier.</EmptyState> : <div className="cat-match">
      <section className="panel cat-queue" aria-label="Items to match">{queue.slice(0, 200).map((r) => <button key={r.item.sku} aria-current={r === row} onClick={() => setCur(r.item.sku)}><Dot colour={r.item.colour} /><span className="grow" style={{ minWidth: 0 }}><span className="one-line" title={r.item.name}><b>{r.style.code ?? r.style.name}</b>{r.item.size && ` · ${r.item.size}`}</span><span className="dim one-line" style={{ fontSize: 12.5 }}>{r.item.colour || r.item.name}{skipped.has(r.item.sku) ? ' · skipped' : r.matches[0]?.kind === 'exact' ? ' · match found' : ''}</span></span>{r.item.needed > 0 && <b className="num">{r.item.needed}</b>}</button>)}{queue.length > 200 && <p className="dim" style={{ padding: 10, margin: 0 }}>And {queue.length - 200} more.</p>}</section>
      <section className="panel" style={{ overflow: 'hidden' }} data-testid="match-item"><div className="cat-stage" style={{ padding: 14 }}><Garment shape={row.style.shape} colour={row.item.colour} height={210} /></div>
        <div className="stack" style={{ padding: 16, gap: 8 }}><span className="dim">{row.item.needed > 0 ? 'On your orders' : 'In the catalogue'}</span><h2 style={{ fontSize: 20, lineHeight: 1.25 }}>{row.item.name}</h2><div style={{ fontSize: 16 }}>{sizeWords(row.item)}</div><div className="dim mono" style={{ overflowWrap: 'anywhere', fontSize: 12.5 }}>{[row.item.style, row.item.sku].filter(Boolean).join(' · ')}</div>
          {row.item.needed > 0 && <b className="warn">{row.item.needed} needed across {plural(row.item.orders || refs.length, 'order')}</b>}{refs.length > 0 && <OrderTags refs={refs} />}<a href={styleHref(row.style.key, row.item.sku)}>Open the whole product</a></div></section>
      <div className="stack" style={{ gap: 12 }}>
        <h2 style={{ fontSize: 16 }}>{best ? TITLE[best.kind] : 'No suggestion'}</h2>
        {best ? <section className={`panel cat-best ${best.kind === 'exact' ? '' : 'check'}`} style={{ padding: 16 }} data-testid="match-best"><div className="stack">
          <div className="row" style={{ alignItems: 'flex-start' }}><div className="grow"><b style={{ fontSize: 18 }}>{best.supplier}</b><div className="dim mono">{best.code}</div></div><b className="num" style={{ fontSize: 24 }}>{best.cost === null ? 'No price' : money(best.cost, 2)}</b></div>
          <dl className="cat-why">{reasons(row, best).map(([k, good, t]) => [<dt key={k} className={good ? 'good' : 'warn'}>{k}</dt>, <dd key={k + 't'}>{t}</dd>])}</dl>
          {senior ? <div className="row wrap"><Button variant="primary" disabled={busy} onClick={() => linkOne(best)}>Link it (L)</Button>{together.length > 1 && <Button disabled={busy} onClick={() => void link(together.map(({ r, m }) => ({ sku: r.item.sku, m })), `${best.supplier} linked for ${together.length} items of ${row.style.code ?? row.style.name}`)}>Link all {together.length} that match</Button>}<Button disabled={busy} onClick={() => void run('catalogue_reject', { p_supplier: best.supplierId, p_sku: row.item.sku, p_code: best.code }, [row.item.sku], `${best.code} will not be suggested for this again`)}>Not this one</Button></div> : <p className="dim" style={{ margin: 0 }}>A manager can link this.</p>}
        </div></section> : <section className="panel dim" style={{ padding: 16 }}>Flow has no safe suggestion{row.item.style ? '' : ', because this item has no style code'}. Pick the supplier yourself, or skip it and come back.</section>}
        {others.length > 0 && <Panel title="Also sold by"><div className="stack">{others.map((m) => <div key={m.supplierId + m.code} className="row wrap"><div className="grow"><b>{m.supplier}</b> <span className="dim mono">{m.code}</span>{m.kind !== 'exact' && <div className="dim" style={{ fontSize: 12.5 }}>{m.kind === 'close' ? `They call the colour ${m.colour}` : `Worked out from size ${m.pricedFrom}, check it`}</div>}</div><span className="num">{m.cost === null ? 'No price' : money(m.cost, 2)}</span>{senior && <Button size="sm" disabled={busy} onClick={() => linkOne(m)}>Link this instead</Button>}</div>)}</div></Panel>}
        {senior && <form className="panel" style={{ padding: 16 }} onSubmit={(e) => { e.preventDefault(); void byHand(); }}><div className="cat-form"><Field label="Or pick a supplier"><select className="select" value={draft.supplier} onChange={(e) => setDraft((d) => ({ ...d, supplier: e.target.value }))}><option value="">Choose…</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field><Field label="Cost each (£)"><input className="input" inputMode="decimal" placeholder="Optional" value={draft.cost} onChange={(e) => setDraft((d) => ({ ...d, cost: e.target.value }))} /></Field><Field label="Their code"><input className="input" placeholder="Optional" maxLength={60} value={draft.code} onChange={(e) => setDraft((d) => ({ ...d, code: e.target.value }))} /></Field><Button type="submit" disabled={busy || !draft.supplier}>Link by hand</Button></div>{err && <p className="bad" role="alert" style={{ margin: '10px 0 0' }}>{err}</p>}</form>}
        {senior && <div><Button variant="ghost" onClick={skip}>Skip for now (S)</Button></div>}
      </div></div>}
  </>);
}
