import { describe, expect, it } from 'vitest';
import type { ArtworkStatusRow, OrderLineRow, TpOrderRow } from '../data/types';
import type { BuyingRow } from './buying';
import { dueWords, garmentsOf, nextFor, searchOrder, stepsFor, weeksOf, type BoardOrder, type OrderFacts } from './orderBoard';
import type { PreprodRow } from './preproduction';

const o = (p: Partial<BoardOrder> = {}): BoardOrder => ({ order_status: 'awaiting_stock', decoration_methods: ['embroidery'], units_needed: 10, units_short: 10, status_reason: null, ...p });
const buy = (buying_status: BuyingRow['buying_status'], p: Partial<BuyingRow> = {}): BuyingRow => ({ order_id: 'a', units_needed: 10, units_on_hand: 0, units_on_order: 0, units_to_buy: 10, buying_status, ...p });
const art = (blocking_issues: number, issue_types: string | null = null) => ({ areas: 2, approved: blocking_issues ? 0 : 2, blocking_issues, issue_types }) as ArtworkStatusRow;
const prep = (embroidery: PreprodRow['embroidery'], prints: PreprodRow['prints'] = 'none') => ({ embroidery, prints, stock: 'red', prints_items: 3, prints_done: 1, embroidery_areas: 2, embroidery_approved: 0 }) as PreprodRow;
const f = (p: Partial<OrderFacts> = {}): OrderFacts => ({ scope: 'unclassified', buying: buy('requires_po'), noSupplier: 0, art: art(0), prep: prep('green'), logosToReview: 0, swatchesOut: 0, inPen: false, ...p });
const tp = (tp_status: string, p: Partial<TpOrderRow> = {}) => ({ tp_status, producer_name: 'DPS', movement_code: 'TP-1', expected_return_date: '2027-01-08', is_return_overdue: false, ...p }) as TpOrderRow;
const states = (a: BoardOrder, b: OrderFacts) => stepsFor(a, b).map((s) => s.state).join(' ');

describe('the five steps and the next thing to do', () => {
  it('asks for a supplier before a purchase order', () => {
    expect(nextFor(o(), f({ noSupplier: 2 }))).toMatchObject({ at: 'stock', bucket: 'you', title: 'No supplier linked', sub: '2 items to match', act: 'match' });
    expect(nextFor(o(), f())).toMatchObject({ bucket: 'you', title: 'Stock not ordered', sub: '10 items to buy', act: 'po' });
  });
  it('says what is waiting, and until when', () => {
    expect(nextFor(o(), f({ buying: buy('awaiting'), po: { expected: '2027-01-05', late: false } }))).toMatchObject({ bucket: 'wait', title: 'Waiting for stock', sub: 'Expected Tue 5 Jan', act: 'bookin' });
    expect(nextFor(o(), f({ buying: buy('partial', { units_on_hand: 4 }), po: { expected: '2027-01-05', late: true } })).sub).toBe('4 of 10 in. Late, was due Tue 5 Jan');
    expect(nextFor(o(), f({ buying: buy('awaiting') })).sub).toBe('No delivery date yet');
  });
  it('puts a person\'s job before waiting, and counts the others', () => {
    expect(nextFor(o(), f({ buying: buy('awaiting'), art: art(2, 'not_approved'), prep: prep('amber'), logosToReview: 1 }))).toMatchObject({ at: 'artwork', title: 'Artwork not approved', others: 1 });
    expect(nextFor(o(), f({ art: art(2, 'missing_artwork, not_approved') })).others).toBe(0);   // checked by a person, so the artwork is not holding it up
    expect(nextFor(o(), f({ buying: buy('awaiting'), art: art(2, 'missing_artwork, not_approved'), prep: prep('amber') })).title).toBe('Artwork missing');
  });
  it('asks someone to look when only DecoNetwork says the stock is in', () => {
    const made = o({ order_status: 'ready_for_production', units_short: 0 });
    expect(nextFor(made, f({ shelf: 'check' }))).toMatchObject({ at: 'stock', bucket: 'you', title: 'Check the shelf', act: 'shelf' });
    expect(nextFor(made, f({ shelf: 'found' })).title).not.toBe('Check the shelf');
    expect(stepsFor(made, f({ shelf: 'check' }))[3].state).toBe(stepsFor(made, f({ shelf: 'found' }))[3].state);   // asking does not stop it being made
    expect(nextFor(o({ order_status: 'ready_for_dispatch', decoration_methods: [] }), f({ shelf: 'check' })).act).toBe('shelf');
    expect(nextFor(o({ order_status: 'in_production' }), f({ shelf: 'check' })).title).toBe('Being made');
    expect(nextFor(o(), f({ shelf: 'missing' }))).toMatchObject({ title: 'Stock not ordered', act: 'po' });
    expect(nextFor(o(), f({ shelf: 'missing', buying: buy('awaiting', { units_to_buy: 0, units_on_order: 10 }) })).title).toBe('Waiting for stock');
    expect(nextFor(o(), f({ shelf: 'missing', buying: buy('awaiting', { units_to_buy: 0 }) })).title).toBe('Has it come in?');
  });
  it('spots stock that is here while DecoNetwork says waiting', () => expect(nextFor(o(), f({ buying: buy('received') }))).toMatchObject({ title: 'Stock is here', act: 'release' }));
  it('does not call stock in when there is no buying record and nothing is known', () => {
    expect(stepsFor(o({ units_needed: 0, units_short: 0 }), f({ buying: undefined }))[0].state).toBe('wait');
    expect(stepsFor(o({ units_short: 3 }), f({ buying: undefined }))[0]).toMatchObject({ state: 'you', sub: '3 items to buy' });
  });
  it('is ready to make when its stock and prints are here, and artwork nobody has approved does not stop it', () => {
    const r = o({ order_status: 'ready_for_production' });
    expect(nextFor(r, f())).toMatchObject({ at: 'make', bucket: 'go', title: 'Ready to make', act: 'production' });
    expect(nextFor(r, f({ scope: 'third_party' }))).toMatchObject({ title: 'Ready for a decorator', act: 'send' });
    expect(nextFor(r, f({ art: art(1, 'not_approved'), prep: prep('amber'), logosToReview: 1 }))).toMatchObject({ at: 'make', bucket: 'go', title: 'Ready to make', sub: 'Its artwork is not approved yet', others: 2 });
    expect(nextFor(r, f({ art: art(1, 'missing_artwork'), prep: prep('amber') }))).toMatchObject({ at: 'make', bucket: 'go', others: 2 });
    expect(nextFor(r, f({ art: undefined, prep: prep('amber') }))).toMatchObject({ at: 'make', bucket: 'go' });
    expect(nextFor(r, f({ art: art(1, 'not_approved'), prep: prep('amber', 'red') })).bucket).toBe('you');   // prints that are not made still do
    expect(nextFor(r, f({ art: art(1, 'not_approved'), prep: prep('amber'), swatchesOut: 1 })).at).not.toBe('make');   // and so does a swatch that is out
  });
  it('follows prints and swatches', () => {
    const r = o({ order_status: 'ready_for_production', decoration_methods: ['dtf'] });
    expect(stepsFor(r, f({ prep: prep('none', 'red') }))[2]).toMatchObject({ state: 'you', title: 'Prints not started', sub: '1 of 3 prints done', act: 'prints' });
    expect(stepsFor(r, f({ prep: prep('none', 'amber') }))[2].state).toBe('wait');
    expect(stepsFor(r, f({ prep: prep('amber', 'red'), swatchesOut: 1 }))[2].title).toBe('Prints not started');
    expect(stepsFor(r, f({ prep: prep('amber'), swatchesOut: 1 }))[2]).toMatchObject({ state: 'wait', title: 'Swatch on its way' });
  });
  it('follows the decorator', () => {
    const r = o({ order_status: 'in_production' });
    expect(nextFor(r, f({ tp: tp('at_producer') }))).toMatchObject({ bucket: 'wait', title: 'With DPS', sub: 'Due back Fri 8 Jan' });
    expect(nextFor(r, f({ tp: tp('awaiting_return', { is_return_overdue: true }) })).sub).toBe('Was due back Fri 8 Jan');
    expect(nextFor(o({ order_status: 'ready_for_production' }), f({ tp: tp('packed') }))).toMatchObject({ bucket: 'go', title: 'Ready to go to DPS' });
    expect(nextFor(r, f())).toMatchObject({ title: 'Being made', bucket: 'wait' });
    expect(nextFor(o({ order_status: 'quality_check' }), f())).toMatchObject({ title: 'Quality check', act: 'qc' });
  });
  it('sends what is ready, whatever the earlier records say', () => {
    const r = o({ order_status: 'ready_for_dispatch' }), x = f({ art: art(3, 'not_approved'), prep: prep('amber', 'red') });
    expect(states(r, x)).toBe('done done done done go'); expect(nextFor(r, x)).toMatchObject({ at: 'send', bucket: 'go', act: 'dispatch', others: 0 });
  });
  it('says when it is packed, and when it has gone', () => {
    const r = o({ order_status: 'ready_for_dispatch' }), s = (stage: 'ready' | 'packed' | 'with_courier', shipping_method: string, parcels = 1, parcels_printed = parcels) => f({ sending: { stage, is_collection: false, shipping_method, parcels, parcels_printed } });
    expect(nextFor(r, s('ready', 'DPD Next Working Day Delivery'))).toMatchObject({ title: 'Ready to send', act: 'dispatch' });
    expect(nextFor(r, s('packed', 'Collect From Us', 1, 0))).toMatchObject({ at: 'send', bucket: 'wait', title: 'Packed, waiting for collection', sub: 'Its label is not printed yet', act: 'packed' });
    expect(nextFor(r, s('packed', 'DPD Next Working Day Delivery', 3, 1))).toMatchObject({ title: 'Packed, waiting for the courier', sub: '2 of 3 labels are not printed yet' });
    expect(nextFor(r, s('packed', 'Collated Delivery'))).toMatchObject({ title: 'Packed, waiting to be sent', sub: '' });
    expect(nextFor(r, s('with_courier', 'Collect From Us'))).toMatchObject({ bucket: 'wait', title: 'Gone, the customer has it', sub: 'Mark it as shipped in DecoNetwork' });
    expect(nextFor(o({ order_status: 'on_hold', status_reason: 'Customer rang' }), s('packed', 'Collect From Us')).title).toBe('On hold');
  });
  it('skips what an undecorated order does not need', () => {
    expect(states(o({ decoration_methods: [], order_status: 'ready_for_production' }), f({ art: undefined, prep: null }))).toBe('done skip skip skip go');
    expect(states(o({ decoration_methods: [] }), f({ art: undefined, prep: null }))).toBe('you skip skip skip todo');
  });
  it('puts the pen and a hold before everything else', () => {
    expect(nextFor(o({ order_status: 'on_hold', status_reason: 'Customer checking sizes' }), f())).toMatchObject({ title: 'On hold', sub: 'Customer checking sizes', bucket: 'you' });
    expect(nextFor(o(), f({ inPen: true }))).toMatchObject({ act: 'pen', bucket: 'you' });
  });
});

const l = (p: Partial<OrderLineRow>): OrderLineRow => ({ id: 'x', order_id: 'a', sku: 'S1', product_name: 'Pro polo', garment_type: 'Polos', colour: 'Navy', size: 'M', qty_required: 2, qty_produced: 0, qty_shipped: 0, decoration_methods: [], decoration_placement: null, stitches_per_piece: null, qty_allocated_on_hand: 0, qty_allocated_incoming: 0, qty_shortage: 0, ...p });
describe('garments, search, dates and the calendar', () => {
  const g = garmentsOf([l({ size: 'X Large', qty_shortage: 2 }), l({ size: 'Small', qty_allocated_on_hand: 2 }), l({ size: 'Medium', qty_allocated_incoming: 2 }), l({ product_name: 'Quay hoodie', garment_type: 'Sweatshirts & hoodies', colour: 'Red', qty_required: 20, sku: 'YY101RDL' })], false);
  it('groups by product and colour, biggest first, sizes in order', () => {
    expect(g.map((x) => [x.name, x.qty])).toEqual([['Quay hoodie', 20], ['Pro polo', 6]]); expect(g[0].shape).toBe('hoodie');
    expect(g[1].sizes.map((s) => s.size + ' ' + s.state)).toEqual(['S here', 'M coming', 'XL buy']); expect(garmentsOf([l({ qty_shortage: 2 })], true)[0].sizes[0].state).toBe('here');
  });
  it('adds up the same size, and keeps the worse state', () => expect(garmentsOf([l({ qty_allocated_on_hand: 2 }), l({ qty_shortage: 2 })], false)[0].sizes).toMatchObject([{ qty: 4, state: 'buy' }]));
  it('matches garment words on one garment', () => {
    expect(searchOrder('navy polo', '#700101 Acme', g)).toMatchObject({ hit: true, garment: { name: 'Pro polo' } }); expect(searchOrder('red polo', '#700101 Acme', g).hit).toBe(false);
    expect(searchOrder('acme hoodie', '#700101 Acme', g).garment?.name).toBe('Quay hoodie'); expect(searchOrder('700101', '#700101 Acme', g)).toEqual({ hit: true, garment: null }); expect(searchOrder('yy101', '#700101 Acme', g).hit).toBe(true);
  });
  it('words the due date', () => {
    const d = (days_to_due: number | null, is_overdue = false) => dueWords({ due_date: '2027-01-08T00:00:00Z', days_to_due, is_overdue });
    expect([d(-1, true), d(-5, true), d(0), d(1), d(9), d(null)]).toEqual(['1 day late', '5 days late', 'Due today', 'Due tomorrow', 'Due Fri 8 Jan', 'No due date']);
  });
  it('lays out whole weeks, with late orders under today', () => {
    const r = (id: string, due_date: string | null) => ({ id, due_date }), w = weeksOf([r('late', '2026-12-18'), r('a', '2027-01-08T00:00:00+00:00'), r('none', null)], new Date(2026, 11, 23, 9));
    expect(w.weeks.map((x) => [x.label, x.count])).toEqual([['This week', 1], ['Next week', 0], ['Week of 4 Jan', 1]]); expect(w.weeks[0].days.map((x) => x.rows.length)).toEqual([0, 0, 1, 0, 0]); expect(w.undated).toHaveLength(1);
    expect(weeksOf([r('sat', '2026-12-26')], new Date(2026, 11, 23)).weeks[0].days).toHaveLength(7);
    const far = weeksOf([r('far', '2027-12-01')], new Date(2026, 11, 23), 4); expect(far.weeks).toHaveLength(4); expect(far.later).toHaveLength(1);
    expect(weeksOf([], new Date(2026, 11, 27)).weeks[0].days[0].iso).toBe('2026-12-21');   // Sunday belongs to the week that began on Monday
  });
});
