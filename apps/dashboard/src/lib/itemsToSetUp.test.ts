import { describe, expect, it } from 'vitest';
import { normSize, suggestMatches } from './itemsToSetUp';
import type { CatalogueRow } from '../data/types';

const row = (item_code: string, title: string, cost: number | null = 2.8): CatalogueRow => ({ id: item_code, supplier_id: 's', supplier: 'Uneek', item_code, cost, is_preferred: false, updated_at: '', product_name: null, title, min_qty: 1, stock_available: null, supplier_sku: item_code });
describe('suggestMatches', () => {
  const cat = [row('101BKSM', 'UC101 - Black - Small - 220GSM Classic Poloshirt'), row('101BKMD', 'UC101 - Black - Medium - 220GSM Classic Poloshirt'), row('101WHSM', 'UC101 - White - Small - 220GSM Classic Poloshirt'), row('1010BKSM', 'UC1010 - Black - Small - Other')];
  it('matches the same style, colour and size from the supplier title', () => { expect(suggestMatches({ style: 'UC101', colour: 'Black', size: 'Small' }, cat).map((s) => s.row.item_code)).toEqual(['101BKSM']); });
  it('reads sizes written differently', () => { expect(normSize('X Large')).toBe('xl'); expect(normSize('2X Large')).toBe('2xl'); expect(normSize('XXL')).toBe('2xl'); expect(suggestMatches({ style: 'UC101', colour: 'Black', size: 'S' }, cat)).toHaveLength(1); });
  it('suggests nothing when the colour or style differs, or the style is blank', () => { expect(suggestMatches({ style: 'UC101', colour: 'Red', size: 'Small' }, cat)).toEqual([]); expect(suggestMatches({ style: null, colour: 'Black', size: 'Small' }, cat)).toEqual([]); });
  it('puts priced matches first', () => { const two = [row('A', 'UC101 - Black - Small - x', null), row('B', 'UC101 - Black - Small - x', 3)]; expect(suggestMatches({ style: 'UC101', colour: 'Black', size: 'Small' }, two)[0].row.item_code).toBe('B'); });
});
