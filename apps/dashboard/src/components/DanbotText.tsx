import { useEffect, useState, type ReactNode } from 'react';

const reduced = (): boolean => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** **bold** only; everything else is plain text, so nothing from the model is ever treated as HTML. */
function inline(line: string): ReactNode[] {
  return line.split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map((p, i) => (p.startsWith('**') && p.endsWith('**') ? <strong key={i}>{p.slice(2, -2)}</strong> : <span key={i}>{p}</span>));
}

/** Paragraphs, "- " / "• " bullets, and a few lines of bold. */
export function RichText({ text }: { text: string }) {
  const out: ReactNode[] = []; let list: string[] = [];
  const flush = () => { if (list.length) { out.push(<ul key={`u${out.length}`}>{list.map((l, i) => <li key={i}>{inline(l)}</li>)}</ul>); list = []; } };
  text.split('\n').forEach((raw, i) => {
    const l = raw.trim();
    const b = /^([-•*]|\d+[.)])\s+(.*)$/.exec(l);
    if (b) { list.push(b[2]); return; }
    flush();
    if (!l) return;
    const h = /^#{1,3}\s+(.*)$/.exec(l);
    out.push(h ? <h5 key={i}>{inline(h[1])}</h5> : <p key={i}>{inline(l)}</p>);
  });
  flush();
  return <>{out}</>;
}

/** Types the newest answer out quickly so it feels alive. Older messages and reduced-motion users get it at once. */
export function Reveal({ text, animate, onTick }: { text: string; animate: boolean; onTick?: () => void }) {
  const [n, setN] = useState(animate && !reduced() ? 0 : text.length);
  useEffect(() => {
    if (n >= text.length) return;
    let raf = 0; let last = performance.now(); let at = n;
    const step = (t: number) => {
      at = Math.min(text.length, at + Math.max(2, Math.round(((t - last) / 1000) * 900))); last = t;
      setN(at); onTick?.();
      if (at < text.length) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  return <RichText text={n >= text.length ? text : text.slice(0, n)} />;
}
