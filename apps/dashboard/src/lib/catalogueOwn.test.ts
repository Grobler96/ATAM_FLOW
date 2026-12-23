import { describe, expect, it } from 'vitest';
import { ownProductRows } from './catalogueOwn';
const f = { name: 'Our tote', style: 'tote 1', type: 'Bags', colours: 'Navy, Light Blue, navy', sizes: 'S,M' };
describe('ownProductRows', () => {
  it('makes one item for each colour and size, once', () => { expect(ownProductRows(f).rows.map((r) => r.sku)).toEqual(['TOTE1-NAVY-S', 'TOTE1-NAVY-M', 'TOTE1-LIGHTBLUE-S', 'TOTE1-LIGHTBLUE-M']); });
  it('allows a product with no colour or size', () => { expect(ownProductRows({ ...f, colours: '', sizes: '' }).rows).toMatchObject([{ sku: 'TOTE1', colour: null, size: null }]); });
  it('asks for a name and a code, and refuses codes that would clash', () => { expect(ownProductRows({ ...f, name: ' ' }).error).toMatch(/name/); expect(ownProductRows({ ...f, style: '' }).error).toMatch(/style code/); expect(ownProductRows({ ...f, sizes: '7/8, 78' }).error).toMatch(/same item code/); });
});
