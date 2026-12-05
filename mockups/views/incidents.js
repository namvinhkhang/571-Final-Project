// Linked incidents: one row per firm on a shared time axis (T7).
/* global d3, topojson */

import { size, trunc, withTitle } from '../lib/chart-utils.js';
import { CLASS_COLOR, MONTHS, UNKNOWN_FILL } from '../lib/config.js';
import { cap, escapeHtml, niceName, setTitle } from '../lib/format.js';
import { S, filtersFor, setFilter, toggleIn } from '../lib/state.js';
import { hideTip, showTip, ttRow } from '../lib/tooltip.js';
import { applyFilters, buildIngredientNetwork, findIngredientClusters, shiftDays } from '../../js/data/aggregate.js';
import { CLASS_LABEL } from '../../js/data/constants.js';

// An incident is every recall for one ingredient and cause within 60 days of the first. Time runs along x and each
// firm gets a row, so "who recalled it, and when" is read by position. Solid connectors are the documented links.
let clusters = [];

let clusterKey = '';

const MAX_INCIDENT_FIRMS = 16;

export function renderNetwork() {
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
