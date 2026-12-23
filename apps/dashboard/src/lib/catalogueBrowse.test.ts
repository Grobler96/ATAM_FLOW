import { describe, expect, it } from 'vitest';
import type { CatalogueRow } from '../data/types';
import { buildCatalogue, comparePrices, compareSizes, findProducts, itemState, kindOf, NO_FILTERS, readTitle, sizeLabel, type ItemInfoRow } from './catalogueBrowse';
import { codeForSize, findMatches, learnSpelling, rejectionKey } from './catalogueMatch';
import { colourPair, hexOf } from './catalogueColour';

const offer = (item_code: string, supplier: string, cost: number | null, o: Partial<CatalogueRow> = {}): CatalogueRow => ({ id: item_code + supplier, supplier_id: supplier, supplier, item_code, cost, is_preferred: true, updated_at: '2026-12-01', product_name: null, title: null, min_qty: 1, stock_available: null, supplier_sku: null, ...o });
const info = (sku: string, o: Partial<ItemInfoRow> = {}): ItemInfoRow => ({ sku, style: null, product_name: null, garment_type: null, brand: null, colour: null, size: null, is_hidden: false, is_own: false, on_orders: 0, order_count: 0, ...o });
const want = (sku: string, qty: number, o = {}) => ({ sku, style: null, product_name: null, colour: null, size: null, qty_needed: qty, order_count: 1, order_refs: ['#1'], usual_supplier: null, ...o });
const nav = { product_name: 'Navigate short sleeve polo', colour: 'Navy/French Blue', garment_type: 'Polos' };
const RG = () => buildCatalogue([offer('RG596NYFBL', 'Ralawise', 5.95), offer('RG596NYFBM', 'Ralawise', 5.95)],
  [info('RG596NYFBL', { ...nav, size: 'Large' }), info('RG596NYFBM', { ...nav, size: 'Medium' }), info('270725196_1', { ...nav, garment_type: null, style: 'RG596', size: 'Large', on_orders: 48 }), info('270725196_2', { ...nav, garment_type: null, style: 'RG596', size: 'Small', on_orders: 22 })],
  [want('270725196_1', 48), want('270725196_2', 22)]);

describe('grouping items into products', () => {
  it('files an item with no style under the style its code and name point to', () => { const s = RG(); expect(s).toHaveLength(1); expect(s[0]).toMatchObject({ code: 'RG596', type: 'Polos', shape: 'polo', needed: 2, onOrders: 70, from: 5.95 }); expect(s[0].sizes).toEqual(['S', 'M', 'L']); expect(s[0].colours).toEqual(['Navy/French Blue']); });
  it('reads Uneek titles', () => { expect(readTitle('UC101 - Black - Small - 220GSM Classic Poloshirt')).toEqual({ style: 'UC101', colour: 'Black', size: 'Small', name: '220GSM Classic Poloshirt' }); expect(readTitle('COOL T-SHIRT FRENCH NAVY XS')).toBeNull(); expect(buildCatalogue([offer('101BKSM', 'Uneek', 2.8, { title: 'UC101 - Black - Small - 220GSM Classic Poloshirt' })], [], [])[0]).toMatchObject({ code: 'UC101', type: 'Polos', name: '220GSM Classic Poloshirt', sizes: ['S'] }); });
  it('groups by name when there is no style at all, and keeps nameless items apart', () => { const s = buildCatalogue([], [info('A1', { product_name: 'Care UK Bunting' }), info('A2', { product_name: 'Care UK Bunting' }), info('Z1'), info('Z2')], []); expect(s.map((x) => x.items.length).sort()).toEqual([1, 1, 2]); });
  it('does not name a style after a garment the customer supplied', () => { const s = buildCatalogue([], [info('X1', { style: 'GD001', product_name: 'Own Product Supplied - T-Shirt' }), info('X2', { style: 'GD001', product_name: 'Softstyle adult ringspun t-shirt' })], []); expect(s[0].name).toBe('Softstyle adult ringspun t-shirt'); });
  it('sorts sizes the way people read them', () => { expect(['2XL', 'S', 'XL', '10', '8', 'M', '3 yrs'].sort(compareSizes)).toEqual(['3 yrs', '8', '10', 'S', 'M', 'XL', '2XL']); expect(sizeLabel('X Large')).toBe('XL'); expect(sizeLabel('ONE SIZE')).toBe('One size'); });
  it('works out the kind of garment', () => { expect(kindOf('Softstyle ringspun t-shirt', null)).toEqual({ type: 'T-shirts', shape: 'tee' }); expect(kindOf('Portwest Hi-Vis Polo', null).shape).toBe('polo'); expect(kindOf('Mens Long Sleeve T-shirt', 'T-shirts').shape).toBe('long'); expect(kindOf('Name badge', 'Badges').shape).toBe('box'); expect(kindOf('Mystery', null)).toEqual({ type: 'Other', shape: 'box' }); });
});

describe('the state of an item', () => {
  const one = (offers: CatalogueRow[], setUp = [] as ReturnType<typeof want>[]) => itemState(buildCatalogue(offers, [info('A')], setUp)[0].items[0]);
  it('is needed, unlinked, dearer than it could be, or fine', () => { expect(one([], [want('A', 3)])).toBe('needed'); expect(one([])).toBe('none'); expect(one([offer('A', 'P', 5), offer('A', 'R', 4, { is_preferred: false })])).toBe('dear'); expect(one([offer('A', 'P', 4), offer('A', 'R', 4, { is_preferred: false })])).toBe('ok'); });
});

describe('searching', () => {
  const styles = buildCatalogue([offer('RX101NAVYL', 'Ralawise', 2.89), offer('RX101NAVYL', 'Prestige', 2.89, { is_preferred: false, supplier_sku: 'RX101MNAVL' }), offer('RX101NAVYXL', 'Ralawise', 2.89), offer('RX101REDDL', 'Ralawise', 2.89)],
    [info('RX101NAVYL', { style: 'RX101', product_name: 'Pro polo', colour: 'Navy', size: 'Large' }), info('RX101NAVYXL', { style: 'RX101', product_name: 'Pro polo', colour: 'Navy', size: 'X Large' }), info('RX101REDDL', { style: 'RX101', product_name: 'Pro polo', colour: 'Red', size: 'Large' }), info('H1', { product_name: 'Old hoodie', is_hidden: true })], []);
  const hits = (f: object) => findProducts(styles, { ...NO_FILTERS, ...f }).flatMap((x) => x.items.map((i) => i.sku)).sort();
  it('needs every word, and a size word means that size only', () => { expect(hits({ q: 'navy polo large' })).toEqual(['RX101NAVYL']); expect(hits({ q: 'navy polo xl' })).toEqual(['RX101NAVYXL']); });
  it('finds a supplier’s own code', () => { expect(hits({ q: 'rx101mnavl' })).toEqual(['RX101NAVYL']); });
  it('filters by supplier, colour and several suppliers', () => { expect(hits({ supplier: 'Prestige' })).toEqual(['RX101NAVYL']); expect(hits({ family: 'Red' })).toEqual(['RX101REDDL']); expect(hits({ show: 'shared' })).toEqual(['RX101NAVYL']); });
  it('leaves hidden items out until asked', () => { expect(hits({ q: 'hoodie' })).toEqual([]); expect(hits({ show: 'hidden' })).toEqual(['H1']); });
});

describe('matching an item to a supplier', () => {
  const at = (sku: string, rejected: string[] = []) => { const s = RG()[0]; return findMatches(s.items.find((i) => i.sku === sku)!, s, new Set(rejected)); };
  it('finds the supplier’s own item with the same style, colour and size', () => { expect(at('270725196_1')).toMatchObject([{ kind: 'exact', supplier: 'Ralawise', code: 'RG596NYFBL', cost: 5.95 }]); });
  it('works out a code from the other sizes, and says where the price came from', () => { expect(at('270725196_2')[0]).toMatchObject({ kind: 'built', code: 'RG596NYFBS', cost: 5.95 }); expect(at('270725196_2')[0].pricedFrom).not.toBeNull(); });
  it('does not offer a match somebody has already turned down', () => { expect(at('270725196_1', [rejectionKey('270725196_1', 'Ralawise', 'RG596NYFBL')]).some((m) => m.code === 'RG596NYFBL' && m.kind === 'exact')).toBe(false); });
  it('marks a colour worded differently as close, never a different colour', () => { const s = buildCatalogue([offer('U1', 'Uneek', 3), offer('U2', 'Uneek', 3)], [info('U1', { style: 'UC5', colour: 'Heather', size: 'S' }), info('U2', { style: 'UC5', colour: 'Red', size: 'S' }), info('9999999_1', { style: 'UC5', colour: 'Heather Grey', size: 'Small' })], [])[0]; expect(findMatches(s.items.find((i) => i.sku === '9999999_1')!, s, new Set())).toMatchObject([{ kind: 'close', code: 'U1' }]); });
  it('never suggests a DecoNetwork number as a supplier code', () => { const s = buildCatalogue([offer('8888888_1', 'R', 3)], [info('8888888_1', { style: 'Q1', colour: 'Red', size: 'S' }), info('9999999_1', { style: 'Q1', colour: 'Red', size: 'S' })], [])[0]; expect(findMatches(s.items.find((i) => i.sku === '9999999_1')!, s, new Set())).toEqual([]); });
  it('never takes pink for hot pink', () => { const s = buildCatalogue([offer('P1', 'U', 3)], [info('P1', { style: 'UC5', colour: 'Pink', size: 'S' }), info('9999999_1', { style: 'UC5', colour: 'Hot Pink', size: 'S' })], [])[0]; expect(findMatches(s.items.find((i) => i.sku === '9999999_1')!, s, new Set())).toEqual([]); });
  it('writes a size the way that supplier writes it', () => { const st = buildCatalogue([offer('502BKLR', 'U', 7), offer('502RYSM', 'U', 7), offer('502RYLR', 'U', 7)], [info('502BKLR', { style: 'UC502', colour: 'Black', size: 'Large' }), info('502RYSM', { style: 'UC502', colour: 'Royal', size: 'Small' }), info('502RYLR', { style: 'UC502', colour: 'Royal', size: 'Large' }), info('9999999_1', { style: 'UC502', colour: 'Black', size: 'Small' })], []); expect(findMatches(st[0].items.find((i) => i.sku === '9999999_1')!, st[0], new Set(), learnSpelling(st))[0].code).toBe('502BKSM'); });
  it('swaps sizes only when the code plainly ends in the size', () => { expect(codeForSize('SN131NYNY10', '10', '8')).toBe('SN131NYNY8'); expect(codeForSize('1288.BKRD.M', 'M', 'XS')).toBe('1288.BKRD.XS'); expect(codeForSize('RX101MBLKXXL', '2XL', '3XL')).toBe('RX101MBLKXXXL'); expect(codeForSize('RG596NYFB2XL', '2XL', 'S')).toBe('RG596NYFBS'); expect(codeForSize('ABC2XL', 'L', 'M')).toBeNull(); expect(codeForSize('T501OBR36', '36', '38')).toBe('T501OBR38'); expect(codeForSize('KK188MBLK15.5', '15.5', '14.5')).toBe('KK188MBLK14.5'); expect(codeForSize('KK188MBLK15.5', '15.5', '16')).toBeNull(); expect(codeForSize('2001.NV.32', '32', '34')).toBe('2001.NV.34'); expect(codeForSize('TC059BWHI/NAV7/8', '7-8', '9-10')).toBeNull(); expect(codeForSize('KK188MBLK15.5', '5', '6')).toBeNull(); expect(codeForSize('AB123', '3', '4')).toBeNull(); expect(codeForSize('AB-RED', 'L', 'M')).toBeNull(); });
});

describe('a price file before it is saved', () => { it('says what is new, up, down and the same', () => { expect(comparePrices([{ item_code: 'A', cost: '5' }, { item_code: 'B', cost: '3' }, { item_code: 'C', cost: '2' }, { item_code: 'D', cost: '1' }], [offer('A', 'Ral', 4), offer('B', 'Ral', 4), offer('C', 'Ral', 2), offer('D', 'Other', 9)], 'ral')).toEqual({ fresh: 1, up: [{ code: 'A', from: 4, to: 5 }], down: [{ code: 'B', from: 4, to: 3 }], same: 1 }); }); });
describe('colours', () => { it('draws supplier colour names', () => { expect(hexOf('New French Navy')).toBe(hexOf('French Navy')); expect(hexOf('Zesty Blue')).toBe(hexOf('Blue')); expect(colourPair('Navy/Navy')[1]).toBeNull(); expect(colourPair('Black/Red')[1]).toBe(hexOf('Red')); }); });
