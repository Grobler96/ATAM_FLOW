# Command Centre

`#/` (`src/pages/Home.tsx`). It answers "what should I do first?". No database change: everything comes from views that already existed.

## The jobs (`src/lib/commandCentre.ts`)

Every open order already has one next thing (`src/lib/orderBoard.ts`, see [orders.md](orders.md)). Orders with the same next thing make one job. Three jobs do not come from an order's next thing: late purchase orders, the holding pen, and urgent (critical) exceptions that no other job covers. `COVERED` lists the exception types that would otherwise be counted twice.

Order: jobs with a late order, or one at risk of missing dispatch, first; then `ORDER`, closest to out of the door first. Orders waiting on a delivery, printer or decorator, and holds with a reason, are not jobs.

The buttons open the screen that does the job, or the Raise purchase orders and Send to decorator boxes with the orders already picked. Nothing happens until a person confirms it there. Someone whose role cannot do it gets "See the orders".

**Not today** is kept per browser and per day (`atamflow.today`). The Buying / Making / Sending choice is `atamflow.lens`.

## The picture (`src/components/command/OrderLine.tsx`)

One garment per open order, at the step in its next thing. The busiest step gets the widest place, and a tall pile is squeezed so it never grows past six rows (`lineUp`). Garments are drawn in id order so each stays the same element and slides when its order moves on.

## The rest

- **Dates at the top of the app** (Today, This week, This month) limit the orders, jobs and picture. Late orders always show, and a bar says the list is limited. All the numbers are not limited.
- **Third-party focus** hides orders and exceptions here as everywhere else.
- **Since you were last here**: `ui_activity` without updates that simply ran; failures are kept. A visit ends after 30 minutes away (`atamflow.lastseen`).
- **Automatic updates have stopped** comes from open `sync_stale` exceptions.
