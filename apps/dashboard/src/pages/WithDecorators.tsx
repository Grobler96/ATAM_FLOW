import { useMemo, useState } from 'react';
import { Button, ErrorState, Skeleton } from '../ui/primitives';
import { useView } from '../data/store';
import { useCtx } from '../data/context';
import { FocusBar } from '../components/FocusBar';
import { Garment } from '../components/catalogue/Garment';
import { CreateMovementDialog, StepDialog } from '../components/MovementDialogs';
import { useReady } from '../components/ready/useDesigns';
import { useAct } from '../components/orders/useBoard';
import { AT_WORDS, chartFor, gone, leaveBy, shortDay, urgentOf, whereIs, type At, type Chart, type DecOrder } from '../lib/decorators';
import { stockIn } from '../lib/gettingReady';
import { METHOD_LABEL, plural } from '../lib/domain';
import { nextSteps, type StepDef } from '../lib/movements';
import type { MovementRow, OrderDecoratorRow, ProducerRow } from '../data/types';
import { navigate, type Route } from '../router';
import { MovementDrawer } from './MovementDrawer';
import { ProducerDrawer, ProducersList } from './Producers';

// With decorators: when each order has to leave us, where it is now, and the next thing to do. Nothing here emails anyone.
type Row = ReturnType<typeof useReady>['rows'][number];
interface One extends DecOrder { r: Row; m: MovementRow | null }
export function DecoratorsPage({ route }: { route: Route }) {
  if (route.path[1] === 'list' || ['tab', 'view', 'q'].some((k) => route.query.has(k))) return <ProducersList route={route} />;
  const at = route.path[1], back = () => navigate('producers');
  return <><Decorators />{at === 'movement' && route.path[2] ? <MovementDrawer code={route.path[2]} onClose={back} /> : at && at !== 'movement' ? <ProducerDrawer id={at} onClose={back} /> : null}</>;
}

const TONE: Record<At, string> = { stock: 'wait', go: 'go', draft: 'go', away: 'go', theirs: 'theirs', made: 'theirs', back: 'back', problem: 'bad', done: 'back' };
const GO: Partial<Record<At, string>> = { away: 'They’ve got it', theirs: 'It’s finished', made: 'It’s back', back: 'Check it in', problem: 'See the problem', done: 'Pack it' };

function Decorators() {
  const b = useReady(), moves = useView<MovementRow>('ui_tp_movements'), decs = useView<OrderDecoratorRow>('ui_order_decorator_named'), prods = useView<ProducerRow>('ui_producers'), { canAct } = useCtx(), act = useAct((ref) => navigate('orders/' + ref)), [make, setMake] = useState<{ orders?: string[]; producer?: string } | null>(null), [step, setStep] = useState<{ code: string; step: StepDef } | null>(null), [now] = useState(() => Date.now());
  const data = useMemo(() => {
    const D = new Map(decs.rows.map((d) => [d.order_id, d])), M = new Map<string, MovementRow>(); for (const m of [...moves.rows].sort((x, y) => x.movement_code.localeCompare(y.movement_code))) if (m.status !== 'cancelled') for (const r of m.order_refs ?? []) M.set(r, m);
    const groups = new Map<string, { id: string; name: string; p: ProducerRow | undefined; rows: One[] }>(), shown = new Set<string>();
    for (const r of b.rows) {
      const d = D.get(r.o.id), m = M.get(r.o.order_ref) ?? null; if ((r.facts.scope !== 'third_party' && !m) || r.o.order_status === 'dispatched' || r.o.shipped_at) continue;
      const id = m?.producer_id ?? d?.producer_id ?? '', p = prods.rows.find((x) => x.id === id), g = groups.get(id) ?? { id, name: p?.name ?? m?.producer_name ?? d?.producer_name ?? 'No decorator chosen', p, rows: [] }; if (m) shown.add(m.movement_code);
      g.rows.push({ r, m, ref: r.o.order_ref.replace('#', ''), units: r.o.total_units, due: r.o.due_date, by: leaveBy(r.o.due_date, p?.turnaround_days ?? 7), at: whereIs(stockIn(r), m) }); groups.set(id, g);
    }
    for (const g of groups.values()) g.rows.sort((x, y) => (x.by ?? Infinity) - (y.by ?? Infinity) || y.units - x.units || x.ref.localeCompare(y.ref));
    const list = [...groups.values()].sort((x, y) => y.rows.length - x.rows.length), all = list.flatMap((g) => g.rows), lead = list.filter((g) => g.id).map((g) => ({ g, u: urgentOf(g.rows, g.name, g.p?.turnaround_days ?? 7, now), by: Math.min(...g.rows.filter((o) => !gone(o.at) && o.by != null).map((o) => o.by as number), Infinity) })).sort((x, y) => x.by - y.by)[0];
    return { list, all, urgent: lead?.u ?? urgentOf(all, 'The decorator', 7, now), other: moves.rows.filter((m) => !shown.has(m.movement_code) && !['cancelled', 'closed', 'checked', 'completed'].includes(m.status)), quiet: prods.rows.filter((p) => p.is_active && !groups.has(p.id)) };
  }, [b.rows, moves.rows, decs.rows, prods.rows, now]);
  const loading = b.loading || moves.loading || decs.loading || prods.loading, away = data.all.filter((o) => ['away', 'theirs', 'made', 'problem'].includes(o.at)).reduce((a, o) => a + (o.m && (o.m.order_refs?.length ?? 0) === 1 ? o.m.units_outstanding || o.units : o.units), 0), units = data.all.reduce((a, o) => a + o.units, 0);
  // One button for each order: the next thing that happens to it.
  function next(o: One, name: string, producer: string): { label: string; go: () => void; main?: boolean } {
    if (o.at === 'stock') { const a = o.r.steps[0].act; return a && a !== 'open' ? { label: act.label(a), go: () => act.run(o.r, a) } : { label: 'Open the order', go: () => navigate('orders/' + o.ref) }; }
    if (!canAct) return { label: 'Open the order', go: () => navigate('orders/' + o.ref) };
    if (o.at === 'go') return { label: !producer ? 'Choose a decorator' : name.length > 12 ? 'Send it to them' : `Send to ${name}`, main: true, go: () => (producer ? setMake({ orders: [o.r.o.order_ref], producer }) : navigate('orders/' + o.ref)) };
    const s = o.m ? nextSteps(o.m.status) : [];
    if (o.m && (o.at === 'draft' || o.at === 'away' || o.at === 'theirs') && s.length) { const st = s[s.length - 1]; return { label: o.at === 'draft' ? (st.event === 'dispatched' ? 'It has left' : st.label) : GO[o.at]!, main: o.at === 'draft', go: () => setStep({ code: o.m!.movement_code, step: st }) }; }
    if (o.at === 'done') return { label: GO.done!, go: () => navigate('dispatch/' + o.ref) };
    return { label: GO[o.at] ?? 'Open it', main: o.at === 'back', go: () => navigate('producers/movement/' + o.m!.movement_code) };
  }
  if (moves.error || b.error) return <ErrorState message={moves.error ?? b.error ?? ''} onRetry={() => void moves.refresh()} />;
  return (
    <div className="rdy mk">
      <div className="page-head"><div><h1>With decorators</h1><p className="rdy-brief" role="status">{loading ? 'Looking at the decorators’ orders…' : data.all.length === 0 ? 'No open orders go to a decorator.' : `${plural(data.all.length, 'order')}, ${plural(units, 'item')}. ${away ? `${plural(away, 'item')} away from the building now.` : data.all.some((o) => gone(o.at)) ? 'Nothing is away right now.' : 'Nothing has been sent yet.'}`}</p></div>
        <div className="row wrap"><Button onClick={() => navigate('producers/list')}>Decorators and consignments</Button><Button disabled={!canAct} title={canAct ? '' : 'Your role cannot create movements'} onClick={() => setMake({})}>New consignment</Button></div></div>
      <FocusBar focus={b.focus} hidden={[{ n: b.hidden, noun: 'order' }]} />
      {loading ? <Skeleton h={300} r={16} /> : <>
        <section className={`rdy-hero ${data.urgent.tone === 'none' ? 'done' : 'mk-soon'}`} aria-label="Most urgent"><div><h2>{data.urgent.title}</h2><p>{data.urgent.sub}</p></div></section>
        {data.list.map((g) => { const c = chartFor(g.rows, now); return (
          <section key={g.id} className="panel rdy-panel mk-dec" aria-label={`Orders for ${g.name}`}><div className="rdy-row"><div><h2>{g.name}</h2><p className="sub">{g.p ? `${g.p.capable_methods.map((x) => METHOD_LABEL[x] ?? x).join(', ')}${g.p.capable_methods.length ? '. ' : ''}${plural(g.p.turnaround_days, 'day')} to make${g.p.can_direct_dispatch ? ', and they can send straight to the customer' : ''}.` : 'Choose who makes these on each order.'}</p></div>{g.p && <Button onClick={() => navigate('producers/' + g.id)}>About {g.name}</Button>}</div>
            <div className="mk-dr mk-when" aria-hidden="true"><span /><div>{c.ticks.map((t) => <span key={t.x} style={{ left: `${t.x}%` }}>{t.label}</span>)}</div><span /></div>
            {g.rows.map((o) => { const n = next(o, g.name, g.id); return <Bar key={o.r.o.id} o={o} c={c} now={now} label={n.label} main={!!n.main} go={n.go} />; })}</section>); })}
        {data.other.length > 0 && <section className="panel rdy-panel mk-dec" aria-label="Other consignments"><h2>Other consignments ({data.other.length})</h2><p className="sub">For orders that are closed, or that Flow is not showing here.</p><div className="mk-other">{data.other.map((m) => <button key={m.movement_code} type="button" className="rdy-order" onClick={() => navigate('producers/movement/' + m.movement_code)}><span className="mono">{m.movement_code}</span><span><b>{m.producer_name}</b><small>{plural(m.units_sent, 'item')}{m.order_refs?.length ? `, order ${m.order_refs.slice(0, 3).join(', ')}` : ''}</small></span><b>{m.status === 'draft' ? 'Never sent' : AT_WORDS[whereIs(true, m)]}</b></button>)}</div></section>}
        {data.quiet.length > 0 && <p className="sub">Nothing with {data.quiet.slice(0, 5).map((p, i) => <span key={p.id}>{i ? ', ' : ''}<a href={'#/producers/' + p.id}>{p.name}</a></span>)}{data.quiet.length > 5 ? ` or ${data.quiet.length - 5} others` : ''}.</p>}</>}
      {make && <CreateMovementDialog presetOrders={make.orders} presetProducer={make.producer} onClose={() => { setMake(null); void moves.refresh(); }} />}{step && <StepDialog code={step.code} step={step.step} onClose={() => { setStep(null); void moves.refresh(); }} />}
    </div>
  );
}

function Bar({ o, c, now, label, main, go }: { o: One; c: Chart; now: number; label: string; main: boolean; go: () => void }) {
  const due = o.due ? new Date(o.due.slice(0, 10) + 'T12:00:00').getTime() : null, early = !gone(o.at), late = early && o.by != null && o.by < now - 86_400_000, words = early && o.by != null ? `${late ? 'Should have left' : 'Leave by'} ${shortDay(o.by)}` : AT_WORDS[o.at], x = o.by == null ? 0 : c.at(o.by), w = due == null ? 100 : Math.max(6, c.at(due) - x), g = o.r.garments[0];
  return (
    <div className="mk-dr" data-testid={`dec-${o.ref}`}><button type="button" className="mk-dn" onClick={() => navigate('orders/' + o.ref)}><Garment shape={g?.shape ?? 'box'} colour={g?.colour ?? ''} height={40} /><span><b>{o.ref}</b><small>{plural(o.units, 'item')}{due != null ? `, due ${shortDay(due)}` : ''}</small><em className={late ? 'bad' : ''}>{words}</em></span></button>
      <div className="mk-db"><span className={`${TONE[o.at]}${late ? ' late' : ''}`} style={{ left: `${x}%`, width: `${Math.min(w, 100 - x)}%` }} title={`${words}. ${AT_WORDS[o.at]}`}><b>{words}</b>{due != null && <b>Due {shortDay(due)}</b>}</span></div>
      <Button variant={main ? 'primary' : undefined} onClick={go}>{label}</Button></div>
  );
}
