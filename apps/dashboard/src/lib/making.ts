import type { QueueRow } from '../data/types';
import { localDay, type TimeRow } from './crew';
import { plural } from './domain';

// Making today: the jobs for one day, how long each takes on each machine, and how far along they are. A job is what goes on a machine in one go, so two orders for the same
// customer with the same logo are one job. The database works out the same minutes when the plan is saved (flow.make_minutes).
export interface MakeMachine { id: string; code: string; name: string; method_code: string; heads: number; is_active: boolean; status: string }
export interface MakePlanRow { day: string; set_by: string; set_at: string }
export interface Job { key: string; steps: QueueRow[]; n: number; made: number; method: string; stitches: number | null; est: number; set?: number | null; customer: string | null; due: string | null; machine: string | null; done: boolean; started: boolean; running: QueueRow | null; blocked: string | null }
export interface Line { order_id: string; decoration_methods: readonly string[]; stitches_per_piece: number | null; qty_required: number }
export type Lanes = Record<string, string[]>;

const OPEN = ['pending', 'ready', 'in_progress'];
export const refs = (j: Job): string[] => j.steps.map((s) => s.order_ref.replace('#', ''));
export const andList = (l: readonly string[]): string => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`);

// The day to show: today if it has anything in it (or left over from before), otherwise the next day that has.
export function planDay(queue: readonly QueueRow[], times: readonly TimeRow[], today: string): string {
  const left = queue.filter((q) => OPEN.includes(q.status) && q.planned_start).map((q) => localDay(q.planned_start)).sort();
  if (!left.length || left[0] <= today || times.some((t) => t.status === 'complete' && localDay(t.finished_at) === today)) return today;
  return left[0];
}

// Average stitches on each piece of an order, for one kind of decoration.
export function stitchesOf(lines: readonly Line[], method: string): number | null {
  let s = 0, n = 0; for (const l of lines) if (l.stitches_per_piece != null && l.decoration_methods.includes(method)) { s += l.stitches_per_piece * l.qty_required; n += l.qty_required; }
  return n ? s / n : null;
}

export function readJobs(queue: readonly QueueRow[], times: readonly TimeRow[], lines: ReadonlyMap<string, readonly Line[]>, designs: (orderId: string, method: string) => string, day: string, own?: ReadonlyMap<string, number>): Job[] {
  const T = new Map(times.map((t) => [t.step_id, t])), m = new Map<string, QueueRow[]>();
  const mine = queue.filter((q) => (OPEN.includes(q.status) ? !!q.planned_start && localDay(q.planned_start) <= day : q.status === 'complete' && localDay(T.get(q.step_id)?.finished_at ?? null) === day));
  for (const q of [...mine].sort((a, b) => (a.planned_start ?? '').localeCompare(b.planned_start ?? '') || a.order_ref.localeCompare(b.order_ref))) {
    const d = designs(q.order_id, q.method_code), touched = q.status === 'in_progress' || q.status === 'complete';
    // Together only if it is the same customer and exactly the same design. Once a machine has started one of them, the others only join it on that machine.
    const base = d && q.customer_name && !q.blocked_reason ? `${q.customer_name}|${q.method_code}|${d}` : q.step_id, had = m.get(base), other = had?.some((h) => h.machine_id !== q.machine_id && (touched || h.status === 'in_progress' || h.status === 'complete'));
    const key = other ? `${base}|${q.machine_id}` : base; m.set(key, [...(m.get(key) ?? []), q]);
  }
  return [...m].map(([key, steps]) => {
    const n = steps.reduce((a, s) => a + s.units, 0), st = steps.map((s) => ({ s, v: stitchesOf(lines.get(s.order_id) ?? [], s.method_code) })), rank: Record<string, number> = { complete: 0, in_progress: 1 };
    const sorted = [...steps].sort((a, b) => (rank[a.status] ?? 2) - (rank[b.status] ?? 2));
    return { key, steps: sorted, n, method: steps[0].method_code, stitches: st.every((x) => x.v != null) ? Math.max(...st.map((x) => x.v as number)) : null, est: steps.reduce((a, s) => a + (s.est_minutes ?? 0), 0), set: own && steps.every((s) => own.has(s.step_id)) ? steps.reduce((a, s) => a + own.get(s.step_id)!, 0) : null, customer: steps[0].customer_name, due: steps.map((s) => s.due_date).filter(Boolean).sort()[0] ?? null,
      made: steps.reduce((a, s) => a + (s.status === 'complete' ? T.get(s.step_id)?.units_done ?? s.units : T.get(s.step_id)?.units_done ?? 0), 0), machine: (sorted.find((s) => s.status === 'in_progress') ?? sorted[0]).machine_id,
      done: steps.every((s) => s.status === 'complete'), started: steps.some((s) => s.status === 'in_progress' || s.status === 'complete' || !!T.get(s.step_id)), running: steps.find((s) => s.status === 'in_progress') ?? null, blocked: steps.find((s) => s.blocked_reason && s.status !== 'complete')?.blocked_reason ?? null };
  });
}

// The time of its designs when they have one (prints always do). Otherwise one load for each full set of heads, ten minutes a load, longer above 7,500 stitches; anything else keeps its own estimate.
export const minutesOn = (j: Pick<Job, 'method' | 'stitches' | 'n' | 'est' | 'set'>, m: Pick<MakeMachine, 'heads'>): number => (j.set != null ? j.set : j.method === 'embroidery' && j.stitches != null ? Math.ceil(j.n / Math.max(1, m.heads)) * Math.max(10, (10 * j.stitches) / 7500) : j.est);
export const leftOn = (j: Job, m: Pick<MakeMachine, 'heads'>): number => (j.done ? 0 : minutesOn(j, m) * (1 - Math.min(1, j.made / Math.max(1, j.n))));
export const canGoOn = (j: Job, m: MakeMachine): boolean => m.is_active && m.method_code === j.method && ['operational', 'limited'].includes(m.status) && !j.started;

// Which machine does what, in order, as it is saved now.
export function lanesOf(jobs: readonly Job[], machines: readonly MakeMachine[]): Lanes {
  const L: Lanes = Object.fromEntries(machines.map((m) => [m.id, []])); for (const j of jobs) if (j.machine && L[j.machine]) L[j.machine].push(j.key);
  const at = new Map(jobs.map((j, i) => [j.key, (j.done ? 0 : j.running ? 1000 : 2000) + i])); for (const l of Object.values(L)) l.sort((a, b) => (at.get(a) ?? 0) - (at.get(b) ?? 0)); return L;
}
export const moveJob = (L: Lanes, key: string, to: string): Lanes => ({ ...Object.fromEntries(Object.entries(L).map(([m, l]) => [m, l.filter((k) => k !== key)])), [to]: [...(L[to] ?? []).filter((k) => k !== key), key] });
export const sameLanes = (a: Lanes, b: Lanes): boolean => Object.keys({ ...a, ...b }).every((k) => (a[k] ?? []).join() === (b[k] ?? []).join());

// When a machine finishes: at the planned time if it is keeping up, otherwise from now with what is left.
export function endOf(keys: readonly string[], jobs: ReadonlyMap<string, Job>, m: Pick<MakeMachine, 'heads'>, start: number, now: number): number {
  const js = keys.map((k) => jobs.get(k)).filter((j): j is Job => !!j), all = js.reduce((a, j) => a + minutesOn(j, m), 0), left = js.reduce((a, j) => a + leftOn(j, m), 0), plan = start + all * 60000;
  return left > 0 && now > start ? Math.max(plan, now + left * 60000) : plan;
}
export function startOf(jobs: readonly Job[], day: string): number {
  const first = jobs.flatMap((j) => j.steps.map((s) => s.planned_start)).filter((x): x is string => !!x).map((x) => Date.parse(x)).sort((a, b) => a - b)[0], midnight = new Date(day + 'T00:00:00').getTime();
  return first == null ? midnight + 8 * 3600_000 : first > midnight ? first : midnight + 8 * 3600_000;
}
export const hhmm = (t: number): string => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
export const lasts = (min: number): string => { const m = Math.max(1, Math.round(min)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
// What goes to the database: the same lists, with each job as its orders in the order they are made.
export const planFor = (L: Lanes, jobs: ReadonlyMap<string, Job>): { machine: string; jobs: string[][] }[] => Object.entries(L).filter(([, l]) => l.length > 0).map(([machine, l]) => ({ machine, jobs: l.map((k) => (jobs.get(k)?.steps ?? []).map((s) => s.step_id)).filter((x) => x.length > 0) }));

// The big button on My machine: what one press means, on a machine that does several at once.
export interface Load { now: number; no: number; of: number; to: number; label: string; last: boolean }
export function nextLoad(j: Pick<Job, 'n' | 'made'>, heads: number): Load {
  const h = Math.max(1, heads), left = Math.max(0, j.n - j.made), now = Math.min(h - (j.made % h), left), no = Math.floor(j.made / h) + 1, of = Math.ceil(j.n / h), last = now >= left;
  return { now, no, of, to: j.made + now, last, label: last ? (j.made === 0 ? 'Finished' : `Last ${now === 1 ? 'one' : now} done. Finish this job`) : h > 1 ? `Load ${no} of ${of} done, ${now} more made` : '1 more made' };
}

// Presses: what is still to come, from the prints open orders need. A print is counted as a minute, which is only a guide.
export function pressAhead(rows: readonly { due: string | null; prints: number }[]): { day: string; prints: number }[] {
  const m = new Map<string, number>(); for (const r of rows) if (r.prints > 0) { const k = r.due?.slice(0, 10) ?? ''; m.set(k, (m.get(k) ?? 0) + r.prints); }
  return [...m].map(([day, prints]) => ({ day, prints })).sort((a, b) => (a.day || '9').localeCompare(b.day || '9'));
}
export const madeWords = (jobs: readonly Job[]): string => { const n = jobs.reduce((a, j) => a + j.n, 0), made = jobs.reduce((a, j) => a + j.made, 0); return `${plural(n, 'garment')} to make on ${plural(jobs.length, 'job')}. ${made >= n ? 'All made.' : made ? `${made} made so far.` : 'Nothing started yet.'}`; };
