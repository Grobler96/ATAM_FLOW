'use strict';
// ATAM_FLOW production worksheet reader (pure function, no I/O, runs in an n8n Code node and in the tests).
// DecoNetwork writes a "production order" sheet (worksheet-<order>.pdf) into each order's Drive folder. It is real text, and for every item it lists, per design:
// the process (EMBROIDERY or PRINTING), size, position, and in "OTHER DETAILS" the thread colours (embroidery: "[Madeira Classic 40]: (1110)"), the stitch count,
// or the mapped print colours (white, or hex codes). This turns the text of that sheet into plain data. Anything it cannot place is reported in `warnings`, never guessed.
// Input: the sheet's text as one string, or an array of text pieces in reading order.

const ANCHORS = /(PRODUCTION ORDER #:|ITEM:|Assigned To:|SIZE & POSITION|OTHER DETAILS|EXTRA OPTIONS|Colorway Colours|Mapped Colours|Stitch Count:|Size:|Location:|Top:|Left:|Page \d+\/\d+|\b[A-Z][A-Za-z]*(?: [A-Za-z]+){0,2} Designs\b|\bEMBROIDERY\b|\bPRINTING\b)/g;

function tokenize(input) {
  const parts = Array.isArray(input) ? input : [String(input == null ? '' : input)];
  const split = (p) => String(p).split(/\r?\n|\s\|\s/).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
  let toks = parts.flatMap(split);
  if (toks.length < 12) toks = parts.flatMap((p) => split(String(p).replace(ANCHORS, '\n$1\n')));   // text with no separators: break it at the labels
  return toks;
}

const cmToMm = (s) => { const m = String(s || '').match(/(\d+(?:\.\d+)?)\s*cm/i); return m ? Math.round(parseFloat(m[1]) * 100) / 10 : null; };
const THREAD = /\[([^\]]+)\]\s*:?\s*\(?\s*([^)\s][^)]*?)\s*\)?(?=\s*\[|$)/g;
const HEX = /^#[0-9A-Fa-f]{6}$/;

function parseWorksheet(input) {
  const toks = tokenize(input);
  const out = { ok: true, order: null, items: [], warnings: [] };
  let item = null, side = null, design = null, mode = null;
  const val = (i, re) => { const m = toks[i].match(re); if (!m) return null; const rest = (m[1] || '').trim(); return { value: rest || (toks[i + 1] || ''), used: rest ? 0 : 1 }; };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    let r;
    if ((r = val(i, /^PRODUCTION ORDER #:?\s*(.*)$/))) { const m = r.value.match(/\d+/); if (m) out.order = m[0]; i += r.used; mode = null; continue; }
    if ((r = val(i, /^ITEM:\s*(.*)$/))) {
      i += r.used;
      const id = (r.value.match(/\d{4,}/) || [null])[0];
      let rest = r.value.replace(/^\s*\d+\s*/, '');
      if (!rest && toks[i + 1] && /^\(/.test(toks[i + 1])) { rest = toks[i + 1]; i += 1; }
      const pm = rest.match(/^\(([^)]*)\)\s*(.*)$/);
      item = { item_id: id, product_code: pm ? pm[1].trim() || null : null, product_name: (pm ? pm[2] : rest).trim() || null, designs: [] };
      out.items.push(item); side = null; design = null; mode = null; continue;
    }
    if (/^EXTRA OPTIONS$/i.test(t) || /^Assigned To:/i.test(t) || /^ORDER NOTES$/i.test(t) || /^OTHER DETAILS$/i.test(t) || /^SIZE & POSITION$/i.test(t) || /^Page \d+\/\d+$/i.test(t)) { mode = null; continue; }
    const sm = t.match(/^(.{1,40}?) Designs$/);
    if (sm && !/^(Colorway|Mapped)/i.test(sm[1])) { side = sm[1].trim(); design = null; mode = null; continue; }
    if (/^[A-Z][A-Z ]{2,}$/.test(t) && /^SIZE & POSITION$/i.test(toks[i + 1] || '')) {
      if (!item) { out.warnings.push('A design was found before any item: ' + t); item = { item_id: null, product_code: null, product_name: null, designs: [] }; out.items.push(item); }
      const label = t.trim();
      design = { side, process: /^EMBROIDERY$/i.test(label) ? 'embroidery' : /^PRINT/i.test(label) ? 'print' : label.toLowerCase(), process_label: label, location: null, size_text: null, width_mm: null, height_mm: null, top_mm: null, left_mm: null, stitch_count: null, thread_colours: [], image_colours: [] };
      item.designs.push(design); mode = null; continue;
    }
    if (design) {
      if ((r = val(i, /^Size:\s*(.*)$/))) { design.size_text = r.value; const m = r.value.match(/(\d+(?:\.\d+)?)\s*cm\s*[x×]\s*(\d+(?:\.\d+)?)\s*cm/i); if (m) { design.width_mm = Math.round(parseFloat(m[1]) * 100) / 10; design.height_mm = Math.round(parseFloat(m[2]) * 100) / 10; } i += r.used; mode = null; continue; }
      if ((r = val(i, /^Location:\s*(.*)$/))) { design.location = r.value.trim() || null; i += r.used; mode = null; continue; }
      if ((r = val(i, /^Top:\s*(.*)$/))) { design.top_mm = cmToMm(r.value); i += r.used; mode = null; continue; }
      if ((r = val(i, /^Left:\s*(.*)$/))) { design.left_mm = cmToMm(r.value); i += r.used; mode = null; continue; }
      if ((r = val(i, /^Stitch Count:\s*(.*)$/))) { const m = r.value.replace(/,/g, '').match(/\d+/); design.stitch_count = m ? parseInt(m[0], 10) : null; i += r.used; mode = null; continue; }
      if (/^Colorway Colours$/i.test(t)) { mode = 'thread'; continue; }
      if (/^Mapped Colours$/i.test(t)) { mode = 'mapped'; continue; }
      if (mode === 'thread') {
        let m, found = false; THREAD.lastIndex = 0;
        while ((m = THREAD.exec(t))) { design.thread_colours.push({ brand: m[1].trim(), code: m[2].trim() }); found = true; }
        if (!found) out.warnings.push('A thread colour line was not understood: ' + t.slice(0, 60));
        continue;
      }
      if (mode === 'mapped') {
        const hexes = t.match(/#[0-9A-Fa-f]{6}\b/g);
        if (hexes && hexes.length > 1 || (hexes && t.replace(/#[0-9A-Fa-f]{6}\b/g, '').trim() === '')) { for (const h of hexes) design.image_colours.push(h.toUpperCase()); }
        else if (HEX.test(t)) design.image_colours.push(t.toUpperCase());
        else if (t.length <= 40) design.image_colours.push(t);
        continue;
      }
    }
  }
  if (!out.order) out.warnings.push('The order number was not found on the sheet.');
  if (out.items.length === 0) return { ok: false, error: 'The sheet has no items on it that Flow can read.' };
  for (const it of out.items) {
    if (!it.item_id) out.warnings.push('An item has no item number.');
    for (const d of it.designs) {
      if (d.process === 'embroidery' && d.thread_colours.length === 0) out.warnings.push('Embroidery ' + (d.location || '?') + ' has no thread colours listed.');
      if (!d.location) out.warnings.push('A design on item ' + it.item_id + ' has no location.');
    }
  }
  return out;
}

if (typeof module !== 'undefined' && module.exports) module.exports = { parseWorksheet, tokenize };
