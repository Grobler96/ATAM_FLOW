import type { QueueRow } from '../data/types';

// What the Floor screen tells a worker about the day: which job is next and why, and how big the day is.
// It only reads the plan. Starting and finishing still go through the same buttons as before.
type Job = Pick<QueueRow, 'due_date' | 'is_late' | 'planned_start' | 'planned_end' | 'machine_code' | 'units' | 'est_minutes' | 'setup_minutes'>;

const DAY = 86_400_000;
const dayText = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const timeText = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

// Short plain reasons the job is next, most important first.
export function whyNext(q: Job, now: number = Date.now()): string[] {
  const out: string[] = [];
  if (q.due_date) {
    const due = Date.parse(q.due_date);
    if (q.is_late || due < now - DAY / 2) out.push(`Late: it was due ${dayText(q.due_date)}`);
    else if (due - now <= 3 * DAY) out.push(`Due ${dayText(q.due_date)}`);
  } else if (q.is_late) out.push('Late');
  if (q.planned_start) out.push(`Planned for ${timeText(q.planned_start)}${q.machine_code ? ` on ${q.machine_code}` : ''}`);
  else if (q.machine_code) out.push(`On ${q.machine_code}`);
  if (out.length === 0) out.push('Next in your plan');
  return out;
}

export interface DayGlance { jobs: number; units: number; minutes: number; partial: boolean; finishBy: string | null }

// The size of the day: how many jobs, pieces and minutes, and when the last planned one should be done.
export function dayGlance(jobs: readonly Job[]): DayGlance {
  let minutes = 0, units = 0, partial = false, finish = 0;
  for (const j of jobs) {
    units += j.units;
    if (j.est_minutes == null) partial = true; else minutes += j.est_minutes + (j.setup_minutes ?? 0);
    const end = j.planned_end ? Date.parse(j.planned_end) : 0; if (end > finish) finish = end;
  }
  return { jobs: jobs.length, units, minutes: Math.round(minutes), partial, finishBy: finish ? new Date(finish).toISOString() : null };
}

export function minutesText(m: number): string {
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60; return r ? `${h} h ${r} min` : `${h} h`;
}

