import { useCallback, useRef, useState, type ReactNode } from 'react';
import { useToast } from '../../ui/overlay';
import { refreshAll } from '../../data/store';
import { supabase } from '../../lib/api';
import type { ActionResult } from '../../types';
import { href } from '../../router';

export async function call(name: string, args: Record<string, unknown>): Promise<ActionResult> { const { data, error } = await supabase.rpc(name, args); return error ? { ok: false, error: error.message } : (data as ActionResult); }
// Does one thing at a time, says what happened, and offers to take it back when that is possible.
export function useRun(after?: () => void) {
  const toast = useToast(), [busy, setBusy] = useState(false), on = useRef(false), then = useRef(after); then.current = after;
  const run = useCallback(async (work: () => Promise<ActionResult>, said: string | ((r: ActionResult) => string), undo?: (r: ActionResult) => (() => Promise<ActionResult>) | null, body?: string): Promise<boolean> => {
    if (on.current) return false; on.current = true; setBusy(true); let r: ActionResult; try { r = await work(); } catch (e) { r = { ok: false, error: e instanceof Error ? e.message : 'That did not work.' }; }
    on.current = false; setBusy(false); void refreshAll(); then.current?.();
    if (r.ok === false) { toast.push({ tone: 'bad', title: 'That did not work', body: String(r.error ?? 'Please try again.') }); return false; }
    const back = undo?.(r); toast.push({ tone: 'good', title: typeof said === 'string' ? said : said(r), body, ...(back ? { action: { label: 'Undo', run: () => void run(back, 'Undone') } } : {}) }, back ? 9000 : 6000); return true;
  }, [toast]);
  return { run, busy };
}
// Runs a list of changes in order and stops at the first that is refused, saying how far it got.
export async function each<T>(list: readonly T[], one: (x: T) => Promise<ActionResult>): Promise<ActionResult> {
  let n = 0; for (const x of list) { const r = await one(x); if (r.ok === false) return { ok: false, error: `${n ? `${n} done, then: ` : ''}${String(r.error ?? 'That was refused.')}` }; n += 1; } return { ok: true, n };
}
export function Tabs({ at, tabs, label }: { at: string; label: string; tabs: { to: string; name: string }[] }) {
  return <nav className="cq-tabs" aria-label={label}>{tabs.map((t) => <a key={t.to} href={href(t.to)} aria-current={t.to === at ? 'page' : undefined}>{t.name}</a>)}</nav>;
}
export function Hero({ tone = '', title, children, acts, label = 'Do this first', pic }: { tone?: '' | 'warn' | 'done'; title: string; children?: ReactNode; acts?: ReactNode; label?: string; pic?: ReactNode }) {
  return <section className={`rdy-hero mid ${tone === 'warn' ? 'mk-soon' : tone}`} aria-label={label}>{pic}<div><h2>{title}</h2>{children}</div>{acts && <div className="row">{acts}</div>}</section>;
}
export const Face = ({ name, i }: { name: string; i: number }) => <span aria-hidden="true" className={`cq-face f${i % 5}`}>{name[0]}</span>;
