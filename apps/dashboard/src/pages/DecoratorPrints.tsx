import { useMemo } from 'react';
import { Button, ErrorState, Skeleton } from '../ui/primitives';
import { useToast } from '../ui/overlay';
import { useView } from '../data/store';
import { useCtx } from '../data/context';
import { navigate, type Route } from '../router';
import { DtfThirdPartyPage } from './DtfThirdParty';
import { call, Hero, useRun } from '../components/crew/shared';
import { OnGarment } from '../components/ready/DesignPic';
import { many } from '../components/making/useMaking';
import { canBuildRole } from '../lib/dtfOrders';
import { likely, messageFor, printOrders, sizeMm, waiting, type PrintOrder } from '../lib/decoratorPrints';
import { leaveBy, shortDay } from '../lib/decorators';
import { plural } from '../lib/domain';
import type { OrderScopeRow } from '../lib/scope';
import type { DtfThirdPartyRow, OrderDecoratorRow, OrderLineRow, OrderRow, ProducerRow } from '../data/types';

// 3PD DTF prints: the prints a decorator buys for our orders. One question at a time, for the order that has to leave first.
export function DecoratorPrintsPage({ route }: { route: Route }) { return route.path[1] === 'list' || route.query.size > 0 ? <DtfThirdPartyPage route={route} /> : <Prints />; }

const day = (iso: string) => shortDay(new Date(iso.slice(0, 10) + 'T12:00:00').getTime());
function Prints() {
  const v = useView<DtfThirdPartyRow>('ui_dtf_third_party'), lines = useView<OrderLineRow>('ui_order_lines'), prods = useView<ProducerRow>('ui_producers'), orders = useView<OrderRow>('ui_orders'), scope = useView<OrderScopeRow>('ui_order_scope'), decs = useView<OrderDecoratorRow>('ui_order_decorator_named'), { role } = useCtx(), can = canBuildRole(role), { run, busy } = useRun(), toast = useToast();
  const d = useMemo(() => {
    const all = printOrders(v.rows, lines.rows).map((o) => ({ o, by: leaveBy(o.due, prods.rows.find((p) => p.id === o.producerId)?.turnaround_days ?? 7) })).sort((a, b) => Number(a.o.step === 'done') - Number(b.o.step === 'done') || (a.by ?? Infinity) - (b.by ?? Infinity) || a.o.ref.localeCompare(b.o.ref));
    const has = new Set(v.rows.map((r) => r.order_id)), third = new Set(scope.rows.filter((s) => s.scope === 'third_party').map((s) => s.order_id)), name = new Map(decs.rows.map((x) => [x.order_id, x.producer_name]));
    const none = orders.rows.filter((o) => third.has(o.id) && !has.has(o.id) && !o.shipped_at && o.order_status !== 'dispatched' && !o.decoration_methods.includes('dtf')).sort((a, b) => (a.due_date ?? '9').localeCompare(b.due_date ?? '9')).map((o) => ({ ...o, who: name.get(o.id) ?? null }));
    return { all, open: all.filter((x) => x.o.step !== 'done'), none };
  }, [v.rows, lines.rows, prods.rows, orders.rows, scope.rows, decs.rows]);
  if (v.error) return <ErrorState message={v.error} onRetry={() => void v.refresh()} />;
  const loading = v.loading || lines.loading || orders.loading || scope.loading, top = d.open[0], total = d.open.reduce((a, x) => a + x.o.total, 0), have = d.open.reduce((a, x) => a + x.o.have, 0), who = [...new Set(d.open.map((x) => x.o.producer))];
  const mine = top ? d.open.filter((x) => x.o.producerId === top.o.producerId) : [], msg = messageFor(mine), whoNone = [...new Set(d.none.map((o) => o.who))];
  return (
    <div className="rdy mk cq">
      <div className="page-head"><div><h1>3PD DTF prints</h1><p className="rdy-brief" role="status">{loading ? 'Looking at the decorators’ prints…' : !top ? 'No decorator needs any prints right now.' : `${who.length === 1 ? `${who[0]} needs` : `${who.length} decorators need`} ${plural(total, 'print')} for ${plural(d.open.length, 'order')}. ${have === total ? 'Every print has a file.' : `${have} ${have === 1 ? 'has' : 'have'} a file and ${total - have} ${total - have === 1 ? 'does' : 'do'} not.`}`}</p></div>
        <Button onClick={() => navigate('dtf-3pd/list')}>See them in a list</Button></div>
      {loading ? <Skeleton h={300} r={16} /> : <>
        {top ? ask(top.o, top.by) : <Hero tone="done" title={d.all.length ? 'Every print is made' : 'No prints to chase'}><p>{d.all.length ? 'Nothing left to do here. The garments still need to go out on time.' : 'When an order for a decorator needs DTF prints, it shows here.'}</p></Hero>}
        {d.open.map(({ o, by }) => <Order key={o.id} o={o} by={by} />)}
        <div className="cq-two">
          {top && <section className="panel rdy-panel" aria-label={`Message for ${top.o.producer}`}><h2>A message for {top.o.producer}</h2><p className="sub">Flow never sends this. Copy it and send it yourself.</p><p className="cq-msg">{msg}</p><Button onClick={() => void navigator.clipboard.writeText(msg).then(() => toast.push({ tone: 'good', title: 'Message copied', body: 'Nothing has been sent.' }), () => toast.push({ tone: 'bad', title: 'It could not be copied', body: 'Select the words and copy them yourself.' }))}>Copy the message</Button></section>}
          {d.none.length > 0 && <section className="panel rdy-panel" aria-label="Orders that need no prints"><h2>No prints needed for {d.all.length ? `the other ${d.none.length}` : `these ${d.none.length}`}</h2><p className="sub">{whoNone.length === 1 && whoNone[0] ? `These ${whoNone[0]} orders have` : 'These decorator orders have'} no DTF on them.</p>
            <div className="cq-rows">{d.none.slice(0, 20).map((o) => <a key={o.id} href={'#/orders/' + o.order_ref.replace('#', '')}><b>{o.order_ref}</b><span>{plural(o.total_units, 'item')}{o.due_date ? `, due ${day(o.due_date)}` : ''}</span></a>)}</div>{d.none.length > 20 && <p className="sub">And {d.none.length - 20} more.</p>}</section>}
        </div></>}
    </div>
  );

  function ask(o: PrintOrder, by: number | null) {
    const ids = waiting(o), n = plural(ids.length ? o.rows.filter((r) => ids.includes(r.id)).reduce((a, r) => a + r.qty, 0) : 0, 'print'), left = by ? ` The garments need to leave us by ${shortDay(by)}.` : '', it = o.producer;
    const move = (to: 'in_progress' | 'done', said: string) => void run(() => call('dtf_third_party_set', { p_item_ids: ids, p_to: to }), said), why = can ? undefined : 'Managers, admins and production planners only';
    if (o.step === 'files') {
      const g = o.groups.find((x) => !x.art)!, like = likely(o, g), what = many(g.qty, g.garment?.name ?? 'item');
      return <Hero tone="warn" title={`${what} ${g.qty === 1 ? 'has' : 'have'} no print file yet`} pic={like ? <OnGarment design={{ path: like.art!.storage_path ?? null, thumb: like.art!.thumbnail_url, area: g.area }} garment={g.garment} height={150} /> : undefined}
        acts={<>{like && <Button className="btn white" disabled={!can || busy} title={why} onClick={() => void run(() => call('dtf_same_design', { p_artwork: like.art!.artwork_id, p_item_ids: g.ids }), `${plural(g.qty, 'more print')} now ${g.qty === 1 ? 'has' : 'have'} a file`, (r) => () => call('dtf_same_design_undo', { p_ids: r.ids }))}>Yes, same design</Button>}<Button className={`btn ${like ? 'line' : 'white'}`} onClick={() => navigate('artwork/' + o.ref)}>{like ? 'No, add a file' : 'Add the file'}</Button></>}>
        <p>{like ? `Order ${o.ref} already has a design for the ${g.area.toLowerCase()}, on ${many(like.qty, like.garment?.name ?? 'item')}. Is it the same for ${g.qty === 1 ? 'this one' : `these ${g.qty}`}?` : `They are on order ${o.ref}, printed on the ${g.area.toLowerCase()}, and Flow holds no design for that yet.`} {it} can’t order {g.qty === 1 ? 'it' : 'them'} until this is settled.</p></Hero>;
    }
    const yes = (l: string, f: () => void) => <Button className="btn white" disabled={!can || busy} title={why} onClick={f}>{l}</Button>;
    if (o.step === 'order') return <Hero title={`Has ${it} ordered the ${n}?`} acts={yes('Yes, ordered today', () => void run(() => call('dtf_third_party_ordered', { p_item_ids: ids, p_on: true }), `Marked as ordered for ${o.ref}`, () => () => call('dtf_third_party_ordered', { p_item_ids: ids, p_on: false })))}><p>All the files for order {o.ref} are ready. {it} buys the prints.{left}</p></Hero>;
    if (o.step === 'start') return <Hero title="Are the prints being made yet?" acts={yes('Yes, being made', () => move('in_progress', 'Marked as being made'))}><p>{o.orderedAt ? `Ordered ${day(o.orderedAt)}. ` : ''}{it} can tick this off on their own page, or you can do it for them. Order {o.ref}, {n}.{left}</p></Hero>;
    return <Hero title={`Have the ${n} been made?`} acts={yes('Yes, they’re made', () => move('done', `The prints for ${o.ref} are made`))}><p>Last step for order {o.ref}. After this it only waits for its garments.{left}</p></Hero>;
  }
}

function Order({ o, by }: { o: PrintOrder; by: number | null }) {
  const steps: [string, string, boolean][] = [['Files ready', `${o.have} of ${o.total}`, o.step !== 'files'], ['Ordered', o.orderedAt ? `On ${day(o.orderedAt)}` : o.ordered ? `${o.ordered} of ${o.total}` : 'Not yet', o.ordered === o.total], ['Being made', o.started ? `${o.started} of ${o.total}` : 'Not yet', o.started === o.total], ['Made', o.made ? `${o.made} of ${o.total}` : 'Not yet', o.made === o.total]], now = steps.findIndex((s) => !s[2]);
  return (
    <section className="panel rdy-panel cq-order" aria-label={`Order ${o.ref}`} data-testid={`prints-${o.ref}`}>
      <div className="rdy-row"><h2><a href={'#/orders/' + o.ref}>#{o.ref}</a>, {o.customer}</h2><p className="sub">{by ? `Garments leave us by ${shortDay(by)}. ` : ''}{o.due ? `Finished order due ${day(o.due)}.` : 'No due date.'}</p></div>
      <ol className="cq-steps">{steps.map(([l, s, ok], i) => <li key={l} className={ok ? 'ok' : i === now ? 'now' : ''} aria-current={i === now ? 'step' : undefined}><b>{ok ? '✓ ' : ''}{l}</b><span>{s}</span></li>)}</ol>
      <div className="cq-designs">{o.groups.map((g) => <div key={g.key} className={g.art ? '' : 'miss'}><OnGarment design={{ path: g.art?.storage_path ?? null, thumb: g.art?.thumbnail_url ?? null, area: g.area }} garment={g.garment} height={170} />
        <h3>{many(g.qty, g.garment?.name ?? 'item')}</h3><p>{g.area}{g.art ? (sizeMm(g) ? `, ${sizeMm(g)}` : '') : ', no file yet'}</p>{g.garment && <div className="mk-sizes" aria-label="Sizes">{g.garment.sizes.map((s) => <span key={s.size}>{s.size} × {s.qty}</span>)}</div>}</div>)}</div>
    </section>
  );
}
