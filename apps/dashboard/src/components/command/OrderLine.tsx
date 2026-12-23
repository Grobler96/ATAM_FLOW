import { useMemo, useState } from 'react';
import { Button } from '../../ui/primitives';
import { Garment } from '../catalogue/Garment';
import { plural } from '../../lib/domain';
import { dueWords, STEPS, type StepId } from '../../lib/orderBoard';
import { jobOf, lineUp, type Job } from '../../lib/commandCentre';
import { refOf, useAct, type BoardRow } from '../orders/useBoard';

const FEW = 8;
const sooner = (a: BoardRow, b: BoardRow) => Number(b.o.is_overdue) - Number(a.o.is_overdue) || (a.o.due_date ?? '9').localeCompare(b.o.due_date ?? '9') || a.o.order_ref.localeCompare(b.o.order_ref);
const tone = (r: BoardRow) => (r.next.bucket === 'you' && jobOf(r) === null && r.next.act !== 'pen' ? 'held' : r.next.bucket);
const groups = (rows: readonly BoardRow[]) => { const m = new Map<string, BoardRow[]>(); for (const r of rows) m.set(r.next.title, [...(m.get(r.next.title) ?? []), r]); return [...m.entries()].sort((a, b) => b[1].length - a[1].length); };
const low = (s: string) => s[0].toLowerCase() + s.slice(1);

// Every open order as one garment, standing at the step it has got to. They glide along as orders move on.
export function OrderLine({ rows, jobs, run, day, at, setAt, sentToday, open }: { rows: readonly BoardRow[]; jobs: readonly Job[]; run: (j: Job) => void; day: string | null; at: StepId | null; setAt: (s: StepId | null) => void; sentToday: number; open: (ref: string) => void }) {
  const [picked, setPicked] = useState<string | null>(null), [all, setAll] = useState<string | null>(null); const act = useAct(open);
  const by = useMemo(() => STEPS.map((s) => rows.filter((r) => r.next.at === s.id).sort(sooner)), [rows]), line = useMemo(() => lineUp(by.map((b) => b.length)), [by]);
  // Kept in one fixed order, so each garment stays the same element and slides to its new place.
  const spots = useMemo(() => by.flatMap((b, s) => b.map((r, i) => ({ r, ...line.spot(s, i) }))).sort((a, b) => a.r.o.id.localeCompare(b.r.o.id)), [by, line]);
  const big = by.reduce((b, l, i) => (l.length > by[b].length ? i : b), 0), one = rows.find((r) => r.o.id === picked), here = at ? by[STEPS.findIndex((s) => s.id === at)] : null;
  const pick = (id: string) => { setAt(null); setPicked(picked === id ? null : id); };
  return (
    <section className="panel cc-line" aria-label="Every open order" id="cc-line">
      <div className="cc-line-head"><h2>{by[big].length} of {plural(rows.length, 'order')} {by[big].length === 1 ? 'is' : 'are'} at {STEPS[big].label}{sentToday > 0 && `, ${sentToday} sent today`}</h2>
        <p>One garment is one order. <b className="bad">Red</b> is late, <b className="warn">orange</b> needs someone, <b className="wait">blue</b> is waiting, <b className="good">green</b> can go.</p></div>
      <div className="cc-scroll"><div className="cc-floor">
        <div className="cc-pile" style={{ height: line.height }}>{spots.map(({ r, x, y }) => { const g = r.garments[0], say = `${r.o.order_ref} ${r.o.customer_name ?? ''}, ${low(dueWords(r.o))}: ${low(r.next.title)}`;
          return <button key={r.o.id} tabIndex={-1} className={`cc-g ${tone(r)} ${r.o.is_overdue ? 'late' : ''} ${day && r.o.due_date?.slice(0, 10) !== day ? 'dim-out' : ''} ${picked === r.o.id ? 'on' : ''}`} style={{ left: x + '%', top: y }} title={say} aria-label={say} onClick={() => pick(r.o.id)}><Garment shape={g?.shape ?? 'box'} colour={g?.colour ?? ''} height={35} /><i /></button>; })}</div>
        <div className="cc-stations">{STEPS.map((s, i) => <div key={s.id} style={{ flexBasis: line.stations[i].w + '%' }}><button className={`cc-station ${i === big && by[i].length ? 'big' : by[i].length ? 'some' : ''}`} aria-pressed={at === s.id} onClick={() => { setPicked(null); setAll(null); setAt(at === s.id ? null : s.id); }}>
          <span><b className="num">{by[i].length}</b> {s.label}</span><small>{by[i].length === 0 ? 'Nothing here' : groups(by[i]).slice(0, i === big ? 4 : 2).map(([t, l]) => `${l.length} ${low(t)}`).join(', ')}</small></button></div>)}</div>
      </div></div>
      {one && <div className="cc-peek" role="status"><Garment shape={one.garments[0]?.shape ?? 'box'} colour={one.garments[0]?.colour ?? ''} height={46} />
        <span className="grow"><b>{one.o.customer_name ?? 'No customer'}</b><span className="muted">{one.o.order_ref}, {plural(one.o.total_units, 'item')}, {low(dueWords(one.o))}. {one.next.title}{one.next.sub && `: ${low(one.next.sub)}`}</span></span>
        {!act.opensOrder(one.next.act) && <Button variant="primary" onClick={() => act.run(one, one.next.act)}>{act.label(one.next.act)}</Button>}<Button onClick={() => open(refOf(one.o))}>Open order</Button><Button variant="ghost" onClick={() => setPicked(null)}>Close</Button></div>}
      {here && <div className="cc-open">{here.length === 0 && <p className="muted">No order is waiting at {STEPS.find((s) => s.id === at)?.label}.</p>}
        {groups(here).map(([title, l]) => { const id = jobOf(l[0]), job = jobs.find((j) => j.id === id && j.go !== 'look'), many = all === title; return (
          <div key={title}><div className="cc-open-head"><h3 className={`cc-say ${tone(l[0])}`}>{title}: {plural(l.length, 'order')}</h3>{job && <Button variant="primary" onClick={() => run(job)}>{job.button}</Button>}</div>
            <div className="cc-tiles">{(many ? l : l.slice(0, FEW)).map((r) => <button key={r.o.id} className={r.o.is_overdue ? 'late' : ''} onClick={() => open(refOf(r.o))}><Garment shape={r.garments[0]?.shape ?? 'box'} colour={r.garments[0]?.colour ?? ''} height={35} /><span><b>{r.o.customer_name ?? r.o.order_ref}</b><small className={r.o.is_overdue ? 'bad' : ''}>{r.o.order_ref}, {low(dueWords(r.o))}</small></span></button>)}</div>
            {l.length > FEW && <Button onClick={() => setAll(many ? null : title)}>{many ? 'Show fewer' : `Show all ${l.length}`}</Button>}</div>); })}</div>}
    </section>
  );
}
