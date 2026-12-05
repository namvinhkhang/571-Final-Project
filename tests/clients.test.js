// API client tests with a mocked fetch, so no network is needed.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { getJson, HttpError } from '../js/data/http.js';
import {
  buildFdaUrl, dateRangeSearch, fdaRequest, fetchAllMatching, fetchAllFda, fetchYearCounts, FDA_ENDPOINT,
} from '../js/data/fdaClient.js';
import { buildNorsUrl, fetchNorsOutbreaks } from '../js/data/norsClient.js';
import { unwrapFsisPayload, filterFsisRecalls } from '../js/data/fsisClient.js';
import { loadData } from '../js/data/store.js';
import { compactRecord, normalizeFdaRecord } from '../js/data/normalize.js';
import { FDA_RAW, jsonResponse } from './fixtures.js';

const noWait = async () => {};

/** Mock fetch that serves openFDA-style pages from an in-memory array, honouring limit/skip. */
function fakeFda(all, { calls = [] } = {}) {
  return async (url) => {
    calls.push(url);
    const u = new URL(url);
    const limit = Number(u.searchParams.get('limit') ?? 1);
    const skip = Number(u.searchParams.get('skip') ?? 0);
    const search = u.searchParams.get('search') ?? '';
    const m = search.match(/\[(\d{8}) TO (\d{8})\]/); // searchParams decodes "+" as a space
    const rows = m ? all.filter((r) => r.report_date >= m[1] && r.report_date <= m[2]) : all;
    if (!rows.length) return jsonResponse({ error: { code: 'NOT_FOUND', message: 'No matches found!' } }, 404);
    return jsonResponse({ meta: { last_updated: '2026-11-11', results: { skip, limit, total: rows.length } }, results: rows.slice(skip, skip + limit) });
  };
}

const makeRows = (n, year = '2020') =>
  Array.from({ length: n }, (_, i) => ({ ...FDA_RAW, recall_number: `F-${year}-${i}`, report_date: `${year}0${(i % 9) + 1}15` }));

describe('http.getJson', () => {
  test('retries 5xx and then succeeds', async () => {
    let n = 0;
    const fetchImpl = async () => (++n < 3 ? jsonResponse('boom', 503) : jsonResponse({ ok: 1 }));
    const res = await getJson('http://x', { fetchImpl, wait: noWait });
    assert.deepEqual(res.body, { ok: 1 });
    assert.equal(n, 3);
  });
  test('does not retry 4xx', async () => {
    let n = 0;
    const fetchImpl = async () => { n++; return jsonResponse({ error: 'bad' }, 400); };
    await assert.rejects(getJson('http://x', { fetchImpl, wait: noWait }), (e) => e instanceof HttpError && e.status === 400);
    assert.equal(n, 1);
  });
  test('retries network errors and gives up after `retries`', async () => {
    let n = 0;
    const fetchImpl = async () => { n++; throw new TypeError('fetch failed'); };
    await assert.rejects(getJson('http://x', { fetchImpl, retries: 2, wait: noWait }), /fetch failed/);
    assert.equal(n, 3);
  });
});

describe('openFDA client', () => {
  test('URL keeps the literal "+TO+" that openFDA expects', () => {
    const url = buildFdaUrl({ search: dateRangeSearch('20200101', '20201231'), limit: 1000, skip: 2000 });
    assert.ok(url.startsWith(`${FDA_ENDPOINT}?`));
    assert.match(url, /search=report_date:%5B20200101\+TO\+20201231%5D/);
    assert.match(url, /limit=1000/);
    assert.match(url, /skip=2000/);
    assert.ok(!url.includes('%2B'));
  });
  test('api key goes first when given', () => {
    assert.match(buildFdaUrl({ count: 'report_date', apiKey: 'k' }), /\?api_key=k&count=report_date/);
  });
  test('404 = no matches → empty page, not an error', async () => {
    const res = await fdaRequest({ search: dateRangeSearch('19000101', '19001231'), limit: 10 }, { fetchImpl: fakeFda([]), wait: noWait });
    assert.deepEqual(res, { total: 0, results: [], lastUpdated: null });
  });
  test('fetchAllMatching pages with skip until total is reached', async () => {
    const calls = [];
    const res = await fetchAllMatching(dateRangeSearch('20200101', '20201231'), {
      fetchImpl: fakeFda(makeRows(25), { calls }), pageSize: 10, delayMs: 0, wait: noWait,
    });
    assert.equal(res.results.length, 25);
    assert.equal(res.total, 25);
    assert.equal(calls.length, 3);
    assert.equal(new Set(res.results.map((r) => r.recall_number)).size, 25);
  });
  test('refuses result sets beyond the skip ceiling', async () => {
    const fetchImpl = async () => jsonResponse({ meta: { results: { total: 40_000 } }, results: [] });
    await assert.rejects(fetchAllMatching('x', { fetchImpl, wait: noWait }), /split the date range/);
  });
  test('fetchAllFda splits by year and totals every year', async () => {
    const all = [...makeRows(7, '2019'), ...makeRows(12, '2020'), ...makeRows(3, '2021')];
    const seen = [];
    const res = await fetchAllFda({
      startYear: 2018, endYear: 2021, fetchImpl: fakeFda(all), pageSize: 5, delayMs: 0, wait: noWait,
      onProgress: (p) => seen.push(p.year),
    });
    assert.equal(res.records.length, 22);
    assert.equal(res.expected, 22);
    assert.equal(res.lastUpdated, '2026-11-11');
    assert.ok(seen.includes(2020));
  });
  test('fetchYearCounts sums daily buckets into years', async () => {
    const fetchImpl = async () => jsonResponse({ results: [{ time: '20200102', count: 3 }, { time: '20200510', count: 2 }, { time: '20210101', count: 4 }] });
    assert.deepEqual(await fetchYearCounts({ fetchImpl, wait: noWait }), { 2020: 5, 2021: 4 });
  });
});

describe('CDC NORS client', () => {
  test('URL filters to food outbreaks since a year', () => {
    const u = new URL(buildNorsUrl({ fromYear: 2015 }));
    assert.equal(u.searchParams.get('$where'), "primary_mode='Food' AND year >= 2015");
    assert.match(u.searchParams.get('$select'), /etiology/);
  });
  test('pages until a short page arrives', async () => {
    const rows = Array.from({ length: 5 }, (_, i) => ({ year: '2020', month: String(i + 1) }));
    const fetchImpl = async (url) => {
      const off = Number(new URL(url).searchParams.get('$offset'));
      return jsonResponse(rows.slice(off, off + 2));
    };
    assert.equal((await fetchNorsOutbreaks({ pageSize: 2, fetchImpl, wait: noWait })).length, 5);
  });
  test('rejects non-array responses', async () => {
    const fetchImpl = async () => jsonResponse({ error: true });
    await assert.rejects(fetchNorsOutbreaks({ fetchImpl, wait: noWait }), /not an array/);
  });
});

describe('FSIS helpers', () => {
  test('unwraps arrays and wrapped payloads', () => {
    assert.equal(unwrapFsisPayload([1, 2]).length, 2);
    assert.equal(unwrapFsisPayload({ data: [1] }).length, 1);
    assert.deepEqual(unwrapFsisPayload({}), []);
  });
  test('drops Spanish duplicates', () => {
    assert.equal(filterFsisRecalls([{ langcode: 'English' }, { langcode: 'Spanish' }]).length, 1);
  });
});

describe('browser store (snapshot + live refresh)', () => {
  const snapshotRecord = compactRecord(normalizeFdaRecord({ ...FDA_RAW, recall_number: 'OLD-1', report_date: '20261101' }));
  const snapshot = { meta: { sources: { FDA: { lastReportDate: '2026-11-01' } } }, records: [snapshotRecord] };
  const outbreaks = { records: [{ year: 2020, state: 'OH' }] };

  const makeFetch = (liveRows, { liveFails = false } = {}) => async (url) => {
    if (url.endsWith('recalls.json')) return jsonResponse(snapshot);
    if (url.endsWith('outbreaks.json')) return jsonResponse(outbreaks);
    if (liveFails) throw new TypeError('offline');
    return jsonResponse({ meta: { results: { total: liveRows.length } }, results: liveRows });
  };

  test('hydrates the snapshot and merges newly reported live records', async () => {
    const live = [{ ...FDA_RAW, recall_number: 'NEW-1', report_date: '20261115' }, { ...FDA_RAW, recall_number: 'OLD-1', report_date: '20261101' }];
    const updates = [];
    const s = await loadData({ fetchImpl: makeFetch(live), onUpdate: (st) => updates.push(st.records.length) });
    assert.equal(s.records.length, 2);
    assert.equal(s.liveAdded, 1);
    assert.equal(s.records[0].id, 'NEW-1'); // newest first
    assert.equal(s.records[1].firmKey, 'pharmatech'); // hydrated
    assert.equal(s.outbreaks.length, 1);
    assert.deepEqual(updates, [1, 2]);
  });
  test('a failed live refresh keeps the snapshot and reports the error', async () => {
    const s = await loadData({ fetchImpl: makeFetch([], { liveFails: true }) });
    assert.equal(s.records.length, 1);
    assert.match(s.liveError, /offline/);
  });
  test('live: false skips the network call', async () => {
    let liveCalled = false;
    const f = makeFetch([]);
    const s = await loadData({ live: false, fetchImpl: async (u) => { if (u.includes('api.fda.gov')) liveCalled = true; return f(u); } });
    assert.equal(liveCalled, false);
    assert.equal(s.records.length, 1);
  });
});
