import { describe, expect, it } from 'vitest';
import type { BinRow, QueueRow } from '../data/types';
import type { TimeRow } from './crew';
import { canGoOn, endOf, lanesOf, lasts, minutesOn, moveJob, nextLoad, planDay, planFor, readJobs, sameLanes, startOf, stitchesOf, type MakeMachine } from './making';
import { groupQueue, packTiles, shelves, wayOf } from './sending';
import type { ParcelRow, QueueRow as SendRow } from './dispatch';
import { chartFor, leaveBy, shortDay, urgentOf, whereIs, type DecOrder } from './decorators';
import { findBins, isFree, racks } from './binMap';

const q = (o: Partial<QueueRow>): QueueRow => ({ step_id: 's', order_id: 'o', order_ref: '#1', customer_name: 'Alpha', method_code: 'embroidery', status: 'ready', units: 1, est_minutes: 10, setup_minutes: 0, machine_id: 'H', planned_start: '2026-12-24T09:00:00', due_date: null, blocked_reason: null, ...o }) as QueueRow;
const mach = (id: string, heads: number, method_code = 'embroidery'): MakeMachine => ({ id, code: id, name: id, method_code, heads, is_active: true, status: 'operational' });
const H = mach('H', 6), T = mach('T', 1), P = mach('P', 1, 'dtf'), D = '2026-12-24', none = new Map();
const step = (s: string, o: string, units: number, x: Partial<QueueRow> = {}) => q({ step_id: s, order_id: o, order_ref: '#' + o, units, ...x });

describe('making today', () => {
  it('runs the same logo for the same customer as one job, and nothing else', () => {
    const same = readJobs([step('a', '1', 21), step('b', '2', 1)], [], none, () => 'logo', D); expect(same).toHaveLength(1); expect(same[0].n).toBe(22);
    expect(readJobs([step('a', '1', 21), step('b', '2', 1, { customer_name: 'Beta' })], [], none, () => 'logo', D)).toHaveLength(2);
    expect(readJobs([step('a', '1', 21), step('b', '2', 1)], [], none, (o) => o, D)).toHaveLength(2); expect(readJobs([step('a', '1', 21), step('b', '2', 1)], [], none, () => '', D)).toHaveLength(2);
    expect(readJobs([step('a', '1', 21, { status: 'in_progress' }), step('b', '2', 1, { machine_id: 'T' })], [], none, () => 'logo', D)).toHaveLength(2);
  });
  it('keeps to the day: late work comes along, tomorrow does not, and what was finished today stays', () => {
    const times = [{ step_id: 'd', status: 'complete', finished_at: '2026-12-24T10:00:00', units_done: 4 }, { step_id: 'e', status: 'complete', finished_at: '2026-12-22T10:00:00', units_done: 4 }] as TimeRow[];
    const jobs = readJobs([step('a', '1', 1, { planned_start: '2026-12-22T09:00:00' }), step('b', '2', 1, { planned_start: '2026-12-25T09:00:00' }), step('d', '4', 4, { status: 'complete' }), step('e', '5', 4, { status: 'complete' })], times, none, () => '', D);
    expect(jobs.map((j) => j.steps[0].step_id)).toEqual(['a', 'd']); expect(jobs[1]).toMatchObject({ done: true, made: 4 });
    expect(planDay([step('b', '2', 1, { planned_start: '2026-12-29T09:00:00' })], [], D)).toBe('2026-12-29'); expect(planDay([step('a', '1', 1, { planned_start: '2026-12-22T09:00:00' })], [], D)).toBe(D); expect(planDay([], [], D)).toBe(D);
  });
  it('times a job by loads', () => {
    const j = (n: number, stitches: number | null) => ({ method: 'embroidery', n, stitches, est: 33 });
    expect(minutesOn(j(22, 8425), H)).toBeCloseTo(44.93, 1); expect(minutesOn(j(22, 8425), T)).toBeCloseTo(247.1, 0); expect(minutesOn(j(3, 2586), H)).toBe(10); expect(minutesOn(j(3, null), H)).toBe(33); expect(minutesOn({ ...j(3, 2586), method: 'dtf' }, P)).toBe(33);
    expect(stitchesOf([{ order_id: '1', decoration_methods: ['embroidery'], stitches_per_piece: 100, qty_required: 1 }, { order_id: '1', decoration_methods: ['embroidery'], stitches_per_piece: 400, qty_required: 2 }], 'embroidery')).toBe(300);
    expect([lasts(45), lasts(60), lasts(247)]).toEqual(['45 min', '1 h', '4 h 7 min']);
  });
  it('moves a job to another suitable machine, and knows the plan changed', () => {
    const jobs = readJobs([step('a', '1', 2), step('b', '2', 1, { customer_name: 'Beta' })], [], none, (o) => o, D), L = lanesOf(jobs, [H, T, P]), by = new Map(jobs.map((j) => [j.key, j])); expect(L.H).toHaveLength(2);
    const moved = moveJob(L, jobs[1].key, 'T'); expect(sameLanes(L, moved)).toBe(false); expect(sameLanes(L, moveJob(moved, jobs[1].key, 'H'))).toBe(true); expect(planFor(moved, by)).toEqual([{ machine: 'H', jobs: [['a']] }, { machine: 'T', jobs: [['b']] }]);
    expect(canGoOn(jobs[0], T)).toBe(true); expect(canGoOn(jobs[0], P)).toBe(false); expect(canGoOn({ ...jobs[0], started: true }, T)).toBe(false); expect(canGoOn(jobs[0], { ...T, status: 'down' })).toBe(false);
  });
  it('finishes on time when it keeps up, and later when it does not', () => {
    const jobs = readJobs([step('a', '1', 6, { est_minutes: 60 })], [], none, () => '', D), by = new Map(jobs.map((j) => [j.key, j])), s = startOf(jobs, D), m = 60_000;
    expect(s).toBe(new Date('2026-12-24T09:00:00').getTime()); expect(endOf([jobs[0].key], by, H, s, s - m)).toBe(s + 60 * m); expect(endOf([jobs[0].key], by, H, s, s + 30 * m)).toBe(s + 90 * m);
  });
  it('says what one press of the big button means', () => {
    expect(nextLoad({ n: 22, made: 12 }, 6)).toMatchObject({ now: 6, label: 'Load 3 of 4 done, 6 more made', last: false }); expect(nextLoad({ n: 22, made: 18 }, 6)).toMatchObject({ now: 4, to: 22, label: 'Last 4 done. Finish this job' });
    expect(nextLoad({ n: 3, made: 1 }, 1).label).toBe('1 more made'); expect(nextLoad({ n: 3, made: 0 }, 6).label).toBe('Finished'); expect(nextLoad({ n: 22, made: 8 }, 6).now).toBe(4);
  });
});

describe('pack and send', () => {
  const r = (o: Partial<SendRow>): SendRow => ({ order_id: 'x', order_ref: '#1', stage: 'ready', is_collection: false, shipping_method: 'DPD', shipped_at: null, due_date: null, ...o }) as SendRow;
  it('gives a tile for each size', () => { expect(packTiles([{ key: 'k', name: 'Polo', colour: 'Navy', shape: 'polo', qty: 4, skus: [], text: '', sizes: [{ size: 'M', qty: 3, state: 'here', sku: null }, { size: 'L', qty: 0, state: 'here', sku: null }, { size: 'XL', qty: 1, state: 'here', sku: null }] }]).map((t) => `${t.qty} ${t.what}`)).toEqual(['3 Navy, M', '1 Navy, XL']); });
  it('puts orders in the right group, soonest first', () => {
    const g = groupQueue([r({ order_id: 'a', due_date: '2027-01-09' }), r({ order_id: 'b', due_date: '2027-01-02' }), r({ order_id: 'c', stage: 'blocked' }), r({ order_id: 'd', stage: 'blocked' }), r({ order_id: 'e', stage: 'with_courier' }), r({ order_id: 'f', stage: 'shipped' })], new Set(['d']));
    expect(g.ready.map((x) => x.order_id)).toEqual(['b', 'a']); expect([g.blocked[0].order_id, g.person[0].order_id, g.gone.map((x) => x.order_id)]).toEqual(['c', 'd', ['e']]);
  });
  it('sorts parcels by how they leave', () => {
    expect(['Collect From Us', 'Collated Delivery', 'Local Delivery', 'Tracked Courier Delivery'].map((shipping_method) => wayOf({ is_collection: shipping_method === 'Collect From Us', shipping_method }))).toEqual(['collection', 'collated', 'local', 'courier']);
    const p = (order_id: string, status: string) => ({ order_id, status }) as ParcelRow, s = shelves([r({ order_id: 'a' }), r({ order_id: 'b' }), r({ order_id: 'c', is_collection: true })], [p('a', 'packed'), p('a', 'handed_over'), p('b', 'packed'), p('c', 'packed'), p('c', 'cancelled')]);
    expect(s.map((x) => [x.method, x.orders.length, x.parcels.length])).toEqual([['DPD', 2, 2], ['Collection', 1, 1]]);
  });
});

describe('with decorators', () => {
  const now = new Date('2026-12-24T10:00:00').getTime(), o = (ref: string, due: string | null, at: DecOrder['at'], days = 7): DecOrder => ({ ref, units: 1, due, at, by: leaveBy(due, days) });
  it('counts back from the due date', () => { expect(shortDay(leaveBy('2027-01-13T11:20:00Z', 7) as number)).toBe('5 Jan'); expect(shortDay(leaveBy('2027-01-11T11:20:00Z', 7) as number)).toBe('31 Dec'); expect(leaveBy(null, 7)).toBeNull(); });
  it('knows where an order is', () => { expect([whereIs(false, null), whereIs(true, null), whereIs(true, { status: 'packed' }), whereIs(true, { status: 'dispatched' }), whereIs(true, { status: 'in_transit_back' }), whereIs(true, { status: 'returned' }), whereIs(true, { status: 'closed' })]).toEqual(['stock', 'go', 'draft', 'away', 'made', 'back', 'done']); });
  it('says what has to leave first, and what should have gone', () => {
    expect(urgentOf([o('1', '2027-01-11', 'stock'), o('2', '2027-01-11', 'stock'), o('3', '2027-01-15', 'go')], 'DPS', 7, now)).toMatchObject({ tone: 'soon', title: '2 orders need to leave by 31 Dec', sub: '1 and 2. DPS takes 7 days, plus a day to get there. The stock has not arrived yet.' });
    expect(urgentOf([o('1', '2026-12-28', 'go')], 'DPS', 7, now)).toMatchObject({ tone: 'late', title: '1 order should have left already' }); expect(urgentOf([o('1', '2027-01-11', 'away')], 'DPS', 7, now).title).toBe('Everything has gone out'); expect(urgentOf([], 'DPS', 7, now).tone).toBe('none');
  });
  it('fits every bar on the chart', () => { const l = [o('1', '2027-01-11', 'stock'), o('2', '2027-01-20', 'go')], c = chartFor(l, now); for (const x of l) { const a = c.at(x.by as number), b = c.at(new Date(x.due + 'T12:00:00').getTime()); expect(a).toBeGreaterThan(0); expect(b).toBeGreaterThan(a); expect(b).toBeLessThan(100); } expect(c.ticks.length).toBeGreaterThan(2); });
});

describe('bins', () => {
  const b = (bin_code: string, o: Partial<BinRow> = {}): BinRow => ({ bin_id: bin_code, bin_code, zone_code: 'A', zone_name: 'Rack A', status: 'available', units_in_bin: 0, order_refs: null, is_active: true, ...o }) as BinRow;
  it('lays racks out in order, without retired bins', () => { expect(racks([b('A10'), b('A2'), b('B1', { zone_code: 'B', zone_name: 'Rack B' }), b('A3', { is_active: false })]).map((r) => [r.name, r.bins.map((x) => x.bin_code)])).toEqual([['Rack A', ['A2', 'A10']], ['Rack B', ['B1']]]); });
  it('finds an order from three figures', () => { const l = [b('A1', { order_refs: ['#637099'], units_in_bin: 6 }), b('A2')]; expect(findBins(l, '09')).toEqual([]); expect(findBins(l, '#637 0')).toEqual(['A1']); expect(l.map(isFree)).toEqual([false, true]); });
});
