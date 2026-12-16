import type { CatalogueRow } from '../data/types';

// Items on orders that no supplier is linked to yet (the DecoNetwork number has no catalogue row). Suggest the supplier items that are the same
// style, colour and size by reading the supplier's own title, e.g. "UC101 - Black - Small - 220GSM Classic Poloshirt".
export interface SetUpItem { sku: string; style: string | null; product_name: string | null; colour: string | null; size: string | null; qty_needed: number; order_count: number; order_refs: string[]; usual_supplier: string | null }

const SIZES: Record<string, string> = { xs: 'xs', xsmall: 'xs', extrasmall: 'xs', s: 's', sm: 's', small: 's', m: 'm', md: 'm', med: 'm', medium: 'm', l: 'l', lr: 'l', lg: 'l', large: 'l', xl: 'xl', xlarge: 'xl', extralarge: 'xl',
  '2xl': '2xl', xxl: '2xl', '2xlarge': '2xl', xxlarge: '2xl', '3xl': '3xl', xxxl: '3xl', '3xlarge': '3xl', '4xl': '4xl', '4xlarge': '4xl', '5xl': '5xl', '5xlarge': '5xl', '6xl': '6xl', '6xlarge': '6xl' };
export const normSize = (s: string | null | undefined): string => { const k = (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, ''); return SIZES[k] ?? k; };
export const normText = (s: string | null | undefined): string => (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

export interface Suggestion { row: CatalogueRow; score: number }
// Title parts split on " - ": style, colour, size, description. A supplier row is a suggestion when style, colour and size all agree.
export function suggestMatches(item: Pick<SetUpItem, 'style' | 'colour' | 'size'>, catalogue: readonly CatalogueRow[]): Suggestion[] {
  const style = normText(item.style), colour = normText(item.colour), size = normSize(item.size);
  if (!style) return [];
  const out: Suggestion[] = [];
  for (const r of catalogue) {
    if (!r.title) continue;
    const parts = r.title.split(/\s+-\s+/).map((p) => p.trim()); if (parts.length < 3) continue;
    const pStyle = normText(parts[0]);
    if (!(pStyle === style || pStyle.endsWith(style) || style.endsWith(pStyle)) || pStyle.length < 2) continue;
    if (normText(parts[1]) !== colour) continue;
    if (normSize(parts[2]) !== size) continue;
    out.push({ row: r, score: (r.is_preferred ? 1 : 0) + (r.cost != null ? 2 : 0) });
  }
  return out.sort((a, b) => b.score - a.score || (a.row.cost ?? 1e9) - (b.row.cost ?? 1e9));
}
