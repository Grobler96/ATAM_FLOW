# Worksheet grouping by logo, file-name matching, and the mock-up image: what Daniel asked and what is possible

Research note, 3 Dec 2026. Read-only: nothing in the repo, Supabase or n8n was changed. Sources: Daniel Spooner's emails, the repo docs and code, and read-only counts on the live database (no customer details used).

**Short version.** Request 1 (group the worksheet by logo, match file names) is understood and can be started now, because Flow already holds a content hash of every stored file. Samples are only needed for the "file name on the sheet" part. Request 2 (the mock-up image) cannot be understood from the emails: he mentions it once, in half a sentence, and never says which file or where it lives. Do not build anything for it until he answers.

---

## Request 1: "Grouping the worksheet by logo and matching file names"

### (a) What Daniel asked, in his words

Two separate asks, in three emails.

**Grouping.** "Flow Feedback 02.12 - Artwork/production" (2 Dec, the only email that asks for grouping):

> "the way deco works is lets say we have 1 polo shirt and 1 hoodies both having the same logo deco list these as 2 separate lines on the worksheet and shows the same logo twice even though we are using the exact same logo file. when you have lots or garments it creates a lot of paperwork and makes it harder to keep track."

> "on our worksheet are we able to group things via logo so we will only show the logo once if its the same then list the items having that logo ? this way it keeps the sheet lean but gives the decorator an easy sheet to follow."

> "it would need to list the items types/colour and sizes"

> "let me know your thoughts if this is do able."

He opens that part with "Also not sure how possible this is", so it is a question, not a firm spec.

**File names.** Same email, first paragraph:

> "I have been able to get the file name added to the production sheet so hopefully this helps matching artwork to the data we will pull from the production sheet."

and in the list: "Add in File name". The earlier email "production Worksheet example" (24 Nov) gives the idea behind matching: "I'm thinking is we can get the ITEM: 3739277986 codes in the api we can then match the data and files we get in the folder from this into flow". The "Artwork" email (30 Nov) adds the file-type rules: "We will always use the DST file for embroidery files. For the print files we will always use PDF first if no PDF then we will use PNG", and "If we can map this with the files in the folder that will be magic".

Flow's own follow-up (3 Dec, Oliver to Daniel) asked: "For the logo grouping on the worksheet, can you send two or three sample production sheets, and an example of how DecoNetwork names its files?" No reply was in the mailbox at the time of writing.

### (b) What exists today

**Worksheet** (`apps/dashboard/src/lib/worksheet.ts`, built in the browser, prints a sheet per order). Structure today: one block per order line (garment), each with its own sizes and its own list of designs, embroidery first, then print. Each design row shows picture, placement, size, position, stitches, thread or print colours, file name, format/version, approval. So a polo and a hoodie with the same logo show the logo twice, which is exactly his complaint. There is no grouping of any kind. Tests: `apps/dashboard/src/lib/worksheet.test.ts`.

**Per order line, Flow stores** (`flow.artwork_files`, current row per order + line + area): area, process, file format, storage path (the Drive file's stored name), `content_hash` (hash of the file's bytes), stitch count, size in mm or pixels, colour changes, version, approval status, thumbnail URL. DecoNetwork's production sheet adds per item and design (`flow.worksheet_designs`): process, side, location, size, top and left, stitch count, thread colours (in sheet order, non-Madeira flagged) and print colours. A sheet design is matched to an artwork area by order, item number, process and location (`lib/worksheetDesigns.ts`).

**Live counts (3 Dec):** 124 current artwork rows on 22 orders, all stored, all from Google Drive (none from the DecoNetwork sync, so none has a DecoNetwork preview picture; pictures on the worksheet today are short-lived links to the stored PNG, so DST and PDF designs have no picture). 34 sheet designs from 7 read sheets.

**How the same logo already shows up in the data.** Grouping current artwork by (order, process, `content_hash`): 61 groups, **18 of them are one identical file used on more than one order line**, on **9 of the 22 orders**, up to 13 lines on one logo. So the hash alone finds the repeats Daniel describes, with no new data needed.

**File names, as they really look (868 Drive files seen, counts only):**
- Production file (what Flow imports): `order-<order>-<item>-<Location>-<Area>-<PROC>.dst` or `.png`, for example `order-#-#-Front-Left_Chest-EMB.dst`, `order-#-#-Back-Back-DTF.png` (340 files: 269 DST, 71 PNG). The item number equals the order line's `deco_line_id`.
- Editable copy, ignored today (340 files): `edit_order-#-#-Front-Left_Chest-EMB.emb` and `edit_order-#-#-Back-Back-DTF.pdf`, same naming with an `edit_` prefix.
- The customer's original file, ignored today (about 340 files): `img_<customer file name>.EMB` or `.pdf`, for example `img_northside100mm_white.EMB` (46 uses), `img_50mm_merc_star.EMB` (34), `img_jdc_75mm_FLB_clothing.EMB` (27); also `0_img_thrive_logo.pdf`, `1_img_..._Wording.pdf` (a numeric prefix when one order has several originals), `txt_<words>.png`. The same `img_` name recurs across orders and lines for the same logo, so **the `img_` name is a natural "same logo" key**.
- 31 worksheets are ignored and 20 imported; 13 are waiting for their order to reach Flow.

**What the sheet's file name is, and the gap.** The reader (`packages/engine/worksheet-facts.js`, line 66) recognises "Design File Name:", "Fule Name:" (DecoNetwork's own typo) and "File Name:" and **throws the value away** ("the file name is not kept"). `flow.worksheet_designs` has no file-name column. In the reader's tests the "Design File Name:" line is empty on the real sheets copied from orders 637001 and 637010, and "Fule Name:" carries values like `Sample_logo.EMB` or `Sample_vest_200mm.pdf` in the multi-item test sheets. I could not tell from the repo whether live sheets already carry the name after Daniel's 2 Dec change. The only real sheet I could open (order 636924, the older layout he sent on 24 Nov) predates it and has no file name at all.

What the worksheet prints as "File" today is Flow's stored Drive name with the Drive id removed (`order-...-EMB.dst`), not the customer's logo name.

### (c) What is ambiguous, and what is needed from Daniel

1. **Which file name did he add to the sheet?** The sheet's "Design File Name" (the customer's logo, like `northside100mm_white.EMB`) or the DecoNetwork export name (`order-...-EMB.dst`)? They match different things: the first is the same across orders and identifies the logo; the second is unique per order, item and location and only identifies the slot.
2. **What counts as "the same logo"?** Same file (hash or customer file name) is clear. Unclear cases: same logo at a different size or position per garment (polo left chest 8 cm, hoodie left chest 10 cm: same logo, different placement); same logo as DST on one garment and as PDF on another (different files for the same artwork); a logo in two different locations on one garment.
3. **What stays per garment inside a group?** He says item type, colour and sizes. Thread colours and stitch count belong to the logo; size and position may differ per garment.
4. **Layout wish.** Group header with picture, file name, process and thread colours once, then a list of garments with colour and size/quantity grid underneath? Both processes (embroidery first, then print) stay as before?
5. **Sample sheets** (2 or 3 with real repeats, for example one with 3+ garments sharing a logo, one with the same logo at two sizes, one mixed embroidery and print) and **one real "Fule Name"/"Design File Name" line from a live sheet** after his change.

### (d) Concrete small design

**Part A, grouping, can start now** (no samples needed for the first version):

- Key: `(process family, content_hash)` of the current stored file; fall back to the customer file name from the sheet when it exists and the hash is missing; if neither is known the design stays alone (nothing guessed).
- Code: a pure function `groupWorksheetByLogo()` in `apps/dashboard/src/lib/worksheet.ts` that turns the garments list into groups: `{ key, picture, file, process, format, stitches, colourChanges, threads, offBrand, colours, approval, uses: [{ product, colour, sizes[], total, area, size, position }] }`. Garments with no design stay in a plain list. Embroidery groups first, then print, as today.
- Print layout (`worksheetHtml`): a "By logo" section replacing the per-garment design tables, with a link back to the garment list; keep the existing per-garment layout behind a toggle on `WorksheetButton` ("Group by logo" / "By garment", default grouped once Daniel agrees) so nothing he already likes is lost.
- Gaps list: add "N designs have no hash, shown ungrouped" and "same logo with different sizes across garments: check".
- Database: **none** for this part. (Optional later: a view `ui_order_logo_groups` if the portal job pack should group too; not needed for the printed sheet.)
- Tests: extend `worksheet.test.ts` with about 8 cases (two garments one logo; same logo different sizes; DST and PDF of one logo not merged; no hash falls back or stays single; embroidery before print; sizes summed per garment and colour; empty order; HTML escaping of file names). Add one browser check to the dashboard e2e (toggle and grouped output).
- **Effort: about 1 day** (engine and HTML 0.5 day, UI toggle and tests 0.5 day).

**Part B, file-name matching, needs a sample first:**

- Reader: keep the file name instead of dropping it (`file_name` on each parsed design; tests with the two spellings and the wrapped-line case, since a long name can wrap like the thread names do).
- Migration: `flow.worksheet_designs.file_name text` (additive); extend `flow_worksheet_facts_set`, `ui_worksheet_designs` and `flow.worksheet_match_json` (so the job pack can show the logo name).
- n8n: the `Worksheet facts` workflow embeds the reader verbatim, so its export (`n8n/workflows/worksheet-facts.json`) must be updated and republished by the owner; then set `parsed_md5` to null to re-read the 20 stored sheets.
- Matching: `matchWorksheetDesign` gains a first rule "sheet file name equals the Drive `img_` name (ignoring the prefix and case)" before the existing location rules, and an `img_` file that equals a sheet name is recorded as the logo's source file (today those files are ignored; do not import them as artwork, only link by name). The existing location-based match remains the fallback.
- Tests: reader tests, `lib/worksheetDesigns.test.ts`, and a SQL test for the new match path (`supabase/tests/`).
- **Effort: about 1.5 days** once a live sheet sample confirms the line's exact spelling and position; plus the owner's n8n republish.

Suggested order: build Part A first (it already solves the paperwork complaint using hashes), then Part B only if hashes prove not enough (for example the same logo exported twice with different bytes).

### (e) Questions for Daniel

1. On the production sheet, which name did you add: the customer's own logo file (like `northside100mm_white.EMB`) or the DecoNetwork export name (`order-…-EMB.dst`)? Can you send one real sheet from after the change?
2. If the same logo is used at different sizes or positions on different garments, do you want it as one group with each garment's size and position listed under it, or as separate groups?
3. If one logo is supplied as DST for one garment and PDF/PNG for another, should it count as the same logo?
4. Under each group, should we list the garment, colour and a size/quantity grid (like today's sizes table), and anything else (item number, assigned decorator)?
5. Can you send 2 or 3 sample production sheets with real repeats (a polo and a hoodie sharing a logo, and a mixed embroidery and print order)?
6. Should the grouped sheet replace the current one, or sit beside it (a button to choose)?
7. Should the decorators' job pack in the portal group the same way?

---

## Request 2: "The mock-up image file"

### (a) What Daniel asked, in his words

The only place he mentions a mock-up is the "Artwork" email (30 Nov, about the Drive folder for order 637001):

> "Please can you look at google drive folder for Order #637001 can you pull the images (including the mock up) locations if needed unless we already have it. Image size / Stitch count / Thread Colours / Image colours"

> "If we can map this with the files in the folder that will be magic so we can make the ultimate production sheets for us and our 3PD's"

and the purpose: "I'm thinking if we can link all this up we can use the product thumb nails on the on the DTF order email, also when we book them in have an image there too so we can check them off. also we can display this data on the order too".

That is the whole of it. He does not say what the mock-up is, which system it comes from, or where it should be shown. An earlier mention of a mock-up generator appears only in Flow's own notes ("a mock-up generator" under "Not built yet" in `docs/artwork.md`), not in any email. No email from ATAM contains "mock-up", "mockup" or "mock up" other than this one. His attachments in that email are only signature images (three tiny images of 0.5 KB, 22 KB and 570 KB), not a sample. The earlier emails ("test data", "production product data", "rest of data", "Production", "atam flow - stage 5 onwards - EMB") say nothing about mock-ups; the developer specification PDF he sent on 4 Nov does not contain the word either.

**I cannot tell what file he means.** The phrase reads as "pull the images (including the mock up) locations": possibly the picture of the design placed on the garment (DecoNetwork's mock-up), possibly just an image in the Drive folder, possibly "locations" means where on the garment (placement), which Flow already holds.

### (b) What exists today

- **Order 637001's Drive folder, as Flow has it:** 5 files: the DST (`order-#-#-Front-Left_Chest-EMB.dst`, imported), a print PNG (`...-Back-Collar:_Back-DTF.png`, imported), the worksheet PDF (imported), and two ignored files (`edit_...-EMB.emb`, `edit_...-DTF.pdf`). **No file with "mock" in its name, and none that looks like a mock-up picture.** Across all 868 Drive files seen: 0 contain "mock". Flow lists only what DecoNetwork exports; the export options "alternate format" and "source file" are off, and no mock-up option has been mentioned anywhere.
- **Pictures today:** a design shows a thumbnail only if its stored file is an image (PNG/JPG), via a short-lived signed link. Embroidery (DST) and PDF designs get no picture. The DecoNetwork sync can record a public preview picture per area (`thumbnail_url`, migration 66), but that sync only covers Priority Orders, and currently **0 of 124** current artwork rows have one (all 124 come from Drive).
- **Stored already per area, per his list:** image size (DST from header, PNG pixels), stitch count, colour changes, thread colours (from the sheet) and print colours (from the sheet). Not held: PDF size (needs more than the first bytes), picture colours from the image itself, and any mock-up.
- The decorator job pack and the DTF email already use whatever picture exists (`docs/preproduction.md`); the tablet booking-in page shows each print's thumbnail the same way.
- `docs/artwork.md` still says "the Drive mock-up image (still waiting for Daniel's answer)", and the update log has "Mock-up image file: Daniel has not said which file he means". That is accurate.

### (c) What is ambiguous, and what is needed

Possible meanings, none confirmable from the emails:
1. A mock-up picture of the garment with the logo on it, made in or exported by DecoNetwork (which would give DST and PDF designs a picture). It would have to be present in the Drive folder or be reachable through the DecoNetwork API. Today it is in neither.
2. The DecoNetwork "preview" or proof picture per decoration area, which the sync can already record but which does not arrive for non-priority orders.
3. A picture someone puts in the Drive folder by hand.
4. Not an image at all, but the placement ("locations") data, which Flow already holds.

Needed: a screenshot or file of one example mock-up, and where he sees it (DecoNetwork screen, the order's Drive folder, an email). For 637001 specifically: does he see a mock-up in that Drive folder? If yes, the file list Flow has is incomplete, which would be a separate bug to chase.

### (d) Design: none yet

No design is safe without knowing the source. If it turns out to be a file in the Drive folder with a recognisable name, the work is small: **about 0.5 to 1 day** (ignore rule changed to import it as a picture-only file type, `mockup` kind in `flow.drive_files`, show it as the preferred thumbnail on the worksheet, DTF email and tablet page, test with the file-name patterns). If it comes from the DecoNetwork API it needs a real sample response and credentials working from the server (see the Drive notes: DecoNetwork file links currently answer 401 to Flow), so no estimate until then.

### (e) Questions for Daniel

1. What exactly is the "mock up" you mean: the picture of the logo placed on the garment? Where do you see it (DecoNetwork, the Drive folder, an email)?
2. Is there a mock-up file in the Drive folder for order 637001? If so, what is its file name?
3. Can you send one example mock-up file?
4. Where do you want it shown: on the worksheet, in the DTF order email and the tablet booking-in screen, on the order itself, or all of these?
5. Can DecoNetwork export it to the Drive folder with the other files (a setting like the alternate-format option), and could it be named so the order and item are in the name?

---

## Suggested update log entries

- Worksheet: group by logo and match file names. Grouping can start now (identical stored files already repeat on 9 of 22 live orders); matching to the sheet's file name needs one live sheet that carries it, because Flow does not keep that line yet.
- Mock-up image file. Daniel's only mention is "the images (including the mock up)" in his 30 Nov email; no mock-up file exists in the order's Drive folder, so Flow needs an example and where he sees it.
