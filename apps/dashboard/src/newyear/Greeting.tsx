import { useEffect } from 'react';
import { greetingDue, isOn, markGreeted } from './season';
import './greeting.css';

/** Happy New Year 2027 over the whole screen, the first time each login opens Flow in 2027. Once only on each device. */
export function NewYearGreeting({ who }: { who: string }) {
  useEffect(() => {
    if (!greetingDue(who) || !isOn()) return;
    let gone = false, wait = 0;
    const ready = () => !document.hidden && !document.querySelector('.boot:not(.gone), [aria-modal="true"]');   // somebody is looking, and nothing else is opening
    const look = async () => {
      if (gone) return; if (!ready()) { wait = window.setTimeout(look, 400); return; }
      try {
        const [m, f] = await Promise.all([import('./burst'), import('@fontsource/alfa-slab-one/files/alfa-slab-one-latin-400-normal.woff2?url')]);
        if (gone || !greetingDue(who)) return; if (!ready()) { wait = window.setTimeout(look, 400); return; }
        markGreeted(who); m.playBurst({ font: f.default });
      } catch { /* it could not be fetched: next time */ }
    };
    wait = window.setTimeout(look, 500);
    return () => { gone = true; clearTimeout(wait); };
  }, [who]);
  return null;
}
