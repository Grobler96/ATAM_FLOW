# Production flow: Person packing, Dispatch, and nothing to decorate

Built 3 Dec 2026 from Daniel's "Flow Production Question". The database change is `supabase/migrations/20261203000100_flow_production_flow.sql` (applied to the live project on 3 Dec 2026). The two new Operations actions are in `n8n/workflows/operations-actions.json` (published in n8n on 3 Dec 2026).

## What the stages mean today (checked in the code before changing anything)
| Board column | What puts an order there |
|---|---|
| Awaiting stock | Flow status awaiting stock or stock allocated (DecoNetwork says it is waiting for stock or a purchase order) |
| Ready to produce | DecoNetwork status 1 (stock already taken) and no job planned yet |
| Queued | A job has been planned on a machine (the scheduler) |
| In progress | A job on the order is running (a decorator pressed Start), or the order is in production at a third-party producer. Flow does not change the order's own status when an in-house job starts; only the job changes |
| Quality check | A quality check is pending |
| Person packing | **New.** Finished, needs person packing, not yet packed |
| Dispatch | **Renamed from Complete.** Finished and ready to go out: DecoNetwork says production is complete (status 2, "Ready for shipping"), every job on it has been finished in Flow, or a third-party order has come back and been checked. This is the same state the Dispatch page works from |

## Person packing
- Which orders need it is decided by the existing order tag **Requires person packing** (the "Uniform For" field has names on it; the tag carries the number of names). Nothing new to set up. Last checked on the live data (21 Nov): 92 of 256 orders carried it, so most name-personalised orders will pass through this step.
- A finished order with the tag shows in **Person packing** on the Production board with "N people to pack for" and a **Mark packed** button (warehouse, production, manager, admin). Pressing it moves the order to Dispatch and records who and when.
- Until it is marked packed, the Dispatch page shows the order as blocked ("Needs person packing first"), so parcels cannot be made early.
- A packed order in Dispatch shows who packed it and a **Put back** button (a reason is required). It can be put back until a parcel has been made.
- The order lists (All, IH, 3PD) show **Person packing** as the status while an order waits there.

## Nothing to decorate goes straight to Dispatch
- An order moves automatically when all of these are true: DecoNetwork's facts for it say **0 decorations**, it has no decoration methods, no job has been planned for it, it is not with a third party, and it is **ready for production** (DecoNetwork has taken its stock).
- It is checked every time the hourly facts read runs (up to an hour's delay). The reason "Nothing to decorate: sent straight to dispatch" is written on the order and in the audit trail.
- An order with no facts yet is never moved, so a missing read cannot send an order out by mistake. Orders still waiting for stock, on hold or blocked are left alone until they are ready for production.
- If the order also carries the person packing tag it goes to Person packing first.

## Not done / to check
- Not tested against the live project or the real n8n workflow (neither is changed until you say so). After applying the migration and publishing the Operations workflow: find an order with the tag that is ready for dispatch, press Mark packed, and check it moves and that Dispatch unblocks. Check one no-decoration order (Daniel's trousers example) after the next hourly facts read.
- The board only reads the tag; if Daniel wants a different test for "needs person packing" (for example by customer), that is a tag rule change, not a code change.
- Moving cards by hand on the board is still not built.

## Release to production (17 Dec 2026)
Built from Daniel's "Production" email: an order that was ready to make still sat in Awaiting stock because DecoNetwork status 8 or 9 (awaiting purchase order or stock) maps to Awaiting stock, and the hourly read writes that status back every time.
- **Button:** on an order in Awaiting stock (managers and admins). `public.order_release_to_production(order, reason)` sets `released_at/by/reason`, marks the stock secured and moves the order to Ready to produce. Audited as `order_released_to_production`.
- **It sticks:** trigger `flow.orders_release_keep` re-applies it on every update while DecoNetwork still maps to awaiting (so the hourly read cannot undo it, and the order drops off the "needs buying" lists). When DecoNetwork gives any other status the release is cleared and DecoNetwork is in charge again.
- **Planner:** `flow.scheduler_input` no longer holds a released order for awaiting stock. On hold and awaiting artwork still hold.
- **Put back:** `public.order_unrelease(order, reason)` (reason required), refused once any job step on the order has started.
- **Not done:** nothing is written to DecoNetwork, so DecoNetwork still shows the order as waiting until someone changes it there. The screen reads `public.ui_order_release`. Test: `supabase/tests/release_to_production_test.sql`.
- **How the next steps work:** Ready to produce means it can be made; planning it onto a machine makes it Queued; the operator then sees it on the Floor screen (pick your name, Start, Finished).

## Check the shelf (31 Dec 2026)
DecoNetwork takes stock for an order the moment it is placed if its own count says the garments are in, so the order arrives at status 1 and Flow never buys for it. If the count is wrong nobody finds out until the job reaches the machine.
- **Who is asked about:** orders at DecoNetwork status 1 that never waited for stock (`orders.waited_for_stock_at` is empty), were not released by hand, and have nothing started, sent to a decorator or packed (`flow.shelf_open`). Read from `public.ui_shelf_check` (`check`, `found`, `missing`). Asking never stops the order being made.
- **Answering:** `public.shelf_answer(order, there)` for warehouse, production, manager and admin. Audited as `shelf_found` / `shelf_missing`.
- **It isn't there:** the order goes to Awaiting stock, its jobs are blocked, the planner holds it, and all of it is on the buying list. Trigger `flow.orders_shelf_keep` keeps that in place while DecoNetwork still says the stock is in. It is cleared when DecoNetwork says awaiting, or the order is made, sent or closed.
- **Buying:** the allocation engine leaves these orders alone on purpose, because the count it would allocate from is the one that was wrong. A Flow purchase order raised for the order takes it off the buying list and still counts once received. A purchase order raised in DecoNetwork is not matched to it.
- **It's here now:** a person says so; it goes back to Ready to produce and its jobs are freed.
- **Not done:** nothing is written to DecoNetwork and nobody is notified. Test: `supabase/tests/shelf_check_test.sql`.

## Picking from stock (1 Jan 2027)
The warehouse iPad (`tablet.html#/pick`) lists orders that use something already on the shelf. Code: `src/tablet/Pick.tsx`, rules in `src/lib/picking.ts`. Database: migration `20270101000141_pick_from_stock.sql`.
- **Which orders:** `public.ui_pick_list`, one row per item per order. Kind `waiting` is an order DecoNetwork says is waiting for stock, where some of it is in the count. Kind `taken` is an order DecoNetwork took the stock for when it was placed (the same ones Check the shelf asks about). Customer-supplied garments and bought-in decoration are left out.
- **Who gets it:** what the allocation engine has reserved for an order stays with it. The rest goes to the order due first. This is separate from the engine on purpose: the engine only reserves when it can cover at least half an order, and a half-picked order is often less than that.
- **Saving:** taps stay in the browser until Finish. `public.pick_finish(order, items)` then saves all of it or none of it, and refuses if the list has changed since it was opened. Roles: warehouse, production, manager, admin. Audited as `stock_picked` / `stock_pick_undone`.
- **Waiting orders:** what was picked becomes a manual reservation, so the buying list only asks for the rest. Trigger `flow.orders_pick_keep` releases it when DecoNetwork takes the stock itself or the order closes, so it is not counted twice.
- **Taken orders:** all found is the same as answering It's there. Any missing is the same as It isn't there, except that what was picked comes off the buying list (`flow.picked_off_shelf`). Somebody then answering It isn't there for the whole order overrules the pick.
- **Wrong counts:** when fewer are found than needed, that item is not offered to another order, and the engine will not promise it, until its count changes (`flow.stock_doubted`, `public.ui_wrong_counts`, shown on the Stock page).
- **Bays:** racking, shelf, spot, such as `B-A-12`, kept in `stock_items.storage_location` by `public.pick_set_bay`. The drawing is a guide, because Flow does not know how big the racking is.
- **Label:** the existing pick label, titled HALF PICKED or PICKED once something has been picked.
- **Not done:** nothing is written to DecoNetwork and nobody is notified. An order that was waiting for stock still has to be released when it is all picked. Tests: `supabase/tests/pick_from_stock_test.sql`, `e2e/picking.e2e.mjs`.
