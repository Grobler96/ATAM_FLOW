import { Button, Progress } from '../../ui/primitives';
import { plural } from '../../lib/domain';
import { allHere, entryOf, EXTRA_WHY, groupState, MISSING_WHY, offBy, setCount, setGroupWhy, shownCount, type Entry, type Group, type Tally } from '../../lib/goodsIn';
import { Pic } from './Pic';

// The delivery as it is unpacked: tap a size when all of it is here, or step the number up and down.
export function CountPanel({ groups, entries, tally, disabled, onChange }: { groups: Group[]; entries: Record<string, Entry>; tally: Tally; disabled: boolean; onChange: (e: Record<string, Entry>) => void }) {
  return (<>
    {groups.map((g) => { const st = groupState(g, entries), whys = st.missing ? MISSING_WHY : EXTRA_WHY; return (
      <div key={g.key} className="cnt-group" role="group" aria-label={[g.name, g.colour].filter(Boolean).join(', ')}>
        <div className="cnt-what"><Pic shape={g.shape} colour={g.colour} height={54} /><div><h3>{g.name}</h3>{g.colour && <p className="muted">{g.colour}</p>}</div></div>
        <div className="cnt-tiles">{g.tiles.map(({ line, size }) => { const e = entryOf(entries, line), off = offBy(line, e), n = shownCount(e), put = (x: Entry) => onChange({ ...entries, [line.id]: x });
          return (
            <div key={line.id} className={`cnt-tile ${!e.counted ? '' : off === 0 ? 'ok' : 'off'}`}>
              <button type="button" disabled={disabled} aria-label={`${size}: ${e.counted ? `${n} counted of ${line.qty_outstanding}` : `${line.qty_outstanding} expected, not counted`}. Tap if all ${line.qty_outstanding} are here`} onClick={() => put(allHere(line, e))}><b>{size}</b><span>{!e.counted ? `${line.qty_outstanding} expected` : off === 0 ? `All ${line.qty_outstanding} here` : off < 0 ? `${-off} missing` : `${off} extra`}</span></button>
              <div className="cnt-step"><button type="button" disabled={disabled || (e.counted && n === 0)} aria-label={`One fewer ${size} ${g.name}`} onClick={() => put(setCount(line, e, (e.counted ? n : line.qty_outstanding) - 1))}>−</button><b className="num">{e.counted ? n : '–'}</b><button type="button" disabled={disabled} aria-label={`One more ${size} ${g.name}`} onClick={() => put(setCount(line, e, e.counted ? n + 1 : 1))}>+</button></div>
            </div>); })}</div>
        {(st.missing > 0 || st.extra > 0) && <div className="cnt-why" role="group" aria-label={`What happened to the ${g.name}`}><b>{st.mixed ? `${st.missing} missing and ${st.extra} extra. What about the missing ones?` : st.missing ? `${st.missing} missing. What happened?` : `${st.extra} extra. What do you want to do?`}</b>{whys.map((w) => <Button key={w.id} disabled={disabled} aria-pressed={st.why === w.id} onClick={() => onChange(setGroupWhy(g, entries, w.id))}>{w.label}</Button>)}
          {st.mixed && <div className="cnt-why"><b>And the extra ones?</b>{EXTRA_WHY.map((w) => <Button key={w.id} disabled={disabled} aria-pressed={g.tiles.some((t) => entryOf(entries, t.line).why === w.id)} onClick={() => onChange(setGroupWhy(g, entries, w.id))}>{w.label}</Button>)}</div>}</div>}
      </div>); })}
    <div className="cnt-bar"><div><b>{tally.counted} of {tally.expected} counted</b><b className="warn">{[tally.missing ? `${tally.missing} missing` : '', tally.extra ? `${tally.extra} extra` : ''].filter(Boolean).join(', ')}</b></div><Progress tone="good" value={tally.expected ? Math.min(100, (100 * tally.counted) / tally.expected) : 0} /></div>
    {tally.uncounted.length > 0 && tally.counted > 0 && <p className="muted">{plural(tally.uncounted.length, 'size')} not counted yet.</p>}
  </>);
}
