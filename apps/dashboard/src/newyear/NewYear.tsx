import { useEffect, useMemo, useRef } from 'react';
import { supabase } from '../lib/api';
import { inSeason, isOn, seasonOver, setOn, useNewYearOn } from './season';
import type { NyEngine, NyOrder, NyYear } from './engine';
import './newyear.css';

// One engine for the whole app, fetched the first time it is needed, and never outside the season.
let engine: Promise<NyEngine> | null = null;
const get = () => (engine ??= Promise.all([import('./engine'), import('@fontsource/alfa-slab-one/files/alfa-slab-one-latin-400-normal.woff2?url')]).then(([m, f]) =>
  m.startNewYear({ key: 'atamflow.newyear', font: f.default, switchTo: setOn, over: seasonOver, loadYear: async () => { const { data, error } = await supabase.rpc('ui_year_in_stitches'); return error ? null : (data as NyYear | null); } })));
const whenReady = (f: (e: NyEngine) => void) => { let gone = false; get().then((e) => { if (!gone) f(e); }).catch(() => { engine = null; }); return () => { gone = true; }; };

/** The clock in the top bar. Pressing it opens the countdown full size, where the look can be turned off for this device. */
export function NewYearClock() {
  const el = useRef<HTMLButtonElement>(null), on = useNewYearOn(), season = inSeason();
  useEffect(() => { if (!season) return; const stop = whenReady((e) => { e.clock(el.current); e.power(isOn()); }); return () => { stop(); void engine?.then((e) => e.clock(null)); }; }, [season]);
  useEffect(() => { if (season) return whenReady((e) => e.power(on)); }, [season, on]);
  return season ? <button type="button" ref={el} className={`btn ny-clock ${on ? '' : 'off'}`} aria-label="New Year countdown" /> : null;
}

/** The sky behind a heading. Every firework is one of the last orders sent. */
export function NewYearSky({ sent }: { sent: NyOrder[] | null }) {
  const el = useRef<HTMLDivElement>(null), on = useNewYearOn();
  useEffect(() => { if (!on) return; const stop = whenReady((e) => e.sky(el.current)); return () => { stop(); void engine?.then((e) => e.sky(null)); }; }, [on]);
  useEffect(() => { if (on && sent) return whenReady((e) => e.orders(sent.length ? sent : PRETTY)); }, [on, sent]);
  return on ? <div ref={el} className="ny-cloth" aria-hidden="true" /> : null;
}
const PRETTY: NyOrder[] = [48, 220, 12, 96, 30].map((units, i) => ({ id: `n${i}`, units }));   // nothing sent yet: a few to look at

export interface SentOrder { id: string; order_status: string; shipped_at: string | null; total_units: number }
export const lastSent = (rows: SentOrder[]): NyOrder[] => rows.filter((o) => o.order_status === 'dispatched' && o.shipped_at).sort((a, b) => Date.parse(b.shipped_at as string) - Date.parse(a.shipped_at as string)).slice(0, 9).map((o) => ({ id: o.id, units: o.total_units }));
/** The last orders sent, newest first, or null while they are still loading. */
export const useLastSent = (rows: SentOrder[], loading: boolean) => useMemo(() => (loading ? null : lastSent(rows)), [rows, loading]);
