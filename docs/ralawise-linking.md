# Linking items to their Ralawise code (3 Dec 2026)

Some order items carry a DecoNetwork number (like `343822646_624194191`) instead of Ralawise's own code (`JH501NFNAM`), so Flow cannot order them. The Ralawise price file loader already links the ones it can match exactly (style + colour + size). This is the tool for the rest. It needs **no database change**.

1. **Export:** Purchasing > Product catalogue > *Load a supplier's price file* (Ralawise layout) > *Download the list*. One row per item still unlinked: item code, style code, colour, size, supplier, and an empty **Ralawise code** column.
2. **Fill in the codes:** on a computer with Ralawise's customer data file (`customerdatafull.zip`, 200 MB, kept out of Flow):
   ```bash
   python3 scripts/ralawise_link.py items-to-link.csv customerdatafull.zip -o linked.csv
   ```
   It fills a code only when exactly one Ralawise item matches the style, colour and size (it understands `Medium`/`M`, `X Large`/`XL`, `One Size`, and ignores the `*` Ralawise puts on some colours). When the colour is worded differently or more than one item fits, the cell stays empty and **Other possible codes** lists the choices. Edit the file by hand for those. Items for other suppliers are left alone.
3. **Load:** in the same box, pick the filled-in file (*Ralawise codes file*) first, then the Ralawise price file. Each linked item takes its **price from the price file** row with that code; the Ralawise code is stored with it, so POs and the electronic order use it. A code that is not in the price file, or has no price, is reported and left alone.

Tested: `scripts/test_ralawise_link.py` (`python3 -I scripts/test_ralawise_link.py`), `src/lib/supplierCodeLink.test.ts`, and a browser check. Run against the real customer data file, 9 of the 10 items from the live list matched exactly (the tenth was a Portwest item, left alone).
