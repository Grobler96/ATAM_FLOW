import { useMemo } from 'react';
import { useView } from '../../data/store';
import { useCtx } from '../../data/context';
import { navigate } from '../../router';
import type { ArtworkStatusRow, BuyLineRow, OrderLineRow, OrderRow, PoRow, TpOrderRow } from '../../data/types';
import type { BuyingRow } from '../../lib/buying';
import type { PreprodRow } from '../../lib/preproduction';
import type { OrderScopeRow } from '../../lib/scope';
import type { ArtworkFileRow } from '../../lib/proofs';
import type { PenRow } from '../../lib/pen';
import type { QueueRow } from '../../lib/dispatch';
import { embLight, type EmbAreaRow } from '../../lib/embroidery';
import { extOf } from '../../lib/artworkFiles';
import type { ShelfRow } from '../ShelfCheck';
import { ACT_LABEL, garmentsOf, nextFor, stepsFor, type Act, type Garments, type Next, type OrderFacts, type Step } from '../../lib/orderBoard';

export interface Logo { path: string; area: string }
export interface BoardRow { o: OrderRow; facts: OrderFacts; steps: Step[]; next: Next; garments: Garments[]; logo: Logo | null; penKey: string | null; head: string; due_date: string | null }

const CAN_DRAW = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'dst'];
const byOrder = <T,>(rows: readonly T[], id: (r: T) => string | null | undefined) => { const m = new Map<string, T[]>(); for (const r of rows) { const k = id(r); if (!k) continue; const a = m.get(k); if (a) a.push(r); else m.set(k, [r]); } return m; };
// The logo to show on the garment: one we can draw, on the front if there is one.
const rank = (area: string) => (/chest/i.test(area) ? 0 : /front/i.test(area) ? 1 : /back/i.test(area) ? 2 : 3);

export function useBoard(orders: readonly OrderRow[]): { rows: BoardRow[]; loading: boolean } {
  const lines = useView<OrderLineRow>('ui_order_lines'), buy = useView<BuyLineRow>('ui_order_buy_lines'), buying = useView<BuyingRow>('ui_order_buying'), pos = useView<PoRow>('ui_purchase_orders'), art = useView<ArtworkStatusRow>('ui_artwork_status');
  const files = useView<ArtworkFileRow>('ui_artwork_files'), prep = useView<PreprodRow>('ui_preproduction'), emb = useView<EmbAreaRow>('ui_emb_areas'), tpo = useView<TpOrderRow>('ui_tp_orders'), scope = useView<OrderScopeRow>('ui_order_scope'), pen = useView<PenRow>('ui_pen'), send = useView<QueueRow>('ui_dispatch_queue'), shelf = useView<ShelfRow>('ui_shelf_check');
  const rows = useMemo(() => {
    const L = byOrder(lines.rows, (r) => r.order_id), N = byOrder(buy.rows.filter((r) => !r.supplier_id), (r) => r.order_id), B = byOrder(buying.rows, (r) => r.order_id), A = byOrder(art.rows, (r) => r.order_id), P = byOrder(prep.rows, (r) => r.order_id);
    const E = byOrder(emb.rows, (r) => r.order_id), T = byOrder(tpo.rows.filter((r) => r.tp_status), (r) => r.order_id), S = byOrder(scope.rows, (r) => r.order_id), X = byOrder(pen.rows, (r) => r.order_id), Q = byOrder(send.rows, (r) => r.order_id), H = byOrder(shelf.rows, (r) => r.order_id);
    const F = byOrder(files.rows.filter((r) => r.is_current && r.storage_path && CAN_DRAW.includes(extOf(r.storage_path))), (r) => r.order_id), D = new Map<string, PoRow>();
    for (const p of pos.rows) { if (!(p.units_outstanding > 0) || ['cancelled', 'closed'].includes(p.po_status ?? '')) continue; for (const ref of p.source_orders ?? []) { const had = D.get(ref); if (!had || (p.expected_date ?? '9') < (had.expected_date ?? '9')) D.set(ref, p); } }
    return orders.map<BoardRow>((o) => {
      const areas = E.get(o.id) ?? [], po = D.get(o.order_ref), tp = T.get(o.id)?.[0] ?? null, penRow = X.get(o.id)?.[0];
      const facts: OrderFacts = { scope: S.get(o.id)?.[0]?.scope ?? 'unclassified', buying: B.get(o.id)?.[0], noSupplier: new Set((N.get(o.id) ?? []).map((l) => l.sku)).size, po: po ? { expected: po.expected_date, late: po.is_late } : null, art: A.get(o.id)?.[0], prep: P.get(o.id)?.[0] ?? null,
        logosToReview: areas.filter((a) => embLight(a.area_status) === 'red').length, swatchesOut: areas.filter((a) => embLight(a.area_status) === 'amber').length, tp, inPen: !!penRow, sending: Q.get(o.id)?.[0], shelf: H.get(o.id)?.[0]?.state };
      const steps = stepsFor(o, facts), file = [...(F.get(o.id) ?? [])].sort((a, b) => rank(a.area) - rank(b.area))[0];
      return { o, facts, steps, next: nextFor(o, facts, steps), garments: garmentsOf(L.get(o.id) ?? [], steps[0].state === 'done' || steps[0].act === 'shelf'), logo: file ? { path: file.storage_path as string, area: file.area } : null, penKey: penRow?.case_key ?? null, due_date: o.due_date,
        head: [o.order_ref, o.customer_name, o.customer_po, tp?.producer_name, ...o.decoration_methods].filter(Boolean).join(' ') };
    });
  }, [orders, lines.rows, buy.rows, buying.rows, pos.rows, art.rows, files.rows, prep.rows, emb.rows, tpo.rows, scope.rows, pen.rows, send.rows, shelf.rows]);
  // Until these are in, a card could say the wrong thing.
  return { rows, loading: lines.loading || buy.loading || buying.loading || art.loading || prep.loading || tpo.loading || scope.loading || pen.loading || send.loading || shelf.loading };
}

export const refOf = (o: Pick<OrderRow, 'order_ref'>) => o.order_ref.replace('#', '');
const say = (name: string, detail: unknown) => window.dispatchEvent(new CustomEvent('atamflow:' + name, { detail }));

// What the button on a card or on the order does: it opens the screen that already does that job. Someone who cannot do it gets the order instead.
export function useAct(open: (ref: string) => void) {
  const { canAct } = useCtx();
  const real = (act: Act): Act => (!canAct && ['po', 'send', 'qc'].includes(act) ? 'open' : act);
  function run(r: BoardRow, act: Act) {
    const third = r.facts.scope === 'third_party';
    switch (real(act)) {
      case 'match': return navigate('catalogue/match');
      case 'po': return say('create-po', [r.o.id]);
      case 'bookin': return navigate(third ? 'goods-in' : 'ih-goods-in');
      case 'artwork': return navigate('artwork/' + refOf(r.o));
      case 'logo': return navigate('embroidery/' + (third ? 'third_party' : r.facts.scope === 'in_house' ? 'in_house' : 'unclassified'));
      case 'prints': return navigate(third ? 'dtf-3pd' : 'dtf-prints');
      case 'production': return navigate('production');
      case 'send': return say('send-to-producer', { orders: [r.o.order_ref] });
      case 'movements': return navigate(r.facts.tp?.movement_code ? 'producers/movement/' + r.facts.tp.movement_code : 'producers');
      case 'qc': return say('record-qc', { orderId: r.o.id });
      case 'dispatch': case 'packed': return navigate('dispatch/' + refOf(r.o));
      case 'pen': return navigate('pen/' + r.penKey);
      default: return open(refOf(r.o));
    }
  }
  return { run, label: (act: Act) => ACT_LABEL[real(act)], opensOrder: (act: Act) => ['open', 'release', 'shelf'].includes(real(act)) };
}
