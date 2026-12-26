import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { refreshAll, useView } from '../data/store';
import { useFocus } from '../data/focus';
import { Garment } from '../components/catalogue/Garment';
import { jobWords, useMaking } from '../components/making/useMaking';
import { endOf, hhmm, lanesOf, minutesOn, type Job } from '../lib/making';
import type { QueueRow } from '../lib/dispatch';
import type { OrderRow, ProducerRow } from '../data/types';
import { groupQueue } from '../lib/sending';
import { plural } from '../lib/domain';
import { navigate, type Route } from '../router';
import { WallNumbers } from './Wall';
import { NewYearSky, useLastSent } from '../newyear/NewYear';
import { isTheNight, useNewYearOn } from '../newyear/season';

// The wall screen: read from across the room, touched by nobody. It fills the screen and refreshes itself.
export function WallPage({ route }: { route: Route }) { return route.path[1] === 'list' ? <WallNumbers /> : <Wall />; }

function Wall() {
  const m = useMaking(), send = useView<QueueRow>('ui_dispatch_queue'), orders = useView<OrderRow>('ui_orders'), decs = useView<ProducerRow>('ui_producers'), focus = useFocus(), [now, setNow] = useState(() => Date.now());
  useEffect(() => { const a = setInterval(() => setNow(Date.now()), 10_000), b = setInterval(() => void refreshAll(), 120_000), off = (e: KeyboardEvent) => { if (e.key === 'Escape') navigate('production'); }; window.addEventListener('keydown', off); return () => { clearInterval(a); clearInterval(b); window.removeEventListener('keydown', off); }; }, []);
  const jobs = m.day === m.today ? m.jobs : [], L = lanesOf(jobs, m.machines), busy = m.machines.filter((k) => L[k.id]?.length), left = jobs.reduce((a, j) => a + Math.max(0, j.n - j.made), 0), made = jobs.reduce((a, j) => a + j.made, 0), g = groupQueue(send.rows.filter((r) => !focus.hideOrder(r.order_id)), new Set());
  const end = Math.max(m.start, ...busy.map((k) => endOf(L[k.id], m.by, k, m.start, now))), planned = Math.max(m.start, ...busy.map((k) => m.start + L[k.id].reduce((a, x) => a + (m.by.get(x) ? minutesOn(m.by.get(x) as Job, k) : 0), 0) * 60_000)), behind = Math.round((end - planned) / 60_000);
  const late = orders.rows.filter((o) => o.is_overdue && o.order_status !== 'dispatched' && !focus.hideOrder(o.id)), idle = m.machines.filter((k) => !L[k.id]?.length), away = decs.rows.reduce((a, p) => a + p.units_held + p.units_in_transit, 0), first = (r: { order_ref: string }[]) => r.slice(0, 2).map((x) => x.order_ref.replace('#', '')).join(', ');
  const newYear = useNewYearOn() && isTheNight(now), lastOnes = useLastSent(orders.rows, orders.loading);   // the countdown joins the wall on New Year's Eve
  const title = m.loading ? 'ATAM today' : jobs.length === 0 ? 'ATAM today' : left === 0 ? 'Everything is made' : behind > 10 ? `Running late. Done by ${hhmm(end)}` : `On time. Done by ${hhmm(end)}`;
  return createPortal(
    <div className="mk-wall" data-testid="wall-screen">
      <header><h1>{title}</h1><strong>{hhmm(now)}</strong></header>
      {newYear && <div className="ny-wall"><NewYearSky sent={lastOnes} /></div>}
      {busy.length > 0 && <section aria-label="Machines now" className="mk-wall-two">{busy.map((k) => { const js = L[k.id].map((x) => m.by.get(x)).filter((j): j is Job => !!j), j = js.find((x) => x.running) ?? js.find((x) => !x.done) ?? js[js.length - 1], nx = js.find((x) => !x.done && x !== j), look = m.look.get(j.key), pic = look?.garments[0], who = j.steps.find((s) => s.operator_name)?.operator_name?.split(' ')[0]; return (
        <div key={k.id} className="panel"><span className="mk-wall-pic"><Garment shape={pic?.shape ?? 'box'} colour={pic?.colour ?? ''} height={busy.length > 2 ? 150 : 240} /></span><div><span className="mk-wall-who">{k.name}{who ? `, ${who}` : ''}</span><b>{jobWords(j, look)}</b><div className="mk-wall-bar"><i aria-hidden="true"><i className={j.done ? 'made' : ''} style={{ width: `${Math.min(100, (j.made / Math.max(1, j.n)) * 100)}%` }} /></i><strong>{j.made} of {j.n}</strong></div><span>{nx ? `Next: ${jobWords(nx, m.look.get(nx.key))}` : j.done ? 'All done' : 'Last job today'}</span></div></div>); })}</section>}
      {!m.loading && <p>{jobs.length === 0 ? (m.inhouse.loaded && !m.inhouse.master ? `Our own machines are not being planned at the moment.${away ? ` ${plural(away, 'item')} ${away === 1 ? 'is' : 'are'} with decorators.` : ''}` : m.jobs.length ? 'No jobs are planned for today. The next ones are on a later day.' : 'No jobs are planned for today.') : idle.length ? `Nothing on ${idle.length === 1 ? `the ${idle[0].name}` : `${idle.length} other machines`}.` : ''}</p>}
      <section aria-label="Today" className="mk-wall-four">
        <div className="make" data-testid="wall-make"><strong>{left}</strong><b>to make</b><span>{made} made today</span></div><div className="pack" data-testid="wall-pack"><strong>{g.ready.length + g.person.length}</strong><b>{g.ready.length === 1 ? 'order to pack' : 'orders to pack'}</b><span>{first(g.ready) || 'All packed'}</span></div>
        <div data-testid="wall-leave"><strong>{g.packed.length}</strong><b>waiting to leave</b><span>{first(g.packed) || 'Nothing packed yet'}</span></div><div className={late.length ? 'late' : ''} data-testid="wall-late"><strong>{late.length}</strong><b>late</b><span>{first(late) || 'Nothing is late'}</span></div></section>
      <div className="row wrap"><button type="button" className="btn" onClick={() => navigate('production')}>Leave the wall screen</button><button type="button" className="btn ghost" onClick={() => navigate('wall/list')}>Show the counts instead</button></div>
    </div>, document.body);   // outside the page, so it covers the menu and the top bar
}
