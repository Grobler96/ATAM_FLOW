import { ymd } from './crew';
import { plural } from './domain';

// Staff holidays: working out who is off, what a request would do to the team, and which days need watching. The database decides what is allowed; this only explains it.
export interface HolTeam { code: string; name: string; min_in: number }
export interface HolPerson { id: string; name: string; team: string; work_days: number[]; days?: number | null; left?: number | null; left_next?: number | null; user_id?: string | null; worker?: boolean; approves?: boolean }
export type HolStatus = 'waiting' | 'approved' | 'declined' | 'cancelled';
export interface HolOff { id: string; person_id: string; from: string; to: string; half: 'am' | 'pm' | null; status: HolStatus; note?: string | null; answer?: string | null; days?: number; crew?: boolean }
export interface HolClosed { day: string; name: string; takes_day: boolean }
export interface HolPage { me: string | null; boss: boolean; today: string; year_start: string; next_start: string; year: { month: number; day: number }; teams: HolTeam[] | null; closed: HolClosed[]; people: HolPerson[]; off: HolOff[] }

const at = (day: string) => new Date(day + 'T12:00:00');
export const addDays = (day: string, n: number): string => { const d = at(day); d.setDate(d.getDate() + n); return ymd(d); };
export const weekday = (day: string): number => ((at(day).getDay() + 6) % 7) + 1;
export const monday = (day: string): string => addDays(day, 1 - weekday(day));
export const dayWords = (day: string): string => at(day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
export const part = (day: string, o: Intl.DateTimeFormatOptions): string => at(day).toLocaleDateString('en-GB', o);
const HALF = { am: 'morning', pm: 'afternoon' };
export const rangeWords = (o: Pick<HolOff, 'from' | 'to' | 'half'>): string => (o.from === o.to ? dayWords(o.from) + (o.half ? `, ${HALF[o.half]}` : '') : `${dayWords(o.from)} to ${dayWords(o.to)}`);
export const daysWords = (n: number): string => (n === 0.5 ? 'half a day' : `${n} ${n === 1 ? 'day' : 'days'}`);
export const list = (words: readonly string[]): string => (words.length < 2 ? words[0] ?? '' : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);
export function span(from: string, to: string): string[] { const out: string[] = []; for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) out.push(d); return out; }

export const closedOn = (p: Pick<HolPage, 'closed'>, day: string): HolClosed | null => p.closed.find((c) => c.day === day) ?? null;
export const worksOn = (p: Pick<HolPage, 'closed'>, who: HolPerson, day: string): boolean => who.work_days.includes(weekday(day)) && !closedOn(p, day);
export const countDays = (p: Pick<HolPage, 'closed'>, who: HolPerson, o: Pick<HolOff, 'from' | 'to' | 'half'>): number => span(o.from, o.to).filter((d) => worksOn(p, who, d)).length * (o.half ? 0.5 : 1);
export const offOn = (off: readonly HolOff[], who: string, day: string, waiting = true): HolOff | null => off.find((o) => o.person_id === who && o.from <= day && o.to >= day && (o.status === 'approved' || (waiting && o.status === 'waiting'))) ?? null;
const allOff = (off: readonly HolOff[], who: string, day: string) => { const o = off.filter((x) => x.person_id === who && x.status === 'approved' && x.from <= day && x.to >= day); return o.some((x) => !x.half) || (o.some((x) => x.half === 'am') && o.some((x) => x.half === 'pm')); };
// How many of a team are in once agreed holidays are taken off. Half a day off still counts as in.
export const inOn = (p: HolPage, team: string, day: string, without?: string): number => p.people.filter((x) => x.team === team && x.id !== without && worksOn(p, x, day) && !allOff(p.off, x.id, day)).length;
export const isShort = (p: HolPage, team: HolTeam, day: string): boolean => !closedOn(p, day) && p.people.some((x) => x.team === team.code && worksOn(p, x, day)) && inOn(p, team.code, day) < team.min_in;

export const SHOPFLOOR = ['make', 'pack'];
// What saying yes would do. Null when there would still be enough people on every day.
export function effectOf(p: HolPage, o: HolOff, dueOn: (day: string) => number): { lead: string; more: string } | null {
  const who = p.people.find((x) => x.id === o.person_id), team = p.teams?.find((t) => t.code === who?.team); if (!who || !team || o.half) return null;
  const bad = span(o.from, o.to).filter((d) => worksOn(p, who, d) && inOn(p, team.code, d, who.id) < team.min_in); if (!bad.length) return null;
  const least = Math.min(...bad.map((d) => inOn(p, team.code, d, who.id))), others = p.people.filter((x) => x.team === team.code && x.id !== who.id && bad.some((d) => allOff(p.off, x.id, d))).map((x) => x.name.split(' ')[0]), due = SHOPFLOOR.includes(team.code) ? bad.reduce((n, d) => n + dueOn(d), 0) : 0;
  const when = bad.length > 3 ? `${bad.length} days from ${dayWords(bad[0])}` : list(bad.map(dayWords));
  return { lead: `${team.name}: ${least === 0 ? 'nobody' : `only ${least}`} left in on ${when}.`, more: `${others.length ? `${list(others)} ${others.length === 1 ? 'is' : 'are'} already off. ` : ''}${due ? `${plural(due, 'order')} ${due === 1 ? 'is' : 'are'} due out then.` : ''}`.trim() };
}
// Days in the next few weeks with too few people in, soonest first.
export function shortDays(p: HolPage, ahead = 56): { day: string; team: HolTeam; left: number }[] {
  return span(p.today, addDays(p.today, ahead)).flatMap((day) => (p.teams ?? []).filter((t) => isShort(p, t, day) && p.people.some((x) => x.team === t.code && allOff(p.off, x.id, day))).map((team) => ({ day, team, left: inOn(p, team.code, day) })));
}
// The columns of a calendar: the days somebody works, so a weekend only shows if one of you works it.
export const calendarDays = (from: string, weeks: number, people: readonly HolPerson[]): string[] => { const w = new Set(people.flatMap((x) => x.work_days)); return span(from, addDays(from, weeks * 7 - 1)).filter((d) => (w.size ? w.has(weekday(d)) : weekday(d) < 6)); };
// What is left in the holiday year a day falls in. Null when nobody has set it, or it is further off than Flow works out.
export const leftFor = (p: HolPage, who: HolPerson, day: string): number | null => (day < p.next_start ? who.left : day < `${Number(p.next_start.slice(0, 4)) + 1}${p.next_start.slice(4)}` ? who.left_next : null) ?? null;
