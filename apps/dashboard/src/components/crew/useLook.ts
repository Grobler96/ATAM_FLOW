import { useMemo } from 'react';
import { useView } from '../../data/store';
import { useDesigns } from '../ready/useDesigns';
import { garmentsOf, type Garments } from '../../lib/orderBoard';
import type { Design } from '../../lib/designs';
import type { OrderLineRow } from '../../data/types';

const print = (m: string) => m !== 'embroidery';
// The garment and the design of any open order, for one kind of work or for all of it.
export function useLook() {
  const d = useDesigns(), lines = useView<OrderLineRow>('ui_order_lines');
  return useMemo(() => {
    const L = new Map<string, OrderLineRow[]>(), D = new Map<string, Design[]>(); for (const l of lines.rows) { const x = L.get(l.order_id); if (x) x.push(l); else L.set(l.order_id, [l]); } for (const x of d.designs) for (const o of x.orders) D.set(o.id, [...(D.get(o.id) ?? []), x]);
    const designs = (order: string, method?: string) => (D.get(order) ?? []).filter((x) => !method || (x.kind !== 'emb') === print(method));
    const garments = (order: string, method?: string): Garments[] => { const all = L.get(order) ?? [], mine = method ? all.filter((l) => l.decoration_methods.includes(method)) : all; return garmentsOf(mine.length ? mine : all, true); };
    const methods = (order: string) => [...new Set((L.get(order) ?? []).flatMap((l) => l.decoration_methods ?? []))];
    return { designs, garments, methods, lines: lines.rows, orders: d.orders, loading: d.loading || lines.loading, error: d.error ?? lines.error, keyOf: (o: string, m: string) => designs(o, m).map((x) => x.key).sort().join('|') };
  }, [d, lines.rows, lines.loading, lines.error]);
}
