# 3PD DTF prints, Crew and Quality

Six pages, each with one question or job at the top. The older pages are still there, one click away.

| Page | Address | Older page |
|---|---|---|
| 3PD DTF prints | `#/dtf-3pd` | `#/dtf-3pd/list` |
| Crew: who does what | `#/crew` | `#/crew/list` |
| Crew: skills and hours | `#/crew/skills` | `#/crew/list` |
| Quality check | `#/quality` | `#/quality/list` |
| Repairs | `#/quality/repairs` | `#/quality?view=rework` |
| Checklist | `#/quality/checklist` | `#/quality?view=checklist` |

`#/quality/RW-...` and any `?view=` address still open the older Quality page.

## 3PD DTF prints
- Prints are grouped by order, garment, place and design. An order goes Files ready, Ordered, Being made, Made.
- **Yes, same design** links the design already used in the same place on that order to the prints with none. It can be undone. It never replaces a file somebody added.
- **Ordered** is a note that the decorator has bought the prints (`dtf_items.ordered_at`). Flow does not order or send anything. The message on the page is only copied.
- The leave-by date is the due date less the decorator's turnaround.

## Crew
- Orders with the same design and process on the same day are one job. Today also shows earlier jobs nobody was given.
- **Give them out** uses Flow's own suggestions (`ui_rec_plan`), earliest due date first, and leaves anything where the best person is full or nobody can do it.
- Picking somebody Flow would not have picked asks why.
- **Let X cover** lasts one day (`flow.operator_cover`). It never overrides "Not allowed".
- **Mark off** adds a day off and gives that person's unstarted jobs for the day back. **Back in** only removes a one-day entry.
- With in-house production switched off there are no jobs, so the page shows the waiting work and who could do it.

## Skills and hours
- Tapping a box goes round Not set, Learning, Competent, Expert, Not allowed. It saves about a second after the last tap, or when the page is left.
- **Use 8.30 to 4.30, Monday to Friday** fills in hours only for people with none.

## Quality
- Every check that applies to the order has to be answered. A bad one asks how many, why, and for a photo if the checklist says so.
- A failed check opens a repair, and the order cannot be finished until it is sorted.
- A repair is Waiting, Being fixed, then back on Quality check. If a garment cannot be saved it goes New one needed, Ordered, then back on Quality check.
- When replacements arrive on a finished repair the database makes the second check itself.
- Agreeing the checklist (`qc_checklist_agree`) is for managers and admins. Any later change means agreeing it again.

## Permissions
Skills, hours and the checklist: admin and manager. Prints and crew jobs: also production. Checks and repairs: also warehouse. The database and the action workflows decide; the pages only grey the buttons out.

Everything the pages need from the database is in `20261224000129_crew_and_quality.sql`. It also adds the storage rule that lets staff upload check photos.
