// State map: recalls or CDC illnesses by state, small-state boxes, zoom and touch handling (T2, T6, T8).
/* global d3, topojson */

import { trunc } from '../lib/chart-utils.js';
import { CLASS_COLOR, EMPTY_FILL, FIPS_TO_CODE, INK, ORANGE, SEQ, fmt, fmtRate } from '../lib/config.js';
import { andList, cap, escapeHtml, ordinal, rangePhrase, setTitle, unitShort } from '../lib/format.js';
import { S, render, setFilter, toggleIn, view } from '../lib/state.js';
import { hideTip, showTip, showTipAt, tip, ttRow } from '../lib/tooltip.js';
import { isDashboardLayout } from '../ui/presets.js';
import { filteredOutbreaks, outbreakYears } from './outbreaks.js';
import { countBy, countByState } from '../../js/data/aggregate.js';
import { STATES } from '../../js/data/constants.js';
import { OPEN_STATUSES } from '../../js/data/normalize.js';
import { STATE_POPULATION } from '../../js/data/population.js';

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

export function renderMap() {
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

export function wireMap() {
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
}
