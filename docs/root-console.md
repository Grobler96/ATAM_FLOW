# Root: the owner's monitoring page

`apps/dashboard/root.html` is a private page for one person. It shows how GO, Flow and n8n are doing and it only reads. It is not linked from Flow.

## Who gets in
A login must be listed in `flow.root_owners` **and** have signed in with a phone code (the token says `aal2`). Being a Flow admin is not enough. Both are checked in the database by `flow.is_root()`, so hiding or changing the page makes no difference. The sign-in lives in the browser tab only: closing it signs you out. Someone who manages the Supabase project itself can still read the tables.

## Where the facts come from
| Question | Source |
|---|---|
| Is n8n up? | `root-monitor` edge function pings it from outside every 5 minutes |
| Did a run fail? | n8n's own run history, read by `root-monitor` with `N8N_API_KEY`; plus `n8n_failure_log` |
| Did a run never happen? | `flow.root_workflows.max_gap_minutes`, the longest each timed workflow may go without starting |
| Did a run finish but do nothing? | The data itself: `data_freshness_report()`, when orders were last read, and DecoNetwork's open orders compared with Flow's |
| Is the monitor itself alive? | `flow.root_state.checked_at`; older than 15 minutes is a fault |

Until the n8n key is added, Root says the history is not connected and never calls a workflow fine.

Not covered: a workflow set not to save its runs (Phone alerts) can only be seen through its alert. Runs started by hand are recorded but do not turn a timed workflow red. Root does not message anyone; the failure emails still do that.

## Going live
1. Apply `20261225000130_root_console.sql`. On the live project it also makes the timer's key in the vault, switches on `pg_net` and starts the 5-minute timer.
2. Deploy `supabase/functions/root-monitor` with `verify_jwt` off. The function checks the timer's key or the owner's sign-in itself.
3. In n8n, open Instance settings, n8n API, Create an API key, with only `workflow:list`, `execution:list` and `execution:read`. Save it as the edge function secret `N8N_API_KEY`. Note its expiry date: Root shows a fault when n8n refuses it.
4. Add the owner's row to `flow.root_owners` by hand. Never put it in the repo.
5. The owner signs in and scans the code with an authenticator app.

A lost phone: remove that login's factor in the Supabase dashboard, then sign in again to set up a new one.

## Changing it
A new live workflow appears by itself. Give it a row in `flow.root_workflows` with `max_gap_minutes` if it runs on a timer. When a timetable changes in n8n, change its limit here too. Undo everything with `select cron.unschedule('root-monitor')`, then delete the function.

Tests: `supabase/tests/root_test.sql`, `src/root/*.test.ts`, `npm run e2e:root`.
