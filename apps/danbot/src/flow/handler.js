// HTTP side of the Flow brain: /flow/chat, /flow/briefing, /flow/watch, /flow/health
import { json, authenticate, limited, cleanHistory } from '../go.js';
import { rpc, queryView } from './db.js';
import { FLOW_BRAIN, dynamicContext } from './prompt.js';
import { flowAgent } from './agent.js';
import { runWatch } from './watch.js';

export const FLOW_VERSION = 'v18';
const today = () => new Date().toLocaleDateString('en-GB', { timeZone: 'Europe/London', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

export async function buildContext(env, user, page) {
  const [role, pulse, mem, ins] = await Promise.all([
    rpc(env, user.token, 'ui_my_role', {}),
    rpc(env, user.token, 'danbot_pulse', {}),
    queryView(env, user.token, 'ui_danbot_memory', { limit: 40 }),
    queryView(env, user.token, 'ui_danbot_insights', { filters: [{ column: 'status', op: 'in', value: ['open', 'seen'] }], limit: 15 })
  ]);
  return dynamicContext({
    user, role: role.ok ? role.data : null, page, today: today(),
    pulse: pulse.ok ? pulse.data : null, memory: mem.ok ? mem.rows : [], insights: ins.ok ? ins.rows : []
  });
}

export async function handleFlow(request, env, path) {
  if (request.method === 'GET' && path === '/flow/health') {
    return json({ ok: true, version: FLOW_VERSION, watcher_login_set: !!(env.DANBOT_EMAIL && env.DANBOT_PASSWORD), email_actions: String(env.DANBOT_EMAIL_ACTIONS || '').toLowerCase() === 'on' });
  }
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  let user;
  try { user = await authenticate(request); } catch (e) { return json({ error: 'Could not check your login. Try again.' }, 503); }
  if (!user) return json({ error: 'Please sign in again.', reply: 'Please sign in to Flow again, then ask me once more.' }, 401);
  if (!env.ANTHROPIC_API_KEY) return json({ error: 'The AI key is not set on the worker.', reply: 'My AI key is not set up yet. Ask Oli to add ANTHROPIC_API_KEY to the worker.' }, 500);

  let body = {};
  try { body = await request.json(); } catch (e) { body = {}; }
  if (limited(user, 60)) return json({ reply: 'Easy, I am getting a lot of questions. Give me a minute and ask again.' }, 429);

  try {
    if (path === '/flow/watch') {
      const role = await rpc(env, user.token, 'ui_my_role', {});
      if (!role.ok || !['admin', 'manager'].includes(role.data)) return json({ error: 'Only managers and admins can run a check.' }, 403);
      const r = await runWatch(env, { token: user.token, forceAi: !!body.ai, source: 'manual' });
      return json(r);
    }

    const ctx = { source: 'chat', tickets: new Set() };
    let message, history;
    if (path === '/flow/briefing') {
      const first = user.name.split(' ')[0];
      message = `Give ${first} a briefing on Flow right now. Start with "Hello ${first}." Cover, in this order and only what matters: anything urgent or overdue, what is at risk in the next three days, what is stuck and who could unstick it, one efficiency idea. Short and sharp, 6 to 10 lines. End with the single most useful thing you could do for them right now.`;
      history = [];
    } else if (path === '/flow/chat') {
      message = String(body.message || body.chatInput || '').trim();
      if (!message) return json({ reply: 'No message received.' }, 400);
      history = cleanHistory(body.history);
    } else return json({ error: 'Not found' }, 404);

    const extra = await buildContext(env, user, body.page);
    const out = await flowAgent(env, user, ctx, FLOW_BRAIN, extra, [...history, { role: 'user', content: message.slice(0, 4000) }]);
    return json({ reply: out.reply, tools: out.tools, actions: out.actions });
  } catch (e) {
    console.error('DAN flow error', e);
    return json({ reply: 'Sorry, something went wrong on my side. Try again in a moment.', error: String((e && e.message) || e).slice(0, 200) }, 500);
  }
}
