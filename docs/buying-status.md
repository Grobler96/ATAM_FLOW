# Buying status on the order grid

Built 3 Dec 2026 (Daniel, 2 Dec). Database: `supabase/migrations/20261203000102_flow_order_buying_status.sql` (view `public.ui_order_buying`, tested by `supabase/tests/order_buying_status_test.sql`; applied 3 Dec 2026).

| Status | Meaning |
|---|---|
| Requires PO | some of what the order needs has no stock and no purchase order behind it (the list the Raise purchase orders window works from) |
| Awaiting stock | covered, with purchase orders (draft ones included) still to arrive, and nothing on our shelf for this order yet |
| Partial stock | some is on our shelf for this order, the rest is on purchase orders |
| Stock received | all in: the order's stock is secured, or covered from the shelf |

- It is judged **per order**. Daniel has not yet said whether he wants it per line; if he does, only the view changes.
- Purchase orders that are cancelled, closed or received no longer count as "on order", and a removed PO line never does.
- Orders grid: a **Buying** column (sortable, filterable, hideable with Columns, in the CSV). The pre-production stock dot there is amber until the status is Stock received, then green. The Pre-production page keeps its own stock light for now.
