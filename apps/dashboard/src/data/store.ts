import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { supabase } from '../lib/api';
import { cutOffAt, fetchAllPages, needsCountCheck, pagingKey } from './cutoff';

// One shared cache for every page: a view is fetched once, shared by whoever needs it, refreshed every minute while somebody is looking at it,
// and a failed refresh keeps the last good data (so the UI can say "showing data from 3 minutes ago").
// `cut` is how many rows the list was cut off at (it hit its row limit, or the API returned fewer rows than exist); null when it is complete.
interface Entry { data: unknown[] | null; error: string | null; at: number; loading: boolean; subs: number; cut: number | null }
const cache = new Map<string, Entry>();
const listeners = new Set<() => void>();
const inflight = new Map<string, Promise<void>>();
const emit = () => listeners.forEach((l) => l());
let version = 0;

export function viewKey(name: string, limit = 5000): string { return `${name}:${limit}`; }

async function fetchView(name: string, limit: number): Promise<void> {
  const key = viewKey(name, limit);
  if (inflight.has(key)) return inflight.get(key);
  const cur = cache.get(key) ?? { data: null, error: null, at: 0, loading: true, subs: 0, cut: null };
  cache.set(key, { ...cur, loading: cur.data === null }); version++; emit();
  const p = (async () => {
    try {
      const { data, error } = await supabase.from(name).select('*').limit(limit);
      if (error) throw new Error(error.message);
      let rows = (data ?? []) as unknown[];
      // A big list that did not reach our limit may still have hit a server-side cap: only a count can tell, so ask (and only then).
      let total: number | null = null;
      if (needsCountCheck(rows.length, limit)) { try { const c = await supabase.from(name).select('*', { count: 'exact', head: true }); total = c.error ? null : c.count; } catch { total = null; } }
      // The server held back rows. If the list has a column that is different on every row to put it in a fixed order, fetch it page by page so nothing is missing (otherwise it stays flagged as cut off).
      const orderBy = rows.length > 0 ? pagingKey(rows[0]) : null;
      if (total !== null && total > rows.length && orderBy) {
        try {
          const all = await fetchAllPages(async (from, to) => { const pg = await supabase.from(name).select('*').order(orderBy).range(from, to); if (pg.error) throw new Error(pg.error.message); return (pg.data ?? []) as unknown[]; }, total, limit);
          if (all) rows = all;
        } catch { /* keep the first page: the list is flagged as cut off */ }
      }
      cache.set(key, { ...(cache.get(key) as Entry), data: rows, cut: cutOffAt(rows.length, limit, total), error: null, at: Date.now(), loading: false });
    } catch (e) {
      cache.set(key, { ...(cache.get(key) as Entry), error: e instanceof Error ? e.message : 'Could not load', loading: false });
    } finally { inflight.delete(key); version++; emit(); }
  })();
  inflight.set(key, p); return p;
}

export function refreshAll(): Promise<void[]> {
  return Promise.all([...cache.keys()].filter((k) => (cache.get(k)?.subs ?? 0) > 0).map((k) => { const [n, l] = k.split(':'); return fetchView(n, Number(l)); }));
}
// Load one list again if anything on screen uses it (waits for a load already on its way, which may have started before the change).
export async function refreshView(name: string, limit = 5000): Promise<void> { const key = viewKey(name, limit); if ((cache.get(key)?.subs ?? 0) === 0) return; await inflight.get(key); return fetchView(name, limit); }
export function clearCache() { cache.clear(); version++; emit(); }

export interface ViewState<T> { rows: T[]; loading: boolean; error: string | null; at: number | null; refresh: () => Promise<void> }

// After changing a few rows of a big list: fetch only those rows again and swap them in, instead of loading the whole list.
export async function patchRows(name: string, column: string, keys: readonly string[], limit = 5000): Promise<void> {
  const key = viewKey(name, limit); await inflight.get(key);   // an older load still on its way must not land on top of the new rows
  if (!cache.get(key)?.data || keys.length > 400) return fetchView(name, limit);
  const want = new Set(keys), got: Record<string, unknown>[] = [];
  for (let i = 0; i < keys.length; i += 60) { const { data, error } = await supabase.from(name).select('*').in(column, keys.slice(i, i + 60)); if (error) return fetchView(name, limit); got.push(...((data ?? []) as Record<string, unknown>[]).filter((r) => want.has(String(r[column])))); }
  const e = cache.get(key); if (!e?.data) return;
  cache.set(key, { ...e, data: [...(e.data as Record<string, unknown>[]).filter((r) => !want.has(String(r[column]))), ...got] }); version++; emit();
}

// `every`: how often (ms) to load it again while somebody is looking. Long lists that rarely change can ask less often than once a minute.
export function useView<T = Record<string, unknown>>(name: string, opts: { limit?: number; every?: number } = {}): ViewState<T> {
  const limit = opts.limit ?? 5000, every = opts.every ?? 60_000, key = viewKey(name, limit);
  useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => version);
  useEffect(() => {
    const e = cache.get(key) ?? { data: null, error: null, at: 0, loading: true, subs: 0, cut: null };
    cache.set(key, { ...e, subs: e.subs + 1 });
    if (e.cut !== null) { version++; emit(); }   // a cut-off list came back on screen: bring its warning back
    if (!e.data || Date.now() - e.at > every / 2) void fetchView(name, limit);
    const t = setInterval(() => { if (document.visibilityState === 'visible') void fetchView(name, limit); }, every);
    return () => { clearInterval(t); const c = cache.get(key); if (c) { cache.set(key, { ...c, subs: Math.max(0, c.subs - 1) }); if (c.cut !== null) { version++; emit(); } } };
  }, [key, name, limit, every]);
  const e = cache.get(key);
  const refresh = useCallback(() => fetchView(name, limit), [name, limit]);
  return { rows: (e?.data ?? []) as T[], loading: !e || (e.loading && e.data === null), error: e?.error ?? null, at: e?.data ? e.at : null, refresh };
}

// The lists that are in use right now and were cut off, for the warning banner.
export function useCutOffViews(): { view: string; shown: number }[] {
  useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => version);
  return [...cache.entries()].filter(([, e]) => e.cut !== null && e.subs > 0).map(([k, e]) => ({ view: k.split(':')[0], shown: e.cut as number }));
}

export async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}
