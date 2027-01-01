import { useSyncExternalStore } from 'react';

export interface Route { path: string[]; query: URLSearchParams; raw: string }
const subscribe = (cb: () => void) => { window.addEventListener('hashchange', cb); return () => window.removeEventListener('hashchange', cb); };
const snapshot = () => location.hash;

export function parseHash(hash: string): Route {
  const h = hash.replace(/^#\/?/, ''); const [p, q] = h.split('?');
  return { path: p.split('/').filter(Boolean).map(decodeURIComponent), query: new URLSearchParams(q ?? ''), raw: hash };
}
export function useRoute(): Route { return parseHash(useSyncExternalStore(subscribe, snapshot)); }
export const href = (path: string, query?: Record<string, string | undefined>): string => {
  const q = Object.entries(query ?? {}).filter(([, v]) => v).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v as string)}`).join('&');
  return '#/' + path.replace(/^\//, '') + (q ? '?' + q : '');
};
export const navigate = (path: string, query?: Record<string, string | undefined>) => { location.hash = href(path, query); };

// ?view=overdue&f.status=a,b&q=text  ->  what the data tables start with
export function tableStateFromQuery(r: Route): { tab?: string; filters?: Record<string, string[]>; search?: string } {
  const filters: Record<string, string[]> = {};
  r.query.forEach((v, k) => { if (k.startsWith('f.')) filters[k.slice(2)] = v.split(',').filter(Boolean); });
  return { tab: r.query.get('view') ?? undefined, filters: Object.keys(filters).length ? filters : undefined, search: r.query.get('q') ?? undefined };
}

export interface NavItem { id: string; label: string; icon: string; chord: string }
export const NAV: NavItem[] = [
  { id: 'home', label: 'Command Centre', icon: 'home', chord: 'h' }, { id: 'orders', label: 'All Orders', icon: 'orders', chord: 'o' }, { id: 'holidays', label: 'Holidays', icon: 'calendar', chord: '1' }, { id: 'ih-orders', label: 'IH Orders', icon: 'orders', chord: 'y' }, { id: 'dtf-prints', label: 'DTF prints', icon: 'purchasing', chord: '7' }, { id: 'tp-orders', label: '3PD Orders', icon: 'orders', chord: 'z' }, { id: 'dtf-3pd', label: '3PD DTF prints', icon: 'purchasing', chord: '6' }, { id: 'pen', label: 'Holding pen', icon: 'warehouse', chord: 'b' }, { id: 'production', label: 'Making today', icon: 'production', chord: 'p' }, { id: 'quality', label: 'Quality', icon: 'check', chord: 'q' },
  { id: 'stock', label: 'Stock', icon: 'stock', chord: 's' }, { id: 'purchasing', label: 'Purchasing', icon: 'purchasing', chord: 'u' }, { id: 'catalogue', label: 'Catalogue', icon: 'labels', chord: '2' }, { id: 'producers', label: 'With decorators', icon: 'producers', chord: 'r' },
  { id: 'goods-in', label: 'Goods in', icon: 'stock', chord: 'i' }, { id: 'ih-goods-in', label: 'IH Goods in', icon: 'stock', chord: '3' }, { id: 'warehouse', label: 'Bins', icon: 'warehouse', chord: 'w' }, { id: 'dispatch', label: 'Pack and send', icon: 'truck', chord: 'd' }, { id: 'stocktake', label: 'Stock-takes', icon: 'stock', chord: 'j' }, { id: 'artwork', label: 'Designs', icon: 'artwork', chord: 'a' }, { id: 'exceptions', label: 'Exceptions', icon: 'exceptions', chord: 'e' },
  { id: 'labels', label: 'Labels', icon: 'labels', chord: 'l' }, { id: 'analytics', label: 'Analytics', icon: 'analytics', chord: 'n' }, { id: 'crew', label: 'Crew', icon: 'user', chord: 'k' }, { id: 'floor', label: 'My machine', icon: 'production', chord: 'f' }, { id: 'wall', label: 'Wall screen', icon: 'analytics', chord: 'z' }, { id: 'waste', label: 'Waste & loss', icon: 'quality', chord: 'x' }, { id: 'control', label: 'Control', icon: 'settings', chord: 'c' }, { id: 'rules', label: 'Order rules', icon: 'settings', chord: 'm' }, { id: 'preprod', label: 'Getting ready', icon: 'production', chord: 'v' }, { id: 'embroidery', label: 'Embroidery', icon: 'artwork', chord: '8' }, { id: 'suppliers', label: 'Suppliers', icon: 'producers', chord: '9' }, { id: 'update-log', label: 'Update log', icon: 'clock', chord: '5' }, { id: 'howto', label: 'How-to videos', icon: 'play', chord: '4' }, { id: 'settings', label: 'Settings', icon: 'settings', chord: 't' }
];
