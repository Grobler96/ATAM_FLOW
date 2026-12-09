# Ordering electronically from Prestige Leisure (API) and PenCarrie (EDI): research and build plan

Written 3 Dec 2026. This is research only: nothing was built, applied, published or sent, and no supplier system was called. The goal is to order from Prestige and PenCarrie the way Flow already orders from Ralawise (API) and ORN (SFTP/EDI): a PO to an API/EDI supplier prepares an electronic order (`flow.po_transmissions`), a manager approves it on Purchasing > Supplier orders, an unpublished n8n workflow claims and sends it, and `TEST_MODE` keeps it from placing a real order until a checked test.

## 0. Headlines

- **PenCarrie's "EDI" is really a documented HTTPS/XML API** (guide v19, public PDF linked from their "Smart integration solutions" page; the same PDF is the "EDI support information" their customer support pointed to). It has a sandbox, an order call (`pcautoorder`) with an idempotency key, delivery codes per region and clear limits. It is buildable now, with one hard blocker: **every call must come from a static IP that PenCarrie has whitelisted**, and n8n Cloud does not give a fixed outbound IP by default (see risks).
- **Prestige: we do not have the order API documentation.** Frazer's email (23 Nov, thread 1a207b2a5fe2a929) says he attached "documentation on our EDI/API", but the copies Daniel forwarded (23 Nov and 2 Dec) contain only email-signature images and the customer price-file zip. Daniel's note and the existing Flow notes agree: no order API/EDI document has actually arrived. Prestige's public site and search show nothing. So for Prestige the plan below is a skeleton; the endpoints, authentication, test mode and response format are **unknown** and need the real document.
- **Neither supplier needs the existing database design to change much.** The existing payload covers PenCarrie almost completely. The additions are small and listed in section 4.
- **Secrets:** Daniel's emails contain plain-text logins: a Ralawise login (thread 1a206ed687171246) and a Prestige FTP login for the stock feed (thread 1a207b2a5fe2a929). None is copied here. They must go into n8n credentials only, and Daniel should change them, since they have been sent in plain email. PenCarrie's API uses no password (IP whitelist plus customer code), so there is no PenCarrie secret to store.

## 1. What was read, and what could not be read

| Source | Read? | Notes |
|---|---|---|
| docs/buying.md (Step 3, "How each supplier takes orders") and docs/purchasing.md | Yes | Existing design as summarised in section 3. |
| Migration 20261123000083 (`po_tx_payload`, `po_transmissions`, `po_tx_claim/done/failed`) | Yes | Section 3. Pending migration 20261203000101 patches `po_tx_payload` again (ignores removed PO lines); any new change to that function must be written after it. |
| n8n workflows | Not as files | `n8n/workflows` holds no supplier-order exports. The two drafts ("Supplier orders: Ralawise (API)" and "... ORN (SFTP file)") are described only in docs/buying.md; I did not open them in n8n. |
| Thread 1a2128b4f08a2525 "Fw: API and Price file" (PenCarrie) | Yes | Body: PenCarrie support sends a price list and "EDI support information", which is only a link to the Smart integration solutions page. Attached CPIL.xlsx read (headers and first rows). The six PNGs are signature images. |
| Thread 1a206f6b24187b37 "Fw: Price File" | Yes | It is the ORN 2026 price file (BA26 Pricing.xlsx) forwarded 23 Nov; not about Prestige or PenCarrie. Not opened further. |
| Thread 1a206ed687171246 "Fw: API access and price file" | Yes | Ralawise API (already built). Contains a plain-text login (not used or copied). The Ralawise documents were not re-read; not needed. |
| Thread 1a207b2a5fe2a929 "Fw: API or EDI Details" (Prestige) | Partly | Two messages (23 Nov and 2 Dec). Read the text and both attached zips (the customer product/price CSV). **The EDI/API documentation Frazer mentions is not in the attachments.** The 2 Dec message only attaches signature images and ISO badges. |
| Other mail | Searched | Search for Prestige/PenCarrie/EDI found only those threads, an invoice from Prestige (SI2526832, not opened: it is purchase-invoice matching, not ordering), and Oliver's own update emails. Nothing else on order integration. The Supplier Log sheet has no Prestige/PenCarrie ordering detail in the mail I saw; "WW Supplier Details.xlsx" (thread 1a238d76ebcf00fd, 2 Dec) was **not opened**: it may hold the Prestige/PenCarrie account and contact details and should be read before building. |
| PenCarrie API Integration Guide v19 (public PDF) | Yes, all 8 pages | Downloaded to a scratch folder and converted to text. This is the main source for section 5. v16 (older) was not read. |
| Prestige public website | Skimmed | No API or EDI mention. |

## 2. Supplier facts

### 2.1 PenCarrie (account CPIL): HTTPS POST with XML, "EDI" in their wording

**Source:** PenCarrie API Integration Guide v19 (their document, public). Everything here is from that guide unless marked as a Flow observation.

- **Two services exist:** "Stock/Ordering API" (what we want) and an "Ordering CSV" option (needs asking). The guide rates the API as "Expert (coding experience)" level.
- **Authentication:** there is no password or token. Each request carries your **customer code** (`code`, here CPIL) and PenCarrie checks that the call comes from a **static, whitelisted IPv4/IPv6 address** that matches that code. Whitelisting is arranged through the sales representative / IT team. (The Smart integration page says PenCarrie IT provides access and documents within 1-2 days, then setup takes days to weeks; integration is free.)
- **Test vs live:** sandbox `https://sandbox.pencarrie.com/gateway`, live `https://pencarrie.com/gateway`. All development and testing must be done on the sandbox, and PenCarrie must be told before go-live. Whether the sandbox needs its own whitelisting or a test customer code is not stated.
- **Protocol:** HTTPS, POST only, one endpoint (`/gateway`). Parameters are form-data (not JSON): `function`, `code`, plus `args[0]` or `xml`. Function and parameter names are lowercase; the XML has no prolog and lowercase names.
- **Functions:** `pcgetstock`, `pcgetstockprices`, `pcgetstockcsv` (all stock as CSV, free-to-sell, for periodic bulk), `pcget` (one order by `pc_ordercode`), `pclist` (all order headers), `pcautoorder` (create an order from XML), `pcupdate_new` (new empty open order), `pcupdate` (change header of an editable order), `pcallocate` (add/remove lines on an OPEN/PARKED order; quantities are additive).
- **Rate limits:** no number given; a fair-use policy. Excessive polling (especially `pcgetstock` instead of `pcgetstockcsv`) can lead to temporary access removal. Fine for a few orders a day.
- **Orders:** `pcautoorder` takes one XML document:
  - `<orders dt="..." code="CPIL">`: `dt` is a unique 16-character submission key that makes the call **idempotent** (normally `YYYYMMDDHHmmSS`). Reusing a `dt` returns `<processing dtx=... pc_ordercode=.../>` instead of creating a second order. Several `<order>` elements are allowed per call.
  - `<header>`: `ref` (our PO identifier, **max 14 characters**, letters/digits/underscore, **must be unique**), `code`, either `deladdcode` (a pre-registered PenCarrie address, ask them for the list) or `delcompany`, `add1`..`add5` (50 chars each), `postcode` (15), `country` (3-letter-style code, GB for the UK); `del_tid` (carriage option); `parkorder` (0 process through credit control but not if any item is back-ordered; 1 leave open for additions (the default if omitted); 2 process regardless of back-order status); `assumebo` (1 back-order shortages; 0 skip lines that cannot be filled completely); `placedby` (40), `contact`, `sn_email`/`oaemail` (confirmation email), `mobile` (DPD text alerts), `shipdate` (dd/mm/yyyy), `invpicktext` and `invcomment` (255, free text; the comment prints on the despatch note), `plaincover` (-1 = plain cover, PenCarrie branding removed). Northern Ireland orders also need `atrisk`, `b2c`, `thirdparty` and an `<exportdetails>` block (receivername etc.); the same applies to any non-GB country.
  - `<line prodcode="..." qty="N" ref="..."/>`: **`prodcode` must be PenCarrie's own SKU code** (for example `JC001 ACW L`, with spaces), `qty` is the total required, `ref` is our reference for the line (up to 100 characters). **One line per product variant** per order.
- **Response:** XML. On success the order header echoed back, each `<line>` with `conf`, `quantity` (delivered), `backord`, `orderquan`, `skucodein`, `matched` and `status="Submitted"`, and a `<linesresult><allocations pc_ordercode=... custorderno=... >` block with `conf="true|false"` per line and `fts` (free to sell). PenCarrie's own order reference is `pc_ordercode` (like `CPIL_Order123`), and the order number is `ordno`. On rejection an error node is returned (its exact shape is not shown in the guide).
- **Delivery codes (`del_tid`), the ones that matter for a Leeds warehouse in England:** Next Day 91, 48 Hours 601, Pre-10:30 93, Pre-12:00 92, Saturday Pre-12:00 94, Saturday anytime 2242, Sunday Pre-12:00 2244, Sunday anytime 2243, Own Carrier 100. **Collection** is a custom address with every address element and the postcode set to `COLLECT` and `del_tid` 201. If `del_tid` is omitted, PenCarrie uses the default option for the chosen address. Scotland, Northern Ireland, the Republic of Ireland, islands and international have their own tables (Appendix D); we only need England at present.
- **Our price file (CPIL.xlsx, 25 Nov):** 20 columns. Header (Flow observation): `mystat, prodcode, supprodcode, style, colour, longcolour, size, position, brand, price_ctn, price_pck, price_sngl, vatcode, PenCarrieEAN, commoditycode, styledescprint, country of origin, cartonsize, packsize, brandbarcode`. First rows: `prodcode` = `001M BLK 28/R` (style, colour, size/leg, with spaces: this is the form the order API wants), `supprodcode` = `0R001M036AR` (a different, brand-side code), `price_sngl` 17.55. Note `prodcode` holds the PenCarrie SKU in this file, so docs/buying.md's wording "prodcode = PenCarrie's code" is right.

### 2.2 Prestige Leisure (account C31132): API, documentation not received

**What is actually known** (from Frazer Horswell's email and the customer file):

- Prestige say they offer **"EDI/API"** and that documentation was attached; it is not in what we hold. Nothing about endpoints, request/response format, authentication, a test mode, rate limits, order or line reference limits, or delivery codes is known. Do not guess these.
- **Stock feed:** a public CSV (`stockfeed.csv`, with a mirror on a second host in case of outages). Also an FTP login for "stock" data (credential in the email, not copied here). This is for stock levels, not orders.
- **Customer product/price file (C31132.csv, two zips):** 48.6 MB, about 63,000 rows, 49 columns. Header (Flow observation): `SKU Code, Catalogue Code, Style, Supplier Code, Colour Code, Colour, To Fit Size, To Fit Leg Length, Alternative Size, Product Description, ... Brand Code, Category Code, Brand Name, Category Name, Carton Quantity, Country/Region of Origin, Commodity Code, EAN, GTIN, Net Weight, Duty, Status, Price, Brand Discount, Style Discount, Customer Price, Page Link, Image Link, Customer`.
  - `SKU Code` is unique per row (no duplicates) and is the style + colour code + size (+ leg length), for example `001MBLK30L` and `KK352MNAVXL`. `Supplier Code` is the brand's own style code (`001M`, `KK352`). SKU lengths vary from 9 to 16 characters.
  - `Customer Price` = `Price` after brand and style discounts (for the sample row, 19.4 less 12% = 17.072). Prices go to three or four decimals, so cost rounding needs a rule.
  - `EAN` is empty on 14,990 of about 63,000 rows. `Status` is a number (0 for about 49,700 rows, then 3, 5, 9, 12, 15, 20, 21 ...): its meaning is unknown. The `Customer` column is C31132 on almost every row but has stray image URLs on about 230 rows, which means some text fields contain commas or line breaks and a naive parser will misalign them.
  - The two zips are different versions: the later "Price File" one has 63,180 rows against 63,173 in the other, and about 4,600 rows differ (7 SKUs added or removed). Use the later one and ask which is current.
- **Flow observation (docs/buying.md, 23 Nov):** none of the item codes Flow knows were in either Prestige file, so Flow has no Prestige prices yet, and the old Prestige supplier card is switched off (use the one named USE THIS).

## 3. How Flow's existing electronic order works (summary)

- `flow.send_purchase_order` for a supplier whose `order_method` is `api` or `edi` calls `flow.po_send_electronic`, which stores a payload in `flow.po_transmissions` with status `pending_review`. A manager or admin approves it (`po_tx_approve`) which makes it `queued`. n8n claims with `public.flow_po_tx_claim(method, limit, supplier-name-filter)`, which sets `sending` and is never handed out twice, then reports `public.flow_po_tx_done(id, supplier_ref, response, actor)` or `public.flow_po_tx_failed(id, error, response, actor)`. A failed order stays visible and a person approves it again to retry. One live order per PO.
- **Payload built by `flow.po_tx_payload`:** `po_id`, `po_ref` (refused if longer than 20), `currency`, `notes`, `required_by`; `supplier` {id, code, name, method, `account_number`}; `delivery` (the `buying.delivery_address` setting: name, line1, line2, town, county, postcode, country_code, country_name, contact_name, phone); `shipping_option` {name, cost, notes} for the supplier's **default active** option; `lines` [{`line_ref` (line number as text), `sku` (= supplier_sku if set, else Flow's sku), `qty`, `unit_cost`}]. Deliver-to-producer POs are refused for now.
- **Ralawise pattern to copy:** log in, place the order (reference = PO number up to 20 characters, line reference up to 15), delivery code defaults to `UKMAIN-UKNBD` and a code written in the default shipping option's notes (`code: UKMAIN-12P`) overrides it, at most 3 orders per run, `TEST_MODE` places the order as `APITEST` and marks it failed with a note. ORN: builds a CSV, in test mode does not upload.
- The payload contains no "which delivery code" field, so the notes convention is how a code travels. The supplier's other options are not in the payload, only the default one.

## 4. Mapping onto the existing payload, and what is missing

### 4.1 PenCarrie

| PenCarrie needs | Flow payload today | Gap / action |
|---|---|---|
| `code` = CPIL | `supplier.account_number` | Check the PenCarrie supplier card holds CPIL, and set `order_method` to `edi` (buying.md says it is still email). Nothing else to build. |
| `ref` max 14, unique, `[A-Za-z0-9_]` | `po_ref` allowed up to 20; Flow refs look like `<prefix>-<n>` | **Gap:** the hyphen is not allowed in the guide's description (underscore is). Longer than 14 characters fails. Convert `-` to `_` in n8n and fail early if the result is over 14. Better: a per-supplier reference limit (4.3). Also confirm with PenCarrie that a hyphen is really rejected. |
| `dt` unique key | not present | n8n builds it. To keep it idempotent across retries it must be **stored**, not regenerated: derive it from the transmission (for example, the date and time the order was claimed) and write it into `response` on first attempt. Otherwise a retry after a timeout could create a duplicate order; with a stored `dt` a retry gets the `processing dtx` reply instead. |
| `del_tid` | `shipping_option.notes` | **Gap:** put `code: 91` (or 601, 93 ...) in the notes of each PenCarrie shipping option on the supplier card, exactly as for Ralawise. Need Daniel's choice of default (see questions). Without a code PenCarrie picks its default for the address, which is acceptable as a fallback only if Daniel agrees. |
| Delivery address (`delcompany`, `add1`..`add5`, `postcode`, `country`) | `delivery` | Maps directly: name to `delcompany`, line1/line2/town/county to `add1..add4`, `add5` blank or the country name, postcode, `country_code` GB. Each is 50 characters; n8n should cut or fail, not silently truncate. |
| `placedby`, `contact`, `sn_email`, `oaemail` | `delivery.contact_name`, none for email | **Gap:** no ordering email address in the payload. Use a fixed address (a purchasing mailbox) from a Flow setting or the n8n workflow, and set `oaemail=1` so PenCarrie emails an acknowledgement. |
| `line prodcode` (PenCarrie SKU with spaces, max 32) | `sku` = `supplier_sku` else Flow `sku` | **Key gap.** Flow's item codes may be the brand code or DecoNetwork's code; PenCarrie only accepts its own code (`001M BLK 28/R`). The price loader's "PenCarrie price file" layout matches Flow items on either `prodcode` or `supprodcode` but docs/buying.md does not say whether it saves `prodcode` into `supplier_offers.supplier_sku`. **Check, and if not, make it do so** (migration 89 already lets `catalogue_import` store `supplier_sku`, never overwritten by a later import without one). Then the existing `coalesce(supplier_sku, sku)` sends the right code with no change. Also refuse a line with no PenCarrie code rather than send a Flow code. |
| `qty` | `qty` | Direct. |
| `line ref` (up to 100) | `line_ref` = line number as text | Direct; better to send the Flow SKU so the despatch note shows it. |
| One line per variant | not enforced | A PO could contain the same item on two lines. Merge or fail in n8n (sum the quantities). |
| `unit_cost` | present | PenCarrie takes no price on the order; their account price is used. Compare the price in the response or in the invoice with `unit_cost`. Not needed for the first version. |
| Northern Ireland and non-GB | not supported | Out of scope: refuse any non-GB delivery address in n8n. |
| `invcomment`/`invpicktext` | `notes` | Put the PO reference and notes in `invcomment` (255 characters). |

### 4.2 Prestige (provisional: depends on the missing document)

| Likely need | Flow payload today | Gap / action |
|---|---|---|
| Account number C31132 | `supplier.account_number` | Put C31132 on the card used for ordering (the "USE THIS" card) and set `order_method` to `api`. |
| Login / key | n/a | Unknown style. A credential in n8n (by name: "Prestige API login"), set up from the real document. Daniel's emailed FTP login is for the stock feed only and is not the order login unless the document says otherwise. |
| Product code | `sku` = `supplier_sku` else Flow `sku` | Prestige's own code is `SKU Code` (for example `001MBLK30L`); the catalogue shows Flow holds none of them. Needs a loader layout "Prestige price file" (key `SKU Code`, price `Customer Price`, `supplier_sku` = `SKU Code`, `Supplier Code` as style) and a linking step for items carrying DecoNetwork numbers, like the Ralawise linking built in v67. |
| Order reference, line reference, delivery method code, response format, test mode | n/a | **Unknown.** |

### 4.3 Database changes worth making (small; none are needed to start sandbox testing for PenCarrie)

1. **Per-supplier reference limit.** `po_tx_payload` refuses over 20. PenCarrie's limit is 14. Add a setting `buying.po_ref_max` (JSON object keyed by supplier code, default 20) read by `po_tx_payload` so a too-long reference is refused when the order is prepared (with a plain reason) instead of failing at the supplier. New migration, sequenced after pending migration 101 which also patches `po_tx_payload`.
2. **Delivery code in the payload.** Ralawise's convention (`code: ...` in the shipping option notes) works for any supplier and needs no schema change. Optionally, `po_tx_payload` could parse it and add `shipping_option.code`, so the n8n workflows stop each doing their own regex. Not required.
3. **A stored idempotency key.** Either rely on `response` (written by `po_tx_failed`/`done`, so it is not written before the first attempt completes) or add a nullable `submit_key text` to `po_transmissions` set at claim time. A column is safer for PenCarrie's `dt`: set it once at claim and re-use it on retry. Small migration.
4. **PenCarrie supplier card:** `order_method` to `edi`, account CPIL, shipping options with `code: <del_tid>` notes. Data, not schema, done through the Suppliers page.
5. **Price loader:** confirm or add the "PenCarrie price file" saving `prodcode` as `supplier_sku`; add a "Prestige price file" layout.

## 5. Build plan: PenCarrie n8n workflow (unpublished draft)

Name: `ATAM_FLOW · Supplier orders: PenCarrie (EDI API)`. Same shape as the Ralawise and ORN drafts. **Do not publish** until the IP whitelist, a sandbox test and a go-live notice to PenCarrie are done.

**Credentials (by name only):** the Flow database access the other two workflows use (the Supabase service role, whatever they call it); no PenCarrie secret exists (customer code CPIL is not secret, but keep it in the Code node constants or a workflow variable, not the payload).

**Nodes:**
1. **Schedule Trigger** (every 5 minutes, same as the others) plus optionally a manual trigger for tests.
2. **HTTP Request: claim.** Call `flow_po_tx_claim` with `p_method='edi'`, `p_limit=3`, `p_supplier='PenCarrie'` (the filter is "name contains", so check no other supplier name contains PenCarrie).
3. **Split Out** the `orders` array; stop if empty.
4. **Code: build XML and decide.** Holds `TEST_MODE = true` at the top. Checks, and sends failure if any fails: every line has a PenCarrie code; no duplicate codes (merge quantities); country is GB; reference converted and at most 14; every address element within 50 characters; a `del_tid` found in the shipping option notes (or an explicit decision to omit it). Builds the `pcautoorder` XML (`parkorder="2"` or `1`, see questions; `assumebo` as agreed; `oaemail="1"`; `plaincover` as agreed) and a `dt` (stored, see 4.1). Escapes XML special characters in every name and address. Sets URL to sandbox or live.
5. **IF TEST_MODE.** Test mode points at the **sandbox** URL and sends the order there with reference prefix `TEST` (the guide gives no "test order" marker, unlike Ralawise's `APITEST`; the sandbox is the test mechanism), then marks the Flow order **failed** with a note "TEST_MODE: sent to the sandbox only, nothing real placed", keeping the sandbox response. If the sandbox is not reachable from n8n (IP), test mode only builds and stores the XML in `response` without sending (as ORN's test mode does). Live mode posts to the live URL.
6. **HTTP Request: POST** to `/gateway`, form-data fields `function=pcautoorder`, `code=CPIL`, `xml=<built XML>`; follow redirects (the guide's samples use `-L`); timeout around 60 seconds; do not auto-retry (continue on error and let the next node judge).
7. **Code: read the response.** Parse the XML. Success needs `pc_ordercode` present, no error node, and each `<line>` with `status="Submitted"` and each allocation `conf="true"`; a `processing dtx` reply means "already received": treat as success only if the `pc_ordercode` is returned, otherwise fail with a person-readable reason. Lines with `backord` above zero or `quantity` below `qty` produce a warning, not a failure.
8. **HTTP Request: done or failed.** `flow_po_tx_done(id, pc_ordercode, response, 'n8n')` with `response.warnings` set for any short or backordered line (the existing function stores `warnings` in `last_error` so a person sees it); otherwise `flow_po_tx_failed` with the reason in plain English.
9. **Error branch** on the HTTP node: any timeout or non-XML answer goes to `flow_po_tx_failed` ("PenCarrie did not answer; check on PenCarrie before approving again, the order may have been placed"). Because `dt` is stored, an approved retry cannot create a duplicate silently.
10. Throttle: loop with a short wait between orders.

**Test plan:** (a) PenCarrie confirms the sandbox customer code and whitelists the outbound IP; (b) from n8n, `pcgetstockprices` for one style (read-only) to prove connectivity and compare a price with the price file; (c) `pcautoorder` of one line on the sandbox with `parkorder=1`, then read it back with `pcget`; (d) a sandbox order for a mix including an out-of-stock line and an unknown code, to capture the real error and backorder shapes; (e) one live order with a small quantity, approved by a manager, with PenCarrie told first. Only then switch `TEST_MODE` off.

## 6. Prestige n8n workflow: built (8 Dec 2026) as email CSV, test mode

Prestige's EDI & API guide v1.2 (received 8 Dec) shows there is no ordering API: orders are a CSV emailed to sales@prestigeleisure.com (or sent by FTP). Built: `ATAM_FLOW · Supplier orders: Prestige (CSV email)`, unpublished, `TEST_MODE = true`. It claims approved orders (`p_method='edi'`, `p_supplier='PRESTIGE'`), writes one row per line (account C31132, PO reference, Prestige SKU, quantity, line reference) plus a `SHIPTO` row with the full pipe-separated address (ASCII, no commas, country GB), and in test mode keeps the CSV on the order as a failed attempt. Live mode emails the CSV from an Outlook credential (mailbox still to be chosen) and records done/failed. Open questions for Prestige: release method 2 (immediate), emailed orders to sales@ and from which address, acknowledgement format, full-address SHIPTO accepted.

The older plan below assumed an API and is kept for reference.

### 6.1 Original plan (API, superseded)

Name: `ATAM_FLOW · Supplier orders: Prestige (API)`. **Blocked on the real documentation.** Build order once it arrives:

1. Read the document and fill in section 2.2 and 4.2 with the real facts.
2. Credentials (names only): "Prestige API login" (type and fields depend on their authentication), the Flow database access. The FTP login in Daniel's email belongs to a separate "Prestige stock feed" credential, if a stock sync is wanted; it must not be reused for orders.
3. Nodes (same spine as PenCarrie): Schedule Trigger; claim (`p_method='api'`, `p_supplier='Prestige'`; note Ralawise is also method `api`, so the supplier filter is essential); Split; authenticate if tokens are used; Code (build the request, `TEST_MODE = true`, checks for supplier code on every line, reference length, address); IF TEST_MODE (use their test mode if they have one, otherwise build and store without sending, as the ORN draft does); HTTP Request (place order); Code (read the response, supplier order number, any warnings); done / failed calls; error branch; throttle to their rate limit.
4. Test plan as for PenCarrie, using whatever test facility the document describes.

Meanwhile, these can be done without the API document: load the Prestige customer price file into the catalogue (new layout, section 4.3), so Flow has Prestige prices, and link DecoNetwork-numbered items to Prestige codes (the same way v67 did for Ralawise).

## 7. Risks

1. **PenCarrie requires a static whitelisted IP.** n8n Cloud's outbound IP is shared and may change, which PenCarrie cannot whitelist reliably. Options: ask n8n whether this plan has static IPs; send the calls through a small fixed-IP relay (a cheap VPS or a Cloudflare/other worker with a fixed egress); or ask PenCarrie about their CSV ordering option (the guide lists "Ordering CSV" for "Adept" users). Decide before building. Highest risk for the plan.
2. **Real orders on a live system.** PenCarrie's sandbox is separate (good); Prestige's is unknown. Keep `TEST_MODE`, the manager approval and a first small live order.
3. **Duplicate orders** after a timeout. Mitigated for PenCarrie by a stored `dt`; for Prestige unknown (ask whether they support an idempotency key or a unique reference check).
4. **Wrong product code.** Sending a Flow or DecoNetwork code instead of the supplier's own would order nothing or the wrong item. Refuse lines with no supplier code; show a plain reason.
5. **Reference rules.** PenCarrie reference max 14 and unique; hyphens may be refused; Flow allows 20. A refused order wastes an approval.
6. **Back-orders and short supply.** With `assumebo=0` lines that cannot be filled are skipped silently; with `assumebo=1` stock arrives later. Whichever is chosen, the response must be read line by line and shortfalls shown to the buyer (Flow stores `warnings`).
7. **One line per variant** on PenCarrie; duplicates in a PO must be merged.
8. **Delivery code per region.** The wrong `del_tid` for the postcode may change cost or be rejected; only England is handled; Northern Ireland, Scotland and abroad must be refused until built.
9. **Credentials in email.** A Ralawise login and a Prestige FTP login are in plain text in Daniel's mailbox. They should be changed once stored in n8n; never put them in Flow, the repository or chat.
10. **Prestige price file quality:** stray columns from unescaped text, two differing versions, many empty EANs, an unexplained `Status`, prices to four decimals.
11. **Unknown cost and cut-off times.** No lead times or order cut-offs are known for either supplier (the supplier cards hold none).
12. **Free text sent to a supplier.** PO notes go into `invcomment`; staff must not put customer data there. Strip or limit.
13. **Pending migration 101** also rewrites `po_tx_payload`; a new migration must follow it, not replace it.

## 8. Questions for Daniel

1. Prestige: Frazer says documentation for the EDI/API was attached to his 23 Nov email, but the copies you forwarded only have the price file and signature images. Can you ask him to resend the actual API/EDI document (and say whether there is a test mode)?
2. PenCarrie's "EDI" is an HTTPS/XML API that only accepts calls from a fixed IP address they have whitelisted. Are you happy for us to ask PenCarrie about their CSV ordering instead, or to set up a fixed-IP relay? (Do you know if our n8n plan has a fixed outbound IP?)
3. Can you ask PenCarrie IT for: the sandbox access (and the customer code to use there), whitelisting of the IP we will use, their list of stored delivery address codes (if any), and a copy of their error-message list?
4. For PenCarrie orders delivered to us in Sherburn, which service should be the default: Next Day (91), 48 hours (601), or Own Carrier (100)? And should we use other options sometimes (pre-10:30, Saturday)?
5. When an item is out of stock at PenCarrie, should the order back-order it, or skip the line and tell us?
6. Should PenCarrie orders be sent complete straight away (so they go to picking at once), or left open for you to add to first?
7. Which email address should PenCarrie send order acknowledgements to, and which name should show as the person placing the order?
8. Should PenCarrie send our orders in plain packaging (no PenCarrie logos)? We think not, as the goods come to us, but please confirm.
9. Is the account number for Prestige orders C31132 on the card named "USE THIS"? And is CPIL the right PenCarrie account for orders?
10. Which Prestige price file is current: the one in the first zip or the one named "Price File" in the second? And what does their `Status` number mean?
11. Does "WW Supplier Details.xlsx" (sent 2 Dec) have the Prestige and PenCarrie contacts and order cut-off times? I have not opened it yet.
12. A Ralawise login and a Prestige FTP login were sent in plain email. Please change both once I confirm they are stored in n8n, and send any new logins through a password manager or tell me and I will set them up directly in n8n.
