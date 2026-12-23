import { describe, expect, it } from 'vitest';
import type { StockRow } from '../data/types';
import { buildGrid, planFor, searchGrid, shortOf, unsure, valueOf } from './stockGrid';

const s = (sku: string, size: string, hand: number, x: Partial<StockRow> = {}) => ({ sku, product_name: 'Polo', garment_type: null, colour: 'Navy', size, qty_on_hand: hand, qty_reserved: 0, qty_incoming: 0, is_placeholder: false, ...x }) as StockRow;
const d = (sku: string, n: number) => ({ sku, product_name: 'Polo', units_demanded: n, colour: 'Navy', size: 'M' });

describe('stock by size', () => {
  it('makes a row for each product and colour with the short ones first', () => {
    const g = buildGrid([s('T1', 'M', 50, { product_name: 'T-shirt' }), s('A', 'Medium', 3), s('B', 'X Large', 4)], [d('A', 10)], false);
    expect(g.map((r) => [r.name, r.short, r.onHand])).toEqual([['Polo', 7, 7], ['T-shirt', 0, 50]]); expect(g[0].cells.map((c) => c.size)).toEqual(['M', 'XL']); expect(valueOf(g[0].cells[0], 'left')).toBe(-7);
  });
  it('does not call a made-up number stock, or call it short', () => {
    const rows = [s('A', 'M', 999)]; let c = buildGrid(rows, [d('A', 10)], false)[0].cells[0]; expect(unsure(c)).toBe(true); expect(shortOf(c)).toBe(0); expect(c.onHand).toBe(0);
    c = buildGrid(rows, [d('A', 10)], true)[0].cells[0]; expect(unsure(c)).toBe(false); expect(c.onHand).toBe(999);
  });
  it('shows a size as short even when the same thing is on the shelf under another code, and says how much of it could be used', () => {
    const c = buildGrid([s('A', 'M', 0), s('A-OLD', 'M', 6)], [d('A', 10)], false)[0].cells[0]; expect(shortOf(c)).toBe(10);
    expect(planFor(c, new Map([['A', 10]]))).toEqual({ skus: ['A'], buy: 10, spare: 6, use: 6, leaveOut: { A: 6 }, codes: ['A-OLD'] }); expect(planFor(c, new Map())).toMatchObject({ buy: 0, use: 0 });
  });
  it('includes needed items that stock does not list, leaves embroidery out, and searches by code', () => {
    const g = buildGrid([s('EMB', 'M', 5), s('GHOST', 'M', 0, { is_placeholder: true, product_name: 'Ghost' })], [d('NEW', 2)], false); expect(g).toHaveLength(1); expect(g[0].short).toBe(2); expect(searchGrid(g, 'polo new')).toHaveLength(1); expect(searchGrid(g, 'black')).toHaveLength(0);
  });
});
