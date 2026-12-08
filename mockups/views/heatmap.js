// Heatmaps: cause by category, or category by month (T5, T10, T13).
/* global d3, topojson */

import { size, trunc, withTitle } from '../lib/chart-utils.js';
import { EMPTY_FILL, MONTHS, MONTHS_FULL, SEQ, fmt, pct0 } from '../lib/config.js';
import { escapeHtml, setTitle, unitShort, unitWord } from '../lib/format.js';
import { S, setFilter, view } from '../lib/state.js';
import { hideTip, showTip, ttRow } from '../lib/tooltip.js';
import { countBy, crossTab, seasonality } from '../../js/data/aggregate.js';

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
    .classed('selected', (r) => S.f.categories.includes(r))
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

export function renderHeat() {
  if (S.heatMode === 'month') renderSeason();
  else renderCauses();
}

// Keep selected values visible even when they fall outside the most common ones.
function visibleValues(counts, selected, limit) {
  const common = counts.filter(({ key }) => key !== 'Other' && !selected.includes(key));
  return [...selected, ...common.slice(0, Math.max(0, limit - selected.length)).map(({ key }) => key)];
}

function renderCauses() {
  const items = view(['causes', 'categories']);
  const rows = visibleValues(countBy(items, (r) => r.category), S.f.categories, 10);
  const cols = visibleValues(countBy(items, (r) => r.cause), S.f.causes, 8);
  const table = crossTab(items, (r) => r.category, (r) => r.cause, { rows, cols });
  d3.select('#causes-sub').text('');
  const top = d3.greatest(table.cells.filter((c) =>
    (!S.f.categories.length || S.f.categories.includes(c.row)) &&
    (!S.f.causes.length || S.f.causes.includes(c.col))), (c) => c.count);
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
  const rows = visibleValues(countBy(items, (r) => r.category), S.f.categories, 9);
  const table = seasonality(items.filter((r) => rows.includes(r.category)));
  table.rows = rows;
  const rowTotal = d3.rollup(table.cells, (v) => d3.sum(v, (c) => c.count), (c) => c.row);
  table.cells = table.cells.filter((c) => rows.includes(c.row)).map((c) => ({ ...c, share: c.count / (rowTotal.get(c.row) || 1) }));
  const peak = d3.greatest(table.cells.filter((c) =>
    c.count >= 5 && (!S.f.categories.length || S.f.categories.includes(c.row))), (c) => c.share);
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
