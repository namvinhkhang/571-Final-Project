// Dashboard prototype: every view reads one shared filter state and writes back to it
// (linked filtering). Each view leaves out its own dimension, so a state map with
// "OH" selected still shows the other states (crossfilter-style).
/* global d3, topojson */

import { loadData } from '../js/data/store.js';
import {
  applyFilters, byUnit, countBy, countByState, monthlySeries, shiftDays, periodComparison,
  crossTab, seasonality, firmSummary, findIngredientClusters, buildIngredientNetwork,
  outbreaksByPathogen, monthRange,
} from '../js/data/aggregate.js';
import { OPEN_STATUSES } from '../js/data/normalize.js';
import { STATES, STATE_FIPS, CLASS_LABEL, REGIONS, NEIGHBORS, zipToState } from '../js/data/constants.js';
import { STATE_POPULATION } from '../js/data/population.js';
import { initLayout, toggleFilters, resetLayout, filtersInLayout, isDesktopLayout } from './layout.js';

// ---------------------------------------------------------------- constants
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const CLASS_COLOR = { 1: css('--class-1'), 2: css('--class-2'), 3: css('--class-3') };
const SEQ = ['--seq-100', '--seq-200', '--seq-300', '--seq-400', '--seq-500', '--seq-600', '--seq-700'].map(css);
const ORANGE = ['--ob-100', '--ob-200', '--ob-300', '--ob-400', '--ob-500', '--ob-600', '--ob-700'].map(css); // 2nd sequential context
const SERIES_1 = css('--seq-500');
const EMPTY_FILL = css('--chart-empty');
const INK = css('--chart-ink');
const DIM_FILL = css('--chart-dim');
const UNKNOWN_FILL = css('--chart-unknown');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const FIPS_TO_CODE = Object.fromEntries(Object.entries(STATE_FIPS).map(([c, f]) => [f, c]));
const fmt = d3.format(',');
const pct0 = d3.format('.0%');
// Rates per million are small numbers: keep one decimal below 100.
const fmtRate = (v) => (v < 100 ? d3.format(',.1f')(v) : d3.format(',.0f')(v));
const PATHOGEN_CAUSES = new Set(['Listeria', 'Salmonella', 'E. coli', 'Botulism']);
const SOURCE_LABEL = { FDA: 'FDA', FSIS: 'USDA' };

// ---------------------------------------------------------------- state
const S = {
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

const persist = () => {
  localStorage.setItem('rw.watch', JSON.stringify([...S.watch]));
  localStorage.setItem('rw.acted', JSON.stringify([...S.acted]));
};

/** Resolved [from, to] for the current date range. */
function dateWindow() {
  const { range, dateFrom, dateTo } = S.f;
  if (range === 'custom') return [dateFrom, dateTo];
  if (range === 'all') return [null, null];
  return [shiftDays(S.maxDate, -Number(range) + 1), S.maxDate];
}

/** Filter object for applyFilters, minus the dimensions a view owns. */
function filtersFor(exclude = []) {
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
function view(exclude = []) {
  const key = `${S.unit}|${JSON.stringify(filtersFor(exclude))}`;
  if (!viewCache.has(key)) {
    if (viewCache.size > 40) viewCache.clear();
    viewCache.set(key, byUnit(applyFilters(S.records, filtersFor(exclude)), S.unit));
  }
  return viewCache.get(key);
}

// ---------------------------------------------------------------- wording helpers
const unitWord = (n) => (S.unit === 'event' ? (n === 1 ? 'recall event' : 'recall events') : (n === 1 ? 'product' : 'products'));
// Shorter noun for headlines: "recalls" reads better than "recall events" in a sentence.
const unitShort = (n) => (S.unit === 'event' ? (n === 1 ? 'recall' : 'recalls') : (n === 1 ? 'recalled product' : 'recalled products'));
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const pctWord = (chg) => `${chg > 0 ? 'up' : 'down'} ${pct0(Math.abs(chg))}`;
const signedPct = (chg) => `${chg > 0 ? '+' : '−'}${pct0(Math.abs(chg))}`;
const andList = (xs) => (xs.length <= 2 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
/** "TYSON FOODS, INC." -> "Tyson Foods, Inc." (only for names typed in all caps). */
function niceName(s) {
  if (!s || s !== s.toUpperCase() || !/[A-Z]/.test(s)) return s;
  return s.toLowerCase().replace(/(^|[\s(/&-])([a-z])/g, (m, p, c) => p + c.toUpperCase())
    .replace(/\b(Llc|Usa|Us|Ltd)\b/g, (m) => m.toUpperCase());
}
function rangePhrase() {
  const [from, to] = dateWindow();
  if (S.f.range === 'all') return 'since 2012';
  if (S.f.range === 'custom') return `from ${from} to ${to}`;
  return { 30: 'in the last 30 days', 365: 'in the last 12 months', 1825: 'in the last five years' }[S.f.range];
}

/** A chart title that states what the chart shows right now; `fallback` is used when the data cannot support a claim. */
const setTitle = (id, text, fallback) => d3.select(id).text(text || fallback);
const ordinal = (n) => { const t = ['th', 'st', 'nd', 'rd']; const v = n % 100; return n + (t[(v - 20) % 10] || t[v] || t[0]); };
// Every record on file, for the "X of Y" count next to the filter sentence (cached per unit).
const totals = {};
const totalCount = () => (totals[S.unit] ??= byUnit(S.records, S.unit).length);

function setFilter(patch) {
  Object.assign(S.f, patch);
  // Presets keep your states, so picking a state leaves the preset on; any other
  // hand-made change means the page no longer matches the preset.
  if (Object.keys(patch).some((k) => k !== 'states')) S.preset = '';
  render();
}
const toggleIn = (arr, v) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

// ---------------------------------------------------------------- tooltip
const tip = d3.select('#tooltip');
// A pinned tooltip (touch taps, ⓘ clicks) stays put and takes clicks until the next tap elsewhere.
function showTip(event, html, { pinned = false } = {}) {
  if (tip.classed('pinned') && !pinned) return;
  tip.html(html).style('opacity', 1).classed('pinned', pinned);
  moveTip(event);
}
/** Show the tooltip under an element (keyboard focus, taps, ⓘ buttons). */
function showTipAt(el, html, opts) {
  const r = el.getBoundingClientRect();
  showTip({ clientX: r.left + Math.min(r.width / 2, 40), clientY: r.bottom - 6 }, html, opts);
}
function moveTip(event) {
  const node = tip.node();
  const w = node.offsetWidth;
  const h = node.offsetHeight;
  let x = event.clientX + 14;
  let y = event.clientY + 14;
  if (x + w > innerWidth - 8) x = event.clientX - w - 14;
  if (y + h > innerHeight - 8) y = event.clientY - h - 14;
  x = Math.max(8, Math.min(x, innerWidth - w - 8)); // keep it on screen on narrow phones
  y = Math.max(8, y);
  tip.style('left', `${x}px`).style('top', `${y}px`);
}
function hideTip(force = false) {
  if (tip.classed('pinned') && force !== true) return;
  tip.style('opacity', 0).classed('pinned', false);
}
// Labels and values are escaped here, so record text (firm names, products) can't inject HTML.
const ttRow = (label, value, color) => `<div class="tt-row"><span>${color ? `<i style="background:${color}"></i>` : ''}${escapeHtml(label)}</span><b>${escapeHtml(value)}</b></div>`;

function size(svgSel) {
  const r = svgSel.node().getBoundingClientRect();
  return { w: Math.max(200, r.width), h: Math.max(120, r.height) };
}
const trunc = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
/** Give an SVG label its full text as a native tooltip, for labels that trunc() shortened. */
const withTitle = (sel, full) => sel.each(function (d) { d3.select(this).selectAll('title').data([full(d)]).join('title').text((t) => t); });
/** The month (YYYY-MM) of the newest data when that month is not over yet, else null. */
function partialMonth() {
  const [y, m, d] = S.maxDate.split('-').map(Number);
  return d < new Date(Date.UTC(y, m, 0)).getUTCDate() ? S.maxDate.slice(0, 7) : null;
}
/** True when the panels fill the window (≥1000px); false for the stacked single-column layout. */
const isDashboardLayout = isDesktopLayout;

// ================================================================= views

// ---------------------------------------------------------------- headline numbers
function renderKpis(items) {
  const [from, to] = dateWindow();
  const end = to ?? S.maxDate;
  const undated = view(['date']);
  const open = items.filter((r) => OPEN_STATUSES.has(r.status));
  const openC1 = open.filter((r) => r.classification === 1).length;
  const weekStart = shiftDays(S.maxDate, -6);
  const week = undated.filter((r) => r.reportDate >= weekStart);
  const days = from ? Math.round((Date.parse(end) - Date.parse(from)) / 864e5) + 1 : 365;
  const yoy = periodComparison(undated, { asOf: end, days, minDate: S.minDate });
  const top = countBy(items, (r) => r.cause)[0];

  // The comparison window has the same length as the selected range; "since 2012" has nothing before it.
  const before = { 30: 'last year', 365: 'prior year', 1825: 'prior 5 yrs', custom: days < 365 ? 'last year' : 'prior period' }[S.f.range];
  const change = yoy.change == null || !before || S.f.openOnly
    ? { text: rangePhrase(), cls: '' }
    : { text: `${pct0(Math.abs(yoy.change))} vs ${before}`, dir: yoy.change > 0 ? 'up' : 'down', cls: yoy.change > 0 ? 'up' : 'down', title: `${fmt(yoy.previous)} in the comparison period (${before})` };

  // With the map on CDC data, the strip describes the same data; recall figures stay in the Records and timeline views.
  const metrics = S.mapMode === 'outbreaks' ? outbreakMetrics() : [
    { label: cap(unitShort(2)), value: fmt(items.length), sub: change.text, dir: change.dir, cls: change.cls, title: change.title },
    { label: 'Open Class I', value: fmt(openC1), sub: `of ${fmt(open.length)} open` },
    { label: 'Last 7 days', value: fmt(week.length), sub: `${fmt(week.filter((r) => r.classification === 1).length)} Class I` },
    { label: 'Top cause', value: top ? top.key : 'None', word: true, sub: top ? `${pct0(top.count / items.length)} of ${unitShort(2)}` : '' },
  ];
  d3.select('#kpis').html(metrics.map((d) => `<div class="metric"><dt>${escapeHtml(d.label)}</dt><dd>
    <span class="metric-value${d.word ? ' word' : ''}" title="${escapeHtml(d.value)}">${escapeHtml(d.value)}</span>
    <span class="metric-change ${d.cls ?? ''}"${d.title ? ` title="${escapeHtml(d.title)}"` : ''}>${d.dir ? `<i class="ico ico-s" style="--ico:var(--i-arrow-${d.dir})"></i>` : ''}${escapeHtml(d.sub)}</span></dd></div>`).join(''));
}

/** KPI cells for the CDC view: totals over the same years and states the map shows. */
function outbreakMetrics() {
  const ob = filteredOutbreaks();
  const { y0, y1 } = outbreakYears();
  const years = `${y0}–${y1}`;
  const topPathogen = outbreaksByPathogen(ob).find((d) => d.pathogen !== 'Unknown');
  return [
    { label: 'CDC illnesses', value: fmt(d3.sum(ob, (o) => o.illnesses)), sub: years },
    { label: 'Outbreaks', value: fmt(ob.length), sub: `${fmt(ob.filter((o) => o.multistate).length)} multistate` },
    { label: 'Hospitalized', value: fmt(d3.sum(ob, (o) => o.hospitalizations)), sub: `${fmt(d3.sum(ob, (o) => o.deaths))} deaths` },
    { label: 'Top pathogen', value: topPathogen ? topPathogen.pathogen : 'None', word: true, sub: topPathogen ? `${fmt(topPathogen.illnesses)} illnesses` : '' },
  ];
}

// ---------------------------------------------------------------- map (T2, T6, T8)
// Small Northeast states and DC are hard to hit on the map, so they also get labeled boxes beside it.
const SMALL_STATES = ['VT', 'NH', 'MA', 'RI', 'CT', 'NJ', 'DE', 'MD', 'DC'];
let mapZoom = null;
let mapSizeKey = '';
let tapPending = null; // touch: the state tapped once (tooltip showing); a second tap filters
let lastPointer = 'mouse';
let mapCtx = null; // what the current map render shows, for tooltips

/** Select a state. `only` (Shift-click / Shift+Enter) selects just this one. */
function pickState(code, only = false) {
  const alone = S.f.states.length === 1 && S.f.states[0] === code;
  setFilter({ states: only ? (alone ? [] : [code]) : toggleIn(S.f.states, code) });
}

/** Shared click handling for map shapes and small-state boxes: on touch, the first tap only shows details. */
function onStateClick(event, code) {
  if (lastPointer === 'touch' && tapPending !== code) {
    tapPending = code;
    showTip(event, stateTip(code, { touch: true }), { pinned: true });
    return;
  }
  tapPending = null;
  hideTip(true);
  pickState(code, event.shiftKey);
}

function stateStats(code) {
  const { items, statsCache } = mapCtx;
  if (statsCache.has(code)) return statsCache.get(code);
  const here = items.filter((r) => r.states.includes(code));
  const latest = d3.greatest(here, (r) => r.reportDate);
  const st = {
    total: here.length,
    c1: here.filter((r) => r.classification === 1).length,
    open: here.filter((r) => OPEN_STATUSES.has(r.status)).length,
    nationwide: here.filter((r) => r.nationwide).length,
    topCause: countBy(here, (r) => r.cause)[0]?.key,
    latest,
    firms: new Set(items.filter((r) => r.firmState === code).map((r) => r.firmKey)).size,
  };
  statsCache.set(code, st);
  return st;
}

function stateTip(code, { touch = false } = {}) {
  const selected = S.f.states.includes(code);
  const title = `<div class="tt-title">${escapeHtml(STATES[code])}</div>`;
  let body;
  if (S.mapMode === 'recalls') {
    const st = stateStats(code);
    body = ttRow(cap(unitShort(2)), fmt(st.total))
      + (st.nationwide ? `<div class="tt-sub">including ${fmt(st.nationwide)} shipped nationwide</div>` : '')
      + ttRow('Class I (most serious)', fmt(st.c1), CLASS_COLOR[1])
      + ttRow('Still open', fmt(st.open))
      + (st.topCause ? ttRow('Top cause', st.topCause) : '')
      + ttRow('Firms based here', fmt(st.firms))
      + (st.latest ? `<div class="tt-sub"><b>Latest:</b> ${st.latest.reportDate}, ${escapeHtml(trunc(st.latest.product || '(no description)', 70))}</div>` : '');
  } else {
    const n = mapCtx.counts ? (mapCtx.counts[code] ?? 0) : (mapCtx.values[code] ?? 0);
    const perMillion = STATE_POPULATION[code] ? (n / STATE_POPULATION[code]) * 1e6 : null;
    body = ttRow('Outbreak illnesses', fmt(n))
      + (perMillion != null ? ttRow('Per million residents', fmtRate(perMillion)) : '')
      + `<div class="tt-sub">${mapCtx.y0}–${mapCtx.y1}, single-state outbreaks</div>`;
  }
  const foot = touch
    ? `<button type="button" class="filled-button tt-btn" data-tt-state="${code}">${selected ? 'Remove state' : 'Filter to this state'}</button>`
    : `<div class="tt-note">${selected ? 'Click to remove' : 'Click to filter'}</div>`;
  return title + body + foot;
}

function renderMap() {
  const svg = d3.select('#map');
  if (!S.us) {
    svg.attr('height', 60).selectAll('text').data([0]).join('text').attr('x', 8).attr('y', 30).text('The state map could not be loaded.');
    return;
  }
  const box = svg.node().parentNode.getBoundingClientRect();
  const w = Math.max(200, box.width);
  const features = topojson.feature(S.us, S.us.objects.states).features.filter((f) => FIPS_TO_CODE[f.id]);
  const fc = { type: 'FeatureCollection', features };
  const projection = d3.geoAlbersUsa();
  const path = d3.geoPath(projection);
  let h;
  if (isDashboardLayout()) {
    // Full-viewport layout: the map panel has a fixed height, so fit (and center) the map inside it.
    h = Math.max(160, Math.floor(box.height));
    projection.fitExtent([[4, 4], [w - 4, h - 4]], fc);
  } else {
    // Stacked phone layout: fit the width, then size the SVG to the map itself (no empty bands).
    const maxH = Math.max(220, Math.min(460, innerHeight * 0.62));
    projection.fitWidth(w - 8, fc);
    let [[, y0], [, y1]] = path.bounds(fc);
    if (y1 - y0 > maxH - 8) {
      projection.fitExtent([[4, 4], [w - 4, maxH - 4]], fc);
      [[, y0], [, y1]] = path.bounds(fc);
    }
    const [tx, ty] = projection.translate();
    projection.translate([tx, ty - y0 + 4]);
    h = Math.ceil(y1 - y0 + 8);
  }
  svg.attr('height', h);

  const items = view(['states']);
  const { y0: oy0, y1: oy1 } = outbreakYears();
  let values;
  let counts = null; // raw illness counts when the map shows rates
  let vfmt = fmt;
  let ramp;
  let label;
  if (S.mapMode === 'recalls') {
    // Nationwide recalls list all 50 states + DC, so counting them per state matches what a click shows.
    const { counts, nationwide } = countByState(items, { includeNationwide: true });
    values = counts;
    ramp = SEQ;
    label = unitShort(2);
    let callout;
    if (S.includeNationwide) {
      callout = nationwide
        ? `<b>${fmt(nationwide)}</b> nationwide ${unitShort(nationwide)} count in every state.`
        : 'No nationwide recalls in this view.';
    } else {
      const hidden = countByState(view(['states', 'nationwide'])).nationwide;
      callout = `<b>${fmt(hidden)}</b> nationwide ${unitShort(hidden)} hidden. <button type="button" class="link-button" id="nw-show">Show</button>`;
    }
    d3.select('#nationwide-callout').style('display', null).html(callout);
    d3.select('#map-sub').text('Shading shows shipments, not illness risk.');
  } else {
    values = {};
    for (const o of filteredOutbreaks({ ignoreStates: true })) if (o.state) values[o.state] = (values[o.state] ?? 0) + o.illnesses;
    // Illness counts follow population, so offer a rate per million residents to show where people are hit hardest.
    if (S.mapRate) {
      counts = values;
      values = Object.fromEntries(Object.entries(counts).filter(([c]) => STATE_POPULATION[c]).map(([c, n]) => [c, (n / STATE_POPULATION[c]) * 1e6]));
      vfmt = fmtRate;
    }
    ramp = ORANGE;
    label = S.mapRate ? 'illnesses per million residents' : 'illnesses';
    d3.select('#nationwide-callout').style('display', 'none');
    d3.select('#map-sub').text(`Single-state CDC outbreaks, ${oy0}–${oy1}.`);
  }
  mapCtx = { items, values, counts, vfmt, y0: oy0, y1: oy1, statsCache: new Map() };
  d3.select('#map-rate').attr('hidden', S.mapMode === 'outbreaks' ? null : true);
  const ranked = Object.entries(values).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const noun = S.mapMode === 'recalls' ? unitShort(2) : S.mapRate ? 'outbreak illnesses per million residents' : 'outbreak illnesses';
  let mapTitle = null;
  if (ranked.length && S.f.states.length === 1) {
    const code = S.f.states[0];
    // Competition rank: tied states share a rank instead of depending on sort order.
    const rank = (values[code] ?? 0) > 0 ? 1 + ranked.filter(([, v]) => v > values[code]).length : 0;
    mapTitle = `${STATES[code]}: ${vfmt(values[code] ?? 0)} ${noun}${rank ? `, ${ordinal(rank)} of ${ranked.length} states` : ''}`;
  } else if (ranked.length && !S.f.states.length) {
    mapTitle = `${STATES[ranked[0][0]]} had the most ${noun} (${vfmt(ranked[0][1])}) ${S.mapMode === 'recalls' ? rangePhrase() : `${oy0}–${oy1}`}`;
  }
  setTitle('#map-title', mapTitle, S.mapMode === 'recalls' ? 'Recalls by state' : 'CDC illnesses by state');
  d3.select('#map-nationwide').property('checked', S.includeNationwide);
  d3.select('#dot-legend').style('display', S.mapMode === 'recalls' ? null : 'none');
  const sel = S.f.states;
  d3.select('#map-clear').attr('hidden', sel.length ? null : true)
    .text(`Clear ${sel.length <= 2 ? andList(sel.map((s) => STATES[s])) : `${sel.length} states`}`);

  // When nationwide recalls are counted every state shares a floor, so start the color ramp there to keep contrast.
  const all = features.map((f) => values[FIPS_TO_CODE[f.id]] ?? 0);
  const max = d3.max(all) || 1;
  const lo = S.mapMode === 'recalls' && S.includeNationwide ? Math.min(d3.min(all), max - 1) : 0;
  const color = d3.scaleQuantize([lo, max], ramp);
  const fillOf = (code) => { const v = values[code]; return v ? color(v) : EMPTY_FILL; };
  const darkFill = (code) => ramp.indexOf(fillOf(code)) >= 4;

  // zoom: Ctrl+wheel (also trackpad pinch) or two-finger pinch; one-finger drags still scroll the page at 1x.
  const layer = svg.selectAll('g.zoom-layer').data([0]).join('g').attr('class', 'zoom-layer');
  if (!mapZoom) {
    mapZoom = d3.zoom().scaleExtent([1, 8])
      .filter((e) => {
        if (e.type === 'wheel') return e.ctrlKey;
        if (e.type === 'touchstart') return e.touches.length > 1 || d3.zoomTransform(svg.node()).k > 1;
        return !e.ctrlKey && !e.button;
      })
      .on('zoom', (e) => {
        svg.select('g.zoom-layer').attr('transform', e.transform);
        d3.select('#zoom-reset').classed('hidden', e.transform.k === 1);
        svg.style('touch-action', e.transform.k > 1 ? 'none' : 'pan-x pan-y');
        if (e.sourceEvent) hideTip(true);
      });
    svg.call(mapZoom).on('dblclick.zoom', null).style('touch-action', 'pan-x pan-y');
  }
  mapZoom.extent([[0, 0], [w, h]]).translateExtent([[0, 0], [w, h]]);
  if (`${w}x${h}` !== mapSizeKey) { mapSizeKey = `${w}x${h}`; svg.call(mapZoom.transform, d3.zoomIdentity); }

  const paths = layer.selectAll('g.states').data([0]).join('g').attr('class', 'states')
    .selectAll('path').data(features, (f) => f.id).join('path')
    .attr('class', 'state')
    .attr('d', path)
    .attr('data-code', (f) => FIPS_TO_CODE[f.id])
    .attr('tabindex', 0)
    .attr('role', 'button')
    .attr('aria-label', (f) => { const c = FIPS_TO_CODE[f.id]; return `${STATES[c]}, ${vfmt(values[c] ?? 0)} ${label}`; })
    .attr('aria-pressed', (f) => S.f.states.includes(FIPS_TO_CODE[f.id]))
    .attr('fill', (f) => fillOf(FIPS_TO_CODE[f.id]))
    .classed('selected', (f) => S.f.states.includes(FIPS_TO_CODE[f.id]))
    .on('mousemove', (e, f) => showTip(e, stateTip(FIPS_TO_CODE[f.id])))
    .on('mouseleave', hideTip)
    .on('focus', function (e, f) { if (this.matches(':focus-visible')) showTipAt(this, stateTip(FIPS_TO_CODE[f.id])); })
    .on('blur', hideTip)
    .on('click', (e, f) => onStateClick(e, FIPS_TO_CODE[f.id]))
    .on('keydown', (e, f) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      const code = FIPS_TO_CODE[f.id];
      pickState(code, e.shiftKey);
      document.querySelector(`#map path[data-code="${code}"]`)?.focus(); // raise() moved it, so refocus
    });
  paths.filter('.selected').raise(); // thick outlines draw on top of neighbors
  svg.classed('has-selection', S.f.states.length > 0);

  // firm-location dots (point layer: where recalling firms are based)
  const firmsByState = d3.rollup(items.filter((r) => r.firmState), (v) => new Set(v.map((r) => r.firmKey)).size, (r) => r.firmState);
  const r = d3.scaleSqrt([0, d3.max(firmsByState.values()) || 1], [0, 11]);
  const centroids = features.map((f) => ({ code: FIPS_TO_CODE[f.id], c: path.centroid(f), n: firmsByState.get(FIPS_TO_CODE[f.id]) ?? 0 }))
    .filter((d) => d.n && Number.isFinite(d.c[0]));
  layer.selectAll('g.dots').data([0]).join('g').attr('class', 'dots')
    .style('display', S.mapMode === 'recalls' ? null : 'none')
    .selectAll('circle').data(centroids, (d) => d.code).join('circle')
    .attr('class', 'firm-dot').attr('cx', (d) => d.c[0]).attr('cy', (d) => d.c[1]).attr('r', (d) => Math.max(2, r(d.n)));

  // labeled boxes for small states
  d3.select('#small-states').classed('has-selection', S.f.states.length > 0)
    .selectAll('button').data(SMALL_STATES, (c) => c).join('button')
    .attr('type', 'button')
    .attr('data-code', (c) => c)
    .text((c) => c)
    .attr('aria-label', (c) => `${STATES[c]}, ${vfmt(values[c] ?? 0)} ${label}`)
    .attr('aria-pressed', (c) => S.f.states.includes(c))
    .classed('selected', (c) => S.f.states.includes(c))
    .style('background', fillOf)
    .style('color', (c) => (darkFill(c) ? '#fff' : INK))
    .on('mousemove', (e, c) => showTip(e, stateTip(c)))
    .on('mouseleave', hideTip)
    .on('focus', function (e, c) { if (this.matches(':focus-visible')) showTipAt(this, stateTip(c)); })
    .on('blur', hideTip)
    .on('click', (e, c) => {
      if (e.detail === 0) { pickState(c, e.shiftKey); return; } // keyboard activation: no tap-to-preview
      onStateClick(e, c);
    });

  const stops = ramp.map((c, i) => `${c} ${(i / (ramp.length - 1)) * 100}%`).join(',');
  d3.select('#map-legend').html(`<span class="ramp">${vfmt(lo)} <span class="ramp-bar" style="background:linear-gradient(90deg,${stops})"></span> ${vfmt(max)} ${label}</span>`);
}

// ---------------------------------------------------------------- monthly trend + prior-year line + brush (T4, T11)
let brushing = false;
function renderTrend() {
  const svg = d3.select('#trend');
  const { w, h } = size(svg);
  // The prior-year line is named in the HTML legend, so no right margin is needed for a direct label.
  const m = { t: 8, r: 6, b: 22, l: 34 };
  const items = view(['date']);
  const series = monthlySeries(items, { from: '2012-01-01', to: S.maxDate });
  const totals = new Map(series.map((d) => [d.month, d.total]));
  const prevOf = (mm) => totals.get(`${Number(mm.slice(0, 4)) - 1}${mm.slice(4)}`);
  const x = d3.scaleBand(series.map((d) => d.month), [m.l, w - m.r]).paddingInner(0.15);
  const y = d3.scaleLinear([0, d3.max(series, (d) => d.total) || 1], [h - m.b, m.t]).nice();
  const stack = d3.stack().keys([1, 2, 3])(series);
  const partial = partialMonth();

  const [from, to] = dateWindow();
  const end = to ?? S.maxDate;

  svg.selectAll('g.gridline').data([0]).join('g').attr('class', 'gridline axis')
    .attr('transform', `translate(${m.l},0)`)
    .call(d3.axisLeft(y).ticks(4).tickSize(-(w - m.l - m.r)).tickFormat(d3.format('~s')))
    .call((g) => g.selectAll('text').attr('x', -6));
  svg.selectAll('g.x').data([0]).join('g').attr('class', 'x axis').attr('transform', `translate(0,${h - m.b})`)
    .call(d3.axisBottom(x).tickValues(series.map((d) => d.month).filter((mm) => mm.endsWith('-01') && Number(mm.slice(0, 4)) % 2 === 0)).tickFormat((mm) => mm.slice(0, 4)).tickSizeOuter(0));

  svg.selectAll('g.layers').data([0]).join('g').attr('class', 'layers')
    .selectAll('g').data(stack).join('g').attr('fill', (s) => CLASS_COLOR[s.key])
    .selectAll('rect').data((s) => s).join('rect')
    .attr('x', (d) => x(d.data.month)).attr('width', x.bandwidth())
    .attr('y', (d) => y(d[1])).attr('height', (d) => Math.max(0, y(d[0]) - y(d[1])))
    // The newest month is still filling in: faded with a dashed edge, so a low bar is not read as a drop.
    .attr('fill-opacity', (d) => (d.data.month === partial ? 0.5 : 1))
    .style('stroke', (d) => (d.data.month === partial ? 'var(--chart-ink)' : null))
    .attr('stroke-dasharray', '2 2');
  d3.select('#partial-legend').attr('hidden', partial && series.some((d) => d.month === partial) ? null : true);

  const span = from ? Math.round((Date.parse(end) - Date.parse(from)) / 864e5) + 1 : 365;
  const cmp = periodComparison(items, { asOf: end, days: span, minDate: S.minDate });
  const prior = { 30: 'the same days last year', 365: 'the year before', 1825: 'the previous five years', custom: span < 365 ? 'the same dates last year' : 'the previous period' }[S.f.range];
  // Open status depends on age (older recalls have mostly closed), so a period comparison under "open only" would be an artifact.
  const trendTitle = S.f.openOnly ? `Open ${unitShort(2)} by month reported`
    : cmp.change != null && prior ? `${cap(unitShort(2))} are ${cmp.change > 0 ? 'up' : 'down'} ${pct0(Math.abs(cmp.change))} on ${prior}` : null;
  setTitle('#trend-title', trendTitle, `${cap(unitShort(2))} per month`);
  // prior-year line, drawn only across the selected window (last 12 months when "since 2012")
  const winFrom = (from ?? shiftDays(end, -364)).slice(0, 7);
  const winTo = end.slice(0, 7);
  const win = series.filter((d) => d.month >= winFrom && d.month <= winTo && prevOf(d.month) != null);
  const cx = (d) => x(d.month) + x.bandwidth() / 2;
  const line = d3.line().x(cx).y((d) => y(prevOf(d.month))).curve(d3.curveStep);
  svg.selectAll('path.prev-line').data([S.f.openOnly ? [] : win]).join('path').attr('class', 'prev-line').attr('d', (d) => (d.length ? line(d) : null));

  // brush = custom date range; its overlay also drives the tooltip
  const brush = d3.brushX().extent([[m.l, m.t], [w - m.r, h - m.b]])
    .on('end', (event) => {
      if (!event.sourceEvent || brushing) return;
      if (!event.selection) return;
      const [x0, x1] = event.selection;
      const months = x.domain().filter((mm) => x(mm) + x.bandwidth() >= x0 && x(mm) <= x1);
      if (!months.length) return;
      const lastM = months[months.length - 1];
      const endDay = new Date(Date.UTC(+lastM.slice(0, 4), +lastM.slice(5, 7), 0)).toISOString().slice(0, 10);
      d3.select('#f-range').property('value', 'custom');
      setFilter({ range: 'custom', dateFrom: `${months[0]}-01`, dateTo: endDay < S.maxDate ? endDay : S.maxDate });
    });
  const bg = svg.selectAll('g.brush').data([0]).join('g').attr('class', 'brush').call(brush);
  bg.on('dblclick', () => { d3.select('#f-range').property('value', '365'); setFilter({ range: '365' }); });
  bg.select('.overlay')
    .on('mousemove.tt', (e) => {
      if (!series.length) return;
      const [px] = d3.pointer(e);
      const i = Math.floor((px - m.l) / x.step());
      const d = series[Math.max(0, Math.min(series.length - 1, i))];
      const prev = prevOf(d.month);
      showTip(e, `<div class="tt-title">${MONTHS_FULL[+d.month.slice(5) - 1]} ${d.month.slice(0, 4)}</div>${ttRow('Class I', d[1], CLASS_COLOR[1])}${ttRow('Class II', d[2], CLASS_COLOR[2])}${ttRow('Class III', d[3], CLASS_COLOR[3])}${ttRow('Total', fmt(d.total))}${prev != null ? ttRow('A year earlier', fmt(prev)) : ''}${d.month === partialMonth() ? `<div class="tt-note">Partial month: reports through ${S.maxDate}</div>` : ''}`);
    })
    .on('mouseleave.tt', hideTip);
  // reflect the current window in the brush without triggering a filter change
  brushing = true;
  if (from) {
    const fx = x(from.slice(0, 7)) ?? m.l;
    const tx = (x(to.slice(0, 7)) ?? w - m.r) + x.bandwidth();
    bg.call(brush.move, [fx, tx]);
  } else bg.call(brush.move, null);
  brushing = false;
}

// ---------------------------------------------------------------- firms (T4, T5, T14)
function renderFirms() {
  const svg = d3.select('#firms');
  const { w, h } = size(svg);
  const ranked = firmSummary(view(['firmKeys']), { limit: 0, sortBy: S.firmSort });
  const firms = ranked.slice(0, 12);
  d3.select('#firms-note').text(ranked.length > firms.length ? `Showing the top ${firms.length} of ${fmt(ranked.length)} firms in this selection.` : '');
  firms.forEach((f) => S.firmNames.set(f.firmKey, f.firm));
  const lead = firms[0];
  setTitle('#firms-title', lead ? S.firmSort === 'severity' ? `${niceName(lead.firm)} ranks first on severity (${lead.byClass[1]} Class I, ${lead.byClass[2]} Class II)` : `${niceName(lead.firm)} has the most ${unitShort(2)} (${lead.total})` : null, 'Top firms');

  // The label column grows with the panel, so wide panels show more of each firm name.
  const m = { t: 4, r: 40, b: 20, l: Math.max(130, Math.min(220, Math.round(w * 0.38))) };
  const maxChars = Math.floor((m.l - 10) / 6.4);
  const y = d3.scaleBand(firms.map((f) => f.firmKey), [m.t, h - m.b]).padding(0.3);
  // No .nice(): the axis ends at the largest bar instead of a whole extra step past it.
  const max = d3.max(firms, (f) => f.total) || 1;
  const x = d3.scaleLinear([0, max], [m.l, w - m.r]);

  svg.selectAll('g.gridline').data([0]).join('g').attr('class', 'gridline axis').attr('transform', `translate(0,${h - m.b})`)
    .call(d3.axisBottom(x).ticks(Math.min(4, max)).tickSize(-(h - m.b - m.t)).tickFormat(d3.format('~s')));

  const rows = svg.selectAll('g.frow').data(firms, (f) => f.firmKey).join('g').attr('class', 'frow')
    .attr('transform', (f) => `translate(0,${y(f.firmKey)})`);
  rows.selectAll('text.row-label').data((f) => [f]).join('text').attr('class', 'row-label')
    .classed('selected', (f) => S.f.firmKeys.includes(f.firmKey))
    .attr('x', m.l - 8).attr('y', y.bandwidth() / 2).attr('dy', '0.35em').attr('text-anchor', 'end').text((f) => trunc(niceName(f.firm), maxChars));
  rows.selectAll('rect.seg').data((f) => {
    let x0 = 0;
    return [1, 2, 3].map((c) => { const d = { c, x0, v: f.byClass[c] }; x0 += f.byClass[c]; return d; });
  }).join('rect').attr('class', 'seg')
    .attr('x', (d) => x(d.x0) + (d.x0 ? 1 : 0)).attr('width', (d) => Math.max(0, x(d.x0 + d.v) - x(d.x0) - (d.x0 ? 1 : 0)))
    .attr('height', y.bandwidth()).attr('fill', (d) => CLASS_COLOR[d.c]);
  rows.selectAll('text.val').data((f) => [f]).join('text').attr('class', 'val')
    .attr('x', (f) => x(f.total) + 6).attr('y', y.bandwidth() / 2).attr('dy', '0.35em').text((f) => fmt(f.total));
  rows.selectAll('rect.bar-hit').data((f) => [f]).join('rect').attr('class', 'bar-hit')
    .attr('x', 0).attr('width', w).attr('y', -y.step() * y.padding() / 2).attr('height', y.step())
    .on('mousemove', (e, f) => showTip(e, `<div class="tt-title">${escapeHtml(niceName(f.firm))}</div>${ttRow('Class I', f.byClass[1], CLASS_COLOR[1])}${ttRow('Class II', f.byClass[2], CLASS_COLOR[2])}${ttRow('Class III', f.byClass[3], CLASS_COLOR[3])}${ttRow('Top cause', f.topCause)}${ttRow('Open now', f.open)}${ttRow('Last recall', f.lastDate)}`))
    .on('mouseleave', hideTip)
    .on('click', (e, f) => setFilter({ firmKeys: toggleIn(S.f.firmKeys, f.firmKey) }));
  svg.selectAll('text.empty').data(firms.length ? [] : [0]).join('text').attr('class', 'empty')
    .attr('x', w / 2).attr('y', h / 2).attr('text-anchor', 'middle').text('No matching firms');
}

// ---------------------------------------------------------------- heatmap: cause x category, or category x month (T5, T10, T13)
function heatmap(svgId, table, { rowFmt = (r) => r, colFmt = (c) => c, value = (c) => c.count, tipHtml, onClick, isSelected, legendId, legendLabel }) {
  const svg = d3.select(svgId);
  const { w, h } = size(svg);
  // Narrow columns get vertical labels so they don't pile into each other; wide ones slant at 35°.
  const vertical = (w - 136) / table.cols.length < 44;
  const m = vertical ? { t: 112, r: 8, b: 4, l: 136 } : { t: 92, r: 84, b: 4, l: 136 };
  const x = d3.scaleBand(table.cols, [m.l, w - m.r]).padding(0.06);
  const y = d3.scaleBand(table.rows, [m.t, h - m.b]).padding(0.08);
  const max = d3.max(table.cells, value) || 1;
  const color = d3.scaleQuantize([0, max], SEQ);

  svg.selectAll('text.col').data(table.cols, (c) => c).join('text').attr('class', 'col row-label')
    .attr('transform', (c) => (vertical
      ? `translate(${x(c) + x.bandwidth() / 2 + 4},${m.t - 6}) rotate(-90)`
      : `translate(${x(c) + x.bandwidth() / 2 - 4},${m.t - 8}) rotate(-35)`))
    .text((c) => trunc(String(colFmt(c)), vertical ? 17 : 22))
    .call(withTitle, (c) => String(colFmt(c)));
  svg.selectAll('text.row').data(table.rows, (r) => r).join('text').attr('class', 'row row-label')
    .attr('x', m.l - 8).attr('y', (r) => y(r) + y.bandwidth() / 2).attr('dy', '0.35em').attr('text-anchor', 'end')
    .text((r) => trunc(rowFmt(r), 20))
    .call(withTitle, (r) => rowFmt(r));
  svg.selectAll('rect.hm-cell').data(table.cells, (c) => `${c.row}|${c.col}`).join('rect').attr('class', 'hm-cell')
    .attr('x', (c) => x(c.col)).attr('y', (c) => y(c.row)).attr('width', x.bandwidth()).attr('height', y.bandwidth())
    .attr('fill', (c) => (c.count ? color(value(c)) : EMPTY_FILL))
    .classed('selected', isSelected)
    .on('mousemove', (e, c) => showTip(e, tipHtml(c)))
    .on('mouseleave', hideTip)
    .on('click', (e, c) => onClick(c));
  const stops = SEQ.map((c, i) => `${c} ${(i / (SEQ.length - 1)) * 100}%`).join(',');
  d3.select(legendId).html(`<span class="ramp">0 <span class="ramp-bar" style="background:linear-gradient(90deg,${stops})"></span> ${legendLabel(max)}</span>`);
}

function renderHeat() {
  if (S.heatMode === 'month') renderSeason();
  else renderCauses();
}

function renderCauses() {
  const items = view(['causes', 'categories']);
  const rows = countBy(items, (r) => r.category).filter((c) => c.key !== 'Other').slice(0, 10).map((c) => c.key);
  const cols = countBy(items, (r) => r.cause).filter((c) => c.key !== 'Other').slice(0, 8).map((c) => c.key);
  const table = crossTab(items, (r) => r.category, (r) => r.cause, { rows, cols });
  d3.select('#causes-sub').text('');
  const top = d3.greatest(table.cells, (c) => c.count);
  setTitle('#causes-title', top?.count ? `Most common pairing: ${top.col} in ${top.row.toLowerCase()} (${fmt(top.count)})` : null, 'Causes by category');
  heatmap('#causes', table, {
    tipHtml: (c) => `<div class="tt-title">${escapeHtml(c.row)}</div>${ttRow(c.col, fmt(c.count))}`,
    onClick: (c) => {
      const same = S.f.categories.length === 1 && S.f.categories[0] === c.row && S.f.causes.length === 1 && S.f.causes[0] === c.col;
      setFilter(same ? { categories: [], causes: [] } : { categories: [c.row], causes: [c.col] });
    },
    isSelected: (c) => S.f.categories.includes(c.row) && S.f.causes.includes(c.col),
    legendId: '#causes-legend',
    legendLabel: (max) => `${fmt(max)} ${unitShort(2)}`,
  });
}

function renderSeason() {
  // All years, so the date filter is excluded to match the footnote.
  const items = view(['months', 'categories', 'date']);
  const rows = countBy(items, (r) => r.category).filter((c) => c.key !== 'Other').slice(0, 9).map((c) => c.key);
  const table = seasonality(items.filter((r) => rows.includes(r.category)));
  table.rows = rows;
  const rowTotal = d3.rollup(table.cells, (v) => d3.sum(v, (c) => c.count), (c) => c.row);
  table.cells = table.cells.filter((c) => rows.includes(c.row)).map((c) => ({ ...c, share: c.count / (rowTotal.get(c.row) || 1) }));
  const peak = d3.greatest(table.cells.filter((c) => c.count >= 5), (c) => c.share);
  setTitle('#causes-title', peak ? `${peak.row} peaks in ${MONTHS_FULL[peak.col - 1]} (${pct0(peak.share)} of its recalls)` : null, 'Seasonality by category');
  // This mode shows shares, not counts, so say so.
  d3.select('#causes-sub').text("Each row is one category's share of its recalls by month, all years combined.");
  heatmap('#causes', table, {
    colFmt: (c) => MONTHS[c - 1],
    value: (c) => c.share,
    tipHtml: (c) => `<div class="tt-title">${escapeHtml(c.row)}, ${MONTHS_FULL[c.col - 1]}</div>${ttRow(unitWord(c.count), fmt(c.count))}${ttRow('share of year', pct0(c.share))}`,
    onClick: (c) => {
      const same = S.f.months.length === 1 && S.f.months[0] === c.col && S.f.categories[0] === c.row;
      setFilter(same ? { months: [], categories: [] } : { months: [c.col], categories: [c.row] });
    },
    isSelected: (c) => S.f.months.includes(c.col) && S.f.categories.includes(c.row),
    legendId: '#causes-legend',
    legendLabel: (max) => `${pct0(max)} of a category's recalls`,
  });
}

// ---------------------------------------------------------------- change by category (T11)
function renderYoy() {
  const svg = d3.select('#yoy');
  const { w, h } = size(svg);
  const [, to] = dateWindow();
  const end = to ?? S.maxDate;
  const items = view(['date', 'categories']);
  const cats = countBy(items.filter((r) => r.reportDate > shiftDays(end, -365)), (r) => r.category).filter((c) => c.key !== 'Other').slice(0, 8).map((c) => c.key);
  const data = cats.map((cat) => ({ cat, ...periodComparison(items.filter((r) => r.category === cat), { asOf: end, days: 365, minDate: S.minDate }) }));
  // Rank only categories with enough recalls before: a jump from 2 to 4 is +100% but not a finding.
  const mover = S.f.openOnly ? null : d3.greatest(data.filter((d) => d.change != null && d.previous >= 20), (d) => Math.abs(d.change));
  setTitle('#yoy-title', mover ? `${mover.cat} ${mover.change > 0 ? 'rose' : 'fell'} the most (${signedPct(mover.change)})` : null, 'Change by category');
  const m = { t: 4, r: 52, b: 6, l: 118 };
  const y = d3.scaleBand(cats, [m.t, h - m.b]).padding(0.4);
  const x = d3.scaleLinear([0, d3.max(data, (d) => Math.max(d.current, d.previous)) || 1], [m.l, w - m.r]);

  const rows = svg.selectAll('g.yrow').data(data, (d) => d.cat).join('g').attr('class', 'yrow')
    .attr('transform', (d) => `translate(0,${y(d.cat)})`);
  rows.selectAll('text.row-label').data((d) => [d]).join('text').attr('class', 'row-label')
    .classed('selected', (d) => S.f.categories.includes(d.cat))
    .attr('x', m.l - 8).attr('y', y.bandwidth() / 2).attr('dy', '0.35em').attr('text-anchor', 'end').text((d) => trunc(d.cat, 17));
  rows.selectAll('rect.cur').data((d) => [d]).join('rect').attr('class', 'cur')
    .attr('x', m.l).attr('width', (d) => Math.max(0, x(d.current) - m.l)).attr('height', y.bandwidth()).attr('fill', SEQ[2]);
  rows.selectAll('line.prev').data((d) => (S.f.openOnly ? [] : [d])).join('line').attr('class', 'prev')
    .attr('x1', (d) => x(d.previous)).attr('x2', (d) => x(d.previous)).attr('y1', -3).attr('y2', y.bandwidth() + 3)
    .attr('stroke', INK).attr('stroke-width', 2.5);
  rows.selectAll('text.dlt').data((d) => [d]).join('text').attr('class', 'dlt')
    .attr('x', w - m.r + 6).attr('y', y.bandwidth() / 2).attr('dy', '0.35em')
    .attr('fill', (d) => (d.change == null ? css('--chart-axis') : d.change > 0 ? css('--chart-up') : css('--chart-down')))
    .style('font-weight', 500)
    .text((d) => (S.f.openOnly ? '' : d.change == null ? 'new' : signedPct(d.change)));
  rows.selectAll('rect.bar-hit').data((d) => [d]).join('rect').attr('class', 'bar-hit')
    .attr('x', 0).attr('width', w).attr('y', -6).attr('height', y.bandwidth() + 12)
    .on('mousemove', (e, d) => showTip(e, `<div class="tt-title">${escapeHtml(d.cat)}</div>${ttRow(`${d.start} to ${d.end}`, fmt(d.current))}${ttRow(`${d.prevStart} to ${d.prevEnd}`, fmt(d.previous))}`))
    .on('mouseleave', hideTip)
    .on('click', (e, d) => setFilter({ categories: toggleIn(S.f.categories, d.cat) }));
}

// ---------------------------------------------------------------- linked incidents (T7)
// An incident is every recall for one ingredient and cause within 60 days of the first. Time runs along x and each
// firm gets a row, so "who recalled it, and when" is read by position. Solid connectors are the documented links.
let clusters = [];
let clusterKey = '';
const MAX_INCIDENT_FIRMS = 16;
function renderNetwork() {
  const svg = d3.select('#network');
  const { w, h } = size(svg);
  const base = applyFilters(S.records, filtersFor(['date', 'firmKeys']));
  const key = JSON.stringify(filtersFor(['date', 'firmKeys']));
  if (key !== clusterKey) {
    clusters = findIngredientClusters(base, { windowDays: 60, minFirms: 3, limit: 15 });
    clusterKey = key;
    S.incident = 0;
  }
  const select = d3.select('#incident');
  select.selectAll('option').data(clusters).join('option')
    .attr('value', (d, i) => i)
    .text((c) => `${cap(c.ingredient)}, ${c.cause} (${MONTHS[+c.from.slice(5, 7) - 1]} ${c.from.slice(0, 4)}, ${c.firmCount} firms)`);
  select.property('value', S.incident);
  svg.selectAll('*').remove();
  const c = clusters[S.incident];
  if (!c) {
    setTitle('#network-title', null, 'Linked incidents');
    d3.select('#network-note').text('');
    svg.append('text').attr('class', 'empty').attr('x', w / 2).attr('y', h / 2).attr('text-anchor', 'middle').text('No incidents match these filters');
    return;
  }
  setTitle('#network-title', `${c.firmCount} firms recalled ${c.ingredient} (${c.cause}) within 60 days`, 'Linked incidents');

  // Keep the firms with the most recalled products so the rows stay readable.
  const when = (r) => r.initiationDate ?? r.reportDate;
  const byFirm = d3.rollup(c.records, (v) => v.length, (r) => r.firmKey);
  const keep = new Set([...byFirm].sort((a, b) => b[1] - a[1]).slice(0, MAX_INCIDENT_FIRMS).map(([k]) => k));
  const recs = c.records.filter((r) => keep.has(r.firmKey));
  d3.select('#network-note').text(byFirm.size > MAX_INCIDENT_FIRMS ? `Showing the ${MAX_INCIDENT_FIRMS} of ${byFirm.size} firms with the most products recalled.` : '');

  // One row per firm, ordered by its first recall.
  const firms = [...d3.group(recs, (r) => r.firmKey)]
    .map(([firmKey, rs]) => ({ firmKey, firm: rs[0].firm, first: d3.min(rs, when), last: d3.max(rs, when),
      days: [...d3.rollup(rs, (v) => ({ n: v.length, cls: d3.min(v, (r) => r.classification ?? 4) }), when)].map(([date, v]) => ({ date, ...v })) }))
    .sort((a, b) => a.first.localeCompare(b.first) || a.firm.localeCompare(b.firm));
  const parse = d3.utcParse('%Y-%m-%d');
  const m = { t: 6, r: 16, b: 26, l: Math.max(120, Math.min(190, Math.round(w * 0.36))) };
  const step = Math.min(34, (h - m.t - m.b) / firms.length);
  const bodyH = step * firms.length;
  const x = d3.scaleUtc([parse(c.from), parse(shiftDays(c.from, 60))], [m.l, w - m.r]);
  const rowY = new Map(firms.map((f, i) => [f.firmKey, m.t + (i + 0.5) * step]));
  const maxN = d3.max(firms, (f) => d3.max(f.days, (d) => d.n)) || 1;
  const r = d3.scaleSqrt([1, Math.max(2, maxN)], [4.5, 10]);

  // The shaded band is the 60-day window that defines the incident.
  svg.append('rect').attr('class', 'inc-window').attr('x', m.l).attr('y', m.t).attr('width', w - m.r - m.l).attr('height', bodyH);
  svg.append('g').attr('class', 'x axis').attr('transform', `translate(0,${m.t + bodyH})`)
    .call(d3.axisBottom(x).tickValues(d3.range(0, 61, 15).map((d) => parse(shiftDays(c.from, d)))).tickFormat(d3.utcFormat('%b %-d')).tickSizeOuter(0));

  const rows = svg.append('g').selectAll('g').data(firms, (f) => f.firmKey).join('g').attr('class', 'inc-row');
  rows.append('line').attr('class', 'inc-span').attr('y1', (f) => rowY.get(f.firmKey)).attr('y2', (f) => rowY.get(f.firmKey))
    .attr('x1', (f) => x(parse(f.first))).attr('x2', (f) => x(parse(f.last)));

  // Documented links: the recall notice names the other firm as the supplier.
  const net = buildIngredientNetwork(recs, { ingredient: c.ingredient, cause: c.cause });
  const first = new Map(firms.map((f) => [`firm:${f.firmKey}`, f]));
  svg.append('g').selectAll('line').data(net.links.filter((l) => l.kind === 'named-supplier')).join('line').attr('class', 'inc-link')
    .attr('x1', (l) => x(parse(first.get(l.target).first))).attr('x2', (l) => x(parse(first.get(l.target).first)))
    .attr('y1', (l) => rowY.get(first.get(l.source).firmKey)).attr('y2', (l) => rowY.get(first.get(l.target).firmKey));

  rows.selectAll('circle').data((f) => f.days.map((d) => ({ ...d, f }))).join('circle').attr('class', 'inc-dot')
    .attr('cx', (d) => x(parse(d.date))).attr('cy', (d) => rowY.get(d.f.firmKey)).attr('r', (d) => r(d.n))
    .attr('fill', (d) => CLASS_COLOR[d.cls] ?? UNKNOWN_FILL)
    .on('mousemove', (e, d) => showTip(e, `<div class="tt-title">${escapeHtml(niceName(d.f.firm))}</div>${ttRow('Date', d.date)}${ttRow('Products recalled', d.n)}${ttRow('Most serious', CLASS_LABEL[d.cls] ?? 'unknown')}<div class="tt-note">Click to filter</div>`))
    .on('mouseleave', hideTip)
    .on('click', (e, d) => setFilter({ firmKeys: toggleIn(S.f.firmKeys, d.f.firmKey) }));
  const maxChars = Math.floor((m.l - 10) / 6.4);
  rows.append('text').attr('class', 'row-label').classed('selected', (f) => S.f.firmKeys.includes(f.firmKey))
    .attr('x', m.l - 8).attr('y', (f) => rowY.get(f.firmKey)).attr('dy', '0.35em').attr('text-anchor', 'end').text((f) => trunc(niceName(f.firm), maxChars))
    .call(withTitle, (f) => niceName(f.firm))
    .style('cursor', 'pointer').on('click', (e, f) => setFilter({ firmKeys: toggleIn(S.f.firmKeys, f.firmKey) }));
}

// ---------------------------------------------------------------- CDC outbreaks (context)
/** CDC NORS lags 2–3 years. If the date window is newer than the data, use the latest 5 published years. */
function outbreakYears() {
  const [from, to] = dateWindow();
  const last = d3.max(S.outbreaks, (o) => o.year) ?? 0;
  let y0 = from ? +from.slice(0, 4) : 2012;
  let y1 = to ? Math.min(+to.slice(0, 4), last) : last;
  const fallback = last > 0 && y0 > last; // no CDC rows at all: keep the window as is rather than showing "-4–0"
  if (fallback) { y0 = last - 4; y1 = last; }
  return { y0, y1, fallback };
}

function filteredOutbreaks({ ignoreStates = false } = {}) {
  const { y0, y1 } = outbreakYears();
  const states = ignoreStates ? null : new Set(S.f.states);
  return S.outbreaks.filter((o) => o.year >= y0 && o.year <= y1 && (!states?.size || states.has(o.state)));
}

function renderOutbreaks() {
  const svg = d3.select('#outbreaks');
  const { w, h } = size(svg);
  svg.selectAll('*').remove();
  const ob = filteredOutbreaks();
  const { y0, y1, fallback } = outbreakYears();
  // The year span sits under the title so nobody compares CDC years with a different recall window by accident.
  d3.select('#outbreak-years').text(`${y0}–${y1}${fallback ? ' (latest CDC data)' : ''}. Not linked to these recalls.`);
  const data = outbreaksByPathogen(ob).filter((d) => d.pathogen !== 'Unknown').slice(0, 8);
  setTitle('#outbreaks-title', data[0] ? `${data[0].pathogen} caused the most illnesses (${fmt(data[0].illnesses)})` : null, 'CDC outbreak illnesses');
  if (!data.length) {
    svg.append('text').attr('class', 'empty').attr('x', w / 2).attr('y', h / 2).attr('text-anchor', 'middle').text('No outbreak data for this selection');
    return;
  }
  const m = { t: 4, r: 46, b: 6, l: 128 };
  const y = d3.scaleBand(data.map((d) => d.pathogen), [m.t, h - m.b]).padding(0.35);
  const x = d3.scaleLinear([0, d3.max(data, (d) => d.illnesses)], [m.l, w - m.r]);
  const focus = S.f.causes.find((c) => PATHOGEN_CAUSES.has(c));
  const rows = svg.selectAll('g').data(data).join('g').attr('class', 'orow').attr('transform', (d) => `translate(0,${y(d.pathogen)})`);
  rows.append('text').attr('class', 'row-label').attr('x', m.l - 8).attr('y', y.bandwidth() / 2).attr('dy', '0.35em').attr('text-anchor', 'end').text((d) => trunc(d.pathogen, 18));
  rows.append('rect').attr('x', m.l).attr('width', (d) => x(d.illnesses) - m.l).attr('height', y.bandwidth())
    .attr('fill', (d) => (!focus || d.pathogen === focus ? SERIES_1 : DIM_FILL));
  rows.append('text').attr('x', (d) => x(d.illnesses) + 6).attr('y', y.bandwidth() / 2).attr('dy', '0.35em').text((d) => fmt(d.illnesses));
  rows.append('rect').attr('class', 'bar-hit').attr('width', w).attr('height', y.step()).attr('y', -y.step() * 0.15)
    .on('mousemove', (e, d) => showTip(e, `<div class="tt-title">${escapeHtml(d.pathogen)}</div>${ttRow('illnesses', fmt(d.illnesses))}${ttRow('outbreaks', fmt(d.outbreaks))}`))
    .on('mouseleave', hideTip);
}

// ---------------------------------------------------------------- recall list (T1, T3, T9, T12)
function statesSummary(r) {
  if (r.nationwide) return 'nationwide';
  if (!r.states.length) return '';
  return r.states.length > 3 ? `${r.states.slice(0, 3).join(', ')} and ${r.states.length - 3} more` : r.states.join(', ');
}
/** List-row HTML. "and N more" is hoverable/tappable and reveals every state. */
function shippedPhrase(r) {
  if (r.nationwide) return 'Shipped nationwide';
  if (!r.states.length) return 'Distribution not listed';
  if (r.states.length <= 3) return `Shipped to ${r.states.join(', ')}`;
  return `Shipped to ${r.states.slice(0, 3).join(', ')} <span class="more-states" tabindex="0" role="button" data-states="${r.states.join(',')}">and ${r.states.length - 3} more</span>`;
}
const statesListTip = (codes) => `<div class="tt-title">Shipped to ${codes.length} states</div><div class="tt-text">${escapeHtml(codes.map((c) => STATES[c] ?? c).join(', '))}</div>`;
const sevLabel = (c) => `<span class="sev ${c ? `c${c}` : 'cna'}">${c ? CLASS_LABEL[c] : 'Public alert'}</span>`;
const statusLabel = (r) => `<span class="status ${OPEN_STATUSES.has(r.status) ? 'open' : ''}">${escapeHtml(r.status ?? '')}</span>`;

const LIST_LIMIT = 150;
function renderList() {
  const rows = applyFilters(S.records, filtersFor());
  let list = S.listTab === 'watch' ? S.records.filter((r) => S.watch.has(r.id))
    : S.listTab === 'open' ? rows.filter((r) => OPEN_STATUSES.has(r.status)) : rows;
  if (S.listSort === 'severity') list = [...list].sort((a, b) => (a.classification ?? 9) - (b.classification ?? 9) || b.reportDate.localeCompare(a.reportDate));
  const shown = list.slice(0, LIST_LIMIT);
  // Same unit as the headline numbers and map; in event mode also say how many product rows that is.
  const nEvents = new Set(list.map((r) => r.eventId)).size;
  d3.select('#list-sub').text(S.unit === 'event'
    ? `${fmt(nEvents)} ${unitShort(nEvents)}, ${fmt(list.length)} ${list.length === 1 ? 'product' : 'products'}`
    : `${fmt(list.length)} ${unitShort(list.length)}`);
  const el = d3.select('#list');
  if (!shown.length) {
    el.html(S.listTab === 'watch'
      ? '<div class="list-empty">No saved recalls yet.</div>'
      : emptyListHtml());
    return;
  }
  el.html(shown.map((r) => `
    <div class="rrow${S.acted.has(r.id) ? ' done' : ''}" data-id="${r.id}" tabindex="0">
      <div class="top">${sevLabel(r.classification)} ${statusLabel(r)}
        <span class="actions">
          <button type="button" class="${S.watch.has(r.id) ? 'on' : ''}" data-act="watch">${S.watch.has(r.id) ? 'Saved' : 'Save'}</button>
          <button type="button" class="${S.acted.has(r.id) ? 'on' : ''}" data-act="acted" title="Mark that you've dealt with this recall">${S.acted.has(r.id) ? 'Done' : 'Mark done'}</button>
        </span>
        <span class="date">${r.reportDate}</span></div>
      <div class="title">${escapeHtml(r.product || '(no description)')}</div>
      <div class="meta"><b>${escapeHtml(niceName(r.firm))}</b>. ${escapeHtml(r.cause)}${r.allergens.length ? ` (${escapeHtml(r.allergens.join(', '))})` : ''}. ${shippedPhrase(r)}.</div>
    </div>`).join('')
    + (list.length > shown.length ? `<div class="list-more">Showing the first ${LIST_LIMIT} of ${fmt(list.length)}.</div>` : ''));
}

/** Empty result: say that filters or dates limit it, so nobody reads it as "nothing was recalled". */
function emptyListHtml() {
  const n = S.activeCount;
  const why = n
    ? `<b>No matching recalls</b> with ${n === 1 ? 'this filter' : `these ${n} filters`} ${escapeHtml(rangePhrase())}.`
    : `<b>No recalls</b> ${escapeHtml(rangePhrase())}.`;
  const actions = [
    S.f.range !== 'all' ? '<button type="button" class="outlined-button" data-empty="all-dates">Search all dates</button>' : '',
    n ? '<button type="button" class="outlined-button" data-empty="reset">Reset filters</button>' : '',
  ].join('');
  return `<div class="list-empty">${why}${actions ? `<div class="empty-actions">${actions}</div>` : ''}</div>`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// ---------------------------------------------------------------- detail drawer
function openDrawer(id) {
  const r = S.records.find((x) => x.id === id);
  if (!r) return;
  const sourceLink = r.source === 'FDA'
    ? `https://api.fda.gov/food/enforcement.json?search=recall_number:%22${encodeURIComponent(r.id)}%22`
    : r.url;
  const row = (k, v) => (v ? `<dt>${k}</dt><dd>${v}</dd>` : '');
  const parsed = statesSummary(r) || 'none found';
  d3.select('#drawer').html(`
    <div class="drawer-head">
      <button type="button" class="close link-button" id="drawer-close">Close</button>
      <div class="top">${sevLabel(r.classification)} ${statusLabel(r)}</div>
      <h2>${escapeHtml(r.product)}</h2>
      <div class="firm">${escapeHtml(niceName(r.firm))}${r.firmCity ? `, ${escapeHtml(niceName(r.firmCity))}, ${r.firmState}` : ''}</div>
      <div class="drawer-actions">
        <button type="button" class="${S.watch.has(r.id) ? 'outlined-button' : 'filled-button'}" data-act="watch" data-id="${r.id}">${S.watch.has(r.id) ? 'Saved' : 'Save'}</button>
        <button type="button" class="outlined-button" data-act="acted" data-id="${r.id}">${S.acted.has(r.id) ? 'Done' : 'Mark done'}</button>
        <button type="button" class="link-button" data-act="firm" data-id="${r.id}">All recalls by this firm</button>
      </div>
    </div>
    <div class="drawer-body"><dl>
      ${row('Recall number', r.id)}
      ${row('Source', r.source === 'FDA' ? 'FDA Enforcement Report' : `USDA FSIS ${r.recordType}`)}
      ${row('Reason', escapeHtml(r.reason))}
      ${row('Cause (grouped)', r.cause)}
      ${row('Allergens', r.allergens.join(', '))}
      ${row('Category (grouped)', r.category)}
      ${row('Distribution', `${escapeHtml(r.distribution)}<br/><span class="muted">States found: ${parsed}${r.international ? ', plus international' : ''}</span>`)}
      ${row('Lot codes', escapeHtml(r.codeInfo))}
      ${row('Quantity', escapeHtml(r.quantity))}
      ${row('Initiated', r.initiationDate)}
      ${row('Reported', r.reportDate)}
      ${row('Terminated', r.terminationDate ? `${r.terminationDate} (${r.durationDays} days)` : '')}
      ${row('Recall type', r.voluntary ? 'Voluntary' : 'Mandated')}
      ${sourceLink ? row('Source record', `<a href="${sourceLink}" target="_blank" rel="noopener">View</a>`) : ''}
    </dl></div>`);
  const wasOpen = d3.select('#drawer').classed('open');
  d3.select('#drawer').classed('open', true).attr('aria-hidden', false);
  d3.select('#drawer-backdrop').classed('open', true);
  if (!wasOpen) {
    drawerReturnFocus = document.activeElement;
    document.getElementById('drawer-close')?.focus({ preventScroll: true });
  }
}
let drawerReturnFocus = null;
function closeDrawer() {
  if (!d3.select('#drawer').classed('open')) return;
  d3.select('#drawer').classed('open', false).attr('aria-hidden', true);
  d3.select('#drawer-backdrop').classed('open', false);
  if (drawerReturnFocus?.isConnected) drawerReturnFocus.focus({ preventScroll: true });
  drawerReturnFocus = null;
}

function handleAction(act, id) {
  if (act === 'watch') S.watch.has(id) ? S.watch.delete(id) : S.watch.add(id);
  if (act === 'acted') S.acted.has(id) ? S.acted.delete(id) : S.acted.add(id);
  if (act === 'firm') {
    const r = S.records.find((x) => x.id === id);
    S.firmNames.set(r.firmKey, r.firm);
    closeDrawer();
    setFilter({ firmKeys: [r.firmKey] });
    return;
  }
  persist();
  renderList();
  if (d3.select('#drawer').classed('open')) openDrawer(id);
}

// ---------------------------------------------------------------- active filters, written as one sentence
function renderActiveFilters() {
  const f = S.f;
  const el = d3.select('#active-filters').html('');
  let removable = 0;
  const txt = (t) => el.append('span').text(t);
  const frag = (t, remove) => {
    removable++;
    el.append('button').attr('type', 'button').attr('class', 'filter-chip').attr('title', 'Remove').text(t).on('click', remove);
  };
  // a run of removable values joined like "Ohio, Texas or Utah"
  const fragList = (lead, values, label, remove) => {
    if (!values.length) return;
    txt(lead);
    values.forEach((v, i) => {
      if (i) txt(i === values.length - 1 ? ' or ' : ', ');
      frag(label(v), () => remove(v));
    });
  };

  txt('Showing ');
  if (f.openOnly) { frag('open', () => setFilter({ openOnly: false })); txt(' '); }
  if (f.classes.length < 3) { frag(andList(f.classes.map((c) => CLASS_LABEL[c])), () => setFilter({ classes: [1, 2, 3] })); txt(' '); }
  txt(unitShort(2));
  if (f.text) { txt(' matching '); frag(`“${f.text}”`, () => setFilter({ text: '' })); }
  fragList(' from ', f.firmKeys, (k) => niceName(S.firmNames.get(k) ?? k), (k) => setFilter({ firmKeys: f.firmKeys.filter((x) => x !== k) }));
  fragList(' in ', f.categories, (c) => c.toLowerCase(), (c) => setFilter({ categories: f.categories.filter((x) => x !== c) }));
  fragList(' caused by ', f.causes, (c) => c, (c) => setFilter({ causes: f.causes.filter((x) => x !== c) }));
  fragList(' reported in ', f.months, (mm) => MONTHS_FULL[mm - 1], (mm) => setFilter({ months: f.months.filter((x) => x !== mm) }));
  fragList(' shipped to ', f.states, (s) => STATES[s], (s) => setFilter({ states: f.states.filter((x) => x !== s) }));
  if (f.sources.length < 2) { txt(' from '); frag(`the ${f.sources.map((s) => SOURCE_LABEL[s]).join(', ')} only`, () => setFilter({ sources: ['FDA', 'FSIS'] })); }
  txt(' ');
  if (f.range === 'custom') frag(rangePhrase(), () => setFilter({ range: '365' }));
  else txt(rangePhrase());
  if (!S.includeNationwide) { txt(', '); frag('excluding nationwide', () => { S.includeNationwide = true; render(); }); }
  txt('.');
  el.append('span').attr('class', 'of-total').text(` ${fmt(view().length)} of ${fmt(totalCount())} on record.`);

  // Filter count, shown in the panel header and on the "Filters" button (narrow screens).
  S.activeCount = removable;
  d3.selectAll('#filter-count, #filter-count-btn, #filter-count-rail').attr('hidden', removable ? null : true).text(removable)
    .attr('aria-label', `${removable} active ${removable === 1 ? 'filter' : 'filters'}`);
  const pristine = !removable && !S.preset && S.unit === 'event' && S.f.range === '365' && S.mapMode === 'recalls' && !S.mapRate && S.listSort === 'date' && S.listTab === 'all' && S.firmSort === 'total';
  d3.select('#reset-all').property('disabled', pristine);
}

function resetFilters() {
  S.f = { ...S.f, text: '', states: [], categories: [], causes: [], firmKeys: [], months: [], classes: [1, 2, 3], openOnly: false, sources: ['FDA', 'FSIS'], range: '365' };
  S.preset = '';
  S.mapMode = 'recalls';
  S.mapRate = false;
  S.includeNationwide = true;
  // presets also change list and chart settings, so put those back too
  Object.assign(S, { listTab: 'all', listSort: 'date', firmSort: 'total', unit: 'event' });
  render();
}

// ---------------------------------------------------------------- controls
const radio = (name, value) => d3.selectAll(`input[name="${name}"]`).property('checked', function () { return this.value === value; });

function syncControls() {
  const search = document.getElementById('f-text');
  if (search.value.trim() !== S.f.text) search.value = S.f.text; // don't fight the user mid-typing
  renderStatePicker();
  renderRegionChips();
  d3.select('#f-category').property('value', S.f.categories.length === 1 ? S.f.categories[0] : '');
  d3.select('#f-cause').property('value', S.f.causes.length === 1 ? S.f.causes[0] : '');
  d3.select('#f-range').property('value', S.f.range);
  d3.select('#f-open').property('checked', S.f.openOnly);
  d3.selectAll('#presets button').attr('aria-pressed', function () { return String(this.dataset.preset === S.preset); });
  d3.selectAll('#f-classes input').property('checked', function () { return S.f.classes.includes(+this.value); });
  d3.selectAll('input[name="source"]').property('checked', function () { return S.f.sources.includes(this.value); });
  radio('unit', S.unit);
  radio('map-mode', S.mapMode);
  radio('map-rate', S.mapRate ? 'rate' : 'count');
  radio('firm-sort', S.firmSort);
  radio('heat-mode', S.heatMode);
  d3.selectAll('#list-tabs a').classed('on', function () { return this.dataset.tab === S.listTab; });
  d3.select('#list-sort').property('value', S.listSort);
}

// Each role starts the dashboard in a state that answers that role's first question.
// `brief` is shown in the strip under the title: the question, then who it is for and which tasks it covers.
const PRESETS = {
  consumer: {
    f: { range: '365' }, listSort: 'severity', listTab: 'all', focus: '#f-text', scroll: '#sec-list',
    brief: ['Is anything I might have bought recalled, and how serious is it?', 'For shoppers. Search a product, pick your state, open a record for lot codes.'],
  },
  grocery: {
    f: { range: '30', openOnly: true }, listSort: 'severity', listTab: 'open', scroll: '#sec-list',
    brief: ['Which recalls are still open and must come off my shelves this month?', 'For grocery stores. Open recalls from the last 30 days, most serious first.'],
  },
  restaurant: {
    f: { range: '365', openOnly: true, categories: ['Leafy greens', 'Produce', 'Dairy', 'Meat & poultry', 'Seafood'] }, listTab: 'open', scroll: '#sec-list',
    brief: ['Which open recalls affect the fresh food I buy?', 'For restaurants. Open recalls on produce, dairy, meat and seafood.'],
  },
  distributor: {
    f: { range: '1825' }, firmSort: 'severity', unit: 'event', scroll: '#sec-firms',
    brief: ['Which suppliers have the most serious recall history?', 'For suppliers. Five years of recalls, firms ranked by severity.'],
  },
  health: {
    f: { range: '1825' }, map: 'outbreaks', scroll: '#sec-causes',
    brief: ['Where do outbreak illnesses concentrate, and which recall causes match them?', 'For public health. CDC illnesses on the map, causes by category.'],
  },
};
const DEFAULT_BRIEF = ['Which recalled foods reached my state, how serious are they, and who is behind them?', 'Shoppers, grocery and restaurant staff, suppliers and public-health analysts. Start with a role on the left.'];

function renderBrief() {
  const [q, meta] = PRESETS[S.preset]?.brief ?? DEFAULT_BRIEF;
  d3.select('#brief-q').text(q);
  d3.select('#brief-meta').text(meta);
}

/** Bring a view into sight: switch the side panel to its tab, and on phones scroll to it. */
function reveal(sel) {
  const el = document.querySelector(sel);
  if (!el) return;
  showPane(el.id);
  if (!isDashboardLayout()) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/** Side panel: one view at a time, so every view fits on screen. */
function showPane(id) {
  document.querySelectorAll('#side-tabs [role="tab"]').forEach((t) => {
    const on = t.dataset.pane === id;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
  });
  document.querySelectorAll('.side-column .pane').forEach((p) => { p.hidden = p.id !== id; });
  if (id === 'sec-network') renderNetwork();
}

function wireTabs() {
  const tabs = [...document.querySelectorAll('#side-tabs [role="tab"]')];
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => showPane(tab.dataset.pane));
    // Arrow keys move between tabs (roving tabindex), as in the ARIA tabs pattern.
    tab.addEventListener('keydown', (e) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!step && e.key !== 'Home' && e.key !== 'End') return;
      e.preventDefault();
      const next = e.key === 'Home' ? tabs[0] : e.key === 'End' ? tabs[tabs.length - 1] : tabs[(i + step + tabs.length) % tabs.length];
      showPane(next.dataset.pane);
      next.focus();
    });
  });
}

function applyPreset(name) {
  const p = PRESETS[name];
  if (!p) { S.preset = ''; return; }
  const keepStates = S.f.states;
  S.f = { ...S.f, text: '', categories: [], causes: [], firmKeys: [], months: [], classes: [1, 2, 3], openOnly: false, sources: ['FDA', 'FSIS'], states: keepStates, ...p.f };
  S.preset = name;
  if (p.listSort) S.listSort = p.listSort;
  if (p.listTab) S.listTab = p.listTab;
  if (p.firmSort) S.firmSort = p.firmSort;
  if (p.unit) S.unit = p.unit;
  S.mapMode = p.map ?? 'recalls';
  render();
  reveal(p.scroll);
  if (p.focus) document.querySelector(p.focus).focus({ preventScroll: true });
}

// share: the whole view state lives in the URL hash
function encodeState() {
  const f = S.f;
  const q = new URLSearchParams();
  if (f.text) q.set('q', f.text);
  if (f.states.length) q.set('st', f.states.join(','));
  if (f.categories.length) q.set('cat', f.categories.join('|'));
  if (f.causes.length) q.set('cause', f.causes.join('|'));
  if (f.firmKeys.length) q.set('firm', f.firmKeys.join('|'));
  if (f.months.length) q.set('mo', f.months.join(','));
  if (f.classes.length < 3) q.set('cls', f.classes.join(','));
  if (f.openOnly) q.set('open', '1');
  if (f.sources.length < 2) q.set('src', f.sources.join(','));
  q.set('range', f.range);
  if (f.range === 'custom') { q.set('from', f.dateFrom); q.set('to', f.dateTo); }
  if (S.unit !== 'event') q.set('unit', S.unit);
  if (!S.includeNationwide) q.set('nw', '0');
  if (S.mapMode !== 'recalls') q.set('map', S.mapMode);
  if (S.mapRate) q.set('rate', '1');
  if (S.listTab !== 'all') q.set('tab', S.listTab);
  if (S.firmSort !== 'total') q.set('fsort', S.firmSort);
  return q.toString();
}
function decodeState() {
  const q = new URLSearchParams(location.hash.slice(1));
  if (![...q.keys()].length) return;
  const list = (k, sep) => (q.get(k) ? q.get(k).split(sep) : []);
  Object.assign(S.f, {
    text: q.get('q') ?? '', states: list('st', ',').filter((c) => STATES[c]), categories: list('cat', '|'), causes: list('cause', '|'),
    firmKeys: list('firm', '|'), months: list('mo', ',').map(Number), classes: q.get('cls') ? list('cls', ',').map(Number) : [1, 2, 3],
    openOnly: q.get('open') === '1', sources: q.get('src') ? list('src', ',') : ['FDA', 'FSIS'],
    range: ['30', '365', '1825', 'all', 'custom'].includes(q.get('range')) ? q.get('range') : '365', dateFrom: q.get('from'), dateTo: q.get('to'),
  });
  if (q.get('unit')) S.unit = q.get('unit');
  S.includeNationwide = q.get('nw') !== '0';
  if (q.get('map') === 'outbreaks') S.mapMode = 'outbreaks';
  S.mapRate = q.get('rate') === '1';
  if (['all', 'open'].includes(q.get('tab'))) S.listTab = q.get('tab');
  if (['total', 'severity'].includes(q.get('fsort'))) S.firmSort = q.get('fsort');
}

// ---------------------------------------------------------------- state picker (searchable multi-select), regions, ZIP
const MAX_CHIPS = 10;
function renderStatePicker() {
  const sel = S.f.states;
  const shown = sel.slice(0, MAX_CHIPS);
  const chips = d3.select('#state-chips').selectAll('button.chip').data(shown, (c) => c).join((enter) => {
    const b = enter.append('button').attr('type', 'button').attr('class', 'chip');
    b.append('span').attr('class', 'nm');
    b.append('span').attr('class', 'x ico').attr('aria-hidden', true).style('--ico', 'var(--i-x)');
    return b;
  });
  chips.attr('aria-label', (c) => `Remove ${STATES[c]}`).attr('title', (c) => `Remove ${STATES[c]}`)
    .on('click', (e, c) => { setFilter({ states: S.f.states.filter((x) => x !== c) }); document.getElementById('f-state-input').focus(); })
    .select('.nm').text((c) => (sel.length > 3 ? c : STATES[c]));
  const extra = sel.length - shown.length;
  d3.select('#state-chips').selectAll('button.chip-more').data(extra > 0 ? [extra] : []).join('button')
    .attr('type', 'button').attr('class', 'chip chip-more')
    .attr('title', 'Clear all states').text((n) => `+${n} more, clear all`)
    .on('click', () => setFilter({ states: [] }));
  d3.select('#f-state-input').attr('placeholder', sel.length ? 'Add a state' : 'State or ZIP code');
}

let suggestItems = [];
let suggestActive = 0;
function stateSuggestions(q) {
  q = q.trim().toLowerCase();
  // A ZIP code only tells us the state (records list states, not cities), so it becomes a state suggestion.
  if (/^\d{5}/.test(q)) {
    const code = zipToState(q);
    return code ? [{ kind: 'zip', key: code, label: `ZIP ${q.slice(0, 5)}: ${STATES[code]}`, note: 'whole state' }] : [];
  }
  if (/^\d+$/.test(q)) return [];
  const regions = Object.keys(REGIONS).filter((r) => q && r.toLowerCase().startsWith(q))
    .map((r) => ({ kind: 'region', key: r, label: `${r} (all ${REGIONS[r].length} states)` }));
  const avail = Object.keys(STATES).filter((c) => !S.f.states.includes(c));
  const score = (c) => {
    const name = STATES[c].toLowerCase();
    if (!q) return 0;
    if (c.toLowerCase() === q) return 0;
    if (name.startsWith(q)) return 1;
    if (name.split(/\s+/).some((wd) => wd.startsWith(q))) return 2;
    if (name.includes(q)) return 3;
    return null;
  };
  const states = avail.map((c) => ({ c, s: score(c) })).filter((d) => d.s != null)
    .sort((a, b) => a.s - b.s || STATES[a.c].localeCompare(STATES[b.c]))
    .map(({ c }) => ({ kind: 'state', key: c, label: STATES[c] }));
  return [...regions, ...states];
}
function renderSuggest(open) {
  const input = document.getElementById('f-state-input');
  const ul = d3.select('#state-suggest');
  if (!open) { ul.attr('hidden', true); input.setAttribute('aria-expanded', 'false'); return; }
  suggestItems = stateSuggestions(input.value);
  suggestActive = Math.min(suggestActive, Math.max(0, suggestItems.length - 1));
  ul.attr('hidden', null);
  input.setAttribute('aria-expanded', 'true');
  // Open upward when the list would run past the bottom of the filters column.
  const room = document.querySelector('.filters-column').getBoundingClientRect().bottom - input.getBoundingClientRect().bottom;
  ul.classed('up', room < 220);
  ul.selectAll('li').data(suggestItems.length ? suggestItems : [null]).join('li')
    .attr('id', (d, i) => `sug-${i}`)
    .attr('role', (d) => (d ? 'option' : null))
    .attr('class', (d, i) => (!d ? 'empty' : i === suggestActive ? 'active' : null))
    .attr('aria-selected', (d, i) => (d ? i === suggestActive : null))
    .html((d) => (!d ? (/^\d/.test(input.value.trim()) ? 'Enter a 5-digit ZIP code' : 'No matching state')
      : `<span>${escapeHtml(d.label)}</span><small>${d.note ?? (d.kind === 'state' ? d.key : 'region')}</small>`))
    .on('mousedown', (e, d) => { e.preventDefault(); if (d) chooseSuggestion(d); });
  input.setAttribute('aria-activedescendant', suggestItems.length ? `sug-${suggestActive}` : '');
  document.getElementById(`sug-${suggestActive}`)?.scrollIntoView({ block: 'nearest' });
}
function chooseSuggestion(d) {
  const input = document.getElementById('f-state-input');
  input.value = '';
  suggestActive = 0;
  const states = d.kind === 'region' ? [...REGIONS[d.key]]
    : d.kind === 'zip' ? [d.key] // a ZIP means "my state", so it replaces the selection
      : [...S.f.states, d.key];
  setFilter({ states });
  input.focus();
  renderSuggest(true);
}

const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
function renderRegionChips() {
  const sel = S.f.states;
  const added = [...new Set(sel.flatMap((c) => NEIGHBORS[c] ?? []))].filter((c) => !sel.includes(c));
  const data = [
    ...Object.keys(REGIONS).map((r) => ({ kind: 'region', key: r, label: r, on: sameSet(sel, REGIONS[r]), title: `Select the ${REGIONS[r].length} ${r} states` })),
    { kind: 'sep', key: 'sep' },
    { kind: 'neighbors', key: 'nb', label: '+ neighbors', disabled: !added.length, title: sel.length ? (added.length ? `Add ${andList(added.map((c) => STATES[c]))}` : 'No bordering states to add') : 'Select a state first' },
  ];
  d3.select('#region-chips').selectAll('.rc').data(data, (d) => d.key).join((enter) => enter.append((d) => document.createElement(d.kind === 'sep' ? 'span' : 'button')))
    .attr('class', (d) => (d.kind === 'sep' ? 'rc sep' : `rc ${d.on ? 'on' : ''}`))
    .attr('type', (d) => (d.kind === 'sep' ? null : 'button'))
    .attr('aria-pressed', (d) => (d.kind === 'region' ? d.on : null))
    .attr('title', (d) => d.title ?? null)
    .property('disabled', (d) => !!d.disabled)
    .text((d) => d.label ?? '')
    .on('click', (e, d) => {
      if (d.kind === 'region') setFilter({ states: d.on ? [] : [...REGIONS[d.key]] });
      if (d.kind === 'neighbors') setFilter({ states: [...sel, ...added] });
    });
}

// ---------------------------------------------------------------- plain-language help behind the ⓘ buttons
const INFO = {
  classes: `<div class="tt-title">Severity</div><div class="tt-text">
    <p><b class="sev c1">Class I</b>: could cause serious illness or death.</p>
    <p><b class="sev c2">Class II</b>: could cause temporary or treatable illness.</p>
    <p><b class="sev c3">Class III</b>: unlikely to cause illness, such as a labeling mistake.</p></div>`,
  unit: `<div class="tt-title">Events or products</div><div class="tt-text">
    <p>A <b>recall event</b> is one announcement by one company. It can cover many <b>products</b> (sizes, flavors, lot codes).</p>
    <p>Events show how often recalls happen. Products show how many items were affected.</p></div>`,
  alert: `<div class="tt-title">Recall labels</div><div class="tt-text">
    <p><b>Public alert</b>: a USDA warning instead of a recall, usually because the food is no longer sold but may still be in homes.</p>
    <p><b class="status open">Ongoing</b> or <b class="status open">Pending</b> means the recall is still open.</p></div>`,
  dots: `<div class="tt-title">Gray circles</div><div class="tt-text">
    <p>Where the recalling companies are based, not where the food was sold. Bigger means more companies.</p></div>`,
  links: `<div class="tt-title">How incidents are built</div><div class="tt-text">
    <p>Firms are grouped when they recalled the same ingredient for the same cause within 60 days of the first one. The grouping is inferred and may be wrong.</p>
    <p>A solid line means a recall notice names one firm as the other's supplier.</p>
    <p>This view looks across all dates, not only the selected range.</p></div>`,
  cdc: `<div class="tt-title">CDC outbreak data</div><div class="tt-text">
    <p>Illnesses in foodborne outbreaks reported to the CDC (NORS), by cause.</p>
    <p>Published through 2023. When the selected dates are newer, the latest five years are shown.</p>
    <p>Outbreaks are not linked to individual recalls. Only the date and state filters apply.</p></div>`,
};

function wireControls() {
  let t;
  d3.select('#f-text').on('input', function () {
    clearTimeout(t);
    t = setTimeout(() => setFilter({ text: this.value.trim() }), 220);
  });
  const fill = (id, values, fmtFn = (v) => v) => d3.select(id).selectAll('option.v').data(values).join('option').attr('class', 'v').attr('value', (v) => v).text(fmtFn);
  fill('#f-category', countBy(S.records, (r) => r.category).map((c) => c.key));
  fill('#f-cause', countBy(S.records, (r) => r.cause).map((c) => c.key));
  wireStateControls();
  d3.select('#f-category').on('change', function () { setFilter({ categories: this.value ? [this.value] : [] }); });
  d3.select('#f-cause').on('change', function () { setFilter({ causes: this.value ? [this.value] : [] }); });
  d3.select('#f-range').on('change', function () { setFilter({ range: this.value }); });
  d3.select('#f-open').on('change', function () { setFilter({ openOnly: this.checked }); });
  // clicking the active preset again goes back to the default view
  d3.selectAll('#presets button').on('click', function () {
    if (S.preset === this.dataset.preset) resetFilters();
    else applyPreset(this.dataset.preset);
  });
  d3.selectAll('#f-classes input').on('change', function () {
    const next = toggleIn(S.f.classes, +this.value).sort();
    if (!next.length) { this.checked = true; return; } // keep at least one class
    setFilter({ classes: next });
  });
  d3.selectAll('input[name="source"]').on('change', function () {
    const next = toggleIn(S.f.sources, this.value);
    if (!next.length) { this.checked = true; return; }
    setFilter({ sources: next });
  });
  d3.selectAll('input[name="unit"]').on('change', function () { S.unit = this.value; render(); });
  d3.selectAll('input[name="map-mode"]').on('change', function () { S.mapMode = this.value; renderMap(); });
  d3.selectAll('input[name="map-rate"]').on('change', function () { S.mapRate = this.value === 'rate'; renderMap(); });
  d3.selectAll('input[name="firm-sort"]').on('change', function () { S.firmSort = this.value; renderFirms(); });
  d3.selectAll('input[name="heat-mode"]').on('change', function () {
    S.heatMode = this.value;
    d3.select('#causes').selectAll('*').remove();
    renderHeat();
  });
  d3.selectAll('#list-tabs a').on('click', function (e) { e.preventDefault(); S.listTab = this.dataset.tab; syncControls(); renderList(); });
  d3.select('#list-sort').on('change', function () { S.listSort = this.value; renderList(); });
  d3.select('#incident').on('change', function () { S.incident = +this.value; renderNetwork(); });
  d3.select('#list').on('keydown', (e) => {
    // Rows open with Enter like a link; buttons inside a row keep their own behavior.
    if (e.key !== 'Enter' || !e.target.classList.contains('rrow')) return;
    e.preventDefault();
    openDrawer(e.target.dataset.id);
  });
  d3.select('#list').on('click', (e) => {
    const empty = e.target.closest('[data-empty]');
    if (empty) {
      if (empty.dataset.empty === 'reset') resetFilters();
      else setFilter({ range: 'all' });
      return;
    }
    const more = e.target.closest('.more-states');
    if (more) { showTipAt(more, statesListTip(more.dataset.states.split(',')), { pinned: true }); return; }
    const btn = e.target.closest('[data-act]');
    const row = e.target.closest('.rrow');
    if (!row) return;
    if (btn) handleAction(btn.dataset.act, row.dataset.id);
    else openDrawer(row.dataset.id);
  });
  d3.select('#drawer').on('click', (e) => {
    if (e.target.id === 'drawer-close') return closeDrawer();
    const btn = e.target.closest('[data-act]');
    if (btn) handleAction(btn.dataset.act, btn.dataset.id);
  });
  d3.select('#drawer-backdrop').on('click', closeDrawer);
  addEventListener('keydown', (e) => e.key === 'Escape' && closeDrawer());
  d3.select('#share-btn').on('click', async function () {
    location.hash = encodeState();
    try { await navigator.clipboard.writeText(location.href); this.textContent = 'Link copied'; } catch { this.textContent = 'The link is in your address bar'; }
    setTimeout(() => { this.textContent = 'Copy link'; }, 1800);
  });
  d3.select('#reset-all').on('click', resetFilters);
  d3.select('#map-clear').on('click', () => setFilter({ states: [] }));
  wireTabs();
  wirePanels();
  watchChartSizes();
}

/**
 * Redraw a chart whenever its own box changes size: window resizes, dragged dividers,
 * collapsed panels, or text wrapping above it. One observer for all charts, at most one
 * redraw per chart per frame.
 */
function watchChartSizes() {
  const redraw = new Map([
    ['map', renderMap], ['trend', renderTrend], ['causes', renderHeat], ['yoy', renderYoy],
    ['firms', renderFirms], ['network', renderNetwork], ['outbreaks', renderOutbreaks],
  ]);
  const lastSize = new Map();
  const pending = new Set();
  let frame = 0;
  const observer = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const id = entry.target.querySelector('svg').id;
      const sizeKey = `${Math.round(entry.contentRect.width)}x${Math.round(entry.contentRect.height)}`;
      if (lastSize.get(id) === sizeKey) continue;
      lastSize.set(id, sizeKey);
      // The first report counts too: layout often settles after render() draws, leaving a chart sized for the old box.
      pending.add(id);
    }
    if (pending.size && !frame) {
      frame = requestAnimationFrame(() => {
        frame = 0;
        pending.forEach((id) => redraw.get(id)());
        pending.clear();
      });
    }
  });
  document.querySelectorAll('.chart').forEach((el) => observer.observe(el));
}

/** Filters rail / sheet, recall list collapse, the help dialog and the layout reset. */
function wirePanels() {
  const panel = document.getElementById('filter-panel');
  const toggle = document.getElementById('filters-toggle');
  const backdrop = document.getElementById('sheet-backdrop');
  const sheetOpen = () => panel.classList.contains('open');
  const setSheet = (open) => {
    panel.classList.toggle('open', open);
    backdrop.classList.toggle('open', open);
    toggle.setAttribute('aria-expanded', String(open));
    if (open) document.getElementById('f-text').focus();
    else if (panel.contains(document.activeElement)) (isDashboardLayout() ? document.getElementById('filters-expand') : toggle).focus();
  };
  // Wide screens: the rail expands the column in place. Narrower: it opens the filters as a sheet.
  document.getElementById('filters-expand').addEventListener('click', () => {
    if (filtersInLayout()) { toggleFilters(false); document.getElementById('f-text').focus(); } else setSheet(true);
  });
  document.getElementById('filters-collapse').addEventListener('click', () => {
    if (sheetOpen()) setSheet(false);
    else { toggleFilters(true); document.getElementById('filters-expand').focus(); }
  });
  toggle.addEventListener('click', () => setSheet(!sheetOpen()));
  backdrop.addEventListener('click', () => setSheet(false));
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && sheetOpen()) setSheet(false); });
  matchMedia('(min-width: 1200px)').addEventListener('change', (e) => { if (e.matches) setSheet(false); });

  const dialog = document.getElementById('help-dialog');
  document.getElementById('help-btn').addEventListener('click', () => dialog.showModal());
  document.getElementById('help-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); }); // click on the backdrop
  document.getElementById('reset-layout').addEventListener('click', () => { resetLayout(); dialog.close(); });
}

function wireStateControls() {
  // searchable multi-select
  const input = document.getElementById('f-state-input');
  d3.select('#state-box').on('click', (e) => { if (!e.target.closest('.chip')) input.focus(); });
  input.addEventListener('focus', () => renderSuggest(true));
  input.addEventListener('blur', () => setTimeout(() => renderSuggest(false), 120));
  input.addEventListener('input', () => { suggestActive = 0; renderSuggest(true); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = suggestItems.length || 1;
      suggestActive = (suggestActive + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
      renderSuggest(true);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (suggestItems[suggestActive]) chooseSuggestion(suggestItems[suggestActive]);
    } else if (e.key === 'Escape') {
      renderSuggest(false);
    } else if (e.key === 'Backspace' && !input.value && S.f.states.length) {
      setFilter({ states: S.f.states.slice(0, -1) });
    }
  });

  // nationwide toggle (affects the whole page so every count agrees)
  d3.select('#map-nationwide').on('change', function () { S.includeNationwide = this.checked; render(); });
  d3.select('#nationwide-callout').on('click', (e) => { if (e.target.id === 'nw-show') { S.includeNationwide = true; render(); } });

  // zoom buttons
  const svg = () => d3.select('#map');
  d3.select('#zoom-in').on('click', () => mapZoom && svg().transition().duration(150).call(mapZoom.scaleBy, 1.6));
  d3.select('#zoom-out').on('click', () => mapZoom && svg().transition().duration(150).call(mapZoom.scaleBy, 1 / 1.6));
  d3.select('#zoom-reset').on('click', () => mapZoom && svg().transition().duration(150).call(mapZoom.transform, d3.zoomIdentity));

  // touch: remember the pointer type; a tap outside a pinned tooltip closes it
  addEventListener('pointerdown', (e) => {
    lastPointer = e.pointerType || 'mouse';
    if (e.target.closest('#tooltip')) return;
    if (tip.classed('pinned') && !e.target.closest('.info, .more-states')) hideTip(true);
    if (!e.target.closest('.state, #small-states button')) tapPending = null;
  }, true);
  d3.select('#tooltip').on('click', (e) => {
    const b = e.target.closest('[data-tt-state]');
    if (!b) return;
    tapPending = null;
    hideTip(true);
    pickState(b.dataset.ttState);
  });
  // ⓘ help and "and N more": hover, keyboard focus, or click/tap
  const helpHtml = (el) => (el.classList.contains('info') ? INFO[el.dataset.info] : statesListTip(el.dataset.states.split(',')));
  document.addEventListener('mouseover', (e) => { const el = e.target.closest('.info, .more-states'); if (el) showTipAt(el, helpHtml(el)); });
  document.addEventListener('mouseout', (e) => { if (e.target.closest('.info, .more-states')) hideTip(); });
  document.addEventListener('focusin', (e) => { const el = e.target.closest('.info, .more-states'); if (el) showTipAt(el, helpHtml(el)); });
  document.addEventListener('focusout', (e) => { if (e.target.closest('.info, .more-states')) hideTip(true); });
  document.addEventListener('click', (e) => {
    const el = e.target.closest('.info');
    if (!el) return;
    e.preventDefault();
    showTipAt(el, helpHtml(el), { pinned: true });
  });
  document.addEventListener('keydown', (e) => {
    const el = e.target.closest?.('.more-states');
    if (el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); showTipAt(el, helpHtml(el), { pinned: true }); }
    if (e.key === 'Escape') hideTip(true);
  });
}

// ---------------------------------------------------------------- render all
/**
 * Search only looks at product, firm, reason and code text, so typing "ohio" finds the word Ohio,
 * not food shipped there. When the whole query is a state name or ZIP code, offer the state filter.
 */
function renderSearchHint() {
  const q = S.f.text.trim().toLowerCase();
  const code = /^\d{5}$/.test(q) ? zipToState(q) : Object.keys(STATES).find((c) => STATES[c].toLowerCase() === q);
  const el = d3.select('#search-hint');
  if (!code || S.f.states.includes(code)) { el.attr('hidden', true); return; }
  el.attr('hidden', null).html(`Recalls shipped to ${STATES[code]}? <button type="button" class="link-button">Filter by state</button>`);
  el.select('button').on('click', () => setFilter({ text: '', states: [code] }));
}

function render() {
  const items = view();
  syncControls();
  renderSearchHint();
  renderBrief();
  renderActiveFilters();
  renderKpis(items);
  renderMap();
  renderList();
  renderTrend();
  renderYoy();
  renderFirms();
  renderHeat();
  if (!document.getElementById('sec-network').hidden) renderNetwork(); // the heaviest hidden chart; showPane draws it on open
  renderOutbreaks();
  // Recall charts with nothing to draw get an explicit message instead of a blank or flat chart.
  // (The CDC card is excluded: its data does not depend on most recall filters.)
  // Each chart ignores its own dimension, so check emptiness against that chart's own view.
  d3.select('#sec-trend').classed('is-empty', !view(['date']).length);
  d3.select('#sec-causes').classed('is-empty', !view(S.heatMode === 'month' ? ['months', 'categories'] : ['causes', 'categories']).length);
  d3.select('#sec-yoy').classed('is-empty', !view(['date', 'categories']).length);
  d3.select('#sec-firms').classed('is-empty', !view(['firmKeys']).length);
}

function renderAsOf() {
  const src = S.meta.sources;
  const longDate = d3.utcFormat('%b %-d, %Y')(new Date(S.maxDate));
  const status = S.liveError ? 'Live update failed, so this is the saved snapshot.'
    : S.liveAdded ? `Includes ${fmt(S.liveAdded)} new reports pulled live from openFDA.` : 'Checked against openFDA on load.';
  d3.select('#asof').attr('title', status).html(`Data through <b>${longDate}</b>`);
  d3.select('#source-counts').text(`${fmt(src.FDA.count)} FDA product records, ${fmt(src.FSIS.count)} USDA FSIS records and ${fmt(src.NORS.count)} CDC outbreak records, through ${longDate}.`);
}

// ---------------------------------------------------------------- boot
(async function main() {
  try {
    const [state, us] = await Promise.all([
      loadData({ basePath: '../data', live: true }),
      d3.json('vendor/states-10m.json').catch(() => null),
    ]);
    Object.assign(S, { records: state.records, outbreaks: state.outbreaks, meta: state.meta, liveAdded: state.liveAdded, liveError: state.liveError, us });
    S.maxDate = S.records.reduce((mx, r) => (r.reportDate > mx ? r.reportDate : mx), '');
    S.minDate = S.records.reduce((mn, r) => (r.reportDate < mn ? r.reportDate : mn), S.maxDate);
    decodeState();
    wireControls();
    renderAsOf();
    d3.select('#loading').remove();
    initLayout();
    render();
  } catch (err) {
    d3.select('#loading').html(`<div style="max-width:520px;text-align:center"><b>Could not load data.</b><br/>${escapeHtml(err.message)}<br/><br/>Run <code>npm run build-data</code>, then <code>npm start</code>.</div>`);
    throw err;
  }
})();
