# Worksheet: print by logo

Built 3 Dec 2026 from Daniel's 2 Dec "Artwork/production" email: "group things via logo so we will only show the logo once if its the same then list the items having that logo".

- **Order page (More), Print by logo** (next to Print worksheet, which is unchanged). Each logo is printed once with its picture, file, stitches, colours and approval, followed by a table of the items that carry it (item number, product, colour, placement, size, position, sizes and quantities, total). Embroidery logos come first, then print. An "All items on this order" table follows, so a garment with no design still appears.
- **What counts as the same logo:** the identical stored file (same content hash) and the same kind of decoration (embroidery or print). A design with no stored file is never grouped; it stays on its garment under "Designs with no stored file". Nothing is guessed from names or sizes.
- **Same logo at different sizes** is still grouped, and the sheet adds a line asking the reader to check the size column.
- **Database:** `supabase/migrations/20261203000104_flow_artwork_files_hash.sql` (applied live 3 Dec) adds `content_hash` to `public.ui_artwork_files` (one column on the end of a view; the data is already held).
- **Not built:** matching the file name Daniel added to DecoNetwork's production sheet needs one live sheet that carries it (see `docs/worksheet-grouping-and-mockup.md`).
- **Tests:** `src/lib/worksheet.test.ts` (grouping, no merge across files or decoration types, no-file designs, order, escaping, empty order) and `supabase/tests/artwork_files_hash_test.sql`.

## Decoration-led layout (4 Dec 2026, from Daniel's "crazy idea" and mock-up)

Daniel sent a mock-up of a decoration-led worksheet and three real production sheets (orders 636891, 636770 and 637028). **Print by logo** now follows his mock-up:

- Each unique decoration is a numbered header: `01 | EMBROIDERY - LEFT CHEST`, with how many applications it has.
- Under the header: the picture, the artwork file, the colour or thread (with stitches and colour changes for embroidery), and the design size.
- Under that, every garment that needs it: product code and DecoNetwork item number, garment, colour, a size grid (one column per size, a dash where there is none) and the quantity. A garment with two decorations appears under both.
- The top says how many garments and how many decoration applications the order has.
- **What counts as the same decoration:** the identical stored file, the same process, the same location and the same colours or threads. Sizes within 1 mm are treated as the same and shown as a range (his own example merges 8.60 and 8.63 cm); sizes further apart stay separate because the exact size can matter. This is the rule in his mock-up ("group by artwork, process, location, colour and approved production size").
- Designs with no stored file are never grouped; they stay on their garment under their own heading. Every garment is also listed at the end, so one with no decoration is not lost.

**Still to decide with Daniel:** whether this should replace the garment-led sheet as the main Print worksheet, or stay as a second button. The mock-up shows the file name as the team names it (`stockteam.EMB`); Flow shows its own stored file name until the sheet's file name is kept (see below).

**The file name on the DecoNetwork sheet.** Daniel confirmed the names on the sheet are whatever the team calls the files, with no fixed structure. The real sheets carry them on the "Fule Name:" line (DecoNetwork's own typo). Flow's sheet reader now keeps it (pending migration 20261204000107 adds `file_name` to the stored designs; the live n8n reader must also be updated from `n8n/workflows/worksheet-facts.json`). The worksheet shows that name in place of the stored file's name, and falls back to the stored name when the sheet has none. Sheets are only re-read when their file changes, so older orders pick the name up after a re-read.
