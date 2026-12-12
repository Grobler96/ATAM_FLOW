import { describe, expect, it } from 'vitest';
import { buildSuggestions, suggestFor, weighUp } from './poSuggest';
import type { Offer } from './supplierCompare';

const O = (supplier_id: string, sku: string, cost: number | null, is_preferred = false): Offer => ({ supplier_id, supplier: supplier_id.toUpperCase(), sku, cost, is_preferred });
const by = buildSuggestions([O('r', 'A', 4, true), O('p', 'A', 3.5), O('r', 'B', 2, true), O('p', 'B', 2), O('r', 'C', 5, true), O('x', 'D', null)]);

describe('suggestFor', () => {
  it('suggests the cheaper supplier and says how much it saves', () => {
    const s = suggestFor('A', 'r', by)!;
    expect(s.cheapest.supplier_id).toBe('p'); expect(s.better).toBe(true); expect(s.saving).toBe(0.5);
  });
  it('does not suggest a change when the current supplier is already cheapest or tied', () => {
    expect(suggestFor('B', 'r', by)!.better).toBe(false);
    expect(suggestFor('C', 'r', by)!.better).toBe(false);
  });
  it('lists every priced supplier cheapest first, ties to the preferred supplier', () => {
    expect(suggestFor('A', 'r', by)!.options.map((o) => o.supplier_id)).toEqual(['p', 'r']);
    expect(suggestFor('B', 'p', by)!.options.map((o) => o.supplier_id)).toEqual(['r', 'p']);
  });
  it('suggests the cheapest for an item with no supplier yet', () => {
    const s = suggestFor('A', null, by)!; expect(s.better).toBe(true); expect(s.current).toBeNull(); expect(s.saving).toBe(0);
  });
  it('says nothing for an item with no priced offer', () => {
    expect(suggestFor('D', null, by)).toBeNull(); expect(suggestFor('Z', 'r', by)).toBeNull();
  });
});

describe('minimum quantity and stock', () => {
  const o = (id: string, cost: number, extra: Partial<Offer> = {}): Offer => ({ ...O(id, 'M', cost), ...extra });
  it('counts the minimum quantity in the real cost', () => {
    const b = buildSuggestions([o('r', 4, { is_preferred: true }), o('p', 3, { min_qty: 10 })]);
    expect(suggestFor('M', 'r', b, 2)!.cheapest.supplier_id).toBe('r');
    expect(suggestFor('M', 'r', b, 10)!.cheapest.supplier_id).toBe('p');
  });
  it('skips a supplier that is out of stock when another can supply it', () => {
    const b = buildSuggestions([o('r', 4, { is_preferred: true }), o('p', 3, { stock: 0 })]);
    const s = suggestFor('M', 'r', b, 5)!; expect(s.cheapest.supplier_id).toBe('r'); expect(s.better).toBe(false);
  });
  it('suggests moving off a supplier that cannot cover the quantity', () => {
    const b = buildSuggestions([o('r', 3, { is_preferred: true, stock: 2 }), o('p', 4, { stock: 50 })]);
    expect(suggestFor('M', 'r', b, 5)!.better).toBe(true);
  });
});

describe('weighUp', () => {
  const ship = [{ supplier_id: 'r', cost: 9, free_over: 75, lead_time_days: null, is_default: true, is_active: true }, { supplier_id: 'p', cost: 8.6, free_over: 175, lead_time_days: null, is_default: true, is_active: true }];
  it('says a switch is not worth it when the extra delivery eats the saving', () => {
    const b = buildSuggestions([O('r', 'A', 4, true), O('p', 'A', 3.9), O('r', 'B', 10, true)]);
    const w = weighUp([{ sku: 'A', qty: 10, supplierId: 'r' }, { sku: 'B', qty: 5, supplierId: 'r' }], b, ship);
    expect(w.asPlanned.delivery).toBe(0); expect(w.ifSwitched.delivery).toBeGreaterThan(0); expect(w.worthIt).toBe(false);
  });
  it('says a switch is worth it when the total really drops', () => {
    const b = buildSuggestions([O('r', 'A', 4, true), O('p', 'A', 2)]);
    const w = weighUp([{ sku: 'A', qty: 100, supplierId: 'r' }], b, ship);
    expect(w.worthIt).toBe(true); expect(w.saving).toBeGreaterThan(0);
  });
});
