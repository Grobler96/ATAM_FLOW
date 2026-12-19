import { describe, expect, it } from 'vitest';
import { whyStuck } from './whyStuck';

const O = (x: Record<string, unknown> = {}) => ({ order_status: 'awaiting_stock', status_reason: null, is_overdue: false, days_to_due: 10, ...x }) as Parameters<typeof whyStuck>[0];
const L = (x: Record<string, unknown> = {}) => ({ sku: 'A1', colour: 'Black', size: 'M', qty_required: 10, qty_produced: 0, qty_allocated_on_hand: 0, qty_allocated_incoming: 0, qty_shortage: 0, ...x }) as Parameters<typeof whyStuck>[1][number];
const PO = { po_id: 'p1', po_ref: 'AF-PO-1001', origin: 'flow', supplier: 'Prestige', expected_date: '2026-12-23', delivery_status: 'sent' };
const POL = { po_id: 'p1', sku: 'A1', qty_outstanding: 10 };

describe('whyStuck', () => {
  it('says nothing for an order that is not stuck', () => {
    expect(whyStuck(O({ order_status: 'ready_for_production' }), [L()], [], [])).toBeNull();
    expect(whyStuck(O({ order_status: 'in_production' }), [], [], [])).toBeNull();
  });
  it('explains an order on hold with the reason given', () => {
    const s = whyStuck(O({ order_status: 'on_hold', status_reason: 'Customer to confirm artwork' }), [], [], [])!;
    expect(s.title).toMatch(/on hold/); expect(s.points[0]).toContain('Customer to confirm artwork');
  });
  it('says what still needs buying and points to raising a purchase order', () => {
    const s = whyStuck(O(), [L({ qty_shortage: 6 }), L({ sku: 'B2', qty_shortage: 4 })], [], [])!;
    expect(s.points[0]).toMatch(/^10 units across 2 items still need buying: A1 \(Black, M\), B2/);
    expect(s.next).toMatch(/Raise a purchase order/);
  });
  it('names the purchase order the stock is coming on', () => {
    const s = whyStuck(O(), [L({ qty_allocated_incoming: 10 })], [POL], [PO])!;
    expect(s.points[0]).toMatch(/reserved from stock on its way: purchase order AF-PO-1001 from Prestige, due 23 Dec/);
    expect(s.next).toMatch(/Wait for the delivery/);
  });
  it('says so when stock is on its way but no purchase order shows', () => {
    expect(whyStuck(O(), [L({ qty_allocated_incoming: 10 })], [], [])!.points[0]).toMatch(/no purchase order shows/);
  });
  it('explains an order whose stock is all reserved but DecoNetwork still says waiting', () => {
    const s = whyStuck(O(), [L({ qty_allocated_on_hand: 10 })], [], [])!;
    expect(s.points[0]).toMatch(/already reserved from the shelf/); expect(s.points[1]).toMatch(/DecoNetwork still shows/); expect(s.next).toMatch(/Release to production/);
  });
  it('ignores lines that are already made', () => {
    const s = whyStuck(O(), [L({ qty_produced: 10, qty_shortage: 5 })], [], [])!;
    expect(s.points[0]).toMatch(/already reserved/);
  });
  it('adds the DecoNetwork note and how urgent it is', () => {
    const s = whyStuck(O({ status_reason: 'Awaiting PO', days_to_due: 2 }), [L({ qty_shortage: 1 })], [], [])!;
    expect(s.points.some((p) => p.includes('Awaiting PO'))).toBe(true); expect(s.points[s.points.length - 1]).toBe('It is due in 2 days.');
    expect(whyStuck(O({ is_overdue: true }), [L({ qty_shortage: 1 })], [], [])!.points.slice(-1)[0]).toBe('It is already past its due date.');
  });
  it('shortens a long list of items', () => {
    const lines = ['A', 'B', 'C', 'D', 'E', 'F'].map((s) => L({ sku: s, colour: null, size: null, qty_shortage: 1 }));
    expect(whyStuck(O(), lines, [], [])!.points[0]).toContain('and 2 more');
  });
});
