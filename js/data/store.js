// Browser-side data loader for the hybrid approach:
//   1. load the prebuilt snapshot (data/recalls.json, data/outbreaks.json): fast, works offline
//   2. ask openFDA for anything reported since the snapshot's last report date (one or two calls)
// openFDA sends CORS headers, so this also works on GitHub Pages.

import { fetchFdaSince } from './fdaClient.js';
import { normalizeFdaRecord, dedupeById, toFdaDate, hydrateRecord } from './normalize.js';

/**
 * @param {{basePath?: string, live?: boolean, onUpdate?: (state) => void}} opts
 * @returns {Promise<{records: object[], outbreaks: object[], meta: object, liveAdded: number, liveError: string|null}>}
 */
export async function loadData({ basePath = 'data', live = true, onUpdate, fetchImpl = globalThis.fetch } = {}) {
  const [recallsRes, outbreaksRes] = await Promise.all([
    fetchImpl(`${basePath}/recalls.json`),
    fetchImpl(`${basePath}/outbreaks.json`).catch(() => null),
  ]);
  if (!recallsRes.ok) throw new Error(`Could not load ${basePath}/recalls.json — run "npm run build-data" first.`);
  const { meta, records: compact } = await recallsRes.json();
  const records = compact.map(hydrateRecord);
  const outbreaks = outbreaksRes?.ok ? (await outbreaksRes.json()).records : [];

  const state = { records, outbreaks, meta, liveAdded: 0, liveError: null };
  onUpdate?.(state);

  if (live && meta?.sources?.FDA?.lastReportDate) {
    try {
      const raw = await fetchFdaSince(toFdaDate(meta.sources.FDA.lastReportDate), { fetchImpl, retries: 1, delayMs: 0 });
      const fresh = raw.map(normalizeFdaRecord);
      const known = new Set(records.map((r) => r.id));
      state.liveAdded = fresh.filter((r) => !known.has(r.id)).length;
      state.records = dedupeById([...records, ...fresh]).sort((a, b) => (b.reportDate ?? '').localeCompare(a.reportDate ?? ''));
    } catch (err) {
      state.liveError = err.message;
    }
    onUpdate?.(state);
  }
  return state;
}
