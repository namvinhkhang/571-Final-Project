#!/usr/bin/env node
// Builds the dashboard's data snapshot.
//
//   npm run build-data              download everything, normalize, write data/*.json
//   npm run build-data -- --offline re-normalize from data/raw/* without network calls
//   npm run build-data -- --skip-nors | --skip-fsis
//
// Optional env vars: FDA_API_KEY (raises openFDA's daily limit), SOCRATA_APP_TOKEN.

import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { fetchAllFda } from '../js/data/fdaClient.js';
import { fetchNorsOutbreaks } from '../js/data/norsClient.js';
import { tryFetchFsis, unwrapFsisPayload, filterFsisRecalls } from '../js/data/fsisClient.js';
import { normalizeFdaRecord, normalizeFsisRecord, normalizeNorsRecord, dedupeById, compactRecord } from '../js/data/normalize.js';
import { countBy } from '../js/data/aggregate.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = join(ROOT, 'data');
const RAW = join(DATA, 'raw');
const args = new Set(process.argv.slice(2));
const OFFLINE = args.has('--offline');

const exists = (p) => access(p).then(() => true, () => false);
const readJson = async (p) => JSON.parse(await readFile(p, 'utf8'));
const writeJson = (p, obj, pretty = false) => writeFile(p, JSON.stringify(obj, null, pretty ? 2 : 0));
const log = (...a) => console.log('[build-data]', ...a);

async function loadFda() {
  const cache = join(RAW, 'fda-enforcement.json');
  if (OFFLINE) {
    if (!(await exists(cache))) throw new Error('No cached FDA data — run without --offline first.');
    return readJson(cache);
  }
  log('Downloading openFDA food enforcement (split by report year)…');
  const res = await fetchAllFda({
    apiKey: process.env.FDA_API_KEY,
    onProgress: ({ year, fetched, total }) => process.stdout.write(`\r  ${year}: ${fetched}/${total}      `),
  });
  process.stdout.write('\n');
  await writeJson(cache, res);
  return res;
}

async function loadNors() {
  const cache = join(RAW, 'nors-food.json');
  if (args.has('--skip-nors')) return null;
  if (OFFLINE) return (await exists(cache)) ? readJson(cache) : null;
  log('Downloading CDC NORS foodborne outbreaks…');
  try {
    const rows = await fetchNorsOutbreaks({ appToken: process.env.SOCRATA_APP_TOKEN });
    await writeJson(cache, rows);
    return rows;
  } catch (err) {
    log(`  NORS unavailable (${err.message}) — continuing without outbreak layer.`);
    return (await exists(cache)) ? readJson(cache) : null;
  }
}

async function loadFsis() {
  const saved = join(RAW, 'fsis-recalls.json');
  if (args.has('--skip-fsis')) return null;
  if (!OFFLINE) {
    log('Trying USDA FSIS recall API…');
    const live = await tryFetchFsis();
    if (live) {
      await writeJson(saved, live);
      return live;
    }
    log('  FSIS blocked automated access (expected). Looking for a browser-saved copy…');
  }
  if (await exists(saved)) return unwrapFsisPayload(await readJson(saved));
  log('  No data/raw/fsis-recalls.json — skipping FSIS (see js/data/fsisClient.js for how to add it).');
  return null;
}

function qualityReport(label, records) {
  const share = (n) => `${((n / records.length) * 100).toFixed(1)}%`;
  const noStates = records.filter((r) => !r.states.length).length;
  const otherCause = records.filter((r) => r.cause === 'Other').length;
  const otherCat = records.filter((r) => r.category === 'Other').length;
  const noClass = records.filter((r) => !r.classification).length;
  log(`${label}: ${records.length} records | no states parsed ${share(noStates)} | cause=Other ${share(otherCause)} | category=Other ${share(otherCat)} | no class ${share(noClass)}`);
}

async function main() {
  await mkdir(RAW, { recursive: true });
  const started = Date.now();

  const fda = await loadFda();
  const fdaRecords = dedupeById(fda.records.map(normalizeFdaRecord));
  if (fda.expected && fda.records.length !== fda.expected) {
    log(`WARNING: openFDA reported ${fda.expected} records but ${fda.records.length} were downloaded.`);
  }
  qualityReport('FDA', fdaRecords);

  const fsisRaw = await loadFsis();
  const fsisRecords = fsisRaw ? dedupeById(filterFsisRecalls(fsisRaw).map(normalizeFsisRecord)) : [];
  if (fsisRecords.length) qualityReport('FSIS', fsisRecords);

  const norsRaw = await loadNors();
  const outbreaks = norsRaw ? norsRaw.map(normalizeNorsRecord) : [];

  const records = [...fdaRecords, ...fsisRecords].sort((a, b) => (b.reportDate ?? '').localeCompare(a.reportDate ?? ''));
  const lastReportDate = fdaRecords.reduce((mx, r) => (r.reportDate > mx ? r.reportDate : mx), '');

  const meta = {
    generatedAt: new Date().toISOString(),
    sources: {
      FDA: { count: fdaRecords.length, lastUpdated: fda.lastUpdated, lastReportDate, url: 'https://open.fda.gov/apis/food/enforcement/' },
      FSIS: { count: fsisRecords.length, url: 'https://www.fsis.usda.gov/recalls' },
      NORS: { count: outbreaks.length, url: 'https://data.cdc.gov/Foodborne-Waterborne-and-Related-Diseases/NORS/5xkq-dg7x' },
    },
    topCauses: countBy(records, (r) => r.cause).slice(0, 12),
    topCategories: countBy(records, (r) => r.category).slice(0, 15),
  };

  await writeJson(join(DATA, 'recalls.json'), { meta, records: records.map(compactRecord) });
  await writeJson(join(DATA, 'outbreaks.json'), { generatedAt: meta.generatedAt, records: outbreaks });
  await writeJson(join(DATA, 'meta.json'), meta, true);

  log(`Wrote ${records.length} recalls and ${outbreaks.length} outbreaks in ${((Date.now() - started) / 1000).toFixed(1)}s.`);
  log('Top causes:', meta.topCauses.map((c) => `${c.key} ${c.count}`).join(', '));
  log('Top categories:', meta.topCategories.map((c) => `${c.key} ${c.count}`).join(', '));
}

main().catch((err) => {
  console.error('[build-data] FAILED:', err);
  process.exit(1);
});
