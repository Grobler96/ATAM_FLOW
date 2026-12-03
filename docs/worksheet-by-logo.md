# Worksheet: print by logo

Built 3 Dec 2026 from Daniel's 2 Dec "Artwork/production" email: "group things via logo so we will only show the logo once if its the same then list the items having that logo".

- **Order drawer, Print by logo** (next to Print worksheet, which is unchanged). Each logo is printed once with its picture, file, stitches, colours and approval, followed by a table of the items that carry it (item number, product, colour, placement, size, position, sizes and quantities, total). Embroidery logos come first, then print. An "All items on this order" table follows, so a garment with no design still appears.
- **What counts as the same logo:** the identical stored file (same content hash) and the same kind of decoration (embroidery or print). A design with no stored file is never grouped; it stays on its garment under "Designs with no stored file". Nothing is guessed from names or sizes.
- **Same logo at different sizes** is still grouped, and the sheet adds a line asking the reader to check the size column.
- **Database:** `supabase/pending/20261203000104_flow_artwork_files_hash.sql` adds `content_hash` to `public.ui_artwork_files` (one column on the end of a view; the data is already held). Until it is applied the button prints a sheet with no logo groups (every design shows under "no stored file"), so apply it first.
- **Not built:** matching the file name Daniel added to DecoNetwork's production sheet needs one live sheet that carries it (see `docs/worksheet-grouping-and-mockup.md`).
- **Tests:** `src/lib/worksheet.test.ts` (grouping, no merge across files or decoration types, no-file designs, order, escaping, empty order) and `supabase/tests/artwork_files_hash_test.sql`.
