# Making and sending

Six pages in one menu group. Each opens on the next thing to do. The page it replaced is one click away, at the same address with `/list` on the end.

| Page | Address | Old page |
| --- | --- | --- |
| Making today | `#/production` | `#/production/list` (board, schedule, machines) |
| My machine | `#/floor` | `#/floor/list` (pick your name) |
| Wall screen | `#/wall` | `#/wall/list` (counts) |
| Pack and send | `#/dispatch`, `#/dispatch/<order>` | `#/dispatch/list` |
| With decorators | `#/producers` | `#/producers/list` |
| Bins | `#/warehouse`, `#/warehouse/<bin>` | `#/warehouse/list` |

Links to one decorator (`#/producers/<id>`) and one consignment (`#/producers/movement/<code>`) still open the same panels.

## Rules

- **A job** is what goes on a machine in one go: same customer, same kind of decoration, exactly the same designs. A held-up order is always on its own. Once a machine has started one order of a job, the others only join it on that machine.
- **Which day**: today, with anything left over from before. If today has nothing, the next planned day is shown and the page says which day it is.
- **Minutes**: embroidery is one load for each full set of heads, ten minutes a load, longer above 7,500 stitches. Changing threads is not counted. Everything else keeps the estimate from planning. The page (`lib/making.ts`) and the database (`flow.make_minutes`) work it out the same way.
- **Using a plan** saves the machine, order and times of every job not yet started (`make_plan_save`). Started jobs never move. Managers, planners and admins only. Planning again keeps any machine a job was moved to.
- **Counting** (`make_count`) shares the total across the orders in the job in turn, finishes each order when its last piece is made and starts the next. Finishing with fewer needs a reason.
- **Finishing the last job moves the order to packing** (`flow.order_made_move`, run by a trigger on `flow.job_steps`). Every method on the order must have a finished job, and none of it may be out with a decorator. An order finished short appears under "Can't go yet" with the numbers and the reason; a manager can still send it. A later status change in DecoNetwork does not put a made order back in the queue. DecoNetwork saying production is complete moves an order too, as before.
- **One person, two machines**: somebody running an embroidery machine can start a job on another embroidery machine. A machine still does one job at a time, and nobody can press and embroider at once.
- **Packing** needs every size ticked, or a box for every item when there is more than one box (see `dispatch.md`). The ticks are not stored; what is in each box is. Parcels, labels and hand-over use the same actions as before, so all their checks still apply.
- **Leave by** is the due date, less the decorator's days, less one day to get there, moved back to a working day.
- **Presses**: one minute a print, only as a guide to what is coming.

Nothing on these pages emails anyone, books a courier or marks an order shipped in DecoNetwork.

Database: migration 128, test `supabase/tests/making_test.sql`. Page logic: `lib/making.ts`, `sending.ts`, `decorators.ts`, `binMap.ts`, tested in `makingAndSending.test.ts`.
