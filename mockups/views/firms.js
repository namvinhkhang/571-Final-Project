// Firms ranked by observed recall counts or severity (T4, T5, T14).
/* global d3, topojson */

import { size, trunc } from '../lib/chart-utils.js';
import { CLASS_COLOR, fmt } from '../lib/config.js';
import { escapeHtml, niceName, setTitle, unitShort } from '../lib/format.js';
import { S, setFilter, toggleIn, view } from '../lib/state.js';
import { hideTip, showTip, ttRow } from '../lib/tooltip.js';
import { firmSummary } from '../../js/data/aggregate.js';

export function renderFirms() {
  const svg = d3.select('#firms');
  const { w, h } = size(svg);
  const ranked = firmSummary(view(['firmKeys']), { limit: 0, sortBy: S.firmSort });
  const firms = ranked.slice(0, 12);
  const fewest = S.firmSort === 'fewest';
  const shown = ranked.length > firms.length ? `Showing ${firms.length} of ${fmt(ranked.length)} matching firms.` : '';
  const caveat = fewest && firms.length ? 'Ranking covers firms with recalls in this selection. Sales volume is unavailable.' : '';
  d3.select('#firms-note').text([shown, caveat].filter(Boolean).join(' '));
  firms.forEach((f) => S.firmNames.set(f.firmKey, f.firm));
  const lead = firms[0];
  let title = null;
  if (lead && S.firmSort === 'severity') {
    title = `${niceName(lead.firm)} ranks first on severity (${lead.byClass[1]} Class I, ${lead.byClass[2]} Class II)`;
  } else if (lead && fewest) {
    title = `Fewest recorded ${unitShort(2)}: ${fmt(lead.total)}`;
  } else if (lead) {
    title = `${niceName(lead.firm)} has the most ${unitShort(2)} (${lead.total})`;
  }
  setTitle('#firms-title', title, 'Firm recall history');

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
