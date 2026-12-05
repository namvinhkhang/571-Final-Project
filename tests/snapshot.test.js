// Integrity checks on the generated data/recalls.json and data/outbreaks.json:
// the "does the backend output match what the dashboard expects" test.
// Skipped when the snapshot hasn't been built yet (run `npm run build-data`).

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { hydrateRecord } from '../js/data/normalize.js';
import { STATES, CAUSE_RULES, CATEGORY_RULES } from '../js/data/constants.js';

const path = (p) => fileURLToPath(new URL(`../data/${p}`, import.meta.url));
const built = existsSync(path('recalls.json'));
const ISO = /^\d{4}-\d{2}-\d{2}$/;

describe('data snapshot', { skip: !built && 'data/recalls.json not built yet' }, () => {
  const { meta, records: compact } = built ? JSON.parse(readFileSync(path('recalls.json'), 'utf8')) : { records: [] };
  const records = compact.map(hydrateRecord);
  const outbreaks = built && existsSync(path('outbreaks.json')) ? JSON.parse(readFileSync(path('outbreaks.json'), 'utf8')).records : [];

  test('has the full FDA dataset', () => {
    const fda = records.filter((r) => r.source === 'FDA');
    assert.ok(fda.length > 25_000, `only ${fda.length} FDA records`);
    assert.equal(meta.sources.FDA.count, fda.length);
  });

  test('ids are unique', () => {
    assert.equal(new Set(records.map((r) => r.id)).size, records.length);
  });

  test('every record matches the unified schema', () => {
    const causes = new Set([...CAUSE_RULES.map(([c]) => c), 'Other']);
    const categories = new Set([...CATEGORY_RULES.map(([c]) => c), 'Other']);
    const statuses = new Set(['Ongoing', 'Pending', 'Completed', 'Terminated', 'Unknown']);
    const problems = [];
    for (const r of records) {
      const bad = (msg) => problems.length < 10 && problems.push(`${r.id}: ${msg}`);
      if (!['FDA', 'FSIS'].includes(r.source)) bad(`source ${r.source}`);
      if (r.recordType === 'Recall' && r.source === 'FDA' && ![1, 2, 3].includes(r.classification)) bad(`class ${r.classification}`);
      if (!statuses.has(r.status)) bad(`status ${r.status}`);
      if (!causes.has(r.cause)) bad(`cause ${r.cause}`);
      if (!categories.has(r.category)) bad(`category ${r.category}`);
      if (!r.firmKey) bad('empty firmKey');
      if (!r.reportDate || !ISO.test(r.reportDate)) bad(`reportDate ${r.reportDate}`);
      if (r.initiationDate && !ISO.test(r.initiationDate)) bad(`initiationDate ${r.initiationDate}`);
      if (r.states.some((s) => !STATES[s])) bad(`states ${r.states}`);
      if (!Array.isArray(r.allergens) || !Array.isArray(r.ingredients)) bad('arrays');
    }
    assert.deepEqual(problems, []);
  });

  test('parser coverage stays within agreed thresholds', () => {
    const share = (fn) => records.filter(fn).length / records.length;
    assert.ok(share((r) => !r.states.length) < 0.05, 'too many records without states');
    assert.ok(share((r) => r.cause === 'Other') < 0.08, 'too many unclassified causes');
    assert.ok(share((r) => r.category === 'Other') < 0.15, 'too many unclassified categories');
  });

  test('records are sorted newest first', () => {
    for (let i = 1; i < Math.min(records.length, 2000); i++) assert.ok(records[i - 1].reportDate >= records[i].reportDate);
  });

  test('outbreak layer is well formed', { skip: !outbreaks.length && 'no NORS data' }, () => {
    for (const o of outbreaks.slice(0, 2000)) {
      assert.ok(o.year >= 2012);
      assert.ok(o.state === null || STATES[o.state]);
      assert.equal(typeof o.illnesses, 'number');
    }
  });
});
