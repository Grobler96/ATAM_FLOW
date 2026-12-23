import { useEffect, useMemo, useState } from 'react';
import { Button, EmptyState, Field, Panel, Status } from '../ui/primitives';
import { Modal, useToast } from '../ui/overlay';
import { useView, refreshAll } from '../data/store';
import { useCtx } from '../data/context';
import { postJson } from '../lib/api';
import { plural } from '../lib/domain';
import { CountPanel } from '../components/buying/CountPanel';
import { Pic } from '../components/buying/Pic';
import { bundle, countingOrder, dayWords, describe, isDecoration, stillComing, stockBySku, supplierName } from '../lib/deliveries';
import { allHere, arrived, bookable, entryOf, groupLines, notHere, receiptLines, tally, type Entry } from '../lib/goodsIn';
import { GenerateLabelsDialog } from '../components/GenerateLabelsDialog';
import { PrintDialog } from './Labels';
import { findPo, ISSUE_TYPES, latestOrderLabels, nameFromEmail, orderLabelState } from '../lib/tablet';
import type { LabelRow, PoLineRow, PoRow, StockRow } from '../data/types';

const count = (v: string) => Math.max(0, Math.floor(Number(v) || 0));

// The warehouse books a delivery in against its purchase order: pick it, tap each size as it is counted, say what happened to anything missing, and book it in.
export function GoodsInPage({ tablet = false, startPo }: { tablet?: boolean; startPo?: string } = {}) {
  const pos = useView<PoRow>('ui_purchase_orders'); const lines = useView<PoLineRow>('ui_po_lines'); const stock = useView<StockRow>('ui_stock'), sup = useView<{ id: string; name: string }>('ui_suppliers'); const labels = useView<LabelRow>('ui_labels'); const { role, email } = useCtx(); const toast = useToast();
  const allowed = role === 'admin' || role === 'manager' || role === 'warehouse';
  const info = useMemo(() => stockBySku(stock.rows), [stock.rows]);
  // Embroidery and printing on a purchase order is work, not stock, so a delivery with nothing else on it is not listed.
  const work = useMemo(() => { const m = new Map<string, boolean>(); for (const l of lines.rows) if (l.qty_outstanding > 0 && !l.removed_at) m.set(l.po_id, (m.get(l.po_id) ?? true) && isDecoration(l.sku)); return m; }, [lines.rows]);
  const open = useMemo(() => countingOrder(pos.rows.filter((p) => stillComing(p) && !work.get(p.po_id))), [pos.rows, work]);
  const [poId, setPoId] = useState(startPo ?? ''); const [entries, setEntries] = useState<Record<string, Entry>>({}); const [delivery, setDelivery] = useState(''); const [receivedBy, setReceivedBy] = useState(() => nameFromEmail(email)); const [search, setSearch] = useState(''); const [all, setAll] = useState(false); const [labelDlg, setLabelDlg] = useState(false); const [notes, setNotes] = useState(''); const [evidence, setEvidence] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [asking, setAsking] = useState(false); const [bookedDeco, setBookedDeco] = useState(false); const [result, setResult] = useState<Record<string, any> | null>(null);
  // sales orders whose labels were just made here and are to be printed without leaving this screen
  const [printRefs, setPrintRefs] = useState<string[] | null>(null);
  const toPrint = useMemo(() => (printRefs ? latestOrderLabels(labels.rows, printRefs) : []), [printRefs, labels.rows]);
  // the person signed in is who received it, unless they type someone else
  useEffect(() => { setReceivedBy((r) => r || nameFromEmail(email)); }, [email]);
  const nameOf = (p: PoRow) => supplierName(p, sup.rows);
  const shown = useMemo(() => { const k = search.toLowerCase().replace(/[\s_-]+/g, ''); return k ? open.filter((p) => (p.po_ref + (p.supplier ?? '') + supplierName(p, sup.rows)).toLowerCase().replace(/[\s_-]+/g, '').includes(k)) : open; }, [open, search, sup.rows]);
  const visible = all || search ? shown.slice(0, 60) : shown.slice(0, window.innerWidth <= 620 ? 3 : 8);   // on a phone the count has to be in reach
  function pick(id: string) { setPoId(id); setEntries({}); setErr(null); if (id) requestAnimationFrame(() => { const el = document.getElementById('goods-count'); if (el && el.getBoundingClientRect().top > window.innerHeight * 0.6) el.scrollIntoView({ behavior: 'smooth' }); }); }
  function find() { const hit = findPo(open, search); if (hit) pick(hit.po_id); else setErr(search.trim() ? `No purchase order waiting for goods matches “${search.trim()}”.` : null); }
  const po = open.find((p) => p.po_id === poId); const poLines = useMemo(() => bookable(lines.rows, poId), [lines.rows, poId]), groups = useMemo(() => groupLines(poLines, info), [poLines, info]), sum = tally(poLines, entries);
  const change = (e: Record<string, Entry>) => { setEntries(e); setErr(null); }, set = (l: PoLineRow, patch: Partial<Entry>) => change({ ...entries, [l.id]: { ...entryOf(entries, l), counted: true, ...patch } });
  // Typing how many are damaged or wrong first: the rest are taken as good, not as missing.
  const bad = (l: PoLineRow, kind: 'damaged' | 'wrong', n: number) => { const e = entryOf(entries, l); set(l, { [kind]: n, why: '', ...(e.counted ? {} : { good: Math.max(l.qty_outstanding - n, 0) }) }); };
  const kept = poLines.reduce((t, l) => t + Math.max(entryOf(entries, l).good - l.qty_outstanding, 0), 0);
  const everything = (f: (l: PoLineRow, e: Entry) => Entry, only = poLines) => ({ ...entries, ...Object.fromEntries(only.map((l) => [l.id, f(l, entryOf(entries, l))])) });
  function book() {
    if (sum.uncounted.length === poLines.length) { setErr('Nothing has been counted yet. Tap each size as you count it, or press “Everything is here”.'); return; }
    if (sum.unexplained.length > 0) { setErr('Say what happened to the missing or extra ones first: the buttons are under each product.'); return; }
    if (sum.uncounted.length > 0) { setAsking(true); return; }
    void submit(entries);
  }
  async function submit(es: Record<string, Entry>) {
    setAsking(false); setEntries(es); setBusy(true); setErr(null);
    const urls = evidence.split(/\s+/).filter((u) => /^https?:\/\//.test(u)).map((url) => ({ url, name: 'Delivery evidence' })), send = receiptLines(poLines, es);
    if (send.length === 0) { setBusy(false); setErr('Nothing on this delivery is here, so there is nothing to book in.'); return; }
    const r = await postJson('goods-in', { po_id: poId, receipt: { delivery_ref: delivery || null, received_by: receivedBy || null, notes: notes || null, evidence: urls, lines: send } }); setBusy(false);
    if (r.ok === false) { setErr(String(r.error ?? 'The delivery could not be booked in.')); return; }
    setBookedDeco(po?.origin !== 'atam_flow'); setResult(r); void refreshAll();
    toast.push({ tone: 'good', title: `Delivery booked in${r.receipt_code ? ` (${r.receipt_code})` : ''}`, body: 'Stock levels are updated and allocation is re-running.' });
  }
  if (result) { const disc = (result.discrepancies as any[] | undefined) ?? []; const orders = (result.affected_orders as any[] | undefined) ?? []; return (
    <div className="stack" style={{ gap: 16 }}><div className="page-head"><div><h1>Goods in</h1><p>Delivery booked in.</p></div></div>
      <Panel title={`Receipt ${String(result.receipt_code ?? '')}`} icon="stock"><div className="stack">{!!result.po_status && <p>Purchase order status is now <b>{String(result.po_status).replace(/_/g, ' ')}</b>.</p>}
        {bookedDeco && <p>This one was ordered in DecoNetwork, so mark it as received there too.</p>}
        {disc.length > 0 ? <div className="callout" role="status"><b>{disc.length} discrepanc{disc.length === 1 ? 'y' : 'ies'} raised.</b> The supplier email is in the Purchasing review queue for you to approve before anything is sent.</div> : <p className="dim">No discrepancies: everything expected arrived in good condition.</p>}
        {orders.length > 0 && <p className="muted">Orders affected: {orders.map((o: any) => (typeof o === 'string' ? o : o.order_ref)).join(', ')}</p>}
        <div className="row"><Button variant="primary" onClick={() => { setResult(null); pick(''); setDelivery(''); setNotes(''); setEvidence(''); }}>Book in another delivery</Button>{!tablet && <><a className="btn" href="#/purchasing">Open Purchasing</a><a className="btn" href="#/warehouse">Put goods away</a></>}</div></div></Panel></div>); }
  return (
    <div className="stack goods" style={{ gap: 16 }}>
      <div className="page-head"><div><h1>Goods in</h1><p>Pick the delivery, then tap each size as you count it.</p></div></div>
      {!allowed && <div className="callout" role="status">Your role can look but not book goods in. Goods-in is for warehouse staff, managers and admins.</div>}
      <div className="goods-two">
        <section className="panel goods-list" aria-label="Choose a delivery">
          <label className="field">Scan or type the PO number<div className="row"><input className="input grow" value={search} placeholder="For example 877177" aria-label="PO number" enterKeyHint="search" onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); find(); } }} /><Button disabled={!search.trim()} onClick={find}>Find</Button></div></label>
          {!po && err && <div className="callout bad" role="alert">{err}</div>}
          {visible.map((p) => { const b = bundle(lines.rows.filter((l) => l.po_id === p.po_id && l.qty_outstanding > 0).map((l) => ({ item: describe(l, info), qty: l.qty_outstanding })))[0]; return (
            <button key={p.po_id} type="button" className="goods-po" aria-pressed={p.po_id === poId} onClick={() => pick(p.po_id)}><Pic shape={b?.shape ?? 'box'} colour={b?.colour ?? ''} height={34} /><span className="grow"><b>{nameOf(p)}</b><small><span className="mono">{p.po_ref}</span>, {plural(p.units_outstanding, 'item')}</small></span><small className={p.is_late ? 'bad' : ''}>{p.is_late ? `${plural(p.days_late, 'day')} late` : p.expected_date ? `due ${dayWords(Date.parse(p.expected_date.slice(0, 10)))}` : 'no date'}</small></button>); })}
          {shown.length > visible.length && !search && <Button onClick={() => setAll(true)}>Show all {shown.length}</Button>}
          {shown.length === 0 && !pos.loading && (open.length === 0 ? <EmptyState icon="purchasing" title="Nothing to book in">A purchase order appears here once it has been sent, until its goods arrive.</EmptyState> : <p className="muted">No purchase order matches what you typed.</p>)}
        </section>
        <section className="panel goods-count" id="goods-count" aria-label="Count the delivery">
          {!po ? <EmptyState icon="stock" title={poId && !pos.loading ? 'That delivery is not waiting to be booked in' : 'Pick a delivery to count'}>{poId && !pos.loading ? 'It may have been booked in already, or be embroidery or printing, which does not go on the shelf.' : 'Choose it from the list, or scan the PO number on the delivery note.'}</EmptyState> : <>
            <div className="goods-head"><div><h2>{nameOf(po)}</h2><p className="muted"><span className="mono">{po.po_ref}</span>, {plural(sum.expected, 'item')} expected{po.expected_date ? `, due ${dayWords(Date.parse(po.expected_date.slice(0, 10)))}` : ''}</p></div>
              {(po.source_orders ?? []).length > 0 && <Button onClick={() => setLabelDlg(true)}>Print labels for the sale order{(po.source_orders ?? []).length === 1 ? '' : 's'}</Button>}<Button disabled={!allowed || poLines.length === 0} onClick={() => change(sum.uncounted.length ? everything(allHere) : {})}>{sum.uncounted.length ? 'Everything is here' : 'Start again'}</Button></div>
            {(po.source_orders ?? []).length > 0 && <div className="row wrap" style={{ gap: 10 }}><span className="muted">For</span>{(po.source_orders ?? []).map((ref) => { const st = orderLabelState(labels.rows, ref); return <span key={ref} className="row" style={{ gap: 6 }}><b className="mono">{ref}</b><Status tone={st.tone} plain>{st.text}</Status></span>; })}</div>}
            {poLines.length === 0 ? <p className="muted">{lines.loading ? 'Loading…' : 'Flow has no list of what is on this delivery, so it cannot be counted here.'}</p> : <CountPanel groups={groups} entries={entries} tally={sum} disabled={!allowed || busy} onChange={change} />}
            <details className="goods-more"><summary>Delivery note, batches, photos and notes</summary><div className="stack">
              <div className="goods-fields"><Field label="Supplier delivery note / ref"><input className="input" value={delivery} onChange={(e) => setDelivery(e.target.value)} /></Field><Field label="Received by"><input className="input" value={receivedBy} onChange={(e) => setReceivedBy(e.target.value)} placeholder="Your name" autoComplete="name" /></Field></div>
              <div style={{ overflowX: 'auto' }}><table className="table" style={{ minWidth: 1000 }}><thead><tr><th>Line</th><th>For sales order</th><th className="r">Expected</th><th className="r">Good</th><th className="r">Damaged</th><th className="r">Wrong item</th><th>Batch / ref</th><th>More coming?</th><th>Report an issue</th></tr></thead>
                <tbody>{poLines.map((l) => { const e = entryOf(entries, l), got = arrived(e), num = (n: number) => (e.counted ? n : ''); return (<tr key={l.id}><td><b className="mono">{l.sku}</b>{l.product_name && <div>{l.product_name}</div>}<div className="dim">{[describe(l, info).colour, describe(l, info).size].filter(Boolean).join(' · ')}</div></td><td>{(l.for_orders ?? []).length ? (l.for_orders ?? []).map((ref) => { const st = orderLabelState(labels.rows, ref); return <div key={ref}><b className="mono">{ref}</b> <span className={st.printed ? 'dim' : 'warn'}>{st.text}</span></div>; }) : <span className="dim">Not for a specific order</span>}</td><td className="r num">{l.qty_outstanding}</td>
                  <td className="r"><input aria-label={`Good ${l.sku}`} disabled={!allowed} className="input" style={{ width: 70 }} type="number" min={0} value={num(e.good)} onChange={(ev) => set(l, { good: count(ev.target.value), why: '' })} /></td>
                  <td className="r"><input aria-label={`Damaged ${l.sku}`} disabled={!allowed} className="input" style={{ width: 70 }} type="number" min={0} value={num(e.damaged)} onChange={(ev) => bad(l, 'damaged', count(ev.target.value))} /></td>
                  <td className="r"><input aria-label={`Wrong ${l.sku}`} disabled={!allowed} className="input" style={{ width: 70 }} type="number" min={0} value={num(e.wrong)} onChange={(ev) => bad(l, 'wrong', count(ev.target.value))} /></td>
                  <td><input aria-label={`Batch ${l.sku}`} disabled={!allowed} className="input" style={{ width: 120 }} value={e.batch} onChange={(ev) => change({ ...entries, [l.id]: { ...e, batch: ev.target.value } })} /></td>
                  <td><label className="check"><input type="checkbox" disabled={!allowed} checked={!e.final} onChange={(ev) => set(l, { final: !ev.target.checked, why: ev.target.checked ? 'more' : '' })} />Yes, more to come</label>{e.counted && e.final && got < l.qty_outstanding && <div><Status tone="high" plain>{l.qty_outstanding - got} short</Status></div>}{got > l.qty_outstanding && <div><Status tone="medium" plain>{got - l.qty_outstanding} over</Status></div>}</td>
                  <td><div className="tablet-issue"><select aria-label={`Issue type ${l.sku}`} disabled={!allowed} className="select" style={{ width: 160 }} value={e.issueType} onChange={(ev) => change({ ...entries, [l.id]: { ...e, issueType: ev.target.value } })}><option value="">No issue</option>{ISSUE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}</select>{e.issueType && <input aria-label={`Issue reason ${l.sku}`} className="input" style={{ width: 220 }} value={e.issue} placeholder="What went wrong?" onChange={(ev) => change({ ...entries, [l.id]: { ...e, issue: ev.target.value } })} />}</div></td></tr>); })}</tbody></table></div>
              <p className="dim">An issue reported against a line is added to the supplier email when that line is short, damaged or the wrong item.</p>
              <Field label="Photos of the delivery or problem (paste links, one per line or separated by spaces)"><textarea className="input" rows={2} value={evidence} onChange={(e) => setEvidence(e.target.value)} placeholder="https://…" /></Field>
              <Field label="Notes"><textarea className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field></div></details>
            {sum.unexplained.length === 0 && (sum.short > 0 || sum.bad > 0 || kept > 0) && <p className="muted" role="status">When you book it in, an email to {nameOf(po)} about {[sum.short ? `${sum.short} short` : '', sum.bad ? `${sum.bad} damaged, wrong or going back` : '', kept ? `${kept} extra` : ''].filter(Boolean).join(', ')} is written for someone to check. Nothing is sent by itself.</p>}
            {err && <div className="callout bad" role="alert">{err}</div>}
            <div className="goods-go"><Button variant="primary" disabled={!allowed || busy || poLines.length === 0} onClick={book}>{busy ? 'Booking in…' : 'Book it in'}</Button></div></>}
        </section>
      </div>
      {asking && <Modal open onClose={() => setAsking(false)} title={`${plural(sum.uncounted.length, 'size')} not counted`}><div className="stack buy-dialog"><p>You have counted {sum.counted} of {sum.expected}. What about the rest?</p><div className="row wrap"><Button variant="primary" onClick={() => void submit(everything(notHere, sum.uncounted))}>They are still to come</Button><Button onClick={() => void submit(everything(allHere, sum.uncounted))}>They are all here</Button><Button variant="ghost" onClick={() => setAsking(false)}>Go back and count</Button></div></div></Modal>}
      {labelDlg && po && <GenerateLabelsDialog open onClose={() => setLabelDlg(false)} presetType="order" presetRefs={po.source_orders ?? []} onPrintNow={(refs) => setPrintRefs(refs)} />}
      {printRefs && toPrint.length > 0 && <PrintDialog labels={toPrint} onClose={() => setPrintRefs(null)} />}
      {tablet && po && (po.source_orders ?? []).length > 0 && <p className="dim">Labels made here wait on the Labels page of the main app to be printed (<a href="index.html#/labels?view=await">open it</a>).</p>}
    </div>
  );
}
