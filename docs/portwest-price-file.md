# Portwest price file (Catalogue loader)

The Catalogue page's Price files tab, in "Load a supplier's price file" box has a fourth layout, "Portwest price file", for Portwest's 2027 price list ("A3 Pricelist 01-01-2027 (Provisional)", sent 16 Nov 2026, effective 1 Jan 2027; Portwest said any changes would be confirmed by 30 Nov 2026, so re-load when the final list arrives).

## What the file looks like

- One sheet ("Sheet1"), header on row 1, about 1,943 lines and 1,878 distinct styles.
- Columns: `Style`, `Page 2025`, `QUOS`, `Carton Quantity`, `Colour`, `2027 A3 GBP Draft`, and a last column headed `0.03` that holds the draft price less 3% (a formula, list price x 0.97).
- `Colour` is a price band letter (X for 1,878 lines, Y for 63, Z for 2), not a real colour. There are no sizes and no full item codes: one price per style and band.
- Styles are mostly text (C496, A001) but some are numbers (2201), and one is lower case (t180). The loader tidies these.

## Which price is used

The last price column, the one headed with the 3% rate: the 2027 price after the 3% reduction. If a file has no such column it uses the "2027 ... GBP" column. The notes shown after reading say which one was used. The 3% is a discount we really get (confirmed with Daniel), so this is the price used. If that ever changes, the list price is the "2027 A3 GBP Draft" column.

## How items are matched

Portwest item codes in Flow are the style followed by colour and size letters (like C496YERL). A known item code is matched when it starts with a file style and the next character is a letter (or it equals the style). The style price is applied to every size and colour.

Left out and listed as unpriced (with the styles named in the notes):

- Styles with more than one band at different prices (37 styles, e.g. 2202, A110, A120). The file does not say which colours sit in which band, so any price could be wrong.
- Codes that could belong to two file styles with different prices (e.g. S470RDR if both S470 and S470R exist).
- Lines with no usable price (reported as a count).

## DecoNetwork-numbered items

Not matched. Ralawise items can be matched on style, colour and size because its file has a row per colour and size and stores the supplier's own code. The Portwest file has neither colours nor sizes nor full codes, so there is nothing to check a match against, and no supplier code to store in `supplier_sku`. Those items need a Portwest file or export that lists full item codes.

## Files

`apps/dashboard/src/lib/priceFiles.ts` (`parsePortwest`, the layout entry and dispatch), `apps/dashboard/src/components/catalogue/PriceFiles.tsx` (supplier guess), tests in `priceFiles.test.ts` (invented rows only). The real file is not in the repository.
