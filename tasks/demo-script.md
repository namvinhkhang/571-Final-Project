# 5-minute demo script (1–2 min intro, 3 min live)

Rubric hooks in [brackets]. Numbers below are from the Nov 25, 2026 snapshot; re-check them on the day, because the live openFDA refresh can change them. Open `http://localhost:8080/mockups/` at 1920×1080 or 1440×900 before you start, with the layout reset (double-click a divider) and no filters set.

## Act 1 — Setup (0:00–1:45) [problem 9, data 2.25, solution 4.5]

**0:00 Problem (30 s).** Page on screen, no clicks yet. Read the strip under the title.
> "Every week the FDA and USDA publish food recalls. Shoppers, grocery and restaurant staff, suppliers and public-health analysts each need a different answer from the same records: is this on my shelf, what must I pull, who is behind it, where did people get sick. The official lists are flat tables with no way to see state, severity and time together."

**0:30 Data (30 s).** Click **About the data**. Point at the counts, the attribute table and the limits, then close it.
> "About 31,000 product records from openFDA and USDA FSIS, grouped into about 9,200 recall events, plus CDC outbreak reports that run only to 2023. Records are categorical, ordinal (class I–III) or quantitative (products, illnesses). Cause, category and states reached are derived by us, and about 2% of distribution text could not be parsed. That is shown as a limit, not hidden."

**1:00 Solution (45 s).** Point at the four regions in order: filters (left), map + timeline (centre), tabs (right).
> "Overview first, then filter, then details on demand. The map and timeline are the overview, the filters narrow them, and every view on the right reads the same filter state, so a click anywhere filters everything. Each role has a starting point so a new user does not face thirty filters with no hint."

## Act 2 — Explore (1:45–4:15) [implementation 11.25, interactivity 4.5]

Name each action by intent in a few words as you do it.

**1:45 Shopper path (40 s).** Under "Start as", click **My groceries**.
- The question in the strip changes, the filters set themselves, and the Records tab opens. *(select, filter)*
- Click a state on the map. *(filter, connect: the list, KPIs and timeline all update. Show "X of Y on record".)*
- Open one record to show the lot codes and distribution. *(abstract/elaborate: details on demand)*

**2:25 Grocery / restaurant path (25 s).** Click **Grocery store**.
- Open-only recalls, last 30 days, most serious first. Point at the "Open Class I" KPI.
- Say: "Open-only turns off the year-over-year comparison, because old recalls have mostly closed and the trend would be an artifact."

**2:50 Supplier path (50 s).** Click **Suppliers**.
- The Firms tab opens. Read the finding-style title. Switch **Most recalls** ↔ **Most serious**. For a cheese supplier comparison, select **Dairy**, search for **cheese**, and choose **Fewest recalls**. The ranking covers firms with recalls in the selected period. *(reconfigure)*
- Click a firm bar: the map and timeline narrow to that firm. *(select, connect)*
- Open **Incidents**. Explain the strip: one row per firm, dot = recall date, colour = worst class, size = products, solid line = named supplier link, shaded = 60-day window.
> "We first drew this as a node-link network. Most incidents were a hub linked to a few spokes, which is a list drawn as a graph, so we replaced it with a firm × date strip that also shows timing."

**3:40 Public health path (35 s).** Click **Public health**.
- The map switches to CDC illnesses. Flip **Count ↔ Per million**. *(encode: a different representation)*
> "Raw counts follow population. Per million makes states comparable. We only offer this for CDC illnesses, because recall shipments are not proportional to population."
- Brush a range on the timeline. *(select, filter: everything re-filters; the brush is the overview-to-detail link.)*

## Act 3 — Resolution (4:15–5:00) [matches problem 9, presentation 2.25]

**4:15 Tie back (30 s).** Click **Reset**.
> "One question per role, one shared filter state, every number with its comparison and its denominator. Each view exists for a task from the Deliverable 2 report (T1–T14); say which task you are showing as you click, since the page no longer labels them."

**4:45 Limits (15 s).** Name them honestly: CDC data lags to 2023; incomplete latest month; inferred supplier links; snapshot may be behind the live feed. Copy link shares the exact filtered view.

## Don'ts
- Don't claim the guided scenarios make users faster or more accurate. We have not measured that.
- Don't click through every tab. Pick the path with the strongest finding for the audience.
- If a click seems to do nothing, press **Reset** and click the scenario again.

## Rehearsal checklist
- [ ] Run once with a timer; cut Grocery/restaurant first if over 5:00.
- [ ] Fresh window, console clean, network available (live refresh falls back to the snapshot if not).
- [ ] Confirm each number you will say aloud on the day.
