// Root's monitor. Runs every 5 minutes from the database timer, or when the owner presses "Run full scan". It only reads n8n and the sites; it changes nothing there.
// Who may start it: the timer (with the key from the vault) or the owner signed in with a phone code. Deploy with verify_jwt off, because it checks both itself.
// Secret to set on the project: N8N_API_KEY.
import { look, type Get } from './read.ts';

declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Promise<Response>): void };
const N8N = 'https://atamcpi.app.n8n.cloud', APP = 'https://grobler96.github.io';
const URL_ = Deno.env.get('SUPABASE_URL')!, SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const cors = { 'access-control-allow-origin': APP, 'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info', 'access-control-allow-methods': 'POST, OPTIONS', vary: 'origin' };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } });

async function rpc(fn: string, args: unknown, bearer: string, apikey: string) {
  const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey, authorization: `Bearer ${bearer}`, 'content-type': 'application/json' }, body: JSON.stringify(args) });
  if (!r.ok) throw new Error(`${fn} answered ${r.status}`);
  return await r.json();
}
async function allowed(req: Request): Promise<boolean> {
  const key = req.headers.get('x-root-key');
  if (key) return await rpc('root_key_ok', { p_key: key }, SERVICE, SERVICE) === true;
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return false;
  return (await rpc('root_access', {}, token, ANON) as { in?: boolean }).in === true;
}
const get: Get = (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(15000) });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return reply({ ok: false, error: 'not allowed' }, 405);
  if (!await allowed(req).catch(() => false)) return reply({ ok: false, error: 'not allowed' }, 401);
  try {
    const since = Number(await rpc('root_cursor', {}, SERVICE, SERVICE)) || 0;
    const report = await look(get, N8N, Deno.env.get('N8N_API_KEY'), since);
    const saved = await rpc('root_ingest', { p: report }, SERVICE, SERVICE);
    return reply({ ok: true, history: report.history, runs: saved.runs });
  } catch (e) {
    console.error('root-monitor', e instanceof Error ? e.message : e);
    return reply({ ok: false, error: 'The check could not finish.' }, 500);
  }
});
