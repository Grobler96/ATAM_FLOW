# Main internal UI (command centre)

`apps/dashboard`: Vite + React + TypeScript, static build, hash routing, dark glass "mission control" design. It **extends** the Exceptions page built earlier (that page now lives inside this shell as `pages/Exceptions.tsx`); the backend, n8n workflows and contracts are unchanged apart from extra read-only views.

## What it reads and how

- **Reads** only `public.ui_*` views and three functions (`ui_search`, `ui_activity`, `ui_order_history`), all applying the signed-in person's own access (migrations 22-25). Anonymous users and people with no ATAM_FLOW role get nothing.
- **Acts** only through n8n webhooks, which re-check the login and role on every call: sync-orders, sync-stock, sync-purchase-orders, run-allocation, run-scheduler, run-exceptions, exceptions, purchasing, selection, production.
- One shared data cache (`data/store.ts`): each view is fetched once, shared by every screen, refreshed every minute while visible, and a failed refresh keeps the last good data.
- **Cut-off lists are never silent.** Every view is loaded with a row limit (5,000 by default; the stock movements on a SKU use 2,000). If a list reaches its limit, a red **Not everything is shown** banner appears above the page naming the list and how many rows it holds, and says counts and totals may be too low. A big list (1,000 rows or more) that did not reach the limit gets one extra count request, to catch the API returning fewer rows than exist (a server-side maximum). The banner goes away when the list is no longer on screen. Code: `data/cutoff.ts` (rules, with unit tests), `data/store.ts`, `components/CutOffBanner.tsx`. Not done: loading the rest of a cut-off list (there is no page-by-page loading: paging needs a stable order, and the views do not guarantee one); a list that is cut off is warned about, not completed.

## Design system (`src/design`, `src/ui`)

Tokens (`tokens.css`): surfaces, text, brand, status colours, type scale, spacing, radius, elevation, motion. Nothing styles itself with raw values.
Components: Button, Chip, Status chip, Tag, Panel, KPI card, Segmented control, Tabs, Field/inputs, Facts grid, Callout, Timeline, Skeleton, Empty / Error states, Progress, Drawer, Modal, Toasts with a run state, DataTable (sort, per-column filters, search, windowed rows, saved views, bulk select, CSV), charts (sparkline, bars, stacked bar, heatmap, all SVG, no dependency).

## App shell

Persistent sidebar (12 sections, collapsible, off-canvas on a phone), top command bar (global search, time range Today / This week / This month / All, Quick actions, sync status, notifications, account), status bar (online state, DecoNetwork data age, last screen refresh).
**Command palette**: `/` or `Ctrl/Cmd + K`. Live search across orders, SKUs, POs, producers, bins, movements, exceptions and labels, plus pages and actions. Chords: `g` then `h o p s u r w a e l n t`. `?` lists shortcuts.
**Workflow runs**: every n8n trigger shows a progress toast, then a result toast with a summary and a link to what changed, and the data refreshes. A workflow that is not published says so plainly.

## Pages: what is built and what is not

| Page | Built | Not built yet (and what it needs) |
|---|---|---|
| **Command Centre** | The three jobs to do first, each with a reason and a button; every open order as a garment on its step; items due each day; what changed since your last visit; 15 KPI tiles that drill into the filtered list (see [command-centre.md](command-centre.md)) | Jobs assigned to a named person; putting a job off for everyone rather than on one screen |
| **Orders** | All requested columns (except last-update detail), 11 default views, 10 filters, search, sort, saved views, bulk select; shown as cards, a calendar by due date or this table (see `docs/orders.md`); a full page for each order, with five steps; "How Flow worked this out" (allocation reason and score bars, sequence reason, supplier/producer choice); override of a production position with a mandatory reason; supplier/producer comparison with what-if | Garment-type and PO-status filters; bulk send-to-producer, labels, status change, bin assignment (their workflows are not built) |
| **Production** | Board (8 columns), schedule with machine timeline, system position beside any override, reasons and score breakdown, machine cards with live status, report / end downtime, impact and recovery options, downtime history, add/edit machines, re-plan button | Drag-and-drop and manual stage moves; operators and maintenance schedules; Machine actions workflow must be published. See [machine-downtime.md](machine-downtime.md) |
| **Stock** | A grid by size with the short ones first, or a list (see [buying-and-stock-pages.md](buying-and-stock-pages.md)). List with all requested columns, 8 views, filters; detail with reorder recommendation, **shortage advice (wait / substitute / reorder / split / tell the customer), approved alternatives, supplier offers**, movements, incoming POs, orders that need it, producer holdings, discrepancies | Slow / dead stock, stock ageing (need history); alternative SKUs (approved-alternatives step) |
| **Purchasing** | An overview: late deliveries to check, what is still to come, and what still needs buying (see [buying-and-stock-pages.md](buying-and-stock-pages.md)); PO list, detail with lines and actions (approve, prepare email, acknowledge, cancel), discrepancies, **email review queue (approve / cancel)**, supplier comparison table with reliability history, chase drafts for late POs (review-first); create PO from waiting orders | Supplier comparison inside the create-PO dialog is the simple table, the full per-SKU engine comparison is per order |
| **3PD Producers** (renamed 21 Nov 2026; in the sidebar under Settings, with a card on the Settings page; its address `#/producers` is unchanged so scan links keep working) | Producer list, add/edit producer, rate cards, new movement, consignment page (progress, next step, pick/pack/dispatch, producer steps, book return in, check, direct dispatch, cancel, timeline), discrepancies with resolve | Needs the Movement actions workflow published and real producers loaded; no producer portal; job sheet not emailed. See [producer-movements.md](producer-movements.md) |
| **Warehouse / Bins** | Bin list and drawer, create bins, put away with suggestion and audited override, move, release/empty, status, stock locations, search | Needs the Warehouse actions workflow published; no bins exist yet. See [warehouse.md](warehouse.md) |
| **Goods in** | Pick any delivery, tap each size as it is counted, say what happened to missing or extra ones, book it in | Photo upload from device not built |
| **Designs** (was Artwork & Job Packs; its lists are at `#/artwork/orders`, `proofs`, `packs`, `versions`, `drive`) | Readiness by order, file versions, job packs | Preview, download, upload / replace, regenerate, send to producer (need the artwork file workflows and DecoNetwork credentials) |
| **Quality** | To-check queue, rework jobs with start / finish / cancel / replacement tracking, check history, per-method checklist, record check dialog with pass / fail ticks | Needs the Quality actions workflow published; checklist items are placeholders. See [quality-rework.md](quality-rework.md) |
| **Exceptions** | Full list with groups, filters, ageing, detail with actions (assign, status, note, resolve, cancel, write off), raise an issue | None of substance |
| **Labels** | Awaiting-print list, generate (6 types), preview with QR + barcode, A4 / thermal print, reprint with reason, print history | Needs the Warehouse actions workflow published; not tested on a physical printer |
| **Analytics** | Due-date profile, pipeline, exceptions by area and age, late POs by supplier, shortages by urgency, revenue and cost exposure, all clickable | Trend lines for throughput, on-time rate, utilisation, downtime, rework, supplier / producer performance and margin by producer need history, which builds as work flows through ATAM_FLOW |
| **How-to videos** | List of short tutorial videos with search and topic filter, each opening with its written steps and a button to the real page; a plain "on the list" panel for videos not made yet | Needs the private `tutorials` bucket and the video files (see [how-to-videos.md](how-to-videos.md)); until then it shows the steps only |
| **Settings** | Account and role, every engine setting with its explanation (read-only) | Editing settings from the UI |

## Roles

Admin and manager can do everything; production, warehouse and others can work exceptions and run the workflows for their area; viewers are read-only. The UI hides or disables what a role cannot do and the webhooks enforce it again.

## Run, test, publish

```bash
cd apps/dashboard && npm install
npm run dev       # local
npm test          # unit tests
npm run build     # type-check + production build
npm run e2e       # browser test against a fully mocked backend (synthetic data); screenshots in e2e/shots
```
Publishing is described in [dashboard.md](dashboard.md) (merge to `main`, enable Pages from Actions). Workflows the UI calls that are still unpublished: exceptions (detector and actions), purchasing, selection, production, scheduler, artwork.

## Adding a page

Create `pages/Thing.tsx` using `useView('ui_...')` for data and `DataTable` / `Panel` for layout, add it to `NAV` in `router.ts` and to `AppShell`. Do not add raw styles: use the tokens and components.
