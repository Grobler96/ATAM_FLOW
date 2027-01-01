import { onlyPo } from '../lib/poCheck';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../ui/Icon';
import { Button, ErrorState, Kpi, Segmented, Skeleton } from '../ui/primitives';
import { useView } from '../data/store';
import { useHolidaysWaiting } from '../data/holidays';
import { useRpcList } from '../data/useRpcList';
import { RANGES, useCtx } from '../data/context';
import { navigate } from '../router';
import { ageText, dateTime } from '../lib/format';
import { METHOD_LABEL, within, plural } from '../lib/domain';
import { useFocus } from '../data/focus';
import { FocusBar } from '../components/FocusBar';
import { OrderLine } from '../components/command/OrderLine';
import { ComingUp } from '../components/command/ComingUp';
import { TimesToAgree } from '../components/ready/DesignTime';
import { useBoard } from '../components/orders/useBoard';
import { chaseList } from '../lib/chaseNote';
import { dueDays, jobOf, jobsFor, LENSES, newsOf, putOff, visit, type Job, type JobId, type Lens, type Visit } from '../lib/commandCentre';
import { NewYearSky, useLastSent } from '../newyear/NewYear';
import { useNewYearOn } from '../newyear/season';
import type { StepId } from '../lib/orderBoard';
import type { PenRow } from '../lib/pen';
import type { ExceptionRow } from '../types';
import type { ActivityRow, BuyLineRow, HeldRow, MachineRow, MovementRow, OrderRow, PoRow, QueueRow, StockRow } from '../data/types';

function firstName(email: string | null) { const w = (email ?? '').split('@')[0].split(/[._\-+0-9]/)[0]; return w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : ''; }
const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; };
const local = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, v: string) => { try { localStorage.setItem(key, v); } catch { /* storage unavailable */ } };
const OFF = 'atamflow.today', SEEN = 'atamflow.lastseen', LENS = 'atamflow.lens';
const readVisit = (): Visit | null => { try { const v = JSON.parse(read(SEEN) ?? '') as Visit; return typeof v.at === 'number' ? v : null; } catch { return null; } };
const RUNNER: Record<string, string> = { sync_orders: 'Orders from DecoNetwork', sync_stock: 'Stock levels', sync_purchase_orders: 'Purchase orders from DecoNetwork' };
const NUMBER_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five'];

// When you were last here. It is worked out once, then kept fresh while the page is open.
function useVisit() {
  const [since] = useState(() => { const v = visit(readVisit(), Date.now()); write(SEEN, JSON.stringify(v)); return v.since; });
  useEffect(() => { const t = setInterval(() => { if (document.visibilityState === 'visible') write(SEEN, JSON.stringify(visit(readVisit(), Date.now()))); }, 60_000); return () => clearInterval(t); }, []);
  return since;
}

export function Home() {
  const ordersAll = useView<OrderRow>('ui_orders'), exAll = useView<ExceptionRow>('ui_exceptions'), queue = useView<QueueRow>('ui_production_queue'), machines = useView<MachineRow>('ui_machines');
  const moves = useView<MovementRow>('ui_tp_movements'), stock = useView<StockRow>('ui_stock'), buy = useView<BuyLineRow>('ui_order_buy_lines'), pen = useView<PenRow>('ui_pen');
  const pos = useView<PoRow>('ui_purchase_orders'), held = useView<HeldRow>('ui_producer_held_stock'), exStatus = useView<{ last_detection_at: string | null }>('ui_status');
  const focus = useFocus();
  const orders = useMemo(() => ({ ...ordersAll, rows: ordersAll.rows.filter((o) => !focus.hideOrder(o.id)) }), [ordersAll, focus]);
  const ex = useMemo(() => ({ ...exAll, rows: exAll.rows.filter((e) => !focus.hideException(e.order_refs)) }), [exAll, focus]);
  const hiddenOrders = ordersAll.rows.filter((o) => o.order_status !== 'dispatched').length - orders.rows.filter((o) => o.order_status !== 'dispatched').length, hiddenExc = exAll.rows.length - ex.rows.length;
  const activity = useRpcList<ActivityRow>('ui_activity', { p_limit: 100 }, [], 60_000), since = useVisit();
  const { range, setRange, inRange, email, canAct } = useCtx();

  const k = useMemo(() => {
    const o = orders.rows.filter((x) => x.order_status !== 'dispatched');
    const dueToday = o.filter((x) => x.is_due_today);
    const arrivals = pos.rows.filter((p) => p.units_outstanding > 0 && !p.is_late && p.expected_date && within(p.expected_date, 3));
    const tp = moves.rows.filter((m) => !['closed', 'cancelled', 'draft', 'checked'].includes(m.status));
    return {
      dueToday: dueToday.length, unitsToday: dueToday.reduce((t, x) => t + x.total_units, 0), overdue: o.filter((x) => x.is_overdue).length,
      atRisk: ex.rows.filter((e) => e.type_code === 'order_at_risk').length, ready: o.filter((x) => x.order_status === 'ready_for_production').length, blocked: o.filter((x) => x.order_status === 'awaiting_stock').length,
      withProducers: new Set(tp.flatMap((m) => m.order_refs ?? [])).size, open: ex.rows.length, critical: ex.rows.filter((e) => e.severity === 'critical').length,
      arrivals: arrivals.length, arrivalUnits: arrivals.reduce((t, p) => t + p.units_outstanding, 0), bottleneck: queue.rows.find((q) => q.is_bottleneck) ?? null, openOrders: o.length
    };
  }, [orders.rows, ex.rows, pos.rows, moves.rows, queue.rows]);

  // Late orders always show, whatever dates are chosen at the top.
  const live = useMemo(() => orders.rows.filter((o) => o.order_status !== 'dispatched' && (o.is_overdue || inRange(o.due_date))), [orders.rows, inRange]);
  const board = useBoard(live), rows = board.rows, loading = orders.loading || ex.loading || board.loading;
  const unmatched = useMemo(() => { const ids = new Set(rows.filter((r) => jobOf(r) === 'match').map((r) => r.o.id)); return new Set(buy.rows.filter((l) => !l.supplier_id && ids.has(l.order_id)).map((l) => l.sku)).size; }, [buy.rows, rows]);
  const penned = pen.rows.filter((r) => !r.set_aside).length;   // orders on hold in their own list are not a problem to fix
  const waitingPo = pen.rows.filter((r) => !r.set_aside && onlyPo(r)).length;
  const holidays = useHolidaysWaiting();
  const jobs = useMemo(() => jobsFor(rows, { exceptions: ex.rows, latePos: chaseList(pos.rows).filter((c) => c.kind === 'late').length, pen: penned - waitingPo, noPo: waitingPo, holidays: holidays.map((h) => h.name), unmatched }), [holidays, rows, ex.rows, pos.rows, penned, waitingPo, unmatched]);

  const [lens, setLensNow] = useState<Lens>(() => LENSES.find((l) => l.id === read(LENS))?.id ?? ''), [off, setOffNow] = useState<JobId[]>(() => putOff(read(OFF), local(new Date()))), [at, setAt] = useState<StepId | null>(null), [day, setDay] = useState<string | null>(null), [why, setWhy] = useState(false);
  const setLens = (l: Lens) => { setLensNow(l); write(LENS, l); }, setOff = (ids: JobId[]) => { setOffNow(ids); write(OFF, JSON.stringify({ day: local(new Date()), ids })); };
  const mine = jobs.filter((j) => !lens || j.lens === lens), todo = mine.filter((j) => !off.includes(j.id)), later = mine.filter((j) => off.includes(j.id));
  const lineTop = useRef<HTMLDivElement>(null), show = (s: StepId | null) => { setAt(s); lineTop.current?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); };
  const looks = (j: Job) => j.go === 'look' || (j.acts && !canAct);   // someone who cannot do it is shown the orders instead
  const run = (j: Job) => { const g = j.go; if (g === 'look' || looks(j)) return show(j.at); if ('to' in g) return navigate(g.to, g.q); window.dispatchEvent(new CustomEvent('atamflow:' + g.say, { detail: g.detail })); };
  const openOrder = (ref: string) => navigate('orders/' + ref);

  const stopped = ex.rows.filter((e) => e.type_code === 'sync_stale'), days = useMemo(() => dueDays(rows), [rows]), pickedDay = days.days.some((d) => d.iso === day) ? day : null;
  const need = rows.filter((r) => jobOf(r) !== null || r.next.act === 'pen').length, late = rows.filter((r) => r.o.is_overdue).length, next = days.days[0], today = local(new Date());
  const sentToday = orders.rows.filter((o) => o.order_status === 'dispatched' && o.shipped_at && local(new Date(o.shipped_at)) === today).length;
  const nextWords = next && (next.iso === today ? 'today' : `on ${new Date(next.iso + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`);
  const news = useMemo(() => newsOf(activity.rows, since), [activity.rows, since]), before = useMemo(() => (news.length ? [] : newsOf(activity.rows, null)), [news, activity.rows]);
  const outOfStock = stock.rows.filter((s) => s.is_out_of_stock).length, lowStock = stock.rows.filter((s) => s.is_low_stock && !s.is_out_of_stock).length, latePos = pos.rows.filter((p) => p.is_late).length, atMakers = held.rows.reduce((t, h) => t + h.qty, 0), hours = machines.rows.reduce((t, m) => t + m.queued_minutes, 0) / 60;
  const making = queue.rows.filter((q) => q.status === 'in_progress').length, lateBack = moves.rows.filter((m) => m.is_overdue && !['closed', 'cancelled', 'draft', 'checked'].includes(m.status)).length;
  const go = (path: string, q?: Record<string, string>) => () => navigate(path, q);
  const checked = exStatus.rows[0]?.last_detection_at, rangeWords = RANGES.find((r) => r.id === range)?.label.toLowerCase();
  const first = todo[0], newYear = useNewYearOn(), lastOnes = useLastSent(orders.rows, orders.loading);

  if (orders.error && ordersAll.rows.length === 0) return <ErrorState message={orders.error} onRetry={() => void orders.refresh()} />;
  return (
    <div className="stack cc">
      <div className={newYear ? 'page-head ny-sky' : 'page-head'}>{newYear && <NewYearSky sent={lastOnes} />}<div><h1 className="eyebrow">Command Centre</h1><p className="greet">{greeting()}{firstName(email) && <>, <em className="gold">{firstName(email)}</em></>}</p>
        <p className="cc-brief" data-testid="cc-brief">{loading ? 'Working out what needs you…' : rows.length === 0 ? 'No open orders to show.' : <>{need === 0 ? `None of your ${plural(rows.length, 'open order')} are waiting for anyone.` : `${need} of your ${plural(rows.length, 'open order')} ${need === 1 ? 'is' : 'are'} waiting for someone.`} {late === 0 ? 'None are late' : late === 1 ? '1 is late' : `${late} are late`}{nextWords ? `, and the next is due ${nextWords}` : ''}.</>}</p></div>
        <Segmented<Lens> label="Show jobs for" value={lens} onChange={setLens} options={LENSES} /></div>

      {range !== 'all' && <div className="callout row wrap cc-note" role="status"><span className="grow">Only orders due <b>{rangeWords}</b>, and late ones, are shown.</span><Button onClick={() => setRange('all')}>Show all dates</Button></div>}
      {stopped.length > 0 && <section className="panel cc-stopped" aria-label="Something has stopped"><div className="row wrap"><p className="grow"><b>{stopped.length === 1 ? 'One automatic update has' : `${NUMBER_WORDS[stopped.length] ?? stopped.length} automatic updates have`} stopped.</b> Some numbers here could be old until {stopped.length === 1 ? 'it runs' : 'they run'} again.</p><Button aria-expanded={why} onClick={() => setWhy(!why)}>{why ? 'Close' : stopped.length === 1 ? 'See which one' : 'See which ones'}</Button></div>
        {why && <ul>{stopped.map((e) => { const name = e.description.split(' ')[0], mins = Number(/for (\d+) minutes/.exec(e.description)?.[1]); return <li key={e.id}><span className="grow"><b>{RUNNER[name] ?? name.replace(/_/g, ' ')}</b> {mins ? `last ran ${ageText(mins / 60).replace(' old', ' ago')}` : e.description}</span><Button onClick={go('exceptions/' + e.exc_ref)}>Open the issue</Button></li>; })}</ul>}</section>}

      {loading ? <div className="cc-first" role="status" aria-label="Loading"><Skeleton h={228} r={16} /><Skeleton h={228} r={16} /><Skeleton h={228} r={16} /></div>
        : first ? <section className="cc-first" aria-label="Do these first" data-testid="cc-first">
          {todo.slice(0, 3).map((j, i) => <article key={j.id} className={i === 0 ? 'cc-big' : 'panel'}>{i === 0 && <h2>Start here</h2>}<h3>{j.title}</h3><p>{j.why}</p>
            <div className="row wrap"><Button variant={i === 0 ? '' : 'primary'} onClick={() => run(j)}>{looks(j) ? 'See the orders' : j.button}</Button>{i === 0 && j.at && !looks(j) && <Button onClick={() => show(j.at)}>See the orders</Button>}<Button variant="ghost" onClick={() => setOff([...off, j.id])}>Not today</Button></div></article>)}</section>
          : <section className="cc-clear" data-testid="cc-first"><h2>{later.length ? 'Nothing else today' : 'Nothing left that needs you'}</h2><p>{lens ? 'That is everything for this part of the shop. Choose Everything to see the rest.' : later.length ? 'What you put off is below, and comes back tomorrow.' : 'Every open order is waiting on a delivery or being made.'}</p></section>}

      <TimesToAgree />
      <FocusBar focus={focus} hidden={[{ n: hiddenOrders, noun: 'order' }, { n: hiddenExc, noun: 'exception' }]} />

      <div ref={lineTop} className="cc-anchor">{loading ? <Skeleton h={330} r={14} /> : rows.length > 0 && <OrderLine rows={rows} jobs={jobs} run={run} day={pickedDay} at={at} setAt={setAt} sentToday={sentToday} open={openOrder} />}</div>

      {!loading && <div className="cc-two">
        <ComingUp {...days} day={pickedDay} setDay={(d) => { setDay(d); if (d) show(null); }} />
        <section className="panel cc-box" aria-label="After those"><h2>{todo.length > 3 ? 'After those' : 'Nothing else after those'}</h2>
          <ul className="cc-list">{todo.slice(3).map((j) => <li key={j.id}><span className="grow"><b>{j.title}</b><small>{j.short}</small></span><Button onClick={() => run(j)}>{looks(j) ? 'See the orders' : j.button}</Button></li>)}
            {later.map((j) => <li key={j.id}><span className="grow muted">{j.title}<small>Put off until tomorrow</small></span><Button onClick={() => setOff(off.filter((x) => x !== j.id))}>Bring back</Button></li>)}</ul></section></div>}

      <div className="cc-two cc-low">
        <section className="panel cc-box" aria-label="Since you were last here"><h2>{since === null || news.length === 0 ? 'Latest changes' : 'Since you were last here'}</h2>
          {activity.loading ? <Skeleton h={120} /> : <>{since !== null && news.length === 0 && <p className="muted">Nothing new since {dateTime(new Date(since).toISOString())}.</p>}
            {news.length + before.length === 0 ? <p className="muted">Nothing has changed lately.</p> : <ul className="cc-list">{(news.length ? news : before).slice(0, 6).map((a) => <li key={a.key}><span className="grow"><b className={a.bad ? 'bad' : ''}>{a.route ? <a href={'#' + a.route}>{a.text}</a> : a.text}{a.times > 1 && `, ${a.times} times`}</b>{a.detail && a.times === 1 && <small>{a.detail}</small>}</span><small>{dateTime(a.at)}</small></li>)}</ul>}</>}</section>
        <details className="panel cc-box" open><summary><Icon name="chevR" size={16} /><h2>All the numbers</h2></summary>
          {checked && <p className="muted">Problems were last checked {ageText((Date.now() - Date.parse(checked)) / 3600000).replace(' old', ' ago')}.</p>}
          <section aria-label="Key numbers" className="cc-nums">{loading ? Array.from({ length: 10 }, (_, i) => <Skeleton key={i} h={86} r={12} />) : <>
            <Kpi label="Orders due today" value={k.dueToday} sub={`${k.unitsToday.toLocaleString('en-GB')} units`} tone={k.dueToday ? 'high' : ''} onClick={go('orders', { view: 'today' })} />
            <Kpi label="Overdue orders" value={k.overdue} sub="Past their due date" tone={k.overdue ? 'critical' : ''} onClick={go('orders', { view: 'overdue' })} />
            <Kpi label="Orders at risk" value={k.atRisk} sub="May miss dispatch" tone={k.atRisk ? 'critical' : ''} onClick={go('orders', { view: 'risk' })} />
            <Kpi label="Ready for production" value={k.ready} sub="Stock and status OK" tone="good" onClick={go('orders', { view: 'ready' })} />
            <Kpi label="Blocked by stock" value={k.blocked} sub="Awaiting stock or PO" tone={k.blocked ? 'high' : ''} onClick={go('orders', { view: 'stock' })} />
            <Kpi label="Orders with producers" value={k.withProducers} sub="Out for decoration" tone="info" onClick={go('orders', { view: 'producers' })} />
            <Kpi label="Units due today" value={k.unitsToday} sub={plural(k.dueToday, 'order')} onClick={go('orders', { view: 'today' })} />
            <Kpi label="Open exceptions" value={k.open} sub={`${k.critical} critical`} tone={k.critical ? 'critical' : k.open ? 'high' : 'good'} onClick={go('exceptions')} />
            <Kpi label="Stock arrivals expected" value={k.arrivals} sub={`${k.arrivalUnits.toLocaleString('en-GB')} units in 3 days`} onClick={go('purchasing', { view: 'arriving' })} />
            <Kpi label="Current bottleneck" text={k.bottleneck ? (METHOD_LABEL[k.bottleneck.method_code] ?? k.bottleneck.method_code) : 'None'} sub={k.bottleneck ? `${k.bottleneck.machine_code ?? 'unassigned'} · ${k.bottleneck.order_ref}` : 'Nothing flagged'} tone={k.bottleneck ? 'high' : 'good'} onClick={go('production', { view: 'schedule' })} />
            <Kpi label="In the holding pen" value={penned} sub="Kept back until fixed" tone={penned ? 'high' : ''} onClick={go('pen')} />
            <Kpi label="Late purchase orders" value={latePos} sub="Past their expected date" tone={latePos ? 'high' : ''} onClick={go('purchasing', { view: 'late' })} />
            <Kpi label="Items out of stock" value={outOfStock} sub={`${lowStock.toLocaleString('en-GB')} running low`} onClick={go('stock', { view: 'out' })} />
            <Kpi label="Jobs being made" value={making} sub={`${hours.toFixed(1)} hours queued`} onClick={go('production')} />
            <Kpi label="Items at decorators" value={atMakers} sub={lateBack ? `${plural(lateBack, 'return')} overdue` : 'No late returns'} tone={lateBack ? 'critical' : ''} onClick={go('producers')} /></>}</section></details></div>
    </div>
  );
}
