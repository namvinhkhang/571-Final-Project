// The active-filters sentence, Reset, and syncing the form controls to the state.
/* global d3, topojson */

import { MONTHS_FULL, SOURCE_LABEL, fmt } from '../lib/config.js';
import { andList, niceName, rangePhrase, totalCount, unitShort } from '../lib/format.js';
import { S, render, setFilter, view } from '../lib/state.js';
import { renderRegionChips, renderStatePicker } from './statePicker.js';
import { CLASS_LABEL, STATES, zipToState } from '../../js/data/constants.js';

export function renderActiveFilters() {
  const f = S.f;
  const el = d3.select('#active-filters').html('');
  let removable = 0;
  const txt = (t) => el.append('span').text(t);
  const frag = (t, remove) => {
    removable++;
    el.append('button').attr('type', 'button').attr('class', 'filter-chip').attr('title', 'Remove').text(t).on('click', remove);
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
  if (!S.includeNationwide) { txt(', '); frag('excluding nationwide', () => { S.includeNationwide = true; render(); }); }
  txt('.');
  el.append('span').attr('class', 'of-total').text(` ${fmt(view().length)} of ${fmt(totalCount())} on record.`);

  // Filter count, shown in the panel header and on the "Filters" button (narrow screens).
  S.activeCount = removable;
  d3.selectAll('#filter-count, #filter-count-btn, #filter-count-rail').attr('hidden', removable ? null : true).text(removable)
    .attr('aria-label', `${removable} active ${removable === 1 ? 'filter' : 'filters'}`);
  const pristine = !removable && !S.preset && S.unit === 'event' && S.f.range === '365' && S.mapMode === 'recalls' && !S.mapRate && S.listSort === 'date' && S.listTab === 'all' && S.firmSort === 'total';
  d3.select('#reset-all').property('disabled', pristine);
}

export function resetFilters() {
  S.f = { ...S.f, text: '', states: [], categories: [], causes: [], firmKeys: [], months: [], classes: [1, 2, 3], openOnly: false, sources: ['FDA', 'FSIS'], range: '365' };
  S.preset = '';
  S.mapMode = 'recalls';
  S.mapRate = false;
  S.includeNationwide = true;
  // presets also change list and chart settings, so put those back too
  Object.assign(S, { listTab: 'all', listSort: 'date', firmSort: 'total', unit: 'event' });
  render();
}

const radio = (name, value) => d3.selectAll(`input[name="${name}"]`).property('checked', function () { return this.value === value; });

export function syncControls() {
  const search = document.getElementById('f-text');
  if (search.value.trim() !== S.f.text) search.value = S.f.text; // don't fight the user mid-typing
  renderStatePicker();
  renderRegionChips();
  d3.select('#f-category').property('value', S.f.categories.length === 1 ? S.f.categories[0] : '');
  d3.select('#f-cause').property('value', S.f.causes.length === 1 ? S.f.causes[0] : '');
  d3.select('#f-range').property('value', S.f.range);
  d3.select('#f-open').property('checked', S.f.openOnly);
  d3.selectAll('#presets button').attr('aria-pressed', function () { return String(this.dataset.preset === S.preset); });
  d3.selectAll('#f-classes input').property('checked', function () { return S.f.classes.includes(+this.value); });
  d3.selectAll('input[name="source"]').property('checked', function () { return S.f.sources.includes(this.value); });
  radio('unit', S.unit);
  radio('map-mode', S.mapMode);
  radio('map-rate', S.mapRate ? 'rate' : 'count');
  radio('firm-sort', S.firmSort);
  radio('heat-mode', S.heatMode);
  d3.selectAll('#list-tabs a').classed('on', function () { return this.dataset.tab === S.listTab; });
  d3.select('#list-sort').property('value', S.listSort);
}

/**
 * Search only looks at product, firm, reason and code text, so typing "ohio" finds the word Ohio,
 * not food shipped there. When the whole query is a state name or ZIP code, offer the state filter.
 */
export function renderSearchHint() {
  const q = S.f.text.trim().toLowerCase();
  const code = /^\d{5}$/.test(q) ? zipToState(q) : Object.keys(STATES).find((c) => STATES[c].toLowerCase() === q);
  const el = d3.select('#search-hint');
  if (!code || S.f.states.includes(code)) { el.attr('hidden', true); return; }
  el.attr('hidden', null).html(`Recalls shipped to ${STATES[code]}? <button type="button" class="link-button">Filter by state</button>`);
  el.select('button').on('click', () => setFilter({ text: '', states: [code] }));
}
