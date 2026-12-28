# Catalogue page (23 Dec 2026)

Its own page in the side menu under Purchasing (`#/catalogue`, `g` then `2`). It replaces the Purchasing > Product catalogue tab; the old address redirects.

## What is on it

- **Browse:** products as cards or a table. A product is a style; inside it are colours, sizes and item codes. Search looks at name, style, colour, size, item code and every supplier's code. A size word matches that size only.
- **A product:** a colour by size grid, suppliers side by side, the orders waiting for it, who changed what. Managers and admins can link, unlink, reprice, choose the usual supplier, correct details, hide, and start a PO. "Pick several" or a colour name changes many sizes at once.
- **Match items:** items on orders with no supplier (`ui_items_to_set_up`), the products holding up the most units first. `L` links, `S` skips.
- **Price files:** the supplier price file and spreadsheet loaders, with new / up / down / same shown before saving.
- **Add product:** our own products, one item for each colour and size (`STYLE-COLOUR-SIZE`).

## How a match is found (`lib/catalogueMatch.ts`)

Only within the same style. Nothing links itself on this page. (Two things do link on their own, both only when exactly one line fits: loading a price file, and a new order line that matches the full range, below.)

1. **Exact:** the supplier already has an item with the same style, colour and size.
2. **Close:** the colour is worded differently in a known way (Heather / Heather Grey, French Navy / New French Navy). Pink and Hot Pink are different colours.
3. **Worked out:** the supplier has the colour in another size, so the code for this size is built from it, written the way that supplier writes sizes. Always marked "check it first", and never part of "Link all". The price shown is the other size's.

Tried on 23 Dec 2026 by hiding each supplier code we already hold and seeing what Flow suggested (Uneek: part of its list only): 68 exact and 1,914 worked-out codes came back right, none wrong, and 863 got no suggestion. The rules were tuned on this same data, so expect the odd miss on new styles; that is why worked-out codes always say to check first. Children's ranges (7/8) and whole collar sizes that some codes write as 17.0 are never guessed.

Items with no style code get one from their item code, or from a product with exactly the same name. If neither works, correct the style code on the product.

## Data (migration 124)

- `flow.catalogue_items`: our own words for an item, hidden, our own product. Blank means "use what DecoNetwork says". It changes **only the Catalogue page**: orders, stock and DecoNetwork are untouched.
- `flow.catalogue_rejections`: "this supplier's code is not this item". Unlinking and "Not this one" write it, `catalogue_import` leaves those lines out and says how many, and linking by hand clears it.
- Views `ui_catalogue_items`, `ui_catalogue_rejections`, `ui_catalogue_history` (staff only).
- Functions `catalogue_link`, `catalogue_unlink`, `catalogue_make_usual`, `catalogue_reject`, `catalogue_hide`, `catalogue_save_items`, `catalogue_undo`: managers and admins only, checked in the database, all or nothing, each written to the audit log with before and after.
- **Undo** puts the items back exactly as they were, and refuses if anything about them has changed since.

## The full range (28 Dec 2026, migration 132)

Dan asked for this: a product showed only the options that had been ordered, and new sizes arrived with no supplier.

- `flow.supplier_range` holds every colour and size of the **styles we already sell**, read from the supplier's price file by `lib/supplierRange.ts` and saved after the prices by `catalogue_range_import` (managers and admins; parts of 4,000 lines sharing one batch number; the last part removes lines that have left the file).
- It is **not** part of `supplier_offers`, on purpose. Stock, purchase orders, supplier counts and price age cannot see it.
- Works for Ralawise, Prestige and PenCarrie. Portwest and ORN files have a price per style and no colours or sizes. Uneek already loads its whole list as prices.
- A Ralawise line is read as size, colour, style, name. If the style in the words is not the style in the code, the line is left out and counted.
- Where a supplier's code is already one of our items, that whole colour takes our name for it, so the grid lines up.
- `flow.range_link` links an item only when it has **no supplier at all** and one line of a supplier's range is that item: the same code, or the same style, colour and size with no second line that fits. It runs when an order line is added (a fault there never stops the order) and after a range is loaded. It never brings back a rejected match, and it is written to the history as "Flow" so it can be undone.
- **Uneek** (migration 134): its whole list is already held as prices, so there is no range to load. `flow.price_list_lines` reads style, colour and size from the words of each line ("UC101 - Black - Small - ...") and `flow.range_link` uses them the same way. A line is only trusted when the words agree with the code: the style number is in it, its size ending is the same size, and most lines with that colour code are described as that colour. Checked against the live list on 28 Dec 2026: 6,832 of 7,060 lines can be matched. Shirts sized by collar are left for a person.
- The page reads one style at a time (`ui_supplier_range`); the cards and the search use one line per style (`ui_supplier_range_styles`).
- The colour and size rules exist twice, in `flow.range_colour_key` / `flow.range_size_key` and in `rangeColour` / `rangeSize`. Change both together.

Tested with made-up lines in each supplier's layout only: no real price file was to hand. Check a style by eye after the first real load.

Prices are read through `useSupplierPrices` (`data/catalogue.ts`), which has room for 30,000 rows. The general limit of 5,000 was cutting off Create PO and Cheapest supplier.

Tests: `supabase/tests/catalogue_page_test.sql`, `supabase/tests/supplier_range_test.sql`, `supabase/tests/price_list_codes_test.sql`, `lib/supplierRange.test.ts`, `lib/catalogueBrowse.test.ts`, `lib/catalogueOwn.test.ts`, the browser test section "the Catalogue page".
