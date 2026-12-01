'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { factsFor } = require('../artwork-facts.js');

// a DST file: 512-byte header of text fields, then stitch bytes
function dst(fields, stitchBytes = 30) {
  const head = `LA:CHEST LOGO    \rST:${String(fields.st).padStart(7)}\rCO:${String(fields.co).padStart(3)}\r+X:${String(fields.px).padStart(5)}\r-X:${String(fields.nx).padStart(5)}\r+Y:${String(fields.py).padStart(5)}\r-Y:${String(fields.ny).padStart(5)}\rAX:+    0\rAY:+    0\rMX:+    0\rMY:+    0\rPD:******\r\x1a`;
  const buf = Buffer.alloc(512 + stitchBytes, 0x20);
  buf.write(head, 0, 'latin1');
  return buf;
}

// a PNG: signature, IHDR, optional pHYs, then picture data
function chunk(type, data) { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4, 'latin1'); data.copy(b, 8); return b; }
function png(w, h, dpi) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const parts = [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr)];
  if (dpi) { const p = Buffer.alloc(9); const ppm = Math.round(dpi / 0.0254); p.writeUInt32BE(ppm, 0); p.writeUInt32BE(ppm, 4); p[8] = 1; parts.push(chunk('pHYs', p)); }
  parts.push(chunk('IDAT', Buffer.alloc(40)), chunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(parts);
}

test('a DST header gives stitches, colour changes and size', () => {
  const r = factsFor('dst', dst({ st: 5231, co: 3, px: 400, nx: 395, py: 240, ny: 238 }));
  assert.equal(r.ok, true); assert.equal(r.stitch_count, 5231); assert.equal(r.colour_changes, 3);
  assert.equal(r.width_mm, 79.5); assert.equal(r.height_mm, 47.8);   // (400+395)/10 and (240+238)/10
  assert.equal(r.px_width, null);
});
test('the format name is not case sensitive', () => { assert.equal(factsFor('DST', dst({ st: 100, co: 0, px: 50, nx: 50, py: 50, ny: 50 })).stitch_count, 100); });
test('a DST with no stitches or too short to hold a header is refused in plain words', () => {
  assert.match(factsFor('dst', dst({ st: 0, co: 0, px: 1, nx: 1, py: 1, ny: 1 })).error, /no stitch count/);
  assert.match(factsFor('dst', Buffer.alloc(100)).error, /too short/);
});
test('a DST with no extents still gives its stitch count', () => {
  const buf = Buffer.alloc(600, 0x20); buf.write('LA:X\rST:   1200\rCO:  2\r', 0, 'latin1');
  const r = factsFor('dst', buf); assert.equal(r.stitch_count, 1200); assert.equal(r.width_mm, null);
});
test('a PNG gives pixel size, and millimetres when it says its print resolution', () => {
  const r = factsFor('png', png(3543, 2362, 300));   // 300 dpi: 3543 px = 300 mm
  assert.equal(r.ok, true); assert.equal(r.px_width, 3543); assert.equal(r.px_height, 2362); assert.equal(r.width_mm, 300); assert.equal(r.height_mm, 200); assert.equal(r.stitch_count, null);
});
test('a PNG without a print resolution gives pixels only, never a guessed size', () => {
  const r = factsFor('png', png(800, 600, 0)); assert.equal(r.px_width, 800); assert.equal(r.width_mm, null);
});
test('things it cannot read come back as an error, not a guess', () => {
  assert.match(factsFor('png', Buffer.from('not a picture, just some text that is long enough to try')).error, /not a readable PNG/);
  assert.match(factsFor('pdf', Buffer.alloc(50)).error, /does not read PDF/);
  assert.match(factsFor('dst', Buffer.alloc(0)).error, /empty/);
});
