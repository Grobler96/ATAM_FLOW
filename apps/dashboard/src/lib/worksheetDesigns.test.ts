import { describe, expect, it } from 'vitest';
import { isHexColour, matchWorksheetDesign, sheetPosition, swatchColour, threadLines, type WorksheetDesignRow } from './worksheetDesigns';

const d = (o: Partial<WorksheetDesignRow>): WorksheetDesignRow => ({ id: 'w' + Math.random(), order_id: 'o1', order_ref: '#1', deco_line_id: 'L1', product_code: null, product_name: null, side: 'Front', process: 'embroidery', process_label: 'EMBROIDERY', location: 'Left chest', size_text: null, width_mm: null, height_mm: null, top_mm: null, left_mm: null, stitch_count: null, thread_colours: [], image_colours: [], ...o });
const f = (o: Partial<{ order_ref: string; deco_line_id: string | null; area: string; process: string | null }> = {}) => ({ order_ref: '#1', deco_line_id: 'L1', area: 'Left Chest', process: 'embroidery', ...o });

describe('matching a worksheet design to an artwork area', () => {
  it('matches by location, ignoring case and punctuation', () => {
    const a = d({ location: 'Left chest' }), b = d({ location: 'Right sleeve' });
    expect(matchWorksheetDesign(f(), [b, a])).toBe(a);
    expect(matchWorksheetDesign(f({ area: 'Right Sleeve (Long)' }), [a, b])).toBe(b);   // the area name has extra words
  });
  it('matches a print area whose name holds the location ("Collar: Back" is the "Back" design)', () => {
    const back = d({ process: 'print', location: 'Back' }), front = d({ process: 'print', location: 'Front' });
    expect(matchWorksheetDesign(f({ area: 'Collar: Back', process: 'dtf' }), [front, back])).toBe(back);
  });
  it('keeps embroidery and print apart, and different items apart', () => {
    const e = d({ location: 'Back' }), p = d({ process: 'print', location: 'Back' });
    expect(matchWorksheetDesign(f({ area: 'Back', process: 'dtf' }), [e, p])).toBe(p);
    expect(matchWorksheetDesign(f({ area: 'Back' }), [e, p])).toBe(e);
    expect(matchWorksheetDesign(f({ deco_line_id: 'L2' }), [e])).toBeNull();
    expect(matchWorksheetDesign(f({ order_ref: '#2' }), [e])).toBeNull();
  });
  it('one candidate on the item is taken; several with no fitting location are left alone', () => {
    const only = d({ location: 'Somewhere else' });
    expect(matchWorksheetDesign(f(), [only])).toBe(only);
    expect(matchWorksheetDesign(f(), [d({ location: 'Hem' }), d({ location: 'Neck' })])).toBeNull();
  });
});
describe('showing what the sheet says', () => {
  it('groups thread codes by brand', () => {
    expect(threadLines(d({ thread_colours: [{ brand: 'Madeira Classic 40', code: '1110' }, { brand: 'Madeira Classic 40', code: '1278' }, { brand: 'Isacord', code: '0010' }] }))).toEqual(['Madeira Classic 40: 1110, 1278', 'Isacord: 0010']);
    expect(threadLines(d({ thread_colours: [{ brand: 'Madeira Classic 40', name: 'Blue Ink', code: '1167' }, { brand: 'Madeira Classic 40', name: 'Cyan', code: '1295' }, { brand: 'Default', name: 'White', code: '9' }] }))).toEqual(['Madeira Classic 40: Blue Ink 1167, Cyan 1295', 'Default: White 9']);   // names shown when the sheet gives them
    expect(threadLines(d({}))).toEqual([]);
  });
  it('only real colours become a swatch', () => {
    expect(isHexColour('#F7942D')).toBe(true); expect(isHexColour('#F7942')).toBe(false);
    expect(swatchColour('#F7942D')).toBe('#F7942D'); expect(swatchColour('White')).toBe('white'); expect(swatchColour('red; background:url(x)')).toBeNull(); expect(swatchColour('Pantone 123')).toBeNull();
  });
  it('says the position in plain words, only when both numbers are known', () => {
    expect(sheetPosition({ top_mm: 98.8, left_mm: 33.5 })).toBe('9.88 cm from the top, 3.35 cm from the left'); expect(sheetPosition({ top_mm: 98.8, left_mm: null })).toBeNull();
  });
});
