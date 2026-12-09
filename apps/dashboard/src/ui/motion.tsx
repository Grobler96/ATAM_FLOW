import { useEffect, useLayoutEffect, useRef, useState } from 'react';

// Shared motion helpers for the Obsidian look. Everything here is cosmetic and switches itself off for people who ask for reduced motion.
export const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/* Remember where the last click or tap was, so a panel can open outward from that exact point. */
const last = { x: 0, y: 0, at: 0 };
export function lastPointer() { return Date.now() - last.at < 1500 ? last : null; }

/* Pointer-driven effects, installed once: the card edge that follows the cursor, and the gentle tilt on [data-tilt] cards. */
export function installPointerEffects() {
  let raf = 0; let px = 0, py = 0, target: EventTarget | null = null;
  const move = (e: PointerEvent) => { px = e.clientX; py = e.clientY; target = e.target; if (!raf) raf = requestAnimationFrame(apply); };
  const apply = () => {
    raf = 0; const t = target as HTMLElement | null; if (!t?.closest) return;
    const lit = t.closest<HTMLElement>('.panel, .kpi, .howto-card, .lit');
    if (lit) { const r = lit.getBoundingClientRect(); lit.style.setProperty('--mx', px - r.left + 'px'); lit.style.setProperty('--my', py - r.top + 'px'); }
    const tilt = t.closest<HTMLElement>('[data-tilt]');
    if (tilt && !reducedMotion()) { const r = tilt.getBoundingClientRect(); const x = (px - r.left) / r.width - 0.5, y = (py - r.top) / r.height - 0.5; tilt.style.transform = `perspective(1200px) rotateX(${(-y * 2.2).toFixed(2)}deg) rotateY(${(x * 3).toFixed(2)}deg)`; }
  };
  const leave = (e: PointerEvent) => { const t = (e.target as HTMLElement).closest?.<HTMLElement>('[data-tilt]'); if (t && !t.contains(e.relatedTarget as Node)) t.style.transform = ''; };
  const down = (e: PointerEvent) => { last.x = e.clientX; last.y = e.clientY; last.at = Date.now(); };
  const key = () => { last.at = 0; };
  window.addEventListener('pointermove', move, { passive: true }); window.addEventListener('pointerout', leave); window.addEventListener('pointerdown', down, true); window.addEventListener('keydown', key, true);
  return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerout', leave); window.removeEventListener('pointerdown', down, true); window.removeEventListener('keydown', key, true); };
}

/* Digits that roll into place, like a mechanical counter. Falls back to plain text for anything that is not a whole number. */
export function Odometer({ value }: { value: number | string }) {
  const text = typeof value === 'number' ? value.toLocaleString('en-GB') : String(value);
  const [armed, setArmed] = useState(false);
  useEffect(() => { const r = requestAnimationFrame(() => requestAnimationFrame(() => setArmed(true))); return () => cancelAnimationFrame(r); }, []);
  // Each digit stays real text (so it can be read, copied and tested); the 0-9 roll is drawn by CSS on top of it.
  return (
    <span className={`odo ${armed ? 'armed' : ''}`}>
      {[...text].map((c, i, all) => /\d/.test(c)
        ? <span key={all.length - i} className="odo-col" style={{ ['--d' as string]: Number(c), transitionDelay: `${i * 90}ms` }}>{c}</span>
        : <span key={'s' + i} className="odo-sep">{c}</span>)}
    </span>
  );
}

/* The opening: the logo draws itself on black, then the screen zooms through it into the dashboard. Once per visit, never in automated tests. */
export function BootIntro() {
  const skip = typeof window === 'undefined' || reducedMotion() || (navigator as Navigator & { webdriver?: boolean }).webdriver || sessionStorage.getItem('atamflow.booted') === '1';
  const [phase, setPhase] = useState<'on' | 'gone' | 'off'>(skip ? 'off' : 'on');
  useEffect(() => {
    if (skip) return; try { sessionStorage.setItem('atamflow.booted', '1'); } catch { /* storage unavailable */ }
    const a = setTimeout(() => setPhase('gone'), 1900), b = setTimeout(() => setPhase('off'), 3200); return () => { clearTimeout(a); clearTimeout(b); };
  }, [skip]);
  if (phase === 'off') return null;
  return (
    <div className={`boot ${phase === 'gone' ? 'gone' : ''}`} aria-hidden="true">
      <svg viewBox="0 0 220 220"><defs><linearGradient id="bg-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#4f8dff" /><stop offset="1" stopColor="#2dd4bf" /></linearGradient></defs>
        <rect className="ln" x="14" y="14" width="192" height="192" rx="42" /><path className="ln ln2" d="M60 172 L110 52 L160 172" /><path className="ln" d="M22 128 C70 128 76 150 110 140 C140 131 150 118 176 118" /></svg>
      <b>ATAM FLOW</b>
    </div>
  );
}

/* Optional, off by default: a soft tone on success and failure. Synthesised, so there is nothing to download. */
const SOUND_KEY = 'atamflow.sound';
let ac: AudioContext | null = null;
export const soundOn = () => { try { return localStorage.getItem(SOUND_KEY) === '1'; } catch { return false; } };
export function setSound(on: boolean) { try { localStorage.setItem(SOUND_KEY, on ? '1' : '0'); } catch { /* storage unavailable */ } window.dispatchEvent(new Event('atamflow:sound')); }
export function useSound() { const [on, set] = useState(soundOn); useEffect(() => { const h = () => set(soundOn()); window.addEventListener('atamflow:sound', h); return () => window.removeEventListener('atamflow:sound', h); }, []); return on; }
export function chime(kind: 'good' | 'bad' | 'tick' = 'good') {
  if (!soundOn() || typeof AudioContext === 'undefined') return;
  try {
    ac ??= new AudioContext(); const t = ac.currentTime;
    const notes = kind === 'good' ? [660, 880] : kind === 'bad' ? [330, 247] : [1200];
    notes.forEach((f, i) => { const o = ac!.createOscillator(), g = ac!.createGain(); o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0, t + i * 0.09); g.gain.linearRampToValueAtTime(kind === 'tick' ? 0.015 : 0.04, t + i * 0.09 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.09 + 0.35); o.connect(g).connect(ac!.destination); o.start(t + i * 0.09); o.stop(t + i * 0.09 + 0.4); });
  } catch { /* audio not available */ }
}

/* Measures the active nav item so one highlight can glide between items instead of each item lighting up on its own. */
export function useGlider(deps: unknown[]) {
  const nav = useRef<HTMLElement>(null); const [box, setBox] = useState<{ y: number; h: number } | null>(null);
  const measure = () => {
    const el = nav.current?.querySelector<HTMLElement>('a[aria-current="page"]');
    setBox((b) => { if (!el) return b ? null : b; const n = { y: el.offsetTop, h: el.offsetHeight }; return b && b.y === n.y && b.h === n.h ? b : n; });
  };
  useLayoutEffect(measure, deps); // eslint-disable-line react-hooks/exhaustive-deps
  // The menu can change height after the first paint (fonts load, badges appear, groups show or hide), so measure again whenever it resizes.
  useEffect(() => { const n = nav.current; if (!n || typeof ResizeObserver === 'undefined') return; const ro = new ResizeObserver(measure); ro.observe(n); void document.fonts?.ready.then(measure); return () => ro.disconnect(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return { nav, box };
}
