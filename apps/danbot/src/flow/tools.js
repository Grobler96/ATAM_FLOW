// The tools Danbot can use inside Flow.
import { rpc, queryView, viewCatalogue, aggregate, isView } from './db.js';
import { searchKnowledge } from './knowledge.js';
import { listActions } from './catalogue.js';
import { doAction } from './actions.js';

const FILTER = { type: 'array', items: { type: 'object', properties: { column: { type: 'string' }, op: { type: 'string', enum: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike', 'in', 'is', 'not.eq', 'not.in', 'not.is'] }, value: {} }, required: ['column', 'op', 'value'] } };

export const TOOL_DEFS = [
  { name: 'flow_pulse', description: 'The live state of the whole operation in one call: headline numbers, orders by status, overdue and at-risk orders, due soon, exceptions, overdue purchase orders, shortages, dispatch, sync health. Use for broad questions and always before suggesting what to do next.', input_schema: { type: 'object', properties: {} } },
  { name: 'flow_views', description: 'List the Flow screens (ui_ views) you can read, with their columns when you give a search word. Use it when you are not sure which view holds something.', input_schema: { type: 'object', properties: { search: { type: 'string', description: 'word to look for in view or column names, e.g. "dispatch" or "supplier"' } } } },
  { name: 'flow_query', description: 'Read rows from any Flow view (ui_ views). Filters use column, op, value. Returns rows and the total count.', input_schema: { type: 'object', properties: { view: { type: 'string' }, columns: { type: 'array', items: { type: 'string' } }, filters: FILTER, order: { type: 'object', properties: { column: { type: 'string' }, desc: { type: 'boolean' } } }, limit: { type: 'number' } }, required: ['view'] } },
  { name: 'flow_count_by', description: 'Count and total rows in a view, grouped by a column (up to 2000 rows). Use for questions like how many per status, per customer, per supplier, total units short.', input_schema: { type: 'object', properties: { view: { type: 'string' }, group_by: { type: 'string' }, sum: { type: 'array', items: { type: 'string' } }, filters: FILTER }, required: ['view'] } },
  { name: 'flow_knowledge', description: 'Search the Flow handbook (how every screen and rule works). Use when someone asks how something works, what a rule is, or why Flow did something.', input_schema: { type: 'object', properties: { question: { type: 'string' } }, required: ['question'] } },
  { name: 'flow_actions', description: 'List the actions you can take in Flow, with their parameters and whether they need a confirmation. Use before flow_do when unsure of the exact action or its parameters.', input_schema: { type: 'object', properties: { filter: { type: 'string' } } } },
  { name: 'flow_do', description: 'Do something in Flow as the signed-in person (hold an order, assign an exception, record waste, approve a PO and so on). For critical actions the first call returns a preview and a ticket; tell the person exactly what will happen, wait for their yes on their next message, then call again with the same path, action and params plus confirm_ticket.', input_schema: { type: 'object', properties: { path: { type: 'string' }, action: { type: 'string' }, params: { type: 'object' }, confirm_ticket: { type: 'string' } }, required: ['path', 'action', 'params'] } },
  { name: 'flow_insights', description: 'What you have been noticing: open alerts, suggestions and ideas raised by the watch cycle, newest and most urgent first.', input_schema: { type: 'object', properties: { include_done: { type: 'boolean' } } } },
  { name: 'flow_set_insight', description: 'Mark one of your insights as seen, done or dismissed once the person has dealt with it or told you to drop it.', input_schema: { type: 'object', properties: { id: { type: 'string' }, status: { type: 'string', enum: ['seen', 'done', 'dismissed', 'open'] } }, required: ['id', 'status'] } },
  { name: 'flow_memory', description: 'Your notes about how ATAM likes things done. list shows them; remember saves a lasting note (managers and admins only) when someone tells you a preference, a rule, or a lesson; forget removes one.', input_schema: { type: 'object', properties: { op: { type: 'string', enum: ['list', 'remember', 'forget'] }, topic: { type: 'string' }, note: { type: 'string' }, id: { type: 'string' } }, required: ['op'] } }
];

export async function runTool(env, user, ctx, name, input) {
  input = input || {};
  const t = user.token;
  switch (name) {
    case 'flow_pulse': {
      const r = await rpc(env, t, 'danbot_pulse', {});
      return r.ok ? r.data : r;
    }
    case 'flow_views': {
      const views = await viewCatalogue(env, t);
      const names = Object.keys(views).sort();
      const s = String(input.search || '').toLowerCase();
      if (!s) return { count: names.length, views: names };
      const hits = names.filter((n) => n.includes(s) || views[n].some((c) => c.includes(s))).slice(0, 15);
      return { views: hits.map((n) => ({ view: n, columns: views[n] })) };
    }
    case 'flow_query': {
      const r = await queryView(env, t, input.view, input);
      if (!r.ok) return r;
      return { total: r.total, returned: r.rows.length, rows: r.rows };
    }
    case 'flow_count_by': {
      if (!isView(input.view)) return { ok: false, error: 'That is not a Flow view.' };
      let rows = [], total = 0;
      for (let page = 0; page < 7; page++) {
        const r = await queryView(env, t, input.view, { filters: input.filters, limit: 300, offset: page * 300 });
        if (!r.ok) return r;
        total = r.total; rows = rows.concat(r.rows);
        if (rows.length >= total || r.rows.length < 300) break;
      }
      return { total_rows: total, counted: rows.length, groups: aggregate(rows, input.group_by, input.sum) };
    }
    case 'flow_knowledge':
      return { matches: searchKnowledge(input.question) };
    case 'flow_actions':
      return { actions: listActions(input.filter).map((a) => ({ path: a.path, action: a.action, risk: a.risk, params: a.params, what: a.what })) };
    case 'flow_do':
      return doAction(env, user, ctx, input);
    case 'flow_insights': {
      const filters = input.include_done ? [] : [{ column: 'status', op: 'in', value: ['open', 'seen'] }];
      const r = await queryView(env, t, 'ui_danbot_insights', { filters, limit: 40 });
      return r.ok ? { insights: r.rows } : r;
    }
    case 'flow_set_insight': {
      const r = await rpc(env, t, 'danbot_set_insight', { p_id: input.id, p_status: input.status });
      return r.ok ? { ok: true } : r;
    }
    case 'flow_memory': {
      if (input.op === 'remember') { const r = await rpc(env, t, 'danbot_remember', { p_topic: input.topic || 'general', p_note: input.note || '' }); return r.ok ? { ok: true, saved: true } : { ok: false, error: r.error }; }
      if (input.op === 'forget') { const r = await rpc(env, t, 'danbot_forget', { p_id: input.id }); return r.ok ? { ok: true } : { ok: false, error: r.error }; }
      const r = await queryView(env, t, 'ui_danbot_memory', { limit: 60 });
      return r.ok ? { notes: r.rows } : r;
    }
    default:
      return { ok: false, error: `No such tool ${name}` };
  }
}
