import { useState } from 'react';
import { Button } from '../../ui/primitives';
import { Modal, useToast } from '../../ui/overlay';
import { refreshAll } from '../../data/store';
import { useCtx } from '../../data/context';
import { postJson } from '../../lib/api';
import { plural } from '../../lib/domain';
import { bookable, everythingHere } from '../../lib/goodsIn';
import { nameFromEmail } from '../../lib/tablet';
import { navigate } from '../../router';
import type { Delivery } from '../../lib/deliveries';
import type { PoLineRow } from '../../data/types';

// "Yes, it's here": book the whole delivery in, or go and count it first. Embroidery and printing never goes on the shelf, so there is nothing to book in for it.
export function TakeInDialog({ d, lines, onClose, onHere }: { d: Delivery; lines: readonly PoLineRow[]; onClose: () => void; onHere: () => void }) {
  const { role, email } = useCtx(); const toast = useToast(); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const mine = bookable(lines, d.po.po_id), units = mine.reduce((t, l) => t + l.qty_outstanding, 0), deco = d.po.origin !== 'atam_flow', can = role === 'admin' || role === 'manager' || role === 'warehouse';
  const go = async () => {
    setBusy(true); setErr(null);
    const r = await postJson('goods-in', { po_id: d.po.po_id, receipt: { delivery_ref: null, received_by: nameFromEmail(email) || null, notes: 'Booked in from Purchasing: everything on it was here', evidence: [], lines: everythingHere(mine) } });
    setBusy(false);
    if (r.ok === false) { setErr(String(r.error ?? 'The delivery could not be booked in.')); return; }
    toast.push({ tone: 'good', title: `${d.po.po_ref} is booked in`, body: `${plural(units, 'item')} added to stock.${deco ? ' Mark it as received in DecoNetwork too.' : ''}` }); onHere(); void refreshAll();
  };
  return (
    <Modal open onClose={onClose} title={`The ${d.supplier} delivery is here`}>
      <div className="stack buy-dialog">
        {mine.length === 0 ? <>
          <p>{d.service ? 'This one is embroidery or printing, so nothing goes on the shelf and there is nothing to book in here.' : 'Flow has no list of what is on this one, so it cannot be booked in here.'} {deco ? 'Mark it as received in DecoNetwork and it will leave this page.' : ''}</p>
          <div className="row"><Button variant="primary" onClick={onHere}>Done, next one</Button><Button variant="ghost" onClick={onClose}>Go back</Button></div></> : <>
          <p>Is everything on <b className="mono">{d.po.po_ref}</b> here? That is <b>{plural(units, 'item')}</b>. Booking it in adds them to stock and can't be undone from here.</p>
          {deco && <p className="muted">It was ordered in DecoNetwork, so mark it as received there too.</p>}
          {!can && <div className="callout" role="status">Booking in is for warehouse staff, managers and admins.</div>}
          {err && <div className="callout bad" role="alert">{err}</div>}
          <div className="row wrap"><Button variant="primary" disabled={!can || busy} onClick={() => void go()}>{busy ? 'Booking in…' : `Book in all ${units}`}</Button><Button disabled={busy} onClick={() => navigate('goods-in/' + d.po.po_id)}>Count it first</Button><Button variant="ghost" onClick={onClose}>Go back</Button></div></>}
      </div>
    </Modal>
  );
}
