// Reads a supplier's own price file (as sent to us, an Excel sheet) into catalogue lines: supplier, item code, cost and title.
// Two layouts so far, both seen in real files:
//  - Ralawise: one row per item code and size. Columns "Product" (the item code) and "Description" (the title); the price we use is the
//    carton price under "Future Prices" (the second "CTN" column) because that is the price in force from the date on the file.
//  - ORN: one row per STYLE ("Code", "Product", then one price column). Our ORN item codes look like 1150.NV.L, so the style is the part
//    before the first dot. The style price is applied to every item code Flow already knows for that style.
//  - PenCarrie: one row per item, size and colour. Each row has two codes, "prodcode" (PenCarrie's own, like 520M BLK XL) and "supprodcode" (the brand's, like
//    PR694BLAC4XL); Flow holds items under either, so a known item code matches on either. One price per row ("price_sngl", the same as the carton and pack prices).
//    Items that carry a DecoNetwork number instead of the supplier's code are matched to the file by style code, colour and size (see matchInternal), and the supplier's own code is stored with them.
//  - Portwest: one row per STYLE and price band ("Style", "Colour" = a price band letter X, Y or Z, not a real colour; no sizes). Portwest item codes are the style followed by colour and size
//    letters (like C496YERL), so the style price is applied to every known item code that starts with that style. Where a style has more than one price band with different prices the file
//    does not say which colours are in which band, so those styles are left out and reported. The file has no full item codes, so DecoNetwork-numbered items cannot be matched to a Portwest code from it.
// A supplier file can hold 100,000 lines and Flow holds about 2,000 items, so only item codes Flow already knows are kept.
export type Cell = string | number | boolean | Date | null | undefined;
export type Grid = Cell[][];
export interface CatalogueLine { supplier: string; item_code: string; cost: string; title?: string; supplier_sku?: string }
// An item DecoNetwork has given its own number (like 264928361_194082258), with the style code, colour and size DecoNetwork recorded for it.
export interface InternalLine { sku: string; product_code: string; colour: string | null; size: string | null; supplier: string | null }
export type PriceLayout = 'ralawise' | 'orn' | 'pencarrie' | 'portwest' | 'prestige' | 'uneek';
export interface PriceFileResult { rows: CatalogueLine[]; problems: string[]; notes: string[]; fileRows: number; unpriced: string[] }

export const LAYOUTS: { id: PriceLayout; label: string; hint: string }[] = [
  { id: 'ralawise', label: 'Ralawise price file', hint: 'Excel. Uses the Product, Description and Future carton price columns.' },
  { id: 'orn', label: 'ORN price file', hint: 'Excel. Prices are per style; each style price is applied to every ORN item code we know in that style.' },
  { id: 'pencarrie', label: 'PenCarrie price file', hint: 'Excel. Matches our item codes on either the PenCarrie code or the brand code, and uses the single price.' },
  { id: 'portwest', label: 'Portwest price file', hint: 'Excel. Prices are per style (the 2027 price, after the discount column if there is one); each is applied to every Portwest item code we know in that style. Styles with different prices for different colour bands are skipped.' },
  { id: 'prestige', label: 'Prestige Leisure price file', hint: 'CSV (C31132.csv as sent). Matches each item we know on the brand style, colour and size, and uses the Customer Price. Prestige prices are added alongside the supplier we already buy from; they never replace it.' },
  { id: 'uneek', label: 'Uneek Clothing product file', hint: 'CSV (CPI01-UneekProdData.csv as sent). Adds EVERY line in the file to the Uneek catalogue (item code = the Short Code, price = the MyPrice column, description = Full Description), not just items Flow already knows. Nothing else is touched.' },
];

const text = (c: Cell): string => (c === null || c === undefined ? '' : c instanceof Date ? '' : String(c)).replace(/\s+/g, ' ').trim();
const key = (c: Cell): string => text(c).toLowerCase();
const price = (c: Cell): string | null => {
  const n = typeof c === 'number' ? c : Number(text(c).replace(/[£,\s]/g, ''));
  return Number.isFinite(n) && n > 0 ? String(Math.round(n * 10000) / 10000) : null;
};
const finish = (rows: CatalogueLine[], problems: string[], notes: string[], fileRows: number, unpriced: string[]): PriceFileResult => ({ rows, problems, notes, fileRows, unpriced });


// ---- Matching a DecoNetwork-numbered item to the supplier's own code (Ralawise) ----
// Ralawise item codes are style + colour code + size code (WM118NATUXS) and the description reads "SIZE COLOUR STYLE NAME" (XS NATURAL WM118 DRAWCORD BAG).
// DecoNetwork gives us the style code, its own colour name and its own size wording. A match needs the style to start the code, the size and the colour to be equal
// after tidying, and exactly ONE row in the file to fit. Anything else is left unmatched for a person to deal with: a wrong code would order the wrong item.
const SIZE_WORDS: Record<string, string> = { SMALL: 'SML', MEDIUM: 'MED', LARGE: 'LGE', 'X LARGE': 'XL', 'XX LARGE': '2XL', '2X LARGE': '2XL', '3X LARGE': '3XL', '4X LARGE': '4XL', '5X LARGE': '5XL', XS: 'XS', XXS: 'XXS', LXL: 'LGE/XL', 'ONE SIZE': '' };
const SIZE_TOKEN = /^(XXS|XS|SML|MED|LGE|XL|\dXL|\d+(\.\d)?|\d+\/\d+|[A-Z]{3}\/[A-Z]{2,3}|\d+-\d+)$/;
const tidySize = (s: string): string => { const u = s.trim().toUpperCase(); if (u in SIZE_WORDS) return SIZE_WORDS[u]; if (/^\d+\.\d+$/.test(u)) return u.replace(/0+$/, '').replace(/\.$/, ''); return u.replace('-', '/'); };
const tidyColour = (c: string): string => {
  const parts = c.toUpperCase().replace(/FLUORESCENT ?/g, 'FLU.').replace(/LIGHT ?/g, 'L.').replace(/ /g, '/').split('/').filter(Boolean).map((p) => p.replace(/[^A-Z0-9]/g, ''));
  return (parts.length === 2 && parts[0] === parts[1] ? parts.slice(0, 1) : parts).join('/');
};
const splitDescription = (desc: string): { size: string; colour: string } => {
  const t = desc.toUpperCase().split(/\s+/).filter(Boolean); let i = 0; let size = '';
  if (t.length && SIZE_TOKEN.test(t[0])) { size = t[0]; i = 1; }
  let j = i; while (j < t.length && !/\d/.test(t[j])) j++;
  return { size, colour: t.slice(i, j).join(' ') };
};
export interface FileRow { code: string; desc: string; cost: string }
export function matchInternal(line: InternalLine, rows: readonly FileRow[]): FileRow | null {
  const style = line.product_code.trim().toUpperCase(); if (!style) return null;
  const size = tidySize(line.size ?? ''), colour = tidyColour(line.colour ?? '');
  const hits = rows.filter((r) => {
    const code = r.code.toUpperCase(); if (!code.startsWith(style) || !/[A-Z]/.test(code.charAt(style.length))) return false;
    const d = splitDescription(r.desc); return d.size === size && tidyColour(d.colour) === colour;
  });
  return hits.length === 1 ? hits[0] : null;
}

export function parseRalawise(grid: Grid, supplier: string, known: ReadonlySet<string>, lines: readonly InternalLine[] = [], links: ReadonlyMap<string, string> = new Map()): PriceFileResult {
  const hi = grid.findIndex((r) => r.some((c) => key(c) === 'product') && r.some((c) => key(c) === 'description'));
  if (hi < 0) return finish([], ['This does not look like a Ralawise price file: there is no row with "Product" and "Description" columns.'], [], 0, []);
  const head = grid[hi]; const iCode = head.findIndex((c) => key(c) === 'product'), iTitle = head.findIndex((c) => key(c) === 'description');
  const ctn = head.map((c, i) => (key(c) === 'ctn' ? i : -1)).filter((i) => i >= 0);
  if (ctn.length === 0) return finish([], ['There is no carton price ("CTN") column in this file.'], [], 0, []);
  const iPrice = ctn[ctn.length - 1]; const usedFuture = ctn.length > 1;
  const byCode = new Map<string, CatalogueLine>(); let fileRows = 0; let noPrice = 0;
  const pending = lines.filter((l) => known.has(l.sku) && /ralawise/i.test(l.supplier ?? '') && l.product_code.trim()); const styles = [...new Set(pending.map((l) => l.product_code.trim().toUpperCase()))]; const candidates: FileRow[] = [];
  const wanted = new Set([...links.values()].map((c) => c.toUpperCase())); const byLink = new Map<string, FileRow>();
  for (const r of grid.slice(hi + 1)) {
    const code = text(r[iCode]); if (!code) continue; fileRows++;
    if (styles.length && styles.some((st) => code.toUpperCase().startsWith(st))) { const c = price(r[iPrice]); if (c !== null) candidates.push({ code, desc: text(r[iTitle]), cost: c }); }
    if (wanted.has(code.toUpperCase())) { const c = price(r[iPrice]); if (c !== null) byLink.set(code.toUpperCase(), { code, desc: text(r[iTitle]), cost: c }); }
    if (!known.has(code)) continue;
    const cost = price(r[iPrice]); if (cost === null) { noPrice++; continue; }
    const title = text(r[iTitle]);
    byCode.set(code, { supplier, item_code: code, cost, ...(title ? { title } : {}) });
  }
  let matched = 0;
  for (const l of pending) { if (byCode.has(l.sku)) continue; const m = matchInternal(l, candidates); if (m) { byCode.set(l.sku, { supplier, item_code: l.sku, cost: m.cost, supplier_sku: m.code, ...(m.desc ? { title: m.desc } : {}) }); matched++; } }
  // codes a person chose by hand (the linked-codes file): priced from the file row with that Ralawise code
  let byHand = 0; const unlinked: string[] = [];
  for (const [sku, code] of links) { if (!known.has(sku) || byCode.has(sku)) continue; const m = byLink.get(code.toUpperCase()); if (m) { byCode.set(sku, { supplier, item_code: sku, cost: m.cost, supplier_sku: m.code, ...(m.desc ? { title: m.desc } : {}) }); byHand++; } else unlinked.push(`${sku} → ${code}`); }
  const rows = [...byCode.values()];
  const unpriced = [...known].filter((k) => !byCode.has(k)).sort();
  const notes = [`${fileRows.toLocaleString('en-GB')} lines in the file; ${rows.length.toLocaleString('en-GB')} are items Flow already knows.`,
    usedFuture ? 'Prices are the "Future Prices" carton price.' : 'The file has one price block; prices are its carton price.'];
  if (pending.length) notes.push(`${matched} of ${new Set(pending.map((l) => l.sku)).size} items carrying a DecoNetwork number were matched to Ralawise's own code by style, colour and size. The rest could not be matched with certainty and are left alone.`);
  if (byHand) notes.push(`${byHand} item${byHand === 1 ? '' : 's'} linked from your codes file.`);
  if (unlinked.length) notes.push(`${unlinked.length} code${unlinked.length === 1 ? '' : 's'} in your codes file are not in this price file or have no price, so ${unlinked.length === 1 ? 'it was' : 'they were'} left alone: ${unlinked.slice(0, 5).join(', ')}${unlinked.length > 5 ? '…' : ''}.`);
  if (noPrice) notes.push(`${noPrice} known items had no usable price in the file and were left out.`);
  return finish(rows, rows.length ? [] : ['None of the items in this file are items Flow knows yet, so there is nothing to load.'], notes, fileRows, unpriced);
}

export function parseOrn(grid: Grid, supplier: string, known: ReadonlySet<string>): PriceFileResult {
  const hi = grid.findIndex((r) => key(r[0]) === 'code' && key(r[1]) === 'product');
  if (hi < 0) return finish([], ['This does not look like an ORN price file: the first columns should be "Code" and "Product".'], [], 0, []);
  const head = grid[hi]; const iPrice = head.length - 1; if (iPrice < 2) return finish([], ['There is no price column after "Product".'], [], 0, []);
  const styles = new Map<string, { title: string; cost: string }>(); let fileRows = 0;
  for (const r of grid.slice(hi + 1)) { const code = text(r[0]); if (!code) continue; fileRows++; const cost = price(r[iPrice]); if (cost !== null) styles.set(code.toUpperCase(), { title: text(r[1]), cost }); }
  const rows: CatalogueLine[] = []; const unpriced: string[] = []; const styleHit = new Set<string>();
  for (const sku of [...known].sort()) {
    const dot = sku.indexOf('.'); if (dot < 1) continue; // ORN codes are style.colour.size
    const style = sku.slice(0, dot).toUpperCase(); const s = styles.get(style);
    if (!s) { unpriced.push(sku); continue; }
    styleHit.add(style); rows.push({ supplier, item_code: sku, cost: s.cost, ...(s.title ? { title: s.title } : {}) });
  }
  const notes = [`${fileRows} styles in the file; ${styleHit.size} of them match item codes Flow already knows (${rows.length} item codes).`];
  if (unpriced.length) notes.push(`${unpriced.length} dotted item codes in Flow have a style that is not in this file.`);
  return finish(rows, rows.length ? [] : ['None of the ORN item codes Flow knows (style.colour.size) match a style in this file.'], notes, fileRows, unpriced);
}

export function parsePenCarrie(grid: Grid, supplier: string, known: ReadonlySet<string>): PriceFileResult {
  const hi = grid.findIndex((r) => r.some((c) => key(c) === 'prodcode') && r.some((c) => key(c) === 'supprodcode') && r.some((c) => key(c) === 'price_sngl'));
  if (hi < 0) return finish([], ['This does not look like a PenCarrie price file: there is no row with "prodcode", "supprodcode" and "price_sngl" columns.'], [], 0, []);
  const head = grid[hi]; const col = (n: string) => head.findIndex((c) => key(c) === n);
  const iOwn = col('prodcode'), iBrand = col('supprodcode'), iPrice = col('price_sngl'), iDesc = col('styledescprint'), iColour = col('longcolour'), iSize = col('size');
  const byCode = new Map<string, CatalogueLine>(); let fileRows = 0; let noPrice = 0;
  for (const r of grid.slice(hi + 1)) {
    const own = text(r[iOwn]), brand = text(r[iBrand]); if (!own && !brand) continue; fileRows++;
    const hit = [own, brand].filter((c) => c && known.has(c)); if (hit.length === 0) continue;
    const cost = price(r[iPrice]); if (cost === null) { noPrice++; continue; }
    const title = [iDesc >= 0 ? text(r[iDesc]) : '', iColour >= 0 ? text(r[iColour]) : '', iSize >= 0 ? text(r[iSize]) : ''].filter(Boolean).join(' ');
    for (const code of hit) byCode.set(code, { supplier, item_code: code, cost, ...(title ? { title } : {}) });
  }
  const rows = [...byCode.values()];
  const unpriced = [...known].filter((k) => !byCode.has(k)).sort();
  const notes = [`${fileRows.toLocaleString('en-GB')} lines in the file; ${rows.length.toLocaleString('en-GB')} are items Flow already knows (matched on the PenCarrie code or the brand code).`, 'Prices are the single price (the same as the carton and pack price in this file).'];
  if (noPrice) notes.push(`${noPrice} known items had no usable price in the file and were left out.`);
  return finish(rows, rows.length ? [] : ['None of the items in this file are items Flow knows yet, so there is nothing to load.'], notes, fileRows, unpriced);
}

export function parsePortwest(grid: Grid, supplier: string, known: ReadonlySet<string>): PriceFileResult {
  const hi = grid.findIndex((r) => key(r[0]) === 'style' && r.some((c) => key(c) === 'colour'));
  if (hi < 0) return finish([], ['This does not look like a Portwest price file: the first column should be "Style" and there should be a "Colour" column.'], [], 0, []);
  const head = grid[hi];
  const priceHead = (c: Cell, i: number) => i > 0 && typeof c === 'string' && !/page/i.test(c) && /gbp|20\d\d/i.test(c); const iList = head.findIndex(priceHead);
  if (iList < 0) return finish([], ['There is no price column (a heading like "2027 A3 GBP Draft") in this file.'], [], 0, []);
  const rate = head[iList + 1]; const hasNet = typeof rate === 'number' && rate > 0 && rate < 1; const iPrice = hasNet ? iList + 1 : iList;
  const styles = new Map<string, Set<string>>(); let fileRows = 0; let noPrice = 0;
  for (const r of grid.slice(hi + 1)) {
    const style = text(r[0]).toUpperCase(); if (!style) continue; fileRows++;
    const cost = price(r[iPrice]); if (cost === null) { noPrice++; continue; }
    (styles.get(style) ?? styles.set(style, new Set()).get(style)!).add(cost);
  }
  const rows: CatalogueLine[] = []; const unpriced: string[] = []; const styleHit = new Set<string>(); const mixed = new Set<string>();
  for (const sku of [...known].sort()) {
    const code = sku.toUpperCase();
    const hits = [...styles.keys()].filter((st) => code === st || (code.startsWith(st) && /[A-Z]/.test(code.charAt(st.length))));
    if (hits.length === 0) { unpriced.push(sku); continue; }
    const prices = new Set(hits.flatMap((h) => [...styles.get(h)!]));
    if (prices.size !== 1) { hits.forEach((h) => mixed.add(h)); unpriced.push(sku); continue; }
    hits.forEach((h) => styleHit.add(h)); rows.push({ supplier, item_code: sku, cost: [...prices][0] });
  }
  const notes = [`${fileRows.toLocaleString('en-GB')} lines in the file (${styles.size.toLocaleString('en-GB')} styles); ${styleHit.size} of those styles match item codes Flow already knows (${rows.length} item codes).`,
    hasNet ? `Prices are the 2027 price after the ${Math.round(rate * 1000) / 10}% discount column (the last price column), not the list price before it.` : 'Prices are the 2027 price column. The file has no discount column.',
    'The file has one price per style and no sizes or colours, so the same price is applied to every size and colour of a style, and no full Portwest item codes are stored for DecoNetwork-numbered items.'];
  if (mixed.size) notes.push(`${mixed.size} styles (${[...mixed].sort().slice(0, 10).join(', ')}${mixed.size > 10 ? ', ...' : ''}) have different prices for different colour bands, or could be read as more than one style, and the file does not say which colours are in which band, so the item codes Flow knows for them were left out.`);
  notes.push('Every known item code that starts with a Portwest style is priced, whichever supplier it is usually bought from, so check the list before loading.');
  if (noPrice) notes.push(`${noPrice} lines in the file had no usable price and were ignored.`);
  return finish(rows, rows.length ? [] : ['None of the items in this file are items Flow knows yet, so there is nothing to load.'], notes, fileRows, unpriced);
}

// ---- Prestige Leisure (customer file C31132.csv): one row per SKU. "Supplier Code" is the BRAND's style code (RX603, JH030), the same code Flow holds as an order line's
// product_code; Prestige's own "SKU Code" (RX603MBLK3XLL) is style + colour code + size and is stored as the supplier's code. Colour is a name (BLACK), size is in "To Fit Size"
// with "To Fit Leg Length" (L/R/S/U) for trousers. "Customer Price" is the price after the brand and style discounts. A known item matches only when exactly ONE Prestige row fits
// its style, colour and size: a wrong code would order the wrong item. Rows broken by stray commas or line breaks (wrong number of columns) are skipped and counted.
const PRESTIGE_SIZE_WORDS: Record<string, string> = { SMALL: 'S', MEDIUM: 'M', LARGE: 'L', 'X LARGE': 'XL', 'XX LARGE': 'XXL', '2X LARGE': 'XXL', '2XL': 'XXL', '3X LARGE': '3XL', '4X LARGE': '4XL', '5X LARGE': '5XL', 'ONE SIZE': 'ONE', 'ONESIZE': 'ONE' };
const flatSize = (s: string): string => s.toUpperCase().replace(/[^A-Z0-9.]/g, '');
const prestigeSize = (s: string | null): string => { const u = (s ?? '').trim().toUpperCase().replace(/\s+/g, ' '); if (u in PRESTIGE_SIZE_WORDS) return PRESTIGE_SIZE_WORDS[u]; if (/^\d+\.\d+$/.test(u)) return u.replace(/0+$/, '').replace(/\.$/, ''); return flatSize(u).replace(/^2XL/, 'XXL'); };
const prestigeColour = (c: string | null): string => { const parts = (c ?? '').toUpperCase().split('/').map((p) => p.replace(/[^A-Z0-9]/g, '')).filter(Boolean); return parts.filter((p, i) => i === 0 || p !== parts[i - 1]).join('/'); };
export function parsePrestige(grid: Grid, supplier: string, lines: readonly InternalLine[]): PriceFileResult {
  const hi = grid.findIndex((r) => r.some((c) => key(c) === 'sku code') && r.some((c) => key(c) === 'supplier code') && r.some((c) => key(c) === 'customer price'));
  if (hi < 0) return finish([], ['This does not look like a Prestige price file: there is no row with "SKU Code", "Supplier Code" and "Customer Price" columns.'], [], 0, []);
  const head = grid[hi]; const col = (n: string) => head.findIndex((c) => key(c) === n);
  const iSku = col('sku code'), iStyle = col('supplier code'), iColour = col('colour'), iSize = col('to fit size'), iLeg = col('to fit leg length'), iPrice = col('customer price'), iDesc = col('product description');
  if ([iSku, iStyle, iColour, iSize, iPrice].some((i) => i < 0)) return finish([], ['The file is missing one of the columns SKU Code, Supplier Code, Colour, To Fit Size or Customer Price.'], [], 0, []);
  const styles = new Set(lines.map((l) => l.product_code.trim().toUpperCase()).filter(Boolean));
  const byStyle = new Map<string, { sku: string; colour: string; size: string; leg: string; cost: string; title: string }[]>(); let fileRows = 0, broken = 0, noPrice = 0;
  for (const r of grid.slice(hi + 1)) {
    if (!r.some((c) => text(c))) continue; fileRows++;
    if (r.length !== head.length) { broken++; continue; }
    const style = text(r[iStyle]).toUpperCase(); if (!styles.has(style)) continue;
    const cost = price(r[iPrice]); if (cost === null) { noPrice++; continue; }
    (byStyle.get(style) ?? byStyle.set(style, []).get(style)!).push({ sku: text(r[iSku]), colour: prestigeColour(text(r[iColour])), size: prestigeSize(text(r[iSize])), leg: text(iLeg >= 0 ? r[iLeg] : '').toUpperCase(), cost, title: [iDesc >= 0 ? text(r[iDesc]) : '', text(r[iColour]), text(r[iSize])].filter(Boolean).join(' ') });
  }
  const bySku = new Map<string, CatalogueLine>(); const noStyle = new Set<string>(); const unmatched: string[] = []; let ambiguous = 0;
  for (const l of lines) {
    const style = l.product_code.trim().toUpperCase(); const cand = byStyle.get(style);
    if (!cand) { noStyle.add(l.sku); continue; }
    if (bySku.has(l.sku)) continue;
    const colour = prestigeColour(l.colour), size = prestigeSize(l.size);
    // trousers: the leg letter may be on the end of Flow's size (3XLR); Prestige holds it in its own column
    const hits = cand.filter((c) => c.colour === colour && (c.size === size || (c.leg !== '' && c.leg !== 'U' && size === c.size + c.leg)));
    if (hits.length === 1) bySku.set(l.sku, { supplier, item_code: l.sku, cost: hits[0].cost, supplier_sku: hits[0].sku, ...(hits[0].title ? { title: hits[0].title } : {}) });
    else { unmatched.push(l.sku); if (hits.length > 1) ambiguous++; }
  }
  const rows = [...bySku.values()]; const inStyle = new Set(lines.filter((l) => byStyle.has(l.product_code.trim().toUpperCase())).map((l) => l.sku));
  const notes = [`${fileRows.toLocaleString('en-GB')} lines in the file. Flow knows ${new Set(lines.map((l) => l.sku)).size} items from order lines; ${inStyle.size} are in a style Prestige also lists, and ${rows.length} of those matched on colour and size.`,
    'The price is the Customer Price (after the brand and style discounts). These are added alongside the supplier we already buy from: an item that already has a preferred supplier keeps it.'];
  if (unmatched.length) notes.push(`${unmatched.length} items in a Prestige style could not be matched with certainty (the colour name or size differs, or more than one row fits${ambiguous ? `: ${ambiguous} of them` : ''}) and were left alone.`);
  if (broken) notes.push(`${broken} lines in the file were skipped because stray commas or line breaks broke them across the wrong number of columns.`);
  if (noPrice) notes.push(`${noPrice} lines had no usable price and were ignored.`);
  notes.push('The file\'s Status column is not understood yet (it changed on some lines between the 23 and 25 Nov files), so it is not used: ask Prestige whether it stops a line being ordered.');
  return finish(rows, rows.length ? [] : ['None of the items Flow knows match a Prestige row, so there is nothing to load.'], notes, fileRows, unmatched.sort());
}

// Uneek's product file: one row per colour and size (about 7,000 rows). Unlike the other layouts it creates the catalogue: every row is loaded, because Flow does not hold these items yet.
// Item code = "Short Code" (GR11BGXS: style + colour + size), price = "MyPrice" (ATAM's own price, not the single or pack prices), title = "Full Description".
// A row with no code or no usable price is left out and counted; a code that appears twice keeps the later row, and the file says how many.
export function parseUneek(grid: Grid, supplier: string): PriceFileResult {
  const hi = grid.findIndex((r) => r.some((c) => key(c) === 'short code') && r.some((c) => key(c) === 'myprice'));
  if (hi < 0) return finish([], ['This does not look like the Uneek product file: it needs "Short Code" and "MyPrice" columns.'], [], 0, []);
  const head = grid[hi].map(key); const iCode = head.indexOf('short code'), iPrice = head.indexOf('myprice'), iDesc = head.indexOf('full description'), iStyle = head.indexOf('product code');
  const byCode = new Map<string, CatalogueLine>(); let fileRows = 0, noPrice = 0, noCode = 0, dupes = 0; const styles = new Set<string>(); const unpriced: string[] = [];
  for (const r of grid.slice(hi + 1)) {
    if (!r.some((c) => text(c))) continue; fileRows++;
    const code = text(r[iCode]).toUpperCase().replace(/\s+/g, ''); if (!code) { noCode++; continue; }
    const cost = price(r[iPrice]); if (cost === null) { noPrice++; unpriced.push(code); continue; }
    if (byCode.has(code)) dupes++;
    if (iStyle >= 0 && text(r[iStyle])) styles.add(text(r[iStyle]).toUpperCase());
    const title = iDesc >= 0 ? text(r[iDesc]) : '';
    byCode.set(code, { supplier, item_code: code, cost, supplier_sku: code, ...(title ? { title } : {}) });
  }
  const rows = [...byCode.values()];
  const notes = [`${fileRows} rows in the file: ${rows.length} item codes across ${styles.size} styles will be added or updated at the MyPrice price.`];
  if (noPrice) notes.push(`${noPrice} rows have no usable MyPrice and were left out.`);
  if (noCode) notes.push(`${noCode} rows have no Short Code and were left out.`);
  if (dupes) notes.push(`${dupes} rows repeated a Short Code already seen; the later row was used.`);
  return finish(rows, rows.length ? [] : ['No rows with a Short Code and a MyPrice were found.'], notes, fileRows, unpriced);
}

// A small CSV reader (quoted fields, doubled quotes, line breaks inside quotes) for the supplier's own CSV files.
export function parseCsv(textIn: string): Grid {
  const out: Grid = []; let row: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < textIn.length; i++) {
    const ch = textIn[i];
    if (q) { if (ch === '"') { if (textIn[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"' && cur === '') q = true; // a quote only opens a quoted field at the start of a field; elsewhere (12" pizza) it is just a character
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && textIn[i + 1] === '\n') i++; row.push(cur); out.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur); out.push(row); }
  return out;
}

export function parsePriceFile(layout: PriceLayout, grid: Grid, supplier: string, known: ReadonlySet<string>, lines: readonly InternalLine[] = [], links: ReadonlyMap<string, string> = new Map()): PriceFileResult {
  const r = layout === 'uneek' ? parseUneek(grid, supplier) : layout === 'prestige' ? parsePrestige(grid, supplier, lines) : layout === 'ralawise' ? parseRalawise(grid, supplier, known, lines, links) : layout === 'pencarrie' ? parsePenCarrie(grid, supplier, known) : layout === 'portwest' ? parsePortwest(grid, supplier, known) : parseOrn(grid, supplier, known);
  if (r.rows.length > 20000) return finish([], ['This would load more than 20,000 lines, which is more than one import allows.'], r.notes, r.fileRows, r.unpriced);
  return r;
}

// Supplier CSVs are often saved by Excel in Windows-1252, not UTF-8 (Uneek's is): read as UTF-8 when the bytes allow it, otherwise as Windows-1252, so symbols and accents are not garbled.
export function decodeCsv(buf: ArrayBuffer): string {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^\uFEFF/, ''); } catch { return new TextDecoder('windows-1252').decode(buf); }
}

// Reads the first sheet of an .xlsx file. The reader is loaded only when a spreadsheet is picked.
export async function readSpreadsheet(file: File): Promise<Grid> {
  if (/\.csv$/i.test(file.name)) return parseCsv(decodeCsv(await file.arrayBuffer()));
  const { readSheet } = await import('read-excel-file/browser');
  return (await readSheet(file)) as Grid;
}
