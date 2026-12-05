// CDC NORS (National Outbreak Reporting System) client — a Socrata dataset on data.cdc.gov.
// Foodborne outbreaks since 2012 are ~9k rows, which fits in a single request.
// No API key is needed; an optional Socrata app token raises the throttle limit.

import { getJson } from './http.js';

export const NORS_ENDPOINT = 'https://data.cdc.gov/resource/5xkq-dg7x.json';

export const NORS_FIELDS = [
  'year', 'month', 'state', 'primary_mode', 'etiology', 'etiology_status', 'setting',
  'illnesses', 'hospitalizations', 'deaths', 'food_vehicle', 'ifsac_category',
];

export function buildNorsUrl({ fromYear = 2012, limit = 50_000, offset = 0 } = {}) {
  const params = new URLSearchParams({
    $select: NORS_FIELDS.join(','),
    $where: `primary_mode='Food' AND year >= ${Number(fromYear)}`,
    $order: 'year,month',
    $limit: String(limit),
    $offset: String(offset),
  });
  return `${NORS_ENDPOINT}?${params}`;
}

/** Downloads every foodborne outbreak since `fromYear`, paging if needed. */
export async function fetchNorsOutbreaks({ fromYear = 2012, pageSize = 50_000, appToken, ...opts } = {}) {
  const headers = appToken ? { 'X-App-Token': appToken } : {};
  const rows = [];
  for (let offset = 0; ; offset += pageSize) {
    const { body } = await getJson(buildNorsUrl({ fromYear, limit: pageSize, offset }), { ...opts, headers });
    if (!Array.isArray(body)) throw new Error('Unexpected NORS response (not an array)');
    rows.push(...body);
    if (body.length < pageSize) break;
  }
  return rows;
}
