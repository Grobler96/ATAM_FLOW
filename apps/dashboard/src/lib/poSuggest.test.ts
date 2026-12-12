import { describe, expect, it } from 'vitest';
import { buildSuggestions, suggestFor } from './poSuggest';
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
