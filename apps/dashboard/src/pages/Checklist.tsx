import { useState } from 'react';
import { Button, ErrorState, Skeleton } from '../ui/primitives';
import { useView } from '../data/store';
import { useCtx } from '../data/context';
import { navigate } from '../router';
import { QC_TABS } from './QualityCheck';
import { call, each, Hero, Tabs, useRun } from '../components/crew/shared';
import { saveOf, unused } from '../lib/checks';
import { inOrder, methodName } from '../lib/crewBoard';
import { qcAction, type CriterionRow, type QcStandardsRow } from '../lib/quality';
import { plural, shortDate } from '../lib/domain';
import type { MakeMachine } from '../lib/making';
import type { OrderRow } from '../data/types';

// Checklist: what everyone looks at before an order leaves. A manager or admin agrees it, and changing anything means agreeing it again.
const KEPT = 'atam.checklist.kept', methodText = (m: string) => (m === 'dtf' ? 'DTF prints' : methodName(m));
export function ChecklistPage() {
  const v = useView<CriterionRow>('ui_qc_criteria'), sv = useView<QcStandardsRow>('ui_qc_standards'), orders = useView<OrderRow>('ui_orders'), machines = useView<MakeMachine>('ui_make_machines'), { senior } = useCtx(), { run, busy } = useRun(), [text, setText] = useState(''), [kept, setKept] = useState(() => { try { return localStorage.getItem(KEPT) ?? ''; } catch { return ''; } });
  if (v.error) return <ErrorState message={v.error} onRetry={() => void v.refresh()} />;
  const std = sv.rows[0], live = v.rows.filter((c) => c.is_active), open = orders.rows.filter((o) => !o.shipped_at && !['dispatched', 'cancelled'].includes(o.order_status)), use = new Map<string, number>(); for (const o of open) for (const m of o.decoration_methods) use.set(m, (use.get(m) ?? 0) + 1);
  const ready = !v.loading && !orders.loading && !machines.loading && !sv.loading && !orders.error && !machines.error, spare = ready && !std?.is_confirmed ? unused(v.rows, new Set(use.keys()), new Set(machines.rows.filter((m) => m.is_active).map((m) => m.method_code))) : null, off = !senior || busy, why = senior ? undefined : 'Managers and admins only', name = text.trim();
  const save = (c: CriterionRow, x: Partial<CriterionRow>, said: string) => void run(() => qcAction('set_criterion', saveOf(c, x)), said, () => () => qcAction('set_criterion', saveOf(c)));
  const keep = (m: string) => { try { localStorage.setItem(KEPT, m); } catch { /* only for this visit */ } setKept(m); };
  const groups = [null, ...inOrder(v.rows.map((c) => c.method_code ?? ''))];
  const hero = std?.is_confirmed ? <Hero tone="done" title="These are your checks" acts={<Button className="btn white" onClick={() => navigate('quality')}>Go to quality checks</Button>}><p>{plural(live.length, 'check')}{std.confirmed_at ? `, agreed ${shortDate(std.confirmed_at.slice(0, 10))}` : ''}. Change any of them and Flow asks you to agree again.</p></Hero>
    : spare && kept !== spare.method ? <Hero title={`You don’t do ${methodText(spare.method)}, so switch ${spare.items.length === 1 ? 'that check' : `those ${spare.items.length}`} off?`} acts={<><Button className="btn white" disabled={off} title={why} onClick={() => void run(() => each(spare.items, (c) => qcAction('set_criterion', saveOf(c, { is_active: false }))), `The ${methodText(spare.method)} checks are off`, () => () => each(spare.items, (c) => qcAction('set_criterion', saveOf(c))))}>{spare.items.length === 1 ? 'Switch it off' : `Switch the ${spare.items.length} off`}</Button><Button className="btn line" onClick={() => keep(spare.method)}>Keep {spare.items.length === 1 ? 'it' : 'them'}</Button></>}><p>No open order needs {methodText(spare.method)}, and there is no machine for it. That leaves {plural(live.length - spare.items.length, 'check')} to agree.</p></Hero>
      : <Hero title={live.length ? `Are these ${plural(live.length, 'check')} right?` : 'There are no checks yet'} acts={live.length > 0 && <Button className="btn white" disabled={off} title={why} onClick={() => void run(() => call('qc_checklist_agree', {}), 'Checklist agreed')}>Yes, these are our checks</Button>}><p>{live.some((c) => c.is_placeholder) ? 'They came with Flow as examples. ' : std?.confirmed_at ? 'Something has changed since they were last agreed. ' : ''}Change what you like, then agree them. Only a manager or admin can.</p></Hero>;
  return (
    <div className="rdy mk cq">
      <div className="page-head"><div><h1>Checklist</h1><p className="rdy-brief" role="status">What everyone looks at before an order leaves.{std && !std.is_confirmed ? ' Nobody has agreed these yet.' : ''}</p></div><Button onClick={() => navigate('quality', { view: 'checklist' })}>Change the wording</Button></div>
      <Tabs at="quality/checklist" label="Quality" tabs={QC_TABS} />
      {!ready && !orders.error && !machines.error ? <Skeleton h={300} r={16} /> : <>{hero}
        <div className="cq-lists">{groups.map((m) => { const l = v.rows.filter((c) => c.method_code === m).sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)), n = m ? use.get(m) ?? 0 : 0; return (
          <section key={m ?? 'all'} className="panel rdy-panel" aria-label={m ? methodText(m) : 'Every garment'}><h2>{m ? methodText(m) : 'Every garment'}</h2><p className="sub">{m ? (n ? `${plural(n, 'open order')} ${n === 1 ? 'uses' : 'use'} it` : 'No open orders use it') : 'Checked on every order'}</p>
            {l.map((c) => <div key={c.id} className={`cq-check${c.is_active ? '' : ' off'}`}><span>{c.name}</span>{c.is_active && <Button aria-pressed={c.needs_photo} aria-label={`${c.name}: photo needed if bad`} disabled={off} title={why} onClick={() => save(c, { needs_photo: !c.needs_photo }, c.needs_photo ? 'A photo is no longer needed' : `A bad “${c.name}” now needs a photo`)}>Photo if bad</Button>}<Button className="cq-on" aria-pressed={c.is_active} aria-label={`${c.name}: ${c.is_active ? 'on' : 'off'}`} disabled={off} title={why} onClick={() => save(c, { is_active: !c.is_active }, `${c.name} is ${c.is_active ? 'off' : 'on'}`)}>{c.is_active ? '✓ On' : 'Off'}</Button></div>)}
            {!m && senior && <form className="cq-off" onSubmit={(e) => { e.preventDefault(); if (name.length >= 3) void run(() => qcAction('set_criterion', { method: '', name, description: '', active: true, gates: [], required: false, critical: false, needs_photo: false }), `“${name}” added to every garment`).then((ok) => ok && setText('')); }}><input className="input" aria-label="Add your own check" placeholder="Add your own check" value={text} maxLength={80} onChange={(e) => setText(e.target.value)} /><Button disabled={busy || name.length < 3}>Add it to every garment</Button></form>}
          </section>); })}</div></>}
    </div>
  );
}
