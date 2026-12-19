import { describe, expect, it } from 'vitest';
import { wallStats } from './wall';
import type { OrderRow, QueueRow } from '../data/types';

const o = (p: Partial<OrderRow>) => ({ id: 'x', order_status: 'awaiting_stock', is_overdue: false, is_due_today: false, ...p } as OrderRow);
const q = (p: Partial<QueueRow>) => ({ status: 'pending', is_late: false, blocked_reason: null, order_ref: '#1', method_code: 'EMB', operator_name: null, machine_code: null, ...p } as QueueRow);

describe('wallStats', () => {
  it('counts open orders by state and ignores dispatched ones', () => {
    const s = wallStats([o({}), o({ order_status: 'dispatched', is_overdue: true }), o({ is_overdue: true }), o({ order_status: 'ready_for_production', is_due_today: true }), o({ order_status: 'quality_check' }), o({ order_status: 'ready_for_dispatch' })], []);
    expect([s.overdue, s.dueToday, s.awaitingStock, s.readyToMake, s.inProduction, s.readyToSend]).toEqual([1, 1, 2, 1, 1, 1]);
  });
  it('does not count an overdue order twice as due today', () => {
    expect(wallStats([o({ is_overdue: true, is_due_today: true })], []).dueToday).toBe(0);
  });
  it('lists running jobs with who is on them, and counts late and stuck jobs', () => {
    const s = wallStats([], [q({ status: 'in_progress', operator_name: 'Gill', machine_code: 'M1' }), q({ is_late: true }), q({ blocked_reason: 'waiting for stock' }), q({ status: 'done', is_late: true })]);
    expect(s.running).toEqual([{ who: 'Gill', job: '#1 EMB', machine: 'M1' }]);
    expect(s.late).toBe(1);
    expect(s.stuckJobs).toBe(1);
  });
});
