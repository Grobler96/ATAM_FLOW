import { describe, expect, it } from 'vitest';
import { buildZip, crc32, groupForPack, tidyName, whereItGoes, type PackSource } from './packZip';

const f = (o: Partial<PackSource>): PackSource => ({ path: 'drive/1/a/x-a.dst', fileName: 'a.dst', area: 'Left Chest', process: 'embroidery', hash: 'h1', lineId: 'L1', widthMm: 82, heightMm: 25, stitches: 6856, designName: 'New_ABscaff_Blue___use_this.EMB', product: 'Polo', colours: [], ...o });

describe('pack zip', () => {
  it('turns the same design on several garments into one file named from the worksheet', () => {
    const g = groupForPack([f({}), f({ path: 'p2', lineId: 'L2', area: 'Right Arm' }), f({ path: 'p3', lineId: 'L3' })]);
    expect(g).toHaveLength(1); expect(g[0].name).toBe('New_ABscaff_Blue_use_this.dst'); expect(g[0].count).toBe(3); expect(g[0].garments).toBe(3); expect(g[0].places).toEqual(['Left Chest', 'Right Arm']); expect(g[0].paths).toEqual(['drive/1/a/x-a.dst', 'p2', 'p3']);
  });
  it('keeps different files that share a worksheet name apart, with a short suffix', () => {
    const g = groupForPack([f({}), f({ path: 'p2', hash: 'h2', fileName: 'b.dst', area: 'Back', widthMm: 89, heightMm: 27 })]);
    expect(g).toHaveLength(2); expect(new Set(g.map((x) => x.name)).size).toBe(2); expect(g.map((x) => x.name).join()).toContain('89x27mm');
  });
  it('says whether the name came from the worksheet', () => {
    expect(groupForPack([f({})])[0].fromSheet).toBe(true); expect(groupForPack([f({ designName: null })])[0].fromSheet).toBe(false);
  });
  it('falls back to the position and process when the worksheet gives no name', () => {
    expect(groupForPack([f({ designName: null, area: 'Right Sleeve (Long)', process: 'dtf', fileName: 'z.png' })])[0].name).toBe('Right_Sleeve_Long_dtf.png');
  });
  it('treats files with no hash as separate unless the path matches', () => {
    expect(groupForPack([f({ hash: null, path: 'a' }), f({ hash: null, path: 'b' })])).toHaveLength(2);
  });
  it('writes a where-it-goes sheet and a valid zip', () => {
    const g = groupForPack([f({})]); expect(whereItGoes('#1', g)).toContain('Goes on: Left Chest');
    const z = buildZip([{ name: 'a.txt', data: new TextEncoder().encode('hello') }], new Date(2026, 11, 14, 10, 0, 0));
    const v = new DataView(z.buffer); expect(v.getUint32(0, true)).toBe(0x04034b50); expect(v.getUint32(z.length - 22, true)).toBe(0x06054b50); expect(v.getUint16(z.length - 22 + 10, true)).toBe(1);
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926); expect(tidyName('Café logo (v2)')).toBe('Cafe_logo_v2');
  });
});
