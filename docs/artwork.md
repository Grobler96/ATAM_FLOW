# Artwork, job packs and the dispatch gate

Built 4 Nov 2026 (migrations 18-19, tested by `supabase/tests/artwork_test.sql`). The DecoNetwork *fetch* step is not built yet (see the bottom).

## Model

- `flow.artwork_files`: one row per decorated area per product line (`order_id`, `deco_line_id`, `area`). Process, production / editable / source / proof / thumbnail URLs,
  format, stitch count, size, crop, placement, transfer details, approval status, `version`, `is_current`, storage status and path, readable flag.
  A change to anything that matters (`artwork_signature`) creates version n+1 and supersedes the old row, so history is never lost. An unchanged sync does nothing.
- Files are stored in the **private** `artwork` bucket. Staff read with their login; producers will only ever be given short-lived signed links from the portal.
- `flow.job_packs`: what a producer receives for one order: lines by colour with sizes and quantities, artwork per area (stored file path, stitch count, size, crop,
  placement, transfer details, version), producer special instructions, due date. **No costs, margins, customer prices or source URLs.**

## Rules (all in `artwork.options`, each can be relaxed)

A pack is **blocked** unless every decoration method on every product line has artwork (embroidery needs one per area, from `emb_areas`), every area is approved,
has a production file, has been downloaded to secure storage, is readable, and embroidery has a stitch count. A blocked pack lists the exact issues.
A pack is **stale** the moment any current artwork changes (new version, approval or storage change): a stale pack cannot be marked sent and must be rebuilt.
With `enforce_before_dispatch` on, a consignment to a producer cannot be dispatched until every order in it has a ready, up-to-date pack for that producer.

## Manual control

`artwork_manual_replace` (needs a note) uploads a new version by hand. It becomes the current version, and the DecoNetwork sync will **not** overwrite it.
`artwork_set_approval` (needs a note) overrides the approval status. Both are audited.

## n8n (unpublished)

| Workflow | ID | Trigger |
|---|---|---|
| ATAM_FLOW · Artwork download and store | `kvgqKRD7dVWOJkoa` | every 15 min: downloads files, rejects empty files and login pages, stores them, records the result |
| ATAM_FLOW · Artwork actions | `nkOanz4G48WKPv1k` | POST `/webhook/atam-flow/artwork` (admin, manager, production): `import, validate, manual_replace, set_approval, build_pack, mark_pack_sent` |

A file that fails to download stays flagged and blocks the pack; the fix is a manual replacement (there is no automatic retry yet).

## Artwork on screen: storage, preview, download, versions (9 Nov 2026)
Open **Designs**, press **Order by order**, click an order: a drawer shows its artwork **by area** with the process, format, stitch count, size, approval and whether the file is stored.
- **Upload / add an area / upload a new version** (managers, admins, production planners): choose the file (embroidery files such as DST, PES, EXP, JEF, EMB; AI, EPS, PDF, SVG, images, PSD, CDR or a ZIP; up to 100 MB), say what it is and where it came from (a few words are required), and optionally the stitch count and size. The file goes into the private `artwork` bucket under `orders/<order>/<area>/v<n>-...` with a safe name, then the existing `manual_replace` action makes it the next version. Anything that is not an accepted type is refused before upload. Staff can add files to the bucket but never delete them (so history cannot be lost); if the save step fails after the upload, the file stays in the bucket unused and the screen says the save failed.
- **A new version waits for the customer** unless the box "The customer has already approved this exact version" is ticked. (The older `manual_replace` default was to approve; the screen now chooses explicitly.)
- **Preview** (images on screen; PDFs open in a new tab; production files such as DST say they cannot be previewed here), **Download** (a short-lived signed link, 5 minutes), and **earlier versions** with who, when and why. The DecoNetwork proof link is shown when DecoNetwork has one.
- **Change approval…** is the existing audited `set_approval` override (reason required); normally the customer's answer to a proof sets approval.
- Everyone on the team can look and download. Warehouse and viewer roles cannot change anything.
- **Job packs** (13 Nov 2026): the same drawer has a **Job packs** section. **Build job pack** asks which decorator, then builds the pack from the order as it stands (remaining quantities by colour and size, current artwork). A blocked pack lists the exact problems in the dialog. **Mark as sent** appears on a ready, up to date pack and records that it is released; nothing is emailed. Before this, the build and send actions existed only in the Artwork actions workflow with no button. A pack built without a consignment is still shown to the decorator in the portal for any consignment carrying that order.

## Customer proofs (migration 53)
A **proof** is a picture or PDF the customer approves, tied to the exact artwork versions it shows. Made outside DecoNetwork (for example emailed); **nothing is sent from ATAM_FLOW**.
1. **New proof:** upload the file, choose the areas. A new proof replaces any unanswered one for the same areas.
2. **Mark as sent:** who it went to and how (email, phone, in person, customer portal, other). The clock starts.
3. **Record the answer:** approved, wants changes, or rejected, who at the customer said so, what they said (required unless approved), and optionally evidence such as a screenshot of their email. **Approved** marks those areas approved; **wants changes** puts them back to waiting; **rejected** marks them rejected.
4. **The rule that matters:** an approval is only accepted while the areas on the proof are still the current versions. If the artwork was replaced after the proof was made, the approval is refused ("make a new proof") and the new version stays unapproved.
- **Withdraw** (reason required) a draft or sent proof. Answered proofs are kept as history.
- **Exceptions:** *Proof not answered* (sent, no answer after `artwork.proofs.reminder_days`, default 3) and *Approved proof no longer matches the artwork* (the customer approved, then the artwork changed). Both run with every exception check.
- **Customer proofs** tab: every proof; opens on what needs attention (waiting 3+ days, artwork changed since, or changes requested).
- Actions run through the (unpublished) Operations actions workflow (`proof_create`, `proof_send`, `proof_respond`, `proof_withdraw`: manager, admin or production planner). Files use the Artwork actions workflow (`manual_replace`, `set_approval`). Tests: `supabase/tests/proofs_test.sql`, `lib/artworkFiles.test.ts`, the artwork section of the dashboard e2e.

Production files from Google Drive: see [artwork-drive-sync.md](artwork-drive-sync.md).

## Not built yet
- Sending proofs to the customer (email) and customer approval links: recorded by hand for now.
- Proofs for decorators' portal; a mock-up generator; automatic text/line-count checks of embroidery files.
- A checksum of uploaded files, and automatic virus scanning (files are limited by type and size, not scanned).

**Artwork sync from DecoNetwork (13 Nov 2026, migration 66, workflow `SAiGtlWqyeTLRxzd` "ATAM_FLOW · Sync artwork from DecoNetwork", hourly at :40, read-only on DecoNetwork).**
For every Priority Order it records each decorated area per product line (area name, process from DecoNetwork's process code, stitch count and DecoNetwork's public preview picture) through `flow_artwork_upsert`. The preview picture shows on the area card in the artwork drawer (`ui_artwork_files.thumbnail_url`, added by migration 66).
What it does **not** do: it does not download the real files. DecoNetwork returns links for the production, editable and source files and for the area proofs, but they carry an account key and DecoNetwork answers every request for them from this system with 401 (tried with and without the stored DecoNetwork login). The links are therefore not stored at all (the staff view would have shown them), so a synced area has no stored file (status "No file") and approval "unknown". A person uploads the real file by hand (Upload a new version) and approves it; a hand upload is never overwritten by the sync. A job pack stays blocked until that is done. Getting automatic file download needs DecoNetwork access that serves those links to a server (not yet found out how).
The sync does not look at orders that are not Priority Orders. Several lines on one order can each have an area with the same name; they are kept separately by line.

The earlier plan, kept for the record: The DecoNetwork artwork fetch. The existing `public.decoration_records` table gives area names and process codes per order but no file links. To pull links, stitch counts, sizes and
approval from DecoNetwork we need the API credential and one real sample response for an order with artwork; then a small workflow maps it into `flow_artwork_upsert`
(or posts to the `import` action). Until then artwork can be loaded with `import` or `manual_replace`.
Currently all 102 live orders with decoration show as blocked (no artwork rows), which is expected.


## Artwork facts and one file format per area (1 Dec 2026, Daniel's request)
Migration `20261201000095_flow_artwork_facts.sql` (applied 1 Dec 2026) and the n8n workflow `ATAM_FLOW · Artwork facts` (`ir3bBIdrD4li6ot9`, **published and active since 1 Dec 2026**; export copy in `n8n/workflows/artwork-facts.json`). First run read 25 of the 82 stored files; the rest follow at 25 per 15 minutes.
- **Reading the files.** Every 15 minutes the workflow asks `flow_artwork_facts_todo` for stored current DST and PNG files that have not been read, fetches the first 16 KB of each from the private `artwork` bucket, reads the facts and saves them with `flow_artwork_facts_set`. A DST header holds the stitch count (`ST`), colour changes (`CO`) and how far the design reaches each way (`+X -X +Y -Y`, tenths of a millimetre). A PNG holds its pixel size and usually its print resolution. The reading code is `packages/engine/artwork-facts.js` (tested in `packages/engine/test/artwork-facts.test.js`) and is embedded verbatim in the workflow.
- **Nothing is guessed.** A file that cannot be read is marked `unreadable` with the reason and not tried again; a failed download is simply tried again next run. A PNG with no print resolution gives pixels only. A DST does **not** name thread colours: only the number of colour changes (a design with N changes uses N + 1 threads).
- **New columns** on `flow.artwork_files`: `colour_changes`, `px_width`, `px_height`, `facts_status`, `facts_error`, `facts_at`. `stitch_count`, `width_mm` and `height_mm` already existed. `ui_artwork_files` shows the first four. To read a file again, set its `facts_at` to null.
- **File rule** (`flow.drive_rank`): embroidery uses DST only; print uses PDF, then PNG, then JPG, then anything else. The Drive plan ignores non-DST embroidery files and print files for which a better format already exists for the same area; the import refuses to put a worse format over a better one.
- **Shown on** the artwork drawer and the production worksheet (colour changes under the stitch count; pixel size when the print size is not known).
- **Not done yet:** thread colour names, picture colours, previews of PDFs, the Drive mock-up image, the third-party portal view. PDFs are not read yet (their size sits in compressed data and needs more than the first bytes).


## Thread colours and print colours from the production worksheet (2 Dec 2026, Daniel's answer)
Daniel (1 Dec): the thread colours live in the production sheet that DecoNetwork puts in the order's Drive folder. That sheet is `worksheet-<order>.pdf`, real text (not a picture). Migration `20261202000096_flow_worksheet_facts.sql` (applied 2 Dec 2026) and the n8n workflow `ATAM_FLOW · Worksheet facts` (`N9jCfCk2K2G3MGdI`, **published and active since 2 Dec 2026**; export copy `n8n/workflows/worksheet-facts.json`).
- **What the sheet gives, per item and design:** EMBROIDERY or PRINTING, size (cm), location, top and left (cm); for embroidery the thread colours (`[Madeira Classic 40]: (1110)`) and the stitch count; for printing the "Mapped Colours" (white, or hex codes). Two layouts exist: the older sample (order 636924: `EMBROIDERY`, `Size:`, `Location:`, `Colorway Colours`, top and left in cm) and the current one that real orders use (`PROCESS:EMBROIDERY SIZE & POSITION`, `Design Size:`, `Decoration Location:`, `Colorway Colors`, thread names before the code such as `Blue Ink (1167)`, long names wrapped onto the next line, no top or left, a `Fule Name:` line holding the design's file name, `Page n/m` breaks in the middle of an item, and sometimes the next heading squashed onto the process line). The reader handles both; the tests use real sheets with the customer's details removed.
- **Fetching:** the Drive plan used to ignore worksheets; it now fetches them like design files, into `drive/<order>/worksheet/…` in the private `artwork` bucket, with the same 15-minute Drive job. A worksheet makes no artwork row.
- **Reading:** every 15 minutes the new workflow asks `flow_worksheet_facts_todo` for stored sheets not yet read (or changed since), fetches each PDF, extracts its text with n8n's Extract From File node, runs the reader (`packages/engine/worksheet-facts.js`, tested in `packages/engine/test/worksheet-facts.test.js`, embedded verbatim in the workflow), and saves the result with `flow_worksheet_facts_set`. The reader accepts the text however it is separated (pieces, lines, or run together). Anything it cannot place is reported as a warning, never guessed. A sheet that is unreadable or for a different order is marked `unreadable` on `flow.drive_files` (`parse_status`, `parse_note`) and is not tried again until the file changes. To read one again: set its `parsed_md5` to null.
- **Stored in** `flow.worksheet_designs` (one row per item and design; replaced whole each time a sheet is read), shown to staff in `public.ui_worksheet_designs`.
- **Shown:** on the artwork drawer under each design (`SheetFacts`) and in a Colours column on the production worksheet. A design on the sheet is matched to an artwork area by order, item number, embroidery or print, and location (`lib/worksheetDesigns.ts`).
- **Not done:** the third-party portal view, the mock-up image (still waiting for Daniel's answer), and checking the reader on sheets with several items.

**Checked on real data (2 Dec 2026):** the first 7 sheets in the folder (orders 636848, 636994, 637001, 637004, 637005, 637009, 637010: up to 7 items and 3 pages) were stored and read. Order 637001's embroidery says 6,856 stitches on the sheet and 6,856 in the DST file itself. Items with an empty design box (a trouser, a boot) are noted in `parse_note` as having no designs: that is correct, not an error. "BADGE PRINTING" (name badges) is kept as its own process.

**Which size wins (2 Dec 2026):** the size on DecoNetwork's production sheet is where the design is placed on the garment, so the worksheet and the drawer use it first. A file's own size is its canvas: a DST agrees with the sheet (order 637001: 82.2 x 25.4 mm in the file, 82.2 x 25.3 mm on the sheet), but a print PNG can be larger than the print (the same order's back print: 280 x 140 mm in the file, 250.6 x 108.2 mm on the sheet).

## The decorator's job pack carries the sheet's details (2 Dec 2026)
Migration `20261202000097_flow_portal_sheet.sql` (applied 2 Dec 2026). `flow.worksheet_match_json(order_ref, item, area, process)` finds the sheet's design for one artwork area with the same rules as the dashboard (`lib/worksheetDesigns.ts`): same order and item, embroidery with embroidery and print with print, then the location that equals the area, then the one location that fits inside the area name (or the other way round), then the only design there is; otherwise null. `public.portal_job_pack` adds it as `sheet` on each artwork entry (location, size, position, stitch count, thread colours, print colours), looked up when the pack is shown, so it is the latest reading of the sheet and does not change the pack's version or make it stale. Nothing else from the sheet is passed on (no file names or storage paths, no other order). The portal shows it under each design (`SheetFacts`).

## Files for a decorator (14 Dec 2026)

The Artwork screen lists the order's different designs once each ("Files for a decorator"): files with the same content hash are one design, named from the worksheet's design file name (see `src/lib/packZip.ts`), with where it goes and how many garments use it. Single-file Download uses the same name. Nothing is renamed in Drive. The same grouping drives the tidy zip (see producer-portal.md).
