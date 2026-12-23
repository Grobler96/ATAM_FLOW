import { describe as suite, expect, it } from 'vitest';
import type { PoLineRow } from '../data/types';
import { stockBySku } from './deliveries';
import { allHere, blankEntry, bookable, everythingHere, groupLines, groupState, notHere, receiptLines, setCount, setGroupWhy, setWhy, shownCount, tally, type Entry } from './goodsIn';

const line = (id: string, size: string | null, qty = 10, x: Partial<PoLineRow> = {}) => ({ id, po_id: 'p', line_no: Number(id), sku: 'SKU' + id, product_name: 'Polo', colour: 'Navy', size, qty_expected: qty, qty_received: 0, qty_outstanding: qty, ...x }) as PoLineRow;
const L = line('1', 'M'), one = (e: Entry) => receiptLines([L], { 1: e })[0], none = stockBySku([]);

suite('counting a delivery in', () => {
  it('books all of it when it is all here', () => { expect(one(allHere(L, blankEntry()))).toMatchObject({ qty_received: 10, qty_damaged: 0, qty_incorrect: 0, final: true, issue: null }); });
  it('turns each reason into what is booked in', () => {
    const seven = setCount(L, blankEntry(), 7);
    expect(one(setWhy(L, seven, 'more'))).toMatchObject({ qty_received: 7, final: false }); expect(one(setWhy(L, seven, 'short'))).toMatchObject({ qty_received: 7, final: true });
    expect(one(setWhy(L, seven, 'damaged'))).toMatchObject({ qty_received: 7, qty_damaged: 3 }); expect(one(setWhy(L, seven, 'wrong'))).toMatchObject({ qty_received: 7, qty_incorrect: 3 });
    const twelve = setCount(L, blankEntry(), 12); expect(one(setWhy(L, twelve, 'keep'))).toMatchObject({ qty_received: 12, qty_incorrect: 0 }); expect(one(setWhy(L, twelve, 'back'))).toMatchObject({ qty_received: 10, qty_incorrect: 2 });
  });
  it('keeps the numbers right when the count changes after a reason was given', () => {
    const e = setCount(L, setWhy(L, setCount(L, blankEntry(), 7), 'damaged'), 8); expect(e).toMatchObject({ good: 8, damaged: 2, why: 'damaged' });
    expect(setCount(L, e, 10)).toMatchObject({ good: 10, damaged: 0, why: '' }); expect(setCount(L, e, 12)).toMatchObject({ good: 12, damaged: 0, why: '' });
    const back = setWhy(L, setCount(L, blankEntry(), 12), 'back'); expect(shownCount(back)).toBe(12); expect(setCount(L, back, 13)).toMatchObject({ good: 10, wrong: 3 });
  });
  it('never sends a size nobody counted, and one still to come stays on order', () => { expect(receiptLines([L], {})).toEqual([]); expect(receiptLines([L], { 1: notHere(L, blankEntry()) })).toEqual([]); });
  it('knows what is left to count and to explain', () => {
    const M = line('2', 'L'), t = tally([L, M], { 1: setCount(L, blankEntry(), 7) });
    expect(t).toMatchObject({ expected: 20, counted: 7, missing: 3, short: 3 }); expect(t.uncounted).toEqual([M]); expect(t.unexplained).toEqual([L]);
  });
  it('puts sizes in order under each product, and tells two of the same size apart', () => {
    const [g] = groupLines([line('1', 'XL'), line('2', 'S'), line('3', 'M'), line('4', 'M')], none); expect(g.tiles.map((t) => t.size)).toEqual(['S', 'M, SKU3', 'M, SKU4', 'XL']);
    expect(groupLines([line('1', null)], none)[0].tiles[0].size).toBe('All');
  });
  it('gives a whole product one reason without touching the sizes that are right', () => {
    const a = line('1', 'S'), b = line('2', 'M'), c = line('3', 'L'), [g] = groupLines([a, b, c], none), es = { 1: setCount(a, blankEntry(), 8), 2: allHere(b, blankEntry()), 3: setCount(c, blankEntry(), 9) };
    const out = setGroupWhy(g, es, 'damaged'); expect(groupState(g, out)).toMatchObject({ missing: 3, extra: 0, why: 'damaged' }); expect([out[1].damaged, out[2].damaged, out[3].damaged]).toEqual([2, 0, 1]);
  });
  it('never puts embroidery on the shelf', () => { const ls = [L, line('2', null, 5, { sku: 'EMB' }), line('3', 'M', 0), line('4', 'M', 4, { removed_at: 'x' })]; expect(bookable(ls, 'p')).toEqual([L]); expect(everythingHere(bookable(ls, 'p'))).toHaveLength(1); });
});
