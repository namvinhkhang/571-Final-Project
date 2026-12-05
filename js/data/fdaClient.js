// openFDA food enforcement client.
// API limits: limit ≤ 1000 per request, skip ≤ 25000, 240 requests/min and
// 1,000 requests/day per IP without an API key. The full dataset (~30k records)
// is larger than the skip ceiling, so the download is split by report_date year;
// the biggest year holds about 3.2k records.

import { getJson, sleep } from './http.js';

export const FDA_ENDPOINT = 'https://api.fda.gov/food/enforcement.json';
export const FDA_PAGE_SIZE = 1000;
export const FDA_MAX_SKIP = 25_000;
export const FDA_FIRST_YEAR = 2012; // earliest report_date in the dataset

/**
 * Builds an openFDA URL. Built by hand rather than with URLSearchParams:
 * openFDA expects a literal "+" between range terms ("[a+TO+b]"),
 * and URLSearchParams would escape it as %2B.
 */
export function buildFdaUrl({ search, count, limit, skip, sort, apiKey } = {}) {
  const parts = [];
  if (apiKey) parts.push(`api_key=${encodeURIComponent(apiKey)}`);
  if (search) parts.push(`search=${encodeURI(search).replace(/%20/g, '+')}`);
  if (count) parts.push(`count=${encodeURIComponent(count)}`);
  if (sort) parts.push(`sort=${encodeURIComponent(sort)}`);
  if (limit != null) parts.push(`limit=${limit}`);
  if (skip) parts.push(`skip=${skip}`);
  return `${FDA_ENDPOINT}?${parts.join('&')}`;
}

/** report_date range clause. Dates are YYYYMMDD strings. */
export function dateRangeSearch(from, to, field = 'report_date') {
  return `${field}:[${from}+TO+${to}]`;
}

/** One openFDA request. A 404 means "no matches" and returns an empty page. */
export async function fdaRequest(params, opts = {}) {
  const { status, body } = await getJson(buildFdaUrl({ ...params, apiKey: opts.apiKey }), {
    ...opts,
    okStatuses: [404],
  });
  if (status === 404) return { total: 0, results: [], lastUpdated: null };
  return {
    total: body?.meta?.results?.total ?? (body?.results?.length || 0),
    results: body?.results ?? [],
    lastUpdated: body?.meta?.last_updated ?? null,
  };
}

/**
 * Fetches every record matching `search` by paging with skip.
 * Throws if the result set is larger than the skip ceiling (split the range instead).
 */
export async function fetchAllMatching(search, {
  pageSize = FDA_PAGE_SIZE, delayMs = 300, onPage, wait = sleep, ...opts
} = {}) {
  const first = await fdaRequest({ search, limit: pageSize, sort: 'report_date:asc' }, { wait, ...opts });
  const out = [...first.results];
  if (first.total > FDA_MAX_SKIP + pageSize) {
    throw new Error(`Query "${search}" matches ${first.total} records — split the date range.`);
  }
  onPage?.({ search, fetched: out.length, total: first.total });
  for (let skip = pageSize; skip < first.total; skip += pageSize) {
    if (delayMs) await wait(delayMs);
    const page = await fdaRequest({ search, limit: pageSize, skip, sort: 'report_date:asc' }, { wait, ...opts });
    out.push(...page.results);
    onPage?.({ search, fetched: out.length, total: first.total });
    if (!page.results.length) break;
  }
  return { results: out, total: first.total, lastUpdated: first.lastUpdated };
}

/** Number of records per report year (one cheap count request). */
export async function fetchYearCounts(opts = {}) {
  const { body } = await getJson(buildFdaUrl({ count: 'report_date', apiKey: opts.apiKey }), opts);
  const byYear = {};
  for (const { time, count } of body?.results ?? []) {
    const y = time.slice(0, 4);
    byYear[y] = (byYear[y] ?? 0) + count;
  }
  return byYear;
}

/**
 * Downloads the full dataset, one report year at a time.
 * @returns {Promise<{records: object[], expected: number, lastUpdated: string|null}>}
 */
export async function fetchAllFda({
  startYear = FDA_FIRST_YEAR,
  endYear = new Date().getUTCFullYear(),
  onProgress,
  ...opts
} = {}) {
  const records = [];
  let expected = 0;
  let lastUpdated = null;
  for (let year = startYear; year <= endYear; year++) {
    const search = dateRangeSearch(`${year}0101`, `${year}1231`);
    const res = await fetchAllMatching(search, {
      ...opts,
      onPage: (p) => onProgress?.({ year, ...p }),
    });
    records.push(...res.results);
    expected += res.total;
    lastUpdated = res.lastUpdated ?? lastUpdated;
  }
  return { records, expected, lastUpdated };
}

/** Records reported on or after a date (YYYYMMDD). Used by the browser for live refresh. */
export async function fetchFdaSince(fromYyyymmdd, opts = {}) {
  const to = new Date().toISOString().slice(0, 10).replaceAll('-', '');
  const res = await fetchAllMatching(dateRangeSearch(fromYyyymmdd, to), opts);
  return res.results;
}
