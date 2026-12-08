// The stages an order passes through, in order, for the strip across the top of an order. An order that is on hold or blocked sits outside the line.
export const FLOW_STAGES: { id: string; label: string }[] = [
  { id: 'awaiting_stock', label: 'Awaiting stock' }, { id: 'stock_allocated', label: 'Stock allocated' }, { id: 'ready_for_production', label: 'Ready to produce' },
  { id: 'in_production', label: 'In production' }, { id: 'quality_check', label: 'Quality check' }, { id: 'ready_for_dispatch', label: 'Ready to dispatch' }, { id: 'dispatched', label: 'Dispatched' }
];

export type StageState = 'done' | 'current' | 'todo';
export interface FlowStep { id: string; label: string; state: StageState }

// Every stage with where this order is: stages before it are done, its own is current. null when the status is not on the line (on hold, blocked).
export function flowSteps(status: string): { steps: FlowStep[]; position: number | null } {
  const at = FLOW_STAGES.findIndex((s) => s.id === status);
  return { position: at < 0 ? null : at, steps: FLOW_STAGES.map((s, i) => ({ ...s, state: at < 0 ? 'todo' : i < at ? 'done' : i === at ? 'current' : 'todo' })) };
}
