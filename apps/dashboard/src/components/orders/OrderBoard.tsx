import { useMemo } from 'react';
import { Button, EmptyState, ErrorState, Skeleton } from '../../ui/primitives';
import { Icon } from '../../ui/Icon';
import { Odometer } from '../../ui/motion';
import type { BulkAction } from '../../ui/DataTable';
import { METHOD_LABEL, plural } from '../../lib/domain';
import { dueWords, searchOrder, STATE_WORDS, STEPS, weeksOf, type Garments, type Step } from '../../lib/orderBoard';
import { GarmentLogo } from './GarmentLogo';
import { refOf, useAct, type BoardRow } from './useBoard';

export type Show = '' | 'late' | 'you' | 'wait' | 'go';
export interface Hit { r: BoardRow; garment: Garments | null }
const urgent = (a: BoardRow, b: BoardRow) => Number(b.o.is_overdue) - Number(a.o.is_overdue) || (a.o.due_date ?? '9').localeCompare(b.o.due_date ?? '9') || b.o.priority - a.o.priority || a.o.order_ref.localeCompare(b.o.order_ref);
const inShow = (r: BoardRow, s: Show) => s === '' || (s === 'late' ? r.o.is_overdue : r.next.bucket === s);
export const findOrders = (rows: readonly BoardRow[], q: string, show: Show): Hit[] => rows.filter((r) => inShow(r, show)).map((r) => ({ r, ...searchOrder(q, r.head, r.garments) })).filter((x) => x.hit).sort((a, b) => urgent(a.r, b.r));

export function Track({ steps }: { steps: readonly Step[] }) {
  return <ol className="ord-track" aria-label="Progress">{steps.map((s, i) => <li key={s.id} className={'ord-' + s.state} title={s.sub ? `${s.title}: ${s.sub}` : s.title}><i aria-hidden="true" />{STEPS[i].label}<span className="sr-only">: {STATE_WORDS[s.state]}</span></li>)}</ol>;
}

const TILES: [Show, string, string, string][] = [['late', 'Late', 'Past their due date', 'critical'], ['you', 'Need you', 'Someone has to do something', 'high'], ['wait', 'Waiting', 'On a delivery, print or maker', 'low'], ['go', 'Ready to go', 'Make it or send it', 'good']];

export function OrderBoard({ rows, hits, loading, error, onRetry, calendar, q, setQ, show, setShow, count, setCount, picked, setPicked, bulk, open, first }: {
  rows: readonly BoardRow[]; hits: readonly Hit[]; loading: boolean; error: string | null; onRetry: () => void; calendar: boolean; q: string; setQ: (q: string) => void; show: Show; setShow: (s: Show) => void; count: number; setCount: (n: number) => void;
  picked: ReadonlySet<string>; setPicked: (s: ReadonlySet<string>) => void; bulk: BulkAction<BoardRow>[]; open: (ref: string) => void; first: string;
}) {
  const act = useAct(open); const chosen = rows.filter((r) => picked.has(r.o.id));
  const toggle = (id: string) => { const n = new Set(picked); if (!n.delete(id)) n.add(id); setPicked(n); };
  if (error && rows.length === 0) return <ErrorState message={error} onRetry={onRetry} />;
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="cat-kpis">{TILES.map(([id, label, sub, tone]) => { const n = rows.filter((r) => inShow(r, id)).length; return <button key={id} className={`kpi ${tone} ${n === 0 ? 'zero' : ''}`} aria-pressed={show === id} onClick={() => setShow(show === id ? '' : id)}><span className="kpi-label">{label}</span><span className="kpi-value"><Odometer value={loading ? 0 : n} /></span><span className="kpi-sub">{sub}</span></button>; })}</div>
      <label className="cat-search"><Icon name="search" size={20} /><input type="search" aria-label="Search orders" placeholder="Try navy polo, a style code, a customer or an order number" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      {chosen.length > 0 && <section className="panel ord-picked" aria-label="Picked orders"><b className="grow">{plural(chosen.length, 'order')} picked</b>{bulk.filter((b) => b.run).map((b) => <Button key={b.id} size="sm" variant={b.id === first ? 'primary' : ''} icon={b.icon} onClick={() => b.run?.(chosen)}>{b.label}</Button>)}<Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>Clear</Button></section>}
      {loading ? <div className="ord-grid" role="status" aria-label="Loading">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={250} r={14} />)}</div>
        : hits.length === 0 ? <EmptyState icon="search" title={rows.length === 0 ? 'No open orders here' : 'No orders match'} action={rows.length > 0 && <Button onClick={() => { setQ(''); setShow(''); }}>Show every order</Button>}>{rows.length === 0 ? 'New orders come in from DecoNetwork every hour.' : 'Try fewer words, or clear the filters.'}</EmptyState>
          : calendar ? <Calendar hits={hits} open={open} />
            : <><div className="ord-grid">{hits.slice(0, count).map(({ r, garment }) => <Card key={r.o.id} r={r} hit={garment} act={act} open={open} picked={picked.has(r.o.id)} toggle={() => toggle(r.o.id)} />)}</div>
              {hits.length > count && <div style={{ textAlign: 'center' }}><Button onClick={() => setCount(count + 48)}>Show more ({hits.length - count} left)</Button></div>}</>}
    </div>
  );
}

function Card({ r, hit, act, open, picked, toggle }: { r: BoardRow; hit: Garments | null; act: ReturnType<typeof useAct>; open: (ref: string) => void; picked: boolean; toggle: () => void }) {
  const { o, next } = r, g = hit ?? r.garments[0], go = () => open(refOf(o)), n = r.garments.length, methods = o.decoration_methods.map((m) => METHOD_LABEL[m] ?? m).join(' and ') || 'no decoration';
  return (
    <article className={`ord-card ${o.is_overdue ? 'late' : ''}`} aria-label={`Order ${o.order_ref}`}>
      <div className="ord-top">
        <button className="cat-stage" tabIndex={-1} aria-hidden="true" onClick={go}><GarmentLogo garment={g} logo={r.logo} height={104} /></button>
        <div className="ord-info">
          <div className="row"><span className="mono dim grow">{o.order_ref}{o.is_vip ? ' · VIP' : ''}</span><label className="ord-tick"><input type="checkbox" aria-label={`Pick order ${o.order_ref}`} checked={picked} onChange={toggle} /></label></div>
          <button className="cat-name" onClick={go}>{o.customer_name ?? 'No customer'}</button>
          <span>{g ? [g.name, g.colour].filter(Boolean).join(', ') : 'No items yet'}</span>
          <span className="muted">{plural(o.total_units, 'item')}{n > 1 ? ` across ${n} products` : ''}, {methods}</span>
          <span className={`ord-due ${o.is_overdue ? 'bad' : o.is_due_today ? 'warn' : ''}`}>{dueWords(o)}</span>
        </div>
      </div>
      <Track steps={r.steps} />
      <div className="ord-foot">
        <div className="grow"><span className={'ord-say ' + next.bucket}>{next.title}</span><span className="muted">{next.sub}{next.others > 0 ? `${next.sub ? '. ' : ''}${plural(next.others, 'other job')} too` : ''}</span></div>
        <Button variant={next.bucket === 'wait' ? '' : 'primary'} aria-label={`${act.label(next.act)}, order ${o.order_ref}`} onClick={() => act.run(r, next.act)}>{act.label(next.act)}</Button>
      </div>
    </article>
  );
}

function Calendar({ hits, open }: { hits: readonly Hit[]; open: (ref: string) => void }) {
  const { weeks, later, undated } = useMemo(() => weeksOf(hits.map((h) => ({ due_date: h.r.due_date, r: h.r })), new Date()), [hits]);
  const chip = ({ r }: { r: BoardRow }) => <button key={r.o.id} className={`ord-chip ${r.o.is_overdue ? 'late' : ''}`} aria-label={`Order ${r.o.order_ref}, ${r.o.customer_name ?? 'no customer'}, ${dueWords(r.o)}, ${r.next.title}`} onClick={() => open(refOf(r.o))}><b>{r.o.customer_name ?? r.o.order_ref}</b><span className={'ord-say ' + r.next.bucket}>{r.next.title}</span></button>;
  const units = (rows: { r: BoardRow }[]) => rows.reduce((n, x) => n + x.r.o.total_units, 0);
  return (
    <section className="panel ord-cal" aria-label="Orders by due date">
      {weeks.map((w, i) => <div key={w.label}><h3>{w.label} <span className="muted">{w.count === 0 ? 'nothing due' : plural(w.count, 'order')}{i === 0 && hits.some((h) => h.r.o.is_overdue) ? ', late ones shown under today' : ''}</span></h3>
        <div className={`ord-week ${w.count === 0 ? 'empty' : ''}`} style={{ '--days': w.days.length } as React.CSSProperties}>{w.days.map((d) => <div key={d.iso} className={`ord-day ${d.today ? 'today' : ''} ${d.rows.length === 0 ? 'none' : ''}`}><div className="row"><b className="grow">{d.today ? 'Today' : d.label}</b>{d.rows.length > 0 && <span className="dim num">{plural(units(d.rows), 'item')}</span>}</div>{d.rows.map(chip)}</div>)}</div></div>)}
      {later.length > 0 && <div><h3>Later <span className="muted">{plural(later.length, 'order')}</span></h3><div className="ord-loose">{later.map(chip)}</div></div>}
      {undated.length > 0 && <div><h3>No due date <span className="muted">{plural(undated.length, 'order')}</span></h3><div className="ord-loose">{undated.map(chip)}</div></div>}
      <p className="dim">Due dates come from DecoNetwork, so they are changed there.</p>
    </section>
  );
}
