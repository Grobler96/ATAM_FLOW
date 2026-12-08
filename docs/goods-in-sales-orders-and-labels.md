# Goods in: sales orders, label status and English dates

Built 4 Dec 2026 from Daniel's email of 3 Dec ("flow feedback goods in"). Database change: `supabase/migrations/20261204000106_goods_in_sales_orders.sql` (applied live 4 Dec 2026; tested by `supabase/tests/goods_in_sales_orders_test.sql`).

## What changed

- **Sales order on each line.** When a delivery is booked in, every line now says which sales order it is for. A line bought for two orders lists both. A line bought for stock, with no order behind it, says so. This needs the one column added to `ui_po_lines` (`for_orders`); until it is applied the column is empty ("Not for a specific order") and nothing else breaks.
- **Sales orders for the whole delivery** are listed above the lines, each with its label state.
- **Has the label been printed before?** Each order shows one of: *No label made yet*, *Label made, not printed*, or *Label printed (x times) with the date of the last print*. It is read from the label record the Labels page already keeps (every print is counted), so nobody has to tick a box and it cannot get out of step. A label printed from Flow is recorded automatically.
- **English dates on labels.** Dates on printed labels (Due, Due back and any other date) now show day first, for example 04/12/2026. Labels already made show the new format too, because the change is made when the label is drawn.

## Not changed (needs Daniel)

- **Where the QR code goes.** From 8 Dec (migration 110) the QR on an order label holds a link such as `https://grobler96.github.io/ATAM_FLOW/#/ih-orders/637042` (`#/tp-orders/` for a third-party order), so a camera scan opens the order on the tablet. The link stem is the `labels.base_url` setting when set, otherwise the dashboard address. A label printed before then keeps its old QR until it is generated again and reprinted.
- **A manual "label printed" tick.** Not added: the print count already does the job for labels printed from Flow. It would only be needed for labels printed somewhere else.

## Generate and print (4 Dec)
Daniel did not like the label opening a separate section, then having to go back to goods in. The label box on goods in now has **Generate and print** as well as **Generate**. It makes the order labels, then opens the same print box as the Labels page (paper, copies, "did it print?") over the goods in screen, and records the print in the history. **Generate** on its own still leaves the labels waiting on the Labels page. No database change.
