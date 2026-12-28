import { describe, expect, it } from 'vitest';
import { hasFile, likely, messageFor, printOrders, waiting } from './decoratorPrints';
import { canDo, inOrder, mostDone, nextLevel, tasksFor, whoCan, type CrewFacts } from './crewBoard';
import { checkParams, defectFor, DEFECT_TEXT, faults, queueState, stageOf, tally, unused, WHY } from './checks';
import { CAUSES, DEFECTS, type CriterionRow, type QcQueueRow, type ReworkRow } from './quality';
import type { DtfThirdPartyRow, OrderLineRow, QueueRow } from '../data/types';

const item = (id: string, x: Partial<DtfThirdPartyRow> = {}) => ({ id, order_id: 'o1', order_ref: '#900', customer_name: 'Acme', due_date: '2027-01-15', deco_line_id: 'L1', product_name: 'Jacket', area: 'Back', qty: 1, status: 'required', producer_id: 'p1', producer_name: 'DPS', artwork_id: null, storage_status: null, content_hash: null, ...x }) as DtfThirdPartyRow;
const art = { artwork_id: 'a1', storage_status: 'stored', content_hash: 'h1', width_mm: 279.4, height_mm: 109 };
const line = (id: string, name: string, size: string) => ({ id: id + size, order_id: 'o1', deco_line_id: id, product_name: name, colour: 'Navy', size, qty_required: 1, decoration_methods: ['dtf'] }) as OrderLineRow;

describe('prints a decorator buys', () => {
  const rows = [item('1', art), item('2', { ...art, area: 'Back (2)' }), item('3', { deco_line_id: 'L2' })], lines = [line('L1', 'Polo', 'M'), line('L2', 'Softshell Jacket', 'L')], [o] = printOrders(rows, lines);
  it('groups the same design on the same garment, with the missing ones first', () => { expect(o.groups.map((g) => [g.qty, !!g.art])).toEqual([[1, false], [2, true]]); expect([o.total, o.have, o.step]).toEqual([3, 2, 'files']); });
  it('suggests the design used in the same place, and never one from another place', () => { expect(likely(o, o.groups[0])?.art?.artwork_id).toBe('a1'); expect(likely(printOrders([item('1', { ...art, area: 'Left chest' }), item('3')], lines)[0], { ...o.groups[0] })).toBeNull(); });
  it('asks the four questions in order', () => {
    const at = (x: Partial<DtfThirdPartyRow>) => printOrders([item('1', { ...art, ...x })], lines)[0];
    expect(at({}).step).toBe('order'); expect(at({ ordered_at: '2026-12-24T09:00:00Z' }).step).toBe('start'); expect(at({ status: 'in_progress' }).step).toBe('make'); expect(at({ status: 'done' }).step).toBe('done'); expect(waiting(at({ status: 'in_progress' }))).toEqual(['1']); expect(waiting(at({ status: 'done' }))).toEqual([]);
  });
  it('does not ask for a file for prints that are already being made', () => { expect(printOrders([item('1', { status: 'in_progress' })], lines)[0].step).toBe('make'); });
  it('only counts a file Flow really holds', () => { expect(hasFile(item('1', { ...art, storage_status: 'failed' }))).toBe(false); });
  it('writes a message that matches where the order is', () => { expect(messageFor([{ o, by: null }])).toContain('2 are ready to order now'); const one = printOrders([item('1', art)], lines)[0]; expect(messageFor([{ o: one, by: null }])).toContain('the print for order 900 is ready to order, all 279 × 109 mm'); });
});

describe('crew', () => {
  const q = (id: string, x: Partial<QueueRow> = {}) => ({ step_id: id, order_id: 'o' + id, order_ref: '#' + id, method_code: 'dtf', status: 'ready', units: 5, est_minutes: 30, setup_minutes: 0, due_date: '2026-12-30', planned_start: '2026-12-24T10:00:00', blocked_reason: null, operator_id: null, ...x }) as QueueRow;
  const f: CrewFacts = { workers: [{ id: 'g', name: 'Gill', is_active: true }, { id: 's', name: 'Sam', is_active: true }, { id: 'b', name: 'Beth', is_active: true }] as unknown as CrewFacts['workers'], skills: [{ operator_id: 'g', kind: 'method', ref: 'embroidery', level: 3 }, { operator_id: 's', kind: 'method', ref: 'dtf', level: 3 }, { operator_id: 'g', kind: 'method', ref: 'uv', level: 0 }] as unknown as CrewFacts['skills'], cover: [], away: [], history: [{ operator_id: 'g', method_code: 'dtf', units: 163 }, { operator_id: 's', method_code: 'dtf', units: 2151 }, { operator_id: 'g', method_code: 'uv', units: 9 }] as unknown as CrewFacts['history'] };
  it('makes one job of orders that share a design, but not of orders with no picture', () => { expect(tasksFor([q('1'), q('2'), q('3')], '2026-12-24', '2026-12-24', (o) => (o === 'o3' ? '' : 'same')).map((t) => t.steps.length)).toEqual([2, 1]); });
  it('brings an earlier job nobody has into today, and leaves blocked and finished ones out', () => { const l = [q('1', { planned_start: '2026-12-22T09:00:00' }), q('2', { status: 'complete' }), q('3', { blocked_reason: 'No stock' }), q('4', { planned_start: '2026-12-22T09:00:00', operator_id: 'g' })]; expect(tasksFor(l, '2026-12-24', '2026-12-24', () => '').map((t) => t.steps[0].step_id)).toEqual(['1']); expect(tasksFor(l, '2026-12-29', '2026-12-24', () => '')).toEqual([]); });
  it('knows who can do a job, with cover for the day', () => {
    const day = '2026-12-24', cover = [{ id: 'c', operator_id: 'g', method_code: 'dtf', day }]; expect(canDo(f.skills, [], 'g', 'dtf', day)).toBe('no'); expect(canDo(f.skills, cover, 'g', 'dtf', day)).toBe('cover'); expect(canDo(f.skills, cover, 'g', 'dtf', '2026-12-25')).toBe('no'); expect(canDo(f.skills, [{ ...cover[0], method_code: 'uv' }], 'g', 'uv', day)).toBe('no');
    expect(whoCan({ ...f, away: [{ id: 'x', operator_id: 's', from_date: day, to_date: day }] as unknown as CrewFacts['away'] }, 'dtf', day).map((w) => w.id)).toEqual(['b']);
  });
  it('offers the person who has made the most, unless they are off or not allowed', () => { expect(mostDone(f, 'dtf', null)?.id).toBe('s'); expect(mostDone({ ...f, away: [{ id: 'x', operator_id: 's', from_date: '2026-12-24', to_date: '2026-12-24' }] as unknown as CrewFacts['away'] }, 'dtf', '2026-12-24')?.id).toBe('g'); expect(mostDone(f, 'uv', null)).toBeNull(); });
  it('goes round the five levels and back', () => { let l: number | null = null; const seen = [1, 2, 3, 4, 5].map(() => (l = nextLevel(l))); expect(seen).toEqual([1, 2, 3, 0, null]); });
  it('puts the everyday work first', () => { expect(inOrder(['vinyl', 'uv', 'dtf', 'embroidery', 'packing'])).toEqual(['embroidery', 'dtf', 'uv', 'vinyl']); });
});

describe('quality', () => {
  const c = (id: string, name: string, x: Partial<CriterionRow> = {}) => ({ id, name, method_code: null, is_active: true, sort_order: 1, gates: null, needs_photo: false, is_required: false, ...x }) as CriterionRow;
  const items = [c('1', 'Right garment, colour and size'), c('2', 'Garment clean and undamaged', { needs_photo: true }), c('3', 'Stitch quality')];
  it('only uses faults and causes the database knows', () => { for (const n of ['Right garment, colour and size', 'Quantity correct', 'Garment clean and undamaged', 'Print colour and sharpness', 'Position and size', 'Adhesion', 'Stitch quality', 'Logo position and size', 'Thread colours match', 'Print colour and finish', 'Anything else']) expect(DEFECTS).toContain(defectFor(n)); expect(DEFECTS.every((d) => DEFECT_TEXT[d])).toBe(true); expect(WHY.every((w) => CAUSES.some((x) => x.id === w.id))).toBe(true); });
  it('works out how many garments are bad, and what is still missing', () => { const t = tally(items, { 1: 'good', 2: { n: 2, why: 'garment' }, 3: { n: 3, why: 'machine' } }, {}, 4); expect([t.todo, t.least, t.most, t.photo?.id]).toEqual([0, 3, 4, '2']); expect(tally(items, { 1: 'good' }, {}, 4).todo).toBe(2); });
  it('sends a reason with every failed item, and nothing extra on a pass', () => { const q = { order_id: 'o', units: 4, pending: null }, p = checkParams(q, items, { 1: 'good', 2: { n: 2, why: 'unknown' }, 3: { n: 1, why: 'machine' } }, 2, []); expect(p).toMatchObject({ units_checked: 4, units_failed: 2, defect_type: 'garment_damage', cause: 'machine' }); expect((p.results as { note?: string }[])[1].note).toBe('2 bad. Not sure.'); expect(checkParams(q, items, { 1: 'good', 2: 'good', 3: 'good' }, 0, [])).toMatchObject({ units_failed: 0, defect_type: '', cause: '' }); });
  const qq = (x: Partial<QcQueueRow>) => ({ pending_checks: 0, last_result: null, open_rework: 0, replacements_open: 0, ...x }) as QcQueueRow;
  it('says where each order is', () => { expect([qq({}), qq({ pending_checks: 1, last_result: 'failed' }), qq({ open_rework: 1, last_result: 'failed' }), qq({ last_result: 'passed' })].map(queueState)).toEqual(['check', 'again', 'repair', 'passed']); });
  const r = (x: Partial<ReworkRow>) => ({ status: 'open', replacement_status: 'not_needed', defect_type: 'stitching', units: 1, ...x }) as ReworkRow;
  it('walks a repair through its steps', () => { expect([r({}), r({ status: 'in_progress' }), r({ replacement_status: 'needed' }), r({ status: 'complete', replacement_status: 'ordered' })].map((x) => [stageOf(x).kind, stageOf(x).at])).toEqual([['fix', 0], ['fix', 1], ['new', 0], ['new', 1]]); });
  it('counts the faults, biggest first, without cancelled ones', () => { expect(faults([r({}), r({ defect_type: 'placement', units: 4 }), r({ units: 9, status: 'cancelled' })])).toEqual([{ name: 'In the wrong place', n: 4 }, { name: 'Bad stitching', n: 1 }]); });
  it('only offers to switch off checks for work nobody does', () => { const l = [c('1', 'A', { method_code: 'dtg' }), c('2', 'B', { method_code: 'uv' })]; expect(unused(l, new Set(['uv']), new Set())?.method).toBe('dtg'); expect(unused(l, new Set(['uv']), new Set(['dtg']))).toBeNull(); });
});
