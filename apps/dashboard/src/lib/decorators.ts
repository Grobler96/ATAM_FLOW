import type { MovementRow } from '../data/types';
import { plural } from './domain';

// With decorators: when each order has to leave us to be back in time, and the one thing to do next.
export type At = 'stock' | 'go' | 'draft' | 'away' | 'theirs' | 'made' | 'back' | 'problem' | 'done';
const DONE = ['checked', 'closed', 'completed', 'direct_dispatched', 'dispatched_to_customer'];
export function whereIs(stockIn: boolean, m: Pick<MovementRow, 'status'> | null | undefined): At {
  if (!m) return stockIn ? 'go' : 'stock';
  switch (m.status) {
    case 'draft': case 'picked': case 'packed': return 'draft'; case 'dispatched': return 'away'; case 'received_by_producer': case 'in_production': return 'theirs';
    case 'production_complete': case 'awaiting_return': case 'in_transit_back': return 'made'; case 'returned': case 'partially_returned': return 'back'; case 'exception': return 'problem';
    default: return DONE.includes(m.status) ? 'done' : 'theirs';
  }
}
export const AT_WORDS: Record<At, string> = { stock: 'Waiting for stock', go: 'Ready to send', draft: 'Being got ready', away: 'On its way', theirs: 'Being decorated', made: 'Finished, coming back', back: 'Back, ready to check', problem: 'There is a problem', done: 'Back and checked' };
export const gone = (a: At): boolean => !['stock', 'go', 'draft'].includes(a);

const DAY = 86_400_000, noon = (iso: string) => new Date(iso.slice(0, 10) + 'T12:00:00').getTime();
export const shortDay = (t: number): string => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
// The days they need, plus one to get there. If that lands on a day nobody collects, it is the last working day before it.
const shut = (t: number) => { const d = new Date(t), md = `${d.getMonth() + 1}-${d.getDate()}`; return d.getDay() === 0 || d.getDay() === 6 || ['12-25', '12-26', '1-1'].includes(md); };
export const leaveBy = (due: string | null, turnaround: number): number | null => { if (!due) return null; let t = noon(due) - (Math.max(0, turnaround) + 1) * DAY; while (shut(t)) t -= DAY; return t; };

export interface DecOrder { ref: string; units: number; due: string | null; by: number | null; at: At }
export interface Urgent { tone: 'late' | 'soon' | 'none'; title: string; sub: string }
export function urgentOf(orders: readonly DecOrder[], who: string, turnaround: number, now: number): Urgent {
  const wait = orders.filter((o) => !gone(o.at) && o.by != null), today = noon(new Date(now).toLocaleDateString('en-CA'));
  if (orders.length === 0) return { tone: 'none', title: 'Nothing is with a decorator', sub: 'Orders for decorators show here as soon as Flow knows about them.' };
  if (wait.length === 0) return { tone: 'none', title: orders.some((o) => !gone(o.at)) ? 'No order here has a due date yet' : 'Everything has gone out', sub: 'Watch for them coming back.' };
  const late = wait.filter((o) => (o.by as number) < today), by = late.length ? 0 : Math.min(...wait.map((o) => o.by as number)), first = late.length ? late : wait.filter((o) => o.by === by), one = first.length === 1, names = first.slice(0, 3).map((o) => o.ref), list = names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`, stock = first.filter((o) => o.at === 'stock').length;
  const why = `${who} ${turnaround === 1 ? 'takes a day' : `takes ${turnaround} days`}, plus a day to get there.`, here = stock === 0 ? `The stock is here, so ${one ? 'it' : 'they'} can go now.` : stock === first.length ? 'The stock has not arrived yet.' : `${stock} of them ${stock === 1 ? 'is' : 'are'} still waiting for stock.`, more = first.length > 3 ? ` and ${first.length - 3} more` : '';
  return late.length ? { tone: 'late', title: `${plural(late.length, 'order')} should have left already`, sub: `${list}${more}. ${why} ${here}` } : { tone: 'soon', title: `${plural(first.length, 'order')} ${one ? 'needs' : 'need'} to leave by ${shortDay(by)}`, sub: `${list}${more}. ${why} ${here}` };
}

// The chart: a bar for each order from the day it must leave to the day it is due, on one scale with today at the left.
export interface Chart { from: number; to: number; ticks: { x: number; label: string }[]; at: (t: number) => number }
export function chartFor(orders: readonly DecOrder[], now: number): Chart {
  const t = orders.flatMap((o) => [o.by, o.due ? noon(o.due) : null]).filter((x): x is number => x != null), today = noon(new Date(now).toLocaleDateString('en-CA')), lo = Math.max(Math.min(today, ...t), today - 14 * DAY), hi = Math.min(Math.max(today + 14 * DAY, ...t), lo + 70 * DAY), from = lo - DAY, to = hi + DAY, days = Math.round((to - from) / DAY), step = Math.max(1, Math.ceil(days / 5));
  const at = (x: number) => Math.min(100, Math.max(0, ((x - from) / (to - from)) * 100)); return { from, to, at, ticks: Array.from({ length: Math.floor((days - 1) / step) + 1 }, (_, i) => from + (1 + i * step) * DAY).filter((x) => at(x) < 96).map((x) => ({ x: at(x), label: x === today ? 'Today' : shortDay(x) })) };
}
