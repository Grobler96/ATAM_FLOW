import { describe, expect, it } from 'vitest';
import { draftDelayMessage, reasonFor } from './delayMessage';

const base = { customer: 'Jane Smith', orderRef: '#637110', dueDate: '2026-12-19', newDate: null, reason: 'stock' as const };
describe('draftDelayMessage', () => {
  it('greets by first name and names the order', () => {
    const d = draftDelayMessage(base);
    expect(d.body.startsWith('Hi Jane,')).toBe(true);
    expect(d.subject).toBe('Update on your order #637110');
    expect(d.body).toContain('Saturday 19 December');
  });
  it('does not invent a new date', () => {
    const d = draftDelayMessage(base);
    expect(d.body).toContain('confirm a new date');
    expect(d.body).not.toMatch(/by \w+day/);
  });
  it('uses the new date when one is given', () => {
    expect(draftDelayMessage({ ...base, newDate: '2026-12-23' }).body).toContain('by Wednesday 23 December');
  });
  it('copes with no customer name or due date, and a ref with no hash', () => {
    const d = draftDelayMessage({ ...base, customer: null, dueDate: null, orderRef: '637110' });
    expect(d.body.startsWith('Hi there,')).toBe(true);
    expect(d.subject).toContain('#637110');
    expect(d.body).not.toContain('It was due');
  });
  it('picks a reason from the order', () => {
    expect(reasonFor('awaiting_stock', 0)).toBe('stock');
    expect(reasonFor('ready_for_production', 3)).toBe('stock');
    expect(reasonFor('on_hold', 0)).toBe('hold');
    expect(reasonFor('in_production', 0)).toBe('general');
  });
});
