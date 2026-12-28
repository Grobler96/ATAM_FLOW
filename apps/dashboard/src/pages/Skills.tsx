import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, ErrorState, Skeleton } from '../ui/primitives';
import { useToast } from '../ui/overlay';
import { refreshAll, useView } from '../data/store';
import { useCtx } from '../data/context';
import { navigate } from '../router';
import { call, Face, Hero, Tabs, useRun } from '../components/crew/shared';
import { CREW_TABS, useCrewFacts, waitingWork } from './CrewBoard';
import { first, inOrder, levelName, levelOf, methodName, mostDone, nextLevel, pastWords } from '../lib/crewBoard';
import { crewAction, ymd, type Shift } from '../lib/crew';
import { dueWords } from '../lib/gettingReady';
import { plural } from '../lib/domain';
import type { MakeMachine } from '../lib/making';
import type { OrderScopeRow } from '../lib/scope';
import type { OrderRow } from '../data/types';

// Skills and hours: who can do each kind of work, and which days they are in. Flow only offers a job to somebody who is set up for it here.
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], hm = (t: string) => { const [h, m] = t.split(':'); return `${Number(h)}.${m}`; };
const WAIT = 900;
export function SkillsPage() {
  const { facts, loading, error } = useCrewFacts(), shifts = useView<Shift>('ui_operator_shifts'), orders = useView<OrderRow>('ui_orders'), scope = useView<OrderScopeRow>('ui_order_scope'), machines = useView<MakeMachine>('ui_make_machines'), { senior, canAct, role } = useCtx(), { run, busy } = useRun(), toast = useToast(), [off, setOff] = useState<string | null>(null), [date, setDate] = useState(ymd(new Date()));
  const wait = useMemo(() => waitingWork(orders.rows, scope.rows), [orders.rows, scope.rows]), methods = useMemo(() => inOrder([...machines.rows.filter((m) => m.is_active).map((m) => m.method_code), ...wait.map((w) => w.method), ...facts.skills.filter((s) => s.kind === 'method').map((s) => s.ref)]), [machines.rows, wait, facts.skills]);
  // Taps are saved once somebody stops tapping, so going past a level on the way to another one is never saved.
  const [mine, setMine] = useState<Record<string, number | null>>({}), timers = useRef(new Map<string, { t: ReturnType<typeof setTimeout>; go: () => void }>());
  const save = useCallback(async (op: string, method: string, level: number | null) => {
    const k = `${op}|${method}`; timers.current.delete(k); const r = await (level == null ? crewAction('worker_skill_clear', { operator_id: op, kind: 'method', ref: method }) : crewAction('worker_skill', { operator_id: op, kind: 'method', ref: method, level })); await refreshAll();
    if (!timers.current.has(k)) setMine(({ [k]: _, ...rest }) => rest); if (r.ok === false) toast.push({ tone: 'bad', title: 'That did not save', body: String(r.error ?? 'Please try again.') });
  }, [toast]);
  function tap(op: string, method: string, level: number | null) { const k = `${op}|${method}`, go = () => void save(op, method, level); clearTimeout(timers.current.get(k)?.t); timers.current.set(k, { t: setTimeout(go, WAIT), go }); setMine((m) => ({ ...m, [k]: level })); }
  useEffect(() => { const all = timers.current; return () => { for (const x of [...all.values()]) { clearTimeout(x.t); x.go(); } }; }, []);
  const lv = (op: string, m: string) => { const k = `${op}|${m}`; return k in mine ? mine[k] : levelOf(facts.skills, op, m); };
  if (error) return <ErrorState message={error} />;

  const lost = wait.find((x) => !facts.workers.some((w) => (lv(w.id, x.method) ?? 0) > 0)), help = lost ? mostDone(facts, lost.method, null) : null, bare = facts.workers.filter((w) => !shifts.rows.some((s) => s.operator_id === w.id)), today = ymd(new Date());
  const setHours = <Button className="btn white" disabled={!senior || busy} title={senior ? undefined : 'Managers and admins only'} onClick={() => void run(() => call('crew_hours_standard', {}), 'Hours set', (r) => () => call('crew_hours_standard', { p_undo: r.ids }))}>Use 8.30 to 4.30, Monday to Friday</Button>;
  const hero = lost ? <Hero tone="warn" title={`Who can do ${methodName(lost.method)}?`} acts={help && <Button className="btn white" disabled={!senior || busy} title={senior ? undefined : 'Managers and admins only'} onClick={() => void run(() => crewAction('worker_skill', { operator_id: help.id, kind: 'method', ref: lost.method, level: 1 }), `${first(help.name)} is now learning ${methodName(lost.method)}`, () => () => crewAction('worker_skill_clear', { operator_id: help.id, kind: 'method', ref: lost.method }))}>Set {first(help.name)} as learning</Button>}>
    <p>{plural(lost.orders, 'order')} {lost.orders === 1 ? 'needs' : 'need'} it{lost.due ? `, the first due ${dueWords(lost.due).text}` : ''}, and nobody is set up for it. {help ? `${first(help.name)} has done it before: ${pastWords(facts, help.id, lost.method)}.` : 'Tap a box below to say who can.'}</p></Hero>
    : bare.length ? <Hero title={bare.length === facts.workers.length ? 'Nobody’s hours are in Flow' : `${bare.map((w) => first(w.name)).join(' and ')} ${bare.length === 1 ? 'has' : 'have'} no hours in Flow`} acts={setHours}><p>Without them, Flow has to guess they work the standard day.</p></Hero>
      : <Hero tone="done" title="The crew is set up" acts={<Button className="btn white" onClick={() => navigate('crew')}>Back to the day</Button>}><p>Every kind of work has somebody who can do it, and everyone has hours.</p></Hero>;

  function toggle(op: string, name: string, d: number) {
    const all = shifts.rows.filter((s) => s.operator_id === op), had = all.find((s) => s.weekday === d), like = all[0], start = (had ?? like)?.start_time?.slice(0, 5) ?? '08:30', end = (had ?? like)?.end_time?.slice(0, 5) ?? '16:30';
    if (had && all.length === 1) { toast.push({ tone: 'info', title: 'Leave them at least one day', body: 'With no days at all, Flow would guess they work the standard week. Add a day off instead.' }); return; }
    const put = (on: boolean) => crewAction('worker_shift', { operator_id: op, weekday: d, start: on ? start : '', end: on ? end : '' }); void run(() => put(!had), `${name} ${had ? 'does not work' : 'works'} ${DAYS[d - 1]}s`, () => () => put(!!had));
  }
  const canOff = canAct && role !== 'warehouse';
  return (
    <div className="rdy mk cq">
      <div className="page-head"><div><h1>Skills and hours</h1><p className="rdy-brief">Flow only offers a job to somebody who is set up for it here.</p></div><Button onClick={() => navigate('crew/list')}>Workers, machines and history</Button></div>
      <Tabs at="crew/skills" label="Crew" tabs={CREW_TABS} />
      {loading || orders.loading || shifts.loading ? <Skeleton h={300} r={16} /> : <>{hero}
        <section className="panel rdy-panel cq-skills" aria-label="What each person can do"><h2>What each person can do</h2><p className="sub">{senior ? 'Tap a box to change it. The small print is what they have made before.' : 'A manager or admin can change these. The small print is what they have made before.'}</p>
          {facts.workers.map((w, i) => <div key={w.id} className="cq-sk"><div><Face name={w.name} i={i} /><b>{first(w.name)}</b></div>{methods.map((m) => { const l = lv(w.id, m), n = nextLevel(l); return <button key={m} type="button" className={`cq-level l${l ?? 'x'}`} disabled={!senior} aria-label={`${first(w.name)}, ${methodName(m)}: ${levelName(l)}.${senior ? ` Change to ${levelName(n)}` : ''}`} onClick={() => tap(w.id, m, n)}><span>{methodName(m)}</span><b>{levelName(l)}</b><span>{pastWords(facts, w.id, m)}</span></button>; })}</div>)}</section>
        <section className="panel rdy-panel cq-skills" aria-label="Working hours"><div className="rdy-row"><div><h2>Working hours</h2><p className="sub">{shifts.rows.length ? 'The days in blue are the days they work. Tap a day to change it.' : 'None set yet, so Flow guesses the standard day.'}</p></div>{lost && bare.length > 0 && setHours}</div>
          {facts.workers.map((w) => { const sh = shifts.rows.filter((s) => s.operator_id === w.id), times = [...new Set(sh.map((s) => `${hm(s.start_time)} to ${hm(s.end_time)}`))], gone = facts.away.filter((a) => a.operator_id === w.id && a.to_date >= today).sort((a, b) => a.from_date.localeCompare(b.from_date)), n = first(w.name); return (
            <div key={w.id} className="cq-sk cq-hours"><div><b>{n}</b><small>{times.length === 0 ? 'Not set' : times.length === 1 ? times[0] : 'Different each day'}</small></div>
              <div role="group" aria-label={`Days ${n} works`}>{DAYS.map((d, i) => { const on = sh.some((s) => s.weekday === i + 1); return <button key={d} type="button" aria-pressed={on} aria-label={`${d}: ${on ? 'works' : sh.length ? 'does not work' : 'not set'}`} disabled={!senior || busy} onClick={() => toggle(w.id, n, i + 1)}>{d[0]}</button>; })}</div>
              <Button aria-expanded={off === w.id} disabled={!canOff} onClick={() => setOff(off === w.id ? null : w.id)}>Add a day off</Button>
              {off === w.id && <form className="cq-off" onSubmit={(e) => { e.preventDefault(); void run(() => crewAction('worker_absence', { operator_id: w.id, from: date, to: date, reason: 'Day off' }), `${n} is off on ${dueWords(date).text}`, undefined, 'If they already have jobs that day, take them back on the Crew page.').then((ok) => ok && setOff(null)); }}><label>Which day? <input className="input" type="date" min={today} value={date} required onChange={(e) => setDate(e.target.value)} /></label><Button variant="primary" disabled={busy || !date}>Save the day off</Button></form>}
              {gone.length > 0 && <p className="cq-gone">{gone.map((a) => <span key={a.id}>Off {dueWords(a.from_date).text}{a.to_date !== a.from_date ? ` to ${dueWords(a.to_date).text}` : ''}{canOff && <button type="button" disabled={busy} aria-label={`Remove ${n}'s day off, ${dueWords(a.from_date).text}`} onClick={() => void run(() => crewAction('worker_absence_remove', { id: a.id }), `${n} is back in`, () => () => crewAction('worker_absence', { operator_id: w.id, from: a.from_date, to: a.to_date, reason: a.reason ?? '' }))}>Remove</button>}</span>)}</p>}</div>); })}</section></>}
    </div>
  );
}
