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

// ---------------------------------------------------------------- constants
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const CLASS_COLOR = { 1: css('--class-1'), 2: css('--class-2'), 3: css('--class-3') };
const SEQ = ['--seq-100', '--seq-200', '--seq-300', '--seq-400', '--seq-500', '--seq-600', '--seq-700'].map(css);
const ORANGE = ['#fde3cf', '#fcc39b', '#f9a066', '#f07d3a', '#d95f1e', '#ad4512', '#7f300b']; // 2nd sequential context
const SERIES_1 = css('--seq-500');
const EMPTY_FILL = '#ebe7de';
const INK = '#1b1a17';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const FIPS_TO_CODE = Object.fromEntries(Object.entries(STATE_FIPS).map(([c, f]) => [f, c]));
const fmt = d3.format(',');
const pct0 = d3.format('.0%');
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
  unit: 'event', mapMode: 'recalls', firmSort: 'total', heatMode: 'category', listTab: 'all', listSort: 'date', incident: 0,
  preset: '',
  includeNationwide: true, // nationwide recalls reached every state, so they count in each one
  zipState: null,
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
  const yoy = periodComparison(undated, { asOf: end, days });
  const top = countBy(items, (r) => r.cause)[0];
  const ob = filteredOutbreaks();
  const ill = d3.sum(ob, (o) => o.illnesses);
  const { y0, y1 } = outbreakYears();

  // One headline number written as a sentence, then a ledger of supporting facts.
  // (The comparison window has the same length as the selected range, so it only reads
  // naturally for rolling windows; "since 2012" has no prior period to compare.)
  const before = { 30: 'the 30 days before', 365: 'the 12 months before', 1825: 'the five years before', custom: 'the same stretch just before' }[S.f.range];
  const trend = yoy.change == null || !before ? ''
    : `, <span class="${yoy.change > 0 ? 'up' : 'down'}">${pctWord(yoy.change)}</span> on ${before} (${fmt(yoy.previous)})`;
  const where = S.f.states.length ? ` shipped to ${escapeHtml(andList(S.f.states.map((s) => STATES[s])))}` : '';
  const lede = `<p class="lede"><span class="lede-num">${fmt(items.length)}</span> <span class="lede-text">${unitShort(items.length)}${where} ${rangePhrase()}${trend}.</span></p>`;

  const rows = [
    { value: fmt(openC1), label: 'Class I recalls still open', sub: `of ${fmt(open.length)} open recalls`, alert: openC1 > 0 },
    { value: fmt(week.length), label: 'Reported in the last 7 days', sub: `${fmt(week.filter((r) => r.classification === 1).length)} of them Class I` },
    { value: top ? top.key : 'None', word: true, label: 'Most common cause', sub: top ? `${pct0(top.count / items.length)} of ${unitShort(2)} shown` : '' },
    { value: fmt(ill), label: 'Outbreak illnesses (CDC)', sub: `${fmt(ob.length)} outbreaks, ${y0}–${y1}` },
  ];
  const ledger = rows.map((d) => `<div class="stat${d.alert ? ' alert' : ''}"><dt>${escapeHtml(d.label)}</dt><dd><span class="k-value${d.word ? ' word' : ''}">${escapeHtml(d.value)}</span><span class="k-sub">${escapeHtml(d.sub)}</span></dd></div>`).join('');
  d3.select('#kpis').html(`${lede}<dl class="ledger">${ledger}</dl>`);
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
      + ttRow('Recalling firms based here', fmt(st.firms))
      + (st.latest ? `<div class="tt-sub"><b>Latest:</b> ${st.latest.reportDate}, ${escapeHtml(trunc(st.latest.product || '(no description)', 70))}</div>` : '');
  } else {
    body = ttRow('Outbreak illnesses', fmt(mapCtx.values[code] ?? 0))
      + `<div class="tt-sub">${mapCtx.y0}–${mapCtx.y1}, single-state outbreaks</div>`;
  }
  const foot = touch
    ? `<button type="button" class="btn primary tt-btn" data-tt-state="${code}">${selected ? 'Remove this state' : 'Filter to this state'}</button>`
    : `<div class="tt-note">${selected ? 'Click to remove' : 'Click to filter'} · Shift-click for only this state</div>`;
  return title + body + foot;
}

function renderMap() {
  const svg = d3.select('#map');
  if (!S.us) {
    d3.select('#map-title').text('The state map could not be loaded');
    return;
  }
  // Fit the map to the available width, then size the SVG to the map itself (no empty bands on phones).
  const w = Math.max(200, svg.node().parentNode.getBoundingClientRect().width);
  const features = topojson.feature(S.us, S.us.objects.states).features.filter((f) => FIPS_TO_CODE[f.id]);
  const fc = { type: 'FeatureCollection', features };
  const maxH = Math.max(220, Math.min(460, innerHeight * 0.62));
  const projection = d3.geoAlbersUsa().fitWidth(w - 8, fc);
  const path = d3.geoPath(projection);
  let [[, y0], [, y1]] = path.bounds(fc);
  if (y1 - y0 > maxH - 8) {
    projection.fitExtent([[4, 4], [w - 4, maxH - 4]], fc);
    [[, y0], [, y1]] = path.bounds(fc);
  }
  const [tx, ty] = projection.translate();
  projection.translate([tx, ty - y0 + 4]);
  const h = Math.ceil(y1 - y0 + 8);
  svg.attr('height', h);

  const items = view(['states']);
  const { y0: oy0, y1: oy1 } = outbreakYears();
  let values;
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
        ? `<b>${fmt(nationwide)}</b> of these ${unitShort(nationwide)} shipped nationwide, so they count in every state.`
        : 'None of these were shipped nationwide.';
    } else {
      const hidden = countByState(view(['states', 'nationwide'])).nationwide;
      callout = `<b>${fmt(hidden)}</b> ${unitShort(hidden)} shipped nationwide are hidden. <button type="button" class="linkish" id="nw-show">Show them</button>`;
    }
    d3.select('#nationwide-callout').style('display', null).html(callout);
    d3.select('#map-sub').text('Darker states received more recalled food. Gray circles show where the recalling firms are based.');
  } else {
    values = {};
    for (const o of filteredOutbreaks({ ignoreStates: true })) if (o.state) values[o.state] = (values[o.state] ?? 0) + o.illnesses;
    ramp = ORANGE;
    label = 'illnesses';
    d3.select('#nationwide-callout').style('display', 'none');
    d3.select('#map-sub').text(`Illnesses in single-state foodborne outbreaks reported to the CDC, ${oy0}–${oy1}.`);
  }
  mapCtx = { items, values, y0: oy0, y1: oy1, statsCache: new Map() };
  d3.select('#nw-toggle').classed('hidden', S.mapMode !== 'recalls');
  d3.select('#map-nationwide').property('checked', S.includeNationwide);

  // Title: describe the selection when there is one, otherwise the leading state.
  const sel = S.f.states;
  const selNames = sel.length <= 3 ? andList(sel.map((s) => STATES[s])) : `${sel.length} selected states`;
  let title;
  if (sel.length && S.mapMode === 'recalls') {
    const chosen = view();
    const open = chosen.filter((r) => OPEN_STATUSES.has(r.status)).length;
    const c1 = chosen.filter((r) => r.classification === 1).length;
    title = `${selNames}: ${fmt(chosen.length)} ${unitShort(chosen.length)}, ${fmt(open)} still open, ${fmt(c1)} Class I`;
  } else if (sel.length) {
    title = `${selNames}: ${fmt(d3.sum(sel, (s) => values[s] ?? 0))} outbreak illnesses, ${oy0}–${oy1}`;
  } else {
    const top = Object.entries(values).sort((a, b) => b[1] - a[1])[0];
    title = !top ? (S.mapMode === 'recalls' ? 'No recalls match these filters' : 'No outbreak data for these years')
      : S.mapMode === 'recalls'
        ? `${STATES[top[0]]} received the most ${unitShort(2)} ${rangePhrase()} (${fmt(top[1])})`
        : `${STATES[top[0]]} had the most outbreak illnesses, ${oy0}–${oy1} (${fmt(top[1])})`;
  }
  d3.select('#map-title').text(title);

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
    .attr('aria-label', (f) => { const c = FIPS_TO_CODE[f.id]; return `${STATES[c]}, ${fmt(values[c] ?? 0)} ${label}`; })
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
    .attr('aria-label', (c) => `${STATES[c]}, ${fmt(values[c] ?? 0)} ${label}`)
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
  d3.select('#map-legend').html(`<span class="ramp">${fmt(lo)} <span class="ramp-bar" style="background:linear-gradient(90deg,${stops})"></span> ${fmt(max)} ${label}</span>`);
}

// ---------------------------------------------------------------- monthly trend + prior-year line + brush (T4, T11)
let brushing = false;
function renderTrend() {
  const svg = d3.select('#trend');
  const { w, h } = size(svg);
  const m = { t: 10, r: 96, b: 24, l: 38 };
  const items = view(['date']);
  const series = monthlySeries(items, { from: '2012-01-01', to: S.maxDate });
  const totals = new Map(series.map((d) => [d.month, d.total]));
  const prevOf = (mm) => totals.get(`${Number(mm.slice(0, 4)) - 1}${mm.slice(4)}`);
  const x = d3.scaleBand(series.map((d) => d.month), [m.l, w - m.r]).paddingInner(0.15);
  const y = d3.scaleLinear([0, d3.max(series, (d) => d.total) || 1], [h - m.b, m.t]).nice();
  const stack = d3.stack().keys([1, 2, 3])(series);

  // headline: change over the selected period vs the same period a year earlier
  const [from, to] = dateWindow();
  const end = to ?? S.maxDate;
  const days = from ? Math.round((Date.parse(end) - Date.parse(from)) / 864e5) + 1 : 365;
  const cmp = periodComparison(items, { asOf: end, days });
  const period = S.f.range === 'all' ? 'in the last 12 months' : rangePhrase();
  d3.select('#trend-title').text(cmp.change == null
    ? `${fmt(cmp.current)} ${unitShort(cmp.current)} ${period}`
    : `${cap(unitShort(2))} ${period} were ${pctWord(cmp.change)} on the year before`);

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
    .attr('y', (d) => y(d[1])).attr('height', (d) => Math.max(0, y(d[0]) - y(d[1])));

  // prior-year line, drawn only across the selected window (last 12 months when "since 2012")
  const winFrom = (from ?? shiftDays(end, -364)).slice(0, 7);
  const winTo = end.slice(0, 7);
  const win = series.filter((d) => d.month >= winFrom && d.month <= winTo && prevOf(d.month) != null);
  const cx = (d) => x(d.month) + x.bandwidth() / 2;
  const line = d3.line().x(cx).y((d) => y(prevOf(d.month))).curve(d3.curveStep);
  svg.selectAll('path.prev-line').data([win]).join('path').attr('class', 'prev-line').attr('d', (d) => (d.length ? line(d) : null));
  const last = win[win.length - 1];
  svg.selectAll('text.direct-label').data(last ? [last] : []).join('text').attr('class', 'direct-label')
    .attr('x', w - m.r + 6).attr('y', (d) => y(prevOf(d.month))).attr('dy', '0.35em')
    .text('a year earlier');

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
      const [px] = d3.pointer(e);
      const i = Math.floor((px - m.l) / x.step());
      const d = series[Math.max(0, Math.min(series.length - 1, i))];
      const prev = prevOf(d.month);
      showTip(e, `<div class="tt-title">${MONTHS_FULL[+d.month.slice(5) - 1]} ${d.month.slice(0, 4)}</div>${ttRow('Class I', d[1], CLASS_COLOR[1])}${ttRow('Class II', d[2], CLASS_COLOR[2])}${ttRow('Class III', d[3], CLASS_COLOR[3])}${ttRow('Total', fmt(d.total))}${prev != null ? ttRow('A year earlier', fmt(prev)) : ''}`);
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
  const firms = firmSummary(view(['firmKeys']), { limit: 12, sortBy: S.firmSort });
  firms.forEach((f) => S.firmNames.set(f.firmKey, f.firm));
  const lead = firms[0];
  d3.select('#firms-title').text(!lead ? 'No firms match these filters'
    : S.firmSort === 'severity'
      ? `${niceName(lead.firm)} had the most serious record, with ${fmt(lead.byClass[1])} Class I ${unitShort(lead.byClass[1])}`
      : `${niceName(lead.firm)} had the most ${unitShort(2)} ${rangePhrase()} (${fmt(lead.total)})`);

  const m = { t: 4, r: 40, b: 20, l: 170 };
  const y = d3.scaleBand(firms.map((f) => f.firmKey), [m.t, h - m.b]).padding(0.3);
  const x = d3.scaleLinear([0, d3.max(firms, (f) => f.total) || 1], [m.l, w - m.r]).nice();

  svg.selectAll('g.gridline').data([0]).join('g').attr('class', 'gridline axis').attr('transform', `translate(0,${h - m.b})`)
    .call(d3.axisBottom(x).ticks(4).tickSize(-(h - m.b - m.t)).tickFormat(d3.format('~s')));

  const rows = svg.selectAll('g.frow').data(firms, (f) => f.firmKey).join('g').attr('class', 'frow')
    .attr('transform', (f) => `translate(0,${y(f.firmKey)})`);
  rows.selectAll('text.row-label').data((f) => [f]).join('text').attr('class', 'row-label')
    .classed('selected', (f) => S.f.firmKeys.includes(f.firmKey))
    .attr('x', m.l - 8).attr('y', y.bandwidth() / 2).attr('dy', '0.35em').attr('text-anchor', 'end').text((f) => trunc(niceName(f.firm), 26));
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
    .attr('x', w / 2).attr('y', h / 2).attr('text-anchor', 'middle').text('No firms in view');
}

// ---------------------------------------------------------------- heatmap: cause x category, or category x month (T5, T10, T13)
function heatmap(svgId, table, { rowFmt = (r) => r, colFmt = (c) => c, value = (c) => c.count, tipHtml, onClick, isSelected, legendId, legendLabel }) {
  const svg = d3.select(svgId);
  const { w, h } = size(svg);
  const m = { t: 92, r: 84, b: 4, l: 136 };
  const x = d3.scaleBand(table.cols, [m.l, w - m.r]).padding(0.06);
  const y = d3.scaleBand(table.rows, [m.t, h - m.b]).padding(0.08);
  const max = d3.max(table.cells, value) || 1;
  const color = d3.scaleQuantize([0, max], SEQ);

  svg.selectAll('text.col').data(table.cols, (c) => c).join('text').attr('class', 'col row-label')
    .attr('transform', (c) => `translate(${x(c) + x.bandwidth() / 2 - 4},${m.t - 8}) rotate(-35)`)
    .text((c) => trunc(String(colFmt(c)), 22));
  svg.selectAll('text.row').data(table.rows, (r) => r).join('text').attr('class', 'row row-label')
    .attr('x', m.l - 8).attr('y', (r) => y(r) + y.bandwidth() / 2).attr('dy', '0.35em').attr('text-anchor', 'end')
    .text((r) => trunc(rowFmt(r), 20));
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
  const top = d3.greatest(table.cells, (c) => c.count);
  d3.select('#causes-title').text(top?.count
    ? `${top.col} in ${top.row.toLowerCase()} was the most common problem (${fmt(top.count)} ${unitShort(top.count)})`
    : 'No recalls match these filters');
  d3.select('#causes-sub').text('Each square counts the recalls for one food category and cause; darker means more. Click a square to filter the page.');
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
  const items = view(['months', 'categories']);
  const rows = countBy(items, (r) => r.category).filter((c) => c.key !== 'Other').slice(0, 9).map((c) => c.key);
  const table = seasonality(items.filter((r) => rows.includes(r.category)));
  table.rows = rows;
  const rowTotal = d3.rollup(table.cells, (v) => d3.sum(v, (c) => c.count), (c) => c.row);
  table.cells = table.cells.filter((c) => rows.includes(c.row)).map((c) => ({ ...c, share: c.count / (rowTotal.get(c.row) || 1) }));
  const peak = d3.greatest(table.cells.filter((c) => c.count >= 5), (c) => c.share);
  d3.select('#causes-title').text(peak
    ? `${peak.row} recalls bunch up in ${MONTHS_FULL[peak.col - 1]} (${pct0(peak.share)} of the year's total)`
    : 'Not enough recalls to show a seasonal pattern');
  d3.select('#causes-sub').text("Each row shows how one category's recalls spread across the calendar year, pooled over every year in view; darker means a bigger share. Click a square to filter the page.");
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
  const data = cats.map((cat) => ({ cat, ...periodComparison(items.filter((r) => r.category === cat), { asOf: end, days: 365 }) }));
  const rising = data.filter((d) => d.change > 0).sort((a, b) => b.change - a.change)[0];
  d3.select('#yoy-title').text(rising ? `${rising.cat} rose the most (${signedPct(rising.change)})`
    : data.length ? 'Every category fell compared with the year before' : 'No categories to compare');
  d3.select('#yoy-sub').text(`Bars show the 12 months to ${end}; the black tick marks the 12 months before that. Click a category to filter the page.`);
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
  rows.selectAll('line.prev').data((d) => [d]).join('line').attr('class', 'prev')
    .attr('x1', (d) => x(d.previous)).attr('x2', (d) => x(d.previous)).attr('y1', -3).attr('y2', y.bandwidth() + 3)
    .attr('stroke', INK).attr('stroke-width', 2.5);
  rows.selectAll('text.dlt').data((d) => [d]).join('text').attr('class', 'dlt')
    .attr('x', w - m.r + 6).attr('y', y.bandwidth() / 2).attr('dy', '0.35em')
    .attr('fill', (d) => (d.change == null ? css('--muted') : d.change > 0 ? css('--bad') : css('--good')))
    .style('font-weight', 600)
    .text((d) => (d.change == null ? 'new' : signedPct(d.change)));
  rows.selectAll('rect.bar-hit').data((d) => [d]).join('rect').attr('class', 'bar-hit')
    .attr('x', 0).attr('width', w).attr('y', -6).attr('height', y.bandwidth() + 12)
    .on('mousemove', (e, d) => showTip(e, `<div class="tt-title">${escapeHtml(d.cat)}</div>${ttRow(`${d.start} to ${d.end}`, fmt(d.current))}${ttRow(`${d.prevStart} to ${d.prevEnd}`, fmt(d.previous))}`))
    .on('mouseleave', hideTip)
    .on('click', (e, d) => setFilter({ categories: toggleIn(S.f.categories, d.cat) }));
}

// ---------------------------------------------------------------- network (T7)
let clusters = [];
let clusterKey = '';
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
    d3.select('#network-title').text('No linked incidents match these filters');
    svg.append('text').attr('x', w / 2).attr('y', h / 2).attr('text-anchor', 'middle').text('Try a wider date range or fewer filters.');
    return;
  }
  d3.select('#network-title').text(`${c.firmCount} firms recalled ${c.ingredient.toLowerCase()} for ${c.cause} within 60 days of each other`);
  // Cap at the 14 firms with the most recalled products, so large incidents stay readable.
  const MAX_FIRMS = 14;
  const byFirm = d3.rollup(c.records, (v) => v.length, (r) => r.firmKey);
  const keep = new Set([...byFirm].sort((a, b) => b[1] - a[1]).slice(0, MAX_FIRMS).map(([k]) => k));
  const g = buildIngredientNetwork(c.records.filter((r) => keep.has(r.firmKey)), { ingredient: c.ingredient, cause: c.cause });
  if (byFirm.size > MAX_FIRMS) {
    svg.append('text').attr('x', w - 4).attr('y', h - 4).attr('text-anchor', 'end').style('fill', 'var(--muted)')
      .text(`Showing the ${MAX_FIRMS} of ${byFirm.size} firms with the most products recalled`);
  }
  const hub = g.nodes[0];
  hub.fx = w / 2; hub.fy = h / 2;
  const rScale = d3.scaleSqrt([1, d3.max(g.nodes.slice(1), (n) => n.count) || 1], [6, 14]);
  const sim = d3.forceSimulation(g.nodes)
    .force('link', d3.forceLink(g.links).id((n) => n.id).distance((l) => (l.kind === 'named-supplier' ? 50 : Math.min(w, h) * 0.32)))
    .force('charge', d3.forceManyBody().strength(-320))
    // Labels sit under each circle and are wider than tall, so give nodes room for them.
    .force('collide', d3.forceCollide((n) => (n.type === 'ingredient' ? 34 : rScale(n.count) + 36)).iterations(2))
    .force('x', d3.forceX(w / 2).strength(0.04)).force('y', d3.forceY(h / 2).strength(0.08))
    .stop();
  for (let i = 0; i < 300; i++) sim.tick();
  g.nodes.forEach((n) => { n.x = Math.max(16, Math.min(w - 16, n.x)); n.y = Math.max(16, Math.min(h - 16, n.y)); });

  svg.append('g').selectAll('line').data(g.links).join('line')
    .attr('class', (l) => `net-link ${l.kind === 'named-supplier' ? 'named' : ''}`)
    .attr('x1', (l) => l.source.x).attr('y1', (l) => l.source.y).attr('x2', (l) => l.target.x).attr('y2', (l) => l.target.y);
  const nodes = svg.append('g').selectAll('g').data(g.nodes).join('g').attr('transform', (n) => `translate(${n.x},${n.y})`);
  nodes.append('circle').attr('class', 'net-node')
    .attr('r', (n) => (n.type === 'ingredient' ? 16 : rScale(n.count)))
    .attr('fill', (n) => (n.type === 'ingredient' ? SERIES_1 : CLASS_COLOR[n.classification] ?? '#bbb'))
    .on('mousemove', (e, n) => showTip(e, n.type === 'ingredient'
      ? `<div class="tt-title">${escapeHtml(n.label)}</div>${ttRow('cause', c.cause)}${ttRow('window', `${c.from} to ${c.to}`)}${ttRow('firms', c.firmCount)}`
      : `<div class="tt-title">${escapeHtml(niceName(n.label))}</div>${ttRow('recalled products', n.count)}${ttRow('most serious', CLASS_LABEL[n.classification] ?? 'unknown')}<div class="tt-note">Click to see only this firm</div>`))
    .on('mouseleave', hideTip)
    .on('click', (e, n) => n.firmKey && setFilter({ firmKeys: toggleIn(S.f.firmKeys, n.firmKey) }));
  nodes.append('text').attr('class', (n) => (n.type === 'ingredient' ? 'net-hub-label' : 'net-label'))
    .attr('text-anchor', 'middle').attr('dy', (n) => (n.type === 'ingredient' ? 30 : rScale(n.count) + 12))
    .text((n) => trunc(n.type === 'ingredient' ? n.label : niceName(n.label), 22));
}

// ---------------------------------------------------------------- CDC outbreaks (context)
/** CDC NORS lags 2–3 years. If the date window is newer than the data, use the latest 5 published years. */
function outbreakYears() {
  const [from, to] = dateWindow();
  const last = d3.max(S.outbreaks, (o) => o.year) ?? 0;
  let y0 = from ? +from.slice(0, 4) : 2012;
  let y1 = to ? Math.min(+to.slice(0, 4), last) : last;
  const fallback = y0 > last;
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
  const where = S.f.states.length ? ` in ${andList(S.f.states.map((s) => STATES[s]))}` : '';
  d3.select('#outbreak-sub').text(`Foodborne outbreaks reported to the CDC${where}, ${y0}–${y1}.${fallback ? ' The CDC hasn’t published newer years yet, so this shows the latest five.' : ''}`);
  const data = outbreaksByPathogen(ob).filter((d) => d.pathogen !== 'Unknown').slice(0, 8);
  if (!data.length) {
    d3.select('#outbreak-title').text('No outbreak data for this selection');
    return;
  }
  d3.select('#outbreak-title').text(`${data[0].pathogen} caused the most outbreak illnesses${where}, ${y0}–${y1}`);
  const m = { t: 4, r: 46, b: 6, l: 128 };
  const y = d3.scaleBand(data.map((d) => d.pathogen), [m.t, h - m.b]).padding(0.35);
  const x = d3.scaleLinear([0, d3.max(data, (d) => d.illnesses)], [m.l, w - m.r]);
  const focus = S.f.causes.find((c) => PATHOGEN_CAUSES.has(c));
  const rows = svg.selectAll('g').data(data).join('g').attr('transform', (d) => `translate(0,${y(d.pathogen)})`);
  rows.append('text').attr('class', 'row-label').attr('x', m.l - 8).attr('y', y.bandwidth() / 2).attr('dy', '0.35em').attr('text-anchor', 'end').text((d) => trunc(d.pathogen, 18));
  rows.append('rect').attr('x', m.l).attr('width', (d) => x(d.illnesses) - m.l).attr('height', y.bandwidth())
    .attr('fill', (d) => (!focus || d.pathogen === focus ? SERIES_1 : '#d8d3c8'));
  rows.append('text').attr('x', (d) => x(d.illnesses) + 6).attr('y', y.bandwidth() / 2).attr('dy', '0.35em').text((d) => d3.format('~s')(d.illnesses));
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
    ? `${fmt(nEvents)} ${unitShort(nEvents)} · ${fmt(list.length)} ${list.length === 1 ? 'product' : 'products'}`
    : `${fmt(list.length)} ${unitShort(list.length)}`);
  const el = d3.select('#list');
  if (!shown.length) {
    el.html(`<div class="list-empty">${S.listTab === 'watch' ? 'Nothing saved yet. Use “Save” on any recall to keep it here.' : 'No recalls match these filters.'}</div>`);
    return;
  }
  el.html(shown.map((r) => `
    <div class="rrow" data-id="${r.id}">
      <div class="top">${sevLabel(r.classification)} ${statusLabel(r)} <span class="date">${r.reportDate}</span></div>
      <div class="title">${escapeHtml(r.product || '(no description)')}</div>
      <div class="meta"><b>${escapeHtml(niceName(r.firm))}</b>. ${escapeHtml(r.cause)}${r.allergens.length ? ` (${escapeHtml(r.allergens.join(', '))})` : ''}. ${shippedPhrase(r)}.</div>
      <div class="actions">
        <button type="button" class="${S.watch.has(r.id) ? 'on' : ''}" data-act="watch">${S.watch.has(r.id) ? 'Saved' : 'Save'}</button>
        <button type="button" class="${S.acted.has(r.id) ? 'on' : ''}" data-act="acted" title="Mark that you've dealt with this recall">${S.acted.has(r.id) ? 'Done' : 'Mark done'}</button>
      </div>
    </div>`).join('')
    + (list.length > shown.length ? `<div class="list-more">Showing the first ${LIST_LIMIT} of ${fmt(list.length)}. Search or filter to narrow the list.</div>` : ''));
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
      <button type="button" class="close linkish" id="drawer-close">Close</button>
      <div class="top">${sevLabel(r.classification)} ${statusLabel(r)}</div>
      <h2>${escapeHtml(r.product)}</h2>
      <div class="firm">${escapeHtml(niceName(r.firm))}${r.firmCity ? `, ${escapeHtml(niceName(r.firmCity))}, ${r.firmState}` : ''}</div>
      <div class="drawer-actions">
        <button type="button" class="btn ${S.watch.has(r.id) ? '' : 'primary'}" data-act="watch" data-id="${r.id}">${S.watch.has(r.id) ? 'Saved (click to remove)' : 'Save this recall'}</button>
        <button type="button" class="btn" data-act="acted" data-id="${r.id}">${S.acted.has(r.id) ? 'Marked done' : 'Mark done'}</button>
        <button type="button" class="linkish" data-act="firm" data-id="${r.id}">See every recall by this firm</button>
      </div>
    </div>
    <div class="drawer-body"><dl>
      ${row('Recall number', r.id)}
      ${row('Source', r.source === 'FDA' ? 'FDA Enforcement Report' : `USDA FSIS ${r.recordType}`)}
      ${row('Reason', escapeHtml(r.reason))}
      ${row('Cause (our grouping)', r.cause)}
      ${row('Allergens', r.allergens.join(', '))}
      ${row('Category (our grouping)', r.category)}
      ${row('Distribution', `${escapeHtml(r.distribution)}<br/><span style="color:var(--muted)">States we found: ${parsed}${r.international ? ', plus international' : ''}</span>`)}
      ${row('Lot or code info', escapeHtml(r.codeInfo))}
      ${row('Quantity', escapeHtml(r.quantity))}
      ${row('Initiated', r.initiationDate)}
      ${row('Reported', r.reportDate)}
      ${row('Terminated', r.terminationDate ? `${r.terminationDate} (${r.durationDays} days)` : '')}
      ${row('Recall type', r.voluntary ? 'Voluntary' : 'Mandated')}
      ${sourceLink ? row('Original record', `<a href="${sourceLink}" target="_blank" rel="noopener">View the original record</a>`) : ''}
    </dl></div>`);
  d3.select('#drawer').classed('open', true).attr('aria-hidden', false);
  d3.select('#drawer-backdrop').classed('open', true);
}
function closeDrawer() {
  d3.select('#drawer').classed('open', false).attr('aria-hidden', true);
  d3.select('#drawer-backdrop').classed('open', false);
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
    el.append('button').attr('type', 'button').attr('class', 'frag').attr('title', 'Click to remove this filter').text(t).on('click', remove);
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
  if (!S.includeNationwide) { txt(', '); frag('not counting nationwide recalls', () => { S.includeNationwide = true; render(); }); }
  txt('.');

  if (removable) {
    el.append('span').text(' ');
    el.append('button').attr('type', 'button').attr('class', 'linkish clear').text('Clear all').on('click', resetFilters);
  } else {
    el.append('span').attr('class', 'tip').text(' Click a state, bar or square on any chart to narrow everything.');
  }
}

function resetFilters() {
  S.f = { ...S.f, text: '', states: [], categories: [], causes: [], firmKeys: [], months: [], classes: [1, 2, 3], openOnly: false, sources: ['FDA', 'FSIS'], range: '365' };
  S.preset = '';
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
  if (S.zipState && !S.f.states.includes(S.zipState)) { // the ZIP's state was removed, so the note is stale
    S.zipState = null;
    d3.select('#zip-note').attr('hidden', true);
    document.getElementById('f-zip').value = '';
  }
  d3.select('#f-category').property('value', S.f.categories.length === 1 ? S.f.categories[0] : '');
  d3.select('#f-cause').property('value', S.f.causes.length === 1 ? S.f.causes[0] : '');
  d3.select('#f-range').property('value', S.f.range);
  d3.select('#f-open').property('checked', S.f.openOnly);
  d3.selectAll('#presets button').attr('aria-pressed', function () { return String(this.dataset.preset === S.preset); });
  d3.selectAll('#f-classes input').property('checked', function () { return S.f.classes.includes(+this.value); });
  d3.selectAll('input[name="source"]').property('checked', function () { return S.f.sources.includes(this.value); });
  radio('unit', S.unit);
  radio('map-mode', S.mapMode);
  radio('firm-sort', S.firmSort);
  radio('heat-mode', S.heatMode);
  d3.selectAll('#list-tabs a').classed('on', function () { return this.dataset.tab === S.listTab; });
  d3.select('#list-sort').property('value', S.listSort);
  // open "More filters" when something inside it is in use, so nothing is filtered invisibly
  const hiddenInUse = S.f.categories.length || S.f.causes.length || S.f.openOnly || S.f.sources.length < 2 || S.unit !== 'event';
  if (hiddenInUse) d3.select('#more-filters').property('open', true);
}

const PRESETS = {
  consumer: { f: { range: '365' }, listSort: 'severity', listTab: 'all', focus: '#f-text', scroll: '#sec-map' },
  distributor: { f: { range: '1825' }, firmSort: 'severity', unit: 'event', scroll: '#sec-firms' },
  grocery: { f: { range: '30', openOnly: true }, listSort: 'severity', listTab: 'open', scroll: '#top' },
  restaurant: { f: { range: '365', openOnly: true, categories: ['Leafy greens', 'Produce', 'Dairy', 'Meat & poultry', 'Seafood'] }, listTab: 'open', scroll: '#top' },
};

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
  render();
  document.querySelector(p.scroll)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
  return q.toString();
}
function decodeState() {
  const q = new URLSearchParams(location.hash.slice(1));
  if (![...q.keys()].length) return;
  const list = (k, sep) => (q.get(k) ? q.get(k).split(sep) : []);
  Object.assign(S.f, {
    text: q.get('q') ?? '', states: list('st', ','), categories: list('cat', '|'), causes: list('cause', '|'),
    firmKeys: list('firm', '|'), months: list('mo', ',').map(Number), classes: q.get('cls') ? list('cls', ',').map(Number) : [1, 2, 3],
    openOnly: q.get('open') === '1', sources: q.get('src') ? list('src', ',') : ['FDA', 'FSIS'],
    range: q.get('range') ?? '365', dateFrom: q.get('from'), dateTo: q.get('to'),
  });
  if (q.get('unit')) S.unit = q.get('unit');
  S.includeNationwide = q.get('nw') !== '0';
  if (q.get('map') === 'outbreaks') S.mapMode = 'outbreaks';
}

// ---------------------------------------------------------------- state picker (searchable multi-select), regions, ZIP
const MAX_CHIPS = 10;
function renderStatePicker() {
  const sel = S.f.states;
  const shown = sel.slice(0, MAX_CHIPS);
  const chips = d3.select('#state-chips').selectAll('button.chip').data(shown, (c) => c).join((enter) => {
    const b = enter.append('button').attr('type', 'button').attr('class', 'chip');
    b.append('span').attr('class', 'nm');
    b.append('span').attr('class', 'x').attr('aria-hidden', true).text('×');
    return b;
  });
  chips.attr('aria-label', (c) => `Remove ${STATES[c]}`).attr('title', (c) => `Remove ${STATES[c]}`)
    .on('click', (e, c) => { setFilter({ states: S.f.states.filter((x) => x !== c) }); document.getElementById('f-state-input').focus(); })
    .select('.nm').text((c) => (sel.length > 3 ? c : STATES[c]));
  const extra = sel.length - shown.length;
  d3.select('#state-chips').selectAll('button.chip-more').data(extra > 0 ? [extra] : []).join('button')
    .attr('type', 'button').attr('class', 'chip chip-more linkish')
    .attr('title', 'Clear all states').text((n) => `+${n} more · clear`)
    .on('click', () => setFilter({ states: [] }));
  d3.select('#f-state-input').attr('placeholder', sel.length ? 'Add a state' : 'Any state');
}

let suggestItems = [];
let suggestActive = 0;
function stateSuggestions(q) {
  q = q.trim().toLowerCase();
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
  ul.selectAll('li').data(suggestItems.length ? suggestItems : [null]).join('li')
    .attr('id', (d, i) => `sug-${i}`)
    .attr('role', (d) => (d ? 'option' : null))
    .attr('class', (d, i) => (!d ? 'empty' : i === suggestActive ? 'active' : null))
    .attr('aria-selected', (d, i) => (d ? i === suggestActive : null))
    .html((d) => (!d ? 'No matching state' : `<span>${escapeHtml(d.label)}</span><small>${d.kind === 'state' ? d.key : 'region'}</small>`))
    .on('mousedown', (e, d) => { e.preventDefault(); if (d) chooseSuggestion(d); });
  input.setAttribute('aria-activedescendant', suggestItems.length ? `sug-${suggestActive}` : '');
  document.getElementById(`sug-${suggestActive}`)?.scrollIntoView({ block: 'nearest' });
}
function chooseSuggestion(d) {
  const input = document.getElementById('f-state-input');
  input.value = '';
  suggestActive = 0;
  setFilter({ states: d.kind === 'region' ? [...REGIONS[d.key]] : [...S.f.states, d.key] });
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
  classes: `<div class="tt-title">How serious is the recall?</div><div class="tt-text">
    <p><b class="sev c1">Class I</b>: eating it could cause serious illness or death.</p>
    <p><b class="sev c2">Class II</b>: could cause illness that is temporary or treatable; serious harm is unlikely.</p>
    <p><b class="sev c3">Class III</b>: unlikely to make anyone sick, such as a labeling mistake.</p></div>`,
  unit: `<div class="tt-title">Recall event or product?</div><div class="tt-text">
    <p>A <b>recall event</b> is one announcement by one company. It can cover many <b>products</b> (sizes, flavors, lot codes).</p>
    <p>Counting events shows how often things go wrong; counting products shows how much food was affected.</p></div>`,
  alert: `<div class="tt-title">Reading a recall</div><div class="tt-text">
    <p><b class="sev c1">Class I</b>–<b class="sev c3">III</b>: how serious it is (I is the most serious).</p>
    <p><b>Public alert</b>: the USDA warned the public instead of ordering a recall, usually because the food is no longer for sale but may still be in people's homes.</p>
    <p><b class="status open">Ongoing</b> or <b class="status open">Pending</b> means the recall is still open. Terminated or Completed means it is over.</p></div>`,
  dots: `<div class="tt-title">Gray circles</div><div class="tt-text">
    <p>Where the recalling <b>companies are based</b>, not where the food was sold. A bigger circle means more recalling companies in that state.</p></div>`,
  links: `<div class="tt-title">Solid and dashed lines</div><div class="tt-text">
    <p><b>Solid</b>: the recall notice names the supplier, so the link is documented.</p>
    <p><b>Dashed</b>: we inferred the link because the firms recalled the same ingredient for the same cause within 60 days. It may be wrong.</p></div>`,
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
  d3.selectAll('input[name="firm-sort"]').on('change', function () { S.firmSort = this.value; renderFirms(); });
  d3.selectAll('input[name="heat-mode"]').on('change', function () {
    S.heatMode = this.value;
    d3.select('#causes').selectAll('*').remove();
    renderHeat();
  });
  d3.selectAll('#list-tabs a').on('click', function (e) { e.preventDefault(); S.listTab = this.dataset.tab; syncControls(); renderList(); });
  d3.select('#list-sort').on('change', function () { S.listSort = this.value; renderList(); });
  d3.select('#incident').on('change', function () { S.incident = +this.value; renderNetwork(); });
  d3.select('#list').on('click', (e) => {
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
  d3.select('#show-tasks').on('change', function () { document.body.classList.toggle('show-tasks', this.checked); });
  d3.select('#share-btn').on('click', async function () {
    location.hash = encodeState();
    try { await navigator.clipboard.writeText(location.href); this.textContent = 'Link copied'; } catch { this.textContent = 'The link is in your address bar'; }
    setTimeout(() => { this.textContent = 'Copy a link to this view'; }, 1800);
  });
  let rt;
  addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(render, 150); });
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

  // ZIP code → state (offline lookup)
  d3.select('#f-zip').on('input', function () {
    const v = this.value.trim();
    const note = d3.select('#zip-note');
    if (!/^\d{5}/.test(v)) { // still typing, or cleared
      note.attr('hidden', v.length >= 5 ? null : true).classed('bad', true).text('Enter a 5-digit ZIP code.');
      return;
    }
    const code = zipToState(v);
    if (!code) {
      note.attr('hidden', null).classed('bad', true).text(`We don't recognize ZIP ${v.slice(0, 5)}. Check the number, or pick your state under “Shipped to”.`);
      return;
    }
    note.attr('hidden', null).classed('bad', false)
      .text(`ZIP ${v.slice(0, 5)} is in ${STATES[code]}. Recall data lists states, not cities, so this shows everything shipped to your state.`);
    S.zipState = code;
    setFilter({ states: [code] });
  });

  // nationwide toggle (affects the whole page so every count agrees)
  d3.select('#map-nationwide').on('change', function () { S.includeNationwide = this.checked; render(); });
  d3.select('#nationwide-callout').on('click', (e) => { if (e.target.id === 'nw-show') { S.includeNationwide = true; render(); } });

  // zoom buttons
  const svg = () => d3.select('#map');
  d3.select('#zoom-in').on('click', () => mapZoom && svg().transition().duration(250).call(mapZoom.scaleBy, 1.6));
  d3.select('#zoom-out').on('click', () => mapZoom && svg().transition().duration(250).call(mapZoom.scaleBy, 1 / 1.6));
  d3.select('#zoom-reset').on('click', () => mapZoom && svg().transition().duration(250).call(mapZoom.transform, d3.zoomIdentity));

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
  if (matchMedia('(hover: none)').matches) {
    d3.select('#map-hint').html('Tap a state to see its details, then tap again (or use the button) to filter. Pinch with two fingers to zoom.');
  }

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
function render() {
  const items = view();
  syncControls();
  renderActiveFilters();
  renderKpis(items);
  renderMap();
  renderList();
  renderTrend();
  renderYoy();
  renderFirms();
  renderHeat();
  renderNetwork();
  renderOutbreaks();
}

function renderAsOf() {
  const src = S.meta.sources;
  const longDate = d3.utcFormat('%B %-d, %Y')(new Date(S.maxDate));
  const status = S.liveError ? 'Live update failed, so this is the saved snapshot.'
    : S.liveAdded ? `Includes ${fmt(S.liveAdded)} new reports pulled live from openFDA.` : 'Checked against openFDA on load.';
  d3.select('#asof').html(`Data as of <b>${longDate}</b><small>${status}</small>`);
  d3.select('#source-counts').text(`This page has ${fmt(src.FDA.count)} FDA records, ${fmt(src.FSIS.count)} USDA records and ${fmt(src.NORS.count)} CDC outbreaks.`);
}

// ---------------------------------------------------------------- boot
(async function main() {
  try {
    const [state, us] = await Promise.all([
      loadData({ basePath: '../data', live: true }),
      d3.json('https://cdn.jsdelivr.net/npm/us-atlas@3/states-10m.json').catch(() => null),
    ]);
    Object.assign(S, { records: state.records, outbreaks: state.outbreaks, meta: state.meta, liveAdded: state.liveAdded, liveError: state.liveError, us });
    S.maxDate = S.records.reduce((mx, r) => (r.reportDate > mx ? r.reportDate : mx), '');
    decodeState();
    wireControls();
    renderAsOf();
    d3.select('#loading').remove();
    render();
  } catch (err) {
    d3.select('#loading').html(`<div style="max-width:520px;text-align:center"><b>Could not load data.</b><br/>${escapeHtml(err.message)}<br/><br/>Run <code>npm run build-data</code>, then <code>npm start</code>.</div>`);
    throw err;
  }
})();
