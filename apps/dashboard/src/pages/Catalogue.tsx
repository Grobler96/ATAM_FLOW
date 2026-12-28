import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Button, EmptyState, ErrorState, Segmented, Skeleton } from '../ui/primitives';
import { Odometer } from '../ui/motion';
import { useCtx } from '../data/context';
import { useItemInfo, useItemsToSetUp, useRangeStyles, useRejections, useSupplierPrices } from '../data/catalogue';
import { buildCatalogue, findProducts, GARMENT_TYPES, NO_FILTERS, type CatStyle, type Filters } from '../lib/catalogueBrowse';
import { learnSpelling } from '../lib/catalogueMatch';
import { normText } from '../lib/itemsToSetUp';
import { navigate, type Route } from '../router';
import { Browse } from '../components/catalogue/Browse';
import { ProductView } from '../components/catalogue/ProductView';
import { MatchView } from '../components/catalogue/MatchView';
import { PriceFiles } from '../components/catalogue/PriceFiles';
import { AddProduct } from '../components/catalogue/AddProduct';
import { styleHref, useSupplierOptions } from '../components/catalogue/shared';

type Tab = 'browse' | 'match' | 'files';

// Every product we can buy or have on an order: who sells it, for how much, and full control over the links.
export function CataloguePage({ route }: { route: Route }) {
  const { senior } = useCtx(); const prices = useSupplierPrices(), info = useItemInfo(), setUp = useItemsToSetUp(), rejections = useRejections(), rangeStyles = useRangeStyles(), suppliers = useSupplierOptions();
  const [filters, setFiltersNow] = useState<Filters>(() => ({ ...NO_FILTERS, q: route.query.get('q') ?? '' })); const [table, setTable] = useState(false); const [count, setCount] = useState(48); const [adding, setAdding] = useState(false); const scroll = useRef(0);
  const setFilters = useCallback((f: Filters) => { setFiltersNow(f); setCount(48); }, []); const slow = useDeferredValue(filters);   // typing stays quick while a long list catches up
  const styles = useMemo(() => buildCatalogue(prices.rows, info.rows, setUp.rows), [prices.rows, info.rows, setUp.rows]);
  const spelling = useMemo(() => learnSpelling(styles), [styles]); const wide = useMemo(() => new Map(rangeStyles.rows.map((r) => [r.style_key, r])), [rangeStyles.rows]); const options = useCallback((s: CatStyle) => (s.code ? wide.get(normText(s.code))?.options ?? 0 : 0), [wide]);
  const found = useMemo(() => findProducts(styles, slow, wide), [styles, slow, wide]);
  const live = useMemo(() => { let needed = 0, dear = 0, shared = 0, units = 0, hidden = 0, items = 0, products = 0; for (const s of styles) { let any = false; for (const i of s.items) { if (i.hidden) { hidden++; continue; } any = true; items++; if (i.offers.length > 1) shared++; } if (!any) continue; products++; needed += s.needed; dear += s.dear; units += s.onOrders; } return { needed, dear, shared, units, hidden, items, products }; }, [styles]);
  const types = useMemo(() => { const have = new Set(styles.map((s) => s.type)); return [...GARMENT_TYPES.filter((t) => have.has(t)), ...[...have].filter((t) => !GARMENT_TYPES.includes(t)).sort()]; }, [styles]);
  const loading = prices.loading || info.loading || setUp.loading;

  const tab: Tab = route.path[1] === 'match' ? 'match' : route.path[1] === 'files' ? 'files' : 'browse', key = route.path[1] === 'style' ? route.path[2] : undefined, item = route.query.get('item') ?? undefined;
  // The item in the address wins: a product's own address changes when its style code is edited, or the item is moved to another style.
  const byKey = key ? styles.find((s) => s.key === key) : undefined, style = key && item && !byKey?.items.some((i) => i.sku === item) ? styles.find((s) => s.items.some((i) => i.sku === item)) ?? byKey : byKey;
  const openedFrom = useCallback(() => { scroll.current = window.scrollY; }, []); const isProduct = key !== undefined;
  useEffect(() => { window.scrollTo(0, isProduct ? 0 : scroll.current); if (isProduct) setAdding(false); }, [isProduct]);
  const show = (id: Filters['show']) => setFilters({ ...filters, show: filters.show === id ? '' : id });
  const tiles: [Filters['show'], number, string, string, string][] = [['needed', live.needed, 'Need a supplier', 'On open orders now', 'critical'], ['dear', live.dear, 'Cheaper elsewhere', 'Than their usual supplier, before delivery', 'high'], ['shared', live.shared, 'Sold by two or more', 'Prices to compare', 'low'], ['orders', live.units, 'Units on open orders', 'Across every product', 'medium']];
  const openItem = (sku: string) => { const s = styles.find((x) => x.items.some((i) => i.sku === sku)); setAdding(false); location.hash = styleHref(s?.key ?? 'moved', sku); };

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="page-head"><div><h1>Catalogue</h1><p>{loading ? 'Loading…' : `${live.items.toLocaleString('en-GB')} items and ${prices.rows.length.toLocaleString('en-GB')} supplier prices, all searchable`}</p></div>
        <div className="row wrap"><Segmented<Tab> label="Catalogue section" value={tab} onChange={(t) => navigate(t === 'browse' ? 'catalogue' : 'catalogue/' + t)} options={[{ id: 'browse', label: 'Browse' }, { id: 'match', label: `Match items (${live.needed})` }, { id: 'files', label: 'Price files' }]} />{senior && <Button variant="primary" icon="plus" aria-expanded={adding} onClick={() => { setAdding(!adding); if (tab !== 'browse' || isProduct) navigate('catalogue'); }}>Add product</Button>}</div></div>
      {adding && !isProduct && tab === 'browse' && <AddProduct onClose={() => setAdding(false)} onAdded={openItem} />}
      {tab === 'files' ? <PriceFiles offers={prices.rows} suppliers={suppliers} styles={styles} />
        : prices.error && prices.rows.length === 0 ? <ErrorState message={prices.error} onRetry={() => void prices.refresh()} />
          : loading ? <div className="cat-grid" role="status" aria-label="Loading">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} h={320} r={14} />)}</div>
            : <>
              {info.error && <div className="callout" role="status">Product details could not be loaded, so names, colours and sizes may be missing. <Button size="sm" onClick={() => void info.refresh()}>Try again</Button></div>}
              {tab === 'match' ? <MatchView styles={styles} waiting={setUp.rows} rejections={rejections.rows} spelling={spelling} suppliers={suppliers} />
                : isProduct ? <><div><Button icon="chevL" onClick={() => navigate('catalogue')}>Back to all products</Button></div>{style ? <ProductView key={style.key} style={style} item={item} suppliers={suppliers} rejections={rejections.rows} spelling={spelling} onMoved={openItem} /> : <EmptyState icon="search" title="That product is not in the catalogue">It may have been renamed or removed. Search for it instead.</EmptyState>}</>
                  : <><div className="cat-kpis">{tiles.map(([id, n, label, sub, tone]) => <button key={label} className={`kpi ${tone} ${n === 0 ? 'zero' : ''}`} aria-pressed={filters.show === id} onClick={() => show(id)}><span className="kpi-label">{label}</span><span className="kpi-value"><Odometer value={n} /></span><span className="kpi-sub">{sub}</span></button>)}</div>
                    <Browse options={options} found={found} total={live.products} types={types} suppliers={suppliers} filters={filters} setFilters={setFilters} table={table} setTable={setTable} count={count} setCount={setCount} onOpen={openedFrom} onAdd={senior ? () => { setAdding(true); window.scrollTo({ top: 0, behavior: 'smooth' }); } : undefined} hiddenCount={live.hidden} /></>}
            </>}
    </div>
  );
}
