import { memo, useState } from 'react';
import { Button, Chip, EmptyState, Status } from '../../ui/primitives';
import { Icon } from '../../ui/Icon';
import { money } from '../../lib/domain';
import { swatch } from '../../lib/catalogueColour';
import { FAMILIES, itemState, NO_FILTERS, type CatStyle, type Filters, type Found } from '../../lib/catalogueBrowse';
import { Garment } from './Garment';
import { plural, styleHref, type SupplierOption } from './shared';

const FAM_COLOUR: Record<string, string> = { Black: '#17181d', Navy: '#1d2b52', Blue: '#2048b0', Red: '#c4202f', Green: '#12894a', Grey: '#8b9099', White: '#f1f2f4', 'Pink and purple': 'linear-gradient(135deg,#ec8fb4 50%,#54308a 50%)', 'Yellow and orange': 'linear-gradient(135deg,#e6ee2b 50%,#f56a1d 50%)', 'Brown and sand': 'linear-gradient(135deg,#d3bf9d 50%,#5a3d29 50%)' };
const SHOW: { id: Filters['show']; label: string }[] = [{ id: '', label: 'Everything' }, { id: 'needed', label: 'Needs a supplier now' }, { id: 'none', label: 'No supplier, not on orders' }, { id: 'dear', label: 'Cheaper elsewhere' }, { id: 'shared', label: 'Sold by two or more' }, { id: 'orders', label: 'On open orders' }, { id: 'own', label: 'Our own products' }, { id: 'hidden', label: 'Hidden' }];
const flag = (s: CatStyle): [string, 'critical' | 'high' | 'low' | 'good'] => s.needed ? [`${s.needed} need${s.needed === 1 ? 's' : ''} a supplier`, 'critical'] : s.dear ? [`${s.dear} cheaper elsewhere`, 'high'] : s.none === s.items.length ? ['No supplier', 'low'] : s.none ? [`${s.none} with no supplier`, 'low'] : ['Linked', 'good'];

const Card = memo(function Card({ found, options, onOpen }: { found: Found; options: number; onOpen: () => void }) {
  const { style: s, items } = found; const [hover, setHover] = useState('');
  const match = [...new Set(items.map((i) => i.colour))], first = items.find((i) => itemState(i) === 'needed')?.colour ?? match[0] ?? '', colour = hover || first, [words, tone] = flag(s);
  const colours = [...match, ...s.colours.filter((c) => !match.includes(c))], shown = colours.slice(0, 9);
  const open = () => { onOpen(); location.hash = styleHref(s.key, items.find((i) => i.colour === colour)?.sku ?? s.items.find((i) => i.colour === colour)?.sku); };
  return (
    <article className="cat-card" data-testid="catalogue-card">
      <button className="cat-stage" onClick={open} aria-label={`Open ${s.name}${s.code ? `, ${s.code}` : ''}`}><Garment shape={s.shape} colour={colour} /><span className="cat-flag"><Status tone={tone}>{words}</Status></span></button>
      <div className="cat-body">
        <div className="grow"><button className="cat-name" onClick={open}>{s.name}</button><div className="dim" style={{ fontSize: 12.5, marginTop: 2 }}>{s.code ? <span className="mono">{s.code}</span> : 'No style code'}{colour && ` · ${colour}`}</div></div>
        <div className="cat-sws">{s.colours.some(Boolean) && shown.map((c) => <button key={c} aria-label={`Show ${c || 'no colour'}`} title={c} aria-pressed={c === colour} onClick={() => setHover(c)} onMouseEnter={() => setHover(c)}><span className="cat-dot" style={{ background: swatch(c) }} /></button>)}{colours.length > 9 && <span className="dim" style={{ fontSize: 12, marginLeft: 4 }}>+{colours.length - 9}</span>}</div>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-end', gap: 8 }}><span className="dim" style={{ fontSize: 12.5 }}>{s.suppliers.join(', ') || 'No supplier yet'}</span><span className="cat-price num">{s.from === null ? <span className="dim" style={{ fontSize: 13 }}>No price</span> : `from ${money(s.from, 2)}`}</span></div>
        {options > 0 && <div className="dim" style={{ fontSize: 12.5 }}>{found.wider ? 'Suppliers list this, not ordered yet' : `${options.toLocaleString('en-GB')} colours and sizes available`}</div>}
        {s.onOrders > 0 && <div className="warn" style={{ fontSize: 12.5 }}>{plural(s.onOrders, 'unit')} on open orders</div>}
      </div>
    </article>
  );
});

export function Browse({ found, total, types, suppliers, filters, setFilters, table, setTable, count, setCount, onOpen, onAdd, hiddenCount, options }: { options: (s: CatStyle) => number; found: Found[]; total: number; types: string[]; suppliers: SupplierOption[]; filters: Filters; setFilters: (f: Filters) => void; table: boolean; setTable: (t: boolean) => void; count: number; setCount: (n: number) => void; onOpen: () => void; onAdd?: () => void; hiddenCount: number }) {
  const set = (o: Partial<Filters>) => setFilters({ ...filters, ...o }), active = Object.values(filters).some(Boolean), items = found.reduce((n, f) => n + (f.wider ? 0 : f.items.length), 0), shown = found.slice(0, count);
  return (<>
    <div className="stack" style={{ gap: 12 }}>
      <div className="row wrap cat-bar" style={{ gap: 10 }}>
        <label className="cat-search"><Icon name="search" size={20} /><input type="search" aria-label="Search the catalogue" placeholder="Try navy polo large, a style code or a supplier's code" value={filters.q} onChange={(e) => set({ q: e.target.value })} /></label>
        <select className="select" aria-label="Filter by supplier" value={filters.supplier} onChange={(e) => set({ supplier: e.target.value })}><option value="">All suppliers</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        <select className="select" aria-label="Show" value={filters.show} onChange={(e) => set({ show: e.target.value as Filters['show'] })}>{SHOW.map((s) => <option key={s.id} value={s.id}>{s.label}{s.id === 'hidden' ? ` (${hiddenCount})` : ''}</option>)}</select>
        <Button onClick={() => setTable(!table)}>{table ? 'Show cards' : 'Show as table'}</Button>
      </div>
      <div className="row wrap" style={{ gap: 6 }} role="group" aria-label="Garment type"><Chip on={!filters.type} onClick={() => set({ type: '' })}>All types</Chip>{types.map((t) => <Chip key={t} on={filters.type === t} onClick={() => set({ type: filters.type === t ? '' : t })}>{t}</Chip>)}</div>
      <div className="row wrap" style={{ gap: 8 }}><span className="row" style={{ gap: 8 }} role="group" aria-label="Colour">{FAMILIES.map((f) => <button key={f.id} className="cat-fam" style={{ background: FAM_COLOUR[f.id] }} aria-label={f.id} title={f.id} aria-pressed={filters.family === f.id} onClick={() => set({ family: filters.family === f.id ? '' : f.id })} />)}</span>
        <span className="dim grow" role="status" data-testid="catalogue-count">{active ? `${plural(found.length, 'product')}, ${plural(items, 'matching item')}` : `${plural(total, 'product')}, most urgent first`}</span>{active && <Button size="sm" onClick={() => setFilters(NO_FILTERS)}>Clear filters</Button>}</div>
    </div>
    {found.length === 0 ? <EmptyState icon="search" title="Nothing matches that" action={onAdd && <Button variant="primary" onClick={onAdd}>Add a product</Button>}>Try fewer words, or add it as our own product.</EmptyState>
      : table ? <div className="panel" style={{ overflowX: 'auto' }}><table className="cat-table"><thead><tr>{['Product', 'Style', 'Type', 'Colours', 'Items', 'Suppliers', 'From', 'On orders', 'Status'].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{shown.map(({ style: s, items: m }) => { const [w, tone] = flag(s); return <tr key={s.key}><th scope="row"><a href={styleHref(s.key, m[0]?.sku)} onClick={onOpen}>{s.name}</a></th><td className="mono">{s.code ?? '—'}</td><td>{s.type}</td><td className="num">{s.colours.length}</td><td className="num">{s.items.length}</td><td>{s.suppliers.join(', ') || '—'}</td><td className="num">{s.from === null ? '—' : money(s.from, 2)}</td><td className="num">{s.onOrders || '—'}</td><td><Status tone={tone}>{w}</Status></td></tr>; })}</tbody></table></div>
        : <div className="cat-grid">{shown.map((f) => <Card key={f.style.key} found={f} options={options(f.style)} onOpen={onOpen} />)}</div>}
    {shown.length < found.length && <div className="row" style={{ justifyContent: 'center' }}><Button onClick={() => setCount(count + 48)}>Show {Math.min(48, found.length - shown.length)} more of {found.length}</Button></div>}
  </>);
}
