import { useId } from 'react';
import { Odometer } from '../ui/motion';
import { navigate } from '../router';

export interface FlowNode { id: string; label: string; count: number; view?: string; hot?: boolean; gold?: boolean }

// The live order-flow map: every open order, laid out along the path it travels. Glowing dots drift along the line, and the busiest
// stage (the bottleneck) pulses amber. Click a stage to open those orders.
const W = 940, XS = [70, 235, 400, 565, 730, 870], YS = [105, 80, 105, 80, 105, 80];
const PATH = 'M70 105 C150 105 150 80 235 80 C320 80 320 105 400 105 C480 105 480 80 565 80 C650 80 650 105 730 105 C810 105 810 80 870 80';

export function OrderFlowMap({ nodes }: { nodes: FlowNode[] }) {
  const uid = useId().replace(/:/g, ''); const pid = `pp${uid}`, gid = `sg${uid}`;
  return (
    <svg className="pipe" viewBox={`0 10 ${W} 165`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={'Order flow: ' + nodes.map((n) => `${n.count} ${n.label}`).join(', ')}>
      <defs><linearGradient id={gid} x1="0" x2="1"><stop offset="0" stopColor="#4f8dff" /><stop offset="1" stopColor="#2dd4bf" /></linearGradient></defs>
      <path id={pid} className="rail1" d={PATH} />
      <path className="rail2" d={PATH} stroke={`url(#${gid})`} />
      <g aria-hidden="true">{Array.from({ length: 9 }, (_, i) => (
        <circle key={i} className="pt" r={i % 3 ? 2.6 : 3.6} opacity={i % 3 ? 0.55 : 0.95}><animateMotion dur="11s" begin={`${-i * 1.22}s`} repeatCount="indefinite"><mpath href={`#${pid}`} /></animateMotion></circle>))}</g>
      {nodes.slice(0, 6).map((n, i) => {
        const up = YS[i] === 80; const tone = n.hot ? '#ffb454' : n.gold ? '#e6c27a' : '#9db8ff';
        return (
          <g key={n.id} className="node" style={{ ['--i' as string]: i }} tabIndex={n.view ? 0 : -1} role={n.view ? 'link' : undefined} onClick={() => n.view && navigate('orders', { view: n.view })} onKeyDown={(e) => { if (n.view && e.key === 'Enter') navigate('orders', { view: n.view }); }}>
            {n.hot && <circle className="halo" cx={XS[i]} cy={YS[i]} r="13" fill="#ffb454" opacity=".35" />}
            <circle cx={XS[i]} cy={YS[i]} r="13" fill="#0b0c10" stroke={tone} strokeWidth="2" />
            <foreignObject x={XS[i] - 50} y={up ? 20 : 45} width="100" height="40"><div className="cnt" style={{ color: n.hot ? '#ffb454' : n.gold ? '#e6c27a' : undefined }}><Odometer value={n.count} /></div></foreignObject>
            <text className="nm" x={XS[i]} y={up ? 120 : 145} textAnchor="middle">{n.label}</text>
          </g>);
      })}
    </svg>
  );
}
