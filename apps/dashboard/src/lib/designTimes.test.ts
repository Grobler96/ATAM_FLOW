import { describe, expect, it } from 'vitest';
import { asksTooMuch, clockWords, nameOf, nowMinutes, parseMinutes, threadsFor, timeOf, timeWords, type DesignTimeRow } from './designTimes';
import type { WorksheetDesignRow } from './worksheetDesigns';
import { minutesOn, readJobs } from './making';
import type { QueueRow } from '../data/types';

const row = (p: Partial<DesignTimeRow>): DesignTimeRow => ({ id: 't', design_key: 'h1', minutes: 2, was_minutes: 1, status: 'waiting', actor: 'gill.pick@x.test', at: '2026-12-28T09:00:00Z', worker: null, order_refs: ['#1'], job_minutes: null, job_units: null, job_designs: null, decided_by: null, decided_at: null, ...p });
const sheet = (ref: string, code: string | null): WorksheetDesignRow => ({ id: ref, order_id: ref, order_ref: ref, deco_line_id: 'L1', product_code: null, product_name: null, side: null, process: 'embroidery', process_label: null, location: 'Left chest', size_text: null, width_mm: null, height_mm: null, top_mm: null, left_mm: null, stitch_count: null, thread_colours: code ? [{ brand: 'Madeira Classic 40', code }] : [], image_colours: [] });
const file = (ref: string) => ({ order_ref: ref, deco_line_id: 'L1', area: 'Left chest', process: 'embroidery' });

describe('how long a design takes', () => {
  it('is a minute a garment for prints, and the stitches for embroidery, until somebody sets it', () => {
    expect(timeWords('print', null)).toBe('1 minute a garment'); expect(timeWords('emb', null)).toBe('Worked out from its stitches');
    expect(timeWords('emb', row({ status: 'agreed', minutes: 2.5 }))).toBe('2.5 minutes a garment'); expect(nowMinutes('emb', row({ status: 'agreed', minutes: null }))).toBeNull();
  });
  it('keeps the agreed time and the one waiting apart', () => { const t = timeOf([row({}), row({ id: 'a', status: 'agreed', minutes: 1.5 }), row({ id: 'z', design_key: 'other' })], 'h1'); expect(t.set?.minutes).toBe(1.5); expect(t.waiting?.id).toBe('t'); });
  it('only takes a sensible number', () => { expect(parseMinutes('1,5')).toBe(1.5); for (const x of ['', ' ', '0', '-1', '999', 'two']) expect(parseMinutes(x)).toBeNull(); });
  it('puts the clock next to what was asked for', () => {
    const r = row({ minutes: 3, job_minutes: 14, job_units: 10 }); expect(clockWords(r)).toBe('The clock said 1.4 min a garment: 14 min for 10.'); expect(asksTooMuch(r)).toBe(true);
    expect(asksTooMuch(row({ minutes: 1.5, job_minutes: 14, job_units: 10 }))).toBe(false); expect(asksTooMuch(row({ minutes: 9 }))).toBe(false); expect(clockWords(row({}))).toContain('no clock');
    expect(clockWords(row({ job_minutes: 30, job_units: 10, job_designs: 2 }))).toContain('with 2 designs on each');
  });
  it('names people without their address', () => { expect(nameOf('gill.pick@x.test')).toBe('Gill'); expect(nameOf('Gill Pick')).toBe('Gill Pick'); expect(nameOf('unknown')).toBe('Someone'); });
  it('is used for the plan only when every order in the job has it', () => {
    const q = (id: string) => ({ step_id: id, order_id: id, order_ref: '#' + id, customer_name: 'A', method_code: 'embroidery', units: 10, est_minutes: 60, status: 'ready', planned_start: '2026-12-22T09:00:00', machine_id: 'm', blocked_reason: null, due_date: null }) as unknown as QueueRow;
    const lines = new Map(['a', 'b'].map((o) => [o, [{ order_id: o, decoration_methods: ['embroidery'], stitches_per_piece: 7500, qty_required: 10 }]])), jobs = (own: Map<string, number>) => readJobs([q('a'), q('b')], [], lines, () => 'logo', '2026-12-22', own)[0];
    expect(minutesOn(jobs(new Map([['a', 25], ['b', 25]])), { heads: 6 })).toBe(50); expect(minutesOn(jobs(new Map([['a', 25]])), { heads: 6 })).toBe(40);
  });
});

describe('thread colours of a design', () => {
  it('lists each set of colours with its orders, and says which have none', () => {
    const t = threadsFor([file('#1'), file('#2'), file('#3'), file('#4'), file('#1')], [sheet('#1', '1110'), sheet('#2', '1110'), sheet('#3', '1147'), sheet('#4', null)]);
    expect(t.sets).toEqual([{ lines: ['Madeira Classic 40: 1110'], orders: ['1', '2'] }, { lines: ['Madeira Classic 40: 1147'], orders: ['3'] }]); expect(t.without).toEqual(['4']);
  });
});
