import { supabase } from './api';
import type { ArtworkFileRow } from './proofs';
import type { EmbAreaRow } from './embroidery';
import type { ActionResult } from '../types';

// Every design once. The same file sits on many lines of many orders, so what a person needs to check is the design, not the line. The database makes one answer cover every
// open order that uses the file (public.design_answer); this groups the files and gives the words.
export type Kind = 'emb' | 'print' | 'badge';
export type DesignState = 'new' | 'swatch' | 'customer' | 'change' | 'ok';
export type Answer = 'approve' | 'swatch' | 'customer' | 'change' | 'again';
export interface DesignAnswerRow { id: string; design_key: string; answer: Answer; note: string | null; actor: string; at: string }
export interface Design { key: string; kind: Kind; path: string | null; thumb: string | null; area: string; width: number | null; height: number | null; stitches: number | null; times: number; orders: { id: string; ref: string }[]; state: DesignState; seen: boolean; note: string | null; artworkId: string; stored: boolean }

const PRINTS = ['dtf', 'dtg', 'uv', 'screen', 'screen_print', 'transfer', 'vinyl'];
export const kindOfProcess = (p: string | null | undefined): Kind => { const v = (p ?? '').toLowerCase(); return v === 'embroidery' ? 'emb' : v === '' || PRINTS.includes(v) ? 'print' : 'badge'; };
export const KIND_WORDS: Record<Kind, string> = { emb: 'Embroidery', print: 'Prints', badge: 'Badges' };
export const keyOf = (f: Pick<ArtworkFileRow, 'id' | 'content_hash'>): string => f.content_hash || 'f:' + f.id;
const most = (l: readonly string[]): string => { const n = new Map<string, number>(); for (const x of l) n.set(x, (n.get(x) ?? 0) + 1); return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? ''; };

export function readDesigns(files: readonly ArtworkFileRow[], areas: readonly EmbAreaRow[], answers: readonly DesignAnswerRow[], open: ReadonlySet<string>): Design[] {
  const by = new Map<string, ArtworkFileRow[]>(), reg = new Map(areas.map((a) => [a.artwork_id, a.area_status])), said = new Map(answers.map((a) => [a.design_key, a]));
  for (const f of files) if (f.is_current && open.has(f.order_id)) { const k = keyOf(f), l = by.get(k); if (l) l.push(f); else by.set(k, [f]); }
  const out: Design[] = [];
  for (const [key, l] of by) {
    const f = l.find((x) => x.storage_path) ?? l[0], a = said.get(key), kind = kindOfProcess(f.process), left = l.filter((x) => x.approval_status !== 'approved'), at = left.map((x) => reg.get(x.id) ?? 'to_review');
    // A file that arrived after the answer has not been looked at yet, so the design comes back to be checked.
    const fresh = !!a && left.some((x) => x.created_at > a.at);
    const state: DesignState = left.length === 0 ? 'ok' : left.some((x) => x.approval_status === 'rejected') || at.includes('changes_needed') ? 'change' : fresh ? 'new'
      : kind === 'emb' ? (at.some((s) => s === 'swatch_required' || s === 'swatch_in_progress') ? 'swatch' : at.includes('swatch_sent') ? 'customer' : 'new') : a?.answer === 'customer' ? 'customer' : 'new';
    const orders = new Map(l.map((x) => [x.order_id, x.order_ref]));
    out.push({ key, kind, path: f.storage_path, thumb: f.thumbnail_url ?? f.proof_url, area: most(l.map((x) => x.area)), width: f.width_mm, height: f.height_mm, stitches: f.stitch_count, times: l.length, state, note: a?.note ?? null, artworkId: f.id, stored: !!f.storage_path,
      orders: [...orders].map(([id, ref]) => ({ id, ref })).sort((x, y) => x.ref.localeCompare(y.ref)), seen: left.length < l.length || a?.answer === 'approve' || at.some((s) => s === 'known' || s === 'swatch_approved') });
  }
  return out.sort((x, y) => y.times - x.times || x.key.localeCompare(y.key));
}

export const GROUPS: { id: DesignState; title: string; sub: string }[] = [
  { id: 'new', title: 'To check', sub: 'Most used first' }, { id: 'swatch', title: 'Swatch to sew', sub: 'New logos that need a test piece' }, { id: 'customer', title: 'With the customer', sub: 'Waiting for them to say yes' },
  { id: 'change', title: 'Needs changing', sub: 'Waiting for a new file' }, { id: 'ok', title: 'Checked', sub: 'Good for every order that uses them' }];
export const STATE_NAME: Record<DesignState, string> = { new: 'To check', swatch: 'Swatch to sew', customer: 'With the customer', change: 'Needs changing', ok: 'Checked' };

export const question = (d: Pick<Design, 'state' | 'kind'>): string => (d.state === 'new' ? (d.kind === 'emb' ? 'Have we sewn this logo before?' : 'Is this design right?') : { ok: 'This design is good to go', swatch: 'Is the swatch sewn?', customer: 'Has the customer said yes?', change: 'Has the new file come in?' }[d.state]);
export interface Choice { label: string; answer: Answer; done: string }
const n = (d: Pick<Design, 'orders'>) => `${d.orders.length} order${d.orders.length === 1 ? '' : 's'}`;
export function choices(d: Design): Choice[] {
  const yes: Choice = { label: 'Yes, approve it', answer: 'approve', done: `Approved for ${n(d)}.` };
  if (d.state === 'swatch') return [{ label: 'Yes, show the customer', answer: 'customer', done: 'Moved to With the customer. Nothing has been sent.' }, { label: 'It does not need one', answer: 'approve', done: `Checked for ${n(d)}.` }];
  if (d.state === 'customer') return [yes, { label: 'They want changes', answer: 'change', done: 'Marked as needing a change.' }];
  if (d.state === 'change') return [{ label: 'Yes, check it again', answer: 'again', done: 'Back in To check.' }];
  if (d.state === 'ok') return [{ label: 'Check it again', answer: 'again', done: 'Back in To check.' }];
  const wrong: Choice = { label: 'Something is wrong with it', answer: 'change', done: 'Marked as needing a change.' };
  return d.kind === 'emb' ? [{ label: 'Yes, use it', answer: 'approve', done: `Checked for ${n(d)}. No swatch needed.` }, { label: 'No, sew a swatch first', answer: 'swatch', done: 'Added to swatches to sew.' }, wrong]
    : [yes, { label: 'Customer needs to see it', answer: 'customer', done: 'Moved to With the customer. Nothing has been sent.' }, wrong];
}
export function factsOf(d: Design): string {
  const size = d.width && d.height ? `, ${Math.round(d.width)} × ${Math.round(d.height)} mm` : '', st = d.kind === 'emb' && d.stitches ? `, ${d.stitches.toLocaleString('en-GB')} stitches` : '';
  return `${d.area}${size}${st}. Used ${d.times === 1 ? 'once' : `${d.times.toLocaleString('en-GB')} times`} across ${n(d)}.`;
}
// Where the design sits on the garment picture.
export const spot = (area: string): 'back' | 'right-sleeve' | 'left-sleeve' | 'right' | 'left' | 'middle' => (/back|long/i.test(area) ? 'back' : /right.*sleeve/i.test(area) ? 'right-sleeve' : /sleeve/i.test(area) ? 'left-sleeve' : /right/i.test(area) ? 'right' : /chest|left|pocket/i.test(area) ? 'left' : 'middle');

async function rpc(name: string, args: Record<string, unknown>): Promise<ActionResult> { const { data, error } = await supabase.rpc(name, args); return error ? { ok: false, error: error.message } : (data as ActionResult); }
export const answerDesign = (key: string, answer: Answer, note?: string) => rpc('design_answer', { p_key: key, p_answer: answer, p_note: note ?? null });
export const undoAnswer = (id: string) => rpc('design_answer_undo', { p_id: id });
export const leaveOut = (hash: string, out: boolean) => rpc('dtf_leave_out', { p_hash: hash, p_out: out });
export const setHoldList = (on: boolean) => rpc('pen_hold_list', { p_on: on });
export const saveHoldReason = (order: string, reason: string) => rpc('order_hold_reason', { p_order: order, p_reason: reason });
