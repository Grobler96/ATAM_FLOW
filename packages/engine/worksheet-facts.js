'use strict';
// ATAM_FLOW production worksheet reader (pure function, no I/O, runs in an n8n Code node and in the tests).
// DecoNetwork writes a "production order" sheet (worksheet-<order>.pdf) into each order's Drive folder. It is real text, and for every item it lists, per design:
// the process (EMBROIDERY or PRINTING), size, position, and in "OTHER DETAILS" the thread colours (embroidery: "[Madeira Classic 40]: (1110)"), the stitch count,
// or the mapped print colours (white, or hex codes). This turns the text of that sheet into plain data. Anything it cannot place is reported in `warnings`, never guessed.
// Input: the sheet's text as one string, or an array of text pieces in reading order.

const ANCHORS = /(PRODUCTION ORDER #:|ITEM:|Assigned To:|PROCESS:|SIZE & POSITION|OTHER DETAILS|EXTRA OPTIONS|Colorway Colou?rs|Mapped Colou?rs|Stitch Count:|Design File Name:|Design Size:|Decoration Location:|Size:|Location:|Top:|Left:|Page \d+\/\d+|\b[A-Z][A-Za-z]*(?: [A-Za-z]+){0,2} Designs\b|\bEMBROIDERY\b|\bPRINTING\b)/g;

function tokenize(input) {
  const parts = Array.isArray(input) ? input : [String(input == null ? '' : input)];
  const split = (p) => String(p).split(/\r?\n|\s\|\s/).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
  let toks = parts.flatMap(split);
  if (toks.length < 12 && parts.join(' ').length / Math.max(toks.length, 1) > 60) toks = parts.flatMap((p) => split(String(p).replace(ANCHORS, '\n$1\n')));   // a long text with hardly any separators (very long pieces): break it at the labels
  return toks;
}

const cmToMm = (s) => { const m = String(s || '').match(/(\d+(?:\.\d+)?)\s*cm/i); return m ? Math.round(parseFloat(m[1]) * 100) / 10 : null; };
const HEX = /^#[0-9A-Fa-f]{6}$/;
const LABELISH = /^(Design |Decoration )?(File Name|Fule Name|Size|Location)\s*:|^(Top|Left|Stitch Count)\s*:|^(OTHER DETAILS|SIZE & POSITION|PROCESS:|Colorway|Mapped)/i;

// "[Madeira Classic 40]: Blue Ink (1167)"  ->  { brand: 'Madeira Classic 40', name: 'Blue Ink', code: '1167' }   (older sheets: "[Madeira Classic 40]: (1110)" has no name)
function threadFrom(raw) {
  const m = String(raw).match(/^\[([^\]]+)\]\s*:?\s*(.*)$/);
  if (!m) return null;
  const rest = m[2].trim(), c = rest.match(/^(.*?)\s*\(([^()]*)\)\s*$/);
  return c ? { brand: m[1].trim(), name: c[1].trim() || null, code: c[2].trim() } : { brand: m[1].trim(), name: null, code: rest };
}

function parseWorksheet(input) {
  const toks = tokenize(input);
  const out = { ok: true, order: null, items: [], warnings: [] };
  let item = null, side = null, design = null, mode = null, raws = null;
  // a label with its value in the same piece ("Design Size:8.22cm x 2.53cm") or the next one; the next piece is not taken if it is itself a label
  const val = (i, re) => { const m = toks[i].match(re); if (!m) return null; const rest = (m[1] || '').trim(); if (rest) return { value: rest, used: 0 }; const nx = toks[i + 1] || ''; return LABELISH.test(nx) || /^(ITEM:|Page \d)/.test(nx) ? { value: '', used: 0 } : { value: nx, used: 1 }; };
  const newDesign = (label) => {
    if (!item) { out.warnings.push('A design was found before any item: ' + label); item = { item_id: null, product_code: null, product_name: null, designs: [] }; out.items.push(item); }
    design = { side, process: /^EMBROIDERY$/i.test(label) ? 'embroidery' : /^PRINT/i.test(label) ? 'print' : label.toLowerCase(), process_label: label, location: null, size_text: null, width_mm: null, height_mm: null, top_mm: null, left_mm: null, stitch_count: null, file_name: null, thread_colours: [], image_colours: [] };
    raws = []; item.designs.push(design); design._raws = raws; mode = null;
  };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    let r, m;
    if ((r = val(i, /^PRODUCTION ORDER #:?\s*(.*)$/))) { const o = r.value.match(/\d+/); if (o) out.order = o[0]; i += r.used; mode = null; continue; }
    if ((r = val(i, /^ITEM:\s*(.*)$/))) {
      i += r.used;
      const id = (r.value.match(/\d{4,}/) || [null])[0];
      let rest = r.value.replace(/^\s*\d+\s*/, '');
      if (!rest && toks[i + 1] && /^\(/.test(toks[i + 1])) { rest = toks[i + 1]; i += 1; }
      const pm = rest.match(/^\(([^)]*)\)\s*(.*)$/);
      item = { item_id: id, product_code: pm ? pm[1].trim() || null : null, product_name: (pm ? pm[2] : rest).trim() || null, designs: [] };
      out.items.push(item); side = null; design = null; mode = null; continue;
    }
    if (/^Page \d+\/\d+$/i.test(t)) continue;   // a page break does not end anything
    if (/^(EXTRA OPTIONS|ORDER NOTES|OTHER DETAILS|SIZE & POSITION)$/i.test(t) || /^Assigned To:/i.test(t)) { mode = null; continue; }
    const sm = t.match(/^(.{1,40}?) Designs$/);
    if (sm && !/^(Colorway|Mapped)/i.test(sm[1])) { side = sm[1].trim(); design = null; mode = null; continue; }
    if ((m = t.match(/^PROCESS:\s*([A-Z][A-Z ]*?)(?:\s+SIZE & POSITION)?(?:\s+OTHER DETAILS)?$/i))) { newDesign(m[1].trim()); continue; }   // a page break can squash the next heading onto this line
    if (/^[A-Z][A-Z ]{2,}$/.test(t) && /^SIZE & POSITION$/i.test(toks[i + 1] || '')) { newDesign(t.trim()); continue; }   // the older sheet layout
    if (design) {
      if ((r = val(i, /^(?:Design )?Size:\s*(.*)$/))) { design.size_text = r.value || null; const z = r.value.match(/(\d+(?:\.\d+)?)\s*cm\s*[x×]\s*(\d+(?:\.\d+)?)\s*cm/i); if (z) { design.width_mm = Math.round(parseFloat(z[1]) * 100) / 10; design.height_mm = Math.round(parseFloat(z[2]) * 100) / 10; } i += r.used; mode = null; continue; }
      if ((r = val(i, /^(?:Decoration )?Location:\s*(.*)$/))) { design.location = r.value.trim() || null; i += r.used; mode = null; continue; }
      if ((r = val(i, /^Top:\s*(.*)$/))) { design.top_mm = cmToMm(r.value); i += r.used; mode = null; continue; }
      if ((r = val(i, /^Left:\s*(.*)$/))) { design.left_mm = cmToMm(r.value); i += r.used; mode = null; continue; }
      if ((r = val(i, /^Stitch Count:\s*(.*)$/))) { const n = r.value.replace(/,/g, '').match(/\d+/); design.stitch_count = n ? parseInt(n[0], 10) : null; i += r.used; mode = null; continue; }
      if ((r = val(i, /^(?:Design File|Fule|File) Name:\s*(.*)$/))) { if (r.value && !design.file_name) design.file_name = r.value.trim(); i += r.used; mode = null; continue; }   // the name the team gave the file (DecoNetwork prints it on "Fule Name:", sometimes "Design File Name:"); kept from 4 Dec
      if (/^Colorway Colou?rs$/i.test(t)) { mode = 'thread'; continue; }
      if (/^Mapped Colou?rs$/i.test(t)) { mode = 'mapped'; continue; }
      if (mode === 'thread') {
        for (const piece of t.split(/(?=\[[^\]]+\]\s*:)/).map((x) => x.trim()).filter(Boolean)) {   // several threads run together in one piece are split apart
          if (piece.startsWith('[')) raws.push(piece);
          else if (raws.length && !/\)$/.test(raws[raws.length - 1])) raws[raws.length - 1] += ' ' + piece;   // a long name wrapped onto the next line
          else out.warnings.push('A thread colour line was not understood: ' + piece.slice(0, 60));
        }
        continue;
      }
      if (mode === 'mapped') {
        const hexes = t.match(/#[0-9A-Fa-f]{6}\b/g);
        if (hexes && (hexes.length > 1 || t.replace(/#[0-9A-Fa-f]{6}\b/g, '').trim() === '')) { for (const h of hexes) design.image_colours.push(h.toUpperCase()); }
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
    if (it.designs.length === 0) out.warnings.push('Item ' + (it.item_id || '?') + ' has no designs on the sheet.');
    for (const d of it.designs) {
      for (const raw of d._raws || []) { const th = threadFrom(raw); if (th) d.thread_colours.push(th); else out.warnings.push('A thread colour line was not understood: ' + String(raw).slice(0, 60)); }
      delete d._raws;
      if (d.process === 'embroidery' && d.thread_colours.length === 0) out.warnings.push('Embroidery ' + (d.location || '?') + ' has no thread colours listed.');
      if (!d.location) out.warnings.push('A design on item ' + it.item_id + ' has no location.');
    }
  }
  return out;
}

if (typeof module !== 'undefined' && module.exports) module.exports = { parseWorksheet, tokenize };
