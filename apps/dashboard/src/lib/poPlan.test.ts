import { describe, expect, it } from 'vitest';
import { amounts, planPos, type PlanOrderInfo } from './poPlan';
import type { BuyLineRow } from '../data/types';

const L = (o: string, ref: string, sku: string, q: number, sup: string | null, cost: number | null, size = 'M'): BuyLineRow => ({ order_id: o, order_ref: ref, order_line_id: o + sku + size, sku, product_name: sku, colour: 'Navy', size, qty_needed: q, supplier_id: sup, supplier: sup ? sup.toUpperCase() : null, unit_cost: cost });
const orders = new Map<string, PlanOrderInfo>([['o1', { orderId: 'o1', thirdParty: true, producerId: 'dps', producerName: 'DPS' }], ['o2', { orderId: 'o2', thirdParty: false, producerId: null, producerName: null }]]);

describe('planPos', () => {
  it('splits one order across the suppliers in the catalogue', () => {
    const { groups } = planPos([L('o1', '#1', 'A', 10, 'ralawise', 4), L('o1', '#1', 'B', 5, 'portwest', 10)], orders);
    expect(groups.map((g) => g.supplier)).toEqual(['PORTWEST', 'RALAWISE']);
  });
  it('merges the same item from two orders going to the same place', () => {
    const { groups } = planPos([L('o1', '#1', 'A', 10, 'r', 4), L('o1', '#3', 'A', 5, 'r', 4)], orders);
    expect(groups).toHaveLength(1); expect(groups[0].lines[0].qty).toBe(15); expect(groups[0].lines[0].orders).toEqual(['#1', '#3']);
  });
  it('delivers third-party orders to the decorator and in-house orders to the warehouse, as separate POs', () => {
    const { groups } = planPos([L('o1', '#1', 'A', 10, 'r', 4), L('o2', '#2', 'A', 5, 'r', 4)], orders);
    expect(groups).toHaveLength(2);
    expect(groups.find((g) => g.deliverTo === 'producer')?.producerName).toBe('DPS');
    expect(groups.find((g) => g.deliverTo === 'warehouse')?.orderIds).toEqual(['o2']);
  });
  it('leaves items with no catalogue supplier unassigned unless a supplier is chosen', () => {
    const lines = [L('o2', '#2', 'Z', 3, null, null)];
    expect(planPos(lines, orders).unassigned).toHaveLength(1);
    const p = planPos(lines, orders, { id: 'x', name: 'X' });
    expect(p.unassigned).toHaveLength(0); expect(p.groups[0].missingCost).toBe(1);
  });
  it('totals units and cost', () => {
    const { groups } = planPos([L('o2', '#2', 'A', 10, 'r', 2.5), L('o2', '#2', 'A', 4, 'r', 2.5, 'L')], orders);
    expect(groups[0].units).toBe(14); expect(groups[0].cost).toBe(35);
  });
  it('buys an item from a different supplier when the person overrides it, at that supplier\'s cost', () => {
    const { groups } = planPos([L('o2', '#2', 'A', 10, 'r', 4), L('o2', '#2', 'B', 5, 'r', 2)], orders, null, new Map([['A', { id: 'p', name: 'P', cost: 3.5 }]]));
    expect(groups.map((g) => g.supplier)).toEqual(['P', 'R']);
    expect(groups.find((g) => g.supplier === 'P')?.cost).toBe(35);
    expect(groups.find((g) => g.supplier === 'P')?.skus).toEqual(['A']);
  });
  it('an override also covers an item the catalogue has no supplier for', () => {
    const p = planPos([L('o2', '#2', 'Z', 3, null, null)], orders, null, new Map([['Z', { id: 'p', name: 'P', cost: 2 }]]));
    expect(p.unassigned).toHaveLength(0); expect(p.groups[0].cost).toBe(6);
  });
});

describe('a purchase order for part of what is needed', () => {
  const g = { key: 'k', supplierId: 's', supplier: 'S', deliverTo: 'warehouse' as const, producerId: null, producerName: null, orderIds: ['o'], skus: ['A', 'B'], units: 5, cost: 0, missingCost: 0, lines: [{ sku: 'A', product: null, colour: null, size: null, qty: 3, unitCost: 1, orders: [] }, { sku: 'B', product: null, colour: null, size: null, qty: 2, unitCost: 1, orders: [] }] };
  it('sends the amounts and an empty list of items, so an older database buys nothing instead of everything', () => { expect(amounts(g, { A: 4 })).toEqual({ skus: [], quantities: { A: 3, B: 2 } }); });
  it('asks for whole items when nothing is left out of this order', () => { expect(amounts(g, { Z: 4 })).toEqual({ skus: ['A', 'B'] }); expect(amounts(g)).toEqual({ skus: ['A', 'B'] }); });
});
