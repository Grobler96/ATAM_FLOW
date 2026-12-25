import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { checkNow, overview, trace, type Trace } from './client';
import { HELP, NODES, STATE, WIRES, ago, clock, headline, jobLevel, nodeLevel, order, parse, tally, when, words, type Check, type Job, type Level, type Overview, type Skin, type View } from './lib';

const VIEWS: [View, string][] = [['map', 'System map'], ['vitals', 'Workflows'], ['scan', 'Diagnostics'], ['fails', 'Failures'], ['access', 'Access']];
const TAG: Record<Level, string> = { ok: 'PASS', note: 'NOTE', look: 'LOOK', bad: 'FAIL' };
const REFRESH = 60_000;
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function Rain({ skin }: { skin: Skin }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current, x = c?.getContext('2d'); if (!c || !x || still()) return;
    let cols: number[] = []; const fit = () => { c.width = innerWidth; c.height = innerHeight; cols = Array.from({ length: Math.floor(innerWidth / 20) }, () => Math.floor(Math.random() * innerHeight / 20)); };
    fit(); window.addEventListener('resize', fit); const colour = getComputedStyle(document.body).getPropertyValue('--g');
    const t = window.setInterval(() => { if (document.hidden) return; x.fillStyle = 'rgba(3,8,6,.12)'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = colour; x.font = '16px monospace';
      cols.forEach((y, i) => { x.fillText(String.fromCharCode(0x30a0 + Math.random() * 96), i * 20, y * 20); cols[i] = y * 20 > c.height && Math.random() > 0.97 ? 0 : y + 1; }); }, 80);
    return () => { window.clearInterval(t); window.removeEventListener('resize', fit); };
  }, [skin]);
  return <canvas ref={ref} className="rain" aria-hidden="true" />;
}
const Clock = () => { const [t, set] = useState(Date.now()); useEffect(() => { const i = window.setInterval(() => set(Date.now()), 1000); return () => window.clearInterval(i); }, []); return <span className="clk">{clock(t)}</span>; };
const Row = ({ c }: { c: Check }) => <div className="ck" data-key={c.key}><b className={c.level}>{TAG[c.level]}</b><span><strong>{c.title}</strong><span className="d"> {c.detail}</span></span></div>;

function MapView({ o, sel, pick, scan }: { o: Overview; sel: string; pick: (k: string) => void; scan: () => void }) {
  const h = headline(o), n = NODES[sel], cs = order(o.checks.filter((c) => c.node === sel)), jobs = o.workflows.filter((j) => j.node === sel), top = Math.max(1, ...o.hours.map((x) => x.runs)), quiet = still();
  const failed = o.hours.reduce((a, x) => a + x.failed, 0);
  return <><div className="hd"><div><h1>{h.text}</h1><p className="d">Tap any part to see how it is doing.</p></div><button className="go" onClick={scan}>Run full scan</button></div>
    <div className="mapw"><svg className="map" viewBox="0 0 900 420" role="group" aria-label="How the systems connect">
      {WIRES.map(([a, b], i) => { const A = NODES[a], B = NODES[b], d = `M${A.x} ${A.y}L${B.x} ${B.y}`; return <g key={a + b}><path className="w" d={d} />{!quiet && [0, 1].map((k) => <circle key={k} className="pk" r="5"><animateMotion dur={`${2.4 + i * 0.3}s`} begin={`${-k * 1.3 - i * 0.4}s`} repeatCount="indefinite" path={d} /></circle>)}</g>; })}
      {Object.entries(NODES).map(([k, v]) => { const l = nodeLevel(o, k); return <g key={k} className={`nd ${l}${k === sel ? ' on' : ''}`} data-node={k} role="button" tabIndex={0} aria-pressed={k === sel} aria-label={`${v.name}: ${l === 'ok' ? 'fine' : l === 'look' ? 'worth a look' : 'broken'}`} onClick={() => pick(k)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(k); } }}>
        <rect x={v.x - 105} y={v.y - 38} width="210" height="76" rx="6" /><circle className="dot" cx={v.x - 86} cy={v.y - 19} r="6" /><text x={v.x} y={v.y - 2}>{v.name}</text><text className="s" x={v.x} y={v.y + 22}>{v.sub}</text></g>; })}
    </svg></div>
    <section className="pn" data-testid="node"><h2>{n.name}</h2><div className="cks">{cs.map((c) => <Row key={c.key} c={c} />)}{!cs.length && <p className="d">Nothing is checked here directly.</p>}</div>
      {jobs.length > 0 && <p className="d">{jobs.length} workflows: {jobs.map((j) => j.name).join(', ')}.</p>}</section>
    <section className="pn"><h2>Runs each hour, last 24 hours</h2><div className="hr" role="img" aria-label={`${o.numbers.runs_24h} runs in 24 hours, ${failed} failed`}>{o.hours.map((x) => <i key={x.at} className={x.failed ? 'f' : ''} style={{ height: `${Math.max(2, (x.runs / top) * 100)}%` }} title={`${clock(x.at).slice(0, 5)}: ${x.runs} runs${x.failed ? `, ${x.failed} failed` : ''}`} />)}</div>
      <p className="d">{o.numbers.runs_24h.toLocaleString('en-GB')} runs, {failed ? `${failed} failed` : 'none failed'}. {o.hours_from === 'n8n' ? 'From n8n\'s own history.' : 'Counting only the jobs Flow logs itself, until n8n\'s history is connected.'}</p></section></>;
}
function JobRow({ j }: { j: Job }) {
  return <li className="job"><b className={`led ${jobLevel(j)}`} aria-hidden="true" /><div><strong>{j.name}</strong><span className="d"> {j.how_often ?? 'No timetable set'}</span>{j.message && <p className="bad">{j.message}</p>}{j.no_alert && <p className="look">Sends no alert if it fails</p>}</div>
    <div className="jr"><span className={jobLevel(j)}>{STATE[j.state]}</span><span className="d">{j.last_start ? `Ran ${ago(j.last_start)}` : 'No run on record'}{j.fails_7d ? `, ${j.fails_7d} failed in 7 days` : ''}</span></div></li>;
}
function Workflows({ o }: { o: Overview }) {
  const n = o.numbers;
  return <><div className="hd"><div><h1>{n.workflows_live ? `${n.workflows_live} live workflows` : 'Workflows'}</h1><p className="d">Anything that needs you is at the top of each list.</p></div></div>
    {o.history !== 'ok' && <p className="pn look">Root cannot see n8n's history right now, so it will not say these are fine.</p>}
    <div className="pn nums"><div><b>{n.runs_24h.toLocaleString('en-GB')}</b>runs in 24 hours</div><div><b>{n.orders_open}</b>orders open</div><div><b>{n.problems_open}</b>problems open</div><div><b>{n.database_mb} MB</b>database size</div></div>
    {(['Flow', 'GO', 'Other'] as const).map((a) => { const js = o.workflows.filter((j) => j.app === a); return js.length > 0 && <section className="pn" key={a}><h2>{a === 'GO' ? 'ATAM GO' : a === 'Other' ? 'Not part of GO or Flow' : 'Flow'}</h2><ul className="jobs">{js.map((j) => <JobRow key={j.id} j={j} />)}</ul></section>; })}</>;
}
function Failures({ o }: { o: Overview }) {
  const [all, setAll] = useState(false); const list = all ? o.failures : o.failures.slice(0, 12);
  return <><div className="hd"><div><h1>{o.failures.length ? 'Recent failures' : 'No failures on record'}</h1><p className="d">Up to 60, from the last 30 days. {o.history === 'ok' ? 'n8n itself keeps about two weeks.' : 'Only the ones that raised an alert, until n8n\'s history is connected.'}</p></div></div>
    {list.length > 0 && <ul className="pn fl">{list.map((f) => <li key={f.id}><div className="ft"><strong>{f.name}</strong><span className="d">{when(f.at)}</span></div><p>{f.message ?? 'No reason was recorded.'}</p><p className="d">{[f.node && `Step: ${f.node}`, f.by_hand && 'Run by hand', f.alerted ? 'Alert raised' : 'No alert was raised'].filter(Boolean).join('. ')}. {f.recovered ? <span className="ok">Has worked since.</span> : <span className="look">No successful run seen since.</span>}</p></li>)}</ul>}
    {!all && o.failures.length > 12 && <button onClick={() => setAll(true)}>Show all {o.failures.length}</button>}</>;
}
function Access({ o, out }: { o: Overview; out: () => void }) {
  return <><div className="hd"><div><h1>Only you get in</h1><p className="d">Your password, then a code from your phone. Being an admin in Flow is not enough.</p></div><button onClick={out}>Sign out</button></div>
    <section className="pn"><h2>Your sign-ins</h2><ul className="vis">{o.visits.map((v) => <li key={v.first_at}><span>{when(v.first_at)}</span><span className="d">{v.this_one ? 'This one, open now' : `Last used ${when(v.last_at)}`}</span></li>)}</ul><p className="d">If you see one that was not you, change your password straight away.</p></section>
    <section className="pn"><h2>What Root can do</h2><ul className="pl"><li>It only looks. It cannot change orders, stock, invoices or workflows.</li><li>Closing this tab signs you out.</li><li>Keys are never shown here.</li><li>Anyone who manages the database account itself could still read what is stored in it.</li></ul></section></>;
}
const TraceView = ({ t }: { t: Trace }) => <><div className="hd"><div><h1>{t.order_ref}</h1><p className="d">{t.customer_name}</p></div></div>
  <section className="pn"><dl className="tr">{([['Stage', words(t.order_status)], ['Due', t.due_date ? `${new Date(t.due_date).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}${t.is_overdue ? ', overdue' : ''}` : 'Not set'], ['Garments', `${t.total_units}${t.units_short ? `, ${t.units_short} still needed` : ', all accounted for'}`], ['Decoration', t.decoration_methods?.map(words).join(', ') || 'Not set'], ['Artwork', words(t.artwork_status)], ['With', t.assigned_to ?? 'Nobody'], ...(t.status_reason ? [['Note', t.status_reason]] : [])] as [string, string][]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></section>
  <section className="pn"><h2>{t.problems.length ? 'Open problems' : 'No open problems'}</h2>{t.problems.map((p, i) => <p key={i}><strong>{p.type_label}.</strong> <span className="d">{p.description}</span></p>)}</section></>;

export function Console({ out }: { out: (why?: string) => void }) {
  const [o, setO] = useState<Overview | null>(null); const [err, setErr] = useState(''); const [view, setView] = useState<View | 'trace' | 'help'>('map'); const [sel, setSel] = useState('n8n'); const [skin, setSkin] = useState<Skin>(() => { const s = localStorage.getItem('atam-root-skin'); return s === 'ice' || s === 'red' ? s : ''; });
  const [shown, setShown] = useState<number | null>(null); const [scanning, setScanning] = useState(false); const [asked, setAsked] = useState<boolean | null>(null); const [found, setFound] = useState<Trace | null>(null); const [note, setNote] = useState(''); const [line, setLine] = useState(''); const timer = useRef(0);
  useEffect(() => { if (skin) document.body.dataset.skin = skin; else delete document.body.dataset.skin; try { localStorage.setItem('atam-root-skin', skin); } catch { /* private window */ } }, [skin]);

  const load = useCallback(async (): Promise<Overview | null> => {
    try { const d = await overview(); setO(d); setErr(''); return d; }
    catch (e) { const m = e instanceof Error ? e.message : ''; if (/not allowed|jwt/i.test(m)) out('Your sign-in ended. Sign in again.'); else setErr('Root could not refresh. What you see may be out of date.'); return null; }
  }, [out]);
  useEffect(() => { void load(); const t = window.setInterval(() => { if (!document.hidden) void load(); }, REFRESH); const back = () => { if (!document.hidden) void load(); }; document.addEventListener('visibilitychange', back); return () => { window.clearInterval(t); window.clearInterval(timer.current); document.removeEventListener('visibilitychange', back); }; }, [load]);

  const go = (v: View) => { setView(v); setNote(''); window.scrollTo(0, 0); };
  const scan = async () => {
    if (scanning) return; go('scan'); setScanning(true); setShown(0); setAsked(null); window.clearInterval(timer.current);
    const reached = await checkNow(), d = await load(); setAsked(reached);
    if (!d) { setShown(null); setScanning(false); return; }
    if (still()) { setShown(d.checks.length); setScanning(false); return; }
    let i = 0; timer.current = window.setInterval(() => { i += 1; setShown(i); if (i >= d.checks.length) { window.clearInterval(timer.current); setScanning(false); } }, 110);
  };
  const run = async (e: FormEvent) => {
    e.preventDefault(); const c = parse(line); setLine(''); if (!c) return; setNote('');
    if (c.do === 'go') go(c.view); else if (c.do === 'scan') void scan(); else if (c.do === 'skin') setSkin(c.skin); else if (c.do === 'exit') out();
    else if (c.do === 'help') { if (c.note) setNote(`${c.note} Try: ${HELP}`); else { setView('help'); window.scrollTo(0, 0); } }
    else { setNote(`Tracing ${c.order}…`); try { const t = await trace(c.order); if (t) { setFound(t); setView('trace'); setNote(''); window.scrollTo(0, 0); } else setNote(`No open order ${c.order} in Flow.`); } catch { setNote('That order could not be looked up. Try again.'); } }
  };
  const h = o && headline(o); const list = useMemo(() => (o ? (shown === null || scanning ? o.checks : order(o.checks)) : []), [o, shown, scanning]);
  return <><Rain skin={skin} /><div className="app">
    <header><span className="lg">ROOT</span><span className="d st">GO + Flow control</span><div className="r">{h && <span className={h.level} data-testid="headline">● {h.text}</span>}<Clock /><div className="row">{([['', '#3dff8f', 'Green'], ['ice', '#4fdcff', 'Ice'], ['red', '#ff5d5d', 'Red']] as [Skin, string, string][]).map(([s, c, l]) => <button key={l} className="sk" aria-label={`${l} colours`} aria-pressed={skin === s} onClick={() => setSkin(s)}><i style={{ background: c }} /></button>)}</div></div></header>
    <nav aria-label="Sections">{VIEWS.map(([k, l]) => <button key={k} className={view === k ? 'on' : ''} aria-current={view === k ? 'page' : undefined} onClick={() => go(k)}>{l}</button>)}</nav>
    <main>{err && <p className="pn look" role="alert">{err}</p>}{!o ? !err && <p className="d">Reading the systems…</p> : <>
      {view === 'map' && <MapView o={o} sel={sel} pick={setSel} scan={() => void scan()} />}{view === 'vitals' && <Workflows o={o} />}{view === 'fails' && <Failures o={o} />}{view === 'access' && <Access o={o} out={() => out()} />}{view === 'trace' && found && <TraceView t={found} />}
      {view === 'help' && <><div className="hd"><div><h1>Commands</h1><p className="d">Type one below and press Run.</p></div></div><ul className="pn pl">{HELP.split(', ').map((x) => <li key={x} className="g">{x}</li>)}</ul></>}
      {view === 'scan' && <><div className="hd"><div><h1>Diagnostics</h1><p className="d">Checks everything and only looks. It never changes anything.</p></div><button className="go" onClick={() => void scan()} disabled={scanning}>{scanning ? 'Scanning…' : 'Run full scan'}</button></div>
        <section className="pn" id="scan"><div className="cks">{shown === null ? <p className="d">Ready. Press Run full scan, or type scan below.</p> : <>{scanning && shown === 0 && <p className="g">Scanning GO and Flow…</p>}{list.slice(0, shown).map((c) => <Row key={c.key} c={c} />)}</>}</div>
          {shown !== null && !scanning && <div role="status"><h2>{tally(o.checks)}</h2><p className="d">{asked ? `Checked just now, at ${clock(o.at)}.` : `The monitor could not be started by hand, so n8n was last checked on its own 5-minute turn. Everything else was checked at ${clock(o.at)}.`}</p></div>}</section></>}
    </>}</main>
    <aside aria-label="Latest runs"><h3>Latest runs</h3><p className="d">{o?.hours_from === 'n8n' ? 'From n8n' : 'From Flow\'s own log'}</p><ul className="log">{o?.recent.map((r) => <li key={r.id}><b>{clock(r.at)}</b> {r.name} <span className={/error|crash|fail/.test(r.status) ? 'bad' : 'd'}>{/error|crash|fail/.test(r.status) ? 'failed' : r.status === 'success' ? 'finished' : r.status}</span></li>)}</ul></aside>
    <form className="cmd" onSubmit={(e) => void run(e)}>{note && <p className="note" role="status">{note}</p>}<label htmlFor="cmd">oliver@root:~$</label><input id="cmd" value={line} onChange={(e) => setLine(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="help, scan, trace 637154" /><button className="go">Run</button></form>
  </div></>;
}
