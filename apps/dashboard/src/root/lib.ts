// A note is a known blind spot: worth saying, but not something that needs doing, so it never turns the headline amber.
export type Level = 'ok' | 'note' | 'look' | 'bad';
export interface Check { key: string; node: string; level: Level; title: string; detail: string }
export interface Job { id: string; name: string; app: 'Flow' | 'GO' | 'Other'; node: string; how_often: string | null; state: 'ok' | 'failing' | 'overdue' | 'off' | 'waiting' | 'unseen' | 'unknown'; last_start: string | null; last_status: string | null; message: string | null; runs_24h: number; fails_24h: number; fails_7d: number; no_alert: boolean }
export interface Failure { id: string; name: string; at: string; node: string | null; message: string | null; by_hand: boolean | null; alerted: boolean; recovered: boolean }
export interface Overview {
  at: string; history: 'ok' | 'no_key' | 'refused' | 'error' | 'never' | 'silent'; checks: Check[]; workflows: Job[]; failures: Failure[]; hours: { at: string; runs: number; failed: number }[]; hours_from: 'n8n' | 'flow';
  recent: { id: string | number; at: string; name: string; status: string }[]; numbers: { orders_open: number; problems_open: number; runs_24h: number; database_mb: number; workflows_live: number }; visits: { first_at: string; last_at: string; this_one: boolean | null }[];
}
const RANK: Record<Level, number> = { ok: 0, note: 1, look: 2, bad: 3 };
export const worst = (ls: Level[]): Level => ls.reduce<Level>((a, b) => (RANK[b] > RANK[a] ? b : a), 'ok');

export const NODES: Record<string, { x: number; y: number; name: string; sub: string }> = {
  deco: { x: 130, y: 70, name: 'DecoNetwork', sub: 'orders and stock' }, drive: { x: 130, y: 210, name: 'Google Drive', sub: 'artwork files' }, sup: { x: 130, y: 350, name: 'Suppliers', sub: 'orders and stock' },
  n8n: { x: 450, y: 70, name: 'n8n', sub: 'runs the workflows' }, db: { x: 450, y: 210, name: 'Database', sub: 'holds everything' }, dan: { x: 450, y: 350, name: 'Danbot', sub: 'watches Flow' },
  flow: { x: 770, y: 70, name: 'Flow', sub: 'the workshop' }, go: { x: 770, y: 210, name: 'ATAM GO', sub: 'the office' }, xero: { x: 770, y: 350, name: 'Xero', sub: 'accounts' }
};
export const WIRES: [string, string][] = [['deco', 'n8n'], ['drive', 'n8n'], ['n8n', 'db'], ['sup', 'db'], ['db', 'flow'], ['db', 'go'], ['dan', 'db'], ['go', 'xero']];

const BAD_JOB: Job['state'][] = ['failing', 'overdue', 'off'];
export const jobLevel = (j: Job): Level => (BAD_JOB.includes(j.state) ? (j.app === 'Other' ? 'look' : 'bad') : j.state === 'ok' ? 'ok' : j.state === 'unseen' ? 'note' : 'look');
export const STATE: Record<Job['state'], string> = { ok: 'Fine', failing: 'Last run failed', overdue: 'Should have run by now', off: 'Switched off', waiting: 'No run seen yet', unseen: 'Keeps no history', unknown: 'Cannot see yet' };
// A part of the map is as healthy as its own checks and the workflows that feed it. Workflows Root cannot see are not counted as fine: the n8n box carries that warning.
export function nodeLevel(o: Overview, node: string): Level {
  return worst([...o.checks.filter((c) => c.node === node && c.level !== 'note').map((c) => c.level), ...o.workflows.filter((j) => j.node === node && BAD_JOB.includes(j.state)).map(jobLevel)]);
}
export function headline(o: Overview): { level: Level; text: string } {
  const bad = o.checks.filter((c) => c.level === 'bad').length, look = o.checks.filter((c) => c.level === 'look').length;
  if (bad) return { level: 'bad', text: bad === 1 ? '1 thing is broken' : `${bad} things are broken` };
  if (o.history !== 'ok') return { level: 'look', text: 'n8n history not connected' };
  if (look) return { level: 'look', text: look === 1 ? 'Running, 1 thing to look at' : `Running, ${look} things to look at` };
  return { level: 'ok', text: 'All systems running' };
}
export const tally = (cs: Check[]): string => {
  const n = (l: Level) => cs.filter((c) => c.level === l).length;
  return `${n('ok')} passed, ${n('note') ? `${n('note')} ${n('note') === 1 ? 'note' : 'notes'}, ` : ''}${n('look')} worth a look, ${n('bad') ? `${n('bad')} broken` : 'nothing broken'}`;
};
export const order = (cs: Check[]): Check[] => [...cs].sort((a, b) => RANK[b.level] - RANK[a.level]);

export function ago(iso: string | null, now = Date.now()): string {
  if (!iso) return 'never'; const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60000));
  if (m < 2) return 'just now'; if (m < 100) return `${m} minutes ago`; const h = Math.round(m / 60); return h < 36 ? `${h} hours ago` : `${Math.round(h / 24)} days ago`;
}
export const when = (iso: string): string => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const clock = (iso: string | number): string => new Date(iso).toLocaleTimeString('en-GB');
export const words = (s: string | null): string => (s ? s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) : 'Not set');

export type View = 'map' | 'vitals' | 'scan' | 'fails' | 'access';
export type Skin = '' | 'ice' | 'red';
export type Command = { do: 'go'; view: View } | { do: 'scan' } | { do: 'trace'; order: string } | { do: 'skin'; skin: Skin } | { do: 'exit' } | { do: 'help'; note?: string };
export const HELP = 'scan, map, workflows, failures, access, trace 637154, skin green, skin ice, skin red, exit';
export function parse(line: string): Command | null {
  const t = line.trim().toLowerCase(); if (!t) return null; const [w, a = ''] = t.split(/\s+/);
  if (/^(scan|diag|diagnostics)$/.test(w)) return { do: 'scan' };
  if (/^(map|home)$/.test(w)) return { do: 'go', view: 'map' };
  if (/^(workflows?|vitals|jobs|status)$/.test(w)) return { do: 'go', view: 'vitals' };
  if (/^(failures?|fails?|errors?)$/.test(w)) return { do: 'go', view: 'fails' };
  if (w === 'access') return { do: 'go', view: 'access' };
  if (/^(exit|logout|quit)$/.test(w)) return { do: 'exit' };
  if (w === 'trace') { const n = a.replace(/^#/, ''); return /^[a-z0-9-]{3,20}$/.test(n) ? { do: 'trace', order: n.toUpperCase() } : { do: 'help', note: 'Type trace and an order number, such as trace 637154.' }; }
  if (w === 'skin') return a === 'ice' || a === 'red' ? { do: 'skin', skin: a } : a === '' || a === 'green' ? { do: 'skin', skin: '' } : { do: 'help', note: 'Colours: green, ice or red.' };
  return w === 'help' ? { do: 'help' } : { do: 'help', note: `"${w.slice(0, 30)}" is not a command.` };
}
