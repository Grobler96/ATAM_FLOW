import type { PoLineRow } from '../data/types';
import { compareSizes } from './catalogueBrowse';
import { describe, isDecoration, type Pic, type StockInfo } from './deliveries';
import { normText } from './itemsToSetUp';
import { issueText } from './tablet';

// Counting a delivery in: what has been counted, what is missing or extra, and the receipt that is sent when it is booked in.
export type Why = '' | 'more' | 'short' | 'damaged' | 'wrong' | 'keep' | 'back';
export interface Entry { counted: boolean; good: number; damaged: number; wrong: number; final: boolean; why: Why; batch: string; notes: string; issueType: string; issue: string }
export const blankEntry = (): Entry => ({ counted: false, good: 0, damaged: 0, wrong: 0, final: true, why: '', batch: '', notes: '', issueType: '', issue: '' });
export type Entries = Readonly<Record<string, Entry>>;
export const entryOf = (es: Entries, l: Pick<PoLineRow, 'id'>): Entry => es[l.id] ?? blankEntry();
type Line = Pick<PoLineRow, 'id' | 'qty_outstanding'>;

export const MISSING_WHY: { id: Why; label: string }[] = [{ id: 'more', label: 'More coming' }, { id: 'short', label: 'Short' }, { id: 'damaged', label: 'Damaged' }, { id: 'wrong', label: 'Wrong item' }];
export const EXTRA_WHY: { id: Why; label: string }[] = [{ id: 'keep', label: 'Keep them' }, { id: 'back', label: 'Send back' }];

export const arrived = (e: Entry): number => e.good + e.damaged + e.wrong;
// How far the good ones are from what was expected. Minus means missing.
export const offBy = (l: Line, e: Entry): number => (e.counted ? e.good + (e.why === 'back' ? e.wrong : 0) - l.qty_outstanding : 0);
const EXTRA = new Set<Why>(['keep', 'back']);
// Puts the reason's own numbers in: 3 damaged, 3 the wrong item, or simply not here yet.
function settle(l: Line, e: Entry): Entry {
  const total = e.why === 'back' ? e.good + e.wrong : e.good, off = total - l.qty_outstanding;
  if (off === 0) return { ...e, good: total, damaged: 0, wrong: 0, final: true, why: '' };
  const why = EXTRA.has(e.why) === off > 0 ? e.why : '';
  if (off > 0) return { ...e, good: why === 'back' ? l.qty_outstanding : total, damaged: 0, wrong: why === 'back' ? off : 0, final: true, why };
  return { ...e, good: total, damaged: why === 'damaged' ? -off : 0, wrong: why === 'wrong' ? -off : 0, final: why !== 'more', why };
}
export const setCount = (l: Line, e: Entry, total: number): Entry => settle(l, { ...e, counted: true, good: Math.max(0, Math.floor(total) || 0), damaged: 0, wrong: 0 });
export const setWhy = (l: Line, e: Entry, why: Why): Entry => settle(l, { ...e, why });
export const allHere = (l: Line, e: Entry): Entry => setCount(l, e, l.qty_outstanding);
export const notHere = (l: Line, e: Entry): Entry => setWhy(l, setCount(l, e, 0), 'more');
export const shownCount = (e: Entry): number => e.good + (e.why === 'back' ? e.wrong : 0);

export interface Tile { line: PoLineRow; size: string }
export interface Group { key: string; name: string; colour: string; shape: Pic; tiles: Tile[] }
// The delivery laid out the way it is unpacked: each product and colour, then its sizes.
export function groupLines(lines: readonly PoLineRow[], stock: ReadonlyMap<string, StockInfo>): Group[] {
  const m = new Map<string, Group>();
  for (const line of lines) { const i = describe(line, stock), key = normText(i.name) + '|' + normText(i.colour); let g = m.get(key); if (!g) { g = { key, name: i.name, colour: i.colour, shape: i.shape, tiles: [] }; m.set(key, g); } g.tiles.push({ line, size: i.size }); }
  for (const g of m.values()) { g.tiles.sort((a, b) => compareSizes(a.size, b.size) || a.line.line_no - b.line.line_no); const twice = new Set(g.tiles.map((t) => t.size).filter((s, i, all) => all.indexOf(s) !== i)); g.tiles = g.tiles.map((t) => (!t.size ? { ...t, size: g.tiles.length === 1 ? 'All' : t.line.sku ?? `Line ${t.line.line_no}` } : twice.has(t.size) ? { ...t, size: `${t.size}, ${t.line.sku}` } : t)); }
  return [...m.values()];
}

export interface GroupState { missing: number; extra: number; why: Why; mixed: boolean }
export function groupState(g: Group, es: Entries): GroupState {
  const off = g.tiles.map((t) => ({ e: entryOf(es, t.line), n: offBy(t.line, entryOf(es, t.line)) })).filter((x) => x.n !== 0), missing = off.reduce((t, x) => t + Math.max(-x.n, 0), 0), extra = off.reduce((t, x) => t + Math.max(x.n, 0), 0);
  const whys = new Set(off.filter((x) => (missing ? x.n < 0 : x.n > 0)).map((x) => x.e.why));
  return { missing, extra, why: whys.size === 1 ? [...whys][0] : '', mixed: missing > 0 && extra > 0 };
}

export interface Tally { expected: number; counted: number; missing: number; extra: number; uncounted: PoLineRow[]; unexplained: PoLineRow[]; good: number; bad: number; short: number }
export function tally(lines: readonly PoLineRow[], es: Entries): Tally {
  const t: Tally = { expected: 0, counted: 0, missing: 0, extra: 0, uncounted: [], unexplained: [], good: 0, bad: 0, short: 0 };
  for (const l of lines) {
    const e = entryOf(es, l), off = offBy(l, e); t.expected += l.qty_outstanding; t.counted += shownCount(e); if (!e.counted) { t.uncounted.push(l); continue; }
    if (off < 0) t.missing -= off; else t.extra += off; t.good += e.good; t.bad += e.damaged + e.wrong; if (e.final) t.short += Math.max(l.qty_outstanding - arrived(e), 0);
    if (off !== 0 && !e.why && !e.damaged && !e.wrong && e.final) t.unexplained.push(l);
  }
  return t;
}

export interface ReceiptLine { po_line_id: string; qty_received: number; qty_damaged: number; qty_incorrect: number; batch_ref: string | null; notes: string | null; issue: string | null; final: boolean }
// A size nobody has counted is never sent: it stays on order.
export function receiptLines(lines: readonly PoLineRow[], es: Entries): ReceiptLine[] {
  return lines.filter((l) => entryOf(es, l).counted).map((l) => { const e = entryOf(es, l), issue = [e.why === 'back' ? 'More than we ordered: sending the extra back' : e.why === 'keep' ? 'More than we ordered: keeping the extra' : '', issueText(e.issueType, e.issue)].filter(Boolean).join('. ') || null;
    return { po_line_id: l.id, qty_received: e.good, qty_damaged: e.damaged, qty_incorrect: e.wrong, batch_ref: e.batch || null, notes: [e.notes, issue].filter(Boolean).join(' | ') || null, issue, final: e.final }; }).filter((l) => l.qty_received + l.qty_damaged + l.qty_incorrect > 0 || l.final);
}
// Everything on it, in one go. Embroidery and printing on a purchase order is work, not stock, so it is never added to the shelf.
export const bookable = (lines: readonly PoLineRow[], poId: string): PoLineRow[] => lines.filter((l) => l.po_id === poId && l.qty_outstanding > 0 && !l.removed_at && !isDecoration(l.sku)).sort((a, b) => a.line_no - b.line_no);
export const everythingHere = (lines: readonly PoLineRow[]): ReceiptLine[] => receiptLines(lines, Object.fromEntries(lines.map((l) => [l.id, allHere(l, blankEntry())])));

// A reason given for a whole product goes on every size of it that is out the same way.
export function setGroupWhy(g: Group, es: Entries, why: Why): Record<string, Entry> {
  const extra = why === 'keep' || why === 'back', out: Record<string, Entry> = { ...es };
  for (const t of g.tiles) { const e = entryOf(es, t.line), off = offBy(t.line, e); if (off !== 0 && off > 0 === extra) out[t.line.id] = setWhy(t.line, e, why); }
  return out;
}
