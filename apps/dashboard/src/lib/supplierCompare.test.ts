import { describe, expect, it } from 'vitest';
import { cheaperElsewhere, compareSuppliers, deliveryFor, type Offer, type ShipOption, type SupplierInfo } from './supplierCompare';

const R = { id: 'R', name: 'Ralawise' }, P = { id: 'P', name: 'Prestige' };
const o = (sup: { id: string; name: string }, sku: string, cost: number | null, pref = false): Offer => ({ supplier_id: sup.id, supplier: sup.name, sku, cost, is_preferred: pref });
const ship = (id: string, cost: number, free_over: number | null, days: number | null = 1, def = true, active = true): ShipOption => ({ supplier_id: id, cost, free_over, lead_time_days: days, is_default: def, is_active: active });
const sups: SupplierInfo[] = [{ id: 'R', name: 'Ralawise', lead_time_days: 2, min_order_value: null }, { id: 'P', name: 'Prestige', lead_time_days: 4, min_order_value: 50 }];

describe('deliveryFor', () => {
  it('uses the default option, free once the goods reach the free-over amount', () => {
    expect(deliveryFor('R', 40, [ship('R', 5.4, 75)])).toEqual({ cost: 5.4, free: false, days: 1, known: true });
    expect(deliveryFor('R', 75, [ship('R', 5.4, 75)]).cost).toBe(0);
  });
  it('says so when a supplier has no delivery option, and ignores switched-off options', () => {
    expect(deliveryFor('R', 40, []).known).toBe(false); expect(deliveryFor('R', 40, [ship('R', 9, null, 1, true, false)]).known).toBe(false);
  });
});

describe('compareSuppliers', () => {
  const needs = [{ sku: 'A', qty: 10 }, { sku: 'B', qty: 10 }];
  it('adds delivery to the goods, so a cheaper unit price does not always win', () => {
    // Prestige is 20p cheaper a unit (£4 on 20 units) but charges £9.95 delivery against Ralawise's free delivery
    const offers = [o(R, 'A', 2, true), o(R, 'B', 3, true), o(P, 'A', 1.8), o(P, 'B', 2.8)];
    const c = compareSuppliers(needs, offers, sups, [ship('R', 5, 40), ship('P', 9.95, null)]);
    expect(c.best_single?.supplier).toBe('Ralawise'); expect(c.best_single?.total).toBe(50); expect(c.baskets.find((b) => b.supplier === 'Prestige')?.total).toBe(55.95);
    expect(c.recommended_kind).toBe('current'); expect(c.saving).toBe(0);
  });
  it('recommends the cheaper supplier when it wins on the delivered total and says how much it saves', () => {
    const offers = [o(R, 'A', 2, true), o(R, 'B', 3, true), o(P, 'A', 1.2), o(P, 'B', 1.5)];
    const c = compareSuppliers(needs, offers, sups, [ship('R', 5, null), ship('P', 0, null)]);
    expect(c.recommended_kind).toBe('single'); expect(c.recommended.baskets[0].supplier).toBe('Prestige'); expect(c.current.total).toBe(55); expect(c.recommended.total).toBe(27); expect(c.saving).toBe(28);
  });
  it('only splits across suppliers when it saves enough to be worth the extra parcels', () => {
    const offers = [o(R, 'A', 2, true), o(R, 'B', 3, true), o(P, 'A', 1.9), o(P, 'B', 3.5)]; // splitting saves £1 only
    const c = compareSuppliers(needs, offers, sups, [ship('R', 0, null), ship('P', 0, null)]);
    expect(c.split.total).toBe(49); expect(c.recommended_kind).toBe('current');
    const big = compareSuppliers([{ sku: 'A', qty: 100 }, { sku: 'B', qty: 100 }], [o(R, 'A', 2, true), o(R, 'B', 3, true), o(P, 'A', 1.5), o(P, 'B', 3.5)], sups, [ship('R', 0, null), ship('P', 0, null)]);
    expect(big.recommended_kind).toBe('split'); expect(big.recommended.parcels).toBe(2); expect(big.saving).toBe(50);
  });
  it('flags a supplier minimum order and takes the longer of the supplier and delivery lead time', () => {
    const c = compareSuppliers([{ sku: 'A', qty: 5 }], [o(P, 'A', 2, true)], sups, [ship('P', 3, null, 6)]);
    expect(c.baskets[0].below_minimum).toBe(40); expect(c.baskets[0].lead_days).toBe(6);
  });
  it('never invents a price: an item nobody prices is reported as uncovered, and lines with no price are ignored', () => {
    const c = compareSuppliers([{ sku: 'A', qty: 1 }, { sku: 'Z', qty: 1 }], [o(R, 'A', 2, true), o(P, 'A', null), o(P, 'Z', 0)], sups, []);
    expect(c.current.uncovered).toEqual(['Z']); expect(c.best_single).toBeNull(); expect(c.saving).toBe(0); expect(c.baskets.map((b) => b.supplier)).toEqual(['Ralawise']);
  });
  it('merges the same item needed on several lines and ignores zero quantities', () => {
    const c = compareSuppliers([{ sku: 'A', qty: 3 }, { sku: 'A', qty: 2 }, { sku: 'B', qty: 0 }], [o(R, 'A', 2, true)], sups, []);
    expect(c.baskets[0].lines).toEqual([{ sku: 'A', qty: 5, cost: 2 }]);
  });
  it('treats an item with no preferred supplier as unbought in the current plan, and still finds a way to buy it', () => {
    const c = compareSuppliers([{ sku: 'A', qty: 10 }], [o(R, 'A', 2), o(P, 'A', 1.5)], sups, [ship('R', 0, null), ship('P', 0, null)]);
    expect(c.current.uncovered).toEqual(['A']); expect(c.recommended_kind).toBe('single'); expect(c.recommended.baskets[0].supplier).toBe('Prestige');
  });
});

describe('cheaperElsewhere', () => {
  it('lists items where another supplier is cheaper than the preferred one, biggest saving first', () => {
    const r = cheaperElsewhere([o(R, 'A', 2, true), o(P, 'A', 1.5), o(R, 'B', 3, true), o(P, 'B', 3), o(R, 'C', 10, true), o(P, 'C', 9), o(R, 'D', 5, true)]);
    expect(r.map((x) => [x.sku, x.saving, x.saving_pct, x.cheapest.supplier])).toEqual([['A', 0.5, 25, 'Prestige'], ['C', 1, 10, 'Prestige']]);
  });
});
