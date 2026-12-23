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
- **A new order brings a design back.** A file that arrives after the answer is not covered by it, so the design returns to To check and says it was approved before.
- **An order is in one place** (`laneOf`): held, being made, waiting for stock, waiting for prints, waiting for a design, or ready. It uses the same steps as the Orders cards, so the two cannot disagree.
- **Prints wait for a decision.** An order nobody has marked in house or third party must be decided before its prints are ordered, because decorators buy their own. A design left out (`flow.dtf_left_out`) is left out by the database too, not only on the screen.
- **On hold is not a problem.** `pen.on_hold_list` (off to start with) moves orders that are only on hold in DecoNetwork to their own list. An order that also has a real problem stays in the pen.
- **Issues are grouped for people only** (`readThings`). Every issue keeps its own owner, clock and history.
- Nothing on these pages sends anything to a customer, supplier or decorator.

## Who can do what

Designs: admin, manager, production planner. Prints: the same. On hold list: admin, manager. Everyone can look.

Database: migration 127, test `supabase/tests/getting_ready_test.sql`. Page logic: `lib/designs.ts`, `gettingReady.ts`, `penBoxes.ts`, `exceptionThings.ts`, tested in `gettingWorkReady.test.ts`.
