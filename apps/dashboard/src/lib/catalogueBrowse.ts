import type { CatalogueRow } from '../data/types';
import { normSize, normText, type SetUpItem } from './itemsToSetUp';

// Turns the flat lists (supplier prices, what we know about each item, items waiting for a supplier) into products: style, then colour and size, then the
// suppliers of each. Everything the Catalogue page shows comes from here.
export interface ItemInfoRow { sku: string; style: string | null; product_name: string | null; garment_type: string | null; brand: string | null; colour: string | null; size: string | null; is_hidden: boolean; is_own: boolean; on_orders: number; order_count: number }
export interface CatItem { sku: string; style: string | null; name: string; type: string; colour: string; size: string; offers: CatalogueRow[]; onOrders: number; orders: number; needed: number; hidden: boolean; own: boolean; text: string }
export type ItemState = 'needed' | 'none' | 'dear' | 'ok';
export interface CatStyle { key: string; code: string | null; name: string; type: string; shape: Shape; items: CatItem[]; colours: string[]; sizes: string[]; suppliers: string[]; from: number | null; onOrders: number; needed: number; stuck: number; none: number; dear: number; shared: number }

export type Shape = 'tee' | 'long' | 'polo' | 'hoodie' | 'jacket' | 'gilet' | 'trousers' | 'shorts' | 'vest' | 'shirt' | 'cap' | 'beanie' | 'apron' | 'bag' | 'box';
// [words in the name, garment type, drawing]. First match wins, so the more particular ones come first.
const KINDS: [RegExp, string, Shape][] = [
  [/hi.?vis.*(vest|waistcoat)|waistcoat|tabard/, 'Hi-vis', 'vest'], [/hi.?vis.*polo/, 'Hi-vis', 'polo'], [/hi.?vis.*(trouser|jogger)/, 'Hi-vis', 'trousers'], [/hi.?vis.*(hood)/, 'Hi-vis', 'hoodie'], [/hi.?vis.*(t.?shirt)/, 'Hi-vis', 'tee'], [/hi.?vis/, 'Hi-vis', 'jacket'],
  [/beanie|knitted hat/, 'Headwear', 'beanie'], [/\bcap\b|snapback|\bhat\b|\bvisor\b|trucker/, 'Headwear', 'cap'], [/apron/, 'Aprons & tabards', 'apron'], [/\bbags?\b|tote|backpack|holdall|rucksack|gymsac/, 'Bags', 'bag'],
  [/glove|goggle|helmet|\bmask\b|spectacle/, 'PPE', 'box'], [/boot|shoe|trainer|\bsocks?\b/, 'Footwear', 'box'], [/badge/, 'Badges', 'box'],
  [/polo/, 'Polos', 'polo'], [/gilet|body.?warmer|b\/warmer/, 'Bodywarmers & gilets', 'gilet'], [/softshell|jacket|coat|parka|anorak|bomber/, 'Jackets & softshells', 'jacket'], [/hood/, 'Sweatshirts & hoodies', 'hoodie'],
  [/fleece/, 'Fleeces', 'jacket'], [/zip|cardigan/, 'Sweatshirts & hoodies', 'jacket'], [/short sleeve|t.?shirt|\btee\b/, 'T-shirts', 'tee'], [/\bshorts\b|skort/, 'Trousers & shorts', 'shorts'], [/trouser|jogger|jogging|\bpants?\b|legging|chino|jeans|cargo/, 'Trousers & shorts', 'trousers'],
  [/sweat|jumper|sweater|pullover|crew neck|crew$|knit|v.?neck/, 'Sweatshirts & hoodies', 'long'], [/long sleeve|baselayer|base layer|thermal/, 'T-shirts', 'long'], [/blouse|oxford|poplin|\bshirt\b/, 'Shirts', 'shirt'], [/vest|singlet/, 'T-shirts', 'tee'], [/\bcool t\b|\bt\b/, 'T-shirts', 'tee']
];
const TYPE_SHAPE: Record<string, Shape> = { 'T-shirts': 'tee', Polos: 'polo', 'Jackets & softshells': 'jacket', 'Sweatshirts & hoodies': 'hoodie', 'Hi-vis': 'vest', 'Trousers & shorts': 'trousers', Shirts: 'shirt', Fleeces: 'jacket', 'Bodywarmers & gilets': 'gilet', Headwear: 'cap', 'Aprons & tabards': 'apron', Bags: 'bag' };
export const GARMENT_TYPES = ['T-shirts', 'Polos', 'Sweatshirts & hoodies', 'Jackets & softshells', 'Fleeces', 'Bodywarmers & gilets', 'Shirts', 'Trousers & shorts', 'Hi-vis', 'Headwear', 'Bags', 'Aprons & tabards', 'PPE', 'Footwear', 'Badges', 'Promo & merchandise', 'Other'];
export function kindOf(name: string, type: string | null): { type: string; shape: Shape } {
  const n = name.toLowerCase(), hit = KINDS.find(([re]) => re.test(n));
  if (!type) return hit ? { type: hit[1], shape: hit[2] } : { type: 'Other', shape: 'box' };
  // Long-sleeved T-shirts are filed under T-shirts; draw them with sleeves.
  if (type === 'T-shirts' && /long sleeve|\blsl\b|baselayer|thermal/.test(n)) return { type, shape: 'long' };
  if (hit && (hit[1] === type || TYPE_SHAPE[type] === undefined || type === 'Hi-vis')) return { type, shape: type === 'Promo & merchandise' && hit[1] !== 'Bags' ? 'box' : hit[2] };
  return { type, shape: TYPE_SHAPE[type] ?? 'box' };
}

// "UC101 - Black - Small - 220GSM Classic Poloshirt" (how Uneek titles every item)
export function readTitle(title: string | null | undefined): { style: string; colour: string; size: string; name: string } | null {
  const p = (title ?? '').split(/\s+-\s+/).map((x) => x.trim()); if (p.length < 4 || !/^[A-Za-z]{0,4}\d+[A-Za-z]?$/.test(p[0])) return null;
  return { style: p[0], colour: p[1], size: p[2], name: p.slice(3).join(' - ') };
}
export const isDecoNumber = (sku: string): boolean => /^\d{6,}_\d+$/.test(sku);

const ORDER = ['2xs', 'xs', 's', 'm', 'l', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl', '7xl', '8xl'];
export const sizeLabel = (s: string | null | undefined): string => { const k = normSize(s); return ORDER.includes(k) ? k.toUpperCase() : k === 'onesize' || k === 'os' ? 'One size' : (s ?? '').trim().replace(/\s*yrs?\b\.?/i, ' yrs').replace(/\s*months?\b/i, ' months'); };
export function compareSizes(a: string, b: string): number {
  const i = ORDER.indexOf(normSize(a)), j = ORDER.indexOf(normSize(b));
  if (i >= 0 || j >= 0) return i >= 0 && j >= 0 ? i - j : i >= 0 ? 1 : -1;   // ages and numbers first, then letters
  const x = parseFloat(a.replace(/^[^\d]+/, '')), y = parseFloat(b.replace(/^[^\d]+/, '')); return (Number.isNaN(x) ? 1e6 : x) - (Number.isNaN(y) ? 1e6 : y) || a.localeCompare(b);
}

export function itemState(i: CatItem): ItemState {
  if (i.offers.length === 0) return i.needed > 0 ? 'needed' : 'none';
  const usual = i.offers.find((o) => o.is_preferred), low = lowest(i.offers); return usual?.cost != null && low != null && usual.cost > low + 0.004 ? 'dear' : 'ok';
}
const RANK: ItemState[] = ['needed', 'none', 'dear', 'ok'];
export const worstState = (items: CatItem[]): ItemState => RANK.find((s) => items.some((i) => itemState(i) === s)) ?? 'ok';
export const lowest = (offers: { cost: number | null }[]): number | null => offers.reduce<number | null>((m, o) => (o.cost != null && (m === null || o.cost < m) ? o.cost : m), null);
export const usualOf = (i: CatItem): CatalogueRow | undefined => i.offers.find((o) => o.is_preferred) ?? i.offers[0];

const tidy = (s: string) => s.trim().replace(/\s+/g, ' ');
const nice = (s: string) => { const t = tidy(s); return t && t === t.toLowerCase() ? t.charAt(0).toUpperCase() + t.slice(1) : t; };
// Orders sometimes carry the garment as the customer's own ("Own Product Supplied - T-Shirt"): never let that name the style.
const poorName = (n: string) => /own product|supplied/i.test(n);

export function buildCatalogue(offers: readonly CatalogueRow[], infos: readonly ItemInfoRow[], setUp: readonly SetUpItem[]): CatStyle[] {
  const bySku = new Map<string, CatalogueRow[]>(); for (const o of offers) { const l = bySku.get(o.item_code); if (l) l.push(o); else bySku.set(o.item_code, [o]); }
  const info = new Map(infos.map((i) => [i.sku, i])), want = new Map(setUp.map((s) => [s.sku, s]));
  const skus = new Set([...info.keys(), ...bySku.keys(), ...want.keys()]);
  // Style codes that are certain, longest first, to file an item whose own style is missing: RG596NYFBL belongs to RG596 when both have the same name.
  const nameOf = (sku: string) => info.get(sku)?.product_name ?? want.get(sku)?.product_name ?? null;
  const styleByName = new Map<string, Set<string>>();
  for (const sku of skus) { const s = info.get(sku)?.style ?? want.get(sku)?.style, n = nameOf(sku); if (s && n && !poorName(n)) { const k = normText(n); const set = styleByName.get(k); if (set) set.add(s); else styleByName.set(k, new Set([s])); } }
  const codes = new Map<string, string>(); for (const sku of skus) { const s = info.get(sku)?.style ?? want.get(sku)?.style ?? (bySku.get(sku) ?? []).map((o) => readTitle(o.title)?.style).find(Boolean); if (s && s.length >= 4 && /\d/.test(s)) codes.set(normText(s), tidy(s)); }
  // The longest style code the item code starts with, when what follows is a colour (a letter): GD001SPGYL -> GD001.
  const byCode = (sku: string): string | null => { const k = normText(sku); if (isDecoNumber(sku)) return null; for (let n = Math.min(k.length - 1, 12); n >= 4; n--) { const c = codes.get(k.slice(0, n)); if (c && /[a-z]/.test(k[n])) return c; } return null; };
  const items: CatItem[] = [];
  for (const sku of skus) {
    const i = info.get(sku), w = want.get(sku), os = bySku.get(sku) ?? [], t = os.map((o) => readTitle(o.title)).find(Boolean) ?? null;
    const name = nice(i?.product_name ?? w?.product_name ?? t?.name ?? os.find((o) => o.product_name)?.product_name ?? os.find((o) => o.title)?.title ?? sku);
    let style = i?.style ?? w?.style ?? t?.style ?? null;
    if (!style) {
      const same = [...(styleByName.get(normText(name)) ?? [])], c = same.filter((x) => normText(sku).startsWith(normText(x))).sort((a, b) => b.length - a.length), nameless = name === nice(sku);
      style = c[0] ?? (/^[A-Za-z0-9]{3,8}\./.test(sku) ? sku.split('.')[0] : null) ?? (nameless || poorName(name) ? byCode(sku) : null) ?? (same.length === 1 && isDecoNumber(sku) ? same[0] : null)
        ?? (nameless ? /^([A-Z]{1,3}\d{2,4})[A-Z]/.exec(sku)?.[1] ?? null : null);   // nameless items: RT23ORRL, RT23ORRXL -> RT23
    }
    const colour = nice(i?.colour ?? w?.colour ?? t?.colour ?? ''), size = sizeLabel(i?.size ?? w?.size ?? t?.size ?? '');
    const sorted = [...os].sort((a, b) => Number(b.is_preferred) - Number(a.is_preferred) || (a.cost ?? 1e9) - (b.cost ?? 1e9) || a.supplier.localeCompare(b.supplier));
    items.push({ sku, style: style ? tidy(style) : null, name, type: i?.garment_type ?? '', colour, size, offers: sorted, onOrders: i?.on_orders ?? w?.qty_needed ?? 0, orders: i?.order_count ?? w?.order_count ?? 0, needed: w?.qty_needed ?? 0, hidden: i?.is_hidden ?? false, own: i?.is_own ?? false,
      text: [name, style, colour, size, sku, i?.brand, i?.garment_type, ...os.flatMap((o) => [o.supplier, o.supplier_sku, o.title])].filter(Boolean).join(' ').toLowerCase() });
  }
  const groups = new Map<string, CatItem[]>();
  for (const it of items) { const k = it.style ? 's:' + normText(it.style) : it.name !== it.sku ? 'n:' + normText(it.name) : 'i:' + it.sku; const g = groups.get(k); if (g) g.push(it); else groups.set(k, [it]); }
  return [...groups].map(([key, list]) => summarise(key, list));
}

export function summarise(key: string, items: CatItem[]): CatStyle {
  const count = new Map<string, number>(); for (const i of items) if (i.name !== i.sku) count.set(i.name, (count.get(i.name) ?? 0) + (poorName(i.name) ? 0 : 1));
  const name = [...count].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0]?.[0] ?? items.find((i) => i.style)?.style ?? items[0].name;
  const types = new Map<string, number>(); for (const i of items) if (i.type) types.set(i.type, (types.get(i.type) ?? 0) + 1);
  const kind = kindOf(name, [...types].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null);
  const states = items.map(itemState), colours = new Map<string, string>(); for (const i of items) if (!colours.has(normText(i.colour))) colours.set(normText(i.colour), i.colour);
  return { key, code: items.find((i) => i.style)?.style ?? null, name, type: kind.type, shape: kind.shape, items, colours: [...colours.values()].sort((a, b) => a.localeCompare(b)), sizes: [...new Set(items.map((i) => i.size))].sort(compareSizes),
    suppliers: [...new Set(items.flatMap((i) => i.offers.map((o) => o.supplier)))].sort(), from: lowest(items.flatMap((i) => i.offers)), onOrders: items.reduce((n, i) => n + i.onOrders, 0),
    needed: states.filter((s) => s === 'needed').length, stuck: items.reduce((n, i, x) => n + (states[x] === 'needed' ? i.needed : 0), 0), none: states.filter((s) => s === 'none').length, dear: states.filter((s) => s === 'dear').length, shared: items.filter((i) => i.offers.length > 1).length };
}

// Colour families for the colour buttons.
export const FAMILIES: { id: string; test: RegExp }[] = [{ id: 'Black', test: /black/i }, { id: 'Navy', test: /navy/i }, { id: 'Blue', test: /blue|royal|sky|turquoise|teal|aqua|denim|indigo/i }, { id: 'Red', test: /red|maroon|burgundy|claret|wine/i }, { id: 'Green', test: /green|lime|olive|khaki|bottle|emerald/i },
  { id: 'Grey', test: /gr[ea]y|charcoal|graphite|slate|seal|silver|ash/i }, { id: 'White', test: /white|natural|cream|ivory/i }, { id: 'Pink and purple', test: /pink|purple|fuchsia|magenta|lilac|violet|plum/i }, { id: 'Yellow and orange', test: /yellow|orange|gold|amber|daisy|sunflower/i }, { id: 'Brown and sand', test: /brown|sand|stone|tan|beige|chocolate|camel/i }];

export interface Filters { q: string; supplier: string; type: string; family: string; show: '' | 'needed' | 'none' | 'dear' | 'shared' | 'orders' | 'own' | 'hidden' }
export const NO_FILTERS: Filters = { q: '', supplier: '', type: '', family: '', show: '' };
const SIZE_WORDS = new Set([...ORDER, 'small', 'medium', 'large', 'xxl', 'xxxl', 'xsmall', 'xlarge']);
// Every word has to match somewhere on the item. A size word has to be the size itself, so "large" does not find X Large.
export function matchesSearch(i: CatItem, words: readonly string[]): boolean { return words.every((w) => (SIZE_WORDS.has(w) ? normSize(i.size) === normSize(w) || i.sku.toLowerCase() === w : i.text.includes(w))); }
export const searchWords = (q: string): string[] => q.toLowerCase().trim().split(/\s+/).filter(Boolean);

// `wider`: nothing we have ordered matches, but the suppliers list it for this style.
export interface Found { style: CatStyle; items: CatItem[]; wider?: boolean }
export function findProducts(styles: readonly CatStyle[], f: Filters, range?: ReadonlyMap<string, { colours: string[]; sizes: string[] }>): Found[] {
  const words = searchWords(f.q), fam = FAMILIES.find((x) => x.id === f.family), out: Found[] = [];
  for (const style of styles) {
    if (f.type && style.type !== f.type) continue;
    const items = style.items.filter((i) => i.hidden === (f.show === 'hidden') && (!f.supplier || i.offers.some((o) => o.supplier_id === f.supplier)) && (!fam || fam.test.test(i.colour)) && matchesSearch(i, words)
      && (f.show === '' || f.show === 'hidden' || (f.show === 'shared' ? i.offers.length > 1 : f.show === 'orders' ? i.onOrders > 0 : f.show === 'own' ? i.own : itemState(i) === f.show)));
    if (items.length) { out.push({ style, items }); continue; }
    const more = words.length && f.show === '' && !f.supplier && style.code ? range?.get(normText(style.code)) : undefined, seen = more && style.items.filter((i) => !i.hidden);
    if (more && seen?.length && more.colours.some((c) => { const t = `${style.name} ${style.code} ${c}`.toLowerCase(); return (!fam || fam.test.test(c)) && words.every((w) => (SIZE_WORDS.has(w) ? more.sizes.some((s) => normSize(s) === normSize(w)) : t.includes(w))); })) out.push({ style, items: seen, wider: true });
  }
  const exact = normText(f.q);
  return out.sort((a, b) => Number(normText(b.style.code) === exact && exact !== '') - Number(normText(a.style.code) === exact && exact !== '') || b.style.stuck - a.style.stuck || b.style.onOrders - a.style.onOrders || a.style.name.localeCompare(b.style.name) || a.style.key.localeCompare(b.style.key));
}

export interface PriceDiff { fresh: number; up: { code: string; from: number; to: number }[]; down: { code: string; from: number; to: number }[]; same: number }
// What a price file would do to the prices already here, before it is saved.
export function comparePrices(rows: readonly { item_code: string; cost: string }[], offers: readonly CatalogueRow[], supplier: string): PriceDiff {
  const now = new Map(offers.filter((o) => o.supplier.toLowerCase() === supplier.toLowerCase()).map((o) => [o.item_code, o.cost])), d: PriceDiff = { fresh: 0, up: [], down: [], same: 0 };
  for (const r of rows) { const from = now.get(r.item_code), to = Number(r.cost); if (from == null) d.fresh++; else if (to > from + 0.004) d.up.push({ code: r.item_code, from, to }); else if (to < from - 0.004) d.down.push({ code: r.item_code, from, to }); else d.same++; }
  const size = (x: { from: number; to: number }) => Math.abs(x.to - x.from) / (x.from || 1); d.up.sort((a, b) => size(b) - size(a)); d.down.sort((a, b) => size(b) - size(a)); return d;
}
