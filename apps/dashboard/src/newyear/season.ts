import { useSyncExternalStore } from 'react';

// When the New Year look is up, and whether this device has it switched on. After the last day nothing of it is loaded at all.
export const NEW_YEAR = new Date(2027, 0, 1).getTime();
const FROM = new Date(2026, 11, 26).getTime(), UNTIL = new Date(2027, 0, 6).getTime(), KEY = 'atamflow.newyear';

export const inSeason = (now = Date.now()) => now >= FROM && now < UNTIL;
/** New Year's Eve and New Year's Day, when the wall screen gets the countdown too. */
export const isTheNight = (now = Date.now()) => now >= NEW_YEAR - 86_400_000 && now < NEW_YEAR + 86_400_000;
export const isOn = () => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } };
export function setOn(on: boolean) { try { if (on) localStorage.removeItem(KEY); else localStorage.setItem(KEY, 'off'); } catch { /* storage unavailable: it stays as it was */ } window.dispatchEvent(new Event(KEY)); }

/** A screen left open past the last day is told to put the page back. */
export const seasonOver = () => { window.dispatchEvent(new Event(KEY)); };

const listen = (f: () => void) => { window.addEventListener(KEY, f); window.addEventListener('storage', f); return () => { window.removeEventListener(KEY, f); window.removeEventListener('storage', f); }; };
export const useNewYearOn = () => useSyncExternalStore(listen, () => inSeason() && isOn());

// The one-time greeting: from New Year's Day to the end of January, so people who were away over the holidays get it too.
const GREETED = 'atamflow.hny2027.', GREET_UNTIL = new Date(2027, 1, 1).getTime();
export const greetingDue = (who: string, now = Date.now()) => { if (now < NEW_YEAR || now >= GREET_UNTIL) return false; try { return localStorage.getItem(GREETED + who) === null; } catch { return false; } };   // nowhere to remember it: never shown, rather than every time
export const markGreeted = (who: string) => { try { localStorage.setItem(GREETED + who, '1'); } catch { /* storage unavailable */ } };
