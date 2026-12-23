import { useRef, useState, type ReactNode } from 'react';
import { Button, Skeleton } from '../../ui/primitives';
import { useToast } from '../../ui/overlay';
import { refreshAll, useView } from '../../data/store';
import { useCtx } from '../../data/context';
import { navigate } from '../../router';
import type { OrderRow } from '../../data/types';
import { spAction } from '../../lib/suppliers';
import { saveHoldReason } from '../../lib/designs';
import { ageText } from '../../lib/format';
import { updateName, type Thing } from '../../lib/exceptionThings';

// One thing at a time: what is wrong, what to do about it, and the buttons that do it. Each issue underneath still opens with its owner, notes and history.
export function Things({ things, loading }: { things: Thing[]; loading: boolean }) {
  const [picked, setPicked] = useState<string | null>(null), box = useRef<HTMLElement>(null), cur = things.find((t) => t.id === picked) ?? things[0];
  if (loading && things.length === 0) return <Skeleton h={360} r={16} />;
  if (!cur) return <section className="rdy-hero done" aria-label="All sorted"><div><h2>All sorted</h2><p>Flow is not worried about anything right now. It looks again on its own.</p></div></section>;
  return (
    <div className="exc-two">
      <section className="panel exc-list" aria-label="Things to sort out">{things.map((t) => <button key={t.id} type="button" className={`rdy-thing${t === cur ? ' on' : ''}${t.urgent ? ' urgent' : ''}`} aria-pressed={t === cur} aria-label={`${t.title}, ${t.sub}, ${t.rows.length === 1 ? '1 issue' : t.rows.length + ' issues'}${t.urgent ? ', urgent' : ''}`} onClick={() => { setPicked(t.id); if (window.innerWidth <= 1100) box.current?.scrollIntoView({ block: 'start' }); }}><i aria-hidden>{t.rows.length}</i><span><b>{t.title}</b><small>{t.sub}</small></span></button>)}</section>
      <section ref={box} className="exc-one" aria-label="Sort this one"><p className="dsg-step">{things.indexOf(cur) + 1} of {things.length}</p><h2>{cur.question}</h2><p>{cur.why}</p>
        <div className="exc-fix"><b>Suggested fix</b><p>{cur.fix}</p></div><Acts key={cur.id} t={cur} />
        <div className="exc-rows"><b>{cur.listTitle}</b>{cur.rows.map((e) => <button key={e.id} type="button" title={e.description} aria-label={`Open issue ${e.exc_ref}`} onClick={() => navigate('exceptions/' + e.exc_ref)}><span>{cur.kind === 'art' ? e.order_refs.map((o) => o.replace('#', '')).join(', ') || e.type_label : cur.kind === 'sync' ? updateName(e) : e.type_label}</span><span>{e.owner ? e.owner.split('@')[0] : 'No owner yet'}, {ageText(e.age_hours)}</span></button>)}</div>
      </section>
    </div>
  );
}

function Acts({ t }: { t: Thing }) {
  const { canAct, role } = useCtx(), toast = useToast(), orders = useView<OrderRow>('ui_orders'), [busy, setBusy] = useState(false), [other, setOther] = useState(false), [text, setText] = useState(''), ref = (t.orders[0] ?? '').replace('#', '');
  const act = (label: string, run: () => void, first = false, off = false) => <Button key={label} className={`btn ${first ? 'white' : 'line'}`} disabled={busy || off} title={off ? 'Your role cannot do this' : ''} onClick={run}>{label}</Button>;
  async function chase() {
    if (!t.po) return; setBusy(true); const r = await spAction('chase_po', { po_id: t.po.po_id }) as Record<string, unknown>; setBusy(false);
    if (r.ok === false) { toast.push({ tone: 'bad', title: 'Could not draft the chase', body: String(r.error) }); return; }
    toast.push({ tone: 'good', title: r.already_queued ? 'A chase is already waiting' : 'Chase email drafted', body: r.no_recipient ? 'This supplier has no email address yet, so it is saved as a draft. Nothing has been sent.' : 'Check it under Emails. Nothing has been sent.', href: '#/purchasing/emails', linkLabel: 'Open Emails' }); void refreshAll();
  }
  // The same reason goes on every order in the box; an order that needs its own is opened and changed there.
  async function why(reason: string) {
    const ids = orders.rows.filter((o) => t.orders.includes(o.order_ref)); let bad = ids.length === 0 ? 'That order is not on the open list any more.' : ''; setBusy(true);
    for (const o of ids) { const r = await saveHoldReason(o.id, reason); if (r.ok === false) bad = String(r.error); }
    setBusy(false); if (bad) { toast.push({ tone: 'bad', title: 'The reason was not saved', body: bad }); return; }
    toast.push({ tone: 'good', title: 'Reason saved', body: 'It stays on hold. This issue closes the next time Flow checks.' }); setOther(false); setText(''); void refreshAll();
  }
  let b: ReactNode;
  if (t.kind === 'art') b = act('Check the designs', () => navigate('artwork', t.orders.length === 1 ? { order: ref } : { next: 'first' }), true);
  else if (t.kind === 'po') b = <>{act('Write the chase', () => void chase(), true, !canAct || !t.po)}{t.po && act('It has arrived', () => navigate('goods-in/' + t.po!.po_id))}{t.po && act('Open the order to change or cancel it', () => navigate('purchasing/' + t.po!.po_id))}</>;
  else if (t.kind === 'hold') b = other ? <form className="dsg-acts grow" onSubmit={(e) => { e.preventDefault(); if (text.trim().length >= 5) void why(text.trim()); }}><label htmlFor="hold-why"><b>Why is it on hold?</b></label><input id="hold-why" className="input" autoFocus value={text} onChange={(e) => setText(e.target.value)} style={{ minHeight: 48, fontSize: 16 }} /><div className="row"><Button className="btn white" disabled={busy || text.trim().length < 5}>Save the reason</Button><Button type="button" className="btn line" onClick={() => setOther(false)}>Back</Button></div></form>
    : <>{act('Waiting for the customer', () => void why('Waiting for the customer'), true, !canAct)}{act('Waiting for payment', () => void why('Waiting for payment'), false, !canAct)}{act('Something else', () => setOther(true), false, !canAct)}{t.orders.length === 1 && act('Open the order', () => navigate('orders/' + ref))}</>;
  else if (t.kind === 'sync') b = <>{act('See the updates', () => navigate(role === 'admin' || role === 'manager' ? 'control' : 'settings'), true)}</>;
  else if (t.kind === 'order') b = <>{act('Check its designs', () => navigate('artwork', { order: ref }), true)}{act('Open the order', () => navigate('orders/' + ref))}{act('New date agreed', () => navigate('exceptions/' + t.rows[0].exc_ref), false, !canAct)}</>;
  else b = <>{act('Open it', () => navigate('exceptions/' + t.rows[0].exc_ref), true)}{t.orders.length === 1 && act('Open the order', () => navigate('orders/' + ref))}</>;
  return <div className="row wrap">{b}</div>;
}
