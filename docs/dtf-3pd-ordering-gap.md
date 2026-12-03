# 3PD DTF: the ordering side (gap and questions)

Written 3 Dec 2026. Daniel's list and the PLANNED list in `apps/dashboard/src/data/updatelog.ts` both say "3PD DTF: ordering side. Daniel may want decorators' DTF orders tracked here too. To be agreed." Nothing in the docs defines it any further, so it has not been built.

## What exists

- **Decision of 21 Nov 2026** (docs/preproduction.md): DTFs come from Super Print. On an in-house order we order them; on a third-party order the decorator orders them.
- **In-house ordering and booking in** (v23, v34, v39, v54, v41, v61): the DTF prints page, building one DTF order from ticked orders, the email to Super Print through the approval queue (Approve & send on the page, next-day option, logo size column), booking prints in whole or part, the tablet booking-in page and the shortage email. Third-party orders are deliberately left out ("the decorator orders their own").
- **3PD DTF prints page** (v35, migration 85, `#/dtf-3pd`): lists each transfer a decorator is making for a third-party order, with To make, In production, Made and All. The decorator marks in production and made on their portal. The office can mark them on the decorator's behalf. Moves only go forward.
- **Decorator portal DTF screen**: print files and status buttons. The decorator buys from Super Print themselves.
- **v37** frees an order's DTF prints when it is switched to third party.

## What is missing

Flow records only the transfer's make status for third-party work. It records nothing about the ordering step: whether the decorator has ordered the transfers from Super Print, when, from whom, whether they have arrived, or whether any are short. Nor does Flow send anything to Super Print for them. The in-house order, email and booking-in tables and screens are all built around ATAM ordering and receiving.

## Why it was not built

The log says "to be agreed", and the possible meanings need different builds, from a small status field to a new supplier-order flow. Choosing one would be a guess.

## Questions for Daniel

1. Who places the Super Print order for a third-party job: the decorator directly (as now), or ATAM on the decorator's behalf? If ATAM, is it on ATAM's account and re-charged, or the decorator's account?
2. If the decorator still orders, what do you want to see in Flow: just an "ordered" tick (with date) per transfer on the 3PD DTF prints page, or the order reference, delivery date and arrival too?
3. Who ticks it: the decorator on their portal (new step before "in production"), the office after a call or email, or both?
4. Do you want a warning when a third-party order is close to its due date and the transfers are still not marked ordered?
5. Should Super Print's emails or delivery notes for decorators be copied to ATAM or tracked at all, or is the page only for status?
6. Does the cost of the transfers need to appear on third-party order profit, and if so who supplies the figure?
7. Is "3PD DTF: ordering side" something else entirely, for example the decorators ordering through Flow with a purchase order like blanks? If so, please give an example.

## Smallest sensible build once answered

If the answer to 2 and 3 is a simple tick: add a nullable `ordered_at` and `ordered_by` pair to the third-party DTF placement rows, extend `dtf_third_party_set` with an "ordered" step before "in production" (staff and portal, forward only, audited), add an Ordered column and view to the 3PD DTF prints page and a button to the portal DTF screen, with a pending migration, a test and a run line in `scripts/test-db.sh`.
