import { describe, expect, it } from 'vitest';
import { flowSteps } from './orderFlow';

describe('flowSteps', () => {
  it('marks earlier stages done and the order\'s own stage current', () => {
    const { steps, position } = flowSteps('in_production');
    expect(position).toBe(3);
    expect(steps.map((s) => s.state)).toEqual(['done', 'done', 'done', 'current', 'todo', 'todo', 'todo']);
  });
  it('starts with nothing done and ends with everything done', () => {
    expect(flowSteps('awaiting_stock').steps.map((s) => s.state)).toEqual(['current', 'todo', 'todo', 'todo', 'todo', 'todo', 'todo']);
    expect(flowSteps('dispatched').steps.filter((s) => s.state === 'done')).toHaveLength(6);
  });
  it('puts an order that is on hold or blocked off the line', () => {
    for (const s of ['on_hold', 'blocked', 'whatever']) { const r = flowSteps(s); expect(r.position).toBeNull(); expect(r.steps.every((x) => x.state === 'todo')).toBe(true); }
  });
});
