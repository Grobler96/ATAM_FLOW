import { useState } from 'react';
import { Modal, useToast } from '../ui/overlay';
import { Button, Field, Panel, Skeleton, Status } from '../ui/primitives';
import { refreshAll, useView } from '../data/store';
import { poCall } from '../lib/poCheck';
import { navigate } from '../router';
import { shortDate } from '../lib/domain';
import { useCtx } from '../data/context';

export interface PoRuleRow { id: string; name: string; customer_match: string; is_active: boolean; open_orders: number; mode: 'shadow' | 'live' }
export interface PoCheckRow { order_id: string; order_ref: string; customer_name: string; customer_po: string | null; due_date: string | null; order_status: string; rule_name: string; problem: 'missing' | 'placeholder'; held_for_po: boolean; mode: 'shadow' | 'live'; too_late?: boolean }

// "Missing PO" rule (from ATAM GO): customers who must give a PO. An order from them with no real PO is listed here; in live mode it goes into the holding pen by itself until the PO is typed
// in or a manager lets it go without one. Starts in shadow mode, which only lists them.
const orderPath = (ref: string) => 'orders/' + ref.replace('#', '');
function RuleDialog({ rule, onClose }: { rule: PoRuleRow | null; onClose: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(rule?.name ?? ''), [match, setMatch] = useState(rule?.customer_match ?? ''), [active, setActive] = useState(rule?.is_active ?? true), [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const problem = name.trim().length < 2 ? 'Give the rule a name.' : match.trim().length < 2 ? 'Type part of the customer name.' : reason.trim().length < 5 ? 'Say why (a few words).' : null;
  async function save() {
    setBusy(true); setErr(null);
    const r = await poCall('po_rule_save', { p_id: rule?.id ?? null, p_name: name, p_match: match, p_active: active, p_reason: reason });
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? 'That did not work.'); return; }
    toast.push({ tone: 'good', title: rule ? 'PO rule changed' : 'PO rule added', body: 'Orders have been checked again.' }); void refreshAll(); onClose();
  }
  return (
    <Modal open onClose={onClose} title={rule ? 'Change PO rule' : 'Add a PO rule'}>
      <div className="stack">
        <p className="dim">Orders from a customer whose name contains this text must have a PO. Capitals do not matter.</p>
        <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="For example Bell Lighting" /></Field>
        <Field label="Customer name contains"><input className="input" value={match} onChange={(e) => setMatch(e.target.value)} placeholder="For example bell lighting" /></Field>
        <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> This rule is on</label>
        <Field label="Why? (recorded in the audit trail)"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="At least 5 characters" /></Field>
        {err && <div className="callout" role="alert">{err}</div>}
        <div className="row"><Button variant="primary" disabled={busy || !!problem} title={problem ?? ''} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</Button><Button variant="ghost" onClick={onClose}>Cancel</Button>{problem && (name || match) && <span className="dim">{problem}</span>}</div>
      </div>
    </Modal>
  );
}

// An order already being made or with a decorator is never pulled back, and one on hold is stopped already.
export const poState = (o: Pick<PoCheckRow, 'held_for_po' | 'too_late' | 'order_status'>, live: boolean): string => (o.held_for_po ? 'In the holding pen' : o.too_late ? 'Too far along to hold' : o.order_status === 'on_hold' ? 'Already on hold' : live ? 'Will be held' : 'Would be held');

export function PoRulesPanel() {
  const rules = useView<PoRuleRow>('ui_po_rules'), check = useView<PoCheckRow>('ui_po_check'); const { senior } = useCtx(); const toast = useToast();
  const [dlg, setDlg] = useState<PoRuleRow | 'new' | null>(null); const [po, setPo] = useState<Record<string, string>>({}); const [busy, setBusy] = useState<string | null>(null);
  const mode = rules.rows[0]?.mode ?? check.rows[0]?.mode ?? 'shadow'; const live = mode === 'live';
  const done = async (key: string, fn: string, args: Record<string, unknown>, okTitle: string) => {
    setBusy(key); const r = await poCall(fn, args); setBusy(null);
    if (!r.ok) { toast.push({ tone: 'bad', title: 'That did not work', body: r.error ?? '' }); return; }
    toast.push({ tone: 'good', title: okTitle, body: '' }); void refreshAll();
  };
  const ask = (q: string): string | null => { const v = window.prompt(q); return v && v.trim().length >= 5 ? v.trim() : null; };
  return (
    <>
      <Panel title="Missing PO" icon="orders" flush actions={<Button variant="primary" disabled={!senior} title={senior ? '' : 'Managers and admins only'} onClick={() => setDlg('new')}>Add a PO rule</Button>}>
        <div className="callout soft" role="status" style={{ margin: 16 }}>
          <b>{live ? 'Switched on: orders missing a PO go into the holding pen.' : 'Shadow mode: nothing is held yet.'}</b> Some customers must give a PO. An order from one of them with no PO, or a placeholder such as TBC, is listed below.
          {live ? ' New orders are checked by themselves, about every half hour. Each one waits until the PO is typed in, or a manager lets it go without one.' : ' When Daniel is happy with the list, a manager can switch this on. Orders marked “Would be held” then go into the holding pen straight away.'}
          {senior && <span style={{ marginLeft: 12 }}>{live
            ? <><Button variant="ghost" disabled={busy === 'apply'} onClick={() => void done('apply', 'po_rule_apply', {}, 'Orders checked')}>Check now</Button><Button variant="ghost" onClick={() => { const r = ask('Why switch back to shadow mode? (a few words)'); if (r) void done('mode', 'po_rule_set_mode', { p_mode: 'shadow', p_reason: r }, 'Back to shadow mode'); }}>Switch back to shadow</Button></>
            : <Button variant="ghost" onClick={() => { const r = ask('Why switch the missing-PO hold on? (a few words)'); if (r) void done('mode', 'po_rule_set_mode', { p_mode: 'live', p_reason: r }, 'Missing-PO hold is on'); }}>Switch on holding</Button>}</span>}
        </div>
        {rules.loading ? <div style={{ padding: 16 }}><Skeleton h={50} /></div> : rules.rows.length === 0 ? <p className="dim" style={{ padding: 16, margin: 0 }}>There are no PO rules.</p>
          : rules.rows.map((r) => <div key={r.id} className="row wrap" style={{ padding: '10px 16px', borderTop: '1px solid var(--border)', gap: 12 }}>
            <b style={{ minWidth: 180 }}>{r.name}</b><span className="grow dim">Customer name contains “{r.customer_match}” · {r.open_orders} open order{r.open_orders === 1 ? '' : 's'}</span>
            {r.is_active ? <Status tone="good">On</Status> : <Status>Off</Status>}<Button variant="ghost" disabled={!senior} title={senior ? '' : 'Managers and admins only'} onClick={() => setDlg(r)}>Change</Button></div>)}
        <div style={{ borderTop: '1px solid var(--border)', padding: '12px 16px 4px' }}><b>{check.rows.length === 0 ? 'No orders are missing a PO.' : `${check.rows.length} order${check.rows.length === 1 ? '' : 's'} missing a PO`}</b></div>
        {check.rows.map((o) => <div key={o.order_id} className="row wrap" style={{ padding: '8px 16px', gap: 12, alignItems: 'center' }}>
          <a href="#" onClick={(e) => { e.preventDefault(); navigate(orderPath(o.order_ref)); }}><b>{o.order_ref}</b></a><span style={{ minWidth: 180 }}>{o.customer_name}</span>
          <Status tone={o.held_for_po ? 'high' : 'medium'}>{poState(o, live)}</Status>
          <span className="dim">{o.problem === 'placeholder' ? `PO says “${o.customer_po}”` : 'No PO'}{o.due_date ? ` · due ${shortDate(o.due_date)}` : ''}</span><span className="grow" />
          <input className="input" style={{ width: 150 }} placeholder="Type the PO" value={po[o.order_id] ?? ''} onChange={(e) => setPo({ ...po, [o.order_id]: e.target.value })} aria-label={`PO for ${o.order_ref}`} />
          <Button variant="primary" disabled={busy === o.order_id || !(po[o.order_id] ?? '').trim()} onClick={() => void done(o.order_id, 'po_rule_enter', { p_order: o.order_id, p_po: po[o.order_id] }, `PO saved on ${o.order_ref}`)}>Save PO</Button>
          <Button variant="ghost" disabled={!senior} title={senior ? 'Let it go without a PO' : 'Managers and admins only'} onClick={() => { const r = ask(`Why does ${o.order_ref} go without a PO? (a few words)`); if (r) void done(o.order_id, 'po_rule_waive', { p_order: o.order_id, p_reason: r }, `${o.order_ref} released without a PO`); }}>Release without PO</Button>
        </div>)}
        <p className="dim" style={{ padding: '8px 16px 12px', margin: 0 }}>A PO typed here is kept in Flow and is not sent back to DecoNetwork.</p>
      </Panel>
      {dlg && <RuleDialog rule={dlg === 'new' ? null : dlg} onClose={() => setDlg(null)} />}
    </>
  );
}
