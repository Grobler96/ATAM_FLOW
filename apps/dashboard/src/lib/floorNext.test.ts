import { describe, expect, it } from 'vitest';
import { dayGlance, minutesText, whyNext } from './floorNext';

const NOW = Date.parse('2026-12-21T09:00:00Z');
const J = (x: Record<string, unknown> = {}) => ({ due_date: null, is_late: false, planned_start: null, planned_end: null, machine_code: null, units: 10, est_minutes: 30, setup_minutes: null, ...x }) as Parameters<typeof whyNext>[0];

describe('whyNext', () => {
  it('says a late job is late and when it was due', () => {
    const w = whyNext(J({ is_late: true, due_date: '2026-12-18T12:00:00Z' }), NOW);
    expect(w[0]).toMatch(/^Late: it was due .*18 Dec/);
  });
  it('flags a job due within three days', () => {
    expect(whyNext(J({ due_date: '2026-12-23T12:00:00Z' }), NOW)[0]).toMatch(/^Due .*23 Dec/);
  });
  it('says nothing about the due date when it is a long way off', () => {
    expect(whyNext(J({ due_date: '2027-01-20T12:00:00Z', machine_code: 'HAPPY6' }), NOW)).toEqual(['On HAPPY6']);
  });
  it('says when and where it is planned', () => {
    const w = whyNext(J({ planned_start: '2026-12-21T10:30:00Z', machine_code: 'HAPPY6' }), NOW);
    expect(w.some((x) => x.startsWith('Planned for') && x.endsWith('on HAPPY6'))).toBe(true);
  });
  it('falls back to a plain line when there is nothing to say', () => {
    expect(whyNext(J(), NOW)).toEqual(['Next in your plan']);
  });
  it('treats a late flag with no due date as late', () => {
    expect(whyNext(J({ is_late: true }), NOW)[0]).toBe('Late');
  });
});

describe('dayGlance', () => {
  it('adds up jobs, pieces and minutes including setup, and finds the last planned end', () => {
    const g = dayGlance([J({ units: 10, est_minutes: 30, setup_minutes: 5, planned_end: '2026-12-21T11:00:00Z' }), J({ units: 4, est_minutes: 20, planned_end: '2026-12-21T14:00:00Z' })]);
    expect(g).toMatchObject({ jobs: 2, units: 14, minutes: 55, partial: false, finishBy: '2026-12-21T14:00:00.000Z' });
  });
  it('says so when some jobs have no time estimate', () => {
    const g = dayGlance([J({ est_minutes: 30 }), J({ est_minutes: null })]);
    expect(g.partial).toBe(true); expect(g.minutes).toBe(30);
  });
  it('copes with an empty day', () => {
    expect(dayGlance([])).toEqual({ jobs: 0, units: 0, minutes: 0, partial: false, finishBy: null });
  });
});

describe('minutesText', () => {
  it('reads naturally', () => {
    expect(minutesText(45)).toBe('45 min'); expect(minutesText(120)).toBe('2 h'); expect(minutesText(135)).toBe('2 h 15 min');
  });
});
