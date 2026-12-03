# Purchase orders: delivery option and removing a line

Built 3 Dec 2026 from Daniel's request. Database change: `supabase/migrations/20261203000101_flow_po_delivery_and_line_removal.sql` (tested by `supabase/tests/po_delivery_and_removal_test.sql`; applied 3 Dec 2026).

## Delivery option when raising
- The Raise purchase orders window shows a **Delivery option** menu on each supplier's PO, listing the options from the supplier card (Suppliers page). The supplier's default is pre-selected.
- The choice is sent as `options.shipping_option_id` to `create_po_for_orders`, which already passes `options` straight through, so **no n8n change is needed**.
- The PO takes the option's cost (nothing if the goods total reaches its "free over" amount) and its lead time for the expected date, and remembers the option (`purchase_orders.shipping_option_id`, `shipping_option_name`). The electronic order (`po_tx_payload`) now sends the option chosen on the PO instead of always the supplier's default.
- No option chosen (a supplier with none set up) behaves as before.

## Removing a line
- PO drawer, Lines: **Remove** on each live line, with a reason. Shown to admin and manager (the Purchasing workflow only lets those roles in).
- The line is not deleted, but its link to the customer order lines is cleared so the order is bought again. The line keeps its place, struck through, with who removed it, when and why; its quantity becomes 0 and the original is kept in `removed_qty`.
- The customer order lines the PO line covered go back on the "needs buying" list (the link in `po_line_sources` is cleared).
- PO subtotal, delivery (by the chosen option, else the supplier's free-delivery rule), VAT and total are worked out again.
- Email to the supplier not sent yet: the waiting email is cancelled and a corrected one queued. Already sent: the line is removed and the answer says to tell the supplier.
- Refused: once any of the line is received, the last live line (cancel the PO instead), a received/closed/cancelled PO, a PO raised in DecoNetwork, no reason given.
- Sending, the electronic order and approval all skip removed lines.

## n8n change (made and published 3 Dec 2026)
Workflow **ATAM_FLOW · Purchasing actions** (`0r4taz0NlJ3KOlO4`), node "Choose database action": the entry below was added to `map` and the workflow published:

```js
remove_po_line: { rpc: 'flow_po_remove_line', body: { p_line: p.line_id, p_reason: p.reason, p_actor: actor }, alloc: true },
```

`alloc: true` makes the workflow re-run stock allocation afterwards, so the freed demand is picked up. The workflow already limits callers to admin and manager.

## Follow-up: a hand-typed delivery cost is kept (3 Dec 2026)

Found in review. A buyer can type a delivery cost when raising a PO, overriding the chosen option or the supplier's free-delivery rule. Removing a line used to work the delivery out again from the rule and lose that figure. Now, if the PO's delivery cost is not what the rule gives at its current subtotal, it was set by hand and stays. A cost that followed the rule still follows it (so a PO that was free over the threshold starts charging if the removal drops it under). Database change: `supabase/migrations/20261203000105_po_remove_line_keeps_manual_delivery.sql`, applied 3 Dec 2026; tested in `supabase/tests/po_delivery_and_removal_test.sql`.
