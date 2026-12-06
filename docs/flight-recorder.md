# Flight recorder and time machine

Built 5 Dec 2026. Idea 1 from the engine-upgrade brainstorm. Nothing here changes how Flow decides; it records, scores and replays.

## What it is
Flow's selection engine (`packages/engine/selector.js`) recommends a supplier and a production route for every order and explains why. It already saved each recommendation (`flow.selection_runs`, with older ones marked `superseded`, and the person's confirmed choice and reason). Two things were missing: the inputs it was working from, and a check of how the decision turned out.

## Part 1: record and score (`supabase/migrations/20261205000108_flight_recorder.sql`, applied live 6 Dec 2026)
- `flow.selection_runs.input` now holds the full engine input (prices, stock, producer rates, queue, settings) that each recommendation was built from. Before, only a fingerprint was kept. Runs saved before this change have no input and cannot be replayed. Everything from now on can. No n8n change is needed: the database builds the input itself when the result is saved.
- Three read-only views for signed-in staff:
  - `ui_decision_scorecard`: one row per shipped order. Predicted ready date, slack, cost, margin and risk, against the date it was really shipped and the date it was due. `prediction_right` is true when the engine's "on time or not" call matched what happened. It uses the last decision recorded before the order shipped.
  - `ui_supplier_scorecard`: per supplier, the on-time rate and lead time the selector is told, against what purchase orders really did (received date against expected date).
  - `ui_producer_scorecard`: per third-party producer, declared turnaround and the recorded on-time rate, against real returns.
- Caveats: "ready" in the prediction means ready to ship; the scorecard compares it with the shipped date, so a day or two of difference is normal. A purchase order's received date is the last receipt, so a PO delivered in parts shows its final delivery. The scorecards say nothing yet about actual cost, only dates.

## Part 2: the time machine (`packages/engine/replay.js`)
A pure function, tested in `packages/engine/test/replay.test.js`. Give it recorded runs and a scenario (changed weights, thresholds, risk penalties or overrides) and it runs the same selection engine again on the recorded inputs. It reports, per order, whether the recommendation would have changed and the difference in cost, profit, margin, risk and slack. Totals say how many changed and how many would have become late, or stopped being late. It also reports:
- runs that cannot be replayed (no input saved), never guessed at;
- runs where the engine would now give a different answer with unchanged settings (the engine itself has changed since);
- where a person overrode the recommendation.
It never writes anything.

## Not built yet
- A screen for the scorecards and the replay (Daniel needs to see these). Until then they can be read in the database and from `packages/engine`.
- Recording the actual cost of an order against its predicted cost.
- Scheduled scoring so the supplier and producer settings the selector uses can be tuned from the measured numbers (a decision for Daniel).

## State on 6 Dec 2026
The database change is live. At that moment `flow.selection_runs` held no rows at all, so the selection engine had never been run on live orders: there are no decisions to score or replay yet. The supplier scorecard already works because it only uses purchase orders (8 suppliers had delivery history). The producer scorecard has no returned movements yet. The decision scorecard and the time machine start filling once the selection workflow is saving recommendations.
