import { useMemo, useState } from 'react';
import { useToast } from '../ui/overlay';
import { Button, EmptyState, Status } from '../ui/primitives';
import { refreshAll, useView } from '../data/store';
import { useCtx } from '../data/context';
import { exceptionActionTo } from '../lib/api';
import { batchItems, canReceiveRole, type DtfBatchRow } from '../lib/dtfOrders';
import { type DtfItemRow } from '../lib/preproduction';
import { bookInLines, clampQty, printsArriving, printsMissing, stillToCome } from '../lib/tablet';
import { shortDate } from '../lib/domain';

// Booking DTF prints in on a warehouse tablet: its own full-screen page. Each print shows its picture, how many were ordered and how many are in, and the
// number received can be changed. "Flag shortage" books in what is here and emails Super Print to ask for the rest.
const Err = ({ m }: { m: string }) => <div className="callout" style={{ borderColor: 'rgba(255,107,107,.5)', background: 'var(--critical-soft)' }} role="alert">{m}</div>;

export function DtfBookInList({ base }: { base: string }) {
  const batches = useView<DtfBatchRow>('ui_dtf_batches'); const items = useView<DtfItemRow>('ui_dtf_items');
  const open = useMemo(() => batches.rows.filter((b) => b.status === 'ordered').sort((a, b) => (a.ordered_at ?? '').localeCompare(b.ordered_at ?? '')), [batches.rows]);
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="page-head"><div><h1>Book in DTF prints</h1><p>Pick the DTF order that has arrived.</p></div></div>
      {open.length === 0 && !batches.loading && <EmptyState icon="purchasing" title="No DTF orders are waiting">When a DTF order has been sent to the printer it appears here until every print has arrived.</EmptyState>}
      <div className="stack">{open.map((b) => { const mine = batchItems(items.rows, b.id); const left = mine.reduce((t, i) => t + stillToCome(i), 0);
        return <a key={b.id} className="panel tablet-row" href={`${base}/${b.id}`}><div className="grow"><b className="mono">{b.batch_ref}</b><div className="dim">{b.supplier_name} · sent {shortDate(b.ordered_at)}</div></div>
          <Status tone={left ? 'medium' : 'good'}>{left ? `${left} print${left === 1 ? '' : 's'} to come` : 'All arrived'}</Status></a>; })}</div>
    </div>
  );
}

export function DtfBookInPage({ batchId, back }: { batchId: string; back: string }) {
  const batches = useView<DtfBatchRow>('ui_dtf_batches'); const all = useView<DtfItemRow>('ui_dtf_items'); const { role } = useCtx(); const toast = useToast();
  const batch = batches.rows.find((b) => b.id === batchId); const mine = useMemo(() => batchItems(all.rows, batchId), [all.rows, batchId]);
  const open = mine.filter((i) => stillToCome(i) > 0); const [typed, setTyped] = useState<Record<string, string>>({}); const [note, setNote] = useState(''); const [busy, setBusy] = useState<'book' | 'short' | null>(null); const [err, setErr] = useState<string | null>(null);
  const [confirmShort, setConfirmShort] = useState(false);
  const can = canReceiveRole(role);
  const lines = bookInLines(mine, typed); const arriving = printsArriving(lines); const missing = printsMissing(mine, lines);
  const set = (i: DtfItemRow, v: string) => setTyped((t) => ({ ...t, [i.id]: v }));
  const bump = (i: DtfItemRow, d: number) => set(i, String(clampQty(String((typed[i.id] === undefined ? stillToCome(i) : Number(typed[i.id]) || 0) + d), stillToCome(i))));
  async function send(flag: boolean) {
    setBusy(flag ? 'short' : 'book'); setErr(null);
    const r = await exceptionActionTo('dtf', 'receive_qty', { batch_id: batchId, lines: lines.map((l) => ({ item_id: l.item_id, qty: l.qty })), note: note.trim(), flag_shortage: flag });
    setBusy(null); setConfirmShort(false);
    if (r.ok === false) { setErr(String(r.error ?? 'That did not work.')); return; }
    const noTo = r.no_recipient === true;
    toast.push({ tone: noTo ? 'info' : 'good', title: r.complete === true ? `${batch?.batch_ref ?? 'DTF order'} fully received` : flag ? 'Shortage flagged' : `${arriving} print${arriving === 1 ? '' : 's'} booked in`,
      body: flag ? (noTo ? 'The printer has no email address in Flow, so the email could not be queued. Tell the office.' : 'The email to the printer is waiting for the office to approve.') : r.complete === true ? 'Every print has arrived.' : `${String(r.prints_still_to_come ?? '')} still to come.` });
    setTyped({}); setNote(''); void refreshAll();
  }
  if (!batch && !batches.loading) return <div className="stack"><a className="btn" href={back}>← Back</a><Err m="That DTF order was not found." /></div>;
  if (!batch) return <div className="state" role="status">Loading…</div>;
  const finished = batch.status !== 'ordered';
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="page-head"><div><a href={back} className="dim">← All DTF orders</a><h1>{batch.batch_ref}</h1><p>{batch.supplier_name} · sent {shortDate(batch.ordered_at)}{finished ? ` · ${batch.status}` : ''}</p></div></div>
      {!can && <div className="callout" role="status">Your role can look but not book prints in.</div>}
      {finished && <div className="callout" role="status">This DTF order is {batch.status}, so there is nothing more to book in.</div>}
      <div className="stack" style={{ gap: 10 }}>{mine.map((i) => { const left = stillToCome(i); const cur = typed[i.id] === undefined ? String(left) : typed[i.id]; const done = left === 0;
        return (<div key={i.id} className={`panel tablet-line ${done ? 'is-done' : ''}`} data-testid="dtf-line">
          <span className="tablet-thumb">{i.thumbnail_url ? <img src={i.thumbnail_url} alt={`${i.area} print`} /> : <span className="dim">No picture</span>}</span>
          <div className="grow"><b className="mono">{i.order_ref}</b> <span className="dim">{i.customer_name ?? ''}</span><div>{i.area}{i.product_name ? ` · ${i.product_name}` : ''}</div>
            <div className="dim">Ordered {i.qty} · arrived {i.qty_received ?? 0}{done ? '' : ` · ${left} to come`}</div></div>
          {done ? <Status tone="good">Arrived</Status> : <div className="tablet-qty" role="group" aria-label={`Received ${i.order_ref} ${i.area}`}>
            <button type="button" className="btn tablet-step" disabled={!can || finished} onClick={() => bump(i, -1)} aria-label="One fewer">−</button>
            <input className="input tablet-input" inputMode="numeric" pattern="[0-9]*" value={cur} disabled={!can || finished} aria-label={`Prints received ${i.order_ref} ${i.area}`} onChange={(e) => set(i, e.target.value.replace(/\D/g, '').slice(0, 5))} />
            <button type="button" className="btn tablet-step" disabled={!can || finished} onClick={() => bump(i, 1)} aria-label="One more">+</button></div>}
        </div>); })}</div>
      {!finished && open.length > 0 && <div className="panel stack" style={{ gap: 10 }}>
        <label className="stack" style={{ gap: 4 }}><span className="dim">A note (optional)</span><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <div className="callout" role="status" data-testid="dtf-summary"><b>{arriving}</b> print{arriving === 1 ? '' : 's'} arriving{missing > 0 ? <>, <b>{missing}</b> short</> : null}.</div>
        {err && <Err m={err} />}
        {confirmShort && <div className="callout" role="alertdialog">This books in what you have entered and emails the printer asking for the {missing > 0 ? missing : 'missing'} print{missing === 1 ? '' : 's'} still to come. The office approves the email before it is sent.
          <div className="row" style={{ marginTop: 8 }}><Button variant="primary" disabled={busy !== null} onClick={() => void send(true)}>{busy === 'short' ? 'Flagging…' : 'Yes, flag the shortage'}</Button><Button variant="ghost" onClick={() => setConfirmShort(false)}>Cancel</Button></div></div>}
        <div className="row wrap tablet-actions"><Button variant="primary" disabled={!can || busy !== null || arriving === 0} onClick={() => void send(false)}>{busy === 'book' ? 'Saving…' : `Book in ${arriving} print${arriving === 1 ? '' : 's'}`}</Button>
          <Button disabled={!can || busy !== null || missing === 0} onClick={() => setConfirmShort(true)}>Flag shortage</Button></div>
      </div>}
    </div>
  );
}
