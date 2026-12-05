// Change by category against the period before (T11).
/* global d3, topojson */

import { size, trunc } from '../lib/chart-utils.js';
import { INK, SEQ, css, fmt } from '../lib/config.js';
import { escapeHtml, setTitle, signedPct } from '../lib/format.js';
import { S, dateWindow, setFilter, toggleIn, view } from '../lib/state.js';
import { hideTip, showTip, ttRow } from '../lib/tooltip.js';
import { countBy, periodComparison, shiftDays } from '../../js/data/aggregate.js';

export function renderYoy() {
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
