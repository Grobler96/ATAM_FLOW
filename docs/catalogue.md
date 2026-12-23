# Catalogue page (23 Dec 2026)

Its own page in the side menu under Purchasing (`#/catalogue`, `g` then `2`). It replaces the Purchasing > Product catalogue tab; the old address redirects.

## What is on it

- **Browse:** products as cards or a table. A product is a style; inside it are colours, sizes and item codes. Search looks at name, style, colour, size, item code and every supplier's code. A size word matches that size only.
- **A product:** a colour by size grid, suppliers side by side, the orders waiting for it, who changed what. Managers and admins can link, unlink, reprice, choose the usual supplier, correct details, hide, and start a PO. "Pick several" or a colour name changes many sizes at once.
- **Match items:** items on orders with no supplier (`ui_items_to_set_up`), the products holding up the most units first. `L` links, `S` skips.
- **Price files:** the supplier price file and spreadsheet loaders, with new / up / down / same shown before saving.
- **Add product:** our own products, one item for each colour and size (`STYLE-COLOUR-SIZE`).

## How a match is found (`lib/catalogueMatch.ts`)

Only within the same style. Nothing links itself.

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

Prices are read through `useSupplierPrices` (`data/catalogue.ts`), which has room for 30,000 rows. The general limit of 5,000 was cutting off Create PO and Cheapest supplier.

Tests: `supabase/tests/catalogue_page_test.sql`, `lib/catalogueBrowse.test.ts`, `lib/catalogueOwn.test.ts`, the browser test section "the Catalogue page".
