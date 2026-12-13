import { useSyncExternalStore } from 'react';

// The Christmas theme: a banner with a countdown and Santa flying past now and then. It is only a look: nothing in the data changes.
// On by default, and each person can switch it off from the top bar; the choice is kept on that device.
export interface Countdown { days: number; hours: number; minutes: number; seconds: number; today: boolean }

// Time left until the start of Christmas Day (00:00 on 25 December, the viewer's own clock). On Christmas Day itself it says so; from Boxing Day it counts to next year.
export function untilChristmas(now: Date): Countdown {
  const y = now.getFullYear();
  const day = new Date(y, 11, 25);
  if (now.getTime() >= day.getTime() && now.getTime() < new Date(y, 11, 26).getTime()) return { days: 0, hours: 0, minutes: 0, seconds: 0, today: true };
  const target = now.getTime() < day.getTime() ? day : new Date(y + 1, 11, 25);
  const total = Math.max(0, Math.floor((target.getTime() - now.getTime()) / 1000));
  return { days: Math.floor(total / 86400), hours: Math.floor((total % 86400) / 3600), minutes: Math.floor((total % 3600) / 60), seconds: total % 60, today: false };
}

const two = (n: number) => String(n).padStart(2, '0');
export function countdownWords(c: Countdown): string {
  if (c.today) return 'It is Christmas Day!';
  return `${c.days} ${c.days === 1 ? 'day' : 'days'} ${two(c.hours)}:${two(c.minutes)}:${two(c.seconds)} to go`;
}

/* The on/off choice. */
const KEY = 'atamflow.xmas';
const listeners = new Set<() => void>();
let memory: boolean | null = null;
export function xmasOn(): boolean {
  try { const v = localStorage.getItem(KEY); if (v === 'on') return true; if (v === 'off') return false; } catch { /* storage unavailable */ }
  return memory ?? true;
}
export function setXmas(on: boolean): void {
  memory = on;
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* storage unavailable: the choice lasts until reload */ }
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useXmas = (): boolean => useSyncExternalStore(subscribe, xmasOn, () => true);
