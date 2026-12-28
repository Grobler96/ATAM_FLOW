import { useMemo, useRef, useState } from 'react';
import { Button, ErrorState, Skeleton } from '../ui/primitives';
import { useToast } from '../ui/overlay';
import { useView } from '../data/store';
import { useCtx } from '../data/context';
import { navigate, type Route } from '../router';
import { QualityPage } from './Quality';
import { RepairsPage } from './Repairs';
import { ChecklistPage } from './Checklist';
import { Hero, Tabs, useRun } from '../components/crew/shared';
import { useLook } from '../components/crew/useLook';
import { OnGarment } from '../components/ready/DesignPic';
import { many } from '../components/making/useMaking';
import { checkParams, checkRank, itemsFor, queueState, STATE_TEXT, tally, WHY, type Answer, type Bad } from '../lib/checks';
import { qcAction, type CriterionRow, type QcCheckRow, type QcQueueRow, type QcStandardsRow } from '../lib/quality';
import { qcPhotoProblem, QC_MAX_FILES, uploadQcPhoto, type QcEvidence } from '../lib/qcPhotos';
import { plural } from '../lib/domain';
import type { ActionResult } from '../types';

// Quality check: one order at a time, next to its picture. Every item is Good or Bad, and anything bad goes to Repairs.
export const QC_TABS = [{ to: 'quality', name: 'Check' }, { to: 'quality/repairs', name: 'Repairs' }, { to: 'quality/checklist', name: 'Checklist' }];
export function QualityHome({ route }: { route: Route }) {
  const at = route.path[1]; if (route.query.size > 0) return <QualityPage route={route} />;
  return at === 'repairs' ? <RepairsPage /> : at === 'checklist' ? <ChecklistPage /> : at && at !== 'check' ? <QualityPage route={route} /> : <Check want={route.path[2]} />;
}

function Check({ want }: { want?: string }) {
  const queue = useView<QcQueueRow>('ui_qc_queue'), checks = useView<QcCheckRow>('ui_qc_checks'), crit = useView<CriterionRow>('ui_qc_criteria'), std = useView<QcStandardsRow>('ui_qc_standards').rows[0], look = useLook(), toast = useToast(), box = useRef<HTMLDivElement>(null), [sel, setSel] = useState<string | null>(want ?? null);
  const list = useMemo(() => queue.rows.map((q) => ({ q, ref: q.order_ref.replace('#', ''), state: queueState(q), pending: checks.rows.filter((c) => c.order_id === q.order_id && c.status === 'pending').sort((a, b) => a.created_at.localeCompare(b.created_at))[0] ?? null })).sort((a, b) => checkRank[a.state] - checkRank[b.state] || (a.q.due_date ?? '9').localeCompare(b.q.due_date ?? '9')), [queue.rows, checks.rows]);
  const todo = list.filter((x) => x.state === 'check' || x.state === 'again'), cur = todo.find((x) => x.ref === sel) ?? todo[0], error = queue.error ?? checks.error ?? crit.error, loading = queue.loading || checks.loading || crit.loading || look.loading, fixing = list.filter((x) => x.state === 'repair').length;
  if (error) return <ErrorState message={error} onRetry={() => void queue.refresh()} />;
  const text = (id: string) => { const g = look.garments(id); return g[0] ? many(g[0].qty, g[0].name) + (g.length > 1 ? ` and ${g.length - 1} more` : '') : null; };
  const open = (x: (typeof list)[number]) => { if (x.state === 'repair') return navigate('quality/repairs'); if (x.state === 'passed') return toast.push({ tone: 'info', title: `#${x.ref} has already passed`, body: 'There is nothing left to check on it.' }); setSel(x.ref); setTimeout(() => box.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 60); };
  return (
    <div className="rdy mk cq">
      <div className="page-head"><div><h1>Quality check</h1><p className="rdy-brief" role="status">{loading ? 'Looking for orders to check…' : `${todo.length ? `${plural(todo.length, 'order')} to check. Compare ${todo.length === 1 ? 'it' : 'each one'} with its picture.` : 'Nothing is waiting to be checked.'}${fixing ? ` ${fixing} ${fixing === 1 ? 'is' : 'are'} being put right.` : ''}`}</p></div><Button onClick={() => navigate('quality/list')}>All checks and records</Button></div>
      <Tabs at="quality" label="Quality" tabs={QC_TABS} />
      {loading ? <Skeleton h={380} r={16} /> : !cur && list.length === 0 ? <Hero tone="done" title="Nothing to check"><p>Orders come here once they have been made, and again after a repair.</p></Hero> : <div className="cq-qc">
        <section className="cq-queue" aria-label="Orders to check">{list.map((x) => <button key={x.q.order_id} type="button" className={`rdy-order${x === cur ? ' on' : ''}`} aria-pressed={x === cur} data-testid={`qc-${x.ref}`} onClick={() => open(x)}><OnGarment design={look.designs(x.q.order_id)[0]} garment={look.garments(x.q.order_id)[0]} height={58} /><span><b>#{x.ref}</b><small>{x.q.customer_name}</small><small className={x.state === 'passed' ? 'good' : x.state === 'check' ? '' : 'warn'}>{STATE_TEXT[x.state] || (text(x.q.order_id) ?? plural(x.q.total_units, 'item'))}</small></span></button>)}</section>
        <div ref={box}>{cur ? <One key={`${cur.q.order_id}|${cur.pending?.id ?? cur.q.last_result ?? ''}`} x={cur} title={text(cur.q.order_id)} look={look} crit={crit.rows} agreed={std?.is_confirmed ?? true} /> : <Hero tone="done" title="All checked"><p>{fixing ? 'The rest come back here once they are fixed.' : 'Every order has passed.'}</p></Hero>}</div></div>}
    </div>
  );
}

function One({ x, title, look, crit, agreed }: { x: { q: QcQueueRow; ref: string; state: string; pending: QcCheckRow | null }; title: string | null; look: ReturnType<typeof useLook>; crit: CriterionRow[]; agreed: boolean }) {
  const { canAct } = useCtx(), { run, busy } = useRun(), toast = useToast(), [said, setSaid] = useState<Record<string, Answer>>({}), [files, setFiles] = useState<Record<string, File[]>>({}), [all, setAll] = useState(0), [at, setAt] = useState(0), up = useRef(new WeakMap<File, QcEvidence>());
  const { q, pending } = x, units = Math.max(1, pending?.units_checked ?? q.total_units), line = pending?.order_line_id, methods = line ? look.lines.find((l) => l.id === line)?.decoration_methods ?? [] : look.methods(q.order_id), items = itemsFor(crit, pending?.gate ?? 'final', methods), designs = look.designs(q.order_id), garments = look.garments(q.order_id), d = designs[at] ?? designs[0];
  const t = tally(items, said, Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v.length])), units), failed = Math.min(t.most, Math.max(t.least, all)), put = (id: string, a: Answer) => setSaid((s) => ({ ...s, [id]: a }));
  function photo(id: string, picked: FileList | null) {
    const f = [...(picked ?? [])], bad = f.map(qcPhotoProblem).find(Boolean), had = Object.values(files).flat().length; if (bad) { toast.push({ tone: 'bad', title: 'That photo cannot be used', body: bad }); return; }
    if (had + f.length > QC_MAX_FILES) { toast.push({ tone: 'bad', title: `Only ${QC_MAX_FILES} photos can go with one check` }); return; } setFiles((s) => ({ ...s, [id]: [...(s[id] ?? []), ...f] }));
  }
  async function save(): Promise<ActionResult> {
    const evidence: QcEvidence[] = [];
    for (const c of t.bad) for (const f of files[c.id] ?? []) { let e = up.current.get(f); if (!e) { const r = await uploadQcPhoto(f, q.order_ref); if (!r.ok) return r; e = r.evidence; up.current.set(f, e); } evidence.push(e); }
    return qcAction('record_check', checkParams({ order_id: q.order_id, units, pending }, items, said, t.bad.length ? failed : 0, evidence));
  }
  const label = busy ? 'Saving…' : t.todo ? `${t.todo} still to answer` : t.photo ? 'Add the photo first' : t.bad.length ? `Send ${failed} to be fixed` : units === 1 ? 'Pass it' : `Pass all ${units}`;
  return (
    <section className="cq-one" aria-label={`Check order ${x.ref}`}>
      <div className="cq-look"><div className="dsg-stage"><OnGarment design={d} garment={garments[0]} height={330} /></div>{designs.length > 1 && <div className="row" role="group" aria-label="Which design">{designs.map((k, i) => <Button key={k.key} aria-pressed={k === d} onClick={() => setAt(i)}>{k.area || `Design ${i + 1}`}</Button>)}</div>}{!d && <p>There is no picture for this order in Flow. Check it against the order sheet.</p>}</div>
      <div className="cq-ask"><div><h2>{x.state === 'again' ? 'Look again: ' : ''}{pending && units !== q.total_units ? `${units} of ${title ?? plural(q.total_units, 'item')}` : title ?? plural(units, 'item')}</h2><p>Order <a href={'#/orders/' + x.ref}>#{x.ref}</a>, {q.customer_name}.{garments[0]?.colour ? ` ${garments[0].colour}.` : ''}{d ? ` ${d.area}${d.width && d.height ? `, ${Math.round(d.width)} × ${Math.round(d.height)} mm` : ''}.` : ''}</p></div>
        {!agreed && <p className="sub">These checks came with Flow and nobody has agreed them yet. <a href="#/quality/checklist">Look at the checklist</a>.</p>}
        {items.length === 0 && <p>There are no checks for this kind of order. Add some on the <a href="#/quality/checklist">checklist</a>.</p>}
        {items.map((c) => { const a = said[c.id], no = a && a !== 'good' ? (a as Bad) : null, n = files[c.id]?.length ?? 0; return (
          <div key={c.id} className={`cq-item${no ? ' no' : a ? ' ok' : ''}`} role="group" aria-label={c.name}><div><span>{c.name}{c.description && <small>{c.description}</small>}</span><Button className="good" aria-pressed={a === 'good'} aria-label={`${c.name}: good`} disabled={!canAct || busy} onClick={() => put(c.id, 'good')}>Good</Button><Button className="bad" aria-pressed={!!no} aria-label={`${c.name}: bad`} disabled={!canAct || busy} onClick={() => !no && put(c.id, { n: 1, why: 'unknown' })}>Bad</Button></div>
            {no && <div className="cq-bad">{units > 1 && <Count label={`How many are bad: ${c.name}`} n={no.n} min={1} max={units} set={(v) => put(c.id, { ...no, n: v })} words={(v) => `${v} bad`} />}<div role="group" aria-label="Why">{WHY.map((w) => <Button key={w.id} aria-pressed={no.why === w.id} onClick={() => put(c.id, { ...no, why: w.id })}>{w.label}</Button>)}</div>
              <label className="btn cq-file">{n ? `✓ ${plural(n, 'photo')} added` : c.needs_photo ? 'Add a photo (needed)' : 'Add a photo'}<input type="file" accept="image/jpeg,image/png,image/webp,image/heic" aria-label={`Add a photo: ${c.name}`} onChange={(e) => { photo(c.id, e.target.files); e.target.value = ''; }} /></label>{n > 0 && <Button onClick={() => setFiles((s) => ({ ...s, [c.id]: [] }))}>Remove</Button>}</div>}</div>); })}
        {t.most > t.least && <div className="cq-item no" role="group" aria-label="How many garments"><p>How many garments are bad in all?</p><Count label="Garments that are bad in all" n={failed} min={t.least} max={t.most} set={setAll} words={(v) => plural(v, 'garment')} /></div>}
        <Button data-testid="qc-save" className={`mk-big ${t.todo || t.photo ? '' : t.bad.length ? 'cq-red' : 'cq-green'}`} disabled={!canAct || busy || t.todo > 0 || !!t.photo} title={canAct ? undefined : 'Your login can look but not record a check'} onClick={() => void run(save, t.bad.length ? `#${x.ref}: ${failed} sent to Repairs` : `#${x.ref} passed`, undefined, t.bad.length ? 'The order can’t be sent until it is sorted.' : 'It can be packed once nothing else is waiting on it.')}>{label}</Button></div>
    </section>
  );
}
export function Count({ label, n, min, max, set, words }: { label: string; n: number; min: number; max: number; set: (n: number) => void; words: (n: number) => string }) {
  return <div className="mk-step" role="group" aria-label={label}><Button aria-label="One less" disabled={n <= min} onClick={() => set(n - 1)}>−</Button><b aria-live="polite">{words(n)}</b><Button aria-label="One more" disabled={n >= max} onClick={() => set(n + 1)}>+</Button></div>;
}
