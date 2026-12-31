import { supabase } from './api';
import type { PenRow } from './pen';

// Orders that need a PO number from the customer. The database decides which ones; this holds the calls and the email a person sends themselves. Nothing is sent from here.
export async function poCall(fn: string, args: Record<string, unknown>): Promise<{ ok: boolean; error?: string; [k: string]: unknown }> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { ok: false, error: error.message };
  return (data ?? { ok: true }) as { ok: boolean; error?: string };
}

export const NO_PO = 'no_po';
export const needsPo = (r: Pick<PenRow, 'defects'>): boolean => r.defects.some((d) => d.code === NO_PO);
// Waiting for a PO and nothing else, so it is not counted a second time with the other problems in the pen.
export const onlyPo = (r: Pick<PenRow, 'defects'>): boolean => needsPo(r) && r.defects.every((d) => d.code === NO_PO || d.code === 'artwork');

export function askForPo(orderRef: string, buyer: string | null): { subject: string; body: string } {
  const n = orderRef.replace('#', ''), first = (buyer ?? '').trim().split(/\s+/)[0];
  return { subject: `PO number needed for order ${n}`, body: [`Hi${first ? ` ${first}` : ''},`, '', `Thanks for your order ${n}. We need a PO number from you before we can start on it.`, '', 'Could you reply with it, please? As soon as we have it we will get your order moving.', '', 'Thanks,', 'ATAM'].join('\n') };
}
