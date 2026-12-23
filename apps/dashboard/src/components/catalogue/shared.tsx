import { useMemo, useState } from 'react';
import { useToast } from '../../ui/overlay';
import { changeCatalogue } from '../../data/catalogue';
import { useView } from '../../data/store';
import { swatch } from '../../lib/catalogueColour';
import type { CatItem, ItemState } from '../../lib/catalogueBrowse';
import type { SupplierCardRow } from '../../lib/supplierCards';

export const Dot = ({ colour }: { colour: string }) => <span className="cat-dot" aria-hidden="true" style={{ background: swatch(colour) }} />;
export const STATE_WORDS: Record<ItemState, string> = { needed: 'Needs a supplier', none: 'No supplier', dear: 'Cheaper elsewhere', ok: 'Linked' };
export const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;
export const sizeWords = (i: { colour: string; size: string }) => [i.colour, i.size && `size ${i.size}`].filter(Boolean).join(', ') || 'One item';
export const styleHref = (key: string, sku?: string) => '#/catalogue/style/' + encodeURIComponent(key) + (sku ? '?item=' + encodeURIComponent(sku) : '');

export interface SupplierOption { id: string; name: string }
export function useSupplierOptions(): SupplierOption[] {
  const cards = useView<SupplierCardRow>('ui_supplier_cards');
  return useMemo(() => cards.rows.filter((s) => s.is_active).map((s) => ({ id: s.id, name: s.name })).sort((a, b) => a.name.localeCompare(b.name)), [cards.rows]);
}

// Make a change, say what happened, and offer to undo it.
export function useChange() {
  const toast = useToast(); const [busy, setBusy] = useState(false);
  async function undo(id: number, skus: readonly string[]) { setBusy(true); const r = await changeCatalogue('catalogue_undo', { p_change: id }, skus); setBusy(false); toast.push(r.ok ? { tone: 'good', title: 'Put back how it was' } : { tone: 'bad', title: 'Could not undo it', body: r.error }); return r.ok; }
  async function run(fn: string, args: Record<string, unknown>, skus: readonly string[], done: string): Promise<boolean> {
    setBusy(true); const r = await changeCatalogue(fn, args, skus); setBusy(false);
    if (!r.ok) { toast.push({ tone: 'bad', title: 'Nothing was changed', body: r.error }); return false; }
    const id = r.change_id; toast.push({ tone: 'good', title: done, action: id === undefined ? undefined : { label: 'Undo', run: () => void undo(id, skus) } }, 12000); return true;
  }
  return { busy, run, undo };
}

export interface LinkDraft { supplier: string; cost: string; code: string; min: string; stock: string; usual: boolean }
export const EMPTY_LINK: LinkDraft = { supplier: '', cost: '', code: '', min: '', stock: '', usual: false };
// The rows to send. Boxes left blank are left out, so the database keeps what is there.
export function linkRows(d: LinkDraft, items: readonly CatItem[]): { rows: Record<string, unknown>[]; error: string } {
  const bad = (error: string) => ({ rows: [], error }), t = { cost: d.cost.trim().replace(/^£/, ''), min: d.min.trim(), stock: d.stock.trim(), code: d.code.trim() };
  if (!d.supplier) return bad('Choose a supplier.'); if (items.length === 0) return bad('Pick at least one size first.');
  if (t.cost && !(Number(t.cost) > 0)) return bad('The cost has to be a number above zero.'); if (t.min && !(Number.isInteger(Number(t.min)) && Number(t.min) > 0)) return bad('The minimum quantity has to be a whole number, 1 or more.'); if (t.stock && !(Number.isInteger(Number(t.stock)) && Number(t.stock) >= 0)) return bad('Their stock has to be a whole number.');
  return { error: '', rows: items.map((i) => ({ supplier_id: d.supplier, sku: i.sku, ...(t.cost ? { cost: Number(t.cost) } : {}), ...(t.min ? { min_qty: Number(t.min) } : {}), ...(t.stock ? { stock: Number(t.stock) } : {}), ...(t.code && items.length === 1 ? { supplier_sku: t.code } : {}) })) };
}
