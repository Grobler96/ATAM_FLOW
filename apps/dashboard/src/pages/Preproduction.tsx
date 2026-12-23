import { ArtworkGuide } from '../components/ArtworkGuide';
import { Button, Panel, EmptyState, Status } from '../ui/primitives';
import { useCtx } from '../data/context';
import { DataTable, type BulkAction, type Column, type FilterDef, type ViewDef } from '../ui/DataTable';
import { refreshAll, useView } from '../data/store';
import { useToast } from '../ui/overlay';
import { exceptionActionTo } from '../lib/api';
import { navigate, tableStateFromQuery, type Route } from '../router';
import { shortDate } from '../lib/domain';
import { LightPill } from '../components/PreproLights';
import { canCheckEmbroidery, isEmbroideryChecked, isReady, lightScore, lightsText, preprodCounts, type PreprodRow } from '../lib/preproduction';
import { scopeLabel } from '../lib/orderRules';

// Every order as a row, with a traffic light for its DTF prints, its embroidery and its stock. The picture version is Getting ready; this is for sorting, exporting and ticking many at once.
const orderPath = (ref: string) => 'orders/' + ref.replace('#', '');

export function PreproductionList({ route }: { route: Route }) {
  const prep = useView<PreprodRow>('ui_preproduction'), c = preprodCounts(prep.rows);
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="page-head"><div><h1>Getting ready, as a list</h1>
        <p>{c.total === 0 ? 'No active orders yet.' : `${c.total} active orders · ${c.ready} ready for production · ${c.prints} need prints · ${c.embroidery} need embroidery checked · ${c.stock} need stock`}</p></div><Button onClick={() => navigate('preprod')}>Back to the pictures</Button></div>
      <ArtworkGuide />
      <OrdersTab prep={prep} route={route} />
    </div>
  );
}

function OrdersTab({ prep, route }: { prep: ReturnType<typeof useView<PreprodRow>>; route: Route }) {
  const { role } = useCtx(); const toast = useToast(); const canCheck = role === 'admin' || role === 'manager' || role === 'production';
  // Mark embroidery checked on every ticked order that uses embroidery and is not checked yet (one at a time; each is audited).
  async function checkMany(rows: PreprodRow[]) {
    const todo = rows.filter((r) => canCheckEmbroidery(r, role) && !isEmbroideryChecked(r)); let done = 0, failed = 0;
    for (const r of todo) { const a = await exceptionActionTo('dtf', 'embroidery_check', { order_id: r.order_id, checked: true }); if (a.ok === false) failed++; else done++; }
    toast.push({ tone: failed ? 'bad' : 'good', title: `${done} order${done === 1 ? '' : 's'} marked embroidery checked`, body: failed ? `${failed} could not be saved. Try those again.` : todo.length < rows.length ? `${rows.length - todo.length} were skipped (no embroidery, or already checked).` : 'Nothing was sent.' }); void refreshAll();
  }
  const bulk: BulkAction<PreprodRow>[] = [{ id: 'emb', label: 'Mark embroidery checked', icon: 'check', run: canCheck ? (rows) => void checkMany(rows) : undefined, disabledReason: canCheck ? undefined : 'Managers, admins and production planners only' }];
  const views: ViewDef<PreprodRow>[] = [
    { id: 'notready', label: 'Not ready', test: (r) => !isReady(r) }, { id: 'ready', label: 'Ready for production', test: isReady }, { id: 'prints', label: 'Prints needed', test: (r) => r.prints === 'red' || r.prints === 'amber' },
    { id: 'emb', label: 'Embroidery to check', test: (r) => r.embroidery === 'red' || r.embroidery === 'amber' }, { id: 'stock', label: 'Stock to buy', test: (r) => r.stock === 'red' || r.stock === 'amber' }, { id: 'all', label: 'All', test: () => true }
  ];
  const filters: FilterDef<PreprodRow>[] = [{ id: 'scope', label: 'Where', options: [{ value: 'third_party', label: 'Third party' }, { value: 'in_house', label: 'In house' }, { value: 'unclassified', label: 'Not decided' }], test: (r, v) => r.scope === v }];
  const cols: Column<PreprodRow>[] = [
    { id: 'order', header: 'Order', width: '110px', render: (r) => <b className="mono">{r.order_ref}</b>, sort: (r) => r.order_ref, csv: (r) => r.order_ref },
    { id: 'cust', header: 'Customer', width: '190px', render: (r) => r.customer_name ?? <span className="dim">—</span>, sort: (r) => r.customer_name, csv: (r) => r.customer_name },
    { id: 'due', header: 'Due', width: '110px', render: (r) => <span className="dim">{r.due_date ? shortDate(r.due_date) : '—'}</span>, sort: (r) => r.due_date, csv: (r) => r.due_date },
    { id: 'where', header: 'Where', width: '120px', render: (r) => scopeLabel(r.scope), sort: (r) => r.scope, csv: (r) => scopeLabel(r.scope), hide: 'mobile' },
    { id: 'prints', header: 'Prints', width: '190px', render: (r) => <LightPill kind="prints" light={r.prints} />, sort: (r) => r.prints, csv: (r) => r.prints },
    { id: 'emb', header: 'Embroidery', width: '210px', render: (r) => <LightPill kind="embroidery" light={r.embroidery} />, sort: (r) => r.embroidery, csv: (r) => r.embroidery },
    { id: 'stock', header: 'Stock', width: '190px', render: (r) => <LightPill kind="stock" light={r.stock} />, sort: (r) => r.stock, csv: (r) => r.stock },
    { id: 'ready', header: 'Ready?', width: '110px', render: (r) => (isReady(r) ? <Status tone="good">✓ Ready</Status> : <span className="dim">Not yet</span>), sort: (r) => lightScore(r), csv: (r) => lightsText(r) }
  ];
  return (
    <>
      <div className="callout soft">Before an order can go into production three things happen at the same time, and none waits for another: the <b>DTF prints</b> are made or ordered, the <b>embroidery</b> is checked, and the <b>stock</b> is bought. Each has a light: <b>✕ red</b> not started, <b>! amber</b> under way, <b>✓ green</b> done, <b>–</b> not needed for this order. This page only shows where every order stands. It changes nothing.</div>
      <Panel flush>
        <DataTable<PreprodRow> rows={prep.rows} columns={cols} rowKey={(r) => r.order_id} loading={prep.loading} error={prep.error} onRetry={() => void prep.refresh()} views={views} filters={filters} bulk={bulk} storageKey="preprod" exportName="pre-production" defaultTab="notready"
          searchText={(r) => [r.order_ref, r.customer_name, lightsText(r)].join(' ')} searchPlaceholder="Search order or customer…" onRowClick={(r) => navigate(orderPath(r.order_ref))} defaultSort={{ col: 'ready', dir: -1 }} initial={tableStateFromQuery(route)}
          empty={<EmptyState icon="check" title="Nothing here">No order matches this view.</EmptyState>} />
      </Panel>
    </>
  );
}
