import { useState } from 'react';
import { useToast } from '../ui/overlay';
import { Button } from '../ui/primitives';
import { refreshAll, useView } from '../data/store';
import { useCtx } from '../data/context';
import { supabase } from '../lib/api';
import type { ShelfState } from '../lib/orderBoard';
import type { PickedRow } from '../lib/picking';

export interface ShelfRow { order_id: string; order_ref: string; state: ShelfState; answered_at: string | null }

// DecoNetwork's count said the stock was in, so Flow never bought it. Someone looks, and says. Nothing is written back to DecoNetwork.
export function useShelf() {
  const view = useView<ShelfRow>('ui_shelf_check'), toast = useToast(), { canAct } = useCtx(), [busy, setBusy] = useState(false);
  const of = (order: string) => view.rows.find((r) => r.order_id === order);
  async function answer(order: string, ref: string, there: boolean) {
    setBusy(true); const n = ref.replace('#', ''), { data, error } = await supabase.rpc('shelf_answer', { p_order: order, p_there: there }), r = (data ?? {}) as { ok?: boolean; error?: string }; setBusy(false);
    if (error || !r.ok) { toast.push({ tone: 'bad', title: 'That was not saved', body: error?.message ?? r.error }); return; }
    toast.push(there ? { tone: 'good', title: `${n} can be made`, body: 'Its stock is on the shelf.' } : { tone: 'good', title: `${n} needs buying`, body: 'It is on the buying list and will not be made yet. The count in DecoNetwork needs putting right.' });
    void view.refresh(); void refreshAll();
  }
  return { of, answer, busy, canAct };
}

export function ShelfButtons({ orderId, orderRef }: { orderId: string; orderRef: string }) {
  const s = useShelf();
  if (!s.canAct) return null;
  return <span className="row wrap" style={{ gap: 8 }}><Button variant="primary" disabled={s.busy} onClick={() => void s.answer(orderId, orderRef, true)}>It’s there</Button><Button disabled={s.busy} onClick={() => void s.answer(orderId, orderRef, false)}>It isn’t there</Button></span>;
}

// Under the order's next step: what was said, and the way to change it.
export function ShelfNote({ orderId, orderRef }: { orderId: string; orderRef: string }) {
  const s = useShelf(), r = s.of(orderId), picks = useView<PickedRow>('ui_stock_picks'), p = picks.rows.find((x) => x.order_id === orderId && x.picked > 0);
  const half = p && p.to_come > 0 ? <div className="callout" role="status" data-testid="pick-note"><b>Half picked.</b> {p.picked.toLocaleString('en-GB')} picked from stock and put to one side, {p.to_come.toLocaleString('en-GB')} still to come.</div> : null;
  if (!r || r.state === 'check') return half ?? (p?.kind === 'waiting' ? <div className="callout soft" role="status" data-testid="pick-note"><b>Picked from stock.</b> Everything for this order is together.</div> : null);
  const missing = r.state === 'missing';
  return (<>{half}
    <div className={'callout row wrap' + (missing ? '' : ' soft')} role="status" data-testid="shelf-note"><span className="grow"><b>{missing ? (half ? 'Some of it was not on the shelf.' : 'Not on the shelf.') : p ? 'Picked from stock.' : 'Stock checked on the shelf.'}</b>{missing ? (half ? ' DecoNetwork said it was all in stock. The missing ones have to be bought before this can be made.' : ' DecoNetwork said this was in stock, but it isn’t there. It has to be bought before it can be made.') : ''}</span>
      {s.canAct && <Button size={missing ? undefined : 'sm'} disabled={s.busy} onClick={() => void s.answer(orderId, orderRef, missing)}>{missing ? 'It’s here now' : 'It isn’t there'}</Button>}</div></>
  );
}

// On My machine, before the job is started.
export function ShelfAsk({ orders }: { orders: { id: string; ref: string }[] }) {
  const s = useShelf(), ask = orders.filter((o) => s.of(o.id)?.state === 'check');
  return <>{ask.map((o) => <div key={o.id} className="mk-ask mk-shelf" role="group" aria-label={`Check the shelf for ${o.ref.replace('#', '')}`}><h3>Check the shelf for {o.ref.replace('#', '')}</h3><p>DecoNetwork says these are in stock. Are they there?</p>{s.canAct && <div><Button disabled={s.busy} onClick={() => void s.answer(o.id, o.ref, true)}>They’re there</Button><Button disabled={s.busy} onClick={() => void s.answer(o.id, o.ref, false)}>They aren’t there</Button></div>}</div>)}</>;
}
