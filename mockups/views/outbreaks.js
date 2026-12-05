// CDC outbreak illnesses by pathogen, with the CDC year window.
/* global d3, topojson */

import { size, trunc } from '../lib/chart-utils.js';
import { DIM_FILL, PATHOGEN_CAUSES, SERIES_1, fmt } from '../lib/config.js';
import { escapeHtml, setTitle } from '../lib/format.js';
import { S, dateWindow } from '../lib/state.js';
import { hideTip, showTip, ttRow } from '../lib/tooltip.js';
import { outbreaksByPathogen } from '../../js/data/aggregate.js';

/** CDC NORS lags 2–3 years. If the date window is newer than the data, use the latest 5 published years. */
export function outbreakYears() {
  const [from, to] = dateWindow();
  const last = d3.max(S.outbreaks, (o) => o.year) ?? 0;
  let y0 = from ? +from.slice(0, 4) : 2012;
  let y1 = to ? Math.min(+to.slice(0, 4), last) : last;
  const fallback = last > 0 && y0 > last; // no CDC rows at all: keep the window as is rather than showing "-4–0"
  if (fallback) { y0 = last - 4; y1 = last; }
  return { y0, y1, fallback };
}

export function filteredOutbreaks({ ignoreStates = false } = {}) {
  const { y0, y1 } = outbreakYears();
  const states = ignoreStates ? null : new Set(S.f.states);
  return S.outbreaks.filter((o) => o.year >= y0 && o.year <= y1 && (!states?.size || states.has(o.state)));
}

export function renderOutbreaks() {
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
