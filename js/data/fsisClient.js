// USDA FSIS recall client (meat, poultry, egg products).
//
// FSIS's bot protection blocks scripted requests (HTTP 403 "Access Denied"),
// even with browser headers; this was checked on 2026-11-22. So the build
// script tries the API first and then falls back to a copy saved from a browser:
//   1. Open https://www.fsis.usda.gov/fsis/api/recall/v/1 in your browser
//   2. Save the page as  data/raw/fsis-recalls.json
//   3. Re-run `npm run build-data`
// If neither works, the dashboard just runs FDA-only. Nothing breaks.

import { getJson } from './http.js';

export const FSIS_ENDPOINT = 'https://www.fsis.usda.gov/fsis/api/recall/v/1';

/** Tries the live API. Resolves to the raw array, or null if blocked or unavailable. */
export async function tryFetchFsis(opts = {}) {
  try {
    const { body } = await getJson(FSIS_ENDPOINT, {
      retries: 0,
      timeoutMs: 20_000,
      headers: { 'User-Agent': 'Mozilla/5.0 (food-recall-dashboard student project)', Accept: 'application/json' },
      ...opts,
    });
    return Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
}

/** Accepts the raw saved-file JSON: either an array or an object wrapping one. */
export function unwrapFsisPayload(json) {
  if (Array.isArray(json)) return json;
  for (const key of ['data', 'results', 'items', 'recalls']) if (Array.isArray(json?.[key])) return json[key];
  return [];
}

/** Keeps actual recalls and drops entries that are clearly not ones (e.g. Spanish duplicates). */
export function filterFsisRecalls(rows) {
  return rows.filter((r) => {
    const lang = String(r.langcode ?? r.field_translation_language ?? 'en').toLowerCase();
    return !lang || lang.startsWith('en') || lang === 'english';
  });
}
