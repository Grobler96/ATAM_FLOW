import { mmToCm, sheetPosition, swatchColour, threadLines, type WorksheetDesignRow } from '../lib/worksheetDesigns';

// What DecoNetwork's production sheet says about one design: its thread colours (embroidery) or its print colours (printing), and where it goes. Read-only.
export type SheetFactsData = Pick<WorksheetDesignRow, 'thread_colours' | 'image_colours' | 'top_mm' | 'left_mm' | 'width_mm' | 'height_mm' | 'location'>;
export function SheetFacts({ d }: { d: SheetFactsData }) {
  const threads = threadLines({ thread_colours: d.thread_colours ?? [] }), pos = sheetPosition(d), size = d.width_mm && d.height_mm ? `${mmToCm(d.width_mm)} × ${mmToCm(d.height_mm)} cm` : null;
  if (threads.length === 0 && (d.image_colours ?? []).length === 0 && !pos && !size) return null;
  return (
    <div className="callout soft" role="note" data-testid="sheet-facts" style={{ display: 'grid', gap: 4 }}>
      <b className="callout-h">From the DecoNetwork production sheet{d.location ? ` (${d.location})` : ''}</b>
      {threads.length > 0 && <div>{threads.map((t) => <div key={t}>Thread: {t}</div>)}</div>}
      {(d.image_colours ?? []).length > 0 && <div className="row wrap" style={{ gap: 8 }}><span>Print colours:</span>{(d.image_colours ?? []).map((c) => { const sw = swatchColour(c); return <span key={c} className="row" style={{ gap: 4 }}>{sw && <span aria-hidden style={{ display: 'inline-block', width: 12, height: 12, borderRadius: 3, border: '1px solid var(--border)', background: sw }} />}<span className="mono">{c}</span></span>; })}</div>}
      {size && <div className="dim">Size on the garment: {size}</div>}
      {pos && <div className="dim">Position: {pos}</div>}
    </div>
  );
}
