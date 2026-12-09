# Danbot v18

Danbot is the Cloudflare Worker `danbotv2`. v18 keeps everything the ATAM GO version (v17) did, and adds the Flow brain.

**What is new for Flow** (served under `/flow/*`, plus a 15-minute cron):

| Thing | What it does |
|---|---|
| `POST /flow/chat` | Ask Danbot anything about Flow. Body `{message, history?, page?}`, header `Authorization: Bearer <Flow login token>`. Returns `{reply, tools, actions}`. |
| `POST /flow/briefing` | A short briefing on what matters right now. |
| `POST /flow/watch` | Manager or admin: run the watch cycle now (`{ai:true}` also runs the thinking pass). |
| `GET /flow/health` | Quick check. `GET /health` shows the version too. |
| Cron `*/15 * * * *` | The watch cycle: finds problems and ideas, saves them as insights, closes ones that sorted themselves out. It only writes Danbot's own notes. |

How he is built: he reads Flow as the signed-in person (so Flow's row rules apply), does tasks through the same secured n8n doors the dashboard uses (so Flow's role checks and audit apply), and critical actions need a preview plus a clear yes on a later message. Emails are off unless `DANBOT_EMAIL_ACTIONS` is `on`.

## Put it live (Oliver)

1. **Database.** Apply `supabase/migrations/20261209000114_danbot_brain.sql` (new tables and functions only; nothing existing changes).
2. **Danbot's own login.** In Supabase Auth add a user (for example `danbot@atam…`, any strong password), then give it a role in Flow:
   `insert into flow.user_roles (user_id, role) values ('<that user id>', 'manager');`
   The watch cycle signs in as this user. It needs `manager` to save insights.
3. **Worker code.** Cloudflare, Workers, `danbotv2`, Edit code: replace everything with the contents of `apps/danbot/danbot-worker.js`, then Deploy.
4. **Secrets** (Settings, Variables and Secrets, keep all the existing ones): add `DANBOT_EMAIL` and `DANBOT_PASSWORD` (the login from step 2). Optional: `DANBOT_SIGNING_KEY` (any long random text, used to sign confirmations; without it the Anthropic key is used). Leave `DANBOT_EMAIL_ACTIONS` unset.
5. **Cron.** Settings, Triggers: keep the two weekday morning-call crons and add `*/15 * * * *`.
6. **Check.** Open `https://<worker address>/health`: it should say `"version":"v18"` and `"watcher_login_set":true`. After the first 15 minutes, `select count(*) from public.ui_danbot_insights` shows what he found.

## Develop

```
cd apps/danbot
npm install
npm test            # unit tests (no network)
npm run build       # regenerates the handbook from /docs and writes danbot-worker.js
```

`src/go.js` is the v17 worker, kept as it was. `src/flow/` is the Flow brain: `prompt.js` (what he knows and how he thinks), `tools.js` (what he can look at), `catalogue.js` + `actions.js` (what he can do and the confirmation rules), `watch.js` (the always-watching cycle), `knowledge.generated.js` (handbook built from `/docs`; rebuild after docs change).
`scripts/extract-actions.mjs` lists every action the n8n workflows accept, to keep the catalogue honest.
