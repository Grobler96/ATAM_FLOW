# Staff holidays

`#/holidays` (Who is off), `#/holidays/mine` (My holidays), `#/holidays/people` (People and days). Staff who cannot answer only get My holidays.

## How it works
- `flow.hol_people` is everybody. Production workers are linked to `flow.operators` and follow it: a new worker is added, and one who leaves comes off. Somebody who asks for their own days is linked to a login (`user_id`). No logins are created here.
- A request (`flow.hol_requests`) is waiting, approved, declined or cancelled. A manager adding days for somebody is approved straight away.
- Saying yes to a production worker adds a `flow.operator_absence`, so suggestions and the Crew pages know, and takes them off unstarted jobs on those days. Taking it back gives those jobs back if nobody else has them. Half a day adds no absence: it halves their capacity (`flow.op_day_capacity`).
- Marking somebody "back in" on Crew cancels the holiday it came from. Days marked off on Crew show on the calendar but do not come out of the allowance.
- Any manager or admin can answer until somebody is ticked as the person who says yes. If that person loses their manager login, managers can answer again.

## Days
- Only days the person works are counted, and never a closed day. Waiting requests count as used. A closed day marked as coming out of the days comes off everybody who works that weekday.
- No number set means nothing is refused. A manager can go over somebody's days; staff cannot.
- The number is the same every year. **Not built:** carrying days over, part-year starters, sickness.

## Who sees what
All reads go through `hol_page()`. The tables cannot be read directly. Staff get their own details, and which days their own team is off once agreed, without notes or days left.

## Not built
No emails or notifications. The production planner does not know about closed days: it plans machines, and only the choice of person looks at time off.
