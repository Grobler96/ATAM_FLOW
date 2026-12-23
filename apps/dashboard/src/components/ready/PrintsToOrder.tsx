import { useMemo, useState } from 'react';
import { Button, Skeleton } from '../../ui/primitives';
import { useToast } from '../../ui/overlay';
import { refreshAll } from '../../data/store';
import { navigate } from '../../router';
import { plural } from '../../lib/domain';
import { setOrderScope } from '../../lib/scope';
import { leaveOut } from '../../lib/designs';
import { dueWords, readPrints } from '../../lib/gettingReady';
import type { DtfItemRow } from '../../lib/preproduction';
import { DesignPic } from './DesignPic';
import { useDesigns } from './useDesigns';

// Ordering the prints: first say who is making each order, then one tile for each design with how many are needed. Writing the order sends nothing.
const usePlan = (items: DtfItemRow[], leftOut: ReadonlySet<string>) => { const d = useDesigns(); return useMemo(() => readPrints(items, new Map(d.designs.map((x) => [x.key, x])), leftOut), [items, d.designs, leftOut]); };

export function PrintsHead({ items, leftOut, loading, drafts, waiting }: { items: DtfItemRow[]; leftOut: ReadonlySet<string>; loading: boolean; drafts: number; waiting: number }) {
  const p = usePlan(items, leftOut), rest = [drafts ? `${plural(drafts, 'order')} waiting to be sent.` : '', waiting ? `${plural(waiting, 'order')} on ${waiting === 1 ? 'its' : 'their'} way.` : ''].filter(Boolean).join(' ');
  return <div className="page-head"><div><h1>DTF prints</h1><p className="rdy-brief" role="status">{loading ? 'Loading…' : `${p.ready > 0 ? `${plural(p.ready, 'print')} ${p.ready === 1 ? 'has a file' : 'have a file'} and can be ordered.` : 'No prints to order.'}${p.missingPrints > 0 ? ` ${p.ready > 0 ? 'Another ' : ''}${p.missingPrints.toLocaleString('en-GB')} ${p.missingPrints === 1 ? 'is' : 'are'} waiting for a file.` : ''} ${rest}`}</p></div></div>;
}

export function PrintsToOrder({ items, leftOut, loading, drafts, canBuild, onWrite }: { items: DtfItemRow[]; leftOut: ReadonlySet<string>; loading: boolean; drafts: number; canBuild: boolean; onWrite: (orderIds: string[]) => void }) {
  const toast = useToast(), [mine, setMine] = useState<Record<string, boolean>>({}), [all, setAll] = useState(false), [each, setEach] = useState(false), [saving, setSaving] = useState<string | null>(null), [asked, setAsked] = useState(false);
  const out = useMemo(() => { const s = new Set(leftOut); for (const [k, v] of Object.entries(mine)) if (v) s.add(k); else s.delete(k); return s; }, [leftOut, mine]), p = usePlan(items, out), n = p.undecided.length, tiles = all ? p.tiles : p.tiles.slice(0, 12);

  async function decide(list: typeof p.undecided, scope: 'in_house' | 'third_party') {
    const done: typeof list = [], bad: string[] = [];
    for (const o of list) { setSaving(`${done.length + bad.length + 1} of ${list.length}`); const r = await setOrderScope(o.id, scope, 'Decided on the DTF prints page'); if (r.ok === false) bad.push(`${o.ref.replace('#', '')}: ${String(r.error)}`); else done.push(o); }
    setSaving(null); setAsked(false); const words = scope === 'in_house' ? 'in house' : 'third party';
    if (done.length) toast.push({ tone: 'good', title: `${plural(done.length, 'order')} set to ${words}`, body: scope === 'in_house' ? 'Flow buys these prints from Super Print.' : 'The decorator buys their own prints, so they have left this page.', action: { label: 'Undo', run: () => void back(done) } }, 9000);
    if (bad.length) toast.push({ tone: 'bad', title: `${plural(bad.length, 'order')} could not be saved`, body: bad.slice(0, 3).join(' ') }, 9000);
    await refreshAll();
  }
  async function back(list: typeof p.undecided) {
    let bad = 0; for (const o of list) { const r = await setOrderScope(o.id, null, 'Undone on the DTF prints page'); if (r.ok === false) bad++; }
    toast.push(bad ? { tone: 'bad', title: `${plural(bad, 'order')} could not be changed back` } : { tone: 'good', title: 'Changed back', body: 'Nothing was ordered.' }); await refreshAll();
  }
  async function flip(hash: string, on: boolean) {
    setMine((m) => ({ ...m, [hash]: on })); const r = await leaveOut(hash, on); const forget = () => setMine((m) => { const { [hash]: _, ...rest } = m; return rest; });
    if (r.ok === false) { forget(); toast.push({ tone: 'bad', title: 'That was not saved', body: String(r.error) }); return; }
    await refreshAll(); forget();
  }
  if (loading) return <Skeleton h={420} r={16} />;
  return (
    <>
      {n > 0 && <section className="rdy-hero mid" aria-label="Who is making them" style={asked ? { boxShadow: '0 0 0 3px #8db8ff' } : undefined}><div><h2>{n === 1 ? `Are we making order ${p.undecided[0].ref.replace('#', '')} ourselves?` : `Are we making these ${n} orders ourselves?`}</h2><p>Nobody has said yet. Decorators buy their own prints, so settle this before you order any.</p></div>
        <div className="row"><Button className="btn white" disabled={!canBuild || !!saving} title={canBuild ? '' : 'Your role cannot change this'} onClick={() => void decide(p.undecided, 'in_house')}>{saving ? `Saving ${saving}…` : n === 1 ? 'Yes, we are' : `Yes, all ${n}`}</Button>{n === 1 ? <Button className="btn line" disabled={!canBuild || !!saving} onClick={() => void decide(p.undecided, 'third_party')}>No, a decorator is</Button> : <Button className="btn line" aria-expanded={each} disabled={!canBuild || !!saving} onClick={() => setEach((x) => !x)}>Choose one by one</Button>}</div>
        {each && n > 1 && <div className="dtf-who">{p.undecided.map((o) => { const d = dueWords(o.due); return <div key={o.id}><span><b>{o.ref.replace('#', '')}</b> {o.customer ?? ''}<small>{plural(o.prints, 'print')}, {o.due ? (d.late ? `was due ${d.text}` : `due ${d.text}`) : 'no due date'}</small></span><Button disabled={!!saving} aria-label={`Order ${o.ref.replace('#', '')} in house`} onClick={() => void decide([o], 'in_house')}>In house</Button><Button disabled={!!saving} aria-label={`Order ${o.ref.replace('#', '')} third party`} onClick={() => void decide([o], 'third_party')}>Third party</Button></div>; })}</div>}
      </section>}
      <div className="dtf-two">
        <section className="panel rdy-panel" aria-label="Prints to order"><div><h2>Order to Super Print</h2><small>One picture for each design, however many orders use it. Click one to leave it out.</small></div>
          {p.tiles.length === 0 ? <p className="sub">{p.missingPrints > 0 ? 'None of the prints has its file yet.' : 'There is nothing to order.'}</p> : <div className="dsg-tiles wide">{tiles.map((t) => <button key={t.hash} type="button" className={`rdy-tile ${t.out ? 'off' : 'in'}`} aria-pressed={!t.out} disabled={!canBuild || t.hash.startsWith('f:')} aria-label={`${t.area}, ${plural(t.qty, 'print')} for ${plural(t.orders.length, 'order')}, ${t.out ? 'left out' : 'in the order'}`} onClick={() => void flip(t.hash, !t.out)}><DesignPic path={t.path} thumb={t.thumb} /><span><span className="num">{t.qty}</span>{t.area}<small>{t.out ? 'Left out' : t.size || plural(t.orders.length, 'order')}</small></span></button>)}</div>}
          {p.tiles.length > 12 && <Button style={{ alignSelf: 'flex-start' }} onClick={() => setAll((x) => !x)}>{all ? 'Show the biggest 12' : `Show all ${p.tiles.length} designs`}</Button>}
        </section>
        <div>
          <section className="panel dtf-side" aria-label="This order"><h2>This order</h2><p className="dtf-big num" data-testid="dtf-total">{plural(p.prints, 'print')}</p><p className="sub">{plural(p.designs, 'design')}, nothing ordered yet</p>
            <Button variant="primary" disabled={!canBuild || p.prints === 0} title={canBuild ? '' : 'Managers, admins and production planners only'} onClick={() => { if (n > 0) { setAsked(true); toast.push({ tone: 'info', title: 'First say who is making these orders', body: 'The question is at the top of the page.' }); return; } onWrite(p.orderIds); }}>Write the order</Button>
            {drafts > 0 && <Button onClick={() => navigate('dtf-prints/draft')}>Read the {drafts === 1 ? 'one' : drafts} waiting to be sent</Button>}<p className="sub">You read it before it goes. Nothing sends by itself.</p></section>
          {p.missing.length > 0 && <section className="panel dtf-side" aria-label="Files missing"><h2>{plural(p.missing.length, 'order')} {p.missing.length === 1 ? 'is' : 'are'} missing print files</h2><p className="sub">{plural(p.missingPrints, 'print')} can&rsquo;t be ordered until these files are in Flow. The bar shows how many are here.</p>
            {p.missing.map((m) => <button key={m.ref} type="button" className="dtf-miss" aria-label={`Order ${m.ref.replace('#', '')}, ${m.missing} of ${m.total} missing. Add the files`} onClick={() => navigate('artwork/' + m.ref.replace('#', ''))}><b>{m.ref.replace('#', '')}</b><i aria-hidden><i style={{ width: `${Math.round((100 * (m.total - m.missing)) / m.total)}%` }} /></i><span>{m.missing} missing</span></button>)}</section>}
        </div>
      </div>
    </>
  );
}
