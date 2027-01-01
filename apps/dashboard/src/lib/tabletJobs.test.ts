import { describe, expect, it } from 'vitest';
import { spot } from './designs';
import { jobLine, tabletJobs, type JobRows } from './tabletJobs';
import type { OrderLineRow, QueueRow } from '../data/types';
import type { ArtworkFileRow } from './proofs';
import type { DtfItemRow } from './preproduction';
import type { WorksheetDesignRow } from './worksheetDesigns';

const q = (o: Partial<QueueRow>) => ({ step_id: 's' + (o.order_id ?? '1') + (o.method_code ?? ''), order_id: '1', order_ref: '#1', customer_name: 'Acme', due_date: '2027-01-05', order_status: 'ready_for_production', method_code: 'embroidery', status: 'ready', units: 5, blocked_reason: null, ...o }) as QueueRow;
const l = (o: Partial<OrderLineRow>) => ({ id: 'l' + (o.size ?? 'M') + (o.deco_line_id ?? 'A'), order_id: '1', sku: 'X', product_name: 'Polo shirt', colour: 'Navy', size: 'M', qty_required: 5, qty_produced: 0, qty_shipped: 0, decoration_methods: ['embroidery'], decoration_placement: 'Left Chest', stitches_per_piece: null, deco_line_id: 'A', qty_allocated_on_hand: 0, qty_allocated_incoming: 0, qty_shortage: 0, ...o }) as OrderLineRow;
const f = (o: Partial<ArtworkFileRow>) => ({ id: 'f1', order_id: '1', order_ref: '#1', deco_line_id: 'A', area: 'Left Chest', process: 'embroidery', version: 1, is_current: true, storage_status: 'stored', storage_path: 'drive/1/A/abc-order-1-A-Front-Left_Chest-EMB.dst', width_mm: 90, height_mm: 30.6, stitch_count: 8425, placement: null, content_hash: 'h1', ...o }) as ArtworkFileRow;
const w = (o: Partial<WorksheetDesignRow>) => ({ id: 'w', order_id: '1', order_ref: '#1', deco_line_id: 'A', process: 'embroidery', location: 'Left Chest', width_mm: 91, height_mm: 31, top_mm: null, left_mm: null, stitch_count: null, thread_colours: [{ brand: 'Madeira Classic 40', code: '1037' }, { brand: 'Default', code: '13', name: 'White' }], image_colours: [], ...o }) as WorksheetDesignRow;
const d = (o: Partial<DtfItemRow>) => ({ id: 'i1', order_id: '1', order_ref: '#1', deco_line_id: 'A', area: 'Back', qty: 5, status: 'required', artwork_id: 'f1', thumbnail_url: null, qty_received: 0, batch_status: null, ...o }) as DtfItemRow;
const rows = (o: Partial<JobRows>): JobRows => ({ queue: [q({})], lines: [l({})], files: [f({})], sheet: [], dtf: [], ...o });

describe('embroidery jobs on the tablet', () => {
  it('is ready when the garments and the stitch file are here, with the sheet’s size and threads in order', () => {
    const [j] = tabletJobs('embroidery', rows({ sheet: [w({})] })), p = j.places[0];
    expect([j.state, j.ref, j.why]).toEqual(['ready', '1', []]); expect([p.size, p.stitches, p.held, p.position, p.file]).toEqual(['9.1 × 3.1 cm', 8425, true, null, 'order-1-A-Front-Left_Chest-EMB.dst']);
    expect(p.threads.map((t) => t.code)).toEqual(['1037', '13']); expect(p.offBrand).toEqual(['Default White 13']); expect(jobLine(j)).toBe('5 × Polo shirt, Navy. Left chest.');
  });
  it('says why a job cannot be made yet', () => {
    const why = (o: Partial<JobRows>) => tabletJobs('embroidery', rows(o))[0].why;
    expect(why({ queue: [q({ status: 'blocked', blocked_reason: 'awaiting stock (DecoNetwork status)' })] })).toEqual(['The garments are not here yet.']);
    expect(why({ queue: [q({ status: 'blocked', blocked_reason: 'awaiting purchase order (DecoNetwork status)' })] })).toEqual(['The order is waiting for a purchase order.']);
    expect(why({ files: [] })).toEqual(['Flow has no stitch file for it.']); expect(why({ files: [f({ storage_path: 'a/logo.emb' })] })).toEqual(['Flow has no stitch file for it.']);
    expect(why({ queue: [q({ order_status: 'on_hold' })] })).toEqual(['The order is on hold.']); expect(why({ queue: [q({ status: 'pending' })] })).toEqual(['It is waiting for an earlier step.']);
  });
  it('joins the same logo across garments, and keeps different threads apart', () => {
    const two = { lines: [l({}), l({ deco_line_id: 'B', colour: 'Red', qty_required: 2 })], files: [f({}), f({ id: 'f2', deco_line_id: 'B' })] };
    const [j] = tabletJobs('embroidery', rows(two)); expect(j.places.length).toBe(1); expect([j.places[0].n, j.places[0].garments.length]).toEqual([7, 2]);
    expect(tabletJobs('embroidery', rows({ ...two, sheet: [w({}), w({ id: 'w2', deco_line_id: 'B', thread_colours: [{ brand: 'Madeira Classic 40', code: '1000' }] })] }))[0].places.length).toBe(2);
  });
  it('does not give the threads of one logo to another on the same garment', () => {
    const [j] = tabletJobs('embroidery', rows({ files: [f({}), f({ id: 'f2', area: 'Back', content_hash: 'h2' })], sheet: [w({})] })); expect(j.places.map((p) => [p.area, p.threads.length])).toEqual([['Back', 0], ['Left chest', 2]]);
  });
  it('reads a design the sheet lists twice, and warns when the stitch file is a different size from the sheet', () => {
    const one = (o: Partial<WorksheetDesignRow>[]) => tabletJobs('embroidery', rows({ sheet: o.map((x) => w(x)) }))[0].places[0];
    expect(one([{}, { id: 'w2', location: 'Left chest' }]).threads.length).toBe(2); expect(one([{}, { id: 'w2', thread_colours: [] }]).threads.length).toBe(0);
    expect(one([{}]).odd).toBe(null); expect(one([{ width_mm: 104.9, height_mm: 120 }]).odd).toBe('9 × 3.06 cm');
  });
  it('never leaves off a garment that has no file', () => {
    const [j] = tabletJobs('embroidery', rows({ lines: [l({}), l({ deco_line_id: 'B', colour: 'Red', qty_required: 2, decoration_placement: 'back' })] }));
    expect(j.places.map((p) => [p.area, p.held, p.n])).toEqual([['Left chest', true, 5], ['Back', false, 2]]); expect(j.why).toEqual(['Flow has no stitch file for 1 of its 2 logos.']);
  });
  it('puts what is running first, then soonest, and leaves out finished and other work', () => {
    const js = tabletJobs('embroidery', rows({ lines: [1, 2, 3, 4].map((n) => l({ order_id: String(n) })), files: [1, 2, 3, 4].map((n) => f({ id: 'f' + n, order_id: String(n) })), queue: [q({}), q({ order_id: '2', order_ref: '#2', due_date: '2027-01-02' }), q({ order_id: '3', order_ref: '#3', status: 'in_progress' }), q({ order_id: '4', order_ref: '#4', status: 'complete' }), q({ order_id: '5', order_ref: '#5', method_code: 'uv' })] }));
    expect(js.map((j) => [j.ref, j.state])).toEqual([['3', 'running'], ['2', 'ready'], ['1', 'ready']]);
  });
});
it('draws a long sleeve logo on the sleeve, not the back', () => { expect(['Right Sleeve (Long)', 'Left Sleeve (Long)', 'Back', 'Long back'].map(spot)).toEqual(['right-sleeve', 'left-sleeve', 'back', 'back']); });
describe('DTF jobs on the tablet', () => {
  const dtf = (o: Partial<DtfItemRow>[], s: Partial<QueueRow> = {}) => tabletJobs('dtf', rows({ queue: [q({ method_code: 'dtf', ...s })], lines: [l({ decoration_methods: ['dtf'] })], files: [f({ process: 'DTF', area: 'Back', storage_path: 'x/back.png' })], dtf: o.map((x, n) => d({ id: 'i' + n, ...x })) }))[0];
  it('is ready only when the garments and every print are here', () => {
    expect([dtf([{ qty_received: 5 }]).state, dtf([{ status: 'done' }]).state]).toEqual(['ready', 'ready']); expect(dtf([{ qty_received: 5 }]).places[0].prints).toEqual({ here: 5, need: 5 });
    expect(dtf([{ qty_received: 2, batch_status: 'ordered' }]).why).toEqual(['3 prints still to come back.']); expect(dtf([{}]).why).toEqual(['5 prints not ordered in Flow yet.']);
    expect(dtf([{ batch_status: 'ordered' }, { qty: 2, batch_status: 'draft' }]).why).toEqual(['5 prints still to come back, and 2 not ordered in Flow yet.']);
    expect(dtf([{}], { status: 'blocked', blocked_reason: 'awaiting stock' }).why).toEqual(['The garments are not here yet.', '5 prints not ordered in Flow yet.']); expect(dtf([]).why).toEqual(['Flow has no list of prints for this order.']);
  });
  it('shows a print with no file, and does not count the second print in a place as another place', () => {
    const j = dtf([{}, { area: 'Sleeve (2)', artwork_id: null }]); expect(j.places.map((p) => [p.area, p.held, p.prints?.need])).toEqual([['Back', true, 5], ['Sleeve', false, 5]]);
  });
});
