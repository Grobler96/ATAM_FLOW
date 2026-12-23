import type { DueDay } from '../../lib/commandCentre';
import { plural } from '../../lib/domain';

const say = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', o);

// Items due on each day that has any. Picking a day finds its orders in the picture above.
export function ComingUp({ days, more, busiest, day, setDay }: { days: readonly DueDay[]; more: number; busiest: DueDay | null; day: string | null; setDay: (d: string | null) => void }) {
  if (!busiest) return <section className="panel cc-box" aria-label="Coming up"><h2>Nothing is due</h2><p className="muted">No open order has a due date still to come.</p></section>;
  const total = days.reduce((n, d) => n + d.units, 0), peak = days.length > 1 && days.every((d) => d === busiest || d.units < busiest.units), long: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long' };
  return (
    <section className="panel cc-box" aria-label="Coming up">
      <h2>{peak ? `${say(busiest.iso, long)} is the big one: ${plural(busiest.units, 'item')} due` : days.length === 1 ? `${plural(total, 'item')} due on ${say(days[0].iso, long)}` : `${plural(total, 'item')} due by ${say(days[days.length - 1].iso, long)}`}</h2>
      <p className="muted">Items due each day. Days with nothing due are left out{more > 0 && `, and ${plural(more, 'later day')} ${more === 1 ? 'is' : 'are'} not shown`}. Click a day to find its orders above.</p>
      <div className="cc-scroll"><div className="cc-days" style={{ minWidth: days.length * 58 }}>{days.map((d) => (
        <button key={d.iso} aria-pressed={day === d.iso} aria-label={`${say(d.iso, { weekday: 'long', day: 'numeric', month: 'long' })}: ${plural(d.units, 'item')}, ${plural(d.orders, 'order')}`} onClick={() => setDay(day === d.iso ? null : d.iso)}>
          <span className="cc-bar"><b className="num">{d.units.toLocaleString('en-GB')}</b><i className={d === busiest && peak ? 'big' : ''} style={{ height: Math.max(4, Math.round((d.units / Math.max(1, busiest.units)) * 144)) }} /></span>
          <b>{say(d.iso, { day: 'numeric', month: 'short' })}</b><small>{plural(d.orders, 'order')}</small></button>))}</div></div>
    </section>
  );
}
