import type { BinAssignRow, BinRow } from '../data/types';

// The bins as they stand on the racks: one rack for each zone, and which order is in which bin.
export interface Rack { id: string; name: string; bins: BinRow[] }
const natural = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });
export function racks(bins: readonly BinRow[]): Rack[] {
  const m = new Map<string, Rack>(); for (const b of bins) if (b.is_active) { const id = b.zone_code ?? ''; const r = m.get(id) ?? { id, name: b.zone_name ?? b.zone_code ?? 'No zone', bins: [] }; r.bins.push(b); m.set(id, r); }
  return [...m.values()].map((r) => ({ ...r, bins: [...r.bins].sort((x, y) => natural(x.bin_code, y.bin_code)) })).sort((a, b) => natural(a.id || 'zz', b.id || 'zz'));
}
export const refsIn = (b: Pick<BinRow, 'order_refs'>): string[] => (b.order_refs ?? []).map((r) => r.replace('#', ''));
export const isFree = (b: BinRow): boolean => b.is_active && refsIn(b).length === 0 && b.units_in_bin === 0 && !['needs_emptying', 'full', 'blocked', 'out_of_use'].includes(b.status);
// Three figures are enough to pick an order out.
export const digits = (q: string): string => q.replace(/\D/g, '');
export function findBins(bins: readonly BinRow[], q: string): string[] { const d = digits(q); return d.length < 3 ? [] : bins.filter((b) => b.is_active && refsIn(b).some((r) => r.includes(d))).map((b) => b.bin_code); }
export const inBin = (rows: readonly BinAssignRow[], code: string): BinAssignRow[] => rows.filter((a) => a.is_active && a.bin_code === code);
