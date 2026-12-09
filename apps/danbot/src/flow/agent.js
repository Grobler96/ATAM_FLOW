// The Flow thinking loop: Claude plus tools, a few rounds at most per question.
import { DEFAULT_MODEL } from '../go.js';
import { TOOL_DEFS, runTool } from './tools.js';

const MAX_STEPS = 12;

export async function callClaude(env, system, extra, messages, tools, maxTokens = 2000) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: env.DAN_MODEL || DEFAULT_MODEL, max_tokens: maxTokens,
      system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }].concat(extra ? [{ type: 'text', text: extra }] : []),
      messages, ...(tools ? { tools } : {})
    })
  });
  if (!res.ok) { const t = await res.text(); throw new Error(`AI error ${res.status}: ${t.slice(0, 200)}`); }
  return res.json();
}

export async function flowAgent(env, user, ctx, system, extra, messages) {
  const used = [];
  const acted = [];
  const msgs = messages.slice();
  for (let step = 0; step < MAX_STEPS; step++) {
    const data = await callClaude(env, system, extra, msgs, TOOL_DEFS);
    if (data.stop_reason === 'tool_use') {
      const blocks = data.content.filter((b) => b.type === 'tool_use');
      // actions run one at a time and in order; reads can run together
      const results = [];
      for (const b of blocks) {
        used.push(b.name);
        let out;
        try { out = await runTool(env, user, ctx, b.name, b.input); } catch (e) { out = { ok: false, error: String((e && e.message) || e).slice(0, 200) }; }
        if (b.name === 'flow_do' && out && out.ok && out.done) acted.push({ path: b.input.path, action: b.input.action, what: out.done });
        let text = JSON.stringify(out);
        if (text.length > 30000) text = text.slice(0, 30000) + '...(cut short: narrow the filters)';
        results.push({ type: 'tool_result', tool_use_id: b.id, content: text });
      }
      msgs.push({ role: 'assistant', content: data.content });
      msgs.push({ role: 'user', content: results });
      continue;
    }
    const text = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
    return { reply: text || 'Sorry, I did not get an answer back.', tools: [...new Set(used)], actions: acted };
  }
  return { reply: 'That needed more digging than I could finish in one go. Try asking it in a narrower way?', tools: [...new Set(used)], actions: acted };
}
