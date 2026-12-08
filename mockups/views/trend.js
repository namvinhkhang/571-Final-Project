// Monthly timeline with the prior-year line and the date brush (T4, T11).
/* global d3, topojson */

import { size } from '../lib/chart-utils.js';
import { CLASS_COLOR, MONTHS_FULL, fmt, pct0 } from '../lib/config.js';
import { cap, partialMonth, setTitle, totals, unitShort } from '../lib/format.js';
import { S, dateWindow, setFilter, view } from '../lib/state.js';
import { hideTip, showTip, ttRow } from '../lib/tooltip.js';
import { monthlySeries, periodComparison, shiftDays } from '../../js/data/aggregate.js';

let brushing = false;

export function renderTrend() {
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
  // selectAll preserves the overlay datum that D3 uses to identify a new selection.
  bg.selectAll('.overlay')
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
