import { useMemo } from 'react';
import { useView } from '../../data/store';
import type { OrderRow } from '../../data/types';
import type { ArtworkFileRow } from '../../lib/proofs';
import type { EmbAreaRow } from '../../lib/embroidery';
import { readDesigns, type DesignAnswerRow } from '../../lib/designs';
import { useBoard } from '../orders/useBoard';
import { designsByOrder, laneOf, firstDesigns } from '../../lib/gettingReady';
import { useFocus } from '../../data/focus';

export function useDesigns() {
  const orders = useView<OrderRow>('ui_orders'), files = useView<ArtworkFileRow>('ui_artwork_files'), emb = useView<EmbAreaRow>('ui_emb_areas'), said = useView<DesignAnswerRow>('ui_design_answers');
  const open = useMemo(() => new Set(orders.rows.map((o) => o.id)), [orders.rows]);
  const designs = useMemo(() => readDesigns(files.rows, emb.rows, said.rows, open), [files.rows, emb.rows, said.rows, open]);
  return { designs, orders, files, areas: emb.rows, answers: said.rows, loading: orders.loading || files.loading || emb.loading || said.loading, error: files.error ?? orders.error ?? emb.error ?? said.error };
}
// Every open order with what it is waiting for, and the designs to check first.
export function useReady() {
  const d = useDesigns(), focus = useFocus(), live = useMemo(() => d.orders.rows.filter((o) => !focus.hideOrder(o.id)), [d.orders.rows, focus]), board = useBoard(live);
  return useMemo(() => {
    const by = designsByOrder(d.designs), rows = board.rows.map((r) => ({ ...r, lane: laneOf(r), designs: by.get(r.o.id) ?? [] })), first = firstDesigns(rows.filter((r) => r.lane === 'design'), by);
    return { ...d, rows, first, focus, hidden: d.orders.rows.length - live.length, loading: d.loading || board.loading };
  }, [d, board, focus, live]);
}
