import { useEffect, useState } from 'react';
import { supabase } from '../lib/api';
import { patchRows, refreshView, useView } from './store';
import type { CatalogueRow } from './types';
import type { ItemInfoRow } from '../lib/catalogueBrowse';
import type { SetUpItem } from '../lib/itemsToSetUp';
import type { Rejection } from '../lib/catalogueMatch';
import type { RangeLine, RangeRow, RangeStyleRow } from '../lib/supplierRange';
import { normText } from '../lib/itemsToSetUp';

// The whole catalogue is far more than the usual 5,000-row limit, so every screen that needs supplier prices reads it through here. It changes rarely: every 5 minutes is enough.
const BIG = { limit: 30000, every: 300_000 };
export const useSupplierPrices = () => useView<CatalogueRow>('ui_catalogue', BIG);
export const useItemInfo = () => useView<ItemInfoRow>('ui_catalogue_items', BIG);
export const useItemsToSetUp = () => useView<SetUpItem>('ui_items_to_set_up', { every: 300_000 });
export const useRejections = () => useView<Rejection & { id: string }>('ui_catalogue_rejections');
export interface HistoryRow { id: number; at: string; who: string; action: string; note: string; skus: string[] }
export const useCatalogueHistory = () => useView<HistoryRow>('ui_catalogue_history', { every: 300_000 });

// The full range suppliers list for the styles we sell. All of it is far too long to hold, so a page asks for one style at a time and the cards use one line per style.
export const useRangeStyles = () => useView<RangeStyleRow>('ui_supplier_range_styles', { every: 300_000 });
const ranges = new Map<string, RangeRow[]>();
export const forgetRanges = () => ranges.clear();
export function useRange(style: string | null | undefined): { rows: RangeRow[]; error: boolean; loading: boolean } {
  const key = normText(style); const [, setGot] = useState(0), [error, setError] = useState(false);
  useEffect(() => {
    setError(false); if (!key || ranges.has(key)) return; let on = true;
    void (async () => {
      const all: RangeRow[] = [];
      for (let from = 0; from < 20000; from += 1000) { const { data, error: e } = await supabase.from('ui_supplier_range').select('*').eq('style_key', key).order('supplier_id').order('code').range(from, from + 999); if (e) { if (on) setError(true); return; } all.push(...((data ?? []) as RangeRow[])); if ((data ?? []).length < 1000) break; }
      ranges.set(key, all); if (on) setGot((n) => n + 1);
    })();
    return () => { on = false; };
  }, [key]);
  return { rows: ranges.get(key) ?? NO_RANGE, error, loading: key !== '' && !error && !ranges.has(key) };
}
const NO_RANGE: RangeRow[] = [];
// A big range goes in parts. If one part fails the older lines are still there, and loading the file again puts it right.
export async function saveRange(supplier: string, rows: readonly RangeLine[]): Promise<{ ok: boolean; error?: string; linked: number }> {
  const batch = crypto.randomUUID(), size = 4000; let linked = 0;
  for (let i = 0; i < rows.length; i += size) {
    const { data, error } = await supabase.rpc('catalogue_range_import', { p_supplier: supplier, p_rows: rows.slice(i, i + size), p_batch: batch, p_last: i + size >= rows.length }); const r = (data ?? {}) as { ok?: boolean; error?: string; linked?: number };
    if (error || r.ok !== true) return { ok: false, error: error?.message ?? r.error ?? 'It did not save.', linked }; linked += r.linked ?? 0;
  }
  forgetRanges(); return { ok: true, linked };
}

export interface ChangeResult { ok: boolean; error?: string; change_id?: number; items?: number }
// Make one change, then load just the items it touched.
export async function changeCatalogue(fn: string, args: Record<string, unknown>, skus: readonly string[]): Promise<ChangeResult> {
  const { data, error } = await supabase.rpc(fn, args); const r = (data ?? {}) as ChangeResult;
  if (error || r.ok !== true) return { ok: false, error: error?.message ?? r.error ?? 'It did not save.' };
  await Promise.all([patchRows('ui_catalogue', 'item_code', skus, BIG.limit), patchRows('ui_catalogue_items', 'sku', skus, BIG.limit), refreshView('ui_items_to_set_up'), refreshView('ui_catalogue_rejections'), refreshView('ui_catalogue_history')]);
  return r;
}
