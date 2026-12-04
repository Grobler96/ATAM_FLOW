# Goods in: sales orders, label status and English dates

Built 4 Dec 2026 from Daniel's email of 3 Dec ("flow feedback goods in"). Database change: `supabase/migrations/20261204000106_goods_in_sales_orders.sql` (applied live 4 Dec 2026; tested by `supabase/tests/goods_in_sales_orders_test.sql`).

## What changed

- **Sales order on each line.** When a delivery is booked in, every line now says which sales order it is for. A line bought for two orders lists both. A line bought for stock, with no order behind it, says so. This needs the one column added to `ui_po_lines` (`for_orders`); until it is applied the column is empty ("Not for a specific order") and nothing else breaks.
- **Sales orders for the whole delivery** are listed above the lines, each with its label state.
- **Has the label been printed before?** Each order shows one of: *No label made yet*, *Label made, not printed*, or *Label printed (x times) with the date of the last print*. It is read from the label record the Labels page already keeps (every print is counted), so nobody has to tick a box and it cannot get out of step. A label printed from Flow is recorded automatically.
- **English dates on labels.** Dates on printed labels (Due, Due back and any other date) now show day first, for example 04/12/2026. Labels already made show the new format too, because the change is made when the label is drawn.

## Not changed (needs Daniel)

- **Where the QR code goes.** On the live system the QR on an order label holds only the text `order:#637001`, because the web address for links has not been set. A phone camera therefore shows plain text. Inside Flow's own scan box it opens the order. If Daniel wants a camera scan to open a page, the address has to be set and he has to say which page (the order in the main app, or a warehouse page).
- **A manual "label printed" tick.** Not added: the print count already does the job for labels printed from Flow. It would only be needed for labels printed somewhere else.

## Generate and print (4 Dec)
Daniel did not like the label opening a separate section, then having to go back to goods in. The label box on goods in now has **Generate and print** as well as **Generate**. It makes the order labels, then opens the same print box as the Labels page (paper, copies, "did it print?") over the goods in screen, and records the print in the history. **Generate** on its own still leaves the labels waiting on the Labels page. No database change.
