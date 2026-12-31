import { describe, expect, it } from 'vitest';
import { askForPo, needsPo, onlyPo } from './poCheck';
import { poState } from '../components/PoRulesPanel';
import { jobsFor } from './commandCentre';

const d = (...codes: string[]) => ({ defects: codes.map((code) => ({ code, severity: 'high', detail: null })) });
describe('orders missing a PO', () => {
  it('counts an order once: with the PO job when that is all it needs, with the pen when something else is wrong too', () => {
    expect([d('no_po'), d('no_po', 'artwork'), d('no_po', 'no_address'), d('no_address')].map(onlyPo)).toEqual([true, true, false, false]); expect(needsPo(d('no_address', 'no_po'))).toBe(true);
  });
  it('writes to the buyer by first name, and still reads properly without one', () => {
    expect(askForPo('#637147', 'Sam Buyer')).toMatchObject({ subject: 'PO number needed for order 637147', body: expect.stringMatching(/^Hi Sam,\n/) }); expect(askForPo('#1', null).body).toMatch(/^Hi,\n/);
  });
  it('says where each order stands', () => {
    const o = { held_for_po: false, too_late: false, order_status: 'awaiting_stock' };
    expect([poState({ ...o, held_for_po: true }, true), poState({ ...o, too_late: true }, true), poState({ ...o, order_status: 'on_hold' }, true), poState(o, true), poState(o, false)]).toEqual(['In the holding pen', 'Too far along to hold', 'Already on hold', 'Will be held', 'Would be held']);
  });
  it('puts it on the Command Centre as its own job, and says nothing when there are none', () => {
    const x = { exceptions: [], latePos: 0, pen: 0, unmatched: 0 }; expect(jobsFor([], { ...x, noPo: 2 })).toMatchObject([{ id: 'nopo', title: 'Get a PO number for 2 orders', n: 2 }]); expect(jobsFor([], x)).toEqual([]);
  });
});
