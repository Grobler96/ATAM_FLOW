import { useMemo, useState } from 'react';
import { Button, Field } from '../ui/primitives';
import { useToast } from '../ui/overlay';
import { draftDelayMessage, reasonFor } from '../lib/delayMessage';
import type { OrderRow } from '../data/types';

// Shows only for orders that are late or stuck. Writes a note for a person to copy and send themselves. Nothing is sent from Flow.
export function DelayMessage({ o }: { o: OrderRow }) {
  const toast = useToast();
  const [open, setOpen] = useState(false); const [newDate, setNewDate] = useState('');
  const late = o.is_overdue || (o.days_to_due !== null && o.days_to_due <= 2 && (o.order_status === 'awaiting_stock' || o.units_short > 0)) || o.order_status === 'on_hold' || o.order_status === 'blocked';
  const draft = useMemo(() => draftDelayMessage({ customer: o.customer_name, orderRef: o.order_ref, dueDate: o.due_date, newDate: newDate || null, reason: reasonFor(o.order_status, o.units_short) }), [o, newDate]);
  const [text, setText] = useState<string | null>(null);
  if (!late || o.order_status === 'dispatched') return null;
  const shown = text ?? draft.body;
  const copy = async (what: string, s: string) => { try { await navigator.clipboard.writeText(s); toast.push({ tone: 'good', title: `${what} copied` }); } catch { toast.push({ tone: 'bad', title: 'Could not copy', body: 'Select the text and copy it by hand.' }); } };
  return (
    <div className="callout soft" data-testid="delay-message">
      {!open ? <div className="row" style={{ justifyContent: 'space-between' }}><span>This order is late or stuck. Want a note ready for the customer?</span><Button onClick={() => setOpen(true)}>Draft a delay message</Button></div> : <div className="stack" style={{ gap: 8 }}>
        <b>Draft for the customer</b>
        <p className="dim" style={{ margin: 0 }}>Nothing is sent from here. Check it, then copy it into your own email. Add a new date only if you are sure of it.</p>
        <Field label="New date to promise (optional)"><input className="input" type="date" value={newDate} onChange={(e) => { setNewDate(e.target.value); setText(null); }} aria-label="New date to promise" /></Field>
        <Field label="Subject"><input className="input" readOnly value={draft.subject} aria-label="Subject" /></Field>
        <Field label="Message"><textarea className="input" rows={9} value={shown} onChange={(e) => setText(e.target.value)} aria-label="Message" /></Field>
        <div className="row" style={{ gap: 8 }}><Button variant="primary" onClick={() => copy('Message', shown)}>Copy message</Button><Button onClick={() => copy('Subject', draft.subject)}>Copy subject</Button><Button onClick={() => { setOpen(false); setText(null); }}>Close</Button></div>
      </div>}
    </div>
  );
}
