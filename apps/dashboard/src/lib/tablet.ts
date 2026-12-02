import type { DtfItemRow } from './preproduction';

// Helpers for the warehouse tablet pages (DTF booking in, goods in).

// "daniel.spooner@example.com" -> "Daniel Spooner". Used only to pre-fill "Received by"; the person can change it.
export function nameFromEmail(email: string | null | undefined): string {
  const local = (email ?? '').split('@')[0] ?? '';
  return local.split(/[._\-+\s]+/).filter((p) => /[a-z]/i.test(p)).map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase()).join(' ');
}

// How many prints of a placement have still to arrive.
export const stillToCome = (i: Pick<DtfItemRow, 'qty' | 'qty_received'>): number => Math.max(i.qty - (i.qty_received ?? 0), 0);

// What was typed, kept as a whole number between 0 and the limit. Empty counts as 0.
export function clampQty(v: string, max: number): number {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(Math.max(n, 0), Math.max(max, 0)) : 0;
}

export interface BookInLine { item_id: string; qty: number }
// The lines sent to the database: every open print with the quantity typed (default: all of what is still to come).
export function bookInLines(items: DtfItemRow[], typed: Record<string, string>): BookInLine[] {
  return items.filter((i) => stillToCome(i) > 0).map((i) => ({ item_id: i.id, qty: typed[i.id] === undefined ? stillToCome(i) : clampQty(typed[i.id], stillToCome(i)) }));
}
export const printsArriving = (lines: BookInLine[]): number => lines.reduce((t, l) => t + l.qty, 0);
export function printsMissing(items: DtfItemRow[], lines: BookInLine[]): number {
  const m = new Map(lines.map((l) => [l.item_id, l.qty]));
  return items.reduce((t, i) => t + Math.max(stillToCome(i) - (m.get(i.id) ?? 0), 0), 0);
}

// Goods in: the reasons a line can be reported against, and the sentence stored with it (type, then what was typed).
export const ISSUE_TYPES = ['Picking error', 'Damaged', 'Wrong item', 'Wrong colour or size', 'Short delivery', 'Other'] as const;
export function issueText(type: string, reason: string): string {
  const t = type.trim(), r = reason.trim();
  return [t, r].filter(Boolean).join(': ').slice(0, 500);
}

// The purchase order a search box refers to: an exact PO reference (any case, with or without spaces) wins, then a single partial match.
export function findPo<T extends { po_ref: string }>(pos: T[], q: string): T | null {
  const norm = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, '');
  const k = norm(q); if (!k) return null;
  const exact = pos.find((p) => norm(p.po_ref) === k); if (exact) return exact;
  const part = pos.filter((p) => norm(p.po_ref).includes(k));
  return part.length === 1 ? part[0] : null;
}
