import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  applyFilters, toEvents, byUnit, countBy, classBreakdown, countByState, monthRange, monthlySeries,
  shiftDays, periodComparison, crossTab, seasonality, firmSummary, kpis, findIngredientClusters,
  buildIngredientNetwork, outbreaksByState, outbreaksByPathogen,
} from '../js/data/aggregate.js';
import { rec } from './fixtures.js';

const data = [
  rec({ id: 'a', eventId: 'E1', classification: 1, status: 'Ongoing', states: ['OH', 'MI'], category: 'Snacks & candy', firm: 'Acme Foods, Inc.', firmKey: 'acme foods', reportDate: '2024-03-05' }),
  rec({ id: 'b', eventId: 'E1', classification: 2, status: 'Completed', states: ['IN'], category: 'Snacks & candy', firm: 'Acme Foods', firmKey: 'acme foods', reportDate: '2024-03-06' }),
  rec({ id: 'c', eventId: 'E2', classification: 3, status: 'Terminated', states: ['CA'], category: 'Dairy', cause: 'Listeria', allergens: [], firm: 'Valley Dairy', firmKey: 'valley dairy', product: 'Cheddar cheese', reason: 'Listeria monocytogenes', reportDate: '2023-03-10' }),
  rec({ id: 'd', eventId: 'E3', classification: 1, status: 'Ongoing', nationwide: true, states: ['CA', 'OH', 'TX'], category: 'Leafy greens', cause: 'E. coli', allergens: [], firm: 'Green Leaf Farms', firmKey: 'green leaf farms', reportDate: '2024-07-01' }),
];

describe('applyFilters', () => {
  test('no filters returns everything', () => assert.equal(applyFilters(data).length, 4));
  test('by state (multi-valued)', () => assert.deepEqual(applyFilters(data, { states: ['OH'] }).map((r) => r.id), ['a', 'd']));
  test('by class and status', () => {
    assert.deepEqual(applyFilters(data, { classes: [1] }).map((r) => r.id), ['a', 'd']);
    assert.deepEqual(applyFilters(data, { openOnly: true }).map((r) => r.id), ['a', 'd']);
  });
  test('by date range and month of year', () => {
    assert.deepEqual(applyFilters(data, { dateFrom: '2024-01-01', dateTo: '2024-06-30' }).map((r) => r.id), ['a', 'b']);
    assert.deepEqual(applyFilters(data, { months: [3] }).map((r) => r.id), ['a', 'b', 'c']);
  });
  test('free-text search across firm/product/reason, all terms required', () => {
    assert.deepEqual(applyFilters(data, { text: 'listeria cheddar' }).map((r) => r.id), ['c']);
    assert.deepEqual(applyFilters(data, { text: 'ACME' }).map((r) => r.id), ['a', 'b']);
  });
  test('allergen, category, firm and nationwide filters', () => {
    assert.deepEqual(applyFilters(data, { allergens: ['Peanut'] }).map((r) => r.id), ['a', 'b']);
    assert.deepEqual(applyFilters(data, { categories: new Set(['Dairy']) }).map((r) => r.id), ['c']);
    assert.deepEqual(applyFilters(data, { firmKeys: ['green leaf farms'] }).map((r) => r.id), ['d']);
    assert.deepEqual(applyFilters(data, { excludeNationwide: true }).map((r) => r.id), ['a', 'b', 'c']);
  });
  test('empty arrays mean "no restriction"', () => assert.equal(applyFilters(data, { states: [], classes: [] }).length, 4));
});

describe('search text matching', () => {
  const rows = [
    rec({ id: 'upc', firm: 'Stoltzfus Family Farm', product: 'Cheese curds', codeInfo: 'UPC 8 59166 00201 0' }),
    rec({ id: 'apos', firm: "Reser's Fine Foods, Inc.", product: 'Potato salad' }),
    rec({ id: 'amp', firm: 'C & S Wholesale Grocers, Inc.', product: 'Salami' }),
    rec({ id: 'other', firm: 'Spring & Mulberry', product: 'Sea salt chocolate', reason: 'sold wholesale' }),
    rec({ id: 'accent', firm: 'Casa Foods', product: 'Jalapeño salsa' }),
  ];
  const ids = (text) => applyFilters(rows, { text }).map((r) => r.id);

  test('a UPC typed without spaces finds one stored with spaces', () => assert.deepEqual(ids('859166002010'), ['upc']));
  test('apostrophes are ignored', () => {
    assert.deepEqual(ids("reser's"), ['apos']);
    assert.deepEqual(ids('resers'), ['apos']);
  });
  test('one-letter words must be whole words', () => {
    assert.deepEqual(ids('C & S wholesale'), ['amp']);
    assert.deepEqual(ids('c&s wholesale'), ['amp']);
  });
  test('accents are ignored', () => assert.deepEqual(ids('jalapeno'), ['accent']));
  test('lot code fragments with punctuation still match', () => {
    const lot = [rec({ id: 'lot', codeInfo: 'LOT: D080-148' })];
    assert.deepEqual(applyFilters(lot, { text: 'D080-148' }).map((r) => r.id), ['lot']);
  });
});

describe('events vs products', () => {
  test('groups rows by eventId with the most severe class, union of states, open if any product is open', () => {
    const events = toEvents(data);
    assert.equal(events.length, 3);
    const e1 = events.find((e) => e.id === 'E1');
    assert.equal(e1.productCount, 2);
    assert.equal(e1.classification, 1);
    assert.equal(e1.status, 'Ongoing');
    assert.deepEqual(e1.states, ['IN', 'MI', 'OH']);
    assert.equal(e1.reportDate, '2024-03-05');
  });
  test('byUnit switches between counting events and products', () => {
    assert.equal(byUnit(data, 'event').length, 3);
    assert.equal(byUnit(data, 'product').length, 4);
  });
});

describe('counts', () => {
  test('countBy sorts descending and supports multi-valued keys', () => {
    assert.deepEqual(countBy(data, (r) => r.category)[0], { key: 'Snacks & candy', count: 2 });
    assert.equal(countBy(data, (r) => r.states).find((c) => c.key === 'OH').count, 2);
  });
  test('classBreakdown', () => assert.deepEqual(classBreakdown(data), { 1: 2, 2: 1, 3: 1 }));
  test('countByState keeps nationwide recalls out of the per-state counts by default', () => {
    const { counts, nationwide } = countByState(data);
    assert.equal(nationwide, 1);
    assert.equal(counts.OH, 1);
    assert.equal(counts.TX, undefined);
    assert.equal(countByState(data, { includeNationwide: true }).counts.TX, 1);
  });
});

describe('time', () => {
  test('monthRange crosses year boundaries', () => assert.deepEqual(monthRange('2023-11-15', '2024-02-01'), ['2023-11', '2023-12', '2024-01', '2024-02']));
  test('monthlySeries is zero-filled and split by class', () => {
    const s = monthlySeries(data, { from: '2024-03-01', to: '2024-07-31' });
    assert.equal(s.length, 5);
    assert.deepEqual(s[0], { month: '2024-03', total: 2, 1: 1, 2: 1, 3: 0 });
    assert.equal(s[1].total, 0);
    assert.equal(s[4][1], 1);
  });
  test('shiftDays', () => {
    assert.equal(shiftDays('2024-03-01', -1), '2024-02-29');
    assert.equal(shiftDays('2024-12-31', 1), '2025-01-01');
  });
  test('periodComparison: a window of a year or more is compared with the window just before it', () => {
    const items = [{ reportDate: '2024-06-01' }, { reportDate: '2024-01-15' }, { reportDate: '2022-08-01' }, { reportDate: '2021-12-31' }];
    const p = periodComparison(items, { asOf: '2024-12-31', days: 730 });
    // Two years ending 2024-12-31 vs the two years before them. Shifting back only 365 days would overlap
    // the current window and count a sliver, which once showed a five-year window as "up 450%".
    assert.deepEqual([p.current, p.previous, p.change], [2, 2, 0]);
  });
  test('periodComparison: no comparison when the earlier window starts before the data does', () => {
    const items = [{ reportDate: '2024-06-01' }, { reportDate: '2022-08-01' }];
    const p = periodComparison(items, { asOf: '2024-12-31', days: 730, minDate: '2022-01-01' });
    assert.equal(p.change, null);
  });
  test('periodComparison: same window one year earlier', () => {
    const p = periodComparison(data, { asOf: '2024-03-31', days: 31 });
    assert.equal(p.current, 2);
    assert.equal(p.previous, 1);
    assert.equal(p.change, 1);
    assert.equal(p.prevEnd, '2023-04-01');
  });
});

describe('matrices', () => {
  test('crossTab fills every cell and orders by totals', () => {
    const t = crossTab(data, (r) => r.category, (r) => r.cause);
    assert.equal(t.cells.length, t.rows.length * t.cols.length);
    assert.equal(t.rows[0], 'Snacks & candy');
    assert.equal(t.max, 2);
  });
  test('seasonality always has 12 month columns', () => {
    const s = seasonality(data);
    assert.deepEqual(s.cols, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    assert.equal(s.cells.find((c) => c.row === 'Leafy greens' && c.col === 7).count, 1);
  });
});

describe('firms & KPIs', () => {
  test('firmSummary merges name variants and picks the common spelling', () => {
    const top = firmSummary(data)[0];
    assert.equal(top.firmKey, 'acme foods');
    assert.equal(top.total, 2);
    assert.deepEqual(top.byClass, { 1: 1, 2: 1, 3: 0 });
    assert.equal(top.open, 1);
    assert.equal(top.severityScore, 5);
  });
  test('firmSummary can sort by severity', () => {
    const list = firmSummary([...data, rec({ firmKey: 'zz', firm: 'ZZ', classification: 3 }), rec({ firmKey: 'zz', firm: 'ZZ', classification: 3 })], { sortBy: 'severity' });
    assert.equal(list[0].firmKey, 'acme foods');
  });
  test('firmSummary sorts the fewest recalls first, with alphabetical ties', () => {
    const list = firmSummary(data, { sortBy: 'fewest', limit: 2 });
    assert.deepEqual(list.map(({ firmKey, total }) => [firmKey, total]), [
      ['green leaf farms', 1],
      ['valley dairy', 1],
    ]);
  });
  test('kpis', () => {
    const k = kpis(data, { asOf: '2024-07-03' });
    assert.equal(k.total, 4);
    assert.equal(k.open, 2);
    assert.equal(k.openClass1, 2);
    assert.equal(k.thisWeek, 1);
    assert.equal(k.thisWeekClass1, 1);
  });
});

describe('inferred network (T7)', () => {
  const incident = [
    rec({ id: 'n1', firmKey: 'acme', firm: 'Acme', cause: 'Salmonella', ingredients: ['peanut paste'], initiationDate: '2009-01-10', classification: 1 }),
    rec({ id: 'n2', firmKey: 'valley', firm: 'Valley Foods', cause: 'Salmonella', ingredients: ['peanut paste'], initiationDate: '2009-01-20' }),
    rec({ id: 'n3', firmKey: 'crunch co', firm: 'Crunch Co', cause: 'Salmonella', ingredients: ['peanut paste'], initiationDate: '2009-02-15', supplier: 'Acme Peanut Company' }),
    rec({ id: 'n4', firmKey: 'late', firm: 'Late Inc', cause: 'Salmonella', ingredients: ['peanut paste'], initiationDate: '2010-06-01' }),
    rec({ id: 'n5', firmKey: 'other', firm: 'Other', cause: 'Listeria', ingredients: ['peanut paste'], initiationDate: '2009-01-15' }),
  ];
  test('finds a multi-firm cluster inside the time window, same cause only', () => {
    const [c] = findIngredientClusters(incident, { windowDays: 60, minFirms: 3 });
    assert.equal(c.ingredient, 'peanut paste');
    assert.equal(c.cause, 'Salmonella');
    assert.equal(c.firmCount, 3);
    assert.deepEqual(c.records.map((r) => r.id), ['n1', 'n2', 'n3']);
  });
  test('builds a hub + firm graph with approximate links and named-supplier links', () => {
    const [c] = findIngredientClusters(incident, { windowDays: 60, minFirms: 3 });
    const g = buildIngredientNetwork(c.records, { ingredient: c.ingredient, cause: c.cause });
    assert.equal(g.nodes.length, 4);
    assert.equal(g.links.filter((l) => l.kind === 'shared-ingredient' && l.approximate).length, 3);
    const named = g.links.find((l) => l.kind === 'named-supplier');
    assert.deepEqual([named.source, named.target], ['firm:acme', 'firm:crunch co']);
  });
});

describe('CDC NORS context', () => {
  const outbreaks = [
    { year: 2020, state: 'OH', pathogen: 'Salmonella', illnesses: 10, hospitalizations: 1, deaths: 0 },
    { year: 2021, state: 'OH', pathogen: 'Norovirus', illnesses: 50, hospitalizations: 0, deaths: 0 },
    { year: 2021, state: null, pathogen: 'Salmonella', illnesses: 200, hospitalizations: 9, deaths: 1 },
  ];
  test('outbreaksByState skips multistate rows and filters by pathogen/year', () => {
    assert.deepEqual(outbreaksByState(outbreaks).OH, { outbreaks: 2, illnesses: 60, hospitalizations: 1, deaths: 0 });
    assert.equal(outbreaksByState(outbreaks, { pathogen: 'Salmonella' }).OH.outbreaks, 1);
    assert.equal(outbreaksByState(outbreaks, { yearFrom: 2021 }).OH.illnesses, 50);
  });
  test('outbreaksByPathogen sorts by illnesses', () => {
    assert.equal(outbreaksByPathogen(outbreaks)[0].pathogen, 'Salmonella');
    assert.equal(outbreaksByPathogen(outbreaks)[0].illnesses, 210);
  });
});
