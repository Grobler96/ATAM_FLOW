import { ReleaseToProduction } from '../components/ReleaseToProduction';
import { ShelfButtons, ShelfNote } from '../components/ShelfCheck';
import { whyStuck } from '../lib/whyStuck';
import { DelayMessage } from '../components/DelayMessage';
import { WorksheetButton } from '../components/WorksheetButton';
import { ArtThumb } from '../components/ArtThumb';
import { matchWorksheetDesign, type WorksheetDesignRow } from '../lib/worksheetDesigns';
import { downloadPackZip, groupForPack, sheetColours, type PackSource } from '../lib/packZip';
import { downloadFile, fileNameOf, signedUrl } from '../lib/artworkFiles';
import type { ArtworkFileRow } from '../lib/proofs';
import { MakeThirdPartyDialog } from '../components/MakeThirdPartyDialog';
import type { OrderScopeRow } from '../lib/scope';
import { useMemo, useState } from 'react';
import { Modal, useEscape, useToast } from '../ui/overlay';
import { Button, EmptyState, ErrorState, Facts, Field, Panel, Progress, Skeleton, Status, Tag } from '../ui/primitives';
import { refreshAll, useView } from '../data/store';
import { useRpcList } from '../data/useRpcList';
import { useCtx } from '../data/context';
import { AssignDialog } from '../components/CrewParts';
import { OrderChangesPanel } from '../components/OrderChangesPanel';
import type { ChangeRow } from '../lib/orderChanges';
import { MissingPo } from '../components/MissingPo';
import { needsPo } from '../lib/poCheck';
import { defectLabel, penCaseFor, sortedDefects, type PenRow } from '../lib/pen';
import { href, navigate } from '../router';
import { GarmentLogo } from '../components/orders/GarmentLogo';
import { useAct, useBoard } from '../components/orders/useBoard';
import { dueWords, SIZE_WORDS, STATE_WORDS, STEPS, type StepId } from '../lib/orderBoard';
import { addressLines, STAGE_LABEL, STAGE_TONE, type QueueRow as DispatchRow } from '../lib/dispatch';
import { exceptionActionTo } from '../lib/api';
import { gbp, deadlineText, dateTime } from '../lib/format';
import { CUSTODY_LABEL, METHOD_LABEL, money, PO_STATUS_LABEL, shortDate, stockStatus, TP_STATUS_LABEL, PRIORITY } from '../lib/domain';
import { DueCell, StatusCell, Num } from '../components/common';
import { OrderDecorator } from '../components/OrderDecorator';
import { EmbroideryCheck, LightPill } from '../components/PreproLights';
import { marginDetail, marginTone, marginWords } from '../lib/profit';
import type { OrderProfitRow } from '../data/types';
import { dtfStatusWords, fileWords, hasFile, itemsFor, lightDetail, preprodFor, STATUS_LIGHT, LIGHT_TONE, type DtfItemRow, type PreprodRow } from '../lib/preproduction';
import { decisionFor, outcomeLabel, outcomeTone, scopeLabel, tagText, tagsFor, type DecisionRow, type TagRow } from '../lib/orderRules';
import { SelectionCompare } from '../components/SelectionCompare';
import type { ExceptionRow } from '../types';
import type { AllocationDecision, PoLineRow, ArtworkStatusRow, ArtworkVersionRow, BinRow, CustodyRow, JobPackRow, MovementRow, OrderLineRow, OrderRow, PoRow, QueueRow, SelectionRow, TpOrderRow } from '../data/types';

type Section = StepId | 'details' | 'why' | 'changes' | 'issues' | 'history';
const SECTION_TITLE: Record<Section, string> = { stock: 'Items and stock', artwork: 'Artwork', prep: 'Logo prep', make: 'Making it', send: 'Sending it', details: 'Order details', why: 'How Flow worked this out', changes: 'Changes and control', issues: 'Open issues', history: 'Full history' };
interface Hist { at: string; kind: string; title: string; detail: string; actor: string | null }
interface Acc { order_id: string; owner: string; location: string | null; next_action: string | null }

// Turns an engine's score breakdown into labelled bars: this is the "why" behind a recommendation.
export function ScoreBars({ parts }: { parts: Record<string, unknown> | null }) {
  const items = Object.entries(parts ?? {}).filter(([, v]) => typeof v === 'number').map(([k, v]) => [k, v as number] as const).filter(([k]) => !['pct_on_hand', 'pct_covered', 'incoming_qty'].includes(k));
  if (!items.length) return null; const max = Math.max(1, ...items.map(([, v]) => Math.abs(v)));
  return <div className="stack" style={{ gap: 4 }}>{items.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).map(([k, v]) => <div key={k} style={{ display: 'grid', gridTemplateColumns: '150px 1fr 48px', gap: 8, alignItems: 'center', fontSize: 12 }}><span className="muted">{k.replace(/_/g, ' ')}</span><Progress value={(Math.abs(v) / max) * 100} tone={v < 0 ? 'bad' : 'good'} /><span className="num" style={{ textAlign: 'right' }}>{v > 0 ? '+' : ''}{v}</span></div>)}</div>;
}

// One order on its own page: what to do next, the five steps, and everything else Flow knows about it.
export function OrderPage({ orderRef, onClose, list = [], onGo }: { orderRef: string; onClose: () => void; list?: readonly string[]; onGo: (ref: string) => void }) {
  useEscape(true, onClose);
  const orders = useView<OrderRow>('ui_orders'); const o = orders.rows.find((x) => x.order_ref === orderRef || x.order_ref === '#' + orderRef) ?? null;
  const [picked, setPicked] = useState<Section | null>(null); const one = useMemo(() => (o ? [o] : []), [o]); const board = useBoard(one), act = useAct(() => setPicked(null)); const dispatchRows = useView<DispatchRow>('ui_dispatch_queue');
  const lines = useView<OrderLineRow>('ui_order_lines'), decisions = useView<AllocationDecision>('ui_allocation_decisions'), queue = useView<QueueRow>('ui_production_queue'), custody = useView<CustodyRow>('ui_custody');
  const artFiles = useView<ArtworkFileRow>('ui_artwork_files'), artStat = useView<ArtworkStatusRow>('ui_artwork_status'), artVer = useView<ArtworkVersionRow>('ui_artwork_versions'), packs = useView<JobPackRow>('ui_job_packs');
  const tpo = useView<TpOrderRow>('ui_tp_orders'), moves = useView<MovementRow>('ui_tp_movements'), pos = useView<PoRow>('ui_purchase_orders'), sel = useView<SelectionRow>('ui_selection');
  const bins = useView<BinRow>('ui_bins'), ex = useView<ExceptionRow>('ui_exceptions'), acc = useView<Acc>('ui_order_accountability'), poLineRows = useView<PoLineRow>('ui_po_lines');
  const hist = useRpcList<Hist>('ui_order_history', { p_order: o?.id ?? '00000000-0000-0000-0000-000000000000' }, [o?.id], 0);
  const chg = useView<ChangeRow>('ui_order_changes'); const pen = useView<PenRow>('ui_pen'); const orderTagRows = useView<TagRow>('ui_order_tags'), ruleRows = useView<DecisionRow>('ui_routing_decisions'); const profitRows = useView<OrderProfitRow>('ui_order_profit'); const prepRows = useView<PreprodRow>('ui_preproduction'), dtfRows = useView<DtfItemRow>('ui_dtf_items'); const [assign, setAssign] = useState<QueueRow | null>(null);
  const { canAct, role, senior } = useCtx(); const toast = useToast(); const scopeRows = useView<OrderScopeRow>('ui_order_scope'); const [tpOpen, setTpOpen] = useState(false);
  const [compare, setCompare] = useState(false); const [pin, setPin] = useState<QueueRow | null>(null); const [pinRank, setPinRank] = useState('1'); const [pinWhy, setPinWhy] = useState(''); const [pinBusy, setPinBusy] = useState(false); const [pinErr, setPinErr] = useState<string | null>(null);

  const sheetDesigns = useView<WorksheetDesignRow>('ui_worksheet_designs'); const [dlErr, setDlErr] = useState<string | null>(null);
  // the stored files of this order, grouped so a design used on several garments is one file (the same grouping the worksheet and the decorator zip use)
  const packSrc: PackSource[] = useMemo(() => { if (!o) return []; const mine = sheetDesigns.rows.filter((w) => w.order_ref === o.order_ref); return artFiles.rows.filter((f) => f.order_ref === o.order_ref && f.is_current && f.storage_path).map((f) => { const w = matchWorksheetDesign(f, mine); return { path: f.storage_path as string, fileName: fileNameOf(f.storage_path), area: f.area, process: f.process, hash: f.content_hash ?? null, lineId: f.deco_line_id, widthMm: f.width_mm ?? w?.width_mm ?? null, heightMm: f.height_mm ?? w?.height_mm ?? null, stitches: f.stitch_count ?? w?.stitch_count ?? null, designName: w?.file_name ?? null, product: w?.product_name ?? null, colours: sheetColours(w) }; }); }, [o, artFiles.rows, sheetDesigns.rows]);
  const designs = useMemo(() => groupForPack(packSrc), [packSrc]);
  async function dlDesign(path: string, name: string) { setDlErr(null); if (!(await downloadFile(path, name))) setDlErr(`Could not get ${name}. Try again, or ask for the file to be re-uploaded.`); }
  async function dlZip() { if (!o) return; setDlErr(null); const r = await downloadPackZip(o.order_ref, packSrc, (path) => signedUrl(path)); if (!r.ok) setDlErr(r.error ?? 'The zip could not be made.'); }

  const d = useMemo(() => {
    if (!o) return null;
    const ref = o.order_ref;
    return { lines: lines.rows.filter((l) => l.order_id === o.id), dec: decisions.rows.find((x) => x.order_id === o.id), steps: queue.rows.filter((q) => q.order_id === o.id).sort((a, b) => a.step_no - b.step_no), cust: custody.rows.filter((c) => c.order_id === o.id),
      art: artStat.rows.find((a) => a.order_id === o.id), versions: artVer.rows.filter((v) => v.order_ref === ref), packs: packs.rows.filter((p) => p.order_ref === ref), tp: tpo.rows.find((t) => t.order_id === o.id),
      moves: moves.rows.filter((m) => (m.order_refs ?? []).includes(ref)), pos: pos.rows.filter((p) => (p.source_orders ?? []).includes(ref)), sel: sel.rows.find((s) => s.order_id === o.id), bins: bins.rows.filter((b) => (b.order_refs ?? []).includes(ref)),
      ex: ex.rows.filter((e) => e.order_refs.includes(ref)), acc: acc.rows.find((a) => a.order_id === o.id) };
  }, [o, lines.rows, decisions.rows, queue.rows, custody.rows, artStat.rows, artVer.rows, packs.rows, tpo.rows, moves.rows, pos.rows, sel.rows, bins.rows, ex.rows, acc.rows]);

  async function savePin() {
    if (!pin || !o) return; setPinBusy(true); setPinErr(null);
    const r = await exceptionActionTo('production', 'pin', { order_id: o.id, method: pin.method_code, rank: Number(pinRank), reason: pinWhy });
    setPinBusy(false);
    if (r.ok === false) { setPinErr(String(r.error)); return; }
    toast.push({ tone: 'good', title: 'Override saved', body: 'Re-plan production to apply it. Your reason is in the audit trail.' }); setPin(null); setPinWhy('');
  }

  const at = list.indexOf(orderRef), prev = at > 0 ? list[at - 1] : undefined, next = at >= 0 ? list[at + 1] : undefined;
  const bar = <div className="row wrap"><Button icon="chevL" onClick={onClose}>Back to orders</Button><span className="grow" />{list.length > 1 && at >= 0 && <><Button disabled={!prev} onClick={() => prev && onGo(prev)}>Previous</Button><Button disabled={!next} onClick={() => next && onGo(next)}>Next order</Button></>}</div>;
  if (!o || !d) return <section className="stack" style={{ gap: 16 }} data-testid="order-page" aria-label={`Order ${orderRef}`}>{bar}{orders.loading ? <div className="stack" role="status" aria-label="Loading"><Skeleton h={250} r={14} /><Skeleton h={76} r={14} /><Skeleton h={260} r={14} /></div> : orders.error ? <ErrorState message={orders.error} onRetry={() => void orders.refresh()} /> : <EmptyState icon="search" title="Order not found">It may be dispatched, cancelled or not synced yet.</EmptyState>}</section>;
  const ss = stockStatus(o), row = board.rows[0], main = row.garments[0], penCase = penCaseFor(pen.rows, o.id), section: Section = picked ?? row.next.at, dq = dispatchRows.rows.find((x) => x.order_id === o.id), third = row.facts.scope === 'third_party';
  const newChanges = chg.rows.filter((c) => c.order_id === o.id && c.status === 'new').length, methods = o.decoration_methods.map((m) => METHOD_LABEL[m] ?? m).join(', ') || 'None';
  const why = penCase ? 'An order in the holding pen is left out of planning until it is put right.' : ['on_hold', 'blocked'].includes(o.order_status) ? 'Nothing else moves while the order is stopped.' : row.next.act === 'shelf' ? 'DecoNetwork already had this in stock, so Flow did not buy it. A look now saves finding out at the machine. It can still be made without an answer.' : row.next.bucket === 'you' ? `Stock, artwork and logo prep can all happen at once. "${row.next.title}" is the first one waiting for a person, so it comes first.` : row.next.bucket === 'go' ? (row.next.others > 0 && row.next.at === 'make' ? 'It can go now. Its artwork has not been approved yet, but that does not stop it.' : 'Everything before this step is finished, so it can go now.') : row.next.others > 0 ? 'This is already under way. Other steps still need someone: they are marked in orange.' : 'Everything you can do is done. It is waiting on someone else.';
  const go = (s: Section) => setPicked(s), more = (s: Section, label: string, n = 0) => <Button aria-pressed={section === s} onClick={() => go(s)}>{label}{n > 0 ? ` (${n})` : ''}</Button>;

  return (
    <section className="stack" style={{ gap: 16 }} data-testid="order-page" aria-label={`Order ${o.order_ref}`}>
      {bar}
      <div className="panel ord-hero">
        <div className="cat-stage" aria-hidden="true"><GarmentLogo garment={main} logo={row.logo} height={226} /></div>
        <div>
          <div><span className="row wrap" style={{ gap: 10 }}><span className="mono muted">{o.order_ref}</span><StatusCell s={o.order_status} />{o.is_overdue && <Status tone="critical">Overdue</Status>}{o.is_vip && <Status tone="info" plain>VIP</Status>}</span><h1>{o.customer_name ?? 'No customer'}</h1><b className={o.is_overdue ? 'bad' : ''}>{dueWords(o)}</b>{o.customer_po && <span className="muted"> · Their PO {o.customer_po}</span>}</div>
          <div className="ord-nums"><div><span>Items</span><b>{o.total_units.toLocaleString('en-GB')}</b></div><div><span>Value</span><b>{money(o.order_value)}</b></div><div><span>Decoration</span><b>{methods}</b></div><div><span>Route</span><b>{third ? 'Third-party' : 'In-house'}</b></div><div><span>Products</span><b>{row.garments.length}</b></div></div>
          {board.loading ? <Skeleton h={74} r={10} /> : <div className={'ord-next ' + row.next.bucket} role="status" data-testid="order-next"><div className="grow"><span className={'ord-say ' + row.next.bucket}>{row.next.title}</span><span className="muted">{row.next.sub}</span></div>
            {act.opensOrder(row.next.act) ? (row.next.act === 'shelf' ? <ShelfButtons orderId={o.id} orderRef={o.order_ref} /> : row.next.act === 'release' ? <ReleaseToProduction orderId={o.id} orderRef={o.order_ref} status={o.order_status} /> : o.order_status === 'on_hold' ? <Button variant="primary" onClick={() => go('changes')}>See the controls</Button> : null) : <Button variant={row.next.bucket === 'wait' ? '' : 'primary'} onClick={() => act.run(row, row.next.act)}>{act.label(row.next.act)}</Button>}</div>}
        </div>
      </div>
      <ShelfNote orderId={o.id} orderRef={o.order_ref} />
      {penCase && <div className="callout" role="status"><b>In the holding pen.</b> This order is left out of planning and cannot be dispatched or completed until it is put right: {sortedDefects(penCase).map((x) => defectLabel(x.code)).join(', ')}. <a href={href('pen/' + penCase.case_key)}>See why and how to fix it</a>{needsPo(penCase) && <div style={{ marginTop: 10 }}><MissingPo key={o.id} orderId={o.id} orderRef={o.order_ref} /></div>}</div>}
      <div className="ord-steps" role="tablist" aria-label="Order steps">{row.steps.map((s, i) => <button key={s.id} role="tab" aria-selected={section === s.id} className={`ord-step ord-${s.state}`} onClick={() => go(s.id)}><i aria-hidden="true" /><b>{STEPS[i].label}</b><span>{s.title}</span><span className="sr-only">{STATE_WORDS[s.state]}</span></button>)}</div>
      <div className="ord-two">
        <div><Panel title={SECTION_TITLE[section]}>
          {section === 'stock' && <div className="stack" style={{ gap: 14 }}>
            {row.garments.length === 0 ? <EmptyState title="No lines" /> : row.garments.map((g) => <div key={g.key} className="ord-item"><span className="cat-stage"><GarmentLogo garment={g} height={56} /></span><div className="grow"><b>{g.name}</b><div className="muted">{[g.colour, `${g.qty} item${g.qty === 1 ? '' : 's'}`].filter(Boolean).join(', ')}</div></div>
              <div className="ord-sizes">{g.sizes.map((s) => <a key={s.size} className={'ord-size ' + s.state} href={href('stock/' + encodeURIComponent(s.sku ?? ''))} title={SIZE_WORDS[s.state]} aria-label={`${s.qty} of ${s.size}, ${SIZE_WORDS[s.state]}`}><b>{s.qty}</b><span>{s.size}</span></a>)}</div></div>)}
            {row.garments.length > 0 && <p className="dim">Green is here, blue is on its way and orange still has to be ordered. Click a size to see its stock.</p>}
            {row.garments.length > 0 && <details><summary>Every line, with its code and numbers</summary><div style={{ overflow: 'auto', marginTop: 8 }}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}><thead><tr className="dim" style={{ textAlign: 'left' }}>{['SKU', 'Product', 'Colour', 'Size', 'Needed', 'Produced', 'On hand', 'Incoming', 'Short'].map((h) => <th key={h} style={{ padding: '6px 8px' }}>{h}</th>)}</tr></thead>
          <tbody>{d.lines.map((l) => <tr key={l.id} style={{ borderTop: '1px solid var(--border)' }}><td className="mono" style={{ padding: '6px 8px' }}><a href={href('stock/' + encodeURIComponent(l.sku ?? ''))}>{l.sku}</a></td><td style={{ padding: '6px 8px' }}>{l.product_name}</td><td style={{ padding: '6px 8px' }}>{l.colour}</td><td style={{ padding: '6px 8px' }}>{l.size}</td><td className="num" style={{ padding: '6px 8px' }}>{l.qty_required}</td><td className="num" style={{ padding: '6px 8px' }}>{l.qty_produced}</td><td className="num" style={{ padding: '6px 8px' }}>{l.qty_allocated_on_hand}</td><td className="num" style={{ padding: '6px 8px' }}>{l.qty_allocated_incoming}</td><td className={`num ${l.qty_shortage ? 'bad' : 'dim'}`} style={{ padding: '6px 8px' }}>{l.qty_shortage}</td></tr>)}</tbody></table></div></details>}
            <div className="row"><p className="muted grow">Compare suppliers and production routes for this order, with what-if costs.</p>{canAct && <Button variant="primary" icon="purchasing" onClick={() => setCompare(true)}>Compare options</Button>}</div>
        {d.sel && <div className="callout soft"><b className="callout-h">Saved recommendation ({d.sel.status})</b><span className="muted">{d.sel.explanation}</span></div>}
        <h3>Purchase orders buying stock for this order</h3>
        {d.pos.length === 0 ? <p className="dim">No ATAM_FLOW PO is linked to this order.</p> : d.pos.map((p) => <div key={p.po_id} className="row" style={{ justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)' }}><a className="mono" href={href('purchasing/' + p.po_id)}>{p.po_ref}</a><span className="muted">{p.supplier}</span><Status tone={p.is_late ? 'critical' : 'info'}>{p.po_status ? PO_STATUS_LABEL[p.po_status] : p.delivery_status}</Status><span className="num dim">{p.units_outstanding} outstanding · due {shortDate(p.expected_date)}</span></div>)}
            <h3>Where the garments are</h3>
        {d.cust.length === 0 ? <p className="dim">No custody record yet: nothing has left the warehouse for this order.</p> : <div className="stack">{Object.entries(d.cust.reduce<Record<string, number>>((m, c) => { m[c.location_state] = (m[c.location_state] ?? 0) + c.qty; return m; }, {})).map(([s, q]) => <div key={s} className="row" style={{ justifyContent: 'space-between' }}><span>{CUSTODY_LABEL[s] ?? s}</span><b className="num">{q}</b></div>)}</div>}
          </div>}
          {section === 'artwork' && <div className="stack">
        {d.art && <div className="row wrap"><Status tone={d.art.blocking_issues === 0 ? 'good' : 'high'}>{d.art.blocking_issues === 0 ? 'Ready' : `${d.art.blocking_issues} issue(s)`}</Status>{d.art.issue_types && <span className="muted">{d.art.issue_types.replace(/_/g, ' ')}</span>}<span className="dim">{d.art.approved}/{d.art.areas} areas approved</span></div>}
        {d.versions.length === 0 ? <EmptyState icon="artwork" title="No artwork recorded">Artwork is pulled from DecoNetwork once the artwork fetch is connected, or can be uploaded by hand.</EmptyState> : (() => {
          // one row per distinct file: the same stored file on several garments is shown once, with how many garments it covers
          const rows: { v: (typeof d.versions)[number]; n: number }[] = []; const seen = new Map<string, number>();
          for (const v of d.versions) { const f = artFiles.rows.find((x) => x.id === v.id); const key = f?.content_hash ? [v.area, v.version, v.is_current, v.process, f.content_hash].join('|') : v.id; const at = seen.get(key); if (at != null) rows[at].n += 1; else { seen.set(key, rows.length); rows.push({ v, n: 1 }); } }
          return rows.map(({ v, n }) => { const f = artFiles.rows.find((x) => x.id === v.id); const g = designs.find((x) => f?.storage_path && x.paths.includes(f.storage_path)); return <div key={v.id} className="row" style={{ justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)' }}><span className="row" style={{ gap: 10 }}><ArtThumb path={f?.storage_path} label={`${v.area} preview`} /><span><b>{v.area}</b> <span className="dim">v{v.version}{v.is_current ? '' : ' (old)'} · {v.process ?? '—'} · {v.file_format ?? '—'}{v.stitch_count ? ` · ${v.stitch_count.toLocaleString('en-GB')} stitches` : ''}{n > 1 ? ` · same file on ${n} garments` : ''}</span></span></span><span className="row">{f?.storage_path && <Button size="sm" onClick={() => void dlDesign(f.storage_path as string, g?.fromSheet ? g.name : fileNameOf(f.storage_path))}>Download</Button>}<Status tone={v.approval_status === 'approved' ? 'good' : 'medium'}>{v.approval_status}</Status><Status plain>{v.storage_status.replace('_', ' ')}</Status></span></div>; });
        })()}
        {dlErr && <div className="callout" role="alert">{dlErr}</div>}
        {designs.length > 0 && <div className="row wrap" style={{ justifyContent: 'space-between' }}><span className="dim">{packSrc.length} stored file{packSrc.length === 1 ? '' : 's'}, {designs.length} different design{designs.length === 1 ? '' : 's'}. A decorator gets one file for each.</span><Button onClick={() => void dlZip()}>Download all as a tidy zip</Button></div>}
        <h3>Job packs</h3>{d.packs.length === 0 ? <p className="dim">No job pack built yet.</p> : d.packs.map((p) => <div key={p.id} className="row" style={{ justifyContent: 'space-between' }}><span className="mono">{p.pack_ref} v{p.version} · {p.producer_name}</span><span className="row"><Status tone={p.status === 'ready' || p.status === 'sent' ? 'good' : 'high'}>{p.status}</Status>{p.is_stale && <Status tone="critical" plain>stale</Status>}</span></div>)}
        <p className="dim">To upload, replace, approve or send proofs, use <a href={href('artwork/' + o.order_ref.replace('#', ''))}>Designs</a>.</p>
      </div>}
          {section === 'prep' && <div className="stack">{(() => { const pp = preprodFor(prepRows.rows, o.id), di = itemsFor(dtfRows.rows, o.id);
          return pp ? <div className="callout soft stack" style={{ gap: 8 }} aria-label="Pre-production"><b className="callout-h">Pre-production</b>
            <div className="row wrap" style={{ gap: 6 }}><LightPill kind="prints" light={pp.prints} /><LightPill kind="embroidery" light={pp.embroidery} /><LightPill kind="stock" light={pp.stock} /></div>
            {(['prints', 'embroidery', 'stock'] as const).filter((k) => pp[k] !== 'none').map((k) => <span key={k} className="dim">{lightDetail(k, pp)}</span>)}
            <div className="row wrap"><EmbroideryCheck row={pp} role={role} /></div>
            {di.length > 0 && <div className="stack" style={{ gap: 4 }}><span className="fact-l">DTF prints for this order</span>{di.map((i) => <div key={i.id} className="row wrap" style={{ gap: 10 }}>
              <span style={{ width: 32, height: 32, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>{i.thumbnail_url ? <img src={i.thumbnail_url} alt="" loading="lazy" style={{ maxWidth: 32, maxHeight: 32 }} /> : <span className="dim" aria-hidden>–</span>}</span>
              <b>{i.area}</b><span className="dim">{i.product_name ?? ''}</span><span className="num">{i.qty} garment{i.qty === 1 ? '' : 's'}</span><Status tone={LIGHT_TONE[STATUS_LIGHT[i.status]]}>{dtfStatusWords(i.status)}</Status><span className="dim">{fileWords(i)}</span>{i.batch_ref && <span className="dim">On {i.batch_ref}</span>}{!hasFile(i) && <a href={href('artwork/' + o.order_ref.replace('#', ''))}>Add the file</a>}</div>)}</div>}
            <span className="dim">Read-only for now. <a href={href('preprod/list')}>See every order</a></span></div> : null; })()}{!preprodFor(prepRows.rows, o.id) && <EmptyState title="Nothing to prepare">Flow has no prints or embroidery recorded for this order.</EmptyState>}{o.decoration_methods.includes('embroidery') && <div className="row wrap" style={{ justifyContent: 'space-between' }}><span className="dim">New logos, swatches and sign-off are on the Embroidery page.</span><Button onClick={() => act.run(row, 'logo')}>Open Embroidery</Button></div>}</div>}
          {section === 'make' && <div className="stack">
            {o && scopeRows.rows.find((x) => x.order_id === o.id)?.scope === 'unclassified' && <div className="callout soft" role="status" data-testid="unclassified-note"><b>Nothing says whether this order is third party, so Flow treats it as an in-house order.</b> A third-party order is marked by DecoNetwork's Priority Order flag, which Flow reads every hour, or by a person here. This order has neither. To make it third party, set the Priority Order flag in DecoNetwork and wait up to an hour, or {senior ? <Button size="sm" onClick={() => setTpOpen(true)}>Make it third-party here</Button> : 'ask a manager or admin to make it third-party here'}.</div>}
            <OrderDecorator orderId={o.id} />
            {(third || d.tp || d.moves.length > 0) && <div className="stack">
        {d.tp ? <Facts items={[['Producer', d.tp.producer_name], ['Stage', d.tp.tp_status ? TP_STATUS_LABEL[d.tp.tp_status] ?? d.tp.tp_status : '—'], ['Movement', d.tp.movement_code], ['Expected return', shortDate(d.tp.expected_return_date)], ['Return overdue', d.tp.is_return_overdue ? 'Yes' : 'No'], ['At risk of missing due date', d.tp.at_risk_of_missing_due_date ? 'Yes' : 'No']]} /> : <EmptyState icon="producers" title="Not with a producer">This order is produced in-house or has not been routed yet.</EmptyState>}
        {d.moves.map((m) => <div key={m.movement_id} className="row wrap" style={{ justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--border)' }}><span><b className="mono">{m.movement_code}</b> <span className="dim">{m.producer_name} · {m.units_sent} sent · {m.units_received_good} back</span></span><span className="row"><Status tone={m.is_overdue ? 'critical' : 'info'}>{TP_STATUS_LABEL[m.status] ?? m.status}</Status>{m.is_overdue && <span className="bad num">{m.days_overdue}d overdue</span>}</span></div>)}
      </div>}
            {(!third || d.steps.length > 0) && <div className="stack">
        {d.steps.length === 0 ? <EmptyState icon="production" title="Not scheduled">{o.order_status === 'awaiting_stock' ? 'It joins the schedule once its stock is secured.' : 'Re-plan production to include it.'}</EmptyState> : d.steps.map((s) => (
          <Panel key={s.step_id} title={`${METHOD_LABEL[s.method_code] ?? s.method_code} · step ${s.step_no}`} actions={<><Status tone={s.is_late ? 'critical' : s.status === 'blocked' ? 'high' : 'info'}>{s.is_late ? 'Predicted late' : s.status}</Status>{s.is_bottleneck && <Status tone="high" plain>Bottleneck</Status>}</>}>
            <div className="stack"><Facts items={[['Machine', `${s.machine_code ?? 'Unassigned'}${s.machine_chosen ? ' (chosen by you)' : ''}`], ['Operator', s.operator_name ?? 'Nobody assigned'], ['Units', s.units], ['Planned start', s.planned_start ? dateTime(s.planned_start) : '—'], ['Planned end', s.planned_end ? dateTime(s.planned_end) : '—'], ['Batch', s.batch_code], ['Estimated time', s.est_minutes ? `${Math.round(s.est_minutes)} min + ${Math.round(s.setup_minutes ?? 0)} setup` : '—']]} />
              <div className="callout soft"><b className="callout-h">System recommendation: position #{s.recommended_position ?? '–'}{s.is_overridden ? ` · currently pinned at #${s.sequence_position}` : ''}</b><span className="muted">{s.reason ?? s.blocked_reason}</span><div style={{ marginTop: 6 }}><ScoreBars parts={s.score_breakdown} /></div></div>
              {canAct && <div className="row"><Button size="sm" onClick={() => setAssign(s)}>Assign operator / machine…</Button><Button size="sm" onClick={() => { setPin(s); setPinRank(String(s.sequence_position ?? 1)); }}>Override position…</Button>{s.is_overridden && <Tag>Manual override active</Tag>}</div>}</div>
          </Panel>))}
      </div>}
          </div>}
          {section === 'send' && <div className="stack">
            {dq ? <><div className="row wrap"><Status tone={STAGE_TONE[dq.stage]}>{STAGE_LABEL[dq.stage]}</Status>{dq.blockers.map((b) => <span key={b} className="muted">{b}</span>)}</div>
              <Facts items={[['Goes to', dq.ship_to ? <span key="a">{addressLines(dq.ship_to).map((l) => <span key={l} style={{ display: 'block' }}>{l}</span>)}</span> : 'No address in Flow'], ['How', dq.is_collection ? 'Customer collects' : dq.shipping_method], ['Parcels', dq.parcels || 'None packed yet'], ['Courier', dq.carrier], ['Tracking', dq.tracking]]} /></>
              : <><Facts items={[['How', o.shipping_method], ['Shipped', o.shipped_at ? shortDate(o.shipped_at) : 'Not yet']]} /><p className="dim">The address, parcels and tracking show here once the order is on Pack and send.</p></>}
            <h3>Where it is in the warehouse</h3>
            {d.bins.length === 0 ? <EmptyState icon="warehouse" title="Not in a bin">{bins.rows.length === 0 ? 'No bins have been set up yet.' : 'This order has no bin assigned.'}</EmptyState> : <div className="stack">{d.bins.map((b) => <div key={b.bin_id} className="row" style={{ justifyContent: 'space-between' }}><a className="mono" href={href('warehouse/' + b.bin_code)}>{b.bin_code}</a><span className="muted">{b.zone_name ?? b.zone_code}</span><Status>{b.status}</Status><span className="num dim">{b.units_in_bin} units</span></div>)}</div>}
            <div className="row wrap" style={{ justifyContent: 'space-between' }}><span className="dim">Pack and print labels on Pack and send. Marking an order shipped is still done in DecoNetwork.</span><Button onClick={() => navigate('dispatch/' + o.order_ref.replace('#', ''))}>Open Dispatch</Button></div>
          </div>}
          {section === 'details' && <div className="stack" style={{ gap: 14 }}>
            <Facts items={[['Due / dispatch', <DueCell key="d" days={o.days_to_due} date={o.due_date} />], ['Priority', `${PRIORITY[o.priority]?.label}${o.is_vip ? ' · VIP' : ''}`], ['Units', <Num key="u" v={o.total_units} />], ['Value', money(o.order_value)], ['Margin over stock cost', (() => { const pr = profitRows.rows.find((x) => x.order_id === o.id); const d = marginDetail(pr); return <span key="m" title={d ?? undefined}><Status tone={marginTone(pr)} plain>{marginWords(pr)}</Status>{d && <span className="dim" style={{ display: 'block', fontSize: 12 }}>{d}</span>}</span>; })()], ['Methods', o.decoration_methods.map((m) => METHOD_LABEL[m] ?? m).join(', ') || 'None recorded'],
          ['Stock', <Status key="s" tone={ss.tone}>{ss.label}</Status>], ['Shipping', o.shipping_method], ['Ordered', shortDate(o.order_date)], ['Last updated', dateTime(o.updated_at)], ['Status reason', o.status_reason], ['Notes', o.production_notes]]} />
            {d.acc && <div className="callout soft"><b className="callout-h">Owner · location · next action</b><div className="row wrap" style={{ gap: 18 }}><span><span className="fact-l">Owner</span><br />{d.acc.owner}</span><span><span className="fact-l">Where it is</span><br />{d.acc.location ?? <span className="warn">Unknown</span>}</span><span><span className="fact-l">Next action</span><br />{d.acc.next_action ?? <span className="warn">Unknown: needs a decision</span>}</span></div></div>}
            {(() => { const ot = tagsFor(orderTagRows.rows, o.id), rd = decisionFor(ruleRows.rows, o.id); const showRule = !!rd && rd.outcome !== 'no_rule_matched';
          return ot.length > 0 || showRule ? <div className="callout soft stack" style={{ gap: 6 }} aria-label="Tags and rules"><b className="callout-h">Tags and rules</b>
            {ot.length > 0 && <div className="row wrap" style={{ gap: 6 }}>{ot.map((t) => <Status key={t.tag_code} tone="info">{tagText(t)}</Status>)}</div>}
            {showRule && rd && <div className="row wrap" style={{ gap: 8 }}><Status tone={outcomeTone(rd.outcome)}>{outcomeLabel(rd.outcome)}</Status><span>{rd.rule_name}: {scopeLabel(rd.would_scope)}{rd.would_producer_name ? ` · ${rd.would_producer_name}` : ''}</span></div>}
            {showRule && rd?.detail && <span className="dim">{rd.detail}</span>}
            <span className="dim">Shadow mode: this only shows what would happen. <a href={href('rules')}>See all order rules</a></span></div> : null; })()}
          </div>}
          {section === 'why' && <Panel title="Why the system says this" icon="info">
          <div className="stack">
            <div><h3>Stock allocation</h3>{d.dec ? <><div className="row" style={{ margin: '6px 0' }}><Status tone={d.dec.decision === 'allocate' ? 'good' : d.dec.decision === 'blocked' ? 'critical' : 'medium'}>{d.dec.decision}</Status>{d.dec.score != null && <span className="dim num">score {d.dec.score}</span>}</div><p className="muted">{d.dec.reason}</p><div style={{ marginTop: 8 }}><ScoreBars parts={d.dec.score_breakdown} /></div></> : <p className="dim">The allocation engine has not looked at this order (it is not waiting for stock).</p>}</div>
            <div><h3>Production sequence</h3>{d.steps.length === 0 ? <p className="dim">Not scheduled.</p> : d.steps.map((s) => <div key={s.step_id} className="callout soft" style={{ marginBottom: 6 }}><b className="callout-h">{METHOD_LABEL[s.method_code] ?? s.method_code}: position #{s.sequence_position ?? '–'}{s.is_overridden && s.recommended_position != null ? ` (system recommends #${s.recommended_position})` : ''}</b><span className="muted">{s.reason ?? s.blocked_reason ?? 'No reason recorded.'}</span><div style={{ marginTop: 6 }}><ScoreBars parts={s.score_breakdown} /></div></div>)}</div>
            <div><h3>Supplier & producer</h3>{d.sel ? <><p className="muted">{d.sel.explanation}</p><p className="dim num">{d.sel.supplier_plan} + {d.sel.route_name} · {money(d.sel.total_cost, 2)} · margin {d.sel.margin_pct}%</p></> : <p className="dim">No supplier/producer comparison saved yet. Use Purchasing → Compare options.</p>}</div>
          </div>
        </Panel>}
          {section === 'issues' && d.ex.length === 0 ? <EmptyState icon="check" title="No open exceptions" /> : <div className="stack">{d.ex.map((e) => <div key={e.id} className="callout soft"><div className="row wrap"><Status tone={e.severity as 'critical'}>{e.severity}</Status><b>{e.type_label}</b><a href={href('exceptions/' + e.exc_ref)}>{e.exc_ref}</a><span className={e.is_overdue ? 'bad' : 'dim'}>{deadlineText(e.response_deadline, e.is_overdue)}</span></div><p className="muted">{e.description}</p>{e.recommended_action && <p className="dim">→ {e.recommended_action}</p>}{e.financial_impact != null && <p className="dim num">{gbp(e.financial_impact)} at stake</p>}</div>)}</div>}
          {section === 'changes' && <OrderChangesPanel orderId={o.id} orderRef={o.order_ref} status={o.order_status} priority={o.priority} />}
          {section === 'history' && hist.loading ? <div className="stack"><Skeleton h={16} /><Skeleton h={16} w="80%" /><Skeleton h={16} w="60%" /></div> : hist.rows.length === 0 ? <EmptyState icon="clock" title="No history recorded yet" /> :
        <ul className="timeline">{hist.rows.map((h, i) => <li key={i} className={'k-' + h.kind}><b style={{ textTransform: 'capitalize' }}>{h.title}</b><span className="dim"> · {h.actor ?? 'system'} · {dateTime(h.at)}</span>{h.detail && <div className="muted">{h.detail}</div>}</li>)}</ul>}
        </Panel></div>
        <div>
          <Panel title="Why Flow says this"><div className="stack"><p>{why}</p>{(() => { const st = row.facts.shelf === 'missing' ? null : whyStuck(o, d.lines, poLineRows.rows, pos.rows); return st ? <div className="callout" role="status" data-testid="why-stuck"><b className="callout-h">{st.title}</b><ul style={{ margin: '6px 0', paddingLeft: 18 }}>{st.points.map((x) => <li key={x}>{x}</li>)}</ul>{st.next && <span className="muted">Next: {st.next}</span>}</div> : null; })()}<div><Button size="sm" onClick={() => go('why')}>How Flow worked this out</Button></div></div></Panel>
          <DelayMessage key={o.id} o={o} />
          {d.ex.length > 0 && <Panel title={`${d.ex.length} open issue${d.ex.length === 1 ? '' : 's'}`}><div className="stack">{d.ex.slice(0, 3).map((e) => <div key={e.id}><a href={href('exceptions/' + e.exc_ref)}>{e.exc_ref}</a> {e.type_label}</div>)}<div><Button size="sm" onClick={() => go('issues')}>Open the issue list</Button></div></div></Panel>}
          <Panel title="What has happened"><div className="stack">{hist.loading ? <Skeleton h={40} /> : hist.rows.length === 0 ? <span className="dim">No history recorded yet.</span> : hist.rows.slice(0, 3).map((h, i) => <div key={i}><b style={{ textTransform: 'capitalize' }}>{h.title}</b><div className="dim">{h.actor ?? 'system'} · {dateTime(h.at)}</div></div>)}<div><Button size="sm" onClick={() => go('history')}>Full history</Button></div></div></Panel>
          <Panel title="More"><div className="ord-more">
            {more('details', 'Order details')}{more('changes', 'Changes and control', newChanges)}
            <WorksheetButton order={o} />
            {row.next.act !== 'release' && row.facts.shelf !== 'missing' && <ReleaseToProduction orderId={o.id} orderRef={o.order_ref} status={o.order_status} />}
            <Button icon="artwork" onClick={() => navigate('artwork/' + o.order_ref.replace('#', ''))} title="Opens this order in Designs, where files are uploaded, approved and made into a job pack">Add artwork</Button>
            <Button icon="producers" disabled={!canAct} title={canAct ? 'Opens a new consignment with this order\'s lines ready to pick' : 'Your role cannot create consignments'} onClick={() => act.run(row, 'send')}>Send to a decorator</Button>
            <Button icon="labels" disabled={!canAct} title={canAct ? '' : 'Your role cannot generate labels'} onClick={() => window.dispatchEvent(new CustomEvent('atamflow:generate-labels', { detail: { type: 'order', refs: [o.order_ref] } }))}>Print labels</Button>
          </div></Panel>
        </div>
      </div>
      {assign && <AssignDialog step={assign} onClose={() => { setAssign(null); void refreshAll(); }} />}
      <SelectionCompare open={compare} onClose={() => setCompare(false)} orderId={o.id} orderRef={o.order_ref} />
      {tpOpen && <MakeThirdPartyDialog rows={[{ id: o.id, ref: o.order_ref, scope: 'unclassified' }]} onClose={() => setTpOpen(false)} />}
      <Modal open={!!pin} onClose={() => setPin(null)} title="Override production position">
        {pin && <div className="stack"><div className="callout soft"><b className="callout-h">System recommendation: position #{pin.recommended_position ?? '–'}</b><span className="muted">{pin.reason}</span></div>
          <Field label="Pin this job to position"><input className="input" inputMode="numeric" value={pinRank} onChange={(e) => setPinRank(e.target.value)} /></Field>
          <Field label="Why are you overriding the recommendation? (required)"><textarea className="textarea" rows={3} value={pinWhy} onChange={(e) => setPinWhy(e.target.value)} /></Field>
          {pinErr && <div className="callout" role="alert" style={{ borderColor: 'rgba(255,107,107,.5)', background: 'var(--critical-soft)' }}>{pinErr}</div>}
          <p className="dim">The override is marked on the schedule, the recommendation stays visible, and your name and reason go in the audit trail.</p>
          <div className="row"><Button variant="primary" disabled={!pinWhy.trim() || pinBusy} onClick={() => void savePin()}>{pinBusy ? 'Saving…' : 'Save override'}</Button><Button variant="ghost" onClick={() => setPin(null)}>Cancel</Button></div></div>}
      </Modal>
    </section>
  );
}
