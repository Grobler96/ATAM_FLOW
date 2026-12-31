import { useEffect, useState } from 'react';
import { Button, ErrorState, Skeleton } from '../ui/primitives';
import { Modal, useToast } from '../ui/overlay';
import { refreshAll } from '../data/store';
import { useCtx } from '../data/context';
import { ShelfAsk } from '../components/ShelfCheck';
import { ScopeBanner } from '../components/ScopeBanner';
import { ReportDowntimeDialog } from '../components/MachineDialogs';
import { Garment } from '../components/catalogue/Garment';
import { DesignPic, OnGarment } from '../components/ready/DesignPic';
import { trained, useCrewOn } from '../components/making/WhoDialog';
import { jobWords, placeWords, useMaking, type Making } from '../components/making/useMaking';
import { useSaveTime, useTimes } from '../components/ready/DesignTime';
import { minWords, nowMinutes, parseMinutes, timeOf } from '../lib/designTimes';
import type { Design } from '../lib/designs';
import { crewAction } from '../lib/crew';
import { supabase } from '../lib/api';
import { plural } from '../lib/domain';
import { dueWords } from '../lib/gettingReady';
import { andList, lanesOf, lasts, minutesOn, nextLoad, refs, type Job, type MakeMachine } from '../lib/making';
import { useRunner } from '../shell/useRunner';
import { WORKFLOWS } from '../lib/workflows';
import { navigate, type Route } from '../router';
import { FloorByName } from './Floor';
import { NewWasteDialog } from './Waste';
import { RaiseDialog } from './Exceptions';

// My machine: the screen that stands next to a machine. One job, one big button. Picking your name and seeing only your own jobs is still there, one tap away.
const MACHINE = 'atamflow.floor.machine', ME = 'atamflow.floor.worker';
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const keep = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private window */ } };
export function MyMachinePage({ route }: { route: Route }) { return route.path[1] === 'list' ? <FloorByName /> : <Machine />; }

function Machine() {
  const m = useMaking(), [mc, setMc] = useState<string | null>(() => read(MACHINE)), lanes = lanesOf(m.jobs, m.machines), k = m.machines.find((x) => x.id === mc) ?? m.machines.find((x) => lanes[x.id]?.some((j) => !m.by.get(j)?.done)) ?? m.machines[0] ?? null;
  const jobs = k ? (lanes[k.id] ?? []).map((x) => m.by.get(x)).filter((j): j is Job => !!j) : [], cur = jobs.find((j) => j.running) ?? jobs.find((j) => !j.done && !j.blocked) ?? jobs.find((j) => !j.done) ?? null, [ended, setEnded] = useState<Ended | null>(null), rest = jobs.filter((j) => !j.done && j !== cur);
  if (m.error) return <ErrorState message={m.error} onRetry={() => void refreshAll()} />;
  return (
    <div className="rdy mk mk-floor">
      <h1 className="sr-only">My machine</h1><ScopeBanner />
      <div className="mk-pick" role="group" aria-label="Which machine">{m.machines.map((x) => <button key={x.id} type="button" className="btn" aria-pressed={k?.id === x.id} onClick={() => { setMc(x.id); keep(MACHINE, x.id); }}>{x.name}</button>)}<Button variant="ghost" onClick={() => navigate('floor/list')}>Find my jobs by name</Button></div>
      {m.day !== m.today && m.jobs.length > 0 && <p className="sub" role="status">Nothing is planned for today. These jobs are for {dueWords(m.day).text}.</p>}
      {ended && <JustFinished key={ended.steps.join()} m={m} e={ended} onClose={() => setEnded(null)} />}
      {m.loading ? <Skeleton h={420} r={16} /> : k && cur ? <Current key={k.id + cur.key} m={m} k={k} job={cur} onEnd={setEnded} /> : <section className="panel mk-idle"><h2>{jobs.length ? 'All done here' : m.inhouse.loaded && !m.inhouse.master ? 'No jobs yet' : k?.method_code === 'dtf' ? 'Nothing to press yet' : 'Nothing on this machine today'}</h2>
        <p>{jobs.length ? 'Every job on this machine is made.' : m.inhouse.loaded && !m.inhouse.master ? 'In-house production is switched off, so Flow is not giving our machines any jobs.' : 'If the others are busy, there may be orders to pack.'}</p><Button variant="primary" onClick={() => navigate('dispatch')}>Open Pack and send</Button></section>}
      {k && rest.length > 0 && <section aria-label="Next on this machine" className="mk-next"><h2>Next on this machine</h2><div>{rest.map((j) => { const look = m.look.get(j.key), g = look?.garments[0]; return <div key={j.key} className="panel"><Garment shape={g?.shape ?? 'box'} colour={g?.colour ?? ''} height={60} /><span><b>{jobWords(j, look)}</b><small className={j.blocked ? 'warn' : ''}>{j.blocked ? `Held up: ${j.blocked}` : `${andList(refs(j))}, ${lasts(minutesOn(j, k))}`}</small></span></div>; })}</div></section>}
    </div>
  );
}

// The job that just ended: what the clock said against what Flow allowed, and the chance to put the time right for next time.
interface Ended { steps: string[]; words: string; designs: Design[] }
function JustFinished({ m, e, onClose }: { m: Making; e: Ended; onClose: () => void }) {
  const t = m.times.filter((x) => e.steps.includes(x.step_id)), units = t.reduce((a, x) => a + (x.units_done ?? 0), 0), took = t.reduce((a, x) => a + (x.actual_minutes ?? 0), 0), ready = t.length === e.steps.length && t.every((x) => x.status === 'complete') && units > 0, each = ready ? took / units : 0;
  const times = useTimes(), save = useSaveTime(), [open, setOpen] = useState(false), [text, setText] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false), ds = e.designs.filter((d) => d.kind !== 'badge');
  if (!ready || ds.length === 0) return null;
  const now = (d: Design) => nowMinutes(d.kind, timeOf(times.rows, d.key).set), allowed = ds.every((d) => now(d) != null) ? ds.reduce((a, d) => a + now(d)!, 0) : null, guess = (d: Design) => String(Math.max(0.1, Math.round((allowed ? (each * now(d)!) / allowed : each / ds.length) * 10) / 10));
  const val = (d: Design) => parseMinutes(text[d.key] ?? guess(d));
  async function send() { setBusy(true); let ok = true; for (const d of ds) { const v = val(d); if (v != null && v !== now(d)) ok = (await save(d.key, v, e.steps)) && ok; } setBusy(false); if (ok) onClose(); }
  return (
    <section className="panel mk-ended" aria-label="Just finished"><div className="grow"><h2>{e.words} finished</h2><p>It took {lasts(took)}, which is {minWords(each)} a garment. {allowed == null ? 'Flow went by the stitches.' : `Flow allows ${minWords(allowed)}.`}</p>
      {open && <div className="mk-times">{ds.map((d) => <label key={d.key}><span className="mk-tiny"><DesignPic path={d.path} thumb={d.thumb} /></span><span>{ds.length > 1 ? `${d.area}, minutes a garment` : 'Minutes for each garment'}</span><input className="input" inputMode="decimal" value={text[d.key] ?? guess(d)} onChange={(x) => setText({ ...text, [d.key]: x.target.value })} /></label>)}</div>}</div>
      <div className="mk-acts">{open ? <Button variant="primary" disabled={busy || ds.some((d) => val(d) == null) || ds.every((d) => val(d) === now(d))} onClick={() => void send()}>{busy ? 'Saving…' : 'Save the new time'}</Button> : <Button onClick={() => setOpen(true)}>Update time</Button>}<Button variant="ghost" disabled={busy} onClick={onClose}>{open ? 'Cancel' : 'The time is fine'}</Button></div></section>
  );
}

type Wrong = null | 'ask' | 'spoiled' | 'stopped' | 'garment' | 'short';
function Current({ m, k, job, onEnd }: { m: Making; k: MakeMachine; job: Job; onEnd: (e: Ended) => void }) {
  const { canAct, email } = useCtx(), toast = useToast(), crew = useCrewOn(), runner = useRunner(), sched = WORKFLOWS.find((w) => w.id === 'scheduler')!;
  const [busy, setBusy] = useState(false), [made, setMade] = useState(job.made), [before, setBefore] = useState<number | null>(null), [wrong, setWrong] = useState<Wrong>(null), [asking, setAsking] = useState(false), [why, setWhy] = useState('');
  useEffect(() => { setMade(job.made); }, [job.made]);
  const look = m.look.get(job.key), g = look?.garments[0], d = look?.designs[0], one = look?.garments.length === 1, next = nextLoad({ n: job.n, made }, k.heads), loads = Math.ceil(job.n / Math.max(1, k.heads)), step = job.running ?? job.steps.find((s) => s.status === 'pending' || s.status === 'ready') ?? job.steps[0], who = crew.workers.find((w) => w.id === step.operator_id) ?? null, me = crew.workers.find((w) => w.id === (step.operator_id ?? read(ME))) ?? null;
  const sizes = one && g ? g.sizes.map((s) => `${s.size}: ${s.qty}`) : (look?.garments ?? []).map((x) => `${x.qty} ${x.name}${x.colour ? `, ${x.colour}` : ''}`);
  const bad = (title: string, body?: unknown) => toast.push({ tone: 'bad', title, body: body ? String(body) : undefined });
  async function start(id: string) {
    setAsking(false); keep(ME, id); setBusy(true); const r = await crewAction('floor_start', { step_id: step.step_id, operator_id: id }); setBusy(false);
    if (r.ok === false) { bad('The job did not start', r.error); return; } void refreshAll();
  }
  // Counts what is made so far. The database finishes each order as its last piece is made and starts the next one.
  async function count(to: number, finish = false, note = '') {
    const was = made; setBusy(true); setMade(to); const { data, error } = await supabase.rpc('make_count', { p_steps: job.steps.map((s) => s.step_id), p_made: to, p_finish: finish, p_note: note || null }), r = (data ?? {}) as { ok?: boolean; error?: string; finished?: boolean };
    setBusy(false); if (error || !r.ok) { setMade(was); bad('That was not counted', error?.message ?? r.error); return false; }
    setBefore(r.finished ? null : was); if (r.finished) onEnd({ steps: job.steps.map((s) => s.step_id), words: jobWords(job, look), designs: look?.designs ?? [] }); if (r.finished) toast.push({ tone: 'good', title: `${jobWords(job, look)} finished`, body: `${plural(job.steps.length, 'order')} can be checked and packed.` }); void refreshAll(); return true;
  }
  async function stop(note: string, title: string) {
    if (!job.running) return true; const others = job.steps.filter((s) => s !== job.running && s.status === 'complete').reduce((a, s) => a + (m.times.find((t) => t.step_id === s.step_id)?.units_done ?? s.units), 0); setBusy(true);
    const r = await crewAction('floor_stop', { step_id: job.running.step_id, units: Math.max(0, made - others), finished: false, note }); setBusy(false); if (r.ok === false) { bad('The job did not stop', r.error); return false; } toast.push({ tone: 'good', title, body: 'Your count is kept.' }); void refreshAll(); return true;
  }
  return (
    <section className="panel mk-current" aria-label="Current job">
      <div className="mk-stage">{d ? <OnGarment design={d} garment={g} /> : <Garment shape={g?.shape ?? 'box'} colour={g?.colour ?? ''} height={270} />}{d && <span className="mk-close"><DesignPic path={d.path} thumb={d.thumb} /></span>}</div>
      <div className="mk-say"><div><p className="mk-ref">{job.steps.length > 1 ? 'Orders' : 'Order'} {andList(refs(job))}</p><h2>{jobWords(job, look)}</h2><p>{[one ? g?.colour : '', placeWords(look), job.stitches ? `${Math.round(job.stitches).toLocaleString('en-GB')} stitches` : ''].filter(Boolean).join('. ') || 'No design details yet'}.</p>{sizes.length > 0 && <p className="mk-sizes">{sizes.slice(0, 8).map((s) => <span key={s}>{s}</span>)}{sizes.length > 8 && <span>and {sizes.length - 8} more</span>}</p>}</div>
        {job.n <= 120 && <div className="mk-pips" role="img" aria-label={`${made} of ${job.n} made`}>{Array.from({ length: loads }, (_, l) => <span key={l} className={k.heads > 1 && l === next.no - 1 && made < job.n ? 'now' : ''}>{Array.from({ length: Math.min(k.heads, job.n - l * k.heads) }, (_, i) => { const at = l * k.heads + i; return <i key={i} className={at < made ? 'made' : at < next.to && job.running ? 'now' : ''} />; })}</span>)}</div>}
        <p className="mk-count" aria-live="polite">{made} made, {Math.max(0, job.n - made)} to go</p>
        {job.blocked && <div className="callout" role="alert">Held up: {job.blocked}</div>}
        {!job.running && !job.blocked && <ShelfAsk orders={job.steps.map((s) => ({ id: s.order_id, ref: s.order_ref }))} />}
        {!canAct ? <div className="callout" role="status">Your login can look but not start jobs. Ask a manager.</div> : asking ? <div className="mk-ask"><h3>Who is making this?</h3><div>{crew.workers.map((w) => <Button key={w.id} disabled={busy || trained(crew.skills, w.id, k.method_code) === 'never'} onClick={() => void start(w.id)}>{w.name}</Button>)}<Button variant="ghost" onClick={() => setAsking(false)}>Never mind</Button></div></div>
          : !job.running ? <button type="button" className="btn primary mk-big" disabled={busy || !!job.blocked} onClick={() => (me ? void start(me.id) : setAsking(true))}>{busy ? 'Starting…' : made > 0 ? 'Carry on with this job' : 'Start this job'}</button>
            : <button type="button" className="btn primary mk-big" disabled={busy} onClick={() => void count(next.to)}>{next.label}</button>}
        {canAct && !asking && (wrong === 'ask' ? <div className="mk-acts"><Button onClick={() => setWrong('spoiled')}>One is spoiled</Button><Button onClick={() => { void stop('The machine stopped', 'The job is stopped'); setWrong('stopped'); }}>The machine stopped</Button><Button onClick={() => setWrong('garment')}>Wrong garment or size</Button>{job.running && <Button onClick={() => setWrong('short')}>Finish with fewer</Button>}<Button variant="ghost" onClick={() => setWrong(null)}>Never mind</Button></div>
          : <div className="mk-acts"><Button onClick={() => setWrong('ask')}>Something’s wrong</Button>{job.running && <Button disabled={busy} onClick={() => void stop('', 'Stopped for now')}>Stop for now</Button>}{job.running && before != null && before < made && <Button disabled={busy} onClick={() => void count(before)}>Take the last count back</Button>}{me && <Button variant="ghost" disabled={busy || !!job.running} onClick={() => setAsking(true)}>{who || job.running ? `${(who ?? me).name} is on this` : `You are ${me.name}. Change`}</Button>}</div>)}
      </div>
      {wrong === 'spoiled' && <NewWasteDialog preset={{ stage: 'in_house', cause: 'misprint', qty: '1', sku: one && g?.sizes.length === 1 ? g.sizes[0].sku ?? '' : '', order_ref: step.order_ref, machine_code: k.code, operator_name: who?.name ?? '', replacement: true }} onClose={() => setWrong(null)} />}
      {wrong === 'stopped' && <ReportDowntimeDialog machine={k.id} onClose={() => setWrong(null)} onReplan={() => void runner.run(sched)} replanning={runner.running === sched.id} />}
      {wrong === 'garment' && <RaiseDialog open me={email} preset={{ category: 'production', orderRef: step.order_ref, description: `Wrong garment or size on the ${k.name}, order ${step.order_ref}: ` }} onClose={() => setWrong(null)} onDone={async () => { setWrong(null); toast.push({ tone: 'good', title: 'The office has been told', body: 'It is on the Exceptions page.' }); await refreshAll(); }} />}
      {wrong === 'short' && <Modal open onClose={() => setWrong(null)} title="Finish with fewer"><div className="stack"><p>{made} of {job.n} are made. The rest will not be made on this job.</p><label className="stack" style={{ gap: 4 }}><span>Why?</span><input className="input" value={why} onChange={(e) => setWhy(e.target.value)} placeholder="e.g. Two were faulty from the supplier" /></label><div className="row"><Button variant="primary" disabled={busy || why.trim().length < 5} onClick={() => void count(made, true, why.trim()).then((ok) => { if (ok) setWrong(null); })}>Finish with {made}</Button><Button variant="ghost" onClick={() => setWrong(null)}>Cancel</Button></div></div></Modal>}
    </section>
  );
}
