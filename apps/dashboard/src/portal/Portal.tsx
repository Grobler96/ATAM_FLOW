import { PortalDtf } from './PortalDtf';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import { ScanPanel } from '../scan/ScanPanel';
import { parseScan } from '../scan/parse';
import { BUCKET, setNotice, takeNotice, fmtDate, fmtTime, ISSUES, rpc, sb, STATE_LABEL, type Me, type PortalItem, type PortalJob, type PortalJobRow } from './client';
import { uploadProblem } from './messages';
import { SheetFacts, type SheetFactsData } from '../components/SheetFacts';
import { downloadPackZip, groupForPack, sheetColours, type PackSource } from '../lib/packZip';

const Err = ({ m }: { m: string }) => <div className="callout" style={{ borderColor: 'rgba(255,107,107,.5)', background: 'var(--critical-soft)' }} role="alert">{m}</div>;
const Pill = ({ s }: { s: string }) => <span className="chip on" style={{ cursor: 'default' }}>{STATE_LABEL[s] ?? s}</span>;
const useHash = () => { const [h, setH] = useState(location.hash); useEffect(() => { const f = () => setH(location.hash); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []); return h; };

export function Portal() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => { void sb.auth.getSession().then(({ data }) => setSession(data.session)); const { data } = sb.auth.onAuthStateChange((_e, s) => setSession(s)); return () => data.subscription.unsubscribe(); }, []);
  if (session === undefined) return <Shell><p className="dim">Loading…</p></Shell>;
  if (!session) return <SignIn />;
  return <Signed />;
}

// Signs the decorator out after a stretch with no activity, and keeps the server's activity clock fresh while they are working.
function useIdleSignOut(minutes: number | undefined) {
  useEffect(() => {
    if (!minutes || minutes <= 0) return;
    const limit = minutes * 60_000; let last = Date.now(); let beat = Date.now(); let gone = false;
    const leave = () => { if (gone) return; gone = true; setNotice(`You were signed out after ${minutes} minutes of inactivity. Please sign in again.`); void sb.auth.signOut(); };
    const touch = () => { const now = Date.now(); if (now - last > limit) { leave(); return; } last = now; if (now - beat > 4 * 60_000) { beat = now; void rpc('portal_whoami'); } };
    const check = () => { if (Date.now() - last > limit) leave(); };
    const ev = ['pointerdown', 'keydown', 'touchstart', 'scroll'] as const;
    ev.forEach((e) => addEventListener(e, touch, { passive: true })); const vis = () => { if (document.visibilityState === 'visible') check(); }; document.addEventListener('visibilitychange', vis); const t = setInterval(check, Math.max(500, Math.min(20_000, limit / 4)));
    return () => { ev.forEach((e) => removeEventListener(e, touch)); document.removeEventListener('visibilitychange', vis); clearInterval(t); };
  }, [minutes]);
}

function Shell({ children, who, onOut }: { children: React.ReactNode; who?: string; onOut?: () => void }) {
  return (
    <div style={{ maxWidth: 860, margin: '0 auto', padding: '16px 16px 64px' }}>
      <header className="row wrap" style={{ gap: 12, marginBottom: 16 }}><b className="grow" style={{ fontSize: 20 }}>ATAM decorator portal</b>{who && <span className="muted">{who}</span>}{onOut && <button className="chip" onClick={onOut}>Sign out</button>}</header>
      {children}
    </div>
  );
}

function SignIn() {
  const [email, setEmail] = useState(''); const [notice] = useState<string | null>(() => takeNotice()); const [sent, setSent] = useState(false); const [code, setCode] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  async function send(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    // Invite-only: never create an account from here. An address that has not been invited gets no email, and sees exactly the same message, so nobody can use this page to find out who is invited.
    const { error } = await sb.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: location.origin + location.pathname, shouldCreateUser: false } });
    setBusy(false);
    if (error && !(error.status === 422 || /signups? not allowed|not found/i.test(error.message))) setErr(error.message); else setSent(true);
  }
  async function verify(e: FormEvent) { e.preventDefault(); setBusy(true); setErr(null); const { error } = await sb.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' }); setBusy(false); if (error) setErr('That code did not work. Check it and try again.'); }
  return (
    <main className="so-stage">
      <div className="so-bg" aria-hidden="true"><span className="so-orb a" /><span className="so-orb b" /><span className="so-orb c" /></div>
      <div className="so-grid" aria-hidden="true" />
      <svg className="so-thread" viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="so-grad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#4f8dff" /><stop offset="1" stopColor="#2dd4bf" /></linearGradient></defs>
        <path d="M-40 560 C 180 420, 330 700, 560 540 S 920 300, 1240 420" /><path className="two" d="M-40 250 C 220 340, 360 120, 620 230 S 980 560, 1240 330" /></svg>
      <form className="so-card" onSubmit={sent ? verify : send} aria-labelledby="so-title">
        <div className="so-brand"><span className="so-mark" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 19 L12 4 L20 19 M7.5 14 H16.5" /></svg></span><span><span className="so-name">ATAM</span><span className="so-sub">Decorator portal</span></span></div>
        <h1 id="so-title">Sign in</h1>
        <p className="so-lead">This portal is by invitation only. Use the email address ATAM invited and we will email you a secure sign-in link. There is no password to remember.</p>
        <label className="so-field"><input type="email" autoComplete="username" required placeholder=" " value={email} onChange={(e) => setEmail(e.target.value)} disabled={sent} /><span>Email</span></label>
        {sent && <><div className="so-sent" role="status"><span className="so-tick" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12.5 L10 17.5 L19 7" /></svg></span><span>If that address has been invited, a sign-in link is on its way. Open it on this device. If you were sent a code instead, type it here.</span></div>
          <label className="so-field"><input inputMode="numeric" autoComplete="one-time-code" placeholder=" " value={code} onChange={(e) => setCode(e.target.value)} /><span>Code from the email (if you have one)</span></label></>}
        {notice && <div className="so-sent" role="status" style={{ background: 'rgba(79,141,255,.1)', borderColor: 'rgba(79,141,255,.4)' }}><span>{notice}</span></div>}
        {err && <div className="so-err" role="alert">{err}</div>}
        {!sent ? <button className="so-btn" disabled={busy || !email}>{busy ? <><span className="so-spin" aria-hidden="true" />Sending…</> : 'Email me a sign-in link'}</button>
          : <div className="so-actions"><button className="so-btn" disabled={busy || !code}>Sign in with code</button><button type="button" className="so-btn ghost" onClick={() => { setSent(false); setCode(''); }}>Use a different email</button></div>}
        <p className="so-note"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11 V8 a4 4 0 0 1 8 0 v3" /></svg><span>Secure one-time link. You will only ever see jobs sent to your company.</span></p>
      </form>
      <p className="so-foot" aria-hidden="true">ATAM Workwear &middot; Third-party decorators</p>
    </main>
  );
}

function Signed() {
  const [me, setMe] = useState<Me | null>(null); const [err, setErr] = useState<string | null>(null); const hash = useHash();
  useEffect(() => { void rpc<Me>('portal_whoami').then((r) => { if (r.ok) setMe(r.data as Me); else { setErr(r.error ?? 'Could not sign you in.'); void rpc('portal_report_refused'); } }); }, []);
  useIdleSignOut(me?.idle_minutes);
  const out = () => void sb.auth.signOut();
  if (err) return <Shell onOut={out}><div className="panel stack" style={{ padding: 24 }}><h1 style={{ margin: 0 }}>No access</h1><p>{err}</p></div></Shell>;
  if (!me) return <Shell onOut={out}><p className="dim">Loading…</p></Shell>;
  const job = hash.match(/^#\/job\/([\w-]+)/);
  return <Shell who={`${me.user} · ${me.producer}`} onOut={out}>{job ? <JobCard code={job[1]} me={me} /> : hash === '#/dtf' ? <PortalDtf /> : <Jobs />}</Shell>;
}

function Jobs() {
  const [scanning, setScanning] = useState(false); const [scanMsg, setScanMsg] = useState<string | null>(null);
  const [rows, setRows] = useState<PortalJobRow[] | null>(null); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { void rpc<PortalJobRow[]>('portal_jobs').then((r) => { if (r.ok) setRows(r.data ?? []); else setErr(r.error ?? 'Could not load your jobs.'); }); }, []);
  if (err) return <Err m={err} />;
  if (!rows) return <p className="dim">Loading your jobs…</p>;
  function scanned(text: string) {
    const r = parseScan(text); setScanMsg(null);
    if (r.kind !== 'consignment') { setScanMsg('That code is not a parcel label from ATAM. Scan the label on the parcel, or type the TP number on it.'); return; }
    if (!(rows ?? []).some((j) => j.code === r.ref)) { setScanMsg(`${r.ref} is not one of your jobs. Check you have the right parcel.`); return; }
    setScanning(false); location.hash = '#/job/' + r.ref;
  }
  const groups: [string, (r: PortalJobRow) => boolean][] = [['Needs your attention', (r) => ['to_accept', 'accepted'].includes(r.state)], ['In progress', (r) => ['checked_in', 'in_production', 'ready_to_ship'].includes(r.state)], ['Sent back', (r) => r.state === 'sent_back'], ['Complete', (r) => ['done', 'declined'].includes(r.state)]];
  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row wrap" style={{ justifyContent: 'space-between', gap: 8 }}><h1 style={{ margin: 0 }}>Your work</h1><a className="btn" href="#/dtf">DTF prints</a>{!scanning && <button className="btn" onClick={() => { setScanning(true); setScanMsg(null); }}>Scan a parcel label</button>}</div>
      {scanning && <section className="panel stack" style={{ padding: 16, gap: 8 }} aria-label="Scan a parcel label"><ScanPanel hint="Scan the barcode or QR code on the parcel label to open that job." onScan={scanned} onClose={() => { setScanning(false); setScanMsg(null); }} />{scanMsg && <Err m={scanMsg} />}</section>}
      {rows.length === 0 && <div className="callout" role="status">Nothing has been sent to you yet. Jobs appear here as soon as ATAM sends the goods.</div>}
      {groups.map(([title, test]) => { const list = rows.filter(test); if (!list.length) return null; return (
        <section key={title} className="stack" style={{ gap: 8 }}><h2 style={{ margin: 0, fontSize: 16 }}>{title}</h2>
          {list.map((r) => (
            <a key={r.code} className="panel stack" href={'#/job/' + r.code} style={{ padding: 14, gap: 6, textDecoration: 'none', color: 'inherit' }}>
              <div className="row wrap" style={{ gap: 10 }}><b className="mono">{r.code}</b><Pill s={r.state} />{r.unread > 0 && <span className="chip">New message</span>}<span className="grow" /><span className="dim">Due {fmtDate(r.expected_return_date)}</span></div>
              <div>{(r.orders ?? []).map((o) => `${o.order_ref}${o.customer ? ' · ' + o.customer : ''}`).join('  |  ')}</div>
              <span className="dim">{r.units} unit(s){r.direct_to_customer ? ' · ship straight to the customer' : ''}</span>
            </a>))}
        </section>); })}
    </div>
  );
}

function JobCard({ code, me }: { code: string; me: Me }) {
  const [job, setJob] = useState<PortalJob | null>(null); const [err, setErr] = useState<string | null>(null); const [urls, setUrls] = useState<Record<string, string>>({});
  const load = useCallback(async () => { const r = await rpc<PortalJob>('portal_job', { p_code: code }); if (!r.ok) { setErr(r.error ?? 'Could not load this job.'); return; } setJob(r.data as PortalJob); setErr(null); }, [code]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (!job) return; void Promise.all(job.evidence.map(async (e) => { const { data } = await sb.storage.from(BUCKET).createSignedUrl(e.path, 3600); return [e.id, data?.signedUrl ?? ''] as const; })).then((p) => setUrls(Object.fromEntries(p))); }, [job]);
  if (err) return <div className="stack"><a href="#/">← All jobs</a><Err m={err} /></div>;
  if (!job) return <p className="dim">Loading…</p>;
  return (
    <div className="stack" style={{ gap: 16 }}>
      <a href="#/">← All jobs</a>
      <div className="row wrap" style={{ gap: 10 }}><h1 style={{ margin: 0 }} className="mono">{job.code}</h1><Pill s={job.state} /></div>
      <div className="dim">Sent {fmtDate(job.dispatch_date)} · due back {fmtDate(job.expected_return_date)}{job.tracking_in ? ` · tracking in: ${job.carrier_in ?? ''} ${job.tracking_in}` : ''}</div>
      {job.instructions && <div className="callout" role="note"><b className="callout-h">Instructions for your work</b><div>{job.instructions}</div></div>}
      {job.direct_to_customer && job.ship_to && job.ship_to.length > 0 && <section className="callout" role="note" aria-label="Where to send it" data-testid="ship-to"><b className="callout-h">Where to send it</b>
        <p className="muted" style={{ margin: '2px 0 6px' }}>This job goes straight to the customer. Do not send it back to ATAM.</p>
        {job.ship_to.map((t) => <div key={t.order_ref} style={{ marginBottom: 8 }}><div><b>{t.order_ref}</b>{t.customer ? ` · ${t.customer}` : ''}</div>{t.address ? <div style={{ whiteSpace: 'pre-line' }}>{t.address}</div> : <div className="warn">We do not have a delivery address for this one yet. Message us before you ship it.</div>}{t.shipping_method && <div className="dim">Delivery method: {t.shipping_method}</div>}</div>)}</section>}
      {job.declined_reason && <div className="callout" role="status">You declined this job: {job.declined_reason}. Message us if that has changed.</div>}
      <Items items={job.items} />
      <JobPack code={job.code} />
      <Actions job={job} me={me} onDone={load} />
      {['checked_in', 'in_production', 'ready_to_ship'].includes(job.state) && <Spoilage job={job} me={me} />}
      {job.evidence.length > 0 && <section className="stack" style={{ gap: 8 }}><h2 style={{ margin: 0, fontSize: 16 }}>Photos</h2><div className="row wrap" style={{ gap: 8 }}>{job.evidence.map((e) => (urls[e.id] ? <a key={e.id} href={urls[e.id]} target="_blank" rel="noreferrer" title={e.caption ?? ''}><img src={urls[e.id]} alt={e.caption ?? 'Photo'} style={{ width: 96, height: 96, objectFit: 'cover', borderRadius: 8 }} /></a> : null))}</div></section>}
      <Messages job={job} onDone={load} />
      {job.history.length > 0 && <section className="stack" style={{ gap: 4 }}><h2 style={{ margin: 0, fontSize: 16 }}>History</h2><ul className="plain">{job.history.map((h, i) => <li key={i}><span className="dim">{fmtTime(h.at)}</span> · {h.event.replace(/_/g, ' ')}{h.note ? ` · ${h.note}` : ''}</li>)}</ul></section>}
    </div>
  );
}

interface PackArt { area: string; process: string | null; version: number | null; file_format: string | null; file: string | null; file_name: string | null; stitch_count: number | null; width_mm: number | null; height_mm: number | null; placement: string | null; approval: string | null; content_hash?: string | null; deco_line_id?: string | null; sheet?: (SheetFactsData & { file_name?: string | null; product_name?: string | null }) | null }
interface PackLine { product: string | null; sku_base: string | null; colour: string | null; methods: string[] | null; placement: string | null; sizes: { size: string; qty: number }[]; total_qty: number }
interface Pack { pack_ref: string; version: number; order_ref: string; due_date: string | null; instructions: string | null; lines: PackLine[]; artwork: PackArt[] }

// The job pack for this job: what to make and where, the current artwork files to download, and the specs. Always the latest version.
function JobPack({ code }: { code: string }) {
  const [packs, setPacks] = useState<Pack[] | null>(null); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => { void rpc<{ packs: Pack[] }>('portal_job_pack', { p_code: code }).then((r) => { if (r.ok) setPacks(r.data?.packs ?? []); else setPacks([]); }); }, [code]);
  async function download(a: PackArt) {
    if (!a.file) return; setBusy(a.file); setErr(null);
    const { data, error } = await sb.storage.from('artwork').createSignedUrl(a.file, 300, { download: a.file_name ?? true });
    setBusy(null);
    if (error || !data?.signedUrl) { setErr(`Could not get ${a.file_name ?? 'the file'}. Message us and we will send it.`); return; }
    const link = document.createElement('a'); link.href = data.signedUrl; link.download = a.file_name ?? ''; link.rel = 'noreferrer'; document.body.appendChild(link); link.click(); link.remove();
  }
  // One tidy zip per pack: one file for each distinct design, named from the worksheet, with a sheet saying where each goes.
  async function zip(p: Pack) {
    setBusy(`zip:${p.pack_ref}`); setErr(null);
    const src: PackSource[] = p.artwork.filter((a) => a.file).map((a) => ({ path: a.file as string, fileName: a.file_name ?? '', area: a.area, process: a.process, hash: a.content_hash ?? null, lineId: a.deco_line_id ?? null,
      widthMm: a.width_mm ?? a.sheet?.width_mm ?? null, heightMm: a.height_mm ?? a.sheet?.height_mm ?? null, stitches: a.stitch_count ?? null, designName: a.sheet?.file_name ?? null, product: a.sheet?.product_name ?? null, colours: sheetColours(a.sheet) }));
    const r = await downloadPackZip(p.order_ref, src, async (path) => { const { data } = await sb.storage.from('artwork').createSignedUrl(path, 300); return data?.signedUrl ?? null; });
    setBusy(null); if (!r.ok) setErr(`${r.error ?? 'The zip could not be made.'} Message us and we will send the files.`);
  }
  if (!packs || packs.length === 0) return null;
  return (
    <section className="stack" style={{ gap: 10 }} aria-label="Job pack">
      <h2 style={{ margin: 0, fontSize: 16 }}>Job pack</h2>
      {err && <Err m={err} />}
      {packs.map((p) => (
        <div key={p.pack_ref} className="panel stack" style={{ padding: 14, gap: 10 }}>
          <div className="row wrap" style={{ gap: 10 }}><b>{p.order_ref}</b><span className="dim mono">{p.pack_ref} · version {p.version}</span>{p.due_date && <span className="dim">Due {fmtDate(p.due_date)}</span>}</div>
          {p.instructions && <div className="callout" role="note"><b className="callout-h">Instructions</b><div>{p.instructions}</div></div>}
          {p.lines.length > 0 && <div style={{ overflowX: 'auto' }}><table className="table" style={{ minWidth: 460 }}><thead><tr><th>Item</th><th>Decoration</th><th>Sizes</th><th className="r">Total</th></tr></thead>
            <tbody>{p.lines.map((l, i) => <tr key={i}><td>{l.product ?? l.sku_base}<div className="dim">{l.colour}</div></td><td>{(l.methods ?? []).join(', ')}<div className="dim">{l.placement}</div></td><td>{l.sizes.map((z) => `${z.size} × ${z.qty}`).join(', ')}</td><td className="r">{l.total_qty}</td></tr>)}</tbody></table></div>}
          {p.artwork.some((a) => a.file) && (() => { const n = groupForPack(p.artwork.filter((a) => a.file).map((a) => ({ path: a.file as string, fileName: a.file_name ?? '', area: a.area, process: a.process, hash: a.content_hash ?? null, lineId: null, widthMm: null, heightMm: null, stitches: null, designName: null, product: null, colours: [] }))).length;
            return <div className="callout" role="note" style={{ display: 'grid', gap: 6 }}><b className="callout-h">Everything in one download</b><span>{n} file{n === 1 ? '' : 's'}, one for each design, named from the order sheet, with a list of where each one goes.</span>
              <div><button className="btn primary" disabled={busy === `zip:${p.pack_ref}`} onClick={() => void zip(p)} data-testid="pack-zip">{busy === `zip:${p.pack_ref}` ? 'Preparing…' : 'Download all as a zip'}</button></div></div>; })()}
          {p.artwork.length > 0 ? <div className="stack" style={{ gap: 8 }}>{p.artwork.map((a, i) => (
            <div key={i} className="stack" style={{ gap: 6 }}>
            <div className="row wrap" style={{ gap: 10, justifyContent: 'space-between' }}>
              <span><b>{a.area}</b> <span className="dim">{[a.process, a.file_format?.toUpperCase(), a.version != null ? `version ${a.version}` : null, a.stitch_count ? `${a.stitch_count.toLocaleString('en-GB')} stitches` : null, a.width_mm && a.height_mm ? `${a.width_mm} × ${a.height_mm} mm` : null].filter(Boolean).join(' · ')}</span></span>
              {a.file ? <button className="btn" disabled={busy === a.file} onClick={() => void download(a)} aria-label={`Download ${a.file_name ?? a.area}`}>{busy === a.file ? 'Preparing…' : `Download ${a.file_name ?? 'file'}`}</button> : <span className="dim">File not stored yet. Message us if you need it.</span>}
            </div>
            {a.sheet && <SheetFacts d={a.sheet} />}
            </div>))}</div> : <p className="dim">No artwork files on this pack.</p>}
        </div>))}
    </section>
  );
}

function Items({ items }: { items: PortalItem[] }) {
  return (
    <div style={{ overflowX: 'auto' }}><table className="table" style={{ minWidth: 520 }}>
      <thead><tr><th>Order</th><th>Item</th><th className="r">Sent</th><th className="r">You counted</th></tr></thead>
      <tbody>{items.map((i) => (<tr key={i.item_id}><td><b>{i.order_ref}</b><div className="dim">{i.customer}</div></td><td><span className="mono">{i.sku}</span><div className="dim">{[i.product, i.colour, i.size].filter(Boolean).join(' · ')}</div></td><td className="r">{i.qty_sent}</td>
        <td className="r">{i.counted == null ? '—' : <>{i.counted}{i.damaged ? ` (${i.damaged} damaged)` : ''}{i.issue && <div className="dim">{i.issue_resolved ? 'ATAM has looked at this' : 'Problem reported'}</div>}</>}</td></tr>))}</tbody></table></div>
  );
}

// Direct jobs go to the customer without passing through us, so a photo of the finished goods is required before the job can be marked complete.
function FinishedPhoto({ job, me, onDone }: { job: PortalJob; me: Me; onDone: () => Promise<void> }) {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const have = job.evidence.filter((e) => e.kind === 'finished').length;
  async function add(files: FileList | null) {
    const f = files?.[0]; if (!f) return; setBusy(true); setErr(null);
    const path = `${me.producer_id}/${job.code}/${Date.now()}-finished-${f.name.replace(/[^\w.-]+/g, '_')}`;
    const up = await sb.storage.from(BUCKET).upload(path, f, { contentType: f.type });
    if (up.error) { setBusy(false); setErr(`The photo did not upload: ${uploadProblem(up.error.message)}. Try again.`); return; }
    const r = await rpc('portal_evidence_add', { p_code: job.code, p_item: null, p_path: path, p_kind: 'finished', p_caption: 'Finished goods' });
    setBusy(false); if (!r.ok) { setErr(r.error ?? 'The photo was not saved.'); return; } await onDone();
  }
  return (<div className="stack" style={{ gap: 6 }} data-testid="finished-photo">
    <label className="stack" style={{ gap: 4 }}><span>Photo of the finished goods (needed before you can mark this job complete)</span><input type="file" accept="image/*" capture="environment" disabled={busy} onChange={(e) => void add(e.target.files)} /></label>
    {have > 0 && <p className="good" role="status">{have} finished goods photo{have === 1 ? '' : 's'} added.</p>}{err && <Err m={err} />}</div>);
}

function Actions({ job, me, onDone }: { job: PortalJob; me: Me; onDone: () => Promise<void> }) {
  const [mode, setMode] = useState<null | 'decline' | 'checkin' | 'delay' | 'ship'>(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [note, setNote] = useState(''); const [date, setDate] = useState('');
  async function run(fn: string, args: Record<string, unknown>, after?: () => void) { setBusy(true); setErr(null); const r = await rpc(fn, args); setBusy(false); if (!r.ok) { setErr(r.error ?? 'That did not work.'); return false; } setMode(null); setNote(''); after?.(); await onDone(); return true; }
  const s = job.state; const code = job.code;
  return (
    <section className="panel stack" style={{ padding: 16, gap: 12 }} aria-label="What to do next">
      <h2 style={{ margin: 0, fontSize: 16 }}>What to do next</h2>
      {err && <Err m={err} />}
      {s === 'to_accept' && mode === null && <div className="row wrap"><button className="btn primary" disabled={busy} onClick={() => void run('portal_accept', { p_code: code })}>Accept this job</button><button className="btn" onClick={() => setMode('decline')}>I cannot take this job</button></div>}
      {mode === 'decline' && <div className="stack"><label className="stack" style={{ gap: 4 }}><span>Why can you not take it?</span><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></label><div className="row"><button className="btn primary" disabled={busy || note.trim().length < 5} onClick={() => void run('portal_decline', { p_code: code, p_reason: note })}>Send</button><button className="btn" onClick={() => setMode(null)}>Cancel</button></div></div>}
      {(s === 'to_accept' || s === 'accepted') && mode !== 'decline' && (mode === 'checkin' ? <CheckIn job={job} me={me} onCancel={() => setMode(null)} onDone={async () => { setMode(null); await onDone(); }} /> : <div className="stack" style={{ gap: 6 }}>{s === 'accepted' && <p className="muted">You have accepted this job. When the goods arrive, check them in.</p>}<button className="btn primary" onClick={() => setMode('checkin')}>The goods have arrived: check them in</button></div>)}
      {s === 'checked_in' && mode === null && <div className="row wrap"><button className="btn primary" disabled={busy} onClick={() => void run('portal_stage', { p_code: code, p_stage: 'in_production', p_note: null, p_new_date: null })}>Start production</button><button className="btn" onClick={() => setMode('delay')}>Report a delay</button></div>}
      {s === 'in_production' && mode === null && job.direct_to_customer && <FinishedPhoto job={job} me={me} onDone={onDone} />}
      {s === 'in_production' && mode === null && <div className="row wrap"><button className="btn primary" disabled={busy || (job.direct_to_customer && !job.evidence.some((e) => e.kind === 'finished'))} title={job.direct_to_customer && !job.evidence.some((e) => e.kind === 'finished') ? 'Add a photo of the finished goods first' : ''} onClick={() => void run('portal_stage', { p_code: code, p_stage: 'production_complete', p_note: null, p_new_date: null })}>Production is complete</button><button className="btn" onClick={() => setMode('delay')}>Report a delay</button></div>}
      {s === 'ready_to_ship' && mode === null && <button className="btn primary" onClick={() => setMode('ship')}>{job.direct_to_customer ? 'Record shipping to the customer' : 'Send the goods back to ATAM'}</button>}
      {mode === 'delay' && <div className="stack"><label className="stack" style={{ gap: 4 }}><span>New date you can finish by</span><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label><label className="stack" style={{ gap: 4 }}><span>Why is it delayed?</span><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></label><div className="row"><button className="btn primary" disabled={busy || !date || note.trim().length < 5} onClick={() => void run('portal_stage', { p_code: code, p_stage: 'delayed', p_note: note, p_new_date: date })}>Send</button><button className="btn" onClick={() => setMode(null)}>Cancel</button></div></div>}
      {mode === 'ship' && <Ship job={job} onCancel={() => setMode(null)} onDone={async () => { setMode(null); await onDone(); }} />}
      {['sent_back', 'done'].includes(s) && <p className="muted">{s === 'sent_back' ? `Sent back${job.return_tracking ? ` (tracking ${job.return_tracking})` : job.customer_tracking ? ` (tracking ${job.customer_tracking})` : ''}. ATAM will confirm when it arrives.` : 'This job is complete. Thank you.'}</p>}
    </section>
  );
}

const WHAT: [string, string][] = [['stained', 'Stained or marked'], ['misprint', 'Misprint'], ['machine_fault', 'Machine fault'], ['damaged', 'Damaged during work'], ['wrong_item', 'Wrong item used'], ['other', 'Something else']];
interface SpoilReport { waste_ref: string; sku: string | null; qty: number; reported_at: string; state: string; note: string }

// Spoiled units found while working. It goes to ATAM as a report to review; it changes no stock and no payment by itself.
function Spoilage({ job, me }: { job: PortalJob; me: Me }) {
  const [reports, setReports] = useState<SpoilReport[] | null>(null); const [open, setOpen] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [done, setDone] = useState<string | null>(null);
  const [item, setItem] = useState(job.items[0]?.item_id ?? ''); const [qty, setQty] = useState('1'); const [what, setWhat] = useState(''); const [note, setNote] = useState(''); const [file, setFile] = useState<File | null>(null);
  const load = useCallback(async () => { const r = await rpc<{ reports: SpoilReport[] }>('portal_spoilage', { p_code: job.code }); if (r.ok) setReports(r.data?.reports ?? []); else setReports([]); }, [job.code]);
  useEffect(() => { void load(); }, [load]);
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null); setDone(null); let path: string | null = null;
    if (file) {
      path = `${me.producer_id}/${job.code}/${Date.now()}-${file.name.replace(/[^\w.-]+/g, '_')}`;
      const up = await sb.storage.from(BUCKET).upload(path, file, { contentType: file.type });
      if (up.error) { setBusy(false); setErr(`The photo did not upload: ${uploadProblem(up.error.message)}. Try again, or send the report without it.`); return; }
    }
    const r = await rpc('portal_report_spoilage', { p_code: job.code, p_item: item, p_qty: Number(qty), p_what: what, p_note: note, p_evidence: path });
    setBusy(false); if (!r.ok) { setErr(r.error ?? 'That did not work.'); return; }
    setDone('Thank you. ATAM has your report and will look at it.'); setOpen(false); setQty('1'); setWhat(''); setNote(''); setFile(null); await load();
  }
  const bad = !item || !(Number(qty) > 0) || !what || note.trim().length < 5;
  return (
    <section className="panel stack" style={{ padding: 16, gap: 10 }} aria-label="Spoiled units">
      <div className="row wrap" style={{ justifyContent: 'space-between' }}><h2 style={{ margin: 0, fontSize: 16 }}>Spoiled units</h2>{!open && <button className="btn" onClick={() => { setOpen(true); setDone(null); }}>Report spoiled units</button>}</div>
      {done && <div className="callout" role="status">{done}</div>}
      {open && (
        <form className="stack" style={{ gap: 10 }} onSubmit={submit}>
          <p className="muted">Tell us about any garments spoiled while you work on them. Damage you found when the goods arrived belongs in the check-in.</p>
          <label className="stack" style={{ gap: 2 }}><span>Which item?</span><select className="select" value={item} onChange={(e) => setItem(e.target.value)} aria-label="Spoiled item">{job.items.map((i) => <option key={i.item_id} value={i.item_id}>{i.order_ref} · {i.sku} {[i.colour, i.size].filter(Boolean).join(' ')} (sent {i.qty_sent})</option>)}</select></label>
          <div className="row wrap" style={{ gap: 12 }}>
            <label className="stack" style={{ gap: 2 }}><span>How many units?</span><input className="input" style={{ width: 90 }} inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} aria-label="Units spoiled" /></label>
            <label className="stack grow" style={{ gap: 2 }}><span>What happened?</span><select className="select" value={what} onChange={(e) => setWhat(e.target.value)} aria-label="What happened"><option value="">Choose…</option>{WHAT.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          </div>
          <label className="stack" style={{ gap: 2 }}><span>Tell us more (required)</span><input className="input" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} aria-label="Spoilage note" /></label>
          <label className="stack" style={{ gap: 2 }}><span>Photo (optional)</span><input type="file" accept="image/*" capture="environment" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
          {err && <Err m={err} />}
          <div className="row"><button className="btn primary" disabled={busy || bad}>{busy ? 'Sending…' : 'Send report'}</button><button type="button" className="btn" disabled={busy} onClick={() => setOpen(false)}>Cancel</button></div>
        </form>)}
      {reports && reports.length > 0 && <ul className="plain">{reports.map((r) => <li key={r.waste_ref}><span className="dim">{fmtTime(r.reported_at)}</span> · {r.qty} × <span className="mono">{r.sku ?? 'item'}</span> · {r.state}</li>)}</ul>}
      {reports && reports.length === 0 && !open && !done && <p className="dim">Nothing reported on this job.</p>}
    </section>
  );
}

function CheckIn({ job, me, onCancel, onDone }: { job: PortalJob; me: Me; onCancel: () => void; onDone: () => Promise<void> }) {
  const [rows, setRows] = useState(() => job.items.map((i) => ({ item_id: i.item_id, qty_counted: String(i.qty_sent), qty_damaged: '0', issue: '', note: '' }))); const [files, setFiles] = useState<File[]>([]); const [lineFiles, setLineFiles] = useState<Record<string, File[]>>({}); const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const set = (k: number, patch: Partial<(typeof rows)[number]>) => setRows((p) => p.map((r, i) => (i === k ? { ...r, ...patch } : r)));
  const bad = (k: number) => Number(rows[k].qty_counted) !== job.items[k].qty_sent || Number(rows[k].qty_damaged) > 0;
  async function submit() {
    setBusy(true); setErr(null);
    const items = rows.map((r) => ({ item_id: r.item_id, qty_counted: Number(r.qty_counted), qty_damaged: Number(r.qty_damaged || 0), issue: r.issue || null, note: r.note }));
    const r = await rpc('portal_check_in', { p_code: job.code, p_items: items, p_note: note });
    if (!r.ok) { setBusy(false); setErr(r.error ?? 'That did not work.'); return; }
    for (const f of files) {
      const path = `${me.producer_id}/${job.code}/${Date.now()}-${f.name.replace(/[^\w.-]+/g, '_')}`;
      const up = await sb.storage.from(BUCKET).upload(path, f, { contentType: f.type });
      if (up.error) { setErr(`Goods are checked in, but a photo (${f.name}) did not upload: ${uploadProblem(up.error.message)}. You can add it by message.`); continue; }
      await rpc('portal_evidence_add', { p_code: job.code, p_item: null, p_path: path, p_kind: 'goods_in', p_caption: null });
    }
    for (const [itemId, list] of Object.entries(lineFiles)) {
      for (const f of list) {
        const path = `${me.producer_id}/${job.code}/${Date.now()}-${f.name.replace(/[^\w.-]+/g, '_')}`;
        const up = await sb.storage.from(BUCKET).upload(path, f, { contentType: f.type });
        if (up.error) { setErr(`Goods are checked in, but a photo (${f.name}) did not upload: ${uploadProblem(up.error.message)}. You can add it by message.`); continue; }
        await rpc('portal_evidence_add', { p_code: job.code, p_item: itemId, p_path: path, p_kind: 'goods_in', p_caption: job.items.find((i) => i.item_id === itemId)?.sku ?? null });
      }
    }
    setBusy(false); await onDone();
  }
  return (
    <div className="stack" style={{ gap: 12 }}>
      <p className="muted">Count what actually arrived. If anything is short, damaged or wrong, say so: it goes straight to ATAM.</p>
      {job.items.map((i, k) => (
        <div key={i.item_id} className="panel stack" style={{ padding: 12, gap: 8 }}>
          <div><b>{i.order_ref}</b> · <span className="mono">{i.sku}</span> <span className="dim">{[i.colour, i.size].filter(Boolean).join(' · ')}</span> · sent <b>{i.qty_sent}</b></div>
          <div className="row wrap" style={{ gap: 12 }}>
            <label className="stack" style={{ gap: 2 }}><span>Counted</span><input className="input" style={{ width: 90 }} inputMode="numeric" value={rows[k].qty_counted} onChange={(e) => set(k, { qty_counted: e.target.value })} aria-label={`Counted ${i.sku}`} /></label>
            <label className="stack" style={{ gap: 2 }}><span>Damaged</span><input className="input" style={{ width: 90 }} inputMode="numeric" value={rows[k].qty_damaged} onChange={(e) => set(k, { qty_damaged: e.target.value })} aria-label={`Damaged ${i.sku}`} /></label>
            {bad(k) && <label className="stack grow" style={{ gap: 2 }}><span>What is the problem?</span><select className="select" value={rows[k].issue} onChange={(e) => set(k, { issue: e.target.value })} aria-label={`Problem ${i.sku}`}><option value="">Choose…</option>{ISSUES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>}
          </div>
          <label className="stack" style={{ gap: 2 }}><span className="dim">Photo of this item (optional)</span><input type="file" accept="image/*" multiple capture="environment" aria-label={`Photos of ${i.sku}`} onChange={(e) => setLineFiles((p) => ({ ...p, [i.item_id]: Array.from(e.target.files ?? []) }))} /></label>
          {bad(k) && <label className="stack" style={{ gap: 2 }}><span>Tell us what you can see (required)</span><input className="input" value={rows[k].note} onChange={(e) => set(k, { note: e.target.value })} aria-label={`Note ${i.sku}`} /></label>}
        </div>))}
      <label className="stack" style={{ gap: 4 }}><span>Photos of the whole delivery (optional, helpful if anything is wrong)</span><input type="file" accept="image/*,application/pdf" multiple capture="environment" aria-label="Photos of the delivery" onChange={(e) => setFiles(Array.from(e.target.files ?? []))} /></label>
      {files.length + Object.values(lineFiles).reduce((n, l) => n + l.length, 0) > 0 && <span className="dim">{files.length + Object.values(lineFiles).reduce((n, l) => n + l.length, 0)} file(s) will be uploaded.</span>}
      <label className="stack" style={{ gap: 4 }}><span>Anything else? (optional)</span><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></label>
      {err && <Err m={err} />}
      <div className="row"><button className="btn primary" disabled={busy || rows.some((r, k) => bad(k) && r.note.trim().length < 5)} onClick={() => void submit()}>{busy ? 'Sending…' : rows.some((_, k) => bad(k)) ? 'Check in and report the problem' : 'Check in: all correct'}</button><button className="btn" disabled={busy} onClick={onCancel}>Cancel</button></div>
    </div>
  );
}

function Ship({ job, onCancel, onDone }: { job: PortalJob; onCancel: () => void; onDone: () => Promise<void> }) {
  const [carrier, setCarrier] = useState(''); const [tracking, setTracking] = useState(''); const [note, setNote] = useState(''); const [qty, setQty] = useState(() => job.items.map((i) => String(i.qty_outstanding || i.qty_sent)));
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const short = !job.direct_to_customer && job.items.some((i, k) => Number(qty[k]) < (i.qty_outstanding || i.qty_sent));
  async function go() { setBusy(true); setErr(null); const r = await rpc('portal_ship', { p_code: job.code, p_items: job.items.map((i, k) => ({ item_id: i.item_id, qty_shipped: Number(qty[k]) })), p_carrier: carrier, p_tracking: tracking, p_note: note }); setBusy(false); if (!r.ok) { setErr(r.error ?? 'That did not work.'); return; } await onDone(); }
  return (
    <div className="stack" style={{ gap: 10 }}>
      {!job.direct_to_customer && job.items.map((i, k) => <label key={i.item_id} className="row wrap" style={{ gap: 10 }}><span className="grow"><b>{i.order_ref}</b> · <span className="mono">{i.sku}</span></span><span>Units sent</span><input className="input" style={{ width: 90 }} inputMode="numeric" value={qty[k]} onChange={(e) => setQty((p) => p.map((v, j) => (j === k ? e.target.value : v)))} aria-label={`Units sent ${i.sku}`} /></label>)}
      <label className="stack" style={{ gap: 2 }}><span>Courier</span><input className="input" value={carrier} onChange={(e) => setCarrier(e.target.value)} /></label>
      <label className="stack" style={{ gap: 2 }}><span>Tracking reference</span><input className="input" value={tracking} onChange={(e) => setTracking(e.target.value)} /></label>
      {short && <Err m="You are sending fewer units than expected. Please say what is happening with the rest." />}
      <label className="stack" style={{ gap: 2 }}><span>Note{short ? ' (required)' : ' (optional)'}</span><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></label>
      {err && <Err m={err} />}
      <div className="row"><button className="btn primary" disabled={busy || carrier.trim().length < 2 || tracking.trim().length < 3 || (short && note.trim().length < 5)} onClick={() => void go()}>{busy ? 'Saving…' : 'Confirm shipped'}</button><button className="btn" onClick={onCancel}>Cancel</button></div>
    </div>
  );
}

function Messages({ job, onDone }: { job: PortalJob; onDone: () => Promise<void> }) {
  const [text, setText] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  async function send(e: FormEvent) { e.preventDefault(); setBusy(true); setErr(null); const r = await rpc('portal_message', { p_code: job.code, p_body: text }); setBusy(false); if (!r.ok) { setErr(r.error ?? 'That did not work.'); return; } setText(''); await onDone(); }
  return (
    <section className="stack" style={{ gap: 8 }}>
      <h2 style={{ margin: 0, fontSize: 16 }}>Messages with ATAM</h2>
      {job.messages.length === 0 ? <p className="dim">No messages yet. Ask a question here and we will reply on this job.</p> : <div className="stack" style={{ gap: 6 }}>{job.messages.map((m, i) => <div key={i} className="panel" style={{ padding: 10, marginLeft: m.side === 'producer' ? 32 : 0, marginRight: m.side === 'producer' ? 0 : 32 }}><div className="dim">{m.side === 'producer' ? 'You' : 'ATAM'} · {fmtTime(m.at)}</div><div>{m.body}</div></div>)}</div>}
      <form className="row" style={{ gap: 8 }} onSubmit={send}><input className="input grow" value={text} maxLength={2000} placeholder="Write a message" aria-label="Message" onChange={(e) => setText(e.target.value)} /><button className="btn primary" disabled={busy || !text.trim()}>Send</button></form>
      {err && <Err m={err} />}
    </section>
  );
}
