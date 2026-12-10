import { DANBOT_URL } from '../config';

export interface ChatMsg { role: 'user' | 'assistant'; content: string; actions?: { what: string }[] }
export interface Insight { id: string; kind: string; severity: 'urgent' | 'warn' | 'info' | 'good'; area: string; title: string; detail: string | null; why: string | null; suggested: { say?: string } | null; status: string; last_seen: string }
export interface DanbotAnswer { ok: boolean; reply: string; actions: { what: string }[] }

/** The last few turns, in the shape the worker expects. Errors and empty turns are never sent back. */
export function historyFor(msgs: ChatMsg[]): { role: string; content: string }[] {
  return msgs.filter((m) => m.content.trim()).slice(-10).map((m) => ({ role: m.role, content: m.content }));
}

export const SEVERITY_LABEL: Record<Insight['severity'], string> = { urgent: 'Urgent', warn: 'Needs attention', info: 'Idea', good: 'Good news' };

/** Urgent and needs-attention items are what the badge on the button counts. */
export const badgeCount = (ins: Insight[]): number => ins.filter((i) => i.severity === 'urgent' || i.severity === 'warn').length;

export const configured = (): boolean => /^https:\/\//.test(DANBOT_URL);

export async function askDanbot(token: string, path: 'chat' | 'briefing', message: string, history: ChatMsg[], route: string): Promise<DanbotAnswer> {
  if (!configured()) return { ok: false, reply: 'Danbot is not connected yet.', actions: [] };
  let res: Response;
  try {
    res = await fetch(`${DANBOT_URL}/flow/${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ message, history: historyFor(history), page: { route } })
    });
  } catch {
    return { ok: false, reply: 'I could not reach my brain just now. Check your connection and try again.', actions: [] };
  }
  let body: { reply?: string; actions?: { what: string }[] } = {};
  try { body = await res.json(); } catch { /* not JSON */ }
  if (res.status === 401) return { ok: false, reply: 'Your session has expired. Sign in again, then ask me once more.', actions: [] };
  if (res.status === 429) return { ok: false, reply: body.reply ?? 'Easy, that is a lot of questions. Give me a minute.', actions: [] };
  if (!res.ok && !body.reply) return { ok: false, reply: 'Something went wrong on my side. Try again in a moment.', actions: [] };
  return { ok: res.ok, reply: body.reply ?? 'No answer came back.', actions: body.actions ?? [] };
}
