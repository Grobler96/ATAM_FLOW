import { useEffect, useMemo, useState } from 'react';
import { Button, ErrorState, Skeleton } from '../ui/primitives';
import { FocusBar } from '../components/FocusBar';
import { Garment } from '../components/catalogue/Garment';
import { DesignPic } from '../components/ready/DesignPic';
import { useReady } from '../components/ready/useDesigns';
import { byDay, dueWords, heldWords, printsLeft, stockIn, type Lane } from '../lib/gettingReady';
import { plural } from '../lib/domain';
import { navigate, type Route } from '../router';
import { PreproductionList } from './Preproduction';

// Getting ready: which orders can be made now, and the one thing each of the others is waiting for. It only reads; the buttons open the screen that does the job.
type Row = ReturnType<typeof useReady>['rows'][number];
const LANES: { id: Lane; title: string; sub: string; none: string }[] = [
  { id: 'ready', title: 'Ready to make', sub: 'Stock in, design checked', none: 'Nothing is ready yet.' }, { id: 'design', title: 'Ready, design not checked', sub: 'These can be made now', none: 'None. Every order with its stock here has its design checked.' }, { id: 'print', title: 'Prints to order', sub: 'Stock is in', none: 'None.' }];
const ref = (r: Row) => r.o.order_ref.replace('#', '');
const what = (r: Row) => { const g = r.garments; return g.length === 0 ? plural(r.o.total_units, 'item') : `${g[0].name}${g.length > 1 ? ' and more' : ''}, ${plural(r.o.total_units, 'item')}`; };
const todo = (r: Row) => r.designs.filter((d) => d.state !== 'ok');

export function GettingReadyPage({ route }: { route: Route }) {
  const at = route.path[1]; useEffect(() => { if (at === 'dtf') navigate('dtf-prints'); }, [at]);   // its old address
  return at === 'list' ? <PreproductionList route={route} /> : <Board />;
}

function Board() {
  const b = useReady(); const [picked, setPicked] = useState<string | null>(null); const [all, setAll] = useState<Partial<Record<Lane, boolean>>>({});
  const L = useMemo(() => { const m: Record<Lane, Row[]> = { ready: [], design: [], print: [], stock: [], held: [], made: [] }; for (const r of b.rows) m[r.lane].push(r); for (const l of Object.values(m)) l.sort((x, y) => (x.o.due_date ?? '9').localeCompare(y.o.due_date ?? '9') || x.o.order_ref.localeCompare(y.o.order_ref)); return m; }, [b.rows]);
  const days = useMemo(() => byDay(L.stock), [L.stock]), one = b.rows.find((r) => r.o.id === picked) ?? null, checked = L.stock.filter((r) => r.designs.length > 0 && todo(r).length === 0).length;
  const pick = (r: Row) => setPicked((p) => (p === r.o.id ? null : r.o.id)), first = b.first, tiles = (first.length ? first : b.designs.filter((d) => d.state === 'new')).slice(0, 6), left = b.designs.filter((d) => d.state === 'new').length;
  const freed = L.design.filter((r) => r.designs.length > 0 && todo(r).every((d) => d.state === 'new')).length;
  if (b.error) return <ErrorState message={b.error} onRetry={() => void b.orders.refresh()} />;
  return (
    <div className="rdy">
      <div className="page-head"><div><h1>Getting ready</h1><p className="rdy-brief" role="status">{b.loading ? 'Working out what can be made…' : b.rows.length === 0 ? 'No open orders yet.' : `${plural(b.rows.length, 'open order')}. ${L.ready.length + L.design.length === 1 ? '1 is' : `${L.ready.length + L.design.length} are`} ready to make.`}</p></div><Button onClick={() => navigate('preprod/list')}>See them in a list</Button></div>
      <FocusBar focus={b.focus} hidden={[{ n: b.hidden, noun: 'order' }]} />
      {b.loading ? <Skeleton h={210} r={16} /> : b.rows.length > 0 && <section className={`rdy-hero${first.length ? '' : ' done'}`} aria-label="Do this first">
        <div>{first.length > 0 ? <><h2>Check {plural(first.length, 'design')}{freed > 0 ? ` on ${plural(freed, 'order')}` : ''}</h2><p>{L.design.length === 1 ? 'Its stock is here, so it can be made now. Nobody has checked its design yet.' : 'Their stock is here, so they can be made now. Nobody has checked their designs yet.'}</p></>
          : <><h2>{L.design.length ? `${plural(L.design.length, 'order')} waiting on a swatch, a customer or a file` : L.ready.length ? `${plural(L.ready.length, 'order')} ready to make` : 'Every order with its stock here is moving'}</h2><p>{left > 0 ? `Keep going with the other ${plural(left, 'design')}, so they are done before their stock lands.` : 'Every design has been looked at.'}</p></>}
          <div className="row"><Button className="btn white" onClick={() => navigate('artwork', first.length ? { next: 'first' } : {})}>{first.length ? 'Check the designs' : left > 0 ? 'Carry on with designs' : 'See the designs'}</Button></div></div>
        {tiles.length > 0 && <div className="rdy-six">{tiles.map((d) => <button key={d.key} type="button" aria-label={`${d.area} design, on ${plural(d.orders.length, 'order')}, not checked yet`} onClick={() => navigate('artwork', { d: d.key, next: first.length ? 'first' : undefined })}><DesignPic path={d.path} thumb={d.thumb} /></button>)}</div>}
      </section>}
      {!b.loading && b.rows.length > 0 && <section className="rdy-lanes" aria-label="Orders with their stock here">{LANES.map((l) => { const rows = L[l.id], show = all[l.id] ? rows : rows.slice(0, 5); return (
        <div key={l.id} className={`panel rdy-lane ${l.id}`} data-testid={`lane-${l.id}`}><div><h2>{l.title} ({rows.length})</h2><small>{l.sub}</small></div>
          {show.map((r) => { const d = dueWords(r.o.due_date); return <button key={r.o.id} type="button" className={`rdy-order${picked === r.o.id ? ' on' : ''}`} aria-pressed={picked === r.o.id} onClick={() => pick(r)}><Garment shape={r.garments[0]?.shape ?? 'box'} colour={r.garments[0]?.colour ?? ''} height={46} /><span><b>{ref(r)}</b><small>{what(r)}</small></span><b className={d.late ? 'bad' : ''}>{d.late ? 'Late' : d.text}</b></button>; })}
          {rows.length === 0 && <p className="sub">{l.none}</p>}{rows.length > show.length && <Button onClick={() => setAll((x) => ({ ...x, [l.id]: true }))}>Show all {rows.length}</Button>}</div>); })}</section>}
      {!b.loading && L.stock.length > 0 && <section className="panel rdy-panel" aria-label="Waiting for stock">
        <div className="rdy-row"><div><h2>{plural(L.stock.length, 'order')} {L.stock.length === 1 ? 'is' : 'are'} waiting for stock</h2><small>Each box is an order, with how many items it has.{checked > 0 ? ` ✓ means its design is already checked (${checked}).` : ''}</small></div><Button onClick={() => navigate('purchasing')}>Open Purchasing</Button></div>
        <div className="rdy-days">{days.map((d) => { const w = dueWords(d.day || null); return <div key={d.day} className="rdy-day"><div><b className={w.late ? 'bad' : ''}>{!d.day ? 'No date' : w.late ? `Late, ${w.text}` : `Due ${w.text}`}</b><small>{plural(d.units, 'item')}</small></div>
          <div>{d.rows.map((r) => { const ok = r.designs.length > 0 && todo(r).length === 0; return <button key={r.o.id} type="button" className={`rdy-chip${picked === r.o.id ? ' on' : ''}`} aria-pressed={picked === r.o.id} aria-label={`Order ${ref(r)}, ${what(r)}${ok ? ', design checked' : ''}`} title={`${ref(r)}: ${what(r)}`} onClick={() => pick(r)}><Garment shape={r.garments[0]?.shape ?? 'box'} colour={r.garments[0]?.colour ?? ''} height={30} />{r.o.total_units}{ok && <span className="good" aria-hidden>✓</span>}</button>; })}</div></div>; })}</div></section>}
      {!b.loading && (L.made.length > 0 || L.held.length > 0) && <p className="sub">Not shown here: {heldWords(L.made.length, L.held.length)}.</p>}
      {one && <Picked r={one} close={() => setPicked(null)} />}
    </div>
  );
}

function Picked({ r, close }: { r: Row; close: () => void }) {
  const left = todo(r), check = left.filter((d) => d.state === 'new'), prints = printsLeft(r), d = dueWords(r.o.due_date), ordered = r.facts.prep?.prints === 'amber', stock = stockIn(r), dec = r.o.decoration_methods.length > 0;
  const design = r.designs.length === 0 ? (dec ? { t: '✕ No file yet', c: 'warn' } : { t: '– None on this order', c: 'sub' }) : left.length === 0 ? { t: '✓ Checked', c: 'good' } : { t: check.length ? `✕ ${check.length} of ${r.designs.length} to check` : `! ${left.length} of ${r.designs.length} waiting`, c: 'warn' };
  const third = r.facts.scope === 'third_party' && (r.facts.prep?.prints ?? 'none') !== 'none';
  return (
    <section className="rdy-bar" aria-live="polite" aria-label={`Order ${ref(r)}`}>
      <div><h2>Order {ref(r)}</h2><small>{what(r)}, {d.late ? `was due ${d.text}` : r.o.due_date ? `due ${d.text}` : 'no due date'}</small></div>
      <div><b>Stock</b><span className={stock ? 'good' : 'warn'}>{stock ? '✓ Here' : `✕ ${r.steps[0].title}`}</span></div>
      <div><b>Design</b><span className={design.c}>{design.t}</span></div>
      <div><b>Prints</b><span className={prints ? 'warn' : 'sub'}>{prints ? (ordered ? '! On order' : `✕ ${prints} needed`) : third ? '– The decorator buys them' : r.facts.prep?.prints === 'green' ? '✓ Here' : '– None needed'}</span></div>
      {check.length > 0 ? <Button variant="primary" onClick={() => navigate('artwork', { order: ref(r), d: check[0].key })}>Check its designs</Button> : r.lane === 'print' && !ordered ? <Button variant="primary" onClick={() => navigate('dtf-prints')}>Order its prints</Button> : null}
      <Button onClick={() => navigate(r.designs.length === 0 && dec ? 'artwork/' + ref(r) : 'orders/' + ref(r))}>{r.designs.length === 0 && dec ? 'Add the file' : 'Open the order'}</Button><Button variant="ghost" onClick={close}>Close</Button>
    </section>
  );
}
