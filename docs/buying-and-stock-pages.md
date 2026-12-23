# Purchasing, Goods in, Stock and Suppliers: how the pages work

Built 23 Dec 2026. Styles are in `src/design/buying.css`; the parts are in `src/components/buying/`. One small database change: migration 125 (below). No n8n change.

## Purchasing (`#/purchasing`)

| Address | What opens |
|---|---|
| `#/purchasing` | the overview |
| `#/purchasing/all` | the list of purchase orders, the DecoNetwork link switch and the chase list. Any filtered link (`?view=late`) opens this |
| `#/purchasing/emails`, `/electronic`, `/discrepancies`, `/cheapest` | the other sections |
| `#/purchasing/<id>` | one order, over whichever section was open |
| `#/purchasing/suppliers`, `/catalogue` | go to those pages |

**Deliveries (`src/lib/deliveries.ts`).** DecoNetwork orders come into Flow only when the "Sync purchase orders" job runs. A late order due on or after the day that job last worked **may already be here**, because Flow has not heard about any day since. Those are asked about one at a time, newest first. Older late ones are plainly late.
- *Yes, it's here* books in everything on it, after a second click. Embroidery and print lines are never put on the shelf: Flow only marks that delivery as checked on this screen and says to mark it received in DecoNetwork.
- *No, chase it* drafts the usual chase email. Nothing is sent.

**What still needs buying.** One basket for each supplier, from `ui_order_buy_lines`.
- While the DecoNetwork orders switch is off, allocation cannot see those deliveries, so a basket leaves out anything with the **same item code** that is already on one. *Put them back* undoes it. With the switch on, the need is already net of them and nothing is left out twice.
- The same product, colour and size under a **different code** is only pointed out. It is left out after someone has compared the two and said they match, for this visit only.
- What is left out comes off the orders due first (the delivery is for them), so the purchase order is for the ones due later.

**Part amounts (migration 125, `20261223000125_po_quantities.sql`).** `create_po_for_orders` accepts `options.quantities`, for example `{"RG142NAVYM": 12}`: buy at most that many, and nothing that is not listed. The page sends `skus: []` with it, so a database without the change answers "nothing left to order" instead of buying the full amount. Tests: `supabase/tests/po_quantities_test.sql`.

## Goods in (`#/goods-in`, `#/goods-in/<po id>`)

Lists every delivery still to come, DecoNetwork ones included, apart from those that are only embroidery or print. Tap a size when it is all there, or use minus and plus (`src/lib/goodsIn.ts`).
- Missing ones need a reason: more coming, short, damaged or wrong item. Extra ones: keep them or send them back. It will not book in until each has one.
- Sizes nobody counted are asked about, and are never sent as zero: they stay on order.
- The delivery note, batch numbers, photos and exact numbers are under *Delivery note, batches, photos and notes*.
- Booking in a DecoNetwork order does not change it in DecoNetwork. The page says so.

## Stock (`#/stock`)

*By size* is a grid of product and colour against size (`src/lib/stockGrid.ts`); *Table* is the earlier list. The choice is kept per browser (`atamflow.stock.layout`), and a filtered link always opens the table.
- **900 to 999 is treated as a made-up number**, shown as "?" and kept out of the totals. *Count them anyway* turns that off. The stored figure is not changed.
- A size stays red when the same thing is spare under another item code, because allocation matches by code. The panel says how many are spare, and *Buy* leaves those out. Someone still has to use them by hand and change the code in DecoNetwork.
- *Correct the count* starts a stock-take for that size (`#/stocktake?count=CODE,CODE`).

## Suppliers (`#/suppliers`)

Split into ready to order from and needs something first, by contact, prices and delivery costs (`readiness` in `src/lib/supplierCards.ts`). Clicking a supplier shows its details beside the list; *Edit their card* opens the form. The old Suppliers comparison tab in Purchasing has gone: its late count, on-time record and days to deliver are here.
