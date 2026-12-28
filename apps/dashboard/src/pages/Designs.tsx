import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, ErrorState, Skeleton } from '../ui/primitives';
import { Modal, useToast } from '../ui/overlay';
import { refreshAll, useView } from '../data/store';
import { useCtx } from '../data/context';
import { href, navigate, type Route } from '../router';
import { plural } from '../lib/domain';
import type { DriveFileRow, OrderLineRow } from '../data/types';
import { garmentsOf } from '../lib/orderBoard';
import { answerDesign, choices, factsOf, GROUPS, KIND_WORDS, question, STATE_NAME, undoAnswer, type Choice, type Design, type DesignState, type Kind } from '../lib/designs';
import { ArtworkDrawer } from '../components/ArtworkDrawer';
import { DesignPic, OnGarment } from '../components/ready/DesignPic';
import { useReady } from '../components/ready/useDesigns';
import { EmbroideryDialog } from '../components/EmbroideryDialog';
import { DesignThreads, DesignTime } from '../components/ready/DesignTime';
import { nameOf, type DesignRepeatRow } from '../lib/designTimes';

// Designs: every design once, however many orders use it. One answer here covers all of them. Nothing is sent to a customer from this page.
const AFTER: Record<Choice['answer'], DesignState> = { approve: 'ok', swatch: 'swatch', customer: 'customer', change: 'change', again: 'new' };
const MORE: [string, string][] = [['Order by order', 'artwork/orders'], ['Customer proofs', 'artwork/proofs'], ['Job packs', 'artwork/packs'], ['Older versions', 'artwork/versions'], ['Embroidery by order', 'embroidery'], ['Swatch emails', 'embroidery/templates'], ['DecoNetwork file updates', 'embroidery/deco']];
const KINDS: ('all' | Kind)[] = ['all', 'emb', 'print', 'badge'];

export function DesignsPage({ route }: { route: Route }) {
  const b = useReady(), drive = useView<DriveFileRow>('ui_drive_files'), lines = useView<OrderLineRow>('ui_order_lines'), repeats = useView<DesignRepeatRow>('ui_design_repeats'), { role } = useCtx(), toast = useToast(), may = ['admin', 'manager', 'production'].includes(role ?? '');
  const [kind, setKind] = useState<'all' | Kind>('all'), [now, setNow] = useState<Record<string, DesignState>>({}), [busy, setBusy] = useState(false), [why, setWhy] = useState<Choice | null>(null), [note, setNote] = useState(''), [zoom, setZoom] = useState(false), [swatch, setSwatch] = useState<string | null>(null), [more, setMore] = useState<Partial<Record<DesignState, boolean>>>({});
  const card = useRef<HTMLElement>(null), panel = route.path[1], order = route.query.get('order'), asked = route.query.get('d'), firstOnly = route.query.get('next') === 'first';
  const all = useMemo(() => b.designs.map((d) => (now[d.key] ? { ...d, state: now[d.key] } : d)), [b.designs, now]), inKind = (d: Design) => kind === 'all' || d.kind === kind, left = all.filter((d) => d.state === 'new');
  // What comes up next: the designs on one order if you came from it, then the ones holding up orders whose stock is here, then the most used.
  const queue = useMemo(() => { const f = new Set(b.first.map((d) => d.key)), mine = order ? left.filter((d) => d.orders.some((o) => o.ref.replace('#', '') === order)) : []; return order && mine.length ? mine : firstOnly && left.some((d) => f.has(d.key)) ? b.first.map((d) => left.find((x) => x.key === d.key)).filter((d): d is Design => !!d) : left.filter(inKind); }, [left, b.first, order, firstOnly, kind]);   // eslint-disable-line react-hooks/exhaustive-deps
  const cur = all.find((d) => d.key === asked) ?? queue[0] ?? left[0] ?? all[0];
  useEffect(() => { setWhy(null); setNote(''); setZoom(false); }, [cur?.key]);
  // A save can finish after someone has moved to another page, so it must never bring them back here.
  const show = (key: string | null) => { if (window.location.hash.startsWith('#/artwork')) navigate('artwork', { d: key ?? undefined, order: order ?? undefined, next: firstOnly ? 'first' : undefined }); };
  const pick = (d: Design) => { show(d.key); if (window.innerWidth <= 1100) card.current?.scrollIntoView({ block: 'start' }); };

  async function save(d: Design, c: Choice, text?: string) {
    const freed = c.answer !== 'approve' ? [] : b.rows.filter((r) => r.lane === 'design' && r.designs.some((x) => x.key === d.key) && r.designs.every((x) => x.key === d.key || (now[x.key] ?? x.state) === 'ok')).map((r) => r.o.order_ref.replace('#', ''));
    const forget = () => setNow((n) => { const { [d.key]: _, ...rest } = n; return rest; });
    setBusy(true); const r = await answerDesign(d.key, c.answer, text); setBusy(false);
    if (r.ok === false) { toast.push({ tone: 'bad', title: 'That was not saved', body: String(r.error) }); return; }
    setNow((n) => ({ ...n, [d.key]: AFTER[c.answer] })); setWhy(null); setNote('');
    toast.push({ tone: 'good', title: c.done, body: freed.length ? `${freed.length === 1 ? 'Order' : 'Orders'} ${freed.slice(0, 4).join(', ')}${freed.length > 4 ? ` and ${freed.length - 4} more` : ''} ${freed.length === 1 ? 'has' : 'have'} nothing left to check.` : undefined, action: { label: 'Undo', run: () => void undo(String(r.answer_id), d.key) } }, 9000);
    show(null); await refreshAll(); forget();
  }
  async function undo(id: string, key: string) {
    const r = await undoAnswer(id); toast.push(r.ok === false ? { tone: 'bad', title: 'Could not undo it', body: String(r.error) } : { tone: 'good', title: 'Undone' });
    if (r.ok !== false) { show(key); await refreshAll(); }
  }
  const line = cur && b.files.rows.find((f) => f.id === cur.artworkId), garment = cur && line && line.deco_line_id ? garmentsOf(lines.rows.filter((l) => l.order_id === line.order_id && l.deco_line_id === line.deco_line_id), true)[0] : undefined;
  const said = cur && b.answers.find((a) => a.design_key === cur.key && a.answer === 'approve'), again = cur ? [...new Set(repeats.rows.filter((r) => r.design_key === cur.key).map((r) => r.order_ref.replace('#', '')))] : [];
  const failed = drive.rows.filter((f) => f.status === 'failed'), skipped = drive.rows.filter((f) => f.status === 'ignored').length, area = b.areas.find((a) => a.artwork_id === swatch), files = b.designs.reduce((n, d) => n + d.times, 0), dealt = all.length - left.length;
  if (b.error) return <ErrorState message={b.error} onRetry={() => void b.files.refresh()} />;
  return (
    <div className="rdy">
      <div className="page-head"><div><h1>Designs</h1><p className="rdy-brief" role="status">{b.loading ? 'Loading the designs…' : all.length === 0 ? 'No open order has a design in Flow yet.' : dealt === 0 ? `Flow holds ${plural(files, 'artwork file')}, but they are only ${plural(all.length, 'different design')}. Check each one once.` : `${dealt} of ${plural(all.length, 'design')} dealt with. ${left.length} still to check.`}</p></div></div>
      {b.loading ? <Skeleton h={420} r={16} /> : all.length > 0 && cur && <div className="dsg-two">
        <section className="panel rdy-panel dsg-all" aria-label="All designs">
          <div className="seg big" role="group" aria-label="How it is made" style={{ alignSelf: 'flex-start' }}>{KINDS.map((k) => { const n = all.filter((d) => k === 'all' || d.kind === k).length; return n > 0 && <button key={k} type="button" aria-pressed={kind === k} aria-selected={kind === k} onClick={() => setKind(k)}>{k === 'all' ? 'All' : KIND_WORDS[k]} {n}</button>; })}</div>
          {GROUPS.map((g) => { const l = all.filter((d) => inKind(d) && d.state === g.id), s = more[g.id] ? l : l.slice(0, 60); return l.length > 0 && <div key={g.id} className="dsg-group" data-testid={`group-${g.id}`}><header><h2>{g.title} ({l.length})</h2><span className="sub">{g.sub}</span></header>
            <div className="dsg-tiles">{s.map((d) => <button key={d.key} type="button" className={`rdy-tile${d.key === cur.key ? ' on' : ''}${d.state === 'ok' ? ' ok' : ''}`} aria-pressed={d.key === cur.key} aria-label={`${KIND_WORDS[d.kind]}, ${d.area}, on ${plural(d.orders.length, 'order')}`} onClick={() => pick(d)}><DesignPic path={d.path} thumb={d.thumb} /><span><b>{d.area}</b><small>{plural(d.orders.length, 'order')}</small></span></button>)}</div>
            {l.length > s.length && <Button onClick={() => setMore((m) => ({ ...m, [g.id]: true }))}>Show all {l.length}</Button>}</div>; })}
        </section>
        <section ref={card} className="dsg-one" aria-label="Check this design">
          <p className="dsg-step">{cur.state === 'new' ? `${KIND_WORDS[cur.kind]}, ${left.length} to check` : STATE_NAME[cur.state]}{order ? ` · from order ${order}` : ''}</p>
          <div className="dsg-stage"><OnGarment design={cur} garment={garment} /><button type="button" className="dsg-close" aria-label="Look at it bigger" onClick={() => setZoom(true)}><DesignPic path={cur.path} thumb={cur.thumb} /></button></div>
          <div><h2>{question(cur)}</h2><p style={{ marginTop: 6 }}>{factsOf(cur)}{cur.state === 'new' && cur.seen ? ' You have said yes to this before.' : ''}{!cur.stored ? ' Flow does not hold the real file yet.' : ''}</p>{cur.note && cur.state === 'change' && <p style={{ marginTop: 6 }}>What is wrong: {cur.note}</p>}
            {cur.state === 'ok' && said && <p style={{ marginTop: 6 }} data-testid="approved-by">{nameOf(said.actor)} approved it on {new Date(said.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}. {again.length > 0 ? `${again.length === 1 ? `Order ${again[0]} has` : `${again.length} orders have`} used it since and ${again.length === 1 ? 'was' : 'were'} approved automatically.` : 'New orders with exactly this file are approved automatically.'}</p>}</div>
          {!may ? <p>You can look at designs. A manager, admin or production planner checks them.</p> : why ? <form className="dsg-acts" onSubmit={(e) => { e.preventDefault(); if (note.trim() && !busy) void save(cur, why, note.trim()); }}><label htmlFor="dsg-why"><b>What is wrong with it?</b></label><textarea id="dsg-why" className="textarea" autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="For example: the small text will not sew" /><Button className="btn white" disabled={busy || !note.trim()}>{busy ? 'Saving…' : 'Save'}</Button><Button type="button" className="btn line" onClick={() => setWhy(null)}>Back</Button></form>
            : <div className="dsg-acts">{choices(cur).map((c, i) => <Button key={c.label} className={`btn ${i ? 'line' : 'white'}`} disabled={busy} onClick={() => (c.answer === 'change' ? setWhy(c) : void save(cur, c))}>{c.label}</Button>)}
              {cur.kind === 'emb' && ['swatch', 'customer', 'change'].includes(cur.state) && <Button variant="ghost" onClick={() => setSwatch(cur.artworkId)}>Swatch photo, email and history</Button>}</div>}
          <DesignTime key={cur.key} d={cur} /><DesignThreads d={cur} files={b.files.rows} />
          <div className="dsg-orders"><span>{cur.orders.length === 1 ? 'Order' : 'Orders'}</span>{cur.orders.slice(0, 12).map((o) => <a key={o.id} href={href('artwork/' + o.ref.replace('#', ''))} title="Opens this order's artwork: upload, replace, download or make a proof">{o.ref.replace('#', '')}</a>)}{cur.orders.length > 12 && <span>and {cur.orders.length - 12} more</span>}</div>
        </section>
      </div>}
      {!drive.loading && (failed.length > 0 || skipped > 0) && <section className="rdy-odd" aria-label="Files that did not arrive"><p>{failed.length > 0 ? `${plural(failed.length, 'file')} from Google Drive could not be fetched, across ${plural(new Set(failed.map((f) => f.deco_order_id ?? f.name)).size, 'order')}. ` : ''}{skipped > 0 ? `${failed.length ? 'Another ' : ''}${skipped.toLocaleString('en-GB')} ${skipped === 1 ? 'was' : 'were'} skipped because Flow could not tell where ${skipped === 1 ? 'it belongs' : 'they belong'}.` : ''}</p><Button onClick={() => navigate('artwork/drive')}>See the files</Button></section>}
      <section className="panel rdy-panel rdy-row" aria-label="More in Designs"><h3>Also in Designs</h3>{MORE.map(([l, to]) => <Button key={to} onClick={() => navigate(to)}>{l}</Button>)}</section>
      {panel && <ArtworkDrawer orderRef={panel} onClose={() => navigate('artwork')} />}
      {zoom && cur && <Modal open onClose={() => setZoom(false)} title={`${KIND_WORDS[cur.kind]}, ${cur.area}`}><div className="dsg-zoom"><DesignPic path={cur.path} thumb={cur.thumb} /></div></Modal>}
      {area && <EmbroideryDialog row={area} role={role} onClose={() => setSwatch(null)} />}
    </div>
  );
}
