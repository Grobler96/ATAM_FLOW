import { useMemo, useState } from 'react';
import { Button } from '../../ui/primitives';
import { useToast } from '../../ui/overlay';
import { refreshAll, useView } from '../../data/store';
import { useCtx } from '../../data/context';
import { plural } from '../../lib/domain';
import { href } from '../../router';
import type { ArtworkFileRow } from '../../lib/proofs';
import type { WorksheetDesignRow } from '../../lib/worksheetDesigns';
import { keyOf, kindOfProcess, KIND_WORDS, type Design } from '../../lib/designs';
import { asksTooMuch, clockWords, decideTime, minWords, nameOf, nowMinutes, parseMinutes, setDesignTime, threadsFor, timeOf, timeWords, type DesignTimeRow } from '../../lib/designTimes';
import { DesignPic } from './DesignPic';

export const useTimes = () => useView<DesignTimeRow>('ui_design_times');

// Saves a time and says what happens next. Someone who is not a manager is told it waits.
export function useSaveTime() {
  const toast = useToast();
  return async (key: string, minutes: number | null, steps?: string[]) => {
    const r = await setDesignTime(key, minutes, steps);
    if (r.ok === false) { toast.push({ tone: 'bad', title: 'The time was not changed', body: String(r.error) }); return false; }
    toast.push({ tone: 'good', title: r.waiting ? 'Sent to a manager' : 'Time saved', body: r.waiting ? 'The new time counts once they agree it.' : minutes == null ? 'Flow goes by the stitches again.' : `Flow allows ${minWords(minutes)} a garment from now on.` });
    await refreshAll(); return true;
  };
}

// On the design: its time, and the box to change it.
export function DesignTime({ d }: { d: Design }) {
  const times = useTimes(), { role } = useCtx(), save = useSaveTime(), boss = role === 'admin' || role === 'manager', may = boss || role === 'production' || role === 'warehouse';
  const { set, waiting } = timeOf(times.rows, d.key), [text, setText] = useState<string | null>(null), [busy, setBusy] = useState(false), v = parseMinutes(text ?? '');
  const send = async (m: number | null) => { setBusy(true); const ok = await save(d.key, m); setBusy(false); if (ok) setText(null); };
  if (d.kind === 'badge') return null;
  return (
    <div className="dsg-fact" data-testid="design-time"><div className="row wrap"><p className="grow"><b>Time</b> {timeWords(d.kind, set)}</p>{may && text === null && <Button variant="ghost" onClick={() => setText(String(nowMinutes(d.kind, set) ?? ''))}>Change</Button>}</div>
      {waiting && <p>{nameOf(waiting.worker ?? waiting.actor)} asked for {minWords(waiting.minutes)}. {boss ? 'It is waiting for you on the Command Centre.' : 'It is waiting for a manager.'}</p>}
      {text !== null && <form onSubmit={(e) => { e.preventDefault(); if (v != null && !busy) void send(v); }}><label>Minutes for each garment<input className="input" inputMode="decimal" autoFocus value={text} onChange={(e) => setText(e.target.value)} /></label>
        <div className="row wrap"><Button className="btn white" disabled={busy || v == null}>{busy ? 'Saving…' : boss ? 'Save the time' : 'Ask a manager'}</Button>{d.kind === 'emb' && set?.minutes != null && <Button type="button" className="btn line" disabled={busy} onClick={() => void send(null)}>Go by the stitches</Button>}<Button type="button" className="btn line" onClick={() => setText(null)}>Cancel</Button></div></form>}
    </div>
  );
}

// On an embroidered design: the threads, in the order DecoNetwork's production sheet lists them.
export function DesignThreads({ d, files }: { d: Design; files: readonly ArtworkFileRow[] }) {
  const sheets = useView<WorksheetDesignRow>('ui_worksheet_designs'), on = useMemo(() => new Set(d.orders.map((o) => o.id)), [d.orders]);
  const t = useMemo(() => threadsFor(files.filter((f) => f.is_current && on.has(f.order_id) && keyOf(f) === d.key), sheets.rows), [files, sheets.rows, d.key, on]);
  if (d.kind !== 'emb' || sheets.loading) return null;
  return (
    <div className="dsg-fact" data-testid="design-threads">{t.sets.length === 0 ? <p><b>Threads</b> Not on the production sheet from DecoNetwork{d.orders.length > 1 ? ' for any of these orders' : ''}.</p>
      : <><p><b>Threads</b>{t.sets.length > 1 ? ` This logo is sewn in ${t.sets.length} different sets of colours.` : ''}</p>{t.sets.map((s) => <div key={s.lines.join()}>{t.sets.length > 1 && <small>{s.orders.length === 1 ? 'Order' : 'Orders'} {s.orders.slice(0, 5).join(', ')}{s.orders.length > 5 && ` and ${s.orders.length - 5} more`}</small>}{s.lines.map((l, i) => <p key={i}>{l}</p>)}</div>)}
        {t.without.length > 0 && <small>{plural(t.without.length, 'other order')} {t.without.length === 1 ? 'has' : 'have'} no threads on the sheet.</small>}</>}</div>
  );
}

// On the Command Centre, for managers: times that somebody has asked to change.
export function TimesToAgree() {
  const { role } = useCtx(); return role === 'admin' || role === 'manager' ? <Asked /> : null;
}
function Asked() {
  const times = useTimes(), files = useView<ArtworkFileRow>('ui_artwork_files'), toast = useToast(), [busy, setBusy] = useState<string | null>(null), rows = times.rows.filter((r) => r.status === 'waiting').sort((a, b) => a.at.localeCompare(b.at));
  const pics = useMemo(() => { const m = new Map<string, ArtworkFileRow>(); for (const f of files.rows) { const k = keyOf(f), had = m.get(k); if (!had || (!had.storage_path && f.storage_path)) m.set(k, f); } return m; }, [files.rows]);
  if (rows.length === 0) return null;
  async function decide(r: DesignTimeRow, ok: boolean) {
    setBusy(r.id); const x = await decideTime(r.id, ok); setBusy(null);
    if (x.ok === false) toast.push({ tone: 'bad', title: 'That was not saved', body: String(x.error) });
    else toast.push({ tone: 'good', title: ok ? `Flow now allows ${minWords(r.minutes)}` : `Kept at ${minWords(r.was_minutes)}`, action: { label: 'Undo', run: () => void decideTime(r.id, null).then((u) => { if (u.ok === false) toast.push({ tone: 'bad', title: 'Could not undo it', body: String(u.error) }); void refreshAll(); }) } }, 9000);
    void refreshAll();
  }
  return (
    <section className="panel cc-box cc-times" aria-label="Times to agree"><h2>{rows.length === 1 ? 'A time to agree' : `${rows.length} times to agree`}</h2>
      <ul>{rows.map((r) => { const f = pics.get(r.design_key), refs = r.order_refs.map((x) => x.replace('#', '')); return <li key={r.id}><a className="cc-pic" href={href('artwork', { d: r.design_key })} aria-label="Open this design"><DesignPic path={f?.storage_path ?? null} thumb={f?.thumbnail_url ?? null} /></a>
        <div className="grow"><b>{nameOf(r.worker ?? r.actor)} asked for {minWords(r.minutes)} a garment instead of {minWords(r.was_minutes)}</b><p>{f ? `${KIND_WORDS[kindOfProcess(f.process)]}, ${f.area}` : 'A design'}{refs.length > 0 && <>, after {refs.length === 1 ? 'order' : 'orders'} {refs.slice(0, 3).join(', ')}{refs.length > 3 && ` and ${refs.length - 3} more`}</>}.</p><p className={asksTooMuch(r) ? 'warn' : ''}>{clockWords(r)}{asksTooMuch(r) && ' That is less than they asked for.'}</p></div>
        <div className="row wrap"><Button variant="primary" disabled={busy === r.id} onClick={() => void decide(r, true)}>Use {minWords(r.minutes)}</Button><Button disabled={busy === r.id} onClick={() => void decide(r, false)}>Keep {minWords(r.was_minutes)}</Button></div></li>; })}</ul></section>
  );
}
