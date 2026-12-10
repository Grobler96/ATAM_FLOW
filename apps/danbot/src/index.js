// DAN BOT v18. GO (the old dashboard) behaves exactly as v17. Flow is served under /flow/* and by the 15-minute watch cycle.
import go, { json, cors, GO_VERSION, DEFAULT_MODEL } from './go.js';
import { handleFlow, FLOW_VERSION } from './flow/handler.js';
import { runWatch } from './flow/watch.js';

export const WATCH_CRON = '*/15 * * * *';

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors() });
    const path = new URL(request.url).pathname.replace(/\/+$/, '') || '/';
    if (path === '/flow' || path.startsWith('/flow/')) return handleFlow(request, env, path);
    if (request.method === 'GET' && path === '/health') {
      return json({ ok: true, version: 'v18', go: GO_VERSION, flow: FLOW_VERSION, model: env.DAN_MODEL || DEFAULT_MODEL, anthropic_key_set: !!env.ANTHROPIC_API_KEY, stock_key_set: !!env.STOCK_SUPABASE_KEY, watcher_login_set: !!(env.DANBOT_EMAIL && env.DANBOT_PASSWORD) });
    }
    return go.fetch(request, env, ctx);
  },

  // Cron triggers: `*/15 * * * *` runs the Flow watch cycle; the two weekday ones (UTC 06:30 and 07:30) still make the morning call.
  async scheduled(controller, env, ctx) {
    if (controller.cron === WATCH_CRON) {
      ctx.waitUntil(runWatch(env, { source: 'cron' }).then((r) => console.log('watch', JSON.stringify({ ok: r.ok, saved: r.saved, ai: r.ai, error: r.error }))).catch((e) => console.error('watch failed', e)));
      return;
    }
    return go.scheduled(controller, env, ctx);
  }
};
