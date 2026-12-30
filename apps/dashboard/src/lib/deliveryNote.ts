import atam from '../assets/note-atam.png?inline';
import portal from '../assets/note-atam-portal.png?inline';
import cpi from '../assets/note-cpi.png?inline';
import type { OrderLineRow, OrderRow } from '../data/types';
import { supabase } from './api';
import type { DeliveryFacts, Party } from './boxes';
import { addressLines, type ParcelRow } from './dispatch';
import { PRINT_CSS } from './labelPrint';

// The logos are inside the page itself, so printing never waits for a picture to load.
// The delivery note that goes in with an order, laid out like the one from DecoNetwork, with a column for which box each item is in.
export type NoteOrder = Pick<OrderRow, 'order_ref' | 'customer_name' | 'store_name' | 'order_date' | 'due_date' | 'customer_po' | 'shipping_method'>;
export interface NoteRow { sku: string; product: string; size: string; colour: string; qty: number; notes: string; box: string }

const esc = (v: unknown): string => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
const day = (iso: string | null | undefined) => { const d = iso ? new Date(iso) : null; return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/London' }) : ''; };

// Whose name goes on it. HH Global orders go out with nobody's: no logo, name, address or web address (Daniel, 30 December).
// They mostly come from HH's own store, but some are placed on the main atam one, so who is paying counts too.
export type Brand = 'atam' | 'cpi' | 'none';
const isHh = (who: string | null | undefined) => /^\s*hh (global|associates)\b|@hhglobal\./i.test(who ?? '');
export function brandOf(store: string | null | undefined, domain: string | null | undefined, ...payers: (string | null | undefined)[]): Brand {
  const s = (store ?? '').toLowerCase(), d = (domain ?? '').toLowerCase();
  if (payers.some(isHh) || /^hhg\./.test(d) || /\bhh global\b/.test(s)) return 'none';
  if (d) return /(^|\.)cpi(workwear)?\./.test(d) ? 'cpi' : 'atam';
  return /\bcpi\b|johnstone/.test(s) ? 'cpi' : 'atam';
}

const partyLines = (p: Party | null | undefined): string[] => (p ? [p.name, p.company, ...String(p.street ?? '').split(/\r?\n/), p.city, p.county, p.postcode, p.country].map((x) => String(x ?? '').trim()).filter(Boolean) : []);

// One row for each line of the order, with the boxes it went in. When the boxes are known, only what is in them is listed.
export function noteRows(lines: readonly OrderLineRow[], parcels: readonly ParcelRow[], facts: DeliveryFacts | null): NoteRow[] {
  const known = parcels.length > 0 && parcels.every((p) => p.contents), where = new Map<string, { no: number; qty: number }[]>(), saved = new Map<string, NonNullable<ParcelRow['contents']>[number]>();
  if (known) for (const p of [...parcels].sort((a, b) => a.parcel_no - b.parcel_no)) for (const i of p.contents ?? []) { where.set(i.line, [...(where.get(i.line) ?? []), { no: p.parcel_no, qty: i.qty }]); saved.set(i.line, i); }
  const row = (id: string, l: OrderLineRow | undefined, qty: number): NoteRow => {
    const s = saved.get(id), f = l?.deco_line_id ? facts?.lines?.[l.deco_line_id] : undefined, w = where.get(id) ?? [];
    return { sku: s?.sku ?? l?.sku ?? '', product: f?.title || s?.name || l?.product_name || '', size: s?.size ?? l?.size ?? '', colour: s?.colour ?? l?.colour ?? '', qty, notes: f?.note ?? '', box: w.length === 1 ? `Box ${w[0].no}` : w.map((x) => `Box ${x.no}: ${x.qty}`).join('\n') };
  };
  const by = new Map(lines.map((l) => [l.id, l])), out = known ? [...where].map(([id, w]) => row(id, by.get(id), w.reduce((s, x) => s + x.qty, 0))) : lines.filter((l) => l.qty_required > 0).map((l) => row(l.id, l, l.qty_required));
  return out.sort((a, b) => a.product.localeCompare(b.product) || a.colour.localeCompare(b.colour) || a.size.localeCompare(b.size, 'en', { numeric: true }) || a.notes.localeCompare(b.notes));
}

export function deliveryNoteHtml(o: NoteOrder, lines: readonly OrderLineRow[], parcels: readonly ParcelRow[], facts: DeliveryFacts | null, logos = { atam, cpi, portal }): string {
  const s = facts?.seller, brand = brandOf(s?.store ?? o.store_name, s?.domain, o.customer_name, facts?.billing?.company, facts?.billing?.email), rows = noteRows(lines, parcels, facts), total = rows.reduce((n, r) => n + r.qty, 0), ordered = lines.reduce((n, l) => n + l.qty_required, 0), boxes = parcels.length;
  const ours = brand === 'none' ? [] : [s?.company || (brand === 'cpi' ? 'CPI Corporate Solutions' : 'CPI Trading As Atam Workwear'), ...(s?.street ? partyLines({ ...s, name: null, company: null }) : ['1 First Avenue', 'Sherburn Industrial Park', 'Leeds', 'LS25 6PD', 'United Kingdom']), ...(s?.domain ? [s.domain] : [])];
  const coll = parcels[0]?.kind === 'collection', bill = partyLines(facts?.billing), to = addressLines(parcels[0]?.ship_to), ship = to.length ? to : partyLines(facts?.shipping).length ? partyLines(facts?.shipping) : bill;
  const meta: [string, string | null | undefined][] = [['PO number', parcels[0]?.customer_po ?? o.customer_po], ['Date', day(o.order_date)], ['Dispatch by', day(o.due_date)], ['Delivery', parcels[0]?.shipping_method ?? o.shipping_method], ['Job name', facts?.job]];
  const block = (title: string, l: string[], more: string[] = []) => `<div><h2>${title}</h2>${l.map((x) => `<div>${esc(x)}</div>`).join('')}${more.length ? `<div class="gap">${more.map((x) => `<div>${esc(x)}</div>`).join('')}</div>` : ''}</div>`;
  const reach = [facts?.billing?.phone ? `Phone: ${facts.billing.phone}` : '', facts?.billing?.email ? `Email: ${facts.billing.email}` : ''].filter(Boolean);
  return `<main class="dnote"><header><div class="who">${brand === 'none' ? '' : `<img alt="${brand === 'cpi' ? 'CPI' : 'atam Workwear'}" src="${esc(brand === 'cpi' ? logos.cpi : /order portal/i.test(s?.store ?? o.store_name ?? '') ? logos.portal : logos.atam)}">`}${ours.map((x, i) => `<div${i === 0 ? ' class="b"' : ''}>${esc(x)}</div>`).join('')}</div><h1>Delivery Note</h1>
<div class="meta"><div class="b">Order ${esc(o.order_ref)}</div><dl>${meta.filter(([, v]) => v && String(v).trim()).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl></div></header>
<section class="addr">${bill.length ? block('Billing address', bill, reach) : ''}${block(coll ? 'Collection by' : 'Delivery address', ship.length ? ship : [coll ? o.customer_name ?? '' : 'No address: check the order'])}</section>
<table><thead><tr><th>SKU</th><th>Product</th><th>Size</th><th>Colour</th><th class="n">Qty</th><th>Box</th><th>Notes</th></tr></thead>
<tbody>${rows.map((r) => `<tr><td>${esc(r.sku)}</td><td>${esc(r.product)}</td><td>${esc(r.size)}</td><td>${esc(r.colour)}</td><td class="n">${r.qty}</td><td class="box">${esc(r.box).replace(/\n/g, '<br>')}</td><td>${esc(r.notes)}</td></tr>`).join('')}</tbody></table>
<p class="sum"><b>${total} ${total === 1 ? 'item' : 'items'}${boxes ? ` in ${boxes} ${boxes === 1 ? 'box' : 'boxes'}` : ''}</b>${total < ordered ? `<br>This delivery is ${total} of the ${ordered} items on the order.` : ''}</p></main>`;
}

export const NOTE_CSS = `@page{size:A4;margin:12mm}
.dnote{font-size:9.5pt;line-height:1.4;max-width:186mm;margin:0 auto}.dnote .b{font-weight:700}
.dnote header{display:grid;grid-template-columns:1fr auto 1fr;gap:6mm;align-items:start}.dnote h1{margin:0;font-size:18pt}.dnote .who img{display:block;height:13mm;max-width:55mm;object-fit:contain;object-position:left;margin-bottom:3mm}
.dnote .meta{text-align:right}.dnote .meta>.b{font-size:12pt;margin-bottom:3mm}.dnote dl{display:grid;grid-template-columns:auto auto;gap:.6mm 4mm;justify-content:end;margin:0;text-align:left}.dnote dt{color:#444;text-align:right}.dnote dd{margin:0;font-weight:700;max-width:45mm;overflow-wrap:anywhere}
.dnote .addr{display:grid;grid-template-columns:1fr 1fr;gap:8mm;margin:8mm 0}.dnote h2{margin:0 0 1.5mm;padding-bottom:1mm;border-bottom:1px solid #000;font-size:10.5pt}.dnote .gap{margin-top:2mm}
.dnote table{width:100%;border-collapse:collapse}.dnote thead{display:table-header-group}.dnote tr{break-inside:avoid;page-break-inside:avoid}.dnote th,.dnote td{padding:1.8mm 2mm;border-bottom:1px solid #bbb;text-align:left;vertical-align:top;overflow-wrap:break-word}.dnote th{white-space:nowrap;border-bottom:1.5px solid #000;font-size:9pt}.dnote .n{text-align:right;white-space:nowrap}.dnote .box{white-space:nowrap;font-weight:700;min-width:16mm}
.dnote .sum{margin:5mm 0 0;text-align:right;font-size:11pt;break-inside:avoid}`;

// Opens the note in a print window. The window opens first, while the browser still counts it as the person's own click, and fills once the order is read.
export async function printDeliveryNote(orderId: string, parcels: readonly ParcelRow[]): Promise<{ ok: boolean; error?: string }> {
  const w = window.open('', '_blank', 'width=900,height=900'); if (!w) return { ok: false, error: 'The browser blocked the print window. Allow pop-ups for this site, then print again.' };
  w.document.write('<p style="font-family:Arial">Getting the delivery note ready…</p>');
  const [o, l, f] = await Promise.all([supabase.from('ui_orders').select('*').eq('id', orderId), supabase.from('ui_order_lines').select('*').eq('order_id', orderId), supabase.from('ui_delivery_facts').select('*').eq('order_id', orderId)]);
  const order = ((o.data ?? []) as OrderRow[]).find((x) => x.id === orderId), bad = o.error ?? l.error ?? f.error;
  if (bad || !order) { w.close(); return { ok: false, error: bad ? 'The order could not be read. Try again in a moment.' : 'Flow does not have this order any more, so print the note from DecoNetwork.' }; }
  const lines = ((l.data ?? []) as OrderLineRow[]).filter((x) => x.order_id === orderId), facts = ((f.data ?? []) as { order_id: string; facts: DeliveryFacts }[]).find((x) => x.order_id === orderId)?.facts ?? null;
  w.document.open();
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Delivery note ${esc(order.order_ref)}</title><style>${PRINT_CSS}${NOTE_CSS}</style></head><body>${deliveryNoteHtml(order, lines, parcels, facts)}<script>window.onload=function(){setTimeout(function(){window.focus();window.print();},250)}<\/script></body></html>`);
  w.document.close(); return { ok: true };
}
