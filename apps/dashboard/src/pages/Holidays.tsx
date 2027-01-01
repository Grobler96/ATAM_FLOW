import { useMemo, useState } from 'react';
import { Button, ErrorState, Skeleton } from '../ui/primitives';
import { useView } from '../data/store';
import { useHolidays } from '../data/holidays';
import { useCtx } from '../data/context';
import { call, Face, Tabs, useRun } from '../components/crew/shared';
import { HolidaySetup } from '../components/crew/HolidaySetup';
import { addDays, calendarDays, closedOn, countDays, dayWords, daysWords, effectOf, inOn, isShort, leftFor, list, monday, offOn, part, rangeWords, shortDays, SHOPFLOOR, span, worksOn, type HolOff, type HolPage, type HolPerson } from '../lib/holidays';
import { first } from '../lib/crewBoard';
import { plural } from '../lib/domain';
import type { Route } from '../router';
import type { OrderRow } from '../data/types';
import type { ActionResult } from '../types';

export interface HolProps { p: HolPage; busy: boolean; run: ReturnType<typeof useRun>['run'] }
const TABS = [{ to: 'holidays', name: 'Who is off' }, { to: 'holidays/mine', name: 'My holidays' }, { to: 'holidays/people', name: 'People and days' }];
const said = (r: ActionResult, who: string) => (Number(r.jobs) ? `${who}. ${plural(Number(r.jobs), 'job')} to give out again` : who);

export function HolidaysPage({ route }: { route: Route }) {
  const { page: p, error, reload } = useHolidays(), { run, busy } = useRun(reload), tab = !p?.boss || route.path[1] === 'mine' ? 'holidays/mine' : route.path[1] === 'people' ? 'holidays/people' : 'holidays';
  if (error && !p) return <ErrorState message={error} onRetry={reload} />;
  const waiting = p?.boss ? p.off.filter((o) => o.status === 'waiting').length : 0;
  return (
    <div className="rdy cq hol">
      <div className="page-head"><div><h1>Holidays</h1><p className="rdy-brief" role="status">{!p ? 'Looking at who is off…' : p.boss ? (waiting ? `${plural(waiting, 'request')} waiting for an answer.` : 'Nobody is waiting for an answer.') : 'Ask for days off, and see what you have left.'}</p></div></div>
      {p?.boss && <Tabs at={tab} label="Holidays" tabs={TABS} />}
      {!p ? <Skeleton h={320} r={16} /> : tab === 'holidays' ? <WhoIsOff p={p} busy={busy} run={run} /> : tab === 'holidays/people' ? <HolidaySetup p={p} busy={busy} run={run} /> : <Mine p={p} busy={busy} run={run} />}
    </div>
  );
}

// A manager: answer requests, see everybody, and see trouble coming ---------------------------------------------------------------------------------
function WhoIsOff({ p, busy, run }: HolProps) {
  const orders = useView<OrderRow>('ui_orders'), [week, setWeek] = useState(0), [add, setAdd] = useState(false), [open, setOpen] = useState<string | null>(null);
  const due = useMemo(() => { const m = new Map<string, number>(); for (const o of orders.rows) if (o.due_date && o.order_status !== 'dispatched') m.set(o.due_date.slice(0, 10), (m.get(o.due_date.slice(0, 10)) ?? 0) + 1); return m; }, [orders.rows]), dueOn = (d: string) => due.get(d) ?? 0;
  const waiting = p.off.filter((o) => o.status === 'waiting'), watch = shortDays(p), teams = p.teams ?? [], from = addDays(monday(p.today), week * 7), days = calendarDays(from, 4, p.people), picked = open ? p.off.find((o) => o.id === open) : undefined, pickedWho = picked && p.people.find((x) => x.id === picked.person_id);
  const gap = (d: string, i: number) => (i > 0 && monday(days[i - 1]) !== monday(d) ? 'wk' : '');
  return <>
    {waiting.length > 0 && <div className="hol-asks">{waiting.map((o) => <Ask key={o.id} p={p} o={o} dueOn={dueOn} busy={busy} run={run} />)}</div>}
    {watch.length > 0 && <section className="panel rdy-panel" aria-label="Days to watch"><div><h2>Days to watch</h2><p className="sub">Too few people in, over the next eight weeks.</p></div><div className="hol-watch">{watch.slice(0, 6).map((w) => <div key={w.day + w.team.code}><b>{dayWords(w.day)}</b><span>{w.team.name}: {w.left === 0 ? 'nobody' : `only ${w.left}`} in, and you want {w.team.min_in}.{SHOPFLOOR.includes(w.team.code) && dueOn(w.day) ? ` ${plural(dueOn(w.day), 'order')} due out.` : ''}</span></div>)}</div>{watch.length > 6 && <p className="sub">And {watch.length - 6} more. They are red on the calendar.</p>}</section>}
    <section className="panel rdy-panel" aria-label="Who is off">
      <div className="rdy-row"><div><h2>Who is off</h2><p className="sub">Colour is agreed, orange stripes are waiting, grey is closed. Red means too few people in.</p></div><Button disabled={week <= 0} onClick={() => setWeek(week - 4)}>Earlier</Button><Button disabled={week >= 48} onClick={() => setWeek(week + 4)}>Later</Button><Button aria-pressed={add} onClick={() => setAdd(!add)}>Add days off</Button></div>
      {add && <AddOff p={p} busy={busy} run={run} onDone={() => setAdd(false)} />}
      <div className="hol-cal" tabIndex={0} role="region" aria-label="Calendar"><table><thead><tr><th className="who"><span className="sr-only">Person</span></th>{days.map((d, i) => <th key={d} className={`${gap(d, i)}${d === p.today ? ' now' : ''}`} title={closedOn(p, d)?.name}>{part(d, { weekday: 'short' })}<b>{part(d, { day: 'numeric' })}</b>{i === 0 || monday(days[i - 1]) !== monday(d) || d.endsWith('-01') ? part(d, { month: 'short' }) : '\u00a0'}</th>)}</tr></thead>
        <tbody>{teams.map((t, ti) => { const who = p.people.filter((x) => x.team === t.code); return who.length === 0 ? null : [
          <tr key={t.code} className="team"><th scope="row" className="who">{t.name}</th>{days.map((d, i) => { const low = isShort(p, t, d); return <td key={d} className={`${gap(d, i)}${low ? ' short' : ''}`}>{low ? `${inOn(p, t.code, d)} in` : ''}</td>; })}</tr>,
          ...who.map((x) => <tr key={x.id}><th scope="row" className="who" title={x.name}>{x.name}</th>{days.map((d, i) => { const o = worksOn(p, x, d) ? offOn(p.off, x.id, d) : null, shut = closedOn(p, d);
            return <td key={d} className={`${gap(d, i)} ${o ? (o.status === 'waiting' ? 'wait' : `off t${ti}`) + (o.half ? ' half' : '') : shut ? 'shut' : x.work_days.length && !worksOn(p, x, d) ? 'no' : ''}`} title={o ? `${x.name}: ${rangeWords(o)}` : shut?.name}>{o ? (o.half ? '½' : o.status === 'waiting' ? '?' : 'Off') : ''}</td>; })}</tr>)]; })}</tbody></table></div>
      {p.people.length === 0 && <p>There is nobody on the list yet. Add them on People and days.</p>}
    </section>
    <section className="panel rdy-panel" aria-label="Agreed holidays"><h2>Agreed holidays</h2>
      <div className="hol-mine">{p.off.filter((o) => o.status === 'approved' && o.to >= p.today).map((o) => { const x = p.people.find((y) => y.id === o.person_id); return x && <div key={o.id}><b>{x.name}</b><span className="sub">{rangeWords(o)}{o.crew ? ', marked off on the Crew page' : ''}</span>{!o.crew && <Button disabled={busy} onClick={() => setOpen(open === o.id ? null : o.id)}>Take off</Button>}
        {open === o.id && picked && pickedWho && <div className="row wrap"><span>Take {first(pickedWho.name)}'s holiday off? They get the days back.</span><Button variant="danger" disabled={busy} onClick={() => void run(() => call('hol_cancel', { p_id: o.id }), `${first(x.name)}'s holiday is off`).then(() => setOpen(null))}>Yes, take it off</Button><Button onClick={() => setOpen(null)}>Keep it</Button></div>}</div>; })}
        {!p.off.some((o) => o.status === 'approved' && o.to >= p.today) && <p>None coming up.</p>}</div></section>
  </>;
}

function Ask({ p, o, dueOn, busy, run }: HolProps & { o: HolOff; dueOn: (d: string) => number }) {
  const [no, setNo] = useState(false), [why, setWhy] = useState(''), who = p.people.find((x) => x.id === o.person_id); if (!who) return null;
  const n = first(who.name), bad = effectOf(p, o, dueOn), left = leftFor(p, who, o.from), undo = () => () => call('hol_unanswer', { p_id: o.id });
  return <article className="hol-ask" aria-label={`${who.name} asks for ${rangeWords(o)}`}>
    <header><Face name={who.name} i={p.people.indexOf(who)} /><div><h2>{who.name}</h2><p className="sub">{p.teams?.find((t) => t.code === who.team)?.name}</p></div></header>
    <div><p className="hol-when">{rangeWords(o)}</p><p className="sub">{daysWords(o.days ?? 0)}. {left === null ? `Nobody has set how many days ${n} gets.` : left < 0 ? `That is ${daysWords(-left)} more than ${n} has.` : `${n} would have ${daysWords(left)} left.`}</p></div>
    {o.note && <p>“{o.note}”</p>}
    <p className={`hol-note${bad ? ' bad' : ''}`}>{bad ? <><b>{bad.lead}</b> {bad.more}</> : 'There would still be enough people in.'}</p>
    {no ? <><label>Why not? {n} will see this.<input className="input" autoFocus value={why} maxLength={300} onChange={(e) => setWhy(e.target.value)} placeholder="Could you do the week after?" /></label><div className="row wrap"><Button variant="primary" disabled={busy || why.trim().length < 3} onClick={() => void run(() => call('hol_answer', { p_id: o.id, p_yes: false, p_answer: why.trim() }), `You said no to ${n}`, undo, `${n} sees it on their Holidays page.`)}>Say no</Button><Button onClick={() => setNo(false)}>Cancel</Button></div></>
      : <div className="row wrap"><Button variant="good" disabled={busy} onClick={() => void run(() => call('hol_answer', { p_id: o.id, p_yes: true }), (r) => said(r, `${n} is off ${rangeWords(o)}`), undo)}>{bad ? 'Say yes anyway' : 'Say yes'}</Button><Button disabled={busy} onClick={() => setNo(true)}>Say no</Button></div>}
  </article>;
}

function AddOff({ p, busy, run, onDone }: HolProps & { onDone: () => void }) {
  const [who, setWho] = useState(''), [from, setFrom] = useState(p.today), [to, setTo] = useState(p.today), [half, setHalf] = useState(''), x = p.people.find((y) => y.id === who), o = { from, to, half: from === to && half ? (half as 'am' | 'pm') : null }, n = x && from && to >= from ? countDays(p, x, o) : 0, left = x ? leftFor(p, x, from) : null;
  return <form className="hol-form hol-note plain" aria-label="Add days off" onSubmit={(e) => { e.preventDefault(); if (x) void run(() => call('hol_ask', { p_from: from, p_to: to, p_half: o.half, p_note: null, p_person: who }), (r) => said(r, `${first(x.name)} is off ${rangeWords(o)}`), (r) => () => call('hol_cancel', { p_id: r.id })).then((ok) => { if (ok) onDone(); }); }}>
    <label>Who<select className="select" value={who} onChange={(e) => setWho(e.target.value)}><option value="">Choose</option>{p.people.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}</select></label>
    <label>First day<input className="input" type="date" value={from} onChange={(e) => { setFrom(e.target.value); if (e.target.value > to) setTo(e.target.value); }} /></label><label>Last day<input className="input" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label>
    {from === to && <label>How much<select className="select" value={half} onChange={(e) => setHalf(e.target.value)}><option value="">All day</option><option value="am">Morning</option><option value="pm">Afternoon</option></select></label>}
    <p className="full sub">This is agreed straight away. {x && (n === 0 ? `${first(x.name)} does not work then.` : `${daysWords(n)}.${left !== null ? ` ${n > left ? `${first(x.name)} only has ${daysWords(Math.max(0, left))} left.` : `${first(x.name)} would have ${daysWords(left - n)} left.`}` : ''}`)}</p>
    <div className="row full"><Button variant="primary" type="submit" disabled={busy || n === 0}>Add it</Button><Button type="button" onClick={onDone}>Cancel</Button></div></form>;
}

// Everybody: pick days, ask, and see the answer -------------------------------------------------------------------------------------------------------
const STATE = { approved: 'Agreed', waiting: 'Waiting', declined: 'No', cancelled: 'Taken off' };
function Mine({ p, busy, run }: HolProps) {
  const me = p.people.find((x) => x.id === p.me); const { email } = useCtx();
  if (!me) return <section className="panel rdy-panel"><h2>Your login is not linked to a person yet</h2><p>{p.boss ? 'Open People and days, find yourself (or add yourself), and choose your login.' : `Ask a manager to open Holidays, then People and days, and choose your login${email ? ` (${email})` : ''}. Then you can ask for days off here.`}</p></section>;
  return <Picker p={p} me={me} busy={busy} run={run} />;
}
function Picker({ p, me, busy, run }: HolProps & { me: HolPerson }) {
  const [week, setWeek] = useState(0), [sel, setSel] = useState<{ from: string; to: string } | null>(null), [half, setHalf] = useState<'' | 'am' | 'pm'>(''), [note, setNote] = useState(''), [sure, setSure] = useState<string | null>(null);
  const days = calendarDays(addDays(monday(p.today), week * 7), 5, [me]), mine = p.off.filter((o) => o.person_id === me.id), mates = p.people.filter((x) => x.team === me.team && x.id !== me.id), away = (d: string) => mates.filter((x) => worksOn(p, x, d) && p.off.some((o) => o.person_id === x.id && o.status === 'approved' && o.from <= d && o.to >= d)).map((x) => first(x.name));
  const ask = sel && { ...sel, half: sel.from === sel.to && half ? half : null }, n = ask ? countDays(p, me, ask) : 0, left = ask ? leftFor(p, me, ask.from) : me.left ?? null, clash = ask ? [...new Set(span(ask.from, ask.to).flatMap(away))] : [], dup = !!sel && span(sel.from, sel.to).some((d) => worksOn(p, me, d) && offOn(mine, me.id, d));
  const tap = (d: string) => { setHalf(''); setSel(!sel || sel.from !== sel.to || d < sel.from ? { from: d, to: d } : d === sel.from ? null : { from: sel.from, to: d }); };
  const sum = (s: string) => mine.filter((o) => o.status === s && o.to >= p.year_start && o.from < p.next_start).reduce((t, o) => t + (o.days ?? 0), 0), shown = mine.filter((o) => o.to >= p.today || o.from >= p.year_start).filter((o) => o.status !== 'cancelled' || o.answer);
  return <div className="hol-two">
    <section className="panel rdy-panel" aria-label="Pick your days"><div className="rdy-row"><div><h2>Pick your days</h2><p className="sub">Tap the first day, then the last.</p></div><Button disabled={week <= 0} onClick={() => setWeek(week - 4)}>Earlier</Button><Button disabled={week >= 72} onClick={() => setWeek(week + 4)}>Later</Button></div>
      <div className="hol-month" style={{ gridTemplateColumns: `repeat(${me.work_days.length}, minmax(0, 1fr))` }}>{days.slice(0, me.work_days.length).map((d) => <span key={d}>{part(d, { weekday: 'short' })}</span>)}
        {days.map((d, i) => { const o = offOn(mine, me.id, d), shut = closedOn(p, d), on = !!sel && d >= sel.from && d <= sel.to, m = away(d); return <button key={d} type="button" className={o && !shut ? o.status : ''} aria-pressed={on && !shut} aria-label={`${dayWords(d)}${shut ? `, ${shut.name}` : o ? `, ${STATE[o.status]}` : m.length ? `, ${list(m)} off` : ''}`} disabled={d < p.today || !!shut || (!!o && !o.half)} onClick={() => tap(d)}>{part(d, i === 0 || d.endsWith('-01') || monday(days[i - 1]) !== monday(d) ? { day: 'numeric', month: 'short' } : { day: 'numeric' })}<small>{shut ? 'Closed' : o ? (o.half ? '½ ' : '') + (o.status === 'waiting' ? 'Asked' : 'Yours') : m.length > 1 ? `${m.length} off` : m.length ? `${m[0]} off` : ''}</small></button>; })}</div></section>
    <section className="panel rdy-panel" aria-label="Your request">
      {me.left == null ? <p className="hol-note plain">Nobody has set how many days you get yet. You can still ask.</p> : <div className="hol-left"><b>{me.left}</b><div><h2>{me.left === 1 ? 'day' : 'days'} left this year</h2><p className="sub">You get {me.days}. {daysWords(sum('approved')).replace(/^h/, 'H')} agreed, {daysWords(sum('waiting'))} waiting.</p></div></div>}
      {ask ? <><div><p className="hol-when">{rangeWords(ask)}</p><p className="sub">{daysWords(n)}.{left !== null && left >= n ? ` You would have ${daysWords(left - n)} left.` : ''}</p></div>
        {ask.from === ask.to && <div className="seg" role="group" aria-label="How much of the day">{([['', 'All day'], ['am', 'Morning'], ['pm', 'Afternoon']] as const).map(([id, name]) => <button key={id} type="button" aria-pressed={half === id} aria-selected={half === id} onClick={() => setHalf(id)}>{name}</button>)}</div>}
        {left !== null && left < n ? <p className="hol-note bad">You do not have enough days left for this.</p> : dup && !ask.half ? <p className="hol-note bad">You have already asked for some of these days.</p> : clash.length ? <p className="hol-note bad">{list(clash)} {clash.length === 1 ? 'is' : 'are'} off then too. You can still ask, but it might be a no.</p> : <p className="hol-note">Nobody else in your team is off then.</p>}
        <label>Anything to add? Only you and the manager see it.<input className="input" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></label>
        <div className="row wrap"><Button variant="primary" disabled={busy || n === 0 || (dup && !ask.half) || (left !== null && left < n)} onClick={() => void run(() => call('hol_ask', { p_from: ask.from, p_to: ask.to, p_half: ask.half, p_note: note.trim() || null, p_person: null }), 'Asked. The answer shows here', (r) => () => call('hol_cancel', { p_id: r.id })).then((ok) => { if (ok) { setSel(null); setNote(''); setHalf(''); } })}>Ask for {ask.from === ask.to ? 'this day' : 'these days'}</Button><Button onClick={() => setSel(null)}>Clear</Button></div></> : <p className="hol-note plain">Nothing picked yet.</p>}
      <div><h2>Your holidays</h2><div className="hol-mine">{shown.map((o) => <div key={o.id}><b>{rangeWords(o)}</b><span className={`hol-tag ${o.status}`}>{STATE[o.status]}</span>{!o.crew && (o.status === 'waiting' || (o.status === 'approved' && o.from > p.today)) && (sure === o.id ? <><Button variant="danger" disabled={busy} onClick={() => void run(() => call('hol_cancel', { p_id: o.id }), 'Cancelled. The days are yours again').then(() => setSure(null))}>Yes, cancel it</Button><Button onClick={() => setSure(null)}>Keep it</Button></> : <Button onClick={() => setSure(o.id)}>Cancel it</Button>)}{o.answer && <p className="sub">{o.answer}</p>}</div>)}{shown.length === 0 && <p className="sub">None yet.</p>}</div></div>
    </section></div>;
}
