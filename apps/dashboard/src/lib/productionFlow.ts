// The Production board's columns and which one an order sits in.
// Stages follow Daniel's list (3 Dec 2026): Awaiting stock, Ready to produce, Queued, In progress, (Quality check), Person packing, Dispatch.
// "In progress" = a job on the order is running, or the order is in production; "Dispatch" (called Complete until 3 Dec) = finished and ready to go out.
// "Person packing" holds finished orders that carry the "Requires person packing" tag until someone marks them packed.
import { opsAction } from './orderChanges';

export const BOARD_COLUMNS: { id: string; label: string; tone: string }[] = [
  { id: 'stock', label: 'Awaiting stock', tone: 'var(--high)' }, { id: 'ready', label: 'Ready to produce', tone: 'var(--good)' }, { id: 'queued', label: 'Queued', tone: 'var(--accent)' },
  { id: 'progress', label: 'In progress', tone: 'var(--accent-2)' }, { id: 'qc', label: 'Quality check', tone: 'var(--accent)' }, { id: 'packing', label: 'Person packing', tone: 'var(--medium)' },
  { id: 'done', label: 'Dispatch', tone: 'var(--good)' }, { id: 'blocked', label: 'Blocked', tone: 'var(--critical)' }, { id: 'producer', label: 'With producer', tone: 'var(--low)' }];

export interface BoardFacts { orderStatus: string; withProducer: boolean; stepRunning: boolean; stepPlanned: boolean; packingWaiting: boolean }

export function boardColumn(f: BoardFacts): string {
  if (f.withProducer) return 'producer';
  const s = f.orderStatus;
  if (s === 'blocked' || s === 'on_hold') return 'blocked';
  if (s === 'awaiting_stock' || s === 'stock_allocated') return 'stock';
  if (s === 'quality_check') return 'qc';
  if (s === 'ready_for_dispatch') return f.packingWaiting ? 'packing' : 'done';
  if (s === 'in_production' || f.stepRunning) return 'progress';
  return f.stepPlanned ? 'queued' : 'ready';
}

export interface PersonPackingRow { order_id: string; order_ref: string; customer_name: string | null; due_date: string | null; units: number | null; names: number | null; person_packed_at: string | null; person_packed_by: string | null; waiting: boolean }

export const packingNote = (p: PersonPackingRow | undefined): string | null => (p ? (p.names ? `${p.names} ${p.names === 1 ? 'person' : 'people'} to pack for` : 'Pack by person') : null);

export const markPacked = (orderId: string) => opsAction('pack_done', { order_id: orderId });
export const undoPacked = (orderId: string, reason: string) => opsAction('pack_undo', { order_id: orderId, reason });
