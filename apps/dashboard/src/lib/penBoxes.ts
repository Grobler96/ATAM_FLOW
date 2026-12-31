import type { PenRow } from './pen';
import { DEFECT_FIX, defectFix, defectLabel } from './pen';
import { plural } from './domain';

// The holding pen as a few reasons instead of a long list. Orders on hold in DecoNetwork are not a problem with the order, so they are kept apart from real problems.
export interface PenBox { id: string; title: string; text: string; rows: PenRow[]; hold: boolean }
const onlyWaiting = (r: PenRow): boolean => !!r.on_hold && r.defects.every((d) => d.code === 'not_synced');
export const biggest = (rows: readonly PenRow[]): PenRow[] => [...rows].sort((a, b) => (b.units ?? 0) - (a.units ?? 0) || a.order_ref.localeCompare(b.order_ref));
// poOn: whether orders are held for a missing PO at all. While that is switched off the page must not say there are none.
export function readPen(all: readonly PenRow[], poOn = false): { boxes: PenBox[]; aside: PenRow[]; held: PenRow[]; clear: string[]; since: number } {
  const aside = all.filter((r) => r.set_aside && onlyWaiting(r)), held = all.filter((r) => !aside.includes(r)), hold = held.filter(onlyWaiting), real = held.filter((r) => !onlyWaiting(r)), m = new Map<string, PenRow[]>();
  for (const r of real) for (const c of new Set(r.defects.map((d) => d.code))) m.set(c, [...(m.get(c) ?? []), r]);
  const boxes: PenBox[] = [...m].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).map(([id, rows]) => ({ id, title: `${defectLabel(id)}: ${plural(rows.length, 'order')}`, text: defectFix(id), rows, hold: false }));
  const since = Math.floor(Math.max(0, ...hold.map((r) => r.age_hours)) / 24);
  if (hold.length) boxes.push({ id: 'on_hold', hold: true, rows: hold, title: `${held.length === hold.length && hold.length > 1 ? `All ${hold.length}` : plural(hold.length, 'order')} ${hold.length === 1 ? 'is' : 'are'} on hold in DecoNetwork`,
    text: `Flow has kept ${hold.length === 1 ? 'it' : 'them'} here${since > 0 ? ` for ${plural(since, 'day')}` : ''} because it has never brought ${hold.length === 1 ? 'it' : 'them'} in. If ${hold.length === 1 ? 'it is' : 'they are'} on hold on purpose, nothing is wrong and ${hold.length === 1 ? 'it only hides' : 'they only hide'} real problems.` });
  return { boxes, aside, held, since, clear: Object.keys(DEFECT_FIX).filter((c) => c !== 'not_synced' && (c !== 'no_po' || poOn) && !m.has(c)).map(defectLabel) };
}
// A short list to read at a glance: the biggest few, and the rest as one line.
export function bars(rows: readonly PenRow[], most = 8): { rows: PenRow[]; units: number; top: number; rest: PenRow[] } { const l = biggest(rows), rowsTop = l.slice(0, most), sum = (x: PenRow[]) => x.reduce((n, r) => n + (r.units ?? 0), 0); return { rows: rowsTop, rest: l.slice(most), units: sum(l), top: sum(rowsTop) }; }
