import { describe as suite, expect, it } from 'vitest';
import type { BuyLineRow, PoLineRow, PoRow } from '../data/types';
import { basketView, countingOrder, dayColumns, describe, isDecoration, readBaskets, readDeliveries, stillComing, stockBySku, toCheck, trimLines } from './deliveries';

const po = (id: string, x: Partial<PoRow> = {}) => ({ po_id: id, po_ref: id, origin: 'deconetwork', po_status: null, delivery_status: 'expected', supplier: 'RALAWISE', supplier_ref_id: 's1', expected_date: '2026-12-18', actual_delivery: null, units_ordered: 10, units_received: 0, units_outstanding: 10, is_late: true, days_late: 5, ...x }) as PoRow;
const line = (poId: string, sku: string, qty: number, x: Partial<PoLineRow> = {}) => ({ id: `${poId}-${sku}`, po_id: poId, line_no: 1, sku, product_name: 'Polo', colour: null, size: null, qty_expected: qty, qty_received: 0, qty_outstanding: qty, ...x }) as PoLineRow;
const need = (id: string, order: string, sku: string, qty: number, x: Partial<BuyLineRow> = {}) => ({ order_line_id: id, order_id: order, order_ref: '#' + order, sku, product_name: 'Polo', colour: 'Navy', size: 'M', qty_needed: qty, supplier_id: 's1', supplier: 'Ralawise', unit_cost: 2, ...x }) as BuyLineRow;
const stock = stockBySku([{ sku: 'A', product_name: 'Polo', garment_type: null, colour: 'Navy', size: 'Medium' }, { sku: 'A-OLD', product_name: 'POLO ', garment_type: null, colour: 'navy', size: 'M' }]);
const read = (pos: PoRow[], lines: PoLineRow[] = [], x: { chased?: string[]; lastNews?: string | null } = {}) => readDeliveries({ pos, lines, stock, suppliers: [{ id: 's1', name: 'Ralawise' }], chased: new Set(x.chased), lastNews: x.lastNews === undefined ? '2026-12-14T18:50:00Z' : x.lastNews });
const now = new Date(2026, 11, 23, 12);

suite('deliveries', () => {
  it('says which late ones may already be here', () => {
    const ds = read([po('old', { expected_date: '2026-12-10' }), po('new'), po('ch', { expected_date: '2026-12-16' }), po('due', { expected_date: '2027-01-04', is_late: false })], [], { chased: ['ch'] });
    expect(ds.map((d) => [d.po.po_id, d.state])).toEqual([['old', 'late'], ['ch', 'chased'], ['new', 'maybe'], ['due', 'due']]);
    expect(read([po('new')], [], { lastNews: '2026-12-23T08:00:00Z' })[0].state).toBe('late');
    expect(read([po('new')], [], { lastNews: null })[0].state).toBe('late');
  });
  it('shows one that has been booked in as here, and leaves out cancelled and unsent ones', () => {
    expect(read([po('in', { delivery_status: 'received', units_outstanding: 0, units_received: 10, actual_delivery: '2026-12-23' })])[0].state).toBe('here');
    expect(read([po('x', { delivery_status: 'cancelled' }), po('d', { origin: 'atam_flow', po_status: 'draft' })])).toHaveLength(0);
    expect(stillComing(po('f', { origin: 'atam_flow', po_status: 'approved', delivery_status: 'draft' }))).toBe(true);
  });
  it('uses the supplier card name and gets colour and size from the stock list', () => {
    const [d] = read([po('a')], [line('a', 'A', 4), line('a', 'A-OLD', 6)]);
    expect(d.supplier).toBe('Ralawise'); expect(d.items).toHaveLength(1); expect(d.items[0]).toMatchObject({ qty: 10, colour: 'Navy' });
    expect(describe({ sku: 'A', product_name: null, colour: null, size: null }, stock).size).toBe('M');
    expect(isDecoration('EMB')).toBe(true); expect(isDecoration('EMB-CAP')).toBe(false);
  });
  it('asks about the newest first, and not again once answered', () => {
    const ds = read([po('a', { expected_date: '2026-12-15' }), po('b'), po('c', { units_outstanding: 50 })]);
    expect(toCheck(ds, new Set()).map((d) => d.po.po_id)).toEqual(['c', 'b', 'a']); expect(toCheck(ds, new Set(['c'])).map((d) => d.po.po_id)).toEqual(['b', 'a']);
  });
  it('puts old days together and always has a column for today', () => {
    const ds = read(Array.from({ length: 12 }, (_, i) => po('p' + i, { expected_date: `2026-12-${String(i + 1).padStart(2, '0')}` })));
    const c = dayColumns(ds, '2026-12-10T10:00:00Z', now);
    expect(c[0]).toMatchObject({ kind: 'before', more: 4 }); expect(c[c.length - 1].kind).toBe('today'); expect(c.filter((x) => x.quiet)).toHaveLength(3); expect(c.reduce((t, x) => t + x.deliveries.length + x.more, 0)).toBe(12);
  });
  it('lists the latest one due first when counting in, then what is next', () => {
    expect(countingOrder([po('none', { expected_date: null }), po('next', { expected_date: '2027-01-04' }), po('old', { expected_date: '2026-12-01' }), po('new')], now).map((p) => p.po_id)).toEqual(['new', 'old', 'next', 'none']);
  });
});

suite('what to buy', () => {
  const buy = [need('l1', 'o1', 'A', 6), need('l2', 'o2', 'A', 6), need('l3', 'o1', 'B', 5, { size: 'L' }), need('l4', 'o3', 'C', 1, { supplier: null, supplier_id: null })];
  it('leaves out what is already on a delivery, up to what is needed', () => {
    const [b, none] = readBaskets(buy, [line('p', 'A', 8), line('p', 'B', 99)], stock);
    expect(b.exact).toEqual({ A: 8, B: 5 }); expect(none.name).toBe('No supplier yet');
    expect(basketView(b, stock, { putBack: false, dropTwins: false })).toMatchObject({ qty: 4, cost: 8, leaveOut: { A: 8, B: 5 } });
    expect(basketView(b, stock, { putBack: true, dropTwins: false })).toMatchObject({ qty: 17, leaveOut: {} });
  });
  it('points out the same thing under another code, but does not take it off by itself', () => {
    const [b] = readBaskets(buy, [line('p', 'A-OLD', 5)], stock);
    expect(b.exactUnits).toBe(0); expect(b.twins).toMatchObject([{ sku: 'A', code: 'A-OLD', need: 12, coming: 5, take: 5 }]);
    expect(basketView(b, stock, { putBack: false, dropTwins: false }).qty).toBe(17); expect(basketView(b, stock, { putBack: false, dropTwins: true }).qty).toBe(12);
  });
  it('gives a delivery to the orders due first, so the later ones are what gets bought', () => {
    const due = (id: string) => (id === 'o1' ? '2026-12-01' : '2026-12-20');
    expect(trimLines(buy.slice(0, 2), { A: 8 }, due).map((l) => [l.order_id, l.qty_needed])).toEqual([['o2', 4]]); expect(trimLines(buy, {})).toEqual(buy);
  });
});
