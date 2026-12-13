import { useEffect, useRef, useState } from 'react';
import { countdownWords, setXmas, untilChristmas, useXmas } from '../lib/xmas';
import './xmas.css';

const reduced = (): boolean => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// "Merry Christmas" and the countdown, across the top of the page.
export function XmasBanner() {
  const on = useXmas(); const [now, setNow] = useState(() => new Date());
  // The rest of the look (snow on the cards) hangs off this attribute on the page.
  useEffect(() => { const el = document.documentElement; if (on) el.setAttribute('data-xmas', 'on'); else el.removeAttribute('data-xmas'); return () => el.removeAttribute('data-xmas'); }, [on]);
  useEffect(() => { if (!on) return; setNow(new Date()); const t = window.setInterval(() => setNow(new Date()), 1000); return () => window.clearInterval(t); }, [on]);
  if (!on) return null;
  const c = untilChristmas(now);
  return (
    <div className="xmas-banner" role="status" data-testid="xmas-banner">
      <Penguin side="left" />
      <span className="xmas-tree" aria-hidden="true">🎄</span>
      <b className="xmas-title">Merry Christmas</b>
      <span className="xmas-count">{countdownWords(c)}</span>
      <span className="xmas-tree" aria-hidden="true">🎁</span>
      <Penguin side="right" />
    </div>
  );
}

// Santa on his sleigh crosses the screen every minute or so, at a random height, going left to right or right to left. He never blocks a click.
export function Santa() {
  const on = useXmas(); const [flight, setFlight] = useState<{ id: number; top: number; rtl: boolean } | null>(null);
  useEffect(() => {
    if (!on || reduced()) { setFlight(null); return; }
    let timer = 0; let id = 0; let alive = true;
    const next = (ms: number) => { timer = window.setTimeout(() => { if (!alive) return; id += 1; setFlight({ id, top: 12 + Math.random() * 50, rtl: Math.random() < 0.5 }); timer = window.setTimeout(() => { if (!alive) return; setFlight(null); next(45000 + Math.random() * 60000); }, 16000); }, ms); };
    next(6000 + Math.random() * 6000);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [on]);
  if (!on || !flight) return null;
  return (
    <div className={`xmas-santa ${flight.rtl ? 'rtl' : ''}`} style={{ top: `${flight.top}vh` }} key={flight.id} aria-hidden="true" data-testid="xmas-santa">
      <div className="xmas-bob">
        <svg viewBox="0 0 260 110" width="220" height="93" xmlns="http://www.w3.org/2000/svg">
          {/* reindeer */}
          <g fill="#8b5a2b"><ellipse cx="38" cy="58" rx="22" ry="11" /><rect x="22" y="64" width="4" height="22" rx="2" /><rect x="50" y="64" width="4" height="22" rx="2" /><ellipse cx="14" cy="44" rx="9" ry="7" /></g>
          <circle cx="7" cy="43" r="3" fill="#ff3b30" />
          <path d="M12 38 L6 24 M12 38 L18 26 M6 24 L2 20 M18 26 L22 22" stroke="#6b4423" strokeWidth="2" fill="none" strokeLinecap="round" />
          {/* reins */}
          <path d="M52 56 C 90 50, 100 62, 128 66" stroke="#facc15" strokeWidth="1.6" fill="none" />
          {/* sleigh */}
          <path d="M112 62 L206 62 C 220 62, 228 52, 226 40 C 214 52, 200 54, 188 54 L120 54 Z" fill="#c1121f" />
          <path d="M104 86 C 150 94, 200 94, 232 80 C 238 78, 236 70, 228 72 C 200 84, 150 82, 108 76 Z" fill="#facc15" />
          <rect x="140" y="62" width="4" height="20" fill="#a67c00" /><rect x="190" y="62" width="4" height="20" fill="#a67c00" />
          {/* Santa */}
          <circle cx="170" cy="36" r="10" fill="#fcd9b6" />
          <path d="M160 32 Q 170 14 182 32 Z" fill="#e11d2e" /><circle cx="184" cy="30" r="4" fill="#fff" />
          <path d="M162 42 Q 170 58 178 42 Z" fill="#fff" />
          <rect x="156" y="44" width="28" height="18" rx="6" fill="#e11d2e" />
          {/* gifts */}
          <rect x="196" y="40" width="14" height="14" fill="#2dd4bf" /><path d="M203 40 V54 M196 47 H210" stroke="#fff" strokeWidth="2" />
          <rect x="120" y="42" width="12" height="12" fill="#4f8dff" /><path d="M126 42 V54 M120 48 H132" stroke="#fff" strokeWidth="2" />
        </svg>
      </div>
    </div>
  );
}

// A small button for the top bar: the theme is on for everyone until they switch it off.
export function XmasToggle() {
  const on = useXmas();
  return (
    <button type="button" className={`btn xmas-toggle ${on ? 'on' : ''}`} aria-pressed={on} aria-label={on ? 'Christmas theme is on. Switch it off' : 'Christmas theme is off. Switch it on'} title={on ? 'Christmas theme: on' : 'Christmas theme: off'} onClick={() => setXmas(!on)}>
      <span aria-hidden="true">🎄</span><span className="hide-m"> {on ? 'On' : 'Off'}</span>
    </button>
  );
}

// A penguin in a Santa hat in each top corner. They stand on the banner, so they never cover anything on the page.
function Penguin({ side }: { side: 'left' | 'right' }) {
  return (
    <svg className={`xmas-penguin ${side}`} viewBox="0 0 64 80" width="40" height="50" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
      <g className="xmas-sway">
        <ellipse cx="32" cy="50" rx="19" ry="23" fill="#15181d" />
        <ellipse cx="32" cy="54" rx="12" ry="17" fill="#f5f7fa" />
        <circle cx="32" cy="28" r="14" fill="#15181d" />
        <circle cx="26" cy="27" r="3.4" fill="#fff" /><circle cx="38" cy="27" r="3.4" fill="#fff" /><circle cx="26.6" cy="27.4" r="1.4" fill="#111" /><circle cx="37.4" cy="27.4" r="1.4" fill="#111" />
        <path d="M27 33 L37 33 L32 40 Z" fill="#f59e0b" />
        <path d="M17 46 C8 50 8 62 14 66 C16 58 18 52 21 48 Z" fill="#15181d" /><path d="M47 46 C56 50 56 62 50 66 C48 58 46 52 43 48 Z" fill="#15181d" />
        <path d="M18 70 Q24 76 30 70 Z M34 70 Q40 76 46 70 Z" fill="#f59e0b" />
        <path d="M22 44 Q32 50 42 44 L42 48 Q32 54 22 48 Z" fill="#15803d" />
        <path d="M19 19 Q32 -4 46 19 Z" fill="#e11d2e" /><rect x="17" y="16" width="31" height="6" rx="3" fill="#fff" /><circle cx="48" cy="6" r="4.5" fill="#fff" />
      </g>
    </svg>
  );
}

// Snow falling behind the cursor and over the page: small, sparse and see-through, and it never takes a click. Not drawn for people who prefer reduced motion.
export function Snowfall() {
  const on = useXmas(); const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current; if (!on || !cv || reduced()) return;
    const ctx = cv.getContext('2d'); if (!ctx) return;
    let w = 0, h = 0, raf = 0;
    const size = () => { w = cv.width = window.innerWidth; h = cv.height = window.innerHeight; };
    size(); window.addEventListener('resize', size);
    const flakes = Array.from({ length: 90 }, () => ({ x: Math.random() * w, y: Math.random() * h, r: 1 + Math.random() * 2.4, v: 0.35 + Math.random() * 0.9, d: Math.random() * Math.PI * 2, a: 0.35 + Math.random() * 0.45 }));
    const tick = () => {
      ctx.clearRect(0, 0, w, h);
      for (const f of flakes) {
        f.y += f.v; f.d += 0.012; f.x += Math.sin(f.d) * 0.45;
        if (f.y > h + 4) { f.y = -4; f.x = Math.random() * w; }
        if (f.x > w + 4) f.x = -4; else if (f.x < -4) f.x = w + 4;
        ctx.beginPath(); ctx.fillStyle = `rgba(255,255,255,${f.a})`; ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', size); };
  }, [on]);
  if (!on || reduced()) return null;
  return <canvas ref={ref} className="xmas-snow" aria-hidden="true" data-testid="xmas-snow" />;
}
