import type { OrderRow, QueueRow } from '../data/types';

// The numbers for the big wall screen. Read-only: it counts what Flow already knows.
export interface WallStats { overdue: number; dueToday: number; awaitingStock: number; readyToMake: number; inProduction: number; readyToSend: number; late: number; running: Array<{ who: string; job: string; machine: string | null }>; stuckJobs: number }

export function wallStats(orders: readonly OrderRow[], queue: readonly QueueRow[]): WallStats {
  const open = orders.filter((o) => o.order_status !== 'dispatched');
  const count = (f: (o: OrderRow) => boolean) => open.filter(f).length;
  const running = queue.filter((q) => q.status === 'in_progress').map((q) => ({ who: q.operator_name ?? 'Someone', job: `${q.order_ref} ${q.method_code}`, machine: q.machine_code }));
  return {
    overdue: count((o) => o.is_overdue), dueToday: count((o) => o.is_due_today && !o.is_overdue),
    awaitingStock: count((o) => o.order_status === 'awaiting_stock'), readyToMake: count((o) => o.order_status === 'ready_for_production'),
    inProduction: count((o) => o.order_status === 'in_production' || o.order_status === 'quality_check'), readyToSend: count((o) => o.order_status === 'ready_for_dispatch'),
    late: queue.filter((q) => q.is_late && ['pending', 'ready', 'in_progress'].includes(q.status)).length,
    running, stuckJobs: queue.filter((q) => !!q.blocked_reason && ['pending', 'ready'].includes(q.status)).length,
  };
}
