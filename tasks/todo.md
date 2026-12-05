# Final dashboard plan (due Dec 8, 2026, 45 pts, 5 min: 1–2 intro + 3 live demo)

Status: Phases 0, 1 (mostly), 2, and most of 3 done. Remaining: data card, per-capita map, uncertainty cues, baseline compare, polish passes, font vendoring, demo script. Decisions taken (user: "continue"): one screen + tabs, polish not full redesign, firm × date strip.

## What the grader sees vs. what we have

| Rubric item (pts) | Today | Gap |
|---|---|---|
| Data explained (2.25) | Only in the "About the data" dialog | Make it visible on first load: sources, row counts, attributes, limits |
| Problem, users, tasks (9) | Not on the page. T1–T14 hidden behind a checkbox | Put problem, users and tasks in the product itself |
| Solution explained (4.5) | Nothing guides a viewer | Scenario walkthrough that names view, encoding and interaction |
| Solution matches data + problem (9) | Strong filters and views, weak story | Tie each view to a task; drop views that don't earn their place |
| Tool implements proposal (11.25) | Deliverable 2 promised finding-style titles, a headline sentence, "More filters", a CDC figure in the headline. The audit removed most | Reconcile: restore what the report promised, or fix the report |
| Meaningful interactivity (4.5) | Already strong: linked filtering, brush, drawer, presets | Name each interaction by intent; add compare-to-baseline; show "X of Y" |
| Functional (2.25) | CDN dependencies (D3, topojson, us-atlas, Roboto) break offline | Vendor locally, test offline |
| Presentation (2.25) | No script | 5-minute demo script (3-act) |

## Course rules we are applying (from the slides)
- Name each interaction by Yi intent: select, explore, reconfigure, encode, abstract/elaborate, filter, connect. Shneiderman: overview first, zoom and filter, details on demand.
- Position and length for the important quantities. Zero baseline. One highlight colour on grey. Hue says which, luminance says how much. Never colour alone.
- ~85% of viewers don't click, so the default view must already state the insight. Titles state a supported finding. Never put essential facts only in a tooltip.
- Always show what filtering removed ("X of Y shown"). Report bin sizes. Normalise (per-capita), because raw counts across unequal populations mislead (MAUP).
- Show uncertainty and missing data explicitly: inferred links, 2% unparsed distribution, CDC lag to 2023, incomplete latest month. Dashed or faded for "how sure", not "how much".
- Node-link only for sparse data with a named task. A hub-and-spoke is a list drawn as a graph.
- Dashboard: one screen, key figures top-left, biggest chart is the main one, no decoration, context for every number.
- Latency target ~100 ms for brushing. Animate transitions so object constancy is kept.

## Extra course notes from the rendered HTML decks (interaction, networks, tables, storytelling)
- Interaction deck demos show "Showing 980 of 980 films" / "5,000 of 5,000 flights selected": always show the filtered count.
- "Decision costs": too many options or no hint where to start (its example: a dashboard with 30 filters and no hint). Our scenarios are the starting hint.
- Seven intents in the deck's words: mark as interesting (select) · show me something else (explore) · a different arrangement (reconfigure) · a different representation (encode) · more or less detail (abstract/elaborate) · something conditionally (filter) · related items (connect). Use these phrases in the demo script.
- Norman's 7 stages of action (goal, intention, specify, execute, interpret, evaluate): every action needs visible feedback.
- Networks: node-link works at ~10 nodes / 10 links; a matrix wins at 40 nodes / 245 links.
- Storytelling advice is "apply thoughtfully, not guaranteed effects": do not claim the guided flow makes users faster or more accurate.
- Not inspected: ~30 embedded images in the dashboards, data-complexity and storytelling decks.

## Phases

### 0. Safety net
- [x] Vendored D3, topojson, us-atlas into `mockups/vendor/` (verified: no CDN requests, console clean).
- [x] Roboto vendored (`mockups/fonts.css`). The openFDA live refresh already falls back to the snapshot.
- [x] `npm test` baseline: 99/99 pass.
- [ ] Headless Chromium screenshots at 1440×900 and 1920×1080 as before/after.

### 1. Make the problem visible (biggest points)
- [x] Problem strip under the title (inline, not a modal, per Impeccable): the question for the active role, plus who it is for and which tasks it covers. Default text names all four user groups.
- [x] Data card: sources, counts, attribute table, derived fields, limits.
- [x] Role scenarios ("Start as"): shopper, grocery, restaurant, supplier, public health (new). Each sets filters, switches to the right tab and sets the strip question + tasks.
- [x] Data card lives in "About the data".

### 2. Reconcile with Deliverable 2 (11.25 pts)
- [x] Finding-style titles for map, timeline, causes, change, firms, incidents, CDC; each falls back to a plain label when the data cannot support a claim.
- [x] Fixed a false trend: under "open only" older recalls have mostly closed, so "up 800%" was an artifact. Period comparisons and the prior-year line are now off while open-only is on (the headline metric had the same bug).
- [ ] Headline sentence + CDC illnesses in the ledger, or update the report. Decide per item.
- [x] "X of Y on record" after the filter sentence.

### 3. View fixes
- [x] Monthly trend is now a full-width timeline under the map (overview + brush).
- [x] One-screen layout: side panel with tabs Records / Causes / Change / Firms / Incidents / CDC. Removed the map/list divider and list collapse.
- [x] Map: per-million toggle for CDC illnesses (Census 2024 table).
- [x] Linked incidents: firm × date strip (time x, firm rows, dot = recall date, colour = class, size = products, shaded 60-day window, solid connector = named supplier).
- [ ] Uncertainty cues: hatch the incomplete latest month, "not recorded" shown as its own category, CDC years labelled on every view that uses it.
- [ ] Compare-to-baseline when a subset is selected (selected vs all).

### 4. Look and feel
- [ ] `/hallmark redesign mockups/` for direction (you named it, so it applies to an existing design).
- [ ] Unslop pass to catch AI tells; Impeccable critique/audit/polish as the final gate. Keep data colours (severity red, magnitude blue, CDC orange) unless the colour rules say otherwise.
- [ ] Astryx and 21st.dev are React-oriented; this is plain HTML + D3, so they are not used unless you want a React migration (not recommended before Dec 8).

### 5. Verify and rehearse
- [x] Console clean. Checked at 1920×1080, 1440×900, 1280×720, 1100 and 390 wide (fixed: metric strip wrap, tiny map at 720 high, tab overflow, collapsed Records pane on phones).
- [ ] Walk T1–T14 once by hand before the demo.
- [ ] Offline test (network blocked).
- [x] 5-minute script in `tasks/demo-script.md` (setup / explore / resolution), with timings.
- [ ] Review section added here after each phase.

## Open decisions (asked of the user)
1. Layout: one screen with tabs for secondary views, or keep three columns with a scrolling charts column.
2. Visual change size: full Hallmark-led redesign, or conservative polish of the current look.
3. Linked incidents view: replace with a firm × date strip, or keep the node-link.

## Review notes
- Pre-existing bug fixed: the chart resize observer skipped each chart's first size report, so the map could stay sized for an earlier, taller box.
- Impeccable launcher is not executable (Permission denied); skipped per its rules, verified with Playwright instead. `chmod +x .claude/skills/impeccable/scripts/impeccable` would enable `shot`, `context`, hooks.
- Playwright MCP: project-local override uses /usr/bin/chromium (headed).

## Polish pass (Hallmark audit + Impeccable critique), 2026-12-05
- Hallmark audit: 16 FAIL / 3 REFLEX / 8 WARN, all system-level; fixed in place (tokens, disabled states, pressed states, 4px grid, quotes, balance, meta description, no middle-dot joins). Lint clean.
- Impeccable detector: Roboto and flat type scale flagged; now Public Sans (vendored) and 18/20px headings. Detector clean.
- Impeccable design review (isolated agent): 28/40. Applied: Start-as moved to top of filters, CDC KPIs when the map shows CDC data, consistent number format on CDC bars, suggest list opens upward.
- Not applied, on purpose: hiding the T-labels (they tie each view to the Deliverable 2 tasks for the rubric); merging the CDC orange into the recall blue (hue says which dataset).
- Not done: Change-tab sort toggle, "showing 13 of N" on Firms, label on Incidents that it ignores the date filter.

## Git co-author cleanup

- [x] Audit local history and published branch tips for Claude co-author credits.
- [x] Save a recovery copy and remove the two Claude co-author trailers.
- [x] Verify commit trees and other metadata, then update and check the fork branch.

### Git cleanup review

Three commits were checked. The feature commits were rewritten as `1ea49ca` and `be471bf` with identical file trees and human author metadata. The GitHub fork branch resolves to `be471bf`.

## Split mockup.js (god file, 1,600 lines / 59 functions) into modules
Rule: move code unchanged, never rewrite behaviour. Verify with the DOM fingerprint run (816 hashes: 5 roles x 6 tabs + state + open-only), taken before the split and identical across two loads.
- [x] lib/: config, state, format, chart-utils, tooltip (shared leaves)
- [x] views/: kpis, map, trend, firms, heatmap, change, incidents, outbreaks, list, drawer
- [x] ui/: activeFilters, presets, urlState, statePicker, help, controls
- [x] mockup.js keeps only boot + renderAll; map/help/state-input event wiring moves next to the code that owns its mutable state
- [x] Fingerprints identical, console clean, tests pass, lint clean, no file over ~400 lines
Result: 21 modules, largest views/map.js (294 lines), mockup.js now 78 lines. 816/816 fingerprints identical; map zoom, help tips, state search, drawer and tab keys exercised in the browser.
