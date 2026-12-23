import { supabase } from '../lib/api';
import { patchRows, refreshView, useView } from './store';
import type { CatalogueRow } from './types';
import type { ItemInfoRow } from '../lib/catalogueBrowse';
import type { SetUpItem } from '../lib/itemsToSetUp';
import type { Rejection } from '../lib/catalogueMatch';

// The whole catalogue is far more than the usual 5,000-row limit, so every screen that needs supplier prices reads it through here. It changes rarely: every 5 minutes is enough.
const BIG = { limit: 30000, every: 300_000 };
export const useSupplierPrices = () => useView<CatalogueRow>('ui_catalogue', BIG);
export const useItemInfo = () => useView<ItemInfoRow>('ui_catalogue_items', BIG);
export const useItemsToSetUp = () => useView<SetUpItem>('ui_items_to_set_up', { every: 300_000 });
export const useRejections = () => useView<Rejection & { id: string }>('ui_catalogue_rejections');
export interface HistoryRow { id: number; at: string; who: string; action: string; note: string; skus: string[] }
export const useCatalogueHistory = () => useView<HistoryRow>('ui_catalogue_history', { every: 300_000 });

export interface ChangeResult { ok: boolean; error?: string; change_id?: number; items?: number }
// Make one change, then load just the items it touched.
export async function changeCatalogue(fn: string, args: Record<string, unknown>, skus: readonly string[]): Promise<ChangeResult> {
  const { data, error } = await supabase.rpc(fn, args); const r = (data ?? {}) as ChangeResult;
  if (error || r.ok !== true) return { ok: false, error: error?.message ?? r.error ?? 'It did not save.' };
  await Promise.all([patchRows('ui_catalogue', 'item_code', skus, BIG.limit), patchRows('ui_catalogue_items', 'sku', skus, BIG.limit), refreshView('ui_items_to_set_up'), refreshView('ui_catalogue_rejections'), refreshView('ui_catalogue_history')]);
  return r;
}
