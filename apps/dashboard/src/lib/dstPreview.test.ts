import { describe, expect, it } from 'vitest';
import { parseDst } from './dstPreview';

// builds a tiny DST: header + records (dx 10 right x4 = a line), a colour change, then another line, then the end
const rec = (b0: number, b1: number, b2: number) => [b0, b1, b2];
function file(records: number[][]): Uint8Array { const a = new Uint8Array(512 + records.length * 3); records.forEach((r, i) => a.set(r, 512 + i * 3)); return a; }

describe('dst preview', () => {
  it('reads stitches, colour changes and size', () => {
    // +9 +1 in x is 0x05 in b0 (x += 1 and += 9 = 10), y unchanged
    const f = file([rec(0x05, 0, 0x03), rec(0x05, 0, 0x03), rec(0x05, 0, 0x03), rec(0, 0, 0xc3), rec(0x05, 0, 0x03), rec(0x05, 0, 0x03), rec(0, 0, 0xf3)]);
    const p = parseDst(f)!;
    expect(p.colours).toBe(2); expect(p.blocks).toHaveLength(2); expect(p.width).toBe(50);
  });
  it('returns nothing for a file with no stitches', () => { expect(parseDst(new Uint8Array(512))).toBeNull(); expect(parseDst(file([rec(0, 0, 0xf3)]))).toBeNull(); });
});

import { safeUrl } from './proofSheet';
describe('picture links on the worksheet', () => {
  it('lets through web links and drawn PNG pictures, nothing else', () => {
    expect(safeUrl('https://x.test/a.png')).toBe('https://x.test/a.png');
    expect(safeUrl('data:image/png;base64,iVBORw0KGgo=')).toContain('data:image/png');
    expect(safeUrl('data:text/html;base64,PHNjcmlwdD4=')).toBe('');
    expect(safeUrl('javascript:alert(1)')).toBe('');
  });
});
