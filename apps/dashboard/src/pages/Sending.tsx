import { useEffect, useMemo, useState } from 'react';
import { Button, ErrorState, Skeleton } from '../ui/primitives';
import { useToast } from '../ui/overlay';
import { refreshAll, useView } from '../data/store';
import { useCtx } from '../data/context';
import { FocusBar } from '../components/FocusBar';
import { Garment } from '../components/catalogue/Garment';
import { RecordCheckDialog } from '../components/QualityDialogs';
import { useMaking, type Making } from '../components/making/useMaking';
import { supabase } from '../lib/api';
import { dispatchHandover, dispatchPack, dispatchPrinted, packBoxes, printParcelLabels, type ParcelRow, type QueueRow } from '../lib/dispatch';
import { markPacked, packingNote, type PersonPackingRow } from '../lib/productionFlow';
import { groupQueue, LEAVES, packTiles, shelves, wayOf, type PackTile, type Shelf } from '../lib/sending';
import { allIn, boxGap, boxLines, boxList, boxTiles, fewer, inBoxes, share, step, type Boxed, type BoxTile, type DeliveryFacts } from '../lib/boxes';
import { printDeliveryNote } from '../lib/deliveryNote';
import type { OrderLineRow } from '../data/types';
import { dueWords } from '../lib/gettingReady';
import { plural } from '../lib/domain';
import { navigate, type Route } from '../router';
import { DispatchList, HandoverDialog } from './Dispatch';

// Pack and send: pick an order, tick each line as you check it, print the labels, and say when it has been picked up. The table with addresses, weights and tracking is one click away.
export function SendingPage({ route }: { route: Route }) { return route.path[1] === 'list' || ['tab', 'view', 'q', 'method', 'due'].some((k) => route.query.has(k)) ? <DispatchList route={route} /> : <Sending route={route} />; }

type Board = Making['board']['rows'][number];
interface Item { id: string; ref: string; kind: 'ready' | 'person' | 'blocked' | 'making' | 'packed' | 'gone'; q?: QueueRow; b?: Board; made?: string; due: string | null; units: number }
const GROUPS: { id: Item['kind']; title: string; tone: string }[] = [{ id: 'ready', title: 'Pack now', tone: 'good' }, { id: 'person', title: 'Pack by person first', tone: 'warn' }, { id: 'blocked', title: 'Can’t go yet', tone: 'warn' }, { id: 'making', title: 'Being made', tone: 'info' }, { id: 'packed', title: 'Packed', tone: '' }, { id: 'gone', title: 'Gone. Mark as shipped in DecoNetwork', tone: '' }];
const bare = (r: string) => r.replace('#', '');

function Sending({ route }: { route: Route }) {
  const q = useView<QueueRow>('ui_dispatch_queue'), parcels = useView<ParcelRow>('ui_dispatch_parcels'), person = useView<PersonPackingRow>('ui_person_packing'), m = useMaking(), { canAct } = useCtx(), focus = m.board.focus, [scan, setScan] = useState(false), [all, setAll] = useState<Record<string, boolean>>({});
  const rows = useMemo(() => q.rows.filter((r) => !focus.hideOrder(r.order_id)), [q.rows, focus]), waiting = useMemo(() => new Set(person.rows.filter((p) => p.waiting).map((p) => p.order_id)), [person.rows]), g = useMemo(() => groupQueue(rows, waiting), [rows, waiting]);
  const list = useMemo(() => {
    const by = new Map(m.board.rows.map((r) => [r.o.id, r])), out: Item[] = [], here = new Set(rows.map((r) => r.order_id)), at = (kind: Item['kind'], l: QueueRow[]) => out.push(...l.map((r) => ({ id: r.order_id, ref: bare(r.order_ref), kind, q: r, b: by.get(r.order_id), due: r.due_date, units: r.ready_units || r.units })));
    at('ready', g.ready); at('person', g.person); at('blocked', g.blocked);
    const jobs = new Map(m.jobs.filter((j) => !j.done).flatMap((j) => j.steps.filter((s) => s.status !== 'complete').map((s) => [s.order_id, j] as const)));
    out.push(...m.board.rows.filter((r) => !here.has(r.o.id) && (jobs.has(r.o.id) || ['in_production', 'quality_check'].includes(r.o.order_status))).sort((a, b) => (a.o.due_date ?? '9').localeCompare(b.o.due_date ?? '9')).map((r): Item => { const j = jobs.get(r.o.id); return { id: r.o.id, ref: bare(r.o.order_ref), kind: 'making', b: r, due: r.o.due_date, units: r.o.total_units, made: j ? (j.made ? `${j.made} of ${j.n} are made so far.` : 'It has not been started yet.') : r.o.order_status === 'quality_check' ? 'It is made and being checked.' : r.facts.tp?.tp_status ? 'It is with a decorator.' : 'It is being made.' }; }));
    at('packed', g.packed); at('gone', g.gone); return out;
  }, [m.board.rows, m.jobs, rows, g]);
  const want = route.path[1] ? decodeURIComponent(route.path[1]) : null, on = list.find((x) => x.ref === want) ?? (want ? null : list.find((x) => x.kind === 'ready') ?? list.find((x) => x.kind === 'person') ?? list[0] ?? null), next = list.find((x) => x.kind === 'ready' && x.id !== on?.id) ?? null;
  const loading = q.loading || parcels.loading || m.board.loading, counts = (k: Item['kind']) => list.filter((x) => x.kind === k).length, shelf = useMemo(() => shelves(g.packed, parcels.rows), [g.packed, parcels.rows]), known = want ? m.board.rows.find((r) => bare(r.o.order_ref) === want) : null;
  const refresh = async () => { await Promise.all([q.refresh(), parcels.refresh(), person.refresh()]); };
  if (q.error) return <ErrorState message={q.error} onRetry={() => void q.refresh()} />;
  return (
    <div className="rdy mk">
      <div className="page-head"><div><h1>Pack and send</h1><p className="rdy-brief" role="status">{loading ? 'Looking for finished orders…' : `${counts('ready') === 0 ? 'No orders are' : `${plural(counts('ready'), 'order')} ${counts('ready') === 1 ? 'is' : 'are'}`} ready to pack. ${counts('making') ? `${counts('making')} more ${counts('making') === 1 ? 'is' : 'are'} being made.` : 'Nothing else is being made.'}`}</p></div>
        <div className="row wrap"><Button onClick={() => navigate('dispatch/list')}>See them in a list</Button><Button onClick={() => navigate('quality')}>Checks and rework</Button></div></div>
      <FocusBar focus={focus} hidden={[{ n: q.rows.length - rows.length, noun: 'order' }]} />
      {loading ? <Skeleton h={360} r={16} /> : <div className="mk-send">
        <section className="panel mk-orders" aria-label="Orders to send">{list.length === 0 && <p className="sub">Nothing to pack. Orders show here as they are finished.</p>}
          {GROUPS.map((gr) => { const l = list.filter((x) => x.kind === gr.id), show = all[gr.id] ? l : l.slice(0, 8); return l.length === 0 ? null : <div key={gr.id} data-testid={`send-${gr.id}`}><h2 className={gr.tone}>{gr.title} ({l.length})</h2>
            {show.map((x) => { const d = dueWords(x.due); return <button key={x.id} type="button" className={`rdy-order${on?.id === x.id ? ' on' : ''}`} aria-pressed={on?.id === x.id} onClick={() => navigate('dispatch/' + x.ref)}><Garment shape={x.b?.garments[0]?.shape ?? 'box'} colour={x.b?.garments[0]?.colour ?? ''} height={46} /><span><b>{x.ref}</b><small>{plural(x.units, 'item')}{x.q?.shipping_method ?? x.b?.o.shipping_method ? `, ${x.q?.shipping_method ?? x.b?.o.shipping_method}` : ''}</small></span><b className={d.late ? 'bad' : ''}>{d.late ? 'Late' : d.text}</b></button>; })}
            {l.length > show.length && <Button onClick={() => setAll((s) => ({ ...s, [gr.id]: true }))}>Show all {l.length}</Button>}</div>; })}</section>
        {on ? <PackPanel key={on.id} x={on} parcels={parcels.rows.filter((p) => p.order_id === on.id && p.status !== 'cancelled')} person={person.rows.find((p) => p.order_id === on.id)} next={next?.ref ?? null} refresh={refresh} />
          : want ? <section className="mk-pack" aria-label="Pack this order"><h2>{want} is not ready to pack</h2><p>{known ? 'It shows here once it is made, or once DecoNetwork says it is ready to ship.' : 'It may already have shipped, or Flow does not have it.'}</p><div className="row wrap"><Button className="btn white" onClick={() => navigate('orders/' + want)}>Open the order</Button><Button className="btn line" onClick={() => navigate('dispatch')}>Back to packing</Button></div></section> : null}</div>}
      {!loading && <section className="panel rdy-panel mk-leave" aria-label="Waiting to leave"><div className="rdy-row"><div><h2>Waiting to leave</h2><p className="sub">{shelf.length ? 'Tap a button when they are picked up. The order is still marked shipped in DecoNetwork.' : 'Packed orders gather here by how they leave.'}</p></div>{shelf.length > 0 && <Button disabled={!canAct} title={canAct ? undefined : 'Your role cannot hand parcels over'} onClick={() => setScan(true)}>Hand over (scan)</Button>}</div>
        {shelf.length > 0 && <div className="mk-shelves">{shelf.map((s) => <ShelfCard key={s.method} s={s} can={canAct} refresh={refresh} />)}</div>}</section>}
      {scan && <HandoverDialog onClose={() => setScan(false)} refresh={refresh} />}
    </div>
  );
}

function PackPanel({ x, parcels, person, next, refresh }: { x: Item; parcels: ParcelRow[]; person: PersonPackingRow | undefined; next: string | null; refresh: () => Promise<void> }) {
  const { canAct, senior } = useCtx(), toast = useToast(), tiles = useMemo<PackTile[]>(() => { const t = packTiles(x.b?.garments ?? []); return t.length ? t : [{ key: 'all', name: 'All of it', what: 'Check it against the order', qty: x.units, shape: 'box', colour: '' }]; }, [x.b, x.units]);
  const all = useView<OrderLineRow>('ui_order_lines'), lines = useMemo(() => all.rows.filter((l) => l.order_id === x.id && l.qty_required > 0), [all.rows, x.id]), [facts, setFacts] = useState<DeliveryFacts | null>(), [boxed, setBoxed] = useState<Boxed>({}), [split, setSplit] = useState<Record<string, boolean>>({});
  // Who each item is for, so two people's polos are not mixed up when they go in different boxes.
  useEffect(() => { let on = true; void supabase.from('ui_delivery_facts').select('*').eq('order_id', x.id).then(({ data }) => { if (on) setFacts(((data ?? []) as { order_id: string; facts: DeliveryFacts }[]).find((f) => f.order_id === x.id)?.facts ?? null); }); return () => { on = false; }; }, [x.id]);
  const items = useMemo(() => boxTiles(lines, facts ?? null), [lines, facts]);
  const [ticked, setTicked] = useState<Record<string, boolean>>({}), [n, setN] = useState(1), [busy, setBusy] = useState(false), [asked, setAsked] = useState(false), [wrong, setWrong] = useState(false), q = x.q, left = tiles.filter((t) => !ticked[t.key]).length, coll = q ? wayOf(q) === 'collection' : false, logo = (x.b?.o.decoration_methods.length ?? 0) > 0, d = dueWords(x.due), label = coll && n === 1 ? 'the collection label' : plural(n, 'label');
  // One box: tick each item as it is checked. More than one, or only part of the order going: say how many go in each box.
  const boxing = x.kind === 'ready' && lines.length > 0 && (n > 1 || !!q?.partial), need = q?.partial ? q.ready_units : lines.reduce((s, l) => s + l.qty_required, 0), gap = boxing ? (facts === undefined ? 'Getting the order ready…' : boxGap(items, boxed, n, need)) : left ? `Check ${left} more to finish` : null;
  const resize = (to: number) => { if (to < n) setBoxed((b) => fewer(b, to)); setN(to); };
  const toPrint = parcels.some((p) => p.print_count === 0), doing = x.kind === 'ready' || x.kind === 'person';
  async function print(list: ParcelRow[]) { if (!(await printParcelLabels(list, 'thermal'))) { toast.push({ tone: 'bad', title: 'The labels did not open', body: 'The browser blocked the print window. Allow pop-ups for this site, then print again.' }); return; } setAsked(true); }
  async function printed() { setBusy(true); const r = await dispatchPrinted(x.id, parcels.some((p) => p.print_count > 0) ? 'Printed again from Pack and send' : undefined); setBusy(false); if (r.ok === false) { toast.push({ tone: 'bad', title: 'That was not recorded', body: String(r.error ?? '') }); return; } setAsked(false); await refresh(); }
  async function pack() {
    setBusy(true); const r = lines.length ? await packBoxes(x.id, boxing ? boxLines(items, boxed, n) : [lines.map((l) => ({ line: l.id, qty: l.qty_required }))]) : await dispatchPack({ order_id: x.id, parcels: n }); if (r.ok === false) { setBusy(false); toast.push({ tone: 'bad', title: `${x.ref} was not packed`, body: String(r.error ?? 'That did not work.') }); return; }
    const { data } = await supabase.from('ui_dispatch_parcels').select('*').eq('order_id', x.id); setBusy(false); toast.push({ tone: 'good', title: `${x.ref} is packed` }); const mine = ((data ?? []) as ParcelRow[]).filter((p) => p.order_id === x.id && p.status !== 'cancelled'); if (mine.length) await print(mine); navigate('dispatch/' + x.ref); await refresh();   // stay on this order: its delivery note is next
  }
  async function note() { const r = await printDeliveryNote(x.id, parcels); if (!r.ok) toast.push({ tone: 'bad', title: 'The delivery note did not open', body: r.error ?? '' }); }
  async function byPerson() { setBusy(true); const r = await markPacked(x.id); setBusy(false); if (r.ok === false) { toast.push({ tone: 'bad', title: 'Could not mark it packed', body: String(r.error ?? 'That did not work.') }); return; } toast.push({ tone: 'good', title: `${x.ref} is packed by person`, body: 'It can have its labels now.' }); void refreshAll(); }
  const title = x.kind === 'ready' ? `Pack ${x.ref}` : x.kind === 'person' ? `Pack ${x.ref} by person first` : x.kind === 'blocked' ? `${x.ref} can’t go yet` : x.kind === 'making' ? `${x.ref} is not ready yet` : x.kind === 'packed' ? `${x.ref} is packed` : `${x.ref} has gone`;
  const words = x.kind === 'ready' ? `${boxing ? `Check each one is the right size and clean${logo ? ', with the logo straight' : ''}, then tap the box it goes in.` : `Tap each one when it is the right size and clean${logo ? ', with the logo straight' : ''}.`}${logo ? '' : ' Plain stock, so there is no logo to check.'}${q?.partial ? ` Only the ${q.ready_units} checked items can go now. The rest are still with a decorator.` : ''}` : x.kind === 'person' ? `${packingNote(person) ?? 'This order is packed by person'}. Put each person’s things together, then say it is done.` : x.kind === 'making' ? `${x.made} It moves to Pack now when it is finished.` : x.kind === 'gone' ? `Every box has left. Now mark it as shipped in DecoNetwork${q?.tracking ? '' : ', with its tracking number'}.` : x.kind === 'packed' ? `${plural(parcels.length, 'box', 'boxes')}. ${toPrint ? 'The labels are not printed yet.' : 'The labels are printed.'}` : '';
  const noteButton = <Button className={`btn ${toPrint && !asked ? 'line' : 'white'}`} disabled={parcels.length === 0} onClick={() => void note()}>Print the delivery note</Button>;
  return (
    <section className={`mk-pack${['packed', 'gone'].includes(x.kind) ? ' done' : ''}`} aria-label="Pack this order">
      <header><h2>{title}</h2><strong>{coll ? 'Customer collects' : q?.shipping_method ?? x.b?.o.shipping_method ?? ''}</strong></header>
      <p>{words} {d.late ? <b className="bad">It was due {d.text}.</b> : x.due ? `Due ${d.text}.` : ''}{q?.bins ? ` It is in ${q.bins}.` : ''}</p>
      {x.kind === 'blocked' && <ul className="mk-why">{(q?.blockers.length ? q.blockers : ['Flow is not sure it is finished.']).map((b) => <li key={b}>{b}</li>)}</ul>}
      {canAct && x.kind === 'ready' && <div className="mk-many"><b>How many boxes?</b><div className="mk-step" role="group" aria-label="Number of boxes"><Button aria-label="One box fewer" disabled={n <= 1 || busy} onClick={() => resize(n - 1)}>−</Button><b aria-live="polite">{plural(n, 'box', 'boxes')}</b><Button aria-label="One box more" disabled={n >= 20 || busy} onClick={() => resize(n + 1)}>+</Button></div></div>}
      {boxing ? <div className="mk-boxing">{facts !== undefined && items.map((t) => <BoxRow key={t.key} t={t} n={n} boxed={boxed} split={!!split[t.key]} can={canAct && !busy} set={setBoxed} setSplit={(v) => { setSplit((s) => ({ ...s, [t.key]: v })); setBoxed((b) => (v ? share(b, t, n) : { ...b, [t.key]: [] })); }} />)}</div>
        : <div className="mk-tiles">{tiles.map((t) => { const yes = !!ticked[t.key] || ['packed', 'gone'].includes(x.kind); return <button key={t.key} type="button" className={yes ? 'yes' : ''} disabled={!doing || !canAct} aria-pressed={yes} aria-label={`${t.qty} ${t.name}, ${t.what}`} onClick={() => setTicked((s) => ({ ...s, [t.key]: !s[t.key] }))}><span><Garment shape={t.shape} colour={t.colour} height={120} />{yes && <i aria-hidden="true">✓</i>}</span><span><b>{t.qty}</b><em>{t.name}</em><small>{t.what}</small></span></button>; })}</div>}
      {['packed', 'gone'].includes(x.kind) && parcels.some((p) => p.contents) && <ul className="mk-in" aria-label="What is in each box">{[...parcels].sort((a, b) => a.parcel_no - b.parcel_no).map((p) => <li key={p.id}><b>Box {p.parcel_no}</b><span>{boxList(p.contents).map((i) => `${i.qty} ${i.text}`).join('; ')}</span></li>)}</ul>}
      {!canAct && <p>Your login can look but not pack.</p>}
      {canAct && x.kind === 'ready' && <div className="mk-do"><Button className={`btn ${gap ? 'line' : 'white'} mk-go`} disabled={busy || !!gap} onClick={() => void pack()}>{busy ? 'Packing…' : gap ?? `Packed. Print ${label}`}</Button><Button className="btn line" onClick={() => setWrong(true)}>Something’s wrong</Button></div>}
      {canAct && x.kind === 'person' && <div className="mk-do"><Button className="btn white mk-go" disabled={busy} onClick={() => void byPerson()}>{busy ? 'Saving…' : 'Packed by person'}</Button><Button className="btn line" onClick={() => setWrong(true)}>Something’s wrong</Button></div>}
      {canAct && x.kind === 'packed' && (asked ? <div className="mk-do"><p>Did the labels print properly?</p><Button className="btn white" disabled={busy} onClick={() => void printed()}>Yes, they printed</Button><Button className="btn line" onClick={() => void print(parcels)}>Print them again</Button>{noteButton}</div> : <div className="mk-do"><Button className={`btn ${toPrint ? 'white' : 'line'}`} disabled={parcels.length === 0} onClick={() => void print(parcels)}>{toPrint ? `Print ${parcels.length === 1 ? 'its label' : `its ${parcels.length} labels`}` : 'Print the labels again'}</Button>{noteButton}</div>)}
      {canAct && x.kind === 'gone' && parcels.length > 0 && <div className="mk-do">{noteButton}</div>}
      <div className="row wrap mk-more">{!['ready', 'person'].includes(x.kind) && next && <Button className={`btn ${x.kind === 'packed' && toPrint ? 'line' : 'white'}`} onClick={() => navigate('dispatch/' + next)}>Pack {next} next</Button>}<Button variant="ghost" onClick={() => navigate('orders/' + x.ref)}>Open the order</Button>{q && <Button variant="ghost" onClick={() => navigate('dispatch/list/' + x.ref)}>{x.kind === 'blocked' && senior ? 'Address, or send it anyway' : 'Address, weights and tracking'}</Button>}</div>
      {wrong && <RecordCheckDialog orderId={x.id} onClose={() => { setWrong(false); void refresh(); }} />}
    </section>
  );
}

// One item, with a button for each box. Splitting gives each box its own count.
function BoxRow({ t, n, boxed, split, can, set, setSplit }: { t: BoxTile; n: number; boxed: Boxed; split: boolean; can: boolean; set: (f: (b: Boxed) => Boxed) => void; setSplit: (v: boolean) => void }) {
  const placed = inBoxes(boxed, t.key, n), v = Array.from({ length: n }, (_, i) => boxed[t.key]?.[i] ?? 0), name = `${t.qty} ${t.name}, ${t.what}${t.who ? `, ${t.who}` : ''}`;
  return (
    <div className={placed === t.qty ? 'yes' : ''} role="group" aria-label={name}><span className="pic"><Garment shape={t.shape} colour={t.colour} height={72} /></span><span className="what"><b>{t.qty} {t.name}</b><small>{t.what}</small>{t.who && <small>{t.who}</small>}</span>
      {split ? <div className="how">{v.map((q, i) => <div key={i} className="mk-step"><span>Box {i + 1}</span><Button aria-label={`One fewer in box ${i + 1}`} disabled={!can || q === 0} onClick={() => set((b) => step(b, t, n, i, -1))}>−</Button><b aria-live="polite">{q}</b><Button aria-label={`One more in box ${i + 1}`} disabled={!can || placed >= t.qty} onClick={() => set((b) => step(b, t, n, i, 1))}>+</Button></div>)}<p>{placed === t.qty ? `All ${t.qty} have a box` : `${t.qty - placed} of ${t.qty} left`}</p><Button className="btn line" disabled={!can} onClick={() => setSplit(false)}>Put them all in one box</Button></div>
        : <div className="how">{v.map((q, i) => <Button key={i} className={`btn ${q > 0 ? 'white' : 'line'}`} aria-pressed={q > 0} disabled={!can} onClick={() => set((b) => (q > 0 ? { ...b, [t.key]: [] } : allIn(b, t, n, i)))}>Box {i + 1}</Button>)}{t.qty > 1 && <Button className="btn line" disabled={!can} onClick={() => setSplit(true)}>{n > 1 ? 'Split across boxes' : 'Send fewer'}</Button>}</div>}</div>
  );
}

function ShelfCard({ s, can, refresh }: { s: Shelf; can: boolean; refresh: () => Promise<void> }) {
  const toast = useToast(), [busy, setBusy] = useState(0), n = s.parcels.length, plain = s.parcels.filter((p) => p.print_count === 0).length;
  async function go() {
    let done = 0; const left = new Set<string>();
    for (const p of s.parcels) { setBusy(done + 1); const r = await dispatchHandover(p.label_code); if (r.ok === false) { toast.push({ tone: 'bad', title: `${bare(p.order_ref)} was held back`, body: `${String(r.error ?? 'That did not work.')}${done ? ` ${plural(done, 'parcel')} before it ${done === 1 ? 'was' : 'were'} recorded.` : ''}` }); break; } done += 1; left.add(p.order_ref); }
    setBusy(0); if (done === n) toast.push({ tone: 'good', title: `${plural(left.size, 'order')} left`, body: `Now mark ${left.size === 1 ? 'it' : 'them'} as shipped in DecoNetwork.` }); await refresh();
  }
  return (
    <div><h3>{s.method}</h3><span className="mk-boxes" aria-hidden="true">{Array.from({ length: Math.min(n, 12) }, (_, i) => <i key={i} />)}</span><p className="sub">{plural(s.orders.length, 'order')}, {plural(n, 'box', 'boxes')}: {s.orders.slice(0, 4).map((o) => bare(o.order_ref)).join(', ')}{s.orders.length > 4 ? ` and ${s.orders.length - 4} more` : ''}</p>{plain > 0 && <p className="warn">{plain === n ? 'No labels printed yet' : `${plural(plain, 'label')} not printed`}</p>}
      <Button variant="primary" disabled={!can || busy > 0 || n === 0} onClick={() => void go()}>{busy ? `Recording ${busy} of ${n}…` : LEAVES[s.way]}</Button></div>
  );
}
