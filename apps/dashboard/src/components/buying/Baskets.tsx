import { useState } from 'react';
import { Button, EmptyState, Skeleton } from '../../ui/primitives';
import { Modal } from '../../ui/overlay';
import { useCtx } from '../../data/context';
import { navigate } from '../../router';
import { money, plural } from '../../lib/domain';
import { basketView, type Basket, type StockInfo } from '../../lib/deliveries';
import { Pic } from './Pic';

// What still needs buying, one basket for each supplier. Items that look already ordered are left out until someone puts them back.
export function Baskets({ baskets, stock, loading }: { baskets: Basket[]; stock: ReadonlyMap<string, StockInfo>; loading: boolean }) {
  const [all, setAll] = useState(false); const shown = all ? baskets : baskets.slice(0, 8);
  return (
    <section className="stack" aria-label="What still needs buying" style={{ gap: 12 }}>
      <div><h2>What still needs buying</h2><p className="muted">Grouped by supplier. Anything that looks already ordered is left out unless you put it back.</p></div>
      {loading ? <Skeleton h={220} r={14} /> : baskets.length === 0 ? <div className="panel"><EmptyState icon="check" title="Nothing needs buying">Every open order has its stock, or it is on the way.</EmptyState></div> :
        <div className="buy-baskets">{shown.map((b) => <BasketCard key={b.id ?? 'none'} b={b} stock={stock} />)}</div>}
      {baskets.length > shown.length && <div><Button onClick={() => setAll(true)}>Show all {baskets.length} suppliers</Button></div>}
    </section>
  );
}

function BasketCard({ b, stock }: { b: Basket; stock: ReadonlyMap<string, StockInfo> }) {
  const { canAct } = useCtx(); const [putBack, setPutBack] = useState(false); const [twins, setTwins] = useState<'ask' | 'drop' | 'keep'>('ask'); const [compare, setCompare] = useState(false);
  const v = basketView(b, stock, { putBack, dropTwins: twins === 'drop' });
  const write = () => window.dispatchEvent(new CustomEvent('atamflow:create-po', { detail: { supplier: b.id, leaveOut: v.leaveOut } }));
  return (
    <article className={`panel buy-basket ${b.id ? '' : 'none'}`} aria-label={`To buy: ${b.name}`}>
      <div><h3>{b.name}</h3><p className="buy-big num">{v.qty === 0 ? 'Nothing left' : `${plural(v.qty, 'item')}${b.id && v.cost > 0 ? `, ${money(v.cost)}` : ''}`}</p><p className="muted">For {plural(b.orders.length, 'order')}</p></div>
      <ul className="buy-items">{v.items.slice(0, 3).map((i) => <li key={i.key}><Pic shape={i.shape} colour={i.colour} /><span>{i.name}{i.colour && <small>{i.colour}</small>}</span><b className="num">{i.qty}</b></li>)}{v.items.length > 3 && <li className="muted">and {plural(v.items.length - 3, 'more product')}</li>}</ul>
      {b.exactUnits > 0 && <div className="buy-note">{putBack ? `This counts ${b.exactUnits} that ${b.exactUnits === 1 ? 'is' : 'are'} already on a delivery that has not arrived.` : `${b.exactUnits} more ${b.exactUnits === 1 ? 'is' : 'are'} already on a delivery that has not arrived, so ${b.exactUnits === 1 ? 'it is' : 'they are'} left out.`}<Button onClick={() => setPutBack(!putBack)}>{putBack ? 'Leave them out' : 'Put them back'}</Button></div>}
      {b.twins.length > 0 && <div className="buy-note">{twins === 'drop' ? `${b.twinUnits} left out: the same thing is on its way under another item code.` : `${b.twinUnits} of these may already be on the way under another item code.`}<Button onClick={() => setCompare(true)}>Compare them</Button></div>}
      {b.id && b.noCost > 0 && <p className="warn">{plural(b.noCost, 'item')} {b.noCost === 1 ? 'has' : 'have'} no price yet. Add {b.noCost === 1 ? 'it' : 'them'} in the Catalogue before ordering.</p>}
      {b.id ? <Button variant="primary" disabled={!canAct || v.qty === 0} title={canAct ? undefined : 'Your role can look but not order'} onClick={write}>{v.qty === 0 ? 'Nothing left to buy' : `Write PO for ${plural(v.qty, 'item')}`}</Button> : <Button variant="primary" onClick={() => navigate('catalogue/match')}>Match them in the Catalogue</Button>}
      {compare && <Modal open onClose={() => setCompare(false)} title={`Already on the way? ${b.name}`}><div className="stack buy-dialog">
        <p>These have the same name, colour and size as something on a delivery that has not arrived, but a different item code. Check they really are the same before leaving them out.</p>
        <div style={{ overflowX: 'auto' }}><table className="buy-table"><thead><tr><th>Item</th><th>Orders need</th><th>On the way</th><th>Under the code</th></tr></thead><tbody>{b.twins.map((t) => <tr key={t.sku}><td><b>{t.item.name}</b><small>{t.item.colour}, {t.item.size} · <span className="mono">{t.sku}</span></small></td><td className="num">{t.need}</td><td className="num">{t.coming}</td><td className="mono">{t.code}</td></tr>)}</tbody></table></div>
        <div className="row wrap"><Button variant="primary" onClick={() => { setTwins('drop'); setCompare(false); }}>They match: leave {b.twinUnits} out</Button><Button onClick={() => { setTwins('keep'); setCompare(false); }}>Buy them anyway</Button></div></div></Modal>}
    </article>
  );
}
