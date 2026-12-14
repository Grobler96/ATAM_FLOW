# Decorator portal

A separate, phone-friendly web page where each third-party decorator signs in securely and works their jobs: `portal.html` next to the main app (for the live site, `https://grobler96.github.io/ATAM_FLOW/portal.html`). It is a separate bundle: no internal screen or code is shipped to decorators.

## What a decorator can do
1. **Sign in** with their own email: a secure one-time link is emailed each time. No passwords. They see only the jobs (consignments) sent to their company, with the order numbers, customer names, quantities, due date and your instructions for their work. No prices, no other decorators, no internal pages.
2. **Accept the job**, or **decline** with a reason (raises a critical exception).
3. **Check the goods in**: count each line, report damaged units and the problem type, add photos. A clean count is one tap. A count or condition problem raises a "Decorator reported a problem" exception and needs words.
4. **Update the stage**: start production, production complete, or report a **delay** with a new date and reason (raises an exception).
5. **Ship back**: courier, tracking reference and units sent (fewer than expected needs an explanation and raises an exception). For direct-to-customer jobs, record the courier and tracking to the customer.
6. **Message us** on the job and add photos. Unanswered messages raise an exception after 24 hours.
7. **Job pack and artwork downloads:** on each job, the current job pack (version, due date, instructions, what to make and where, sizes) with a **Download** button for each artwork file and its specs (format, stitch count, size). They only ever get the latest version of the packs for their own jobs, never an older or blocked pack, and nothing else in the artwork store. If a file has not been stored yet the screen says so. No costs or margins are returned (the portal function returns a fixed list of fields).
8. **Scan a parcel label** on the job list (camera, a hardware scanner or typing the TP number) to open that job. A parcel that is not theirs is refused with a plain message.
9. **Photos per item at check-in:** each line has its own photo box, as well as photos of the whole delivery; each photo is saved against its line.
10. **Report spoiled units** once the goods are checked in and until they are sent back: choose the line, how many, what happened (stained, misprint, machine fault, damaged, wrong item, other), a few words, and an optional photo. It becomes a *suggested* waste record that a person confirms or dismisses on the Waste page (so it counts for nothing until then), is logged on the job and is posted in the message thread. A decorator cannot report more units on a line than were sent (dismissed reports free their units again) and sees only their own reports and where each stands, never costs or internal notes. Damage found on arrival still goes in the check-in. Functions: `portal_report_spoilage`, `portal_spoilage`; tests in `portal_spoilage_test.sql`.
11. **DTF prints** (migration 75, applied): a separate `DTF prints` page for orders assigned to them, with file downloads, an order sheet and marking prints in production or produced. See `docs/preproduction.md` (Phase C).

Everything feeds the existing consignment lifecycle, events, audit trail and exceptions, with the actor shown as `producer:<name>`.

## Direct to customer jobs (migration 62, 11 Nov 2026)
Some jobs are posted by the decorator straight to the customer, so the goods never come back to us (consignment type "Producer ships to the customer").
- **Where to send it:** once the decorator has accepted the job, the job screen shows the customer's delivery address and method for each order on it, with a note not to send it back to ATAM. It is hidden before they accept and after the job is closed, and never shown on jobs that come back to us. The address comes from the order in DecoNetwork; for an order that has none, `orders.ship_to_override` is used (set by hand). If there is no address the screen says so and asks them to message us before shipping.
- **Photo of the finished goods:** a direct job cannot be marked complete in the portal until the decorator has added at least one photo of the finished goods (evidence kind "finished"). We do not see these goods before the customer does, so this is our evidence of what left. Staff can still record the step on a decorator's behalf.
- **Not built:** a sample or spot check by us, a customer tracking page from us, and marking the order shipped in DecoNetwork (still done by a person).
- Tests: `supabase/tests/portal_direct_test.sql`, `e2e/portal.e2e.mjs`.

## Our side
- **3PD Producers page, drawer, "Portal sign-in":** invite a person by email (manager/admin), switch them off or on with a reason (locks them out at once).
- **Consignment drawer, "From the decorator":** counts and conditions, photos, message thread with a reply box, and "Mark the problem as dealt with".
- Writes go through the unpublished Operations actions workflow (`portal_add_user`, `portal_set_user`, `portal_reply`, `portal_resolve`).

## Security model
- Portal users are **not** in `flow.user_roles`, so every internal view and function stays closed to them. They can run only the `public.portal_*` functions, each of which resolves identity from the login and touches only that decorator's own consignments. Anonymous visitors can call nothing.
- A login only gets access if its **verified email** matches an invited, active `flow.producer_users` row, and the sign-in page itself is invite-only (see setup note 3). An unconfirmed email, an unknown email or an ATAM team email is refused. Invitations are claimed on first sign-in.
- Photos go to a private storage bucket (`producer-evidence`, 10 MB, images and PDF) in a folder per decorator; a decorator can only write to and read from its own folder; ATAM team members can read all.
- The portal keeps its session separately from the main app.
- Tests: `supabase/tests/portal_test.sql` (isolation, refusal cases, every action, exceptions, switch-off) and `e2e/portal.e2e.mjs`.

## Portal hardening (migration 59, 10 Nov 2026)
- **Inactivity sign-out:** after `portal.security.idle_minutes` (placeholder 120; 0 switches it off) with no activity the decorator is signed out. It is enforced by the database on every portal call, so it holds even if the page is tampered with, and the page also signs out on its own and says why. While someone is working the page quietly keeps the clock fresh.
- **Sign-in log:** each new session is recorded (first sign-in, new device, ordinary sign-in), plus any login that reaches the portal but is not an invited decorator ("Refused", once an hour per address). Staff see the last few under **Portal sign-in** on the Producers page. The address comes from the request headers; the device is a fingerprint of the browser string, not a location lookup.
- **Company addresses only:** inviting a personal-mail address (gmail, outlook, hotmail, yahoo, icloud and similar; list in `portal.security.personal_domains`) is refused. An admin can allow one named address with a written reason (audited). Existing logins are not removed, but are flagged "personal address".
- Not built: second-step (two-factor) sign-in, unusual-location alerts, shorter link expiry (a project-wide Supabase setting shared with other apps).
- Tests: `supabase/tests/portal_security_test.sql`, `e2e/portal.e2e.mjs`.

## One-off setup in Supabase (needs your project settings, not done by me)
1. **Authentication, URL configuration:** add the portal address to the allowed redirect URLs, or the emailed link will not bring people back to it.
2. **Authentication, email:** the default sender is rate limited and branded Supabase. Before real use, set up your own email sender (for example Resend) and a clear subject and wording.
3. **Invite-only** (done in the code): the portal never creates accounts. Inviting someone (3PD Producers page) creates their sign-in account through the Operations actions workflow, so the emailed link is sent only to people you have invited, and an uninvited address sees the same message as an invited one. For belt and braces, also switch off **Allow new users to sign up** under Authentication in Supabase (it does not affect your team's logins).

## Known limits
- **Stock ledger:** checking in moves the full quantity sent to "at producer" (the system of record). A short or damaged count raises an exception for a person to reconcile; it does not change stock by itself.
- No email notifications to decorators or to us yet (the exceptions and the unread flag are the alerts). - No editing a check-in after it is sent (they message us). Artwork downloads work through the storage rule `artwork_decorator_read`, which is tested through the database function it calls (`portal_packs_test.sql`), not against real storage in the automated tests.

## Upload limits (migration 65, written and tested, **not yet applied to the live database**)
A decorator login can store only a limited number of files, and a limited total size, in one job's folder (`<producer id>/<consignment>/` in the `producer-evidence` bucket). Each file is already limited to 10 MB by the bucket. The limits are **placeholders** in the `portal.upload_limits` setting until the business sets real ones: 40 files and 250 MB per job.
- Enforced by a restrictive storage rule that calls `flow.portal_upload_allowed(name)`. The team and the service role are not limited. The file count is exact. The size check looks at what is already stored (a new file's size is not known when the rule runs), so the last file can take a job a little over the size limit, by at most one file.
- If the check itself fails it refuses the upload rather than letting an unchecked one through.
- A decorator whose photo is refused sees plain words ("this job may already hold as many files as ATAM allows. Tell ATAM in a message and they will sort it out"), not the database's message (`portal/messages.ts`).
- Tests: `supabase/tests/portal_upload_cap_test.sql` runs the real migration file against a stand-in `storage.objects` table (the local database has no storage schema) and tries real inserts as a decorator, the team and the service role. It has **not** been run against real Supabase storage: after applying the migration, upload files as the test decorator until the limit and check the next one is refused.

## Download all as a zip (tidy pack)

A job pack lists one artwork row per garment and position, so the same logo can appear many times. The pack's **Download all as a zip** button (portal) and the Artwork screen's **Download tidy zip** (staff) build a zip in the browser instead:

- Files with the same content hash are one design and are included once.
- Each file is named from the worksheet's design file name (`flow.worksheet_designs.file_name`), with the real extension of the stored file. If two different files share a name, a short position and size is added. With no worksheet match the name is the position and process.
- `WHERE-IT-GOES.txt` lists, for each file, the positions, number of garments, size, stitch count and colours.
- Nothing is renamed in Drive and nothing is sent; `portal_job_pack` returns `content_hash` and `deco_line_id` per artwork row (migration 118). Code: `src/lib/packZip.ts`.
