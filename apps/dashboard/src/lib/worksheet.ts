import type { OrderLineRow, OrderRow } from '../data/types';
import type { QueueRow } from './dispatch';
import type { ArtworkFileRow } from './proofs';
import { matchWorksheetDesign, mmToCm, nonMadeiraThreads, sheetPosition, swatchColour, threadLines, type WorksheetDesignRow } from './worksheetDesigns';
import { esc, safeUrl } from './proofSheet';
import { fileNameOf } from './artworkFiles';

// The production worksheet: one printed sheet per order, laid out like the DecoNetwork production order (production order number and dispatch date in the top bar, dispatch method,
// then each garment with its sizes and quantities and each design on it). It is made in the browser from what Flow already holds and sends nothing.
// Only what Flow actually holds is printed: where a design has no size, position, stitch count or picture the cell says so, and the sheet lists what is
// missing at the end, so nothing is guessed. The "item" number is DecoNetwork's product line number, the same one the artwork files hang off.
const SIZE_ORDER = ['xxs', 'xs', 'extra small', 's', 'small', 'm', 'medium', 'l', 'large', 'xl', 'extra large', '2xl', 'xxl', '3xl', 'xxxl', '4xl', '5xl'];
const sizeRank = (s: string | null): number => { const i = SIZE_ORDER.indexOf((s ?? '').trim().toLowerCase()); return i === -1 ? 999 : i; };
const day = (iso: string | null | undefined): string => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');

export interface WsDesign { area: string; process: string; format: string; version: number; size: string | null; position: string | null; stitches: number | null; colourChanges: number | null; threads: string[]; offBrand: string[]; colours: string[]; approval: string; picture: string; file: string; stored: boolean; hash: string | null }
export interface WsGarment { key: string; product: string; colour: string; sizes: { size: string; qty: number }[]; total: number; designs: WsDesign[] }
export interface Worksheet { ref: string; customer: string; po: string | null; due: string | null; method: string | null; collection: boolean; garments: WsGarment[]; orderDesigns: WsDesign[]; units: number; gaps: string[] }

const cm = (mm: number): string => `${(mm / 10).toFixed(2).replace(/\.?0+$/, '')}`;
// the file name as the customer's file was called: Flow stores Drive files as <drive id>-order-<n>-...; the id in front is dropped
const fileName = (path: string | null): string => { const n = fileNameOf(path); const m = n.match(/^.+?-(order-\d+-.*)$/); return m ? m[1] : n; };
const designOf = (f: ArtworkFileRow, sheet: WorksheetDesignRow[] = [], pics: Record<string, string> = {}): WsDesign => {
  const w = matchWorksheetDesign(f, sheet);   // what DecoNetwork's own production sheet says about this design, when Flow has read it
  const sheetSize = w && w.width_mm && w.height_mm ? `${mmToCm(w.width_mm)} x ${mmToCm(w.height_mm)} cm` : null;
  return {
    area: f.area, process: (f.process ?? '').trim() || '—', format: f.file_format ? f.file_format.toUpperCase() : '—', version: f.version,
    // the size DecoNetwork's sheet gives is where the design is placed on the garment, so it comes first; a file's own size is the artwork's canvas (a print file's can be larger than the print)
    size: sheetSize ?? (f.width_mm && f.height_mm ? `${cm(f.width_mm)} x ${cm(f.height_mm)} cm` : f.px_width && f.px_height ? `${f.px_width} x ${f.px_height} px (print size not recorded)` : null),
    position: f.placement?.trim() || (w ? sheetPosition(w) : null),
    stitches: f.stitch_count && f.stitch_count > 0 ? f.stitch_count : w?.stitch_count && w.stitch_count > 0 ? w.stitch_count : null,
    colourChanges: typeof f.colour_changes === 'number' && f.colour_changes >= 0 ? f.colour_changes : null,
    threads: w ? threadLines(w) : [], offBrand: w ? nonMadeiraThreads(w) : [], colours: w ? w.image_colours : [],
    approval: f.approval_status === 'approved' ? 'Approved' : f.approval_status === 'rejected' ? 'Rejected' : f.approval_status === 'pending' ? 'Waiting for the customer' : 'Not known', picture: safeUrl(f.thumbnail_url) || safeUrl(pics[f.id]), file: fileName(f.storage_path), stored: f.storage_status === 'stored' || f.storage_status === 'manual', hash: f.content_hash && f.storage_status === 'stored' ? f.content_hash : null };
};

export function buildWorksheet(order: Pick<OrderRow, 'order_ref' | 'customer_name' | 'due_date'>, dispatch: QueueRow | null, lines: OrderLineRow[], files: ArtworkFileRow[], sheet: WorksheetDesignRow[] = [], pics: Record<string, string> = {}): Worksheet {
  // embroidery first, then print, always; within each, by placement
  const embFirst = (a: WsDesign, b: WsDesign): number => Number(b.process.toLowerCase() === 'embroidery') - Number(a.process.toLowerCase() === 'embroidery') || a.area.localeCompare(b.area);
  const keyOf = (l: OrderLineRow): string => l.deco_line_id ?? l.sku ?? l.id;
  const current = files.filter((f) => f.is_current);
  const by = new Map<string, WsGarment>();
  for (const l of lines) {
    const k = keyOf(l); let g = by.get(k);
    if (!g) { g = { key: k, product: l.product_name ?? 'Item', colour: l.colour ?? '', sizes: [], total: 0, designs: current.filter((f) => f.deco_line_id === k).map((f) => designOf(f, sheet, pics)).sort(embFirst) }; by.set(k, g); }
    const sz = (l.size ?? '').trim() || '—'; const hit = g.sizes.find((s) => s.size === sz);
    if (hit) hit.qty += l.qty_required; else g.sizes.push({ size: sz, qty: l.qty_required });
    g.total += l.qty_required;
  }
  const garments = [...by.values()].map((g) => ({ ...g, sizes: [...g.sizes].sort((a, b) => sizeRank(a.size) - sizeRank(b.size) || a.size.localeCompare(b.size)) })).sort((a, b) => a.key.localeCompare(b.key));
  const lineKeys = new Set(garments.map((g) => g.key));
  const orderDesigns = current.filter((f) => !f.deco_line_id || !lineKeys.has(f.deco_line_id)).map((f) => designOf(f, sheet, pics)).sort(embFirst);
  const all = [...garments.flatMap((g) => g.designs), ...orderDesigns];
  const gaps: string[] = [];
  const n = (pred: (d: WsDesign) => boolean): number => all.filter(pred).length;
  if (all.length === 0) gaps.push('No designs are held in Flow for this order yet.');
  if (n((d) => !d.size)) gaps.push(`${n((d) => !d.size)} of ${all.length} designs have no size recorded.`);
  if (n((d) => !d.position)) gaps.push(`${n((d) => !d.position)} of ${all.length} designs have no position recorded.`);
  if (n((d) => d.process.toLowerCase() === 'embroidery' && d.stitches === null)) gaps.push('An embroidery design has no stitch count recorded.');
  if (n((d) => !d.picture)) gaps.push(`${n((d) => !d.picture)} of ${all.length} designs have no picture held in Flow.`);
  if (n((d) => d.process.toLowerCase() === 'embroidery' && d.threads.length === 0)) gaps.push('Thread colours are not held for ' + n((d) => d.process.toLowerCase() === 'embroidery' && d.threads.length === 0) + ' embroidery design(s): the DecoNetwork production sheet has not been read yet, or lists none.');
  if (n((d) => d.process.toLowerCase() !== 'embroidery' && d.colours.length === 0)) gaps.push('Print colours are not held for ' + n((d) => d.process.toLowerCase() !== 'embroidery' && d.colours.length === 0) + ' print design(s).');
  if (n((d) => d.offBrand.length > 0)) gaps.push(`${n((d) => d.offBrand.length > 0)} embroidery design(s) list a thread that is not Madeira: the design file needs correcting before it is run.`);
  if (garments.length) gaps.push('Garment pictures are not held in Flow: use the DecoNetwork order for those.');
  return { ref: order.order_ref, customer: order.customer_name ?? '—', po: dispatch?.customer_po ?? null, due: order.due_date, method: dispatch?.shipping_method ?? null, collection: !!dispatch?.is_collection, garments, orderDesigns, units: garments.reduce((s, g) => s + g.total, 0), gaps };
}

// Grouping by logo (Daniel, 2 Dec): the same stored file used on several garments is shown once, with the garments that carry it listed underneath. "The same logo" here means the
// identical stored file (same content hash, and the same kind of decoration), so nothing is guessed: a design with no stored file is never grouped and stays on its garment.
export interface WsLogoUse { key: string; product: string; colour: string; sizes: { size: string; qty: number }[]; total: number; area: string; size: string | null; position: string | null }
export interface WsLogoGroup { key: string; design: WsDesign; uses: WsLogoUse[]; units: number; sizesDiffer: boolean }
export interface WsByLogo { logos: WsLogoGroup[]; loose: WsGarment[] }
const isEmb = (d: WsDesign): boolean => d.process.toLowerCase() === 'embroidery';
export function groupByLogo(w: Worksheet): WsByLogo {
  const groups = new Map<string, WsLogoGroup>(); const loose: WsGarment[] = [];
  for (const g of w.garments) {
    const own: WsDesign[] = [];
    for (const d of g.designs) {
      if (!d.hash) { own.push(d); continue; }
      const key = (isEmb(d) ? 'emb:' : 'print:') + d.hash; let grp = groups.get(key);
      if (!grp) { grp = { key, design: d, uses: [], units: 0, sizesDiffer: false }; groups.set(key, grp); }
      else if (!grp.design.picture && d.picture) grp.design = d;
      grp.uses.push({ key: g.key, product: g.product, colour: g.colour, sizes: g.sizes, total: g.total, area: d.area, size: d.size, position: d.position });
      grp.units += g.total;
    }
    if (own.length) loose.push({ ...g, designs: own });
  }
  const logos = [...groups.values()].map((g) => ({ ...g, sizesDiffer: new Set(g.uses.map((u) => u.size ?? '')).size > 1 }))
    .sort((a, b) => Number(isEmb(b.design)) - Number(isEmb(a.design)) || a.design.file.localeCompare(b.design.file) || a.key.localeCompare(b.key));
  return { logos, loose };
}

const CSS = `*{box-sizing:border-box}body{font:12px/1.35 Arial,Helvetica,sans-serif;color:#111;margin:0}.pg{padding:12mm}.bar{background:#111;color:#fff;font-size:17px;display:flex;justify-content:space-between;gap:12mm;padding:6px 10px;margin-bottom:10px}.proc{font-weight:bold;font-size:11px;letter-spacing:.06em;margin:8px 0 0}
.top{display:flex;justify-content:space-between;gap:12mm;margin-bottom:10px}h2{font-size:15px;margin:0 0 4px}.dim{color:#555}.hl{background:#ff0;padding:0 3px}.k{color:#555;font-size:10px;text-transform:uppercase;letter-spacing:.04em}
.item{background:#777;color:#fff;font-weight:bold;padding:4px 8px;margin-top:10px;display:flex;justify-content:space-between}table{width:100%;border-collapse:collapse;margin:4px 0}th,td{border:1px solid #bbb;padding:3px 6px;text-align:left;vertical-align:top}th{background:#eee;font-size:10px;text-transform:uppercase}
.sw{display:inline-block;width:9px;height:9px;border:1px solid #888;margin-right:4px;vertical-align:middle}.pic{width:30mm}.pic img{max-width:28mm;max-height:22mm}.none{color:#a00}.sz td,.sz th{text-align:center}.box{border:1px solid #999;padding:6px;margin:8px 0;min-height:18mm}.gap{border:1px dashed #a00;padding:6px;margin-top:10px;color:#a00}.gap ul{margin:2px 0 0 16px;padding:0}
@media print{.pg{padding:8mm}}`;

const picCell = (d: WsDesign): string => `<td class="pic">${d.picture ? `<img src="${esc(d.picture)}" alt="">` : '<span class="none">no picture</span>'}</td>`;
const stitchCell = (d: WsDesign): string => `<td>${d.stitches !== null ? d.stitches.toLocaleString('en-GB') + (d.colourChanges !== null ? `<br><span class="dim">${d.colourChanges} colour change${d.colourChanges === 1 ? '' : 's'}</span>` : '') : d.process.toLowerCase() === 'embroidery' ? '<span class="none">not recorded</span>' : '—'}</td>`;
const colourCell = (d: WsDesign): string => `<td>${d.threads.length ? d.threads.map((t) => esc(t)).join('<br>') + (d.offBrand.length ? `<br><b class="none">NOT MADEIRA: ${d.offBrand.map((t) => esc(t)).join(', ')}. Correct the design file.</b>` : '') : d.colours.length ? d.colours.map((c) => { const sw = swatchColour(c); return `${sw ? `<span class="sw" style="background:${sw}"></span>` : ''}${esc(c)}`; }).join('<br>') : '<span class="none">not recorded</span>'}</td>`;
const fileCell = (d: WsDesign): string => `<td>${d.file ? `<span style="word-break:break-all">${esc(d.file)}</span><br>` : ''}${esc(d.format)} v${d.version}${d.stored ? '' : '<br><span class="none">file not stored</span>'}</td>`;
const designRows = (ds: WsDesign[]): string => ds.length === 0 ? '<tr><td colspan="8" class="none">No design held in Flow for this item.</td></tr>' : ds.map((d) => `<tr>${picCell(d)}<td><b>${esc(d.area)}</b><br><span class="dim">${esc(d.process)}</span></td>
<td>${d.size ? esc(d.size) : '<span class="none">not recorded</span>'}</td><td>${d.position ? esc(d.position) : '<span class="none">not recorded</span>'}</td>${stitchCell(d)}
${colourCell(d)}
${fileCell(d)}<td>${esc(d.approval)}</td></tr>`).join('');
const DHEAD = '<thead><tr><th>Picture</th><th>Placement</th><th>Size</th><th>Position</th><th>Stitches</th><th>Colours</th><th>File</th><th>Customer approval</th></tr></thead>';

// embroidery first, then print: each in its own table under a heading
const designTables = (ds: WsDesign[]): string => {
  if (ds.length === 0) return `<table>${DHEAD}<tbody>${designRows(ds)}</tbody></table>`;
  const emb = ds.filter((d) => d.process.toLowerCase() === 'embroidery'), rest = ds.filter((d) => d.process.toLowerCase() !== 'embroidery');
  return [emb.length ? `<div class="proc">EMBROIDERY</div><table>${DHEAD}<tbody>${designRows(emb)}</tbody></table>` : '', rest.length ? `<div class="proc">PRINT</div><table>${DHEAD}<tbody>${designRows(rest)}</tbody></table>` : ''].join('');
};

const sizeText = (sz: { size: string; qty: number }[]): string => sz.map((x) => `${esc(x.size)} ${x.qty}`).join(' &nbsp; ');
const logoBlock = (g: WsLogoGroup): string => `<div class="item"><span>LOGO: ${isEmb(g.design) ? 'EMBROIDERY' : esc(g.design.process.toUpperCase())} &nbsp; ${esc(g.design.file || 'file name not recorded')}</span><span>${g.uses.length} item${g.uses.length === 1 ? '' : 's'} &nbsp; ${g.units} units</span></div>
<table><thead><tr><th>Picture</th><th>Stitches</th><th>Colours</th><th>File</th><th>Customer approval</th></tr></thead><tbody><tr>${picCell(g.design)}${stitchCell(g.design)}${colourCell(g.design)}${fileCell(g.design)}<td>${esc(g.design.approval)}</td></tr></tbody></table>
<table><thead><tr><th>Item</th><th>Product</th><th>Colour</th><th>Placement</th><th>Size</th><th>Position</th><th>Sizes and quantities</th><th>Total</th></tr></thead><tbody>${g.uses.map((u) => `<tr><td>${esc(u.key)}</td><td>${esc(u.product)}</td><td>${esc(u.colour)}</td><td>${esc(u.area)}</td><td>${u.size ? esc(u.size) : '<span class="none">not recorded</span>'}</td><td>${u.position ? esc(u.position) : '<span class="none">not recorded</span>'}</td><td>${sizeText(u.sizes)}</td><td><b>${u.total}</b></td></tr>`).join('')}</tbody></table>${g.sizesDiffer ? '<p class="none">This logo is a different size on different items: check the size column.</p>' : ''}`;

export function worksheetHtml(w: Worksheet, printedAt: Date = new Date(), byLogo = false): string {
  const bl = byLogo ? groupByLogo(w) : null;
  const garments = bl ? bl.logos.map(logoBlock).join('') + `<div class="proc">ALL ITEMS ON THIS ORDER</div><table class="sz"><thead><tr><th>Item</th><th>Product</th><th>Colour</th><th>Sizes and quantities</th><th>Total</th></tr></thead><tbody>${w.garments.map((g) => `<tr><td>${esc(g.key)}</td><td>${esc(g.product)}</td><td>${esc(g.colour)}</td><td>${sizeText(g.sizes)}</td><td><b>${g.total}</b></td></tr>`).join('')}</tbody></table>`
      + (bl.loose.length ? '<div class="proc">DESIGNS WITH NO STORED FILE (not grouped)</div>' + bl.loose.map((g) => `<div class="item"><span>ITEM: ${esc(g.key)} &nbsp; ${esc(g.product)}</span><span>${esc(g.colour)}</span></div>${designTables(g.designs)}`).join('') : '')
    : '';
  const perGarment = byLogo ? '' : w.garments.map((g) => `<div class="item"><span>ITEM: ${esc(g.key)} &nbsp; ${esc(g.product)}</span><span>${esc(g.colour)}</span></div>
<table class="sz"><thead><tr><th>Size</th>${g.sizes.map((s) => `<th>${esc(s.size)}</th>`).join('')}<th>Total</th></tr></thead><tbody><tr><td>Qty</td>${g.sizes.map((s) => `<td>${s.qty}</td>`).join('')}<td><b class="hl">${g.total}</b></td></tr></tbody></table>
${designTables(g.designs)}`).join('');
  const body = byLogo ? garments : perGarment;
  const extra = w.orderDesigns.length ? `<div class="item"><span>DESIGNS FOR THE WHOLE ORDER</span><span></span></div>${designTables(w.orderDesigns)}` : '';
  return `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><title>Production worksheet ${esc(w.ref)}</title><style>${CSS}</style></head><body><section class="pg">
<div class="bar"><span>PRODUCTION ORDER #: ${esc(w.ref.replace('#', ''))}</span><span>DISPATCH DATE: ${esc(day(w.due))}</span></div>
<div class="top"><div><h2>${esc(w.customer)}</h2></div>
<div><div><span class="k">Dispatch by</span><br><b class="hl">${esc(w.collection ? 'Customer collects' : w.method ?? '—')}</b></div>${w.po ? `<div style="margin-top:6px"><span class="k">Customer PO</span><br>${esc(w.po)}</div>` : ''}<div style="margin-top:6px"><span class="k">Units</span><br><b>${w.units}</b></div></div></div>
<div class="box"><div class="k">Order notes</div></div>
${body}${extra}
<div class="gap"><b>Not held in Flow (nothing here is guessed):</b><ul>${w.gaps.map((g) => `<li>${esc(g)}</li>`).join('')}</ul></div>
<p class="dim">Printed ${esc(day(printedAt.toISOString()))} from ATAM_FLOW.</p></section><script>window.onload=function(){setTimeout(function(){window.print()},300)}</script></body></html>`;
}

// Opens the sheet in a new window and prints. Returns false if the browser blocked the window.
export function printWorksheet(w: Worksheet, byLogo = false): boolean {
  const win = window.open('', '_blank'); if (!win) return false;
  win.document.open(); win.document.write(worksheetHtml(w, new Date(), byLogo)); win.document.close(); return true;
}
// The same, when the sheet needs something fetched first (picture links): the window is opened straight away, while the click still counts, then filled in.
export function printWorksheetLater(build: () => Promise<Worksheet>, byLogo = false): boolean {
  const win = window.open('', '_blank'); if (!win) return false;
  win.document.open(); win.document.write('<!doctype html><title>Production worksheet</title><p style="font:14px Arial;padding:20px">Preparing the worksheet…</p>'); win.document.close();
  void build().then((w) => { win.document.open(); win.document.write(worksheetHtml(w, new Date(), byLogo)); win.document.close(); }, () => { win.document.body.textContent = 'The worksheet could not be prepared. Close this window and try again.'; });
  return true;
}
