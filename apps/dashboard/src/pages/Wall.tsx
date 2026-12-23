import { useEffect } from 'react';
import { refreshAll, useView } from '../data/store';
import { wallStats } from '../lib/wall';
import type { OrderRow, QueueRow } from '../data/types';

const Tile = ({ label, value, tone, test }: { label: string; value: number; tone?: string; test: string }) => (
  <div className="panel" style={{ padding: 20, textAlign: 'center' }} data-testid={test}><div style={{ fontSize: 72, fontWeight: 700, lineHeight: 1, color: tone && value > 0 ? tone : 'inherit' }} className="num">{value}</div><div style={{ fontSize: 20, marginTop: 8 }} className="dim">{label}</div></div>
);

// A read-only screen for a big monitor on the wall: the day at a glance, refreshing itself. Nobody needs to touch it.
export function WallNumbers() {
  const orders = useView<OrderRow>('ui_orders'), queue = useView<QueueRow>('ui_production_queue');
  useEffect(() => { const t = setInterval(() => { void refreshAll(); }, 120_000); return () => clearInterval(t); }, []);
  const s = wallStats(orders.rows, queue.rows);
  return (
    <div className="stack" style={{ gap: 20 }} data-testid="wall-screen">
      <div className="row" style={{ justifyContent: 'space-between' }}><h1 style={{ fontSize: 36, margin: 0 }}>ATAM today</h1><span className="dim" style={{ fontSize: 20 }}>{new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}. Updates by itself.</span></div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
        <Tile test="wall-overdue" label="Overdue" value={s.overdue} tone="var(--critical)" /><Tile test="wall-today" label="Due today" value={s.dueToday} tone="var(--high)" />
        <Tile test="wall-stock" label="Waiting for stock" value={s.awaitingStock} /><Tile test="wall-ready" label="Ready to make" value={s.readyToMake} />
        <Tile test="wall-making" label="Being made" value={s.inProduction} /><Tile test="wall-send" label="Ready to send" value={s.readyToSend} tone="var(--good)" />
      </div>
      <div className="panel" style={{ padding: 20 }}><h2 style={{ marginTop: 0, fontSize: 26 }}>On the machines now</h2>
        {s.running.length === 0 ? <p className="dim" style={{ fontSize: 22 }}>Nothing is running right now.</p> : <div className="stack" style={{ gap: 8 }}>{s.running.map((r, i) => <div key={i} className="row" style={{ fontSize: 26, justifyContent: 'space-between' }}><span><b>{r.who}</b></span><span>{r.job}{r.machine ? <span className="dim"> on {r.machine}</span> : null}</span></div>)}</div>}
        {(s.late > 0 || s.stuckJobs > 0) && <p style={{ fontSize: 20, marginBottom: 0 }} className="dim">{s.late > 0 ? `${s.late} job${s.late === 1 ? ' is' : 's are'} running late. ` : ''}{s.stuckJobs > 0 ? `${s.stuckJobs} job${s.stuckJobs === 1 ? ' is' : 's are'} held up.` : ''}</p>}
      </div>
    </div>
  );
}
