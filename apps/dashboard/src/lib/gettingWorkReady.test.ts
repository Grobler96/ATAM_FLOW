import { describe, expect, it } from 'vitest';
import type { ExceptionRow } from '../types';
import type { PoRow } from '../data/types';
import type { ArtworkFileRow } from './proofs';
import type { EmbAreaRow } from './embroidery';
import type { DtfItemRow } from './preproduction';
import type { PenRow } from './pen';
import { choices, factsOf, keyOf, question, readDesigns, spot, type DesignAnswerRow } from './designs';
import { byDay, designsByOrder, dueWords, firstDesigns, heldWords, laneOf, printsLeft, readPrints, type ReadyRow } from './gettingReady';
import { bars, readPen } from './penBoxes';
import { readThings } from './exceptionThings';

const file = (p: Partial<ArtworkFileRow>): ArtworkFileRow => ({ id: 'f1', order_id: 'o1', order_ref: '#1', area: 'Left chest', process: 'embroidery', is_current: true, approval_status: 'pending', storage_path: 'a.dst', content_hash: 'h1', stitch_count: 5200, width_mm: 90.4, height_mm: 40, proof_url: null, thumbnail_url: null, created_at: '2026-12-01T10:00:00Z', ...p }) as ArtworkFileRow;
const area = (artwork_id: string, area_status: string) => ({ artwork_id, area_status }) as EmbAreaRow;
const said = (p: Partial<DesignAnswerRow>): DesignAnswerRow => ({ id: 'a', design_key: 'h1', answer: 'approve', note: null, actor: 'x', at: '2026-12-02T10:00:00Z', ...p });
const open = new Set(['o1', 'o2', 'o3']);

describe('every design once', () => {
  it('groups the same file across lines and orders, and leaves out old versions and closed orders', () => {
    const d = readDesigns([file({}), file({ id: 'f2', order_id: 'o2', order_ref: '#2' }), file({ id: 'f3' }), file({ id: 'f4', is_current: false }), file({ id: 'f5', order_id: 'gone' })], [], [], open);
    expect(d).toHaveLength(1); expect(d[0]).toMatchObject({ key: 'h1', kind: 'emb', times: 3, state: 'new', seen: false }); expect(d[0].orders.map((o) => o.ref)).toEqual(['#1', '#2']);
    expect(factsOf(d[0])).toBe('Left chest, 90 × 40 mm, 5,200 stitches. Used 3 times across 2 orders.');
  });
  it('keeps files that were never fetched apart, because nobody can say they are the same', () => {
    expect(readDesigns([file({ content_hash: null }), file({ id: 'f2', content_hash: null })], [], [], open).map((d) => d.key)).toEqual(['f:f1', 'f:f2']); expect(keyOf({ id: 'x', content_hash: null })).toBe('f:x');
  });
  it('works out where each design has got to', () => {
    const st = (f: Partial<ArtworkFileRow>, a: EmbAreaRow[] = [], s: DesignAnswerRow[] = []) => readDesigns([file(f)], a, s, open)[0].state;
    expect(st({ approval_status: 'approved' })).toBe('ok'); expect(st({ approval_status: 'rejected' })).toBe('change'); expect(st({}, [area('f1', 'swatch_required')])).toBe('swatch'); expect(st({}, [area('f1', 'swatch_sent')])).toBe('customer');
    expect(st({ process: 'dtf' }, [], [said({ answer: 'customer' })])).toBe('customer'); expect(st({ process: 'dtf' }, [], [said({ answer: 'again' })])).toBe('new');
  });
  it('brings a design back when a new order uses it after it was approved', () => {
    const d = readDesigns([file({ approval_status: 'approved' }), file({ id: 'f2', order_id: 'o2', created_at: '2026-12-05T10:00:00Z' })], [], [said({})], open)[0]; expect(d).toMatchObject({ state: 'new', seen: true });
  });
  it('asks about a swatch only for embroidery, and every answer says nothing was sent', () => {
    const emb = readDesigns([file({})], [], [], open)[0], print = readDesigns([file({ process: 'dtf' })], [], [], open)[0];
    expect(question(emb)).toBe('Have we sewn this logo before?'); expect(choices(emb).map((c) => c.answer)).toEqual(['approve', 'swatch', 'change']); expect(choices(print).map((c) => c.answer)).toEqual(['approve', 'customer', 'change']);
    expect(choices(print)[1].done).toContain('Nothing has been sent'); expect(['Left chest', 'Right Sleeve', 'Back Long', 'Sleeve', 'Front'].map(spot)).toEqual(['left', 'right-sleeve', 'back', 'left-sleeve', 'middle']);
  });
});

const steps = (stock: string, artwork: string, make = 'todo') => [{ state: stock, title: '' }, { state: artwork, title: '' }, { state: 'done', title: '' }, { state: make, title: '' }, { state: 'todo', title: '' }];
const row = (s = steps('done', 'done'), facts: object = {}, o: object = {}): ReadyRow => ({ o: { id: 'o1', order_ref: '#1', order_status: 'awaiting_stock', due_date: '2026-12-10T00:00:00Z', total_units: 4, ...o }, facts: { scope: 'in_house', inPen: false, ...facts }, steps: s }) as unknown as ReadyRow;

describe('what an order is waiting for', () => {
  it('puts each order in one place', () => {
    expect(laneOf(row())).toBe('ready'); expect(laneOf(row(steps('wait', 'you')))).toBe('stock'); expect(laneOf(row(steps('done', 'you')))).toBe('design'); expect(laneOf(row(steps('done', 'done', 'wait')))).toBe('made');
    expect(laneOf(row(undefined, { inPen: true }))).toBe('held'); expect(laneOf(row(undefined, {}, { order_status: 'on_hold' }))).toBe('held'); expect(laneOf(row(undefined, {}, { order_status: 'quality_check' }))).toBe('made');
  });
  it('waits for prints only when we buy them', () => {
    const prep = { prints: 'red', prints_units: 12, embroidery: 'none' }; expect(laneOf(row(undefined, { prep }))).toBe('print'); expect(printsLeft(row(undefined, { prep }))).toBe(12); expect(laneOf(row(undefined, { prep, scope: 'third_party' }))).toBe('ready');
    expect(laneOf(row(undefined, { prep: { prints: 'none', embroidery: 'amber' } }))).toBe('design');
  });
  it('starts with the design that frees most orders', () => {
    const ds = readDesigns([file({ content_hash: 'one' }), file({ id: 'f2', content_hash: 'two' }), file({ id: 'f3', order_id: 'o2', content_hash: 'two' }), file({ id: 'f4', order_id: 'o3', content_hash: 'far' })], [], [], open);
    expect(firstDesigns([{ o: { id: 'o1' } }, { o: { id: 'o2' } }], designsByOrder(ds)).map((d) => d.key)).toEqual(['two', 'one']);
  });
  it('sorts by day with no date last, and says when a date has gone', () => {
    expect(byDay([row(undefined, {}, { due_date: null }), row(), row(undefined, {}, { total_units: 9 })]).map((d) => [d.day, d.units, d.rows.length])).toEqual([['2026-12-10', 13, 2], ['', 4, 1]]);
    expect(dueWords('2026-12-10T00:00:00Z', new Date(2026, 11, 11))).toEqual({ text: '10 Dec', late: true }); expect(dueWords('2026-12-10', new Date(2026, 11, 10, 18)).late).toBe(false);
    expect(heldWords(1, 2)).toBe('1 order already being made or finished and 2 orders on hold or in the holding pen');
  });
});

const print = (p: Partial<DtfItemRow>): DtfItemRow => ({ id: 'i', order_id: 'o1', order_ref: '#1', customer_name: 'X', due_date: null, scope: 'in_house', area: 'Back', qty: 5, status: 'required', artwork_id: 'a', storage_status: 'stored', content_hash: 'h1', thumbnail_url: null, batch_id: null, ...p }) as DtfItemRow;
describe('which prints to order', () => {
  it('adds up one design across orders and leaves out what is not ours to buy or already ordered', () => {
    const p = readPrints([print({}), print({ order_id: 'o2', order_ref: '#2', qty: 7 }), print({ scope: 'third_party', qty: 90 }), print({ batch_id: 'b', qty: 90 }), print({ status: 'done', qty: 90 })], new Map(), new Set());
    expect(p).toMatchObject({ prints: 12, designs: 1, orderIds: ['o1', 'o2'], missingPrints: 0 }); expect(p.tiles[0].orders).toEqual(['#1', '#2']);
  });
  it('keeps a design left out on the page but not in the total, and counts what has no file', () => {
    const p = readPrints([print({}), print({ order_id: 'o2', order_ref: '#2', content_hash: 'h2', qty: 3, scope: 'unclassified' }), print({ order_id: 'o2', order_ref: '#2', artwork_id: null, storage_status: null, content_hash: null, qty: 2, scope: 'unclassified' })], new Map(), new Set(['h1']));
    expect(p).toMatchObject({ ready: 8, prints: 3, designs: 1, orderIds: ['o2'], missingPrints: 2, missing: [{ ref: '#2', missing: 2, total: 5 }] }); expect(p.undecided).toMatchObject([{ id: 'o2', prints: 5 }]); expect(p.tiles.find((t) => t.hash === 'h1')?.out).toBe(true);
  });
});

const pen = (p: Partial<PenRow>): PenRow => ({ case_key: 's:1', order_ref: '#1', units: 5, due_date: null, age_hours: 50, defects: [{ code: 'not_synced', severity: 'critical', detail: null }], ...p }) as PenRow;
describe('the holding pen by reason', () => {
  it('keeps orders on hold apart from real problems', () => {
    const p = readPen([pen({ on_hold: true }), pen({ case_key: 's:2', on_hold: true }), pen({ case_key: 'o:3', defects: [{ code: 'no_address', severity: 'high', detail: null }] })]);
    expect(p.boxes.map((b) => b.id)).toEqual(['no_address', 'on_hold']); expect(p.boxes[1].title).toBe('2 orders are on hold in DecoNetwork'); expect(p.boxes[1].text).toContain('for 2 days'); expect(p.clear).not.toContain('No delivery address');
  });
  it('never hides a real problem on an order that is also on hold', () => {
    const p = readPen([pen({ on_hold: true, set_aside: true }), pen({ case_key: 's:2', on_hold: true, set_aside: true, defects: [{ code: 'not_synced', severity: 'critical', detail: null }, { code: 'no_address', severity: 'high', detail: null }] })]);
    expect(p.aside).toHaveLength(1); expect(p.held.map((r) => r.case_key)).toEqual(['s:2']);
  });
  it('gives a missing PO its own box, and only says nobody needs one when that check is on', () => {
    const p = readPen([pen({ defects: [{ code: 'no_po', severity: 'high', detail: null }] })], true); expect(p.boxes[0]).toMatchObject({ id: 'no_po', title: 'No PO number: 1 order', hold: false });
    expect(readPen([]).clear).not.toContain('No PO number'); expect(readPen([], true).clear).toContain('No PO number');
  });
  it('shows the biggest first', () => expect(bars([pen({ units: 1 }), pen({ units: 9 }), pen({ units: null })], 1)).toMatchObject({ units: 10, top: 9, rest: [{ units: 1 }, { units: null }] }));
});

const ex = (p: Partial<ExceptionRow>): ExceptionRow => ({ id: 'e', exc_ref: 'E1', type_code: 'other', type_label: 'Something', severity: 'medium', description: 'What happened', recommended_action: 'Do this', order_refs: [], po_refs: [], owner: null, is_overdue: false, ...p }) as ExceptionRow;
describe('issues that are one thing to do', () => {
  it('puts a late and unconfirmed delivery together, and every unchecked design together', () => {
    const t = readThings([ex({ exc_ref: 'E1', type_code: 'po_late', po_refs: ['PO-1'] }), ex({ exc_ref: 'E2', type_code: 'po_unacknowledged', po_refs: ['PO-1'] }), ex({ exc_ref: 'E3', type_code: 'artwork_blocked', order_refs: ['#1'] }), ex({ exc_ref: 'E4', type_code: 'artwork_blocked', order_refs: ['#2'] })], [{ po_id: 'p1', po_ref: 'PO-1', supplier: 'Ralawise', days_late: 3, units_outstanding: 6, source_orders: [], po_date: null }] as unknown as PoRow[]);
    expect(t.map((x) => [x.kind, x.rows.length])).toEqual([['art', 2], ['po', 2]]); expect(t[1]).toMatchObject({ title: 'PO-1 is late', sub: 'Ralawise, 3 days', question: 'Where is PO-1?' }); expect(t[1].why).toContain('6 items still to come, and no order is waiting for it');
  });
  it('puts urgent things first and leaves nothing out', () => {
    const rows = [ex({}), ex({ exc_ref: 'E2', type_code: 'sync_stale', severity: 'critical', description: 'sync_stock has not run' }), ex({ exc_ref: 'E3', type_code: 'order_hold_unexplained', order_refs: ['#7'] }), ex({ exc_ref: 'E4', type_code: 'order_at_risk', order_refs: ['#8'] })], t = readThings(rows, []);
    expect(t[0]).toMatchObject({ kind: 'sync', urgent: true, question: 'Stock has not updated' }); expect(t.flatMap((x) => x.rows)).toHaveLength(rows.length); expect(t.find((x) => x.kind === 'hold')?.question).toBe('Why is order 7 on hold?');
  });
});
