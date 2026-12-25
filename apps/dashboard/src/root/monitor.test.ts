import { describe, expect, it } from 'vitest';
import { look, readN8n, reasonOf, statusOf, toFlow, type Get } from '../../../../supabase/functions/root-monitor/read';

const res = (b: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(b) });
const run = (id: number, status = 'success') => ({ id, workflowId: 'w1', status, mode: 'trigger', startedAt: '2026-12-25T10:00:00Z', stoppedAt: '2026-12-25T10:00:05Z' });
// A pretend n8n: two pages of runs, one failure
function n8n(over: (u: string) => ReturnType<Get> | null = () => null) {
  const asked: string[] = [];
  const get: Get = (u) => { asked.push(u); const o = over(u); if (o) return o;
    if (u.includes('/workflows')) return res({ data: [{ id: 'w1', name: 'One', settings: { errorWorkflow: 'x' } }], nextCursor: null });
    if (u.includes('includeData')) return res({ id: 9, data: { resultData: { lastNodeExecuted: 'Send', error: { message: 'timed out' }, runData: { Send: [{ customer: 'Private Ltd' }] } } } });
    if (u.includes('status=error')) return res({ data: [run(9, 'error'), run(2, 'error')], nextCursor: null });
    if (u.includes('status=crashed')) return res({}, 400);
    return u.includes('cursor=') ? res({ data: [run(5), run(4)], nextCursor: 'more' }) : res({ data: [run(10), run(9, 'error')], nextCursor: 'p2' }); };
  return { get, asked };
}

describe('reading n8n', () => {
  it('pages back to where it left off, and no further', async () => {
    const { get, asked } = n8n(); const r = await readN8n(get, 'https://n', 'k', 5);
    expect(r.history).toBe('ok'); expect(r.runs?.map((x) => x.id).sort()).toEqual(['10', '2', '4', '5', '9']); expect(asked.filter((u) => u.includes('limit=250'))).toHaveLength(2);
  });
  it('looks up the reason for new failures only, and keeps none of the data', async () => {
    const { get, asked } = n8n(); const r = await readN8n(get, 'https://n', 'k', 5);
    expect(asked.filter((u) => u.includes('includeData'))).toHaveLength(1); expect(r.runs?.find((x) => x.id === '9')).toMatchObject({ status: 'error', node: 'Send', message: 'timed out' }); expect(JSON.stringify(r)).not.toContain('Private Ltd');
  });
  it('says when the key is refused or n8n breaks, instead of reporting no runs', async () => {
    expect(await readN8n(n8n(() => res({}, 401)).get, 'https://n', 'k', 0)).toEqual({ history: 'refused' });
    expect(await readN8n(n8n(() => res({}, 500)).get, 'https://n', 'k', 0)).toEqual({ history: 'error', history_error: 'n8n answered 500' });
  });
  it('a failure still counts when its reason cannot be read', async () => { const r = await readN8n(n8n((u) => (u.includes('includeData') ? res({}, 404) : null)).get, 'https://n', 'k', 5); expect(r.history).toBe('ok'); expect(r.runs?.find((x) => x.id === '9')?.status).toBe('error'); });
  it('works without a key: only the front doors are knocked on', async () => { const { get, asked } = n8n(); const r = await look(get, 'https://n', undefined, 0); expect(r.history).toBe('no_key'); expect(r.n8n_up).toBe(true); expect(r.runs).toBeUndefined(); expect(asked.some((u) => u.includes('/api/'))).toBe(false); });
  it('reports a site that does not answer', async () => { const r = await look((u) => (u.includes('/health') && !u.includes('healthz') ? Promise.reject(new Error('refused')) : res({})), 'https://n', undefined, 0); expect(r.sites.find((s) => s.key === 'dan')).toMatchObject({ up: false, detail: 'could not be reached' }); });
  it('reads old and new shapes', () => { expect(statusOf({ finished: true })).toBe('success'); expect(statusOf({ finished: false, stoppedAt: 'x' })).toBe('error'); expect(statusOf({ finished: false })).toBe('running'); expect(toFlow({ id: 1, name: 'n' })).toEqual({ id: '1', name: 'n', alert: false, saves: true }); expect(reasonOf({})).toEqual({ node: null, message: null }); });
});
