import { useMemo, useState } from 'react';
import { Button, Skeleton } from '../../ui/primitives';
import { useToast } from '../../ui/overlay';
import { refreshAll, useView } from '../../data/store';
import { useCtx } from '../../data/context';
import { spAction } from '../../lib/suppliers';
import { plural } from '../../lib/domain';
import { href, navigate } from '../../router';
import { dayColumns, dayWords, isDecoration, readBaskets, readDeliveries, stillComing, stockBySku, toCheck, type Delivery } from '../../lib/deliveries';
import type { BuyLineRow, PoLineRow, PoRow, StockRow, SyncRunRow } from '../../data/types';
import { Baskets } from './Baskets';
import { Pic } from './Pic';
import { TakeInDialog } from './TakeInDialog';

type Answer = 'here' | 'chase' | 'skip';
let remembered: Record<string, Answer> = {};   // what has been answered since the page was opened, kept while you look at other pages
export interface CommLite { status: string; subject: string; entity_id: string | null }
const deliveries = (n: number) => (n === 1 ? '1 delivery' : `${n} deliveries`);

export function PurchasingOverview({ pos, comms, chaseAll }: { pos: { rows: PoRow[]; loading: boolean }; comms: readonly CommLite[]; chaseAll: () => Promise<void> }) {
  const lines = useView<PoLineRow>('ui_po_lines'), stock = useView<StockRow>('ui_stock'), buy = useView<BuyLineRow>('ui_order_buy_lines'), sup = useView<{ id: string; name: string }>('ui_suppliers'), runs = useView<SyncRunRow>('ui_sync_runs'), link = useView<{ enabled: boolean }>('ui_deco_po_link');
  const { canAct } = useCtx(); const toast = useToast(); const [answers, setAnswers] = useState(remembered); const [picked, setPicked] = useState<string | null>(null); const [takeIn, setTakeIn] = useState<Delivery | null>(null); const [busy, setBusy] = useState(false);
  const answer = (id: string, a: Answer) => { remembered = { ...remembered, [id]: a }; setAnswers(remembered); setPicked(null); };
  const lastNews = runs.rows.find((r) => r.workflow === 'sync_purchase_orders')?.last_ok_at ?? null, info = useMemo(() => stockBySku(stock.rows), [stock.rows]);
  const chased = useMemo(() => new Set(comms.filter((c) => c.entity_id && /^chase:/i.test(c.subject) && c.status !== 'cancelled').map((c) => c.entity_id!)), [comms]);
  const ds = useMemo(() => readDeliveries({ pos: pos.rows, lines: lines.rows, stock: info, suppliers: sup.rows, chased, lastNews }), [pos.rows, lines.rows, info, sup.rows, chased, lastNews]);
  const baskets = useMemo(() => { const deco = link.rows[0]?.enabled === false ? new Set(pos.rows.filter((p) => p.origin !== 'atam_flow' && stillComing(p)).map((p) => p.po_id)) : new Set<string>(); return readBaskets(buy.rows.filter((l) => !isDecoration(l.sku)), lines.rows.filter((l) => deco.has(l.po_id) && !l.removed_at), info); }, [buy.rows, lines.rows, pos.rows, link.rows, info]);
  const columns = useMemo(() => dayColumns(ds, lastNews), [ds, lastNews]);
  const loading = pos.loading || lines.loading || stock.loading || runs.loading;

  const skipped = new Set(Object.keys(answers)), queue = toCheck(ds, skipped), said = (a: Answer) => Object.values(answers).filter((x) => x === a).length, total = queue.length + Object.keys(answers).length;
  const late = ds.filter((d) => ['late', 'maybe', 'chased'].includes(d.state)), maybe = ds.filter((d) => d.state === 'maybe'), quiet = ds.filter((d) => d.state === 'late');
  const now = ds.find((d) => d.po.po_id === picked) ?? queue[0] ?? null;
  const brief = late.length === 0 ? 'No delivery is late.' : maybe.length > 0 ? `${deliveries(late.length)} look${late.length === 1 ? 's' : ''} late, but ${maybe.length} of them may already be here. Check those first.` : `${deliveries(late.length)} ${late.length === 1 ? 'is' : 'are'} late${quiet.length ? `, and nobody has chased ${quiet.length === late.length ? (late.length === 1 ? 'it' : 'them') : `${quiet.length} of them`}` : ', and all of them have been chased'}.`;

  const chase = async (d: Delivery) => {
    setBusy(true); const r = await spAction('chase_po', { po_id: d.po.po_id }) as Record<string, any>; setBusy(false);
    if (r.ok === false) { toast.push({ tone: 'bad', title: 'Could not draft the chase', body: String(r.error) }); return; }
    toast.push({ tone: 'good', title: r.already_queued ? 'A chase is already waiting' : 'Chase email drafted', body: r.no_recipient ? `${d.supplier} has no email address yet, so it is saved as a draft. Nothing has been sent.` : 'Check it under Emails. Nothing has been sent.', href: '#/purchasing/emails', linkLabel: 'Open Emails' });
    answer(d.po.po_id, 'chase'); void refreshAll();
  };
  const startAgain = () => { remembered = Object.fromEntries(Object.entries(remembered).filter(([, a]) => a !== 'skip')); setAnswers(remembered); };

  return (
    <div className="buy">
      <p className="buy-brief" role="status">{loading ? 'Loading…' : brief}</p>
      {loading ? <Skeleton h={190} r={16} /> : now ? <CheckCard d={now} step={picked ? 'You picked this one' : `Check ${total - queue.length + 1} of ${total}`} asked={now.state === 'maybe'} lastNews={lastNews} busy={busy} canAct={canAct} onHere={() => setTakeIn(now)} onChase={() => void chase(now)} onSkip={picked ? () => setPicked(null) : () => answer(now.po.po_id, 'skip')} picked={!!picked} />
        : total > 0 ? <section className="buy-done" aria-label="All checked"><h2>All {total} checked: {said('here')} here, {said('chase')} to chase{said('skip') ? `, ${said('skip')} not sure` : ''}</h2><p>{said('chase') ? 'The chase emails are waiting under Emails. Nothing has been sent. ' : ''}Click any delivery below to look at it again.</p>{said('skip') > 0 && <Button onClick={startAgain}>Go through the not-sure ones again</Button>}</section>
        : quiet.length > 0 ? <section className="buy-card" aria-label="Start here"><div><p className="buy-step">Start here</p><h2>{deliveries(quiet.length)} {quiet.length === 1 ? 'is' : 'are'} late and not chased</h2><p>Flow can draft an email for each one. You check them before anything is sent.</p><div className="row wrap"><Button disabled={!canAct || busy} onClick={async () => { setBusy(true); await chaseAll(); setBusy(false); }}>Draft {quiet.length === 1 ? 'the chase' : 'the chases'}</Button><Button variant="ghost" onClick={() => navigate('purchasing/all', { view: 'late' })}>See {quiet.length === 1 ? 'it' : 'them'} in a list</Button></div></div></section>
        : <section className="buy-done" aria-label="Nothing to check"><h2>Nothing to chase</h2><p>{late.length ? 'Every late delivery has been chased.' : 'Every delivery is on time.'}</p></section>}

      <section className="panel buy-days" aria-label="Deliveries by day">
        <div className="buy-days-head"><h2>{ds.length === 0 ? 'No deliveries on the way' : `${deliveries(ds.filter((d) => d.state !== 'here').length)} still to come`}</h2><p>Each box is one delivery. <b className="bad">Red</b> is late, <b className="warn">orange</b> may already be here, <b className="blue">blue</b> is chased or on time, <b className="good">green</b> has arrived.</p></div>
        {loading ? <Skeleton h={260} r={12} /> : <div className="buy-scroll"><div className="buy-cols">{columns.map((c) => { const d = c.day === null ? null : new Date(c.day); return (
          <div key={c.key} className={`buy-col ${c.quiet ? 'quiet' : ''} ${c.kind}`}>
            {c.kind === 'before' || c.kind === 'after' ? <a className={`buy-lump ${c.kind === 'before' ? 'late' : 'due'}`} href={href('purchasing/all', { view: c.kind === 'before' ? 'late' : 'open' })}><b className="num">{c.more}</b>{c.kind === 'before' ? 'older ones' : 'later ones'}</a> : <>
              {c.more > 0 && <a className="buy-more" href={href('purchasing/all', { view: 'open' })}>{c.more} more</a>}
              {c.deliveries.map((x) => { const label = `${x.supplier} ${x.po.po_ref}: ${plural(x.state === 'here' ? x.po.units_ordered : x.po.units_outstanding, 'item')}, ${{ late: 'late', maybe: 'may already be here', chased: 'late, chased', due: 'on time', here: 'arrived' }[x.state]}`; const i = x.items[0]; return (
                <button key={x.po.po_id} type="button" className={`buy-box ${x.state}`} aria-pressed={now?.po.po_id === x.po.po_id} aria-label={label} title={label} onClick={() => { setPicked(x.po.po_id); document.getElementById('buy-check')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }}><Pic shape={i?.shape ?? 'box'} colour={i?.colour ?? ''} height={30} /><span className="num">{x.state === 'here' ? x.po.units_ordered : x.po.units_outstanding}</span></button>); })}</>}
            <div className="buy-foot"><b>{c.kind === 'before' ? 'Before' : c.kind === 'after' ? 'After' : c.kind === 'today' ? 'Today' : d!.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', timeZone: 'UTC' })}</b><small>{c.kind === 'before' || c.kind === 'after' ? d!.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : c.units ? plural(c.units, 'item') : 'None'}</small></div>
          </div>); })}</div></div>}
        {columns.some((c) => c.quiet) && lastNews && <p className="warn">Shaded days are from {dayWords(Date.parse(lastNews.slice(0, 10)))} on, when Flow last heard from DecoNetwork about deliveries.</p>}
      </section>

      <Baskets baskets={baskets} stock={info} loading={buy.loading || loading || link.loading} />
      {takeIn && <TakeInDialog d={takeIn} lines={lines.rows} onClose={() => setTakeIn(null)} onHere={() => { answer(takeIn.po.po_id, 'here'); setTakeIn(null); }} />}
    </div>
  );
}

function CheckCard({ d, step, asked, lastNews, busy, canAct, picked, onHere, onChase, onSkip }: { d: Delivery; step: string; asked: boolean; lastNews: string | null; busy: boolean; canAct: boolean; picked: boolean; onHere: () => void; onChase: () => void; onSkip: () => void }) {
  const due = dayWords(d.day), deco = d.po.origin !== 'atam_flow', late = d.po.is_late;
  const why = d.state === 'here' ? 'It has been booked in.' : d.state === 'due' ? `It is due ${due}.` : asked ? (deco && lastNews ? `It was due ${due}. Flow last heard from DecoNetwork on ${dayWords(Date.parse(lastNews.slice(0, 10)))}, so it could already be ${d.service ? 'back' : 'on the shelf'}.` : `It was due ${due} and nobody has booked it in yet.`) : d.state === 'chased' ? `It was due ${due}. A chase to the supplier has been written.` : `It was due ${due}.`;
  return (
    <section className="buy-card" id="buy-check" aria-label="Check one delivery">
      <div><p className="buy-step">{step}</p><h2>{d.state === 'here' ? `The ${d.supplier} delivery is here` : `Is the ${d.supplier} delivery here?`}</h2>
        <p>{why} <a className="mono" href={href('purchasing/' + d.po.po_id)}>{d.po.po_ref}</a>, {plural(d.state === 'here' ? d.po.units_ordered : d.po.units_outstanding, 'item')}.</p>
        <div className="row wrap">{d.state !== 'here' && <><Button disabled={!canAct || busy} onClick={onHere}>Yes, it's here</Button>{late && <Button disabled={!canAct || busy || d.state === 'chased'} onClick={onChase}>{busy ? 'Writing it…' : d.state === 'chased' ? 'Already chased' : 'No, chase it'}</Button>}</>}<Button variant="ghost" onClick={onSkip}>{picked ? 'Close' : 'Not sure, next one'}</Button></div></div>
      {d.items.length > 0 && <ul className="buy-tiles">{d.items.slice(0, 6).map((i) => <li key={i.key}><Pic shape={i.shape} colour={i.colour} height={46} /><span><b className="num">{i.qty}</b>{i.name}{i.colour && <small>{i.colour}</small>}</span></li>)}{d.items.length > 6 && <li className="more">and {plural(d.items.length - 6, 'more product')}</li>}</ul>}
    </section>
  );
}
