import { describe, expect, it } from 'vitest';
import { badgeCount, historyFor, type ChatMsg, type Insight } from './danbot';

const ins = (severity: Insight['severity']): Insight => ({ id: severity, kind: 'alert', severity, area: 'x', title: 't', detail: null, why: null, suggested: null, status: 'open', last_seen: '' });

describe('Danbot panel helpers', () => {
  it('sends only the last ten non-empty turns', () => {
    const msgs: ChatMsg[] = Array.from({ length: 14 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `m${i}` }));
    msgs.push({ role: 'user', content: '   ' });
    const h = historyFor(msgs);
    expect(h).toHaveLength(10);
    expect(h[h.length - 1].content).toBe('m13');
  });
  it('the badge counts urgent and needs-attention items only', () => {
    expect(badgeCount([ins('urgent'), ins('warn'), ins('info'), ins('good')])).toBe(2);
    expect(badgeCount([])).toBe(0);
  });
});
