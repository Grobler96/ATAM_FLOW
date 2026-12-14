// A tidy download for a decorator: ONE file per distinct design (not one per garment and position), named from the DecoNetwork worksheet, plus a plain
// "where it goes" sheet. Files that are byte-for-byte the same (same content hash) are one design. Different files that share a worksheet name stay
// separate and get a short location/size suffix so the decorator can tell them apart. Nothing here talks to the network; the zip is built in the browser.
import { threadLines, type WorksheetDesignRow } from './worksheetDesigns';
export const sheetColours = (d: Pick<WorksheetDesignRow, 'thread_colours' | 'image_colours'> | null | undefined): string[] => d ? [...threadLines({ thread_colours: d.thread_colours ?? [] }), ...((d.image_colours ?? []).length ? [`Print colours: ${(d.image_colours ?? []).join(', ')}`] : [])] : [];
export interface PackSource {
  path: string;                 // where the stored file lives
  fileName: string;             // the stored file's own name (gives the real extension)
  area: string;                 // where on the garment, e.g. "Left Chest"
  process: string | null;
  hash: string | null;          // content hash; files with the same hash are the same design
  lineId: string | null;        // the order item (garment line) this file belongs to
  widthMm: number | null; heightMm: number | null; stitches: number | null;
  designName: string | null;    // the "File Name" the worksheet gives this design
  product: string | null;       // the garment, from the worksheet or the pack
  colours: string[];            // thread or print colours, already worded
}
export interface PackGroup {
  name: string;                 // the name it gets inside the zip
  path: string;                 // one stored copy to fetch
  fromSheet: boolean;           // the name comes from the worksheet (otherwise it is only a position-based fallback)
  paths: string[];              // every stored copy of this same design (one per garment and position)
  process: string | null;
  places: string[];             // every position it goes on, without repeats
  garments: number;             // how many garment lines use it
  products: string[];
  widthMm: number | null; heightMm: number | null; stitches: number | null;
  colours: string[];
  count: number;                // how many separate files this replaces
}

const extOf = (n: string): string => { const m = /\.([A-Za-z0-9]{1,8})$/.exec(n.replace(/^.*[\\/]/, '')); return m ? m[1].toLowerCase() : ''; };
const stemOf = (n: string): string => n.replace(/^.*[\\/]/, '').replace(/\.[A-Za-z0-9]{1,8}$/, '');
// safe inside a zip and on any computer: letters, numbers, dash, underscore; everything else becomes an underscore
export const tidyName = (s: string): string => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/_+/g, '_').replace(/^[_-]+|[_-]+$/g, '').slice(0, 80);
const uniq = <T,>(a: T[]): T[] => Array.from(new Set(a));
const sizeTag = (w: number | null, h: number | null): string => (w && h ? `${Math.round(w)}x${Math.round(h)}mm` : '');

export function groupForPack(files: PackSource[]): PackGroup[] {
  const byKey = new Map<string, PackSource[]>();
  for (const f of files) { if (!f.path) continue; const k = f.hash ? `h:${f.hash}` : `p:${f.path}`; byKey.set(k, [...(byKey.get(k) ?? []), f]); }
  const raw = Array.from(byKey.values()).map((g) => {
    const first = g[0], ext = extOf(first.fileName) || extOf(first.path);
    const base = tidyName(stemOf(g.find((x) => x.designName)?.designName ?? '')) || tidyName(`${first.area} ${first.process ?? "file"}`) || 'design';
    return { g, first, ext, base };
  });
  const out: PackGroup[] = []; const used = new Set<string>();
  const clash = new Map<string, number>(); for (const r of raw) clash.set(`${r.base}.${r.ext}`, (clash.get(`${r.base}.${r.ext}`) ?? 0) + 1);
  const sorted = raw.sort((a, b) => `${a.base}${a.first.area}`.localeCompare(`${b.base}${b.first.area}`));
  for (const r of sorted) {
    const places = uniq(r.g.map((x) => x.area).filter(Boolean));
    let stem = r.base;
    if ((clash.get(`${r.base}.${r.ext}`) ?? 0) > 1) stem = [r.base, tidyName(places.join('-')).slice(0, 30), sizeTag(r.first.widthMm, r.first.heightMm)].filter(Boolean).join('_');
    let name = `${stem}.${r.ext}`.replace(/\.$/, ''); let n = 2;
    while (used.has(name.toLowerCase())) name = `${stem}_${n++}.${r.ext}`.replace(/\.$/, '');
    used.add(name.toLowerCase());
    const pick = <K extends keyof PackSource>(k: K) => r.g.find((x) => x[k] != null)?.[k] ?? null;
    out.push({ name, path: r.first.path, paths: uniq(r.g.map((x) => x.path)), fromSheet: r.g.some((x) => !!x.designName), process: r.first.process, places, garments: uniq(r.g.map((x) => x.lineId ?? x.area)).length,
      products: uniq(r.g.map((x) => x.product ?? '').filter(Boolean)), widthMm: pick('widthMm') as number | null, heightMm: pick('heightMm') as number | null,
      stitches: pick('stitches') as number | null, colours: (r.g.find((x) => x.colours.length > 0)?.colours) ?? [], count: r.g.length });
  }
  return out;
}

// The plain-English sheet that goes in the zip next to the files.
export function whereItGoes(orderRef: string, groups: PackGroup[]): string {
  const lines = [`Order ${orderRef}: where each file goes`, `${groups.length} file${groups.length === 1 ? '' : 's'} in this zip. Each one is used wherever it says below; you do not need a separate copy per garment.`, ''];
  for (const g of groups) {
    lines.push(g.name);
    lines.push(`  Goes on: ${g.places.join(', ') || 'see the order'}`);
    lines.push(`  Garments: ${g.garments}${g.products.length ? ` (${g.products.join('; ')})` : ''}`);
    const size = g.widthMm && g.heightMm ? `${(g.widthMm / 10).toFixed(1)} x ${(g.heightMm / 10).toFixed(1)} cm` : '';
    const bits = [g.process ?? '', size, g.stitches ? `${g.stitches.toLocaleString('en-GB')} stitches` : ''].filter(Boolean);
    if (bits.length) lines.push(`  Details: ${bits.join(', ')}`);
    if (g.colours.length) lines.push(`  Colours: ${g.colours.join('; ')}`);
    lines.push('');
  }
  return lines.join('\r\n');
}

// ---- a small store-only zip writer (no compression: artwork files are already compact, and it needs no extra library) ----
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(d: Uint8Array): number { let c = 0xffffffff; for (let i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
export interface ZipEntry { name: string; data: Uint8Array }
export function buildZip(entries: ZipEntry[], when = new Date()): Uint8Array {
  const enc = new TextEncoder(); const parts: Uint8Array[] = []; const central: Uint8Array[] = []; let offset = 0;
  const time = ((when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1)) & 0xffff;
  const date = ((Math.max(0, when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate()) & 0xffff;
  for (const e of entries) {
    const name = enc.encode(e.name), crc = crc32(e.data), size = e.data.length;
    const lh = new DataView(new ArrayBuffer(30)); lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
    lh.setUint16(10, time, true); lh.setUint16(12, date, true); lh.setUint32(14, crc, true); lh.setUint32(18, size, true); lh.setUint32(22, size, true); lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    parts.push(new Uint8Array(lh.buffer), name, e.data);
    const ch = new DataView(new ArrayBuffer(46)); ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
    ch.setUint16(12, time, true); ch.setUint16(14, date, true); ch.setUint32(16, crc, true); ch.setUint32(20, size, true); ch.setUint32(24, size, true); ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), name);
    offset += 30 + name.length + size;
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22)); end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true); end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)]; const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0)); let o = 0; for (const p of all) { out.set(p, o); o += p.length; }
  return out;
}

// Fetch one copy of each design, add the "where it goes" sheet, and hand the browser a zip. `signed` gives a short-lived link for a stored path.
export async function downloadPackZip(orderRef: string, files: PackSource[], signed: (path: string) => Promise<string | null>): Promise<{ ok: boolean; error?: string; count?: number }> {
  const groups = groupForPack(files); if (groups.length === 0) return { ok: false, error: 'There are no stored files to put in a zip yet.' };
  const entries: ZipEntry[] = [];
  for (const g of groups) {
    const url = await signed(g.path); if (!url) return { ok: false, error: `Could not get ${g.name}.` };
    const res = await fetch(url); if (!res.ok) return { ok: false, error: `Could not get ${g.name}.` };
    entries.push({ name: g.name, data: new Uint8Array(await res.arrayBuffer()) });
  }
  entries.push({ name: 'WHERE-IT-GOES.txt', data: new TextEncoder().encode(whereItGoes(orderRef, groups)) });
  const blob = new Blob([buildZip(entries) as BlobPart], { type: 'application/zip' }); const href = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = href; a.download = `${tidyName(orderRef) || 'order'}-artwork.zip`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(href), 10000);
  return { ok: true, count: groups.length };
}
