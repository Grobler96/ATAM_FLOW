// Reads the n8n action workflow exports (n8n/workflows/*.json) and lists every action each webhook accepts:
// path, action name, the database function it calls, the parameters it reads, who may do it, and the plain-words result.
// Used to keep Danbot's action catalogue honest. Run: node apps/danbot/scripts/extract-actions.mjs [--json]
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'n8n', 'workflows');
const out = [];
for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
  const wf = JSON.parse(readFileSync(join(dir, f), 'utf8'));
  const hook = wf.nodes.find((n) => n.type.endsWith('.webhook'));
  const code = wf.nodes.find((n) => n.type.endsWith('.code') && /switch \(req\.action\)|const map\s*=/.test(n.parameters.jsCode || ''));
  if (!hook || !code) continue;
  const path = hook.parameters.path.replace(/^atam-flow\//, '');
  const verify = wf.nodes.find((n) => n.type.endsWith('.executeWorkflow') && /allowedRoles/.test(JSON.stringify(n.parameters)));
  const roles = verify ? (JSON.stringify(verify.parameters).match(/\[[^\]]*\]/g) || []).map((s) => s.replace(/\\"/g, '"')).pop() : '[]';
  const js = code.parameters.jsCode;
  const actions = [];
  if (/switch \(req\.action\)/.test(js)) {
    const parts = js.split(/\n\s*case '/).slice(1);
    for (const part of parts) {
      const name = part.slice(0, part.indexOf("'"));
      const body = part.split(/\n\s*(?:default:)/)[0];
      const rpc = (body.match(/ok\('(\w+)'/) || [])[1];
      const note = (body.match(/,\s*'([^']*)'\);?\s*$/m) || [])[1] || '';
      const params = [...new Set([...body.matchAll(/\bp\.(\w+)/g)].map((m) => m[1]))];
      const gates = [...body.matchAll(/if \(!(\w+)(?:\([^)]*\))?\) return bad\('([^']*)'/g)].map((m) => m[1]);
      const roleMsg = (body.match(/return bad\('(Only [^']*)'/) || [])[1] || '';
      actions.push({ action: name, rpc, params, who: roleMsg, gates, note });
    }
  } else {
    for (const m of js.matchAll(/^\s*(\w+):\s*\{\s*rpc:\s*'(\w+)',\s*body:\s*\{(.*?)\}\s*(,\s*(?:seniorOnly|sender|alloc)[^}]*)?\}/gm)) {
      actions.push({ action: m[1], rpc: m[2], params: [...new Set([...m[3].matchAll(/\bp\.(\w+)/g)].map((x) => x[1]))], who: /seniorOnly/.test(m[4] || '') ? 'Only a manager or admin' : '', note: '' });
    }
  }
  out.push({ file: f, path, roles, actions });
}
if (process.argv.includes('--json')) console.log(JSON.stringify(out, null, 1));
else for (const w of out) { console.log(`\n## ${w.path}  (${w.file})  roles ${w.roles}`); for (const a of w.actions) console.log(`  ${a.action} -> ${a.rpc}  params: ${a.params.join(', ')}${a.who ? '  [' + a.who + ']' : ''}`); }
