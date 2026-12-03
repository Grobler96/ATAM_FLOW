import { describe, expect, it } from 'vitest';
import { chooseOption, deliveryWords } from './poDelivery';

describe('chooseOption', () => {
  const opts = [{ id: 'a', is_default: false }, { id: 'b', is_default: true }];
  it('uses the buyer\'s pick, else the default, else the first', () => {
    expect(chooseOption(opts, 'a')).toBe('a');
    expect(chooseOption(opts, 'zzz')).toBe('b');
    expect(chooseOption(opts, undefined)).toBe('b');
    expect(chooseOption([{ id: 'x', is_default: false }], undefined)).toBe('x');
    expect(chooseOption([], 'a')).toBeNull();
  });
});
describe('deliveryWords', () => {
  it('says the price, the free-over rule and the lead time', () => {
    expect(deliveryWords({ name: 'Next day', cost: 9.95, free_over: null, lead_time_days: 1 }, 50)).toBe('Next day · £9.95 · 1 day');
    expect(deliveryWords({ name: 'Standard', cost: 4.5, free_over: 100, lead_time_days: 3 }, 50)).toBe('Standard · £4.50 (free over £100) · 3 days');
    expect(deliveryWords({ name: 'Standard', cost: 4.5, free_over: 100, lead_time_days: 3 }, 120)).toBe('Standard · free · 3 days');
  });
});
