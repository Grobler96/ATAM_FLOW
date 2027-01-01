import { describe, expect, it } from 'vitest';
import { calendarDays, closedOn, countDays, daysWords, effectOf, inOn, isShort, leftFor, monday, rangeWords, shortDays, span, weekday, type HolOff, type HolPage } from './holidays';
import { jobsFor } from './commandCentre';

const wk = [1, 2, 3, 4, 5], off = (person_id: string, from: string, to = from, o: Partial<HolOff> = {}): HolOff => ({ id: person_id + from, person_id, from, to, half: null, status: 'approved', ...o });
const page = (o: Partial<HolPage> = {}): HolPage => ({ me: 'e', boss: true, today: '2027-01-11', year_start: '2027-01-01', next_start: '2028-01-01', year: { month: 1, day: 1 }, teams: [{ code: 'pack', name: 'Packing', min_in: 1 }, { code: 'office', name: 'Office', min_in: 1 }], closed: [{ day: '2027-01-25', name: 'Shut', takes_day: false }],
  people: [{ id: 'e', name: 'Ellie A', team: 'pack', work_days: wk, left: 5, left_next: 20 }, { id: 's', name: 'Sam B', team: 'pack', work_days: wk }, { id: 'j', name: 'Jo C', team: 'office', work_days: [1, 2] }], off: [], ...o });
const none = () => 0;

describe('days', () => {
  it('knows the weekday, across a month end and a clock change', () => { expect(weekday('2027-01-11')).toBe(1); expect(weekday('2027-01-17')).toBe(7); expect(monday('2027-01-17')).toBe('2027-01-11'); expect(span('2027-03-27', '2027-03-30')).toEqual(['2027-03-27', '2027-03-28', '2027-03-29', '2027-03-30']); });
  it('counts only days the person works, and not days ATAM is closed', () => { const p = page(), [e, , j] = p.people; expect(countDays(p, e, { from: '2027-01-22', to: '2027-01-26', half: null })).toBe(2); expect(countDays(p, j, { from: '2027-01-11', to: '2027-01-15', half: null })).toBe(2); expect(countDays(p, e, { from: '2027-01-11', to: '2027-01-11', half: 'am' })).toBe(0.5); expect(closedOn(p, '2027-01-25')?.name).toBe('Shut'); });
  it('says it in words', () => { expect(rangeWords({ from: '2027-01-11', to: '2027-01-11', half: 'pm' })).toBe('Mon 11 Jan, afternoon'); expect(rangeWords({ from: '2027-01-11', to: '2027-01-12', half: null })).toBe('Mon 11 Jan to Tue 12 Jan'); expect([0.5, 1, 2.5].map(daysWords)).toEqual(['half a day', '1 day', '2.5 days']); });
  it('only shows a weekend if somebody works it', () => { const p = page(); expect(calendarDays('2027-01-11', 1, p.people)).toHaveLength(5); expect(calendarDays('2027-01-11', 1, [{ ...p.people[0], work_days: [6] }])).toEqual(['2027-01-16']); expect(calendarDays('2027-01-11', 1, [])).toHaveLength(5); });
  it('uses the right holiday year', () => { const p = page(), e = p.people[0]; expect(leftFor(p, e, '2027-12-31')).toBe(5); expect(leftFor(p, e, '2028-01-01')).toBe(20); expect(leftFor(p, e, '2029-01-01')).toBeNull(); expect(leftFor(p, p.people[1], '2027-02-01')).toBeNull(); });
});
describe('enough people', () => {
  it('warns when saying yes would leave nobody, and says who is off and what is due', () => {
    const ask = off('e', '2027-01-18', '2027-01-22', { status: 'waiting' }), p = page({ off: [off('s', '2027-01-20', '2027-01-21'), ask] });
    expect(effectOf(p, ask, (d) => (d === '2027-01-20' ? 4 : 1))).toEqual({ lead: 'Packing: nobody left in on Wed 20 Jan and Thu 21 Jan.', more: 'Sam is already off. 5 orders are due out then.' });
    expect(effectOf(page({ off: [ask] }), ask, none)).toBeNull();
  });
  it('does not count another request that is still waiting, or half a day', () => { const ask = off('e', '2027-01-20', undefined, { status: 'waiting' }); expect(effectOf(page({ off: [ask, off('s', '2027-01-20', undefined, { status: 'waiting' })] }), ask, none)).toBeNull(); expect(effectOf(page({ off: [ask, off('s', '2027-01-20', undefined, { half: 'am' })] }), ask, none)).toBeNull(); const both = page({ off: [ask, off('s', '2027-01-20', undefined, { half: 'am' }), off('s', '2027-01-20', undefined, { half: 'pm' })] }); expect(effectOf(both, ask, none)?.lead).toContain('nobody'); });
  it('lists the short days to come, and not days nobody works or ATAM is closed', () => { const p = page({ off: [off('e', '2027-01-20'), off('s', '2027-01-20'), off('e', '2027-01-25'), off('s', '2027-01-25')] }); expect(shortDays(p).map((x) => [x.day, x.team.code, x.left])).toEqual([['2027-01-20', 'pack', 0]]); expect(isShort(p, p.teams![1], '2027-01-20')).toBe(false); expect(inOn(p, 'pack', '2027-01-19')).toBe(2); });
});
it('the Command Centre asks a manager to answer', () => { const x = { exceptions: [], latePos: 0, pen: 0, unmatched: 0 }; expect(jobsFor([], { ...x, holidays: ['Ellie A', 'Sam B'] })).toMatchObject([{ id: 'holiday', title: 'Answer 2 holiday requests', n: 2 }]); expect(jobsFor([], x)).toEqual([]); });
