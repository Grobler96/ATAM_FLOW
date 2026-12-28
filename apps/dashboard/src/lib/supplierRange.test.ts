import { describe, expect, it } from 'vitest';
import type { CatalogueRow } from '../data/types';
import { buildCatalogue, findProducts, NO_FILTERS, type ItemInfoRow } from './catalogueBrowse';
import { findMatches } from './catalogueMatch';
import { rangeColour, rangeGrid, rangeSize, readRange, type RangeRow } from './supplierRange';
import type { Grid } from './priceFiles';

const styles = new Set(['ZZ105', 'RX01', 'RX01F', 'AB']), none = new Map<string, { colour: string }>();
const ral = (...rows: [string, string, number][]): Grid => [['Brand', 'Product', 'Description', 'CTN', 'PCK', 'SIN', 'CTN', 'PCK', 'SIN'], ...rows.map(([c, d, p]) => ['x', c, d, 1, 1, 1, p, 1, 1])];
const info = (sku: string, colour: string, size: string): ItemInfoRow => ({ sku, style: 'ZZ105', product_name: 'Harbour shirt', garment_type: 'Shirts', brand: null, colour, size, is_hidden: false, is_own: false, on_orders: 0, order_count: 0 });
const row = (code: string, colour: string, size: string, cost = 5, supplier = 'Ralawise'): RangeRow => ({ supplier_id: supplier, supplier, code, style: 'ZZ105', style_key: 'zz105', colour, size, cost, title: null, updated_at: '' });
const offer = (item_code: string, supplier_sku: string | null = null): CatalogueRow => ({ id: item_code, supplier_id: 'Ralawise', supplier: 'Ralawise', item_code, cost: 5, is_preferred: true, updated_at: '', product_name: null, title: null, min_qty: 1, stock_available: null, supplier_sku } as CatalogueRow);

describe('one way of writing colours and sizes', () => {
  it('treats the same thing the same and different things as different', () => {
    expect(rangeColour('Black/Black')).toBe('black'); expect(rangeColour('Sports Gray')).toBe('sportsgrey'); expect(rangeColour('Navy/White')).toBe(rangeColour('NAVY WHITE')); expect(rangeColour('Pink')).not.toBe(rangeColour('Hot Pink'));
    for (const [a, b] of [['2X Large', 'XXL'], ['LGE', 'Large'], ['Reg L', 'L'], ['ONE SIZE', ''], ['16.0', '16'], ['11-13', '1113']]) expect(rangeSize(a)).toBe(rangeSize(b));
    expect(rangeSize('10')).not.toBe(rangeSize('1')); expect(rangeSize('30')).toBe('30');
  });
});

describe('readRange', () => {
  it('Ralawise: every colour and size of the styles we sell, at the future price, and nothing else', () => {
    const r = readRange('ralawise', ral(['ZZ105BLACL', 'LGE BLACK ZZ105 HARBOUR SHIRT', 9], ['ZZ105LBLU2XL', '2XL L.BLUE ZZ105 HARBOUR SHIRT', 9.5], ['ZZ105FYEL', 'FLU. YELLOW ZZ105 HARBOUR SHIRT', 4], ['QQ900REDL', 'LGE RED QQ900 OTHER', 1], ['ZZ105FREE', 'XL RED ZZ105 X', 0]), styles, none, []);
    expect(r.rows.map((x) => [x.code, x.colour, x.size, x.cost])).toEqual([['ZZ105BLACL', 'Black', 'L', '9'], ['ZZ105LBLU2XL', 'Light Blue', '2XL', '9.5'], ['ZZ105FYEL', 'Fluorescent Yellow', 'One size', '4']]); expect(r).toMatchObject({ styles: 1, unread: 0 });
  });
  it('Ralawise: a longer style is not the shorter one, and a line that does not read clearly is left out', () => {
    const r = readRange('ralawise', ral(['RX01FBLACS', 'SML BLACK RX01F WOMENS POLO', 5], ['RX01BLACS', 'SML BLACK RX01 POLO', 5], ['ZZ105MBLACS', 'SML BLACK ZZ105M MENS', 5], ['ZZ105REDL', 'Pro polo', 5]), styles, none, []);
    expect(r.rows.map((x) => x.style)).toEqual(['RX01F', 'RX01']); expect(r.unread).toBe(2);
  });
  it('writes a colour our way when their code is already one of our items, unless it would be two of ours', () => {
    const g = ral(['ZZ105SPGYL', 'LGE SPORT GREY ZZ105 S', 5], ['ZZ105SPGYM', 'MED SPORT GREY ZZ105 S', 5], ['ZZ105NAVYL', 'LGE NAVY ZZ105 S', 5], ['ZZ105NAVYM', 'MED NAVY ZZ105 S', 5]);
    const r = readRange('ralawise', g, styles, new Map([['1_1', { colour: 'RS Sports Grey' }], ['ZZ105NAVYL', { colour: 'French Navy' }], ['ZZ105NAVYM', { colour: 'Navy' }]]), [{ supplier: 'R', item_code: '1_1', cost: '5', supplier_sku: 'ZZ105SPGYL' }, { supplier: 'R', item_code: 'ZZ105NAVYL', cost: '5' }, { supplier: 'R', item_code: 'ZZ105NAVYM', cost: '5' }]);
    expect(r.rows.map((x) => x.colour)).toEqual(['RS Sports Grey', 'RS Sports Grey', 'Navy', 'Navy']);
  });
  it('Prestige: style, colour and size columns, with the leg length on the end', () => {
    const g: Grid = [['SKU Code', 'Supplier Code', 'Colour', 'To Fit Size', 'To Fit Leg Length', 'Product Description', 'Customer Price'], ['A', 'zz105', 'BLACK/RED', 'XXL', '', 'Shirt', '7.5'], ['B', 'ZZ105', 'BLACK', '36', 'R', 'Trouser', 8], ['C', 'QQ1', 'BLACK', 'L', '', 'x', 8], ['D', 'ZZ105', 'BLACK', 'L', '', 'broken', 'x', 8]];
    expect(readRange('prestige', g, styles, none, []).rows.map((x) => [x.code, x.style, x.colour, x.size, x.cost])).toEqual([['A', 'ZZ105', 'Black/Red', 'XXL', '7.5'], ['B', 'ZZ105', 'Black', '36R', '8']]);
  });
  it("PenCarrie: keeps its own code to order with and the brand's code to recognise", () => {
    const g: Grid = [['prodcode', 'supprodcode', 'style', 'longcolour', 'size', 'price_sngl', 'styledescprint'], ['ZZ105 BLK L', 'ZZ105BLACL', 's', 'Black', 'L', 6, 'Shirt'], ['QQ1', 'QQ1RED', 's', 'Red', 'L', 6, 'x']];
    expect(readRange('pencarrie', g, styles, none, []).rows).toEqual([{ code: 'ZZ105 BLK L', alt: 'ZZ105BLACL', style: 'ZZ105', colour: 'Black', size: 'L', cost: '6', title: 'Shirt' }]);
  });
  it('gives nothing for a file with no colours and sizes, or the wrong file', () => { expect(readRange('orn', [['Code']], styles, none, []).rows).toEqual([]); expect(readRange('ralawise', [['a']], styles, none, []).rows).toEqual([]); });
});

describe('the range on the page', () => {
  const [style] = buildCatalogue([offer('ZZ105BLACL'), offer('9_1', 'ZZ105SPGYM')], [info('ZZ105BLACL', 'Black', 'Large'), info('9_1', 'Heather', 'Medium')], []);
  it('adds only what we do not hold, lined up with our own colours and sizes', () => {
    const g = rangeGrid(style, [row('ZZ105BLACL', 'BLACK', 'L'), row('P-BLK-L', 'Black/Black', 'LGE', 4, 'Prestige'), row('ZZ105BLACS', 'BLACK', 'S'), row('P-BLK-S', 'Black', 'Small', 4, 'Prestige'), row('ZZ105SPGYM', 'Sport Grey', 'M'), row('ZZ105WHITS', 'White', 'S')]);
    expect(g.count).toBe(2); expect(g.colours).toEqual(['Black', 'Heather', 'White']); expect(g.sizes).toEqual(['S', 'M', 'L']); expect(g.cells.get('black|S')?.rows.map((r) => r.supplier)).toEqual(['Prestige', 'Ralawise']);
  });
  it('finds a product by a colour only the suppliers list, without calling it ours', () => {
    const wide = new Map([['zz105', { colours: ['Black', 'Royal Blue'], sizes: ['S', 'M'] }]]), find = (q: string) => findProducts([style], { ...NO_FILTERS, q }, wide);
    expect(find('royal blue')[0]?.wider).toBe(true); expect(find('harbour royal medium')).toHaveLength(1); expect(find('royal 5xl')).toHaveLength(0); expect(find('royal black')).toHaveLength(0); expect(find('black')[0]?.wider).toBeUndefined();
  });
  it("matches an order's item to the supplier's real code, and never when two lines fit", () => {
    const [s] = buildCatalogue([], [info('9_2', 'Royal', 'Small')], []), item = s.items[0], no = new Set<string>();
    expect(findMatches(item, s, no, undefined, [row('ZZ105ROYAS', 'ROYAL', 'SML'), row('ZZ105HPNKS', 'Hot Pink', 'S')])).toMatchObject([{ kind: 'exact', code: 'ZZ105ROYAS', cost: 5 }]);
    expect(findMatches(item, s, no, undefined, [row('A', 'Royal', 'S'), row('B', 'Royal', 'S')])).toEqual([]); expect(findMatches(item, s, new Set(['9_2|Ralawise|A']), undefined, [row('A', 'Royal', 'S')])).toEqual([]);
  });
});
