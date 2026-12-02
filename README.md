# Food Recall Watch: D3 dashboard (CSE 571 semester project)

One-page D3 dashboard of federal food recalls (openFDA + USDA FSIS) with CDC NORS outbreak context.
No npm installs are needed; it uses only Node ≥ 20 built-ins (`fetch`, `node:test`, `http`).

## Run it

```bash
npm run build-data   # download the APIs → data/recalls.json, data/outbreaks.json (~30 s)
npm start            # http://localhost:8080  (redirects to the prototype in mockups/)
npm test             # unit + mocked-API + snapshot-integrity tests
npm run test:live    # hits the real APIs to detect schema changes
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
| `mockups/` | the D3 prototype (layouts A and B) |
| `tests/` | `node:test` suites; `tests/live/` hits the real APIs |

## Known data caveats
- openFDA report dates start in 2012 (not 2004).
- About 2% of FDA records have no parseable distribution; "US" / "domestic" counts as nationwide.
- CDC NORS is published through 2023; newer date windows fall back to the latest 5 years.
- Firm↔firm links (T7) are inferred from a shared ingredient + same cause within 60 days, and are labeled approximate.
