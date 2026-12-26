import { useState } from 'react';
import { Button, ErrorState, Skeleton } from '../ui/primitives';
import { useView } from '../data/store';
import { useCtx } from '../data/context';
import { navigate } from '../router';
import { Count, QC_TABS } from './QualityCheck';
import { Hero, Tabs, useRun } from '../components/crew/shared';
import { useLook } from '../components/crew/useLook';
import { OnGarment } from '../components/ready/DesignPic';
import { defectText, faults, isOpenRepair, repairUnits, stageOf, whyName } from '../lib/checks';
import { qcAction, type ReworkRow } from '../lib/quality';
import { plural } from '../lib/domain';
import type { ActionResult } from '../types';

// Repairs: everything that failed a check, where it has got to, and the one button that moves it on. Fixed or replaced garments go back to Quality check.
export function RepairsPage() {
  const v = useView<ReworkRow>('ui_rework_jobs'), look = useLook(), open = v.rows.filter(isOpenRepair).sort((a, b) => (a.due_date ?? '9').localeCompare(b.due_date ?? '9') || b.age_hours - a.age_hours), orders = new Set(open.map((r) => r.order_id)).size, wrong = faults(v.rows), top = wrong[0]?.n ?? 1;
  if (v.error) return <ErrorState message={v.error} onRetry={() => void v.refresh()} />;
  return (
    <div className="rdy mk cq">
      <div className="page-head"><div><h1>Repairs</h1><p className="rdy-brief" role="status">{v.loading ? 'Looking for repairs…' : orders ? `${plural(orders, 'order')} held until ${orders === 1 ? 'it is' : 'they are'} put right.` : 'Orders with something wrong are held here until they are put right.'}</p></div><Button onClick={() => navigate('quality', { view: 'rework' })}>Every repair, in a list</Button></div>
      <Tabs at="quality/repairs" label="Quality" tabs={QC_TABS} />
      {v.loading ? <Skeleton h={300} r={16} /> : <>
        {open.length === 0 && <Hero tone="done" title="Nothing needs fixing" acts={<Button className="btn white" onClick={() => navigate('quality')}>Go to quality checks</Button>}><p>When a check finds something bad, it comes here.</p></Hero>}
        {open.map((r) => <Repair key={r.id} r={r} look={look} />)}
        <section className="panel rdy-panel" aria-label="What keeps going wrong"><h2>What keeps going wrong</h2>{wrong.length ? <><p className="sub">Garments that failed a check, by what was wrong. Biggest first.</p>{wrong.slice(0, 8).map((w) => <div key={w.name} className="mk-bar cq-bar"><span>{w.name}</span><i aria-hidden="true"><i style={{ width: `${Math.round((w.n / top) * 100)}%` }} /></i><span>{w.n}</span></div>)}</> : <p className="sub">No faults are recorded in Flow yet, so there is nothing to count. Once they are, the most common ones show here.</p>}</section></>}
    </div>
  );
}

function Repair({ r, look }: { r: ReworkRow; look: ReturnType<typeof useLook> }) {
  const { canAct } = useCtx(), { run, busy } = useRun(), [lost, setLost] = useState<number | null>(null), s = stageOf(r), n = repairUnits(r), ref = r.order_ref.replace('#', ''), one = n === 1, off = !canAct || busy, them = one ? 'it' : 'them';
  const step = (name: string, payload: Record<string, unknown> = {}) => qcAction('rework', { id: r.id, step: name, payload }), back = 'It is back on Quality check for a second look.';
  const scrap = (k: number) => void run(() => step('complete', { units_fixed: r.units - k, units_scrapped: k }), `#${ref} needs ${k} new`, undefined, r.units > k ? `The other ${r.units - k} ${r.units - k === 1 ? 'is' : 'are'} back on Quality check.` : undefined).then(() => setLost(null));
  // A repair that asked for a new garment from the start is still open, so it has to be finished as well before the second look is made.
  async function arrived(): Promise<ActionResult> { const a = await step('replacement', { status: 'received' }); return a.ok === false || r.status === 'complete' ? a : step('complete', { units_fixed: r.units, units_scrapped: 0 }); }
  const main = (label: string, f: () => void) => <Button className="btn white" disabled={off} title={canAct ? undefined : 'Your login can look but not change repairs'} onClick={f}>{label}</Button>;
  return (
    <section className="cq-repair" aria-label={`Repair on order ${ref}`} data-testid={`repair-${ref}`}><OnGarment design={look.designs(r.order_id)[0]} garment={look.garments(r.order_id)[0]} height={130} />
      <div><h2>{defectText(r.defect_type)}</h2><p>{plural(n, 'garment')} on order <a href={'#/orders/' + ref}>#{ref}</a>, {r.customer_name}. Cause: {whyName(r.cause).toLowerCase()}. The order can’t be sent yet.</p>{r.notes && <p className="sub">{r.notes}</p>}
        <ol className="cq-steps">{s.steps.map((l, i) => <li key={l} className={i < s.at ? 'ok' : i === s.at ? 'now' : ''} aria-current={i === s.at ? 'step' : undefined}><b>{i < s.at ? '✓ ' : ''}{l}</b></li>)}</ol>
        {lost !== null ? <div className="row"><Count label="How many can’t be saved" n={lost} min={1} max={r.units} set={setLost} words={(k) => `${k} can’t be saved`} />{main(`Yes, ${lost} ${lost === 1 ? 'needs' : 'need'} replacing`, () => scrap(lost))}<Button disabled={busy} onClick={() => setLost(null)}>Go back</Button></div> : <div className="row">
          {s.kind === 'new' ? (s.at === 0 ? main(one ? 'I’ve ordered a new one' : `I’ve ordered ${n} new ones`, () => void run(() => step('replacement', { status: 'ordered' }), 'Marked as ordered', undefined, 'Flow does not order it for you.')) : main(one ? 'It’s here and decorated' : 'They’re here and decorated', () => void run(arrived, `#${ref} is ready for a second look`, undefined, back)))
            : <>{r.status === 'open' && s.at === 0 ? main('Start fixing', () => void run(() => step('start'), `Started fixing #${ref}`)) : main(one ? 'It’s fixed' : 'They’re fixed', () => void run(() => step('complete', { units_fixed: r.units, units_scrapped: 0 }), `#${ref} is fixed`, undefined, back))}<Button className="btn line" disabled={off} onClick={() => (one ? scrap(1) : setLost(1))}>Can’t save {them}</Button></>}
          <Button variant="ghost" onClick={() => navigate('quality/' + r.rework_ref)}>More about it</Button></div>}</div>
    </section>
  );
}
