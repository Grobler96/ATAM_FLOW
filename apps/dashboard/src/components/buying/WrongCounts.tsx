import { useView } from '../../data/store';
import { describeItem, itemWords, type WrongCount } from '../../lib/picking';
import { dateTime } from '../../lib/format';
import { plural } from '../../lib/domain';

// Counts a picker found to be wrong. Flow cannot change a count in DecoNetwork, so this is the list for whoever does. One goes when its count changes.
export function WrongCounts() {
  const { rows } = useView<WrongCount>('ui_wrong_counts'); if (rows.length === 0) return null;
  return <section className="panel stk-wrong" aria-label="Counts to put right"><div><h2>{plural(rows.length, 'count')} to put right in DecoNetwork</h2><p>A picker found fewer than the count says. Flow will not promise these to another order until the count changes.</p></div>
    <ul>{[...rows].sort((a, b) => b.found_at.localeCompare(a.found_at)).map((r) => <li key={r.sku}><span><b>{itemWords(describeItem(r.product_name, null, r.colour, r.size, r.sku))}</b><small className="mono">{r.sku}</small></span><span>DecoNetwork says <b>{r.count_says.toLocaleString('en-GB')}</b>. {r.found ? `Only ${r.found.toLocaleString('en-GB')} of the ${r.needed.toLocaleString('en-GB')} needed` : `None of the ${r.needed.toLocaleString('en-GB')} needed`} could be found for <a href={`#/orders/${r.order_ref.replace('#', '')}`}>{r.order_ref.replace('#', '')}</a><small>{dateTime(r.found_at)}</small></span></li>)}</ul></section>;
}
