import { useEffect, useState } from 'react';
import { Button, Field } from '../ui/primitives';
import { Modal, useToast } from '../ui/overlay';
import { refreshAll } from '../data/store';
import { useCtx } from '../data/context';
import { askForPo, poCall } from '../lib/poCheck';

// What to do about an order that is missing its PO: type it in, write to the customer for it, or (manager or admin) let it go without one.
export function MissingPo({ orderId, orderRef }: { orderId: string; orderRef: string }) {
  const toast = useToast(), { senior, canAct } = useCtx(), [po, setPo] = useState(''), [busy, setBusy] = useState(false), [open, setOpen] = useState<'' | 'ask' | 'go'>(''), n = orderRef.replace('#', '');
  async function send(fn: string, args: Record<string, unknown>, title: string) {
    setBusy(true); const r = await poCall(fn, { p_order: orderId, ...args }); setBusy(false);
    if (!r.ok) { toast.push({ tone: 'bad', title: 'That was not saved', body: r.error ?? '' }); return; }
    toast.push({ tone: 'good', title, body: '' }); setOpen(''); await refreshAll();
  }
  return (
    <div className="stack" style={{ gap: 10 }} data-testid="missing-po">
      <form className="row wrap" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); if (po.trim()) void send('po_rule_enter', { p_po: po.trim() }, `PO saved on ${n}`); }}>
        <input className="input" style={{ width: 190 }} placeholder="Type the PO number" value={po} onChange={(e) => setPo(e.target.value)} aria-label={`PO number for ${n}`} />
        <Button variant="primary" type="submit" disabled={busy || !po.trim()}>Save PO</Button>
        {canAct && <Button type="button" onClick={() => setOpen('ask')}>Write to the customer</Button>}
        <Button type="button" disabled={!senior} title={senior ? '' : 'A manager or admin does this'} onClick={() => setOpen('go')}>Let it go without one</Button>
      </form>
      <span className="dim">The PO is kept in Flow. It is not sent to DecoNetwork.</span>
      {open === 'ask' && <Ask orderId={orderId} orderRef={orderRef} onClose={() => setOpen('')} />}
      {open === 'go' && <LetGo n={n} busy={busy} onClose={() => setOpen('')} onGo={(why) => void send('po_rule_waive', { p_reason: why }, `${n} can go without a PO`)} />}
    </div>
  );
}

function LetGo({ n, busy, onClose, onGo }: { n: string; busy: boolean; onClose: () => void; onGo: (why: string) => void }) {
  const [why, setWhy] = useState(''), short = why.trim().length < 5;
  return <Modal open onClose={onClose} title={`Let ${n} go without a PO`}><div className="stack">
    <p className="dim">The order carries on now, and Flow will not stop it for a PO again.</p>
    <Field label="Why? (a few words, kept in the history)"><input className="input" value={why} onChange={(e) => setWhy(e.target.value)} placeholder="For example: urgent, they will send it later" /></Field>
    <div className="row"><Button variant="primary" disabled={busy || short} title={short ? 'Say why first' : ''} onClick={() => onGo(why.trim())}>{busy ? 'Saving…' : 'Let it go'}</Button><Button variant="ghost" onClick={onClose}>Cancel</Button></div></div></Modal>;
}

function Ask({ orderId, orderRef, onClose }: { orderId: string; orderRef: string; onClose: () => void }) {
  const toast = useToast(), [who, setWho] = useState<{ name: string | null; email: string | null } | null>(null), [text, setText] = useState<string | null>(null);
  useEffect(() => { let on = true; void poCall('po_ask_who', { p_order: orderId }).then((r) => { if (on) setWho({ name: (r.name as string) ?? null, email: (r.email as string) ?? null }); }); return () => { on = false; }; }, [orderId]);
  const d = askForPo(orderRef, who?.name ?? null), body = text ?? d.body;
  const copy = async (what: string, s: string) => { try { await navigator.clipboard.writeText(s); toast.push({ tone: 'good', title: `${what} copied` }); } catch { toast.push({ tone: 'bad', title: 'Could not copy', body: 'Select the text and copy it by hand.' }); } };
  return <Modal open onClose={onClose} title={`Ask for the PO on ${orderRef.replace('#', '')}`}><div className="stack">
    <p className="dim">Nothing is sent from here. Check it, then copy it into your own email.</p>
    <Field label="To"><input className="input" readOnly value={who === null ? 'Looking…' : who.email ?? 'No email address on this order'} aria-label="To" /></Field>
    <Field label="Subject"><input className="input" readOnly value={d.subject} aria-label="Subject" /></Field>
    <Field label="Message"><textarea className="input" rows={11} value={body} onChange={(e) => setText(e.target.value)} aria-label="Message" /></Field>
    <div className="row wrap" style={{ gap: 8 }}><Button variant="primary" onClick={() => void copy('Message', body)}>Copy message</Button><Button disabled={!who?.email} onClick={() => void copy('Address', who?.email ?? '')}>Copy address</Button><Button onClick={() => void copy('Subject', d.subject)}>Copy subject</Button><Button variant="ghost" onClick={onClose}>Close</Button></div></div></Modal>;
}
