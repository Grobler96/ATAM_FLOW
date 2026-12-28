import { supabase } from './api';
import type { ActionResult } from '../types';
import type { ArtworkFileRow } from './proofs';
import type { Kind } from './designs';
import { matchWorksheetDesign, threadLines, type WorksheetDesignRow } from './worksheetDesigns';

// How long a design takes on each garment. Prints are one minute unless somebody sets a time; embroidery goes by its stitches unless somebody does. A change from the person doing
// the work waits for a manager, who sees what the clock said. The database works out the same minutes when it plans (flow.line_minutes).
export interface DesignTimeRow { id: string; design_key: string; minutes: number | null; was_minutes: number | null; status: 'waiting' | 'agreed'; actor: string; at: string; worker: string | null; order_refs: string[]; job_minutes: number | null; job_units: number | null; job_designs: number | null; decided_by: string | null; decided_at: string | null }
export interface DesignRepeatRow { artwork_id: string; design_key: string; order_id: string; order_ref: string; at: string }
export interface StepMinutesRow { step_id: string; minutes: number }

const num = (n: number) => String(Math.round(n * 10) / 10);
export const minWords = (m: number | null): string => (m == null ? 'the stitch count' : `${num(m)} min`);
export const nameOf = (actor: string | null): string => { if (actor && !actor.includes('@') && actor !== 'unknown') return actor; const w = (actor ?? '').split('@')[0].split(/[._\-+0-9]/)[0]; return !w || w === 'unknown' ? 'Someone' : w[0].toUpperCase() + w.slice(1).toLowerCase(); };
export const timeOf = (rows: readonly DesignTimeRow[], key: string) => ({ set: rows.find((r) => r.design_key === key && r.status === 'agreed') ?? null, waiting: rows.find((r) => r.design_key === key && r.status === 'waiting') ?? null });
export const nowMinutes = (kind: Kind, set: DesignTimeRow | null): number | null => set?.minutes ?? (kind === 'emb' ? null : 1);
export function timeWords(kind: Kind, set: DesignTimeRow | null): string {
  const m = nowMinutes(kind, set); return m == null ? 'Worked out from its stitches' : `${num(m)} ${Number(num(m)) === 1 ? 'minute' : 'minutes'} a garment`;
}
// What the clock on the job said, which nobody can type in.
export const clockOf = (r: Pick<DesignTimeRow, 'job_minutes' | 'job_units'>): number | null => (r.job_minutes != null && r.job_units ? r.job_minutes / r.job_units : null);
export function clockWords(r: DesignTimeRow): string {
  const c = clockOf(r); if (c == null) return 'It was changed on the Designs page, not after a job, so there is no clock to compare it with.';
  return `The clock said ${num(c)} min a garment: ${num(r.job_minutes!)} min for ${r.job_units}${(r.job_designs ?? 1) > 1 ? `, with ${r.job_designs} designs on each` : ''}.`;
}
// Worth a second look: asking for a good deal more than the job really took.
export const asksTooMuch = (r: DesignTimeRow): boolean => { const c = clockOf(r); return c != null && r.minutes != null && r.minutes > c * 1.25 && r.minutes - c >= 0.2; };
export const parseMinutes = (s: string): number | null => { const n = Number(s.trim().replace(',', '.')); return s.trim() && Number.isFinite(n) && n >= 0.1 && n <= 240 ? Math.round(n * 100) / 100 : null; };

// The thread colours on DecoNetwork's production sheets for one design. The same logo can be sewn in different colours on different orders, so each set is listed with its orders.
export function threadsFor(files: readonly Pick<ArtworkFileRow, 'order_ref' | 'deco_line_id' | 'area' | 'process'>[], sheets: readonly WorksheetDesignRow[]): { sets: { lines: string[]; orders: string[] }[]; without: string[] } {
  const by = new Map<string, { lines: string[]; orders: string[] }>(), without = new Set<string>(), found = new Set<string>(), rows = new Map<string, WorksheetDesignRow[]>();
  for (const s of sheets) { const l = rows.get(s.order_ref); if (l) l.push(s); else rows.set(s.order_ref, [s]); }
  for (const f of files) {
    const w = matchWorksheetDesign(f, rows.get(f.order_ref) ?? []), lines = w ? threadLines(w) : [], ref = f.order_ref.replace('#', ''); if (!lines.length) { without.add(ref); continue; }
    found.add(ref); const k = lines.join('|'), had = by.get(k); if (!had) by.set(k, { lines, orders: [ref] }); else if (!had.orders.includes(ref)) had.orders.push(ref);
  }
  return { sets: [...by.values()].sort((a, b) => b.orders.length - a.orders.length), without: [...without].filter((r) => !found.has(r)) };
}

async function rpc(name: string, args: Record<string, unknown>): Promise<ActionResult> { const { data, error } = await supabase.rpc(name, args); return error ? { ok: false, error: error.message } : (data as ActionResult); }
export const setDesignTime = (key: string, minutes: number | null, steps?: string[]) => rpc('design_time_set', { p_key: key, p_minutes: minutes, p_steps: steps ?? null });
export const decideTime = (id: string, ok: boolean | null) => rpc('design_time_decide', { p_id: id, p_ok: ok });
