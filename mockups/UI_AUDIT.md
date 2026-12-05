# Food Recall Watch: UI audit

Written before any changes. Screenshots and measurements came from headless Chrome (Playwright) at 1920×1080, 1440×900, 1280×720, 1100×700, 1024×768 and 390×844, plus 1440×900 at 125% and 150% browser zoom.

## Measurements before changes

| Viewport | Map drawing | Widest chart | Recall rows fully visible | Small-state labels clipped |
|---|---|---|---|---|
| 1920×1080 | 649×443 | 693 | 2 | 0 |
| 1440×900 | 462×330 | 506 | 1 | 0 |
| 1280×720 | 400×216 | 444 | 1 | 0 |
| 1100×700 | **217×160** | **735** | **0** | **9 of 9** |
| 1024×768 | 196×160 | 680 | 0 | 9 of 9 |
| 1440×900 @125% | 232×160 | 772 | 0 | 9 of 9 |
| 1440×900 @150% | 178×160 | 634 | 0 | 9 of 9 |

The map, the main view of the dashboard, is narrower than the side charts at every size. Below 1200px it shrinks to a thumbnail.

## Problems, most severe first

### 1. The map is too small (critical)
- **Where:** `mockup.css` `.charts-column { flex: 0 0 35% / 44%; min-width: 380px / 360px }` and `.center-column { flex: 1 }`; `.map-panel { flex: 1.7 }` shares its column with the list.
- **Why it matters:** the map answers the main question ("was food shipped to my state?"). At 1100px it's 217px wide, so states can't be told apart or clicked reliably.
- **Fix:** columns get pixel defaults (filters 264, charts 380) and the center column is flexible with a 480px minimum. Add draggable splitters with minimum sizes, saved in `localStorage`. Below 1200px, filters collapse to a rail.

### 2. Column proportions flip below 1200px (critical)
- **Where:** `@media (max-width: 1199px) .charts-column { flex-basis: 44%; min-width: 360px }`.
- **Why it matters:** a 1366px laptop at 125% zoom (CSS width ≈ 1100px) gets this layout, and it shows the firm bars at three times the map's width.
- **Fix:** see 1. Below 1000px, stack everything in one scrolling column instead of squeezing three columns.

### 3. Small-state boxes (VT…DC) clip and overlap (high)
- **Where:** `.small-states { grid-template-rows: repeat(9, minmax(0, 22px)) }`. Nine rows are forced into a box as short as 160px.
- **Why it matters:** these boxes are the only usable way to pick the small Northeast states. Clipped labels can't be read.
- **Fix:** a two-column grid (5 rows) that never shrinks below its label height.

### 4. Zoom buttons sit on the drawing area (high)
- **Where:** `.zoom-buttons { position: absolute; right: 4px; bottom: 4px }` inside `.chart-map`. On narrow maps they cover states.
- **Fix:** move them into the map toolbar, above the drawing.

### 5. Recall list is nearly unusable (high)
- **Where:** `.list-panel { flex: 1 1 0; min-height: 190px }`. Fewer than two rows fit at most sizes.
- **Fix:** a map/list splitter with a 160px minimum and a saved height, and the list can collapse. Rows marked "done" are dimmed, so "Mark done" visibly changes something.

### 6. Charts redraw only on window resize (high, needed for splitters)
- **Where:** `addEventListener('resize', … render)`. Only `.chart-map` has a `ResizeObserver`.
- **Fix:** one shared `ResizeObserver` on every `.chart`. It redraws only the chart whose box changed, batched with `requestAnimationFrame`.

### 7. Microcopy everywhere (high: it's what makes the page look generated)
- **Count:** 9 (i) buttons, 8 generated sentences under titles, 7 footnotes, 1 amber banner.
- **Fix:**
  - Remove all 8 generated sentences, except the record count on the list.
  - Remove the (i) buttons for map, trend, network and ZIP (they explain interactions). Their content moves to "About the data".
  - Keep the (i) buttons that explain data meaning: severity classes, events vs products, firm-location dots, solid vs dashed links, recall labels. Add one for CDC limits.
  - Footnotes: at most one line per panel, and only where it changes how the chart is read.

### 8. Amber banner on the network chart (medium)
- **Where:** `.warning` in `#sec-network`. It reads as an error.
- **Fix:** the legend carries the distinction: "Supplier named in recall" (solid) vs "Inferred (same ingredient + cause, ≤60 days)" (dashed), plus a neutral "Includes inferred links" label beside the title.

### 9. Network labels collide (medium)
- **Where:** `renderNetwork()`. Labels are centered under each circle, so they overlap the lines to the hub and each other, and the hub label is drawn under firm labels.
- **Fix:** labels point away from the hub, sit on a white halo, and flip side when they'd leave the panel. Only the 8 largest firms are labeled; the rest show on hover.

### 10. Firm chart axis overshoots and names are cut (medium)
- **Where:** `renderFirms()`: `d3.scaleLinear(...).nice()` turns a maximum of 3 into an axis that runs to 4, and the label column is fixed (`m.l = 156`, 24 characters).
- **Fix:** no `.nice()`; whole-number ticks for small counts. The label column scales with the panel width (130–220px). The full name stays in the tooltip.

### 11. Visual tells (medium)
- IBM Plex font, segmented pill toggles, uniform cards with equal weight, grey-on-grey hierarchy, the amber callout.
- **Fix:**
  - Roboto, the Google palette, and 8px cards with 1px borders and no shadows.
  - Underlined tabs for view switches (map layer, heatmap mode, firm sort, count unit).
  - Google-style filter chips for filters (severity, open only, regions).
  - Text buttons in the header.

### 12. Summary panel is a sentence plus a 2×2 grid (medium)
- **Fix:** a GA4-style metric strip of four metrics above the map: recalls with a signed ▲/▼ change, open Class I, last 7 days, top cause. The count-unit tabs sit beside it. The CDC illness total already has its own chart.

### 13. Search problems (see the search audit below) (medium)

### 14. Other findings
- **Focus:** every control shows a 2px focus outline, but recall rows only get it through `.rrow:focus-visible`. That's fine; keep it.
- **Contrast:** `--muted #64748b` on `#f5f6f8` is 4.4:1, just under AA for 12px text. The new secondary colour `#5f6368` on `#ffffff` is 6.0:1, and on `#f8f9fa` it's 5.7:1.
- **150% zoom** (CSS 960px) falls in the tablet layout. After the change it stacks into one column, which is the right result.

---

## Search audit (Phase 3a)

**How search works** (`js/data/aggregate.js`, `haystack()` and `applyFilters()`):
- **Fields:** firm, product, reason, lot/code info, recall ID, category, cause, allergens.
- **Not searched:** distribution, states and dates.
- **Matching:** lowercase, split on whitespace, and every word must appear as a substring somewhere in those fields (AND).
- **Data limit:** lot codes are cut at 140 characters in the snapshot (3,777 of 29,580 records), so codes past that point can't be found. Fixing this needs a data rebuild; I'm noting it, not fixing it.

Results with the date range set to "Since 2012":

| Query | Result | Verdict |
|---|---|---|
| `kroger` / `KrOgEr` | 107 recalls | works, case-insensitive |
| `peanut butter` / extra spaces | 308 | works |
| `sesame` | 239 | works (allergen + text) |
| `listeria` | 1,040 | works (cause) |
| `listeria cheese` | 204 | works across fields |
| `D080-148` (lot code) | 1 | works |
| `H-0192-2027` (recall number) | 1 | works |
| `8 59166 00201 0` (UPC as stored) | 1 | works |
| `859166002010` (same UPC as printed on a package) | **0** | **bug:** 766 records store UPCs with spaces |
| `reser's` / `resers` / `reser s` | 29 / 4 / **125** | **bug:** apostrophes split results, and the lone "s" matches almost everything |
| `C & S wholesale` / `c&s wholesale` | **119** / 1 | **bug:** "c", "&" and "s" match nearly any record. The 119 are mostly unrelated (e.g. "Spring & Mulberry"). |
| `ohio` | 74 | **misleading:** matches "Ohio" in firm or reason text, not where food was shipped |
| `zzqxv` | 0, empty state with "Reset filters" | works |

**Fixes**, in `aggregate.js` only, each with a test:
1. Normalize the text and the query the same way: lowercase, strip accents, remove apostrophes, turn other punctuation into spaces.
2. Single-character words must match a whole word, not any substring.
3. Also match the query with all spaces and punctuation removed against the record with the same removed, so `859166002010` finds `8 59166 00201 0` and `c&s` finds `C & S`.
4. In the UI: when the whole query is a state name or a 5-digit ZIP, show a one-line offer to filter by that state instead.
5. Placeholder becomes "Product, brand, UPC or lot code", which is what search actually matches.

---

## Controls audit (Phase 3b)

Tasks are from `deliverable2/report.html` (T1–T14). Roles are from `evaluation/report_content.py`.

| Control | What it does | Task / role | Overlaps with | Verdict |
|---|---|---|---|---|
| Search | text match (see above) | T1, general user | — | **keep**, fixed |
| Quick views (4) | presets for four roles | T1, T9; evaluation: "a place to start" | — | **keep**, restyled as a list |
| State combobox | multi-select states and regions | T2, T6 | ZIP field | **keep**, takes over ZIP |
| Region buttons | select a region's states | T6 | combobox (types region names) | **keep**, one click vs typing |
| + neighbors | adds bordering states | T6; public health role ("compare Ohio with nearby states") | — | **keep** in the region row |
| ZIP code field | finds one state from a ZIP | T2 | state combobox: a ZIP only ever selects one whole state | **merge** into the combobox (type 5 digits) |
| Include nationwide | counts nationwide recalls in every state | data interpretation (map reading) | — | **keep** |
| Date select | rolling date window | T4, T11 | brushing the trend chart | **keep**, both needed |
| Severity (I/II/III) | class filter | T1 | — | **keep**, as filter chips |
| Category select | category filter | T5, T10 | heatmap and change-by-category clicks (top 8–10 only) | **keep**: reaches every category |
| Cause select | cause filter | T5, T10 | heatmap clicks (top 8 only) | **keep** |
| Open recalls only | open-status filter on all views | T9 | "Open" list tab (list only) | **keep**: different scope |
| FDA / USDA checkboxes | source filter | no task; no role asks for it | Category "Meat & poultry" covers most USDA questions | **remove** from the panel. A shared link with `src=` still works and shows a removable chip. |
| Events / Products | counting unit | evaluation: "I need to know what the numbers count" | — | **keep**, moved beside the metrics |
| Map Recalls / CDC | map layer | T8 | — | **keep**, as tabs |
| Heatmap By cause / By month | heatmap mode | T13 | — | **keep**, as tabs |
| Firm sort | rank by total or severity | T14 | — | **keep**, as tabs |
| List sort | newest or most serious | T1 | — | **keep** |
| All / Open / Saved tabs | list subsets | T9, T12 | — | **keep** |
| Save | keeps a record in "Saved" | T12 | — | **keep** |
| Mark done | marks a record handled | T12 | — | **keep**, but it changed nothing visible before. Done rows are now dimmed and marked "Done ✓". |
| Copy link | URL with the whole view state | sharing | — | **keep**, as a header text button |
| Zoom buttons | map zoom | T6 (small states) | Ctrl+scroll (not discoverable) | **keep**, moved off the map |

---

## Results after the changes

Screenshot pairs are in `mockups/audit-screenshots/`.

| Viewport | Map drawing, before → after | Widest chart after | Page scrolls | Small-state labels clipped |
|---|---|---|---|---|
| 1920×1080 | 649×443 → **1122×551** | 346 | no | 0 |
| 1440×900 | 462×330 → **642×400** | 346 | no | 0 |
| 1280×720 | 400×216 → 482×203 | 346 | no | 0 |
| 1100×700 | 217×160 → **522×241** | 346 | no | 0 (was 9) |
| 1024×768 | 196×160 → 446×244 | 346 | no | 0 (was 9) |
| 1440×900 @125% | 232×160 → 574×261 | 346 | no | 0 (was 9) |
| 1440×900 @150% | 178×160 → 910×372 | stacked layout | yes (intended, <1000px) | 0 |

- No chart text sticks out of its panel at any size.
- The zoom buttons no longer overlap any state.
- No console errors or warnings.
- `npm test`: 99 of 99 pass (94 original + 5 new search tests).

Interaction checks (all pass):
- Map, heatmap and firm clicks, removing each chip, and Reset.
- Brushing the monthly chart.
- ZIP lookup in the state box, and the "ohio" search hint.
- Dragging all three dividers, with sizes kept after reload.
- Keyboard dividers: arrow keys, Shift+arrow, Enter to reset.
- The 480px minimum for the center column, and Reset layout.
- Collapsing the list and the filters.
- Mark done dims the row.
- The drawer by keyboard, with focus returning to the row.
- At 1100px, the filters open as a sheet from the rail.

Search after the fix: `859166002010` → 1 (was 0); `reser's` = `resers` = 31; `C & S wholesale` = `c&s wholesale` = 3 events, 339 products (was 119 mostly unrelated events).

### Text removed or shortened

- **Removed generated sentences under titles:**
  - map ("Most: New York (257)", "Ohio: 191 recalls, 105 open, 82 Class I")
  - monthly ("Down 9% in the last 12 months compared with the year before")
  - causes ("Most common: undeclared allergen in dairy (31)", "Dairy peaks in May (…)")
  - change by category ("Dairy rose the most (+12%)", "12 months to …")
  - firms ("Most: … (4)", "Most Class I: …")
  - network ("37 firms recalled sunflower for Listeria within 60 days")
  - CDC ("Most illnesses: Salmonella")
- **Summary:** the sentence "576 recalls in the last 12 months, down 9% from the previous 12 months (630)." became the metric "Recalls 576 ▼ 9% vs prior year" (the prior count moved to a tooltip). The "Summary" heading was removed.
- **Map:** "Select a state to filter." and its (i) were removed; the instructions moved to About. "More recalls does not mean a higher risk of illness." became "Shading shows shipments, not illness risk." "… nationwide recalls are counted in every state." became "… count in every state."
- **Heatmap:** "Darker squares mean more recalls." was removed (the legend says it).
- **Network:** the amber box was replaced by a neutral "Includes inferred links" tag and the legend labels "Supplier named in recall" / "Inferred (same ingredient + cause, ≤60 days)". The (i) about the chart merged into the links (i).
- **CDC:** the footnote "Illnesses by cause. Not linked to the recalls above; only the date and state filters apply." became a subtitle "2019–2023 · Not linked to these recalls" plus an (i) with the limits. The title is now "CDC outbreak illnesses".
- **Filters:**
  - Placeholder "Search product, brand or lot code" became "Product, brand, UPC or lot code".
  - The ZIP field and its (i) were removed (the state box takes ZIPs).
  - The "Location", "Product", and "Status and agency" group labels were removed.
  - The FDA/USDA checkboxes were removed.
  - "Open recalls only" became the chip "Open only"; "Include nationwide recalls" became "Count nationwide recalls"; "Date" became "Date reported".
  - The severity descriptors ("most serious", "temporary harm", "low risk") moved to the severity (i).
- **List:** sort options "Newest first" / "Most serious first" became "Newest" / "Most serious".
- **Count toggle:** "Events / Products" kept, moved beside the metrics.

### Not fixed, and why

- **1280×720:** the map is 482×203 by default. The window is only 720px tall, with the header, metrics, map and list sharing about 640px. The map can be made taller by dragging the divider or collapsing the list (both are saved).
- **Long lot-code lists** are cut at 140 characters in the data snapshot. Fixing this means rebuilding the snapshot with a larger limit (`SNAPSHOT_CLIP` in `normalize.js`), which grows `recalls.json`. Left as a documented limitation.
- **Chart heights** in the charts column stay fixed. That column scrolls, so stretching charts to the panel height would just make every chart taller without showing more data.
- **Data colours** are unchanged. The red severity ramp, blue magnitude ramp and orange CDC ramp keep their exact values, so the encodings read the same as in the evaluation.
- **Top cause** is cut short with an ellipsis in narrow metric cells. The full value is in its tooltip.
