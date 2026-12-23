import { LightsCell } from '../components/PreproLights';
import { marginTone, marginWords } from '../lib/profit';
import type { OrderProfitRow } from '../data/types';
import { BUYING_LABEL, BUYING_RANK, BUYING_TONE, buyingLight, buyingWords, type BuyingRow, type BuyingStatus } from '../lib/buying';
import { lightScore, lightsText, type PreprodRow } from '../lib/preproduction';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Panel, Segmented, Status } from '../ui/primitives';
import type { PersonPackingRow } from '../lib/productionFlow';
import { DataTable, type BulkAction, type Column, type FilterDef, type ViewDef } from '../ui/DataTable';
import type { OrderScopeRow } from '../lib/scope';
import { useView } from '../data/store';
import { useCtx } from '../data/context';
import { navigate, tableStateFromQuery, type Route } from '../router';
import { exceptionActionTo } from '../lib/api';
import { useToast } from '../ui/overlay';
import { METHOD_LABEL, money, pct, plural, PRIORITY, statusLabel, stockStatus, TP_STATUS_LABEL } from '../lib/domain';
import { DueCell, Num, PriorityCell, StatusCell } from '../components/common';
import { OrderPage } from './OrderPage';
import { findOrders, OrderBoard, type Show } from '../components/orders/OrderBoard';
import { refOf, useBoard, type BoardRow } from '../components/orders/useBoard';
import { useRunner } from '../shell/useRunner';
import { WORKFLOWS } from '../lib/workflows';
import { relativeTime } from '../lib/format';
import { useFocus } from '../data/focus';
import { FocusBar } from '../components/FocusBar';
import { MakeThirdPartyDialog } from '../components/MakeThirdPartyDialog';
import type { ExceptionRow } from '../types';
import type { AllocationRow, ArtworkStatusRow, BinRow, BuyLineRow, OrderDecoratorRow, OrderRow, SelectionRow, TpOrderRow } from '../data/types';

export interface OrderVM extends OrderRow { route: 'Producer' | 'Third-party' | 'Internal'; producer: string | null; tp_status: string | null; stock: ReturnType<typeof stockStatus>; art: string; artOk: boolean | null; bin: string; margin: number | null; exCount: number; sev: '' | 'critical' | 'high' | 'medium' | 'low'; atRisk: boolean; score: number | null; stage: string; toBuy: number; decorator: string | null }
const RANK = { critical: 1, high: 2, medium: 3, low: 4, '': 9 } as const;
const AWAIT_RETURN = ['awaiting_return', 'in_transit_back', 'partially_returned', 'production_complete', 'in_production', 'received_by_producer', 'dispatched'];

type Layout = 'cards' | 'calendar' | 'table';
const LAYOUT = 'atamflow.orders.layout';
const savedLayout = (): Layout => { try { const v = localStorage.getItem(LAYOUT); return v === 'table' || v === 'calendar' ? v : 'cards'; } catch { return 'cards'; } };
// A link that names one of the table's own views or filters opens the table, because the cards do not have them.
const wantsTable = (r: Route) => r.query.has('view') || [...r.query.keys()].some((k) => k.startsWith('f.'));

// mode 'all' = every open order; 'ih' = in-house orders and 'tp' = third-party orders that still need stock bought (no purchase order covers them yet).
export function OrdersPage({ route, mode = 'all' }: { route: Route; mode?: 'all' | 'ih' | 'tp' }) {
  const base = mode === 'ih' ? 'ih-orders' : mode === 'tp' ? 'tp-orders' : 'orders';
  const buy = useView<BuyLineRow>('ui_order_buy_lines'), dec = useView<OrderDecoratorRow>('ui_order_decorator_named');
  const toBuyOf = useMemo(() => { const m = new Map<string, number>(); buy.rows.forEach((l) => m.set(l.order_id, (m.get(l.order_id) ?? 0) + l.qty_needed)); return m; }, [buy.rows]);
  const decOf = useMemo(() => new Map(dec.rows.map((d) => [d.order_id, d.producer_name])), [dec.rows]);
  const orders = useView<OrderRow>('ui_orders'), tpo = useView<TpOrderRow>('ui_tp_orders'), art = useView<ArtworkStatusRow>('ui_artwork_status'), sel = useView<SelectionRow>('ui_selection');
  const chg = useView<{ order_id: string; status: string }>('ui_order_changes'); const changedIds = useMemo(() => new Set(chg.rows.filter((c) => c.status === 'new').map((c) => c.order_id)), [chg.rows]);
  const profitV = useView<OrderProfitRow>('ui_order_profit'); const profitOf = useMemo(() => new Map(profitV.rows.map((r) => [r.order_id, r])), [profitV.rows]); const packV = useView<PersonPackingRow>('ui_person_packing'); const packingIds = useMemo(() => new Set(packV.rows.filter((r) => r.waiting).map((r) => r.order_id)), [packV.rows]); const prepV = useView<PreprodRow>('ui_preproduction'); const buyV = useView<BuyingRow>('ui_order_buying'); const buyingOf = useMemo(() => new Map(buyV.rows.map((r) => [r.order_id, r])), [buyV.rows]);
  const prepOf = useMemo(() => new Map(prepV.rows.map((r) => { const l = buyingLight(buyingOf.get(r.order_id)?.buying_status); return [r.order_id, l && r.stock !== 'none' ? { ...r, stock: l } : r]; })), [prepV.rows, buyingOf]); const scp = useView<OrderScopeRow>('ui_order_scope'); const scopeOf = useMemo(() => new Map(scp.rows.map((r) => [r.order_id, r.scope])), [scp.rows]);
  const bins = useView<BinRow>('ui_bins'), ex = useView<ExceptionRow>('ui_exceptions'), alloc = useView<AllocationRow>('ui_allocation');
  const { canAct, senior } = useCtx(); const [tpRows, setTpRows] = useState<OrderVM[] | null>(null); const toast = useToast(); const runner = useRunner();

  const focus = useFocus();
  const allRows = useMemo<OrderVM[]>(() => orders.rows.filter((o) => o.order_status !== 'dispatched').map((o) => {
    const tp = tpo.rows.find((t) => t.order_id === o.id && t.tp_status), a = art.rows.find((x) => x.order_id === o.id), s = sel.rows.find((x) => x.order_id === o.id), al = alloc.rows.find((x) => x.order_id === o.id);
    const myEx = ex.rows.filter((e) => e.order_refs.includes(o.order_ref)); const sev = myEx.reduce<OrderVM['sev']>((m, e) => (RANK[e.severity] < RANK[m] ? e.severity : m), '');
    const myBins = bins.rows.filter((b) => (b.order_refs ?? []).includes(o.order_ref)).map((b) => b.bin_code);
    return { ...o, route: tp ? 'Producer' : scopeOf.get(o.id) === 'third_party' ? 'Third-party' : 'Internal', producer: tp?.producer_name ?? null, tp_status: tp?.tp_status ?? null, stock: stockStatus(o), art: !a ? '' : a.blocking_issues === 0 ? 'Ready' : `${a.blocking_issues} issue${a.blocking_issues > 1 ? 's' : ''}`, artOk: a ? a.blocking_issues === 0 : null,
      bin: myBins.join(', '), margin: s?.margin_pct ?? null, exCount: myEx.length, sev, atRisk: myEx.some((e) => e.type_code === 'order_at_risk'), score: al?.score ?? null, stage: o.production_stage ?? statusLabel(o.order_status), toBuy: toBuyOf.get(o.id) ?? 0, decorator: decOf.get(o.id) ?? null };
  }), [orders.rows, tpo.rows, art.rows, sel.rows, bins.rows, ex.rows, alloc.rows, scopeOf, toBuyOf, decOf]);
  const scoped = useMemo(() => mode === 'all' ? allRows : allRows.filter((o) => (mode === 'tp' ? scopeOf.get(o.id) === 'third_party' : !['third_party', 'out_of_scope'].includes(scopeOf.get(o.id) ?? ''))), [allRows, mode, scopeOf]);
  const rows = useMemo(() => (mode === 'all' ? scoped.filter((o) => !focus.hideOrder(o.id)) : scoped), [scoped, focus, mode]);
  const hiddenCount = allRows.length - rows.length;

  const [layout, setLayoutNow] = useState<Layout>(() => (wantsTable(route) ? 'table' : savedLayout())); useEffect(() => { if (wantsTable(route)) setLayoutNow('table'); }, [route]);
  const setLayout = (l: Layout) => { setLayoutNow(l); try { localStorage.setItem(LAYOUT, l); } catch { /* storage unavailable */ } };
  const [q, setQNow] = useState(() => route.query.get('q') ?? ''), [show, setShowNow] = useState<Show>(''), [count, setCount] = useState(48), [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const setQ = (v: string) => { setQNow(v); setCount(48); }, setShow = (v: Show) => { setShowNow(v); setCount(48); };
  const board = useBoard(rows), slow = useDeferredValue(q), hits = useMemo(() => findOrders(board.rows, slow, show), [board.rows, slow, show]);

  const views: ViewDef<OrderVM>[] = [
    { id: 'all', label: 'All open', test: () => true }, { id: 'today', label: 'Due today', test: (o) => o.is_due_today }, { id: 'overdue', label: 'Overdue', test: (o) => o.is_overdue }, { id: 'risk', label: 'At risk', test: (o) => o.atRisk },
    { id: 'ready', label: 'Ready for production', test: (o) => o.order_status === 'ready_for_production' }, { id: 'stock', label: 'Blocked by stock', test: (o) => o.order_status === 'awaiting_stock' },
    { id: 'producers', label: 'With decorators', test: (o) => o.route === 'Producer' }, { id: 'return', label: 'Awaiting return', test: (o) => !!o.tp_status && AWAIT_RETURN.includes(o.tp_status) },
    { id: 'dispatch', label: 'Ready for dispatch', test: (o) => o.order_status === 'ready_for_dispatch' }, { id: 'exceptions', label: 'Exceptions', test: (o) => o.exCount > 0 },
    { id: 'hold', label: 'On hold', test: (o) => o.order_status === 'on_hold' }, { id: 'changed', label: 'Changed', test: (o) => changedIds.has(o.id) }, { id: 'tp', label: 'Third-party', test: (o) => scopeOf.get(o.id) === 'third_party' }, { id: 'inh', label: 'In-house', test: (o) => scopeOf.get(o.id) === 'in_house' }, { id: 'unc', label: 'Unclassified', test: (o) => (scopeOf.get(o.id) ?? 'unclassified') === 'unclassified' }, { id: 'oos', label: 'Out of scope', test: (o) => scopeOf.get(o.id) === 'out_of_scope' }
  ];
  const uniq = (f: (o: OrderVM) => string | null | undefined) => [...new Set(rows.map(f).filter(Boolean) as string[])].sort().map((v) => ({ value: v, label: v }));
  const filters: FilterDef<OrderVM>[] = [
    { id: 'status', label: 'Status', options: Object.keys(Object.fromEntries(rows.map((o) => [o.order_status, 1]))).map((v) => ({ value: v, label: statusLabel(v) })), test: (o, v) => o.order_status === v },
    { id: 'due', label: 'Due', options: [{ value: 'overdue', label: 'Overdue' }, { value: 'today', label: 'Today' }, { value: '3', label: 'Next 3 days' }, { value: '7', label: 'Next 7 days' }, { value: 'none', label: 'No date' }], test: (o, v) => v === 'overdue' ? o.is_overdue : v === 'today' ? o.is_due_today : v === 'none' ? o.days_to_due === null : o.days_to_due !== null && o.days_to_due >= 0 && o.days_to_due <= Number(v) },
    { id: 'customer', label: 'Customer', options: uniq((o) => o.customer_name), test: (o, v) => o.customer_name === v },
    { id: 'priority', label: 'Priority', options: Object.entries(PRIORITY).map(([k, v]) => ({ value: k, label: v.label })), test: (o, v) => String(o.priority) === v },
    { id: 'method', label: 'Method', options: [...new Set(rows.flatMap((o) => o.decoration_methods))].map((m) => ({ value: m, label: METHOD_LABEL[m] ?? m })), test: (o, v) => o.decoration_methods.includes(v) },
    { id: 'buying', label: 'Buying', options: (Object.keys(BUYING_LABEL) as BuyingStatus[]).map((k) => ({ value: k, label: BUYING_LABEL[k] })), test: (o, v) => buyingOf.get(o.id)?.buying_status === v },
    { id: 'stock', label: 'Stock', options: [{ value: 'Secured', label: 'Secured' }, { value: 'Allocated', label: 'Allocated' }, { value: 'Partial', label: 'Partial' }, { value: 'Short', label: 'Short / none' }], test: (o, v) => o.stock.label.startsWith(v) },
    { id: 'artwork', label: 'Artwork', options: [{ value: 'ok', label: 'Ready' }, { value: 'issue', label: 'Has issues' }], test: (o, v) => v === 'ok' ? o.artOk === true : o.artOk === false },
    { id: 'route', label: 'Route', options: [{ value: 'Internal', label: 'Internal' }, { value: 'Third-party', label: 'Third-party, not yet sent' }, { value: 'Producer', label: 'Third-party, with a decorator' }], test: (o, v) => o.route === v },
    { id: 'producer', label: 'Producer', options: uniq((o) => o.producer), test: (o, v) => o.producer === v },
    { id: 'bin', label: 'Bin', options: [{ value: 'in', label: 'In a bin' }, { value: 'out', label: 'No bin' }], test: (o, v) => (v === 'in') === !!o.bin },
    { id: 'exc', label: 'Exceptions', options: [{ value: 'any', label: 'Has open exceptions' }, { value: 'critical', label: 'Has critical' }, { value: 'none', label: 'None' }], test: (o, v) => v === 'any' ? o.exCount > 0 : v === 'critical' ? o.sev === 'critical' : o.exCount === 0 }
  ];

  const columns: Column<OrderVM>[] = [
    { id: 'ref', header: 'Order', locked: true, width: '104px', render: (o) => <b className="mono">{o.order_ref}</b>, sort: (o) => o.order_ref, csv: (o) => o.order_ref },
    { id: 'customer', header: 'Customer', width: '210px', render: (o) => <span title={o.customer_name ?? ''}>{o.customer_name ?? '—'}</span>, sort: (o) => o.customer_name?.toLowerCase() ?? null, csv: (o) => o.customer_name },
    { id: 'due', header: 'Due', width: '170px', render: (o) => <DueCell days={o.days_to_due} date={o.due_date} />, sort: (o) => o.due_date, csv: (o) => o.due_date?.slice(0, 10) },
    { id: 'priority', header: 'Priority', width: '120px', render: (o) => <PriorityCell p={o.priority} vip={o.is_vip} />, sort: (o) => o.priority, csv: (o) => PRIORITY[o.priority]?.label },
    { id: 'score', header: 'Score', width: '70px', align: 'r', render: (o) => <Num v={o.score} />, sort: (o) => o.score, csv: (o) => o.score },
    { id: 'status', header: 'Status', width: '176px', render: (o) => (packingIds.has(o.id) ? <Status tone="medium">Person packing</Status> : <StatusCell s={o.order_status} />), sort: (o) => (packingIds.has(o.id) ? 'person_packing' : o.order_status), csv: (o) => (packingIds.has(o.id) ? 'Person packing' : statusLabel(o.order_status)) },
    { id: 'route', header: 'Route', width: '150px', render: (o) => o.route === 'Producer' ? <span title={o.producer ?? ''}><Status tone="info" plain>Third-party</Status> <span className="dim">{o.producer}</span></span> : o.route === 'Third-party' ? <span title="Marked priority in DecoNetwork, so it is a third-party order. No consignment to a decorator yet."><Status tone="info" plain>Third-party</Status> <span className="dim">not yet sent</span></span> : <span className="dim" title="Not marked as a third-party order">Internal</span>, sort: (o) => o.route, csv: (o) => o.producer ?? o.route },
    { id: 'stock', header: 'Stock', width: '120px', render: (o) => <Status tone={o.stock.tone} plain>{o.stock.label}</Status>, csv: (o) => o.stock.label },
    { id: 'buying', header: 'Buying', width: '130px', render: (o) => { const b = buyingOf.get(o.id); return b ? <span title={buyingWords(b)}><Status tone={BUYING_TONE[b.buying_status]} plain>{BUYING_LABEL[b.buying_status]}</Status></span> : <span className="dim">—</span>; }, sort: (o) => { const b = buyingOf.get(o.id); return b ? BUYING_RANK[b.buying_status] : null; }, csv: (o) => { const b = buyingOf.get(o.id); return b ? BUYING_LABEL[b.buying_status] : ''; } },
    { id: 'prep', header: 'Pre-production', width: '120px', render: (o) => { const r = prepOf.get(o.id); return r ? <LightsCell row={r} /> : <span className="dim">—</span>; }, sort: (o) => { const r = prepOf.get(o.id); return r ? lightScore(r) : null; }, csv: (o) => { const r = prepOf.get(o.id); return r ? lightsText(r) : ''; } },
    { id: 'art', header: 'Artwork', width: '120px', render: (o) => <Status tone={o.artOk === false ? 'high' : o.artOk ? 'good' : ''} plain>{o.art || '—'}</Status>, csv: (o) => o.art },
    { id: 'units', header: 'Units', width: '72px', align: 'r', render: (o) => <Num v={o.total_units} />, sort: (o) => o.total_units, csv: (o) => o.total_units },
    { id: 'value', header: 'Value', width: '96px', align: 'r', render: (o) => <span className="num">{money(o.order_value)}</span>, sort: (o) => o.order_value, csv: (o) => o.order_value },
    { id: 'margin', header: 'Margin', width: '76px', align: 'r', render: (o) => <span className="num">{pct(o.margin)}</span>, sort: (o) => o.margin, csv: (o) => o.margin },
    { id: 'profit', header: 'Margin over stock', width: '130px', align: 'r', render: (o) => { const r = profitOf.get(o.id); return r && r.margin !== null ? <Status tone={marginTone(r)} plain>{marginWords(r)}</Status> : <span className="dim">—</span>; }, sort: (o) => profitOf.get(o.id)?.margin ?? null, csv: (o) => profitOf.get(o.id)?.margin ?? '' },
    { id: 'bin', header: 'Bin', width: '100px', render: (o) => <span className="mono dim">{o.bin || '—'}</span>, csv: (o) => o.bin },
    { id: 'tobuy', header: 'To buy', width: '80px', align: 'r', render: (o) => o.toBuy > 0 ? <b className="num">{o.toBuy}</b> : <span className="dim">—</span>, sort: (o) => o.toBuy, csv: (o) => o.toBuy },
    { id: 'decorator', header: 'Decorator', width: '120px', render: (o) => o.decorator ? <span>{o.decorator}</span> : <span className="dim">—</span>, sort: (o) => o.decorator, csv: (o) => o.decorator },
    { id: 'stage', header: 'Stage', width: '150px', render: (o) => <span className="muted">{o.tp_status ? TP_STATUS_LABEL[o.tp_status] ?? o.tp_status : o.stage}</span>, csv: (o) => o.stage },
    { id: 'risk', header: 'Risk', width: '120px', render: (o) => o.sev ? <Status tone={o.sev}>{o.atRisk ? 'At risk' : o.sev}{o.exCount > 1 ? ` ·${o.exCount}` : ''}</Status> : <span className="dim">—</span>, sort: (o) => RANK[o.sev], csv: (o) => o.sev },
    { id: 'updated', header: 'Updated', width: '100px', render: (o) => <span className="dim">{relativeTime(o.updated_at)}</span>, sort: (o) => o.updated_at, csv: (o) => o.updated_at }
  ];

  const allocateWf = WORKFLOWS.find((w) => w.id === 'allocate')!;
  const bulk: BulkAction<OrderVM>[] = [
    { id: 'alloc', label: 'Allocate stock', icon: 'box', run: canAct && runner.can(allocateWf) ? () => void runner.run(allocateWf) : undefined, disabledReason: 'Your role cannot run allocation' },
    { id: 'po', label: 'Create PO', icon: 'purchasing', run: canAct ? (r) => window.dispatchEvent(new CustomEvent('atamflow:create-po', { detail: r.map((o) => o.id) })) : undefined, disabledReason: 'Your role cannot create POs' },
    { id: 'esc', label: 'Escalate (raise issue)', icon: 'exceptions', run: canAct ? (r) => void raise(r) : undefined, disabledReason: 'Your role cannot raise issues' },
    ...(mode === 'tp' ? [] : [{ id: 'mktp', label: 'Make third-party', icon: 'truck', run: senior ? (r: OrderVM[]) => setTpRows(r) : undefined, disabledReason: 'Only a manager or admin can change an order’s scope' }]),
    { id: 'send', label: 'Send to producer', icon: 'truck', run: canAct ? (r) => window.dispatchEvent(new CustomEvent('atamflow:send-to-producer', { detail: { orders: r.map((o) => o.order_ref) } })) : undefined, disabledReason: 'Your role cannot create producer movements' },
    { id: 'labels', label: 'Generate labels', icon: 'labels', run: canAct ? (r) => window.dispatchEvent(new CustomEvent('atamflow:generate-labels', { detail: { type: 'order', refs: r.map((o) => o.order_ref) } })) : undefined, disabledReason: 'Your role cannot generate labels' },
    { id: 'qc', label: 'Record quality check', icon: 'check', run: canAct ? (r) => window.dispatchEvent(new CustomEvent('atamflow:record-qc', { detail: { orderId: r[0]?.id } })) : undefined, disabledReason: 'Your role cannot record quality checks' },
    { id: 'status', label: 'Update status', icon: 'check', disabledReason: 'Order status follows DecoNetwork and the engines; manual status changes are not built yet' },
    { id: 'bin', label: 'Assign bin', icon: 'warehouse', run: canAct ? () => navigate('warehouse') : undefined, disabledReason: 'Your role cannot change bins' }
  ];
  async function raise(r: OrderVM[]) {
    const res = await exceptionActionTo('exceptions', 'raise', { category: 'order', severity: 'high', description: `Escalated from the Orders list: ${r.map((o) => o.order_ref).join(', ')}`, links: r.map((o) => ({ type: 'order', id: o.id })) });
    toast.push(res.ok === false ? { tone: 'bad', title: 'Could not raise the issue', body: String(res.error) } : { tone: 'good', title: `Issue raised for ${r.length} order(s)`, href: '#/exceptions', linkLabel: 'Open Exceptions' });
  }

  const boardBulk: BulkAction<BoardRow>[] = bulk.filter((b) => !['status', 'bin', 'qc'].includes(b.id)).map((b) => ({ ...b, run: b.run ? (r) => b.run?.(rows.filter((o) => r.some((x) => x.o.id === o.id))) : undefined }));

  const open = route.path[1], scroll = useRef(0), isOpen = !!open;
  const openOrder = (ref: string) => { if (!open) scroll.current = window.scrollY; navigate(base + '/' + ref); };
  useEffect(() => { window.scrollTo(0, isOpen ? 0 : scroll.current); }, [isOpen, open]);   // back where you were in the list
  const order = layout === 'table' ? [...rows].sort((a, b) => (a.due_date ?? '9').localeCompare(b.due_date ?? '9')).map(refOf) : hits.map((h) => refOf(h.r.o));
  const loading = orders.loading || board.loading || (mode !== 'all' && buy.loading), needStock = rows.filter((o) => o.toBuy > 0);
  const what = mode === 'ih' ? 'in-house order' : mode === 'tp' ? 'third-party order' : 'open order';
  return (<>
    {open && <OrderPage key={open} orderRef={open} onClose={() => navigate(base)} list={order} onGo={(ref) => navigate(base + '/' + ref)} />}
    <div className="stack" style={{ gap: 16, display: open ? 'none' : undefined }}>
      <div className="page-head"><div><h1>{mode === 'ih' ? 'IH Orders' : mode === 'tp' ? '3PD Orders' : 'All Orders'}</h1><p>{loading ? 'Loading…' : layout === 'table' ? `${plural(rows.length, what)}. ${mode === 'all' ? 'Every open order, with why it is where it is.' : 'The Need buying tab shows the ones no purchase order covers yet.'}` : `${plural(hits.length, what)}, ${plural(hits.reduce((n, h) => n + h.r.o.total_units, 0), 'item')}, the most urgent first`}</p></div>
        <div className="row wrap"><Segmented label="Which orders" value={mode} onChange={(m) => navigate(m === 'ih' ? 'ih-orders' : m === 'tp' ? 'tp-orders' : 'orders', q ? { q } : undefined)} options={[{ id: 'all', label: 'All' }, { id: 'ih', label: 'In-house' }, { id: 'tp', label: 'Third-party' }]} />
          <Segmented<Layout> label="How to show them" value={layout} onChange={setLayout} options={[{ id: 'cards', label: 'Cards' }, { id: 'calendar', label: 'Calendar' }, { id: 'table', label: 'Table' }]} />
          {mode !== 'all' && canAct && <Button variant="primary" icon="plus" disabled={needStock.length === 0} title="Raises purchase orders for the orders in this list that still need stock bought" onClick={() => window.dispatchEvent(new CustomEvent('atamflow:create-po', { detail: needStock.map((o) => o.id) }))}>Raise POs for the ones that need stock ({needStock.length})</Button>}</div></div>
      {mode === 'all' && <FocusBar focus={focus} hidden={[{ n: hiddenCount, noun: 'order' }]} />}
      {layout !== 'table' ? <OrderBoard rows={board.rows} hits={hits} loading={loading} error={orders.error} onRetry={() => void orders.refresh()} calendar={layout === 'calendar'} q={q} setQ={setQ} show={show} setShow={setShow} count={count} setCount={setCount} picked={picked} setPicked={setPicked} bulk={boardBulk} open={openOrder} first="po" />
        : <Panel flush>
        <DataTable<OrderVM> rows={rows} columns={columns} rowKey={(o) => o.id} loading={orders.loading || (mode !== 'all' && buy.loading)} error={orders.error} onRetry={() => void orders.refresh()} views={mode === 'all' ? views : [{ id: 'all', label: mode === 'ih' ? 'All in-house' : 'All third-party', test: () => true }, { id: 'tobuy', label: 'Need buying', test: (o) => o.toBuy > 0 }, ...views.filter((v) => ['today', 'overdue', 'risk'].includes(v.id))]} filters={filters} storageKey={base} chooseColumns exportName={base}
          searchText={(o) => [o.order_ref, o.customer_name, o.customer_po, o.producer, o.bin, o.order_status, o.decoration_methods.join(' ')].join(' ')} searchPlaceholder="Search order, customer, PO, producer, bin…"
          onRowClick={(o) => openOrder(refOf(o))}
          rowTone={(o) => (o.sev === 'critical' || o.sev === 'high' || o.sev === 'medium' ? o.sev : o.is_overdue ? 'critical' : '')} bulk={bulk} defaultSort={{ col: 'due', dir: 1 }} initial={tableStateFromQuery(route)} />
      </Panel>}
      {tpRows && <MakeThirdPartyDialog rows={tpRows.map((o) => ({ id: o.id, ref: o.order_ref, scope: scopeOf.get(o.id) }))} onClose={() => setTpRows(null)} />}
    </div>
  </>);
}
