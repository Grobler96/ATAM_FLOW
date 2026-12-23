import { useDeferredValue, useMemo, useState } from 'react';
import { Button, EmptyState, ErrorState, Skeleton } from '../../ui/primitives';
import { useView } from '../../data/store';
import { useCtx } from '../../data/context';
import { navigate } from '../../router';
import { plural } from '../../lib/domain';
import { buildGrid, looksMadeUp, planFor, searchGrid, shortOf, SIZES, totalOf, unsure, valueOf, type Cell, type Demand, type GridRow, type Lens } from '../../lib/stockGrid';
import type { BuyLineRow, StockRow } from '../../data/types';
import { Pic } from './Pic';

const LENSES: { id: Lens; label: string; key: string }[] = [
  { id: 'shelf', label: 'On the shelf', key: 'How many of each size are on the shelf. Red sizes are short for orders.' },
  { id: 'needed', label: 'Needed', key: 'How many of each size open orders still need.' },
  { id: 'left', label: 'What is left', key: 'What would be left once every open order is made. Below nought is what is missing.' }];
const n = (v: number) => (v < 0 ? '−' + Math.abs(v).toLocaleString('en-GB') : v.toLocaleString('en-GB'));

// Stock as a grid: a row for each product and colour, a column for each size, the ones that are short first.
export function StockGrid({ stock }: { stock: { rows: StockRow[]; loading: boolean; error: string | null; refresh: () => unknown } }) {
  const demand = useView<Demand>('ui_shortages'), buy = useView<BuyLineRow>('ui_order_buy_lines'); const { canAct } = useCtx();
  const [q, setQ] = useState(''); const [lens, setLens] = useState<Lens>('shelf'); const [madeUp, setMadeUp] = useState(false); const [most, setMost] = useState(30); const [sel, setSel] = useState<{ row: string; size: string } | null>(null);
  const grid = useMemo(() => buildGrid(stock.rows, demand.rows, madeUp), [stock.rows, demand.rows, madeUp]), look = useDeferredValue(q), rows = useMemo(() => searchGrid(grid, look), [grid, look]);
  const toBuy = useMemo(() => { const m = new Map<string, number>(); for (const l of buy.rows) m.set(l.sku, (m.get(l.sku) ?? 0) + l.qty_needed); return m; }, [buy.rows]);
  const odd = useMemo(() => stock.rows.filter(looksMadeUp).length, [stock.rows]), short = useMemo(() => grid.filter((r) => r.short > 0), [grid]), units = short.reduce((t, r) => t + r.short, 0), wide = rows.slice(0, most).some((r) => r.cells.some((c) => !(SIZES as readonly string[]).includes(c.size)));
  const chosen = sel ? grid.find((r) => r.key === sel.row) ?? null : null, cell = chosen?.cells.find((c) => c.size === sel!.size) ?? null;
  if (stock.error) return <ErrorState message={stock.error} onRetry={() => void stock.refresh()} />;
  if (stock.loading || demand.loading) return <Skeleton h={420} r={14} />;
  const pick = (r: GridRow, c: Cell) => { setSel({ row: r.key, size: c.size }); requestAnimationFrame(() => { const el = document.getElementById('stk-one'); if (el && el.getBoundingClientRect().top > window.innerHeight * 0.8) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }); };
  const button = (r: GridRow, c: Cell, named = false) => { const v = valueOf(c, lens), lost = shortOf(c), on = sel?.row === r.key && sel.size === c.size, dunno = lens !== 'needed' && unsure(c); return (
    <button key={c.size} type="button" className={`stk-cell ${lost ? 'short' : dunno ? 'odd' : v ? 'some' : 'none'}`} aria-pressed={on} aria-label={`${r.name} ${r.colour} ${c.size}: ${unsure(c) ? 'not counted' : `${c.onHand} on the shelf`}, ${c.needed} needed${lost ? `, ${lost} short` : ''}`} onClick={() => pick(r, c)}>{named && <small>{c.size}</small>}{dunno ? '?' : v === null ? '–' : n(v)}</button>); };
  return (
    <div className="stk">
      <p className="buy-brief" role="status">{short.length === 0 ? 'Every open order has the stock it needs, or it has been handed out already.' : `${plural(units, 'item')} short across ${plural(short.length, 'product')}. The short ones are first.`}</p>
      {odd > 0 && <div className="panel stk-odd"><p><b>{plural(odd, 'size')} {odd === 1 ? 'says' : 'say'} 900 to 999.</b> That looks like a number put in so orders would go through, not a count{madeUp ? '. They are being counted.' : ', so they show as “?” and are not in the totals.'}</p><Button onClick={() => setMadeUp(!madeUp)}>{madeUp ? 'Leave them out' : 'Count them anyway'}</Button></div>}
      <section className="panel stk-main" aria-label="Stock by size">
        <div className="stk-tools"><input className="input" value={q} onChange={(e) => { setQ(e.target.value); setMost(30); }} placeholder="Search a product, colour or item code" aria-label="Search stock" />
          <div className="stk-lens" role="group" aria-label="What the numbers show">{LENSES.map((l) => <Button key={l.id} aria-pressed={lens === l.id} onClick={() => setLens(l.id)}>{l.label}</Button>)}</div></div>
        <p className="muted">{LENSES.find((l) => l.id === lens)!.key}</p>
        <div className={`stk-two ${cell ? 'open' : ''}`}>
          <div><div className="stk-scroll"><table className="stk-table"><thead><tr><th scope="col">Product</th>{SIZES.map((s) => <th key={s} scope="col" className="c">{s}</th>)}{wide && <th scope="col">Other sizes</th>}<th scope="col" className="r">Total</th></tr></thead>
            <tbody>{rows.slice(0, most).map((r) => <tr key={r.key}><th scope="row"><span className="stk-name"><Pic shape={r.shape} colour={r.colour} height={40} /><span>{r.name}{r.colour && <small>{r.colour}</small>}</span></span></th>{SIZES.map((s) => { const c = r.cells.find((x) => x.size === s); return <td key={s}>{c ? button(r, c) : null}</td>; })}{wide && <td><div className="stk-other">{r.cells.filter((c) => !(SIZES as readonly string[]).includes(c.size)).map((c) => button(r, c, true))}</div></td>}<td className="r"><b className="num">{n(totalOf(r, lens))}</b></td></tr>)}</tbody></table></div>
            {rows.length === 0 && <EmptyState icon="search" title="Nothing matches that">Try fewer words, or the item code.</EmptyState>}
            {rows.length > most && <div className="stk-foot"><span className="muted">Showing {most} of {rows.length.toLocaleString('en-GB')}</span><Button onClick={() => setMost(most + 60)}>Show more</Button></div>}</div>
          {chosen && cell && <OneSize r={chosen} c={cell} toBuy={toBuy} canAct={canAct} onClose={() => setSel(null)} />}
        </div>
      </section>
    </div>
  );
}

function OneSize({ r, c, toBuy, canAct, onClose }: { r: GridRow; c: Cell; toBuy: ReadonlyMap<string, number>; canAct: boolean; onClose: () => void }) {
  const plan = planFor(c, toBuy), short = shortOf(c), after = plan.buy - plan.use, main = c.pieces.find((p) => p.needed > 0) ?? c.pieces.find((p) => p.onHand > 0) ?? c.pieces[0];
  const buyIt = (leaveOut: Record<string, number>) => window.dispatchEvent(new CustomEvent('atamflow:create-po', { detail: { skus: plan.skus, leaveOut } }));
  return (
    <aside className="stk-one" id="stk-one" aria-label="Chosen size">
      <div className="stk-one-head"><Pic shape={r.shape} colour={r.colour} height={68} /><div><h3>{r.name}</h3><p className="muted">{[r.colour, c.size].filter(Boolean).join(', ')}</p></div><Button variant="ghost" icon="x" aria-label="Close" onClick={onClose} /></div>
      <dl><div><dt>On the shelf</dt><dd className="num">{unsure(c) ? '?' : n(c.onHand)}</dd></div><div><dt>Orders need</dt><dd className="num">{n(c.needed)}</dd></div><div><dt>On the way</dt><dd className="num">{n(c.coming)}</dd></div>{short > 0 && <div><dt>Short now</dt><dd className="num bad">{n(short)}</dd></div>}</dl>
      {unsure(c) && <p className="buy-note">DecoNetwork says {c.pieces.map((p) => p.row?.qty_on_hand).join(' and ')}, which looks made up. Count it to get a real number.</p>}
      {plan.use > 0 && <p className="buy-note">There {plan.spare === 1 ? 'is' : 'are'} {plan.spare} spare on the shelf under another item code (<span className="mono">{plan.codes.join(', ')}</span>). Flow only hands out stock under the code on the order, so use {plan.spare === 1 ? 'it' : 'them'} by hand and put the right code on the order in DecoNetwork.</p>}
      {short > 0 && plan.buy === 0 && <p className="muted">Nothing more to buy: the rest is on the way.</p>}
      {after > 0 && <Button variant="primary" disabled={!canAct} onClick={() => buyIt(plan.leaveOut)}>{plan.use > 0 ? `Buy ${after}, use ${plan.use} from the shelf` : `Buy ${after}`}</Button>}
      {plan.use > 0 && <Button disabled={!canAct} onClick={() => buyIt({})}>Buy all {plan.buy}</Button>}
      <Button disabled={!canAct} onClick={() => navigate('stocktake', { count: c.pieces.map((p) => p.sku).join(',') })}>Correct the count</Button>
      {c.pieces.filter((p) => p.row).map((p) => <Button key={p.sku} onClick={() => navigate('stock/' + encodeURIComponent(p.sku))}>{c.pieces.length > 1 ? <>History of <span className="mono">{p.sku}</span></> : 'See its history'}</Button>)}
      {!main.row && <p className="muted">DecoNetwork has no stock line for <span className="mono">{main.sku}</span>.</p>}
    </aside>
  );
}
