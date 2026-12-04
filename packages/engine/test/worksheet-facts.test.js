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
  assert.deepEqual(e.thread_colours, [1110, 1278, 1412, 1246].map((c) => ({ brand: 'Madeira Classic 40', name: null, code: String(c) }))); assert.deepEqual(e.image_colours, []);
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

// ---- the layout DecoNetwork's sheets have now (seen on real orders 637001 and 637010, with the customer's details removed) ----
const REAL_ONE = 'PRODUCTION ORDER #: 637001\nDue date: Dec 11, 2026\nShip by: Tracked Courier Delivery\nITEM: 3756879426 (GD001) Softstyle™ adult ringspun t-shirt\nCOLOR\nBlack\nSIZE QTY\nLarge 1\nTot.: 1\nFRONT BACK\nFront Designs\nPROCESS:EMBROIDERY SIZE & POSITION\nDesign File Name:\nDesign Size:8.22cm x 2.53cm\nDecoration Location:Left Chest\nOTHER DETAILS\nColorway Colors\n[Madeira Classic 40]: (1297)\n[Madeira Classic 40]: (1001)\nStitch Count: 6856\nBack Designs\nPROCESS:PRINTING SIZE & POSITION\nDesign File Name:\nDesign Size:25.06cm x 10.82cm\nDecoration Location:Collar: Back\nOTHER DETAILS\nMapped Colors\n#FCFDFD\n#FDC003\nPage 1/1';
const REAL_MANY = 'PRODUCTION ORDER #: 700010\nDue date: Dec 15, 2026\nShip by: Royal Mail - Tracked 48 - 2-\n3 Day Delivery\nITEM: 3759996546 (RX101) Sample Co - Pro polo\nCOLOR\nBlack\nSIZE QTY\n2X Large 5\nTot.: 5\nFRONT\nFront Designs\nPROCESS:EMBROIDERY SIZE & POSITION\nDesign File Name:\nDesign Size:10.03cm x 3.78cm\nDecoration Location:Left Chest\nFule Name:\nSample_logo.EMB\nOTHER DETAILS\nColorway Colors\n[Madeira Classic 40]: Blue Ink (1167)\n[Madeira Classic 40]: Cyan (1295)\n[Madeira Classic 40]: Forget-Me-Not\n(1133)\n[Default]: White (9)\nStitch Count: 3645\nITEM: 3759997871 (RX301) Sample Co - Pro sweatshirt\nPage 1/4\n\nCOLOR\nBlack\nSIZE QTY\n2X Large 1\nTot.: 1\nFRONT\nFront Designs\nPROCESS:EMBROIDERY SIZE & POSITION\nDesign File Name:\nDesign Size:10.03cm x 3.78cm\nDecoration Location:Left Chest\nOTHER DETAILS\nColorway Colors\n[Madeira Classic 40]: Blue Ink (1167)\nStitch Count: 3645\nITEM: 3759999031 (R209X) Sample Co - Core softshell jacket\nCOLOR\nBlack\nSIZE QTY\n2X Large 1\nTot.: 1\nFRONT\nPage 2/4\n\nFront Designs\nPROCESS:EMBROIDERY SIZE & POSITION\nDesign File Name:\nDesign Size:10.03cm x 3.78cm\nDecoration Location:Left Chest\nOTHER DETAILS\nColorway Colors\n[Madeira Classic 40]: Cyan (1295)\nStitch Count: 3645\nITEM: 3759999586 (YK001) Sample Co - Hi-vis waistcoat (HVW100)\nCOLOR\nYellow\nSIZE QTY\n2X Large 1\nTot.: 1\nBACK\nBack Designs\nPROCESS:PRINTING SIZE & POSITION\nDesign File Name:\nDesign Size:19.98cm x 7.62cm\nDecoration Location:back\nFule Name: Sample_vest_200mm.pdf\nOTHER DETAILS\nMapped Colors\n#034E8F\n#0D62AD\n#0098DA\n#007FB5\nITEM: 3760000041 (BC045) Sample Co - Original cuffed beanie\nCOLOR\nBlack\nSIZE QTY\nONE SIZE 1\nTot.: 1\nBACK\nPage 3/4\n\nBack Designs\nPROCESS:EMBROIDERY SIZE & POSITION\nDesign File Name:\nDesign Size:8.89cm x 3.35cm\nDecoration Location:Headwear Back\nOTHER DETAILS\nColorway Colors\n[Madeira Classic 40]: Blue Ink (1167)\nStitch Count: 3645\nPage 4/4';

test('a current DecoNetwork sheet: PROCESS:, Design Size:, Decoration Location:, Colors, no top/left', () => {
  const r = parseWorksheet(REAL_ONE);
  assert.equal(r.ok, true); assert.equal(r.order, '637001'); assert.equal(r.items.length, 1); assert.deepEqual(r.warnings, []);
  const [e, p] = r.items[0].designs;
  assert.equal(r.items[0].item_id, '3756879426'); assert.equal(r.items[0].product_code, 'GD001'); assert.equal(r.items[0].product_name, 'Softstyle™ adult ringspun t-shirt');
  assert.equal(e.process, 'embroidery'); assert.equal(e.side, 'Front'); assert.equal(e.location, 'Left Chest'); assert.equal(e.width_mm, 82.2); assert.equal(e.height_mm, 25.3); assert.equal(e.stitch_count, 6856); assert.equal(e.top_mm, null);
  assert.deepEqual(e.thread_colours, [{ brand: 'Madeira Classic 40', name: null, code: '1297' }, { brand: 'Madeira Classic 40', name: null, code: '1001' }]);
  assert.equal(p.process, 'print'); assert.equal(p.side, 'Back'); assert.equal(p.location, 'Collar: Back'); assert.equal(p.width_mm, 250.6); assert.deepEqual(p.image_colours, ['#FCFDFD', '#FDC003']);
});
test('thread names before the code, a long name wrapped onto the next line, and a different brand', () => {
  const r = parseWorksheet(REAL_MANY), d = r.items[0].designs[0];
  assert.deepEqual(d.thread_colours, [
    { brand: 'Madeira Classic 40', name: 'Blue Ink', code: '1167' }, { brand: 'Madeira Classic 40', name: 'Cyan', code: '1295' },
    { brand: 'Madeira Classic 40', name: 'Forget-Me-Not', code: '1133' }, { brand: 'Default', name: 'White', code: '9' }]);
  assert.equal(d.stitch_count, 3645); assert.equal(d.location, 'Left Chest');
});
test('seven items, page breaks in the middle of an item, designs on the back, and file names that are skipped', () => {
  const r = parseWorksheet(REAL_MANY);
  assert.equal(r.order, '700010'); assert.deepEqual(r.items.map((i) => i.designs.length), [1, 1, 1, 1, 1]);
  assert.deepEqual(r.items.map((i) => i.designs[0].side), ['Front', 'Front', 'Front', 'Back', 'Back']);
  assert.deepEqual(r.items.map((i) => i.product_code), ['RX101', 'RX301', 'R209X', 'YK001', 'BC045']);
  assert.equal(r.items[3].designs[0].process, 'print'); assert.equal(r.items[3].designs[0].location, 'back'); assert.deepEqual(r.items[3].designs[0].image_colours, ['#034E8F', '#0D62AD', '#0098DA', '#007FB5']);
  assert.equal(r.items[4].designs[0].location, 'Headwear Back'); assert.equal(r.items[2].designs[0].thread_colours[0].code, '1295');   // the design after "Page 2/4"
  assert.deepEqual(r.warnings, []);
});
test('an item with no designs on the sheet is flagged, not silently accepted', () => {
  const r = parseWorksheet('PRODUCTION ORDER #: 5\nITEM: 111111 (AA1) Tee\nCOLOR\nBlack\nSIZE QTY\nLarge 1');
  assert.equal(r.ok, true); assert.ok(r.warnings.some((w) => /Item 111111 has no designs/.test(w)));
});

test('a page break that squashes the next heading onto the process line does not lose the design', () => {
  const t = 'PRODUCTION ORDER #: 700020\nITEM: 111111 (AA1) Softshell\nCOLOR\nNavy\nSIZE QTY\nX Large 1\nTot.: 1\nFRONT LEFT SLEEVE\nRIGHT SLEEVE\nFront Designs\nPROCESS:EMBROIDERY SIZE & POSITION\nDesign File Name:\nDesign Size:7.49cm x 5.78cm\nDecoration Location:Left Chest\nFule Name:\nlogo.EMB\nOTHER DETAILS\nColorway Colors\n[Default]: White (9)\nStitch Count: 7717\nRight sleeve Designs\nPROCESS:EMBROIDERY SIZE & POSITION OTHER DETAILS\nPage 1/5\n\nDesign File Name:\nDesign Size:2.99cm x 2.25cm\nDecoration Location:Right Sleeve (Long)\nFule Name:\nlogo2.EMB\nColorway Colors\n[Madeira Classic 40]: (1297)\nStitch Count: 2835\nITEM: 222222 (BB2) Trouser\nCOLOR SIZE QTY\n34T 2\nTot.: 2\nFRONT\nPage 2/5\n\nNavy\nFront Designs\nPage 3/5';
  const r = parseWorksheet(t);
  assert.equal(r.items[0].designs.length, 2); const d = r.items[0].designs[1];
  assert.equal(d.side, 'Right sleeve'); assert.equal(d.location, 'Right Sleeve (Long)'); assert.equal(d.stitch_count, 2835); assert.deepEqual(d.thread_colours, [{ brand: 'Madeira Classic 40', name: null, code: '1297' }]);
  assert.equal(r.items[1].designs.length, 0); assert.ok(r.warnings.some((w) => /Item 222222 has no designs/.test(w)));   // an undecorated item is reported, not an error
});
test('a process that is not embroidery or plain printing keeps its own name', () => {
  const r = parseWorksheet('PRODUCTION ORDER #: 5\nITEM: 333333 (NB1) Name Badge\nFront Designs\nPROCESS:BADGE PRINTING SIZE & POSITION\nDesign File Name:\nDesign Size:33.4cm x 14.0cm\nDecoration Location:Front\nFule Name: badge.jpg\nOTHER DETAILS');
  assert.equal(r.items[0].designs[0].process, 'badge printing'); assert.equal(r.items[0].designs[0].location, 'Front'); assert.equal(r.items[0].designs[0].width_mm, 334);
});

test('keeps the file name the team gave the design, inline or wrapped onto the next line, and none when the sheet has none', () => {
  const r = parseWorksheet(REAL_MANY);
  assert.equal(r.items[0].designs[0].file_name, 'Sample_logo.EMB');   // wrapped onto the next line
  assert.equal(r.items[1].designs[0].file_name, null);                 // "Design File Name:" left empty on this sheet
  const real = parseWorksheet('PRODUCTION ORDER #: 637028\nITEM: 3762453201 (RX101) Stockeld Park Team - Pro polo\nCOLOR\nred\nSIZE QTY\nSmall 10\nTot.: 10\nFront Designs\nPROCESS:EMBROIDERY SIZE & POSITION OTHER DETAILS\nDesign File Name:\nDesign Size:11.03cm x 8.61cm\nDecoration Location:Left Chest\nFule Name: stockteam.EMB\nColorway Colors\n[Madeira Classic 40]: (1001)\nStitch Count: 6384\nBack Designs\nPROCESS:PRINTING SIZE & POSITION OTHER DETAILS\nDesign File Name:\nDesign Size:20.05cm x 16.56cm\nDecoration Location:Back\nFule Name:\nstockeld_park_team_back_logo.pdf\nMapped Colors\nWhite');
  assert.deepEqual(real.items[0].designs.map((d) => d.file_name), ['stockteam.EMB', 'stockeld_park_team_back_logo.pdf']);
  assert.equal(real.items[0].designs[0].stitch_count, 6384); assert.equal(real.items[0].designs[1].location, 'Back');
});
