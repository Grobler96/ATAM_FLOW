import { describe, expect, it } from 'vitest';
import { autoSummary, chooseAuto } from './autoAssign';
import type { QueueRow } from '../data/types';
import type { RecPlanRow } from './crew';

const q = (o: Partial<QueueRow>): QueueRow => ({ step_id: 's1', order_id: 'o1', order_ref: '#1', customer_name: null, due_date: null, priority: 0, order_status: 'ready_for_production', risk_score: null, method_code: 'embroidery', step_no: 1, status: 'ready', units: 1, est_minutes: 10, setup_minutes: 5, machine_id: null, machine_code: null, planned_start: '2026-12-22T09:00:00Z', planned_end: null, sequence_position: 1, recommended_position: 1, is_overridden: false, is_late: false, blocked_reason: null, reason: null, score: null, score_breakdown: null, batch_code: null, is_bottleneck: false, operator_id: null, operator_name: null, assigned_machine_id: null, machine_chosen: false, assignment_reason: null, ...o });
const best = (o: Partial<{ eligible: boolean; warnings: string[]; name: string }> = {}) => ({ operator_id: 'gill', name: o.name ?? 'Gill', eligible: o.eligible ?? true, score: 50, reasons: [], warnings: o.warnings ?? [], free_minutes: 100 });
const row = (id: string, ref: string, b: ReturnType<typeof best> | null): RecPlanRow => ({ step_id: id, order_ref: ref, customer: null, method_code: 'embroidery', planned_start: null, best: b, alternatives: [] });

describe('chooseAuto', () => {
  it('gives out the best eligible suggestion', () => {
    const r = chooseAuto([row('s1', '#1', best())], [q({})]);
    expect(r.picks).toHaveLength(1); expect(r.picks[0]).toMatchObject({ operator_id: 'gill', order_id: 'o1' }); expect(r.left).toEqual([]);
  });
  it('hands out the earliest due date first, no date last', () => {
    const queue = [q({ step_id: 'a', order_id: 'oa', due_date: null }), q({ step_id: 'b', order_id: 'ob', due_date: '2027-01-10T00:00:00Z' }), q({ step_id: 'c', order_id: 'oc', due_date: '2027-01-02T00:00:00Z' })];
    const r = chooseAuto([row('a', '#A', best()), row('b', '#B', best()), row('c', '#C', best())], queue);
    expect(r.picks.map((p) => p.order_ref)).toEqual(['#C', '#B', '#A']);
  });
  it('leaves a job for a person when nobody suitable, the worker is full, or it is blocked', () => {
    const queue = [q({ step_id: 'a' }), q({ step_id: 'b' }), q({ step_id: 'c', blocked_reason: 'waiting for artwork' })];
    const r = chooseAuto([row('a', '#A', null), row('b', '#B', best({ warnings: ['Already booked for 400 of 420 minutes that day; this job needs 60.'] })), row('c', '#C', best())], queue);
    expect(r.picks).toEqual([]); expect(r.left.map((l) => l.order_ref)).toEqual(['#A', '#B', '#C']);
    expect(r.left[1].why).toMatch(/full/); expect(r.left[2].why).toBe('blocked');
  });
  it('never overwrites someone already assigned, and skips an ineligible best', () => {
    const queue = [q({ step_id: 'a', operator_id: 'sam' }), q({ step_id: 'b' })];
    const r = chooseAuto([row('a', '#A', best()), row('b', '#B', best({ eligible: false }))], queue);
    expect(r.picks).toEqual([]); expect(r.left.map((l) => l.order_ref)).toEqual(['#B']);
  });
});

describe('autoSummary', () => {
  it('says how many went out and what is left', () => {
    expect(autoSummary(1, []).title).toBe('1 job given out');
    expect(autoSummary(0, [{ order_ref: '#9', why: 'nobody suitable is free' }]).body).toContain('#9 (nobody suitable is free)');
    expect(autoSummary(3, Array.from({ length: 6 }, (_, i) => ({ order_ref: `#${i}`, why: 'x' }))).body).toContain('and more');
  });
});
