import { afterEach, describe, expect, it, vi } from 'vitest';
import { greetingDue, inSeason, isTheNight, markGreeted } from './season';
import { lastSent, type SentOrder } from './NewYear';

afterEach(() => vi.restoreAllMocks());
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime();
const o = (id: string, shipped: string | null, status = 'dispatched', units = 5): SentOrder => ({ id, order_status: status, shipped_at: shipped, total_units: units });

describe('the New Year look', () => {
  it('is up from 26 December and gone after 5 January', () => {
    expect([at(2026, 12, 25, 23), at(2026, 12, 26, 0), at(2027, 1, 5, 23), at(2027, 1, 6, 0), at(2027, 12, 31)].map((t) => inSeason(t))).toEqual([false, true, true, false, false]);
  });
  it('joins the wall screen on New Year\'s Eve and New Year\'s Day only', () => {
    expect([at(2026, 12, 30, 23), at(2026, 12, 31, 0), at(2027, 1, 1, 23), at(2027, 1, 2, 0)].map((t) => isTheNight(t))).toEqual([false, true, true, false]);
  });
  it('makes a firework of the last nine orders sent, newest first', () => {
    const rows = [o('open', null, 'ready_for_production'), o('odd', null), ...Array.from({ length: 12 }, (_, i) => o(`s${i}`, `2026-12-${10 + i}T10:00:00Z`))];
    expect(lastSent(rows).map((x) => x.id)).toEqual(['s11', 's10', 's9', 's8', 's7', 's6', 's5', 's4', 's3']);
    expect(lastSent([o('a', '2026-12-20T10:00:00Z', 'dispatched', 260)])).toEqual([{ id: 'a', units: 260 }]);
  });
  it('greets each login once, from New Year\'s Day to the end of January', () => {
    const kept = new Map<string, string>(); vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } });
    expect([at(2026, 12, 31, 23), at(2027, 1, 1, 0), at(2027, 1, 31, 23), at(2027, 2, 1, 0)].map((t) => greetingDue('a', t))).toEqual([false, true, true, false]);
    markGreeted('a'); expect([greetingDue('a', at(2027, 1, 2)), greetingDue('b', at(2027, 1, 2))]).toEqual([false, true]);
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); } }); expect(greetingDue('a', at(2027, 1, 2))).toBe(false); vi.unstubAllGlobals();
  });
});
