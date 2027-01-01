import { Logo } from '../components/Logo';
import { useGlider } from '../ui/motion';
import { Icon } from '../ui/Icon';
import { href, NAV, type Route } from '../router';
import { useView } from '../data/store';
import { useItemsToSetUp } from '../data/catalogue';
import type { ExceptionRow } from '../types';
import type { PenRow } from '../lib/pen';
import { needsPo } from '../lib/poCheck';
import { useHolidaysWaiting } from '../data/holidays';

export function Sidebar({ route, collapsed, onToggle }: { route: Route; collapsed: boolean; onToggle: () => void }) {
  const ex = useView<ExceptionRow>('ui_exceptions');
  const setUp = useItemsToSetUp();   // items on orders with no supplier linked
  const noPo = useView<PenRow>('ui_pen').rows.filter(needsPo).length;
  const holidays = useHolidaysWaiting().length;   // only for somebody who can answer
  const critical = ex.rows.filter((e) => e.severity === 'critical').length;
  const at = route.path[0] ?? 'home', current = at === 'embroidery' ? 'artwork' : at;   // Embroidery is reached from Designs
  const { nav, box } = useGlider([current, collapsed]);
  const groups: [string, string[]][] = [['Operate', ['home', 'orders', 'holidays']], ['Getting ready', ['preprod', 'artwork', 'dtf-prints', 'pen', 'exceptions']], ['Making and sending', ['production', 'floor', 'wall', 'dispatch', 'producers', 'warehouse']], ['In house', ['ih-orders', 'ih-goods-in', 'crew', 'quality']], ['Third parties & floor', ['tp-orders', 'dtf-3pd', 'labels']], ['Stock & buying', ['stock', 'purchasing', 'goods-in', 'suppliers', 'catalogue', 'stocktake']], ['Control', ['waste', 'analytics', 'control', 'rules', 'update-log', 'howto', 'settings']]];
  return (
    <aside className="sidebar" aria-label="Main navigation">
      <div className="brand"><Logo size={34} /></div>
      <nav className="nav" ref={nav}>{box && <span className="nav-glider" aria-hidden="true" style={{ transform: `translateY(${box.y}px)`, height: box.h }} />}
        {groups.map(([label, ids]) => (<div key={label} style={{ display: 'contents' }}><div className="nav-label">{label}</div>
          {ids.map((id) => { const n = NAV.find((x) => x.id === id)!; return (
            <a key={id} href={href(id === 'home' ? '' : id)} aria-current={current === id ? 'page' : undefined} title={n.label}><Icon name={n.icon} size={18} /><span className="lbl">{n.label}</span>{id === 'exceptions' && critical > 0 && <span className="badge num" aria-label={`${critical} critical`}>{critical}</span>}{id === 'pen' && noPo > 0 && <span className="badge num" aria-label={`${noPo} need a PO number`}>{noPo}</span>}{id === 'holidays' && holidays > 0 && <span className="badge num" aria-label={`${holidays} waiting for an answer`}>{holidays}</span>}{id === 'catalogue' && setUp.rows.length > 0 && <span className="badge num" aria-label={`${setUp.rows.length} need a supplier`}>{setUp.rows.length}</span>}</a>); })}</div>))}
      </nav>
      <div className="side-foot"><button className="btn ghost" onClick={onToggle} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title="Collapse sidebar"><Icon name="panel" /><span className="lbl">Collapse</span></button></div>
    </aside>
  );
}
