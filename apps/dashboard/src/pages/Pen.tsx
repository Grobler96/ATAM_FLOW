import { useMemo, useState } from 'react';
import { Drawer, useToast } from '../ui/overlay';
import { Button, EmptyState, ErrorState, Facts, Panel, Skeleton, Status } from '../ui/primitives';
import { DataTable, type Column, type FilterDef, type ViewDef } from '../ui/DataTable';
import { refreshAll, useView } from '../data/store';
import { useCtx } from '../data/context';
import { MissingPo } from '../components/MissingPo';
import { needsPo, NO_PO } from '../lib/poCheck';
import { bars, readPen } from '../lib/penBoxes';
import { setHoldList } from '../lib/designs';
import { navigate, tableStateFromQuery, type Route } from '../router';
import { dateTime } from '../lib/format';
import { money, plural, shortDate } from '../lib/domain';
import { defectFix, defectLabel, logFor, logLabel, penCounts, recentLog, severityTone, sortedDefects, waitText, type PenLogRow, type PenRow } from '../lib/pen';

// Read-only view of the holding pen. The database decides who is in it; a held order is left out of planning and cannot be dispatched or
// completed until the problem is fixed in DecoNetwork, and it leaves by itself after the next sync. The only thing dealt with here is a missing PO number.
const orderPath = (ref: string) => 'orders/' + ref.replace('#', '');

// Reads one case from the end of the address, whichever view is open behind it.
export function PenPage({ route }: { route: Route }) {
  const pen = useView<PenRow>('ui_pen'), log = useView<PenLogRow>('ui_pen_log'), list = route.path[1] === 'list' || [...route.query.keys()].length > 0, open = list ? route.path[1] === 'list' ? route.path[2] : route.path[1] : route.path[1];
  const row = open ? pen.rows.find((r) => r.case_key === open) ?? null : null;
  return <>{list ? <PenList route={route} pen={pen} log={log} open={open} /> : <PenView pen={pen} log={log} />}{open && <PenDrawer row={row} loading={pen.loading} log={log.rows} onClose={() => navigate(list ? 'pen/list' : 'pen')} />}</>;
}

function PenView({ pen, log }: { pen: ReturnType<typeof useView<PenRow>>; log: ReturnType<typeof useView<PenLogRow>> }) {
  const { senior } = useCtx(), toast = useToast(), [busy, setBusy] = useState(false), rules = useView<{ id: string; mode: string }>('ui_po_rules'), poOn = rules.rows[0]?.mode === 'live', p = useMemo(() => readPen(pen.rows, poOn), [pen.rows, poOn]), [all, setAll] = useState(false);
  const hold = p.boxes.find((b) => b.hold)?.rows ?? [], held = p.aside.length ? [...p.aside, ...hold] : hold, b = bars(held, all ? 500 : 8), most = b.rows[0]?.units || 1, real = p.boxes.filter((x) => !x.hold);
  const brief = pen.loading ? 'Loading…' : p.held.length === 0 ? (p.aside.length ? `Nothing is wrong with any order. ${plural(p.aside.length, 'order')} on hold ${p.aside.length === 1 ? 'is' : 'are'} in ${p.aside.length === 1 ? 'its' : 'their'} own list.` : 'Nothing is being held back.')
    : `${plural(p.held.length, 'order')} ${p.held.length === 1 ? 'is' : 'are'} held${p.boxes.length === 1 && p.held.length > 1 ? ', all for the same reason' : p.boxes.length > 1 ? `, for ${p.boxes.length} reasons` : ''}.`;
  async function move(on: boolean) {
    setBusy(true); const r = await setHoldList(on); setBusy(false);
    toast.push(r.ok === false ? { tone: 'bad', title: 'That was not saved', body: String(r.error) } : { tone: 'good', title: on ? 'Moved to On hold' : 'Back in the pen', body: 'Nothing changed in DecoNetwork.' }); if (r.ok !== false) await refreshAll();
  }
  if (pen.error) return <ErrorState message={pen.error} onRetry={() => void pen.refresh()} />;
  return (
    <div className="rdy">
      <div className="page-head"><div><h1>Holding pen</h1><p className="rdy-brief" role="status">{brief}</p></div><Button onClick={() => navigate('pen/list')}>See them in a list</Button></div>
      {pen.loading ? <Skeleton h={190} r={16} /> : <>
        {real.map((x) => <section key={x.id} className="rdy-hero mid" aria-label={x.title} data-testid={`pen-${x.id}`}><div><h2>{x.title}</h2><p>{x.text}</p></div>
          <div className="row">{x.rows.slice(0, 6).map((r) => <Button key={r.case_key} onClick={() => navigate('pen/' + r.case_key)}>{r.order_ref.replace('#', '')}</Button>)}{x.rows.length > 6 && <Button onClick={() => navigate('pen/list', { 'f.problem': x.id })}>See all {x.rows.length}</Button>}</div></section>)}
        {p.boxes.filter((x) => x.hold).map((x) => <section key="hold" className="rdy-hero" aria-label="On hold in DecoNetwork" data-testid="pen-on-hold"><div><h2>{x.title}</h2><p>{x.text}</p>
          <div className="row"><Button className="btn white" disabled={!senior || busy} title={senior ? '' : 'A manager or admin does this'} onClick={() => void move(true)}>{x.rows.length === 1 ? 'Move it' : 'Move them'} to an On hold list</Button><Button className="btn line" onClick={() => navigate('pen/list', { view: 'hold' })}>Look through {x.rows.length === 1 ? 'it' : 'them'}</Button></div>{!senior && <p>A manager or admin can move them.</p>}</div></section>)}
        {p.held.length === 0 && <section className="rdy-hero done" aria-label="The pen is empty"><div><h2>The pen is empty</h2><p>{p.aside.length ? 'Orders on hold are kept in their own list below. They stay out of planning, and come into Flow when someone takes them off hold in DecoNetwork.' : 'No order is being held back for a problem with its data.'}</p>{p.aside.length > 0 && senior && <div className="row"><Button className="btn line" disabled={busy} onClick={() => void move(false)}>Put them back in the pen</Button></div>}</div></section>}
        <div className={held.length ? 'pen-two' : ''}>
          {held.length > 0 && <section className="panel rdy-panel" aria-label="Orders on hold"><h2>On hold in DecoNetwork, biggest first</h2><p className="sub" style={{ marginBottom: 8 }}>{plural(b.units, 'item')} in all{b.rest.length > 0 ? `. The top ${b.rows.length} make up ${b.top.toLocaleString('en-GB')} of them` : ''}.</p>
            {b.rows.map((r) => <button key={r.case_key} type="button" className="pen-bar" aria-label={`Order ${r.order_ref.replace('#', '')}, ${plural(r.units ?? 0, 'item')}`} onClick={() => navigate('pen/' + r.case_key)}><b>{r.order_ref.replace('#', '')}</b><i aria-hidden><i style={{ width: `${Math.round((100 * (r.units ?? 0)) / most)}%` }} /></i><span className="num">{plural(r.units ?? 0, 'item')}</span></button>)}
            {b.rest.length > 0 && <Button onClick={() => setAll(true)}>Show the other {b.rest.length} ({plural(b.units - b.top, 'item')})</Button>}</section>}
          <section className="panel rdy-panel" aria-label="Problems we look for"><h2>{real.length ? 'Not a problem right now' : 'Everything else is clear'}</h2><p className="sub" style={{ marginBottom: 6 }}>If one of these happens, it gets its own box above, with what to fix in DecoNetwork.</p>{p.clear.map((c) => <div key={c} className="pen-clear"><span>{c}</span><span className="good">✓ None</span></div>)}</section></div>
      </>}
      <Activity log={log} />
    </div>
  );
}

function PenList({ route, pen, log, open }: { route: Route; pen: ReturnType<typeof useView<PenRow>>; log: ReturnType<typeof useView<PenLogRow>>; open?: string }) {
  const c = penCounts(pen.rows);
  const views: ViewDef<PenRow>[] = [{ id: 'all', label: 'All', test: () => true }, { id: 'overdue', label: 'Overdue', test: (r) => r.is_overdue }, { id: 'unowned', label: 'No owner', test: (r) => !r.owner }, { id: 'notin', label: 'Not in ATAM_FLOW yet', test: (r) => !r.in_flow }, { id: 'hold', label: 'On hold in DecoNetwork', test: (r) => !!r.on_hold }];
  const codes = [...new Set(pen.rows.flatMap((r) => r.defects.map((d) => d.code)))].sort();
  const filters: FilterDef<PenRow>[] = [{ id: 'problem', label: 'Problem', options: codes.map((v) => ({ value: v, label: defectLabel(v) })), test: (r, v) => r.defects.some((d) => d.code === v) }];
  const cols: Column<PenRow>[] = [
    { id: 'order', header: 'Order', width: '120px', render: (r) => <b className="mono">{r.order_ref}</b>, sort: (r) => r.order_ref, csv: (r) => r.order_ref },
    { id: 'cust', header: 'Customer', width: '170px', render: (r) => r.customer_name ?? <span className="dim">—</span>, sort: (r) => r.customer_name, csv: (r) => r.customer_name },
    { id: 'due', header: 'Due', width: '150px', render: (r) => (r.is_overdue ? <Status tone="critical">Overdue {shortDate(r.due_date)}</Status> : <span className="dim">{r.due_date ? shortDate(r.due_date) : 'No date'}</span>), sort: (r) => r.due_date, csv: (r) => r.due_date },
    { id: 'problems', header: 'What is wrong', width: '360px', render: (r) => { const ds = sortedDefects(r); return <span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>{ds.slice(0, 2).map((d) => <Status key={d.code} tone={severityTone(d.severity)}>{defectLabel(d.code)}</Status>)}{ds.length > 2 && <span className="dim">+{ds.length - 2} more</span>}</span>; }, sort: (r) => r.severity_rank, csv: (r) => r.defects.map((d) => defectLabel(d.code)).join('; ') },
    { id: 'wait', header: 'Held for', width: '100px', render: (r) => <span className="dim">{waitText(r.age_hours)}</span>, sort: (r) => r.age_hours, csv: (r) => r.age_hours, hide: 'mobile' },
    { id: 'owner', header: 'Owner', width: '130px', render: (r) => r.owner ?? <span className="dim">Nobody yet</span>, sort: (r) => r.owner, csv: (r) => r.owner, hide: 'mobile' },
    { id: 'flow', header: 'In ATAM_FLOW', width: '120px', render: (r) => (r.in_flow ? <span className="dim">Yes</span> : <Status tone="info">Not yet</Status>), csv: (r) => r.in_flow, hide: 'mobile' }
  ];
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="page-head"><div><h1>Holding pen, as a list</h1>
        <p>{c.total === 0 ? 'Nothing is being held back.' : `${c.total} order${c.total === 1 ? '' : 's'} held back`}{c.overdue ? ` · ${c.overdue} overdue` : ''}{c.notInFlow ? ` · ${c.notInFlow} not in ATAM_FLOW yet` : ''}</p></div><Button onClick={() => navigate('pen')}>Back to the reasons</Button></div>
      <div className="callout soft">An order goes into the pen when something is wrong with its data. While it is held it is left out of production planning and cannot be dispatched or completed. DecoNetwork is never changed from here: put the problem right there and the order leaves the pen by itself after the next sync. This screen is read-only. The one exception is a missing PO number, which is dealt with here. It covers every order, whether third-party or in-house.</div>
      <Panel flush>
        <DataTable<PenRow> rows={pen.rows} columns={cols} rowKey={(r) => r.case_key} loading={pen.loading} error={pen.error} onRetry={() => void pen.refresh()} views={views} filters={filters} storageKey="pen" exportName="holding-pen" defaultTab="all"
          searchText={(r) => [r.order_ref, r.customer_name, r.owner, r.defects.map((d) => defectLabel(d.code)).join(' ')].join(' ')} searchPlaceholder="Search order, customer, problem…"
          onRowClick={(r) => navigate('pen/list/' + r.case_key)} activeKey={open ?? null} rowTone={(r) => ((r.severity_rank ?? 0) >= 4 ? 'critical' : (r.severity_rank ?? 0) === 3 || r.is_overdue ? 'high' : '')}
          defaultSort={{ col: 'due', dir: 1 }} initial={tableStateFromQuery(route)}
          empty={<EmptyState icon="check" title="The holding pen is empty">No order is being held back for a data problem.</EmptyState>} />
      </Panel>
      <Activity log={log} />
    </div>
  );
}

function Activity({ log }: { log: ReturnType<typeof useView<PenLogRow>> }) {
  return (
    <Panel title="Recent activity" icon="info" flush>{log.loading ? <div style={{ padding: 16 }}><Skeleton h={60} /></div> : log.rows.length === 0 ? <p className="dim" style={{ padding: 16, margin: 0 }}>No orders have entered or left the pen yet.</p>
        : recentLog(log.rows).map((l) => <div key={l.id} className="row wrap" style={{ padding: '8px 16px', borderBottom: '1px solid var(--border)', gap: 12 }}><span className="dim" style={{ minWidth: 130 }}>{dateTime(l.at)}</span><b className="mono" style={{ minWidth: 90 }}>{l.order_ref}</b><Status>{logLabel(l.kind)}</Status><span className="dim grow">{l.detail ?? ''}{l.actor ? ` · ${l.actor}` : ''}</span></div>)}</Panel>
  );
}

function PenDrawer({ row, loading, log, onClose }: { row: PenRow | null; loading: boolean; log: PenLogRow[]; onClose: () => void }) {
  if (!row) return <Drawer open onClose={onClose} title="Held order">{loading ? <Skeleton h={120} /> : <EmptyState icon="check" title="This order is no longer in the pen">It was put right, or it is not held any more. See Recent activity on the Holding pen page.</EmptyState>}</Drawer>;
  const mine = logFor(log, row.case_key);
  return (
    <Drawer open onClose={onClose} title={<span className="row wrap" style={{ gap: 10 }}><span className="mono">{row.order_ref}</span>{row.is_overdue && <Status tone="critical">Overdue</Status>}{!row.in_flow && <Status tone="info">Not in ATAM_FLOW yet</Status>}</span>} subtitle={`${row.customer_name ?? 'No customer'} · held for ${waitText(row.age_hours)}`}>
      <div className="stack" style={{ gap: 16 }}>
        <Facts items={[['Due', row.due_date ? shortDate(row.due_date) : 'No date'], ['Units', row.units == null ? '—' : row.units.toLocaleString('en-GB')], ['Value', money(row.order_value)], ['DecoNetwork status code', row.source_status == null ? '—' : String(row.source_status)],
          ['Shipping method', row.shipping_method ?? '—'], ['Delivery address', row.ship_address ?? 'None on the order'], ['Held since', dateTime(row.first_seen_at)], ['Owner', row.owner ?? 'Nobody yet']]} />
        <section className="stack"><h3>Why it is held</h3>
          {row.defects.length === 0 ? <p className="dim">No open problems are listed.</p> : sortedDefects(row).map((d) => <div key={d.code} className="callout soft stack" style={{ gap: 4 }}><div className="row wrap" style={{ gap: 10 }}><Status tone={severityTone(d.severity)}>{defectLabel(d.code)}</Status><span className="dim">{d.severity}</span></div>{d.detail && <div>{d.detail}</div>}<div className="dim">{defectFix(d.code)}</div>{d.code === NO_PO && row.order_id && <MissingPo orderId={row.order_id} orderRef={row.order_ref} />}</div>)}</section>
        {row.waived.length > 0 && <section className="stack"><h3>Problems waived on this order</h3>{row.waived.map((w) => <div key={w.defect} className="callout soft"><b className="callout-h">{defectLabel(w.defect)}</b><div>{w.reason}</div><div className="dim">By {w.by} on {dateTime(w.at)}</div></div>)}</section>}
        {row.note && <section className="stack"><h3>Note</h3><div className="callout soft">{row.note}<div className="dim">{row.note_by ?? 'Someone'}{row.note_at ? ` on ${dateTime(row.note_at)}` : ''}</div></div></section>}
        <section className="stack"><h3>History</h3>{mine.length === 0 ? <p className="dim">Nothing recorded yet.</p> : mine.map((l) => <div key={l.id} className="row wrap" style={{ gap: 12 }}><span className="dim" style={{ minWidth: 130 }}>{dateTime(l.at)}</span><Status>{logLabel(l.kind)}</Status><span className="dim grow">{l.detail ?? ''}{l.actor ? ` · ${l.actor}` : ''}</span></div>)}</section>
        {!needsPo(row) && <p className="dim" style={{ margin: 0 }}>Assigning an owner, adding a note and waiving a problem are not available on this screen yet.</p>}
        <div className="row">{row.in_flow && <Button variant="primary" onClick={() => navigate(orderPath(row.order_ref))}>Open the order</Button>}<Button variant="ghost" onClick={onClose}>Close</Button></div>
      </div>
    </Drawer>
  );
}
