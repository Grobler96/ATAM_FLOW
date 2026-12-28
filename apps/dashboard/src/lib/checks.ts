import { applicableItems, type CriterionRow, type QcCheckRow, type QcQueueRow, type ReworkRow } from './quality';

// Quality: which orders to look at, what a "Bad" means, and where a repair has got to.
export type QueueState = 'check' | 'again' | 'repair' | 'passed';
export const STATE_TEXT: Record<QueueState, string> = { check: '', again: 'Fixed, look again', repair: 'In repairs', passed: '✓ Passed' };
export function queueState(q: QcQueueRow): QueueState {
  if (q.pending_checks > 0) return q.last_result ? 'again' : 'check';
  if (q.open_rework > 0 || q.replacements_open > 0) return 'repair';
  return q.last_result === 'passed' ? 'passed' : 'check';
}
export const checkRank: Record<QueueState, number> = { again: 0, check: 1, repair: 2, passed: 3 };

export interface Bad { n: number; why: string }
export type Answer = 'good' | Bad;
export const WHY: { id: string; label: string }[] = [{ id: 'operator', label: 'Our mistake' }, { id: 'machine', label: 'Machine' }, { id: 'garment', label: 'Faulty garment' }, { id: 'artwork', label: 'Artwork' }, { id: 'unknown', label: 'Not sure' }];
export const whyName = (id: string): string => WHY.find((w) => w.id === id)?.label ?? ({ producer: 'The decorator', supplier: 'The supplier' } as Record<string, string>)[id] ?? id;

// What went wrong, read from the check that failed.
export function defectFor(name: string): string {
  const s = name.toLowerCase();
  if (/right garment|wrong garment/.test(s)) return 'wrong_garment'; if (/damag|clean/.test(s)) return 'garment_damage'; if (/position|placement|place\b/.test(s)) return 'placement'; if (/stitch|loose thread/.test(s)) return 'stitching';
  if (/thread colour|colours? match/.test(s)) return 'colour'; if (/print|adhes|bond|finish/.test(s)) return 'print_quality'; if (/\bsize\b/.test(s)) return 'wrong_size'; if (/artwork|design|logo/.test(s)) return 'artwork'; return 'other';
}
export const DEFECT_TEXT: Record<string, string> = { stitching: 'Bad stitching', placement: 'In the wrong place', colour: 'Wrong colour', print_quality: 'Poor print', garment_damage: 'Damaged garment', wrong_garment: 'Wrong garment', wrong_size: 'Wrong size', contamination: 'Marks or dirt', artwork: 'Wrong artwork', other: 'Something else' };
export const defectText = (id: string): string => DEFECT_TEXT[id] ?? id.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

export const itemsFor = (crit: readonly CriterionRow[], gate: string, methods: string[]): CriterionRow[] => applicableItems([...crit], gate, methods);
export interface Tally { todo: number; bad: CriterionRow[]; least: number; most: number; photo: CriterionRow | null }
// How many garments are bad: at least the biggest count, at most all of them added up, and never more than there are.
export function tally(items: readonly CriterionRow[], said: Readonly<Record<string, Answer>>, photos: Readonly<Record<string, number>>, units: number): Tally {
  const bad = items.filter((c) => said[c.id] && said[c.id] !== 'good'), ns = bad.map((c) => (said[c.id] as Bad).n), least = Math.max(0, ...ns);
  return { todo: items.filter((c) => !said[c.id]).length, bad, least, most: Math.min(units, ns.reduce((a, b) => a + b, 0)), photo: bad.find((c) => c.needs_photo && !photos[c.id]) ?? null };
}
export function checkParams(q: { order_id: string; units: number; pending: QcCheckRow | null }, items: readonly CriterionRow[], said: Readonly<Record<string, Answer>>, failed: number, evidence: unknown[]): Record<string, unknown> {
  const bad = items.filter((c) => said[c.id] !== 'good'), why = bad.map((c) => (said[c.id] as Bad).why), cause = why.find((w) => w !== 'unknown') ?? 'unknown';
  return { check_id: q.pending?.id, order_id: q.order_id, gate: q.pending?.gate ?? 'final', order_line_id: q.pending?.order_line_id ?? undefined, units_checked: q.units, units_failed: failed, evidence,
    results: items.map((c) => { const a = said[c.id]; return a === 'good' ? { criterion_id: c.id, passed: true } : { criterion_id: c.id, passed: false, note: `${a.n} bad. ${whyName(a.why)}.` }; }),
    defect_type: bad[0] ? defectFor(bad[0].name) : '', cause: bad.length ? cause : '', notes: bad.length ? bad.map((c) => c.name).join(', ') : '' };
}

// Repairs ------------------------------------------------------------------------------------------------------------------------------------------
export interface Stage { steps: string[]; at: number; kind: 'fix' | 'new' }
export const isOpenRepair = (r: ReworkRow): boolean => r.status !== 'cancelled' && (['open', 'in_progress'].includes(r.status) || ['needed', 'ordered'].includes(r.replacement_status));
export function stageOf(r: ReworkRow): Stage {
  if (['needed', 'ordered'].includes(r.replacement_status)) return { kind: 'new', steps: ['New one needed', 'Ordered', 'Look again'], at: r.replacement_status === 'needed' ? 0 : 1 };
  return { kind: 'fix', steps: ['Waiting', 'Being fixed', 'Look again'], at: r.status === 'open' && r.replacement_status !== 'received' ? 0 : 1 };
}
// The garments a repair is still about: once it is finished, only the ones that could not be saved.
export const repairUnits = (r: ReworkRow): number => (r.status === 'complete' ? r.units_scrapped : r.units);
export function faults(rows: readonly ReworkRow[]): { name: string; n: number }[] {
  const by = new Map<string, number>(); for (const r of rows) if (r.status !== 'cancelled') by.set(r.defect_type, (by.get(r.defect_type) ?? 0) + r.units);
  return [...by].map(([id, n]) => ({ name: defectText(id), n })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
}

// Checklist ----------------------------------------------------------------------------------------------------------------------------------------
// Checks for a kind of work no open order needs and no machine does.
export function unused(crit: readonly CriterionRow[], onOrders: ReadonlySet<string>, onMachines: ReadonlySet<string>): { method: string; items: CriterionRow[] } | null {
  for (const m of new Set(crit.map((c) => c.method_code))) { if (!m || onOrders.has(m) || onMachines.has(m)) continue; const items = crit.filter((c) => c.method_code === m && c.is_active); if (items.length) return { method: m, items }; }
  return null;
}
export const saveOf = (c: CriterionRow, x: Partial<CriterionRow> = {}): Record<string, unknown> => { const n = { ...c, ...x }; return { id: n.id, method: n.method_code ?? '', name: n.name, description: n.description ?? '', active: n.is_active, gates: n.gates ?? [], required: n.is_required, critical: n.is_critical, needs_photo: n.needs_photo, sort_order: n.sort_order }; };
