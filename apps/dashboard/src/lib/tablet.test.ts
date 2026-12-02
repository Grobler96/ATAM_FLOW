import { describe, expect, it } from 'vitest';
import { bookInLines, clampQty, findPo, issueText, nameFromEmail, printsArriving, printsMissing, stillToCome } from './tablet';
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
