import { describe, expect, it } from 'vitest';
import { BOARD_COLUMNS, boardColumn, packingNote, type BoardFacts, type PersonPackingRow } from './productionFlow';

const base: BoardFacts = { orderStatus: 'ready_for_production', withProducer: false, stepRunning: false, stepPlanned: false, packingWaiting: false };

describe('production board columns', () => {
  it('lists the stages in Daniel\'s order, with Dispatch instead of Complete', () => {
    const ids = BOARD_COLUMNS.map((c) => c.id);
    expect(ids.indexOf('progress')).toBeLessThan(ids.indexOf('packing'));
    expect(ids.indexOf('packing')).toBeLessThan(ids.indexOf('done'));
    expect(BOARD_COLUMNS.find((c) => c.id === 'done')!.label).toBe('Dispatch');
    expect(BOARD_COLUMNS.some((c) => c.label === 'Complete')).toBe(false);
  });
  it('places an order by stock, schedule and running jobs as before', () => {
    expect(boardColumn({ ...base, orderStatus: 'awaiting_stock' })).toBe('stock');
    expect(boardColumn({ ...base, orderStatus: 'stock_allocated' })).toBe('stock');
    expect(boardColumn(base)).toBe('ready');
    expect(boardColumn({ ...base, stepPlanned: true })).toBe('queued');
    expect(boardColumn({ ...base, stepPlanned: true, stepRunning: true })).toBe('progress');
    expect(boardColumn({ ...base, orderStatus: 'in_production' })).toBe('progress');
    expect(boardColumn({ ...base, orderStatus: 'quality_check' })).toBe('qc');
    expect(boardColumn({ ...base, orderStatus: 'on_hold' })).toBe('blocked');
    expect(boardColumn({ ...base, withProducer: true, orderStatus: 'in_production' })).toBe('producer');
  });
  it('sends a finished order to Person packing only when it needs it and has not been packed', () => {
    expect(boardColumn({ ...base, orderStatus: 'ready_for_dispatch', packingWaiting: true })).toBe('packing');
    expect(boardColumn({ ...base, orderStatus: 'ready_for_dispatch', packingWaiting: false })).toBe('done');
  });
  it('an order with nothing to decorate that is already ready for dispatch goes straight to Dispatch', () => {
    expect(boardColumn({ ...base, orderStatus: 'ready_for_dispatch' })).toBe('done');
  });
});

describe('packing note', () => {
  const row = (names: number | null): PersonPackingRow => ({ order_id: 'o', order_ref: '#1', customer_name: null, due_date: null, units: 1, names, person_packed_at: null, person_packed_by: null, waiting: true });
  it('says how many people', () => {
    expect(packingNote(row(14))).toBe('14 people to pack for');
    expect(packingNote(row(1))).toBe('1 person to pack for');
    expect(packingNote(row(null))).toBe('Pack by person');
    expect(packingNote(undefined)).toBeNull();
  });
});
