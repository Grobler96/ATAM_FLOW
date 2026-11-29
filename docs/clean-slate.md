# Clean slate for orders (29 Nov 2026)

Daniel asked to clear all current order data from Flow and only pull in new orders. Decided with Oliver: a true clean slate (live orders included), starting from **30 Nov 2026**. Nothing is lost: every removed row is copied into a private archive first.

Migration `20261129000094_flow_clean_slate.sql` added the tooling (applied 29 Nov 2026).

**Done 29 Nov 2026:** start date set to 00:00 on 30 Nov 2026, dry run checked, then the real run (batch `0cd9ed7c-1892-48e4-9866-42d49267bd60`): 395 orders, 1,643 lines, 2,066 allocations, 1,075 artwork files, 611 DTF prints, 1,148 exceptions, 3,876 notifications and the Drive file list were archived and removed. Afterwards: 0 orders, 570 purchase orders and all stock kept, the append-only guards back on.

The steps below are how it was done, and how to do it again.

## Order of events (each step waited for Oliver's go)
1. Apply the migration.
2. Set the start date: `select flow.set_intake_start('2026-11-30 00:00+00', 'oliver');` (the order sync then only pulls orders ordered on or after it).
3. Dry run (changes nothing, reports what it would do in the error text): `select flow.clean_slate('2026-11-30 00:00+00', 'oliver', 'CLEAN SLATE');`
4. Real run: the same call with a fourth argument `false`.

## What goes, what stays
- **Goes** (every order ordered before the start date, and all that hangs off it, found by following the table links): lines, allocations and decisions, artwork files and proofs, DTF prints, routes, job steps and packs, labels, parcels, QC, rework, changes, tags, pen cases, facts and routing decisions, third-party movements, custody, bin assignments, plus the exceptions and notifications about those orders, the Drive file list, and DTF orders left with no prints.
- **Stays**: stock and stock levels, suppliers, prices, catalogue, purchase orders and their lines (only the "which order is this for" links go), users and roles, settings, emails already sent, the audit trail, and the embroidery design register (designs only lose their link to a removed artwork file).
- The append-only ledgers (exception actions, custody events) refuse deletes by design. For the run, with the rows already archived, that guard is lifted on those tables and put back straight after.

## Archive and getting data back
Removed rows are in `flow_archive.<table>`, with `archive_batch` (the run) and `archived_at`. `flow.clean_slates` records each run with its counts, and the audit trail has an entry. Nothing restores automatically: rows would be put back by hand, parent tables first.

## Things to know
- The Drive artwork feed lists files from the last 7 days, so files for removed orders can show as "waiting" on the Google Drive tab for up to a week. They never attach, because those orders will not come back.
- Orders from DecoNetwork dated before the start date are not pulled in, even if they are still open there.
- Tested: database tests including an old and new order with lines, allocations, artwork, DTF, exceptions, notifications, an embroidery design and the sync start date. Not tested: a run against the real database (do the dry run first).
