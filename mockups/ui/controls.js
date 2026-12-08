// Wiring for filter controls, panels and chart resizing.
/* global d3, topojson */

import { S, render, setFilter, toggleIn } from '../lib/state.js';
import { showTipAt } from '../lib/tooltip.js';
import { renderActiveFilters, resetFilters, syncControls } from './activeFilters.js';
import { wireHelp } from './help.js';
import { applyPreset, isDashboardLayout, wireTabs } from './presets.js';
import { wireStateInput } from './statePicker.js';
import { encodeState } from './urlState.js';
import { renderYoy } from '../views/change.js';
import { closeDrawer, handleAction, openDrawer } from '../views/drawer.js';
import { renderFirms } from '../views/firms.js';
import { renderHeat } from '../views/heatmap.js';
import { renderNetwork } from '../views/incidents.js';
import { renderList, statesListTip } from '../views/list.js';
import { renderMap, wireMap } from '../views/map.js';
import { renderOutbreaks } from '../views/outbreaks.js';
import { renderTrend } from '../views/trend.js';
import { countBy } from '../../js/data/aggregate.js';
import { filtersInLayout, resetLayout, toggleFilters } from '../layout.js';

export function wireControls() {
  let t;
  d3.select('#f-text').on('input', function () {
    clearTimeout(t);
    t = setTimeout(() => setFilter({ text: this.value.trim() }), 220);
  });
  const fill = (id, values, fmtFn = (v) => v) => d3.select(id).selectAll('option.v').data(values).join('option').attr('class', 'v').attr('value', (v) => v).text(fmtFn);
  fill('#f-category', countBy(S.records, (r) => r.category).map((c) => c.key));
  fill('#f-cause', countBy(S.records, (r) => r.cause).map((c) => c.key));
  wireStateInput();
  wireMap();
  wireHelp();
  d3.select('#f-category').on('change', function () { setFilter({ categories: this.value ? [this.value] : [] }); });
  d3.select('#f-cause').on('change', function () { setFilter({ causes: this.value ? [this.value] : [] }); });
  d3.select('#f-range').on('change', function () { setFilter({ range: this.value }); });
  d3.select('#f-open').on('change', function () { setFilter({ openOnly: this.checked }); });
  // clicking the active preset again goes back to the default view
  d3.selectAll('#presets button').on('click', function () {
    if (S.preset === this.dataset.preset) resetFilters();
    else applyPreset(this.dataset.preset);
  });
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
  d3.selectAll('input[name="map-rate"]').on('change', function () { S.mapRate = this.value === 'rate'; renderMap(); });
  d3.selectAll('input[name="firm-sort"]').on('change', function () { S.firmSort = this.value; renderActiveFilters(); renderFirms(); });
  d3.selectAll('input[name="heat-mode"]').on('change', function () {
    S.heatMode = this.value;
    d3.select('#causes').selectAll('*').remove();
    renderHeat();
  });
  d3.selectAll('#list-tabs a').on('click', function (e) {
    e.preventDefault();
    S.listTab = this.dataset.tab;
    syncControls();
    renderActiveFilters();
    renderList();
  });
  d3.select('#list-sort').on('change', function () { S.listSort = this.value; renderList(); });
  d3.select('#incident').on('change', function () { S.incident = +this.value; renderNetwork(); });
  d3.select('#list').on('keydown', (e) => {
    // Rows open with Enter like a link; buttons inside a row keep their own behavior.
    if (e.key !== 'Enter' || !e.target.classList.contains('rrow')) return;
    e.preventDefault();
    openDrawer(e.target.dataset.id);
  });
  d3.select('#list').on('click', (e) => {
    const empty = e.target.closest('[data-empty]');
    if (empty) {
      if (empty.dataset.empty === 'reset') resetFilters();
      else setFilter({ range: 'all' });
      return;
    }
    const more = e.target.closest('.more-states');
    if (more) { showTipAt(more, statesListTip(more.dataset.states.split(',')), { pinned: true }); return; }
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
  d3.select('#share-btn').on('click', async function () {
    location.hash = encodeState();
    try { await navigator.clipboard.writeText(location.href); this.textContent = 'Link copied'; } catch { this.textContent = 'The link is in your address bar'; }
    setTimeout(() => { this.textContent = 'Copy link'; }, 1800);
  });
  d3.select('#reset-all').on('click', resetFilters);
  d3.select('#map-clear').on('click', () => setFilter({ states: [] }));
  wireTabs();
  wirePanels();
  watchChartSizes();
}

/**
 * Redraw a chart whenever its own box changes size: window resizes, dragged dividers,
 * collapsed panels, or text wrapping above it. One observer for all charts, at most one
 * redraw per chart per frame.
 */
function watchChartSizes() {
  const redraw = new Map([
    ['map', renderMap], ['trend', renderTrend], ['causes', renderHeat], ['yoy', renderYoy],
    ['firms', renderFirms], ['network', renderNetwork], ['outbreaks', renderOutbreaks],
  ]);
  const lastSize = new Map();
  const pending = new Set();
  let frame = 0;
  const observer = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const id = entry.target.querySelector('svg').id;
      const sizeKey = `${Math.round(entry.contentRect.width)}x${Math.round(entry.contentRect.height)}`;
      if (lastSize.get(id) === sizeKey) continue;
      lastSize.set(id, sizeKey);
      // The first report counts too: layout often settles after render() draws, leaving a chart sized for the old box.
      pending.add(id);
    }
    if (pending.size && !frame) {
      frame = requestAnimationFrame(() => {
        frame = 0;
        pending.forEach((id) => redraw.get(id)());
        pending.clear();
      });
    }
  });
  document.querySelectorAll('.chart').forEach((el) => observer.observe(el));
}

/** Filters rail / sheet, recall list collapse, the help dialog and the layout reset. */
function wirePanels() {
  const panel = document.getElementById('filter-panel');
  const toggle = document.getElementById('filters-toggle');
  const backdrop = document.getElementById('sheet-backdrop');
  const sheetOpen = () => panel.classList.contains('open');
  const setSheet = (open) => {
    panel.classList.toggle('open', open);
    backdrop.classList.toggle('open', open);
    toggle.setAttribute('aria-expanded', String(open));
    if (open) document.getElementById('f-text').focus();
    else if (panel.contains(document.activeElement)) (isDashboardLayout() ? document.getElementById('filters-expand') : toggle).focus();
  };
  // Wide screens: the rail expands the column in place. Narrower: it opens the filters as a sheet.
  document.getElementById('filters-expand').addEventListener('click', () => {
    if (filtersInLayout()) { toggleFilters(false); document.getElementById('f-text').focus(); } else setSheet(true);
  });
  document.getElementById('filters-collapse').addEventListener('click', () => {
    if (sheetOpen()) setSheet(false);
    else { toggleFilters(true); document.getElementById('filters-expand').focus(); }
  });
  toggle.addEventListener('click', () => setSheet(!sheetOpen()));
  backdrop.addEventListener('click', () => setSheet(false));
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && sheetOpen()) setSheet(false); });
  matchMedia('(min-width: 1200px)').addEventListener('change', (e) => { if (e.matches) setSheet(false); });

  const dialog = document.getElementById('help-dialog');
  const overview = document.getElementById('dashboard-overview');
  document.getElementById('dashboard-overview-btn').addEventListener('click', () => overview.showModal());
  overview.addEventListener('click', (e) => {
    if (e.target !== overview) return;
    const { left, top, right, bottom } = overview.getBoundingClientRect();
    if (e.clientX < left || e.clientX >= right || e.clientY < top || e.clientY >= bottom) overview.close();
  });
  document.getElementById('help-btn').addEventListener('click', () => dialog.showModal());
  document.getElementById('help-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); }); // click on the backdrop
  document.getElementById('reset-layout').addEventListener('click', () => { resetLayout(); dialog.close(); });
}
