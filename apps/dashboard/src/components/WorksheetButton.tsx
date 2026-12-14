import { useMemo } from 'react';
import { Button } from '../ui/primitives';
import { useToast } from '../ui/overlay';
import { useView } from '../data/store';
import type { OrderLineRow, OrderRow } from '../data/types';
import type { QueueRow } from '../lib/dispatch';
import type { ArtworkFileRow } from '../lib/proofs';
import type { WorksheetDesignRow } from '../lib/worksheetDesigns';
import { buildWorksheet, printWorksheetLater } from '../lib/worksheet';
import { extOf } from '../lib/artworkFiles';
import { previewOf } from './ArtThumb';

// Prints the production worksheet for an order, laid out like the DecoNetwork production order. Read-only: it builds the sheet in the browser from what
// Flow already holds, so anyone who can see the order can print it. Nothing is sent or changed.
export function WorksheetButton({ order }: { order: OrderRow }) {
  const toast = useToast();
  const lines = useView<OrderLineRow>('ui_order_lines'), files = useView<ArtworkFileRow>('ui_artwork_files'), dispatch = useView<QueueRow>('ui_dispatch_queue'), sheetDesigns = useView<WorksheetDesignRow>('ui_worksheet_designs');
  const sheet = useMemo(() => buildWorksheet(order, dispatch.rows.find((d) => d.order_id === order.id) ?? null, lines.rows.filter((l) => l.order_id === order.id), files.rows.filter((f) => f.order_id === order.id), sheetDesigns.rows.filter((w) => w.order_id === order.id)), [order, lines.rows, files.rows, dispatch.rows, sheetDesigns.rows]);
  const loading = lines.loading || files.loading || dispatch.loading;
  const build = async () => {
    // a stored picture or .dst file with no preview from DecoNetwork is shown from the stored file itself (a short-lived link, or the stitches drawn here)
    const need = files.rows.filter((f) => f.order_id === order.id && f.is_current && !f.thumbnail_url && f.storage_path && ['png', 'jpg', 'jpeg', 'webp', 'gif', 'dst'].includes(extOf(f.storage_path)));
    const pics: Record<string, string> = {};
    await Promise.all(need.slice(0, 30).map(async (f) => { const u = await previewOf(f.storage_path!); if (u) pics[f.id] = u; }));
    return buildWorksheet(order, dispatch.rows.find((d) => d.order_id === order.id) ?? null, lines.rows.filter((l) => l.order_id === order.id), files.rows.filter((f) => f.order_id === order.id), sheetDesigns.rows.filter((w) => w.order_id === order.id), pics);
  };
  const go = (byLogo: boolean) => { if (!printWorksheetLater(build, byLogo)) toast.push({ tone: 'bad', title: 'The print window was blocked', body: 'Allow pop-ups for this site and try again.' }); };
  const off = loading || sheet.garments.length === 0;
  return <>
    <Button icon="labels" disabled={off} title={sheet.garments.length === 0 && !loading ? 'This order has no lines in Flow yet' : 'Prints the production worksheet: production order and dispatch date, each garment with its sizes and its designs. Nothing is sent or changed.'} onClick={() => go(false)}>Print worksheet</Button>
    <Button icon="labels" disabled={off} title={sheet.garments.length === 0 && !loading ? 'This order has no lines in Flow yet' : 'Prints the worksheet with each logo shown once (the same stored file), then the garments that carry it. Designs with no stored file stay on their garment.'} onClick={() => go(true)}>Print by logo</Button>
  </>;
}
