import { useEffect, useMemo, useState } from 'react';
import { Garment } from '../components/catalogue/Garment';
import { DesignPic, OnGarment } from '../components/ready/DesignPic';
import { WorksheetButton } from '../components/WorksheetButton';
import { useView } from '../data/store';
import { useToast } from '../ui/overlay';
import { Button, ErrorState, SkeletonRows } from '../ui/primitives';
import { downloadFile } from '../lib/artworkFiles';
import { dueWords } from '../lib/gettingReady';
import { jobLine, tabletJobs, type Craft, type Place, type TabletJob } from '../lib/tabletJobs';
import type { OrderLineRow, OrderRow, QueueRow } from '../data/types';
import type { ArtworkFileRow } from '../lib/proofs';
import type { DtfItemRow } from '../lib/preproduction';
import type { WorksheetDesignRow } from '../lib/worksheetDesigns';

// Embroidery and DTF jobs on the warehouse tablet: pick a job, see where the logo goes, take the stitch file or print the worksheet. Read-only: nothing here changes an order.
const WORDS: Record<Craft, { title: string; base: string; sub: string; ready: string; none: string }> = {
  embroidery: { title: 'Embroidery', base: '#/embroidery', sub: 'Ready means the garments and the stitch file are both here. Soonest first.', ready: 'Ready to sew', none: 'No embroidery is ready to sew' },
  dtf: { title: 'DTF jobs', base: '#/press', sub: 'Ready means the garments and the prints are both here. Soonest first.', ready: 'Ready to press', none: 'No DTF jobs are ready to press' } };

export function useTabletJobs() {
  const queue = useView<QueueRow>('ui_production_queue'), lines = useView<OrderLineRow>('ui_order_lines'), files = useView<ArtworkFileRow>('ui_artwork_files'), sheet = useView<WorksheetDesignRow>('ui_worksheet_designs'), dtf = useView<DtfItemRow>('ui_dtf_items');
  const all = [queue, lines, files, sheet, dtf], rows = useMemo(() => ({ queue: queue.rows, lines: lines.rows, files: files.rows, sheet: sheet.rows, dtf: dtf.rows }), [queue.rows, lines.rows, files.rows, sheet.rows, dtf.rows]);
  const jobs = useMemo(() => ({ embroidery: tabletJobs('embroidery', rows), dtf: tabletJobs('dtf', rows) }), [rows]);
  return { jobs, loading: all.some((v) => v.loading), error: all.find((v) => v.error && v.at === null)?.error ?? null, retry: () => void Promise.all(all.map((v) => v.refresh())) };
}

// The two coloured buttons on the first page.
export function JobTiles() {
  const t = useTabletJobs();
  const say = (l: readonly TabletJob[], word: string) => { if (t.error) return 'Could not load the jobs'; if (t.loading) return 'Loading…'; const n = l.filter((j) => j.state !== 'waiting').length, w = l.length - n; return `${n || 'None'} ready to ${word}${w ? `, ${w} waiting` : ''}`; };
  return <div className="tablet-tiles">
    <a className="tablet-tile sew" href="#/embroidery"><Garment shape="polo" colour="White" height={104} /><b>Embroidery</b><span>{say(t.jobs.embroidery, 'sew')}</span></a>
    <a className="tablet-tile press" href="#/press"><Garment shape="tee" colour="White" height={104} /><b>DTF jobs</b><span>{say(t.jobs.dtf, 'press')}</span></a>
  </div>;
}

export function Due({ iso }: { iso: string | null }) { const d = dueWords(iso); return <b className={`tablet-due${d.late ? ' late' : ''}`}>{iso ? (d.late ? `Late, ${d.text}` : `Due ${d.text}`) : d.text}</b>; }

function Row({ job, base }: { job: TabletJob; base: string }) {
  const g = job.garments[0];
  return <a className={`tablet-job ${job.state}`} href={`${base}/${job.ref}`}><Garment shape={g?.shape ?? 'box'} colour={g?.colour ?? ''} height={72} />
    <span className="grow"><b>{job.ref}, {job.customer}</b><span className="dim">{jobLine(job)}</span>{job.why.length > 0 && <span className="tablet-why">{job.why.join(' ')}</span>}</span><Due iso={job.due} /></a>;
}

export function JobList({ craft }: { craft: Craft }) {
  const t = useTabletJobs(), w = WORDS[craft], l = t.jobs[craft], of = (s: TabletJob['state']) => l.filter((j) => j.state === s), ready = of('ready'), running = of('running'), waiting = of('waiting');
  const part = (title: string, rows: TabletJob[]) => rows.length > 0 && <section className="stack" style={{ gap: 10 }} aria-label={title}><h2>{title} <span className="dim">{rows.length}</span></h2>{rows.map((j) => <Row key={j.id} job={j} base={w.base} />)}</section>;
  return <div className="stack" style={{ gap: 20 }}>
    <div className="page-head"><div><a href="#/" className="tablet-back">← Back</a><h1>{w.title}</h1><p>{w.sub}</p></div></div>
    {t.error ? <ErrorState message={t.error} onRetry={t.retry} /> : t.loading ? <SkeletonRows /> : <>
      {part('Being made now', running)}
      {ready.length > 0 ? part(w.ready, ready) : <div className="tablet-none"><b>{w.none}.</b>{waiting.length > 0 && <span className="dim">The ones below say what they are waiting for.</span>}</div>}
      {part('Not ready yet', waiting)}</>}
  </div>;
}

export function JobPage({ craft, orderRef }: { craft: Craft; orderRef: string }) {
  const t = useTabletJobs(), w = WORDS[craft], job = t.jobs[craft].find((j) => j.ref === orderRef);
  return <div className="stack" style={{ gap: 18 }}>
    <a href={w.base} className="tablet-back">← All {craft === 'dtf' ? 'DTF jobs' : 'embroidery'}</a>
    {t.error ? <ErrorState message={t.error} onRetry={t.retry} /> : t.loading ? <SkeletonRows /> : job ? <One key={job.id} job={job} craft={craft} /> : <div className="tablet-none"><b>{orderRef} is not on this list.</b><span className="dim">It may be finished, or it may not need {craft === 'dtf' ? 'DTF' : 'embroidery'}.</span></div>}
  </div>;
}

const gap = (what: string) => <span className="tablet-gap">{what}</span>;
function One({ job, craft }: { job: TabletJob; craft: Craft }) {
  const orders = useView<OrderRow>('ui_orders'), order = orders.rows.find((o) => o.id === job.id), [key, setKey] = useState<string | null>(null), p = job.places.find((x) => x.key === key) ?? job.places[0];
  const list = p?.garments.length ? p.garments : job.garments, [g, setG] = useState(0), shown = list[g] ?? list[0]; useEffect(() => { setG(0); }, [p?.key]);
  return <>
    <header className="tablet-title"><div><h1>{job.ref}, {job.customer}</h1><p>{jobLine(job)}</p></div><Due iso={job.due} /></header>
    {job.why.length > 0 && <div className="tablet-wait" role="status"><b>{job.state === 'running' ? 'Check this first' : 'Not ready yet'}</b><span>{job.why.join(' ')}</span></div>}
    {job.places.length > 1 && <div className="tablet-places" role="group" aria-label="Which logo">{job.places.map((x) => <button key={x.key} type="button" aria-pressed={x.key === p?.key} onClick={() => setKey(x.key)}><span className="tablet-chip"><DesignPic path={x.path} thumb={x.thumb} /></span><span><b>{x.area}</b>{x.n} {x.n === 1 ? 'garment' : 'garments'}</span></button>)}</div>}
    <div className="tablet-two">
      <figure className="tablet-pic"><OnGarment design={p} garment={shown} height={320} />
        <figcaption>{p && <b>{p.area}{p.size && !(craft === 'dtf' && p.sizeIsFile) ? `, ${p.size}` : ''}</b>}<span>{p?.position ?? 'The picture is a guide. Flow has no measurements for where it goes.'}</span></figcaption></figure>
      <div className="tablet-facts">
        {p ? <Facts p={p} craft={craft} /> : <p>{craft === 'dtf' ? 'Flow has no prints for this order.' : 'Flow has no logos for this order.'}</p>}
        <div className="tablet-do">{craft === 'embroidery' && p && <Dst p={p} />}{order && <WorksheetButton order={order} />}</div>
      </div>
    </div>
    <section className="stack" style={{ gap: 10 }} aria-label="Garments"><h2>{job.places.length > 1 ? 'Garments with this logo' : 'Garments'}</h2>
      {list.map((x, i) => <button key={x.key} type="button" className="tablet-garment" aria-pressed={list.length > 1 ? x === shown : undefined} disabled={list.length < 2} onClick={() => setG(i)}><Garment shape={x.shape} colour={x.colour} height={58} />
        <span className="grow"><b>{x.name}</b><span className="dim">{[x.colour, `${x.qty} in all`].filter(Boolean).join(', ')}</span></span>
        <span className="tablet-sizes">{x.sizes.map((s) => <span key={s.size}>{s.size} <b>{s.qty}</b></span>)}</span></button>)}
    </section>
  </>;
}

function Facts({ p, craft }: { p: Place; craft: Craft }) {
  if (craft === 'dtf') return <dl>
    <dt>Prints here</dt><dd>{p.prints ? `${p.prints.here} of ${p.prints.need}` : gap('Not known')}</dd>
    <dt>{p.size && p.sizeIsFile ? 'Print file size' : 'Print size'}</dt><dd>{p.size ?? gap('Not in Flow')}</dd>
    <dt>Put it</dt><dd>{p.area}{p.position ? `, ${p.position}` : ''}</dd></dl>;
  return <>
    <div><h2>Thread colours, in order</h2>{p.threads.length ? <ol className="tablet-threads">{p.threads.map((t, i) => <li key={i} className={t.madeira ? '' : 'odd'}><i>{i + 1}</i><span><b>{t.code}</b>{t.name ? ` ${t.name}` : ''}<small>{t.brand}</small></span></li>)}</ol> : <p>{gap('Flow has no thread list for this logo.')}</p>}
      {p.offBrand.length > 0 && <p className="tablet-odd">Not a Madeira thread: {p.offBrand.join(', ')}. Check it before sewing.</p>}</div>
    <dl><dt>Stitches</dt><dd>{p.stitches ? p.stitches.toLocaleString('en-GB') : gap('Not in Flow')}</dd><dt>Size</dt><dd>{p.size ?? gap('Not in Flow')}</dd><dt>File</dt><dd className="tablet-file">{p.held ? p.file : gap('No DST in Flow')}</dd></dl>
    {p.odd && <p className="tablet-odd" role="alert">This stitch file is {p.odd}, but the production sheet says {p.size}. Check it is the right file before sewing.</p>}</>;
}

function Dst({ p }: { p: Place }) {
  const [busy, setBusy] = useState(false), toast = useToast();
  async function get() {
    if (!p.path) return; setBusy(true); const done = await downloadFile(p.path, p.file).catch(() => false); setBusy(false);
    toast.push(done ? { tone: 'good', title: 'Saving the DST file', body: p.file } : { tone: 'bad', title: 'The file could not be opened', body: 'Check the connection and try again.' });
  }
  return <Button variant="primary" disabled={!p.held || busy} onClick={() => void get()}>{busy ? 'Getting the file…' : p.held ? 'Download DST file' : 'No DST file to download'}</Button>;
}
