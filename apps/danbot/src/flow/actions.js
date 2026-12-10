// Doing things in Flow. Danbot calls the same n8n doors the dashboard uses, with the signed-in person's token, so roles still apply.
// Critical actions are two steps: a preview that shows exactly what will happen and returns a ticket, then a confirm that must carry the
// ticket AND come on a later message from the person (a ticket made in the same turn is refused), so Danbot can never self-approve.
import { findAction } from './catalogue.js';
import { N8N_BASE, rpc } from './db.js';

const TICKET_MINUTES = 10;
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export function stable(v) {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
  return JSON.stringify(v === undefined ? null : v);
}

async function sign(env, text) {
  const secret = env.DANBOT_SIGNING_KEY || env.ANTHROPIC_API_KEY || 'danbot';
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}

export async function makeTicket(env, user, path, action, params, now = Date.now()) {
  const slot = Math.floor(now / 60000) + TICKET_MINUTES;
  const sig = await sign(env, `${user.id}|${path}|${action}|${stable(params)}|${slot}`);
  return `${slot}.${sig.slice(0, 32)}`;
}

export async function checkTicket(env, user, path, action, params, ticket, now = Date.now()) {
  const [slotStr, sig] = String(ticket || '').split('.');
  const slot = Number(slotStr);
  if (!slot || !sig) return false;
  const minute = Math.floor(now / 60000);
  if (slot < minute || slot > minute + TICKET_MINUTES) return false;
  const want = await sign(env, `${user.id}|${path}|${action}|${stable(params)}|${slot}`);
  return want.slice(0, 32) === sig;
}

const emailsOn = (env) => String(env.DANBOT_EMAIL_ACTIONS || '').toLowerCase() === 'on';

function friendlyFailure(status, body) {
  const msg = (body && (body.message || body.error)) || '';
  if (status === 401) return 'You are not signed in to Flow any more. Sign in again.';
  if (status === 403) return msg || 'Your Flow role does not allow that.';
  if (status === 404) return 'That action is not switched on in Flow yet.';
  return msg ? String(msg).slice(0, 300) : `Flow said no (${status}).`;
}

// ctx.tickets: set of tickets made during THIS request (turn). ctx.source: 'chat' | 'watcher'.
export async function doAction(env, user, ctx, input) {
  const path = String(input.path || ''), action = String(input.action || '');
  const params = input.params && typeof input.params === 'object' ? input.params : {};
  const def = findAction(path, action);
  if (!def) return { ok: false, error: `I do not have an action called ${path}/${action}. Use flow_actions to see what I can do.` };
  if (def.risk === 'email' && !emailsOn(env)) {
    return { ok: false, blocked: true, error: 'Sending emails is switched off for now, so I cannot do that. I can draft the wording for you to send yourself.' };
  }
  if (ctx.source === 'watcher') return { ok: false, error: 'Watching runs never take actions on their own.' };

  const critical = def.risk === 'critical' || def.risk === 'email';
  if (critical) {
    if (!input.confirm_ticket) {
      const ticket = await makeTicket(env, user, path, action, params);
      (ctx.tickets = ctx.tickets || new Set()).add(ticket);
      return {
        ok: true, preview: true, needs_confirmation: true, ticket,
        will_do: `${def.what}`, with: params,
        instruction: 'Tell the person in plain words exactly what will happen and ask for a clear yes. Do NOT call this again until they reply with yes in their next message.'
      };
    }
    if (ctx.tickets && ctx.tickets.has(input.confirm_ticket)) {
      return { ok: false, error: 'That needs a yes from the person first. Ask them, then wait for their reply.' };
    }
    if (!(await checkTicket(env, user, path, action, params, input.confirm_ticket))) {
      return { ok: false, error: 'That confirmation has expired or the details changed. Show the preview again.' };
    }
  }

  let status = 0, body = null;
  try {
    const res = await fetch(`${N8N_BASE}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user.token}` },
      body: JSON.stringify({ action, params })
    });
    status = res.status;
    const text = await res.text();
    try { body = text ? JSON.parse(text) : null; } catch (e) { body = { message: text.slice(0, 300) }; }
  } catch (e) {
    return { ok: false, error: 'I could not reach Flow just now. Try again in a minute.' };
  }
  const ok = status >= 200 && status < 300 && !(body && (body.ok === false || body.error));
  // The write is already audited by Flow itself; this keeps Danbot's own trail so people can see what he did and why.
  try { await rpc(env, user.token, 'danbot_log_action', { p_source: ctx.source || 'chat', p_path: path, p_action: action, p_params: params, p_ok: ok, p_result: body && typeof body === 'object' ? body : { value: body } }); } catch (e) { /* the action itself still counts */ }
  if (!ok) return { ok: false, error: friendlyFailure(status, body), status };
  return { ok: true, done: def.what, result: body };
}
