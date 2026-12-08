import { flowSteps } from '../lib/orderFlow';
import { ORDER_STATUS } from '../lib/domain';

// The whole journey of an order as a row of steps, with this order's place in it marked. Shown across the top of the order screen.
export function OrderFlowStrip({ status }: { status: string }) {
  const { steps, position } = flowSteps(status);
  const off = position === null ? ORDER_STATUS[status]?.label ?? status.replace(/_/g, ' ') : null;
  return (
    <nav aria-label="Where this order is in the process" data-testid="order-flow" style={{ marginBottom: 8 }}>
      <ol style={{ display: 'flex', gap: 4, listStyle: 'none', margin: 0, padding: 0, overflowX: 'auto' }}>
        {steps.map((s) => (
          <li key={s.id} aria-current={s.state === 'current' ? 'step' : undefined} data-state={s.state} title={s.label}
            style={{ flex: '1 1 0', minWidth: 78, textAlign: 'center', fontSize: 'var(--fs-xs)', padding: '5px 6px', borderRadius: 'var(--r-pill)', whiteSpace: 'nowrap', border: '1px solid ' + (s.state === 'current' ? 'var(--accent)' : 'var(--border)'),
              background: s.state === 'current' ? 'var(--accent-soft)' : s.state === 'done' ? 'var(--good-soft)' : 'transparent', color: s.state === 'todo' ? 'var(--text-3, inherit)' : 'inherit', fontWeight: s.state === 'current' ? 700 : 400, opacity: s.state === 'todo' ? 0.7 : 1 }}>
            {s.state === 'done' ? '✓ ' : ''}{s.label}
          </li>
        ))}
      </ol>
      {off && <div className="dim" role="status" style={{ fontSize: 'var(--fs-xs)', marginTop: 4 }}>This order is {off.toLowerCase()}, so it is paused between steps.</div>}
    </nav>
  );
}
