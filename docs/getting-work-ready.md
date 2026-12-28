# Getting work ready

Five pages under **Getting ready** in the menu. Each opens on what needs a person; the table it grew out of is one click away.

| Page | Address | The list behind it |
|---|---|---|
| Getting ready | `#/preprod` | `#/preprod/list` |
| Designs | `#/artwork` (`?d=` a design, `?order=` one order's designs, `?next=first` the ones holding up orders whose stock is here) | `#/artwork/orders`, `proofs`, `packs`, `versions`, `drive`; embroidery by order is `#/embroidery` |
| DTF prints | `#/dtf-prints` | `#/dtf-prints/list` |
| Holding pen | `#/pen` | `#/pen/list` |
| Exceptions | `#/exceptions` | `#/exceptions/all` |

Old links still work: `#/artwork/<order>` opens the order's artwork, `#/pen/<case>` the case, `#/exceptions/<ref>` the issue, and any link that carries filters opens the list.

## Rules

- **A design is a file.** Files with the same content hash are one design. A file Flow never fetched has no hash, so it stands alone.
- **One answer covers every open order** that uses the file (`public.design_answer`). It is recorded in `flow.design_answers` with who and when, and with what each file was before, so `design_answer_undo` puts back exactly that. Orders that are finished are not touched.
- **Approved once, approved again** (28 Dec 2026, Dan). When a new order brings exactly the same file (same content hash) and the last answer about it was yes, `flow.design_repeat` approves it, and `flow.design_repeats` remembers which. It never does so if the design was marked wrong, turned down on any order, sent back with Check it again, or has a swatch under way. If anything goes wrong the file still comes in and waits in To check. Taking the answer back puts prints approved this way back too.
- **A design has a time for each garment** (`flow.design_times`). Prints: 1 minute for each design unless a time is set. Embroidery: by its stitches unless every logo on the line has a time. Planning (`flow.line_minutes`), saving the plan (`flow.make_minutes`) and the pages (`ui_step_minutes`) use the same number. The order's own estimate (from the import) is not changed.
- **A change waits for a manager** unless a manager or admin makes it (`design_time_set`, `design_time_decide`). After a job on My machine, the minutes and garments come from the job's clock, not from what the person types. The Command Centre shows them side by side.
- **An order is in one place** (`laneOf`): held, being made, waiting for stock, waiting for prints, waiting for a design, or ready. It uses the same steps as the Orders cards, so the two cannot disagree.
- **Prints wait for a decision.** An order nobody has marked in house or third party must be decided before its prints are ordered, because decorators buy their own. A design left out (`flow.dtf_left_out`) is left out by the database too, not only on the screen.
- **On hold is not a problem.** `pen.on_hold_list` (off to start with) moves orders that are only on hold in DecoNetwork to their own list. An order that also has a real problem stays in the pen.
- **Issues are grouped for people only** (`readThings`). Every issue keeps its own owner, clock and history.
- Nothing on these pages sends anything to a customer, supplier or decorator.

## Who can do what

Designs: admin, manager, production planner. Prints: the same. On hold list: admin, manager. Everyone can look.

Database: migration 127, test `supabase/tests/getting_ready_test.sql`. Repeats and times: migration 133, test `design_repeats_test.sql`. Page logic: `lib/designs.ts`, `designTimes.ts`, `gettingReady.ts`, `penBoxes.ts`, `exceptionThings.ts`, tested in `gettingWorkReady.test.ts`.
