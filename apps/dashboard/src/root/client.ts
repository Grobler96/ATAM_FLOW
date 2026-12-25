import { createClient } from '@supabase/supabase-js';
import { SUPABASE_KEY, SUPABASE_URL } from '../config';
import type { Overview } from './lib';

// Its own login, kept only for this browser tab: closing the tab signs you out, so the phone code is asked for every time.
export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'atam-root-auth', storage: window.sessionStorage } });

export async function access(): Promise<{ owner: boolean; in: boolean }> {
  const { data, error } = await sb.rpc('root_access'); if (error) throw new Error(error.message);
  return data as { owner: boolean; in: boolean };
}
export async function overview(): Promise<Overview> {
  const { data, error } = await sb.rpc('root_overview'); if (error) throw new Error(error.message);
  return data as Overview;
}
// Asks the monitor to look right now instead of waiting for its 5-minute turn.
export async function checkNow(): Promise<boolean> {
  try { const { data, error } = await sb.functions.invoke('root-monitor', { body: {} }); return !error && !!(data as { ok?: boolean } | null)?.ok; } catch { return false; }
}
export interface Trace { order_ref: string; customer_name: string | null; order_status: string; due_date: string | null; is_overdue: boolean; total_units: number; units_short: number; artwork_status: string | null; status_reason: string | null; assigned_to: string | null; decoration_methods: string[] | null; problems: { type_label: string; severity: string; description: string }[] }
export async function trace(no: string): Promise<Trace | null> {
  const ref = `#${no}`;
  const [o, e] = await Promise.all([
    sb.from('ui_orders').select('order_ref,customer_name,order_status,due_date,is_overdue,total_units,units_short,artwork_status,status_reason,assigned_to,decoration_methods').eq('order_ref', ref).maybeSingle(),
    sb.from('ui_exceptions').select('type_label,severity,description,status,order_refs').contains('order_refs', [ref]).not('status', 'in', '("resolved","cancelled","written_off")')
  ]);
  if (o.error) throw new Error(o.error.message); if (e.error) throw new Error(e.error.message);
  return o.data ? { ...(o.data as unknown as Omit<Trace, 'problems'>), problems: (e.data ?? []) as Trace['problems'] } : null;
}
