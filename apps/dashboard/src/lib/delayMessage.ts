// A draft note to a customer whose order is going to be late. It is only text to copy: nothing is sent from here.
// It never mentions internal details (purchase orders, suppliers' names, queues) and never promises a date that was not typed in.
export type DelayReason = 'stock' | 'hold' | 'general';
export interface DelayInput { customer: string | null; orderRef: string; dueDate: string | null; newDate: string | null; reason: DelayReason; signOff?: string }
export interface DelayDraft { subject: string; body: string }

const longDate = (iso: string): string => new Date(iso + (iso.length === 10 ? 'T12:00:00Z' : '')).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const firstName = (c: string | null): string => { const f = (c ?? '').trim().split(/\s+/)[0]; return f ? f : 'there'; };

export function reasonFor(status: string, shortUnits: number): DelayReason {
  if (status === 'awaiting_stock' || shortUnits > 0) return 'stock';
  if (status === 'on_hold' || status === 'blocked') return 'hold';
  return 'general';
}

export function draftDelayMessage(i: DelayInput): DelayDraft {
  const ref = i.orderRef.startsWith('#') ? i.orderRef : '#' + i.orderRef;
  const why = i.reason === 'stock' ? 'We are still waiting on part of the stock for your order to arrive from our supplier.'
    : i.reason === 'hold' ? 'Your order is on hold while we sort out a detail with it.'
    : 'Your order is taking a little longer than we planned.';
  const when = i.dueDate ? ` It was due ${longDate(i.dueDate)}.` : '';
  const next = i.newDate ? `We now expect to have it with you by ${longDate(i.newDate)}.` : 'I will confirm a new date with you as soon as I have a firm one.';
  const body = [`Hi ${firstName(i.customer)},`, '', `A quick update on your order ${ref}.${when} ${why} I am sorry for the delay.`, '', `${next} If the new timing is a problem, tell me and I will see what we can do.`, '', `Thanks for your patience,`, i.signOff ?? 'ATAM'].join('\n');
  return { subject: `Update on your order ${ref}`, body };
}
