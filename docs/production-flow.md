# Production flow: Person packing, Dispatch, and nothing to decorate

Built 3 Dec 2026 from Daniel's "Flow Production Question". The database change is `supabase/pending/20261203000100_flow_production_flow.sql` (**written and tested, not applied to the live project yet**). The two new Operations actions are in `n8n/workflows/operations-actions.json` (**not published yet**).

## What the stages mean today (checked in the code before changing anything)
| Board column | What puts an order there |
|---|---|
| Awaiting stock | Flow status awaiting stock or stock allocated (DecoNetwork says it is waiting for stock or a purchase order) |
| Ready to produce | DecoNetwork status 1 (stock already taken) and no job planned yet |
| Queued | A job has been planned on a machine (the scheduler) |
| In progress | A job on the order is running (a decorator pressed Start), or the order is in production at a third-party producer. Flow does not change the order's own status when an in-house job starts; only the job changes |
| Quality check | A quality check is pending |
| Person packing | **New.** Finished, needs person packing, not yet packed |
| Dispatch | **Renamed from Complete.** Finished and ready to go out: DecoNetwork says production is complete (status 2, "Ready for shipping"), or a third-party order has come back and been checked. This is the same state the Dispatch page works from |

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
