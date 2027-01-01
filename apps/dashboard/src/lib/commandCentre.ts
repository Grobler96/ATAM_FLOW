import type { ActivityRow, OrderRow } from '../data/types';
import type { ExceptionRow } from '../types';
import type { Next, StepId, StepState } from './orderBoard';
import { money, plural } from './domain';

// What the Command Centre says to do first. Every open order has one next thing (orderBoard.ts); orders with the same next thing make one job. Nothing here changes an order.
export type Lens = '' | 'buy' | 'make' | 'send';
export const LENSES: { id: Lens; label: string }[] = [{ id: '', label: 'Everything' }, { id: 'buy', label: 'Buying' }, { id: 'make', label: 'Making' }, { id: 'send', label: 'Sending' }];
export type OrderJob = 'send' | 'plain' | 'qc' | 'problem' | 'collect' | 'out' | 'shelf' | 'make' | 'art' | 'logo' | 'prints' | 'release' | 'match' | 'po' | 'hold';
export type JobId = OrderJob | 'issues' | 'chase' | 'pen' | 'nopo' | 'holiday';
export type Go = { to: string; q?: Record<string, string> } | { say: string; detail: unknown } | 'look';
export interface Job { id: JobId; lens: Lens; title: string; why: string; short: string; button: string; go: Go; acts: boolean; at: StepId | null; n: number }
export interface CcRow { o: Pick<OrderRow, 'id' | 'order_ref' | 'is_overdue' | 'due_date' | 'total_units' | 'order_value' | 'status_reason'>; steps: { state: StepState }[]; next: Next }

// Closest to out of the door first, then what frees up the most work.
const ORDER: JobId[] = ['issues', 'send', 'plain', 'qc', 'problem', 'collect', 'out', 'nopo', 'holiday', 'shelf', 'make', 'art', 'logo', 'prints', 'release', 'match', 'po', 'chase', 'pen', 'hold'];
const LENS_OF: Record<JobId, Lens> = { send: 'send', plain: 'send', qc: 'make', problem: 'make', collect: 'make', out: 'make', shelf: 'make', make: 'make', art: 'make', logo: 'make', prints: 'make', release: 'buy', match: 'buy', po: 'buy', chase: 'buy', hold: '', issues: '', pen: '', nopo: '', holiday: '' };

// Which job an order belongs to. Null when it is waiting on a delivery, a printer or a decorator, or is on hold for a reason somebody wrote down.
export function jobOf(r: Pick<CcRow, 'next' | 'o'>): OrderJob | null {
  const { act, bucket, at, title } = r.next;
  if (bucket === 'wait' || act === 'pen') return null;
  if (title === 'On hold' || title === 'Blocked') return r.o.status_reason ? null : 'hold';
  switch (act) {
    case 'dispatch': return 'send'; case 'qc': return 'qc'; case 'match': return 'match'; case 'po': return 'po'; case 'release': return 'release'; case 'shelf': return 'shelf'; case 'artwork': return 'art'; case 'prints': return 'prints'; case 'production': return 'make'; case 'send': return 'out';
    case 'movements': return bucket === 'you' ? 'problem' : 'collect'; case 'logo': return 'logo';
    default: return at === 'prep' ? 'logo' : at === 'send' ? 'plain' : null;
  }
}

// Problems the jobs already cover, so they are not counted twice.
const COVERED = ['sync_stale', 'po_late', 'po_unacknowledged', 'order_hold_unexplained', 'order_at_risk', 'artwork_blocked', 'stock_shortage'];
export interface Extra { exceptions: readonly ExceptionRow[]; latePos: number; pen: number; noPo?: number; holidays?: readonly string[]; unmatched: number }

export function jobsFor(rows: readonly CcRow[], x: Extra): Job[] {
  const by = new Map<OrderJob, CcRow[]>(); for (const r of rows) { const k = jobOf(r); if (k) by.set(k, [...(by.get(k) ?? []), r]); }
  const risky = new Set(x.exceptions.filter((e) => e.type_code === 'order_at_risk').flatMap((e) => e.order_refs)), out: (Job & { urgent: boolean })[] = [];
  const value = (l: readonly CcRow[]) => l.reduce((n, r) => n + (r.o.order_value ?? 0), 0), most = Math.max(0, ...[...by.values()].map(value));
  const add = (id: OrderJob, say: (n: string, l: CcRow[]) => Pick<Job, 'title' | 'why' | 'short' | 'button' | 'go'> & { acts?: boolean }) => {
    const l = by.get(id); if (!l) return;
    const late = l.filter((r) => r.o.is_overdue).length, s = say(plural(l.length, 'order'), l), lead = late ? `${late === l.length ? (late === 1 ? 'It is' : 'They are all') : late === 1 ? 'One is' : `${late} are`} already late. ` : '';
    out.push({ acts: false, ...s, id, lens: LENS_OF[id], why: lead + s.why, at: l[0].next.at, n: l.length, urgent: late > 0 || l.some((r) => risky.has(r.o.order_ref)) });
  };
  const one = (l: CcRow[], many: Go): Go => (l.length === 1 ? { to: 'orders/' + l[0].o.order_ref.replace('#', '') } : many), it = (l: CcRow[], a: string, b: string) => (l.length === 1 ? a : b);
  const issues = x.exceptions.filter((e) => e.severity === 'critical' && !COVERED.includes(e.type_code));
  if (issues.length) out.push({ id: 'issues', lens: '', title: `Deal with ${plural(issues.length, 'urgent issue')}`, why: issues[0].type_label + (issues.length > 1 ? `, and ${plural(issues.length - 1, 'other')}.` : `. ${issues[0].recommended_action ?? ''}`).trimEnd(), short: issues[0].type_label, button: 'Open issues', go: issues.length === 1 ? { to: 'exceptions/' + issues[0].exc_ref } : { to: 'exceptions', q: { view: 'critical' } }, acts: false, at: null, n: issues.length, urgent: true });
  add('send', (_, l) => ({ title: `Pack ${plural(l.length, 'finished order')}`, why: `${it(l, 'It is', 'They are')} made and waiting to go.`, short: 'Made and waiting to go', button: 'Pack them', go: l.length === 1 ? { to: 'dispatch/' + l[0].o.order_ref.replace('#', '') } : { to: 'dispatch' } }));
  add('plain', (n, l) => ({ title: `Send ${n} with nothing to make`, why: `${it(l, 'It has', 'They have')} no decoration, so ${it(l, 'it', 'they')} can go straight to packing.`, short: 'No decoration needed', button: 'See the orders', go: one(l, 'look') }));
  add('qc', (n, l) => ({ title: `Check ${n} before ${it(l, 'it goes', 'they go')}`, why: 'Made, and waiting for a quality check.', short: 'Made, not checked yet', button: 'Open Quality', go: { to: 'quality' } }));
  add('problem', (n) => ({ title: `Sort a problem on ${n} at a decorator`, why: 'Something did not go to plan with the consignment.', short: 'Problem with the consignment', button: 'Open decorators', go: { to: 'producers' } }));
  add('collect', (n) => ({ title: `Send ${n} out to a decorator`, why: 'The consignment is made up. It only needs to leave.', short: 'Consignment is ready', button: 'Open decorators', go: { to: 'producers' } }));
  add('out', (n, l) => ({ title: `Book ${n} in with a decorator`, why: 'Everything it needs is here.', short: 'Ready to go out', button: 'Send to decorator', go: { say: 'send-to-producer', detail: { orders: l.map((r) => r.o.order_ref) } }, acts: true }));
  add('shelf', (n, l) => ({ title: `Check the shelf for ${n}`, why: `DecoNetwork says ${it(l, 'its', 'their')} stock is in, so nothing was bought. Look before ${it(l, 'it is', 'they are')} made.`, short: 'In stock, says DecoNetwork', button: it(l, 'Open order', 'See the orders'), go: one(l, 'look') }));
  add('make', (n) => ({ title: `Start making ${n}`, why: 'Everything they need is here.', short: 'Ready to be made', button: 'Open production', go: { to: 'production' } }));
  add('art', (n, l) => { const stockIn = l.every((r) => r.steps[0].state === 'done'), approve = l.every((r) => r.next.title === 'Artwork not approved');
    return { title: `${approve ? 'Approve' : 'Sort'} the artwork on ${n}`, why: (stockIn ? `${it(l, 'Its', 'Their')} stock is here. ` : '') + `${it(l, 'It', 'They')} can carry on, but nobody has approved the artwork yet.`, short: stockIn ? 'Stock is already here' : 'It does not stop the order', button: 'Check artwork', go: l.length === 1 ? { to: 'artwork/' + l[0].o.order_ref.replace('#', '') } : { to: 'artwork' } }; });
  add('logo', (n) => ({ title: `Check the logos on ${n}`, why: 'Flow needs to know if each logo is new, or one you have stitched before.', short: 'New logo, or stitched before?', button: 'Check logos', go: { to: 'embroidery' } }));
  add('prints', (n) => ({ title: `Start the prints for ${n}`, why: 'The artwork is ready and nothing has been printed yet.', short: 'Nothing printed yet', button: 'Open prints', go: { to: 'dtf-prints' } }));
  add('release', (n, l) => ({ title: `Release ${n} in DecoNetwork`, why: `${it(l, 'Its', 'Their')} stock has arrived, but DecoNetwork still says ${it(l, 'it is', 'they are')} waiting for it.`, short: 'Stock has arrived', button: 'See the orders', go: one(l, 'look') }));
  add('match', (n, l) => ({ title: x.unmatched ? `Match ${plural(x.unmatched, 'item')} to a supplier` : `Match the items on ${n}`, why: `${value(l) > 0 && value(l) === most ? 'This frees up the most work' : 'This frees up'}: ${n}${value(l) > 0 ? ` worth ${money(value(l))}` : ''}. Flow suggests a match for you to check.`, short: `Holding up ${n}${value(l) > 0 ? `, ${money(value(l))}` : ''}`, button: 'Match items', go: { to: 'catalogue/match' } }));
  add('po', (n, l) => ({ title: `Order the stock for ${n}`, why: `${plural(l.reduce((t, r) => t + r.o.total_units, 0), 'item')}${value(l) > 0 ? `, for ${money(value(l))} of work` : ''}. Every one has a supplier, so Flow can write the purchase orders for you to check.`, short: 'Every item has a supplier', button: 'Create POs', go: { say: 'create-po', detail: l.map((r) => r.o.id) }, acts: true }));
  if (x.latePos) out.push({ id: 'chase', lens: 'buy', title: `Chase ${plural(x.latePos, 'late delivery', 'late deliveries')}`, why: 'Flow writes the message. You read it and send it.', short: 'Flow writes the message, you send it', button: 'Read drafts', go: { to: 'purchasing', q: { view: 'late' } }, acts: false, at: null, n: x.latePos, urgent: false });
  if (x.noPo) out.push({ id: 'nopo', lens: '', title: `Get a PO number for ${plural(x.noPo, 'order')}`, why: `${x.noPo === 1 ? 'It is' : 'They are'} in the holding pen until the customer gives one. Type it in, write to them for it, or let the order go.`, short: 'Held until the customer gives one', button: 'Open pen', go: { to: 'pen' }, acts: false, at: null, n: x.noPo, urgent: false });
  if (x.holidays?.length) out.push({ id: 'holiday', lens: '', title: `Answer ${plural(x.holidays.length, 'holiday request')}`, why: `${x.holidays.length === 1 ? `${x.holidays[0].split(' ')[0]} is` : 'They are'} waiting for a yes or no. Flow shows who else is off.`, short: 'Waiting for a yes or no', button: 'Open holidays', go: { to: 'holidays' }, acts: false, at: null, n: x.holidays.length, urgent: false });
  if (x.pen) out.push({ id: 'pen', lens: '', title: 'Sort the holding pen', why: `${plural(x.pen, 'order')} ${x.pen === 1 ? 'is' : 'are'} being kept back until the details are fixed.`, short: `${plural(x.pen, 'order')} kept back until fixed`, button: 'Open pen', go: { to: 'pen' }, acts: false, at: null, n: x.pen, urgent: false });
  const held = x.exceptions.find((e) => e.type_code === 'order_hold_unexplained');
  add('hold', (n, l) => ({ title: `Say why ${n} ${it(l, 'is', 'are')} on hold`, why: 'Nobody has written down the reason.', short: 'No reason written down', button: held ? 'Open the issue' : 'See the orders', go: held ? { to: 'exceptions/' + held.exc_ref } : one(l, 'look') }));
  return out.sort((a, b) => Number(b.urgent) - Number(a.urgent) || ORDER.indexOf(a.id) - ORDER.indexOf(b.id)).map(({ urgent: _u, ...j }) => j);
}

// Where each garment stands. The busiest step gets the widest place; a tall pile is squeezed so the picture never grows past six rows.
const STEP = 3.85, ROW = 50, TALLEST = 5 * ROW;
export function lineUp(counts: readonly number[]): { stations: { x: number; w: number }[]; height: number; spot: (station: number, i: number) => { x: number; y: number } } {
  const big = counts.reduce((b, n, i) => (n > counts[b] ? i : b), 0); let x = 0;
  const stations = counts.map((_, i) => { const w = i === big ? 44 : 14, s = { x, w }; x += w; return s; }), cols = stations.map((s) => Math.floor((s.w - 1) / STEP)), rows = counts.map((n, i) => Math.ceil(n / cols[i]));
  const gap = rows.map((r) => (r > 1 ? Math.min(ROW, TALLEST / (r - 1)) : ROW)), top = Math.max(0, ...rows.map((r, i) => (Math.max(r, 1) - 1) * gap[i]));
  return { stations, height: top + ROW, spot: (s, i) => ({ x: stations[s].x + 0.4 + (i % cols[s]) * STEP, y: top - Math.floor(i / cols[s]) * gap[s] }) };
}

// Items due on each day that has any, soonest first.
export interface DueDay { iso: string; orders: number; units: number }
export function dueDays(rows: readonly Pick<CcRow, 'o'>[], most = 10): { days: DueDay[]; more: number; busiest: DueDay | null } {
  const m = new Map<string, DueDay>();
  for (const { o } of rows) { if (!o.due_date || o.is_overdue) continue; const k = o.due_date.slice(0, 10), d = m.get(k) ?? { iso: k, orders: 0, units: 0 }; d.orders++; d.units += o.total_units; m.set(k, d); }
  const all = [...m.values()].sort((a, b) => a.iso.localeCompare(b.iso)), days = all.slice(0, most);
  return { days, more: all.length - days.length, busiest: days.reduce<DueDay | null>((b, d) => (!b || d.units > b.units ? d : b), null) };
}

// A visit ends after half an hour away, so moving between pages does not wipe out what is new.
export interface Visit { since: number | null; at: number }
export const AWAY = 30 * 60_000;
export const visit = (had: Visit | null, now: number): Visit => (!had ? { since: null, at: now } : now - had.at > AWAY ? { since: had.at, at: now } : { since: had.since, at: now });

// What changed, without Flow's own hourly updates reporting that they ran. The same thing many times is one line.
export interface News { key: string; text: string; detail: string | null; times: number; at: string; route: string | null; bad: boolean }
export function newsOf(rows: readonly ActivityRow[], since: number | null): News[] {
  const m = new Map<string, News>();
  for (const a of rows) {
    if (a.kind === 'sync' && /\bsuccess$/i.test(a.title)) continue; if (since !== null && Date.parse(a.at) <= since) continue;
    const t = a.title.replace(/_/g, ' '), had = m.get(a.title); if (had) { had.times++; if (a.at > had.at) had.at = a.at; continue; }
    m.set(a.title, { key: a.title, text: t[0].toUpperCase() + t.slice(1), detail: a.detail && !/^[{[]/.test(a.detail) ? a.detail.slice(0, 90) : null, times: 1, at: a.at, route: a.route, bad: a.kind === 'sync' });
  }
  return [...m.values()].sort((a, b) => b.at.localeCompare(a.at));
}

// Jobs put off until tomorrow. A new day brings them all back.
export const putOff = (raw: string | null, today: string): JobId[] => { try { const v = JSON.parse(raw ?? '') as { day?: string; ids?: JobId[] }; return v.day === today && Array.isArray(v.ids) ? v.ids.filter((id) => ORDER.includes(id)) : []; } catch { return []; } };
