// Filtering and aggregation helpers that every dashboard view uses.
// Pure functions over unified recall records (see normalize.js). Dates are ISO
// strings, so plain string comparison sorts them correctly.

import { OPEN_STATUSES } from './normalize.js';

// ---------------------------------------------------------------- filtering

/**
 * Search text is compared in a normalized form: lowercase, no accents, no apostrophes,
 * other punctuation turned into spaces. So "Reser's" = "resers" and "C&S" = "C & S".
 */
export function normalizeSearch(s) {
  return String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/['’`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

const haystacks = new WeakMap();
function haystack(r) {
  let h = haystacks.get(r);
  if (!h) {
    const text = normalizeSearch([r.firm, r.product, r.reason, r.codeInfo, r.id, r.category, r.cause, r.allergens.join(' ')].join(' '));
    // `words` is padded with spaces for whole-word checks; `compact` has no spaces at all,
    // so a UPC typed as "859166002010" still finds "8 59166 00201 0".
    h = { words: ` ${text} `, compact: text.replace(/ /g, '') };
    haystacks.set(r, h);
  }
  return h;
}

/** Every word must appear; one-character words must be whole words (otherwise "s" matches everything). */
function matchesSearch(h, terms, compactQuery) {
  const allTerms = terms.every((t) => (t.length === 1 ? h.words.includes(` ${t} `) : h.words.includes(t)));
  return allTerms || (compactQuery.length >= 4 && h.compact.includes(compactQuery));
}

const asSet = (v) => (v == null ? null : v instanceof Set ? (v.size ? v : null) : v.length ? new Set(v) : null);

/**
 * The single shared filter used by every coordinated view.
 * Each criterion is optional; an empty array or set means "no restriction".
 * @param {object[]} records
 * @param {{text?:string, states?:string[], categories?:string[], classes?:number[],
 *   statuses?:string[], causes?:string[], allergens?:string[], sources?:string[],
 *   firmKeys?:string[], openOnly?:boolean, dateFrom?:string, dateTo?:string,
 *   dateField?:string, months?:number[], excludeNationwide?:boolean}} f
 */
export function applyFilters(records, f = {}) {
  const query = normalizeSearch(f.text);
  const terms = query.split(' ').filter(Boolean);
  const compactQuery = query.replace(/ /g, '');
  const states = asSet(f.states);
  const categories = asSet(f.categories);
  const classes = asSet(f.classes);
  const statuses = asSet(f.statuses);
  const causes = asSet(f.causes);
  const allergens = asSet(f.allergens);
  const sources = asSet(f.sources);
  const firmKeys = asSet(f.firmKeys);
  const months = asSet(f.months);
  const dateField = f.dateField ?? 'reportDate';

  return records.filter((r) => {
    if (sources && !sources.has(r.source)) return false;
    if (classes && !classes.has(r.classification)) return false;
    if (statuses && !statuses.has(r.status)) return false;
    if (f.openOnly && !OPEN_STATUSES.has(r.status)) return false;
    if (categories && !categories.has(r.category)) return false;
    if (causes && !causes.has(r.cause)) return false;
    if (firmKeys && !firmKeys.has(r.firmKey)) return false;
    if (allergens && !r.allergens.some((a) => allergens.has(a))) return false;
    if (states && !r.states.some((s) => states.has(s))) return false;
    if (f.excludeNationwide && r.nationwide) return false;
    const d = r[dateField];
    if ((f.dateFrom || f.dateTo || months) && !d) return false;
    if (f.dateFrom && d < f.dateFrom) return false;
    if (f.dateTo && d > f.dateTo) return false;
    if (months && !months.has(Number(d.slice(5, 7)))) return false;
    if (terms.length && !matchesSearch(haystack(r), terms, compactQuery)) return false;
    return true;
  });
}

// ---------------------------------------------------------------- events vs products

/**
 * Groups product rows into recall events (one event can recall many products).
 * An event takes its most severe class and the union of its states, and stays
 * open while any of its products is open.
 */
export function toEvents(records) {
  const map = new Map();
  for (const r of records) {
    let e = map.get(r.eventId);
    if (!e) {
      e = {
        ...r,
        id: r.eventId,
        products: [],
        states: new Set(),
        allergens: new Set(),
        ingredients: new Set(),
        causeCounts: {},
      };
      map.set(r.eventId, e);
    }
    e.products.push(r);
    r.states.forEach((s) => e.states.add(s));
    r.allergens.forEach((a) => e.allergens.add(a));
    r.ingredients.forEach((i) => e.ingredients.add(i));
    e.causeCounts[r.cause] = (e.causeCounts[r.cause] ?? 0) + 1;
    if (r.classification && (!e.classification || r.classification < e.classification)) e.classification = r.classification;
    if (OPEN_STATUSES.has(r.status)) e.status = r.status;
    if (r.initiationDate && (!e.initiationDate || r.initiationDate < e.initiationDate)) e.initiationDate = r.initiationDate;
    if (r.reportDate && (!e.reportDate || r.reportDate < e.reportDate)) e.reportDate = r.reportDate;
    e.nationwide ||= r.nationwide;
  }
  return [...map.values()].map((e) => ({
    ...e,
    states: [...e.states].sort(),
    allergens: [...e.allergens],
    ingredients: [...e.ingredients],
    cause: Object.entries(e.causeCounts).sort((a, b) => b[1] - a[1])[0][0],
    productCount: e.products.length,
  }));
}

/** unit: 'event' counts recall events; 'product' counts product rows. */
export function byUnit(records, unit = 'event') {
  return unit === 'event' ? toEvents(records) : records;
}

// ---------------------------------------------------------------- generic counts

/** Counts items by key. A keyFn may return an array (multi-valued attribute). Sorted descending. */
export function countBy(items, keyFn) {
  const counts = new Map();
  for (const it of items) {
    const k = keyFn(it);
    const keys = Array.isArray(k) ? k : [k];
    for (const key of keys) if (key != null && key !== '') counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count || String(a.key).localeCompare(String(b.key)));
}

/** Counts per class → { 1: n, 2: n, 3: n }. */
export function classBreakdown(items) {
  const out = { 1: 0, 2: 0, 3: 0 };
  for (const it of items) if (out[it.classification] != null) out[it.classification]++;
  return out;
}

// ---------------------------------------------------------------- map

/**
 * Recalls reaching each state. Nationwide recalls are counted separately by default
 * so they don't flood every state equally (the D1 design decision).
 */
export function countByState(items, { includeNationwide = false } = {}) {
  const counts = {};
  let nationwide = 0;
  for (const it of items) {
    if (it.nationwide) {
      nationwide++;
      if (!includeNationwide) continue;
    }
    for (const s of it.states) counts[s] = (counts[s] ?? 0) + 1;
  }
  return { counts, nationwide };
}

/** Recalling-firm locations (point layer on the map), aggregated per firm state. */
export function firmLocations(items) {
  return countBy(items.filter((it) => it.firmState), (it) => it.firmState);
}

// ---------------------------------------------------------------- time

const monthKey = (iso) => iso.slice(0, 7);

/** Every "YYYY-MM" from a to b inclusive. */
export function monthRange(fromIso, toIso) {
  const out = [];
  let [y, m] = fromIso.slice(0, 7).split('-').map(Number);
  const [ty, tm] = toIso.slice(0, 7).split('-').map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}

/**
 * Monthly counts split by class, zero-filled.
 * @returns {{month:string, total:number, 1:number, 2:number, 3:number}[]}
 */
export function monthlySeries(items, { dateField = 'reportDate', from, to } = {}) {
  const dated = items.filter((it) => it[dateField]);
  if (!dated.length) return [];
  const dates = dated.map((it) => it[dateField]).sort();
  const months = monthRange(from ?? dates[0], to ?? dates[dates.length - 1]);
  const rows = new Map(months.map((m) => [m, { month: m, total: 0, 1: 0, 2: 0, 3: 0 }]));
  for (const it of dated) {
    const row = rows.get(monthKey(it[dateField]));
    if (!row) continue;
    row.total++;
    if (row[it.classification] != null) row[it.classification]++;
  }
  return [...rows.values()];
}

/** ISO date shifted by a whole number of days. */
export function shiftDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Compares the window ending at `asOf` with an earlier window of the same length (T11: "are recalls
 * rising versus last year?"). Windows shorter than a year are compared with the same dates one year
 * earlier, because recalls are seasonal. Windows of a year or more are compared with the window just
 * before them; shifting only 365 days would overlap the current window.
 * `minDate` is the first date the data covers: if the earlier window starts before it, the counts
 * would be incomplete, so no change is reported.
 */
export function periodComparison(items, { asOf, days = 365, dateField = 'reportDate', minDate } = {}) {
  const end = asOf ?? items.reduce((mx, it) => (it[dateField] > mx ? it[dateField] : mx), '');
  const start = shiftDays(end, -days + 1);
  const lag = Math.max(365, days);
  const prevEnd = shiftDays(end, -lag);
  const prevStart = shiftDays(start, -lag);
  let current = 0;
  let previous = 0;
  for (const it of items) {
    const d = it[dateField];
    if (!d) continue;
    if (d >= start && d <= end) current++;
    else if (d >= prevStart && d <= prevEnd) previous++;
  }
  const covered = !minDate || prevStart >= minDate;
  return { current, previous, change: previous && covered ? (current - previous) / previous : null, start, end, prevStart, prevEnd };
}

// ---------------------------------------------------------------- matrices

/** Generic two-way count table → { rows, cols, cells: [{row, col, count}], max }. */
export function crossTab(items, rowFn, colFn, { rows, cols } = {}) {
  const cells = new Map();
  const rowTotals = new Map();
  const colTotals = new Map();
  for (const it of items) {
    const rs = [].concat(rowFn(it)).filter((v) => v != null);
    const cs = [].concat(colFn(it)).filter((v) => v != null);
    for (const r of rs) for (const c of cs) {
      const k = `${r}\u0000${c}`;
      cells.set(k, (cells.get(k) ?? 0) + 1);
      rowTotals.set(r, (rowTotals.get(r) ?? 0) + 1);
      colTotals.set(c, (colTotals.get(c) ?? 0) + 1);
    }
  }
  const order = (totals) => [...totals].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const R = rows ?? order(rowTotals);
  const C = cols ?? order(colTotals);
  const out = [];
  let max = 0;
  for (const r of R) for (const c of C) {
    const count = cells.get(`${r}\u0000${c}`) ?? 0;
    max = Math.max(max, count);
    out.push({ row: r, col: c, count });
  }
  return { rows: R, cols: C, cells: out, max };
}

/** Category × month-of-year (cyclic seasonality, T13). */
export function seasonality(items, { groupFn = (it) => it.category, dateField = 'reportDate' } = {}) {
  return crossTab(
    items.filter((it) => it[dateField]),
    groupFn,
    (it) => Number(it[dateField].slice(5, 7)),
    { cols: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
  );
}

// ---------------------------------------------------------------- firms

/**
 * Per-firm summary for the supplier-ranking view (T4, T5, T14).
 * Firm-name variants are merged through firmKey; the display name is the most common spelling.
 */
export function firmSummary(items, { limit = 15, sortBy = 'total' } = {}) {
  const firms = new Map();
  for (const it of items) {
    if (!it.firmKey) continue;
    let f = firms.get(it.firmKey);
    if (!f) {
      f = { firmKey: it.firmKey, names: {}, total: 0, byClass: { 1: 0, 2: 0, 3: 0 }, causes: {}, open: 0, lastDate: '', firmState: it.firmState };
      firms.set(it.firmKey, f);
    }
    f.names[it.firm] = (f.names[it.firm] ?? 0) + 1;
    f.total++;
    if (f.byClass[it.classification] != null) f.byClass[it.classification]++;
    f.causes[it.cause] = (f.causes[it.cause] ?? 0) + 1;
    if (OPEN_STATUSES.has(it.status)) f.open++;
    if ((it.reportDate ?? '') > f.lastDate) f.lastDate = it.reportDate;
  }
  const list = [...firms.values()].map((f) => ({
    firmKey: f.firmKey,
    firm: Object.entries(f.names).sort((a, b) => b[1] - a[1])[0][0],
    firmState: f.firmState,
    total: f.total,
    byClass: f.byClass,
    severityScore: f.byClass[1] * 3 + f.byClass[2] * 2 + f.byClass[3],
    topCause: Object.entries(f.causes).sort((a, b) => b[1] - a[1])[0][0],
    causes: f.causes,
    open: f.open,
    lastDate: f.lastDate,
  }));
  const key = sortBy === 'severity' ? 'severityScore' : 'total';
  const direction = sortBy === 'fewest' ? 1 : -1;
  list.sort((a, b) => direction * (a[key] - b[key]) || a.firm.localeCompare(b.firm));
  return limit ? list.slice(0, limit) : list;
}

// ---------------------------------------------------------------- KPIs

/** Headline numbers for the KPI strip. */
export function kpis(items, { asOf, weekDays = 7 } = {}) {
  const end = asOf ?? items.reduce((mx, it) => (it.reportDate > mx ? it.reportDate : mx), '');
  const weekStart = shiftDays(end, -weekDays + 1);
  const thisWeek = items.filter((it) => it.reportDate >= weekStart && it.reportDate <= end);
  const open = items.filter((it) => OPEN_STATUSES.has(it.status));
  const yoy = periodComparison(items, { asOf: end });
  const topCause = countBy(items, (it) => it.cause)[0] ?? null;
  return {
    total: items.length,
    open: open.length,
    openClass1: open.filter((it) => it.classification === 1).length,
    thisWeek: thisWeek.length,
    thisWeekClass1: thisWeek.filter((it) => it.classification === 1).length,
    yoy,
    topCause,
    asOf: end,
  };
}

// ---------------------------------------------------------------- inferred network (T7)

/**
 * Finds "incidents": windows where several different firms recalled for the same
 * cause with the same ingredient term. These seed the network view.
 * @returns {{ingredient, cause, from, to, firmCount, records}[]} sorted by firmCount
 */
export function findIngredientClusters(records, { windowDays = 60, minFirms = 3, limit = 25 } = {}) {
  const groups = new Map();
  for (const r of records) {
    if (!r.initiationDate && !r.reportDate) continue;
    for (const ing of r.ingredients) {
      const k = `${ing}\u0000${r.cause}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(r);
    }
  }
  const clusters = [];
  for (const [k, rs] of groups) {
    const [ingredient, cause] = k.split('\u0000');
    const date = (r) => r.initiationDate ?? r.reportDate;
    rs.sort((a, b) => date(a).localeCompare(date(b)));
    // Greedy sweep: grow a window from i while the dates stay within windowDays.
    let i = 0;
    while (i < rs.length) {
      const startDate = date(rs[i]);
      const endLimit = shiftDays(startDate, windowDays);
      let j = i;
      while (j < rs.length && date(rs[j]) <= endLimit) j++;
      const slice = rs.slice(i, j);
      const firmCount = new Set(slice.map((r) => r.firmKey)).size;
      if (firmCount >= minFirms) {
        clusters.push({ ingredient, cause, from: startDate, to: date(rs[j - 1]), firmCount, records: slice });
        i = j;
      } else i++;
    }
  }
  clusters.sort((a, b) => b.firmCount - a.firmCount || b.from.localeCompare(a.from));
  return clusters.slice(0, limit);
}

/**
 * Builds the node-link structure for one incident: an ingredient hub linked to every
 * firm that recalled it (approximate), plus firm→firm links where the reason text
 * names another recalling firm as the supplier (stronger evidence).
 * @returns {{nodes: object[], links: object[]}}
 */
export function buildIngredientNetwork(records, { ingredient, cause } = {}) {
  const hubId = `ingredient:${ingredient}`;
  const nodes = [{ id: hubId, type: 'ingredient', label: ingredient, cause }];
  const links = [];
  const firms = new Map();
  for (const r of records) {
    let f = firms.get(r.firmKey);
    if (!f) {
      f = { id: `firm:${r.firmKey}`, type: 'firm', label: r.firm, firmKey: r.firmKey, classification: r.classification, count: 0, records: [] };
      firms.set(r.firmKey, f);
    }
    f.count++;
    f.records.push(r);
    if (r.classification && r.classification < f.classification) f.classification = r.classification;
  }
  for (const f of firms.values()) {
    nodes.push(f);
    links.push({ source: hubId, target: f.id, kind: 'shared-ingredient', approximate: true });
  }
  for (const f of firms.values()) {
    for (const r of f.records) {
      if (!r.supplier) continue;
      const supplierKey = r.supplier.toLowerCase();
      for (const other of firms.values()) {
        if (other !== f && supplierKey.includes(other.firmKey) && other.firmKey.length > 3) {
          links.push({ source: other.id, target: f.id, kind: 'named-supplier', approximate: false });
        }
      }
    }
  }
  return { nodes, links };
}

// ---------------------------------------------------------------- CDC NORS outbreaks (context layer)

/** Outbreak totals per state, for the "illness context" map layer. */
export function outbreaksByState(outbreaks, { pathogen, yearFrom, yearTo } = {}) {
  const out = {};
  for (const o of outbreaks) {
    if (!o.state) continue;
    if (pathogen && o.pathogen !== pathogen) continue;
    if (yearFrom && o.year < yearFrom) continue;
    if (yearTo && o.year > yearTo) continue;
    const s = (out[o.state] ??= { outbreaks: 0, illnesses: 0, hospitalizations: 0, deaths: 0 });
    s.outbreaks++;
    s.illnesses += o.illnesses;
    s.hospitalizations += o.hospitalizations;
    s.deaths += o.deaths;
  }
  return out;
}

/** Outbreaks and illnesses per pathogen, in descending order. */
export function outbreaksByPathogen(outbreaks) {
  const m = new Map();
  for (const o of outbreaks) {
    const p = (m.get(o.pathogen) ?? { pathogen: o.pathogen, outbreaks: 0, illnesses: 0 });
    p.outbreaks++;
    p.illnesses += o.illnesses;
    m.set(o.pathogen, p);
  }
  return [...m.values()].sort((a, b) => b.illnesses - a.illnesses);
}
