// The headline numbers above the map (recalls, or CDC figures when the map shows CDC data).
/* global d3, topojson */

import { fmt, pct0 } from '../lib/config.js';
import { cap, escapeHtml, rangePhrase, unitShort } from '../lib/format.js';
import { S, dateWindow, view } from '../lib/state.js';
import { filteredOutbreaks, outbreakYears } from './outbreaks.js';
import { countBy, outbreaksByPathogen, periodComparison, shiftDays } from '../../js/data/aggregate.js';
import { OPEN_STATUSES } from '../../js/data/normalize.js';

export function renderKpis(items) {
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
