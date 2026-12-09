import { describe, expect, it } from 'vitest';
import type { OrderLineRow } from '../data/types';
import type { QueueRow } from './dispatch';
import type { ArtworkFileRow } from './proofs';
import { buildWorksheet, groupByLogo, worksheetHtml } from './worksheet';
import type { WorksheetDesignRow } from './worksheetDesigns';

const order = { order_ref: '#636924', customer_name: 'CPI Corporate Solutions', due_date: '2026-12-04T12:45:00Z' };
const ln = (o: Partial<OrderLineRow>): OrderLineRow => ({ id: 'l' + Math.random(), order_id: 'o1', sku: 'SKU', product_name: 'Vintage loose tee', colour: 'Magnet', size: 'Medium', qty_required: 1, qty_produced: 0, qty_shipped: 0, decoration_methods: [], decoration_placement: null, stitches_per_piece: null, qty_allocated_on_hand: 0, qty_allocated_incoming: 0, qty_shortage: 0, deco_line_id: '3739277986', ...o });
const art = (o: Partial<ArtworkFileRow>): ArtworkFileRow => ({ id: 'a' + Math.random(), order_id: 'o1', order_ref: '#636924', customer_name: null, due_date: null, deco_line_id: '3739277986', area: 'Back', process: 'dtf', version: 1, is_current: true, source: 'deconetwork', approval_status: 'pending', storage_status: 'stored', storage_path: 'p', file_format: 'png', stitch_count: null, width_mm: null, height_mm: null, placement: null, readable: null, has_deconetwork_proof: false, proof_url: null, thumbnail_url: null, note: null, created_by: null, created_at: '', stored_at: null, ...o });
const dq = { customer_po: 'PO-9', shipping_method: 'Tracked Courier Delivery', ship_to: 'Daniel Spooner\nCPI\nLeeds\nLS25 6PD', is_collection: false } as unknown as QueueRow;

describe('buildWorksheet', () => {
  it('groups the sizes of one garment under its item number, in size order, with a total', () => {
    const w = buildWorksheet(order, dq, [ln({ size: 'Large', qty_required: 3 }), ln({ size: 'Small', qty_required: 2 }), ln({ size: 'Medium', qty_required: 1 }), ln({ size: 'Medium', qty_required: 4 }), ln({ deco_line_id: '999', product_name: 'Hoodie', size: 'XL' })], []);
    expect(w.garments.map((g) => g.key)).toEqual(['3739277986', '999']);
    expect(w.garments[0].sizes).toEqual([{ size: 'Small', qty: 2 }, { size: 'Medium', qty: 5 }, { size: 'Large', qty: 3 }]); expect(w.garments[0].total).toBe(10); expect(w.units).toBe(11);
  });
  it('puts each current design on its garment and the rest on the order, ignoring old versions', () => {
    const w = buildWorksheet(order, dq, [ln({})], [art({ area: 'Left chest', process: 'embroidery', file_format: 'dst', stitch_count: 1258, width_mm: 50.5, height_mm: 11.4, placement: 'Left chest' }), art({ area: 'Back' }), art({ is_current: false, area: 'Old' }), art({ deco_line_id: null, area: 'Whole order' })]);
    expect(w.garments[0].designs.map((d) => d.area)).toEqual(['Left chest', 'Back']);   // embroidery first expect(w.orderDesigns.map((d) => d.area)).toEqual(['Whole order']);
    const e = w.garments[0].designs[0]; expect(e.size).toBe('5.05 x 1.14 cm'); expect(e.stitches).toBe(1258); expect(e.format).toBe('DST');
  });
  it('shows colour changes with the stitches, and pixel size when the print size is not known', () => {
    const w = buildWorksheet(order, dq, [ln({})], [art({ area: 'Left chest', process: 'embroidery', file_format: 'dst', stitch_count: 5231, colour_changes: 3, width_mm: 79.5, height_mm: 47.8 }), art({ area: 'Back', px_width: 800, px_height: 600 })]);
    const d = w.garments[0].designs; const emb = d.find((x) => x.area === 'Left chest')!, prt = d.find((x) => x.area === 'Back')!;
    expect(emb.colourChanges).toBe(3); expect(prt.colourChanges).toBeNull(); expect(prt.size).toBe('800 x 600 px (print size not recorded)');
    const html = worksheetHtml(w); expect(html).toContain('5,231'); expect(html).toContain('3 colour changes'); expect(html).not.toContain('0 colour change');
  });
  it('uses what the DecoNetwork production sheet says: thread colours, print colours, and a size or position when Flow has none', () => {
    const sheet = [
      { id: 'w1', order_id: 'o1', order_ref: '#636924', deco_line_id: '3739277986', product_code: 'BY454', product_name: 'Tee', side: 'Front', process: 'embroidery', process_label: 'EMBROIDERY', location: 'Left chest', size_text: null, width_mm: 50.5, height_mm: 11.4, top_mm: 98.8, left_mm: 33.5, stitch_count: 1258, thread_colours: [{ brand: 'Madeira Classic 40', code: '1110' }, { brand: 'Madeira Classic 40', code: '1278' }], image_colours: [] },
      { id: 'w2', order_id: 'o1', order_ref: '#636924', deco_line_id: '3739277986', product_code: 'BY454', product_name: 'Tee', side: 'Back', process: 'print', process_label: 'PRINTING', location: 'Back', size_text: null, width_mm: 30.3, height_mm: 19.8, top_mm: 9.6, left_mm: 139, stitch_count: null, thread_colours: [], image_colours: ['White', '#F7942D', 'red; background:url(x)'] }];
    const w = buildWorksheet(order, dq, [ln({ deco_line_id: '3739277986' })], [art({ area: 'Left chest', process: 'embroidery', file_format: 'dst' }), art({ area: 'Back', process: 'dtf' })], sheet);
    const e = w.garments[0].designs.find((x) => x.area === 'Left chest')!, p = w.garments[0].designs.find((x) => x.area === 'Back')!;
    expect(e.threads).toEqual(['Madeira Classic 40: 1110, 1278']); expect(e.size).toBe('5.05 x 1.14 cm'); expect(e.stitches).toBe(1258); expect(e.position).toBe('9.88 cm from the top, 3.35 cm from the left');
    expect(p.colours).toEqual(['White', '#F7942D', 'red; background:url(x)']);
    const html = worksheetHtml(w); expect(html).toContain('<b>Madeira Classic 40:</b> 1110, 1278'); expect(html).toContain('background:#F7942D'); expect(html).toContain('background:white');
    expect(html).not.toContain('style="background:red'); expect(html).not.toContain('style="background:url');   // odd text is shown as plain text, never put in a style
    expect((html.match(/class="sw"/g) ?? []).length).toBe(2);   // only White and the hex code get a swatch
    expect(w.gaps.join(' ')).not.toMatch(/Thread colours are not held/);
  });
  it('shows the file name from the DecoNetwork sheet, and falls back to the stored file name', () => {
    const sheet = [{ id: 'w1', order_id: 'o1', order_ref: '#636924', deco_line_id: '3739277986', product_code: null, product_name: null, side: 'Back', process: 'print', process_label: 'PRINTING', location: 'Collar: Back', size_text: '25.06cm x 10.82cm', width_mm: 250.6, height_mm: 108.2, top_mm: null, left_mm: null, stitch_count: null, thread_colours: [], image_colours: ['#FCFDFD'] }];
    const w = buildWorksheet(order, dq, [ln({ deco_line_id: '3739277986' })], [art({ area: 'Collar: Back', process: 'dtf' })], sheet.map((r) => ({ ...r, file_name: 'stockteam.EMB' })));
    expect(w.garments[0].designs[0].file).toBe('stockteam.EMB');
    expect(buildWorksheet(order, dq, [ln({ deco_line_id: '3739277986' })], [art({ area: 'Collar: Back', process: 'dtf' })], sheet).garments[0].designs[0].file).not.toBe('stockteam.EMB');
  });
  it('prefers the size on the DecoNetwork sheet (where the design is placed) over the artwork file\'s own canvas size', () => {
    const sheet = [{ id: 'w1', order_id: 'o1', order_ref: '#636924', deco_line_id: '3739277986', product_code: null, product_name: null, side: 'Back', process: 'print', process_label: 'PRINTING', location: 'Collar: Back', size_text: '25.06cm x 10.82cm', width_mm: 250.6, height_mm: 108.2, top_mm: null, left_mm: null, stitch_count: null, thread_colours: [], image_colours: ['#FCFDFD'] }];
    const w = buildWorksheet(order, dq, [ln({ deco_line_id: '3739277986' })], [art({ area: 'Collar: Back', process: 'dtf', width_mm: 280, height_mm: 140 })], sheet);
    expect(w.garments[0].designs[0].size).toBe('25.06 x 10.82 cm');
    expect(buildWorksheet(order, dq, [ln({ deco_line_id: '3739277986' })], [art({ area: 'Collar: Back', process: 'dtf', width_mm: 280, height_mm: 140 })]).garments[0].designs[0].size).toBe('28 x 14 cm');   // with no sheet, the file's size is used
  });
  it('shows a picture for an embroidery logo from a picture of the same logo on the same item, and never from another item', () => {
    const emb = art({ id: 'e1', area: 'Left chest', process: 'embroidery', file_format: 'dst' });
    const png = art({ id: 'p1', area: 'Left chest', process: 'dtf', thumbnail_url: 'https://x.test/logo.png' });
    const w = buildWorksheet(order, dq, [ln({})], [emb, png]);
    expect(w.garments[0].designs.find((d) => d.process === 'embroidery')!.picture).toBe('https://x.test/logo.png');
    const other = buildWorksheet(order, dq, [ln({})], [emb, art({ id: 'p2', deco_line_id: '999', area: 'Left chest', thumbnail_url: 'https://x.test/other.png' })]);
    expect(other.garments[0].designs[0].picture).toBe('');
  });
  it('draws a rule round each decoration block and prints the top bar in bold black', () => {
    const h = worksheetHtml(buildWorksheet(order, dq, [ln({})], [art({ area: 'Back', content_hash: 'h1' })]), new Date(), true);
    expect(h).toContain('class="lg"'); expect(h).toMatch(/\.bar\{background:#fff;color:#000;font-weight:bold/);
  });
  it('says when the sheet has not been read', () => {
    const w = buildWorksheet(order, dq, [ln({})], [art({ area: 'Left chest', process: 'embroidery' })]);
    expect(w.gaps.join(' | ')).toMatch(/Thread colours are not held for 1 embroidery design/); expect(w.gaps.join(' | ')).toMatch(/Garment pictures are not held/);
  });
  it('says what is missing instead of guessing it', () => {
    const w = buildWorksheet(order, dq, [ln({})], [art({ area: 'Left chest', process: 'embroidery' }), art({ area: 'Back' })]);
    const t = w.gaps.join(' | '); expect(t).toMatch(/2 of 2 designs have no size/); expect(t).toMatch(/no position/); expect(t).toMatch(/no stitch count/); expect(t).toMatch(/no picture/); expect(t).toMatch(/Garment pictures/);
    expect(buildWorksheet(order, dq, [ln({})], []).gaps[0]).toMatch(/No designs are held/);
  });
  it('leaves the delivery address off, and says when a customer collects', () => {
    const w = buildWorksheet(order, dq, [ln({})], []); expect('address' in w).toBe(false);
    const h = worksheetHtml(w); expect(h).not.toContain('LS25 6PD'); expect(h).not.toContain('DELIVERY ADDRESS');
    expect(buildWorksheet(order, { ...dq, is_collection: true } as QueueRow, [ln({})], []).collection).toBe(true);
    expect(worksheetHtml(buildWorksheet(order, { ...dq, is_collection: true } as QueueRow, [ln({})], []))).toContain('Customer collects');
  });
  it('puts the production order on the left and the dispatch date on the right of the top bar', () => {
    const h = worksheetHtml(buildWorksheet(order, dq, [ln({})], []));
    expect(h).toMatch(/<div class="bar"><span>ATAM PRODUCTION ORDER #: 636924<\/span><span>DISPATCH DATE: 04 Dec 2026<\/span><\/div>/);
  });
  it('lists embroidery first and print second, always, each under its own heading', () => {
    const w = buildWorksheet(order, dq, [ln({})], [art({ area: 'Back', process: 'dtf' }), art({ area: 'Left chest', process: 'embroidery', file_format: 'dst' }), art({ area: 'Arm', process: 'embroidery', file_format: 'dst' })]);
    expect(w.garments[0].designs.map((d) => d.area)).toEqual(['Arm', 'Left chest', 'Back']);
    const h = worksheetHtml(w); expect(h.indexOf('>EMBROIDERY<')).toBeGreaterThan(-1); expect(h.indexOf('>EMBROIDERY<')).toBeLessThan(h.indexOf('>PRINT<'));
  });
  it('shows the file name, without the Drive id in front', () => {
    const w = buildWorksheet(order, dq, [ln({})], [art({ area: 'Back', storage_path: 'drive/636924/3739277986/1L8842ObqRSfxL7nlCphLAafJMT4cK6CF-order-636924-3739277986-Back-DTF.png', file_format: 'png' })]);
    expect(w.garments[0].designs[0].file).toBe('order-636924-3739277986-Back-DTF.png'); expect(worksheetHtml(w)).toContain('order-636924-3739277986-Back-DTF.png');
  });
  it('uses a stored file as the picture when DecoNetwork gave no preview', () => {
    const f = art({ area: 'Back', thumbnail_url: null, file_format: 'png' });
    expect(buildWorksheet(order, dq, [ln({})], [f], [], { [f.id]: 'https://example.test/signed/back.png' }).garments[0].designs[0].picture).toBe('https://example.test/signed/back.png');
    expect(buildWorksheet(order, dq, [ln({})], [f]).garments[0].designs[0].picture).toBe('');
  });
  it('bolds the thread brand, drops the Position column, and calls the size column Decoration size', () => {
    const sheet = [{ id: 'w1', order_id: 'o1', order_ref: '#636924', deco_line_id: '3739277986', product_code: null, product_name: null, side: 'Front', process: 'embroidery', process_label: 'EMBROIDERY', location: 'Left chest', size_text: null, width_mm: 50, height_mm: 11, top_mm: 98, left_mm: 33, stitch_count: 1258, thread_colours: [{ brand: 'Madeira Classic 40', code: '1110' }, { brand: 'Madeira Classic 40', code: '1278' }], image_colours: [] }] as unknown as WorksheetDesignRow[];
    const h = worksheetHtml(buildWorksheet(order, dq, [ln({ deco_line_id: '3739277986' })], [art({ area: 'Left chest', process: 'embroidery', file_format: 'dst' })], sheet));
    expect(h).toContain('<b>Madeira Classic 40:</b> 1110, 1278');
    expect(h).toContain('<th>Decoration size</th>'); expect(h).not.toContain('<th>Position</th>');
  });
  it('keeps the threads in the order of the DecoNetwork sheet, and flags any that are not Madeira', () => {
    const sheet = [{ id: 'w1', order_id: 'o1', order_ref: '#636924', deco_line_id: '3739277986', product_code: null, product_name: null, side: 'Front', process: 'embroidery', process_label: 'EMBROIDERY', location: 'Left chest', size_text: null, width_mm: 50, height_mm: 11, top_mm: null, left_mm: null, stitch_count: 100,
      thread_colours: [{ brand: 'Madeira Classic 40', code: '1167' }, { brand: 'Gunold Poly', code: '3001', name: 'Red' }, { brand: 'Madeira Classic 40', code: '1297' }], image_colours: [] }];
    const w = buildWorksheet(order, dq, [ln({ deco_line_id: '3739277986' })], [art({ area: 'Left chest', process: 'embroidery', file_format: 'dst' })], sheet);
    const d = w.garments[0].designs[0];
    expect(d.threads).toEqual(['Madeira Classic 40: 1167', 'Gunold Poly: Red 3001', 'Madeira Classic 40: 1297']);   // never regrouped by brand
    expect(d.offBrand).toEqual(['Gunold Poly Red 3001']); expect(w.gaps.join(' | ')).toMatch(/not Madeira/); expect(worksheetHtml(w)).toContain('NOT MADEIRA: Gunold Poly Red 3001');
    const ok = buildWorksheet(order, dq, [ln({ deco_line_id: '3739277986' })], [art({ area: 'Left chest', process: 'embroidery', file_format: 'dst' })], [{ ...sheet[0], thread_colours: [{ brand: 'Madeira Classic 40', code: '1167' }] }]);
    expect(ok.garments[0].designs[0].offBrand).toEqual([]); expect(ok.gaps.join(' | ')).not.toMatch(/not Madeira/); expect(worksheetHtml(ok)).not.toContain('NOT MADEIRA');
  });
});
describe('worksheetHtml', () => {
  it('prints the order, the item number, the sizes and the designs, and escapes what it is given', () => {
    const w = buildWorksheet({ ...order, customer_name: '<b>Evil</b> & Co' }, dq, [ln({})], [art({ area: 'Back', thumbnail_url: 'javascript:alert(1)' }), art({ area: 'Chest', thumbnail_url: 'https://example.test/a.png' })]);
    const h = worksheetHtml(w, new Date('2026-11-24T10:00:00Z'));
    expect(h).toContain('ATAM PRODUCTION ORDER #: 636924'); expect(h).toContain('ITEM: 3739277986'); expect(h).not.toContain('Dispatch by'); expect(h).not.toContain('Tracked Courier Delivery'); expect(h).toContain('04 Dec 2026');
    expect(h).toContain('&lt;b&gt;Evil&lt;/b&gt; &amp; Co'); expect(h).not.toContain('<b>Evil</b>'); expect(h).toContain('https://example.test/a.png'); expect(h).not.toContain('javascript:alert'); expect(h).toContain('Not held in Flow');
  });
  it('credits no one but the system', () => { expect(worksheetHtml(buildWorksheet(order, dq, [ln({})], [])).toLowerCase()).not.toMatch(new RegExp(['cla', 'ude'].join('') + '|' + ['anthro', 'pic'].join(''))); });
});

describe('groupByLogo (decoration-led)', () => {
  const lines = [ln({ deco_line_id: '1', sku: 'RX101', product_name: 'Polo', colour: 'Navy', size: 'Medium', qty_required: 3 }), ln({ deco_line_id: '1', sku: 'RX101', product_name: 'Polo', colour: 'Navy', size: 'Large', qty_required: 2 }), ln({ deco_line_id: '2', sku: 'GD057', product_name: 'Hoodie', colour: 'Black', size: 'Small', qty_required: 4 })];
  const emb = (line: string, hash: string | null, o: Partial<ArtworkFileRow> = {}) => art({ deco_line_id: line, area: 'Left chest', process: 'embroidery', file_format: 'dst', content_hash: hash, storage_status: 'stored', ...o });
  it('shows one identical file, location and size once, with each garment, its code and its sizes', () => {
    const g = groupByLogo(buildWorksheet(order, dq, lines, [emb('1', 'h1', { width_mm: 80, height_mm: 40 }), emb('2', 'h1', { width_mm: 80, height_mm: 40 })]));
    expect(g.logos).toHaveLength(1); expect(g.loose).toHaveLength(0);
    expect(g.logos[0].uses.map((u) => u.key)).toEqual(['1', '2']); expect(g.logos[0].units).toBe(9); expect(g.logos[0].location).toBe('LEFT CHEST');
    expect(g.logos[0].uses[0].code).toBe('RX101'); expect(g.logos[0].uses[0].sizes).toEqual([{ size: 'Medium', qty: 3 }, { size: 'Large', qty: 2 }]); expect(g.applications).toBe(9);
  });
  it('treats sizes within 1 mm as the same and shows a range, but keeps further-apart sizes separate', () => {
    const near = groupByLogo(buildWorksheet(order, dq, lines, [emb('1', 'h1', { width_mm: 110.3, height_mm: 86 }), emb('2', 'h1', { width_mm: 110.3, height_mm: 86.3 })]));
    expect(near.logos).toHaveLength(1); expect(near.logos[0].sizeText).toBe('11.03 x 8.6–8.63 cm');
    const far = groupByLogo(buildWorksheet(order, dq, lines, [emb('1', 'h1', { width_mm: 80, height_mm: 40 }), emb('2', 'h1', { width_mm: 100, height_mm: 50 })]));
    expect(far.logos).toHaveLength(2); expect(far.logos.map((l) => l.no)).toEqual([1, 2]);
  });
  it('keeps the same file in a different location apart, and a garment with two decorations appears under each', () => {
    const g = groupByLogo(buildWorksheet(order, dq, lines, [emb('1', 'h1'), emb('1', 'h1', { area: 'Back' }), emb('2', 'h1')]));
    expect(g.logos).toHaveLength(2); expect(g.logos.map((l) => l.location).sort()).toEqual(['BACK', 'LEFT CHEST']);
    expect(g.logos.filter((l) => l.uses.some((u) => u.key === '1'))).toHaveLength(2); expect(g.applications).toBe(5 + 5 + 4);
  });
  it('does not merge a different file, or the same hash used for print and for embroidery', () => {
    const g = groupByLogo(buildWorksheet(order, dq, lines, [emb('1', 'h1'), emb('2', 'h2'), art({ deco_line_id: '2', area: 'Back', process: 'dtf', content_hash: 'h1', storage_status: 'stored' })]));
    expect(g.logos).toHaveLength(3);
  });
  it('leaves a design with no stored file on its garment and never guesses a match', () => {
    const g = groupByLogo(buildWorksheet(order, dq, lines, [emb('1', null), emb('2', null), emb('2', 'h9', { storage_status: 'pending' })]));
    expect(g.logos).toHaveLength(0); expect(g.loose.map((x) => x.key)).toEqual(['1', '2']); expect(g.loose[1].designs).toHaveLength(2);
  });
  it('lists embroidery before print, and numbers the decorations from 1', () => {
    const g = groupByLogo(buildWorksheet(order, dq, lines, [art({ deco_line_id: '1', process: 'dtf', content_hash: 'a', storage_status: 'stored' }), emb('1', 'z')]));
    expect(g.logos.map((l) => l.design.process)).toEqual(['embroidery', 'dtf']); expect(g.logos.map((l) => l.no)).toEqual([1, 2]);
  });
  it('prints numbered headers, the application counts, a size grid, and escapes names', () => {
    const w = buildWorksheet(order, dq, lines, [emb('1', 'h1', { storage_path: 'd-order-5-1-<b>x</b>-EMB.dst' }), emb('2', 'h1')]);
    const h = worksheetHtml(w, new Date('2026-12-03T10:00:00Z'), true);
    expect(h).toContain('01 | EMBROIDERY - LEFT CHEST'); expect(h).toContain('9 applications'); expect(h).toContain('9 garments / 9 decoration applications');
    expect(h).toContain('Code / item reference'); expect(h).toContain('RX101'); expect(h).toContain('<th class="c">Medium</th>'); expect(h).toContain('ALL ITEMS ON THIS ORDER');
    expect(h).not.toContain('<b>x</b>'); expect(h).not.toContain('NO STORED FILE'); expect(worksheetHtml(w)).not.toContain('01 | EMBROIDERY');
  });
  it('says so when designs have no stored file, and handles an empty order', () => {
    const h = worksheetHtml(buildWorksheet(order, dq, lines, [emb('1', null)]), new Date(), true); expect(h).toContain('DESIGNS WITH NO STORED FILE');
    expect(groupByLogo(buildWorksheet(order, dq, [], []))).toEqual({ logos: [], loose: [], applications: 0 });
  });
});
