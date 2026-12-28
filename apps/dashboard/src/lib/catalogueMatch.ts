import { isDecoNumber, type CatItem, type CatStyle } from './catalogueBrowse';
import { normSize, normText } from './itemsToSetUp';
import { rangeColour, rangeSize, type RangeRow } from './supplierRange';

// Who sells this item? Looks only at items of the same style, and says why. Never links anything by itself.
//   exact: the supplier's own item has the same style, colour and size
//   close: same style and size, but they word the colour differently
//   built: they sell this colour in other sizes, so their code for this size can be worked out. It is a guess until somebody checks it.
export interface Match { kind: 'exact' | 'close' | 'built'; supplierId: string; supplier: string; code: string; cost: number | null; colour: string; like: string; pricedFrom: string | null }
export interface Rejection { sku: string; supplier_id: string; code: string }
export const rejectionKey = (sku: string, supplierId: string, code: string): string => `${sku}|${supplierId}|${code}`;

// Two ways of writing the same colour: "Heather" and "Heather Grey", "French Navy" and "New French Navy". Pink and Hot Pink are different colours, so any other extra word means no.
const FILLER = new Set(['new', 'solid', 'marl', 'melange']);
const words = (c: string) => c.toLowerCase().replace(/gray/g, 'grey').split(/[^a-z]+/).filter((w) => w && !FILLER.has(w));
const plain = (c: string) => { const w = words(c); return (w.includes('heather') ? w.filter((x) => x !== 'grey') : w).sort().join(' '); };
function closeColour(a: string, b: string): boolean { const x = a.split('/'), y = b.split('/'); return x.length === y.length && x.every((p, i) => plain(p) !== '' && plain(p) === plain(y[i])); }

const FORMS: Record<string, string[]> = { '2xs': ['2XS', 'XXS'], xs: ['XS'], s: ['S', 'SM'], m: ['M', 'MD'], l: ['L', 'LR'], xl: ['XL'], '2xl': ['2XL', 'XXL'], '3xl': ['3XL', 'XXXL'], '4xl': ['4XL'], '5xl': ['5XL'], '6xl': ['6XL'] };
// Swap the size at the end of a supplier's code: SN131NYNY10 -> SN131NYNY8, 1288.BKRD.M -> 1288.BKRD.S. Null when the code does not plainly end in its size.
// `spell`: how this supplier usually writes each size (Prestige XXL, Uneek LR); without it the size is written the usual way.
export function codeForSize(code: string, from: string, to: string, spell?: ReadonlyMap<string, string>): string | null {
  // Children's ranges (7/8) and half collar sizes (15.5) only swap with their own kind: suppliers write 16 as "16" or "16.0", so that would be a coin toss.
  const kind = (s: string) => { const r = s.trim(); return /^\d+$/.test(r) ? 'n' : /^\d+\.\d+$/.test(r) ? 'h' : /\d\s*[-/]\s*\d/.test(r) ? 'r' : 'w'; }, k = kind(from); if (k !== kind(to)) return null;
  if (k === 'n' || k === 'h') { const f = from.trim(), t = to.trim(); if (!code.endsWith(f)) return null; const stem = code.slice(0, -f.length); return /\d$/.test(stem) || /\d\.$/.test(stem) && /[A-Za-z]\d+\.$/.test(stem) ? null : stem + t; }
  if (k === 'r') return null;
  const f = normSize(from), t = normSize(to); if (!f || !t) return null;
  const ff = FORMS[f], tf = FORMS[t]; if (!ff || !tf) return null;
  const end = [...ff].sort((a, b) => b.length - a.length).find((x) => code.toUpperCase().endsWith(x)); if (!end) return null;
  const stem = code.slice(0, -end.length); if (/[\dX]$/i.test(stem) && !/[.\-_/ ]$/.test(stem)) return null;   // "...2X" + "L" is not size L
  return stem + (spell?.get(t) ?? tf[ff.indexOf(end)] ?? tf[0]);
}

// How each supplier writes each size at the end of its codes, from the codes we already have: first within one style, then across everything it sells.
export type Spelling = Map<string, Map<string, string>>;   // supplier (or supplier|style) -> size -> spelling
export function learnSpelling(styles: readonly CatStyle[]): Spelling {
  const count = new Map<string, Map<string, Map<string, number>>>();
  const note = (k: string, size: string, form: string) => { let a = count.get(k); if (!a) count.set(k, a = new Map()); let b = a.get(size); if (!b) a.set(size, b = new Map()); b.set(form, (b.get(form) ?? 0) + 1); };
  for (const s of styles) for (const i of s.items) { const z = normSize(i.size), forms = FORMS[z]; if (!forms) continue; for (const o of i.offers) { const code = ((o.supplier_sku ?? '').trim() || i.sku).toUpperCase(), f = [...forms].sort((a, b) => b.length - a.length).find((x) => code.endsWith(x)); if (f) { note(o.supplier_id, z, f); note(`${o.supplier_id}|${s.key}`, z, f); } } }
  const top = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1])[0][0];
  return new Map([...count].map(([k, m]) => [k, new Map([...m].map(([z, f]) => [z, top(f)]))]));
}

export function findMatches(item: CatItem, style: CatStyle | undefined, rejected: ReadonlySet<string>, spelling?: Spelling, range: readonly RangeRow[] = []): Match[] {
  if (!style || !item.style) return [];
  const colour = normText(item.colour), size = normSize(item.size), seen = new Map<string, Match>(), rank = { exact: 0, close: 1, built: 2 };
  const add = (m: Match) => { if (!m.code || isDecoNumber(m.code) || rejected.has(rejectionKey(item.sku, m.supplierId, m.code))) return; const k = m.supplierId, old = seen.get(k); if (!old || rank[m.kind] < rank[old.kind] || (m.kind === old.kind && m.kind !== 'built' && (m.cost ?? 1e9) < (old.cost ?? 1e9))) seen.set(k, m); };
  const sizeKnown = size !== '';
  for (const o of style.items) {
    if (o.sku === item.sku) continue;
    const same = normText(o.colour) === colour, near = !same && closeColour(o.colour, item.colour); if (!same && !near) continue;
    for (const f of o.offers) {
      const code = (f.supplier_sku ?? '').trim() || o.sku, base = { supplierId: f.supplier_id, supplier: f.supplier, cost: f.cost, colour: o.colour, like: o.size, pricedFrom: null };
      if (normSize(o.size) === size && sizeKnown) add({ ...base, kind: same ? 'exact' : 'close', code });
      else if (same && !isDecoNumber(code)) { const c = codeForSize(code, o.size, item.size, new Map([...(spelling?.get(f.supplier_id) ?? []), ...(spelling?.get(`${f.supplier_id}|${style.key}`) ?? [])])); if (c) add({ ...base, kind: 'built', code: c, pricedFrom: o.size }); }
    }
  }
  // The suppliers' full lists: their real code for this size, even when nobody has ordered it before. Two lines that fit equally well are left out.
  if (sizeKnown) for (const kind of ['exact', 'close'] as const) {
    const fits = range.filter((r) => rangeSize(r.size) === rangeSize(item.size) && (rangeColour(r.colour) === rangeColour(item.colour)) === (kind === 'exact') && (kind === 'exact' || closeColour(r.colour, item.colour)));
    for (const r of fits) if (item.colour && fits.filter((x) => x.supplier_id === r.supplier_id).length === 1) add({ kind, supplierId: r.supplier_id, supplier: r.supplier, code: r.code, cost: r.cost, colour: r.colour, like: r.size, pricedFrom: null });
  }
  return [...seen.values()].sort((a, b) => rank[a.kind] - rank[b.kind] || (a.cost ?? 1e9) - (b.cost ?? 1e9) || a.supplier.localeCompare(b.supplier));
}
