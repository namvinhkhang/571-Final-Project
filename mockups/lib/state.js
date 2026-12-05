// The one shared filter state every view reads and writes, plus the filtered view of the records.

import { applyFilters, byUnit, shiftDays } from '../../js/data/aggregate.js';

export const S = {
  records: [], outbreaks: [], meta: null, maxDate: '', liveAdded: 0, liveError: null,
  f: {
    text: '', states: [], categories: [], causes: [], firmKeys: [], months: [],
    classes: [1, 2, 3], openOnly: false, sources: ['FDA', 'FSIS'],
    range: '365', dateFrom: null, dateTo: null,
  },
  unit: 'event', mapMode: 'recalls', mapRate: false, firmSort: 'total', heatMode: 'category', listTab: 'all', listSort: 'date', incident: 0,
  preset: '',
  includeNationwide: true, // nationwide recalls reached every state, so they count in each one
  watch: new Set(JSON.parse(localStorage.getItem('rw.watch') ?? '[]')),
  acted: new Set(JSON.parse(localStorage.getItem('rw.acted') ?? '[]')),
  us: null,
  firmNames: new Map(),
};

export const persist = () => {
  localStorage.setItem('rw.watch', JSON.stringify([...S.watch]));
  localStorage.setItem('rw.acted', JSON.stringify([...S.acted]));
};

/** Resolved [from, to] for the current date range. */
export function dateWindow() {
  const { range, dateFrom, dateTo } = S.f;
  if (range === 'custom') return [dateFrom, dateTo];
  if (range === 'all') return [null, null];
  return [shiftDays(S.maxDate, -Number(range) + 1), S.maxDate];
}

/** Filter object for applyFilters, minus the dimensions a view owns. */
export function filtersFor(exclude = []) {
  const ex = new Set(exclude);
  const f = S.f;
  const [from, to] = dateWindow();
  return {
    text: f.text,
    states: ex.has('states') ? [] : f.states,
    categories: ex.has('categories') ? [] : f.categories,
    causes: ex.has('causes') ? [] : f.causes,
    firmKeys: ex.has('firmKeys') ? [] : f.firmKeys,
    months: ex.has('months') ? [] : f.months,
    classes: f.classes.length === 3 ? [] : f.classes,
    openOnly: f.openOnly,
    sources: f.sources.length === 2 ? [] : f.sources,
    dateFrom: ex.has('date') ? null : from,
    dateTo: ex.has('date') ? null : to,
    excludeNationwide: ex.has('nationwide') ? false : !S.includeNationwide,
  };
}

// Memoized: several views share the same filter combination, and grouping 30k rows into events isn't free.
const viewCache = new Map();

export function view(exclude = []) {
  const key = `${S.unit}|${JSON.stringify(filtersFor(exclude))}`;
  if (!viewCache.has(key)) {
    if (viewCache.size > 40) viewCache.clear();
    viewCache.set(key, byUnit(applyFilters(S.records, filtersFor(exclude)), S.unit));
  }
  return viewCache.get(key);
}

export function setFilter(patch) {
  Object.assign(S.f, patch);
  // Presets keep your states, so picking a state leaves the preset on; any other
  // hand-made change means the page no longer matches the preset.
  if (Object.keys(patch).some((k) => k !== 'states')) S.preset = '';
  render();
}

export const toggleIn = (arr, v) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

// The entry point registers the real redraw; views and controls call render() without importing it.
let renderAll = () => {};
export const setRenderer = (fn) => { renderAll = fn; };
export const render = () => renderAll();
