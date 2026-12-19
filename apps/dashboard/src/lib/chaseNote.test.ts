import { describe, expect, it } from 'vitest';
import { chaseList, draftChase } from './chaseNote';

const po = (p: Record<string, unknown> = {}) => ({ po_id: 'p', po_ref: 'AF-PO-1', supplier: 'Ralawise', expected_date: '2026-12-15T00:00:00Z', delivery_status: 'expected', po_status: 'approved', units_outstanding: 10, is_late: false, days_late: 0, origin: 'flow', ...p }) as never;
const today = new Date('2026-12-19T09:00:00Z');

describe('chaseList', () => {
  it('lists late POs first, most late first, then those due within two days', () => {
    const r = chaseList([po({ po_id: 'a', expected_date: '2026-12-20T00:00:00Z' }), po({ po_id: 'b', is_late: true, days_late: 2 }), po({ po_id: 'c', is_late: true, days_late: 6 }), po({ po_id: 'd', expected_date: '2026-12-30T00:00:00Z' })], today);
    expect(r.map((x) => x.po.po_id)).toEqual(['c', 'b', 'a']);
    expect(r[2].why).toBe('Due in 1 day');
  });
  it('leaves out received, unsent and empty POs', () => {
    expect(chaseList([po({ is_late: true, days_late: 3, delivery_status: 'received' }), po({ is_late: true, days_late: 3, po_status: 'draft' }), po({ is_late: true, days_late: 3, units_outstanding: 0 })], today)).toEqual([]);
  });
});
describe('draftChase', () => {
  it('asks where a late order is and names the PO and units', () => {
    const d = draftChase(chaseList([po({ is_late: true, days_late: 4 })], today)[0]);
    expect(d.subject).toContain('AF-PO-1');
    expect(d.body).toContain('10 units still to arrive');
    expect(d.body).toContain('where it is');
  });
  it('asks for confirmation when it is only due soon', () => {
    expect(draftChase(chaseList([po({ expected_date: '2026-12-19T00:00:00Z' })], today)[0]).body).toContain('on track');
  });
});
