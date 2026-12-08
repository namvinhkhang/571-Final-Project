// Entry point: loads the data, wires the controls and redraws every view when the filter state changes.
// Every view reads one shared filter state and writes back to it (linked filtering). Each view leaves out
// its own dimension, so a state map with "OH" selected still shows the other states (crossfilter-style).
/* global d3, topojson */

import { fmt } from './lib/config.js';
import { escapeHtml } from './lib/format.js';
import { S, render, setRenderer, view } from './lib/state.js';
import { renderActiveFilters, renderSearchHint, syncControls } from './ui/activeFilters.js';
import { wireControls } from './ui/controls.js';
import { renderBrief } from './ui/presets.js';
import { startDashboardIntro } from './ui/roleGuide.js';
import { decodeState } from './ui/urlState.js';
import { renderYoy } from './views/change.js';
import { renderFirms } from './views/firms.js';
import { renderHeat } from './views/heatmap.js';
import { renderNetwork } from './views/incidents.js';
import { renderKpis } from './views/kpis.js';
import { renderList } from './views/list.js';
import { renderMap } from './views/map.js';
import { renderOutbreaks } from './views/outbreaks.js';
import { renderTrend } from './views/trend.js';
import { loadData } from '../js/data/store.js';
import { initLayout } from './layout.js';

function renderAll() {
  const items = view();
  syncControls();
  renderSearchHint();
  renderBrief();
  renderActiveFilters();
  renderKpis(items);
  renderMap();
  renderList();
  renderTrend();
  renderYoy();
  renderFirms();
  renderHeat();
  if (!document.getElementById('sec-network').hidden) renderNetwork(); // the heaviest hidden chart; showPane draws it on open
  renderOutbreaks();
  // Recall charts with nothing to draw get an explicit message instead of a blank or flat chart.
  // (The CDC card is excluded: its data does not depend on most recall filters.)
  // Each chart ignores its own dimension, so check emptiness against that chart's own view.
  d3.select('#sec-trend').classed('is-empty', !view(['date']).length);
  d3.select('#sec-causes').classed('is-empty', !view(S.heatMode === 'month' ? ['months', 'categories'] : ['causes', 'categories']).length);
  d3.select('#sec-yoy').classed('is-empty', !view(['date', 'categories']).length);
  d3.select('#sec-firms').classed('is-empty', !view(['firmKeys']).length);
}

function renderAsOf() {
  const src = S.meta.sources;
  const longDate = d3.utcFormat('%b %-d, %Y')(new Date(S.maxDate));
  const status = S.liveError ? 'Live update failed, so this is the saved snapshot.'
    : S.liveAdded ? `Includes ${fmt(S.liveAdded)} new reports pulled live from openFDA.` : 'Checked against openFDA on load.';
  d3.select('#asof').attr('title', status).html(`Data through <b>${longDate}</b>`);
  d3.select('#source-counts').text(`${fmt(src.FDA.count)} FDA product records, ${fmt(src.FSIS.count)} USDA FSIS records and ${fmt(src.NORS.count)} CDC outbreak records, through ${longDate}.`);
}

(async function main() {
  try {
    setRenderer(renderAll);
    const [state, us] = await Promise.all([
      loadData({ basePath: '../data', live: true }),
      d3.json('vendor/states-10m.json').catch(() => null),
    ]);
    Object.assign(S, { records: state.records, outbreaks: state.outbreaks, meta: state.meta, liveAdded: state.liveAdded, liveError: state.liveError, us });
    S.maxDate = S.records.reduce((mx, r) => (r.reportDate > mx ? r.reportDate : mx), '');
    S.minDate = S.records.reduce((mn, r) => (r.reportDate < mn ? r.reportDate : mn), S.maxDate);
    decodeState();
    wireControls();
    renderAsOf();
    d3.select('#loading').remove();
    initLayout();
    render();
    startDashboardIntro();
  } catch (err) {
    d3.select('#loading').html(`<div style="max-width:520px;text-align:center"><b>Could not load data.</b><br/>${escapeHtml(err.message)}<br/><br/>Run <code>npm run build-data</code>, then <code>npm start</code>.</div>`);
    throw err;
  }
})();
