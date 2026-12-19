import { describe, expect, it } from 'vitest';
import { marginWatch } from './marginWatch';
import type { OrderProfitRow } from '../data/types';

const p = (id: string, margin: number | null, pct: number | null, extra: Partial<OrderProfitRow> = {}): OrderProfitRow => ({ order_id: id, order_ref: id, sell_value: 100, stock_cost: 80, margin, margin_pct: pct, lines: 2, costed_lines: 2, missing_cost_lines: 0, unpriced_sale_lines: 0, complete: true, ...extra });
const o = (id: string) => ({ id, order_ref: '#' + id, customer_name: 'C' + id });

describe('marginWatch', () => {
  it('lists losing orders first, then thin ones, and leaves healthy ones out', () => {
    const r = marginWatch([o('a'), o('b'), o('c'), o('d')], [p('a', 40, 40), p('b', 5, 5), p('c', -10, -10), p('d', -30, -30)]);
    expect(r.map((x) => x.id)).toEqual(['d', 'c', 'b']);
    expect(r[0].kind).toBe('losing');
    expect(r[2].kind).toBe('thin');
  });
  it('ignores orders with no costed lines or no margin', () => {
    expect(marginWatch([o('a'), o('b'), o('x')], [p('a', null, null), p('b', -5, -5, { costed_lines: 0 })])).toEqual([]);
  });
  it('says so when only some lines are counted', () => {
    const r = marginWatch([o('a')], [p('a', -5, -5, { complete: false })]);
    expect(r[0].partly).toBe(true);
    expect(r[0].why).toContain('not every line');
  });
  it('treats exactly the threshold as fine', () => {
    expect(marginWatch([o('a')], [p('a', 15, 15)])).toEqual([]);
  });
});
