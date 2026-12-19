import type { PoRow } from '../data/types';

// Purchase orders worth chasing with the supplier, and a polite note for a person to copy. Nothing is sent from here.
type Po = Pick<PoRow, 'po_id' | 'po_ref' | 'supplier' | 'expected_date' | 'delivery_status' | 'po_status' | 'units_outstanding' | 'is_late' | 'days_late' | 'origin'>;
const DONE = new Set(['received', 'cancelled', 'closed', 'draft']);
const NOT_SENT = new Set(['draft', 'pending_approval', 'cancelled', 'rejected']);
const dayText = (iso: string): string => new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

export interface Chase { po: Po; kind: 'late' | 'due_soon'; why: string }

// Late ones first (most days late first), then those due in the next two days. Already-received, unsent and empty POs are left out.
export function chaseList(pos: readonly Po[], today = new Date()): Chase[] {
  const t0 = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const out: Chase[] = [];
  for (const p of pos) {
    if (DONE.has(String(p.delivery_status ?? '')) || NOT_SENT.has(String(p.po_status ?? '')) || (p.units_outstanding ?? 0) <= 0) continue;
    if (p.is_late) { out.push({ po: p, kind: 'late', why: `${p.days_late} day${p.days_late === 1 ? '' : 's'} late, ${p.units_outstanding} unit${p.units_outstanding === 1 ? '' : 's'} still to come` }); continue; }
    if (p.expected_date) { const d = Math.round((Date.parse(p.expected_date) - t0) / 86400000); if (d >= 0 && d <= 2) out.push({ po: p, kind: 'due_soon', why: d === 0 ? 'Due today' : `Due in ${d} day${d === 1 ? '' : 's'}` }); }
  }
  return out.sort((a, b) => (a.kind === b.kind ? (b.po.days_late ?? 0) - (a.po.days_late ?? 0) : a.kind === 'late' ? -1 : 1));
}

export function draftChase(c: Chase, signOff = 'ATAM'): { subject: string; body: string } {
  const p = c.po; const ref = p.po_ref;
  const when = p.expected_date ? ` It was due ${dayText(p.expected_date)}.` : '';
  const ask = c.kind === 'late'
    ? `Could you let me know where it is and when we can expect it? We are holding customer orders for this stock.`
    : `Could you confirm it is on track to arrive on time? We have customer orders waiting on it.`;
  return { subject: `Purchase order ${ref}: delivery update please`, body: [`Hi,`, '', `Checking on purchase order ${ref}, with ${p.units_outstanding} unit${p.units_outstanding === 1 ? '' : 's'} still to arrive.${when} ${ask}`, '', `Thanks,`, signOff].join('\n') };
}
