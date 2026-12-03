import { describe, expect, it } from 'vitest';
import { itemsToLink, itemsToLinkCsv, parseLinks } from './supplierCodeLink';
import { parseRalawise, type Grid, type InternalLine } from './priceFiles';

const line = (sku: string, colour: string, size: string): InternalLine => ({ sku, product_code: 'JH501', colour, size, supplier: 'Ralawise' });
describe('items to link', () => {
  it('lists the items not yet in the catalogue, once each, in style/colour/size order', () => {
    const l = [line('2_1', 'New French Navy', 'Medium'), line('2_1', 'New French Navy', 'Medium'), line('2_2', 'Black', 'Large'), line('2_3', 'Black', 'Small')];
    const items = itemsToLink(l, new Set(['2_3']));
    expect(items.map((i) => i.sku)).toEqual(['2_2', '2_1']);
    expect(itemsToLinkCsv(items).split('\n')[0]).toBe('Item code,Style code,Colour,Size,Supplier,Ralawise code');
    expect(itemsToLinkCsv(items).split('\n')[1]).toBe('2_2,JH501,Black,Large,Ralawise,');
  });
});
describe('reading the codes file back', () => {
  it('keeps filled rows, counts blank ones, and refuses odd codes and conflicts', () => {
    const r = parseLinks('Item code,Style code,Colour,Size,Supplier,Ralawise code,How sure\n2_1,JH501,x,M,Ralawise,JH501NFNAM,exact\n2_2,JH501,x,L,Ralawise,,no colour match\n2_3,JH501,x,S,Ralawise,bad code!,\n2_4,JH501,x,S,Ralawise,JH501AAAAS,\n2_4,JH501,x,S,Ralawise,JH501BBBBS,');
    expect([...r.links]).toEqual([['2_1', 'JH501NFNAM'], ['2_4', 'JH501AAAAS']]);
    expect(r.blank).toBe(1);
    expect(r.problems.join(' ')).toContain('"badcode!" does not look like');
    expect(r.problems.join(' ')).toContain('twice with different codes');
  });
  it('needs the two columns', () => { expect(parseLinks('a,b\n1,2').problems.length).toBe(2); });
});
describe('price file with a codes file', () => {
  const grid: Grid = [['Product', 'Description', 'CTN'], ['JH501NFNAM', 'Hoodie New French Navy M', 7.5], ['JH501NFNAL', 'Hoodie New French Navy L', 7.5]];
  it('prices an item from the row whose code a person chose, and says when a code is not in the file', () => {
    const known = new Set(['2_1', '2_2']); const links = new Map([['2_1', 'jh501nfnam'], ['2_2', 'ZZ999']]);
    const r = parseRalawise(grid, 'Ralawise', known, [line('2_1', 'Navy', 'Medium'), line('2_2', 'Navy', 'Large')], links);
    expect(r.rows).toEqual([{ supplier: 'Ralawise', item_code: '2_1', cost: '7.5', supplier_sku: 'JH501NFNAM', title: 'Hoodie New French Navy M' }]);
    expect(r.notes.join(' ')).toContain('1 item linked from your codes file');
    expect(r.notes.join(' ')).toContain('2_2 → ZZ999');
  });
});
