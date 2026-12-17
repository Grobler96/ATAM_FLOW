import { useState } from 'react';
import { Modal, useToast } from '../ui/overlay';
import { Button, Field } from '../ui/primitives';
import { refreshAll, useView } from '../data/store';
import { useCtx } from '../data/context';
import { supabase } from '../lib/api';
import { dateTime } from '../lib/format';

interface ReleaseRow { order_id: string; released_at: string; released_by: string | null; release_reason: string | null }

// Takes an order out of Awaiting stock by hand when DecoNetwork still says it is waiting. Managers and admins only (the database checks too).
// Nothing is written back to DecoNetwork: the release holds until DecoNetwork moves the order on.
export function ReleaseToProduction({ orderId, orderRef, status }: { orderId: string; orderRef: string; status: string }) {
  const { senior } = useCtx(); const toast = useToast(); const rel = useView<ReleaseRow>('ui_order_release');
  const [mode, setMode] = useState<'release' | 'back' | null>(null); const [why, setWhy] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const released = rel.rows.find((r) => r.order_id === orderId);
  const waiting = status === 'awaiting_stock' || status === 'stock_allocated';
  if (!released && !waiting) return null;
  async function go() {
    setBusy(true); setErr('');
    const { data, error } = mode === 'back' ? await supabase.rpc('order_unrelease', { p_order: orderId, p_reason: why }) : await supabase.rpc('order_release_to_production', { p_order: orderId, p_reason: why || null });
    setBusy(false); const r = (data ?? {}) as { ok?: boolean; error?: string };
    if (error || r.ok === false) { setErr(error?.message ?? r.error ?? 'That did not work.'); return; }
    toast.push({ tone: 'good', title: mode === 'back' ? `${orderRef} is back in Awaiting stock` : `${orderRef} released: it is now Ready to produce` });
    setMode(null); setWhy(''); void rel.refresh(); void refreshAll();
  }
  return (<>
    {released
      ? <span className="row wrap" style={{ gap: 8 }} data-testid="released-note"><span className="dim">Released to production{dateTime(released.released_at)}{released.release_reason ? ` · ${released.release_reason}` : ''}</span>{senior && <Button size="sm" variant="ghost" onClick={() => { setMode('back'); setWhy(''); setErr(''); }}>Put back</Button>}</span>
      : <Button icon="production" disabled={!senior} title={senior ? 'Takes this order out of Awaiting stock when DecoNetwork still says it is waiting. Nothing changes in DecoNetwork.' : 'Only a manager or admin can release an order'} onClick={() => { setMode('release'); setWhy(''); setErr(''); }}>Release to production</Button>}
    <Modal open={mode !== null} onClose={() => setMode(null)} title={mode === 'back' ? 'Put back to Awaiting stock' : 'Release to production'}>
      <div className="stack">
        <p className="dim">{mode === 'back' ? `${orderRef} goes back to Awaiting stock and counts as needing stock again. This is not possible once a job on it has started.` : `${orderRef} moves to Ready to produce, so it can be planned onto a machine. DecoNetwork is not changed: if it still says awaiting stock or purchase order, Flow keeps the order released until DecoNetwork moves it on.`}</p>
        <Field label={mode === 'back' ? 'Why is it going back? (required)' : 'Reason (optional)'}><textarea className="textarea" rows={2} value={why} onChange={(e) => setWhy(e.target.value)} placeholder={mode === 'back' ? '' : 'e.g. stock is on the shelf'} /></Field>
        {err && <div className="callout" role="alert" style={{ borderColor: 'rgba(255,107,107,.5)', background: 'var(--critical-soft)' }}>{err}</div>}
        <div className="row"><Button variant="primary" disabled={busy || (mode === 'back' && why.trim().length < 5)} onClick={() => void go()}>{busy ? 'Saving…' : mode === 'back' ? 'Put back' : 'Release'}</Button><Button variant="ghost" onClick={() => setMode(null)}>Cancel</Button></div>
      </div>
    </Modal>
  </>);
}
