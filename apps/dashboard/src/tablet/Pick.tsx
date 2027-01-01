import { useEffect, useMemo, useRef, useState } from 'react';
import { Garment } from '../components/catalogue/Garment';
import { useShelf } from '../components/ShelfCheck';
import { useCtx } from '../data/context';
import { refreshAll, useView } from '../data/store';
import type { LabelRow } from '../data/types';
import { PrintDialog } from '../pages/Labels';
import { supabase } from '../lib/api';
import type { Shape } from '../lib/catalogueBrowse';
import { plural } from '../lib/domain';
import { bare } from '../lib/tabletJobs';
import { answerFor, compareBays, describeItem, firstLeft, itemWords, nextStop, pickedOrders, pickOrders, readBay, tally, toSend, type Answers, type Bay, type PickedRow, type PickItem, type PickOrder, type PickRow } from '../lib/picking';
import { useToast } from '../ui/overlay';
import { Button, ErrorState, SkeletonRows } from '../ui/primitives';
import { Due } from './Jobs';

// Picking from stock on the warehouse iPad. Taps are kept in this browser until Finish, then the whole order is saved in one go.
//   #/pick            orders that use something we already have
//   #/pick/<number>   pick one, or see what was picked
const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'], upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

export function usePicks() {
  const list = useView<PickRow>('ui_pick_list'), past = useView<PickedRow>('ui_stock_picks'), open = useMemo(() => pickOrders(list.rows), [list.rows]), picked = useMemo(() => pickedOrders(past.rows, open), [past.rows, open]), all = [list, past];
  return { open, picked, past: past.rows, loading: all.some((v) => v.loading), error: all.find((v) => v.error && v.at === null)?.error ?? null, retry: async () => { await Promise.all(all.map((v) => v.refresh())); } };
}

export function PickTile() {
  const p = usePicks(), n = p.open.length, h = p.picked.half.length;
  return <a className="tablet-tile pick" href="#/pick"><Garment shape="box" colour="#d9a566" height={104} /><b>Pick from stock</b><span>{p.error ? 'Could not load the orders' : p.loading ? 'Loading…' : `${n ? plural(n, 'order') : 'Nothing'} to pick${h ? `, ${h} half picked` : ''}`}</span></a>;
}

const Bays = ({ items }: { items: readonly { sku: string; bay: string | null }[] }) => { const named = [...new Set(items.filter((i) => i.bay).map((i) => i.bay!))], none = items.length - items.filter((i) => i.bay).length; return <span className="pk-bays">{named.map((b) => <i key={b}>{b}</i>)}{none > 0 && <i className="none">No bay yet</i>}</span>; };

export function PickList() {
  const p = usePicks();
  const past = (title: string, rows: PickedRow[], say: (r: PickedRow) => string, cls = '') => rows.length > 0 && <section className="stack" style={{ gap: 10 }} aria-label={title}><h2>{title} <span className="dim">{rows.length}</span></h2>{rows.map((r) => { const i = r.items.find((x) => x.picked > 0) ?? r.items[0], d = i && describeItem(i.product, i.type, i.colour, i.size, i.sku); return (
    <a key={r.order_id} className={`tablet-job ${cls}`} href={`#/pick/${bare(r.order_ref)}`}><Garment shape={d?.shape ?? 'box'} colour={d?.colour ?? ''} height={72} /><span className="grow"><b>{bare(r.order_ref)}, {r.customer_name}</b><span className="dim">{say(r)}</span></span><Due iso={r.due_date} /></a>); })}</section>;
  return <div className="stack" style={{ gap: 20 }}>
    <div className="page-head"><div><a href="#/" className="tablet-back">← Back</a><h1>Pick from stock</h1><p>Orders using something we already have. Soonest first.</p></div></div>
    {p.error ? <ErrorState message={p.error} onRetry={() => void p.retry()} /> : p.loading ? <SkeletonRows /> : <>
      {p.open.length === 0 ? <div className="tablet-none"><b>Nothing to pick.</b><span className="dim">Orders show here when something they need is on the shelf.</span></div>
        : <section className="stack" style={{ gap: 10 }} aria-label="To pick"><h2>To pick <span className="dim">{p.open.length}</span></h2>{p.open.map((o) => <a key={o.id} className="tablet-job" href={`#/pick/${o.ref}`}><Garment shape={o.items[0].shape} colour={o.items[0].colour} height={72} />
          <span className="grow"><b>{o.ref}, {o.customer}</b><span className="dim">{plural(o.n, 'item')} to pick{o.rest ? `, ${o.rest.toLocaleString('en-GB')} not here yet` : ''}</span><Bays items={o.items} /></span><Due iso={o.due} /></a>)}</section>}
      {past('Half picked, waiting for the rest', p.picked.half, (r) => `${r.picked} picked, ${r.to_come.toLocaleString('en-GB')} still to come`, 'half')}
      {past('Looked for, not there', p.picked.none, (r) => `${plural(r.missing, 'item')} missing`)}
      {past('All picked', p.picked.full, (r) => `${plural(r.picked, 'item')}. Next: ${nextStop(r)}`)}</>}
  </div>;
}

export function PickPage({ orderRef }: { orderRef: string }) {
  const p = usePicks(), open = p.open.find((o) => o.ref === orderRef), past = p.past.find((r) => bare(r.order_ref) === orderRef), [print, setPrint] = useState(false);
  return <div className="stack" style={{ gap: 18 }}>
    <a href="#/pick" className="tablet-back">← All orders to pick</a>
    {p.error ? <ErrorState message={p.error} onRetry={() => void p.retry()} /> : p.loading ? <SkeletonRows /> : open ? <Picking key={open.id} o={open} onDone={(label) => setPrint(label)} /> : past ? <Picked key={past.order_id} r={past} print={print} setPrint={setPrint} />
      : <div className="tablet-none"><b>{orderRef} has nothing to pick.</b><span className="dim">Nothing it needs is on the shelf, or it has already moved on.</span></div>}
  </div>;
}

const gotAll = (n: number) => (n === 1 ? 'Picked' : `All ${n} picked`);
const toTop = () => { window.scrollTo({ top: 0 }); };   // braces: some browsers return a promise here, which is not a clean-up
const keep = (id: string) => `atamflow.pick.${id}`;
const load = (id: string): Answers => { try { const a = JSON.parse(localStorage.getItem(keep(id)) ?? '{}') as unknown; return a && typeof a === 'object' && !Array.isArray(a) ? (a as Answers) : {}; } catch { return {}; } };
const save = (id: string, a: Answers | null) => { try { if (a && Object.keys(a).length) localStorage.setItem(keep(id), JSON.stringify(a)); else localStorage.removeItem(keep(id)); } catch { /* storage unavailable: the taps last until the page is closed */ } };
type Reply = { ok?: boolean; error?: string; label_code?: string | null };
const call = async (fn: string, args: Record<string, unknown>): Promise<Reply> => { const { data, error } = await supabase.rpc(fn, args); return error ? { ok: false, error: error.message } : ((data ?? {}) as Reply); };

function Picking({ o, onDone }: { o: PickOrder; onDone: (label: boolean) => void }) {
  const { canAct } = useCtx(), toast = useToast(), [a, setA] = useState<Answers>(() => load(o.id)), [chosen, setChosen] = useState<string | null>(null), [ask, setAsk] = useState<'' | 'missing' | 'bay'>(''), [busy, setBusy] = useState(false);
  const t = tally(o, a), all = t.done === o.items.length, left = o.items.find((i) => i.sku === chosen && answerFor(a, i) === null) ?? firstLeft(o, a), later = t.missing + o.rest;
  useEffect(toTop, []);
  const change = (n: Answers) => { setA(n); save(o.id, n); setChosen(null); setAsk(''); };
  const answer = (i: PickItem, picked: number) => change({ ...a, [i.sku]: { asked: i.qty, picked } });
  const undo = (i: PickItem) => { const n = { ...a }; delete n[i.sku]; change(n); setChosen(i.sku); };
  async function bay(i: PickItem, b: string) {
    setBusy(true); const r = await call('pick_set_bay', { p_sku: i.sku, p_bay: b });
    if (!r.ok) { setBusy(false); toast.push({ tone: 'bad', title: 'The bay was not saved', body: r.error }); return; }
    setChosen(i.sku); await refreshAll(); setBusy(false); setAsk(''); toast.push({ tone: 'good', title: `${b} saved for next time` });
  }
  async function finish() {
    setBusy(true); const r = await call('pick_finish', { p_order: o.id, p_items: toSend(o, a) });
    if (!r.ok) { await refreshAll(); setBusy(false); toast.push({ tone: 'bad', title: 'This was not saved', body: r.error ?? 'Check the connection and try again.' }); return; }
    save(o.id, null); onDone(t.got > 0 && !!r.label_code); await refreshAll();
  }
  return <>
    <header className="tablet-title"><div><h1>{o.ref}, {o.customer}</h1><p>{t.done} of {o.items.length} done. Next: {o.next}</p></div><Due iso={o.due} /></header>
    <div className="pk-prog" role="progressbar" aria-label="Picked so far" aria-valuemin={0} aria-valuemax={o.items.length} aria-valuenow={t.done}><i style={{ width: `${(t.done / o.items.length) * 100}%` }} /></div>
    {o.rest > 0 && <p className="pk-note">Only these are in stock. The other <b>{o.rest.toLocaleString('en-GB')}</b> are not here yet, so this order will be half picked.</p>}
    {all ? <section className="pk-next one" aria-label="Finish"><h2>{t.got === 0 ? 'None of it was there' : later > 0 ? `Half picked: ${t.got} here, ${later.toLocaleString('en-GB')} to come` : 'That is everything'}</h2><div className="pk-do"><Button variant="primary" disabled={busy || !canAct} onClick={() => void finish()}>{busy ? 'Saving…' : t.got === 0 ? 'Finish' : 'Finish and print label'}</Button></div></section>
      : left && <Next key={left.sku} i={left} ask={ask} setAsk={setAsk} busy={busy} canAct={canAct} onAnswer={(n) => answer(left, n)} onBay={(b) => void bay(left, b)} />}
    <section className="stack" style={{ gap: 8 }} aria-label="Everything to pick">{o.items.map((i) => { const got = answerFor(a, i); return <Line key={i.sku} i={i} state={got === null ? (!all && i === left ? 'now' : '') : got < i.qty ? 'miss' : 'got'} say={got === null ? `${i.qty} to pick` : got < i.qty ? `${got} picked, ${i.qty - got} missing` : gotAll(i.qty)}>
      {got !== null ? <Button variant="ghost" disabled={busy} onClick={() => undo(i)}>Undo</Button> : i !== left && <Button variant="ghost" disabled={busy} onClick={() => { setChosen(i.sku); setAsk(''); }}>Pick this now</Button>}</Line>; })}</section>
  </>;
}

function Line({ i, state, say, children }: { i: { name: string; colour: string; size: string; shape: Shape; bay: string | null }; state: string; say: string; children?: React.ReactNode }) {
  return <div className={`pk-line ${state}`}><span className={`pk-tag${i.bay ? '' : ' none'}`}>{i.bay ?? 'No bay'}</span><Garment shape={i.shape} colour={i.colour} height={52} /><span className="grow"><b>{itemWords(i)}</b><span className="dim">{say}</span></span>{children}</div>;
}

function Next({ i, ask, setAsk, busy, canAct, onAnswer, onBay }: { i: PickItem; ask: '' | 'missing' | 'bay'; setAsk: (a: '' | 'missing' | 'bay') => void; busy: boolean; canAct: boolean; onAnswer: (n: number) => void; onBay: (b: string) => void }) {
  const b = readBay(i.bay), [set, setSet] = useState<Partial<Bay>>({}), full = set.rack && set.shelf && set.spot ? (set as Bay) : null, [typed, setTyped] = useState('');
  useEffect(() => { if (ask === 'bay') setSet(b ?? {}); setTyped(''); }, [ask]);   // eslint-disable-line react-hooks/exhaustive-deps
  // On a phone the button is below the bay, so the next bay is brought back into view.
  const box = useRef<HTMLElement>(null); useEffect(() => { const el = box.current; if (el && el.getBoundingClientRect().top < 60) el.scrollIntoView({ block: 'start' }); }, []);
  const few = Number(typed), okFew = typed !== '' && Number.isInteger(few) && few >= 0 && few < i.qty;
  return <section ref={box} className="pk-next" aria-label="Pick this now">
    <div className="pk-where">{b && ask !== 'bay' && <div className="pk-code" role="img" aria-label={`Racking ${b.rack}, shelf ${b.shelf}, spot ${b.spot}`}><div>{b.rack}<small>Racking</small></div><div>{b.shelf}<small>Shelf</small></div><div>{b.spot}<small>Spot</small></div></div>}<Racking bay={ask === 'bay' ? full : b} /></div>
    <div className="pk-what">
      <div className="pk-item"><Garment shape={i.shape} colour={i.colour} height={116} /><div><h2>{i.name}</h2><p>{i.colour && `${i.colour}, `}size <b>{i.size}</b></p><p className="pk-sku">{i.sku}</p></div></div>
      <div className="pk-count"><b>{i.qty}</b><span><strong>to pick</strong><span className="dim">{i.shouldBe === null ? 'DecoNetwork says these are in stock' : `${i.shouldBe.toLocaleString('en-GB')} should be there`}</span></span></div>
      {ask === 'bay' ? <><h3>Where is it?</h3><Keys name="Racking" first={LETTERS.slice(0, 11)} rest={LETTERS.slice(11)} value={set.rack} onPick={(v) => setSet({ ...set, rack: v })} /><Keys name="Shelf" first={LETTERS.slice(0, 5)} rest={LETTERS.slice(5, 12)} value={set.shelf} onPick={(v) => setSet({ ...set, shelf: v })} /><Keys name="Spot" first={upTo(11)} rest={upTo(36).slice(11)} value={set.spot} onPick={(v) => setSet({ ...set, spot: v })} />
          <div className="pk-do"><Button variant="primary" disabled={!full || busy} onClick={() => full && onBay(`${full.rack}-${full.shelf}-${full.spot}`)}>{busy ? 'Saving…' : `Save ${set.rack ?? '?'}-${set.shelf ?? '?'}-${set.spot ?? '?'}`}</Button><Button variant="ghost" disabled={busy} onClick={() => setAsk('')}>Cancel</Button></div></>
        : ask === 'missing' ? <><h3>How many did you find?</h3>{i.qty <= 24 ? <div className="pk-keys" role="group" aria-label="How many did you find?">{Array.from({ length: i.qty }, (_, n) => <button key={n} type="button" onClick={() => onAnswer(n)}>{n || 'None'}</button>)}</div>
            : <div className="pk-do"><input className="input" inputMode="numeric" aria-label="How many did you find?" value={typed} onChange={(e) => setTyped(e.target.value.replace(/\D/g, ''))} placeholder={`0 to ${i.qty - 1}`} /><Button variant="primary" disabled={!okFew} onClick={() => onAnswer(few)}>That is all there was</Button></div>}<div className="pk-do"><Button variant="ghost" onClick={() => setAsk('')}>Cancel</Button></div></>
        : canAct ? <><div className="pk-do"><button type="button" className="pk-yes" disabled={busy} onClick={() => onAnswer(i.qty)}>{i.qty === 1 ? 'Got it' : `Got all ${i.qty}`}</button><button type="button" className="pk-no" disabled={busy} onClick={() => setAsk('missing')}>Stock missing</button></div>
            <div className="pk-set"><Button disabled={busy} onClick={() => setAsk('bay')}>{b ? 'It has moved' : 'Set its bay'}</Button>{!b && <span className="dim">Only the first time. Flow remembers it.</span>}</div></>
        : <p className="dim">Your login can look but not pick.</p>}
    </div>
  </section>;
}

function Keys<T extends string | number>({ name, first, rest, value, onPick }: { name: string; first: T[]; rest: T[]; value: T | undefined; onPick: (v: T) => void }) {
  const [more, setMore] = useState(false), l = more || (value !== undefined && rest.includes(value)) ? [...first, ...rest] : first;
  return <div className="pk-keyrow"><b>{name}</b><div className="pk-keys" role="group" aria-label={name}>{l.map((v) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onPick(v)}>{v}</button>)}{l === first && <button type="button" className="more" aria-label={`More for ${name}`} onClick={() => setMore(true)}>More</button>}</div></div>;
}

// One bay of racking, with the spot to go to lit up. Shelf A is at the bottom. It is a guide: Flow does not know how big the real racking is.
function Racking({ bay }: { bay: Bay | null }) {
  const W = 480, H = 330, x0 = 34, y0 = 50, shelves = LETTERS.slice(0, Math.max(4, bay ? LETTERS.indexOf(bay.shelf) + 1 : 0)), from = bay ? Math.floor((bay.spot - 1) / 6) * 6 : 0, spots = upTo(6).map((n) => n + from), cw = (W - x0 - 14) / 6, ch = (H - y0 - 34) / shelves.length;
  return <svg className="pk-rack" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
    <path d={`M${x0 - 6} 40V${H - 28}M${W - 9} 40V${H - 28}`} stroke="#3d6fd1" strokeWidth="9" /><text x={W / 2 + 10} y="28" textAnchor="middle" fontSize="24" fontWeight="750" fill={bay ? '#eef2fb' : '#a9b4cc'}>{bay ? `Racking ${bay.rack}` : 'No bay yet'}</text>
    {shelves.map((s, i) => { const y = y0 + (shelves.length - 1 - i) * ch, on = s === bay?.shelf; return <g key={s}><text x="14" y={y + ch / 2 + 6} textAnchor="middle" fontSize="18" fontWeight="700" fill={on ? '#f3c644' : '#a9b4cc'}>{s}</text>
      {spots.map((n, j) => { const x = x0 + j * cw, h = ch * (0.4 + ((i * 7 + j * 5) % 4) * 0.1); return on && n === bay?.spot ? <g key={n}><rect x={x + 3} y={y + 3} width={cw - 6} height={ch - 9} rx="7" fill="#f3c644" /><text x={x + cw / 2} y={y + ch / 2 + 5} textAnchor="middle" fontSize={Math.min(26, ch * 0.5)} fontWeight="800" fill="#1b1500">{n}</text></g> : <rect key={n} x={x + 8} y={y + ch - 7 - h} width={cw - 16} height={h} rx="3" fill="#b98a55" opacity=".5" />; })}
      <rect x={x0 - 6} y={y + ch - 7} width={W - x0 - 2} height="7" fill="#e0662e" /></g>; })}
    {spots.map((n, j) => <text key={n} x={x0 + (j + 0.5) * cw} y={H - 10} textAnchor="middle" fontSize="16" fontWeight="650" fill={n === bay?.spot ? '#f3c644' : '#a9b4cc'}>{n}</text>)}</svg>;
}

function Picked({ r, print, setPrint }: { r: PickedRow; print: boolean; setPrint: (v: boolean) => void }) {
  const { canAct } = useCtx(), toast = useToast(), shelf = useShelf(), labels = useView<LabelRow>('ui_labels'), [busy, setBusy] = useState(false), ref = bare(r.order_ref), next = nextStop(r), half = r.to_come > 0;
  const label = useMemo(() => labels.rows.filter((l) => l.label_type === 'pick' && l.order_id === r.order_id).sort((a, b) => b.version - a.version || b.created_at.localeCompare(a.created_at))[0], [labels.rows, r.order_id]);
  // The label is made again each time the order is picked, so the newest one is fetched before it is shown.
  useEffect(toTop, []);
  const [fresh, setFresh] = useState(false), get = labels.refresh; useEffect(() => { let on = true; void get().then(() => { if (on) setFresh(true); }); return () => { on = false; }; }, [get, r.picked_at]);
  async function back() {
    setBusy(true); const x = await call('pick_undo', { p_order: r.order_id });
    if (!x.ok) { setBusy(false); toast.push({ tone: 'bad', title: 'That was not changed', body: x.error }); return; }
    await refreshAll(); toast.push({ tone: 'info', title: `${ref} can be picked again` });
  }
  const none = r.picked === 0;
  return <>
    <header className="tablet-title"><div><h1>{ref}, {r.customer_name}</h1><p>{none ? 'None of it was there' : half ? `Half picked: ${r.picked} here, ${r.to_come.toLocaleString('en-GB')} to come` : `All picked: ${plural(r.picked, 'item')}`}</p></div><Due iso={r.due_date} /></header>
    <section className={`pk-next one${half ? ' half' : ''}`} aria-label="What to do now">
      <h2>{none ? 'There is nothing to put to one side' : half ? 'Put the label on and keep it to one side' : r.kind === 'waiting' ? 'Everything is together' : `Next: ${next}`}</h2>
      <p>{r.missing > 0 && half && `${plural(r.missing, 'item')} ${r.missing === 1 ? 'was' : 'were'} missing, so ${r.missing === 1 ? 'it has' : 'they have'} gone on the buying list. `}{half ? `When the rest is here, it goes to ${next}.` : r.kind === 'waiting' ? `DecoNetwork still has this order waiting for stock. Once it is released there, it goes to ${next}.` : 'Put the label on and take it there.'}</p>
      <div className="pk-do"><a className="btn primary" href="#/pick">Next order</a>{!none && <Button disabled={!canAct || !label || !fresh} onClick={() => setPrint(true)}>{label?.print_status === 'printed' ? 'Print the label again' : 'Print the label'}</Button>}
        {half && r.kind === 'taken' && canAct && <Button disabled={shelf.busy} onClick={() => void shelf.answer(r.order_id, r.order_ref, true)}>The rest is here now</Button>}{r.can_undo && canAct && <Button variant="ghost" disabled={busy} onClick={() => void back()}>Go back to picking</Button>}</div>
    </section>
    <section className="stack" style={{ gap: 8 }} aria-label="What was picked">{[...r.items].sort((a, b) => compareBays(a.bay, b.bay)).map((x) => <Line key={x.sku} i={{ ...describeItem(x.product, x.type, x.colour, x.size, x.sku), bay: x.bay }} state={x.short > 0 ? 'miss' : 'got'} say={x.short > 0 ? `${x.picked} picked, ${x.short} missing` : gotAll(x.picked)} />)}</section>
    {print && fresh && label && <PrintDialog labels={[label]} onClose={() => setPrint(false)} />}
  </>;
}
