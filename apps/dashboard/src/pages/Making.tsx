import { useEffect, useMemo, useState } from 'react';
import { Button, ErrorState, Skeleton } from '../ui/primitives';
import { useToast } from '../ui/overlay';
import { refreshAll } from '../data/store';
import { useCtx } from '../data/context';
import { FocusBar } from '../components/FocusBar';
import { ScopeBanner } from '../components/ScopeBanner';
import { Garment } from '../components/catalogue/Garment';
import { trained, useCrewOn, WhoDialog } from '../components/making/WhoDialog';
import { jobWords, useMaking, type Making } from '../components/making/useMaking';
import { supabase } from '../lib/api';
import { METHOD_LABEL, plural } from '../lib/domain';
import { dueWords } from '../lib/gettingReady';
import { andList, canGoOn, endOf, hhmm, lanesOf, lasts, madeWords, minutesOn, moveJob, planFor, pressAhead, refs, sameLanes, type Job, type Lanes, type MakeMachine } from '../lib/making';
import { useRunner } from '../shell/useRunner';
import { WORKFLOWS } from '../lib/workflows';
import { navigate, type Route } from '../router';
import { ProductionPage } from './Production';

// Making today: what each machine does, in order, and when everything is finished. The board, the schedule and the machines stay one click away.
export function MakingPage({ route }: { route: Route }) { return route.path[1] === 'list' || route.query.has('view') ? <ProductionPage route={route} /> : <Today />; }

type Row = Making['board']['rows'][number];
const ref = (r: Row) => r.o.order_ref.replace('#', '');
const items = (r: Row) => `${plural(r.o.total_units, 'item')}${r.garments[0] ? `, ${r.garments[0].name}${r.garments.length > 1 ? ' and more' : ''}` : ''}`;
const firstName = (n: string) => n.split(' ')[0];

function Today() {
  const m = useMaking(), { role } = useCtx(), toast = useToast(), crew = useCrewOn(), runner = useRunner(), sched = WORKFLOWS.find((w) => w.id === 'scheduler')!, plan = ['admin', 'manager', 'production'].includes(role ?? '');
  const saved = useMemo(() => lanesOf(m.jobs, m.machines), [m.jobs, m.machines]), [mine, setMine] = useState<Lanes | null>(null), [sel, setSel] = useState<string | null>(null), [who, setWho] = useState<MakeMachine | null>(null), [busy, setBusy] = useState(false), [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const all = Object.values(saved).flat().sort().join(); useEffect(() => { setMine((x) => (x && Object.values(x).flat().sort().join() === all ? x : null)); }, [all]);   // the jobs themselves changed: start again from what is saved
  const L = mine ?? saved, changed = !!mine && !sameLanes(mine, saved), jobs = m.jobs, job = sel ? m.by.get(sel) ?? null : null, lone = m.jobs.filter((j) => !j.machine || !(j.machine in L));
  const ends = (x: Lanes) => m.machines.filter((k) => x[k.id]?.length).map((k) => endOf(x[k.id], m.by, k, m.start, now)), end = Math.max(m.start, ...ends(L)), mins = (k: MakeMachine, l = L) => (l[k.id] ?? []).reduce((a, key) => { const j = m.by.get(key); return a + (j ? minutesOn(j, k) : 0); }, 0);
  const scale = Math.max(60, Math.ceil(Math.max(0, ...m.machines.map((k) => mins(k))) / 60) * 60), allMade = jobs.length > 0 && jobs.every((j) => j.done), later = m.day !== m.today, on = later ? ` on ${dueWords(m.day).text}` : '';
  const straight = m.board.rows.filter((r) => r.o.decoration_methods.length === 0 && r.steps[0].state === 'done' && r.lane !== 'held' && r.facts.scope !== 'third_party' && r.o.order_status !== 'dispatched'), stuck = m.board.rows.filter((r) => r.lane === 'print').sort((a, b) => (a.o.due_date ?? '9').localeCompare(b.o.due_date ?? '9'));
  const ahead = pressAhead(m.board.rows.filter((r) => r.facts.scope !== 'third_party' && !['made', 'held'].includes(r.lane) && ['red', 'amber', 'green'].includes(r.facts.prep?.prints ?? 'none')).map((r) => ({ due: r.o.due_date, prints: r.facts.prep?.prints_units ?? 0 }))), prints = ahead.reduce((a, d) => a + d.prints, 0), most = Math.max(1, ...ahead.map((d) => d.prints)), presses = m.machines.filter((k) => k.method_code === 'dtf').length;
  async function save() {
    setBusy(true); const { data, error } = await supabase.rpc('make_plan_save', { p_day: m.day, p_lanes: planFor(L, m.by) }); setBusy(false); const r = (data ?? {}) as { ok?: boolean; error?: string };
    if (error || !r.ok) { toast.push({ tone: 'bad', title: 'The plan was not saved', body: error?.message ?? r.error }); return; }
    toast.push({ tone: 'good', title: 'Plan set', body: 'My machine now shows each machine its own jobs.' }); setMine(null); setSel(null); void refreshAll();
  }
  function move(j: Job, to: MakeMachine) { setMine(moveJob(L, j.key, to.id)); setSel(null); }
  if (m.error) return <ErrorState message={m.error} onRetry={() => void refreshAll()} />;
  const hero = m.loading ? null : jobs.length === 0 ? (m.inhouse.loaded && !m.inhouse.master ? { c: 'mid', t: 'In-house production is switched off', s: 'So Flow is not planning any jobs for our own machines. When it is switched on, the day’s jobs show here with a plan to agree. Orders that need nothing made are still listed below.', b: 'Open Control', go: () => navigate('control') } : { c: 'mid', t: 'Nothing is planned for today', s: 'No job has a place on a machine yet. An order gets one once its stock is in and production has been planned.', b: 'See what can be made', go: () => navigate('preprod') })
    : allMade ? { c: 'done', t: 'Everything is made', s: 'The orders are waiting to be packed.', b: 'Go to Pack and send', go: () => navigate('dispatch') }
      : changed ? { c: '', t: `Your plan finishes at ${hhmm(end)}${on}`, s: `The saved one finishes at ${hhmm(Math.max(m.start, ...ends(saved)))}. Nothing changes on the floor until you save it.`, b: busy ? 'Saving…' : 'Use this plan', go: () => void save() }
        : m.plan ? { c: 'done', t: `The plan is set. Everything is done by ${hhmm(end)}${on}`, s: `${andList([...new Set(jobs.filter((j) => !j.done).flatMap((j) => j.steps.map((s) => s.operator_name)).filter((x): x is string => !!x))].map(firstName)) || 'Nobody'} ${jobs.some((j) => j.steps.some((s) => s.operator_name)) ? 'can follow it on My machine.' : 'is on these jobs yet. Tap a name below to choose.'}`, b: 'See a machine', go: () => navigate('floor') }
          : { c: '', t: `Finish everything by ${hhmm(end)}${on}`, s: `${later ? 'Nothing is planned for today, so this is the next day with jobs. ' : ''}This is the order Flow worked out from the due dates. Move a job if you want it on another machine, then use the plan.`, b: busy ? 'Saving…' : 'Use this plan', go: () => void save() };
  const saves = hero?.b === 'Use this plan' || hero?.b === 'Saving…';
  return (
    <div className="rdy mk">
      <div className="page-head"><div><h1>Making today</h1><p className="rdy-brief" role="status">{m.loading ? 'Working out the day…' : jobs.length ? madeWords(jobs) : 'No jobs on our machines.'}</p></div>
        <div className="row wrap"><Button onClick={() => navigate('production/list')}>See the full board</Button>{m.inhouse.master && <Button disabled={!runner.can(sched) || !!runner.running} onClick={() => void runner.run(sched)}>{runner.running === sched.id ? 'Planning…' : 'Plan again'}</Button>}</div></div>
      {jobs.length > 0 && <ScopeBanner />}<FocusBar focus={m.board.focus} hidden={[{ n: m.board.hidden, noun: 'order' }]} />
      {!hero ? <Skeleton h={130} r={16} /> : <section className={`rdy-hero ${hero.c}`} aria-label="Do this first"><div><h2>{hero.t}</h2><p>{hero.s}</p></div>
        {saves && changed && <Button className="btn line" onClick={() => { setMine(null); setSel(null); }}>Put it back</Button>}{saves && !plan ? <p>A manager or planner sets the plan.</p> : <Button className="btn white" disabled={busy} onClick={hero.go}>{hero.b}</Button>}</section>}
      {!m.loading && jobs.length > 0 && <section className="panel rdy-panel mk-machines" aria-label="Machines">
        <div><h2>Machines</h2><p className="sub">{job ? (m.machines.some((k) => canGoOn(job, k) && !L[k.id]?.includes(job.key)) ? 'Choose a machine for this job. The time changes with the machine.' : job.started ? 'This job has been started, so it stays where it is.' : 'No other machine can do this job.') : plan ? 'Tap a job to move it. Times leave out changing threads.' : 'Times leave out changing threads.'}</p></div>
        <div className="mk-lane mk-ticks" aria-hidden="true"><span className="mk-name" /><div>{[0, 1, 2, 3, 4].map((i) => <span key={i}>{hhmm(m.start + (scale / 4) * i * 60_000)}</span>)}</div><span className="mk-end" /></div>
        {m.machines.map((k) => <Lane key={k.id} m={m} k={k} jobs={(L[k.id] ?? []).map((x) => m.by.get(x)).filter((j): j is Job => !!j)} scale={scale} sel={sel} pick={(key) => setSel(sel === key ? null : key)} set={!!m.plan && !changed} crew={crew} job={job} can={plan} move={move} who={() => setWho(k)} end={endOf(L[k.id] ?? [], m.by, k, m.start, now)} />)}
        {job && <Picked m={m} job={job} close={() => setSel(null)} />}
        {lone.length > 0 && <p className="warn">{plural(lone.length, 'job')} {lone.length === 1 ? 'has' : 'have'} no machine yet: {lone.flatMap(refs).slice(0, 6).join(', ')}. Plan again to give {lone.length === 1 ? 'it' : 'them'} one.</p>}
      </section>}
      {!m.board.loading && <div className="mk-three">
        <Side title="Nothing to make" sub={straight.length ? 'Plain stock that is already here.' : 'No plain orders are waiting.'} rows={straight} go={(r) => (r.o.order_status === 'ready_for_dispatch' ? navigate('dispatch/' + ref(r)) : navigate('orders/' + ref(r)))} note={(r) => (r.o.order_status === 'ready_for_dispatch' ? 'Pack' : 'Not marked ready')} />
        <Side title="Can’t start yet" tone="warn" sub={stuck.length ? 'Stock is here, prints are not.' : 'No order is waiting only for prints.'} rows={stuck} go={(r) => navigate('orders/' + ref(r))} note={(r) => { const d = dueWords(r.o.due_date); return d.late ? 'Late' : d.text; }} />
        {prints > 0 && <section className="panel rdy-panel mk-side" aria-label="Coming up on the presses"><div><h2>About {plural(Math.max(1, Math.round(prints / 60)), 'hour')} of pressing is coming</h2><p className="sub">{prints.toLocaleString('en-GB')} {prints === 1 ? 'garment' : 'garments'} on open orders to press, at a minute each{presses > 1 ? `, across ${presses} presses` : ''}.</p></div>
          {ahead.slice(0, 6).map((d) => { const w = dueWords(d.day || null); return <div key={d.day} className="mk-bar"><span className={w.late ? 'bad' : ''}>{d.day ? `${w.late ? 'Late' : 'Due'} ${w.text}` : 'No date'}</span><i aria-hidden="true"><i style={{ width: `${(d.prints / most) * 100}%` }} /></i><span>{d.prints < 60 ? `${d.prints} min` : `${(d.prints / 60).toFixed(1)} h`}</span></div>; })}{ahead.length > 6 && <p className="sub">And {ahead.length - 6} later dates.</p>}</section>}</div>}
      {who && <WhoDialog machine={who} jobs={(saved[who.id] ?? []).map((x) => m.by.get(x)).filter((j): j is Job => !!j)} day={m.day} onClose={() => setWho(null)} />}
    </div>
  );
}

function Lane({ m, k, jobs, scale, sel, pick, set, crew, job, can, move, who, end }: { m: Making; k: MakeMachine; jobs: Job[]; scale: number; sel: string | null; pick: (key: string) => void; set: boolean; crew: ReturnType<typeof useCrewOn>; job: Job | null; can: boolean; move: (j: Job, to: MakeMachine) => void; who: () => void; end: number }) {
  const on = [...new Set(jobs.filter((j) => !j.done).flatMap((j) => j.steps.map((s) => s.operator_id)).filter((x): x is string => !!x))], one = crew.workers.find((w) => w.id === on[0]), here = !!job && can && !jobs.some((j) => j.key === job.key) && canGoOn(job, k), down = !['operational', 'limited'].includes(k.status);
  const name = on.length === 0 ? 'Choose who' : on.length > 1 ? `${on.length} people` : `${firstName(one?.name ?? 'Someone')}${one && trained(crew.skills, one.id, k.method_code) !== 'yes' ? ', not trained' : ''}`;
  return (
    <div className="mk-lane" data-testid={`lane-${k.code}`}><div className="mk-name"><b>{k.name}</b>{jobs.some((j) => !j.started) && <button type="button" className={on.length === 0 || name.endsWith('not trained') ? 'warn' : ''} disabled={!can} aria-label={`${name} on the ${k.name}. Change person`} onClick={who}>{name}</button>}</div>
      <div className={`mk-row${here ? ' here' : ''}`}>{jobs.map((j) => { const min = minutesOn(j, k), w = (min / scale) * 100, big = w > 28, look = m.look.get(j.key), g = look?.garments[0], words = jobWords(j, look); return (
        <button key={j.key} type="button" className={`mk-block${j.done ? ' made' : set || j.started ? ' set' : ''}${sel === j.key ? ' on' : ''}${j.blocked ? ' held' : ''}`} style={{ flexBasis: `${w}%` }} aria-pressed={sel === j.key} aria-label={`${words}, order ${andList(refs(j))}, ${j.done ? 'made' : lasts(min)}`} onClick={() => pick(j.key)}><Garment shape={g?.shape ?? 'box'} colour={g?.colour ?? ''} height={38} />{big ? <span><b>{words}</b><small>{j.done ? 'Made' : j.blocked ? 'Held up' : j.made ? `${j.made} made` : lasts(min)}</small></span> : <b>{j.n}</b>}</button>); })}
        {jobs.length === 0 && <span className="sub">{down ? 'Out of use' : k.method_code === 'dtf' ? 'No prints ready to press' : 'Free'}</span>}</div>
      <div className="mk-end">{here ? <Button variant="primary" onClick={() => move(job, k)}>Move, {lasts(minutesOn(job, k))}</Button> : jobs.length > 0 && <span className="sub">{jobs.every((j) => j.done) ? 'All made' : `Done ${hhmm(end)}`}</span>}</div></div>
  );
}

function Picked({ m, job, close }: { m: Making; job: Job; close: () => void }) {
  const look = m.look.get(job.key), g = look?.garments[0], can = m.machines.filter((k) => k.method_code === job.method && k.is_active), d = dueWords(job.due);
  return (
    <div className="mk-job" aria-live="polite" aria-label="Chosen job"><Garment shape={g?.shape ?? 'box'} colour={g?.colour ?? ''} height={64} />
      <div><h3>{jobWords(job, look)}</h3><p>{job.steps.length > 1 ? `${job.steps.length} orders: ` : 'Order '}{andList(refs(job))}, {d.late ? `was due ${d.text}` : job.due ? `due ${d.text}` : 'no due date'}. {job.steps.length > 1 ? 'Same customer, same logo, so they run together.' : METHOD_LABEL[job.method] ?? job.method}{job.blocked ? ` Held up: ${job.blocked}` : ''}</p></div>
      {can.length > 0 && job.method === 'embroidery' && job.stitches != null && can.map((k) => <div key={k.id}><span>On the {k.name}</span><b className={minutesOn(job, k) > 60 ? 'warn' : ''}>{lasts(minutesOn(job, k))}</b></div>)}
      <Button onClick={() => navigate('orders/' + refs(job)[0])}>Open the order</Button><Button variant="ghost" onClick={close}>Close</Button></div>
  );
}

function Side({ title, sub, rows, go, note, tone = '' }: { title: string; sub: string; rows: Row[]; go: (r: Row) => void; note: (r: Row) => string; tone?: string }) {
  const [all, setAll] = useState(false), show = all ? rows : rows.slice(0, 4);
  return (
    <section className="panel rdy-panel mk-side" aria-label={title}><div><h2 className={rows.length ? tone : ''}>{title}{rows.length ? ` (${rows.length})` : ''}</h2><p className="sub">{sub}</p></div>
      {show.map((r) => <button key={r.o.id} type="button" className="rdy-order" onClick={() => go(r)}><Garment shape={r.garments[0]?.shape ?? 'box'} colour={r.garments[0]?.colour ?? ''} height={46} /><span><b>{ref(r)}</b><small>{items(r)}</small></span><b className={note(r) === 'Late' ? 'bad' : ''}>{note(r)}</b></button>)}
      {rows.length > show.length && <Button onClick={() => setAll(true)}>Show all {rows.length}</Button>}</section>
  );
}
