'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseWorksheet } = require('../worksheet-facts.js');

// the text pieces pdf.js gives for DecoNetwork's sample worksheet (order 636924), in reading order
const PIECES = ['PRODUCTION ORDER #:', '636924', 'DELIVERY ADDRESS', 'CPI Corporate Solutions', '1 First Avenue Sherburn Industrial Park, Sherburn', 'Leeds', 'North Yorkshire', 'LS25 6PD', 'United Kingdom', 'Daniel Spooner', 'Dispatch date:', 'Dec 04,', '2026', 'Dispatch by:', 'Tracked Courier Delivery', 'ORDER NOTES', 'Assigned To:', 'Printed Off', 'ITEM: 3739277986', '(BY454) Vintage loose tee', 'COLOUR', 'Magnet', 'SIZE', 'QTY', 'Medium', '1', 'Tot.:', '1', 'FRONT', 'BACK', 'EXTRA OPTIONS', 'Front Designs', 'EMBROIDERY', 'SIZE & POSITION', 'Size:', '5.05cm x 1.14cm', 'Location:', 'Left chest', 'Top:', '9.88cm', 'Left:', '3.35cm', 'OTHER DETAILS', 'Colorway Colours', '[Madeira Classic 40]: (1110)', '[Madeira Classic 40]: (1278)', '[Madeira Classic 40]: (1412)', '[Madeira Classic 40]: (1246)', 'Stitch Count:', '1258', 'Back Designs', 'PRINTING', 'SIZE & POSITION', 'Size:', '3.03cm x 1.98cm', 'Location:', 'Back', 'Top:', '0.96cm', 'Left:', '13.9cm', 'OTHER DETAILS', 'Mapped Colours', 'White', '#F7942D', '#F063A4', '#7558A5', '#09AEAD', 'Page 1/1'];

function check(r) {
  assert.equal(r.ok, true); assert.equal(r.order, '636924'); assert.equal(r.items.length, 1);
  const it = r.items[0]; assert.equal(it.item_id, '3739277986'); assert.equal(it.product_code, 'BY454'); assert.equal(it.product_name, 'Vintage loose tee'); assert.equal(it.designs.length, 2);
  const [e, p] = it.designs;
  assert.equal(e.side, 'Front'); assert.equal(e.process, 'embroidery'); assert.equal(e.location, 'Left chest'); assert.equal(e.width_mm, 50.5); assert.equal(e.height_mm, 11.4); assert.equal(e.top_mm, 98.8); assert.equal(e.left_mm, 33.5); assert.equal(e.stitch_count, 1258);
  assert.deepEqual(e.thread_colours, [1110, 1278, 1412, 1246].map((c) => ({ brand: 'Madeira Classic 40', code: String(c) }))); assert.deepEqual(e.image_colours, []);
  assert.equal(p.side, 'Back'); assert.equal(p.process, 'print'); assert.equal(p.process_label, 'PRINTING'); assert.equal(p.location, 'Back'); assert.equal(p.width_mm, 30.3); assert.equal(p.height_mm, 19.8); assert.equal(p.stitch_count, null);
  assert.deepEqual(p.image_colours, ['White', '#F7942D', '#F063A4', '#7558A5', '#09AEAD']); assert.deepEqual(p.thread_colours, []);
  assert.deepEqual(r.warnings, []);
}

test('the sample worksheet, as separate text pieces', () => check(parseWorksheet(PIECES)));
test('the same text with a line per piece', () => check(parseWorksheet(PIECES.join('\n'))));
test('the same text with " | " between pieces', () => check(parseWorksheet(PIECES.join(' | '))));
test('the same text run together with only spaces: it is broken at the labels', () => {
  const r = parseWorksheet(PIECES.join(' '));
  assert.equal(r.ok, true); assert.equal(r.order, '636924'); assert.equal(r.items[0].designs.length, 2);
  assert.equal(r.items[0].designs[0].stitch_count, 1258); assert.equal(r.items[0].designs[0].thread_colours.length, 4);
  assert.deepEqual(r.items[0].designs[1].image_colours.filter((c) => c.startsWith('#')), ['#F7942D', '#F063A4', '#7558A5', '#09AEAD']);
});
test('labels and values in one piece ("Size: 5.05cm x 1.14cm")', () => {
  const merged = PIECES.reduce((a, t, i) => { if (/^(Size:|Location:|Top:|Left:|Stitch Count:)$/.test(PIECES[i - 1] || '') ) { a[a.length - 1] += ' ' + t; } else a.push(t); return a; }, []);
  check(parseWorksheet(merged));
});
test('several items, and several designs on one side', () => {
  const t = ['PRODUCTION ORDER #:', '700001', 'ITEM: 111111', '(AA1) Polo', 'Front Designs', 'EMBROIDERY', 'SIZE & POSITION', 'Size:', '4cm x 2cm', 'Location:', 'Left chest', 'OTHER DETAILS', 'Colorway Colours', '[Isacord 40]: (0010)', 'Stitch Count:', '900',
    'PRINTING', 'SIZE & POSITION', 'Size:', '10cm x 10cm', 'Location:', 'Right chest', 'OTHER DETAILS', 'Mapped Colours', '#000000', 'Back Designs', 'PRINTING', 'SIZE & POSITION', 'Size:', '30cm x 20cm', 'Location:', 'Back', 'OTHER DETAILS', 'Mapped Colours', 'Black', 'White',
    'ITEM: 222222', '(BB2) Hoodie', 'Front Designs', 'EMBROIDERY', 'SIZE & POSITION', 'Size:', '5cm x 5cm', 'Location:', 'Left chest', 'OTHER DETAILS', 'Colorway Colours', '[Isacord 40]: (0010)', '[Isacord 40]: (0600)', 'Stitch Count:', '1,500', 'Page 1/1'];
  const r = parseWorksheet(t);
  assert.equal(r.items.length, 2); assert.equal(r.items[0].designs.length, 3); assert.equal(r.items[1].designs.length, 1);
  assert.deepEqual(r.items[0].designs.map((d) => d.location), ['Left chest', 'Right chest', 'Back']); assert.deepEqual(r.items[0].designs.map((d) => d.side), ['Front', 'Front', 'Back']);
  assert.deepEqual(r.items[0].designs[1].image_colours, ['#000000']); assert.deepEqual(r.items[0].designs[2].image_colours, ['Black', 'White']);
  assert.equal(r.items[1].item_id, '222222'); assert.equal(r.items[1].designs[0].stitch_count, 1500); assert.equal(r.items[1].designs[0].thread_colours.length, 2);
});
test('what it cannot place is reported, not guessed', () => {
  const r = parseWorksheet(['PRODUCTION ORDER #:', '1', 'ITEM: 333333', '(CC3) Tee', 'Front Designs', 'EMBROIDERY', 'SIZE & POSITION', 'Size:', '4cm x 2cm', 'OTHER DETAILS']);
  assert.equal(r.ok, true); assert.ok(r.warnings.some((w) => /no thread colours/.test(w))); assert.ok(r.warnings.some((w) => /no location/.test(w)));
});
test('a page with no items is refused in plain words', () => {
  assert.match(parseWorksheet('Just some other PDF text').error, /no items/);
  assert.match(parseWorksheet('').error, /no items/);
});
