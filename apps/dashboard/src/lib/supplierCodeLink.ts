import { parseCsv } from './catalogue';
import type { InternalLine } from './priceFiles';

// Linking items that carry a DecoNetwork number to the supplier's own code (Ralawise). Step 1: export the items still unlinked. Step 2 (scripts/ralawise_link.py, or by hand):
// fill in the Ralawise code. Step 3: pick that file in "Load a supplier's price file" along with the Ralawise price file, which supplies each item's price.
export const LINK_HEADER = ['Item code', 'Style code', 'Colour', 'Size', 'Supplier', 'Ralawise code'];

const cell = (v: string | null | undefined) => { const t = (v ?? '').replace(/\r?\n/g, ' '); return /[",]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };

// Items with a DecoNetwork number that the catalogue does not have yet (an item in the catalogue has been linked), for the Ralawise supplier or any not named.
export function itemsToLink(lines: readonly InternalLine[], inCatalogue: ReadonlySet<string>): InternalLine[] {
  const seen = new Set<string>();
  return lines.filter((l) => { if (inCatalogue.has(l.sku) || seen.has(l.sku) || !l.product_code.trim()) return false; seen.add(l.sku); return true; })
    .sort((a, b) => a.product_code.localeCompare(b.product_code) || (a.colour ?? '').localeCompare(b.colour ?? '') || (a.size ?? '').localeCompare(b.size ?? ''));
}
export function itemsToLinkCsv(items: readonly InternalLine[]): string {
  return [LINK_HEADER.join(','), ...items.map((l) => [l.sku, l.product_code, l.colour, l.size, l.supplier, ''].map(cell).join(','))].join('\n') + '\n';
}

const norm = (h: string) => h.toLowerCase().replace(/[^a-z]/g, '');
export interface ParsedLinks { links: Map<string, string>; problems: string[]; blank: number }
// Reads the file back: the item code and the Ralawise code. Rows with no Ralawise code are skipped (left for next time); the same item twice with different codes is refused.
export function parseLinks(text: string): ParsedLinks {
  const grid = parseCsv(text); const links = new Map<string, string>(); const problems: string[] = []; let blank = 0;
  if (grid.length < 2) return { links, problems: ['The file needs a header row and at least one item.'], blank };
  const head = grid[0].map(norm); const iItem = head.findIndex((h) => h === 'itemcode' || h === 'item' || h === 'sku'); const iCode = head.findIndex((h) => h === 'ralawisecode' || h === 'suppliercode' || h === 'suppliersku');
  if (iItem < 0) problems.push('There is no "Item code" column.'); if (iCode < 0) problems.push('There is no "Ralawise code" column.');
  if (problems.length) return { links, problems, blank };
  for (const r of grid.slice(1)) {
    const item = (r[iItem] ?? '').trim(), code = (r[iCode] ?? '').trim().replace(/\s+/g, '');
    if (!item) continue; if (!code) { blank++; continue; }
    if (!/^[A-Za-z0-9._-]{3,40}$/.test(code)) { problems.push(`${item}: "${code}" does not look like a Ralawise code.`); continue; }
    const had = links.get(item); if (had && had.toUpperCase() !== code.toUpperCase()) { problems.push(`${item} is in the file twice with different codes (${had} and ${code}).`); continue; }
    links.set(item, code);
  }
  return { links, problems, blank };
}
