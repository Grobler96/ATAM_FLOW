// The full colour and size range of the styles we already sell, read from a supplier's own price file (Ralawise, Prestige and PenCarrie list every colour and size; Portwest and ORN only give a price per style).
// These are options, not items: they are kept apart from the prices we buy at, and only show on the Catalogue page as "not ordered yet".
import { compareSizes, sizeLabel, type CatItem, type CatStyle } from './catalogueBrowse';
import { normSize, normText } from './itemsToSetUp';
import type { CatalogueLine, Cell, Grid, PriceLayout } from './priceFiles';

export interface RangeLine { code: string; alt?: string; style: string; colour: string; size: string; cost: string; title?: string }
export interface RangeResult { rows: RangeLine[]; styles: number; unread: number }
export interface RangeRow { supplier_id: string; supplier: string; code: string; style: string; style_key: string; colour: string; size: string; cost: number; title: string | null; updated_at: string }
export interface RangeStyleRow { style_key: string; options: number; colours: string[]; sizes: string[] }
export const hasRange = (l: PriceLayout): boolean => l === 'ralawise' || l === 'prestige' || l === 'pencarrie';

// One way of writing a colour and a size. The database compares them the same way (flow.range_colour_key and flow.range_size_key).
export const rangeColour = (c: string | null | undefined): string => (c ?? '').split('/').map((p) => normText(p).replace(/gray/g, 'grey')).filter(Boolean).filter((p, i, a) => p !== a[i - 1]).join('');
export const rangeSize = (s: string | null | undefined): string => {
  const k = normSize((s ?? '').trim().replace(/\bsml\b/i, 's').replace(/\blge\b/i, 'l').replace(/^(\d+)\.0+$/, '$1')); return k === '' || k === 'os' || k === 'one' || k === 'onesize' ? 'one' : k;
};

const text = (c: Cell): string => (c === null || c === undefined || c instanceof Date ? '' : String(c)).replace(/\s+/g, ' ').trim();
const key = (c: Cell): string => text(c).toLowerCase();
const price = (c: Cell): string | null => { const n = typeof c === 'number' ? c : Number(text(c).replace(/[£,\s]/g, '')); return Number.isFinite(n) && n > 0 ? String(Math.round(n * 10000) / 10000) : null; };
const title = (s: string): string => s.toLowerCase().replace(/(^|[\s/(-])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());
const SIZE = /^(XXS|XS|SML|MED|LGE|XL|\dXL|\dXS|\d+(\.\d)?|\d+\/\d+|[A-Z]{1,3}\/[A-Z]{1,3}|\d+-\d+)$/;
const niceSize = (s: string): string => s.replace(/SML/g, 'S').replace(/MED/g, 'M').replace(/LGE/g, 'L');

// The longest style we sell that this code starts with, when what follows is a colour (a letter): RX01FBLACXS is RX01F, not RX01.
function styleOf(code: string, styles: ReadonlySet<string>): string | null { const c = code.toUpperCase(); for (let n = Math.min(c.length - 1, 14); n >= 3; n--) if (/[A-Z]/.test(c[n]) && styles.has(c.slice(0, n))) return c.slice(0, n); return null; }

// Ralawise: code GD001PIST3XL, description "3XL PISTACHIO GD001 SOFTSTYLE ADULT T-SHIRT": size, colour, style, name. The style in the words has to be the style in the code, otherwise the line is left out rather than guessed.
function ralawise(grid: Grid, styles: ReadonlySet<string>): RangeResult {
  const hi = grid.findIndex((r) => r.some((c) => key(c) === 'product') && r.some((c) => key(c) === 'description')); if (hi < 0) return { rows: [], styles: 0, unread: 0 };
  const head = grid[hi], iCode = head.findIndex((c) => key(c) === 'product'), iDesc = head.findIndex((c) => key(c) === 'description'), iPrice = head.reduce<number>((m, c, i) => (key(c) === 'ctn' ? i : m), -1); const rows: RangeLine[] = []; let unread = 0;
  for (const r of grid.slice(hi + 1)) {
    const code = text(r[iCode]); if (!code) continue; const style = styleOf(code, styles); if (!style) continue; const cost = price(r[iPrice]); if (!cost) continue;
    const t = text(r[iDesc]).split(' '), at = t.findIndex((w) => w.toUpperCase() === style), sized = t.length > 0 && SIZE.test(t[0].toUpperCase());
    const colour = at < 0 ? '' : t.slice(sized ? 1 : 0, at).join(' ').replace(/\bFLU\.\s*/gi, 'FLUORESCENT ').replace(/\bL\.\s*/gi, 'LIGHT ');
    if (!colour) { unread++; continue; }
    rows.push({ code, style, colour: title(colour), size: sized ? niceSize(t[0].toUpperCase()) : 'One size', cost, title: t.slice(at + 1).join(' ') || undefined });
  }
  return done(rows, unread);
}

// Prestige: a column for each. "Supplier Code" is the brand's style; trousers have their leg length in its own column and Flow writes it on the end of the size (36R).
function prestige(grid: Grid, styles: ReadonlySet<string>): RangeResult {
  const hi = grid.findIndex((r) => r.some((c) => key(c) === 'sku code') && r.some((c) => key(c) === 'supplier code')); if (hi < 0) return { rows: [], styles: 0, unread: 0 };
  const head = grid[hi], col = (n: string) => head.findIndex((c) => key(c) === n), at = (r: Cell[], i: number) => (i < 0 ? '' : text(r[i])); const iLeg = col('to fit leg length'), rows: RangeLine[] = []; let unread = 0;
  for (const r of grid.slice(hi + 1)) {
    const style = at(r, col('supplier code')).toUpperCase(); if (r.length !== head.length || !styles.has(style)) continue; const cost = price(r[col('customer price')]), code = at(r, col('sku code')); if (!cost || !code) continue;
    const colour = at(r, col('colour')), size = at(r, col('to fit size')), leg = at(r, iLeg).toUpperCase(); if (!colour) { unread++; continue; }
    rows.push({ code, style, colour: title(colour), size: /^one/i.test(size) || !size ? 'One size' : size.toUpperCase() + (leg && leg !== 'U' ? leg : ''), cost, title: at(r, col('product description')) || undefined });
  }
  return done(rows, unread);
}

// PenCarrie: its own code and the brand's code on each line. The style is read from the brand's code, or from PenCarrie's style column.
function penCarrie(grid: Grid, styles: ReadonlySet<string>): RangeResult {
  const hi = grid.findIndex((r) => r.some((c) => key(c) === 'prodcode') && r.some((c) => key(c) === 'supprodcode')); if (hi < 0) return { rows: [], styles: 0, unread: 0 };
  const head = grid[hi], col = (n: string) => head.findIndex((c) => key(c) === n), at = (r: Cell[], n: string) => (col(n) < 0 ? '' : text(r[col(n)])); const rows: RangeLine[] = []; let unread = 0;
  for (const r of grid.slice(hi + 1)) {
    const own = at(r, 'prodcode'), brand = at(r, 'supprodcode'), code = own || brand; if (!code) continue; const s = at(r, 'style').toUpperCase(), style = styles.has(s) ? s : styleOf(brand, styles); if (!style) continue; const cost = price(r[col('price_sngl')]); if (!cost) continue;
    const colour = at(r, 'longcolour'), size = at(r, 'size'); if (!colour) { unread++; continue; }
    rows.push({ code, ...(brand && brand !== code ? { alt: brand } : {}), style, colour, size: size || 'One size', cost, title: at(r, 'styledescprint') || undefined });
  }
  return done(rows, unread);
}
function done(all: RangeLine[], unread: number): RangeResult { const rows = [...new Map(all.map((r) => [r.code, r])).values()]; return { rows, styles: new Set(rows.map((r) => r.style)).size, unread }; }

// Every colour and size of the styles we sell that is in this file. `priced` is what the file already matched to items we hold: where the supplier's code belongs to one of our items we know what we call that colour,
// so the rest of that colour is written our way too ("Sport Grey" and "RS Sports Grey" line up). If one of their colours turns out to be two of ours, their own name is kept.
export function readRange(layout: PriceLayout, grid: Grid, styles: ReadonlySet<string>, items: ReadonlyMap<string, { colour: string }>, priced: readonly CatalogueLine[]): RangeResult {
  const up = new Set([...styles].map((s) => s.trim().toUpperCase()).filter((s) => s.length >= 3 && /\d/.test(s)));
  const r = layout === 'ralawise' ? ralawise(grid, up) : layout === 'prestige' ? prestige(grid, up) : layout === 'pencarrie' ? penCarrie(grid, up) : { rows: [], styles: 0, unread: 0 };
  const ours = new Map<string, string>(); for (const p of priced) { const c = items.get(p.item_code)?.colour; if (c) ours.set((p.supplier_sku ?? p.item_code).toUpperCase(), c); }
  const names = new Map<string, Map<string, string>>(), k = (x: RangeLine) => `${x.style}|${rangeColour(x.colour)}`;
  for (const x of r.rows) { const c = ours.get(x.code.toUpperCase()) ?? (x.alt ? ours.get(x.alt.toUpperCase()) : undefined); if (c) { const m = names.get(k(x)) ?? new Map<string, string>(); m.set(rangeColour(c), c); names.set(k(x), m); } }
  return { ...r, rows: r.rows.map((x) => { const m = names.get(k(x)); return m?.size === 1 ? { ...x, colour: [...m.values()][0] } : x; }) };
}

// ---- What the product page shows ----
export interface RangeCell { colour: string; size: string; rows: RangeRow[] }
export interface RangeGrid { colours: string[]; sizes: string[]; cells: Map<string, RangeCell>; count: number }
// The range laid over the product's own grid. An option we already hold (same colour and size, or a code we already use) is left out: that box is already on the page with its real prices.
export function rangeGrid(style: CatStyle, range: readonly RangeRow[]): RangeGrid {
  const held = new Set(style.items.map((i) => `${rangeColour(i.colour)}|${rangeSize(i.size)}`)), codes = new Set(style.items.flatMap((i: CatItem) => [i.sku, ...i.offers.map((o) => o.supplier_sku ?? '')]).filter(Boolean).map((c) => c.toUpperCase()));
  const colourOf = new Map(style.colours.map((c) => [rangeColour(c), c])), sizeOf = new Map(style.sizes.map((s) => [rangeSize(s), s])), cells = new Map<string, RangeCell>();
  for (const r of [...range].sort((a, b) => a.cost - b.cost || a.supplier.localeCompare(b.supplier))) {
    const ck = rangeColour(r.colour), sk = rangeSize(r.size), id = `${ck}|${sk}`; if (held.has(id) || codes.has(r.code.toUpperCase())) continue;
    if (!colourOf.has(ck)) colourOf.set(ck, r.colour); if (!sizeOf.has(sk)) sizeOf.set(sk, sizeLabel(r.size));
    const colour = colourOf.get(ck)!, size = sizeOf.get(sk)!, at = `${normText(colour)}|${size}`, c = cells.get(at); if (c) c.rows.push(r); else cells.set(at, { colour, size, rows: [r] });
  }
  const mine = new Set(style.colours), more = [...new Set([...cells.values()].map((c) => c.colour))].filter((c) => !mine.has(c)).sort((a, b) => a.localeCompare(b));
  return { colours: [...style.colours, ...more], sizes: [...new Set([...style.sizes, ...[...cells.values()].map((c) => c.size)])].sort(compareSizes), cells, count: cells.size };
}
