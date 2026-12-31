import { useCallback, useEffect, useState } from 'react';
import { rpc } from './store';
import type { HolPage } from '../lib/holidays';

// Who is waiting for this login to say yes or no to a holiday. Empty for everybody who cannot answer. One check a minute, shared by the menu and the Command Centre.
export interface HolWaiting { id: string; name: string }
let now: HolWaiting[] = [], asked = 0; const heard = new Set<(w: HolWaiting[]) => void>();
export async function checkHolidays(): Promise<void> { asked = Date.now(); try { const r = await rpc<unknown>('hol_waiting'); now = Array.isArray(r) ? (r as HolWaiting[]) : []; heard.forEach((f) => f(now)); } catch { /* keep the last answer */ } }
export function useHolidaysWaiting(): HolWaiting[] {
  const [w, setW] = useState(now);
  useEffect(() => { heard.add(setW); setW(now); if (Date.now() - asked > 30_000) void checkHolidays(); const t = setInterval(() => { if (document.visibilityState === 'visible' && Date.now() - asked > 55_000) void checkHolidays(); }, 60_000); return () => { heard.delete(setW); clearInterval(t); }; }, []);
  return w;
}
export function useHolidays() {
  const [page, setPage] = useState<HolPage | null>(null), [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => { try { const r = await rpc<HolPage & { ok: boolean; error?: string }>('hol_page'); if (r?.ok) { setPage(r); setError(null); } else setError(r?.error ?? 'Could not load holidays.'); } catch (e) { setError(e instanceof Error ? e.message : 'Could not load holidays.'); } }, []);
  useEffect(() => { void load(); const t = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 60_000); return () => clearInterval(t); }, [load]);
  return { page, error, reload: () => { void load(); void checkHolidays(); } };
}
