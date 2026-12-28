import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, ErrorState, Skeleton } from '../ui/primitives';
import { useView } from '../data/store';
import { useCtx } from '../data/context';
import { useRpcList } from '../data/useRpcList';
import { supabase } from '../lib/api';
import { href, navigate, type Route } from '../router';
import { useInhouseOn } from '../components/ScopeBanner';
import { CrewPage } from './Crew';
import { SkillsPage } from './Skills';
import { OnGarment } from '../components/ready/DesignPic';
import { jobWords } from '../components/making/useMaking';
import { call, each, Face, Hero, Tabs, useRun } from '../components/crew/shared';
import { useLook } from '../components/crew/useLook';
import { awayOn, canDo, first, hours, inOrder, levelOf, levelName, methodName, mostDone, pastWords, tasksFor, whoCan, type Cover, type CrewFacts, type CrewTask } from '../lib/crewBoard';
import { crewAction, loadOptions, localDay, ymd, type Away, type CrewDay, type HistoryRow, type RecOption, type RecPlanRow, type Skill, type Worker } from '../lib/crew';
import { autoSummary, chooseAuto } from '../lib/autoAssign';
import { dueWords } from '../lib/gettingReady';
import { plural } from '../lib/domain';
import type { Job } from '../lib/making';
import type { OrderScopeRow } from '../lib/scope';
import type { ActionResult } from '../types';
import type { QueueRow } from '../data/types';

export const CREW_TABS = [{ to: 'crew', name: 'Who does what' }, { to: 'crew/skills', name: 'Skills and hours' }];
export function CrewHome({ route }: { route: Route }) { return route.path[1] === 'list' ? <CrewPage /> : route.path[1] === 'skills' ? <SkillsPage /> : <Board />; }

export function useCrewFacts() {
  const w = useView<Worker>('ui_operators'), s = useView<Skill>('ui_operator_skills'), a = useView<Away>('ui_operator_absence'), c = useView<Cover>('ui_operator_cover'), h = useRpcList<HistoryRow>('ui_operator_history', {}, [], 0);
  const facts: CrewFacts = useMemo(() => ({ workers: w.rows.filter((x) => x.is_active).sort((x, y) => x.name.localeCompare(y.name)), skills: s.rows, away: a.rows, cover: c.rows, history: h.rows }), [w.rows, s.rows, a.rows, c.rows, h.rows]);
  return { facts, loading: w.loading || s.loading, error: w.error ?? s.error };
}
// The next working days, today first.
const days = (n: number) => { const out: Date[] = [new Date()]; const d = new Date(); while (out.length < n) { d.setDate(d.getDate() + 1); if (d.getDay() % 6) out.push(new Date(d)); } return out.map((x, i) => ({ id: ymd(x), label: i === 0 ? 'Today' : x.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }), at: i === 0 ? 'today' : `on ${x.toLocaleDateString('en-GB', { weekday: 'long' })}` })); };
const assign = (q: QueueRow, op: string | null, rec: string | null, reason = ''): Promise<ActionResult> => crewAction('assign_job', { order_id: q.order_id, method: q.method_code, operator_id: op, recommended_id: rec, reason });
const jobs = (n: number) => (n === 1 ? 'job' : 'jobs');

function Board() {
  const { canAct, role } = useCtx(), may = canAct && role !== 'warehouse', dd = useMemo(() => days(5), []), today = dd[0].id, [day, setDay] = useState(today), at = dd.find((x) => x.id === day)!.at;
  const queue = useView<QueueRow>('ui_production_queue'), { facts, loading, error } = useCrewFacts(), look = useLook(), inhouse = useInhouseOn(), crew = useRpcList<CrewDay>('ui_crew_day', { p_day: day }, [day], 30_000), { run, busy } = useRun(() => void crew.reload());
  const [sel, setSel] = useState<string | null>(null), box = useRef<HTMLElement>(null);
  const tasks = useMemo(() => tasksFor(queue.rows, day, today, look.keyOf), [queue.rows, day, today, look]);
  const free = tasks.filter((t) => !t.operator), can = free.filter((t) => whoCan(facts, t.method, day).length > 0), stuck = free.filter((t) => !can.includes(t)), cur = tasks.find((t) => t.key === sel) ?? null;
  const words = (t: CrewTask) => jobWords({ n: t.units } as Job, { garments: look.garments(t.steps[0].order_id, t.method), designs: [] });
  const pick = (t: CrewTask) => { setSel(sel === t.key ? null : t.key); setTimeout(() => box.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 60); };
  if (error || queue.error) return <ErrorState message={error ?? queue.error ?? ''} onRetry={() => void queue.refresh()} />;

  // Gives out everything that somebody can do. Flow's own suggestion decides who, one day at a time.
  async function giveAll(): Promise<ActionResult> {
    const steps = can.flatMap((t) => t.steps), done: QueueRow[] = [], left: { order_ref: string; why: string }[] = [];
    for (const d of [...new Set(steps.map((s) => localDay(s.planned_start)))].sort()) {
      const { data, error: e } = await supabase.rpc('ui_rec_plan', { p_day: d }); if (e) return { ok: false, error: e.message };
      const c = chooseAuto((data ?? []) as RecPlanRow[], queue.rows); left.push(...c.left);
      for (const p of c.picks) { const q = queue.rows.find((x) => x.step_id === p.step_id)!, r = await assign(q, p.operator_id, p.operator_id); if (r.ok === false) return { ok: false, error: `${done.length ? `${done.length} given out, then ` : ''}${p.order_ref}: ${String(r.error)}` }; done.push(q); }
    }
    return done.length ? { ok: true, done, say: autoSummary(done.length, left).title } : { ok: false, error: left.length ? autoSummary(0, left).body : 'There was nothing Flow could give out.' };
  }
  async function markOff(w: Worker): Promise<ActionResult> {
    const r = await crewAction('worker_absence', { operator_id: w.id, from: day, to: day, reason: 'Off' }); if (r.ok === false) return r;
    const mine = queue.rows.filter((q) => q.operator_id === w.id && ['pending', 'ready'].includes(q.status) && localDay(q.planned_start) === day), back = await each(mine, (q) => assign(q, null, null)); return back.ok === false ? { ok: false, error: `${first(w.name)} is marked off, but not every job could be taken back. ${String(back.error)}` } : { ok: true, mine };
  }
  async function backIn(w: Worker, again: QueueRow[] = []): Promise<ActionResult> {
    const { data } = await supabase.from('ui_operator_absence').select('id, operator_id, from_date, to_date').eq('operator_id', w.id), a = ((data ?? []) as Away[]).find((x) => x.operator_id === w.id && x.from_date === day && x.to_date === day);
    if (!a) return { ok: false, error: `${first(w.name)} is not marked off for just this day.` };
    const r = await crewAction('worker_absence_remove', { id: a.id }); return r.ok === false ? r : each(again, (q) => assign(q, w.id, null));
  }

  const hero = () => {
    if (tasks.length === 0) return inhouse.loaded && !inhouse.master ? <Waiting facts={facts} look={look} day={day} /> : <Hero tone="done" title={`Nothing is planned ${at}`}><p>Jobs show here as soon as they are planned on Making today.</p></Hero>;
    if (can.length) return <Hero title={can.length === 1 ? `Give out the job ${at}` : `Give out all ${can.length} jobs ${at}`} acts={<Button className="btn white" data-testid="give-all" disabled={!may || busy} title={may ? undefined : 'Managers, admins and production planners only'} onClick={() => void run(giveAll, (r) => String(r.say), (r) => () => each(r.done as QueueRow[], (q) => assign(q, null, null)), 'You can change any of them.')}>{busy ? 'Giving out…' : can.length === 1 ? 'Give it out' : 'Give them out'}</Button>}>
      <p>Earliest due date first, to whoever suits it best and still has room.{stuck.length ? ` ${stuck.length} ${jobs(stuck.length)} would be left, because nobody can do ${stuck.length === 1 ? 'it' : 'them'}.` : ''}</p></Hero>;
    if (stuck.length) {
      const m = stuck[0].method, n = stuck.filter((t) => t.method === m).length, trained = facts.workers.filter((w) => (levelOf(facts.skills, w.id, m) ?? 0) > 0), help = mostDone(facts, m, day), what = methodName(m).replace('DTF pressing', 'pressing').replace(/^E/, 'e');
      return <Hero tone="warn" title={trained.length ? `${n} ${what} ${jobs(n)} and nobody free` : `Nobody can do the ${what}`} acts={<>{help && may && <Button className="btn white" disabled={busy} onClick={() => void run(() => call('crew_cover_set', { p_operator: help.id, p_method: m, p_day: day, p_on: true }), `${first(help.name)} can do ${methodName(m)} for this day only`, () => () => call('crew_cover_set', { p_operator: help.id, p_method: m, p_day: day, p_on: false }))}>Let {first(help.name)} cover {at}</Button>}<Button className={`btn ${help && may ? 'line' : 'white'}`} onClick={() => navigate('crew/skills')}>Choose who can do it</Button></>}>
        <p>{trained.length ? `${trained.map((w) => first(w.name)).join(' and ')} ${trained.length === 1 ? 'is the only one' : 'are the only ones'} set up for it, and ${trained.length === 1 ? 'is' : 'are'} off ${at}.` : `${plural(n, 'job')} ${n === 1 ? 'needs' : 'need'} it, and nobody is set up for it.`}{help ? ` ${first(help.name)}: ${pastWords(facts, help.id, m)}.` : ''}</p></Hero>;
    }
    return <Hero tone="done" title="Everyone knows what they are doing"><p>Every job {at} has somebody on it.</p></Hero>;
  };
  return (
    <div className="rdy mk cq">
      <div className="page-head"><div><h1>Crew</h1><p className="rdy-brief" role="status">{loading || queue.loading ? 'Looking at the jobs…' : tasks.length === 0 ? `No in-house jobs ${at}.` : `${plural(tasks.length, 'job')} ${at}. ${free.length ? `${free.length} ${free.length === 1 ? 'has' : 'have'} nobody on ${free.length === 1 ? 'it' : 'them'} yet.` : 'They all have somebody.'}`}</p></div><Button onClick={() => navigate('crew/list')}>Any day, and workers</Button></div>
      <Tabs at="crew" label="Crew" tabs={CREW_TABS} />
      <div className="cq-days" role="group" aria-label="Which day">{dd.map((x) => <Button key={x.id} aria-pressed={x.id === day} onClick={() => { setDay(x.id); setSel(null); }}>{x.label}</Button>)}</div>
      {loading || queue.loading ? <Skeleton h={300} r={16} /> : <>
        {hero()}
        {free.length > 0 && <section className="panel rdy-panel cq-tray" aria-label="Jobs nobody has"><h2>Nobody has these yet</h2><p className="sub">Tap a job to choose who does it.</p><div>{free.map((t) => <Tile key={t.key} t={t} warn={stuck.includes(t) ? `Nobody can do this ${at}` : undefined} />)}</div></section>}
        {cur && <Who key={cur.key} t={cur} />}
        <div className="cq-people">{facts.workers.map((w, i) => <Person key={w.id} w={w} i={i} />)}</div>
        {facts.workers.length === 0 && <p>There are no workers in Flow yet. Add them on <a href={href('crew/list')}>Workers</a>.</p>}</>}
    </div>
  );

  function Tile({ t, warn }: { t: CrewTask; warn?: string }) {
    const o = t.steps[0].order_id, due = dueWords(t.due), g = look.garments(o, t.method)[0], ds = look.designs(o, t.method)[0];
    return <button type="button" className={`rdy-order${sel === t.key ? ' on' : ''}`} aria-pressed={sel === t.key} data-testid={`job-${t.steps[0].order_ref.replace('#', '')}`} onClick={() => pick(t)}><OnGarment design={ds} garment={g} height={58} /><span><b>{words(t)}</b><small className={warn ? 'warn' : ''}>{warn ?? `${t.minutes ? `${hours(t.minutes)}, ` : ''}due ${due.text}${t.running ? ', running now' : ''}`}</small><small>{t.steps.slice(0, 3).map((s) => s.order_ref).join(', ')}{t.steps.length > 3 ? ` and ${t.steps.length - 3} more` : ''}</small></span></button>;
  }

  function Person({ w, i }: { w: Worker; i: number }) {
    const d = crew.rows.find((x) => x.operator_id === w.id), off = awayOn(facts.away, w.id, day), one = off && off.from_date === off.to_date, mine = tasks.filter((t) => t.operator === w.id), cap = d?.capacity ?? 0, had = d?.booked ?? mine.reduce((a, t) => a + t.minutes, 0), pc = cap > 0 ? Math.min(100, (had / cap) * 100) : 0, n = first(w.name);
    const does = inOrder([...facts.skills.filter((s) => s.operator_id === w.id && s.kind === 'method' && s.level > 0).map((s) => s.ref), ...facts.cover.filter((c) => c.operator_id === w.id && c.day === day).map((c) => c.method_code)]).map((m) => methodName(m) + (canDo(facts.skills, facts.cover, w.id, m, day) === 'cover' ? ' (cover)' : ''));
    return (
      <section className={`panel cq-person${off ? ' off' : ''}`} aria-label={w.name}><header><Face name={w.name} i={i} /><div><h2>{n}</h2><p className="sub">{does.join(', ') || 'No skills set'}</p></div>
        {(!off || one) && <Button aria-pressed={!!off} disabled={!may || busy} onClick={() => void (off ? run(() => backIn(w), `${n} is back in`) : run(() => markOff(w), `${n} is off ${at}`, (r) => () => backIn(w, r.mine as QueueRow[]), mine.length ? `${mine.length} ${jobs(mine.length)} went back to be given out.` : undefined))}>{off ? 'Back in' : 'Mark off'}</Button>}</header>
        <div><div className="cq-load" aria-hidden="true"><i className={had > cap ? 'over' : pc > 84 ? 'near' : ''} style={{ width: `${pc}%` }} /></div><p>{off ? `Off ${at}${off.reason && off.reason !== 'Off' ? `: ${off.reason}` : ''}${one ? '' : `, until ${dueWords(off.to_date).text}`}` : cap === 0 && !crew.loading ? `Not working ${at}` : `${had ? hours(had) : 'Nothing'} booked${cap ? `, out of ${hours(cap)}` : ''}`}</p></div>
        {mine.map((t) => <Tile key={t.key} t={t} />)}
        {mine.length === 0 && <p className="sub">{off ? 'Enjoying a day off.' : free.some((t) => canDo(facts.skills, facts.cover, w.id, t.method, day) !== 'no') ? 'Free for a job.' : 'Nothing to do here for them yet.'}</p>}</section>);
  }

  function Who({ t }: { t: CrewTask }) { return <WhoDoes t={t} title={words(t)} at={at} day={day} facts={facts} crew={crew.rows} may={may} box={box} busy={busy} run={run} onClose={() => setSel(null)} pic={<OnGarment design={look.designs(t.steps[0].order_id, t.method)[0]} garment={look.garments(t.steps[0].order_id, t.method)[0]} height={84} />} />; }
}

// Who does one job: everybody is listed, with how they stand with this work and how full their day is. Choosing somebody Flow would not have picked asks why, because it learns from it.
function WhoDoes({ t, title, at, day, facts, crew, may, box, busy, run, onClose, pic }: { t: CrewTask; title: string; at: string; day: string; facts: CrewFacts; crew: CrewDay[]; may: boolean; box: React.RefObject<HTMLElement | null>; busy: boolean; run: ReturnType<typeof useRun>['run']; onClose: () => void; pic: React.ReactNode }) {
  const [want, setWant] = useState<Worker | null>(null), [opts, setOpts] = useState<RecOption[] | null>(null), step = t.steps[0].step_id;
  useEffect(() => { let on = true; void loadOptions(step).then((o) => { if (on) setOpts(o); }, () => { if (on) setOpts([]); }); return () => { on = false; }; }, [step]);
  const best = opts?.find((o) => o.eligible) ?? null, who = facts.workers.find((w) => w.id === t.operator), m = methodName(t.method);
  const give = (w: Worker, why = '') => void run(() => each(t.steps, (q) => assign(q, w.id, best?.operator_id ?? null, why)), `${title} given to ${first(w.name)}`, () => () => each(t.steps, (q) => assign(q, t.operator, null))).then((ok) => ok && onClose());
  const people = [...facts.workers].sort((a, b) => Number(b.id === best?.operator_id) - Number(a.id === best?.operator_id));
  return (
    <section ref={box} className="cq-who" aria-label="Who does this job"><header>{pic}<div><h2>{who ? `${first(who.name)} is doing ${title}` : `Who does ${title}?`}</h2><p>{t.steps.length === 1 ? 'Order' : 'Orders'} {t.steps.map((s) => s.order_ref).join(', ')}. {m}, {t.minutes ? `about ${hours(t.minutes)}` : 'time not known yet'}, due {dueWords(t.due).text}.</p></div><Button onClick={onClose}>Close</Button></header>
      {t.running ? <p>It is being made right now, so it stays with {who ? first(who.name) : 'whoever started it'}.</p> : opts === null ? <Skeleton h={120} r={12} /> : people.map((w) => {
        const o = opts.find((x) => x.operator_id === w.id), off = awayOn(facts.away, w.id, day), able = canDo(facts.skills, facts.cover, w.id, t.method, day), lv = levelOf(facts.skills, w.id, t.method), b = crew.find((x) => x.operator_id === w.id)?.booked ?? 0, n = first(w.name), mine = t.operator === w.id;
        const say = off ? `Off ${at}.` : able === 'no' ? `${lv === 0 ? `Not allowed to do ${m}` : `Not set up for ${m}`}. ${pastWords(facts, w.id, t.method)}.` : `${able === 'cover' ? 'Covering' : lv ? levelName(lv) : 'No skills recorded, trying'} ${able === 'cover' ? '' : 'at '}${m}. ${b ? `${hours(b)} booked already.` : 'Nothing booked yet.'}${o?.warnings.some((x) => /not on shift/i.test(x)) ? ' Not working that day.' : ''}`;
        return <div key={w.id} className="cq-choice"><div><b>{n}{w.id === best?.operator_id ? ' (Flow would pick)' : ''}</b><p>{say}</p></div>
          {mine ? <Button disabled={!may || busy} onClick={() => void run(() => each(t.steps, (q) => assign(q, null, null)), `${title} is back to be given out`, () => () => each(t.steps, (q) => assign(q, w.id, null))).then((ok) => ok && onClose())}>Take it back</Button>
            : off ? <Button disabled>Off</Button> : able === 'no' ? (lv === 0 ? <Button onClick={() => navigate('crew/skills')}>Change skills</Button> : <Button disabled={!may || busy} onClick={() => void run(() => call('crew_cover_set', { p_operator: w.id, p_method: t.method, p_day: day, p_on: true }), `${n} can do ${m} for this day only`, () => () => call('crew_cover_set', { p_operator: w.id, p_method: t.method, p_day: day, p_on: false })).then((ok) => { if (ok) void loadOptions(t.steps[0].step_id).then(setOpts); })}>Let {n} cover {at === 'today' ? 'today' : 'that day'}</Button>)
              : <Button className={w.id === best?.operator_id ? 'btn white' : ''} disabled={!may || busy} onClick={() => (!best || w.id === best.operator_id ? give(w) : setWant(w))}>Give to {n}</Button>}</div>; })}
      {want && best && <div className="cq-why" role="group" aria-label="Why"><b>Why {first(want.name)}, not {first(best.name)}?</b>{['Asked for it', 'Knows the customer', `${first(best.name)} is busy`].map((l) => <Button key={l} disabled={busy} onClick={() => give(want, l)}>{l}</Button>)}</div>}
    </section>);
}

// With in-house production switched off there are no jobs to give out, so this shows the work that is waiting and whether anybody could do it.
function Waiting({ facts, look, day }: { facts: CrewFacts; look: ReturnType<typeof useLook>; day: string }) {
  const scope = useView<OrderScopeRow>('ui_order_scope'), w = useMemo(() => waitingWork(look.orders.rows, scope.rows), [look.orders.rows, scope.rows]), lost = w.find((x) => !facts.workers.some((p) => (levelOf(facts.skills, p.id, x.method) ?? 0) > 0));
  return (<>
    <Hero title="In-house production is switched off" acts={<Button className="btn white" onClick={() => navigate('control')}>Open the switch</Button>}><p>Flow is not planning any in-house jobs, so there is nothing to give out yet. {w.length ? 'This is the work that is waiting, and who could do it.' : ''}{lost ? ` Nobody is set up for ${methodName(lost.method)}.` : ''}</p></Hero>
    {w.length > 0 && <div className="cq-wait" aria-label="Work that is waiting" role="group">{w.map((x) => { const p = whoCan(facts, x.method, day).filter((y) => (levelOf(facts.skills, y.id, x.method) ?? 0) > 0); return <section key={x.method} className="panel rdy-panel" aria-label={methodName(x.method)}><h3>{methodName(x.method)}</h3><p className="dtf-big">{plural(x.orders, 'order')}</p><p className="sub">{plural(x.units, 'item')} in {x.orders === 1 ? 'it' : 'them'}{x.due ? `, first due ${dueWords(x.due).text}` : ''}</p>{p.length ? <p>{p.map((y) => first(y.name)).join(' and ')} can do this.</p> : <><p className="warn">Nobody can do this yet.</p><Button onClick={() => navigate('crew/skills')}>Choose who can</Button></>}</section>; })}</div>}</>);
}
const LEFT = ['awaiting_stock', 'ready_for_production', 'in_production', 'on_hold'];
export function waitingWork(orders: readonly { id: string; order_status: string; total_units: number; due_date: string | null; decoration_methods: string[]; shipped_at?: string | null }[], scope: readonly OrderScopeRow[]): { method: string; orders: number; units: number; due: string | null }[] {
  const out = new Set(scope.filter((s) => s.scope === 'third_party' || s.scope === 'out_of_scope').map((s) => s.order_id)), by = new Map<string, { method: string; orders: number; units: number; due: string | null }>();
  for (const o of orders) if (!out.has(o.id) && !o.shipped_at && LEFT.includes(o.order_status)) for (const m of o.decoration_methods) { const x = by.get(m) ?? { method: m, orders: 0, units: 0, due: null }; x.orders += 1; x.units += o.total_units; if (o.due_date && (!x.due || o.due_date < x.due)) x.due = o.due_date; by.set(m, x); }
  return inOrder(by.keys()).map((m) => by.get(m)!);
}
