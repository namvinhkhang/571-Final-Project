# Food Recall Watch: D3 dashboard (CSE 571 semester project)

One-page D3 dashboard of federal food recalls (openFDA + USDA FSIS) with CDC NORS outbreak context.
No npm installs are needed; it uses only Node ≥ 20 built-ins (`fetch`, `node:test`, `http`).

Live demo: https://namvinhkhang.github.io/571-Final-Project/ (GitHub Pages, published by `.github/workflows/pages.yml`).

## Run it

```bash
npm start            # http://localhost:8080  (redirects to the dashboard in mockups/)
```

The repository includes the data snapshot and browser assets, so the dashboard runs locally without internet access. The dashboard attempts an optional FDA refresh on load and falls back to the snapshot if the request fails.

```bash
npm test             # unit + mocked-API + snapshot-integrity tests
npm run build-data   # optional: refresh the checked-in data snapshot from the APIs
npm run test:live    # optional: check the real APIs for schema changes
```

`npm run build-data -- --offline` re-normalizes from the cached raw downloads in `data/raw/`.
Optional env vars: `FDA_API_KEY`, `SOCRATA_APP_TOKEN`.

## Data flow (hybrid)

1. `scripts/build-data.js` (Node) downloads openFDA (split by report year, because skip ≤ 25k),
   USDA FSIS and CDC NORS, normalizes them into one record shape, and writes a compact snapshot.
2. In the browser, `js/data/store.js` loads the snapshot and then makes one live openFDA call
   for anything reported since the snapshot. If that call fails, it keeps the snapshot.

## Layout

| Path | Purpose |
|---|---|
| `js/data/constants.js` | state tables, cause / category / allergen / ingredient rules |
| `js/data/normalize.js` | cleaning + derived attributes (states reached, cause, category, allergens…) |
| `js/data/aggregate.js` | shared filter + aggregations every view uses (events vs products, map, trend, firms, heatmaps, YoY, network) |
| `js/data/fdaClient.js`, `norsClient.js`, `fsisClient.js`, `http.js` | API clients (retries, paging) |
| `js/data/store.js` | browser loader (snapshot + live refresh) |
| `scripts/` | `build-data.js`, `serve.js` (zero-dependency static server) |
| `mockups/` | the dashboard: `index.html`, `mockup.css`, `layout.js` (resizable panels) and `mockup.js` (entry: boot and redraw); D3, the US map and the font are vendored in `vendor/`, so it runs offline |
| `mockups/lib/`, `views/`, `ui/` | shared state, formatting and tooltip; one file per chart (map, trend, firms, heatmap, change, incidents, outbreaks, list, drawer); filters, presets, URL state, state picker, help and event wiring |
| `tasks/` | working plan (`todo.md`) and the 5-minute demo script (`demo-script.md`) |
| `tests/` | `node:test` suites; `tests/live/` hits the real APIs |

## Known data caveats
- openFDA report dates start in 2012 (not 2004).
- About 2% of FDA records have no parseable distribution; "US" / "domestic" counts as nationwide.
- CDC NORS is published through 2023; newer date windows fall back to the latest 5 years. The per-million map uses Census 2024 population estimates (`js/data/population.js`).
- Period comparisons are switched off under "open only", because older recalls have mostly closed and the trend would be an artifact.
- Firm↔firm links (T7) are inferred from a shared ingredient + same cause within 60 days, and are labeled approximate.
