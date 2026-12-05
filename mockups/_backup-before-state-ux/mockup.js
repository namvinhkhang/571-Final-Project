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
import { STATES, STATE_FIPS, CLASS_LABEL } from '../js/data/constants.js';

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
  render();
}
const toggleIn = (arr, v) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

// ---------------------------------------------------------------- tooltip
const tip = d3.select('#tooltip');
function showTip(event, html) {
  tip.html(html).style('opacity', 1);
  moveTip(event);
}
function moveTip(event) {
  const node = tip.node();
  const w = node.offsetWidth;
  const h = node.offsetHeight;
  let x = event.clientX + 14;
  let y = event.clientY + 14;
  if (x + w > innerWidth - 8) x = event.clientX - w - 14;
  if (y + h > innerHeight - 8) y = event.clientY - h - 14;
  tip.style('left', `${x}px`).style('top', `${y}px`);
}
const hideTip = () => tip.style('opacity', 0);
const ttRow = (label, value, color) => `<div class="tt-row"><span>${color ? `<i style="background:${color}"></i>` : ''}${label}</span><b>${value}</b></div>`;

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

  const stats = [
    { value: fmt(items.length), label: cap(unitShort(2)), sub: rangePhrase() },
    { value: fmt(openC1), label: 'Open Class I recalls', sub: `out of ${fmt(open.length)} still open`, alert: openC1 > 0 },
    { value: fmt(week.length), label: 'Reported in the last 7 days', sub: `${fmt(week.filter((r) => r.classification === 1).length)} of them Class I` },
    {
      value: yoy.change == null ? 'n/a' : signedPct(yoy.change),
      cls: yoy.change == null ? '' : yoy.change > 0 ? 'up' : 'down',
      label: 'Compared with a year earlier',
      sub: `${fmt(yoy.current)} now, ${fmt(yoy.previous)} then`,
    },
    { value: top ? top.key : 'None', word: true, label: 'Most common cause', sub: top ? `${pct0(top.count / items.length)} of the ${unitShort(2)} shown` : '' },
    { value: fmt(ill), label: 'Outbreak illnesses (CDC)', sub: `${fmt(ob.length)} outbreaks, ${y0}–${y1}${S.f.states.length ? ` in ${S.f.states.join(', ')}` : ''}` },
  ];

  const sel = d3.select('#kpis').selectAll('.stat').data(stats).join((enter) => {
    const k = enter.append('div').attr('class', 'stat');
    k.append('div').attr('class', 'k-value');
    k.append('div').attr('class', 'k-label');
    k.append('div').attr('class', 'k-sub');
    return k;
  });
  sel.classed('alert', (d) => !!d.alert);
  sel.select('.k-value').attr('class', (d) => `k-value ${d.word ? 'word' : ''} ${d.cls ?? ''}`).text((d) => d.value);
  sel.select('.k-label').text((d) => d.label);
  sel.select('.k-sub').text((d) => d.sub);
}

// ---------------------------------------------------------------- map (T2, T6, T8)
function renderMap() {
  const svg = d3.select('#map');
  const { w, h } = size(svg);
  if (!S.us) {
    d3.select('#map-title').text('The state map could not be loaded');
    return;
  }
  const features = topojson.feature(S.us, S.us.objects.states).features.filter((f) => FIPS_TO_CODE[f.id]);
  const projection = d3.geoAlbersUsa().fitExtent([[0, 4], [w - 4, h - 4]], { type: 'FeatureCollection', features });
  const path = d3.geoPath(projection);

  const items = view(['states']);
  const { y0, y1 } = outbreakYears();
  let values;
  let ramp;
  let label;
  if (S.mapMode === 'recalls') {
    const { counts, nationwide } = countByState(items);
    values = counts;
    ramp = SEQ;
    label = unitShort(2);
    d3.select('#nationwide-callout').style('display', null)
      .html(`<b>+${fmt(nationwide)}</b> more ${unitShort(nationwide)} shipped nationwide and aren't counted in any one state.`);
    d3.select('#map-sub').text('Darker states received more recalled food. Gray circles show how many of the recalling firms are based in each state. Click a state to filter the page.');
  } else {
    values = {};
    for (const o of filteredOutbreaks({ ignoreStates: true })) if (o.state) values[o.state] = (values[o.state] ?? 0) + o.illnesses;
    ramp = ORANGE;
    label = 'illnesses';
    d3.select('#nationwide-callout').style('display', 'none');
    d3.select('#map-sub').text(`Illnesses in single-state foodborne outbreaks reported to the CDC, ${y0}–${y1}. Click a state to filter the page.`);
  }
  const ranked = Object.entries(values).sort((a, b) => b[1] - a[1]);
  const top = ranked[0];
  d3.select('#map-title').text(!top ? (S.mapMode === 'recalls' ? 'No recalls match these filters' : 'No outbreak data for these years')
    : S.mapMode === 'recalls'
      ? `${STATES[top[0]]} received the most ${unitShort(2)} ${rangePhrase()} (${fmt(top[1])})`
      : `${STATES[top[0]]} had the most outbreak illnesses, ${y0}–${y1} (${fmt(top[1])})`);

  const max = d3.max(Object.values(values)) || 1;
  const color = d3.scaleQuantize([0, max], ramp);

  svg.selectAll('g.states').data([0]).join('g').attr('class', 'states')
    .selectAll('path').data(features, (f) => f.id).join('path')
    .attr('class', 'state')
    .attr('d', path)
    .attr('fill', (f) => { const v = values[FIPS_TO_CODE[f.id]]; return v ? color(v) : EMPTY_FILL; })
    .classed('selected', (f) => S.f.states.includes(FIPS_TO_CODE[f.id]))
    .on('mousemove', (e, f) => {
      const code = FIPS_TO_CODE[f.id];
      const v = values[code] ?? 0;
      const firms = new Set(items.filter((r) => r.firmState === code).map((r) => r.firmKey)).size;
      showTip(e, `<div class="tt-title">${STATES[code]}</div>${ttRow(label, fmt(v))}${S.mapMode === 'recalls' ? ttRow('firms based here', fmt(firms)) : ''}`);
    })
    .on('mouseleave', hideTip)
    .on('click', (e, f) => setFilter({ states: toggleIn(S.f.states, FIPS_TO_CODE[f.id]) }));

  // firm-location dots (point layer: where recalling firms are based)
  const firmsByState = d3.rollup(items.filter((r) => r.firmState), (v) => new Set(v.map((r) => r.firmKey)).size, (r) => r.firmState);
  const r = d3.scaleSqrt([0, d3.max(firmsByState.values()) || 1], [0, 11]);
  const centroids = features.map((f) => ({ code: FIPS_TO_CODE[f.id], c: path.centroid(f), n: firmsByState.get(FIPS_TO_CODE[f.id]) ?? 0 }))
    .filter((d) => d.n && Number.isFinite(d.c[0]));
  svg.selectAll('g.dots').data([0]).join('g').attr('class', 'dots')
    .style('display', S.mapMode === 'recalls' ? null : 'none')
    .selectAll('circle').data(centroids, (d) => d.code).join('circle')
    .attr('class', 'firm-dot').attr('cx', (d) => d.c[0]).attr('cy', (d) => d.c[1]).attr('r', (d) => Math.max(2, r(d.n)));

  const stops = ramp.map((c, i) => `${c} ${(i / (ramp.length - 1)) * 100}%`).join(',');
  d3.select('#map-legend').html(`<span class="ramp">0 <span class="ramp-bar" style="background:linear-gradient(90deg,${stops})"></span> ${fmt(max)} ${label}</span>`);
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
  bg.on('dblclick', () => { d3.select('#f-range').property('value', 'all'); setFilter({ range: 'all' }); });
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
    .on('mousemove', (e, f) => showTip(e, `<div class="tt-title">${niceName(f.firm)}</div>${ttRow('Class I', f.byClass[1], CLASS_COLOR[1])}${ttRow('Class II', f.byClass[2], CLASS_COLOR[2])}${ttRow('Class III', f.byClass[3], CLASS_COLOR[3])}${ttRow('Top cause', f.topCause)}${ttRow('Open now', f.open)}${ttRow('Last recall', f.lastDate)}`))
    .on('mouseleave', hideTip)
    .on('click', (e, f) => setFilter({ firmKeys: toggleIn(S.f.firmKeys, f.firmKey) }));
  svg.selectAll('text.empty').data(firms.length ? [] : [0]).join('text').attr('class', 'empty')
    .attr('x', w / 2).attr('y', h / 2).attr('text-anchor', 'middle').text('No firms in view');
}

// ---------------------------------------------------------------- heatmap: cause x category, or category x month (T5, T10, T13)
function heatmap(svgId, table, { rowFmt = (r) => r, colFmt = (c) => c, value = (c) => c.count, tipHtml, onClick, isSelected, legendId, legendLabel }) {
  const svg = d3.select(svgId);
  const { w, h } = size(svg);
  const m = { t: 62, r: 6, b: 4, l: 136 };
  const x = d3.scaleBand(table.cols, [m.l, w - m.r]).padding(0.06);
  const y = d3.scaleBand(table.rows, [m.t, h - m.b]).padding(0.08);
  const max = d3.max(table.cells, value) || 1;
  const color = d3.scaleQuantize([0, max], SEQ);

  svg.selectAll('text.col').data(table.cols, (c) => c).join('text').attr('class', 'col row-label')
    .attr('transform', (c) => `translate(${x(c) + x.bandwidth() / 2},${m.t - 6}) rotate(-40)`)
    .text((c) => trunc(String(colFmt(c)), 18));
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
    tipHtml: (c) => `<div class="tt-title">${c.row}</div>${ttRow(c.col, fmt(c.count))}`,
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
    tipHtml: (c) => `<div class="tt-title">${c.row}, ${MONTHS_FULL[c.col - 1]}</div>${ttRow(unitWord(c.count), fmt(c.count))}${ttRow('share of year', pct0(c.share))}`,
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
    .on('mousemove', (e, d) => showTip(e, `<div class="tt-title">${d.cat}</div>${ttRow(`${d.start} to ${d.end}`, fmt(d.current))}${ttRow(`${d.prevStart} to ${d.prevEnd}`, fmt(d.previous))}`))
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
    .force('charge', d3.forceManyBody().strength(-260))
    .force('collide', d3.forceCollide((n) => (n.type === 'ingredient' ? 30 : rScale(n.count) + 26)))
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
      ? `<div class="tt-title">${n.label}</div>${ttRow('cause', c.cause)}${ttRow('window', `${c.from} to ${c.to}`)}${ttRow('firms', c.firmCount)}`
      : `<div class="tt-title">${niceName(n.label)}</div>${ttRow('recalled products', n.count)}${ttRow('most serious', CLASS_LABEL[n.classification] ?? 'unknown')}<div class="tt-note">Click to see only this firm</div>`))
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
    .on('mousemove', (e, d) => showTip(e, `<div class="tt-title">${d.pathogen}</div>${ttRow('illnesses', fmt(d.illnesses))}${ttRow('outbreaks', fmt(d.outbreaks))}`))
    .on('mouseleave', hideTip);
}

// ---------------------------------------------------------------- recall list (T1, T3, T9, T12)
function statesSummary(r) {
  if (r.nationwide) return 'nationwide';
  if (!r.states.length) return '';
  return r.states.length > 3 ? `${r.states.slice(0, 3).join(', ')} and ${r.states.length - 3} more` : r.states.join(', ');
}
function shippedPhrase(r) {
  const s = statesSummary(r);
  if (!s) return 'Distribution not listed';
  return s === 'nationwide' ? 'Shipped nationwide' : `Shipped to ${s}`;
}
const sevLabel = (c) => `<span class="sev ${c ? `c${c}` : 'cna'}">${c ? CLASS_LABEL[c] : 'Public alert'}</span>`;
const statusLabel = (r) => `<span class="status ${OPEN_STATUSES.has(r.status) ? 'open' : ''}">${escapeHtml(r.status ?? '')}</span>`;

const LIST_LIMIT = 150;
function renderList() {
  const rows = applyFilters(S.records, filtersFor());
  let list = S.listTab === 'watch' ? S.records.filter((r) => S.watch.has(r.id))
    : S.listTab === 'open' ? rows.filter((r) => OPEN_STATUSES.has(r.status)) : rows;
  if (S.listSort === 'severity') list = [...list].sort((a, b) => (a.classification ?? 9) - (b.classification ?? 9) || b.reportDate.localeCompare(a.reportDate));
  const shown = list.slice(0, LIST_LIMIT);
  d3.select('#list-sub').text(`${fmt(list.length)} ${list.length === 1 ? 'product' : 'products'}`);
  const el = d3.select('#list');
  if (!shown.length) {
    el.html(`<div class="list-empty">${S.listTab === 'watch' ? 'Nothing saved yet. Use “Save” on any recall to keep it here.' : 'No recalls match these filters.'}</div>`);
    return;
  }
  el.html(shown.map((r) => `
    <div class="rrow" data-id="${r.id}">
      <div class="top">${sevLabel(r.classification)} ${statusLabel(r)} <span class="date">${r.reportDate}</span></div>
      <div class="title">${escapeHtml(r.product || '(no description)')}</div>
      <div class="meta"><b>${escapeHtml(niceName(r.firm))}</b>. ${r.cause}${r.allergens.length ? ` (${r.allergens.join(', ')})` : ''}. ${shippedPhrase(r)}.</div>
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
  render();
}

// ---------------------------------------------------------------- controls
const radio = (name, value) => d3.selectAll(`input[name="${name}"]`).property('checked', function () { return this.value === value; });

function syncControls() {
  const search = document.getElementById('f-text');
  if (search.value.trim() !== S.f.text) search.value = S.f.text; // don't fight the user mid-typing
  d3.select('#f-state').property('value', S.f.states.length === 1 ? S.f.states[0] : '');
  d3.select('#f-category').property('value', S.f.categories.length === 1 ? S.f.categories[0] : '');
  d3.select('#f-cause').property('value', S.f.causes.length === 1 ? S.f.causes[0] : '');
  d3.select('#f-range').property('value', S.f.range);
  d3.select('#f-open').property('checked', S.f.openOnly);
  d3.select('#f-preset').property('value', S.preset);
  d3.selectAll('#f-classes input').property('checked', function () { return S.f.classes.includes(+this.value); });
  d3.selectAll('input[name="source"]').property('checked', function () { return S.f.sources.includes(this.value); });
  radio('unit', S.unit);
  radio('map-mode', S.mapMode);
  radio('firm-sort', S.firmSort);
  radio('heat-mode', S.heatMode);
  d3.selectAll('#list-tabs a').classed('on', function () { return this.dataset.tab === S.listTab; });
  d3.select('#list-sort').property('value', S.listSort);
  // open "More filters" when something inside it is in use, so nothing is filtered invisibly
  const hiddenInUse = S.preset || S.f.categories.length || S.f.causes.length || S.f.openOnly || S.f.sources.length < 2 || S.unit !== 'event';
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
}

function wireControls() {
  let t;
  d3.select('#f-text').on('input', function () {
    clearTimeout(t);
    t = setTimeout(() => setFilter({ text: this.value.trim() }), 220);
  });
  const fill = (id, values, fmtFn = (v) => v) => d3.select(id).selectAll('option.v').data(values).join('option').attr('class', 'v').attr('value', (v) => v).text(fmtFn);
  fill('#f-state', Object.keys(STATES).sort((a, b) => STATES[a].localeCompare(STATES[b])), (c) => STATES[c]);
  fill('#f-category', countBy(S.records, (r) => r.category).map((c) => c.key));
  fill('#f-cause', countBy(S.records, (r) => r.cause).map((c) => c.key));
  d3.select('#f-state').on('change', function () { setFilter({ states: this.value ? [this.value] : [] }); });
  d3.select('#f-category').on('change', function () { setFilter({ categories: this.value ? [this.value] : [] }); });
  d3.select('#f-cause').on('change', function () { setFilter({ causes: this.value ? [this.value] : [] }); });
  d3.select('#f-range').on('change', function () { setFilter({ range: this.value }); });
  d3.select('#f-open').on('change', function () { setFilter({ openOnly: this.checked }); });
  d3.select('#f-preset').on('change', function () { applyPreset(this.value); });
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
