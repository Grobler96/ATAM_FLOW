import { describe, expect, it } from 'vitest';
import { answerFor, compareBays, firstLeft, nextStop, pickedOrders, pickOrders, readBay, tally, toSend, type PickedRow, type PickRow } from './picking';
import { labelLines } from './warehouse';

const row = (o: Partial<PickRow>): PickRow => ({ order_id: 'a', order_ref: '#100', customer_name: 'Acme', due_date: '2027-01-09', scope: 'in_house', decoration_methods: ['embroidery'], kind: 'waiting', sku: 'S1', product_name: 'Polo Shirt', garment_type: 'Polos', colour: 'Black', size: 'Large', qty: 2, should_be: 9, bay: null, order_units: 12, ...o });
const done = (o: Partial<PickedRow>): PickedRow => ({ order_id: 'a', order_ref: '#100', customer_name: 'Acme', due_date: null, scope: null, decoration_methods: [], kind: 'waiting', picked: 3, missing: 0, to_come: 0, picked_at: '', can_undo: true, items: [], ...o });

describe('bays', () => {
  it('reads racking, shelf and spot, and nothing else', () => { expect(readBay('b-a-12')).toEqual({ rack: 'B', shelf: 'A', spot: 12 }); for (const b of ['A1', 'A-A-0', 'A-A-100', '', null]) expect(readBay(b)).toBeNull(); });
  it('walks the racking in order, with no bay last', () => { expect(['B-A-1', null, 'A-A-10', 'A-B-1', 'A-A-9'].sort(compareBays)).toEqual(['A-A-9', 'A-A-10', 'A-B-1', 'B-A-1', null]); });
});
describe('orders to pick', () => {
  const l = pickOrders([row({}), row({ sku: 'S2', size: 'Medium', bay: 'C-A-2', qty: 3 }), row({ sku: 'S3', bay: 'somewhere' }), row({ order_id: 'b', order_ref: '#099', due_date: '2027-01-04', order_units: 2 })]);
  it('puts the soonest first, items in bay order, and says how many are still to come', () => { expect(l.map((o) => o.ref)).toEqual(['099', '100']); expect(l[1].items.map((i) => i.sku)).toEqual(['S2', 'S1', 'S3']); expect([l[1].n, l[1].rest, l[0].rest]).toEqual([7, 5, 0]); expect(l[1].items[0]).toMatchObject({ size: 'M', shape: 'polo' }); expect(l[1].items[2].bay).toBeNull(); });
  it('counts only answers to the number being asked for now', () => {
    const a = { S2: { asked: 3, picked: 1 }, S1: { asked: 5, picked: 5 } }; expect(answerFor(a, l[1].items[0])).toBe(1); expect(firstLeft(l[1], a)?.sku).toBe('S1'); expect(tally(l[1], a)).toEqual({ done: 1, got: 1, missing: 2 });
    expect(toSend(l[1], a)[0]).toEqual({ sku: 'S2', asked: 3, picked: 1 }); });
  it('says where it goes next', () => { expect([nextStop(row({})), nextStop(row({ decoration_methods: ['embroidery', 'dtf'] })), nextStop(row({ decoration_methods: [] })), nextStop(row({ scope: 'third_party' })), nextStop(row({ decoration_methods: ['screen_print'] }))]).toEqual(['Embroidery', 'Embroidery, then DTF press', 'Packing', 'Sending to the decorator', 'Screen print']); });
  it('sorts what has been picked, and leaves out an order with more to pick', () => { const p = pickedOrders([done({}), done({ order_id: 'c', to_come: 4 }), done({ order_id: 'd' }), done({ order_id: 'e', picked: 0, missing: 2, to_come: 2 })], l); expect([p.half, p.full, p.none].map((x) => x.map((r) => r.order_id))).toEqual([['c'], ['d'], ['e']]); });
});
describe('the label', () => {
  const p = { customer: 'Acme', due_date: '2027-01-09', total_units: 12, methods: ['embroidery'], picked: 3, to_come: 9, lines: [{ product: 'Polo', colour: 'Black', size: 'L', picked: 3, short: 0 }, { product: 'Cap', colour: 'Red', size: '', picked: 0, short: 1 }] };
  it('says what is here and what is to come, and lists only what was picked', () => { expect(labelLines('pick', p)).toEqual([['Customer', 'Acme'], ['Due', '2027-01-09'], ['Here', '3 of 12'], ['To come', 9], ['Decoration', 'embroidery'], ['Picked', '3 × Polo Black L']]); });
  it('is the plain pick list when nothing has been picked', () => { expect(labelLines('pick', { total_units: 2, lines: [{ sku: 'S', qty: 2, colour: 'Red' }] }).slice(-1)[0]).toEqual(['S', '2 × Red']); });
});
