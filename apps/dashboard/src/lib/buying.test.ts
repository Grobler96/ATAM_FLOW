import { describe, expect, it } from 'vitest';
import { BUYING_LABEL, buyingLight, buyingWords, type BuyingRow } from './buying';

const row = (o: Partial<BuyingRow>): BuyingRow => ({ order_id: 'o', units_needed: 10, units_on_hand: 0, units_on_order: 0, units_to_buy: 0, buying_status: 'requires_po', ...o });
describe('buying status', () => {
  it('uses Daniel\'s words', () => {
    expect(Object.values(BUYING_LABEL)).toEqual(['Requires PO', 'Awaiting stock', 'Partial stock', 'Stock received']);
  });
  it('keeps the pre-production stock light amber until everything is booked in', () => {
    expect(buyingLight('requires_po')).toBe('amber');
    expect(buyingLight('awaiting')).toBe('amber');
    expect(buyingLight('partial')).toBe('amber');
    expect(buyingLight('received')).toBe('green');
    expect(buyingLight(undefined)).toBeNull();
  });
  it('says it in plain words', () => {
    expect(buyingWords(row({ units_to_buy: 4 }))).toBe('4 garments still need a purchase order.');
    expect(buyingWords(row({ buying_status: 'awaiting', units_on_order: 1 }))).toContain('1 garment;');
    expect(buyingWords(row({ buying_status: 'partial', units_on_hand: 3, units_on_order: 7 }))).toBe('3 on our shelf for this order, 7 still on purchase orders.');
    expect(buyingWords(row({ buying_status: 'received' }))).toBe('All the stock for this order is in.');
  });
});
