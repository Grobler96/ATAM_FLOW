import type { OrderLineRow, QueueRow } from '../data/types';
import type { ArtworkFileRow } from './proofs';
import type { DtfItemRow } from './preproduction';
import { garmentsOf, type Garments } from './orderBoard';
import { matchWorksheetDesign, mmToCm, nonMadeiraThreads, sheetPosition, type WorksheetDesignRow } from './worksheetDesigns';
import { extOf } from './artworkFiles';
import { fileName } from './worksheet';
import { plural } from './domain';

// The Embroidery and DTF jobs pages on the warehouse tablet: which orders can be made now, which cannot and why, and everything needed to make one.
// sizeIsFile: the size is the file's own, because the production sheet gives none. A print file can have empty space round the print, so the page says which it is.
// Nothing is guessed. Where Flow does not hold a size, a position, a thread list or a file, the field is empty and the page says so.
export type Craft = 'embroidery' | 'dtf';
export interface Thread { brand: string; code: string; name: string | null; madeira: boolean }
// One logo in one place. The same file on several garments of an order is one of these, with the garments that carry it.
export interface Place {
  key: string; area: string; path: string | null; thumb: string | null; file: string; held: boolean; size: string | null; sizeIsFile: boolean; odd: string | null; position: string | null; stitches: number | null;
  threads: Thread[]; offBrand: string[]; garments: Garments[]; n: number; prints: { here: number; need: number } | null;
}
export type JobState = 'running' | 'ready' | 'waiting';
export interface TabletJob { id: string; ref: string; customer: string; due: string | null; n: number; state: JobState; why: string[]; garments: Garments[]; places: Place[] }
export interface JobRows { queue: readonly QueueRow[]; lines: readonly OrderLineRow[]; files: readonly ArtworkFileRow[]; sheet: readonly WorksheetDesignRow[]; dtf: readonly DtfItemRow[] }

export const bare = (ref: string): string => ref.replace(/^#/, '');
const group = <T,>(rows: readonly T[], key: (r: T) => string): Map<string, T[]> => { const m = new Map<string, T[]>(); for (const r of rows) { const k = key(r), l = m.get(k); if (l) l.push(r); else m.set(k, [r]); } return m; };
const units = (l: readonly OrderLineRow[]): number => l.reduce((t, x) => t + x.qty_required, 0);
const areaName = (a: string | null | undefined): string => { const t = (a ?? '').replace(/[_-]+/g, ' ').replace(/ \(\d+\)$/, '').trim(); return t ? t[0].toUpperCase() + t.slice(1).toLowerCase() : 'Place not known'; };
const sameArea = (a: string | null, b: string): boolean => { const x = areaName(a).toLowerCase(), y = areaName(b).toLowerCase(); return x.includes(y) || y.includes(x); };
// The size of the stitch file when it is clearly not the size on the production sheet, so it may be the wrong file. Small differences are normal.
const far = (a: number, b: number): boolean => Math.abs(a - b) > Math.max(5, 0.1 * b);
const notSame = (f: ArtworkFileRow, w: WorksheetDesignRow): string | null => (f.width_mm && f.height_mm && w.width_mm && w.height_mm && (far(f.width_mm, w.width_mm) || far(f.height_mm, w.height_mm)) ? `${mmToCm(f.width_mm)} × ${mmToCm(f.height_mm)} cm` : null);
const inNow = (i: DtfItemRow): number => (i.status === 'done' ? i.qty : Math.min(i.qty, i.qty_received ?? 0));

// What is stopping the garments, in plain words. Empty when they are here.
function garmentsWait(q: QueueRow): string | null {
  if (q.order_status === 'on_hold') return 'The order is on hold.';
  if (q.status === 'ready' || q.status === 'in_progress') return null;
  const r = (q.blocked_reason ?? '').replace(/\s*\([^)]*\)\s*$/, '').trim();
  if (/awaiting stock/i.test(r)) return 'The garments are not here yet.';
  if (/purchase order/i.test(r)) return 'The order is waiting for a purchase order.';
  return r ? `${r[0].toUpperCase()}${r.slice(1)}${/[.!?]$/.test(r) ? '' : '.'}` : 'It is waiting for an earlier step.';
}
function printsWait(items: readonly DtfItemRow[]): string | null {
  if (items.length === 0) return 'Flow has no list of prints for this order.';
  const left = items.filter((i) => inNow(i) < i.qty); if (left.length === 0) return null;
  const need = left.reduce((t, i) => t + i.qty - inNow(i), 0), away = left.filter((i) => i.batch_status === 'ordered'), n = away.reduce((t, i) => t + i.qty - inNow(i), 0);
  if (n === need) return `${plural(n, 'print')} still to come back.`;
  return n > 0 ? `${plural(n, 'print')} still to come back, and ${(need - n).toLocaleString('en-GB')} not ordered in Flow yet.` : `${plural(need, 'print')} not ordered in Flow yet.`;
}

function placesOf(craft: Craft, lines: readonly OrderLineRow[], files: readonly ArtworkFileRow[], sheet: WorksheetDesignRow[], items: readonly DtfItemRow[]): Place[] {
  const byLine = group(lines, (l) => l.deco_line_id ?? ''), known = (f: { deco_line_id: string | null }) => !!f.deco_line_id && byLine.has(f.deco_line_id);
  const mine = files.filter((f) => f.is_current && (f.process ?? '').toLowerCase() === craft), item = group(items, (i) => i.artwork_id ?? '');
  const raw = mine.map((f) => {
    // With several logos on one garment and only one on its sheet, the sheet's facts belong to the place it names and to no other.
    const hit = matchWorksheetDesign(f, sheet), alone = mine.filter((x) => x.deco_line_id === f.deco_line_id).length === 1, w = hit && (alone || sameArea(hit.location, f.area)) ? hit : null;
    const threads = (w?.thread_colours ?? []).map((t): Thread => ({ brand: t.brand, code: t.code, name: t.name ?? null, madeira: /madeira/i.test(t.brand ?? '') }));
    const size = w?.width_mm && w.height_mm ? `${mmToCm(w.width_mm)} × ${mmToCm(w.height_mm)} cm` : f.width_mm && f.height_mm ? `${mmToCm(f.width_mm)} × ${mmToCm(f.height_mm)} cm` : null;
    const position = f.placement?.trim() || (w ? sheetPosition(w) : null), held = !!f.storage_path && (craft === 'dtf' || extOf(f.storage_path) === 'dst');
    // Only identical work is joined: the same file, in the same place, at the same size and position, with the same threads.
    return { f, w, threads, size, position, held, key: [f.content_hash ?? f.id, areaName(f.area), size, position, threads.map((t) => t.brand + t.code).join('/')].join('|') };
  });
  const out: Place[] = [...group(raw, (r) => r.key)].map(([key, l]) => {
    const a = l.find((x) => x.held) ?? l[0], ids = new Set(l.map((x) => x.f).filter(known).map((f) => f.deco_line_id)), on = lines.filter((x) => ids.has(x.deco_line_id ?? null)), its = l.flatMap((x) => item.get(x.f.id) ?? []);
    return { key, area: areaName(a.f.area), path: a.f.storage_path, thumb: a.f.thumbnail_url ?? null, file: fileName(a.f.storage_path) || a.w?.file_name?.trim() || '', held: a.held, size: a.size, sizeIsFile: !(a.w?.width_mm && a.w.height_mm), odd: craft === 'embroidery' && a.held && a.w ? notSame(a.f, a.w) : null, position: a.position,
      stitches: a.f.stitch_count || a.w?.stitch_count || null, threads: a.threads, offBrand: a.w ? nonMadeiraThreads(a.w) : [], garments: garmentsOf(on, true), n: units(on), prints: its.length ? { here: its.reduce((t, i) => t + inNow(i), 0), need: its.reduce((t, i) => t + i.qty, 0) } : null };
  });
  // Garments that need this work but have no file at all, so they are never left off the page.
  const covered = new Set(mine.map((f) => f.deco_line_id)), loose = mine.some((f) => !known(f));
  const none = (key: string, area: string, on: readonly OrderLineRow[], its: readonly DtfItemRow[]): Place => ({ key, area, path: null, thumb: its.find((i) => i.thumbnail_url)?.thumbnail_url ?? null, file: '', held: false, size: null, sizeIsFile: false, odd: null, position: null, stitches: null, threads: [], offBrand: [], garments: garmentsOf(on, true), n: units(on), prints: its.length ? { here: its.reduce((t, i) => t + inNow(i), 0), need: its.reduce((t, i) => t + i.qty, 0) } : null });
  if (craft === 'dtf') for (const [area, its] of group(items.filter((i) => !i.artwork_id || !mine.some((f) => f.id === i.artwork_id)), (i) => areaName(i.area))) { const ids = new Set(its.map((i) => i.deco_line_id)); out.push(none('none|' + area, area, lines.filter((l) => ids.has(l.deco_line_id ?? '')), its)); }
  else if (!loose) for (const [area, on] of group(lines.filter((l) => l.decoration_methods.includes(craft) && !covered.has(l.deco_line_id ?? null)), (l) => areaName(l.decoration_placement))) out.push(none('none|' + area, area, on, []));
  return out.sort((a, b) => b.n - a.n || a.area.localeCompare(b.area) || a.key.localeCompare(b.key));
}

const RANK: Record<JobState, number> = { running: 0, ready: 1, waiting: 2 };
export function tabletJobs(craft: Craft, rows: JobRows): TabletJob[] {
  const steps = group(rows.queue.filter((q) => q.method_code === craft && !['complete', 'cancelled', 'skipped'].includes(q.status)), (q) => q.order_id);
  const L = group(rows.lines, (l) => l.order_id), A = group(rows.files, (f) => f.order_id), W = group(rows.sheet, (w) => w.order_id), D = group(rows.dtf, (i) => i.order_id);
  return [...steps].map(([id, qs]): TabletJob => {
    const q = qs.find((x) => x.status === 'in_progress') ?? qs[0], all = L.get(id) ?? [], lines = all.filter((l) => l.decoration_methods.includes(craft)), items = craft === 'dtf' ? D.get(id) ?? [] : [], use = lines.length ? lines : all;
    const places = placesOf(craft, all, A.get(id) ?? [], W.get(id) ?? [], items), gone = places.filter((p) => !p.held).length;
    const stuck = qs.map(garmentsWait).find((x) => x !== null) ?? null, why: string[] = []; if (stuck) why.push(stuck);
    if (craft === 'dtf') { const p = printsWait(items); if (p) why.push(p); }
    else if (places.length === 0) why.push('Flow has no stitch file for it.');
    else if (gone > 0) why.push(places.length === 1 ? 'Flow has no stitch file for it.' : `Flow has no stitch file for ${gone} of its ${places.length} logos.`);
    return { id, ref: bare(q.order_ref), customer: q.customer_name ?? 'No customer name', due: q.due_date, n: units(use) || q.units, garments: garmentsOf(use, true), places, why, state: q.status === 'in_progress' && q.order_status !== 'on_hold' ? 'running' : why.length ? 'waiting' : 'ready' };
  }).sort((a, b) => RANK[a.state] - RANK[b.state] || (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.ref.localeCompare(b.ref));
}

// "36 × Polo shirt, Bottle green. Left chest and back"
export function jobLine(j: Pick<TabletJob, 'n' | 'garments' | 'places'>): string {
  const g = j.garments[0], what = j.garments.length === 1 ? `${j.n} × ${g.name}${g.colour ? `, ${g.colour}` : ''}` : `${plural(j.n, 'garment')}${j.garments.length ? `, ${j.garments.length} kinds` : ''}`;
  const areas = [...new Set(j.places.map((p) => p.area))].filter((a) => a !== 'Place not known'), few = areas.slice(0, 3).map((a, i) => (i ? a.toLowerCase() : a)), more = areas.length - few.length;
  return `${what}.${areas.length ? ` ${more > 0 ? `${few.join(', ')} and ${more} more` : few.length > 1 ? `${few.slice(0, -1).join(', ')} and ${few[few.length - 1]}` : few[0]}.` : ''}`;
}
