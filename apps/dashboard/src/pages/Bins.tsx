import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, ErrorState, Skeleton } from '../ui/primitives';
import { useToast } from '../ui/overlay';
import { refreshAll, useView } from '../data/store';
import { useCtx } from '../data/context';
import { Garment } from '../components/catalogue/Garment';
import { CreateBinsDialog, PutAwayDialog } from '../components/WarehouseDialogs';
import { GenerateLabelsDialog } from '../components/GenerateLabelsDialog';
import { garmentsOf, type Garments } from '../lib/orderBoard';
import { digits, findBins, inBin, isFree, racks, refsIn } from '../lib/binMap';
import { whAction } from '../lib/warehouse';
import { plural } from '../lib/domain';
import { dueWords } from '../lib/gettingReady';
import type { BinAssignRow, BinRow, OrderLineRow, OrderRow, OrderToBinRow } from '../data/types';
import { navigate, type Route } from '../router';
import { WarehouseList } from './Warehouse';

// Bins: the racks as they stand. The table, stock locations and the search for anything physical stay one click away.
export function BinsPage({ route }: { route: Route }) { return route.path[1] === 'list' || ['tab', 'view', 'q'].some((k) => route.query.has(k)) ? <WarehouseList route={route} /> : <Bins route={route} />; }

const STATE: Record<string, string> = { awaiting_stock: 'Waiting for stock.', stock_allocated: 'Waiting for stock.', ready_for_production: 'Waiting to be made.', in_production: 'Being made.', quality_check: 'Being checked.', ready_for_dispatch: 'Ready to pack.', on_hold: 'On hold.', dispatched: 'It has already gone. Empty this bin.' };
function Bins({ route }: { route: Route }) {
  const bins = useView<BinRow>('ui_bins'), asg = useView<BinAssignRow>('ui_bin_assignments'), toBin = useView<OrderToBinRow>('ui_orders_to_bin'), lines = useView<OrderLineRow>('ui_order_lines'), orders = useView<OrderRow>('ui_orders'), { canAct } = useCtx(), toast = useToast();
  const want = route.path[1] ? decodeURIComponent(route.path[1]) : route.query.get('bin'), [q, setQ] = useState(''), [moving, setMoving] = useState<BinAssignRow | null>(null), [dlg, setDlg] = useState<null | 'create' | 'put' | 'label'>(null), [putOrder, setPutOrder] = useState<string | undefined>(), [busy, setBusy] = useState(false), [all, setAll] = useState(false), panel = useRef<HTMLElement>(null);
  const R = useMemo(() => racks(bins.rows), [bins.rows]), live = R.flatMap((r) => r.bins), hits = findBins(live, q), used = live.filter((b) => !isFree(b)).length, code = moving ? moving.bin_code : hits.length === 1 ? hits[0] : want ?? live.find((b) => refsIn(b).length)?.bin_code ?? live[0]?.bin_code ?? null, bin = live.find((b) => b.bin_code === code) ?? null, held = code ? inBin(asg.rows, code) : [];
  const pic = useMemo(() => { const O = new Map(orders.rows.map((o) => [o.order_ref, o.id])), L = new Map<string, OrderLineRow[]>(); for (const l of lines.rows) L.set(l.order_id, [...(L.get(l.order_id) ?? []), l]); return (ref: string): Garments | undefined => garmentsOf(L.get(O.get(ref) ?? '') ?? [], true)[0]; }, [orders.rows, lines.rows]);
  useEffect(() => { setMoving(null); }, [want]);
  const pick = (c: string) => { setQ(''); setMoving(null); navigate('warehouse/' + encodeURIComponent(c)); if (window.innerWidth <= 1100) setTimeout(() => panel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60); };
  async function moveTo(to: string) {
    if (!moving) return; setBusy(true); const r = await whAction('move_order', { bin_code: moving.bin_code, order_id: moving.order_id, from_bin: moving.bin_code, to_bin: to, reason: 'Moved on the Bins page' }); setBusy(false);
    if (r.ok === false) { toast.push({ tone: 'bad', title: `${moving.order_ref} was not moved`, body: String(r.error ?? 'That did not work.') }); return; } toast.push({ tone: 'good', title: `${moving.order_ref} moved to ${to}` }); setMoving(null); setQ(''); navigate('warehouse/' + encodeURIComponent(to)); void refreshAll();
  }
  const put = (order?: string) => { setPutOrder(order); setDlg('put'); }, waiting = all ? toBin.rows : toBin.rows.slice(0, 6);
  if (bins.error) return <ErrorState message={bins.error} onRetry={() => void bins.refresh()} />;
  return (
    <div className="rdy mk">
      <div className="page-head"><div><h1>Bins</h1><p className="rdy-brief" role="status">{bins.loading ? 'Looking at the racks…' : live.length === 0 ? 'No bins are set up yet.' : `${used} of ${plural(live.length, 'bin')} in use.${digits(q).length >= 3 && hits.length === 0 ? ' No bin holds that order.' : ''}`}</p></div>
        <div className="row wrap">{live.length > 0 && <label className="mk-find"><span>Find an order</span><input className="input" inputMode="numeric" value={q} placeholder="Type its number" onChange={(e) => { setQ(e.target.value); setMoving(null); }} /></label>}<Button onClick={() => navigate('warehouse/list')}>See them in a list</Button>{live.length > 0 && <Button disabled={!canAct} onClick={() => setDlg('create')}>Create bins</Button>}</div></div>
      {bins.loading ? <Skeleton h={320} r={16} /> : live.length === 0 ? <section className="rdy-hero" aria-label="Set up bins"><div><h2>Give each shelf a name, and Flow can find any order</h2><p>Create a rack at a time, for example A1 to A8 for orders waiting to be made. Then print a label for each bin and put orders in them. {toBin.rows.length > 0 ? `${plural(toBin.rows.length, 'order')} could go in one today.` : ''}</p></div><Button className="btn white" disabled={!canAct} title={canAct ? '' : 'Your role cannot change bins'} onClick={() => setDlg('create')}>Create bins</Button></section>
        : <div className="mk-bins"><div>{R.map((r) => <section key={r.id} className="panel rdy-panel" aria-label={r.name}><h2>{r.name}</h2><div className="mk-rack">{r.bins.map((b) => { const refs = refsIn(b), free = isFree(b), here = !!moving && free, g = refs[0] ? pic('#' + refs[0]) : undefined; return (
          <button key={b.bin_id} type="button" className={`${hits.includes(b.bin_code) ? 'hit ' : ''}${code === b.bin_code ? 'on ' : ''}${here ? 'here ' : ''}${free ? 'free' : ''}`} disabled={busy} aria-pressed={code === b.bin_code} aria-label={`Bin ${b.bin_code}, ${here ? 'put it here' : refs.length ? `order ${refs.join(', ')}` : free ? 'empty' : b.units_in_bin ? plural(b.units_in_bin, 'item') : b.status.replace(/_/g, ' ')}`} onClick={() => (here ? void moveTo(b.bin_code) : pick(b.bin_code))}><span>{b.bin_code}</span>{!free && <Garment shape={g?.shape ?? 'box'} colour={g?.colour ?? ''} height={46} />}<b>{refs.length ? `${refs[0]}${refs.length > 1 ? ` +${refs.length - 1}` : ''}` : here ? 'Put here' : free ? '' : b.units_in_bin ? plural(b.units_in_bin, 'item') : 'Not free'}</b></button>); })}</div></section>)}</div>
          {bin && <section className="mk-bin" ref={panel} aria-label="This bin" aria-live="polite"><h2>Bin {bin.bin_code}</h2>
            {held.length === 0 ? <p>{moving ? '' : isFree(bin) ? 'Empty.' : refsIn(bin).length ? `Order ${refsIn(bin).join(', ')}.` : bin.units_in_bin ? `${plural(bin.units_in_bin, 'item')}, not on an order.` : 'Not free to use.'}</p> : held.map((a) => { const ref = a.order_ref.replace('#', ''), g = pic(a.order_ref), on = moving?.id === a.id; return (
              <div key={a.id}><p>{on ? `Choose an empty bin for ${ref}.` : <>Order <a href={'#/orders/' + ref}>{ref}</a>, {plural(a.units, 'item')}. {STATE[a.order_status] ?? ''}</>}</p>{held.length === 1 && <span className="mk-binpic"><Garment shape={g?.shape ?? 'box'} colour={g?.colour ?? ''} height={150} /></span>}<Button className={`btn ${on ? 'line' : 'white'}`} disabled={!canAct || busy} onClick={() => setMoving(on ? null : a)}>{on ? 'Cancel' : held.length > 1 ? `Move ${ref}` : 'Move it'}</Button></div>); })}
            {!moving && <>{held.length === 0 && <Button className="btn white" disabled={!canAct} onClick={() => put()}>Put an order here</Button>}<Button className="btn line" disabled={!canAct} onClick={() => setDlg('label')}>Print the bin label</Button><Button variant="ghost" onClick={() => navigate('warehouse/list/' + encodeURIComponent(bin.bin_code))}>Everything about this bin</Button></>}</section>}</div>}
      {!bins.loading && live.length > 0 && toBin.rows.length > 0 && <section className="panel rdy-panel mk-side" aria-label="Orders with no bin"><div><h2>{plural(toBin.rows.length, 'order')} {toBin.rows.length === 1 ? 'has' : 'have'} no bin yet</h2><p className="sub">Put one away and it shows on the racks.</p></div>
        <div className="mk-other">{waiting.map((o) => { const g = pic(o.order_ref), d = dueWords(o.due_date); return <div key={o.order_id} className="rdy-order"><Garment shape={g?.shape ?? 'box'} colour={g?.colour ?? ''} height={46} /><span><b>{o.order_ref.replace('#', '')}</b><small>{plural(o.total_units, 'item')}, {d.late ? 'late' : `due ${d.text}`}</small></span><Button disabled={!canAct} onClick={() => put(o.order_id)}>Put away</Button></div>; })}</div>{toBin.rows.length > waiting.length && <Button onClick={() => setAll(true)}>Show all {toBin.rows.length}</Button>}</section>}
      {dlg === 'create' && <CreateBinsDialog onClose={() => setDlg(null)} />}{dlg === 'put' && <PutAwayDialog orderId={putOrder} binCode={!putOrder && bin ? bin.bin_code : undefined} onClose={() => { setDlg(null); void refreshAll(); }} />}{dlg === 'label' && bin && <GenerateLabelsDialog open presetType="bin" presetRefs={[bin.bin_code]} onClose={() => setDlg(null)} />}
    </div>
  );
}
