import type { ExceptionRow } from '../types';
import type { PoRow } from '../data/types';
import { plural } from './domain';

// Many issues are really one thing: a late delivery is raised as late and as not confirmed, and every order with an unchecked design is raised by itself. This puts them together, so there is one thing to do for each.
export type ThingKind = 'order' | 'art' | 'po' | 'hold' | 'sync' | 'other';
export interface Thing { id: string; kind: ThingKind; rows: ExceptionRow[]; urgent: boolean; title: string; sub: string; question: string; why: string; fix: string; listTitle: string; po?: PoRow; orders: string[] }
const RUNNER: Record<string, string> = { sync_orders: 'Orders', sync_stock: 'Stock', sync_purchase_orders: 'Deliveries', sync_suppliers: 'Suppliers' };
export const updateName = (e: Pick<ExceptionRow, 'description'>): string => { const w = e.description.split(' ')[0]; return RUNNER[w] ?? w.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()); };
const uniq = (l: string[]) => [...new Set(l)], date = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) : '');

export function readThings(rows: readonly ExceptionRow[], pos: readonly PoRow[]): Thing[] {
  const m = new Map<string, { kind: ThingKind; rows: ExceptionRow[] }>(), put = (id: string, kind: ThingKind, e: ExceptionRow) => { const had = m.get(id); if (had) had.rows.push(e); else m.set(id, { kind, rows: [e] }); };
  for (const e of rows) {
    if (e.type_code === 'artwork_blocked') put('art', 'art', e);
    else if (e.type_code === 'order_at_risk' && e.order_refs.length === 1) put('order-' + e.order_refs[0].replace('#', ''), 'order', e);
    else if (['po_late', 'po_unacknowledged'].includes(e.type_code) && e.po_refs.length === 1) put('po-' + e.po_refs[0], 'po', e);
    else if (e.type_code === 'order_hold_unexplained') put('hold', 'hold', e);
    else if (e.type_code === 'sync_stale') put('sync', 'sync', e);
    else put(e.exc_ref, 'other', e);
  }
  const RANK: Record<ThingKind, number> = { order: 0, art: 1, po: 2, hold: 4, sync: 5, other: 3 };
  return [...m].map<Thing>(([id, { kind, rows: l }]) => {
    const urgent = l.some((e) => e.severity === 'critical'), orders = uniq(l.flatMap((e) => e.order_refs)), first = l[0], fix = first.recommended_action ?? 'Open it and write down what you did.', base = { id, kind, rows: l, urgent, orders, fix, listTitle: l.length === 1 ? 'The issue this covers' : `The ${l.length} issues this covers` };
    if (kind === 'art') return { ...base, title: 'Designs not checked', sub: `${plural(orders.length, 'order')} held up`, question: `${plural(orders.length, 'order')} ${orders.length === 1 ? 'is' : 'are'} waiting for a design to be checked`, why: 'Nobody has said the design is right, or a file is missing.', fix: 'Check the designs. Each issue closes by itself when the last design on its order is checked.', listTitle: 'Orders held up' };
    if (kind === 'po') { const ref = first.po_refs[0], po = pos.find((p) => p.po_ref === ref), late = l.some((e) => e.type_code === 'po_late'), un = l.some((e) => e.type_code === 'po_unacknowledged'), sup = po?.supplier ?? 'the supplier';
      return { ...base, po, title: `${ref} is ${late ? 'late' : 'not confirmed'}`, sub: `${po?.supplier ?? 'Supplier not known'}${late && po && po.days_late > 0 ? `, ${plural(po.days_late, 'day')}` : ''}`, question: late ? `Where is ${ref}?` : `Has ${sup} confirmed ${ref}?`,
        why: [po?.po_date ? `It went to ${sup} on ${date(po.po_date)}${un ? ' and they have not confirmed it' : ''}.` : un ? `${sup.replace(/^t/, 'T')} has not confirmed it.` : '', po && po.units_outstanding > 0 ? `${plural(po.units_outstanding, 'item')} still to come${po.source_orders && po.source_orders.length === 0 ? ', and no order is waiting for it' : ''}.` : ''].filter(Boolean).join(' ') || first.description, fix: `Ask ${sup} for a date, or cancel it if you no longer need it.` }; }
    if (kind === 'hold') return { ...base, title: orders.length === 1 ? `Order ${orders[0].replace('#', '')} is on hold` : `${plural(orders.length, 'order')} on hold`, sub: 'No reason given', question: orders.length === 1 ? `Why is order ${orders[0].replace('#', '')} on hold?` : `Why are these ${orders.length} orders on hold?`, why: 'Nobody wrote down why, so nobody knows who can let it go.', fix: 'Pick the reason, so the next person knows.' };
    if (kind === 'sync') return { ...base, title: l.length === 1 ? 'An update has stopped' : `${l.length} updates have stopped`, sub: l.map(updateName).join(' and '), question: `${l.map(updateName).join(' and ')} ${l.length === 1 ? 'has' : 'have'} not updated`, why: 'What Flow shows for these may be out of date.', fix: 'Check the automatic updates are switched on. This closes by itself after each one has run.' };
    if (kind === 'order') return { ...base, title: `Order ${orders[0].replace('#', '')} is at risk`, sub: first.is_overdue ? 'Answer overdue' : 'May miss its date', question: `Order ${orders[0].replace('#', '')} may not go out on time`, why: first.description };
    return { ...base, title: first.type_label, sub: orders.length ? `Order${orders.length === 1 ? '' : 's'} ${orders.slice(0, 2).map((o) => o.replace('#', '')).join(', ')}${orders.length > 2 ? '…' : ''}` : first.owner ?? 'No owner yet', question: first.type_label, why: first.description };
  }).sort((a, b) => Number(b.urgent) - Number(a.urgent) || RANK[a.kind] - RANK[b.kind] || b.rows.length - a.rows.length || a.id.localeCompare(b.id));
}
