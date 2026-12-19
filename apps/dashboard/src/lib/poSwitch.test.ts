import { describe, expect, it } from 'vitest';
import { buildSuggestions } from './poSuggest';
import { noChoiceNote, planPicks, samePicks, switchChoices, switchPicks } from './poSwitch';
import type { Offer, ShipOption } from './supplierCompare';

const O = (supplier_id: string, sku: string, cost: number | null, extra: Partial<Offer> = {}): Offer => ({ supplier_id, supplier: supplier_id.toUpperCase(), sku, cost, is_preferred: false, ...extra });
const ship = (supplier_id: string, cost: number, free_over: number | null = null): ShipOption => ({ supplier_id, cost, free_over, lead_time_days: 2, is_default: true, is_active: true });

// R (the usual supplier) prices A, B and C. P (Prestige) prices A and B only.
const by = buildSuggestions([O('r', 'A', 4, { is_preferred: true }), O('p', 'A', 3.5), O('r', 'B', 2, { is_preferred: true }), O('p', 'B', 2.5), O('r', 'C', 5, { is_preferred: true })]);
const needs = [{ sku: 'A', qty: 10 }, { sku: 'B', qty: 4 }, { sku: 'C', qty: 2 }];

describe('switchChoices', () => {
  it('lists every supplier that prices something, the one covering most first', () => {
    const c = switchChoices(needs, by, []);
    expect(c.map((x) => x.supplier_id)).toEqual(['r', 'p']);
    expect(c[0].covered).toBe(3); expect(c[1].covered).toBe(2); expect(c[1].total).toBe(3);
  });
  it('names the items a supplier does not price, so they can be told they stay put', () => {
    expect(switchChoices(needs, by, []).find((x) => x.supplier_id === 'p')!.missing).toEqual(['C']);
  });
  it('adds up goods and delivery for the part the supplier covers', () => {
    const p = switchChoices(needs, by, [ship('p', 6, 100)]).find((x) => x.supplier_id === 'p')!;
    expect(p.goods).toBe(45); expect(p.delivery).toBe(6); expect(p.cost).toBe(51); expect(p.deliveryKnown).toBe(true);
  });
  it('makes delivery free once the goods reach the free-over amount', () => {
    const p = switchChoices(needs, by, [ship('p', 6, 40)]).find((x) => x.supplier_id === 'p')!;
    expect(p.delivery).toBe(0); expect(p.cost).toBe(45);
  });
  it('says when a supplier has no delivery option set', () => {
    expect(switchChoices(needs, by, []).every((x) => !x.deliveryKnown)).toBe(true);
  });
  it('merges the same item across lines and ignores nothing-to-buy lines', () => {
    const c = switchChoices([{ sku: 'A', qty: 3 }, { sku: 'A', qty: 2 }, { sku: 'B', qty: 0 }], by, []);
    expect(c.find((x) => x.supplier_id === 'p')!.total).toBe(1); expect(c.find((x) => x.supplier_id === 'p')!.goods).toBe(17.5);
  });
  it('flags low stock and minimum quantities', () => {
    const b = buildSuggestions([O('p', 'A', 3, { stock: 2 }), O('p', 'B', 3, { min_qty: 20 })]);
    const p = switchChoices([{ sku: 'A', qty: 5 }, { sku: 'B', qty: 5 }], b, [])[0];
    expect(p.lowStock).toEqual(['A']); expect(p.underMinimum).toEqual(['B']); expect(p.goods).toBe(15 + 60);
  });
  it('gives nothing for an order with no priced items', () => {
    expect(switchChoices([{ sku: 'Z', qty: 1 }], by, [])).toEqual([]);
  });
});

describe('switchPicks', () => {
  it('sends every item the supplier prices to it and leaves the rest alone', () => {
    expect(switchPicks('p', needs, by)).toEqual({ A: 'p', B: 'p' });
  });
  it('gives no picks for a supplier that prices none of the items', () => {
    expect(switchPicks('x', needs, by)).toEqual({});
  });
});

describe('planPicks', () => {
  it('sends every item in each supplier basket to that supplier', () => {
    expect(planPicks({ baskets: [{ supplier_id: 'p', lines: [{ sku: 'A' }, { sku: 'B' }] }, { supplier_id: 'r', lines: [{ sku: 'C' }] }] })).toEqual({ A: 'p', B: 'p', C: 'r' });
  });
  it('gives nothing for an empty plan', () => {
    expect(planPicks({ baskets: [] })).toEqual({});
  });
});

describe('samePicks', () => {
  it('is true only when both sets send the same items to the same suppliers', () => {
    expect(samePicks({ A: 'p', B: 'p' }, { B: 'p', A: 'p' })).toBe(true);
    expect(samePicks({ A: 'p' }, { A: 'p', B: 'p' })).toBe(false);
    expect(samePicks({ A: 'p' }, { A: 'r' })).toBe(false);
    expect(samePicks({}, {})).toBe(true);
  });
});

describe('noChoiceNote', () => {
  it('explains why there is no list to choose from', () => {
    expect(noChoiceNote('C', by)).toBe('Only R has a price for this item');
    expect(noChoiceNote('Z', by)).toBe('No supplier has a price for this item yet');
  });
  it('says nothing when there is a real choice', () => {
    expect(noChoiceNote('A', by)).toBeNull();
  });
});
