// Root's monitor: reads n8n from the outside. Plain TypeScript with nothing from Deno in it, so the dashboard's tests can run it (apps/dashboard/src/root/monitor.test.ts).
export interface Run { id: string; workflow_id: string; status: string; mode: string | null; started_at: string | null; stopped_at: string | null; node?: string | null; message?: string | null }
export interface Flow { id: string; name: string; alert: boolean; saves: boolean }
export interface Report { n8n_up: boolean; n8n_ms: number | null; history: 'ok' | 'no_key' | 'refused' | 'error'; history_error?: string; workflows?: Flow[]; runs?: Run[]; sites: Site[] }
export interface Site { key: string; name: string; up: boolean; ms: number | null; detail?: string }
export type Get = (url: string, init?: { headers?: Record<string, string> }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

const FAILED = ['error', 'crashed'];
type Raw = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined ? null : String(v));

// Older n8n versions send only "finished"; newer ones send a status.
export function statusOf(r: Raw): string {
  if (typeof r.status === 'string') return r.status;
  if (r.finished === true) return 'success';
  if (r.waitTill) return 'waiting';
  return r.stoppedAt ? 'error' : 'running';
}
export const toRun = (r: Raw): Run => ({ id: String(r.id), workflow_id: String(r.workflowId ?? ''), status: statusOf(r), mode: str(r.mode), started_at: str(r.startedAt), stopped_at: str(r.stoppedAt) });
export function toFlow(w: Raw): Flow {
  const s = (w.settings ?? {}) as Raw; const e = s.errorWorkflow;
  return { id: String(w.id), name: String(w.name), alert: typeof e === 'string' && e !== '' && e !== 'DEFAULT', saves: s.saveDataSuccessExecution !== 'none' };
}
// Only the reason and the step are kept from a failed run, never the order or customer details it was handling.
export function reasonOf(detail: Raw): { node: string | null; message: string | null } {
  const res = ((detail.data as Raw | undefined)?.resultData ?? {}) as Raw; const err = (res.error ?? {}) as Raw;
  return { node: str(res.lastNodeExecuted), message: str(err.message ?? err.description)?.slice(0, 500) ?? null };
}

class Refused extends Error {}
async function read(get: Get, url: string, key: string): Promise<Raw> {
  const r = await get(url, { headers: { 'X-N8N-API-KEY': key, accept: 'application/json' } });
  if (r.status === 401 || r.status === 403) throw new Refused('refused');
  if (!r.ok) throw new Error(`n8n answered ${r.status}`);
  return await r.json() as Raw;
}
async function pages(get: Get, base: string, key: string, max: number, stop: (rows: Raw[]) => boolean): Promise<Raw[]> {
  const out: Raw[] = []; let cursor: string | null = null;
  for (let i = 0; i < max; i++) {
    const j: Raw = await read(get, base + (cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''), key);
    const rows = (Array.isArray(j.data) ? j.data : []) as Raw[]; out.push(...rows); cursor = str(j.nextCursor);
    if (!cursor || stop(rows)) break;
  }
  return out;
}

export async function readN8n(get: Get, base: string, key: string, since: number, pagesMax = 12): Promise<Pick<Report, 'history' | 'history_error' | 'workflows' | 'runs'>> {
  try {
    const flows = await pages(get, `${base}/api/v1/workflows?active=true&excludePinnedData=true&limit=100`, key, 10, () => false);
    const recent = await pages(get, `${base}/api/v1/executions?limit=250`, key, pagesMax, (rows) => rows.some((r) => Number(r.id) <= since));
    // Failures are asked for on their own as well, so a busy spell can never push one out of reach.
    const failed = (await Promise.all(FAILED.map((s) => read(get, `${base}/api/v1/executions?status=${s}&limit=100`, key).then((j) => (Array.isArray(j.data) ? j.data : []) as Raw[])
      .catch((e: unknown) => { if (s === 'crashed') return [] as Raw[]; throw e; })))).flat();
    const runs = new Map<string, Run>(); for (const r of [...recent, ...failed]) { const x = toRun(r); runs.set(x.id, x); }
    const fresh = [...runs.values()].filter((r) => FAILED.includes(r.status) && Number(r.id) >= since).sort((a, b) => Number(b.id) - Number(a.id)).slice(0, 15);
    await Promise.all(fresh.map(async (r) => { try { Object.assign(r, reasonOf(await read(get, `${base}/api/v1/executions/${r.id}?includeData=true`, key))); } catch { /* the failure still counts without its reason */ } }));
    return { history: 'ok', workflows: flows.map(toFlow), runs: [...runs.values()] };
  } catch (e) {
    return e instanceof Refused ? { history: 'refused' } : { history: 'error', history_error: e instanceof Error ? e.message.slice(0, 200) : 'unknown' };
  }
}

export async function ping(get: Get, url: string): Promise<{ up: boolean; ms: number | null; detail?: string }> {
  const t = Date.now();
  try { const r = await get(url); return r.ok ? { up: true, ms: Date.now() - t } : { up: false, ms: null, detail: `answered ${r.status}` }; }
  catch (e) { return { up: false, ms: null, detail: e instanceof Error && /abort|time/i.test(e.name + e.message) ? 'no reply in time' : 'could not be reached' }; }
}

export const SITES: { key: string; name: string; url: string }[] = [
  { key: 'flow', name: 'Flow', url: 'https://grobler96.github.io/ATAM_FLOW/version.json' },
  { key: 'dan', name: 'Danbot', url: 'https://danbotv2.grobleroliver.workers.dev/health' }
];

export async function look(get: Get, n8n: string, key: string | undefined, since: number): Promise<Report> {
  const [up, sites, hist] = await Promise.all([
    ping(get, `${n8n}/healthz`),
    Promise.all(SITES.map(async (s) => ({ key: s.key, name: s.name, ...(await ping(get, s.url)) }))),
    key ? readN8n(get, n8n, key, since) : Promise.resolve({ history: 'no_key' as const })
  ]);
  return { n8n_up: up.up, n8n_ms: up.ms, sites, ...hist };
}
