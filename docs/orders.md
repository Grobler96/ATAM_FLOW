# Orders: cards, calendar, table and the order page

All Orders (`#/orders`), IH Orders (`#/ih-orders`) and 3PD Orders (`#/tp-orders`) are one page (`src/pages/Orders.tsx`) with the scope fixed by the address. An order opens at `#/<page>/<number>` as a full page (`src/pages/OrderPage.tsx`), not a drawer. No database change: everything is worked out in the browser from views that already existed.

## The three layouts

- **Cards** (the default) and **Calendar**: `src/components/orders/OrderBoard.tsx`. The choice is kept per browser (`atamflow.orders.layout`).
- **Table**: the earlier list, unchanged, with its tabs, saved views, filters, column chooser, CSV and bulk actions. A link with `view=` or `f.` in it (from the Command Centre or Analytics) always opens the table, because the cards do not have those tabs.

## The five steps and the next thing (`src/lib/orderBoard.ts`)

Each step is done, needs a person, waiting, ready, not yet, or not needed.

| Step | Where it comes from |
|---|---|
| Stock | `ui_order_buying`; "No supplier linked" when a line in `ui_order_buy_lines` has no usual supplier; the delivery date is the earliest outstanding PO for the order |
| Artwork | `ui_artwork_status`. Also done when the prints are finished and the embroidery has been checked by a person |
| Logo prep | The prints and embroidery lights in `ui_preproduction`, and logos to review or swatches out in `ui_emb_areas` |
| Make | The order status, or the consignment in `ui_tp_orders` |
| Send | Ready for dispatch |

The one thing shown is, in order: in the holding pen; on hold or blocked; ready to send; being made, checked or with a decorator; the first step that needs a person; what can start; what we are waiting for. Once an order is being made, its earlier steps count as finished whatever their records say.

A packed order says so, and what it is waiting for; once it has left it says it has gone until DecoNetwork marks it shipped. This comes from `ui_dispatch_queue`.

The buttons only open the screen that already does the job. Someone whose role cannot do it gets "Open order".

## The picture

The garment is drawn (`Garment.tsx`, shared with the Catalogue) in the colour of the product with the most items. The logo is a stored PNG, JPG or DST, the front one first, fetched only when the card is on screen. With no stored file, no logo is drawn.
