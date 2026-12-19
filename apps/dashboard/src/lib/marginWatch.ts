import type { OrderProfitRow } from '../data/types';

// Margin watch: open orders that are losing money or earning very little over stock cost right now.
// Uses today's catalogue prices, so a supplier price rise shows up here as soon as the prices are loaded.
export const THIN_MARGIN_PCT = 15;
export interface WatchOrder { id: string; order_ref: string; customer_name: string | null }
export interface Watched { id: string; order_ref: string; customer: string | null; margin: number; pct: number | null; kind: 'losing' | 'thin'; partly: boolean; why: string }

export function marginWatch(orders: readonly WatchOrder[], profit: readonly OrderProfitRow[], thinPct = THIN_MARGIN_PCT): Watched[] {
  const by = new Map(profit.map((p) => [p.order_id, p]));
  const out: Watched[] = [];
  for (const o of orders) {
    const p = by.get(o.id);
    if (!p || p.margin === null || p.costed_lines === 0) continue;
    const losing = p.margin < 0;
    const thin = !losing && p.margin_pct !== null && p.margin_pct < thinPct;
    if (!losing && !thin) continue;
    const partly = !p.complete;
    const why = losing
      ? `Stock costs more than the order sells for${partly ? ' (and not every line is counted yet, so check the prices)' : ''}.`
      : `Only ${p.margin_pct}% is left over stock cost${partly ? ', counting just the lines that have a price and a cost' : ''}.`;
    out.push({ id: o.id, order_ref: o.order_ref, customer: o.customer_name, margin: p.margin, pct: p.margin_pct, kind: losing ? 'losing' : 'thin', partly, why });
  }
  return out.sort((a, b) => (a.kind === b.kind ? a.margin - b.margin : a.kind === 'losing' ? -1 : 1));
}
