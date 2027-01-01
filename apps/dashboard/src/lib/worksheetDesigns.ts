// What DecoNetwork's production worksheet says about each design (thread colours, print colours, size, position), read from the sheet's text and kept per order item.
// A design on the sheet is matched to an artwork area by order, item number, whether it is embroidery or print, and its location. Nothing is guessed: with more than one
// possible match and no location that fits, the design is left unmatched.
export interface ThreadColour { brand: string; code: string; name?: string | null }
export interface WorksheetDesignRow {
  id: string; order_id: string; order_ref: string; deco_line_id: string | null; product_code: string | null; product_name: string | null; side: string | null; process: string; process_label: string | null;
  location: string | null; size_text: string | null; width_mm: number | null; height_mm: number | null; top_mm: number | null; left_mm: number | null; stitch_count: number | null; file_name?: string | null;
  thread_colours: ThreadColour[]; image_colours: string[]
}
type FileKey = { order_ref: string; deco_line_id: string | null; area: string; process: string | null };

const norm = (s: string | null | undefined): string => (s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const isEmb = (p: string | null | undefined): boolean => (p ?? '').toLowerCase() === 'embroidery';
const hasWord = (hay: string, needle: string): boolean => needle !== '' && (` ${hay} `).includes(` ${needle} `);

export function matchWorksheetDesign(file: FileKey, designs: WorksheetDesignRow[]): WorksheetDesignRow | null {
  // A sheet often lists the same design twice (once in each part of the sheet). Two rows that say exactly the same are one design; rows that differ in anything stay apart.
  const said = new Set<string>(), cands = designs.filter((d) => {
    if (d.order_ref !== file.order_ref || (d.deco_line_id ?? '') !== (file.deco_line_id ?? '') || isEmb(d.process) !== isEmb(file.process)) return false;
    const k = JSON.stringify([norm(d.location), norm(d.process), d.width_mm, d.height_mm, d.top_mm, d.left_mm, d.stitch_count, d.thread_colours, d.image_colours]); if (said.has(k)) return false; said.add(k); return true;
  });
  if (cands.length === 0) return null;
  const area = norm(file.area);
  const exact = cands.filter((d) => norm(d.location) === area); if (exact.length === 1) return exact[0];
  const part = cands.filter((d) => norm(d.location) !== '' && (hasWord(area, norm(d.location)) || hasWord(norm(d.location), area))); if (part.length === 1) return part[0];
  return cands.length === 1 ? cands[0] : null;
}

// "Madeira Classic 40: Blue Ink 1167, Cyan 1295": the threads in the order the DecoNetwork sheet lists them (the machine is threaded in that order). A new line starts
// whenever the brand changes, so a run of one brand stays on one line and the order is never rearranged; the colour name is shown when the sheet gives one.
export function threadLines(d: Pick<WorksheetDesignRow, 'thread_colours'>): string[] {
  const out: { brand: string; codes: string[] }[] = [];
  for (const t of d.thread_colours ?? []) {
    const last = out[out.length - 1]; const label = t.name ? `${t.name} ${t.code}` : t.code;
    if (last && last.brand === t.brand) last.codes.push(label); else out.push({ brand: t.brand, codes: [label] });
  }
  return out.map((o) => `${o.brand}: ${o.codes.join(', ')}`);
}
// Threads that are not Madeira: ATAM stitches only in Madeira, so anything else on a sheet means the design file needs correcting before it is run.
export const nonMadeiraThreads = (d: Pick<WorksheetDesignRow, 'thread_colours'>): string[] =>
  (d.thread_colours ?? []).filter((t) => !/madeira/i.test(t.brand ?? '')).map((t) => `${(t.brand ?? '').trim() || 'Unknown brand'} ${t.name ? `${t.name} ` : ''}${t.code}`);
export const isHexColour = (c: string): boolean => /^#[0-9A-Fa-f]{6}$/.test(c);
// only a real colour is ever put in a style: a hex code, or a plain word the browser knows (white, black...)
export const swatchColour = (c: string): string | null => (isHexColour(c) ? c : /^(white|black)$/i.test(c.trim()) ? c.trim().toLowerCase() : null);

export const mmToCm = (mm: number): string => `${(mm / 10).toFixed(2).replace(/\.?0+$/, '')}`;
export const sheetPosition = (d: Pick<WorksheetDesignRow, 'top_mm' | 'left_mm'>): string | null =>
  d.top_mm !== null && d.left_mm !== null ? `${mmToCm(d.top_mm)} cm from the top, ${mmToCm(d.left_mm)} cm from the left` : null;
