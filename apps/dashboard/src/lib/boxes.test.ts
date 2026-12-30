import { describe, expect, it } from 'vitest';
import type { OrderLineRow } from '../data/types';
import { allIn, boxGap, boxLines, boxList, boxTiles, fewer, share, step, type Boxed, type DeliveryFacts } from './boxes';
import { deliveryNoteHtml, isHhGlobal, noteRows, type NoteOrder } from './deliveryNote';
import { parcelLabelHtml, type ParcelRow } from './dispatch';

const line = (id: string, o: Partial<OrderLineRow> = {}): OrderLineRow => ({ id, order_id: 'o', sku: 'COAT-L', product_name: 'Winter coat', colour: 'Navy', size: 'L', qty_required: 10, qty_produced: 0, qty_shipped: 0, decoration_methods: [], decoration_placement: null, stitches_per_piece: null, deco_line_id: 'd' + id, qty_allocated_on_hand: 0, qty_allocated_incoming: 0, qty_shortage: 0, ...o });
const polo = (id: string, o: Partial<OrderLineRow> = {}) => line(id, { sku: 'POLO-M', product_name: 'Polo', size: 'M', qty_required: 2, ...o });
const parcel = (n: number, of: number, o: Partial<ParcelRow> = {}): ParcelRow => ({ id: 'p' + n, order_id: 'o', order_ref: '#1', customer_name: 'Acme', due_date: null, parcel_no: n, parcels_total: of, label_code: `DSP-1-${n}of${of}`, kind: 'courier', weight_kg: null, carrier: null, service: null, tracking_ref: null, status: 'packed', note: null, override_reason: null, packed_by: 'x', packed_at: '', print_count: 0, last_printed_at: null, last_printed_by: null, handed_by: null, handed_at: null, cancelled_at: null, cancel_reason: null, ship_to: 'Sam\nAcme\nLeeds', shipping_method: 'DPD', customer_po: null, ship_country: null, contents: null, ...o });
const order: NoteOrder = { order_ref: '#1', customer_name: 'Acme', store_name: 'Atam Workwear', order_date: '2026-12-10T10:00:00Z', due_date: '2026-12-21T10:00:00Z', customer_po: null, shipping_method: 'DPD' };
const item = (id: string, qty: number, name = 'Winter coat') => ({ line: id, sku: 'S', name, colour: 'Navy', size: 'L', qty });

describe('what goes in each box', () => {
  it('splits ten coats five and five', () => {
    const [t] = boxTiles([line('a')], null); let b: Boxed = {}; expect(boxGap([t], b, 2, 10)).toBe('10 items still need a box');
    b = share(b, t, 2); expect(b[t.key]).toEqual([5, 5]); expect(boxGap([t], b, 2, 10)).toBeNull(); expect(boxLines([t], b, 2)).toEqual([[{ line: 'a', qty: 5 }], [{ line: 'a', qty: 5 }]]);
    expect(step(b, t, 2, 0, 1)).toBe(b); b = step(b, t, 2, 0, -1); expect(boxGap([t], b, 2, 10)).toBe('1 item still needs a box'); b = step(b, t, 2, 1, 1); expect(b[t.key]).toEqual([4, 6]);
  });
  it('says which box is empty, and gives items back when a box is taken away', () => {
    const ts = boxTiles([line('a'), polo('b')], null); let b: Boxed = {}; for (const t of ts) b = allIn(b, t, 3, t.name === 'Polo' ? 2 : 0);
    expect(boxGap(ts, b, 3, 12)).toBe('Box 2 is empty'); expect(boxGap(ts, fewer(b, 2), 2, 12)).toBe('2 items still need a box');
  });
  it('lets part of an order go, but no more than can', () => {
    const [t] = boxTiles([line('a')], null); expect(boxGap([t], { [t.key]: [4] }, 1, 4)).toBeNull(); expect(boxGap([t], { [t.key]: [6] }, 1, 4)).toBe('Take out 2. Only 4 can go now'); expect(share({}, t, 1)[t.key]).toEqual([10]);
  });
  it('keeps two people’s polos apart, and joins lines that are the same', () => {
    const facts: DeliveryFacts = { lines: { da: { title: 'P1 Polo', note: 'Uniform For: Izzy' }, db: { title: 'P1 Polo', note: 'Uniform For: Paul' }, dc: { title: 'P1 Polo', note: 'Uniform For: Paul' } } }, ls = [polo('a'), polo('b'), polo('c')];
    const ts = boxTiles(ls, facts); expect(ts.map((t) => [t.who, t.qty])).toEqual([['Uniform For: Izzy', 2], ['Uniform For: Paul', 4]]); expect(boxTiles(ls, null).map((t) => t.qty)).toEqual([6]);
    expect(boxLines(ts, { [ts[0].key]: [2, 0], [ts[1].key]: [1, 3] }, 2)).toEqual([[{ line: 'a', qty: 2 }, { line: 'b', qty: 1 }], [{ line: 'b', qty: 1 }, { line: 'c', qty: 2 }]]);
  });
  it('lists a box with the same item once', () => expect(boxList([item('a', 1, 'Polo'), item('b', 2, 'Polo'), item('c', 5)])).toEqual([{ qty: 5, text: 'Winter coat, Navy, L' }, { qty: 3, text: 'Polo, Navy, L' }]));
});

describe('the label and the delivery note', () => {
  it('puts what is in the box on its label, and leaves old labels as they were', async () => {
    const h = await parcelLabelHtml(parcel(1, 2, { contents: [item('a', 5, 'Coat <b>')] }), 'thermal'); expect(h).toContain('Box 1 of 2'); expect(h).toContain('In this box: 5 items'); expect(h).toContain('Coat &lt;b&gt;'); expect(await parcelLabelHtml(parcel(1, 1), 'thermal')).not.toContain('In this box');
    const many = await parcelLabelHtml(parcel(1, 1, { contents: Array.from({ length: 14 }, (_, i) => item('l' + i, 1, 'Item ' + i)) }), 'thermal'); expect(many).toContain('In this box: 14 items'); expect(many).toContain('<span>6</span>more. See the delivery note');
  });
  it('says which boxes each line is in', () => {
    const ps = [parcel(1, 2, { contents: [item('a', 5)] }), parcel(2, 2, { contents: [item('a', 5), item('b', 2, 'Polo')] })], rows = noteRows([line('a'), polo('b')], ps, { lines: { da: { title: 'WC1 Acme - Winter coat', note: 'Uniform For: Sam' } } });
    expect(rows.map((r) => [r.product, r.qty, r.box, r.notes])).toEqual([['Polo', 2, 'Box 2', ''], ['WC1 Acme - Winter coat', 10, 'Box 1: 5\nBox 2: 5', 'Uniform For: Sam']]);
    expect(noteRows([line('a')], [parcel(1, 1)], null)).toMatchObject([{ qty: 10, box: '' }]);
  });
  it('says when only part of the order is in the delivery', () => { const h = deliveryNoteHtml(order, [line('a')], [parcel(1, 1, { contents: [item('a', 4)] })], null); expect(h).toContain('4 items in 1 box'); expect(h).toContain('This delivery is 4 of the 10 items on the order.'); });
  it('hides an empty PO, always has a delivery address, and escapes what people typed', () => {
    const f: DeliveryFacts = { job: '<i>Job</i>', billing: { name: 'Pat', company: 'Bill Co', phone: '01' } }, h = deliveryNoteHtml(order, [line('a')], [parcel(1, 1, { ship_to: null })], f);
    expect(h).not.toContain('PO number'); expect(h).toContain('&lt;i&gt;Job&lt;/i&gt;'); expect(h.split('Bill Co')).toHaveLength(3); expect(deliveryNoteHtml({ ...order, customer_po: 'PO-7' }, [], [], f)).toContain('PO-7');
    expect(deliveryNoteHtml(order, [line('a')], [parcel(1, 1)], null)).not.toContain('Billing address');
  });
  it('is the atam note for every store', () => {
    for (const seller of [{ store: 'Johnstones Decorating Centre', domain: 'jdc.cpiworkwear.co.uk', company: 'CPI Corporate Solutions' }, { store: 'CPI - PPG Promo Gift Portal', domain: 'opppg.cpi.co.uk' }, { store: 'Bill Plant Shop', domain: 'billplantshop.co.uk' }, null]) {
      const h = deliveryNoteHtml(order, [line('a')], [parcel(1, 1)], { seller, billing: { company: 'Bill Co' } }); expect(h).toContain('alt="atam Workwear"'); expect(h).toContain('CPI Trading As Atam Workwear'); expect(h).toContain('atamworkwear.co.uk'); expect(h).toContain('Billing address'); expect(h).not.toMatch(/CPI Corporate|cpiworkwear|billplantshop/);
    }
    expect(isHhGlobal('Atam Workwear', 'atamworkwear.co.uk', 'HHH Builders', 'Acme')).toBe(false);
  });
  it('has nothing of ours and no billing address for HH Global, whichever store it came from', () => {
    const own = { store: 'CPI Corporate Solutions', domain: 'hhg.cpiworkwear.co.uk', company: 'CPI Corporate Solutions', street: '1 First Avenue' }, main = { store: 'Atam Workwear', domain: 'atamworkwear.co.uk', company: 'CPI ta Atam Workwear', street: '1 First Avenue' }, addr = { name: 'Pat Payer', street: '9 Bill Street', phone: '01977 000000' };
    for (const [customer_name, seller, billing] of [['Dev', own, addr], ['HH Associates Ltd', main, addr], ['Dev', main, { ...addr, company: 'HH Associates Ltd' }], ['Dev', main, { ...addr, email: 'dev@hhglobal.com' }], ['HH Global', null, addr]] as const) {
      const h = deliveryNoteHtml({ ...order, customer_name }, [line('a')], [parcel(1, 1)], { seller, billing }); expect(h).not.toMatch(/atam|CPI|First Avenue|<img|Billing|Pat Payer|Bill Street|01977|hhglobal/i); expect(h).toContain('Delivery address'); expect(h).toContain('Leeds');
      expect(deliveryNoteHtml({ ...order, customer_name }, [line('a')], [parcel(1, 1, { ship_to: null })], { seller, billing })).toContain('No address: check the order');
    }
  });
});
