import { describe, expect, it } from 'vitest';
import { bookInLines, clampQty, findPo, issueText, latestOrderLabels, nameFromEmail, orderLabelState, printsArriving, printsMissing, stillToCome, ukDate } from './tablet';
import type { LabelRow } from '../data/types';
import type { DtfItemRow } from './preproduction';

const item = (id: string, qty: number, got = 0): DtfItemRow => ({ id, qty, qty_received: got } as DtfItemRow);

describe('tablet helpers', () => {
  it('turns an email into a name', () => {
    expect(nameFromEmail('daniel.spooner@atam.example')).toBe('Daniel Spooner');
    expect(nameFromEmail('sam_jones+x@a.b')).toBe('Sam Jones X');
    expect(nameFromEmail(null)).toBe('');
  });
  it('counts what is still to come', () => {
    expect(stillToCome(item('a', 5, 3))).toBe(2);
    expect(stillToCome(item('a', 5, 9))).toBe(0);
    expect(stillToCome({ qty: 4 } as DtfItemRow)).toBe(4);
  });
  it('keeps typed quantities in range', () => {
    expect(clampQty('3', 5)).toBe(3); expect(clampQty('9', 5)).toBe(5); expect(clampQty('-2', 5)).toBe(0); expect(clampQty('', 5)).toBe(0); expect(clampQty('x', 5)).toBe(0); expect(clampQty('2.9', 5)).toBe(2);
  });
  it('defaults every open print to all of what is left, and skips finished ones', () => {
    const items = [item('a', 5, 3), item('b', 4, 4), item('c', 2)];
    expect(bookInLines(items, {})).toEqual([{ item_id: 'a', qty: 2 }, { item_id: 'c', qty: 2 }]);
    const l = bookInLines(items, { a: '1', c: '0' });
    expect(l).toEqual([{ item_id: 'a', qty: 1 }, { item_id: 'c', qty: 0 }]);
    expect(printsArriving(l)).toBe(1); expect(printsMissing(items, l)).toBe(3);
  });
  it('writes the reported issue', () => {
    expect(issueText('Picking error', ' sent size M ')).toBe('Picking error: sent size M');
    expect(issueText('Damaged', '')).toBe('Damaged'); expect(issueText('', '')).toBe(''); expect(issueText('Other', 'x'.repeat(600)).length).toBe(500);
  });
  it('finds a PO from what was typed', () => {
    const pos = [{ po_ref: 'PO-1001' }, { po_ref: 'PO-1002' }, { po_ref: 'PO-2001' }];
    expect(findPo(pos, 'po1002')?.po_ref).toBe('PO-1002'); expect(findPo(pos, ' po-2001 ')?.po_ref).toBe('PO-2001');
    expect(findPo(pos, '2001')?.po_ref).toBe('PO-2001'); expect(findPo(pos, '100')).toBeNull(); expect(findPo(pos, '')).toBeNull(); expect(findPo(pos, 'zzz')).toBeNull();
  });
});

describe('goods in: dates and label state', () => {
  const lbl = (o: Partial<LabelRow>): LabelRow => ({ id: 'x', label_code: 'L', label_type: 'order', order_ref: '#1', bin_code: null, print_status: 'queued', print_count: 0, printed_by: null, printed_at: null, created_at: '2026-12-01T00:00:00Z', version: 1, qr_payload: null, payload: null, ref: null, order_id: null, bin_id: null, updated_at: '2026-12-01T00:00:00Z', ...o } as LabelRow);
  it('writes dates the English way and leaves other text alone', () => {
    expect(ukDate('2026-12-04')).toBe('04/12/2026');
    expect(ukDate('2026-12-04T09:30:00Z')).toBe('04/12/2026');
    expect(ukDate('Next day')).toBe('Next day');
    expect(ukDate(12)).toBe('12');
    expect(ukDate(null)).toBe('');
  });
  it('says whether an order label has been made and printed', () => {
    expect(orderLabelState([], '#1')).toMatchObject({ printed: false, text: 'No label made yet' });
    expect(orderLabelState([lbl({})], '#1')).toMatchObject({ printed: false, text: 'Label made, not printed' });
    expect(orderLabelState([lbl({ print_count: 1, printed_at: '2026-12-03T10:00:00Z' })], '#1')).toMatchObject({ printed: true, text: 'Label printed · 03/12/2026' });
    expect(orderLabelState([lbl({ print_count: 2, printed_at: '2026-12-03T10:00:00Z' })], '#1').text).toBe('Label printed ×2 · 03/12/2026');
  });
  it('only looks at order labels for that order', () => {
    expect(orderLabelState([lbl({ order_ref: '#2', print_count: 1 }), lbl({ label_type: 'bin', print_count: 1 })], '#1').printed).toBe(false);
  });
  it('picks the newest order label for each sales order, ignoring other label types and orders', () => {
    const got = latestOrderLabels([lbl({ label_code: 'A1', order_ref: '#1', version: 1 }), lbl({ label_code: 'A2', order_ref: '#1', version: 2 }), lbl({ label_code: 'B1', order_ref: '#2', version: 1 }), lbl({ label_code: 'C1', order_ref: '#3', version: 1 }), lbl({ label_code: 'P1', order_ref: '#1', label_type: 'pick', version: 9 })], ['#1', '#2']);
    expect(got.map((l) => l.label_code).sort()).toEqual(['A2', 'B1']);
    expect(latestOrderLabels([], ['#1'])).toEqual([]);
  });
});
