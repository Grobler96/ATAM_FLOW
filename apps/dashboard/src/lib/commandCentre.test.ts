import { describe, expect, it } from 'vitest';
import type { ActivityRow } from '../data/types';
import type { ExceptionRow } from '../types';
import type { Act, Next, StepId } from './orderBoard';
import { AWAY, dueDays, jobOf, jobsFor, lineUp, newsOf, putOff, visit, type CcRow } from './commandCentre';

let n = 0;
const row = (act: Act, bucket: Next['bucket'], o: Partial<CcRow['o']> = {}, x: Partial<Next> = {}, stock: 'done' | 'wait' = 'done'): CcRow => { n++; return { o: { id: 'id' + n, order_ref: '#' + n, is_overdue: false, due_date: '2027-01-08T00:00:00Z', total_units: 10, order_value: 100, status_reason: null, ...o }, steps: [{ state: stock }], next: { at: 'stock' as StepId, bucket, title: 'T', sub: '', act, others: 0, ...x } }; };
const none = { exceptions: [], latePos: 0, pen: 0, unmatched: 0 };
const exc = (type_code: string, severity: string, o: Partial<ExceptionRow> = {}) => ({ type_code, severity, type_label: type_code, exc_ref: 'EXC-' + type_code, order_refs: [], recommended_action: null, ...o }) as unknown as ExceptionRow;

describe('which job an order belongs to', () => {
  it('leaves out what is waiting, and holds with a reason', () => {
    expect(jobOf(row('bookin', 'wait'))).toBeNull(); expect(jobOf(row('pen', 'you'))).toBeNull();
    expect(jobOf(row('open', 'you', {}, { title: 'On hold' }))).toBe('hold'); expect(jobOf(row('open', 'you', { status_reason: 'Customer away' }, { title: 'On hold' }))).toBeNull();
  });
  it('tells a decorator problem from a consignment ready to go', () => { expect(jobOf(row('movements', 'you'))).toBe('problem'); expect(jobOf(row('movements', 'go'))).toBe('collect'); });
  it('puts stitching not checked with the logos, and plain orders with the sending', () => { expect(jobOf(row('open', 'you', {}, { at: 'prep' }))).toBe('logo'); expect(jobOf(row('open', 'go', {}, { at: 'send' }))).toBe('plain'); });
});

describe('what to do first', () => {
  it('puts late work first, then what is closest to the door', () => {
    const rows = [row('po', 'you'), row('match', 'you'), row('dispatch', 'go')];
    expect(jobsFor(rows, none).map((j) => j.id)).toEqual(['send', 'match', 'po']);
    expect(jobsFor([...rows, row('po', 'you', { is_overdue: true })], none).map((j) => j.id)).toEqual(['po', 'send', 'match']);
  });
  it('treats an order at risk of missing dispatch like a late one', () => { const r = row('po', 'you'); expect(jobsFor([row('dispatch', 'go'), r], { ...none, exceptions: [exc('order_at_risk', 'critical', { order_refs: [r.o.order_ref] })] }).map((j) => j.id)).toEqual(['po', 'send']); });
  it('counts a problem once: only urgent issues no other job covers get their own job', () => {
    expect(jobsFor([], { ...none, exceptions: [exc('sync_stale', 'critical'), exc('artwork_blocked', 'critical'), exc('integrity_custody', 'high')] })).toEqual([]);
    const [j] = jobsFor([], { ...none, exceptions: [exc('integrity_custody', 'critical')] }); expect(j.id).toBe('issues'); expect(j.go).toEqual({ to: 'exceptions/EXC-integrity_custody' });
  });
  it('says how many are late', () => { const why = (l: boolean[]) => jobsFor(l.map((is_overdue) => row('dispatch', 'go', { is_overdue })), none)[0].why; expect(why([true, false])).toMatch(/^One is already late/); expect(why([true])).toMatch(/^It is already late/); expect(why([true, true])).toMatch(/^They are all already late/); expect(why([false])).not.toMatch(/late/); });
  it('never says artwork is stopping an order', () => {
    const art = (others: number, stock: 'done' | 'wait') => jobsFor([row('artwork', 'you', {}, { title: 'Artwork not approved', others }, stock)], none)[0].why;
    for (const w of [art(0, 'done'), art(1, 'done'), art(0, 'wait')]) { expect(w).toContain('can carry on'); expect(w).not.toMatch(/stopping|cannot/); } expect(art(0, 'wait')).not.toContain('stock is here');
  });
  it('hands the picked orders to the box that raises purchase orders', () => { const r = row('po', 'you'); const [j] = jobsFor([r], none); expect(j.go).toEqual({ say: 'create-po', detail: [r.o.id] }); expect(j.acts).toBe(true); });
  it('says matching frees up the most only when it does', () => { expect(jobsFor([row('match', 'you', { order_value: 500 }), row('po', 'you')], { ...none, unmatched: 3 })[0]).toMatchObject({ title: 'Match 3 items to a supplier', why: expect.stringContaining('the most work: 1 order worth £500') }); expect(jobsFor([row('match', 'you'), row('po', 'you', { order_value: 500 })], none)[0].why).not.toContain('the most'); });
  it('has nothing to say when nothing needs anyone', () => { expect(jobsFor([row('bookin', 'wait')], none)).toEqual([]); });
});

describe('the picture', () => {
  it('gives every order its own place inside its step', () => {
    const counts = [37, 7, 0, 3, 2], l = lineUp(counts), seen = new Set<string>();
    counts.forEach((c, s) => { for (let i = 0; i < c; i++) { const p = l.spot(s, i); seen.add(`${p.x.toFixed(2)},${p.y}`); expect(p.x).toBeGreaterThanOrEqual(l.stations[s].x); expect(p.x + 3.4).toBeLessThanOrEqual(l.stations[s].x + l.stations[s].w); expect(p.y).toBeGreaterThanOrEqual(0); } });
    expect(seen.size).toBe(49); expect(l.stations.reduce((t, s) => t + s.w, 0)).toBe(100);
  });
  it('never grows past six rows, however many orders there are', () => { const l = lineUp([400, 90, 0, 0, 0]); expect(l.height).toBeLessThanOrEqual(300); expect(l.spot(0, 399).y).toBeGreaterThanOrEqual(0); expect(lineUp([0, 0, 0, 0, 0]).height).toBe(50); });
});

describe('days, visits and news', () => {
  it('adds up each day, leaves late orders out and finds the busiest', () => {
    const d = dueDays([row('po', 'you', { due_date: '2027-01-12T00:00:00Z', total_units: 60 }), row('po', 'you'), row('po', 'you'), row('po', 'you', { is_overdue: true, due_date: '2026-12-01' }), row('po', 'you', { due_date: null })]);
    expect(d.days).toEqual([{ iso: '2027-01-08', orders: 2, units: 20 }, { iso: '2027-01-12', orders: 1, units: 60 }]); expect(d.busiest?.iso).toBe('2027-01-12'); expect(dueDays([]).busiest).toBeNull();
  });
  it('keeps the same visit while you move around, and starts a new one after half an hour away', () => { const a = visit(null, 1000); expect(a.since).toBeNull(); const b = visit(a, 2000); expect(b.since).toBeNull(); const c = visit(b, 2001 + AWAY); expect(c.since).toBe(2000); expect(visit(c, c.at + 5).since).toBe(2000); });
  it('leaves out updates that simply ran, keeps ones that failed, and joins repeats', () => {
    const a = (kind: string, title: string, at: string, detail: string | null = null): ActivityRow => ({ kind, title, at, detail, actor: null, route: null });
    const rows = [a('sync', 'sync orders success', '2026-12-23T13:00:00Z'), a('sync', 'sync stock failed', '2026-12-23T12:00:00Z', '{"x":1}'), a('audit', 'artwork_drive import', '2026-12-23T11:00:00Z', 'a.png'), a('audit', 'artwork_drive import', '2026-12-23T11:30:00Z')];
    expect(newsOf(rows, null).map((x) => [x.text, x.times, x.bad, x.detail])).toEqual([['Sync stock failed', 1, true, null], ['Artwork drive import', 2, false, 'a.png']]);
    expect(newsOf(rows, Date.parse('2026-12-23T11:45:00Z'))).toHaveLength(1);
  });
  it('brings put-off jobs back the next day', () => { const s = JSON.stringify({ day: '2026-12-23', ids: ['po', 'nonsense'] }); expect(putOff(s, '2026-12-23')).toEqual(['po']); expect(putOff(s, '2026-12-24')).toEqual([]); expect(putOff('broken', '2026-12-23')).toEqual([]); });
});
