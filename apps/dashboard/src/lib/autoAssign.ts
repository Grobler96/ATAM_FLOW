import type { QueueRow } from '../data/types';
import type { RecPlanRow } from './crew';

export interface AutoPick { step_id: string; order_id: string; order_ref: string; method_code: string; operator_id: string; name: string; due: string | null }
export interface AutoResult { picks: AutoPick[]; left: { order_ref: string; why: string }[] }

// Turns the day's suggestions into the jobs that can safely be given out without anyone ticking boxes.
// A job is only given out when the top suggestion is an eligible worker who still has room. Everything else is left for a person.
// Jobs are handed out in due-date order (no date last), then by planned start, so the work that has to leave first is covered first.
export function chooseAuto(plan: RecPlanRow[], queue: QueueRow[]): AutoResult {
  const byStep = new Map(queue.map((q) => [q.step_id, q] as const));
  const picks: AutoPick[] = []; const left: AutoResult['left'] = [];
  for (const r of plan) {
    const q = byStep.get(r.step_id);
    if (!q) { left.push({ order_ref: r.order_ref, why: 'no longer in the queue' }); continue; }
    if (q.operator_id) continue;
    if (!['pending', 'ready'].includes(q.status) || q.blocked_reason) { left.push({ order_ref: r.order_ref, why: q.blocked_reason ? 'blocked' : 'not ready' }); continue; }
    if (!r.best || !r.best.eligible) { left.push({ order_ref: r.order_ref, why: 'nobody suitable is free' }); continue; }
    if (r.best.warnings.some((w) => /already booked/i.test(w))) { left.push({ order_ref: r.order_ref, why: `${r.best.name} is already full that day` }); continue; }
    picks.push({ step_id: r.step_id, order_id: q.order_id, order_ref: r.order_ref, method_code: r.method_code, operator_id: r.best.operator_id, name: r.best.name, due: q.due_date });
  }
  const t = (d: string | null) => (d ? Date.parse(d) : Number.POSITIVE_INFINITY);
  const start = (id: string) => byStep.get(id)?.planned_start ?? '';
  picks.sort((a, b) => (t(a.due) - t(b.due)) || start(a.step_id).localeCompare(start(b.step_id)));
  return { picks, left };
}

export function autoSummary(assigned: number, left: AutoResult['left']): { title: string; body: string } {
  const title = assigned === 0 ? 'Nothing was given out' : `${assigned} job${assigned === 1 ? '' : 's'} given out`;
  if (left.length === 0) return { title, body: 'You can change any of them.' };
  const shown = left.slice(0, 4).map((l) => `${l.order_ref} (${l.why})`).join(', ');
  return { title, body: `${left.length} left for you: ${shown}${left.length > 4 ? ' and more' : ''}.` };
}
