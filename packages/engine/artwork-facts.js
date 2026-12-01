'use strict';
// ATAM_FLOW artwork facts reader (pure function, no I/O, runs in an n8n Code node and in the tests).
// Reads the few facts that sit in the first bytes of a design file, so the whole file never has to be downloaded or opened:
//  - a Tajima DST embroidery file starts with a 512-byte text header: ST (stitch count), CO (colour changes: a design with CO changes uses CO + 1 thread colours),
//    +X -X +Y -Y (how far the design reaches from its centre, in tenths of a millimetre). It does NOT name thread colours.
//  - a PNG print file says its size in pixels, and usually its print resolution (a pHYs chunk), which gives its size in millimetres.
// Anything it cannot read comes back as { ok: false, error } in plain words. Nothing is guessed.

const DST_HEADER = 512;

function toText(bytes, from, to) {
  let s = '';
  for (let i = from; i < Math.min(to, bytes.length); i++) s += String.fromCharCode(bytes[i]);
  return s;
}

function dstFacts(bytes) {
  if (bytes.length < DST_HEADER) return { ok: false, error: 'The file is too short to be a DST embroidery file.' };
  const head = toText(bytes, 0, DST_HEADER);
  const field = (key) => { const m = head.match(new RegExp(key + ':\\s*(-?\\d+)')); return m ? parseInt(m[1], 10) : null; };
  const st = field('ST'), co = field('CO'), px = field('\\+X'), nx = field('-X'), py = field('\\+Y'), ny = field('-Y');
  if (st === null || st <= 0) return { ok: false, error: 'The DST header has no stitch count.' };
  const out = { ok: true, format: 'dst', stitch_count: st, colour_changes: co !== null && co >= 0 ? co : null, width_mm: null, height_mm: null, px_width: null, px_height: null };
  if (px !== null && nx !== null && py !== null && ny !== null) {
    const w = Math.abs(px) + Math.abs(nx), h = Math.abs(py) + Math.abs(ny);   // tenths of a millimetre
    if (w > 0 && h > 0) { out.width_mm = Math.round(w) / 10; out.height_mm = Math.round(h) / 10; }
  }
  return out;
}

function u32(bytes, at) { return ((bytes[at] * 16777216) + (bytes[at + 1] << 16) + (bytes[at + 2] << 8) + bytes[at + 3]) >>> 0; }

function pngFacts(bytes) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < 33 || sig.some((b, i) => bytes[i] !== b) || toText(bytes, 12, 16) !== 'IHDR') return { ok: false, error: 'The file is not a readable PNG picture.' };
  const w = u32(bytes, 16), h = u32(bytes, 20);
  if (!(w > 0 && h > 0)) return { ok: false, error: 'The PNG says it has no size.' };
  const out = { ok: true, format: 'png', stitch_count: null, colour_changes: null, width_mm: null, height_mm: null, px_width: w, px_height: h };
  // chunks follow the header; the print resolution (pHYs) comes before the picture data, so the first few kilobytes are enough
  let at = 8;
  while (at + 12 <= bytes.length) {
    const len = u32(bytes, at), type = toText(bytes, at + 4, at + 8);
    if (type === 'pHYs' && len === 9 && at + 8 + 9 <= bytes.length) {
      const ppuX = u32(bytes, at + 8), ppuY = u32(bytes, at + 12), unit = bytes[at + 16];
      if (unit === 1 && ppuX > 0 && ppuY > 0) {   // pixels per metre
        out.width_mm = Math.round((w / ppuX) * 10000) / 10;
        out.height_mm = Math.round((h / ppuY) * 10000) / 10;
      }
      break;
    }
    if (type === 'IDAT' || type === 'IEND') break;
    at += 12 + len;
  }
  return out;
}

// factsFor('dst' | 'png', bytes) -> facts, or { ok: false, error }
function factsFor(format, bytes) {
  const f = String(format || '').toLowerCase();
  if (!bytes || !bytes.length) return { ok: false, error: 'The file is empty.' };
  if (f === 'dst') return dstFacts(bytes);
  if (f === 'png') return pngFacts(bytes);
  return { ok: false, error: 'Flow does not read ' + (f ? f.toUpperCase() : 'this kind of') + ' files yet.' };
}

if (typeof module !== 'undefined' && module.exports) module.exports = { factsFor, dstFacts, pngFacts };
