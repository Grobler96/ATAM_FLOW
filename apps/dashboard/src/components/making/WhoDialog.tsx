import { useState } from 'react';
import { Modal, useToast } from '../../ui/overlay';
import { Button } from '../../ui/primitives';
import { refreshAll, useView } from '../../data/store';
import { crewAction, ymd, type Away, type Skill, type Worker } from '../../lib/crew';
import { plural } from '../../lib/domain';
import type { Job, MakeMachine } from '../../lib/making';
import { href } from '../../router';

// How somebody stands with one kind of work: their skill as it is kept on the Crew page.
export function trained(skills: readonly Skill[], operator: string, method: string): 'yes' | 'no' | 'never' { const s = skills.find((x) => x.operator_id === operator && x.kind === 'method' && x.ref === method); return s ? (s.level > 0 ? 'yes' : 'never') : 'no'; }
export function useCrewOn() {
  const ws = useView<Worker>('ui_operators'), sk = useView<Skill>('ui_operator_skills'), aw = useView<Away>('ui_operator_absence');
  return { workers: ws.rows.filter((w) => w.is_active), skills: sk.rows, away: (id: string, day = ymd(new Date())) => aw.rows.find((a) => a.operator_id === id && a.from_date <= day && a.to_date >= day) ?? null, loading: ws.loading };
}

// Puts one person on every job a machine still has to do.
export function WhoDialog({ machine, jobs, day, onClose }: { machine: MakeMachine; jobs: Job[]; day: string; onClose: () => void }) {
  const crew = useCrewOn(), toast = useToast(), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null), steps = jobs.flatMap((j) => j.steps).filter((s) => s.status === 'pending' || s.status === 'ready');
  async function put(id: string, name: string) {
    setBusy(true); setErr(null); let done = 0;
    for (const s of steps) { const r = await crewAction('assign_job', { order_id: s.order_id, method: s.method_code, operator_id: id, recommended_id: null, reason: `On the ${machine.name} for the day` }); if (r.ok === false) { setErr(`${done ? `${name} has ${plural(done, 'order')}, but ${s.order_ref} was refused: ` : ''}${String(r.error ?? 'That did not work.')}`); break; } done += 1; }
    setBusy(false); void refreshAll(); if (done === steps.length) { toast.push({ tone: 'good', title: `${name} is on the ${machine.name}` }); onClose(); }
  }
  return (
    <Modal open onClose={onClose} title={`Who is on the ${machine.name}?`}>
      <div className="stack mk-who">
        {steps.length === 0 ? <p>There is nothing left to start on this machine, so there is nobody to choose.</p> : <p className="muted">They get the {plural(steps.length, 'order')} this machine has not started yet.</p>}
        {steps.length > 0 && [...crew.workers].sort((a, b) => Number(trained(crew.skills, b.id, machine.method_code) === 'yes') - Number(trained(crew.skills, a.id, machine.method_code) === 'yes')).map((w) => { const t = trained(crew.skills, w.id, machine.method_code), a = crew.away(w.id, day); return (
          <Button key={w.id} disabled={busy || t === 'never' || !!a} onClick={() => void put(w.id, w.name)}><b>{w.name}</b><span>{a ? `Away${a.reason ? `: ${a.reason}` : ''}` : t === 'yes' ? 'Trained' : t === 'never' ? 'Not allowed on this' : 'Not trained'}</span></Button>); })}
        {err && <div className="callout" role="alert">{err}</div>}
        <p className="dim">Skills, hours and days off are kept on <a href={href('crew')}>Crew</a>.</p>
      </div>
    </Modal>
  );
}
