import { beforeEach, describe, expect, it } from 'vitest';
import { cleanHidden, loadHidden, resetHidden, saveHidden, toggleHidden } from './columnChoice';

const cols = [{ id: 'ref', locked: true }, { id: 'customer' }, { id: 'due' }, { id: 'value' }];

const fake = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), clear: () => m.clear() }; };

describe('column choice', () => {
  beforeEach(() => { (globalThis as { localStorage?: unknown }).localStorage = fake(); });
  it('never hides a locked column or an unknown one', () => {
    expect(cleanHidden(['ref', 'nope', 'due'], cols)).toEqual(['due']);
    expect(cleanHidden('bad', cols)).toEqual([]);
    expect(cleanHidden(['due', 'due'], cols)).toEqual(['due']);
  });
  it('always leaves at least one column showing', () => {
    const one = [{ id: 'a' }, { id: 'b' }];
    expect(cleanHidden(['a', 'b'], one)).toEqual(['a']);
  });
  it('keeps each list\'s choice separate', () => {
    saveHidden('orders/ih', ['value']); saveHidden('orders/tp', ['customer', 'due']);
    expect(loadHidden('orders/ih', cols)).toEqual(['value']);
    expect(loadHidden('orders/tp', cols)).toEqual(['customer', 'due']);
    expect(loadHidden('orders', cols)).toEqual([]);
  });
  it('uses the defaults until the person chooses, and again after a reset', () => {
    expect(loadHidden('orders/ih', cols, ['value'])).toEqual(['value']);
    saveHidden('orders/ih', []);
    expect(loadHidden('orders/ih', cols, ['value'])).toEqual([]);
    resetHidden('orders/ih');
    expect(loadHidden('orders/ih', cols, ['value'])).toEqual(['value']);
  });
  it('survives damaged storage', () => {
    localStorage.setItem('atamflow.cols.x', '{not json');
    expect(loadHidden('x', cols, ['due'])).toEqual(['due']);
  });
  it('toggles a column off and on', () => {
    expect(toggleHidden([], 'due', cols)).toEqual(['due']);
    expect(toggleHidden(['due'], 'due', cols)).toEqual([]);
    expect(toggleHidden([], 'ref', cols)).toEqual([]);
  });
});
