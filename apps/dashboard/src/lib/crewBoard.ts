import type { QueueRow } from '../data/types';
import { localDay, type Away, type HistoryRow, type Skill, type Worker } from './crew';
import { METHOD_LABEL } from './domain';

// Crew: who can do what on a day, and the jobs that still need somebody.
export interface Cover { id: string; operator_id: string; method_code: string; day: string }
export interface CrewTask { key: string; steps: QueueRow[]; method: string; units: number; minutes: number; due: string | null; operator: string | null; running: boolean }
export const methodName = (m: string): string => (m === 'dtf' ? 'DTF pressing' : METHOD_LABEL[m] ?? m.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()));
export const first = (name: string): string => name.split(' ')[0];
export const hours = (min: number): string => { const m = Math.round(min); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
const LIVE = ['pending', 'ready', 'in_progress'];

// The jobs for a day. Orders with the same design and the same person are one job, because they are run together. Today also shows anything earlier that nobody was given.
export function tasksFor(queue: readonly QueueRow[], day: string, today: string, design: (order: string, method: string) => string): CrewTask[] {
  const by = new Map<string, QueueRow[]>();
  for (const q of queue) {
    const d = localDay(q.planned_start); if (!LIVE.includes(q.status) || q.blocked_reason || !d) continue;
    if (d !== day && !(day === today && d < today && !q.operator_id)) continue;
    const look = design(q.order_id, q.method_code), k = [q.method_code, q.operator_id ?? '', q.status === 'in_progress' ? 'now' : '', look || q.step_id].join('|'); by.set(k, [...(by.get(k) ?? []), q]);
  }
  return [...by].map(([key, steps]) => ({ key, steps, method: steps[0].method_code, units: steps.reduce((a, s) => a + s.units, 0), minutes: steps.reduce((a, s) => a + (s.est_minutes ?? 0) + (s.setup_minutes ?? 0), 0), due: steps.map((s) => s.due_date ?? '').filter(Boolean).sort()[0] ?? null, operator: steps[0].operator_id, running: steps[0].status === 'in_progress' }))
    .sort((a, b) => (a.due ?? '9').localeCompare(b.due ?? '9') || b.minutes - a.minutes || a.key.localeCompare(b.key));
}

export const levelOf = (skills: readonly Skill[], op: string, method: string): number | null => skills.find((s) => s.operator_id === op && s.kind === 'method' && s.ref === method)?.level ?? null;
export const awayOn = (away: readonly Away[], op: string, day: string): Away | null => away.find((a) => a.operator_id === op && a.from_date <= day && a.to_date >= day) ?? null;
export function canDo(skills: readonly Skill[], cover: readonly Cover[], op: string, method: string, day: string): 'skill' | 'cover' | 'no' {
  const l = levelOf(skills, op, method); if (l != null && l > 0) return 'skill';
  if (l === 0) return 'no';
  if (cover.some((c) => c.operator_id === op && c.method_code === method && c.day === day)) return 'cover';
  return skills.some((s) => s.operator_id === op) ? 'no' : 'skill';   // nothing recorded for them at all, so nothing rules them out
}
export interface CrewFacts { workers: readonly Worker[]; skills: readonly Skill[]; cover: readonly Cover[]; away: readonly Away[]; history: readonly HistoryRow[] }
export const whoCan = (f: CrewFacts, method: string, day: string): Worker[] => f.workers.filter((w) => !awayOn(f.away, w.id, day) && canDo(f.skills, f.cover, w.id, method, day) !== 'no');
const made = (f: CrewFacts, op: string, method: string) => f.history.find((h) => h.operator_id === op && h.method_code === method)?.units ?? 0;
// Who has done the most of this before, out of the people who are in and are not barred from it.
export function mostDone(f: CrewFacts, method: string, day: string | null): Worker | null {
  return f.workers.filter((w) => (!day || !awayOn(f.away, w.id, day)) && levelOf(f.skills, w.id, method) !== 0 && made(f, w.id, method) > 0).sort((a, b) => made(f, b.id, method) - made(f, a.id, method))[0] ?? null;
}
export const pastWords = (f: Pick<CrewFacts, 'history'>, op: string, method: string): string => {
  const h = f.history.find((x) => x.operator_id === op && x.method_code === method); if (!h) return 'No records';
  return `${h.units.toLocaleString('en-GB')} made${h.last_done ? `, last on ${new Date(h.last_done + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : ''}`;
};

// Skills and hours ---------------------------------------------------------------------------------------------------------------------------------
export const LEVELS: { level: number | null; name: string }[] = [{ level: null, name: 'Not set' }, { level: 1, name: 'Learning' }, { level: 2, name: 'Competent' }, { level: 3, name: 'Expert' }, { level: 0, name: 'Not allowed' }];
export const levelName = (l: number | null): string => LEVELS.find((x) => x.level === l)?.name ?? 'Not set';
export const nextLevel = (l: number | null): number | null => LEVELS[(LEVELS.findIndex((x) => x.level === l) + 1) % LEVELS.length].level;
const ORDER = ['embroidery', 'dtf', 'uv', 'dtg'];
export const inOrder = (methods: Iterable<string>): string[] => [...new Set(methods)].filter((m) => m && m !== 'packing').sort((a, b) => (ORDER.indexOf(a) + 9) % 9 - (ORDER.indexOf(b) + 9) % 9 || a.localeCompare(b));
