import type { ShortageRow, StockRow } from '../data/types';
import { compareSizes, kindOf, searchWords, sizeLabel, type Shape } from './catalogueBrowse';
import { isDecoration } from './deliveries';
import { normText } from './itemsToSetUp';

// The stock page as a grid: a row for each product and colour, a cell for each size.
export const SIZES = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'] as const;
export interface Piece { sku: string; onHand: number; needed: number; coming: number; row: StockRow | null; unsure: boolean }
export interface Cell { size: string; pieces: Piece[]; onHand: number; needed: number; coming: number }
export interface GridRow { key: string; name: string; colour: string; shape: Shape; cells: Cell[]; onHand: number; needed: number; short: number; text: string }
export type Lens = 'shelf' | 'needed' | 'left';

// DecoNetwork is given 999 for things nobody counts, and it runs down from there.
export const looksMadeUp = (s: Pick<StockRow, 'qty_on_hand'>): boolean => s.qty_on_hand >= 900 && s.qty_on_hand <= 999;

export type Demand = Pick<ShortageRow, 'sku' | 'product_name' | 'units_demanded'> & { colour?: string | null; size?: string | null };
export function buildGrid(stock: readonly StockRow[], demand: readonly Demand[], countMadeUp: boolean): GridRow[] {
  const want = new Map(demand.map((d) => [d.sku, d])), rows = new Map<string, GridRow>(), seen = new Set<string>();
  const add = (sku: string, name: string | null, type: string | null, colour: string | null, size: string | null, row: StockRow | null) => {
    const d = want.get(sku), n = (name ?? d?.product_name ?? sku).trim().replace(/\s+/g, ' '), c = (colour ?? d?.colour ?? '').trim(), key = normText(n) + '|' + normText(c), z = sizeLabel(size ?? d?.size ?? '') || 'One size';
    let g = rows.get(key); if (!g) { g = { key, name: n, colour: c, shape: kindOf(n, type).shape, cells: [], onHand: 0, needed: 0, short: 0, text: '' }; rows.set(key, g); }
    let cell = g.cells.find((x) => x.size === z); if (!cell) { cell = { size: z, pieces: [], onHand: 0, needed: 0, coming: 0 }; g.cells.push(cell); }
    const onHand = row && (countMadeUp || !looksMadeUp(row)) ? row.qty_on_hand : 0, needed = Math.max(d?.units_demanded ?? 0, row?.qty_reserved ?? 0), coming = row?.qty_incoming ?? 0;
    cell.pieces.push({ sku, onHand, needed, coming, row, unsure: !!row && !countMadeUp && looksMadeUp(row) }); cell.onHand += onHand; cell.needed += needed; cell.coming += coming; g.onHand += onHand; g.needed += needed; g.text += ` ${sku}`;
  };
  for (const s of stock) { if (isDecoration(s.sku)) continue; seen.add(s.sku); if (s.is_placeholder && !s.qty_on_hand && !s.qty_incoming && !want.has(s.sku)) continue; add(s.sku, s.product_name, s.garment_type, s.colour, s.size, s); }
  for (const d of demand) if (!seen.has(d.sku) && !isDecoration(d.sku)) add(d.sku, null, null, null, null, null);
  for (const g of rows.values()) { g.cells.sort((a, b) => compareSizes(a.size, b.size)); g.short = g.cells.reduce((t, c) => t + shortOf(c), 0); g.text = `${g.name} ${g.colour}${g.text}`.toLowerCase(); }
  return [...rows.values()].sort((a, b) => b.short - a.short || b.onHand - a.onHand || a.name.localeCompare(b.name) || a.colour.localeCompare(b.colour));
}
// Flow only gives an order stock held under the order's own item code, so a size can be short with the same thing on the shelf under another code.
export const shortOf = (c: Cell): number => c.pieces.reduce((t, p) => t + (p.unsure ? 0 : Math.max(p.needed - p.onHand, 0)), 0);
export const unsure = (c: Cell): boolean => c.pieces.every((p) => p.unsure);   // nobody has counted it, so there is no number to show
export const spareOf = (c: Cell): Piece[] => c.pieces.filter((p) => p.onHand > p.needed);
export const valueOf = (c: Cell | undefined, lens: Lens): number | null => (!c ? null : lens === 'shelf' ? c.onHand : lens === 'needed' ? c.needed || null : c.onHand - c.needed);
export const totalOf = (g: GridRow, lens: Lens): number => (lens === 'shelf' ? g.onHand : lens === 'needed' ? g.needed : g.onHand - g.needed);
export const searchGrid = (rows: readonly GridRow[], q: string): GridRow[] => { const w = searchWords(q); return w.length ? rows.filter((r) => w.every((x) => r.text.includes(x))) : [...rows]; };

// What to buy for a size, and how much of it the shelf can cover under other item codes. `toBuy` is what the orders still need bought, for each item code.
export interface CellPlan { skus: string[]; buy: number; spare: number; use: number; leaveOut: Record<string, number>; codes: string[] }
export function planFor(c: Cell, toBuy: ReadonlyMap<string, number>): CellPlan {
  const skus = c.pieces.filter((p) => (toBuy.get(p.sku) ?? 0) > 0).map((p) => p.sku), buy = skus.reduce((t, k) => t + toBuy.get(k)!, 0), free = spareOf(c).filter((p) => !skus.includes(p.sku)), spare = free.reduce((t, p) => t + p.onHand - p.needed, 0), use = Math.min(buy, spare), leaveOut: Record<string, number> = {};
  let left = use; for (const k of skus) { const n = Math.min(left, toBuy.get(k)!); if (n > 0) { leaveOut[k] = n; left -= n; } }
  return { skus, buy, spare, use, leaveOut, codes: free.map((p) => p.sku) };
}
