import { describe, expect, it } from 'vitest';
import { NODES, WIRES, headline, jobLevel, nodeLevel, order, parse, tally, type Check, type Job, type Overview } from './lib';

const ck = (key: string, level: Check['level'], node = 'flow'): Check => ({ key, node, level, title: key, detail: '' });
const job = (o: Partial<Job>): Job => ({ id: 'a', name: 'A', app: 'Flow', node: 'deco', how_often: null, state: 'ok', last_start: null, last_status: null, message: null, runs_24h: 0, fails_24h: 0, fails_7d: 0, no_alert: false, ...o });
const ov = (o: Partial<Overview>): Overview => ({ at: '', history: 'ok', checks: [], workflows: [], failures: [], hours: [], hours_from: 'n8n', recent: [], numbers: { orders_open: 0, problems_open: 0, runs_24h: 0, database_mb: 0, workflows_live: 0 }, visits: [], ...o });

describe('what Root says', () => {
  it('only says all is well when it can see n8n and nothing is wrong', () => {
    expect(headline(ov({ checks: [ck('a', 'ok')] }))).toEqual({ level: 'ok', text: 'All systems running' }); expect(headline(ov({ checks: [ck('a', 'ok'), ck('b', 'note')] })).level).toBe('ok');
    expect(headline(ov({ history: 'no_key', checks: [ck('a', 'ok')] })).level).toBe('look');
    expect(headline(ov({ history: 'silent', checks: [ck('a', 'bad'), ck('b', 'look')] })).text).toBe('1 thing is broken');
    expect(headline(ov({ checks: [ck('a', 'look')] })).text).toBe('Running, 1 thing to look at');
  });
  it('turns the right part of the map red', () => {
    const o = ov({ checks: [ck('a', 'ok')], workflows: [job({ state: 'overdue' }), job({ app: 'Other', node: 'go', state: 'failing' })] });
    expect(nodeLevel(o, 'deco')).toBe('bad'); expect(nodeLevel(o, 'go')).toBe('look'); expect(nodeLevel(o, 'flow')).toBe('ok');
  });
  it('never calls an unseen workflow fine', () => { expect(jobLevel(job({ state: 'unknown' }))).toBe('look'); expect(jobLevel(job({ state: 'unseen' }))).toBe('note'); });
  it('puts the worst first and counts them', () => { const c = [ck('a', 'ok'), ck('b', 'bad'), ck('c', 'look')]; expect(order(c).map((x) => x.key)).toEqual(['b', 'c', 'a']); expect(tally(c)).toBe('1 passed, 1 worth a look, 1 broken'); });
  it('wires only join parts that exist', () => { expect(WIRES.flat().every((k) => NODES[k])).toBe(true); });
});
describe('the command line', () => {
  it('understands its commands', () => {
    expect(parse('  ')).toBeNull(); expect(parse('SCAN')).toEqual({ do: 'scan' }); expect(parse('trace #637154')).toEqual({ do: 'trace', order: '637154' }); expect(parse('skin ice')).toEqual({ do: 'skin', skin: 'ice' }); expect(parse('failures')).toEqual({ do: 'go', view: 'fails' }); expect(parse('exit')).toEqual({ do: 'exit' });
  });
  it('explains anything else', () => { expect(parse('trace')).toMatchObject({ do: 'help' }); expect(parse('trace a,b)')).toMatchObject({ do: 'help' }); expect(parse('delete everything')).toMatchObject({ do: 'help', note: '"delete" is not a command.' }); });
});
