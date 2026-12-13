import { describe, expect, it } from 'vitest';
import { countdownWords, untilChristmas } from './xmas';

describe('untilChristmas', () => {
  it('counts days, hours, minutes and seconds to 00:00 on 25 December', () => {
    const c = untilChristmas(new Date(2026, 11, 12, 10, 35, 0));
    expect(c).toEqual({ days: 12, hours: 13, minutes: 25, seconds: 0, today: false });
  });
  it('is one second short of Christmas at 23:59:59 on Christmas Eve', () => {
    expect(untilChristmas(new Date(2026, 11, 24, 23, 59, 59))).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 1, today: false });
  });
  it('says it is Christmas Day all day on the 25th', () => {
    expect(untilChristmas(new Date(2026, 11, 25, 0, 0, 0)).today).toBe(true);
    expect(untilChristmas(new Date(2026, 11, 25, 23, 59, 59)).today).toBe(true);
  });
  it('counts to next Christmas from Boxing Day', () => {
    const c = untilChristmas(new Date(2026, 11, 26, 0, 0, 0));
    expect(c.today).toBe(false); expect(c.days).toBe(364);
  });
});

describe('countdownWords', () => {
  it('reads plainly, with the right singular', () => {
    expect(countdownWords({ days: 1, hours: 2, minutes: 3, seconds: 4, today: false })).toBe('1 day 02:03:04 to go');
    expect(countdownWords({ days: 12, hours: 13, minutes: 25, seconds: 0, today: false })).toBe('12 days 13:25:00 to go');
    expect(countdownWords({ days: 0, hours: 0, minutes: 0, seconds: 0, today: true })).toBe('It is Christmas Day!');
  });
});
