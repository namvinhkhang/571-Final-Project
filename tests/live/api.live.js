// Live API contract tests. They hit the real services, so they are not part of `npm test`.
//   npm run test:live
// They exist to catch upstream schema changes (renamed fields, new paging limits).

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { fdaRequest, fetchYearCounts, dateRangeSearch } from '../../js/data/fdaClient.js';
import { fetchNorsOutbreaks, buildNorsUrl } from '../../js/data/norsClient.js';
import { getJson } from '../../js/data/http.js';
import { tryFetchFsis, filterFsisRecalls } from '../../js/data/fsisClient.js';
import { normalizeFdaRecord, normalizeFsisRecord } from '../../js/data/normalize.js';

const FDA_FIELDS = ['recall_number', 'event_id', 'status', 'classification', 'recalling_firm', 'state',
  'distribution_pattern', 'product_description', 'reason_for_recall', 'recall_initiation_date', 'report_date', 'code_info'];

describe('openFDA (live)', () => {
  test('returns records with every field the normalizer reads', async () => {
    const { results, total } = await fdaRequest({ search: dateRangeSearch('20240101', '20241231'), limit: 5 });
    assert.ok(total > 100);
    for (const f of FDA_FIELDS) assert.ok(f in results[0], `missing field ${f}`);
    const r = normalizeFdaRecord(results[0]);
    assert.ok([1, 2, 3].includes(r.classification));
  });
  test('no single year exceeds the 25k skip ceiling', async () => {
    const counts = await fetchYearCounts();
    for (const [year, n] of Object.entries(counts)) assert.ok(n < 25_000, `${year} has ${n}`);
  });
});

describe('CDC NORS (live)', () => {
  test('food outbreak rows have the expected columns', async () => {
    const { body } = await getJson(buildNorsUrl({ fromYear: 2020, limit: 3 }));
    assert.ok(Array.isArray(body) && body.length === 3);
    for (const f of ['year', 'month', 'state', 'illnesses']) assert.ok(f in body[0], `missing ${f}`);
  });
  test('full download is a single page', async () => {
    const rows = await fetchNorsOutbreaks({ fromYear: 2023 });
    assert.ok(rows.length > 100);
  });
});

describe('USDA FSIS (live, may be blocked)', () => {
  test('if reachable, records normalize', async (t) => {
    const rows = await tryFetchFsis();
    if (!rows) return t.skip('FSIS blocked automated access');
    const english = filterFsisRecalls(rows);
    assert.ok(english.length > 500);
    const r = normalizeFsisRecord(english[0]);
    assert.ok(r.id.startsWith('FSIS-'));
  });
});
