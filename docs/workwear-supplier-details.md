# Workwear supplier details (Daniel's "WW Supplier Details" sheet, 3 Dec 2026)

Data load: `supabase/migrations/20261203000103_flow_workwear_supplier_details.sql` (applied 3 Dec 2026). It is generated from the sheet and uses the same audited saves as the Suppliers page, recorded as "data load: WW Supplier Details". It can be run twice safely (tested in `supabase/tests/workwear_supplier_details_test.sql`).

- **Loaded:** Prestige Leisure, BTC, PenCarrie, Portwest, Uneek, Beeswift, Absolute Apparel: account number, sales email, free delivery level to us or DPS, each delivery option and its charge, and the "problem with an order" email in the notes.
- **Left alone:** Ralawise and ORN (loaded 25 Nov).
- **No credentials:** the sheet has none. Logins for ordering go in n8n credentials, never in Flow or the repository.
- **Charges that vary with order value** that are not simply "free over X" are written in the option's notes (Prestige's earlier next-day slots, PenCarrie's tiers, Beeswift's under £50 charge).
- **Left out:** BTC "Next Day before 10.30am" (POA).
- **To tidy:** two Prestige cards exist (one inactive, one "PRESTIGE LEISURE USE THIS"). The load fills the active one. "Free shipping to anywhere else" has no field; it is added to the notes where it differs from the free-to-us amount (it does not for these suppliers).
- Overview tab of the sheet: Ralawise and ORN have supplier details, API/EDI details and price files shared; Portwest has price files only; BTC, Prestige, Uneek and PenCarrie have nothing else shared yet.
